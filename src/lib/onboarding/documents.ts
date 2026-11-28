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
import type { Organization } from '@/lib/crm/types';
import { createStore } from '@/lib/internal-tools/storage/client';
import { formatDisplayDate } from '@/lib/internal-tools/format';
import { addDays } from './dates';
import { SERVICE_LABELS } from './labels';
import type { Onboarding, WorkflowItem } from './types';

const documentStore = createStore<BuiltDocument>('documents');

/** Everything pre-fill may read. All of it comes from CRM or onboarding records. */
export interface PrefillSource {
  organization: Organization;
  onboarding: Onboarding;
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

/**
 * Per-template rules. Deliberately NOT filled (ambiguous → would be a guess):
 * "Point of contact" (Project Overview, Onboarding Packet: on a client-facing document it
 * most likely means a ByteFlow person, not the client's contact), "Attendees" and "Date"
 * (Meeting Brief), "Goal", week rows, cover title/subtitle/date. See PROGRESS-ONBOARD.md.
 */
const RULES: Record<string, BlockRule[]> = {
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
