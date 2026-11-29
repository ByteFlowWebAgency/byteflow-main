// The three GitHub provisioners (ONBOARD-12 task 5), each { check, run } (phase 11 contract).
// All calls go through ctx.http (allow-listed, no DELETE, redirects never followed).
// Ownership is proved only by stored ids (this run's or an earlier run's result) — NEVER by
// name. A name that is taken without a stored id is a conflict for a person, and an existing
// file is never overwritten.

import { briefingMarker, renderBriefing } from '../../briefing';
import type { StepResult } from '../../types';
import { ConflictError, PermanentError, RetryableError, type CheckOutcome, type Provisioner, type ProvisionContext } from '../types';
import { githubHeaders, installationToken } from './auth';

if (typeof window !== 'undefined') {
  throw new Error('provision/github/provisioners.ts must never be imported from client code');
}

const enc = encodeURIComponent;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const soon = (ms: number) => new Date(Date.now() + ms).toISOString();
/** "Not visible yet" right after creation is normal for a moment; after this many attempts
 * it means the repository is gone or the app lost access — stop retrying. */
const GRACE_ATTEMPTS = 3;

function account(ctx: ProvisionContext) {
  if (ctx.connection.account.kind !== 'github') throw new PermanentError('This step needs a GitHub connection.');
  return ctx.connection.account;
}

function params(ctx: ProvisionContext) {
  const p = ctx.params.github;
  if (!p) throw new PermanentError('Start setup did not record the GitHub details (repository name and developers).');
  return p;
}

function attempts(ctx: ProvisionContext): number {
  return ctx.run.steps.find((s) => s.stepId === ctx.stepId)?.attempts ?? 1;
}

/** Retry shortly while within the grace attempts; afterwards a plain permanent failure. */
function notVisible(ctx: ProvisionContext): Error {
  return attempts(ctx) < GRACE_ATTEMPTS
    ? new RetryableError('The new repository isn’t visible to the app yet.', soon(5000))
    : new PermanentError('The repository isn’t accessible to the app: it may have been deleted, or removed from the app’s repository access. Ask the client to give ByteFlow Setup access to it, or finish this step by hand.');
}

interface Repo {
  id: number;
  fullName: string;
  owner: string;
  name: string;
  htmlUrl: string;
  defaultBranch: string;
  ownerId: number;
}

function toRepo(body: unknown): Repo {
  const b = (body ?? {}) as Record<string, unknown>;
  const owner = (b.owner ?? {}) as Record<string, unknown>;
  if (typeof b.id !== 'number' || typeof b.full_name !== 'string' || typeof b.name !== 'string' || typeof owner.login !== 'string') {
    throw new PermanentError('GitHub returned a repository without the expected fields.');
  }
  return {
    id: b.id,
    fullName: b.full_name,
    owner: owner.login,
    name: b.name,
    htmlUrl: typeof b.html_url === 'string' ? b.html_url : `https://github.com/${b.full_name}`,
    defaultBranch: typeof b.default_branch === 'string' ? b.default_branch : 'main',
    ownerId: typeof owner.id === 'number' ? owner.id : -1,
  };
}

function repoResult(r: Repo): StepResult {
  return { repositoryId: r.id, fullName: r.fullName, htmlUrl: r.htmlUrl, defaultBranch: r.defaultBranch };
}

/** The repository this run (or an earlier run) created, proven by its stored id. */
function storedRepoId(ctx: ProvisionContext): number | null {
  const fromRun = ctx.earlier['github.create-repo']?.repositoryId;
  if (typeof fromRun === 'number') return fromRun;
  const prev = ctx.previous.find((r) => typeof r.repositoryId === 'number')?.repositoryId;
  return typeof prev === 'number' ? prev : null;
}

type Lookup = { found: Repo } | { missing: true } | { moved: true };

async function repoById(ctx: ProvisionContext, token: string, id: number): Promise<Lookup> {
  const res = await ctx.http.request({ host: 'api.github.com', method: 'GET', path: `/repositories/${id}`, headers: githubHeaders(token), accept: [301, 404] });
  if (res.status === 404) return { missing: true };
  if (res.status === 301) return { moved: true };
  return { found: toRepo(res.body) };
}

/** The repository the later steps work on — created in this run (by id) — with a token
 * scoped to it alone. */
async function targetRepo(ctx: ProvisionContext): Promise<{ repo: Repo; token: string }> {
  const id = ctx.earlier['github.create-repo']?.repositoryId;
  if (typeof id !== 'number') throw new PermanentError('The repository step has no stored result in this run, so this step must be done by hand.');
  let token: string;
  try {
    token = await installationToken(ctx.http, account(ctx).installationId, [id]);
  } catch (e) {
    // 422: GitHub can't scope a token to the repository (not accessible to the installation).
    if (e instanceof RetryableError && e.message.includes('scope a token')) throw notVisible(ctx);
    throw e;
  }
  const found = await repoById(ctx, token, id);
  if ('missing' in found) throw notVisible(ctx);
  if ('moved' in found || found.found.ownerId !== account(ctx).accountId) {
    throw new ConflictError('The repository this setup created was moved to a different account. Nothing was changed; finish by hand.');
  }
  return { repo: found.found, token };
}

// ---- github.create-repo ----------------------------------------------------------------

export const createRepo: Provisioner = {
  async check(ctx): Promise<CheckOutcome> {
    const acct = account(ctx);
    const token = await installationToken(ctx.http, acct.installationId);
    const id = storedRepoId(ctx);
    if (id !== null) {
      const found = await repoById(ctx, token, id);
      if ('found' in found && found.found.ownerId === acct.accountId) return { state: 'done', result: repoResult(found.found) };
      if ('moved' in found || 'found' in found) {
        return { state: 'conflict', reason: 'The repository an earlier run created now belongs to a different account. Nothing was changed; finish by hand.' };
      }
    }
    // No stored id: a repository with this name is someone else's (never adopted by name).
    const name = params(ctx).repoName;
    const byName = await ctx.http.request({
      host: 'api.github.com', method: 'GET', path: `/repos/${enc(acct.accountLogin)}/${enc(name)}`, headers: githubHeaders(token), accept: [301, 404],
    });
    if (byName.status !== 404) {
      return {
        state: 'conflict',
        reason: `A repository named ${acct.accountLogin}/${name} already exists (or used to, and was renamed) and this setup has no record of creating it. If it is the right one — for example, created by an attempt whose reply was lost — check it and mark this step done by hand; otherwise approve the plan again and start with another name.`,
      };
    }
    return { state: 'absent' };
  },
  async run(ctx) {
    const acct = account(ctx);
    const name = params(ctx).repoName;
    const token = await installationToken(ctx.http, acct.installationId);
    const res = await ctx.http.request({
      host: 'api.github.com', method: 'POST', path: `/orgs/${enc(acct.accountLogin)}/repos`, headers: githubHeaders(token),
      body: { name, private: true, auto_init: true, description: 'Website — set up by ByteFlow Setup' },
      accept: [422],
    });
    if (res.status === 422) {
      throw new ConflictError(`GitHub refused to create ${acct.accountLogin}/${name}: the name is taken or not allowed there. Nothing was changed.`);
    }
    return repoResult(toRepo(res.body));
  },
};

// ---- github.grant-access ---------------------------------------------------------------

/** Is `user` a collaborator already? (Per user — no pagination limits.) */
async function isCollaborator(ctx: ProvisionContext, token: string, repo: Repo, user: string): Promise<boolean> {
  const res = await ctx.http.request({
    host: 'api.github.com', method: 'GET', path: `/repos/${enc(repo.owner)}/${enc(repo.name)}/collaborators/${enc(user)}`, headers: githubHeaders(token), accept: [404],
  });
  return res.status === 204;
}

/** Logins with a live (not expired) pending invitation. */
async function pendingInvites(ctx: ProvisionContext, token: string, repo: Repo): Promise<Set<string>> {
  const res = await ctx.http.request({
    host: 'api.github.com', method: 'GET', path: `/repos/${enc(repo.owner)}/${enc(repo.name)}/invitations?per_page=100`, headers: githubHeaders(token), accept: [404],
  });
  if (res.status === 404) throw notVisible(ctx);
  const list = Array.isArray(res.body) ? (res.body as Record<string, unknown>[]) : [];
  return new Set(
    list
      .filter((x) => x.expired !== true)
      .map((x) => (x.invitee as Record<string, unknown> | undefined)?.login)
      .filter((n): n is string => typeof n === 'string')
      .map((n) => n.toLowerCase()),
  );
}

export const grantAccess: Provisioner = {
  async check(ctx) {
    const { repo, token } = await targetRepo(ctx);
    const pending = await pendingInvites(ctx, token, repo);
    const result = { invited: [] as string[], added: [] as string[], alreadyCollaborators: [] as string[] };
    for (const user of params(ctx).collaborators) {
      if (pending.has(user.toLowerCase())) result.invited.push(user);
      else if (await isCollaborator(ctx, token, repo, user)) result.alreadyCollaborators.push(user);
      else return { state: 'absent' };
    }
    return { state: 'done', result };
  },
  async run(ctx) {
    const { repo, token } = await targetRepo(ctx);
    const pending = await pendingInvites(ctx, token, repo);
    const result = { invited: [] as string[], added: [] as string[], alreadyCollaborators: [] as string[] };
    let first = true;
    for (const user of params(ctx).collaborators) {
      if (pending.has(user.toLowerCase())) { result.invited.push(user); continue; } // never re-invite
      // Never PUT an existing collaborator: that would change (possibly lower) their access.
      if (await isCollaborator(ctx, token, repo, user)) { result.alreadyCollaborators.push(user); continue; }
      if (!first) await sleep(1000); // one at a time, ≥ 1 s apart
      first = false;
      const res = await ctx.http.request({
        host: 'api.github.com', method: 'PUT', path: `/repos/${enc(repo.owner)}/${enc(repo.name)}/collaborators/${enc(user)}`,
        headers: githubHeaders(token), body: { permission: params(ctx).permission },
      });
      (res.status === 204 ? result.added : result.invited).push(user);
    }
    return result;
  },
};

// ---- github.commit-briefing ------------------------------------------------------------

export const commitBriefing: Provisioner = {
  async check(ctx) {
    const { repo, token } = await targetRepo(ctx);
    const res = await ctx.http.request({
      host: 'api.github.com', method: 'GET', path: `/repos/${enc(repo.owner)}/${enc(repo.name)}/commits?sha=${enc(repo.defaultBranch)}&per_page=50`,
      headers: githubHeaders(token), accept: [409],
    });
    if (res.status === 409) throw notVisible(ctx); // still initialising
    const marker = briefingMarker(ctx.onboarding.id);
    const hit = (Array.isArray(res.body) ? (res.body as Record<string, unknown>[]) : []).find((c) =>
      String(((c.commit ?? {}) as Record<string, unknown>).message ?? '').includes(marker),
    );
    if (!hit || typeof hit.sha !== 'string') return { state: 'absent' };
    return {
      state: 'done',
      result: { commitSha: hit.sha, commitUrl: `${repo.htmlUrl}/commit/${hit.sha}`, files: renderBriefing(ctx.onboarding, ctx.clientName).map((f) => f.path) },
    };
  },
  async run(ctx) {
    const { repo, token } = await targetRepo(ctx);
    const h = githubHeaders(token);
    const base = `/repos/${enc(repo.owner)}/${enc(repo.name)}`;
    const files = renderBriefing(ctx.onboarding, ctx.clientName);
    // Never overwrite: if either file already exists (e.g. edited by the developers, or a
    // commit older than the marker search), stop for a person.
    for (const f of files) {
      const existing = await ctx.http.request({
        host: 'api.github.com', method: 'GET', path: `${base}/contents/${f.path.split('/').map(enc).join('/')}?ref=${enc(repo.defaultBranch)}`, headers: h, accept: [404],
      });
      if (existing.status !== 404) {
        throw new ConflictError(`${f.path} already exists in ${repo.fullName}; nothing was overwritten. Merge it by hand using the downloads, then mark this step done.`);
      }
    }
    const ref = await ctx.http.request({ host: 'api.github.com', method: 'GET', path: `${base}/git/ref/heads/${enc(repo.defaultBranch)}`, headers: h, accept: [404, 409] });
    if (ref.status !== 200) throw notVisible(ctx);
    const parentSha = (((ref.body ?? {}) as Record<string, unknown>).object as Record<string, unknown> | undefined)?.sha;
    if (typeof parentSha !== 'string' || !/^[0-9a-f]{40}$/.test(parentSha)) throw new PermanentError('GitHub returned a branch without a commit.');
    const parent = await ctx.http.request({ host: 'api.github.com', method: 'GET', path: `${base}/git/commits/${parentSha}`, headers: h });
    const baseTree = (((parent.body ?? {}) as Record<string, unknown>).tree as Record<string, unknown> | undefined)?.sha;
    if (typeof baseTree !== 'string') throw new PermanentError('GitHub returned a commit without a tree.');
    const tree = await ctx.http.request({
      host: 'api.github.com', method: 'POST', path: `${base}/git/trees`, headers: h,
      body: { base_tree: baseTree, tree: files.map((f) => ({ path: f.path, mode: '100644', type: 'blob', content: f.content })) },
    });
    const treeSha = ((tree.body ?? {}) as Record<string, unknown>).sha;
    const commit = await ctx.http.request({
      host: 'api.github.com', method: 'POST', path: `${base}/git/commits`, headers: h,
      body: { message: `Add project briefing files\n\n${briefingMarker(ctx.onboarding.id)}`, tree: treeSha, parents: [parentSha] },
    });
    const commitSha = ((commit.body ?? {}) as Record<string, unknown>).sha;
    if (typeof commitSha !== 'string') throw new PermanentError('GitHub didn’t return the new commit.');
    const moved = await ctx.http.request({
      host: 'api.github.com', method: 'PATCH', path: `${base}/git/refs/heads/${enc(repo.defaultBranch)}`, headers: h,
      body: { sha: commitSha, force: false }, accept: [409, 422],
    });
    if (moved.status !== 200) {
      const message = ctx.http.redact(String(((moved.body ?? {}) as Record<string, unknown>).message ?? ''));
      // Only a genuine race (someone pushed meanwhile) is retried, rebuilding on the new tip.
      if (/fast[- ]?forward/i.test(message)) throw new RetryableError('The branch moved while committing; retry builds on the new tip.', soon(2000));
      throw new PermanentError(`GitHub refused the commit to ${repo.defaultBranch}${message ? `: ${message}` : ''}. Branch protection or an organization rule may require a pull request — commit the files by hand using the downloads.`);
    }
    return { commitSha, commitUrl: `${repo.htmlUrl}/commit/${commitSha}`, files: files.map((f) => f.path) };
  },
};
