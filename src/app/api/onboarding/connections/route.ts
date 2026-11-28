// Setup connections for one onboarding (ONBOARD-10 read; ONBOARD-12 connect).
//
// GET ?onboardingId=<uuid> → [{ toolId, status, label, connectedAt, revokedAt? }]
// Returns connection status and an account label only: never an installation token, app
// key, or anything a vendor API would accept as a credential (none is stored — S2.2).
// tool_connections is a server-only entity: the generic /api/crm routes refuse it, and this
// route never hands it to the generic handlers. Not covered by middleware (/internal/* only)
// — it gates itself, first thing. Connect (POST) is below; disconnect arrives in phase 14.

import { NextResponse, type NextRequest } from 'next/server';
import { getCurrentInternalUser } from '@/lib/internal-tools/auth/server';
import {
  getEntity,
  InvalidRecordError,
  isSupabaseConfigured,
  listEntitiesBy,
  UpstreamError,
} from '@/lib/internal-tools/storage/server';
import type { StorageErrorCode } from '@/lib/internal-tools/storage/types';
import type { Onboarding, ToolConnection } from '@/lib/onboarding/types';
import { accountAllowed, isProvisioner, provisioningEnabled } from '@/lib/onboarding/provision/config';
import { createOutbound, redact } from '@/lib/onboarding/provision/http';
import { githubConfigured } from '@/lib/onboarding/provision/github/auth';
import { lookupInstallation } from '@/lib/onboarding/provision/github/connect';
import { saveGithubConnection } from '@/lib/onboarding/provision/executor';
import { PermanentError, RetryableError, RevokedError } from '@/lib/onboarding/provision/types';

export const runtime = 'nodejs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail(status: number, code: StorageErrorCode | string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}

/** What the browser may see about a connection: status and a human label. */
export interface ConnectionSummary {
  toolId: ToolConnection['toolId'];
  status: ToolConnection['status'];
  /** e.g. "acme-inc" (GitHub organization) or "Acme website (abc123 / master)". */
  label: string;
  connectedAt: string;
  revokedAt?: string;
}

function summarize(c: ToolConnection): ConnectionSummary {
  const label =
    c.account.kind === 'github'
      ? c.account.accountLogin
      : `${c.account.label ? `${c.account.label} ` : ''}(${c.account.spaceId} / ${c.account.environmentId})`;
  const out: ConnectionSummary = { toolId: c.toolId, status: c.status, label, connectedAt: c.connectedAt };
  if (c.revokedAt) out.revokedAt = c.revokedAt;
  return out;
}

export async function GET(request: NextRequest) {
  const user = await getCurrentInternalUser();
  if (!user) return fail(401, 'UNAUTHENTICATED', 'Sign in to the internal tools first.');
  if (!isSupabaseConfigured()) return fail(501, 'NOT_CONFIGURED', 'Supabase not configured.');

  const onboardingId = request.nextUrl.searchParams.get('onboardingId');
  if (!onboardingId || !UUID_RE.test(onboardingId)) {
    return fail(400, 'VALIDATION', 'onboardingId must be a uuid.');
  }

  try {
    const rows = (await listEntitiesBy('tool_connections', 'onboarding_id', onboardingId)) as unknown as ToolConnection[];
    return NextResponse.json({ data: rows.map(summarize) }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    const message =
      error instanceof UpstreamError ? `Database request failed: ${error.message}` : 'Database request failed.';
    return fail(502, 'UPSTREAM', message);
  }
}

// ---- connect (ONBOARD-12, S2.9): no inbound redirect, setup URL or webhook ----------------
//
// POST { action: 'check', onboardingId, toolId: 'github', org }
//   → the installation the server found for that org, verified (nothing stored).
// POST { action: 'save', onboardingId, toolId: 'github', org, installationId }
//   → re-verified and stored, after Tyrone confirmed the organization shown.
// A lookup is an outbound call, so it sits behind the same switches as a setup step: kill
// switch, allow-list, and the sandbox rule for the organization.

const ORG_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/;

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
  const { action, onboardingId, toolId, org, installationId } = body;
  if (typeof onboardingId !== 'string' || !UUID_RE.test(onboardingId)) return fail(400, 'VALIDATION', 'onboardingId must be a uuid.');
  if (toolId !== 'github') return fail(400, 'VALIDATION', 'Only GitHub can be connected here.');
  if (action !== 'check' && action !== 'save') return fail(400, 'VALIDATION', 'action must be check or save.');
  if (typeof org !== 'string' || !ORG_RE.test(org)) return fail(400, 'VALIDATION', 'Enter the organization name as it appears after github.com/.');
  const email = user.email ?? user.id;
  if (!provisioningEnabled()) return fail(503, 'OFF', 'Automatic setup is off on this server, so connections can’t be checked.');
  if (!isProvisioner(email)) return fail(403, 'NOT_ALLOWED', 'You aren’t on the list of people who can run automatic setup.');
  if (!githubConfigured()) return fail(503, 'NOT_CONFIGURED', 'The ByteFlow Setup GitHub App isn’t configured on this server.');
  if (!accountAllowed(org)) {
    return fail(403, 'NOT_SANDBOX', 'This server may only connect the practice (sandbox) accounts listed in its settings.');
  }

  try {
    const onboarding = (await getEntity('onboardings', onboardingId)) as unknown as Onboarding | null;
    if (!onboarding) return fail(404, 'NOT_FOUND', 'No onboarding with that id.');
    if (!onboarding.tools.some((t) => t.toolId === 'github')) return fail(409, 'NOT_SELECTED', 'GitHub isn’t one of this onboarding’s tools.');

    const found = await lookupInstallation(createOutbound(), org);
    if (!found.ok) return fail(409, 'NOT_FOUND_ON_GITHUB', found.reason);
    const inst = found.installation;
    if (action === 'check') {
      return NextResponse.json({
        data: { accountLogin: inst.accountLogin, installationId: inst.installationId, repositorySelection: inst.repositorySelection },
      }, { headers: { 'cache-control': 'no-store' } });
    }
    if (installationId !== inst.installationId) {
      return fail(409, 'CHANGED', 'The installation changed since you checked it. Check again before saving.');
    }
    const saved = await saveGithubConnection(
      onboardingId,
      { installationId: inst.installationId, accountId: inst.accountId, accountLogin: inst.accountLogin },
      { email },
    );
    if (!saved.ok) return fail(saved.status, saved.code, saved.message);
    const record = saved.value;
    return NextResponse.json({ data: summarize(record) }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    if (error instanceof RetryableError || error instanceof PermanentError || error instanceof RevokedError) {
      return fail(502, 'GITHUB', redact(error.message));
    }
    if (error instanceof InvalidRecordError) return fail(400, 'VALIDATION', error.message);
    const message = error instanceof UpstreamError ? `Database request failed: ${error.message}` : 'Request failed.';
    return fail(502, 'UPSTREAM', message);
  }
}
