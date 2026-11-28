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
import { DEFAULT_DELIVERY_WEEKS } from '@/lib/onboarding/defaults';
import { SERVICE_CHOICES, choiceForServices, type ServiceChoiceId } from '@/lib/onboarding/labels';
import { getTool, toolsForServices } from '@/lib/onboarding/tools';
import type { Onboarding, ServiceId, SelectedTool } from '@/lib/onboarding/types';
import ClientSummary from './ClientSummary';
import ModeBadge from './ModeBadge';
import { errorMessage, onboardingStore } from './stores';
import styles from './onboarding.module.css';

const NEW_CLIENT = '__new__';

type LoadState = 'loading' | 'ready' | 'not-found' | 'error';

export default function OnboardingApp({
  onboardingId,
  initialClientId,
  justSaved = false,
}: {
  /** Edit mode when set. */
  onboardingId?: string;
  /** Create mode: preselect this CRM organization (?client=<id>). */
  initialClientId?: string;
  justSaved?: boolean;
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
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedNote, setSavedNote] = useState(justSaved);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoadState('loading');
    setLoadError(null);
    const load = async () => {
      try {
        if (onboardingId) {
          const record = await onboardingStore.get(onboardingId);
          if (cancelled) return;
          if (!record) {
            setLoadState('not-found');
            return;
          }
          setExisting(record);
          setClientPick(record.organizationId);
          setChoice(choiceForServices(record.services));
          setSelected(record.tools.map((t) => t.toolId));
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
  }, [onboardingId, loadNonce]);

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

  const clientReady =
    isEdit || (clientPick === NEW_CLIENT ? newName.trim().length > 0 : Boolean(pickedOrgId));
  const ready = clientReady && services.length > 0 && !duplicateOf;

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

      const record: Onboarding = existing
        ? { ...existing, services, tools, updatedAt: now }
        : {
            id: crypto.randomUUID(),
            organizationId,
            services,
            tools,
            startDate: null,
            deliveryWeeks: DEFAULT_DELIVERY_WEEKS,
            status: 'draft',
            createdAt: now,
            updatedAt: now,
          };
      await onboardingStore.save(record);
      if (existing) {
        setExisting(record);
        setSelected(tools.map((t) => t.toolId));
        setSavedNote(true);
      } else {
        router.replace(`/internal/onboarding/${record.id}?saved=1`);
      }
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

  return (
    <main className={styles.app}>
      <div className={styles.inner}>
        {header}
        <form onSubmit={save} noValidate>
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
                <p className={`${styles.notice} ${styles.noticeWarning}`} role="alert">
                  This onboarding&apos;s client was deleted from the CRM. The onboarding and its
                  workflow are kept: restore the organization from a CRM backup to re-link it, or
                  delete this onboarding below.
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

          <div className={styles.formActions}>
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
            {isEdit && (
              <button
                type="button"
                className={`${styles.ghostButton} ${styles.dangerButton}`}
                onClick={() => setConfirmDelete(true)}
              >
                Delete onboarding
              </button>
            )}
            <Link href="/internal/onboarding" className={styles.ghostButton}>
              {isEdit ? 'Back to onboardings' : 'Cancel'}
            </Link>
            <button type="submit" className={styles.primaryButton} disabled={!ready || saving}>
              {saving ? 'Saving…' : isEdit ? 'Save changes' : 'Save onboarding'}
            </button>
          </div>
        </form>
      </div>
      {confirmDelete && existing && (
        <ConfirmDialog
          title="Delete this onboarding?"
          body="This permanently deletes the onboarding, its workflow items and its setup plan. The CRM client and any documents are not affected."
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
