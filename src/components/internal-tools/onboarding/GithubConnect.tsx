'use client';

// Connect the client's GitHub organization (ONBOARD-12 task 3, S2.9) — no redirect from
// GitHub is trusted. Tyrone sends the client the install link, types the organization name,
// presses Check (the server looks the installation up itself and verifies it), reads the
// organization shown, and confirms. Shown inside the Setup panel.

import { useState } from 'react';
import { postConnection } from '@/lib/internal-tools/storage/client';
import DisconnectButton from './DisconnectButton';
import { errorMessage } from './stores';
import styles from './onboarding.module.css';

interface Found {
  accountLogin: string;
  installationId: number;
  repositorySelection: string;
}

export default function GithubConnect({
  onboardingId,
  installUrl,
  connected,
  disabled,
  onSaved,
}: {
  onboardingId: string;
  installUrl: string | null;
  /** Current connection, if any. */
  connected?: { label: string; status: 'connected' | 'revoked' };
  disabled: boolean;
  onSaved: () => Promise<void> | void;
}) {
  const [org, setOrg] = useState('');
  const [found, setFound] = useState<Found | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [disconnected, setDisconnected] = useState<string | null>(null);

  async function check() {
    setBusy(true);
    setFound(null);
    setError(null);
    try {
      setFound(await postConnection<Found>({ action: 'check', onboardingId, toolId: 'github', org: org.trim() }));
    } catch (e) {
      setError(errorMessage(e, 'Could not check the organization.'));
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!found) return;
    setBusy(true);
    setError(null);
    try {
      await postConnection({ action: 'save', onboardingId, toolId: 'github', org: found.accountLogin, installationId: found.installationId });
      setFound(null);
      setOrg('');
      await onSaved();
    } catch (e) {
      setError(errorMessage(e, 'Could not save the connection.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.connectCard} role="group" aria-label="GitHub connection">
      <p className={styles.toolName}>
        GitHub:{' '}
        {connected?.status === 'connected'
          ? `connected to ${connected.label}`
          : connected?.status === 'revoked'
            ? `access removed by the client (${connected.label}) — reconnect`
            : 'not connected'}
      </p>
      {installUrl && (
        <p className={styles.toolNote}>
          Send the client&apos;s organization owner this install link:{' '}
          <a className={styles.inlineLink} href={installUrl} target="_blank" rel="noreferrer noopener">{installUrl}</a>
          . GitHub needs one repository picked: any existing one, or &ldquo;All repositories&rdquo; if the organization has none.
        </p>
      )}
      <div className={styles.connectRow}>
        <label className={styles.connectLabel}>
          Organization name (after github.com/)
          <input
            className={styles.input}
            value={org}
            onChange={(e) => {
              setOrg(e.target.value);
              setFound(null);
            }}
            placeholder="acme-inc"
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <button type="button" className={styles.ghostButton} disabled={disabled || busy || !org.trim()} onClick={() => void check()}>
          {busy && !found ? 'Checking…' : 'Check connection'}
        </button>
      </div>
      {found && (
        <div className={styles.notice} role="status">
          Found ByteFlow Setup installed on <strong>{found.accountLogin}</strong> (repository access: {found.repositorySelection}). Is
          this the client&apos;s organization?{' '}
          <button type="button" className={styles.primaryButton} disabled={disabled || busy} onClick={() => void save()}>
            Yes — connect {found.accountLogin}
          </button>
        </div>
      )}
      {error && <p className={`${styles.notice} ${styles.noticeWarning}`} role="alert">{error}</p>}
      {disconnected && <p className={styles.notice} role="status">Disconnected. {disconnected}</p>}
      {connected && (
        <DisconnectButton
          onboardingId={onboardingId}
          toolId="github"
          disabled={disabled}
          onDone={async (instructions) => {
            setDisconnected(instructions);
            await onSaved();
          }}
        />
      )}
    </div>
  );
}
