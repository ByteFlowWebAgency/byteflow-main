'use client';

// One client onboarding (ONBOARD-04): step 1 client, step 2 services, step 3 tools, save.
// Create mode (/internal/onboarding/new) and edit mode (/internal/onboarding/[id]) share
// this screen; reopening restores every saved choice from the server.
//
// A new client is created through the CRM's own path — useCrm().saveOrganization, i.e.
// PUT /api/crm/organizations with the CRM's server-side validation — so the record is a
// normal CRM organization the CRM can display. Nothing here duplicates CRM validation.

import { useEffect, useId, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCrm } from '@/components/crm/CrmContext';
import ConfirmDialog from '@/components/internal-tools/ConfirmDialog';
import DatePicker from '@/components/internal-tools/datepicker/DatePicker';
import { DEFAULT_DELIVERY_WEEKS } from '@/lib/onboarding/defaults';
import { reconcileWorkflow } from '@/lib/onboarding/generate';
import type { PrefillSource } from '@/lib/onboarding/documents';
import { templateEntryFor } from '@/lib/onboarding/templates';
import { fetchDocumentSummaries } from '@/lib/internal-tools/storage/client';
import { docExists } from '@/lib/document-builder/storage';
import {
  SERVICE_CHOICES,
  SERVICE_LABELS,
  choiceForServices,
  type ServiceChoiceId,
} from '@/lib/onboarding/labels';
import { addDays } from '@/lib/onboarding/dates';
import { formatDisplayDate } from '@/lib/internal-tools/format';
import { getTool, toolsForServices } from '@/lib/onboarding/tools';
import type { Onboarding, ServiceId, SelectedTool, WorkflowItem } from '@/lib/onboarding/types';
import ClientSummary from './ClientSummary';
import ModeBadge from './ModeBadge';
import { errorMessage, loadPlan, onboardingStore, savePlan, setupPlanStore, workflowItemStore } from './stores';
import WorkflowList, { checklistGroups, templateGroups } from './WorkflowList';
import PlanReview from './PlanReview';
import { reconcileChecklist, syncPlanWithTools } from '@/lib/onboarding/plan';
import type { SetupPlan } from '@/lib/onboarding/types';
import DocumentAction from './DocumentAction';
import HowToDetails from './HowToDetails';
import type { HowToValues } from '@/lib/onboarding/howto';
import styles from './onboarding.module.css';

/** Template items (phase 5) plus, once a setup plan exists, the plan's checklist items
 * (phase 7). The two rules never touch each other's items (source 'template' vs 'plan'). */
function workflowChanges(
  onboarding: Onboarding,
  current: WorkflowItem[],
  now: string,
  withChecklist: boolean,
  newId?: () => string,
) {
  const t = reconcileWorkflow(onboarding, current, now, newId);
  if (!withChecklist) return t;
  const c = reconcileChecklist(onboarding, current, now, newId);
  return {
    create: [...t.create, ...c.create],
    update: [...t.update, ...c.update],
    remove: [...t.remove, ...c.remove],
  };
}

/** This onboarding's workflow items, filtered server-side (never the capped global list). */
function loadItems(onboardingId: string): Promise<WorkflowItem[]> {
  return workflowItemStore.listBy('onboardingId', onboardingId);
}

/**
 * Apply the regeneration rule (lib/onboarding/generate.ts) for one onboarding and return
 * the items as the server now holds them. Idempotent: safe to re-run after a partial
 * failure. Concurrency: the screen never runs this while a status save is in flight (and
 * locks the status controls while it runs). Each deletion is re-checked against the
 * server right before it happens, so progress recorded elsewhere after the snapshot (e.g.
 * another tab) is never deleted — that item is simply kept and flagged on the next save.
 * Two tabs editing the SAME item at the same moment remains last-write-wins (whole-row
 * upserts), a known limit of the storage layer.
 */
async function syncWorkflow(
  onboarding: Onboarding,
  now: string,
  withChecklist: boolean,
): Promise<WorkflowItem[]> {
  const current = await loadItems(onboarding.id);
  const changes = workflowChanges(onboarding, current, now, withChecklist);
  const { create, update, remove } = changes;
  if (create.length + update.length > 0) await workflowItemStore.saveMany([...create, ...update]);
  if (remove.length > 0) {
    // A document created for an item (document id = item id) counts as progress even if the
    // item's link was never saved — never delete such an item, or re-adding the service
    // would create a second document for the same purpose.
    const documentIds = new Set((await fetchDocumentSummaries()).map((d) => d.id));
    for (const item of remove) {
      const fresh = await workflowItemStore.get(item.id);
      const hasDocument = documentIds.has(item.id) || docExists(item.id);
      if (fresh && fresh.status === 'not-started' && !fresh.documentId && !hasDocument) {
        await workflowItemStore.remove(item.id);
      }
    }
  }
  return loadItems(onboarding.id);
}

const NEW_CLIENT = '__new__';

/** Edit-mode sections. The open one is kept in the URL hash (#workflow, #setup, #plan). */
const TABS = [
  { id: 'workflow', label: 'Workflow' },
  { id: 'setup', label: 'Setup' },
  { id: 'plan', label: 'Plan' },
] as const;
type TabId = (typeof TABS)[number]['id'];

type LoadState = 'loading' | 'ready' | 'not-found' | 'error';

export default function OnboardingApp({
  onboardingId,
  initialClientId,
  justSaved = false,
  workflowFailed = false,
  viewerEmail,
}: {
  /** Edit mode when set. */
  onboardingId?: string;
  /** Create mode: preselect this CRM organization (?client=<id>). */
  initialClientId?: string;
  justSaved?: boolean;
  /** Arrived from a create whose onboarding saved but whose workflow generation failed. */
  workflowFailed?: boolean;
  /** The signed-in user, named in the plan's audit log for review edits. */
  viewerEmail?: string;
}) {
  const router = useRouter();
  const uid = useId();
  const crm = useCrm();
  const isEdit = Boolean(onboardingId);

  // ---- server state ----------------------------------------------------------------
  const [existing, setExisting] = useState<Onboarding | null>(null);
  const [allOnboardings, setAllOnboardings] = useState<Onboarding[]>([]);
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadNonce, setLoadNonce] = useState(0);

  // ---- form state ------------------------------------------------------------------
  const [clientPick, setClientPick] = useState(initialClientId ?? '');
  const [newName, setNewName] = useState('');
  const [newWebsite, setNewWebsite] = useState('');
  const [newType, setNewType] = useState('');
  const [choice, setChoice] = useState<ServiceChoiceId | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [startDate, setStartDate] = useState('');
  const [deliveryWeeks, setDeliveryWeeks] = useState(String(DEFAULT_DELIVERY_WEEKS));
  const [items, setItems] = useState<WorkflowItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState(false);
  /** Shown above the tabs after the create → redirect, whichever tab is open. */
  const [createdNotice, setCreatedNotice] = useState(justSaved);
  const [confirmDelete, setConfirmDelete] = useState(false);
  /** Status saves in flight in the workflow list — Save waits for them (no stale snapshot). */
  const [statusBusy, setStatusBusy] = useState(0);
  const [workflowNotice, setWorkflowNotice] = useState<string | null>(null);
  const [plan, setPlan] = useState<SetupPlan | null>(null);
  const [tab, setTab] = useState<TabId>('workflow');

  // Restore the open tab from the URL hash (client-only, after mount — no hydration mismatch).
  useEffect(() => {
    const fromHash = window.location.hash.slice(1);
    const match = TABS.find((t) => t.id === fromHash);
    if (match) setTab(match.id);
  }, []);

  const selectTab = (id: TabId) => {
    setTab(id);
    setCreatedNotice(false);
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#${id}`);
  };
  /** Ids in the server's document index (no blobs) — "does this item's document exist?". */
  const [serverDocIds, setServerDocIds] = useState<Set<string>>(new Set());
  const [docsNonce, setDocsNonce] = useState(0);

  useEffect(() => {
    if (!onboardingId) return;
    let cancelled = false;
    fetchDocumentSummaries()
      .then((rows) => {
        if (!cancelled) setServerDocIds(new Set(rows.map((r) => r.id)));
      })
      .catch(() => {
        // Best effort: without the index, DocumentAction falls back to this browser's copy.
      });
    return () => {
      cancelled = true;
    };
  }, [onboardingId, docsNonce]);

  useEffect(() => {
    let cancelled = false;
    setLoadState('loading');
    setLoadError(null);
    const load = async () => {
      try {
        if (onboardingId) {
          const [record, list, plans] = await Promise.all([
            onboardingStore.get(onboardingId),
            loadItems(onboardingId),
            setupPlanStore.listBy('onboardingId', onboardingId),
          ]);
          if (cancelled) return;
          if (!record) {
            setLoadState('not-found');
            return;
          }
          setExisting(record);
          setClientPick(record.organizationId);
          setChoice(choiceForServices(record.services));
          setSelected(record.tools.map((t) => t.toolId));
          setStartDate(record.startDate ?? '');
          setDeliveryWeeks(String(record.deliveryWeeks));
          setItems(list);
          // Read-time check: a plan that no longer matches this onboarding's tools (or the
          // registry) — whatever changed them — is repaired now: rebuilt, returned to draft,
          // its approval withdrawn and logged. An approval is never shown stale.
          let loadedPlan = plans[0] ?? null;
          if (loadedPlan) {
            const repaired = syncPlanWithTools(loadedPlan, record, new Date().toISOString(), viewerEmail);
            if (repaired) loadedPlan = await savePlan(repaired);
          }
          if (cancelled) return;
          setPlan(loadedPlan);
          // Dry run of the regeneration rule: anything to do means the stored workflow
          // doesn't match the saved onboarding (a failed or interrupted save).
          const drift = workflowChanges(record, list, record.updatedAt, plans.length > 0, () => 'dry-run');
          const pending = drift.create.length + drift.update.length + drift.remove.length;
          if (pending > 0) {
            setWorkflowNotice(
              workflowFailed
                ? 'The onboarding was saved, but generating its workflow failed. Press Save changes to retry.'
                : 'The workflow is out of date with this onboarding. Press Save changes to update it.',
            );
          }
        } else {
          // Create mode: needed to stop a second onboarding for an already-onboarded client.
          const list = await onboardingStore.list();
          if (cancelled) return;
          setAllOnboardings(list);
        }
        setLoadState('ready');
      } catch (error) {
        if (cancelled) return;
        setLoadError(errorMessage(error, 'Could not load onboarding data.'));
        setLoadState('error');
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [onboardingId, loadNonce, workflowFailed, viewerEmail]);

  // ---- derived -----------------------------------------------------------------------
  const services: ServiceId[] = useMemo(
    () => (choice ? [...SERVICE_CHOICES.find((c) => c.id === choice)!.services] : []),
    [choice],
  );
  const offered = useMemo(() => toolsForServices(services), [services]);
  const dropped = selected.filter((id) => !offered.some((t) => t.id === id));
  const organizations = useMemo(
    () => [...crm.data.organizations].sort((a, b) => a.name.localeCompare(b.name)),
    [crm.data.organizations],
  );
  const onboardedOrgIds = useMemo(
    () => new Set(allOnboardings.map((o) => o.organizationId)),
    [allOnboardings],
  );
  const pickedOrgId = clientPick && clientPick !== NEW_CLIENT ? clientPick : null;
  const duplicateOf = !isEdit && pickedOrgId
    ? allOnboardings.find((o) => o.organizationId === pickedOrgId)
    : undefined;
  // No FK from onboardings to organizations (see the migration): a client deleted in the CRM
  // leaves its onboarding in place. Flag it and offer an explicit delete.
  const clientMissing = Boolean(
    existing && !crm.loading && !crm.data.organizations.some((o) => o.id === existing.organizationId),
  );
  const clientName = existing
    ? (crm.data.organizations.find((o) => o.id === existing.organizationId)?.name ?? 'Client deleted')
    : null;
  // Everything document pre-fill may read — CRM records and the saved onboarding only.
  const prefillSource: PrefillSource | null = useMemo(() => {
    if (!existing) return null;
    const organization = crm.data.organizations.find((o) => o.id === existing.organizationId);
    if (!organization) return null;
    return {
      organization,
      contacts: crm.data.contacts.filter((c) => c.organizationId === organization.id),
      onboarding: existing,
    };
  }, [existing, crm.data.organizations, crm.data.contacts]);

  // Values the "how to" instructions may fill in (stage 2 adds connections and run params).
  const howToValues: HowToValues = useMemo(
    () => ({ client: prefillSource?.organization.name ?? null }),
    [prefillSource],
  );

  const progress = {
    done: items.filter((i) => i.status === 'done').length,
    total: items.length,
  };

  const clientReady =
    isEdit || (clientPick === NEW_CLIENT ? newName.trim().length > 0 : Boolean(pickedOrgId));
  const weeks = Number(deliveryWeeks);
  const weeksValid = Number.isInteger(weeks) && weeks >= 1 && weeks <= 104;
  const hasWebsite = services.includes('website');
  const ready = clientReady && services.length > 0 && !duplicateOf && (!hasWebsite || weeksValid);

  const toggleTool = (id: string) => {
    setSavedNote(false);
    setSelected((current) =>
      current.includes(id) ? current.filter((t) => t !== id) : [...current, id],
    );
  };

  // ---- save ----------------------------------------------------------------------------
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!ready || saving) return;
    setSaving(true);
    setSaveError(null);
    setSavedNote(false);
    const now = new Date().toISOString();
    try {
      let organizationId = existing?.organizationId ?? pickedOrgId;
      if (!existing && clientPick === NEW_CLIENT) {
        organizationId = crypto.randomUUID();
        await crm.saveOrganization({
          id: organizationId,
          name: newName.trim(),
          website: newWebsite.trim() || undefined,
          orgType: newType.trim() || undefined,
          createdAt: now,
        });
        // The client now exists: a retry after a failed onboarding save must reuse it,
        // never create a second organization.
        setClientPick(organizationId);
        setNewName('');
        setNewWebsite('');
        setNewType('');
      }
      if (!organizationId) throw new Error('Choose a client first.');

      // Registry order, offered tools only; the mode is snapshotted from the registry.
      const tools: SelectedTool[] = offered
        .filter((tool) => selected.includes(tool.id))
        .map((tool) => ({ toolId: tool.id, mode: tool.mode }));

      // The delivery window only applies to websites; an SEO-only save keeps whatever was
      // there (or the default) so re-adding Website later starts from a sensible value.
      const schedule = {
        startDate: startDate || null,
        deliveryWeeks: hasWebsite && weeksValid ? weeks : (existing?.deliveryWeeks ?? DEFAULT_DELIVERY_WEEKS),
      };
      const record: Onboarding = existing
        ? { ...existing, services, tools, ...schedule, updatedAt: now }
        : {
            id: crypto.randomUUID(),
            organizationId,
            services,
            tools,
            ...schedule,
            status: 'draft',
            createdAt: now,
            updatedAt: now,
          };
      // The plan is synced from the SERVER's copy (never this tab's, which may be stale) and
      // written BEFORE the onboarding: if the onboarding save then fails, the approval was
      // merely withdrawn early (safe), never left standing over changed tools. A plan built
      // from a different tool selection is rebuilt and returned to draft; an approval is
      // withdrawn and logged (lib/onboarding/plan.ts syncPlanWithTools).
      let currentPlan = existing ? await loadPlan(existing.id) : null;
      if (currentPlan) {
        const synced = syncPlanWithTools(currentPlan, record, now, viewerEmail);
        if (synced) currentPlan = await savePlan(synced);
      }
      if (existing) setPlan(currentPlan);
      await onboardingStore.save(record);
      if (existing) {
        setExisting(record);
        setSelected(tools.map((t) => t.toolId));
      }
      try {
        const synced = await syncWorkflow(record, now, Boolean(currentPlan));
        setItems(synced);
        setWorkflowNotice(null);
        // Drop one-shot flags (?saved=1, ?workflow=failed) so a reload shows the real state.
        if (existing && window.location.search) {
          window.history.replaceState(null, '', `/internal/onboarding/${record.id}${window.location.hash}`);
        }
      } catch (error) {
        // The onboarding itself is saved; generation is idempotent, so Save again retries.
        if (!existing) {
          router.replace(`/internal/onboarding/${record.id}?workflow=failed`);
          return;
        }
        // Show what the server actually holds now, so nothing stale gets edited.
        try {
          setItems(await loadItems(record.id));
        } catch {
          /* keep the current list; the error below says to retry */
        }
        throw new Error(
          `Onboarding saved, but the workflow update didn’t finish: ${errorMessage(error, 'unknown error')} Press Save again to retry.`,
        );
      }
      if (existing) setSavedNote(true);
      else router.replace(`/internal/onboarding/${record.id}?saved=1`);
    } catch (error) {
      setSaveError(errorMessage(error, 'Could not save the onboarding.'));
    } finally {
      setSaving(false);
    }
  };

  // ---- render --------------------------------------------------------------------------
  const header = (
    <div className={styles.toolbar}>
      <div>
        <p className={styles.breadcrumb}>
          <Link href="/internal">Internal tools</Link> ›{' '}
          <Link href="/internal/onboarding">Onboarding</Link>
        </p>
        <h1 className={styles.title}>
          {isEdit ? (clientName ?? 'Onboarding') : 'New onboarding'}
        </h1>
        <p className={styles.subtitle}>
          {isEdit
            ? 'Client onboarding — services and tools. Changes are saved when you press Save.'
            : 'Choose the client, the services ByteFlow is providing, and the project tooling.'}
        </p>
      </div>
    </div>
  );

  if (loadState === 'loading' || (crm.loading && !crm.loadError)) {
    return (
      <main className={styles.app}>
        <div className={styles.inner}>
          {header}
          <div className={styles.stateBox} role="status">
            Loading onboarding…
          </div>
        </div>
      </main>
    );
  }

  if (loadState === 'error' || crm.loadError) {
    return (
      <main className={styles.app}>
        <div className={styles.inner}>
          {header}
          <div className={`${styles.stateBox} ${styles.stateBoxError}`} role="alert">
            <p className={styles.stateTitle}>Couldn’t load the onboarding</p>
            <p>{loadError ?? crm.loadError}</p>
            <button
              type="button"
              className={styles.ghostButton}
              onClick={() => {
                if (crm.loadError) crm.reload();
                setLoadNonce((n) => n + 1);
              }}
            >
              Retry
            </button>
          </div>
        </div>
      </main>
    );
  }

  if (loadState === 'not-found') {
    return (
      <main className={styles.app}>
        <div className={styles.inner}>
          {header}
          <div className={styles.stateBox} role="alert">
            <p className={styles.stateTitle}>Onboarding not found</p>
            <p>It may have been deleted, or its client was removed from the CRM.</p>
            <Link href="/internal/onboarding" className={styles.ghostButton}>
              Back to onboardings
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const setupForm = (
        <form onSubmit={save} noValidate>
          <div className={styles.setupGrid}>
            <div className={styles.setupColumn}>
          {/* ---- Step 1: client ---- */}
          <section className={styles.section} aria-labelledby={`${uid}-step1`}>
            <div className={styles.sectionHeader}>
              <span className={styles.stepNumber} aria-hidden>
                01
              </span>
              <h2 className={styles.sectionTitle} id={`${uid}-step1`}>
                Client
              </h2>
            </div>

            {isEdit && existing ? (
              clientMissing ? (
                <p className={`${styles.notice} ${styles.noticeWarning}`}>
                  Client deleted from the CRM (see the notice above). Delete this onboarding below
                  if it is no longer needed.
                </p>
              ) : (
                <>
                  <p className={styles.sectionHint}>
                    One onboarding per client. To onboard a different client, start a new
                    onboarding.
                  </p>
                  <ClientSummary organizationId={existing.organizationId} />
                </>
              )
            ) : (
              <>
                <div className={styles.fieldGrid}>
                  <div className={`${styles.field} ${styles.fieldWide}`}>
                    <label htmlFor={`${uid}-client`} className={`${styles.label} ${styles.required}`}>
                      Client (CRM organization)
                    </label>
                    <select
                      id={`${uid}-client`}
                      className={styles.select}
                      value={clientPick}
                      onChange={(e) => {
                        setClientPick(e.target.value);
                        setSavedNote(false);
                      }}
                    >
                      <option value="">Choose a client…</option>
                      {organizations.map((org) => (
                        <option key={org.id} value={org.id}>
                          {org.name}
                          {onboardedOrgIds.has(org.id) ? ' (already onboarding)' : ''}
                        </option>
                      ))}
                      <option value={NEW_CLIENT}>＋ New client…</option>
                    </select>
                    {organizations.length === 0 && (
                      <span className={styles.hint}>
                        No organizations in the CRM yet — create the client here.
                      </span>
                    )}
                  </div>

                  {clientPick === NEW_CLIENT && (
                    <>
                      <div className={`${styles.field} ${styles.fieldWide}`}>
                        <label
                          htmlFor={`${uid}-new-name`}
                          className={`${styles.label} ${styles.required}`}
                        >
                          Client name
                        </label>
                        <input
                          id={`${uid}-new-name`}
                          className={styles.input}
                          type="text"
                          value={newName}
                          placeholder="e.g. Sample Nonprofit Org"
                          onChange={(e) => setNewName(e.target.value)}
                        />
                        <span className={styles.hint}>
                          Saved as a normal CRM organization when you save the onboarding.
                        </span>
                      </div>
                      <div className={styles.field}>
                        <label htmlFor={`${uid}-new-website`} className={styles.label}>
                          Website
                        </label>
                        <input
                          id={`${uid}-new-website`}
                          className={styles.input}
                          type="url"
                          value={newWebsite}
                          placeholder="https://"
                          onChange={(e) => setNewWebsite(e.target.value)}
                        />
                      </div>
                      <div className={styles.field}>
                        <label htmlFor={`${uid}-new-type`} className={styles.label}>
                          Type
                        </label>
                        <input
                          id={`${uid}-new-type`}
                          className={styles.input}
                          type="text"
                          value={newType}
                          placeholder="e.g. nonprofit, barbershop, CDC"
                          onChange={(e) => setNewType(e.target.value)}
                        />
                      </div>
                    </>
                  )}
                </div>

                {duplicateOf && (
                  <p className={`${styles.notice} ${styles.noticeWarning} ${styles.spaced}`} role="alert">
                    This client already has an onboarding.{' '}
                    <Link href={`/internal/onboarding/${duplicateOf.id}`}>Open it</Link> instead —
                    each client has exactly one.
                  </p>
                )}
                {pickedOrgId && !duplicateOf && <ClientSummary organizationId={pickedOrgId} />}
              </>
            )}
          </section>

          {/* ---- Step 2: services ---- */}
          <section className={styles.section} aria-labelledby={`${uid}-step2`}>
            <div className={styles.sectionHeader}>
              <span className={styles.stepNumber} aria-hidden>
                02
              </span>
              <h2 className={styles.sectionTitle} id={`${uid}-step2`}>
                Services
              </h2>
            </div>
            <fieldset className={styles.fieldset}>
              <legend className={`${styles.legend} ${styles.required}`}>
                What is ByteFlow providing?
              </legend>
              <div className={styles.choiceGroup}>
                {SERVICE_CHOICES.map((option) => (
                  <label
                    key={option.id}
                    className={`${styles.choice} ${choice === option.id ? styles.choiceSelected : ''}`}
                  >
                    <input
                      type="radio"
                      name={`${uid}-services`}
                      value={option.id}
                      checked={choice === option.id}
                      onChange={() => {
                        setChoice(option.id);
                        setSavedNote(false);
                      }}
                    />
                    {option.label}
                  </label>
                ))}
              </div>
            </fieldset>
          </section>

          {/* ---- Step 4: schedule ---- */}
          <section className={styles.section} aria-labelledby={`${uid}-step4`}>
            <div className={styles.sectionHeader}>
              <span className={styles.stepNumber} aria-hidden>
                04
              </span>
              <h2 className={styles.sectionTitle} id={`${uid}-step4`}>
                Schedule
              </h2>
            </div>
            <p className={styles.sectionHint}>
              Workflow due dates count from the start date. Saving generates or updates the
              workflow for the chosen services.
            </p>
            <div className={styles.fieldGrid}>
              <div className={styles.field}>
                <label htmlFor={`${uid}-start`} className={styles.label}>
                  Start date
                </label>
                <DatePicker
                  id={`${uid}-start`}
                  value={startDate}
                  onChange={(value) => {
                    setStartDate(value);
                    setSavedNote(false);
                  }}
                  placeholder="Not set — items get no due dates"
                  ariaLabel="Start date"
                />
              </div>
              {hasWebsite && (
                <div className={styles.field}>
                  <label htmlFor={`${uid}-weeks`} className={styles.label}>
                    Website delivery window (weeks)
                  </label>
                  <input
                    id={`${uid}-weeks`}
                    className={styles.input}
                    type="number"
                    min={1}
                    max={104}
                    step={1}
                    value={deliveryWeeks}
                    aria-invalid={!weeksValid}
                    onChange={(e) => {
                      setDeliveryWeeks(e.target.value);
                      setSavedNote(false);
                    }}
                  />
                  <span className={weeksValid ? styles.hint : styles.formError}>
                    {weeksValid
                      ? `Default ${DEFAULT_DELIVERY_WEEKS} weeks. Delivery-timeline items count back from start + this window.`
                      : 'Enter a whole number of weeks from 1 to 104.'}
                  </span>
                </div>
              )}
            </div>
          </section>

            </div>
            <div className={styles.setupColumn}>
          {/* ---- Step 3: tools ---- */}
          <section className={styles.section} aria-labelledby={`${uid}-step3`}>
            <div className={styles.sectionHeader}>
              <span className={styles.stepNumber} aria-hidden>
                03
              </span>
              <h2 className={styles.sectionTitle} id={`${uid}-step3`}>
                Tools
              </h2>
            </div>
            {services.length === 0 ? (
              <p className={styles.summaryEmpty}>
                Choose the services first — the tool list depends on them.
              </p>
            ) : (
              <fieldset className={styles.fieldset}>
                <legend className={styles.legend}>
                  Project tooling ({selected.filter((id) => offered.some((t) => t.id === id)).length}{' '}
                  selected). The badge says how much of each tool&apos;s setup the app can do.
                </legend>
                <div className={styles.toolList}>
                  {offered.map((tool) => {
                    const isOn = selected.includes(tool.id);
                    return (
                      <label
                        key={tool.id}
                        className={`${styles.toolRow} ${isOn ? styles.toolRowSelected : ''}`}
                      >
                        <input
                          type="checkbox"
                          checked={isOn}
                          onChange={() => toggleTool(tool.id)}
                          aria-describedby={`${uid}-note-${tool.id}`}
                        />
                        <span className={styles.toolText}>
                          <span className={styles.toolName}>{tool.name}</span>
                          <span className={styles.toolNote} id={`${uid}-note-${tool.id}`}>
                            {tool.note}
                          </span>
                        </span>
                        <ModeBadge mode={tool.mode} />
                      </label>
                    );
                  })}
                </div>
                {dropped.length > 0 && (
                  <p className={`${styles.notice} ${styles.noticeWarning} ${styles.spaced}`}>
                    Not offered for the chosen services, so removed when you save:{' '}
                    {dropped.map((id) => getTool(id)?.name ?? id).join(', ')}.
                  </p>
                )}
              </fieldset>
            )}
          </section>

            </div>
          </div>
          <div className={styles.formActions}>
            <div className={styles.formActionsLead}>
              {isEdit && (
                <button
                  type="button"
                  className={`${styles.ghostButton} ${styles.dangerButton}`}
                  onClick={() => setConfirmDelete(true)}
                >
                  Delete onboarding
                </button>
              )}
              {saveError && (
                <p className={styles.formError} role="alert">
                  {saveError}
                </p>
              )}
              {!saveError && savedNote && (
                <p className={styles.savedNote} role="status">
                  Saved.
                </p>
              )}
            </div>
            <Link href="/internal/onboarding" className={styles.ghostButton}>
              {isEdit ? 'Back to onboardings' : 'Cancel'}
            </Link>
            <button
              type="submit"
              className={styles.primaryButton}
              disabled={!ready || saving || statusBusy > 0}
            >
              {saving ? 'Saving…' : isEdit ? 'Save changes' : 'Save onboarding'}
            </button>
          </div>
        </form>
  );

  return (
    <main className={styles.app}>
      <div className={styles.inner}>
        {header}
        {isEdit && existing ? (
          <>
            {createdNotice && (
              <p className={`${styles.notice} ${styles.spacedBottom}`} role="status">
                Onboarding saved — its workflow is ready below. Use Setup to change the client&apos;s
                services, tools or schedule.
              </p>
            )}
            {clientMissing && (
              <p className={`${styles.notice} ${styles.noticeWarning} ${styles.spacedBottom}`} role="alert">
                This onboarding&apos;s client was deleted from the CRM. The onboarding and its workflow
                are kept: restore the organization from a CRM backup to re-link it, or delete this
                onboarding under Setup.
              </p>
            )}
            {/* ---- Summary: what this onboarding is, at a glance ---- */}
            <div className={styles.summaryBar}>
              <dl className={styles.facts}>
                <div className={styles.fact}>
                  <dt>Services</dt>
                  <dd>{existing.services.map((s) => SERVICE_LABELS[s]).join(' + ')}</dd>
                </div>
                <div className={styles.fact}>
                  <dt>Schedule</dt>
                  <dd>
                    {existing.startDate
                      ? `${formatDisplayDate(existing.startDate)} → ${formatDisplayDate(addDays(existing.startDate, existing.deliveryWeeks * 7))}`
                      : 'No start date yet'}
                  </dd>
                </div>
                <div className={styles.fact}>
                  <dt>Tools</dt>
                  <dd>{existing.tools.length === 0 ? 'None' : existing.tools.map((t) => getTool(t.toolId)?.name ?? t.toolId).join(', ')}</dd>
                </div>
                <div className={styles.fact}>
                  <dt>Setup plan</dt>
                  <dd>{plan ? (plan.status === 'approved' ? 'Approved' : 'Draft') : 'Not built yet'}</dd>
                </div>
              </dl>
              <div className={styles.progressBlock}>
                <label htmlFor={`${uid}-progress`} className={styles.progressLabel}>
                  {progress.done} of {progress.total} workflow items done
                </label>
                <progress id={`${uid}-progress`} className={styles.progress} value={progress.done} max={Math.max(progress.total, 1)} />
              </div>
            </div>

            {/* ---- Tabs ---- */}
            <div role="tablist" aria-label="Onboarding sections" className={styles.tabs}>
              {TABS.map((t, index) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  id={`${uid}-tab-${t.id}`}
                  aria-selected={tab === t.id}
                  aria-controls={`${uid}-panel-${t.id}`}
                  tabIndex={tab === t.id ? 0 : -1}
                  className={`${styles.tab} ${tab === t.id ? styles.tabActive : ''}`}
                  onClick={() => selectTab(t.id)}
                  onKeyDown={(event) => {
                    const next =
                      event.key === 'ArrowRight' ? (index + 1) % TABS.length
                      : event.key === 'ArrowLeft' ? (index - 1 + TABS.length) % TABS.length
                      : event.key === 'Home' ? 0
                      : event.key === 'End' ? TABS.length - 1
                      : -1;
                    if (next === -1) return;
                    event.preventDefault();
                    selectTab(TABS[next].id);
                    document.getElementById(`${uid}-tab-${TABS[next].id}`)?.focus();
                  }}
                >
                  {t.label}
                  {t.id === 'workflow' && progress.total > 0 && (
                    <span className={styles.tabCount}>
                      {progress.done}/{progress.total}
                    </span>
                  )}
                  {t.id === 'plan' && plan && (
                    <span className={styles.tabCount}>{plan.status === 'approved' ? 'Approved' : 'Draft'}</span>
                  )}
                </button>
              ))}
            </div>

            <div
              role="tabpanel"
              id={`${uid}-panel-workflow`}
              aria-labelledby={`${uid}-tab-workflow`}
              hidden={tab !== 'workflow'}
              className={styles.tabPanel}
            >
              {workflowNotice && (
                <p className={`${styles.notice} ${styles.noticeWarning} ${styles.spacedBottom}`} role="status">
                  {workflowNotice}
                </p>
              )}
              <WorkflowList
                groups={[...templateGroups(items), ...checklistGroups(items)]}
                hasStartDate={Boolean(existing.startDate)}
                disabled={saving || statusBusy > 0}
                onBusyChange={(delta) => setStatusBusy((n) => n + delta)}
                onItemChange={(next) =>
                  setItems((list) => list.map((i) => (i.id === next.id ? next : i)))
                }
                renderExtra={(item) => {
                  if (item.source === 'plan') {
                    return <HowToDetails id={item.templateKey} label={item.title} values={howToValues} />;
                  }
                  const entry = templateEntryFor(item.templateKey);
                  if (item.kind !== 'document' || !entry?.document) return null;
                  return (
                    <DocumentAction
                      item={item}
                      template={entry.document}
                      existsOnServer={serverDocIds.has(item.id)}
                      source={prefillSource}
                      disabled={saving || statusBusy > 0}
                      onBusyChange={(delta) => setStatusBusy((n) => n + delta)}
                      onLinked={(next) =>
                        setItems((list) => list.map((i) => (i.id === next.id ? next : i)))
                      }
                      onDocumentsChanged={() => setDocsNonce((n) => n + 1)}
                    />
                  );
                }}
              />
            </div>

            <div
              role="tabpanel"
              id={`${uid}-panel-setup`}
              aria-labelledby={`${uid}-tab-setup`}
              hidden={tab !== 'setup'}
              className={styles.tabPanel}
            >
              {setupForm}
            </div>

            <div
              role="tabpanel"
              id={`${uid}-panel-plan`}
              aria-labelledby={`${uid}-tab-plan`}
              hidden={tab !== 'plan'}
              className={styles.tabPanel}
            >
              <PlanReview
                onboarding={existing}
                plan={plan}
                viewerEmail={viewerEmail}
                howToValues={howToValues}
                disabled={saving || statusBusy > 0}
                onPlanChange={setPlan}
                onBusyChange={(delta) => setStatusBusy((n) => n + delta)}
                onReloadPlan={async () => setPlan(await loadPlan(existing.id))}
                onPlanCreated={async () => {
                  // The new plan's manual steps become checklist items in the workflow.
                  setItems(await syncWorkflow(existing, new Date().toISOString(), true));
                }}
              />
            </div>
          </>
        ) : (
          setupForm
        )}
      </div>
      {confirmDelete && existing && (
        <ConfirmDialog
          title="Delete this onboarding?"
          body="This permanently deletes the onboarding, its workflow items, its setup plan, its setup connections and its setup run history. Nothing in the client's own accounts (GitHub, Contentful and the rest) is deleted. The CRM client and any documents are not affected."
          confirmLabel="Delete onboarding"
          danger
          onCancel={() => setConfirmDelete(false)}
          onConfirm={async () => {
            await onboardingStore.remove(existing.id);
            router.push('/internal/onboarding');
          }}
        />
      )}
    </main>
  );
}
