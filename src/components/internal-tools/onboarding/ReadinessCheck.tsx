'use client';

// "Server setup check" (ONBOARD-14 task 4): which automatic-setup settings this server has,
// as present / missing only — never a value. Collapsed; loads when opened.

import { useState } from 'react';
import { fetchReadiness } from '@/lib/internal-tools/storage/client';
import type { Readiness } from '@/app/api/onboarding/readiness/route';
import { errorMessage } from './stores';
import styles from './onboarding.module.css';

function Row({ ok, label }: { ok: boolean; label: string }) {
  return (
    <li>
      <span aria-hidden="true">{ok ? '✓' : '✗'}</span> {label}
      <span className={styles.srOnly}>{ok ? ': present' : ': missing'}</span>
    </li>
  );
}

export default function ReadinessCheck() {
  const [data, setData] = useState<Readiness | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    try {
      setData(await fetchReadiness<Readiness>());
    } catch (e) {
      setError(errorMessage(e, 'Could not load the server setup check.'));
    }
  }

  return (
    <details className={styles.howTo} onToggle={(e) => { if ((e.target as HTMLDetailsElement).open && !data) void load(); }}>
      <summary>Server setup check</summary>
      {error && <p className={styles.toolNote}>{error}</p>}
      {data && (
        <ul className={styles.summaryList} aria-label="Server setup check">
          <Row ok={data.automaticSetupOn} label="Automatic setup switched on (ONBOARDING_PROVISIONING_ENABLED)" />
          <Row ok={data.allowListSet} label="People allowed to run setup (ONBOARDING_PROVISIONERS)" />
          <Row ok={data.youAreOnAllowList} label="You are on that list" />
          <Row ok={data.github.appId && data.github.slug} label="GitHub App id and slug" />
          <Row ok={data.github.keyUsable} label="GitHub App private key present and valid" />
          <Row ok={data.github.developerAccounts > 0} label={`Developer GitHub accounts to invite: ${data.github.developerAccounts}`} />
          <Row ok={data.contentful.appDefinitionId} label="Contentful app definition id" />
          <Row ok={data.contentful.keyUsable} label="Contentful app private key present and valid" />
          <li>
            {data.clientAccountsAllowed
              ? 'Real client accounts may be touched (ONBOARDING_ALLOW_CLIENT_ACCOUNTS=true — live server only).'
              : `Only practice (sandbox) accounts may be touched: ${data.sandboxAccounts} listed.`}
          </li>
        </ul>
      )}
    </details>
  );
}
