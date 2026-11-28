// SEO workflow template — PLACEHOLDER. The SEO flow is not defined yet (three-tier SEO
// plans exist but their contents are not final), so this is one placeholder phase.

import type { TemplateItem } from './types';

export const SEO_PHASES = [
  'SEO setup',
  // TODO(tyrone): define the SEO flow (per-tier phases once the three plans are final)
] as const;

export const SEO_TEMPLATE: readonly TemplateItem[] = [
  {
    key: 'setup.baseline-audit',
    phase: 'SEO setup',
    title: 'Baseline SEO audit',
    kind: 'task',
    due: { from: 'start', days: 7 },
    placeholder: true,
  },
  {
    key: 'setup.keyword-research',
    phase: 'SEO setup',
    title: 'Keyword and competitor research',
    kind: 'task',
    due: { from: 'start', days: 14 },
    placeholder: true,
  },
  // TODO(tyrone): replace with the real SEO flow
];
