// Setup plan — DRY RUN ONLY (ONBOARD-07). From an onboarding's selected tools and their
// snapshotted modes, write out exactly what stage 2 WOULD do. Pure functions, no I/O: the
// same onboarding record always yields the same plan (deterministic), and nothing here can
// execute anything or contact any third-party service.
//
// Which actions become PLAN STEPS (the app would run them) vs CHECKLIST ITEMS (a person
// does them, tracked as workflow items with source "plan"):
//   - tool mode "manual"                      → every action is a checklist item;
//   - an action marked humanOnly (any mode)   → checklist item (the manual part of an
//                                               assisted tool, e.g. accepting an invite);
//   - otherwise (automated / assisted modes)  → plan step.
// Steps and items keep registry order: tools in the onboarding's order, actions in the
// registry's order.

import { getTool, TOOL_REGISTRY, type PlanActionDef } from './tools';
import type {
  Onboarding,
  PlanLogEntry,
  PlanStep,
  SelectedTool,
  SetupPlan,
  WorkflowItem,
} from './types';

export const CHECKLIST_PHASE = 'Manual steps';

/** Short stable hash (djb2) — enough to notice that a tool's registry actions changed. */
function hash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/**
 * Canonical fingerprint of what a plan is built from: each selected tool, its snapshotted
 * mode, AND a hash of that tool's registry planActions — so a deploy that changes what a
 * tool's setup involves (new action, a step becoming sensitive or person-only) also counts
 * as "the plan no longer matches" and withdraws an approval. Stored as the plan's `basedOn`.
 */
export function toolsFingerprint(tools: readonly SelectedTool[]): string {
  return [...tools]
    .map((t) => `${t.toolId}:${t.mode}:${hash(JSON.stringify(getTool(t.toolId)?.planActions ?? null))}`)
    .sort()
    .join(',');
}

function isChecklist(mode: SelectedTool['mode'], action: PlanActionDef): boolean {
  return mode === 'manual' || action.humanOnly === true;
}

/** Every action of every selected tool, with the tool and its snapshotted mode. */
function selectedActions(onboarding: Pick<Onboarding, 'tools'>) {
  return onboarding.tools.flatMap((selected) => {
    const tool = getTool(selected.toolId);
    // A tool no longer in the registry contributes nothing (it can't be planned).
    if (!tool) return [];
    return tool.planActions.map((action) => ({ selected, tool, action }));
  });
}

/** The steps stage 2 would run, in order. Fresh steps are neither skipped nor removed. */
export function buildPlanSteps(onboarding: Pick<Onboarding, 'tools'>): PlanStep[] {
  return selectedActions(onboarding)
    .filter(({ selected, action }) => !isChecklist(selected.mode, action))
    .map(({ selected, action }) => ({
      id: `${selected.toolId}.${action.key}`,
      toolId: selected.toolId,
      action: action.action,
      mode: selected.mode,
      touches: action.touches,
      sensitive: action.sensitive,
      skipped: false,
    }));
}

/** The checklist items the plan adds to the workflow, keyed `plan.<toolId>.<action key>`. */
export function plannedChecklist(onboarding: Pick<Onboarding, 'tools' | 'startDate'>) {
  return selectedActions(onboarding)
    .filter(({ selected, action }) => isChecklist(selected.mode, action))
    .map(({ selected, tool, action }) => ({
      templateKey: `plan.${selected.toolId}.${action.key}`,
      title: `${tool.name}: ${action.action}`,
      sensitive: action.sensitive,
      dueDate: onboarding.startDate,
    }));
}

/**
 * Bring the onboarding's checklist items (source "plan") in line with its tools. Same rule
 * as template items: create missing; refresh title/due date; a no-longer-selected item is
 * deleted if untouched (not started) and KEPT if it has progress. Template items are never
 * touched here.
 */
export function reconcileChecklist(
  onboarding: Onboarding,
  existing: readonly WorkflowItem[],
  now: string,
  newId: () => string = () => crypto.randomUUID(),
): { create: WorkflowItem[]; update: WorkflowItem[]; remove: WorkflowItem[] } {
  const planned = plannedChecklist(onboarding);
  const wanted = new Set(planned.map((p) => p.templateKey));
  const current = new Map(
    existing.filter((i) => i.source === 'plan').map((i) => [i.templateKey, i]),
  );
  const out = { create: [] as WorkflowItem[], update: [] as WorkflowItem[], remove: [] as WorkflowItem[] };
  for (const p of planned) {
    const item = current.get(p.templateKey);
    if (!item) {
      out.create.push({
        id: newId(),
        onboardingId: onboarding.id,
        templateKey: p.templateKey,
        source: 'plan',
        service: null,
        phase: CHECKLIST_PHASE,
        title: p.title,
        kind: 'task',
        placeholder: false,
        dueDate: p.dueDate,
        status: 'not-started',
        createdAt: now,
        updatedAt: now,
      });
    } else if (item.title !== p.title || item.dueDate !== p.dueDate || item.phase !== CHECKLIST_PHASE) {
      out.update.push({ ...item, title: p.title, dueDate: p.dueDate, phase: CHECKLIST_PHASE, updatedAt: now });
    }
  }
  for (const item of current.values()) {
    if (!wanted.has(item.templateKey) && item.status === 'not-started' && !item.documentId) {
      out.remove.push(item);
    }
  }
  return out;
}

function logEntry(event: PlanLogEntry['event'], at: string, actor?: string, detail?: string): PlanLogEntry {
  const entry: PlanLogEntry = { at, event };
  if (actor) entry.actor = actor;
  if (detail) entry.detail = detail;
  return entry;
}

/** Append, never earlier than the previous entry (clock skew can't reorder the log). */
function appendLog(log: readonly PlanLogEntry[], entry: PlanLogEntry): PlanLogEntry[] {
  const last = log.at(-1);
  return [...log, last && entry.at < last.at ? { ...entry, at: last.at } : entry];
}

/** Checklist display order: registry tool order, then the tool's action order. */
export function checklistOrder(templateKey: string): number {
  const [, toolId, key] = templateKey.split('.');
  const toolIndex = TOOL_REGISTRY.findIndex((t) => t.id === toolId);
  const actionIndex = getTool(toolId)?.planActions.findIndex((a) => a.key === key) ?? -1;
  return (toolIndex === -1 ? 999 : toolIndex) * 100 + (actionIndex === -1 ? 99 : actionIndex);
}

/**
 * Every stored step must be exactly the step the registry produces for this onboarding
 * (only `skipped` may differ; a step missing from the plan was removed in review, which is
 * allowed). Guards approval against tampered or stale plan data: a step that isn't in the
 * registry, or whose sensitivity/mode/text differs, makes the plan unapprovable.
 */
export function stepsMatchRegistry(plan: SetupPlan, onboarding: Pick<Onboarding, 'tools'>): boolean {
  const fresh = new Map(buildPlanSteps(onboarding).map((s) => [s.id, s]));
  return plan.steps.every((s) => {
    const f = fresh.get(s.id);
    return (
      f !== undefined &&
      f.toolId === s.toolId &&
      f.action === s.action &&
      f.mode === s.mode &&
      f.touches === s.touches &&
      f.sensitive === s.sensitive
    );
  });
}

/**
 * THE check for "is this plan approved right now?" — the stored status alone is not enough.
 * An approval counts only while the plan still matches the onboarding's current tools and
 * the registry. Stage 2 must use this (not `status`) before acting on a plan.
 */
export function isApprovalValid(plan: SetupPlan, onboarding: Onboarding): boolean {
  return (
    plan.status === 'approved' &&
    plan.onboardingId === onboarding.id &&
    plan.basedOn === toolsFingerprint(onboarding.tools) &&
    stepsMatchRegistry(plan, onboarding)
  );
}

/** A brand-new draft plan for the onboarding. */
export function createPlan(onboarding: Onboarding, now: string, actor: string, id: string): SetupPlan {
  const steps = buildPlanSteps(onboarding);
  return {
    id,
    onboardingId: onboarding.id,
    status: 'draft',
    steps,
    basedOn: toolsFingerprint(onboarding.tools),
    log: [logEntry('created', now, actor, `${steps.length} step(s) from ${onboarding.tools.length} tool(s)`)],
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Run on every onboarding save AND every load of the plan (so a change made any other way —
 * another tab, an interrupted save, a direct API write, a registry change after a deploy —
 * is caught). If the plan no longer matches the onboarding's tools or the registry, it is
 * rebuilt and returned to DRAFT; an approval is withdrawn (logged as "invalidated").
 * Returns null when the plan still matches.
 */
export function syncPlanWithTools(plan: SetupPlan, onboarding: Onboarding, now: string, actor?: string): SetupPlan | null {
  const fingerprint = toolsFingerprint(onboarding.tools);
  if (fingerprint === plan.basedOn && stepsMatchRegistry(plan, onboarding)) return null;
  const wasApproved = plan.status === 'approved';
  const next: SetupPlan = {
    ...plan,
    status: 'draft',
    steps: buildPlanSteps(onboarding),
    basedOn: fingerprint,
    updatedAt: now,
    log: appendLog(
      plan.log,
      logEntry(
        wasApproved ? 'invalidated' : 'edited',
        now,
        actor,
        wasApproved
          ? 'Tool selection (or what a tool’s setup involves) changed after approval — approval withdrawn, plan rebuilt'
          : 'Tool selection changed — plan rebuilt',
      ),
    ),
  };
  delete next.approvedBy;
  delete next.approvedAt;
  return next;
}

export function isInvalidatedNow(plan: SetupPlan): boolean {
  return plan.status === 'draft' && plan.log.at(-1)?.event === 'invalidated';
}

function editable(plan: SetupPlan) {
  if (plan.status !== 'draft') throw new Error('Only a draft plan can be edited.');
}

/** Remove a step from the plan (review edit). */
export function removeStep(plan: SetupPlan, stepId: string, now: string, actor?: string): SetupPlan {
  editable(plan);
  const step = plan.steps.find((s) => s.id === stepId);
  if (!step) throw new Error('That step is not in the plan.');
  return {
    ...plan,
    steps: plan.steps.filter((s) => s.id !== stepId),
    updatedAt: now,
    log: appendLog(plan.log, logEntry('edited', now, actor, `Removed step: ${step.action}`)),
  };
}

/** Mark a step skipped / not skipped (review edit). Nothing else about a step is editable. */
export function setStepSkipped(plan: SetupPlan, stepId: string, skipped: boolean, now: string, actor?: string): SetupPlan {
  editable(plan);
  const step = plan.steps.find((s) => s.id === stepId);
  if (!step) throw new Error('That step is not in the plan.');
  if (step.skipped === skipped) return plan;
  return {
    ...plan,
    steps: plan.steps.map((s) => (s.id === stepId ? { ...s, skipped } : s)),
    updatedAt: now,
    log: appendLog(plan.log, logEntry('edited', now, actor, `${skipped ? 'Skipped' : 'Un-skipped'} step: ${step.action}`)),
  };
}

/** Sensitive steps that will still run (not skipped) — each needs an explicit confirmation. */
export function sensitiveSteps(plan: SetupPlan): PlanStep[] {
  return plan.steps.filter((s) => s.sensitive && !s.skipped);
}

/** Why the plan can't be approved right now (empty = it can). */
export function approvalProblems(plan: SetupPlan, onboarding: Onboarding, confirmed: readonly string[]): string[] {
  const problems: string[] = [];
  if (plan.onboardingId !== onboarding.id) problems.push('The plan belongs to a different onboarding.');
  if (plan.status === 'approved') problems.push('The plan is already approved.');
  if (plan.basedOn !== toolsFingerprint(onboarding.tools)) {
    problems.push('The tool selection changed since this plan was built — save the onboarding to rebuild it.');
  }
  if (!stepsMatchRegistry(plan, onboarding)) {
    // Sensitivity below is then trustworthy: every stored step equals the registry's.
    problems.push('The plan’s steps don’t match the tool registry — reload to rebuild it.');
  }
  const missing = sensitiveSteps(plan).filter((s) => !confirmed.includes(s.id));
  if (missing.length > 0) {
    problems.push(`Confirm each flagged step explicitly: ${missing.map((s) => s.action).join('; ')}.`);
  }
  return problems;
}

/**
 * STORE-ONLY approval: returns the approved plan record. Throws with the problems if it
 * can't be approved. It does not — and must not — trigger anything else (see the approval
 * route for where stage 2's executor will attach).
 */
export function approvePlan(
  plan: SetupPlan,
  onboarding: Onboarding,
  approver: string,
  confirmed: readonly string[],
  now: string,
): SetupPlan {
  const problems = approvalProblems(plan, onboarding, confirmed);
  if (problems.length > 0) throw new Error(problems.join(' '));
  const runs = plan.steps.filter((s) => !s.skipped).length;
  return {
    ...plan,
    status: 'approved',
    approvedBy: approver,
    approvedAt: now,
    updatedAt: now,
    log: appendLog(
      plan.log,
      logEntry('approved', now, approver, `${runs} step(s) approved, ${plan.steps.length - runs} skipped; ${sensitiveSteps(plan).length} flagged step(s) confirmed`),
    ),
  };
}

// ---- server-side write guard for setup plans (used by the shared storage handlers) ------

/**
 * Why a plan written through the GENERIC store routes must be refused (null = allowed).
 * Approval happens only through /api/onboarding/plan-approval, so a generic write may never
 * set or carry an approval; and the audit log is append-only — the incoming log must start
 * with the stored log exactly. That also rejects a stale tab overwriting newer state (it
 * would drop entries such as an approval), instead of silently rewriting history.
 */
export function planWriteProblem(stored: SetupPlan | null, incoming: SetupPlan): string | null {
  if (incoming.status !== 'draft' || incoming.approvedBy || incoming.approvedAt) {
    return 'setup plans are approved only through the approval endpoint';
  }
  if (!stored) {
    return incoming.log.length === 1 && incoming.log[0].event === 'created'
      ? null
      : 'a new setup plan must start with exactly one "created" log entry';
  }
  if (stored.onboardingId !== incoming.onboardingId) return 'a setup plan cannot move to another onboarding';
  const extends_ =
    incoming.log.length >= stored.log.length &&
    stored.log.every((entry, i) => JSON.stringify(entry) === JSON.stringify(incoming.log[i]));
  return extends_
    ? null
    : 'the plan changed since it was loaded (for example in another tab) — reload and try again';
}

/**
 * Stamp the log entries a write ADDS with the verified session user and the server clock
 * (monotonic), so the audit trail's who/when can't be supplied by the browser.
 */
export function stampNewLogEntries(
  stored: SetupPlan | null,
  incoming: SetupPlan,
  actor: string,
  now: string,
): SetupPlan {
  const keep = stored ? stored.log.length : 0;
  let log = incoming.log.slice(0, keep);
  for (const entry of incoming.log.slice(keep)) log = appendLog(log, { ...entry, actor, at: now });
  return { ...incoming, log };
}
