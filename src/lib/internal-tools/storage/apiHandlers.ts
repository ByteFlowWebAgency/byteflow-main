// Shared request handling for every storage API route (/api/crm/* and /api/budgets/*).
// Order of checks is deliberate and identical everywhere: session first (an
// unauthenticated request learns nothing, not even whether Supabase is configured),
// then configuration, then payload validation, then the actual query.

import { NextResponse, type NextRequest } from 'next/server';
import { getCurrentInternalUser } from '@/lib/internal-tools/auth/server';
import {
  isSupabaseConfigured,
  listEntities,
  listEntitiesBy,
  getEntity,
  saveEntity,
  saveEntities,
  removeEntity,
  UpstreamError,
} from './server';
import { validateEntity } from './validate';
import { planWriteProblem, stampNewLogEntries } from '@/lib/onboarding/plan';
import type { SetupPlan } from '@/lib/onboarding/types';
import { LIST_FILTERS, type BrowserEntityName, type StorageErrorCode } from './types';

function fail(status: number, code: StorageErrorCode, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}

function ok(data: unknown, status = 200) {
  return NextResponse.json({ data }, { status });
}

async function gate(): Promise<NextResponse | null> {
  const user = await getCurrentInternalUser();
  if (!user) {
    return fail(401, 'UNAUTHENTICATED', 'Sign in to the internal tools first.');
  }
  if (!isSupabaseConfigured()) {
    return fail(
      501,
      'NOT_CONFIGURED',
      'Supabase not configured — see SUPABASE-SETUP.md.',
    );
  }
  return null;
}

function upstream(error: unknown) {
  const message =
    error instanceof UpstreamError
      ? `Database request failed: ${error.message}`
      : 'Database request failed.';
  return fail(502, 'UPSTREAM', message);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function handleList(request: NextRequest, entity: BrowserEntityName) {
  const denied = await gate();
  if (denied) return denied;
  // Optional server-side filter (LIST_FILTERS). No query string = the unchanged full list.
  const params = [...request.nextUrl.searchParams.entries()];
  if (params.length > 0) {
    const allowed = LIST_FILTERS[entity] ?? {};
    if (params.length !== 1 || !(params[0][0] in allowed)) {
      return fail(400, 'VALIDATION', `${entity}: unsupported list filter.`);
    }
    const [field, value] = params[0];
    if (!UUID_RE.test(value)) {
      return fail(400, 'VALIDATION', `${entity}: ${field} must be a uuid.`);
    }
    try {
      return ok(await listEntitiesBy(entity, allowed[field], value));
    } catch (error) {
      return upstream(error);
    }
  }
  try {
    return ok(await listEntities(entity));
  } catch (error) {
    return upstream(error);
  }
}

export async function handleGet(
  request: NextRequest,
  entity: BrowserEntityName,
  id: string,
) {
  const denied = await gate();
  if (denied) return denied;
  try {
    const record = await getEntity(entity, id);
    if (record === null) {
      return fail(404, 'NOT_FOUND', `No ${entity} record with that id.`);
    }
    return ok(record);
  } catch (error) {
    return upstream(error);
  }
}

export async function handleSave(request: NextRequest, entity: BrowserEntityName) {
  const denied = await gate();
  if (denied) return denied;
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return fail(400, 'VALIDATION', 'Request body must be JSON.');
  }
  const problem = validateEntity(entity, payload);
  if (problem) return fail(400, 'VALIDATION', `${entity}: ${problem}`);
  try {
    let record = payload as Record<string, unknown>;
    if (entity === 'setup_plans') {
      // The one entity with a write rule beyond shape: approval only via its own route,
      // append-only audit log, log entries stamped server-side (lib/onboarding/plan.ts).
      const incoming = payload as unknown as SetupPlan;
      const stored = (await getEntity('setup_plans', incoming.id)) as unknown as SetupPlan | null;
      const planProblem = planWriteProblem(stored, incoming);
      if (planProblem) return fail(400, 'VALIDATION', `setup_plans: ${planProblem}`);
      const user = await getCurrentInternalUser();
      record = stampNewLogEntries(stored, incoming, user?.email ?? user?.id ?? 'unknown', new Date().toISOString()) as unknown as Record<string, unknown>;
    }
    await saveEntity(entity, record);
    return ok(null);
  } catch (error) {
    return upstream(error);
  }
}

export async function handleSaveMany(request: NextRequest, entity: BrowserEntityName) {
  const denied = await gate();
  if (denied) return denied;
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return fail(400, 'VALIDATION', 'Request body must be JSON.');
  }
  if (!Array.isArray(payload)) {
    return fail(400, 'VALIDATION', 'Request body must be an array of records.');
  }
  if (entity === 'setup_plans') {
    // Bulk writes would bypass the per-plan write rule in handleSave.
    return fail(400, 'VALIDATION', 'setup_plans: save one plan at a time.');
  }
  for (let i = 0; i < payload.length; i++) {
    const problem = validateEntity(entity, payload[i]);
    if (problem) return fail(400, 'VALIDATION', `${entity}[${i}]: ${problem}`);
  }
  try {
    await saveEntities(entity, payload as Record<string, unknown>[]);
    return ok(null);
  } catch (error) {
    return upstream(error);
  }
}

export async function handleRemove(
  request: NextRequest,
  entity: BrowserEntityName,
  id: string,
) {
  const denied = await gate();
  if (denied) return denied;
  if (entity === 'setup_plans') {
    // A plan and its audit log go only with their onboarding (DB cascade).
    return fail(400, 'VALIDATION', 'setup_plans: a setup plan is deleted with its onboarding.');
  }
  try {
    await removeEntity(entity, id);
    return ok(null);
  } catch (error) {
    return upstream(error);
  }
}
