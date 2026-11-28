// Static tool registry for client onboarding (ONBOARD-03). One entry per tool; everything
// else — the ToolId type, the intake screen's tool list and its service filter — derives
// from this array, so ADDING A TOOL IS A ONE-ENTRY CHANGE here and nowhere else.
//
// Modes are the initial guesses from ONBOARD-01-CONTEXT.md, to be confirmed against real
// API coverage before stage 2: automated = the app can set it up; assisted = the app does
// part and leaves a checklist; manual = checklist only. Stage 1 never calls any of these
// systems — the registry is data, not integration code.

import type { ServiceId, ToolMode } from './types';

export interface ToolDefinition {
  id: string;
  name: string;
  mode: ToolMode;
  /** One line: what "set up" means for this tool. */
  note: string;
  /** The services this tool makes sense for. The intake screen offers a tool when it
   * supports at least one selected service (toolsForServices below — the one place the
   * rule lives). */
  services: readonly ServiceId[];
}

// TODO(tyrone): confirm which tools make sense for an SEO-only client. Current guess: SEO
// work happens in the site's codebase and CMS, so design tools are website-only.
export const TOOL_REGISTRY = [
  {
    id: 'github',
    name: 'GitHub',
    mode: 'automated',
    note: 'Create the client repository from the ByteFlow template and grant team access.',
    services: ['website', 'seo'],
  },
  {
    id: 'contentful',
    name: 'Contentful',
    mode: 'automated',
    note: 'Create the client space and environment, and import the ByteFlow content model.',
    services: ['website', 'seo'],
  },
  {
    id: 'figma',
    name: 'Figma',
    mode: 'assisted',
    note: 'Create the design file from the ByteFlow template; inviting the client is a checklist step.',
    services: ['website'],
  },
  {
    id: 'claude-code',
    name: 'Claude Code',
    mode: 'assisted',
    note: 'Add the repo briefing files (CLAUDE.md and specs); each developer signs in on their own machine.',
    services: ['website', 'seo'],
  },
  {
    id: 'vscode',
    name: 'VS Code',
    mode: 'manual',
    note: 'Checklist: workspace settings and recommended extensions on each developer machine.',
    services: ['website', 'seo'],
  },
  {
    id: 'paper',
    name: 'Paper',
    mode: 'manual',
    note: 'Checklist: create the Paper file for the client and share it with the team.',
    services: ['website'],
  },
  {
    id: 'framer',
    name: 'Framer',
    mode: 'manual',
    note: 'Checklist: create the Framer project and invite collaborators.',
    services: ['website'],
  },
] as const satisfies readonly ToolDefinition[];

/** A registry entry with its id narrowed to ToolId (helpers return these, so callers never
 * need to cast `tool.id`). */
export type RegisteredTool = (typeof TOOL_REGISTRY)[number];
export type ToolId = RegisteredTool['id'];

const BY_ID: ReadonlyMap<string, RegisteredTool> = new Map(
  TOOL_REGISTRY.map((tool) => [tool.id, tool]),
);

/** The registry entry for an id, or undefined for an id no longer in the registry (an
 * older onboarding may still name a removed tool — callers must handle that). */
export function getTool(id: string): RegisteredTool | undefined {
  return BY_ID.get(id);
}

export function isToolId(id: string): id is ToolId {
  return BY_ID.has(id);
}

/** THE filtering rule: tools offered for a set of selected services, in registry order. */
export function toolsForServices(services: readonly ServiceId[]): RegisteredTool[] {
  return TOOL_REGISTRY.filter((tool) =>
    (tool.services as readonly ServiceId[]).some((service) => services.includes(service)),
  );
}
