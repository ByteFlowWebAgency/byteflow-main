'use client';

// The Setup panel (ONBOARD-11 task 6), on the Plan tab once the plan is approved. It shows
// the run for this approval: each step's status, attempts, result links and error; Retry;
// Start setup (runs the steps in order from the browser, one request per step, stopping at
// the first step that doesn't finish); and, for every open step, "Do it by hand" with the
// step's instructions and "Mark done by hand" (S2.15). When automatic setup isn't available
// on this server or to this user, it says so and the plan is a checklist.

import { useCallback, useEffect, useState } from 'react';
import ConfirmDialog from '@/components/internal-tools/ConfirmDialog';
import { fetchProvisioning, postProvisioning } from '@/lib/internal-tools/storage/client';
import type { HowToValues } from '@/lib/onboarding/howto';
import { RUN_EVENT_LABELS, RUN_STATUS_LABELS, STEP_STATUS_LABELS } from '@/lib/onboarding/labels';
import type { ProvisionView, StepView } from '@/lib/onboarding/provision/executor';
import { FINISHED } from '@/lib/onboarding/run';
import { renderBriefing } from '@/lib/onboarding/briefing';
import type { Onboarding, RunParams, SetupPlan } from '@/lib/onboarding/types';
import { cliImportFile, fieldListText, MODEL_IS_PLACEHOLDER, MODEL_VERSION, STARTER_MODEL } from '@/lib/onboarding/contentfulModel';
import ContentfulConnect from './ContentfulConnect';
import GithubConnect from './GithubConnect';
import HowToDetails from './HowToDetails';
import ReadinessCheck from './ReadinessCheck';
import { errorMessage } from './stores';
import styles from './onboarding.module.css';

const RUNNABLE = new Set(['pending', 'retryable', 'failed', 'blocked']);

const AVAILABILITY_TEXT = {
  off: 'Automatic setup is off on this server. Finish the steps by hand below — each one has instructions.',
  'not-allowed': 'You aren’t on the list of people who can run automatic setup. Finish the steps by hand below, or ask Tyrone.',
  'not-configured': 'Automatic setup isn’t configured on this server yet. Finish the steps by hand below — each one has instructions.',
} as const;

function when(iso: string) {
  return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

/** The first unfinished step, if the app may run it now (else null: a person must act). */
function nextRunnable(view: ProvisionView): StepView | null {
  const next = view.run?.steps.find((s) => !FINISHED.includes(s.status));
  if (!next || !RUNNABLE.has(next.status) || !next.provisioner || next.waitingFor) return null;
  if (next.status === 'retryable' && next.notBefore && next.notBefore > new Date().toISOString()) return null;
  return next;
}

function resultLinks(step: StepView) {
  const r = step.result ?? {};
  const links: { href: string; label: string }[] = [];
  for (const [key, label] of [['htmlUrl', 'Open repository'], ['commitUrl', 'Open commit']] as const) {
    const v = r[key];
    if (typeof v === 'string' && v.startsWith('https://')) links.push({ href: v, label });
  }
  return links;
}

/** Offer a text file to save (the by-hand briefing files; rendered in the browser). */
function download(path: string, content: string, type = 'text/markdown;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = path.split('/').pop() ?? path;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const REPO_RE = /^(?!\.{1,2}$)[A-Za-z0-9._-]{1,100}$/;

export default function SetupPanel({
  onboardingId,
  onboarding,
  plan,
  howToValues,
  disabled,
  onBusyChange,
}: {
  onboardingId: string;
  /** The saved onboarding (the briefing files are rendered from it). */
  onboarding: Onboarding;
  plan: SetupPlan;
  howToValues: HowToValues;
  /** Another write on the page is in flight. */
  disabled: boolean;
  onBusyChange?: (delta: 1 | -1) => void;
}) {
  const [data, setData] = useState<ProvisionView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<null | { kind: 'start' } | { kind: 'by-hand'; stepId: string }>(null);
  const [repoName, setRepoName] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);

  const titleOf = (stepId: string) => plan.steps.find((s) => s.id === stepId)?.action ?? stepId;

  const refresh = useCallback(async () => {
    try {
      setData(await fetchProvisioning<ProvisionView>(onboardingId));
      setError(null);
    } catch (e) {
      setError(errorMessage(e, 'Could not load the setup run.'));
    }
  }, [onboardingId]);

  useEffect(() => {
    void refresh();
  }, [refresh, plan.approvedAt, plan.status]);

  // While another tab or person holds the step lock, re-check every few seconds.
  useEffect(() => {
    if (!data?.busy || working) return;
    const timer = setTimeout(() => void refresh(), 3000);
    return () => clearTimeout(timer);
  }, [data, working, refresh]);

  /** Run one write; keeps the page's write interlock while it is in flight. */
  async function act(label: string, body: Parameters<typeof postProvisioning>[0]): Promise<ProvisionView | null> {
    setWorking(label);
    onBusyChange?.(1);
    try {
      const next = await postProvisioning<ProvisionView>(body);
      setData(next);
      setError(null);
      return next;
    } catch (e) {
      setError(errorMessage(e, 'The request failed.'));
      await refresh();
      return null;
    } finally {
      onBusyChange?.(-1);
      setWorking(null);
    }
  }

  /** Run steps in order from `view`, one request each, until one doesn't finish. */
  async function runOn(view: ProvisionView | null) {
    while (view?.run && view.run.status === 'active') {
      const next = nextRunnable(view);
      if (!next) break;
      view = await act(next.stepId, { action: 'run', onboardingId, stepId: next.stepId });
      const after = view?.run?.steps.find((s) => s.stepId === next.stepId);
      if (!after || after.status !== 'succeeded') break;
    }
  }

  /** Start setup with the frozen parameters, then run steps in order. */
  async function startAndRun(params: RunParams) {
    await runOn(await act('start', { action: 'start', onboardingId, params }));
  }

  /** Retry one step; if it succeeds, carry on with the steps after it. */
  async function retry(stepId: string) {
    const view = await act(stepId, { action: 'run', onboardingId, stepId });
    if (view?.run?.steps.find((s) => s.stepId === stepId)?.status === 'succeeded') await runOn(view);
  }

  if (!data) {
    if (plan.status !== 'approved') return null;
    return (
      <div className={styles.planAsideCard} aria-label="Setup">
        <h3 className={styles.phaseTitle}>Setup</h3>
        <p className={styles.toolNote}>{error ?? 'Loading setup…'}</p>
      </div>
    );
  }

  const { run, availability } = data;
  const busy = disabled || working !== null || data.busy;
  const automatic = availability.automatic;
  // A withdrawn approval: show only what the stopped run already did (if anything).
  if (!data.approved && run?.status !== 'stopped') return null;
  const canContinue = automatic && run?.status === 'active' && nextRunnable(data) !== null && working === null;
  const willRun = (stepId: string) => run?.steps.some((s) => s.stepId === stepId && s.status !== 'skipped') ?? false;
  const needsRepo = willRun('github.create-repo') || willRun('github.grant-access') || willRun('claude-code.briefing-files');
  const needsDevelopers = willRun('github.grant-access');
  const repoValue = repoName ?? data.options.suggestedRepoName ?? '';
  const startProblem =
    needsRepo && !REPO_RE.test(repoValue)
      ? 'Enter a repository name (letters, digits, dots, dashes, underscores).'
      : needsDevelopers && chosen.length === 0
        ? 'Tick at least one developer to invite.'
        : null;
  const needsModel = willRun('contentful.import-model');
  const startParams: RunParams = {
    ...(needsRepo ? { github: { repoName: repoValue, collaborators: needsDevelopers ? chosen : [], permission: 'push' as const } } : {}),
    ...(needsModel ? { contentful: { modelVersion: MODEL_VERSION, contentTypeIds: STARTER_MODEL.map((t) => t.id) } } : {}),
  };
  // Instructions use the frozen parameters and connected accounts once they exist.
  const values: HowToValues = {
    ...howToValues,
    repo: run?.params?.github?.repoName ?? (repoValue || howToValues.repo),
    developers: run?.params?.github?.collaborators ?? null,
    org: data.accounts.github?.label ?? null,
    space: data.accounts.contentful?.label ?? null,
  };
  const githubPending = Boolean(run?.steps.some((s) => s.executor.startsWith('github.') && s.status !== 'skipped' && !FINISHED.includes(s.status)));
  const contentfulPending = Boolean(run?.steps.some((s) => s.executor.startsWith('contentful.') && s.status !== 'skipped' && !FINISHED.includes(s.status)));

  return (
    <section className={styles.setupPanel} aria-label="Setup">
      <div className={styles.setupHeader}>
        <h3 className={styles.phaseTitle}>Setup</h3>
        {run && <span className={`${styles.badge} ${styles.badgeNeutral}`}>{RUN_STATUS_LABELS[run.status]}</span>}
      </div>

      {!automatic && <p className={`${styles.notice} ${styles.spacedBottom}`} role="status">{AVAILABILITY_TEXT[availability.reason]}</p>}
      {error && <p className={`${styles.notice} ${styles.noticeWarning} ${styles.spacedBottom}`} role="alert">{error}</p>}
      {data.busy && !working && (
        <p className={`${styles.notice} ${styles.spacedBottom}`} role="status">
          A setup step is running right now (another tab or person). This updates by itself.{' '}
          <button type="button" className={styles.ghostButton} onClick={() => void refresh()}>Refresh</button>
        </p>
      )}

      {!run ? (
        <p className={styles.toolNote}>
          {data.approved ? 'Preparing the setup run…' : 'The plan isn’t approved (or changed since it was approved), so nothing can run. Review and approve it again.'}
        </p>
      ) : (
        <>
          {automatic && (githubPending || data.accounts.github) && (run.status === 'ready' || run.status === 'active') && (
            <GithubConnect
              onboardingId={onboardingId}
              installUrl={data.options.githubInstallUrl}
              connected={data.accounts.github}
              disabled={busy}
              onSaved={refresh}
            />
          )}
          {automatic && (contentfulPending || data.accounts.contentful) && (run.status === 'ready' || run.status === 'active') && (
            <ContentfulConnect
              onboardingId={onboardingId}
              installUrl={data.options.contentfulInstallUrl}
              connected={data.accounts.contentful}
              disabled={busy}
              onSaved={refresh}
            />
          )}
          {run.status === 'ready' && automatic && confirm?.kind !== 'start' && (
            <button type="button" className={styles.primaryButton} disabled={busy} onClick={() => setConfirm({ kind: 'start' })}>
              {working === 'start' ? 'Starting…' : 'Start setup'}
            </button>
          )}
          {run.status === 'ready' && automatic && confirm?.kind === 'start' && (
            <fieldset className={styles.startForm}>
              <legend className={styles.phaseTitle}>Start setup</legend>
              {needsRepo && (
                <label className={styles.connectLabel}>
                  Repository name (in the client&apos;s organization)
                  <input className={styles.input} value={repoValue} onChange={(e) => setRepoName(e.target.value.trim())} spellCheck={false} />
                </label>
              )}
              {needsDevelopers && (
                <div role="group" aria-label="Developers to invite with Write access">
                  <p className={styles.toolNote}>Invite with Write access (none is pre-ticked):</p>
                  {data.options.collaborators.length === 0 && (
                    <p className={styles.toolNote}>No developer accounts are configured on this server (ONBOARDING_GITHUB_COLLABORATORS).</p>
                  )}
                  {data.options.collaborators.map((c) => (
                    <label key={c} className={styles.checkRow}>
                      <input
                        type="checkbox"
                        checked={chosen.includes(c)}
                        onChange={(e) => setChosen((list) => (e.target.checked ? [...list, c] : list.filter((x) => x !== c)))}
                      />{' '}
                      {c}
                    </label>
                  ))}
                </div>
              )}
              <p className={styles.notice}>
                {[
                  willRun('github.create-repo') && `Create private repository ${data.accounts.github?.label ?? '[organization]'}/${repoValue || '[name]'}`,
                  needsDevelopers && `invite ${chosen.length > 0 ? chosen.join(', ') : '[developers]'} with Write`,
                  needsModel &&
                    `create and publish ${STARTER_MODEL.length} content types (${STARTER_MODEL.map((t) => t.id).join(', ')}${MODEL_IS_PLACEHOLDER ? ' — placeholder model' : ''}) in space ${data.accounts.contentful?.label ?? '[space]'}`,
                  willRun('claude-code.briefing-files') && 'commit 2 briefing files',
                ]
                  .filter(Boolean)
                  .join('; ')}
                . Nothing is ever deleted, and each step checks what already exists first.
              </p>
              {startProblem && <p className={`${styles.toolNote} ${styles.setupError}`}>{startProblem}</p>}
              <div className={styles.connectRow}>
                <button
                  type="button"
                  className={styles.primaryButton}
                  disabled={busy || startProblem !== null}
                  onClick={() => {
                    setConfirm(null);
                    void startAndRun(startParams);
                  }}
                >
                  Confirm and start
                </button>
                <button type="button" className={styles.ghostButton} onClick={() => setConfirm(null)}>Cancel</button>
              </div>
            </fieldset>
          )}
          {canContinue && (
            <button type="button" className={styles.primaryButton} disabled={busy} onClick={() => void runOn(data)}>
              Continue setup
            </button>
          )}
          {run.status === 'complete' && <p className={styles.notice} role="status">Every step is done.</p>}

          <ol className={styles.itemList} aria-label="Setup steps">
            {run.steps.map((step, i) => {
              const open = !FINISHED.includes(step.status);
              const canRetry =
                automatic && run.status === 'active' && step.provisioner && !step.waitingFor && step.attempts > 0 && RUNNABLE.has(step.status);
              const tooSoon = step.status === 'retryable' && Boolean(step.notBefore) && step.notBefore! > new Date().toISOString();
              return (
                <li key={step.stepId} className={styles.setupStep}>
                  <div className={styles.setupStepHead}>
                    <span className={styles.toolNote}>{String(i + 1).padStart(2, '0')}</span>
                    <strong className={styles.toolName}>{titleOf(step.stepId)}</strong>
                    <span className={`${styles.badge} ${step.status === 'succeeded' || step.status === 'done-by-hand' ? styles.badgeAutomated : styles.badgeNeutral}`}>
                      {STEP_STATUS_LABELS[step.status]}
                    </span>
                  </div>
                  <div className={styles.setupStepMeta}>
                    {step.attempts > 0 && <span>Attempts: {step.attempts}</span>}
                    {step.adopted && <span>Already existed — adopted, nothing recreated.</span>}
                    {step.stepId === 'contentful.import-model' && MODEL_IS_PLACEHOLDER && <span>Placeholder model ({MODEL_VERSION})</span>}
                    {step.doneBy && <span>Marked done by {step.doneBy}</span>}
                    {resultLinks(step).map((l) => (
                      <a key={l.href} className={styles.inlineLink} href={l.href} target="_blank" rel="noreferrer noopener">{l.label}</a>
                    ))}
                  </div>
                  {step.error && <p className={`${styles.toolNote} ${styles.setupError}`}>{step.error}</p>}
                  {step.notBefore && step.status === 'retryable' && <p className={styles.toolNote}>Retry allowed after {when(step.notBefore)}.</p>}
                  {open && step.waitingFor && automatic && <p className={styles.toolNote}>{step.waitingFor}</p>}
                  {open && automatic && run.status !== 'stopped' && !step.provisioner && step.status !== 'by-hand-required' && (
                    <p className={styles.toolNote}>This step can’t run automatically on this server yet — do it by hand.</p>
                  )}
                  {canRetry && (
                    <button
                      type="button"
                      className={styles.ghostButton}
                      disabled={busy || tooSoon}
                      aria-label={`Retry: ${titleOf(step.stepId)}`}
                      onClick={() => void retry(step.stepId)}
                    >
                      {working === step.stepId ? 'Retrying…' : 'Retry'}
                    </button>
                  )}
                  {open && (run.status === 'ready' || run.status === 'active') && (
                    <div className={styles.setupByHand}>
                      <HowToDetails id={step.stepId} label={titleOf(step.stepId)} values={values} summary="Do it by hand" open={!automatic || step.status === 'by-hand-required'} />
                      {step.stepId === 'contentful.import-model' && (
                        <div className={styles.connectRow}>
                          <button type="button" className={styles.ghostButton} onClick={() => download('content-model.json', cliImportFile(), 'application/json')}>
                            Download content-model.json (CLI import)
                          </button>
                          <button type="button" className={styles.ghostButton} onClick={() => download('content-model-fields.txt', fieldListText(), 'text/plain;charset=utf-8')}>
                            Download the field list
                          </button>
                        </div>
                      )}
                      {step.stepId === 'claude-code.briefing-files' && (
                        <div className={styles.connectRow}>
                          {renderBriefing(onboarding, howToValues.client ?? '[client name]').map((f) => (
                            <button key={f.path} type="button" className={styles.ghostButton} onClick={() => download(f.path, f.content)}>
                              Download {f.path}
                            </button>
                          ))}
                        </div>
                      )}
                      <button
                        type="button"
                        className={styles.ghostButton}
                        disabled={busy}
                        aria-label={`Mark done by hand: ${titleOf(step.stepId)}`}
                        onClick={() => setConfirm({ kind: 'by-hand', stepId: step.stepId })}
                      >
                        Mark done by hand
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>

          {run.status === 'stopped' && (
            <p className={`${styles.notice} ${styles.noticeWarning}`} role="status">
              This run stopped because the plan changed after approval. Steps already done keep their results
              {run.steps.some((s) => s.status === 'succeeded') ? ` (${run.steps.filter((s) => s.status === 'succeeded').map((s) => titleOf(s.stepId)).join('; ')})` : ''}.
              Approve the plan again to continue; existing results are checked and adopted, not recreated.
            </p>
          )}

          <details className={styles.howTo}>
            <summary>Setup log ({run.log.length})</summary>
            <ol className={styles.auditLog} aria-label="Setup log">
              {run.log.map((entry, i) => (
                <li key={`${entry.at}-${i}`}>
                  <time dateTime={entry.at}>{when(entry.at)}</time>
                  <strong>{RUN_EVENT_LABELS[entry.event]}</strong>
                  {entry.stepId && <span>{titleOf(entry.stepId)}</span>}
                  <span>by {entry.actor}</span>
                  {entry.detail && <span className={styles.toolNote}>— {entry.detail}</span>}
                </li>
              ))}
            </ol>
          </details>
          <ReadinessCheck />
          {data.history.length > 0 && (
            <p className={styles.toolNote}>
              Earlier runs: {data.history.map((h) => `${RUN_STATUS_LABELS[h.status].toLowerCase()} (${h.succeeded} done)`).join(', ')}.
            </p>
          )}
        </>
      )}

      {confirm?.kind === 'by-hand' && (
        <ConfirmDialog
          title="Mark this step done by hand?"
          body={`“${titleOf(confirm.stepId)}” will be recorded as done by you, with the time. The app won’t run it. Steps that rely on it will need to be done by hand too.`}
          confirmLabel="Mark done by hand"
          onCancel={() => setConfirm(null)}
          onConfirm={async () => {
            const stepId = confirm.stepId;
            setConfirm(null);
            await act(stepId, { action: 'by-hand', onboardingId, stepId });
          }}
        />
      )}
    </section>
  );
}
