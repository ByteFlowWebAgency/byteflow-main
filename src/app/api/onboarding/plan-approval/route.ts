// Approve a client onboarding's setup plan (ONBOARD-07) — STAGE 1: STORE ONLY.
//
// POST { onboardingId, confirmedSensitive: string[] } → the approved plan.
// Why a dedicated route rather than the generic PUT /api/crm/setup_plans: the approver and
// timestamp are stamped HERE from the verified session (not trusted from the browser), and
// the plan is re-checked against the onboarding's current tool selection at the moment of
// approval. Not covered by middleware (/internal/* only) — it gates itself, first thing.
//
// This route stores the approved plan (and, since stage 2, the run RECORD for it) and does
// NOTHING else: no job, no queue, no call to GitHub, Contentful, Figma, the Claude API or
// any other third-party service.

import { NextResponse, type NextRequest } from 'next/server';
import { getCurrentInternalUser } from '@/lib/internal-tools/auth/server';
import {
  getEntity,
  isSupabaseConfigured,
  listEntitiesBy,
  saveEntity,
  UpstreamError,
} from '@/lib/internal-tools/storage/server';
import { validateEntity } from '@/lib/internal-tools/storage/validate';
import type { StorageErrorCode } from '@/lib/internal-tools/storage/types';
import { approvePlan } from '@/lib/onboarding/plan';
import { ensureRunAfterApproval } from '@/lib/onboarding/provision/executor';
import type { Onboarding, SetupPlan } from '@/lib/onboarding/types';

export const runtime = 'nodejs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail(status: number, code: StorageErrorCode, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}

export async function POST(request: NextRequest) {
  const user = await getCurrentInternalUser();
  if (!user) return fail(401, 'UNAUTHENTICATED', 'Sign in to the internal tools first.');
  if (!isSupabaseConfigured()) return fail(501, 'NOT_CONFIGURED', 'Supabase not configured.');

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail(400, 'VALIDATION', 'Request body must be JSON.');
  }
  const { onboardingId, confirmedSensitive } = (body ?? {}) as Record<string, unknown>;
  if (typeof onboardingId !== 'string' || !UUID_RE.test(onboardingId)) {
    return fail(400, 'VALIDATION', 'onboardingId must be a uuid.');
  }
  if (!Array.isArray(confirmedSensitive) || !confirmedSensitive.every((s) => typeof s === 'string')) {
    return fail(400, 'VALIDATION', 'confirmedSensitive must be an array of step ids.');
  }

  try {
    const onboarding = (await getEntity('onboardings', onboardingId)) as unknown as Onboarding | null;
    if (!onboarding) return fail(404, 'NOT_FOUND', 'No onboarding with that id.');
    const [plan] = (await listEntitiesBy('setup_plans', 'onboarding_id', onboardingId)) as unknown as SetupPlan[];
    if (!plan) return fail(404, 'NOT_FOUND', 'This onboarding has no setup plan yet.');

    let approved: SetupPlan;
    try {
      approved = approvePlan(plan, onboarding, user.email ?? user.id, confirmedSensitive, new Date().toISOString());
    } catch (error) {
      return fail(400, 'VALIDATION', error instanceof Error ? error.message : 'The plan cannot be approved.');
    }
    const problem = validateEntity('setup_plans', approved);
    if (problem) return fail(400, 'VALIDATION', `setup_plans: ${problem}`);
    await saveEntity('setup_plans', approved as unknown as Record<string, unknown>);

    // ── STAGE 2 ATTACH POINT (ONBOARD-11) ───────────────────────────────────────────────
    // STORE-ONLY: create the provisioning run record for this approval (steps pending,
    // review-skipped steps skipped; a run of an earlier approval becomes history). Nothing
    // executes and nothing is contacted — execution starts only from an explicit
    // "Start setup" (S2.3). Best effort: approval already succeeded, and the provision
    // routes create the run lazily if this fails or the step lock is busy (RECON R3).
    // ────────────────────────────────────────────────────────────────────────────────────
    try {
      await ensureRunAfterApproval(onboardingId, user.email ?? user.id);
    } catch {
      // Deliberately silent to the caller: the run is created lazily on the next read.
    }

    return NextResponse.json({ data: approved });
  } catch (error) {
    const message =
      error instanceof UpstreamError ? `Database request failed: ${error.message}` : 'Database request failed.';
    return fail(502, 'UPSTREAM', message);
  }
}
