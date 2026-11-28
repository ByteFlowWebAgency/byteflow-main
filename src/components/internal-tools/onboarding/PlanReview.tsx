'use client';

// The approve-the-plan screen (ONBOARD-07): it shows exactly what setup would do for the
// selected tools, lets Tyrone remove or skip steps (nothing else is editable), requires an
// explicit confirmation for every flagged step, and stores the approval. Approving executes
// nothing and contacts no third-party service; once approved, the Setup panel (ONBOARD-11)
// runs steps only on an explicit Start setup / Retry, or records them done by hand.

import { useEffect, useId, useMemo, useState } from 'react';
import { approveSetupPlan } from '@/lib/internal-tools/storage/client';
import {
  approvalProblems,
  createPlan,
  isInvalidatedNow,
  plannedChecklist,
  removeStep,
  sensitiveSteps,
  setStepSkipped,
} from '@/lib/onboarding/plan';
import { getTool } from '@/lib/onboarding/tools';
import type { Onboarding, PlanLogEntry, SetupPlan } from '@/lib/onboarding/types';
import ModeBadge from './ModeBadge';
import HowToDetails from './HowToDetails';
import SetupPanel from './SetupPanel';
import type { HowToValues } from '@/lib/onboarding/howto';
import { errorMessage, savePlan } from './stores';
import styles from './onboarding.module.css';

const EVENT_LABELS: Record<PlanLogEntry['event'], string> = {
  created: 'Plan created',
  edited: 'Edited',
  approved: 'Approved',
  invalidated: 'Approval withdrawn',
};

function when(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'medium' });
}

export default function PlanReview({
  onboarding,
  plan,
  viewerEmail,
  howToValues,
  disabled,
  onPlanChange,
  onPlanCreated,
  onBusyChange,
  onReloadPlan,
}: {
  /** The SAVED onboarding (the plan is always built from saved state). */
  onboarding: Onboarding;
  plan: SetupPlan | null;
  viewerEmail?: string;
  /** What the "how to" instructions may fill in about this client. */
  howToValues: HowToValues;
  /** The onboarding form is saving, or another write on the page is in flight. */
  disabled: boolean;
  onPlanChange: (plan: SetupPlan) => void;
  /** A new plan was stored — the caller adds its checklist items to the workflow. */
  onPlanCreated: (plan: SetupPlan) => Promise<void>;
  /** Plan writes in flight (+1/−1) — the page's Save waits for them. */
  onBusyChange?: (delta: 1 | -1) => void;
  /** Re-read the plan from the server (after a conflict with a newer stored version). */
  onReloadPlan?: () => Promise<void>;
}) {
  const uid = useId();
  const [confirmed, setConfirmed] = useState<string[]>([]);
  /** Which plan action is running — so each button shows its own progress label. */
  const [pending, setPending] = useState<'build' | 'edit' | 'approve' | null>(null);
  const busy = pending !== null;
  const [error, setError] = useState<string | null>(null);
  const checklist = useMemo(() => plannedChecklist(onboarding), [onboarding]);
  const locked = busy || disabled;

  // Confirmations belong to one version of the plan: a rebuild or a status change resets them.
  useEffect(() => setConfirmed([]), [plan?.basedOn, plan?.status]);

  const persist = async (kind: 'build' | 'edit' | 'approve', action: () => Promise<SetupPlan>) => {
    setPending(kind);
    setError(null);
    onBusyChange?.(1);
    try {
      onPlanChange(await action());
    } catch (err) {
      const message = errorMessage(err, 'Could not update the plan.');
      setError(message);
      // The stored plan moved on (another tab, a rebuild): show the stored version.
      if (message.includes('changed since it was loaded')) await onReloadPlan?.().catch(() => {});
    } finally {
      setPending(null);
      onBusyChange?.(-1);
    }
  };

  const build = () =>
    persist('build', async () => {
      const created = await savePlan(
        createPlan(onboarding, new Date().toISOString(), viewerEmail ?? '', crypto.randomUUID()),
      );
      // Show the stored plan first; then its checklist items join the workflow.
      onPlanChange(created);
      await onPlanCreated(created);
      return created;
    });

  const edit = (next: (p: SetupPlan) => SetupPlan) => persist('edit', async () => savePlan(next(plan!)));

  const approve = () =>
    persist('approve', async () => {
      const approved = await approveSetupPlan<SetupPlan>(onboarding.id, confirmed);
      setConfirmed([]);
      return approved;
    });

  const problems = plan && plan.status === 'draft' ? approvalProblems(plan, onboarding, confirmed) : [];
  const flagged = plan ? sensitiveSteps(plan) : [];

  return (
    <section className={styles.section} aria-labelledby={`${uid}-plan`}>
      <div className={styles.sectionHeader}>
        <h2 className={styles.sectionTitle} id={`${uid}-plan`}>
          Setup plan
        </h2>
        {plan && (
          <span
            className={`${styles.badge} ${plan.status === 'approved' ? styles.badgeAutomated : styles.badgeNeutral}`}
          >
            <span aria-hidden>{plan.status === 'approved' ? '✓' : '○'}</span>
            {plan.status === 'approved' ? 'Approved' : 'Draft'}
          </span>
        )}
      </div>
      <p className={`${styles.notice} ${styles.spacedBottom}`}>
        This is what setup will do for the selected tools. Approving only stores the plan and
        prepares a setup run: nothing is executed and no third-party service is contacted.
        Nothing runs until you press <em>Start setup</em>, and every step can be done by hand.
      </p>

      {error && (
        <p className={`${styles.formError} ${styles.spacedBottom}`} role="alert">
          {error}
        </p>
      )}

      {!plan ? (
        onboarding.tools.length === 0 ? (
          <p className={styles.summaryEmpty}>Select and save tools first — the plan is built from them.</p>
        ) : (
          <button type="button" className={styles.primaryButton} disabled={locked} onClick={() => void build()}>
            {pending === 'build' ? 'Building…' : 'Build setup plan'}
          </button>
        )
      ) : (
        <>
          {isInvalidatedNow(plan) && (
            <p className={`${styles.notice} ${styles.noticeWarning} ${styles.spacedBottom}`} role="alert">
              The tool selection changed after this plan was approved, so the approval was
              withdrawn and the plan was rebuilt from the new selection. Review it and approve
              again.
            </p>
          )}
          {plan.status === 'approved' && (
            <p className={`${styles.hint} ${styles.spacedBottom}`}>
              Approved by {plan.approvedBy} on {plan.approvedAt ? when(plan.approvedAt) : '—'}. Changing
              the onboarding&apos;s tools withdraws the approval.
            </p>
          )}
          {/* Approved: the run. Approval withdrawn: what the stopped run already did. */}
          {(plan.status === 'approved' || plan.log.some((e) => e.event === 'approved')) && (
            <SetupPanel
              onboardingId={onboarding.id}
              onboarding={onboarding}
              plan={plan}
              howToValues={howToValues}
              disabled={locked}
              onBusyChange={onBusyChange}
            />
          )}

          <div className={styles.planGrid}>
            <div className={styles.planMain}>
              {plan.steps.length === 0 ? (
                <p className={styles.summaryEmpty}>
                  No steps the app would run — every selected tool is a checklist item.
                </p>
              ) : (
                <ol className={styles.itemList} aria-label="Plan steps">
                  {plan.steps.map((step, index) => {
                    const tool = getTool(step.toolId);
                    const isConfirmed = confirmed.includes(step.id);
                    return (
                      <li key={step.id} className={styles.planStep}>
                        <div className={styles.itemMain}>
                          <span className={styles.itemMeta}>
                            <span className={styles.stepNumber}>{String(index + 1).padStart(2, '0')}</span>
                            <strong>{tool?.name ?? step.toolId}</strong>
                            <ModeBadge mode={step.mode} />
                            {step.sensitive && (
                              <span
                                className={`${styles.badge} ${styles.badgePlaceholder}`}
                                title="Creates an account or a paid resource, or touches a client-facing system"
                              >
                                <span aria-hidden>!</span>
                                Needs confirmation
                              </span>
                            )}
                            {step.skipped && (
                              <span className={`${styles.badge} ${styles.badgeNeutral}`}>Skipped</span>
                            )}
                          </span>
                          <span className={styles.itemTitle}>{step.action}</span>
                          <span className={styles.toolNote}>Touches: {step.touches}</span>
                          {plan.status === 'draft' && (
                            <div className={styles.itemActions}>
                              <label className={styles.checkInline}>
                                <input
                                  type="checkbox"
                                  checked={step.skipped}
                                  disabled={locked}
                                  onChange={(e) =>
                                    void edit((p) =>
                                      setStepSkipped(p, step.id, e.target.checked, new Date().toISOString(), viewerEmail),
                                    )
                                  }
                                />
                                Skip this step
                              </label>
                              {step.sensitive && !step.skipped && (
                                <label className={styles.checkInline}>
                                  <input
                                    type="checkbox"
                                    checked={isConfirmed}
                                    disabled={locked}
                                    onChange={(e) =>
                                      setConfirmed((list) =>
                                        e.target.checked ? [...list, step.id] : list.filter((id) => id !== step.id),
                                      )
                                    }
                                  />
                                  I confirm this step
                                </label>
                              )}
                              <button
                                type="button"
                                className={`${styles.ghostButton} ${styles.smallButton}`}
                                disabled={locked}
                                onClick={() =>
                                  void edit((p) => removeStep(p, step.id, new Date().toISOString(), viewerEmail))
                                }
                              >
                                Remove step
                              </button>
                            </div>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}

              {plan.status === 'draft' && (
                <div className={styles.formActions}>
                  <div className={styles.formActionsLead}>
                    {problems.length > 0 && (
                      <ul className={styles.summaryList} aria-label="Before approving">
                        {problems.map((p) => (
                          <li key={p} className={styles.hint}>
                            {p}
                          </li>
                        ))}
                      </ul>
                    )}
                    {flagged.length > 0 && problems.length === 0 && (
                      <span className={styles.hint}>All {flagged.length} flagged step(s) confirmed.</span>
                    )}
                  </div>
                  <button
                    type="button"
                    className={styles.primaryButton}
                    disabled={locked || problems.length > 0}
                    onClick={() => void approve()}
                  >
                    {pending === 'approve' ? 'Approving…' : 'Approve plan'}
                  </button>
                </div>
              )}

            </div>
            <aside className={styles.planAside} aria-label="Checklist and audit log">
              {checklist.length > 0 && (
                <div className={styles.planAsideCard}>
                  <h3 className={styles.phaseTitle}>Checklist items (done by a person — added to the workflow)</h3>
                  <ul className={styles.summaryList}>
                    {checklist.map((c) => (
                      <li key={c.templateKey} className={styles.checklistAsideItem}>
                        <span>{c.title}</span>
                        <HowToDetails id={c.templateKey} label={c.title} values={howToValues} />
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className={styles.planAsideCard}>
                <h3 className={styles.phaseTitle}>Audit log</h3>
                <ol className={styles.auditLog} aria-label="Plan audit log">
                  {plan.log.map((entry, i) => (
                    <li key={`${entry.at}-${i}`}>
                      <time dateTime={entry.at}>{when(entry.at)}</time>
                      <strong>{EVENT_LABELS[entry.event]}</strong>
                      {entry.actor && <span>by {entry.actor}</span>}
                      {entry.detail && <span className={styles.toolNote}>— {entry.detail}</span>}
                    </li>
                  ))}
                </ol>
              </div>
            </aside>
          </div>
        </>
      )}
    </section>
  );
}
