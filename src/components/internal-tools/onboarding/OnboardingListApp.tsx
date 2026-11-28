'use client';

// /internal/onboarding — every client onboarding, newest activity first, plus the way in to
// start a new one. Client names come from the CRM context (mounted at the layout).

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useCrm } from '@/components/crm/CrmContext';
import { formatDisplayDate } from '@/lib/internal-tools/format';
import { ONBOARDING_STATUS_LABELS, SERVICE_LABELS } from '@/lib/onboarding/labels';
import type { Onboarding } from '@/lib/onboarding/types';
import { errorMessage, onboardingStore } from './stores';
import styles from './onboarding.module.css';

export default function OnboardingListApp() {
  const crm = useCrm();
  const [onboardings, setOnboardings] = useState<Onboarding[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    onboardingStore
      .list()
      .then((list) => {
        if (cancelled) return;
        setOnboardings(list);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(errorMessage(err, 'Could not load onboardings.'));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [nonce]);

  const rows = useMemo(() => {
    const names = new Map(crm.data.organizations.map((o) => [o.id, o.name]));
    return [...onboardings]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((o) => ({ ...o, clientName: names.get(o.organizationId) ?? 'Client deleted' }));
  }, [onboardings, crm.data.organizations]);

  const busy = loading || (crm.loading && !crm.loadError);
  const failure = error ?? crm.loadError;

  return (
    <main className={styles.app}>
      <div className={styles.inner}>
        <div className={styles.toolbar}>
          <div>
            <p className={styles.breadcrumb}>
              <Link href="/internal">Internal tools</Link> › Onboarding
            </p>
            <h1 className={styles.title}>Client onboarding</h1>
            <p className={styles.subtitle}>
              Set up a client: services, project tooling, and the workflow that follows.
            </p>
          </div>
          <div className={styles.toolbarActions}>
            <Link href="/internal/onboarding/new" className={styles.primaryButton}>
              Start onboarding
            </Link>
          </div>
        </div>

        {busy ? (
          <div className={styles.stateBox} role="status">
            Loading onboardings…
          </div>
        ) : failure ? (
          <div className={`${styles.stateBox} ${styles.stateBoxError}`} role="alert">
            <p className={styles.stateTitle}>Couldn’t load onboardings</p>
            <p>{failure}</p>
            <button
              type="button"
              className={styles.ghostButton}
              onClick={() => {
                if (crm.loadError) crm.reload();
                setNonce((n) => n + 1);
              }}
            >
              Retry
            </button>
          </div>
        ) : rows.length === 0 ? (
          <div className={styles.stateBox}>
            <p className={styles.stateTitle}>No onboardings yet</p>
            <p>Start one for a new or existing CRM client.</p>
            <Link href="/internal/onboarding/new" className={styles.primaryButton}>
              Start onboarding
            </Link>
          </div>
        ) : (
          <section className={styles.section} aria-label="Onboardings">
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">Client</th>
                    <th scope="col">Services</th>
                    <th scope="col">Tools</th>
                    <th scope="col">Status</th>
                    <th scope="col">Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <Link href={`/internal/onboarding/${row.id}`}>{row.clientName}</Link>
                      </td>
                      <td>{row.services.map((s) => SERVICE_LABELS[s]).join(' + ')}</td>
                      <td>{row.tools.length}</td>
                      <td>{ONBOARDING_STATUS_LABELS[row.status]}</td>
                      <td>{formatDisplayDate(row.updatedAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
