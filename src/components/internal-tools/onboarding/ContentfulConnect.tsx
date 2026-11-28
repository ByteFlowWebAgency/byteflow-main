'use client';

// Connect the client's Contentful space (ONBOARD-13 task 3). The client's admin installs
// ByteFlow Setup in the space from the install link; Tyrone enters the space ID; Check asks
// for an app token for that space environment (which only works if the app is installed)
// and reads the environment; Tyrone confirms the name shown. Shown inside the Setup panel.

import { useState } from 'react';
import { postConnection } from '@/lib/internal-tools/storage/client';
import DisconnectButton from './DisconnectButton';
import { errorMessage } from './stores';
import styles from './onboarding.module.css';

interface Found {
  spaceId: string;
  environmentId: string;
  label: string;
  /** The space's own name, when the app may read it. */
  spaceName: string | null;
}

export default function ContentfulConnect({
  onboardingId,
  installUrl,
  connected,
  disabled,
  onSaved,
}: {
  onboardingId: string;
  installUrl: string | null;
  connected?: { label: string; status: 'connected' | 'revoked' };
  disabled: boolean;
  onSaved: () => Promise<void> | void;
}) {
  const [spaceId, setSpaceId] = useState('');
  const [environmentId, setEnvironmentId] = useState('master');
  const [found, setFound] = useState<Found | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [disconnected, setDisconnected] = useState<string | null>(null);

  async function run(action: 'check' | 'save') {
    setBusy(true);
    setError(null);
    try {
      const body = { action, onboardingId, toolId: 'contentful' as const, spaceId: spaceId.trim(), environmentId: environmentId.trim() || 'master' };
      if (action === 'check') setFound(await postConnection<Found>(body));
      else {
        await postConnection(body);
        setFound(null);
        setSpaceId('');
        await onSaved();
      }
    } catch (e) {
      setError(errorMessage(e, action === 'check' ? 'Could not check the space.' : 'Could not save the connection.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.connectCard} role="group" aria-label="Contentful connection">
      <p className={styles.toolName}>
        Contentful:{' '}
        {connected?.status === 'connected'
          ? `connected to space ${connected.label}`
          : connected?.status === 'revoked'
            ? `access removed by the client (${connected.label}) — reconnect`
            : 'not connected'}
      </p>
      {installUrl && (
        <p className={styles.toolNote}>
          Send the client&apos;s space admin this install link:{' '}
          <a className={styles.inlineLink} href={installUrl} target="_blank" rel="noreferrer noopener">{installUrl}</a>
          . They install ByteFlow Setup in the website space (usually in the master environment).
        </p>
      )}
      <div className={styles.connectRow}>
        <label className={styles.connectLabel}>
          Space ID (Settings → General settings)
          <input className={styles.input} value={spaceId} onChange={(e) => { setSpaceId(e.target.value); setFound(null); }} autoComplete="off" spellCheck={false} />
        </label>
        <label className={styles.connectLabel}>
          Environment
          <input className={styles.input} value={environmentId} onChange={(e) => { setEnvironmentId(e.target.value); setFound(null); }} autoComplete="off" spellCheck={false} />
        </label>
        <button type="button" className={styles.ghostButton} disabled={disabled || busy || !spaceId.trim()} onClick={() => void run('check')}>
          {busy && !found ? 'Checking…' : 'Check connection'}
        </button>
      </div>
      {found && (
        <div className={styles.notice} role="status">
          Found ByteFlow Setup installed in space <strong>{found.spaceId}</strong>
          {found.spaceName ? <> (“{found.spaceName}”)</> : null}, environment {found.environmentId}. Check that this is the space ID the
          client sent for this website — confirming sets up the content model there.{' '}
          <button type="button" className={styles.primaryButton} disabled={disabled || busy} onClick={() => void run('save')}>
            Yes — connect space {found.spaceId}
          </button>
        </div>
      )}
      {error && <p className={`${styles.notice} ${styles.noticeWarning}`} role="alert">{error}</p>}
      {disconnected && <p className={styles.notice} role="status">Disconnected. {disconnected}</p>}
      {connected && (
        <DisconnectButton
          onboardingId={onboardingId}
          toolId="contentful"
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
