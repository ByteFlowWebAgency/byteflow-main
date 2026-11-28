'use client';

// "What's already on file" for a CRM organization: its own fields, its contacts and its
// deals. Read-only — editing stays in the CRM (link below), so onboarding never forks the
// CRM's edit/validation paths.

import Link from 'next/link';
import { useCrm } from '@/components/crm/CrmContext';
import { organizationReferences } from '@/lib/crm/references';
import { STAGE_LABELS } from '@/lib/crm/labels';
import styles from './onboarding.module.css';

export default function ClientSummary({ organizationId }: { organizationId: string }) {
  const { data } = useCrm();
  const org = data.organizations.find((o) => o.id === organizationId);
  if (!org) return null;
  const refs = organizationReferences(data, organizationId);

  return (
    <div className={styles.summary} aria-label={`On file for ${org.name}`}>
      <div className={styles.summaryBlock}>
        <h3>Organization</h3>
        <div className={styles.summaryList}>
          <span>
            <strong>{org.name}</strong>
          </span>
          {org.orgType && <span>Type: {org.orgType}</span>}
          {org.website ? (
            <span>
              Website:{' '}
              <a href={org.website} target="_blank" rel="noreferrer">
                {org.website}
              </a>
            </span>
          ) : (
            <span className={styles.summaryEmpty}>No website on file</span>
          )}
          {org.notes && <span>{org.notes}</span>}
          <span>
            <Link href={`/internal/crm?organization=${org.id}`} className={styles.inlineLink}>
              Edit in CRM
            </Link>
          </span>
        </div>
      </div>

      <div className={styles.summaryBlock}>
        <h3>Contacts</h3>
        {refs.contacts.length === 0 ? (
          <p className={styles.summaryEmpty}>No contacts on file.</p>
        ) : (
          <ul className={styles.summaryList}>
            {refs.contacts.map((c) => (
              <li key={c.id}>
                <strong>{c.name}</strong>
                {c.role ? ` · ${c.role}` : ''}
                {c.email ? ` · ${c.email}` : ''}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className={styles.summaryBlock}>
        <h3>Deals</h3>
        {refs.deals.length === 0 ? (
          <p className={styles.summaryEmpty}>No deals on file.</p>
        ) : (
          <ul className={styles.summaryList}>
            {refs.deals.map((d) => (
              <li key={d.id}>
                <strong>{d.title}</strong> · {STAGE_LABELS[d.stage]}
                {d.services?.length ? ` · ${d.services.join(', ')}` : ''}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
