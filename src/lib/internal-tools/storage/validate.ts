// Per-entity structural validation, shared by the API routes (defense in depth on every
// write) and the client-side restore flow (all-or-nothing rejection of corrupt backup
// files before anything is sent). Deliberately checks shape and required fields, not
// business rules — screens own those.

import type { EntityName } from './types';
import {
  ONBOARDING_STATUSES,
  PLAN_LOG_EVENTS,
  PLAN_STATUSES,
  SERVICE_IDS,
  TOOL_MODES,
  WORKFLOW_ITEM_KINDS,
  WORKFLOW_ITEM_SOURCES,
  WORKFLOW_ITEM_STATUSES,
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
        typeof step.skipped !== 'boolean'
      ) {
        return 'every step needs id, toolId, action, mode, touches, sensitive and skipped';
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
