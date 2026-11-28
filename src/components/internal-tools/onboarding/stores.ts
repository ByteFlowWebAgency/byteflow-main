// Entity stores for the onboarding screens. Deliberately NOT mounted in the internal-tools
// layout (CrmProvider is): every protected page would otherwise fetch onboarding data.
// All access goes through the shared session-gated /api/crm/<entity> routes.

import { createStore } from '@/lib/internal-tools/storage/client';
import type { Onboarding, SetupPlan, WorkflowItem } from '@/lib/onboarding/types';

export const onboardingStore = createStore<Onboarding>('onboardings');
export const workflowItemStore = createStore<WorkflowItem>('workflow_items');
export const setupPlanStore = createStore<SetupPlan>('setup_plans');

export function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}
