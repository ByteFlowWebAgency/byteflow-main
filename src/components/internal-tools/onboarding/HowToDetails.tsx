'use client';

// "How to do this" for a checklist item or a plan step done by hand (ONBOARD-10, S2.15):
// the registry's instructions, filled with what is known about the client and visible
// [placeholders] for what isn't. Collapsed by default so the lists stay scannable.

import { Fragment, type ReactNode } from 'react';
import { howToFor, type HowToValues } from '@/lib/onboarding/howto';
import { getPlanAction } from '@/lib/onboarding/tools';
import styles from './onboarding.module.css';

// https URLs, without trailing punctuation.
const URL_RE = /(https:\/\/[^\s)"',]*[^\s)"',.])/g;

/** URLs written in the registry's own instructions — the only ones made clickable, so a
 * filled-in value (e.g. a client name that is a URL) never becomes a link. */
function registryUrls(id: string): Set<string> {
  const howTo = getPlanAction(id)?.howTo;
  const text = howTo ? [howTo.by, ...howTo.steps, howTo.doneWhen].join(' ') : '';
  return new Set(text.match(URL_RE) ?? []);
}

/** Plain text with the registry's https links made clickable (never HTML). */
function withLinks(text: string, allowed: Set<string>): ReactNode {
  const parts = text.split(URL_RE);
  return parts.map((part, i) =>
    i % 2 === 1 && allowed.has(part) ? (
      <a key={i} href={part} target="_blank" rel="noreferrer noopener">
        {part}
      </a>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}

export default function HowToDetails({
  id,
  label,
  values,
  summary = 'How to do this',
  open,
}: {
  /** A plan step id (`github.create-repo`) or checklist key (`plan.github.client-org`). */
  id: string;
  /** What the instructions are for, read by screen readers after the summary text. */
  label?: string;
  values: HowToValues;
  summary?: string;
  open?: boolean;
}) {
  const howTo = howToFor(id, values);
  if (!howTo) return null;
  const allowed = registryUrls(id);
  return (
    <details className={styles.howTo} open={open}>
      <summary>
        {summary}
        {label && <span className={styles.srOnly}>: {label}</span>}
      </summary>
      <p className={styles.howToBy}>
        <strong>Who:</strong> {howTo.by}
      </p>
      <ol className={styles.howToSteps}>
        {howTo.steps.map((step, i) => (
          <li key={i}>{withLinks(step, allowed)}</li>
        ))}
      </ol>
      <p className={styles.howToDone}>
        <strong>Done when</strong> {howTo.doneWhen}
      </p>
    </details>
  );
}
