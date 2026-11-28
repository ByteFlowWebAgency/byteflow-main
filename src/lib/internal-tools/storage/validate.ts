// Per-entity structural validation, shared by the API routes (defense in depth on every
// write) and the client-side restore flow (all-or-nothing rejection of corrupt backup
// files before anything is sent). Deliberately checks shape and required fields, not
// business rules — screens own those.

import type { EntityName } from './types';
import {
  CONNECTABLE_TOOLS,
  CONNECTION_STATUSES,
  EXECUTOR_KEYS,
  ONBOARDING_STATUSES,
  PLAN_LOG_EVENTS,
  PLAN_STATUSES,
  SERVICE_IDS,
  TOOL_MODES,
  WORKFLOW_ITEM_KINDS,
  WORKFLOW_ITEM_SOURCES,
  WORKFLOW_ITEM_STATUSES,
  RUN_LOG_EVENTS,
  RUN_STATUSES,
  STEP_RESULT_KEYS,
  STEP_STATUSES,
  type ExecutorKey,
} from '@/lib/onboarding/types';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

function isOptionalUuid(value: unknown): boolean {
  return value === undefined || value === null || isUuid(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isOptionalString(value: unknown): boolean {
  return value === undefined || value === null || typeof value === 'string';
}

function isIsoTimestamp(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 10 &&
    !Number.isNaN(Date.parse(value))
  );
}

function isOptionalDateOnly(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === 'string' &&
      DATE_ONLY_RE.test(value) &&
      !Number.isNaN(Date.parse(value)))
  );
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Stricter than isOptionalDateOnly: the date must exist on the calendar. Date.parse
 * accepts "2026-02-30" (rolling it to March 2), which Postgres `date` then rejects with a
 * 502 instead of a 400 — and JSON-only dates would silently shift due-date maths. Used for
 * the onboarding fields only; the shared helper is left as-is for existing entities.
 */
function isOptionalCalendarDate(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value !== 'string' || !DATE_ONLY_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    y >= 1 &&
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  );
}

function isOneOf(value: unknown, allowed: readonly string[]): boolean {
  return typeof value === 'string' && allowed.includes(value);
}

function isOptionalBoolean(value: unknown): boolean {
  return value === undefined || typeof value === 'boolean';
}

function isOptionalIsoTimestamp(value: unknown): boolean {
  return value === undefined || value === null || isIsoTimestamp(value);
}

function hasDuplicates(values: unknown[]): boolean {
  return new Set(values).size !== values.length;
}

type Validator = (entity: Record<string, unknown>) => string | null;

/** The first key not in `allowed`, or null. Stage 2 records reject unknown keys so nothing
 * unexpected — a token above all — can ride along in their JSON (RECON-STAGE2 Q5). */
function unknownKey(record: Record<string, unknown>, allowed: readonly string[]): string | null {
  return Object.keys(record).find((k) => !allowed.includes(k)) ?? null;
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

/** Contentful ids (space, environment, app definition, content type): letters, digits, - . _ */
const CONTENTFUL_ID_RE = /^[A-Za-z0-9._-]{1,64}$/;
/** GitHub logins: letters, digits and hyphens, not leading, at most 39 characters. Looser
 * than today's sign-up rule on purpose (older accounts may have trailing or double
 * hyphens); still path-safe. */
export const GITHUB_LOGIN_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/;
/** GitHub repository names; "." and ".." are refused (they would rewrite an API path). */
export const GITHUB_REPO_RE = /^(?!\.{1,2}$)[A-Za-z0-9._-]{1,100}$/;
/** Exactly what Date#toISOString() produces — so one approval instant has one spelling. */
const STRICT_ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** Credential-shaped text: GitHub tokens, Contentful PATs, PEM blocks, JWTs, bearer values. */
const SECRET_SHAPE_RE =
  /(gh[pousr]_[A-Za-z0-9]{10,}|github_pat_[A-Za-z0-9_]{10,}|CFPAT-[A-Za-z0-9_-]{10,}|-----BEGIN [A-Z ]*KEY-----|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.|\bBearer\s+[A-Za-z0-9._-]{10,})/;

/** The path of the first string anywhere in `value` that looks like a credential, or null.
 * Server-only stage 2 records are scanned whole before they can be stored. */
function secretShapedAt(value: unknown, path = ''): string | null {
  if (typeof value === 'string') return SECRET_SHAPE_RE.test(value) ? path || '(value)' : null;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const found = secretShapedAt(value[i], `${path}[${i}]`);
      if (found) return found;
    }
    return null;
  }
  if (isRecord(value)) {
    for (const [k, v] of Object.entries(value)) {
      const found = secretShapedAt(v, path ? `${path}.${k}` : k);
      if (found) return found;
    }
  }
  return null;
}

/** A step result value is an id, a name or a URL — short and plain. */
function isResultValue(value: unknown): boolean {
  if (typeof value === 'string') return value.length <= 2048;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'boolean') return true;
  return (
    Array.isArray(value) &&
    value.length <= 100 &&
    value.every((v) => typeof v === 'string' && v.length <= 2048)
  );
}

function isShortString(value: unknown, max: number): boolean {
  return value === undefined || (typeof value === 'string' && value.length <= max);
}

const validators: Record<EntityName, Validator> = {
  organizations(e) {
    if (!isNonEmptyString(e.name)) return 'name is required';
    if (!isIsoTimestamp(e.createdAt)) return 'createdAt must be an ISO timestamp';
    return null;
  },
  contacts(e) {
    if (!isNonEmptyString(e.name)) return 'name is required';
    if (!isOptionalUuid(e.organizationId)) return 'organizationId must be a uuid';
    if (!isOptionalUuid(e.referredByContactId)) {
      return 'referredByContactId must be a uuid';
    }
    if (!isNonEmptyString(e.source)) return 'source is required';
    if (!isIsoTimestamp(e.createdAt)) return 'createdAt must be an ISO timestamp';
    return null;
  },
  deals(e) {
    if (!isNonEmptyString(e.title)) return 'title is required';
    if (!isNonEmptyString(e.stage)) return 'stage is required';
    if (!isOptionalUuid(e.organizationId)) return 'organizationId must be a uuid';
    if (!isOptionalUuid(e.primaryContactId)) {
      return 'primaryContactId must be a uuid';
    }
    if (e.estimatedValue !== undefined && e.estimatedValue !== null) {
      if (!isFiniteNumber(e.estimatedValue) || e.estimatedValue < 0) {
        return 'estimatedValue must be a non-negative number';
      }
    }
    if (!isOptionalDateOnly(e.nextStepDue)) {
      return 'nextStepDue must be a YYYY-MM-DD date';
    }
    if (!Array.isArray(e.stageHistory)) return 'stageHistory must be an array';
    for (const step of e.stageHistory) {
      if (
        !isRecord(step) ||
        !isNonEmptyString(step.stage) ||
        !isIsoTimestamp(step.at)
      ) {
        return 'stageHistory entries need a stage and an ISO timestamp';
      }
    }
    if (!isIsoTimestamp(e.createdAt)) return 'createdAt must be an ISO timestamp';
    if (!isIsoTimestamp(e.updatedAt)) return 'updatedAt must be an ISO timestamp';
    return null;
  },
  activities(e) {
    if (!isOptionalUuid(e.dealId)) return 'dealId must be a uuid';
    if (!isOptionalUuid(e.contactId)) return 'contactId must be a uuid';
    if (!isUuid(e.dealId) && !isUuid(e.contactId)) {
      return 'an activity needs a dealId or a contactId';
    }
    if (!isNonEmptyString(e.kind)) return 'kind is required';
    if (!isNonEmptyString(e.summary)) return 'summary is required';
    if (!isOptionalString(e.detail)) return 'detail must be a string';
    if (!isIsoTimestamp(e.at)) return 'at must be an ISO timestamp';
    if (!isIsoTimestamp(e.createdAt)) return 'createdAt must be an ISO timestamp';
    return null;
  },
  meetings(e) {
    if (!isNonEmptyString(e.eventId)) return 'eventId is required';
    if (!isOptionalUuid(e.organizationId)) return 'organizationId must be a uuid';
    if (!isOptionalUuid(e.contactId)) return 'contactId must be a uuid';
    if (!isOptionalUuid(e.dealId)) return 'dealId must be a uuid';
    if (!isIsoTimestamp(e.startsAt)) return 'startsAt must be an ISO timestamp';
    if (e.matchSource !== 'auto' && e.matchSource !== 'manual') {
      return 'matchSource must be "auto" or "manual"';
    }
    // Deliberately NOT requiring an organizationId: a manual row with none is a human
    // saying "this isn't a client meeting", which the auto matcher must then leave alone.
    if (!isIsoTimestamp(e.createdAt)) return 'createdAt must be an ISO timestamp';
    if (!isIsoTimestamp(e.updatedAt)) return 'updatedAt must be an ISO timestamp';
    return null;
  },
  documents(e) {
    if (!isNonEmptyString(e.name)) return 'name is required';
    if (!isOptionalUuid(e.organizationId)) return 'organizationId must be a uuid';
    if (!Array.isArray(e.pages)) return 'pages must be an array';
    if (!isNonEmptyString(e.themeId)) return 'themeId is required';
    if (!isIsoTimestamp(e.createdAt)) return 'createdAt must be an ISO timestamp';
    if (!isIsoTimestamp(e.updatedAt)) return 'updatedAt must be an ISO timestamp';
    // Page/block shape is validated by the document-builder's own validateDocument(), which
    // sanitizes rich text; re-implementing it here would fork the rules. This is the
    // structural gate only, matching this module's stated contract.
    return null;
  },
  budgets(e) {
    if (!isNonEmptyString(e.name)) return 'name is required';
    if (e.kind !== 'project' && e.kind !== 'recurring') {
      return 'kind must be "project" or "recurring"';
    }
    if (!isOptionalString(e.period)) return 'period must be a string';
    if (!Array.isArray(e.items)) return 'items must be an array';
    for (const item of e.items) {
      if (!isRecord(item)) return 'items must be objects';
      if (!isUuid(item.id)) return 'every item needs a uuid id';
      if (typeof item.category !== 'string') return 'item category must be a string';
      if (typeof item.description !== 'string') {
        return 'item description must be a string';
      }
      if (!isFiniteNumber(item.planned) || item.planned < 0) {
        return 'item planned must be a non-negative number';
      }
      if (!isFiniteNumber(item.actual) || item.actual < 0) {
        return 'item actual must be a non-negative number';
      }
    }
    if (!isIsoTimestamp(e.createdAt)) return 'createdAt must be an ISO timestamp';
    if (!isIsoTimestamp(e.updatedAt)) return 'updatedAt must be an ISO timestamp';
    return null;
  },
  // --- Client onboarding (lib/onboarding/types.ts). Enum membership is checked like
  // meetings.matchSource / budgets.kind; tool ids are NOT checked against the registry, so
  // an onboarding that names a since-removed tool still loads and re-saves.
  onboardings(e) {
    if (!isUuid(e.organizationId)) return 'organizationId must be a uuid';
    if (!Array.isArray(e.services) || e.services.length === 0) {
      return 'services must be a non-empty array';
    }
    if (!e.services.every((s) => isOneOf(s, SERVICE_IDS))) {
      return `services must be among: ${SERVICE_IDS.join(', ')}`;
    }
    if (hasDuplicates(e.services)) return 'services must not repeat';
    if (!Array.isArray(e.tools)) return 'tools must be an array';
    for (const tool of e.tools) {
      if (!isRecord(tool) || !isNonEmptyString(tool.toolId)) {
        return 'every tool needs a toolId';
      }
      if (!isOneOf(tool.mode, TOOL_MODES)) {
        return `tool mode must be one of: ${TOOL_MODES.join(', ')}`;
      }
    }
    if (hasDuplicates(e.tools.map((t) => (t as Record<string, unknown>).toolId))) {
      return 'tools must not repeat';
    }
    if (!isOptionalCalendarDate(e.startDate)) return 'startDate must be a real YYYY-MM-DD date';
    if (
      !isFiniteNumber(e.deliveryWeeks) ||
      !Number.isInteger(e.deliveryWeeks) ||
      e.deliveryWeeks < 1 ||
      e.deliveryWeeks > 104
    ) {
      return 'deliveryWeeks must be a whole number of weeks between 1 and 104';
    }
    if (!isOneOf(e.status, ONBOARDING_STATUSES)) {
      return `status must be one of: ${ONBOARDING_STATUSES.join(', ')}`;
    }
    if (!isIsoTimestamp(e.createdAt)) return 'createdAt must be an ISO timestamp';
    if (!isIsoTimestamp(e.updatedAt)) return 'updatedAt must be an ISO timestamp';
    return null;
  },
  workflow_items(e) {
    if (!isUuid(e.onboardingId)) return 'onboardingId must be a uuid';
    if (!isNonEmptyString(e.templateKey)) return 'templateKey is required';
    if (!isOneOf(e.source, WORKFLOW_ITEM_SOURCES)) {
      return `source must be one of: ${WORKFLOW_ITEM_SOURCES.join(', ')}`;
    }
    if (e.service !== null && !isOneOf(e.service, SERVICE_IDS)) {
      return `service must be null or one of: ${SERVICE_IDS.join(', ')}`;
    }
    if (!isNonEmptyString(e.phase)) return 'phase is required';
    if (!isNonEmptyString(e.title)) return 'title is required';
    if (!isOneOf(e.kind, WORKFLOW_ITEM_KINDS)) {
      return `kind must be one of: ${WORKFLOW_ITEM_KINDS.join(', ')}`;
    }
    if (typeof e.placeholder !== 'boolean') return 'placeholder must be a boolean';
    if (!isOptionalCalendarDate(e.dueDate)) return 'dueDate must be a real YYYY-MM-DD date';
    if (!isOneOf(e.status, WORKFLOW_ITEM_STATUSES)) {
      return `status must be one of: ${WORKFLOW_ITEM_STATUSES.join(', ')}`;
    }
    if (!isOptionalBoolean(e.serviceRemoved)) return 'serviceRemoved must be a boolean';
    if (!isOptionalUuid(e.documentId)) return 'documentId must be a uuid';
    if (!isIsoTimestamp(e.createdAt)) return 'createdAt must be an ISO timestamp';
    if (!isIsoTimestamp(e.updatedAt)) return 'updatedAt must be an ISO timestamp';
    return null;
  },
  setup_plans(e) {
    if (!isUuid(e.onboardingId)) return 'onboardingId must be a uuid';
    if (!isOneOf(e.status, PLAN_STATUSES)) {
      return `status must be one of: ${PLAN_STATUSES.join(', ')}`;
    }
    if (!Array.isArray(e.steps)) return 'steps must be an array';
    for (const step of e.steps) {
      if (
        !isRecord(step) ||
        !isNonEmptyString(step.id) ||
        !isNonEmptyString(step.toolId) ||
        !isNonEmptyString(step.action) ||
        !isOneOf(step.mode, TOOL_MODES) ||
        typeof step.touches !== 'string' ||
        typeof step.sensitive !== 'boolean' ||
        typeof step.skipped !== 'boolean' ||
        !isOneOf(step.executor, EXECUTOR_KEYS)
      ) {
        return 'every step needs id, toolId, action, mode, touches, sensitive, skipped and a known executor';
      }
    }
    if (hasDuplicates(e.steps.map((s) => (s as Record<string, unknown>).id))) {
      return 'step ids must not repeat';
    }
    if (typeof e.basedOn !== 'string') return 'basedOn must be a string';
    if (!isOptionalString(e.approvedBy)) return 'approvedBy must be a string';
    if (!isOptionalIsoTimestamp(e.approvedAt)) return 'approvedAt must be an ISO timestamp';
    if (e.status === 'approved' && (!isNonEmptyString(e.approvedBy) || !e.approvedAt)) {
      return 'an approved plan needs approvedBy and approvedAt';
    }
    if (!Array.isArray(e.log)) return 'log must be an array';
    for (const entry of e.log) {
      if (!isRecord(entry) || !isIsoTimestamp(entry.at)) {
        return 'every log entry needs an ISO timestamp';
      }
      if (!isOneOf(entry.event, PLAN_LOG_EVENTS)) {
        return `log event must be one of: ${PLAN_LOG_EVENTS.join(', ')}`;
      }
    }
    if (!isIsoTimestamp(e.createdAt)) return 'createdAt must be an ISO timestamp';
    if (!isIsoTimestamp(e.updatedAt)) return 'updatedAt must be an ISO timestamp';
    return null;
  },
  tool_connections(e) {
    const secret = secretShapedAt(e);
    if (secret) return `${secret} looks like a credential, which is never stored`;
    const bad = unknownKey(e, [
      'id', 'onboardingId', 'toolId', 'status', 'account', 'connectedBy', 'connectedAt',
      'revokedAt', 'revokedReason', 'createdAt', 'updatedAt',
    ]);
    if (bad) return `unknown field: ${bad}`;
    if (!isUuid(e.onboardingId)) return 'onboardingId must be a uuid';
    if (!isOneOf(e.toolId, CONNECTABLE_TOOLS)) {
      return `toolId must be one of: ${CONNECTABLE_TOOLS.join(', ')}`;
    }
    if (!isOneOf(e.status, CONNECTION_STATUSES)) {
      return `status must be one of: ${CONNECTION_STATUSES.join(', ')}`;
    }
    const a = e.account;
    if (!isRecord(a) || a.kind !== e.toolId) return 'account must be an object whose kind matches toolId';
    if (a.kind === 'github') {
      const extra = unknownKey(a, ['kind', 'installationId', 'accountId', 'accountLogin']);
      if (extra) return `unknown account field: ${extra}`;
      if (!isPositiveInt(a.installationId) || !isPositiveInt(a.accountId)) {
        return 'a GitHub account needs numeric installationId and accountId';
      }
      if (typeof a.accountLogin !== 'string' || !GITHUB_LOGIN_RE.test(a.accountLogin)) {
        return 'accountLogin must be a GitHub organization login';
      }
    } else {
      const extra = unknownKey(a, ['kind', 'spaceId', 'environmentId', 'appDefinitionId', 'label']);
      if (extra) return `unknown account field: ${extra}`;
      for (const field of ['spaceId', 'environmentId', 'appDefinitionId'] as const) {
        const value = a[field];
        if (typeof value !== 'string' || !CONTENTFUL_ID_RE.test(value)) return `${field} must be a Contentful id`;
      }
      if (!isShortString(a.label, 200)) return 'label must be a short string';
    }
    if (!isNonEmptyString(e.connectedBy) || !isShortString(e.connectedBy, 320)) return 'connectedBy is required (an email)';
    if (!isIsoTimestamp(e.connectedAt)) return 'connectedAt must be an ISO timestamp';
    if (!isOptionalIsoTimestamp(e.revokedAt)) return 'revokedAt must be an ISO timestamp';
    if (!isShortString(e.revokedReason, 500)) return 'revokedReason must be a short string';
    if (!isIsoTimestamp(e.createdAt)) return 'createdAt must be an ISO timestamp';
    if (!isIsoTimestamp(e.updatedAt)) return 'updatedAt must be an ISO timestamp';
    return null;
  },
  provisioning_runs(e) {
    const secret = secretShapedAt(e);
    if (secret) return `${secret} looks like a credential, which is never stored`;
    const bad = unknownKey(e, [
      'id', 'onboardingId', 'planId', 'approvedAt', 'approvedBy', 'basedOn', 'status', 'params',
      'startedBy', 'startedAt', 'steps', 'log', 'createdAt', 'updatedAt',
    ]);
    if (bad) return `unknown field: ${bad}`;
    if (!isUuid(e.onboardingId)) return 'onboardingId must be a uuid';
    if (!isUuid(e.planId)) return 'planId must be a uuid';
    if (typeof e.approvedAt !== 'string' || !STRICT_ISO_RE.test(e.approvedAt)) {
      return 'approvedAt must be the plan approval time exactly (YYYY-MM-DDTHH:MM:SS.mmmZ)';
    }
    if (!isNonEmptyString(e.approvedBy) || !isShortString(e.approvedBy, 320)) return 'approvedBy is required (an email)';
    if (typeof e.basedOn !== 'string' || e.basedOn.length > 4096) return 'basedOn must be a string';
    if (!isOneOf(e.status, RUN_STATUSES)) return `status must be one of: ${RUN_STATUSES.join(', ')}`;
    if (e.params !== undefined) {
      const p = e.params;
      if (!isRecord(p) || unknownKey(p, ['github', 'contentful'])) return 'params may hold only github and contentful';
      if (p.github !== undefined) {
        const g = p.github;
        if (!isRecord(g) || unknownKey(g, ['repoName', 'collaborators', 'permission'])) return 'params.github is malformed';
        if (typeof g.repoName !== 'string' || !GITHUB_REPO_RE.test(g.repoName)) {
          return 'params.github.repoName must be a valid repository name';
        }
        if (
          !Array.isArray(g.collaborators) ||
          g.collaborators.length === 0 ||
          !g.collaborators.every((c) => typeof c === 'string' && GITHUB_LOGIN_RE.test(c)) ||
          hasDuplicates(g.collaborators.map((c) => String(c).toLowerCase()))
        ) {
          return 'params.github.collaborators must be one or more distinct GitHub usernames';
        }
        if (g.permission !== 'push') return 'params.github.permission must be push';
      }
      if (p.contentful !== undefined) {
        const c = p.contentful;
        if (!isRecord(c) || unknownKey(c, ['modelVersion', 'contentTypeIds'])) return 'params.contentful is malformed';
        if (!isNonEmptyString(c.modelVersion) || !isShortString(c.modelVersion, 64)) {
          return 'params.contentful.modelVersion is required';
        }
        if (
          !Array.isArray(c.contentTypeIds) ||
          !c.contentTypeIds.every((id) => typeof id === 'string' && CONTENTFUL_ID_RE.test(id))
        ) {
          return 'params.contentful.contentTypeIds must be Contentful ids';
        }
      }
    }
    if (!isOptionalString(e.startedBy) || !isShortString(e.startedBy ?? undefined, 320)) return 'startedBy must be an email';
    if (!isOptionalIsoTimestamp(e.startedAt)) return 'startedAt must be an ISO timestamp';
    if (!Array.isArray(e.steps)) return 'steps must be an array';
    for (const step of e.steps) {
      if (!isRecord(step)) return 'every step must be an object';
      const extra = unknownKey(step, [
        'stepId', 'executor', 'status', 'attempts', 'startedAt', 'finishedAt', 'result', 'adopted',
        'error', 'notBefore', 'doneBy',
      ]);
      if (extra) return `unknown step field: ${extra}`;
      if (!isNonEmptyString(step.stepId)) return 'every step needs a stepId';
      if (!isOneOf(step.executor, EXECUTOR_KEYS)) return 'every step needs a known executor';
      if (!isOneOf(step.status, STEP_STATUSES)) return `step status must be one of: ${STEP_STATUSES.join(', ')}`;
      if (!isFiniteNumber(step.attempts) || !Number.isInteger(step.attempts) || step.attempts < 0) {
        return 'step attempts must be a whole number';
      }
      if (
        !isOptionalIsoTimestamp(step.startedAt) ||
        !isOptionalIsoTimestamp(step.finishedAt) ||
        !isOptionalIsoTimestamp(step.notBefore)
      ) {
        return 'step timestamps must be ISO timestamps';
      }
      if (step.result !== undefined) {
        const allowed = STEP_RESULT_KEYS[step.executor as ExecutorKey];
        if (!isRecord(step.result) || !Object.values(step.result).every(isResultValue)) {
          return 'step result must hold short ids, names and URLs only';
        }
        const extraKey = unknownKey(step.result, allowed);
        if (extraKey) return `step result key not allowed for ${step.executor}: ${extraKey}`;
      }
      if (!isOptionalBoolean(step.adopted)) return 'step adopted must be a boolean';
      if (!isShortString(step.error, 1000)) return 'step error must be a short string';
      if (!isOptionalString(step.doneBy) || !isShortString(step.doneBy ?? undefined, 320)) return 'step doneBy must be an email';
    }
    if (hasDuplicates(e.steps.map((s) => (s as Record<string, unknown>).stepId))) {
      return 'step ids must not repeat';
    }
    if (!Array.isArray(e.log)) return 'log must be an array';
    for (const entry of e.log) {
      if (!isRecord(entry) || !isIsoTimestamp(entry.at) || !isNonEmptyString(entry.actor)) {
        return 'every log entry needs an ISO timestamp and an actor';
      }
      if (!isOneOf(entry.event, RUN_LOG_EVENTS)) return `log event must be one of: ${RUN_LOG_EVENTS.join(', ')}`;
      if (!isShortString(entry.actor, 320) || !isShortString(entry.stepId, 200)) return 'log actor and stepId must be short strings';
      if (unknownKey(entry, ['at', 'event', 'actor', 'stepId', 'detail'])) {
        return 'log entries hold at, event, actor, stepId and detail only';
      }
      if (!isShortString(entry.detail, 1000)) return 'log detail must be a short string';
    }
    if (!isIsoTimestamp(e.createdAt)) return 'createdAt must be an ISO timestamp';
    if (!isIsoTimestamp(e.updatedAt)) return 'updatedAt must be an ISO timestamp';
    return null;
  },
};

/**
 * Validate one entity payload. Returns null when valid, otherwise a human-readable
 * reason ("contacts[3]: name is required" style prefixing is the caller's job).
 */
export function validateEntity(
  entity: EntityName,
  payload: unknown,
): string | null {
  if (!isRecord(payload)) return 'record must be an object';
  if (!isUuid(payload.id)) return 'id must be a uuid';
  return validators[entity](payload);
}
