// Connect a client's GitHub organization WITHOUT any inbound redirect (S2.9). Tyrone types
// the org login; the server finds the app installation itself (GET /orgs/{org}/installation
// with the app JWT) and verifies it; nothing from a browser redirect is trusted. Server only.

import type { Outbound } from '../http';
import { PermanentError } from '../types';
import { appAuth } from './auth';

if (typeof window !== 'undefined') {
  throw new Error('provision/github/connect.ts must never be imported from client code');
}

export interface GithubInstallation {
  installationId: number;
  accountId: number;
  accountLogin: string;
  repositorySelection: string;
}

/** Repository permissions the steps need (repository creation is also covered by
 * Administration write, so `repository_creation` is reported but not required). */
const REQUIRED: Record<string, 'read' | 'write'> = { administration: 'write', contents: 'write', metadata: 'read' };
const RANK = { read: 1, write: 2, admin: 3 } as const;

export type LookupResult = { ok: true; installation: GithubInstallation } | { ok: false; reason: string };

export async function lookupInstallation(http: Outbound, orgLogin: string): Promise<LookupResult> {
  const res = await http.request({
    host: 'api.github.com',
    method: 'GET',
    path: `/orgs/${encodeURIComponent(orgLogin)}/installation`,
    headers: appAuth(http),
    accept: [404],
  });
  if (res.status === 404) {
    return { ok: false, reason: `ByteFlow Setup isn’t installed on a GitHub organization called “${orgLogin}” yet. Send the client the install link, then check again.` };
  }
  return verifyInstallation(res.body, orgLogin);
}

/** Look an installation up again by id (later checks; logins can be renamed). */
export async function getInstallation(http: Outbound, installationId: number): Promise<LookupResult> {
  const res = await http.request({
    host: 'api.github.com',
    method: 'GET',
    path: `/app/installations/${installationId}`,
    headers: appAuth(http),
    accept: [404],
  });
  if (res.status === 404) return { ok: false, reason: 'The ByteFlow Setup app is no longer installed there.' };
  return verifyInstallation(res.body, null);
}

export function verifyInstallation(body: unknown, expectedLogin: string | null): LookupResult {
  const b = (body ?? {}) as Record<string, unknown>;
  const account = (b.account ?? {}) as Record<string, unknown>;
  const perms = (b.permissions ?? {}) as Record<string, string>;
  if (typeof b.id !== 'number' || typeof account.id !== 'number' || typeof account.login !== 'string') {
    throw new PermanentError('GitHub returned an installation without the expected fields.');
  }
  if (account.type !== 'Organization') {
    return { ok: false, reason: `“${account.login}” is a personal account, not an organization. The app must be installed on the client’s organization.` };
  }
  if (expectedLogin && account.login.toLowerCase() !== expectedLogin.toLowerCase()) {
    return { ok: false, reason: `GitHub returned a different organization (“${account.login}”). Nothing was saved.` };
  }
  if (b.suspended_at) return { ok: false, reason: `The app installation on “${account.login}” is suspended. Ask the client to unsuspend it.` };
  if (typeof b.repository_selection !== 'string') {
    throw new PermanentError('GitHub didn’t report which repositories the app can access.');
  }
  const missing = Object.entries(REQUIRED).filter(([k, need]) => (RANK[perms[k] as keyof typeof RANK] ?? 0) < RANK[need]);
  if (missing.length > 0) {
    return {
      ok: false,
      reason: `The installation on “${account.login}” is missing permissions: ${missing.map(([k, v]) => `${k} (${v})`).join(', ')}. Ask the client to accept the app's requested permissions.`,
    };
  }
  return {
    ok: true,
    installation: {
      installationId: b.id,
      accountId: account.id,
      accountLogin: account.login,
      repositorySelection: b.repository_selection,
    },
  };
}
