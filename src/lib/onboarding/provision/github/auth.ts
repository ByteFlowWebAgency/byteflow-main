// GitHub App auth for "ByteFlow Setup" (ONBOARD-12 task 2). Server only.
//   - App JWT: RS256 signed with the app key; iat 60 s in the past, exp 9 min ahead (≤ 10).
//   - Installation token: minted per step from the JWT, optionally scoped to repositories,
//     kept in memory ONLY and registered with the outbound client for redaction. Never
//     stored, logged or returned.
// Env (S2.14): ONBOARDING_GITHUB_APP_ID, ONBOARDING_GITHUB_APP_SLUG,
// ONBOARDING_GITHUB_APP_PRIVATE_KEY (base64 PEM). Tyrone registers the app under the
// account he chooses (S2.16); nothing about that account is in code.

import { createSign } from 'node:crypto';
import type { Outbound } from '../http';
import { keyUsable, resolvePrivateKey } from '../keys';
import { PermanentError, RetryableError, RevokedError } from '../types';

if (typeof window !== 'undefined') {
  throw new Error('provision/github/auth.ts must never be imported from client code');
}

export const GITHUB_API_VERSION = '2022-11-28';
const KEY_VAR = 'ONBOARDING_GITHUB_APP_PRIVATE_KEY';

export function githubAppId(): string | null {
  const id = process.env.ONBOARDING_GITHUB_APP_ID?.trim();
  return id && /^\d{1,12}$/.test(id) ? id : null;
}

/** The app's public slug (for the install link). Not a secret. */
export function githubAppSlug(): string | null {
  const slug = process.env.ONBOARDING_GITHUB_APP_SLUG?.trim();
  return slug && /^[a-z0-9][a-z0-9-]{0,99}$/i.test(slug) ? slug : null;
}

export function githubConfigured(): boolean {
  return githubAppId() !== null && githubAppSlug() !== null && keyUsable(KEY_VAR);
}

const b64url = (input: Buffer | string) => Buffer.from(input).toString('base64url');

/** A fresh app JWT (≈9 minutes). */
export function appJwt(nowMs: number = Date.now()): string {
  const appId = githubAppId();
  const key = resolvePrivateKey(KEY_VAR);
  if (!appId || !key) throw new PermanentError('The GitHub App is not configured on this server.');
  const now = Math.floor(nowMs / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = b64url(JSON.stringify({ iat: now - 60, exp: now + 540, iss: appId }));
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${payload}`);
  return `${header}.${payload}.${b64url(signer.sign(key))}`;
}

export function githubHeaders(token: string): Record<string, string> {
  return {
    accept: 'application/vnd.github+json',
    authorization: `Bearer ${token}`,
    'x-github-api-version': GITHUB_API_VERSION,
    'user-agent': 'ByteFlow-Setup',
    'content-type': 'application/json',
  };
}

/** An app-JWT request client (installation lookups, token minting). */
export function appAuth(http: Outbound): Record<string, string> {
  const jwt = appJwt();
  http.registerSecret(jwt);
  return githubHeaders(jwt);
}

/**
 * Mint an installation token, optionally scoped to repository ids. A 404 means the client
 * uninstalled the app (→ revoked); a 403 that isn't a rate limit means suspended.
 */
export async function installationToken(http: Outbound, installationId: number, repositoryIds?: number[]): Promise<string> {
  const res = await http.request({
    host: 'api.github.com',
    method: 'POST',
    path: `/app/installations/${installationId}/access_tokens`,
    headers: appAuth(http),
    body: repositoryIds && repositoryIds.length > 0 ? { repository_ids: repositoryIds } : {},
    accept: [403, 404, 422],
  });
  if (res.status === 404) throw new RevokedError('The ByteFlow Setup app is no longer installed on the client’s GitHub organization. Reconnect it.');
  if (res.status === 403) throw new RevokedError('The ByteFlow Setup app installation is suspended on the client’s GitHub organization.');
  if (res.status === 422) throw new RetryableError('GitHub could not scope a token to the new repository yet.', new Date(Date.now() + 5000).toISOString());
  const token = (res.body as { token?: unknown })?.token;
  if (typeof token !== 'string' || token.length < 10) throw new RetryableError('GitHub returned no installation token.');
  http.registerSecret(token);
  return token;
}
