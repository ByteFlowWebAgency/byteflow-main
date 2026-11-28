// Client onboarding domain model (ONBOARD-03). Pure types and the constant lists the
// validators and screens share — no behavior. Persisted through the storage adapter
// (lib/internal-tools/storage) as three entities, each one table with the full record in
// `data` jsonb: `onboardings`, `workflow_items`, `setup_plans`. Design and rationale:
// RECON-ONBOARDING.md §D; schema: supabase/migrations/*_onboarding.sql.
//
// The "client" is the existing CRM organization — there is no separate clients table.

import type { ToolId } from './tools';

/** Services ByteFlow provides through this flow. Static on purpose: NOT the Contentful
 * services list (lib/internal-tools/serviceOptions.ts), whose labels change at runtime. */
export const SERVICE_IDS = ['website', 'seo'] as const;
export type ServiceId = (typeof SERVICE_IDS)[number];

/** How much of a tool's setup the app can do (stage 2). A tool without a usable API is a
 * checklist item, never a silent failure. */
export const TOOL_MODES = ['automated', 'assisted', 'manual'] as const;
export type ToolMode = (typeof TOOL_MODES)[number];

export const ONBOARDING_STATUSES = ['draft', 'active', 'complete'] as const;
export type OnboardingStatus = (typeof ONBOARDING_STATUSES)[number];

export const WORKFLOW_ITEM_KINDS = ['document', 'task', 'meeting'] as const;
export type WorkflowItemKind = (typeof WORKFLOW_ITEM_KINDS)[number];

export const WORKFLOW_ITEM_STATUSES = ['not-started', 'in-progress', 'done'] as const;
export type WorkflowItemStatus = (typeof WORKFLOW_ITEM_STATUSES)[number];

/** Where a workflow item came from: a service template (phase 5) or a manual/assisted
 * tool's checklist part in the setup plan (phase 7). */
export const WORKFLOW_ITEM_SOURCES = ['template', 'plan'] as const;
export type WorkflowItemSource = (typeof WORKFLOW_ITEM_SOURCES)[number];

export const PLAN_STATUSES = ['draft', 'approved'] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];

export const PLAN_LOG_EVENTS = ['created', 'edited', 'approved', 'invalidated'] as const;
export type PlanLogEvent = (typeof PLAN_LOG_EVENTS)[number];

/** A selected tool. The mode is snapshotted when the onboarding is saved, so the record
 * alone determines the setup plan even if the registry's mode changes later. */
export interface SelectedTool {
  toolId: ToolId;
  mode: ToolMode;
}

/** One per CRM organization (unique at the database level). */
export interface Onboarding {
  id: string;
  organizationId: string;
  services: ServiceId[];
  tools: SelectedTool[];
  /** YYYY-MM-DD; null until chosen. Workflow due dates are offsets from this. */
  startDate: string | null;
  /** Website delivery window, editable per onboarding (default set in phase 5). */
  deliveryWeeks: number;
  status: OnboardingStatus;
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowItem {
  id: string;
  onboardingId: string;
  /** Stable key of the template or plan item this was generated from, e.g.
   * "website.requirements.discovery". Unique per onboarding — the idempotency key. */
  templateKey: string;
  source: WorkflowItemSource;
  /** null for plan-derived checklist items. */
  service: ServiceId | null;
  phase: string;
  title: string;
  kind: WorkflowItemKind;
  /** Template content Tyrone has not filled in yet; the UI labels these visibly. */
  placeholder: boolean;
  /** YYYY-MM-DD, or null when the onboarding has no start date. */
  dueDate: string | null;
  status: WorkflowItemStatus;
  /** Set when the item's service was removed from the onboarding but the item was kept. */
  serviceRemoved?: boolean;
  /** Linked Document Builder document (phase 6). JSON-only on purpose — no column/FK. */
  documentId?: string;
  createdAt: string;
  updatedAt: string;
}

/** One step the stage-2 executor WOULD run. Stage 1 only stores and displays these. */
export interface PlanStep {
  /** Stable key, `<toolId>.<action key>`. */
  id: string;
  toolId: ToolId;
  /** Plain-language action, e.g. "Create the website repository in the client's GitHub organization". */
  action: string;
  mode: ToolMode;
  /** What the step would touch, in plain language. */
  touches: string;
  /** Creates an account or touches a client-facing system: must be confirmed explicitly. */
  sensitive: boolean;
  skipped: boolean;
}

export interface PlanLogEntry {
  at: string;
  event: PlanLogEvent;
  actor?: string;
  detail?: string;
}

/** One per onboarding (unique at the database level). */
export interface SetupPlan {
  id: string;
  onboardingId: string;
  status: PlanStatus;
  steps: PlanStep[];
  /** Fingerprint of the onboarding's tool selection the plan was built from; a mismatch
   * means the selection changed and an approval is no longer valid. */
  basedOn: string;
  approvedBy?: string;
  approvedAt?: string;
  log: PlanLogEntry[];
  createdAt: string;
  updatedAt: string;
}
