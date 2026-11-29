// Executor key → provisioner. Real provisioners are added by phases 12 (GitHub) and 13
// (Contentful); until then a step has no provisioner and can only be done by hand (S2.15).
// Fakes are consulted only outside a production build, and only when configured.

import type { ExecutorKey } from '../types';
import { isProductionBuild } from './config';
import { fakeBehaviour, fakeProvisioner } from './fakes';
import { contentfulConfigured } from './contentful/auth';
import { contentModel } from './contentful/provisioner';
import { githubConfigured } from './github/auth';
import { commitBriefing, createRepo, grantAccess } from './github/provisioners';
import type { Provisioner } from './types';

if (typeof window !== 'undefined') {
  throw new Error('provision/registry.ts must never be imported from client code');
}

/** Real provisioners, added here by later phases. `configured` says whether its env (app
 * id, key…) is present — never which value is missing. */
const REAL: Partial<Record<ExecutorKey, { provisioner: Provisioner; configured: () => boolean }>> = {
  // ONBOARD-12: the ByteFlow Setup GitHub App.
  'github.create-repo': { provisioner: createRepo, configured: githubConfigured },
  'github.grant-access': { provisioner: grantAccess, configured: githubConfigured },
  'github.commit-briefing': { provisioner: commitBriefing, configured: githubConfigured },
  // ONBOARD-13: the ByteFlow Setup Contentful app (App Framework).
  'contentful.content-model': { provisioner: contentModel, configured: contentfulConfigured },
};

export function getProvisioner(executor: ExecutorKey, onboardingId: string): Provisioner | null {
  if (!isProductionBuild() && process.env.ONBOARDING_FAKE_CONFIG) {
    const behaviour = fakeBehaviour(onboardingId, executor);
    if (behaviour) return fakeProvisioner(behaviour);
  }
  const real = REAL[executor];
  return real && real.configured() ? real.provisioner : null;
}
