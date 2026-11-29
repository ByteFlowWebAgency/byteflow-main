import { MODE_DESCRIPTIONS, MODE_LABELS } from '@/lib/onboarding/labels';
import type { ToolMode } from '@/lib/onboarding/types';
import styles from './onboarding.module.css';

// Glyph shows how much of the setup the app does — full, half, none — and is paired with
// the word, so the badge never relies on colour alone (same rule as DocStatusBadge).
const COPY: Record<ToolMode, { glyph: string; className: string }> = {
  automated: { glyph: '●', className: 'badgeAutomated' },
  assisted: { glyph: '◐', className: 'badgeAssisted' },
  manual: { glyph: '○', className: 'badgeManual' },
};

export default function ModeBadge({ mode }: { mode: ToolMode }) {
  const copy = COPY[mode];
  return (
    <span className={`${styles.badge} ${styles[copy.className]}`} title={MODE_DESCRIPTIONS[mode]}>
      <span aria-hidden>{copy.glyph}</span>
      {MODE_LABELS[mode]}
    </span>
  );
}
