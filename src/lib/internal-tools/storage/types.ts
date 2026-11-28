// Storage adapter contract for the stateful internal tools (CRM + budgets), per
// 01-CONTEXT-AND-STORAGE.md. Components only ever see EntityStore<T> — the client
// implementation talks to session-gated API routes, and only the server-side module
// touches Supabase. No other code path to the database exists.

export type EntityName =
  | 'organizations'
  | 'contacts'
  | 'deals'
  | 'activities'
  | 'meetings'
  | 'documents'
  | 'budgets'
  | 'onboardings'
  | 'workflow_items'
  | 'setup_plans';

// Entities served by /api/crm/[entity]. Not everything here is strictly "CRM" (meetings,
// documents and the onboarding entities hang off a CRM organization) — this list only
// opens the route; CrmProvider loads its own four entities explicitly.
export const CRM_ENTITIES = [
  'organizations',
  'contacts',
  'deals',
  'activities',
  'meetings',
  'documents',
  'onboardings',
  'workflow_items',
  'setup_plans',
] as const satisfies readonly EntityName[];

export type CrmEntityName = (typeof CRM_ENTITIES)[number];

/**
 * Server-side list filters a GET may use (`?<field>=<uuid>`), per entity: record field →
 * extracted column. Exists because the unfiltered list is capped by PostgREST's max_rows
 * (1000) — a per-onboarding read must never depend on every other onboarding's row count.
 * Anything not listed here is rejected with VALIDATION rather than silently ignored.
 */
export const LIST_FILTERS: Partial<Record<EntityName, Record<string, string>>> = {
  onboardings: { organizationId: 'organization_id' },
  workflow_items: { onboardingId: 'onboarding_id' },
  setup_plans: { onboardingId: 'onboarding_id' },
};

export function isCrmEntity(value: string): value is CrmEntityName {
  return (CRM_ENTITIES as readonly string[]).includes(value);
}

export interface EntityStore<T extends { id: string }> {
  list(): Promise<T[]>;
  /** Server-side filtered list; only the fields in LIST_FILTERS for this entity. */
  listBy(field: string, value: string): Promise<T[]>;
  get(id: string): Promise<T | null>;
  /** Create or update (upsert on id). */
  save(entity: T): Promise<void>;
  remove(id: string): Promise<void>;
  /** Bulk upsert — used by restore-from-backup. */
  saveMany(entities: T[]): Promise<void>;
}

/** Error codes every API route can return in its `error.code` field. */
export type StorageErrorCode =
  | 'UNAUTHENTICATED' // no/invalid session cookie — 401
  | 'NOT_CONFIGURED' // Supabase env vars missing — 501
  | 'VALIDATION' // payload failed validation — 400
  | 'NOT_FOUND' // get() on a missing id — 404
  | 'UPSTREAM' // Supabase query failed — 502
  | 'NETWORK'; // client-side only: fetch itself failed

/** Uniform response body for all storage API routes. */
export interface ApiEnvelope<T> {
  data?: T;
  error?: { code: StorageErrorCode; message: string };
}
