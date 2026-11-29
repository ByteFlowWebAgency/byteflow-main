// Stage 2 readiness (ONBOARD-14 task 4): which automatic-setup settings are present on THIS
// server — as yes/no and counts only. It NEVER returns a value, a fragment of one, or which
// part of a key is wrong. Self-gated (middleware covers /internal/* only).

import { NextResponse } from 'next/server';
import { getCurrentInternalUser } from '@/lib/internal-tools/auth/server';
import {
  allowedCollaborators,
  clientAccountsAllowed,
  isProvisioner,
  provisioningEnabled,
} from '@/lib/onboarding/provision/config';
import { contentfulAppId } from '@/lib/onboarding/provision/contentful/auth';
import { githubAppId, githubAppSlug } from '@/lib/onboarding/provision/github/auth';
import { keyUsable } from '@/lib/onboarding/provision/keys';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const count = (name: string) => (process.env[name] ?? '').split(',').map((v) => v.trim()).filter(Boolean).length;

export interface Readiness {
  automaticSetupOn: boolean;
  allowListSet: boolean;
  youAreOnAllowList: boolean;
  clientAccountsAllowed: boolean;
  sandboxAccounts: number;
  github: { appId: boolean; slug: boolean; keyUsable: boolean; developerAccounts: number };
  contentful: { appDefinitionId: boolean; keyUsable: boolean };
}

export async function GET() {
  const user = await getCurrentInternalUser();
  if (!user) return NextResponse.json({ error: { code: 'UNAUTHENTICATED', message: 'Sign in to the internal tools first.' } }, { status: 401 });
  const data: Readiness = {
    automaticSetupOn: provisioningEnabled(),
    allowListSet: count('ONBOARDING_PROVISIONERS') > 0,
    youAreOnAllowList: isProvisioner(user.email),
    clientAccountsAllowed: clientAccountsAllowed(),
    sandboxAccounts: count('ONBOARDING_SANDBOX_ACCOUNTS'),
    github: {
      appId: githubAppId() !== null,
      slug: githubAppSlug() !== null,
      keyUsable: keyUsable('ONBOARDING_GITHUB_APP_PRIVATE_KEY'),
      developerAccounts: allowedCollaborators().length,
    },
    contentful: {
      appDefinitionId: contentfulAppId() !== null,
      keyUsable: keyUsable('ONBOARDING_CONTENTFUL_APP_PRIVATE_KEY'),
    },
  };
  return NextResponse.json({ data }, { headers: { 'cache-control': 'no-store' } });
}
