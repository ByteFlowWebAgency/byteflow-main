'use client';

// The onboarding's generated workflow (ONBOARD-05): grouped by service, then by phase in
// template order, each item with its due date and a status that saves immediately.
// Template placeholders carry a visible "Placeholder" badge.

import { useId, useMemo, useState, type ReactNode } from 'react';
import { formatDisplayDate } from '@/lib/internal-tools/format';
import { ITEM_KIND_LABELS, ITEM_STATUS_LABELS, SERVICE_LABELS } from '@/lib/onboarding/labels';
import { PHASE_ORDER, TEMPLATES, templateKeyFor } from '@/lib/onboarding/templates';
import { checklistOrder } from '@/lib/onboarding/plan';
import {
  SERVICE_IDS,
  WORKFLOW_ITEM_STATUSES,
  type WorkflowItem,
  type WorkflowItemStatus,
} from '@/lib/onboarding/types';
import { errorMessage, workflowItemStore } from './stores';
import styles from './onboarding.module.css';

/** Template order index per templateKey, for stable display order within a phase. */
const TEMPLATE_INDEX = new Map<string, number>(
  SERVICE_IDS.flatMap((service) =>
    TEMPLATES[service].map((t, i) => [templateKeyFor(service, t.key), i] as const),
  ),
);

function byTemplateOrder(a: WorkflowItem, b: WorkflowItem): number {
  const ia = TEMPLATE_INDEX.get(a.templateKey) ?? Number.MAX_SAFE_INTEGER;
  const ib = TEMPLATE_INDEX.get(b.templateKey) ?? Number.MAX_SAFE_INTEGER;
  if (ia !== ib) return ia - ib;
  return (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999');
}

function groupByPhase(items: WorkflowItem[], order: readonly string[]) {
  const phases = new Map<string, WorkflowItem[]>();
  for (const item of [...items].sort(byTemplateOrder)) {
    const list = phases.get(item.phase) ?? [];
    list.push(item);
    phases.set(item.phase, list);
  }
  const rank = (phase: string) => {
    const i = order.indexOf(phase);
    return i === -1 ? Number.MAX_SAFE_INTEGER : i;
  };
  return [...phases.entries()].sort(([a], [b]) => rank(a) - rank(b));
}

export interface WorkflowGroup {
  id: string;
  title: string;
  hint?: string;
  items: WorkflowItem[];
  phaseOrder: readonly string[];
}

/** Template items by service (+ a "removed services" group). Plan checklist items are
 * grouped by the caller (phase 7) and passed in as extra groups. */
export function templateGroups(items: WorkflowItem[]): WorkflowGroup[] {
  const template = items.filter((i) => i.source === 'template');
  const groups: WorkflowGroup[] = SERVICE_IDS.map((service) => ({
    id: service,
    title: SERVICE_LABELS[service],
    items: template.filter((i) => i.service === service && !i.serviceRemoved),
    phaseOrder: PHASE_ORDER[service],
  }));
  const removed = template.filter((i) => i.serviceRemoved);
  if (removed.length > 0) {
    groups.push({
      id: 'removed',
      title: 'Removed services',
      hint: 'These services were removed from the onboarding, but these items had progress, so they were kept.',
      items: removed,
      phaseOrder: [],
    });
  }
  return groups.filter((g) => g.items.length > 0);
}

/** The setup plan's manual steps (source 'plan', phase 7), as one checklist group. */
export function checklistGroups(items: WorkflowItem[]): WorkflowGroup[] {
  // Registry order (tool, then action) — not the database's order.
  const checklist = items
    .filter((i) => i.source === 'plan')
    .sort((a, b) => checklistOrder(a.templateKey) - checklistOrder(b.templateKey));
  if (checklist.length === 0) return [];
  return [
    {
      id: 'checklist',
      title: 'Tool setup checklist',
      hint: 'Steps a person does, from the setup plan. Open one to see how.',
      items: checklist,
      phaseOrder: [],
    },
  ];
}

function ItemRow({
  item,
  onChange,
  extra,
  disabled,
  onBusyChange,
}: {
  item: WorkflowItem;
  onChange: (item: WorkflowItem) => void;
  extra?: ReactNode;
  disabled: boolean;
  onBusyChange?: (delta: 1 | -1) => void;
}) {
  const uid = useId();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setStatus = async (status: WorkflowItemStatus) => {
    setSaving(true);
    setError(null);
    onBusyChange?.(1);
    const next = { ...item, status, updatedAt: new Date().toISOString() };
    try {
      await workflowItemStore.save(next);
      onChange(next);
    } catch (err) {
      setError(errorMessage(err, 'Could not update the status.'));
    } finally {
      setSaving(false);
      onBusyChange?.(-1);
    }
  };

  return (
    <li className={`${styles.itemCard} ${item.status === 'done' ? styles.itemCardDone : ''}`}>
      <span className={styles.itemTitle} id={`${uid}-title`}>
        {item.title}
      </span>
      <span className={styles.itemMeta}>
        <span>{ITEM_KIND_LABELS[item.kind]}</span>
        {item.placeholder && (
          <span
            className={`${styles.badge} ${styles.badgePlaceholder}`}
            title="Template content not filled in yet"
          >
            <span aria-hidden>◌</span>
            Placeholder
          </span>
        )}
        {item.serviceRemoved && (
          <span className={`${styles.badge} ${styles.badgeNeutral}`}>Service removed</span>
        )}
      </span>
      <span className={styles.itemDueLine}>
        Due {item.dueDate ? formatDisplayDate(item.dueDate) : '— no date yet'}
      </span>
      <div className={styles.itemStatusRow}>
        <label htmlFor={`${uid}-status`} className={styles.itemDueLabel}>
          Status
        </label>
        <select
          id={`${uid}-status`}
          className={styles.select}
          value={item.status}
          disabled={saving || disabled}
          aria-describedby={`${uid}-title`}
          onChange={(e) => void setStatus(e.target.value as WorkflowItemStatus)}
        >
          {WORKFLOW_ITEM_STATUSES.map((s) => (
            <option key={s} value={s}>
              {ITEM_STATUS_LABELS[s]}
            </option>
          ))}
        </select>
      </div>
      {extra}
      {error && (
        <span className={styles.formError} role="alert">
          {error}
        </span>
      )}
    </li>
  );
}

export default function WorkflowList({
  groups,
  hasStartDate,
  onItemChange,
  renderExtra,
  disabled = false,
  onBusyChange,
}: {
  groups: WorkflowGroup[];
  hasStartDate: boolean;
  onItemChange: (item: WorkflowItem) => void;
  /** Per-item extra controls (phase 6: document actions). */
  renderExtra?: (item: WorkflowItem) => ReactNode;
  /** True while the onboarding is saving: status controls lock so no save races the sync. */
  disabled?: boolean;
  /** Reports status saves starting (+1) and finishing (−1), so Save can wait for them. */
  onBusyChange?: (delta: 1 | -1) => void;
}) {
  const uid = useId();
  const total = useMemo(() => groups.reduce((n, g) => n + g.items.length, 0), [groups]);

  return (
    <section className={styles.section} aria-labelledby={`${uid}-workflow`}>
      <div className={styles.sectionHeader}>
        <h2 className={styles.sectionTitle} id={`${uid}-workflow`}>
          Workflow
        </h2>
      </div>
      {total === 0 ? (
        <p className={styles.summaryEmpty}>
          No workflow yet. Choose services and save, and the items appear here.
        </p>
      ) : (
        <>
          {!hasStartDate && (
            <p className={`${styles.notice} ${styles.noticeWarning} ${styles.spacedBottom}`}>
              No start date yet, so items have no due dates. Set one under Setup → Schedule and save.
            </p>
          )}
          {groups.map((group) => (
            <div key={group.id} className={styles.workflowGroup}>
              <h3 className={styles.groupTitle}>{group.title}</h3>
              {group.hint && <p className={styles.sectionHint}>{group.hint}</p>}
              {/* Board: one column per phase, in template order. */}
              <div className={styles.board}>
                {groupByPhase(group.items, group.phaseOrder).map(([phase, items]) => (
                  <section key={phase} className={styles.phaseColumn} aria-label={`${group.title}: ${phase}`}>
                    <div className={styles.phaseHead}>
                      <h4 className={styles.phaseTitle}>{phase}</h4>
                      <span className={styles.phaseCount}>
                        {items.filter((i) => i.status === 'done').length}/{items.length}
                      </span>
                    </div>
                    <ul className={styles.itemList}>
                      {items.map((item) => (
                        <ItemRow
                          key={item.id}
                          item={item}
                          onChange={onItemChange}
                          extra={renderExtra?.(item)}
                          disabled={disabled}
                          onBusyChange={onBusyChange}
                        />
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
