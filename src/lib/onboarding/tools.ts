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
  /** What setting the tool up involves, in order (ONBOARD-07). The setup plan is built
   * from these — never from text in the UI. See lib/onboarding/plan.ts for how the
   * onboarding's mode decides which become plan steps and which become checklist items. */
  planActions: readonly PlanActionDef[];
}

export interface PlanActionDef {
  /** Stable within the tool; the step id is `<toolId>.<key>`. */
  key: string;
  /** Plain language, e.g. "Create a GitHub repo from the ByteFlow template". */
  action: string;
  /** What the action would touch, in plain language. */
  touches: string;
  /** Creates an account/paid resource or touches a client-facing system: flagged in the
   * plan and must be confirmed explicitly before approval. */
  sensitive: boolean;
  /** Only a person can do it (sign-ins, accepting invitations): always a checklist item,
   * whatever the tool's mode. */
  humanOnly?: boolean;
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
    planActions: [
      { key: 'create-repo', action: 'Create a GitHub repo for the client from the ByteFlow template', touches: "ByteFlow's GitHub organization: one new private repository", sensitive: false },
      { key: 'grant-access', action: 'Give the ByteFlow team access to the new repo', touches: "Repository permissions in ByteFlow's GitHub organization", sensitive: false },
    ],
  },
  {
    id: 'contentful',
    name: 'Contentful',
    mode: 'automated',
    note: 'Create the client space and environment, and import the ByteFlow content model.',
    services: ['website', 'seo'],
    planActions: [
      { key: 'create-space', action: 'Create a Contentful space for the client', touches: "ByteFlow's Contentful organization: one new space (may count against the plan's space limit)", sensitive: true },
      { key: 'import-model', action: 'Import the ByteFlow content model into the new space', touches: "The new space's content types", sensitive: false },
    ],
  },
  {
    id: 'figma',
    name: 'Figma',
    mode: 'assisted',
    note: 'Create the design file from the ByteFlow template; inviting the client is a checklist step.',
    services: ['website'],
    planActions: [
      { key: 'create-file', action: "Create the client's design file from the ByteFlow template", touches: "ByteFlow's Figma team: one new file", sensitive: false },
      { key: 'invite-client', action: 'Invite the client to the design file', touches: "The client's inbox (a Figma invitation they must accept)", sensitive: true, humanOnly: true },
    ],
  },
  {
    id: 'claude-code',
    name: 'Claude Code',
    mode: 'assisted',
    note: 'Add the repo briefing files (CLAUDE.md and specs); each developer signs in on their own machine.',
    services: ['website', 'seo'],
    planActions: [
      { key: 'briefing-files', action: 'Add the briefing files (CLAUDE.md and the specs) to the client repo', touches: 'The client repo: one commit', sensitive: false },
      { key: 'developer-sign-in', action: 'Each developer signs in to Claude Code on their own machine', touches: 'Developer machines', sensitive: false, humanOnly: true },
    ],
  },
  {
    id: 'vscode',
    name: 'VS Code',
    mode: 'manual',
    note: 'Checklist: workspace settings and recommended extensions on each developer machine.',
    services: ['website', 'seo'],
    planActions: [
      { key: 'workspace-setup', action: 'Set up workspace settings and recommended extensions on each developer machine', touches: 'Developer machines', sensitive: false },
    ],
  },
  {
    id: 'paper',
    name: 'Paper',
    mode: 'manual',
    note: 'Checklist: create the Paper file for the client and share it with the team.',
    services: ['website'],
    planActions: [
      { key: 'create-file', action: 'Create the Paper file for the client and share it with the team', touches: "ByteFlow's Paper workspace", sensitive: false },
    ],
  },
  {
    id: 'framer',
    name: 'Framer',
    mode: 'manual',
    note: 'Checklist: create the Framer project and invite collaborators.',
    services: ['website'],
    planActions: [
      { key: 'create-project', action: 'Create the Framer project and invite collaborators', touches: "ByteFlow's Framer workspace; collaborators' inboxes", sensitive: false },
    ],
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
