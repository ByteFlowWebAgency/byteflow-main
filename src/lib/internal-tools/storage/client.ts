// Client-side implementation of EntityStore<T>: plain fetch against the session-gated
// API routes. This module is the ONLY place internal-tools client code is allowed to
// call fetch('/api/...') — components import createStore()/backup helpers and know
// nothing about routes or Supabase (01-CONTEXT-AND-STORAGE.md).

import type { ApiEnvelope, BrowserEntityName, EntityStore, StorageErrorCode } from './types';

/**
 * Every adapter failure surfaces as a StorageError so screens can branch on `code`
 * (e.g. show "database unreachable" for UPSTREAM/NETWORK, a config hint for
 * NOT_CONFIGURED) and always offer a retry — a failed save must never look like a save.
 */
export class StorageError extends Error {
  readonly code: StorageErrorCode;
  readonly status: number;

  constructor(code: StorageErrorCode, status: number, message: string) {
    super(message);
    this.name = 'StorageError';
    this.code = code;
    this.status = status;
  }
}

function baseUrl(entity: BrowserEntityName): string {
  return entity === 'budgets' ? '/api/budgets' : `/api/crm/${entity}`;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: { 'content-type': 'application/json', ...init?.headers },
    });
  } catch {
    throw new StorageError(
      'NETWORK',
      0,
      'Could not reach the server — check your connection and retry.',
    );
  }

  let envelope: ApiEnvelope<T>;
  try {
    envelope = (await response.json()) as ApiEnvelope<T>;
  } catch {
    throw new StorageError(
      'UPSTREAM',
      response.status,
      `Unexpected response from the server (HTTP ${response.status}).`,
    );
  }

  if (!response.ok || envelope.error) {
    throw new StorageError(
      envelope.error?.code ?? 'UPSTREAM',
      response.status,
      envelope.error?.message ?? `Request failed (HTTP ${response.status}).`,
    );
  }
  return envelope.data as T;
}

/** Cheap document index (no `data` blob) — see /api/documents/summaries. */
export interface DocumentSummaryRow {
  id: string;
  organizationId: string | null;
  name: string;
  updatedAt: string;
}

export function fetchDocumentSummaries(): Promise<DocumentSummaryRow[]> {
  return request<DocumentSummaryRow[]>('/api/documents/summaries', { cache: 'no-store' });
}

/**
 * Approve an onboarding's setup plan (STORE ONLY — /api/onboarding/plan-approval stamps the
 * approver from the session and executes nothing). Returns the approved plan.
 */
export function approveSetupPlan<T>(onboardingId: string, confirmedSensitive: string[]): Promise<T> {
  return request<T>('/api/onboarding/plan-approval', {
    method: 'POST',
    body: JSON.stringify({ onboardingId, confirmedSensitive }),
  });
}

/** The generic store. Server-only entities (SERVER_ONLY_ENTITIES) can't be named here —
 * the generic routes would refuse them anyway (404). */
/** Stage 2 setup run for an onboarding (GET /api/onboarding/provision). No secrets. */
export function fetchProvisioning<T>(onboardingId: string): Promise<T> {
  return request<T>(`/api/onboarding/provision?${new URLSearchParams({ onboardingId })}`, { cache: 'no-store' });
}

/** Start setup, run ONE step, or mark one step done by hand (POST /api/onboarding/provision). */
export function postProvisioning<T>(body: {
  action: 'start' | 'run' | 'by-hand';
  onboardingId: string;
  stepId?: string;
  params?: unknown;
}): Promise<T> {
  return request<T>('/api/onboarding/provision', { method: 'POST', body: JSON.stringify(body) });
}

/** Which automatic-setup settings this server has (yes/no and counts only). */
export function fetchReadiness<T>(): Promise<T> {
  return request<T>('/api/onboarding/readiness', { cache: 'no-store' });
}

/** Check or save a GitHub or Contentful connection (POST /api/onboarding/connections). */
export function postConnection<T>(body: {
  action: 'check' | 'save' | 'disconnect';
  onboardingId: string;
  toolId: 'github' | 'contentful';
  org?: string;
  installationId?: number;
  spaceId?: string;
  environmentId?: string;
}): Promise<T> {
  return request<T>('/api/onboarding/connections', { method: 'POST', body: JSON.stringify(body) });
}

export function createStore<T extends { id: string }>(
  entity: BrowserEntityName,
): EntityStore<T> {
  const base = baseUrl(entity);
  return {
    list: () => request<T[]>(base),

    listBy: (field: string, value: string) =>
      request<T[]>(`${base}?${new URLSearchParams({ [field]: value })}`),

    async get(id: string): Promise<T | null> {
      try {
        return await request<T>(`${base}/${encodeURIComponent(id)}`);
      } catch (error) {
        if (error instanceof StorageError && error.code === 'NOT_FOUND') {
          return null;
        }
        throw error;
      }
    },

    save: (entityValue: T) =>
      request<null>(base, {
        method: 'PUT',
        body: JSON.stringify(entityValue),
      }).then(() => undefined),

    remove: (id: string) =>
      request<null>(`${base}/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }).then(() => undefined),

    saveMany: (entities: T[]) =>
      request<null>(base, {
        method: 'POST',
        body: JSON.stringify(entities),
      }).then(() => undefined),
  };
}
