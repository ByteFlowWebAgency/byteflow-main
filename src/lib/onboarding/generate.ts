// Workflow generation (ONBOARD-05): turns an onboarding's selected services into workflow
// items from the templates. Pure functions — no I/O — so the rule below is testable and the
// same input always yields the same result.
//
// ============================== THE REGENERATION RULE ==============================
// Run on every save of an onboarding. Items are matched by templateKey
// ("<service>.<template key>"), which is unique per onboarding in the database.
//
//  1. CREATE  every template item of every selected service that has no row yet
//             (status "not-started").
//  2. REFRESH an existing template item whose service is selected: its template-owned
//             fields (phase, title, kind, placeholder, dueDate) are recomputed from the
//             template and the onboarding's dates; a stale `serviceRemoved` flag is
//             cleared. Its status and linked document are NEVER touched.
//  3. For an existing template item whose service is NOT selected any more (or whose key
//     has left the template):
//       - no progress (status "not-started" and no linked document) → DELETE it: nothing
//         is lost, and re-selecting the service recreates it;
//       - progress (in progress, done, or a linked document) → KEEP it; never deleted
//         silently. Its `serviceRemoved` flag tracks whether its service is still selected
//         (set when removed, cleared when re-selected), so it shows under "Removed
//         services" exactly while that is true.
//  4. Items with source "plan" (the setup plan's checklist, phase 7) are never touched.
//
// Idempotent: running it again on its own output yields no creates, updates or deletes —
// so saving the same onboarding twice produces the same item set.
// ====================================================================================

import { addDays } from './dates';
import { MEETING_CADENCE_DAYS } from './defaults';
import { TEMPLATES, templateKeyFor, type DueRule } from './templates';
import type { Onboarding, ServiceId, WorkflowItem } from './types';

/** The planned (template-owned) part of a workflow item. */
export interface PlannedItem {
  templateKey: string;
  service: ServiceId;
  phase: string;
  title: string;
  kind: WorkflowItem['kind'];
  placeholder: boolean;
  dueDate: string | null;
}

export interface GenerationSettings {
  /** Defaults to MEETING_CADENCE_DAYS; a parameter only so checks can vary it. */
  meetingCadenceDays?: number;
}

/** Due date for a rule, or null when the onboarding has no start date yet. */
export function dueDateFor(
  rule: DueRule,
  onboarding: Pick<Onboarding, 'startDate' | 'deliveryWeeks'>,
  settings: GenerationSettings = {},
): string | null {
  if (!onboarding.startDate) return null;
  switch (rule.from) {
    case 'start':
      return addDays(onboarding.startDate, rule.days);
    case 'delivery':
      return addDays(onboarding.startDate, onboarding.deliveryWeeks * 7 + rule.days);
    case 'cadence':
      return addDays(
        onboarding.startDate,
        rule.meetings * (settings.meetingCadenceDays ?? MEETING_CADENCE_DAYS),
      );
  }
}

/** The items the onboarding's selected services call for, in template order. */
export function plannedItems(
  onboarding: Pick<Onboarding, 'services' | 'startDate' | 'deliveryWeeks'>,
  settings: GenerationSettings = {},
): PlannedItem[] {
  return onboarding.services.flatMap((service) =>
    TEMPLATES[service].map((t) => ({
      templateKey: templateKeyFor(service, t.key),
      service,
      phase: t.phase,
      title: t.title,
      kind: t.kind,
      placeholder: t.placeholder,
      dueDate: dueDateFor(t.due, onboarding, settings),
    })),
  );
}

export interface WorkflowChanges {
  create: WorkflowItem[];
  update: WorkflowItem[];
  remove: WorkflowItem[];
}

function hasProgress(item: WorkflowItem): boolean {
  return item.status !== 'not-started' || Boolean(item.documentId);
}

/**
 * Apply THE REGENERATION RULE (top of file). `existing` must be this onboarding's items;
 * `newId` makes ids injectable for deterministic checks.
 */
export function reconcileWorkflow(
  onboarding: Onboarding,
  existing: readonly WorkflowItem[],
  now: string,
  newId: () => string = () => crypto.randomUUID(),
  settings: GenerationSettings = {},
): WorkflowChanges {
  const planned = plannedItems(onboarding, settings);
  const plannedByKey = new Map(planned.map((p) => [p.templateKey, p]));
  const existingByKey = new Map(
    existing.filter((i) => i.source === 'template').map((i) => [i.templateKey, i]),
  );
  const changes: WorkflowChanges = { create: [], update: [], remove: [] };

  // 1 + 2: every planned item exists, with fresh template-owned fields.
  for (const p of planned) {
    const current = existingByKey.get(p.templateKey);
    if (!current) {
      changes.create.push({
        id: newId(),
        onboardingId: onboarding.id,
        templateKey: p.templateKey,
        source: 'template',
        service: p.service,
        phase: p.phase,
        title: p.title,
        kind: p.kind,
        placeholder: p.placeholder,
        dueDate: p.dueDate,
        status: 'not-started',
        createdAt: now,
        updatedAt: now,
      });
      continue;
    }
    const stale =
      current.service !== p.service ||
      current.phase !== p.phase ||
      current.title !== p.title ||
      current.kind !== p.kind ||
      current.placeholder !== p.placeholder ||
      current.dueDate !== p.dueDate ||
      current.serviceRemoved === true;
    if (stale) {
      const refreshed: WorkflowItem = {
        ...current,
        service: p.service,
        phase: p.phase,
        title: p.title,
        kind: p.kind,
        placeholder: p.placeholder,
        dueDate: p.dueDate,
        updatedAt: now,
      };
      delete refreshed.serviceRemoved;
      changes.update.push(refreshed);
    }
  }

  // 3: template items no longer planned.
  const selected = new Set<string>(onboarding.services);
  for (const item of existingByKey.values()) {
    if (plannedByKey.has(item.templateKey)) continue;
    if (!hasProgress(item)) {
      changes.remove.push(item);
      continue;
    }
    // Kept item: its flag tracks whether ITS SERVICE is still selected, both ways — an item
    // whose key left the template is un-flagged again when its service is re-selected.
    const serviceGone = item.service !== null && !selected.has(item.service);
    if (serviceGone !== (item.serviceRemoved === true)) {
      const next: WorkflowItem = { ...item, updatedAt: now };
      if (serviceGone) next.serviceRemoved = true;
      else delete next.serviceRemoved;
      changes.update.push(next);
    }
  }
  return changes;
}
