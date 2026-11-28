// Onboarding → Document Builder (ONBOARD-06). Creates a real Document Builder document
// from a built-in template for a workflow item, pre-filled from the CRM client and the
// onboarding, linked to the client the existing way (BuiltDocument.organizationId →
// documents.organization_id). Browser-only: the builder's editor reads localStorage, so a
// document is opened only after it exists — up to date — in this browser.
//
// No builder logic is forked: instantiateTemplate (fresh ids), saveDoc (validation +
// sanitising + localStorage) and pushDocumentToServer (shared server copy) are the builder's
// own functions, called the same way the documents list's createFrom and Site Audit do; the
// local/server version rule is the builder's own sync rule (newer updatedAt wins).
//
// PRE-FILL RULE: per template (keyed by template id, never by label alone), only values
// that trace to a field on the client or onboarding record and land in a slot that
// unambiguously means that field. Everything else keeps the template's own [placeholder].
// Mapping and rationale: PROGRESS-ONBOARD.md, phase 6.

import { getBuiltInTemplate } from '@/components/internal-tools/document-builder/builtInTemplates';
import { instantiateTemplate } from '@/components/internal-tools/document-builder/templateStorage';
import { getDoc, saveDoc } from '@/lib/document-builder/storage';
import { pushDocumentToServer } from '@/lib/document-builder/sync';
import type { Block, BuiltDocument } from '@/lib/document-builder/types';
import type { Contact, Organization } from '@/lib/crm/types';
import { createStore } from '@/lib/internal-tools/storage/client';
import { formatDisplayDate } from '@/lib/internal-tools/format';
import { addDays } from './dates';
import { MEETING_CADENCE_DAYS } from './defaults';
import { dueDateFor } from './generate';
import { SERVICE_LABELS } from './labels';
import { templateEntryFor } from './templates';
import type { Onboarding, WorkflowItem } from './types';

const documentStore = createStore<BuiltDocument>('documents');

/** Everything pre-fill may read. All of it comes from CRM or onboarding records. */
export interface PrefillSource {
  organization: Organization;
  /** The organization's CRM contacts (Contact.organizationId === organization.id). */
  contacts: Contact[];
  onboarding: Onboarding;
}

/** A workflow item's due date for this onboarding, as display text (null if unknown). */
function itemDue(templateKey: string, onboarding: Onboarding): string | null {
  const entry = templateEntryFor(templateKey);
  if (!entry) return null;
  const due = dueDateFor(entry.due, onboarding);
  return due ? formatDisplayDate(due) : null;
}

/** "December 1, 2026 → January 26, 2027 (8 weeks)", or null without a start date. */
export function timelineText(onboarding: Pick<Onboarding, 'startDate' | 'deliveryWeeks'>): string | null {
  if (!onboarding.startDate) return null;
  const delivery = addDays(onboarding.startDate, onboarding.deliveryWeeks * 7);
  const weeks = `${onboarding.deliveryWeeks} week${onboarding.deliveryWeeks === 1 ? '' : 's'}`;
  return `${formatDisplayDate(onboarding.startDate)} → ${formatDisplayDate(delivery)} (${weeks})`;
}

type BlockRule = (block: Block, src: PrefillSource) => Block;

/** Fill key/value rows by exact label; labels without a value keep their placeholder. */
const keyValues =
  (values: (src: PrefillSource) => Record<string, string | null>): BlockRule =>
  (block, src) => {
    if (block.type !== 'keyValueList') return block;
    const byLabel = values(src);
    return {
      ...block,
      items: block.items.map((row) => (byLabel[row.label] ? { ...row, value: byLabel[row.label]! } : row)),
    };
  };

/** Project details shared by the Client Onboarding templates (labels are theirs). */
const projectDetails = keyValues((src) => {
  const { onboarding, organization } = src;
  const launch = onboarding.startDate ? addDays(onboarding.startDate, onboarding.deliveryWeeks * 7) : null;
  return {
    Client: organization.name,
    'Current website': organization.website ?? null,
    Services: onboarding.services.map((s) => SERVICE_LABELS[s]).join(' + '),
    'Project start': onboarding.startDate ? formatDisplayDate(onboarding.startDate) : null,
    'Target launch': launch ? formatDisplayDate(launch) : null,
    'Delivery window': `${onboarding.deliveryWeeks} week${onboarding.deliveryWeeks === 1 ? '' : 's'}`,
    'Check-in cadence': MEETING_CADENCE_DAYS === 7 ? 'Weekly' : `Every ${MEETING_CADENCE_DAYS} days`,
  };
});

/** The Discovery Questionnaire's "Your team" table (Name | Role | Email) IS the client's
 * people by design — filled from the client's CRM contacts. */
const clientTeam: BlockRule = (block, src) => {
  if (block.type !== 'table' || block.header.join('|') !== 'Name|Role|Email' || src.contacts.length === 0) {
    return block;
  }
  return { ...block, rows: src.contacts.map((c) => [c.name, c.role ?? '[Role]', c.email ?? '[email]']) };
};

/** Fill a date column for rows whose first cell names a milestone the workflow schedules
 * (the date is that workflow item's due date). Other rows keep their placeholder. */
const milestoneDates =
  (column: string, rows: Record<string, string>): BlockRule =>
  (block, src) => {
    if (block.type !== 'table') return block;
    const col = block.header.indexOf(column);
    if (col === -1) return block;
    return {
      ...block,
      rows: block.rows.map((row) => {
        const key = rows[row[0]];
        const due = key ? itemDue(key, src.onboarding) : null;
        return due ? row.map((cell, i) => (i === col ? due : cell)) : row;
      }),
    };
  };

/**
 * Per-template rules. Deliberately NOT filled (ambiguous → would be a guess):
 * "Point of contact" (Project Overview, Onboarding Packet: on a client-facing document it
 * most likely means a ByteFlow person, not the client's contact), "Attendees" and "Date"
 * (Meeting Brief), "Goal", week rows, cover title/subtitle/date. See PROGRESS-ONBOARD.md.
 */
const RULES: Record<string, BlockRule[]> = {
  // ---- Client Onboarding templates (purpose-built for this workflow) ----
  'tpl-onb-discovery': [projectDetails, clientTeam],
  'tpl-onb-requirements': [projectDetails],
  'tpl-onb-project-plan': [projectDetails],
  'tpl-onb-meetings': [
    projectDetails,
    milestoneDates('When', {
      Kickoff: 'website.meetings.kickoff',
      'Pre-launch review': 'website.delivery.pre-launch-review',
      Launch: 'website.delivery.launch',
    }),
  ],
  'tpl-onb-delivery': [
    projectDetails,
    milestoneDates('Target date', {
      'Kickoff meeting': 'website.meetings.kickoff',
      'Requirements signed off': 'website.requirements.document',
      'Project plan approved': 'website.planning.project-plan',
      'Pre-launch review': 'website.delivery.pre-launch-review',
      Launch: 'website.delivery.launch',
    }),
  ],
  // ---- Older general-purpose built-ins (still valid if mapped later) ----
  // Meeting Brief → "Org" is the client.
  'tpl-meeting-brief': [keyValues((src) => ({ Org: src.organization.name }))],
  // Project Overview → "Timeline" is the engagement window.
  'tpl-project-overview': [keyValues((src) => ({ Timeline: timelineText(src.onboarding) }))],
  // Scope Memo → one deliverable row per selected service; other cells keep the template's
  // own placeholder text from its first row.
  'tpl-scope-memo': [
    (block, src) => {
      if (block.type !== 'table' || block.header[0] !== 'Deliverable' || src.onboarding.services.length === 0) {
        return block;
      }
      const templateRow = block.rows[0] ?? [];
      return {
        ...block,
        rows: src.onboarding.services.map((service) =>
          block.header.map((_, i) => (i === 0 ? SERVICE_LABELS[service] : (templateRow[i] ?? ''))),
        ),
      };
    },
  ],
  // Thank You / Onboarding Packet → cover only (applied to every template below).
  'tpl-onboarding': [],
};

/** Pure: the template document with the traceable client/onboarding values filled in. */
export function prefillDocument(
  doc: BuiltDocument,
  src: PrefillSource,
  title: string,
  templateId: string,
): BuiltDocument {
  const rules = RULES[templateId] ?? [];
  return {
    ...doc,
    name: `${src.organization.name} — ${title}`,
    organizationId: src.organization.id,
    pages: doc.pages.map((page) => ({
      ...page,
      // "Prepared for" on a cover is the client in every template that has one. Only touch
      // a cover that already has fields (coverFields carries a required title).
      ...(page.kind === 'cover' && page.coverFields
        ? { coverFields: { ...page.coverFields, clientName: src.organization.name } }
        : {}),
      blocks: page.blocks.map((block) => rules.reduce((b, rule) => rule(b, src), block)),
    })),
  };
}

export type LocalCopyResult =
  | { status: 'ready'; pushed: boolean }
  | { status: 'missing' }
  | { status: 'error'; error: string };

/**
 * Make this browser's copy of a document current before the editor opens it — the builder's
 * own sync rule, for one document: the newer `updatedAt` wins (server newer → pull it down
 * through saveDoc, local newer → push it up). Without this, opening a stale local copy and
 * typing would autosave over a teammate's newer server copy. A local copy the server lacks
 * is pushed (the builder has no delete tombstones, so this can resurrect a document deleted
 * elsewhere — the documents list behaves the same way).
 */
export async function ensureLocalCopy(id: string): Promise<LocalCopyResult> {
  const local = getDoc(id);
  let remote: BuiltDocument | null;
  try {
    remote = await documentStore.get(id);
  } catch {
    // Offline: an existing local copy can still be opened; nothing else is possible.
    return local ? { status: 'ready', pushed: false } : { status: 'error', error: 'Could not reach the server.' };
  }
  if (remote && (!local || remote.updatedAt > local.updatedAt)) {
    const saved = saveDoc(remote);
    return saved.ok ? { status: 'ready', pushed: true } : { status: 'error', error: saved.error };
  }
  if (local && (!remote || local.updatedAt > remote.updatedAt)) {
    return { status: 'ready', pushed: await pushDocumentToServer(local) };
  }
  return local ? { status: 'ready', pushed: true } : { status: 'missing' };
}

export type EnsureResult =
  | { status: 'created' | 'existing'; id: string; pushed: boolean }
  | { status: 'error'; error: string };

/**
 * Make sure the workflow item's document exists — current — in THIS browser (and on the
 * server), creating it from the template only if it exists nowhere. Idempotent and
 * duplicate-proof: the document id IS the workflow item id, so repeated clicks, a second
 * tab or a retry after a partial failure all land on one document.
 */
export async function ensureItemDocument(
  item: WorkflowItem,
  templateId: string,
  src: PrefillSource | null,
): Promise<EnsureResult> {
  const id = item.id;
  const existing = await ensureLocalCopy(id);
  if (existing.status === 'error') return existing;
  if (existing.status === 'ready') return { status: 'existing', id, pushed: existing.pushed };

  if (!src) {
    return { status: 'error', error: 'This onboarding’s client is not in the CRM, so a document can’t be linked to it.' };
  }
  const template = getBuiltInTemplate(templateId);
  if (!template) return { status: 'error', error: `Document template "${templateId}" not found.` };
  const doc = prefillDocument({ ...instantiateTemplate(template), id }, src, item.title, templateId);
  const saved = saveDoc(doc);
  if (!saved.ok) return { status: 'error', error: saved.error };
  // Push the validated copy saveDoc stored (e.g. name trimmed to the builder's limit).
  const pushed = await pushDocumentToServer(getDoc(id) ?? doc);
  return { status: 'created', id, pushed };
}
