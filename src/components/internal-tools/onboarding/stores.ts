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

/** This onboarding's setup plan as the server holds it (one per onboarding), or null. */
export async function loadPlan(onboardingId: string): Promise<SetupPlan | null> {
  const [plan] = await setupPlanStore.listBy('onboardingId', onboardingId);
  return plan ?? null;
}

/**
 * Save a plan through the guarded generic route and return it AS STORED — the server
 * stamps new audit-log entries (who/when) and only accepts logs that extend the stored one,
 * so the next edit must start from the stored copy, never the local one.
 */
export async function savePlan(plan: SetupPlan): Promise<SetupPlan> {
  await setupPlanStore.save(plan);
  return (await loadPlan(plan.onboardingId)) ?? plan;
}
