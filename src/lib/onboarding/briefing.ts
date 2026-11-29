// The project briefing files for the client's repository (ONBOARD-12, S2.11): CLAUDE.md and
// docs/PROJECT.md, rendered ONLY from the onboarding record and the CRM client's name.
// Anything the record doesn't hold is a visible [placeholder], never invented. Pure and
// browser-safe: the GitHub provisioner commits exactly these files, and the Setup panel
// offers the same files as downloads for the by-hand path.

import { addDays } from './dates';
import { SERVICE_LABELS } from './labels';
import { getTool } from './tools';
import type { Onboarding } from './types';

export interface BriefingFile {
  path: string;
  content: string;
}

/** Marker in the commit message, so check() can find the commit it made. */
export function briefingMarker(onboardingId: string): string {
  return `[byteflow-setup:briefing:${onboardingId}]`;
}

export function renderBriefing(
  onboarding: Pick<Onboarding, 'id' | 'services' | 'tools' | 'startDate' | 'deliveryWeeks'>,
  rawClientName: string,
): BriefingFile[] {
  // One line, and safe inside a Markdown table cell: escape backslashes first, then pipes.
  const clientName =
    rawClientName.replace(/\s+/g, ' ').trim().replace(/\\/g, '\\\\').replace(/\|/g, '\\|') || '[client name]';
  const services = onboarding.services.map((s) => SERVICE_LABELS[s] ?? s).join(', ') || '[services]';
  const tools = onboarding.tools.map((t) => getTool(t.toolId)?.name ?? t.toolId).join(', ') || '[tools]';
  const start = onboarding.startDate ?? '[start date]';
  const launch =
    onboarding.startDate && onboarding.services.includes('website')
      ? addDays(onboarding.startDate, onboarding.deliveryWeeks * 7)
      : '[target launch]';

  const claude = `# ${clientName} — website project

Guidance for Claude Code in this repository. Written by ByteFlow Setup from the onboarding
record; edit freely. Items in [brackets] are placeholders to fill in.

## The project

- Client: ${clientName}
- Services: ${services}
- Tools: ${tools}
- Start date: ${start}
- Target launch: ${launch}

See docs/PROJECT.md for the project brief.

## Working agreements

- Coding conventions: [conventions]
- Branching and review: [branching and review process]
- How to run the site locally: [local setup steps]
- Where secrets live: [secret storage — never commit them]
`;

  const project = `# ${clientName} — project brief

Written by ByteFlow Setup from the onboarding record. Items in [brackets] are placeholders.

| | |
| --- | --- |
| Client | ${clientName} |
| Services | ${services} |
| Tools | ${tools} |
| Start date | ${start} |
| Target launch | ${launch} |
| Check-in cadence | [check-in cadence] |

## Goals

[What the client wants the site to achieve]

## Audience

[Who the site is for]

## Scope

[Pages and features in scope]

## Contacts

[Client contacts and roles]
`;
  return [
    { path: 'CLAUDE.md', content: claude },
    { path: 'docs/PROJECT.md', content: project },
  ];
}
