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
  /** Plain language, e.g. "Create the website repository in the client's GitHub organization". */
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
  // Everything except developer-machine tooling is set up FOR THE CLIENT, in the client's
  // own accounts (their GitHub, their Contentful, their Figma…) — nothing ByteFlow-owned.
  // Steps that create an account, grant access or contact the client's team are flagged.
  {
    id: 'github',
    name: 'GitHub',
    mode: 'automated',
    note: "The client's own GitHub organization and website repository; ByteFlow's developers get collaborator access.",
    services: ['website', 'seo'],
    planActions: [
      { key: 'client-org', action: 'The client creates (or confirms) their own GitHub organization and invites ByteFlow', touches: "The client's GitHub account", sensitive: true, humanOnly: true },
      { key: 'create-repo', action: "Create the website repository in the client's GitHub organization", touches: "The client's GitHub organization: one new private repository", sensitive: true },
      { key: 'grant-access', action: "Give ByteFlow's developers collaborator access to the client's repository", touches: "Permissions on the client's repository", sensitive: true },
    ],
  },
  {
    id: 'contentful',
    name: 'Contentful',
    mode: 'automated',
    note: "The client's own Contentful account and space, with the website content model and their team invited.",
    services: ['website', 'seo'],
    planActions: [
      { key: 'create-account', action: "Create the client's Contentful account and space", touches: "A new Contentful account and space owned by the client (in the client's name and billing)", sensitive: true },
      { key: 'import-model', action: "Set up the website content model in the client's Contentful space", touches: "The client's Contentful space: content types", sensitive: false },
      { key: 'invite-team', action: "Invite the client's team to their Contentful space", touches: "The client's team inboxes (Contentful invitations)", sensitive: true },
    ],
  },
  {
    id: 'figma',
    name: 'Figma',
    mode: 'assisted',
    note: "A design file in the client's own Figma team; the client sets up the team and shares access (checklist).",
    services: ['website'],
    planActions: [
      { key: 'client-team', action: 'The client creates (or confirms) their own Figma team and invites ByteFlow', touches: "The client's Figma account", sensitive: true, humanOnly: true },
      { key: 'create-file', action: "Create the website design file in the client's Figma team", touches: "The client's Figma team: one new file", sensitive: true },
      { key: 'share-file', action: "Share the design file with the client's reviewers", touches: "The client's team inboxes (Figma invitations)", sensitive: true, humanOnly: true },
    ],
  },
  {
    id: 'claude-code',
    name: 'Claude Code',
    mode: 'assisted',
    note: "Briefing files in the client's repository; each ByteFlow developer signs in on their own machine.",
    services: ['website', 'seo'],
    planActions: [
      { key: 'briefing-files', action: "Add the project briefing files (CLAUDE.md and the specs) to the client's repository", touches: "The client's repository: one commit", sensitive: false },
      { key: 'developer-sign-in', action: 'Each ByteFlow developer signs in to Claude Code on their own machine', touches: 'ByteFlow developer machines', sensitive: false, humanOnly: true },
    ],
  },
  {
    // Internal tooling — the one tool that is ByteFlow-side by design.
    id: 'vscode',
    name: 'VS Code',
    mode: 'manual',
    note: 'Checklist: workspace settings and recommended extensions on each ByteFlow developer machine.',
    services: ['website', 'seo'],
    planActions: [
      { key: 'workspace-setup', action: 'Set up workspace settings and recommended extensions on each ByteFlow developer machine', touches: 'ByteFlow developer machines', sensitive: false },
    ],
  },
  {
    id: 'paper',
    name: 'Paper',
    mode: 'manual',
    note: "Checklist: the client's own Paper workspace for the designs, shared with their team.",
    services: ['website'],
    planActions: [
      { key: 'create-workspace', action: "Create the client's Paper workspace for the website designs and share it with their team", touches: "A Paper workspace owned by the client; the client's team inboxes", sensitive: true },
    ],
  },
  {
    id: 'framer',
    name: 'Framer',
    mode: 'manual',
    note: "Checklist: the client's own Framer project, with their team invited.",
    services: ['website'],
    planActions: [
      { key: 'create-project', action: "Create the client's Framer project (in the client's Framer account) and invite their team", touches: "The client's Framer account; the client's team inboxes", sensitive: true },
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
