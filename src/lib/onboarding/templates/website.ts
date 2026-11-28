// Custom Website workflow template — PLACEHOLDER CONTENT (ONBOARD-05). The phase list and
// items below are deliberately thin and obviously labelled: Tyrone fills in the real SDLC
// later. Adding an item is a one-entry change: add an object to the array (unique `key`).
// Order matters — it is the display order within each phase.
//
// Document items name the Document Builder built-in they are created from (ONBOARD-06).
// Closest existing templates (RECON-ONBOARDING.md §Q4.5) — no new templates were written:
//   Discovery questionnaire  → Meeting Brief (discovery prep: what we know, what to ask)
//   Requirements document    → Scope Memo (deliverables in / out of scope)
//   Project plan             → Project Overview (goal, timeline, point of contact)
//   Meeting schedule/agenda  → Meeting Brief
//   Delivery timeline        → Thank You / Onboarding Packet (week-by-week + contacts)
// TODO(tyrone): swap in purpose-built templates once they exist.

import type { TemplateItem } from './types';

const MEETING_BRIEF = { templateId: 'tpl-meeting-brief', templateName: 'Meeting Brief', category: 'Scoping & Delivery' };

export const WEBSITE_PHASES = [
  'Requirement building',
  'Planning',
  'Meeting timeline',
  'Delivery timeline',
  // TODO(tyrone): fill in remaining SDLC phases (design, build, QA, launch, handover…)
] as const;

export const WEBSITE_TEMPLATE: readonly TemplateItem[] = [
  // ---- Requirement building ----
  {
    key: 'requirements.discovery',
    phase: 'Requirement building',
    title: 'Discovery questionnaire',
    kind: 'document',
    due: { from: 'start', days: 3 },
    placeholder: true,
    document: MEETING_BRIEF,
  },
  {
    key: 'requirements.document',
    phase: 'Requirement building',
    title: 'Requirements document',
    kind: 'document',
    due: { from: 'start', days: 7 },
    placeholder: true,
    document: { templateId: 'tpl-scope-memo', templateName: 'Scope Memo', category: 'Scoping & Delivery' },
  },

  // ---- Planning ----
  {
    key: 'planning.project-plan',
    phase: 'Planning',
    title: 'Project plan',
    kind: 'document',
    due: { from: 'start', days: 10 },
    placeholder: true,
    document: { templateId: 'tpl-project-overview', templateName: 'Project Overview', category: 'Scoping & Delivery' },
  },
  {
    key: 'planning.sitemap',
    phase: 'Planning',
    title: 'Sitemap and content inventory',
    kind: 'task',
    due: { from: 'start', days: 14 },
    placeholder: true,
  },

  // ---- Meeting timeline ----
  {
    key: 'meetings.kickoff',
    phase: 'Meeting timeline',
    title: 'Kickoff meeting',
    kind: 'meeting',
    due: { from: 'start', days: 2 },
    placeholder: true,
  },
  {
    key: 'meetings.agenda',
    phase: 'Meeting timeline',
    title: 'Meeting schedule and agenda',
    kind: 'document',
    due: { from: 'start', days: 2 },
    placeholder: true,
    document: MEETING_BRIEF,
  },
  {
    key: 'meetings.check-in-1',
    phase: 'Meeting timeline',
    title: 'Progress check-in',
    kind: 'meeting',
    due: { from: 'cadence', meetings: 1 },
    placeholder: true,
  },

  // ---- Delivery timeline ----
  {
    key: 'delivery.schedule',
    phase: 'Delivery timeline',
    title: 'Delivery timeline',
    kind: 'document',
    due: { from: 'start', days: 10 },
    placeholder: true,
    document: {
      templateId: 'tpl-onboarding',
      templateName: 'Thank You / Onboarding Packet',
      category: 'Client-Facing Extras',
    },
  },
  {
    key: 'delivery.pre-launch-review',
    phase: 'Delivery timeline',
    title: 'Pre-launch review',
    kind: 'meeting',
    due: { from: 'delivery', days: -7 },
    placeholder: true,
  },
  {
    key: 'delivery.launch',
    phase: 'Delivery timeline',
    title: 'Site goes live',
    kind: 'task',
    due: { from: 'delivery', days: 0 },
    placeholder: true,
  },
  // TODO(tyrone): fill in remaining SDLC phases and their items
];
