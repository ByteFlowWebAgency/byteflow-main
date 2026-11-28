// Shape of a workflow template entry. One template file per service (website.ts, seo.ts);
// each exports an ORDERED list — the order is the display order within a phase.

import type { WorkflowItemKind } from '../types';

/**
 * When an item is due, always derived from the onboarding's start date:
 * - `start`: start date + `days`.
 * - `delivery`: delivery date + `days` (may be negative), where delivery date = start date +
 *   the onboarding's delivery window (weeks × 7). Moves when the window changes.
 * - `cadence`: start date + `meetings` × MEETING_CADENCE_DAYS. Moves when the cadence changes.
 */
export type DueRule =
  | { from: 'start'; days: number }
  | { from: 'delivery'; days: number }
  | { from: 'cadence'; meetings: number };

export interface TemplateItem {
  /** Stable key, unique within its service template. The stored templateKey is
   * `<service>.<key>`; renaming a key makes it a different item. */
  key: string;
  phase: string;
  title: string;
  kind: WorkflowItemKind;
  due: DueRule;
  /** Not real content yet — shown with a "Placeholder" badge until Tyrone fills it in. */
  placeholder: boolean;
  /** kind "document" only: the Document Builder built-in template it is created from
   * (id from builtInTemplates.ts) and that template's category, for the record. */
  document?: { templateId: string; templateName: string; category: string };
}
