// Stage 2 setup runs (ONBOARD-11). Not covered by middleware (/internal/* only) — gates
// itself, first thing. One step per request; no background work.
//
// GET  ?onboardingId=<uuid>                                  → the run state (no secrets)
// POST { action: 'start', onboardingId, params? }            → freeze parameters, start
// POST { action: 'run', onboardingId, stepId }               → run ONE step (all checks)
// POST { action: 'by-hand', onboardingId, stepId }           → mark one step done by hand
//
// Every refusal is a 4xx/503 with a plain message and nothing called. The only outbound
// path is provision/http.ts, behind every executor check.

import { NextResponse, type NextRequest } from 'next/server';
import { getCurrentInternalUser } from '@/lib/internal-tools/auth/server';
import { isSupabaseConfigured, UpstreamError, InvalidRecordError } from '@/lib/internal-tools/storage/server';
import { validateEntity } from '@/lib/internal-tools/storage/validate';
import type { RunParams } from '@/lib/onboarding/types';
import {
  executeStep,
  getProvisionView,
  markStepByHand,
  startRun,
  type Outcome,
  type ProvisionView,
} from '@/lib/onboarding/provision/executor';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STEP_ID_RE = /^[a-z0-9-]+\.[a-z0-9-]+$/;

function fail(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status, headers: { 'cache-control': 'no-store' } });
}

function respond(outcome: Outcome<ProvisionView>) {
  if (!outcome.ok) return fail(outcome.status, outcome.code, outcome.message);
  return NextResponse.json({ data: outcome.value }, { headers: { 'cache-control': 'no-store' } });
}

function upstream(error: unknown) {
  if (error instanceof InvalidRecordError) return fail(400, 'VALIDATION', error.message);
  const message = error instanceof UpstreamError ? `Database request failed: ${error.message}` : 'Request failed.';
  return fail(502, 'UPSTREAM', message);
}

export async function GET(request: NextRequest) {
  const user = await getCurrentInternalUser();
  if (!user) return fail(401, 'UNAUTHENTICATED', 'Sign in to the internal tools first.');
  if (!isSupabaseConfigured()) return fail(501, 'NOT_CONFIGURED', 'Supabase not configured.');
  const onboardingId = request.nextUrl.searchParams.get('onboardingId');
  if (!onboardingId || !UUID_RE.test(onboardingId)) return fail(400, 'VALIDATION', 'onboardingId must be a uuid.');
  try {
    return respond(await getProvisionView(onboardingId, { email: user.email ?? user.id }));
  } catch (error) {
    return upstream(error);
  }
}

export async function POST(request: NextRequest) {
  const user = await getCurrentInternalUser();
  if (!user) return fail(401, 'UNAUTHENTICATED', 'Sign in to the internal tools first.');
  if (!isSupabaseConfigured()) return fail(501, 'NOT_CONFIGURED', 'Supabase not configured.');

  let body: Record<string, unknown>;
  try {
    body = ((await request.json()) ?? {}) as Record<string, unknown>;
  } catch {
    return fail(400, 'VALIDATION', 'Request body must be JSON.');
  }
  const { action, onboardingId, stepId, params } = body;
  if (typeof onboardingId !== 'string' || !UUID_RE.test(onboardingId)) return fail(400, 'VALIDATION', 'onboardingId must be a uuid.');
  const actor = { email: user.email ?? user.id };

  try {
    if (action === 'start') {
      const p = (params ?? {}) as RunParams;
      // Same rules as the stored record (validators reject unknown keys and bad values).
      const problem = validateEntity('provisioning_runs', {
        id: '00000000-0000-4000-8000-000000000000', onboardingId, planId: '00000000-0000-4000-8000-000000000000',
        approvedAt: '2026-01-01T00:00:00.000Z', approvedBy: actor.email, basedOn: '', status: 'active',
        params: p, steps: [], log: [], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
      });
      if (problem) return fail(400, 'VALIDATION', problem);
      return respond(await startRun(onboardingId, actor, p));
    }
    if (action === 'run' || action === 'by-hand') {
      if (typeof stepId !== 'string' || !STEP_ID_RE.test(stepId)) return fail(400, 'VALIDATION', 'stepId is required.');
      return respond(action === 'run' ? await executeStep(onboardingId, stepId, actor) : await markStepByHand(onboardingId, stepId, actor));
    }
    return fail(400, 'VALIDATION', 'action must be start, run or by-hand.');
  } catch (error) {
    return upstream(error);
  }
}
