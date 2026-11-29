'use client';

// Disconnect a tool (ONBOARD-14 task 2): removes this app's connection record only. Nothing
// in the client's account is touched and run history is kept; afterwards it says exactly
// what to remove on the vendor's side.

import { useState } from 'react';
import { postConnection } from '@/lib/internal-tools/storage/client';
import { errorMessage } from './stores';
import styles from './onboarding.module.css';

export default function DisconnectButton({
  onboardingId,
  toolId,
  disabled,
  onDone,
}: {
  onboardingId: string;
  toolId: 'github' | 'contentful';
  disabled: boolean;
  /** Called with what to remove on the vendor's side; the caller shows it (this button
   * unmounts once the connection is gone). */
  onDone: (instructions: string) => Promise<void> | void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = toolId === 'github' ? 'GitHub' : 'Contentful';

  async function go() {
    setBusy(true);
    setError(null);
    try {
      const out = await postConnection<{ instructions: string }>({ action: 'disconnect', onboardingId, toolId });
      setConfirming(false);
      await onDone(out.instructions);
    } catch (e) {
      setError(errorMessage(e, 'Could not disconnect.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.connectRow}>
      {!confirming ? (
        <button type="button" className={styles.ghostButton} disabled={disabled} onClick={() => setConfirming(true)}>
          Disconnect {name}
        </button>
      ) : (
        <p className={`${styles.notice} ${styles.noticeWarning}`} role="alert">
          This removes ByteFlow&apos;s connection record only: nothing in the client&apos;s {name} account is changed, and the setup
          history is kept. Steps for {name} can&apos;t run until it is connected again.{' '}
          <button type="button" className={styles.primaryButton} disabled={disabled || busy} onClick={() => void go()}>
            {busy ? 'Disconnecting…' : `Yes — disconnect ${name}`}
          </button>{' '}
          <button type="button" className={styles.ghostButton} onClick={() => setConfirming(false)}>Cancel</button>
        </p>
      )}
      {error && <p className={`${styles.notice} ${styles.noticeWarning}`} role="alert">{error}</p>}
    </div>
  );
}
