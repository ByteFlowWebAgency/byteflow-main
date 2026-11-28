// Display labels and option lists for the onboarding screens (mirrors lib/crm/labels.ts).

import type {
  OnboardingStatus,
  RunLogEvent,
  RunStatus,
  StepStatus,
  ServiceId,
  ToolMode,
  WorkflowItemKind,
  WorkflowItemStatus,
} from './types';

export const SERVICE_LABELS: Record<ServiceId, string> = {
  website: 'Custom Website',
  seo: 'SEO',
};

/** The three intake choices, each mapping to a set of service ids. */
export const SERVICE_CHOICES = [
  { id: 'website', label: 'Custom Website', services: ['website'] },
  { id: 'seo', label: 'SEO', services: ['seo'] },
  { id: 'both', label: 'Both', services: ['website', 'seo'] },
] as const satisfies readonly { id: string; label: string; services: readonly ServiceId[] }[];

export type ServiceChoiceId = (typeof SERVICE_CHOICES)[number]['id'];

/** The choice matching a saved services array, or null if none matches. */
export function choiceForServices(services: readonly ServiceId[]): ServiceChoiceId | null {
  const has = (s: ServiceId) => services.includes(s);
  if (has('website') && has('seo')) return 'both';
  if (has('website')) return 'website';
  if (has('seo')) return 'seo';
  return null;
}

export const MODE_LABELS: Record<ToolMode, string> = {
  automated: 'Automated',
  assisted: 'Assisted',
  manual: 'Manual',
};

export const MODE_DESCRIPTIONS: Record<ToolMode, string> = {
  automated: 'The app can set this up (stage 2)',
  assisted: 'The app does part of the setup and leaves a checklist',
  manual: 'Checklist item only',
};

export const ONBOARDING_STATUS_LABELS: Record<OnboardingStatus, string> = {
  draft: 'Draft',
  active: 'Active',
  complete: 'Complete',
};

export const ITEM_STATUS_LABELS: Record<WorkflowItemStatus, string> = {
  'not-started': 'Not started',
  'in-progress': 'In progress',
  done: 'Done',
};

export const ITEM_KIND_LABELS: Record<WorkflowItemKind, string> = {
  document: 'Document',
  task: 'Task',
  meeting: 'Meeting',
};

/** Setup run step states (stage 2), shown on the Setup panel. */
export const STEP_STATUS_LABELS: Record<StepStatus, string> = {
  pending: 'Not started',
  skipped: 'Skipped in review',
  succeeded: 'Done',
  retryable: 'Failed — can retry',
  failed: 'Failed',
  blocked: 'Blocked — needs a person',
  'done-by-hand': 'Done by hand',
  'by-hand-required': 'Do by hand',
};

export const RUN_STATUS_LABELS: Record<RunStatus, string> = {
  ready: 'Ready to start',
  active: 'In progress',
  complete: 'Complete',
  stopped: 'Stopped',
  superseded: 'Replaced by a newer approval',
};

export const RUN_EVENT_LABELS: Record<RunLogEvent, string> = {
  created: 'Run created',
  started: 'Setup started',
  attempt: 'Attempt',
  succeeded: 'Done',
  adopted: 'Adopted existing',
  retryable: 'Failed (retryable)',
  failed: 'Failed',
  blocked: 'Blocked',
  'by-hand': 'Done by hand',
  stopped: 'Stopped',
  superseded: 'Replaced',
  completed: 'Complete',
};
