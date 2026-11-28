// Setup connections for one onboarding (ONBOARD-10) — READ ONLY in this phase.
//
// GET ?onboardingId=<uuid> → [{ toolId, status, label, connectedAt, revokedAt? }]
// Returns connection status and an account label only: never an installation token, app
// key, or anything a vendor API would accept as a credential (none is stored — S2.2).
// tool_connections is a server-only entity: the generic /api/crm routes refuse it, and this
// route never hands it to the generic handlers. Not covered by middleware (/internal/* only)
// — it gates itself, first thing. Writes (connect, disconnect) arrive in phases 12–14.

import { NextResponse, type NextRequest } from 'next/server';
import { getCurrentInternalUser } from '@/lib/internal-tools/auth/server';
import {
  isSupabaseConfigured,
  listEntitiesBy,
  UpstreamError,
} from '@/lib/internal-tools/storage/server';
import type { StorageErrorCode } from '@/lib/internal-tools/storage/types';
import type { ToolConnection } from '@/lib/onboarding/types';

export const runtime = 'nodejs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail(status: number, code: StorageErrorCode, message: string) {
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
