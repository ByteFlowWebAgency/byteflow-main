// The stage 2 executor (ONBOARD-11). Server only. One step per request, driven from the
// browser; no background work, queue or worker (S2.4). Every check below happens in order,
// each failure returns a specific refusal and NOTHING is called:
//   1 kill switch · 2 allow-list · 3 onboarding exists, client not deleted · 4 isApprovalValid
//   5 run + step state · 6 strict order · 7 connection connected (+ sandbox rule)
//   8 lock · 9 everything re-read and isApprovalValid checked AGAIN under the lock
// then check() (done → adopt; conflict → blocked; never overwrite) → run() → persist, with the
// lock released in `finally`. Every write to a run happens under the step lock (R1).
// Marking a step done by hand (S2.15) makes no outbound call, so it skips 1, 2, 6 and 7.

import {
  getEntity,
  listEntitiesBy,
  releaseStepLock,
  removeEntity,
  saveEntity,
  saveEntityIfUnchanged,
  stepLockBusy,
  tryAcquireStepLock,
} from '@/lib/internal-tools/storage/server';
import { isApprovalValid } from '../plan';
import {
  appendRunLog,
  byHandProblem,
  earlierResults,
  isActive,
  markByHand,
  newRun,
  replaceStep,
  runStepProblem,
  stopRun,
  supersedeRun,
  toolForExecutor,
  withCompletion,
} from '../run';
import type { ConnectableToolId, ConnectionAccount, Onboarding, ProvisioningRun, RunParams, RunStep, SetupPlan, StepResult, ToolConnection } from '../types';
import {
  accountAllowed,
  allowedCollaborators,
  isProvisioner,
  lockTtlMs,
  provisioningEnabled,
  STEP_DEADLINE_MS,
} from './config';
import { MODEL_VERSION, STARTER_MODEL } from '../contentfulModel';
import { suggestedRepoName } from '../howto';
import { contentfulAppId } from './contentful/auth';
import { githubAppSlug } from './github/auth';
import { createOutbound } from './http';
import { getProvisioner } from './registry';
import { ConflictError, PermanentError, RetryableError, RevokedError, type ProvisionContext } from './types';

if (typeof window !== 'undefined') {
  throw new Error('provision/executor.ts must never be imported from client code');
}

export interface Actor {
  email: string;
}

export type Refusal = { ok: false; status: 400 | 403 | 404 | 409 | 503; code: string; message: string };
export type Outcome<T> = { ok: true; value: T } | Refusal;

const refuse = (status: Refusal['status'], code: string, message: string): Refusal => ({ ok: false, status, code, message });

/** Log actor for writes nobody asked for (lazy reconcile on a page load). */
const SYSTEM = 'system';

class RunChangedError extends Error {}

/** Compare-and-set write of a run that already exists: throws RunChangedError if anyone
 * else wrote it since `previous` was read (phase 11 review: no silent overwrite). */
async function saveRun(next: ProvisioningRun, previous: ProvisioningRun): Promise<void> {
  const ok = await saveEntityIfUnchanged('provisioning_runs', next as unknown as Record<string, unknown>, previous.updatedAt);
  if (!ok) throw new RunChangedError('The setup run changed meanwhile (another tab or person). Reload and try again.');
}

interface Loaded {
  onboarding: Onboarding | null;
  clientName: string | null;
  plan: SetupPlan | null;
  runs: ProvisioningRun[];
  connections: ToolConnection[];
}

async function load(onboardingId: string): Promise<Loaded> {
  const onboarding = (await getEntity('onboardings', onboardingId)) as unknown as Onboarding | null;
  if (!onboarding) return { onboarding: null, clientName: null, plan: null, runs: [], connections: [] };
  const [org, plans, runs, connections] = await Promise.all([
    getEntity('organizations', onboarding.organizationId),
    listEntitiesBy('setup_plans', 'onboarding_id', onboardingId),
    listEntitiesBy('provisioning_runs', 'onboarding_id', onboardingId),
    listEntitiesBy('tool_connections', 'onboarding_id', onboardingId),
  ]);
  return {
    onboarding,
    clientName: org && typeof org.name === 'string' ? org.name : null,
    plan: ((plans as unknown as SetupPlan[])[0] ?? null),
    runs: runs as unknown as ProvisioningRun[],
    connections: connections as unknown as ToolConnection[],
  };
}

function approvalValid(l: Loaded): boolean {
  return Boolean(l.onboarding && l.plan && isApprovalValid(l.plan, l.onboarding));
}

/** The run belonging to the plan's current approval, if any. */
function currentRun(l: Loaded): ProvisioningRun | null {
  if (!l.plan?.approvedAt) return null;
  return l.runs.find((r) => r.planId === l.plan!.id && r.approvedAt === l.plan!.approvedAt) ?? null;
}

/**
 * Bring stored runs in line with the plan (R3, R4). Must be called under the lock. Stops
 * active runs whose approval is no longer valid, supersedes runs of earlier approvals, and
 * ensures a run exists for a valid approval. Returns the current run (or null).
 */
async function reconcileRunsLocked(l: Loaded, actor: string, now: string): Promise<ProvisioningRun | null> {
  const valid = approvalValid(l);
  const current = valid ? currentRun(l) : null;
  for (const run of l.runs) {
    if (!isActive(run) || run === current) continue;
    const next =
      valid && run.planId === l.plan!.id && run.approvedAt !== l.plan!.approvedAt
        ? supersedeRun(run, actor, now)
        : stopRun(
            run,
            'The setup plan changed after approval (tools or what a tool’s setup involves), so its approval was withdrawn. Nothing more runs; steps already done keep their results.',
            actor,
            now,
          );
    await saveRun(next, run);
    Object.assign(run, next);
  }
  if (!valid) return null;
  if (current) return current;
  // A run whose every step was skipped in review is complete at once.
  const created = withCompletion(newRun(l.plan!, crypto.randomUUID(), now, actor), actor, now);
  await saveEntity('provisioning_runs', created as unknown as Record<string, unknown>);
  l.runs.push(created);
  return created;
}

function runsNeedReconcile(l: Loaded): boolean {
  const valid = approvalValid(l);
  const current = valid ? currentRun(l) : null;
  if (valid && !current) return true;
  return l.runs.some((r) => isActive(r) && r !== current);
}

/** Run `fn` under the step lock; returns null if someone else holds it. */
async function withLock<T>(onboardingId: string, label: string, actor: string, fn: (holder: string) => Promise<T>): Promise<T | null> {
  const holder = await tryAcquireStepLock(onboardingId, label, actor, lockTtlMs());
  if (!holder) return null;
  try {
    return await fn(holder);
  } catch (e) {
    if (e instanceof RunChangedError) return refuse(409, 'CHANGED', e.message) as T;
    throw e;
  } finally {
    // A failed release must not replace the real outcome; the lock's TTL frees it anyway.
    await releaseStepLock(onboardingId, holder).catch(() => {});
  }
}

// ---- attach point ------------------------------------------------------------------------

/**
 * Called by the approval route after the approved plan is stored (STORE-ONLY: it only
 * writes the run record; nothing executes and nothing is contacted). Best effort: if the
 * lock is busy or this fails, the provision routes create the run lazily (R3).
 */
export async function ensureRunAfterApproval(onboardingId: string, actor: string): Promise<void> {
  await withLock(onboardingId, 'approval', actor, async () => {
    await reconcileRunsLocked(await load(onboardingId), actor, new Date().toISOString());
  });
}

// ---- read ----------------------------------------------------------------------------------

export type Availability = { automatic: true } | { automatic: false; reason: 'off' | 'not-allowed' | 'not-configured' };

export interface StepView extends RunStep {
  /** A provisioner exists and is configured for this step on this server. */
  provisioner: boolean;
  /** What a person must do before this step can run automatically, if anything. */
  waitingFor?: string;
}

export interface ProvisionView {
  run: (Omit<ProvisioningRun, 'steps'> & { steps: StepView[] }) | null;
  /** Earlier runs (stopped / superseded / complete), newest first, without their steps. */
  history: { id: string; status: ProvisioningRun['status']; approvedAt: string; createdAt: string; succeeded: number }[];
  availability: Availability;
  /** A step is executing right now (the lock is held). */
  busy: boolean;
  /** Approval currently valid (server's view — the browser may be stale). */
  approved: boolean;
  /** What the Start setup form and the connect card need (nothing secret). */
  options: {
    /** "https://github.com/apps/<slug>/installations/new", when the app is configured. */
    githubInstallUrl: string | null;
    /** Contentful app definition id, for the install deeplink (not a secret). */
    contentfulInstallUrl: string | null;
    /** GitHub accounts that may be invited (ONBOARDING_GITHUB_COLLABORATORS). */
    collaborators: string[];
    suggestedRepoName: string | null;
  };
  /** Connected account labels by tool, for instructions and the connect card. */
  accounts: Partial<Record<'github' | 'contentful', { label: string; status: ToolConnection['status'] }>>;
}

function waitingFor(executor: RunStep['executor'], connections: ToolConnection[]): string | undefined {
  const tool = toolForExecutor(executor);
  const c = connections.find((x) => x.toolId === tool);
  const where = tool === 'github' ? 'on their GitHub organization' : 'in their Contentful space';
  if (!c) return `Waiting: the client installs the ByteFlow Setup app ${where}, then you connect it.`;
  if (c.status === 'revoked') return `The client removed the ByteFlow Setup app ${where} — reconnect it.`;
  return undefined;
}

function availabilityFor(actor: Actor, run: ProvisioningRun | null, onboardingId: string): Availability {
  if (!provisioningEnabled()) return { automatic: false, reason: 'off' };
  if (!isProvisioner(actor.email)) return { automatic: false, reason: 'not-allowed' };
  const steps = run?.steps.filter((s) => s.status !== 'skipped') ?? [];
  if (steps.length > 0 && !steps.some((s) => getProvisioner(s.executor, onboardingId))) {
    return { automatic: false, reason: 'not-configured' };
  }
  return { automatic: true };
}

function view(l: Loaded, run: ProvisioningRun | null, actor: Actor, busy: boolean): ProvisionView {
  const onboardingId = l.onboarding!.id;
  return {
    run: run
      ? {
          ...run,
          steps: run.steps.map((s) => {
            const v: StepView = { ...s, provisioner: getProvisioner(s.executor, onboardingId) !== null };
            const w = waitingFor(s.executor, l.connections);
            if (w) v.waitingFor = w;
            return v;
          }),
        }
      : null,
    history: l.runs
      .filter((r) => r !== run)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((r) => ({
        id: r.id,
        status: r.status,
        approvedAt: r.approvedAt,
        createdAt: r.createdAt,
        succeeded: r.steps.filter((s) => s.status === 'succeeded').length,
      })),
    availability: availabilityFor(actor, run, onboardingId),
    busy,
    approved: approvalValid(l),
    options: {
      githubInstallUrl: githubAppSlug() ? `https://github.com/apps/${githubAppSlug()}/installations/new` : null,
      contentfulInstallUrl: contentfulAppId() ? `https://app.contentful.com/deeplink?link=apps&id=${encodeURIComponent(contentfulAppId()!)}` : null,
      collaborators: allowedCollaborators(),
      suggestedRepoName: suggestedRepoName(l.clientName),
    },
    accounts: Object.fromEntries(
      l.connections.map((c) => [
        c.toolId,
        { label: c.account.kind === 'github' ? c.account.accountLogin : c.account.spaceId, status: c.status },
      ]),
    ),
  };
}

/** GET: the run state for the Setup panel. Reconciles runs lazily when the lock is free. */
export async function getProvisionView(onboardingId: string, actor: Actor): Promise<Outcome<ProvisionView>> {
  let l = await load(onboardingId);
  if (!l.onboarding) return refuse(404, 'NOT_FOUND', 'No onboarding with that id.');
  if (runsNeedReconcile(l)) {
    await withLock(onboardingId, 'reconcile', SYSTEM, async () => {
      l = await load(onboardingId);
      await reconcileRunsLocked(l, SYSTEM, new Date().toISOString());
    });
    l = await load(onboardingId);
  }
  // With a valid approval: its run. Otherwise the most recent stopped run, so the Plan tab
  // can say what was already created before the approval was withdrawn.
  const run = approvalValid(l)
    ? currentRun(l)
    : ([...l.runs].filter((r) => r.status === 'stopped').sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] ?? null);
  return { ok: true, value: view(l, run, actor, await stepLockBusy(onboardingId)) };
}

// ---- shared checks -------------------------------------------------------------------------

/** Checks 3 and 4, plus a current run. Re-used before and under the lock. */
async function approvedRun(l: Loaded, actor: string): Promise<Outcome<ProvisioningRun>> {
  if (!l.onboarding) return refuse(404, 'NOT_FOUND', 'No onboarding with that id.');
  if (l.clientName === null) return refuse(409, 'CLIENT_DELETED', 'The CRM client of this onboarding was deleted.');
  if (!approvalValid(l)) {
    return refuse(409, 'NOT_APPROVED', 'The setup plan isn’t approved, or it changed since it was approved. Review and approve it again.');
  }
  const run = currentRun(l);
  if (!run) return refuse(409, 'NO_RUN', 'The setup run for this approval isn’t ready yet. Reload and try again.');
  void actor;
  return { ok: true, value: run };
}

/** Check 7: the step's connection, and the sandbox rule (S2.13). */
function connectionFor(l: Loaded, step: RunStep): Outcome<ToolConnection> {
  const tool = toolForExecutor(step.executor);
  const c = l.connections.find((x) => x.toolId === tool && x.status === 'connected');
  if (!c) return refuse(409, 'NOT_CONNECTED', waitingFor(step.executor, l.connections) ?? 'Connect the tool first.');
  const identifier = c.account.kind === 'github' ? c.account.accountLogin : c.account.spaceId;
  if (!accountAllowed(identifier)) {
    return refuse(403, 'NOT_SANDBOX', 'This server may only touch the practice (sandbox) accounts listed in its settings; this account is not one of them.');
  }
  return { ok: true, value: c };
}

// ---- start ---------------------------------------------------------------------------------

/** Start setup: freeze the parameters (phases 12–13 add them) and make the run active. */
export async function startRun(onboardingId: string, actor: Actor, params: RunParams): Promise<Outcome<ProvisionView>> {
  if (!provisioningEnabled()) return refuse(503, 'OFF', 'Automatic setup is off on this server. Finish the steps by hand.');
  if (!isProvisioner(actor.email)) return refuse(403, 'NOT_ALLOWED', 'You aren’t on the list of people who can run automatic setup.');
  // S2.10: only accounts from ONBOARDING_GITHUB_COLLABORATORS can be invited.
  const allowed = allowedCollaborators().map((c) => c.toLowerCase());
  const outside = (params.github?.collaborators ?? []).filter((c) => !allowed.includes(c.toLowerCase()));
  if (outside.length > 0) {
    return refuse(400, 'VALIDATION', `Only the GitHub accounts configured on this server can be invited; not: ${outside.join(', ')}.`);
  }
  const result = await withLock(onboardingId, 'start', actor.email, async () => {
    const l = await load(onboardingId);
    const now = new Date().toISOString();
    await reconcileRunsLocked(l, actor.email, now);
    const checked = await approvedRun(l, actor.email);
    if (!checked.ok) return checked;
    const run = checked.value;
    if (run.status !== 'ready') return refuse(409, 'ALREADY_STARTED', 'Setup has already started for this approval.');
    const runs = (id: string) => run.steps.some((x) => x.stepId === id && x.status !== 'skipped');
    const needsGithub = runs('github.create-repo') || runs('github.grant-access') || runs('claude-code.briefing-files');
    if (needsGithub && !params.github) return refuse(400, 'VALIDATION', 'Enter the repository name before starting.');
    // The content model is this server's, not the browser's: always the current starter model.
    if (runs('contentful.import-model')) params = { ...params, contentful: { modelVersion: MODEL_VERSION, contentTypeIds: STARTER_MODEL.map((t) => t.id) } };
    else delete params.contentful;
    if (runs('github.grant-access') && (params.github?.collaborators.length ?? 0) === 0) {
      return refuse(400, 'VALIDATION', 'Tick at least one developer to invite.');
    }
    const started = withCompletion(
      appendRunLog(
        { ...run, status: 'active', params, startedBy: actor.email, startedAt: now },
        { event: 'started', actor: actor.email, detail: describeParams(params) },
        now,
      ),
      actor.email,
      now,
    );
    await saveRun(started, run);
    return { ok: true as const, value: null };
  });
  if (result === null) return refuse(409, 'BUSY', 'A setup step is running right now. Try again in a moment.');
  if (!result.ok) return result;
  return getProvisionView(onboardingId, actor);
}

function describeParams(p: RunParams): string {
  const parts: string[] = [];
  if (p.github) {
    const who = p.github.collaborators.length > 0 ? `invite ${p.github.collaborators.join(', ')} (${p.github.permission})` : 'no invitations';
    parts.push(`repository ${p.github.repoName}, ${who}`);
  }
  if (p.contentful) parts.push(`content model ${p.contentful.modelVersion}: ${p.contentful.contentTypeIds.join(', ')}`);
  return parts.length > 0 ? `Setup started: ${parts.join('; ')}.` : 'Setup started.';
}

// ---- run one step --------------------------------------------------------------------------

export async function executeStep(onboardingId: string, stepId: string, actor: Actor): Promise<Outcome<ProvisionView>> {
  // 1, 2
  if (!provisioningEnabled()) return refuse(503, 'OFF', 'Automatic setup is off on this server. Finish the steps by hand.');
  if (!isProvisioner(actor.email)) return refuse(403, 'NOT_ALLOWED', 'You aren’t on the list of people who can run automatic setup.');

  // 3–7 before the lock (cheap refusals with nothing held).
  const pre = await preflight(await load(onboardingId), stepId, actor.email);
  if (!pre.ok) {
    if (pre.code === 'NOT_APPROVED') await getProvisionView(onboardingId, actor); // stops the run lazily
    return pre;
  }

  // 8
  const outcome = await withLock(onboardingId, stepId, actor.email, async () => {
    // 9: re-read everything; the approval and step state may have changed meanwhile.
    const l = await load(onboardingId);
    const now = () => new Date().toISOString();
    await reconcileRunsLocked(l, actor.email, now());
    const again = await preflight(l, stepId, actor.email);
    if (!again.ok) return again;
    const { run: run0, step: step0, connection, provisioner } = again.value;

    // Record the attempt BEFORE calling out, so a crash mid-step still leaves a trace.
    let step: RunStep = { ...step0, attempts: step0.attempts + 1, startedAt: now() };
    delete step.notBefore;
    let run = appendRunLog(replaceStep(run0, step), { event: 'attempt', actor: actor.email, stepId, detail: `Attempt ${step.attempts}` }, now());
    await saveRun(run, run0);
    const afterAttempt = run;

    const deadline = Date.now() + STEP_DEADLINE_MS;
    const http = createOutbound({ deadline });
    const ctx: ProvisionContext = {
      onboarding: l.onboarding!,
      clientName: l.clientName!,
      connection,
      run,
      stepId,
      executor: step.executor,
      params: run.params ?? {},
      earlier: earlierResults(run, stepId),
      previous: previousResults(l.runs, run.id, stepId),
      http,
      log: () => {},
      deadline,
    };

    let revoked: string | null = null;
    try {
      const checked = await provisioner.check(ctx);
      if (checked.state === 'done') {
        step = { ...step, status: 'succeeded', adopted: true, result: checked.result, finishedAt: now() };
        delete step.error;
        run = appendRunLog(replaceStep(run, step), { event: 'adopted', actor: actor.email, stepId, detail: 'Already done — adopted, nothing recreated.' }, now());
      } else if (checked.state === 'conflict') {
        step = { ...step, status: 'blocked', error: http.redact(checked.reason), finishedAt: now() };
        run = appendRunLog(replaceStep(run, step), { event: 'blocked', actor: actor.email, stepId, detail: http.redact(checked.reason) }, now());
      } else {
        const result = await provisioner.run(ctx);
        step = { ...step, status: 'succeeded', result, finishedAt: now() };
        delete step.error;
        delete step.adopted;
        run = appendRunLog(replaceStep(run, step), { event: 'succeeded', actor: actor.email, stepId }, now());
      }
    } catch (e) {
      const message = http.redact(e instanceof Error ? e.message : 'Unexpected error.');
      if (e instanceof ConflictError) {
        step = { ...step, status: 'blocked', error: message, finishedAt: now() };
        run = appendRunLog(replaceStep(run, step), { event: 'blocked', actor: actor.email, stepId, detail: message }, now());
      } else if (e instanceof RetryableError) {
        step = { ...step, status: 'retryable', error: message, finishedAt: now() };
        if (e.notBefore) step.notBefore = e.notBefore;
        run = appendRunLog(replaceStep(run, step), { event: 'retryable', actor: actor.email, stepId, detail: message }, now());
      } else {
        if (e instanceof RevokedError) revoked = message;
        const shown = e instanceof PermanentError || e instanceof RevokedError ? message : 'Unexpected error while running the step.';
        step = { ...step, status: 'failed', error: shown, finishedAt: now() };
        run = appendRunLog(replaceStep(run, step), { event: 'failed', actor: actor.email, stepId, detail: shown }, now());
      }
    }

    // Compare-and-set against the attempt record: if anyone else wrote the run meanwhile
    // (e.g. after this lock outlived its TTL), nothing is overwritten — Retry's check()
    // then decides what exists.
    run = withCompletion(run, actor.email, now());
    await saveRun(run, afterAttempt);
    if (revoked) {
      const c: ToolConnection = { ...connection, status: 'revoked', revokedAt: now(), revokedReason: revoked, updatedAt: now() };
      await saveEntity('tool_connections', c as unknown as Record<string, unknown>);
    }
    return { ok: true as const, value: null };
  });

  if (outcome === null) return refuse(409, 'BUSY', 'A setup step is running right now. Try again in a moment.');
  if (!outcome.ok) return outcome;
  return getProvisionView(onboardingId, actor);
}

/** This step's results from EARLIER runs of the onboarding (stopped / superseded /
 * complete), newest first — what a real check() may use to prove a resource is ours after
 * a re-approval, instead of recreating it. */
function previousResults(runs: ProvisioningRun[], currentRunId: string, stepId: string): StepResult[] {
  return runs
    .filter((r) => r.id !== currentRunId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((r) => r.steps.find((s) => s.stepId === stepId)?.result)
    .filter((x): x is StepResult => Boolean(x));
}

async function preflight(l: Loaded, stepId: string, actor: string) {
  const checked = await approvedRun(l, actor);
  if (!checked.ok) return checked;
  const run = checked.value;
  // 5, 6
  const problem = runStepProblem(run, stepId, new Date().toISOString());
  if (problem) return refuse(409, 'STEP_NOT_RUNNABLE', problem);
  const step = run.steps.find((s) => s.stepId === stepId)!;
  // 7
  const conn = connectionFor(l, step);
  if (!conn.ok) return conn;
  const provisioner = getProvisioner(step.executor, l.onboarding!.id);
  if (!provisioner) return refuse(409, 'NO_PROVISIONER', 'This step can’t run automatically on this server yet — do it by hand.');
  return { ok: true as const, value: { run, step, connection: conn.value, provisioner } };
}

// ---- connections (ONBOARD-12) ----------------------------------------------------------------

/** The account a connection points at (what must not silently change mid-run). */
function accountKey(a: ConnectionAccount): string {
  return a.kind === 'github' ? `github:${a.accountId}` : `contentful:${a.spaceId}/${a.environmentId}`;
}

/**
 * Store a verified connection under the step lock (so it can't race a step marking the old
 * one revoked). Switching to a DIFFERENT account is refused while the current approval's
 * run has already done work with that tool: later steps would act on the wrong account.
 */
export async function saveConnection(onboardingId: string, account: ConnectionAccount, actor: Actor): Promise<Outcome<ToolConnection>> {
  const toolId = account.kind;
  const result = await withLock(onboardingId, 'connect', actor.email, async () => {
    const l = await load(onboardingId);
    if (!l.onboarding) return refuse(404, 'NOT_FOUND', 'No onboarding with that id.');
    const existing = l.connections.find((c) => c.toolId === toolId);
    const switching = existing && accountKey(existing.account) !== accountKey(account);
    const workDone = l.runs.some(
      (r) => isActive(r) && r.steps.some((s) => toolForExecutor(s.executor) === toolId && (s.attempts > 0 || s.status === 'succeeded')),
    );
    if (switching && workDone) {
      return refuse(409, 'ACCOUNT_CHANGE', 'This setup already did work in the connected account. Switching to another account mid-run isn’t allowed — change the plan and approve again first.');
    }
    const now = new Date().toISOString();
    const record: ToolConnection = {
      id: existing?.id ?? crypto.randomUUID(),
      onboardingId,
      toolId,
      status: 'connected',
      account,
      connectedBy: actor.email,
      connectedAt: now,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    await saveEntity('tool_connections', record as unknown as Record<string, unknown>);
    return { ok: true as const, value: record };
  });
  return result ?? refuse(409, 'BUSY', 'A setup step is running right now. Try again in a moment.');
}

/** What the client (or Tyrone) must remove on the vendor's side after a disconnect. */
export const DISCONNECT_INSTRUCTIONS: Record<ConnectableToolId, string> = {
  github: 'Ask the client to uninstall ByteFlow Setup: their GitHub organization → Settings → GitHub Apps → ByteFlow Setup → Configure → Uninstall. The repository, invitations and commits stay as they are.',
  contentful: 'Ask the client’s admin to uninstall ByteFlow Setup: their Contentful space → Apps → Installed apps → ByteFlow Setup → Uninstall. The content types stay as they are.',
};

/**
 * Disconnect (ONBOARD-14): remove this app's connection record — nothing in the client's
 * account is touched and run history is kept. Under the step lock, so it can't race a step.
 */
export async function disconnect(onboardingId: string, toolId: ConnectableToolId, actor: Actor): Promise<Outcome<{ instructions: string }>> {
  const result = await withLock(onboardingId, 'disconnect', actor.email, async () => {
    const l = await load(onboardingId);
    if (!l.onboarding) return refuse(404, 'NOT_FOUND', 'No onboarding with that id.');
    const existing = l.connections.find((c) => c.toolId === toolId);
    if (!existing) return refuse(404, 'NOT_CONNECTED', 'That tool isn’t connected.');
    await removeEntity('tool_connections', existing.id);
    return { ok: true as const, value: { instructions: DISCONNECT_INSTRUCTIONS[toolId] } };
  });
  return result ?? refuse(409, 'BUSY', 'A setup step is running right now. Try again in a moment.');
}

// ---- by hand -------------------------------------------------------------------------------

export async function markStepByHand(onboardingId: string, stepId: string, actor: Actor): Promise<Outcome<ProvisionView>> {
  const pre = await approvedRun(await load(onboardingId), actor.email);
  if (!pre.ok && pre.code !== 'NO_RUN') {
    if (pre.code === 'NOT_APPROVED') await getProvisionView(onboardingId, actor);
    return pre;
  }
  const outcome = await withLock(onboardingId, stepId, actor.email, async () => {
    const l = await load(onboardingId);
    const now = new Date().toISOString();
    await reconcileRunsLocked(l, actor.email, now);
    const checked = await approvedRun(l, actor.email);
    if (!checked.ok) return checked;
    const problem = byHandProblem(checked.value, stepId);
    if (problem) return refuse(409, 'STEP_NOT_OPEN', problem);
    const run = withCompletion(markByHand(checked.value, stepId, l.onboarding!, actor.email, now), actor.email, now);
    await saveRun(run, checked.value);
    return { ok: true as const, value: null };
  });
  if (outcome === null) return refuse(409, 'BUSY', 'A setup step is running right now. Try again in a moment.');
  if (!outcome.ok) return outcome;
  return getProvisionView(onboardingId, actor);
}
