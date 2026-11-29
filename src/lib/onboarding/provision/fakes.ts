// TEST-ONLY fake provisioners (ONBOARD-11 task 8). They make no outbound call and can't be
// enabled in a production build: registry.ts only consults them when NODE_ENV isn't
// "production" AND ONBOARDING_FAKE_CONFIG names a JSON file. Behaviour is chosen per
// onboarding and executor in that file, so one dev server can run every gate scenario:
//   { "<onboardingId>|*": { "<executorKey>|*": "ok" | "fail-once" | "fail-permanent"
//                                         | "exists-ours" | "exists-not-ours" | "slow" } }
// Every check()/run() call is appended to ONBOARDING_FAKE_LOG (one JSON line) so tests can
// prove "called exactly once". Created resources are remembered in ONBOARDING_FAKE_STATE so
// a step interrupted by a server kill is adopted by check() after a restart.

import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { STEP_RESULT_KEYS, type ExecutorKey, type StepResult } from '../types';
import { PermanentError, RetryableError, type CheckOutcome, type Provisioner, type ProvisionContext } from './types';

if (typeof window !== 'undefined') {
  throw new Error('provision/fakes.ts must never be imported from client code');
}

export const FAKE_BEHAVIOURS = ['ok', 'fail-once', 'fail-permanent', 'exists-ours', 'exists-not-ours', 'slow'] as const;
export type FakeBehaviour = (typeof FAKE_BEHAVIOURS)[number];

function readJson(path: string | undefined): Record<string, unknown> {
  if (!path || !existsSync(path)) return {};
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** The configured behaviour for this onboarding and executor, or null (no fake). */
export function fakeBehaviour(onboardingId: string, executor: ExecutorKey): FakeBehaviour | null {
  const config = readJson(process.env.ONBOARDING_FAKE_CONFIG);
  const forOnb = (config[onboardingId] ?? config['*']) as Record<string, string> | undefined;
  const b = forOnb?.[executor] ?? forOnb?.['*'];
  return (FAKE_BEHAVIOURS as readonly string[]).includes(b ?? '') ? (b as FakeBehaviour) : null;
}

function record(ctx: ProvisionContext, call: 'check' | 'run', behaviour: FakeBehaviour) {
  const log = process.env.ONBOARDING_FAKE_LOG;
  if (log) {
    appendFileSync(log, `${JSON.stringify({ at: new Date().toISOString(), onboardingId: ctx.onboarding.id, executor: ctx.executor, call, behaviour })}\n`);
  }
}

const stateKey = (ctx: ProvisionContext) => `${ctx.onboarding.id}|${ctx.executor}`;

function getState(ctx: ProvisionContext): Record<string, unknown> | undefined {
  return readJson(process.env.ONBOARDING_FAKE_STATE)[stateKey(ctx)] as Record<string, unknown> | undefined;
}

function setState(ctx: ProvisionContext, value: Record<string, unknown>) {
  const path = process.env.ONBOARDING_FAKE_STATE;
  if (!path) return;
  const all = readJson(path);
  all[stateKey(ctx)] = { ...(all[stateKey(ctx)] as object | undefined), ...value };
  writeFileSync(path, JSON.stringify(all));
}

/** A result using only the keys the executor may store. */
function fakeResult(executor: ExecutorKey, onboardingId: string): StepResult {
  const short = onboardingId.slice(0, 8);
  const values: Record<string, string | number | string[]> = {
    repositoryId: 1000 + parseInt(short.slice(0, 4), 16),
    fullName: `qa-sandbox-org/fake-${short}`,
    htmlUrl: `https://example.invalid/fake-${short}`,
    defaultBranch: 'main',
    invited: ['fake-developer'],
    added: [],
    alreadyCollaborators: [],
    commitSha: `fake${short}`,
    commitUrl: `https://example.invalid/fake-${short}/commit`,
    files: ['CLAUDE.md', 'docs/PROJECT.md'],
    spaceId: 'qasandboxspace',
    environmentId: 'master',
    created: ['page'],
    adopted: [],
  };
  return Object.fromEntries(STEP_RESULT_KEYS[executor].map((k) => [k, values[k]]));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function fakeProvisioner(behaviour: FakeBehaviour): Provisioner {
  return {
    async check(ctx): Promise<CheckOutcome> {
      record(ctx, 'check', behaviour);
      if (behaviour === 'exists-ours') return { state: 'done', result: fakeResult(ctx.executor, ctx.onboarding.id) };
      if (behaviour === 'exists-not-ours') {
        return { state: 'conflict', reason: 'Something with that name already exists in the client account and was not created by ByteFlow Setup. Nothing was changed.' };
      }
      const state = getState(ctx);
      return state?.created ? { state: 'done', result: state.result as StepResult } : { state: 'absent' };
    },
    async run(ctx): Promise<StepResult> {
      record(ctx, 'run', behaviour);
      const result = fakeResult(ctx.executor, ctx.onboarding.id);
      if (behaviour === 'fail-permanent') throw new PermanentError('The fake provisioner refused this step (permanent failure).');
      if (behaviour === 'fail-once' && !getState(ctx)?.failedOnce) {
        setState(ctx, { failedOnce: true });
        throw new RetryableError('The fake provisioner failed once (retryable).', new Date(Date.now() + 1000).toISOString());
      }
      if (behaviour === 'slow') {
        // The resource "exists" before the step finishes — a server killed now leaves it
        // behind, and the next attempt's check() must adopt it.
        setState(ctx, { created: true, result });
        await sleep(Number(process.env.ONBOARDING_FAKE_SLOW_MS) || 3000);
        return result;
      }
      setState(ctx, { created: true, result });
      return result;
    },
  };
}
