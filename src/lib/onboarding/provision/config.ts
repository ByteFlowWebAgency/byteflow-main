// Stage 2 runtime configuration (ONBOARD-08 S2.6, S2.13, S2.14; RECON-STAGE2 R6). Server
// only. Every value is read lazily from env at request time and FAILS CLOSED: a missing or
// malformed variable means "not allowed", never "allowed". Nothing here returns or logs a
// value — callers get booleans.

if (typeof window !== 'undefined') {
  throw new Error('provision/config.ts must never be imported from client code');
}

function list(name: string): string[] {
  return (process.env[name] ?? '')
    .split(',')
    .map((v) => v.trim().toLowerCase())
    .filter(Boolean);
}

/** Kill switch: automatic setup runs only when this is exactly "true". Off by default. */
export function provisioningEnabled(): boolean {
  return process.env.ONBOARDING_PROVISIONING_ENABLED === 'true';
}

/** Who may run setup steps automatically. Unset = nobody. */
export function isProvisioner(email: string | null | undefined): boolean {
  return Boolean(email) && list('ONBOARDING_PROVISIONERS').includes(email!.toLowerCase());
}

/** Real client accounts may be touched only where this is exactly "true" (the live droplet). */
export function clientAccountsAllowed(): boolean {
  return process.env.ONBOARDING_ALLOW_CLIENT_ACCOUNTS === 'true';
}

/** S2.13: without the flag above, only listed sandbox accounts may be touched. */
export function accountAllowed(identifier: string): boolean {
  return clientAccountsAllowed() || list('ONBOARDING_SANDBOX_ACCOUNTS').includes(identifier.toLowerCase());
}

/** GitHub usernames ByteFlow may invite (S2.10). Tyrone picks among these at Start setup;
 * nothing outside this list can be frozen into a run. */
export function allowedCollaborators(): string[] {
  // Original letter case for display; compare case-insensitively.
  return (process.env.ONBOARDING_GITHUB_COLLABORATORS ?? '')
    .split(',')
    .map((v) => v.trim())
    .filter((v) => /^[A-Za-z0-9][A-Za-z0-9-]{0,38}$/.test(v));
}

/** `next build` / `next start`. Test-only switches (fakes, short lock TTL, blocked mode)
 * are ignored when this is true. */
export function isProductionBuild(): boolean {
  return process.env.NODE_ENV === 'production';
}

/** Per outbound request (http.ts). */
export const REQUEST_TIMEOUT_MS = 10_000;
/** Per step: must stay below the lock TTL. */
export const STEP_DEADLINE_MS = 60_000;
const DEFAULT_LOCK_TTL_MS = 120_000;

/** Lock TTL. Outside a production build, tests may shorten it (ONBOARDING_LOCK_TTL_MS). */
export function lockTtlMs(): number {
  if (!isProductionBuild()) {
    const override = Number(process.env.ONBOARDING_LOCK_TTL_MS);
    if (Number.isFinite(override) && override >= 1000) return override;
  }
  return DEFAULT_LOCK_TTL_MS;
}
