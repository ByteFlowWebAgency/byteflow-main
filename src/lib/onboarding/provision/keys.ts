// App private keys from env (RECON-STAGE2 R5). Server only. Each key is the downloaded
// .pem file as ONE line of base64 (docker compose .env can't carry multi-line values
// reliably). Validated before use: base64 alphabet, a PEM header, parseable by node:crypto,
// RSA ≥ 2048 bits. Errors name the variable, never the value. A missing key = "not
// configured" (null), never a crash.

import { createPrivateKey, type KeyObject } from 'node:crypto';

if (typeof window !== 'undefined') {
  throw new Error('provision/keys.ts must never be imported from client code');
}

export class KeyConfigError extends Error {}

const cache = new Map<string, { raw: string; key: KeyObject }>();

export function resolvePrivateKey(name: string): KeyObject | null {
  const raw = process.env[name]?.trim();
  if (!raw) return null;
  const hit = cache.get(name);
  if (hit && hit.raw === raw) return hit.key;
  const b64 = raw.replace(/\s+/g, '');
  // Buffer.from(…, 'base64') silently drops bad characters, so check the alphabet first.
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64) || b64.length % 4 !== 0) throw new KeyConfigError(`${name} is not valid base64`);
  const pem = Buffer.from(b64, 'base64').toString('utf8');
  if (!/^-----BEGIN (RSA )?PRIVATE KEY-----\r?\n[\s\S]+\r?\n-----END (RSA )?PRIVATE KEY-----\s*$/.test(pem)) {
    throw new KeyConfigError(`${name} does not decode to a PEM private key`);
  }
  let key: KeyObject;
  try {
    key = createPrivateKey({ key: pem, format: 'pem' });
  } catch {
    throw new KeyConfigError(`${name} is not a parseable private key`); // never echo the cause
  }
  if (key.type !== 'private' || key.asymmetricKeyType !== 'rsa' || (key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048) {
    throw new KeyConfigError(`${name} must be an RSA private key of at least 2048 bits`);
  }
  cache.set(name, { raw, key });
  return key;
}

/** Present and valid? (Readiness checks; never says why or shows anything.) */
export function keyUsable(name: string): boolean {
  try {
    return resolvePrivateKey(name) !== null;
  } catch {
    return false;
  }
}
