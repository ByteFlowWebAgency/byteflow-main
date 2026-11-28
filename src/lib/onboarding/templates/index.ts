// The template registry: one ordered template per service. Adding a SERVICE means adding
// its id to SERVICE_IDS (types.ts), a template file, and one line in each map below.

import type { ServiceId } from '../types';
import { SEO_PHASES, SEO_TEMPLATE } from './seo';
import type { TemplateItem } from './types';
import { WEBSITE_PHASES, WEBSITE_TEMPLATE } from './website';

export type { DueRule, TemplateItem } from './types';

export const TEMPLATES: Record<ServiceId, readonly TemplateItem[]> = {
  website: WEBSITE_TEMPLATE,
  seo: SEO_TEMPLATE,
};

/** Phase display order per service. A phase used by an item but missing here sorts last. */
export const PHASE_ORDER: Record<ServiceId, readonly string[]> = {
  website: WEBSITE_PHASES,
  seo: SEO_PHASES,
};

/** The stored templateKey for a template entry. */
export function templateKeyFor(service: ServiceId, key: string): string {
  return `${service}.${key}`;
}
