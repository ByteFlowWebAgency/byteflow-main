'use client';

// Read-only "Documents" list on a CRM organization (ONBOARD-06): every Document Builder
// document linked to this organization (documents.organization_id), from the cheap
// summaries index — never the document blobs. Same link target as the meetings dialog's
// "Documents for this client". Nothing here edits documents or the organization.

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { fetchDocumentSummaries, type DocumentSummaryRow } from '@/lib/internal-tools/storage/client';
import { formatDisplayDate } from '@/lib/internal-tools/format';
import { ensureLocalCopy } from '@/lib/onboarding/documents';
import styles from './CrmApp.module.css';

export default function OrganizationDocuments({ organizationId }: { organizationId: string }) {
  const router = useRouter();
  const [docs, setDocs] = useState<DocumentSummaryRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);

  // The editor reads only this browser's copy; make it current (pulling a teammate's
  // document, or a newer version) before navigating, so the link never opens "not found"
  // or a stale copy that would then autosave over newer work.
  const open = async (id: string) => {
    setOpening(id);
    setOpenError(null);
    const result = await ensureLocalCopy(id);
    setOpening(null);
    if (result.status === 'ready') router.push(`/internal/documents/${id}`);
    else setOpenError(result.status === 'missing' ? 'That document no longer exists.' : result.error);
  };

  useEffect(() => {
    let cancelled = false;
    setDocs(null);
    setError(null);
    fetchDocumentSummaries()
      .then((all) => {
        if (!cancelled) setDocs(all.filter((d) => d.organizationId === organizationId));
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load documents.');
      });
    return () => {
      cancelled = true;
    };
  }, [organizationId]);

  return (
    <section className={styles.section}>
      <h3 className={styles.sectionTitle}>Documents</h3>
      <div className={styles.refList}>
        {error ? (
          <p className={styles.hint} role="alert">
            Couldn’t load documents: {error}
          </p>
        ) : docs === null ? (
          <p className={styles.hint} role="status">
            Loading documents…
          </p>
        ) : docs.length === 0 ? (
          <p className={styles.hint}>No documents linked to this organization yet.</p>
        ) : (
          docs.map((doc) => (
            <div key={doc.id} className={styles.refRow}>
              <a
                href={`/internal/documents/${doc.id}`}
                className={styles.linkButton}
                aria-busy={opening === doc.id}
                onClick={(event) => {
                  event.preventDefault();
                  if (!opening) void open(doc.id);
                }}
                onAuxClick={(event) => event.preventDefault()}
              >
                {opening === doc.id ? 'Opening…' : doc.name}
              </a>
              <span className={styles.cellMuted}>{formatDisplayDate(doc.updatedAt)}</span>
            </div>
          ))
        )}
        {openError && (
          <p className={styles.hint} role="alert">
            {openError}
          </p>
        )}
      </div>
    </section>
  );
}
