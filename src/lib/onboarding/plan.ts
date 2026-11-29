// Setup plan (ONBOARD-07, step rule extended for stage 2 in ONBOARD-10). From an
// onboarding's selected tools and their snapshotted modes, write out exactly what stage 2
// WOULD run. Pure functions, no I/O: the same onboarding record always yields the same
// plan (deterministic), and nothing here can execute anything or contact any third-party
// service.
//
// THE STEP RULE (the only place it lives). An action is a PLAN STEP only if ALL hold:
//   - its tool's snapshotted mode isn't "manual";
//   - the action isn't humanOnly (sign-ins, installs, accepting invitations);
//   - it names an `executor` (a provisioner exists for it);
//   - every tool it `needs` is also selected (e.g. briefing files need GitHub).
// Otherwise it is a CHECKLIST ITEM (a person does it, tracked as a workflow item with
// source "plan", shown with its `howTo`). So a tool without a working API can never become
// a silent failure.
//
// Order: steps keep the onboarding's tool order and the registry's action order, except
// that a step which `needs` other tools is moved after every step of those tools (a stable
// sort, so the plan stays deterministic). Checklist items keep registry order.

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

/** The parts of an action that change what runs. `howTo` is deliberately left out:
 * editing instructions must never withdraw an approval (ONBOARD-10 task 1). */
function runtimeShape(actions: readonly PlanActionDef[] | null) {
  return actions?.map((a) => [
    a.key,
    a.action,
    a.touches,
    a.sensitive,
    a.humanOnly === true,
    a.executor ?? null,
    a.needs ?? [],
  ]) ?? null;
}

/**
 * Canonical fingerprint of what a plan is built from: each selected tool, its snapshotted
 * mode, AND a hash of what that tool's registry actions would run (not their `howTo`) — so
 * a deploy that changes what a tool's setup involves (new action, a step becoming
 * sensitive or person-only, a new executor) also counts as "the plan no longer matches"
 * and withdraws an approval. Stored as the plan's `basedOn`.
 */
export function toolsFingerprint(tools: readonly SelectedTool[]): string {
  return [...tools]
    .map((t) => {
      const actions = (getTool(t.toolId)?.planActions as readonly PlanActionDef[] | undefined) ?? null;
      return `${t.toolId}:${t.mode}:${hash(JSON.stringify(runtimeShape(actions)))}`;
    })
    .sort()
    .join(',');
}

/** THE step rule — see the top of this file. */
function isChecklist(
  mode: SelectedTool['mode'],
  action: PlanActionDef,
  selectedToolIds: readonly string[],
): boolean {
  return (
    mode === 'manual' ||
    action.humanOnly === true ||
    !action.executor ||
    (action.needs ?? []).some((toolId) => !selectedToolIds.includes(toolId))
  );
}

/** Every action of every selected tool, with the tool and its snapshotted mode. */
function selectedActions(onboarding: Pick<Onboarding, 'tools'>) {
  const selectedToolIds = onboarding.tools.map((t) => t.toolId as string);
  return onboarding.tools.flatMap((selected) => {
    const tool = getTool(selected.toolId);
    // A tool no longer in the registry contributes nothing (it can't be planned).
    if (!tool) return [];
    return (tool.planActions as readonly PlanActionDef[]).map((action) => ({
      selected,
      tool,
      action,
      checklist: isChecklist(selected.mode, action, selectedToolIds),
    }));
  });
}

/** The steps stage 2 would run, in order. Fresh steps are neither skipped nor removed. */
export function buildPlanSteps(onboarding: Pick<Onboarding, 'tools'>): PlanStep[] {
  const toolPosition = new Map(onboarding.tools.map((t, i) => [t.toolId as string, i]));
  // A step that needs a tool selected LATER than its own sorts just after that tool's
  // steps; otherwise it keeps its place (registry action order within its tool). The
  // registry has no chains of `needs` across tools; if one is added, revisit this.
  const rank = (toolId: string, needs: readonly string[]) => {
    const own = toolPosition.get(toolId) ?? 0;
    const latestNeeded = Math.max(-1, ...needs.map((n) => toolPosition.get(n) ?? -1));
    return latestNeeded > own ? latestNeeded + 0.5 : own;
  };
  return selectedActions(onboarding)
    .filter(({ checklist }) => !checklist)
    .map(({ selected, action }, index) => ({
      index,
      rank: rank(selected.toolId, action.needs ?? []),
      step: {
        id: `${selected.toolId}.${action.key}`,
        toolId: selected.toolId,
        action: action.action,
        mode: selected.mode,
        touches: action.touches,
        sensitive: action.sensitive,
        skipped: false,
        // isChecklist() guarantees an executor for every step.
        executor: action.executor!,
      } satisfies PlanStep,
    }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(({ step }) => step);
}

/** The checklist items the plan adds to the workflow, keyed `plan.<toolId>.<action key>`. */
export function plannedChecklist(onboarding: Pick<Onboarding, 'tools' | 'startDate'>) {
  return selectedActions(onboarding)
    .filter(({ checklist }) => checklist)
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
  const actionIndex =
    (getTool(toolId)?.planActions as readonly PlanActionDef[] | undefined)?.findIndex((a) => a.key === key) ?? -1;
  return (toolIndex === -1 ? 999 : toolIndex) * 100 + (actionIndex === -1 ? 99 : actionIndex);
}

/**
 * Every stored step must be exactly the step the registry produces for this onboarding
 * (only `skipped` may differ; a step missing from the plan was removed in review, which is
 * allowed). Guards approval against tampered or stale plan data: a step that isn't in the
 * registry, or whose sensitivity/mode/text differs, makes the plan unapprovable.
 */
export function stepsMatchRegistry(plan: SetupPlan, onboarding: Pick<Onboarding, 'tools'>): boolean {
  const built = buildPlanSteps(onboarding);
  const fresh = new Map(built.map((s) => [s.id, s]));
  // Same relative order as the registry builds them (stage 2 runs steps in stored order).
  const order = new Map(built.map((s, i) => [s.id, i]));
  const positions = plan.steps.map((s) => order.get(s.id) ?? -1);
  if (positions.some((p, i) => i > 0 && p < positions[i - 1])) return false;
  return plan.steps.every((s) => {
    const f = fresh.get(s.id);
    return (
      f !== undefined &&
      f.toolId === s.toolId &&
      f.action === s.action &&
      f.mode === s.mode &&
      f.touches === s.touches &&
      f.sensitive === s.sensitive &&
      f.executor === s.executor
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

/**
 * The steps a step relies on (S2.15): the earlier steps of its own tool, and the steps of
 * every tool it `needs`. E.g. inviting developers relies on the repository being created;
 * the briefing commit relies on both GitHub steps.
 */
export function stepDependencies(stepId: string, onboarding: Pick<Onboarding, 'tools'>): string[] {
  const built = buildPlanSteps(onboarding);
  const index = built.findIndex((s) => s.id === stepId);
  if (index === -1) return [];
  const step = built[index];
  const needs = getTool(step.toolId)
    ? ((getTool(step.toolId)!.planActions as readonly PlanActionDef[]).find((a) => `${step.toolId}.${a.key}` === stepId)?.needs ?? [])
    : [];
  return built
    .filter((s, i) => (s.toolId === step.toolId && i < index) || needs.includes(s.toolId))
    .map((s) => s.id);
}

/** Steps that will run but rely on a step that was removed or skipped in review. */
function brokenDependencies(plan: SetupPlan, onboarding: Pick<Onboarding, 'tools'>): { step: PlanStep; missing: string[] }[] {
  const running = new Set(plan.steps.filter((s) => !s.skipped).map((s) => s.id));
  return plan.steps
    .filter((s) => !s.skipped)
    .map((step) => ({ step, missing: stepDependencies(step.id, onboarding).filter((d) => !running.has(d)) }))
    .filter(({ missing }) => missing.length > 0);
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
  for (const { step, missing } of brokenDependencies(plan, onboarding)) {
    const names = missing.map((id) => buildPlanSteps(onboarding).find((s) => s.id === id)?.action ?? id);
    problems.push(`“${step.action}” relies on a step that was removed or skipped (${names.join('; ')}) — skip or remove it too, or keep that step.`);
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
