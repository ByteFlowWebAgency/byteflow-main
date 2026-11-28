'use client';

// "Create document" / "Open document" for a workflow item of kind "document" (ONBOARD-06).
// The document id IS the workflow item id (lib/onboarding/documents.ts), so creating twice
// — double click, second tab, retry — always lands on one document.

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { docExists } from '@/lib/document-builder/storage';
import { ensureItemDocument, type PrefillSource } from '@/lib/onboarding/documents';
import type { TemplateItem } from '@/lib/onboarding/templates';
import type { WorkflowItem } from '@/lib/onboarding/types';
import { errorMessage, workflowItemStore } from './stores';
import styles from './onboarding.module.css';

export default function DocumentAction({
  item,
  template,
  existsOnServer,
  source,
  disabled,
  onLinked,
  onDocumentsChanged,
  onBusyChange,
}: {
  item: WorkflowItem;
  template: NonNullable<TemplateItem['document']>;
  /** The id appears in /api/documents/summaries. */
  existsOnServer: boolean;
  /** null when the onboarding's client is no longer in the CRM. */
  source: PrefillSource | null;
  disabled: boolean;
  onLinked: (item: WorkflowItem) => void;
  onDocumentsChanged: () => void;
  onBusyChange?: (delta: 1 | -1) => void;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const exists = existsOnServer || docExists(item.id);

  const run = async (open: boolean) => {
    setBusy(true);
    setError(null);
    setWarning(null);
    onBusyChange?.(1);
    let documentReady = false;
    try {
      const result = await ensureItemDocument(item, template.templateId, source);
      if (result.status === 'error') {
        setError(result.error);
        return;
      }
      documentReady = true;
      if (item.documentId !== result.id) {
        // Merge ONLY the link onto the item as the server holds it now, so a status change
        // that landed meanwhile is never written back over.
        const fresh = (await workflowItemStore.get(item.id)) ?? item;
        const linked = { ...fresh, documentId: result.id, updatedAt: new Date().toISOString() };
        await workflowItemStore.save(linked);
        onLinked(linked);
      }
      if (!result.pushed) {
        setWarning(
          'Saved in this browser only — the shared server copy failed, so teammates will see “Create document” until it reaches the server. Open it again to retry.',
        );
      }
      onDocumentsChanged();
      if (open) router.push(`/internal/documents/${result.id}`);
    } catch (err) {
      setError(
        documentReady
          ? `The document exists, but linking it to this item failed: ${errorMessage(err, 'unknown error')} Open it again to retry the link.`
          : errorMessage(err, 'Could not create the document.'),
      );
    } finally {
      setBusy(false);
      onBusyChange?.(-1);
    }
  };

  return (
    <div className={styles.itemActions}>
      <span className={styles.hint}>
        Template: {template.templateName} · {template.category}
      </span>
      {exists ? (
        <a
          href={`/internal/documents/${item.id}`}
          className={`${styles.ghostButton} ${styles.smallButton}`}
          aria-disabled={busy || disabled}
          onClick={(event) => {
            // Always open through the ensure step (current local copy) — including
            // modified clicks, which would otherwise bypass it in a new tab.
            event.preventDefault();
            if (!busy && !disabled) void run(true);
          }}
          onAuxClick={(event) => event.preventDefault()}
        >
          {busy ? 'Opening…' : 'Open document'}
        </a>
      ) : (
        <button
          type="button"
          className={`${styles.ghostButton} ${styles.smallButton}`}
          disabled={busy || disabled || !source}
          title={source ? undefined : 'The client is no longer in the CRM'}
          onClick={() => void run(false)}
        >
          {busy ? 'Creating…' : 'Create document'}
        </button>
      )}
      {!source && !exists && (
        <span className={styles.hint}>Client deleted from the CRM — can’t link a document.</span>
      )}
      {warning && <span className={styles.hint}>{warning}</span>}
      {error && (
        <span className={styles.formError} role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
