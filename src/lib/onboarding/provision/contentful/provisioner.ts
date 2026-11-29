// Contentful connect check and the content-model provisioner (ONBOARD-13 tasks 3 and 6).
// Server only. For each starter content type, in order:
//   absent → PUT it, then publish it;
//   present, identical fields → adopt (publish it if it was left unpublished — identical
//     means it's exactly what this setup creates);
//   present but different → CONFLICT: the client may have changed it; never overwrite.
// A 409 VersionMismatch means re-read and decide again (never force). Requests go one at a
// time and well under the plan's rate limit; a 429 is handled by http.ts (reset header).

import { contentTypeBody, MODEL_VERSION, STARTER_MODEL, type ModelContentType } from '../../contentfulModel';
import type { Outbound } from '../http';
import { ConflictError, PermanentError, RetryableError, type CheckOutcome, type Provisioner, type ProvisionContext } from '../types';
import { appAccessToken, cmaHeaders, contentfulAppId } from './auth';

if (typeof window !== 'undefined') {
  throw new Error('provision/contentful/provisioner.ts must never be imported from client code');
}

const enc = encodeURIComponent;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** ≤ ~6 requests/second (Free allows 7). */
const PACE_MS = 170;

// ---- connect -------------------------------------------------------------------------------

export type ContentfulLookup = { ok: true; label: string; spaceName: string | null } | { ok: false; reason: string };

/** Prove the app is installed (the token exchange succeeds) and the environment is ready. */
export async function checkSpace(http: Outbound, spaceId: string, environmentId: string): Promise<ContentfulLookup> {
  let token: string;
  try {
    token = await appAccessToken(http, spaceId, environmentId);
  } catch (e) {
    if (e instanceof Error && e.name === 'RevokedError') {
      return { ok: false, reason: `ByteFlow Setup isn’t installed in space ${spaceId} (environment ${environmentId}) yet — or this server's app definition id is wrong. Send the client's admin the install link, then check again.` };
    }
    throw e;
  }
  const env = await http.request({
    host: 'api.contentful.com', method: 'GET', path: `/spaces/${enc(spaceId)}/environments/${enc(environmentId)}`, headers: cmaHeaders(token), accept: [404],
  });
  if (env.status === 404) return { ok: false, reason: `Space ${spaceId} has no environment called “${environmentId}”.` };
  const b = (env.body ?? {}) as Record<string, unknown>;
  const status = ((((b.sys ?? {}) as Record<string, unknown>).status ?? {}) as Record<string, unknown>).sys as Record<string, unknown> | undefined;
  if (status?.id && status.id !== 'ready') return { ok: false, reason: `Environment “${environmentId}” isn’t ready (status: ${String(status.id)}).` };
  // The space's own name, so Tyrone can tell WHICH client's space this is (best effort: an
  // app token may not be allowed to read it).
  const space = await http.request({ host: 'api.contentful.com', method: 'GET', path: `/spaces/${enc(spaceId)}`, headers: cmaHeaders(token), accept: [401, 403, 404] });
  const spaceName = space.status === 200 && typeof (space.body as Record<string, unknown>)?.name === 'string' ? String((space.body as Record<string, unknown>).name).slice(0, 150) : null;
  return { ok: true, label: spaceName ?? (typeof b.name === 'string' ? b.name : environmentId), spaceName };
}

// ---- comparing content types ------------------------------------------------------------------

function normField(x: Record<string, unknown>) {
  const items = x.items as Record<string, unknown> | undefined;
  return {
    id: x.id, name: x.name, type: x.type, required: Boolean(x.required), localized: Boolean(x.localized),
    linkType: x.linkType ?? null,
    items: items ? { type: items.type, linkType: items.linkType ?? null, validations: items.validations ?? [] } : null,
    validations: x.validations ?? [], defaultValue: x.defaultValue ?? null,
    disabled: Boolean(x.disabled), omitted: Boolean(x.omitted),
  };
}

/** Same name, description, display field and fields (id, name, type, required, localized,
 * link types, validations, default values). Anything else the client changed — even in an
 * unpublished draft — makes it "different": a conflict, never published or overwritten. */
export function sameContentType(stored: Record<string, unknown>, wanted: ModelContentType): boolean {
  const fields = Array.isArray(stored.fields) ? (stored.fields as Record<string, unknown>[]) : [];
  const want = contentTypeBody(wanted);
  return (
    stored.name === want.name &&
    (stored.description ?? '') === want.description &&
    stored.displayField === want.displayField &&
    JSON.stringify(fields.map(normField)) === JSON.stringify(want.fields.map((x) => normField(x as unknown as Record<string, unknown>)))
  );
}

function sysOf(body: unknown) {
  const sys = (((body ?? {}) as Record<string, unknown>).sys ?? {}) as Record<string, unknown>;
  return { version: typeof sys.version === 'number' ? sys.version : 0, publishedVersion: typeof sys.publishedVersion === 'number' ? sys.publishedVersion : null };
}
/** Published, with no unpublished changes. */
const isPublished = (s: { version: number; publishedVersion: number | null }) => s.publishedVersion !== null && s.version === s.publishedVersion + 1;

function account(ctx: ProvisionContext) {
  if (ctx.connection.account.kind !== 'contentful') throw new PermanentError('This step needs a Contentful connection.');
  // The connection was proven with this app definition: if the server's id differs now, it's
  // our configuration, not the client revoking — never mark their connection revoked for it.
  if (contentfulAppId() !== ctx.connection.account.appDefinitionId) {
    throw new PermanentError('This server’s Contentful app definition id differs from the one the space was connected with. Fix the server setting (or reconnect); nothing was changed.');
  }
  return ctx.connection.account;
}

function wantedTypes(ctx: ProvisionContext): ModelContentType[] {
  const p = ctx.params.contentful;
  if (!p) throw new PermanentError('Start setup did not record the content model to set up.');
  if (p.modelVersion !== MODEL_VERSION) throw new PermanentError(`This server's starter model is ${MODEL_VERSION}, but the run froze ${p.modelVersion}. Approve and start again.`);
  return p.contentTypeIds.map((id) => {
    const t = STARTER_MODEL.find((x) => x.id === id);
    if (!t) throw new PermanentError(`Unknown content type in the run: ${id}.`);
    return t;
  });
}

async function readType(ctx: ProvisionContext, token: string, base: string, id: string) {
  const res = await ctx.http.request({ host: 'api.contentful.com', method: 'GET', path: `${base}/content_types/${enc(id)}`, headers: cmaHeaders(token), accept: [404] });
  await sleep(PACE_MS);
  return res.status === 404 ? null : (res.body as Record<string, unknown>);
}

async function publish(ctx: ProvisionContext, token: string, base: string, id: string, version: number) {
  const res = await ctx.http.request({
    host: 'api.contentful.com', method: 'PUT', path: `${base}/content_types/${enc(id)}/published`,
    headers: cmaHeaders(token, { 'x-contentful-version': String(version) }), accept: [409],
  });
  await sleep(PACE_MS);
  return res.status !== 409;
}

// ---- the provisioner ---------------------------------------------------------------------------

export const contentModel: Provisioner = {
  async check(ctx): Promise<CheckOutcome> {
    const acct = account(ctx);
    const token = await appAccessToken(ctx.http, acct.spaceId, acct.environmentId);
    const base = `/spaces/${enc(acct.spaceId)}/environments/${enc(acct.environmentId)}`;
    const adopted: string[] = [];
    let missing = false;
    for (const t of wantedTypes(ctx)) {
      const stored = await readType(ctx, token, base, t.id);
      if (!stored) { missing = true; continue; }
      if (!sameContentType(stored, t)) {
        return { state: 'conflict', reason: `Content type “${t.id}” already exists in the client's space and differs from the starter model. Nothing was changed — compare it by hand.` };
      }
      if (!isPublished(sysOf(stored))) { missing = true; continue; }
      adopted.push(t.id);
    }
    if (missing) return { state: 'absent' };
    return { state: 'done', result: { spaceId: acct.spaceId, environmentId: acct.environmentId, created: [], adopted } };
  },
  async run(ctx) {
    const acct = account(ctx);
    const token = await appAccessToken(ctx.http, acct.spaceId, acct.environmentId);
    const base = `/spaces/${enc(acct.spaceId)}/environments/${enc(acct.environmentId)}`;
    // Read the environment once before the first write.
    const env = await ctx.http.request({ host: 'api.contentful.com', method: 'GET', path: base, headers: cmaHeaders(token) });
    await sleep(PACE_MS);
    const envStatus = ((((((env.body ?? {}) as Record<string, unknown>).sys ?? {}) as Record<string, unknown>).status ?? {}) as Record<string, unknown>).sys as Record<string, unknown> | undefined;
    if (envStatus?.id && envStatus.id !== 'ready') throw new RetryableError('The Contentful environment isn’t ready yet.', new Date(Date.now() + 10000).toISOString());
    const created: string[] = [];
    const adopted: string[] = [];
    for (const t of wantedTypes(ctx)) {
      // Up to two passes: a 409 VersionMismatch means someone changed it — re-read, decide again.
      let done = false;
      for (let pass = 0; pass < 2 && !done; pass++) {
        const stored = await readType(ctx, token, base, t.id);
        if (stored && !sameContentType(stored, t)) {
          throw new ConflictError(`Content type “${t.id}” already exists in the client's space and differs from the starter model. Nothing was overwritten.`);
        }
        let sys = stored ? sysOf(stored) : null;
        if (!stored) {
          const put = await ctx.http.request({
            host: 'api.contentful.com', method: 'PUT', path: `${base}/content_types/${enc(t.id)}`, headers: cmaHeaders(token),
            body: contentTypeBody(t), accept: [409, 422],
          });
          await sleep(PACE_MS);
          if (put.status === 409) continue; // created meanwhile — re-read
          if (put.status === 422) throw new PermanentError(`Contentful refused content type “${t.id}” (validation). The plan's content-type limit may be reached.`);
          sys = sysOf(put.body);
          created.push(t.id);
        } else if (isPublished(sys!)) {
          adopted.push(t.id);
          done = true;
          continue;
        } else {
          adopted.push(t.id);
        }
        if (!(await publish(ctx, token, base, t.id, sys!.version))) continue; // VersionMismatch — re-read
        done = true;
      }
      if (!done) throw new RetryableError(`Content type “${t.id}” kept changing while publishing; retry checks again.`, new Date(Date.now() + 5000).toISOString());
    }
    return { spaceId: acct.spaceId, environmentId: acct.environmentId, created, adopted: adopted.filter((x) => !created.includes(x)) };
  },
};
