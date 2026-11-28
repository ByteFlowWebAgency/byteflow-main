// Contentful App Framework identity for "ByteFlow Setup" (ONBOARD-13 task 2). Server only.
// The backend signs a short JWT with the app's private key (iss = app definition id) and
// exchanges it for an app access token scoped to ONE space environment where the client's
// admin installed the app. The token (~10 minutes) lives in memory only and is registered
// for redaction. If the app isn't installed there, the exchange fails — which is also how
// "connect" proves the installation. Env (S2.14): ONBOARDING_CONTENTFUL_APP_DEFINITION_ID,
// ONBOARDING_CONTENTFUL_APP_PRIVATE_KEY (base64 PEM). If the sandbox shows this path can't
// work, S2.8 applies: import-model becomes a checklist item; no token fallback is built.

import { createSign } from 'node:crypto';
import type { Outbound } from '../http';
import { keyUsable, resolvePrivateKey } from '../keys';
import { PermanentError, RetryableError, RevokedError } from '../types';

if (typeof window !== 'undefined') {
  throw new Error('provision/contentful/auth.ts must never be imported from client code');
}

const KEY_VAR = 'ONBOARDING_CONTENTFUL_APP_PRIVATE_KEY';

export function contentfulAppId(): string | null {
  const id = process.env.ONBOARDING_CONTENTFUL_APP_DEFINITION_ID?.trim();
  return id && /^[A-Za-z0-9._-]{1,64}$/.test(id) ? id : null;
}

export function contentfulConfigured(): boolean {
  return contentfulAppId() !== null && keyUsable(KEY_VAR);
}

const b64url = (input: Buffer | string) => Buffer.from(input).toString('base64url');

function appJwt(nowMs: number = Date.now()): string {
  const appId = contentfulAppId();
  const key = resolvePrivateKey(KEY_VAR);
  if (!appId || !key) throw new PermanentError('The Contentful app is not configured on this server.');
  const now = Math.floor(nowMs / 1000);
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = b64url(JSON.stringify({ iss: appId, iat: now - 30, exp: now + 540 }));
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${payload}`);
  return `${header}.${payload}.${b64url(signer.sign(key))}`;
}

export function cmaHeaders(token: string, extra: Record<string, string> = {}): Record<string, string> {
  return { authorization: `Bearer ${token}`, 'content-type': 'application/vnd.contentful.management.v1+json', 'user-agent': 'ByteFlow-Setup', ...extra };
}

/**
 * An app access token for this space environment. 403/404 = the app isn't installed there
 * (connect: "install it first"; later: revoked).
 */
export async function appAccessToken(http: Outbound, spaceId: string, environmentId: string): Promise<string> {
  const appId = contentfulAppId();
  if (!appId) throw new PermanentError('The Contentful app is not configured on this server.');
  const jwt = appJwt();
  http.registerSecret(jwt);
  const res = await http.request({
    host: 'api.contentful.com',
    method: 'POST',
    path: `/spaces/${encodeURIComponent(spaceId)}/environments/${encodeURIComponent(environmentId)}/app_installations/${encodeURIComponent(appId)}/access_tokens`,
    headers: { authorization: `Bearer ${jwt}`, 'user-agent': 'ByteFlow-Setup' },
    accept: [401, 403, 404],
  });
  if (res.status === 401) throw new PermanentError('Contentful rejected the app identity (check the app definition id and key).');
  if (res.status === 403 || res.status === 404) {
    throw new RevokedError('The ByteFlow Setup app isn’t installed in that Contentful space environment (or was removed). Install it, then connect again.');
  }
  const token = (res.body as { token?: unknown })?.token;
  if (typeof token !== 'string' || token.length < 10) throw new RetryableError('Contentful returned no app access token.');
  http.registerSecret(token);
  return token;
}
