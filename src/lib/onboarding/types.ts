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

/** The provisioners stage 2 can run (ONBOARD-08 §Registry). A closed list: a plan step
 * exists only for an action whose registry entry names one of these. */
export const EXECUTOR_KEYS = [
  'github.create-repo',
  'github.grant-access',
  'github.commit-briefing',
  'contentful.content-model',
] as const;
export type ExecutorKey = (typeof EXECUTOR_KEYS)[number];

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
  /** The provisioner that runs this step (stage 2). Every plan step has one. */
  executor: ExecutorKey;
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

// ---- Stage 2 (ONBOARD-10): connections and provisioning runs ---------------------------
// Server-only entities: stored through storage/server.ts, NEVER served by the generic
// /api/crm routes (see SERVER_ONLY_ENTITIES), and they hold no secrets — vendor tokens are
// minted per request from the app keys in env and never stored (decision S2.2).

/** Tools stage 2 can connect to through a client-installed vendor app. */
export const CONNECTABLE_TOOLS = ['github', 'contentful'] as const;
export type ConnectableToolId = (typeof CONNECTABLE_TOOLS)[number];

export const CONNECTION_STATUSES = ['connected', 'revoked'] as const;
export type ConnectionStatus = (typeof CONNECTION_STATUSES)[number];

export type ConnectionAccount =
  | {
      kind: 'github';
      /** GitHub App installation on the client's organization. */
      installationId: number;
      /** Stored because logins can be renamed; later lookups use the ids. */
      accountId: number;
      accountLogin: string;
    }
  | {
      kind: 'contentful';
      spaceId: string;
      environmentId: string;
      appDefinitionId: string;
      /** Space name shown to Tyrone when he confirmed the connection. */
      label?: string;
    };

/** One per onboarding and tool (unique at the database level). */
export interface ToolConnection {
  id: string;
  onboardingId: string;
  toolId: ConnectableToolId;
  status: ConnectionStatus;
  account: ConnectionAccount;
  connectedBy: string;
  connectedAt: string;
  revokedAt?: string;
  revokedReason?: string;
  createdAt: string;
  updatedAt: string;
}

export const RUN_STATUSES = ['ready', 'active', 'complete', 'stopped', 'superseded'] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

/** A step that is executing has no stored status: "busy" comes from the step lock, so a
 * server killed mid-step leaves nothing stuck once the lock expires. */
export const STEP_STATUSES = [
  'pending',
  'skipped',
  'succeeded',
  'retryable',
  'failed',
  'blocked',
  'done-by-hand',
  'by-hand-required',
] as const;
export type StepStatus = (typeof STEP_STATUSES)[number];

export const RUN_LOG_EVENTS = [
  'created',
  'started',
  'attempt',
  'succeeded',
  'adopted',
  'retryable',
  'failed',
  'blocked',
  'by-hand',
  'stopped',
  'superseded',
  'completed',
] as const;
export type RunLogEvent = (typeof RUN_LOG_EVENTS)[number];

/** Result values a step may store: ids, names and URLs only — never a credential. */
export type StepResult = Record<string, string | number | boolean | string[]>;

/** The only result keys each provisioner may store (the validator enforces it), so a
 * token can't ride along under an arbitrary key. Extend here when a provisioner needs more. */
export const STEP_RESULT_KEYS: Record<ExecutorKey, readonly string[]> = {
  'github.create-repo': ['repositoryId', 'fullName', 'htmlUrl', 'defaultBranch'],
  'github.grant-access': ['invited', 'added', 'alreadyCollaborators'],
  'github.commit-briefing': ['commitSha', 'commitUrl', 'files'],
  'contentful.content-model': ['spaceId', 'environmentId', 'created', 'adopted'],
};

export interface RunStep {
  stepId: string;
  executor: ExecutorKey;
  status: StepStatus;
  attempts: number;
  startedAt?: string;
  finishedAt?: string;
  result?: StepResult;
  /** The resource already existed and was proven ours by stored ids (check() → done). */
  adopted?: boolean;
  /** Sanitized, human-readable; never a token, header or request body. */
  error?: string;
  /** Earliest time a retry is allowed (from Retry-After / vendor reset headers). */
  notBefore?: string;
  /** Who marked it done by hand (S2.15). */
  doneBy?: string;
}

/** Parameters frozen at Start setup (phases 12–13); they can't change while a run is active. */
export interface RunParams {
  github?: {
    repoName: string;
    /** Chosen from ONBOARDING_GITHUB_COLLABORATORS at Start setup (S2.10). */
    collaborators: string[];
    permission: 'push';
  };
  contentful?: {
    modelVersion: string;
    contentTypeIds: string[];
  };
}

export interface RunLogEntry {
  /** Server time. */
  at: string;
  event: RunLogEvent;
  /** The session user, or "system". */
  actor: string;
  stepId?: string;
  detail?: string;
}

/** One per approval: (onboardingId, approvedAt) is unique at the database level. */
export interface ProvisioningRun {
  id: string;
  onboardingId: string;
  planId: string;
  approvedAt: string;
  approvedBy: string;
  basedOn: string;
  status: RunStatus;
  params?: RunParams;
  startedBy?: string;
  startedAt?: string;
  steps: RunStep[];
  /** Append-only, server-stamped. */
  log: RunLogEntry[];
  createdAt: string;
  updatedAt: string;
}
