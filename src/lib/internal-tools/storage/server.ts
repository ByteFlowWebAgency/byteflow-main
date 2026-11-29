// Server-only Supabase access for the internal tools (service-role client, for the
// CRM/budget data tables — NOT auth; sign-in/up goes through Supabase Auth directly, see
// lib/internal-tools/auth/server.ts). This is the ONLY module in the codebase allowed to
// import @supabase/supabase-js with the service-role key. RLS is enabled with zero
// policies on every table it touches — the service-role key is the only key that can
// read/write them, and it must never reach a client bundle. The hard throw below makes
// any accidental client import fail loudly at load time.

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { SERVER_ONLY_ENTITIES, type EntityName } from './types';
import { validateEntity } from './validate';

if (typeof window !== 'undefined') {
  throw new Error('storage/server.ts must never be imported from client code');
}

/**
 * Resolve the runtime env. Canonical names first (SUPABASE_URL,
 * SUPABASE_SERVICE_ROLE_KEY, per SUPABASE-SETUP.md / .env.example); falls back to the
 * names actually present in the prepared .env.local (SUPABASE_PROJECT_URL,
 * SUPABASE_DB_SERVICE_ROLE_KEY) so local dev works without renaming secrets.
 */
function resolveEnv(): { url: string; serviceKey: string } | null {
  const url = process.env.SUPABASE_URL || process.env.SUPABASE_PROJECT_URL;
  const serviceKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_DB_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return { url, serviceKey };
}

export function isSupabaseConfigured(): boolean {
  return resolveEnv() !== null;
}

let cachedClient: SupabaseClient | null = null;

function getClient(): SupabaseClient {
  if (cachedClient) return cachedClient;
  const env = resolveEnv();
  if (!env) {
    throw new Error('Supabase not configured — see SUPABASE-SETUP.md');
  }
  cachedClient = createClient(env.url, env.serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return cachedClient;
}

/** Thrown for failed Supabase queries; the route layer maps it to a 502 envelope. */
export class UpstreamError extends Error {}

/** Thrown when a server-only record fails validation at write time (nothing is written). */
export class InvalidRecordError extends Error {}

/**
 * Server-only stage 2 records (SERVER_ONLY_ENTITIES) are validated HERE, on every write,
 * not only by callers: their validators are what keep credentials out of the database
 * (unknown keys and token-shaped values are refused), so no bespoke writer can skip them.
 */
function assertWritable(entity: EntityName, payload: Row): void {
  if (!(SERVER_ONLY_ENTITIES as readonly string[]).includes(entity)) return;
  const problem = validateEntity(entity, payload);
  if (problem) throw new InvalidRecordError(`${entity}: ${problem}`);
}

type Row = Record<string, unknown>;

function uuidOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function timestampOr(value: unknown, fallback: string): string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value))
    ? value
    : fallback;
}

// The indexed/sortable columns extracted from each entity's JSON (see schema.sql).
// The `data` jsonb column stays the source of truth; these exist for queries only.
const extractColumns: Record<EntityName, (e: Row) => Row> = {
  organizations: (e) => ({ name: e.name }),
  contacts: (e) => ({
    name: e.name,
    organization_id: uuidOrNull(e.organizationId),
  }),
  deals: (e) => ({
    title: e.title,
    stage: e.stage,
    organization_id: uuidOrNull(e.organizationId),
    primary_contact_id: uuidOrNull(e.primaryContactId),
    next_step_due: stringOrNull(e.nextStepDue),
  }),
  activities: (e) => ({
    deal_id: uuidOrNull(e.dealId),
    contact_id: uuidOrNull(e.contactId),
    at: e.at,
  }),
  meetings: (e) => ({
    event_id: e.eventId,
    organization_id: uuidOrNull(e.organizationId),
    contact_id: uuidOrNull(e.contactId),
    deal_id: uuidOrNull(e.dealId),
    starts_at: e.startsAt,
    match_source: e.matchSource,
  }),
  documents: (e) => ({
    name: e.name,
    organization_id: uuidOrNull(e.organizationId),
  }),
  budgets: (e) => ({
    name: e.name,
    kind: e.kind,
    period: stringOrNull(e.period),
  }),
  // Client onboarding (supabase/migrations/*_onboarding.sql). organization_id is unique
  // (one onboarding per client); (onboarding_id, template_key) is unique so regenerating
  // workflow items can never duplicate them. A linked documentId stays JSON-only.
  onboardings: (e) => ({
    organization_id: uuidOrNull(e.organizationId),
    status: e.status,
  }),
  workflow_items: (e) => ({
    onboarding_id: uuidOrNull(e.onboardingId),
    template_key: e.templateKey,
    status: e.status,
    due_date: stringOrNull(e.dueDate),
  }),
  setup_plans: (e) => ({
    onboarding_id: uuidOrNull(e.onboardingId),
    status: e.status,
  }),
  // Stage 2 (supabase/migrations/*_onboarding_stage2.sql). Server-only: never served by the
  // generic routes (SERVER_ONLY_ENTITIES). (onboarding_id, tool_id) and
  // (onboarding_id, approved_at) are unique.
  tool_connections: (e) => ({
    onboarding_id: uuidOrNull(e.onboardingId),
    tool_id: e.toolId,
    status: e.status,
  }),
  provisioning_runs: (e) => ({
    onboarding_id: uuidOrNull(e.onboardingId),
    status: e.status,
    approved_at: e.approvedAt,
  }),
};

function toRow(entity: EntityName, payload: Row): Row {
  const now = new Date().toISOString();
  const row: Row = {
    id: payload.id,
    ...extractColumns[entity](payload),
    data: payload,
    updated_at: now,
  };
  // activities have no updated_at column; their created_at mirrors the record's own.
  if (entity === 'activities') delete row.updated_at;
  row.created_at = timestampOr(payload.createdAt, now);
  return row;
}

export async function listEntities(entity: EntityName): Promise<Row[]> {
  const { data, error } = await getClient()
    .from(entity)
    .select('data')
    .order('created_at', { ascending: true });
  if (error) throw new UpstreamError(error.message);
  return (data ?? []).map((row) => row.data as Row);
}

/** List rows whose extracted `column` equals `value` (see LIST_FILTERS in types.ts). */
export async function listEntitiesBy(
  entity: EntityName,
  column: string,
  value: string,
): Promise<Row[]> {
  const { data, error } = await getClient()
    .from(entity)
    .select('data')
    .eq(column, value)
    .order('created_at', { ascending: true });
  if (error) throw new UpstreamError(error.message);
  return (data ?? []).map((row) => row.data as Row);
}

export async function getEntity(
  entity: EntityName,
  id: string,
): Promise<Row | null> {
  const { data, error } = await getClient()
    .from(entity)
    .select('data')
    .eq('id', id)
    .maybeSingle();
  if (error) throw new UpstreamError(error.message);
  return (data?.data as Row) ?? null;
}

export async function saveEntity(entity: EntityName, payload: Row): Promise<void> {
  assertWritable(entity, payload);
  const { error } = await getClient().from(entity).upsert(toRow(entity, payload));
  if (error) throw new UpstreamError(error.message);
}

/**
 * Compare-and-set write for an EXISTING record: writes only if the stored record's
 * `updatedAt` still equals `expectedUpdatedAt` (nobody else wrote it meanwhile). Returns
 * false, writing nothing, if it changed or is gone. Used for stage 2 runs so two writers
 * can never silently overwrite each other's log (phase 11 review).
 */
export async function saveEntityIfUnchanged(
  entity: EntityName,
  payload: Row,
  expectedUpdatedAt: string,
): Promise<boolean> {
  assertWritable(entity, payload);
  const row = toRow(entity, payload);
  delete row.created_at; // never rewritten on update
  const { data, error } = await getClient()
    .from(entity)
    .update(row)
    .eq('id', payload.id as string)
    .eq('data->>updatedAt', expectedUpdatedAt)
    .select('id');
  if (error) throw new UpstreamError(error.message);
  return (data ?? []).length === 1;
}

const BULK_CHUNK = 200;

export async function saveEntities(
  entity: EntityName,
  payloads: Row[],
): Promise<void> {
  payloads.forEach((p) => assertWritable(entity, p));
  for (let i = 0; i < payloads.length; i += BULK_CHUNK) {
    const chunk = payloads.slice(i, i + BULK_CHUNK).map((p) => toRow(entity, p));
    const { error } = await getClient().from(entity).upsert(chunk);
    if (error) throw new UpstreamError(error.message);
  }
}

export async function removeEntity(entity: EntityName, id: string): Promise<void> {
  const { error } = await getClient().from(entity).delete().eq('id', id);
  if (error) throw new UpstreamError(error.message);
}

/**
 * Create a new /internal account via the admin API, pre-confirmed (email_confirm: true)
 * so it can sign in immediately in the same request — no confirmation-email round trip,
 * and no window where a signed-up user can't yet sign in. Domain restriction is enforced
 * by the caller (/api/internal-signup) and again by the enforce_internal_email_domain
 * trigger on auth.users (defense in depth) — this function trusts its caller.
 */
export async function adminCreateConfirmedUser(
  email: string,
  password: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { error } = await getClient().auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

// --- Documents ---------------------------------------------------------------------
// `documents` IS a registered entity (so it gets /api/crm/documents, validation and
// backup for free), but its `data` blob holds whole pages including images as data URLs
// and runs to megabytes. listEntities() selects `data`, which is exactly what the
// documents list and the meeting "is it ready?" badge must NOT do — hence this summary
// read, which touches only the extracted columns.

export interface DocumentSummary {
  id: string;
  organizationId: string | null;
  name: string;
  updatedAt: string;
}

export async function listDocumentSummaries(): Promise<DocumentSummary[]> {
  const { data, error } = await getClient()
    .from('documents')
    .select('id, organization_id, name, updated_at')
    .order('updated_at', { ascending: false });
  if (error) throw new UpstreamError(error.message);
  return (data ?? []).map((row) => ({
    id: row.id as string,
    organizationId: (row.organization_id as string) ?? null,
    name: row.name as string,
    updatedAt: row.updated_at as string,
  }));
}

// --- Google Calendar authorization grants -----------------------------------------
// Not an EntityStore entity: google_calendar_tokens is keyed by user_id (not a record id),
// is never listed or exposed to the browser, and holds a credential. It lives here rather
// than in lib/google/ purely to preserve this module's invariant — nothing else may
// construct a service-role client.

export interface GoogleConnection {
  googleEmail: string | null;
  scope: string;
  connectedAt: string;
}

export async function saveGoogleRefreshToken(params: {
  userId: string;
  refreshToken: string;
  googleEmail: string | null;
  scope: string;
}): Promise<void> {
  const { error } = await getClient().from('google_calendar_tokens').upsert({
    user_id: params.userId,
    refresh_token: params.refreshToken,
    google_email: params.googleEmail,
    scope: params.scope,
    updated_at: new Date().toISOString(),
  });
  if (error) throw new UpstreamError(error.message);
}

/** The raw refresh token. Callers must never return this to a client or log it. */
export async function getGoogleRefreshToken(userId: string): Promise<string | null> {
  const { data, error } = await getClient()
    .from('google_calendar_tokens')
    .select('refresh_token')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw new UpstreamError(error.message);
  return (data?.refresh_token as string) ?? null;
}

/** Connection metadata safe to show the user — deliberately excludes the token itself. */
export async function getGoogleConnection(
  userId: string,
): Promise<GoogleConnection | null> {
  const { data, error } = await getClient()
    .from('google_calendar_tokens')
    .select('google_email, scope, connected_at')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw new UpstreamError(error.message);
  if (!data) return null;
  return {
    googleEmail: (data.google_email as string) ?? null,
    scope: (data.scope as string) ?? '',
    connectedAt: (data.connected_at as string) ?? '',
  };
}

export async function deleteGoogleRefreshToken(userId: string): Promise<void> {
  const { error } = await getClient()
    .from('google_calendar_tokens')
    .delete()
    .eq('user_id', userId);
  if (error) throw new UpstreamError(error.message);
}

// --- Stage 2: one-step-at-a-time lock (RECON-STAGE2 R1) -------------------------------
// Not an EntityStore entity: onboarding_step_locks has no `data` blob. Acquire = delete an
// expired row, then a plain INSERT — a held lock makes the insert fail with 23505 (proved
// by a 20-way race on the local stack in phase 9). Never use saveEntity here: an upsert
// would let every caller "win". Times use this server's clock (one droplet process).

const LOCKS = 'onboarding_step_locks';

/** A random holder token if the lock was acquired, or null if someone else holds it. */
export async function tryAcquireStepLock(
  onboardingId: string,
  stepId: string,
  actor: string,
  ttlMs: number,
): Promise<string | null> {
  const client = getClient();
  const now = new Date();
  const expired = await client.from(LOCKS).delete().eq('onboarding_id', onboardingId).lt('expires_at', now.toISOString());
  if (expired.error) throw new UpstreamError(expired.error.message);
  const holder = crypto.randomUUID();
  const { error } = await client.from(LOCKS).insert({
    onboarding_id: onboardingId,
    holder,
    step_id: stepId,
    acquired_by: actor,
    acquired_at: now.toISOString(),
    expires_at: new Date(now.getTime() + ttlMs).toISOString(),
  });
  if (error) {
    if (error.code === '23505') return null; // held by someone else
    throw new UpstreamError(error.message);
  }
  return holder;
}

/** Release — only by the holder's token, so a stale holder can never free a newer lock. */
export async function releaseStepLock(onboardingId: string, holder: string): Promise<void> {
  const { error } = await getClient().from(LOCKS).delete().eq('onboarding_id', onboardingId).eq('holder', holder);
  if (error) throw new UpstreamError(error.message);
}

/** Fence: is this holder's lock still live? Checked before persisting a step's result. */
export async function stepLockHeldBy(onboardingId: string, holder: string): Promise<boolean> {
  const { data, error } = await getClient()
    .from(LOCKS)
    .select('holder')
    .eq('onboarding_id', onboardingId)
    .eq('holder', holder)
    .gt('expires_at', new Date().toISOString())
    .maybeSingle();
  if (error) throw new UpstreamError(error.message);
  return data !== null;
}

/** Is any live lock held for this onboarding (a step is executing)? */
export async function stepLockBusy(onboardingId: string): Promise<boolean> {
  const { data, error } = await getClient()
    .from(LOCKS)
    .select('onboarding_id')
    .eq('onboarding_id', onboardingId)
    .gt('expires_at', new Date().toISOString())
    .maybeSingle();
  if (error) throw new UpstreamError(error.message);
  return data !== null;
}
