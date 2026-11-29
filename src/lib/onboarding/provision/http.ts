// THE outbound boundary for stage 2 (ONBOARD-08 safety rule 2; RECON-STAGE2 Q7). Every
// third-party call from onboarding code goes through createOutbound() — it is the only
// `fetch` in src/lib/onboarding. It enforces:
//   - exact host allow-list, HTTPS only, no redirects (a 3xx can't carry a token elsewhere);
//   - a method + path allow-list (ALLOW_RULES). The Method type has no DELETE, and a runtime
//     check refuses it before the network: this app never deletes anything (S2.5);
//   - a per-request timeout, combined with the step deadline;
//   - error classification: network/abort, 429, 5xx and rate-limited 403 are retryable with
//     a notBefore from Retry-After or the vendor's reset header; any other 4xx is permanent;
//   - redaction: errors carry method, path template, status and a redacted vendor message —
//     never headers, bodies or tokens.
// ALLOW_RULES lists every endpoint the provisioners use (GitHub: phase 12; Contentful:
// phase 13); anything else is refused before the network.

import { isProductionBuild, REQUEST_TIMEOUT_MS } from './config';
import { PermanentError, RetryableError } from './types';

if (typeof window !== 'undefined') {
  throw new Error('provision/http.ts must never be imported from client code');
}

export type Host = 'api.github.com' | 'api.contentful.com';
/** Deliberately no DELETE. */
export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH';

export interface AllowRule {
  host: Host;
  method: Method;
  /** Anchored; matched against the path without its query string. */
  pattern: RegExp;
  /** For error messages, e.g. "POST /orgs/{org}/repos". */
  template: string;
}

const SEG = '[A-Za-z0-9._-]+';
const NUM = '[0-9]+';
const gh = (method: Method, template: string, pattern: string): AllowRule => ({
  host: 'api.github.com',
  method,
  template: `${method} ${template}`,
  pattern: new RegExp(`^${pattern}$`),
});

const cf = (method: Method, template: string, pattern: string): AllowRule => ({
  host: 'api.contentful.com',
  method,
  template: `${method} ${template}`,
  pattern: new RegExp(`^${pattern}$`),
});

/** The complete list of endpoints stage 2 may call (GitHub: ONBOARD-12; Contentful:
 * ONBOARD-13). Nothing else is reachable — and there is no DELETE. */
export const ALLOW_RULES: AllowRule[] = [
  // App auth and installation lookups (app JWT).
  gh('GET', '/orgs/{org}/installation', `/orgs/${SEG}/installation`),
  gh('GET', '/app/installations/{id}', `/app/installations/${NUM}`),
  gh('POST', '/app/installations/{id}/access_tokens', `/app/installations/${NUM}/access_tokens`),
  // Repository (installation token).
  gh('POST', '/orgs/{org}/repos', `/orgs/${SEG}/repos`),
  gh('GET', '/repositories/{id}', `/repositories/${NUM}`),
  gh('GET', '/repos/{owner}/{repo}', `/repos/${SEG}/${SEG}`),
  // Collaborators.
  gh('GET', '/repos/{owner}/{repo}/collaborators', `/repos/${SEG}/${SEG}/collaborators`),
  gh('GET', '/repos/{owner}/{repo}/invitations', `/repos/${SEG}/${SEG}/invitations`),
  gh('GET', '/repos/{owner}/{repo}/collaborators/{username}', `/repos/${SEG}/${SEG}/collaborators/${SEG}`),
  gh('PUT', '/repos/{owner}/{repo}/collaborators/{username}', `/repos/${SEG}/${SEG}/collaborators/${SEG}`),
  // Briefing commit through the Git Data API.
  gh('GET', '/repos/{owner}/{repo}/commits', `/repos/${SEG}/${SEG}/commits`),
  gh('GET', '/repos/{owner}/{repo}/contents/{path}', `/repos/${SEG}/${SEG}/contents/${SEG}(?:/${SEG})*`),
  gh('GET', '/repos/{owner}/{repo}/git/ref/heads/{branch}', `/repos/${SEG}/${SEG}/git/ref/heads/${SEG}`),
  gh('GET', '/repos/{owner}/{repo}/git/commits/{sha}', `/repos/${SEG}/${SEG}/git/commits/[0-9a-f]{40}`),
  gh('POST', '/repos/{owner}/{repo}/git/trees', `/repos/${SEG}/${SEG}/git/trees`),
  gh('POST', '/repos/{owner}/{repo}/git/commits', `/repos/${SEG}/${SEG}/git/commits`),
  gh('PATCH', '/repos/{owner}/{repo}/git/refs/heads/{branch}', `/repos/${SEG}/${SEG}/git/refs/heads/${SEG}`),
  // Contentful (ONBOARD-13): app token, environment read, content types only. No entries,
  // assets, users, spaces or API keys.
  cf('POST', '/spaces/{s}/environments/{e}/app_installations/{app}/access_tokens', `/spaces/${SEG}/environments/${SEG}/app_installations/${SEG}/access_tokens`),
  cf('GET', '/spaces/{s}', `/spaces/${SEG}`),
  cf('GET', '/spaces/{s}/environments/{e}', `/spaces/${SEG}/environments/${SEG}`),
  cf('GET', '/spaces/{s}/environments/{e}/content_types/{id}', `/spaces/${SEG}/environments/${SEG}/content_types/${SEG}`),
  cf('PUT', '/spaces/{s}/environments/{e}/content_types/{id}', `/spaces/${SEG}/environments/${SEG}/content_types/${SEG}`),
  cf('PUT', '/spaces/{s}/environments/{e}/content_types/{id}/published', `/spaces/${SEG}/environments/${SEG}/content_types/${SEG}/published`),
];

/**
 * Tests only: send requests to a LOCAL mock instead (`<origin>/<host><path>`). Ignored in
 * production builds, and only a loopback http origin is accepted.
 */
function mockOrigin(): string | null {
  if (isProductionBuild()) return null;
  const origin = process.env.ONBOARDING_MOCK_API_ORIGIN?.trim();
  return origin && /^http:\/\/(127\.0\.0\.1|localhost):\d{2,5}$/.test(origin) ? origin : null;
}

export interface OutboundRequest {
  host: Host;
  method: Method;
  /** Starts with "/"; may carry a query string. Segments must already be URI-encoded. */
  path: string;
  headers?: Record<string, string>;
  body?: unknown;
  /** 4xx statuses the provisioner handles itself (e.g. 404 = absent, 422 = name taken).
   * Any other 4xx throws PermanentError — a provisioner can't mistake it for success. */
  accept?: readonly number[];
}

export interface OutboundResponse {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

export interface Outbound {
  request(req: OutboundRequest): Promise<OutboundResponse>;
  /** Register a minted token so redact() strips its exact value everywhere. */
  registerSecret(value: string): void;
  /** redact() with every secret registered on this client (use for step errors and logs). */
  redact(text: string): string;
  /** Requests attempted (including refused and blocked ones) — for tests and audits. */
  attempts(): number;
}

export class OutboundRefusedError extends PermanentError {}
export class NetworkBlockedError extends RetryableError {}

const SECRET_PATTERNS: RegExp[] = [
  /\bBearer\s+[^\s"']+/gi,
  /\btoken[=:\s]+[A-Za-z0-9._-]{16,}/gi,
  /eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g,
  /gh[pousr]_[A-Za-z0-9]+/g,
  /github_pat_[A-Za-z0-9_]+/g,
  /CFPAT-[A-Za-z0-9_-]+/g,
  /-----BEGIN [^-]+-----[\s\S]*?-----END [^-]+-----/g,
];

/** Strip anything credential-shaped, plus the exact values given. */
export function redact(text: string, secrets: Iterable<string> = []): string {
  let out = text;
  for (const s of secrets) if (s && s.length >= 6) out = out.split(s).join('[redacted]');
  for (const re of SECRET_PATTERNS) out = out.replace(re, '[redacted]');
  return out.slice(0, 500);
}

const SEGMENT_RE = /^[A-Za-z0-9._~%:@!$&'()*+,;=-]+$/;

/** Why a path is unsafe, or null. */
function pathProblem(path: string): string | null {
  if (!path.startsWith('/') || path.startsWith('//')) return 'path must start with a single "/"';
  const [bare] = path.split('?');
  const segments = bare.split('/').slice(1);
  if (segments.some((s) => s === '' && bare !== '/')) return 'empty path segment';
  if (segments.some((s) => s === '.' || s === '..')) return 'dot segment';
  if (segments.some((s) => s !== '' && !SEGMENT_RE.test(s))) return 'unencoded path segment';
  if (/%2e|%2f|%5c/i.test(bare)) return 'encoded dot or slash';
  return null;
}

/** Retry-After only (seconds or an HTTP-date) → ISO. */
function retryAfterFrom(headers: Record<string, string>, now: number): string | undefined {
  const retryAfter = headers['retry-after'];
  if (!retryAfter) return undefined;
  const secs = Number(retryAfter);
  if (Number.isFinite(secs)) return new Date(now + Math.max(1, secs) * 1000).toISOString();
  const date = Date.parse(retryAfter);
  return Number.isNaN(date) ? undefined : new Date(Math.max(date, now + 1000)).toISOString();
}

/** For RATE LIMITS only: Retry-After, else the vendor's reset header. (GitHub sends
 * x-ratelimit-reset on every response, so it must never drive an ordinary 5xx.) */
function notBeforeFrom(headers: Record<string, string>, now: number): string | undefined {
  const retryAfter = headers['retry-after'];
  if (retryAfter) {
    const secs = Number(retryAfter);
    if (Number.isFinite(secs)) return new Date(now + Math.max(1, secs) * 1000).toISOString();
    const date = Date.parse(retryAfter);
    if (!Number.isNaN(date)) return new Date(Math.max(date, now + 1000)).toISOString();
  }
  const ghReset = Number(headers['x-ratelimit-reset']); // epoch seconds
  if (Number.isFinite(ghReset) && ghReset > 0) return new Date(Math.max(ghReset * 1000, now + 1000)).toISOString();
  const cfReset = Number(headers['x-contentful-ratelimit-reset']); // seconds from now
  if (Number.isFinite(cfReset) && cfReset >= 0) return new Date(now + Math.max(1, cfReset) * 1000).toISOString();
  return undefined;
}

function vendorMessage(body: unknown): string {
  if (body && typeof body === 'object') {
    const b = body as Record<string, unknown>;
    const msg = b.message ?? (b.sys as Record<string, unknown> | undefined)?.id ?? b.error;
    if (typeof msg === 'string') return msg;
  }
  return '';
}

export interface OutboundOptions {
  fetch?: typeof fetch;
  rules?: readonly AllowRule[];
  /** Refuse every request before the network (tests; honored outside production builds). */
  blocked?: boolean;
  /** Step deadline (epoch ms). */
  deadline?: number;
  now?: () => number;
}

export function createOutbound(options: OutboundOptions = {}): Outbound {
  const doFetch = options.fetch ?? globalThis.fetch;
  const rules = options.rules ?? ALLOW_RULES;
  const now = options.now ?? Date.now;
  const blocked =
    !isProductionBuild() && (options.blocked === true || process.env.ONBOARDING_OUTBOUND_BLOCKED === 'true');
  const secrets = new Set<string>();
  let attempts = 0;

  return {
    registerSecret(value: string) {
      if (value) secrets.add(value);
    },
    redact: (text: string) => redact(text, secrets),
    attempts: () => attempts,
    async request(req: OutboundRequest): Promise<OutboundResponse> {
      attempts += 1;
      if ((req.method as string) === 'DELETE') throw new OutboundRefusedError('DELETE is never allowed.');
      const problem = pathProblem(req.path);
      if (problem) throw new OutboundRefusedError(`Refused ${req.method} request: ${problem}.`);
      const bare = req.path.split('?')[0];
      const rule = rules.find((r) => r.host === req.host && r.method === req.method && r.pattern.test(bare));
      if (!rule) throw new OutboundRefusedError(`Refused ${req.method} ${req.host}: not on the allow-list.`);
      if (blocked) throw new NetworkBlockedError(`Network blocked for tests: ${rule.template}.`);

      // One timer: whichever comes first, the per-request timeout or the step deadline. Past
      // the deadline, don't send at all (a write must not race a timeout).
      const left = options.deadline ? options.deadline - now() : REQUEST_TIMEOUT_MS;
      if (left <= 250) throw new RetryableError(`${rule.template}: the step ran out of time before this request.`);
      const timeoutMs = Math.min(REQUEST_TIMEOUT_MS, left);
      let res: Response;
      try {
        const mock = mockOrigin();
        res = await doFetch(mock ? `${mock}/${req.host}${req.path}` : `https://${req.host}${req.path}`, {
          method: req.method,
          headers: req.headers,
          body: req.body === undefined ? undefined : JSON.stringify(req.body),
          // Never follow a redirect (a token must not travel elsewhere); a 3xx is reported.
          redirect: 'manual',
          signal: AbortSignal.timeout(timeoutMs),
          cache: 'no-store',
        });
      } catch (e) {
        const reason = e instanceof Error && e.name === 'TimeoutError' ? 'timed out' : 'network error';
        throw new RetryableError(`${rule.template}: ${reason}.`);
      }
      const headers: Record<string, string> = {};
      res.headers.forEach((v, k) => {
        headers[k.toLowerCase()] = v;
      });
      let body: unknown = null;
      let text: string;
      try {
        text = await res.text();
      } catch {
        // The vendor may have acted; check() on the retry decides what exists.
        throw new RetryableError(`${rule.template} → HTTP ${res.status}: the response was cut off.`);
      }
      if (text) {
        try {
          body = JSON.parse(text);
        } catch {
          body = null;
        }
      }
      if (res.status >= 300 && res.status < 400) {
        // Renamed or transferred resources answer 301: never followed, never retried forever.
        if (req.accept?.includes(res.status)) return { status: res.status, headers, body };
        throw new PermanentError(`${rule.template} → HTTP ${res.status}: the resource moved (renamed or transferred).`);
      }
      if (res.status < 400) return { status: res.status, headers, body };

      const message = redact(vendorMessage(body), secrets);
      const label = `${rule.template} → HTTP ${res.status}${message ? `: ${message}` : ''}`;
      const rateLimited =
        res.status === 429 ||
        (res.status === 403 &&
          (headers['retry-after'] !== undefined ||
            headers['x-ratelimit-remaining'] === '0' ||
            /secondary rate limit|abuse detection|rate limit/i.test(vendorMessage(body))));
      if (rateLimited) {
        // Never loop on rate limits: at least 60 s when the vendor gives no time.
        throw new RetryableError(label, notBeforeFrom(headers, now()) ?? new Date(now() + 60_000).toISOString());
      }
      if (res.status >= 500) throw new RetryableError(label, retryAfterFrom(headers, now()));
      // 4xx the provisioner declared it handles (404 absent, 422 name taken…) come back;
      // anything else is a permanent failure.
      if (req.accept?.includes(res.status)) return { status: res.status, headers, body };
      throw new PermanentError(label);
    },
  };
}
