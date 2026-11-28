// Provisioning run state (ONBOARD-11) — PURE functions, no I/O, safe in the browser. The
// server executor (provision/executor.ts) is the only writer; it calls these under the step
// lock. Keeping the rules here makes them testable without a server and lets the Setup
// panel explain a refusal in the same words.

import { stepDependencies } from './plan';
import type {
  ConnectableToolId,
  ExecutorKey,
  Onboarding,
  ProvisioningRun,
  RunLogEntry,
  RunStep,
  SetupPlan,
  StepStatus,
} from './types';

/** Step states that count as finished for ordering and completion. */
export const FINISHED: readonly StepStatus[] = ['succeeded', 'done-by-hand', 'skipped'];
/** Step states a person (or Retry) may still act on. */
export const OPEN: readonly StepStatus[] = ['pending', 'retryable', 'failed', 'blocked', 'by-hand-required'];

/** Which vendor connection a provisioner uses. */
export function toolForExecutor(executor: ExecutorKey): ConnectableToolId {
  return executor.startsWith('github.') ? 'github' : 'contentful';
}

/** Append, server-stamped, never earlier than the previous entry (monotonic). */
export function appendRunLog(run: ProvisioningRun, entry: Omit<RunLogEntry, 'at'>, now: string): ProvisioningRun {
  const last = run.log.at(-1);
  const at = last && now < last.at ? last.at : now;
  const clean: RunLogEntry = { at, event: entry.event, actor: entry.actor };
  if (entry.stepId) clean.stepId = entry.stepId;
  if (entry.detail) clean.detail = entry.detail.slice(0, 1000);
  return { ...run, log: [...run.log, clean], updatedAt: now };
}

/** The run for an approved plan: every step pending, review-skipped steps skipped. */
export function newRun(plan: SetupPlan, id: string, now: string, actor: string): ProvisioningRun {
  const steps: RunStep[] = plan.steps.map((s) => ({
    stepId: s.id,
    executor: s.executor,
    status: s.skipped ? 'skipped' : 'pending',
    attempts: 0,
  }));
  const skipped = steps.filter((s) => s.status === 'skipped').length;
  return {
    id,
    onboardingId: plan.onboardingId,
    planId: plan.id,
    approvedAt: plan.approvedAt!,
    approvedBy: plan.approvedBy!,
    basedOn: plan.basedOn,
    status: 'ready',
    steps,
    log: [{ at: now, event: 'created', actor, detail: `${steps.length - skipped} step(s) to run, ${skipped} skipped` }],
    createdAt: now,
    updatedAt: now,
  };
}

export function isActive(run: ProvisioningRun): boolean {
  return run.status === 'ready' || run.status === 'active';
}

/** Stop a run whose approval is no longer valid; succeeded steps keep their results. */
export function stopRun(run: ProvisioningRun, reason: string, actor: string, now: string): ProvisioningRun {
  return appendRunLog({ ...run, status: 'stopped' }, { event: 'stopped', actor, detail: reason }, now);
}

export function supersedeRun(run: ProvisioningRun, actor: string, now: string): ProvisioningRun {
  return appendRunLog(
    { ...run, status: 'superseded' },
    { event: 'superseded', actor, detail: 'The plan was approved again; a new run replaces this one.' },
    now,
  );
}

/** Mark the run complete when every step is finished. */
export function withCompletion(run: ProvisioningRun, actor: string, now: string): ProvisioningRun {
  if (!isActive(run) || !run.steps.every((s) => FINISHED.includes(s.status))) return run;
  return appendRunLog({ ...run, status: 'complete' }, { event: 'completed', actor, detail: 'Every step is done.' }, now);
}

export function replaceStep(run: ProvisioningRun, step: RunStep): ProvisioningRun {
  return { ...run, steps: run.steps.map((s) => (s.stepId === step.stepId ? step : s)) };
}

/**
 * Why this step can't run automatically right now, in plain words (null = it may, as far as
 * run state goes). Order is strict: every earlier step must be finished.
 */
export function runStepProblem(run: ProvisioningRun, stepId: string, now: string): string | null {
  if (run.status === 'ready') return 'Start setup first.';
  if (run.status !== 'active') return `This setup run is ${run.status}; nothing more runs in it.`;
  const index = run.steps.findIndex((s) => s.stepId === stepId);
  if (index === -1) return 'That step is not in this setup run.';
  const step = run.steps[index];
  if (step.status === 'skipped') return 'That step was skipped in review.';
  if (step.status === 'succeeded' || step.status === 'done-by-hand') return 'That step is already done.';
  if (step.status === 'by-hand-required') {
    return 'A step it relies on was done by hand, so this one must be done by hand too.';
  }
  if (step.status === 'retryable' && step.notBefore && step.notBefore > now) {
    return `Too soon to retry — wait until ${step.notBefore}.`;
  }
  const blocker = run.steps.slice(0, index).find((s) => !FINISHED.includes(s.status));
  if (blocker) return 'Earlier steps must finish first (steps run in order).';
  return null;
}

/** Why this step can't be marked done by hand (null = it can). */
export function byHandProblem(run: ProvisioningRun, stepId: string): string | null {
  if (!isActive(run)) return `This setup run is ${run.status}; nothing more changes in it.`;
  const step = run.steps.find((s) => s.stepId === stepId);
  if (!step) return 'That step is not in this setup run.';
  if (step.status === 'skipped') return 'That step was skipped in review.';
  if (step.status === 'succeeded' || step.status === 'done-by-hand') return 'That step is already done.';
  return null;
}

/**
 * Mark a step done by hand (S2.15). Steps that rely on it (same tool, later; or tools that
 * `need` its tool) and haven't finished become "by-hand-required": the app can't use a
 * result it didn't produce. No outbound call is involved.
 */
export function markByHand(
  run: ProvisioningRun,
  stepId: string,
  onboarding: Pick<Onboarding, 'tools'>,
  actor: string,
  now: string,
): ProvisioningRun {
  const dependants = new Set(
    run.steps.filter((s) => stepDependencies(s.stepId, onboarding).includes(stepId)).map((s) => s.stepId),
  );
  const steps = run.steps.map((s): RunStep => {
    if (s.stepId === stepId) {
      const done: RunStep = { ...s, status: 'done-by-hand', doneBy: actor, finishedAt: now };
      delete done.error;
      delete done.notBefore;
      return done;
    }
    if (dependants.has(s.stepId) && OPEN.includes(s.status)) return { ...s, status: 'by-hand-required' };
    return s;
  });
  const moved = [...dependants].filter((id) => steps.find((s) => s.stepId === id)?.status === 'by-hand-required');
  return appendRunLog(
    { ...run, steps },
    {
      event: 'by-hand',
      actor,
      stepId,
      detail: moved.length > 0 ? `Done by hand. Now also by hand: ${moved.join(', ')}.` : 'Done by hand.',
    },
    now,
  );
}

/** Results of the finished steps before `stepId`, by step id (for the provisioner ctx). */
export function earlierResults(run: ProvisioningRun, stepId: string): Record<string, NonNullable<RunStep['result']>> {
  const out: Record<string, NonNullable<RunStep['result']>> = {};
  for (const s of run.steps) {
    if (s.stepId === stepId) break;
    if (s.result) out[s.stepId] = s.result;
  }
  return out;
}
