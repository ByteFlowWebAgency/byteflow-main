// Static tool registry for client onboarding (ONBOARD-03, rewritten for stage 2 in
// ONBOARD-10). One entry per tool; everything else — the ToolId type, the intake screen's
// tool list and its service filter — derives from this array, so ADDING A TOOL IS A
// ONE-ENTRY CHANGE here and nowhere else.
//
// Modes follow the stage 2 API research (ONBOARD-08 §Tool coverage, re-checked in
// RECON-STAGE2.md): automated = the app sets it up; assisted = the app does part and leaves
// a checklist; manual = checklist only. Which actions become plan steps is decided in ONE
// place, lib/onboarding/plan.ts: an action is a step only if it names an `executor`, isn't
// humanOnly, its tool isn't manual, and every tool it `needs` is selected. Everything else
// is a checklist item with its `howTo` instructions — a tool without a working API can
// never become a silent failure. The registry is data, not integration code.

import type { ExecutorKey, ServiceId, ToolMode } from './types';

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
   * from these — never from text in the UI. */
  planActions: readonly PlanActionDef[];
}

/**
 * How a person does an action by hand (ONBOARD-08 §Manual checklist). Shown on checklist
 * items, and on a plan step whenever it is done by hand (S2.15). `{{token}}` placeholders
 * are filled when shown (lib/onboarding/howto.ts), never stored filled. NOT part of the
 * plan fingerprint: editing instructions never withdraws an approval.
 */
export interface HowTo {
  /** Who does it, e.g. "The client" or "Each ByteFlow developer". */
  by: string;
  steps: readonly string[];
  doneWhen: string;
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
  /** Only a person can do it (sign-ins, installs, accepting invitations): always a
   * checklist item, whatever the tool's mode. */
  humanOnly?: boolean;
  /** The provisioner that runs it (stage 2). No executor → checklist item. */
  executor?: ExecutorKey;
  /** Tools that must also be selected for this to be a plan step (else checklist item). */
  needs?: readonly string[];
  howTo: HowTo;
}

const GITHUB_INSTALL =
  'An owner opens the ByteFlow Setup install link from ByteFlow, picks the organization and installs the app. GitHub needs at least one repository picked: choose "Only select repositories" and pick any one existing repository, or "All repositories" if the organization has none yet.';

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
      {
        key: 'client-org',
        action: 'The client creates (or confirms) their GitHub organization, and an owner installs the ByteFlow Setup app on it',
        touches: "The client's GitHub organization: app installation",
        sensitive: true,
        humanOnly: true,
        howTo: {
          by: 'The client (an owner of their GitHub organization)',
          steps: [
            'If there is no GitHub organization yet, the person who will own it creates a free one: profile picture → Settings → Organizations → New organization.',
            "In the organization's settings, check that members may create private repositories (the app follows the same rule).",
            GITHUB_INSTALL,
            'Send ByteFlow the organization name (the part after github.com/).',
          ],
          doneWhen: "the Setup panel shows GitHub connected to the client's organization.",
        },
      },
      {
        key: 'create-repo',
        action: "Create the website repository in the client's GitHub organization",
        touches: "The client's GitHub organization: one new private repository",
        sensitive: true,
        executor: 'github.create-repo',
        howTo: {
          by: "ByteFlow (with access to the client's organization), or the client",
          steps: ['In {{org}}, create a new repository named {{repo}}.', 'Make it Private and tick "Add a README file".'],
          doneWhen: 'the repository page opens.',
        },
      },
      {
        key: 'grant-access',
        action: "Invite ByteFlow's developers as collaborators on the client's repository",
        touches: "Permissions on the client's repository",
        sensitive: true,
        executor: 'github.grant-access',
        howTo: {
          by: 'An admin of the repository',
          steps: ['Open {{repo}} → Settings → Collaborators and teams → Add people.', 'Add {{developers}} with the Write role.'],
          doneWhen: 'each developer shows as invited or added.',
        },
      },
      {
        key: 'accept-invites',
        action: 'Each ByteFlow developer accepts the repository invitation within 7 days',
        touches: 'ByteFlow developer GitHub accounts',
        sensitive: false,
        humanOnly: true,
        howTo: {
          by: 'Each invited ByteFlow developer',
          steps: [
            "If the client's organization requires two-factor authentication, turn it on first.",
            'Open the invitation email from GitHub (or your GitHub notifications) and click Accept. Invitations expire after 7 days.',
          ],
          doneWhen: 'each developer can open {{repo}}.',
        },
      },
    ],
  },
  {
    id: 'contentful',
    name: 'Contentful',
    mode: 'assisted',
    note: "The client's own Contentful account and space; the app sets up the website content model and the client does the rest (checklist).",
    services: ['website', 'seo'],
    planActions: [
      {
        key: 'client-account',
        action: 'The client creates their Contentful account and organization, chooses a plan and adds billing',
        touches: "A Contentful account and organization owned by the client (in the client's name and billing)",
        sensitive: true,
        humanOnly: true,
        howTo: {
          by: 'The client',
          steps: [
            'Sign up at contentful.com, which creates their organization.',
            "Choose a plan and add billing in their own name. Contentful's Free plan is not intended for commercial use; Lite is the usual choice.",
          ],
          doneWhen: "they can open their organization's settings.",
        },
      },
      {
        key: 'client-space',
        action: 'The client creates (or confirms) the website space, and an admin installs the ByteFlow Setup app in it',
        touches: "The client's Contentful space: app installation",
        sensitive: true,
        humanOnly: true,
        howTo: {
          by: 'The client (an admin of the space)',
          steps: [
            'Create the website space, or confirm an existing one (normally the master environment).',
            'Open the ByteFlow Setup install link from ByteFlow and install the app in that space.',
            'Send ByteFlow the space ID: Settings → General settings.',
          ],
          doneWhen: "the Setup panel shows Contentful connected to the client's space.",
        },
      },
      {
        key: 'import-model',
        action: "Set up the website content model in the client's Contentful space",
        touches: "The client's Contentful space: content types",
        sensitive: false,
        executor: 'contentful.content-model',
        howTo: {
          by: "ByteFlow (with access to the client's space)",
          steps: [
            'In space {{space}}: Content model → Add content type, for each type the Setup panel lists, with its exact ID and fields. Save and publish each.',
            'Or download the model file from the Setup panel and import it on your own machine: run contentful login, then contentful space import --space-id {{space}} --environment-id master --content-file <file> --content-model-only. Then publish each imported content type in the web app.',
          ],
          doneWhen: 'every listed content type is published.',
        },
      },
      {
        key: 'api-keys',
        action: "The client creates the website's Delivery and Preview API keys and adds them to the site's hosting environment",
        touches: "The client's Contentful space: API keys; the site's hosting settings",
        sensitive: true,
        humanOnly: true,
        howTo: {
          by: 'The client (an admin of the space)',
          steps: [
            'Settings → API keys → Add API key, named "Website".',
            "Copy the Space ID, the Content Delivery API token and the Content Preview API token into the site's hosting environment variables. Share them through a password manager, never in plain email.",
          ],
          doneWhen: "the site's hosting environment has all three values.",
        },
      },
      {
        key: 'invite-team',
        action: "The client's admin invites their team to Contentful; each person accepts within 7 days",
        touches: "The client's team inboxes (Contentful invitations)",
        sensitive: true,
        humanOnly: true,
        howTo: {
          by: 'The client (an owner or admin of their Contentful organization)',
          steps: [
            'Organization settings & subscriptions → Users → Invite users. Invitations expire after 7 days.',
            'A space admin then adds each person to the website space with a role: Space settings → Users.',
          ],
          doneWhen: "everyone appears in the space's user list.",
        },
      },
    ],
  },
  {
    id: 'figma',
    name: 'Figma',
    mode: 'manual',
    note: "Checklist: a design file in the client's own Figma team, shared with their reviewers.",
    services: ['website'],
    planActions: [
      {
        key: 'client-team',
        action: 'The client creates (or confirms) their own Figma team and invites ByteFlow',
        touches: "The client's Figma account",
        sensitive: true,
        humanOnly: true,
        howTo: {
          by: 'The client',
          steps: [
            'Create a Figma team, or use an existing one, on the plan they choose.',
            "Invite ByteFlow's designer by email as an editor (on Starter and Professional plans: All folders → Share → Invite by email, with a seat type).",
          ],
          doneWhen: "ByteFlow can open the client's team.",
        },
      },
      {
        key: 'create-file',
        action: "Create the website design file in the client's Figma team",
        touches: "The client's Figma team: one new file",
        sensitive: true,
        howTo: {
          by: "ByteFlow's designer",
          steps: ['In the client\'s team, create a project called Website and a new design file called "{{client}} website".'],
          doneWhen: "the file opens from the client's team, not from anyone's drafts.",
        },
      },
      {
        key: 'share-file',
        action: "Share the design file with the client's reviewers",
        touches: "The client's team inboxes (Figma invitations)",
        sensitive: true,
        humanOnly: true,
        howTo: {
          by: "ByteFlow's designer",
          steps: ['Open the file → Share → enter each reviewer\'s email → choose "can view" or "can edit" → Send invite.'],
          doneWhen: 'each reviewer can open the file.',
        },
      },
    ],
  },
  {
    id: 'claude-code',
    name: 'Claude Code',
    mode: 'assisted',
    note: "Briefing files in the client's repository; each ByteFlow developer signs in on their own machine.",
    services: ['website', 'seo'],
    planActions: [
      {
        key: 'briefing-files',
        action: "Add the project briefing files (CLAUDE.md and the specs) to the client's repository",
        touches: "The client's repository: one commit",
        sensitive: false,
        executor: 'github.commit-briefing',
        needs: ['github'],
        howTo: {
          by: 'A ByteFlow developer',
          steps: [
            'Download CLAUDE.md and docs/PROJECT.md from the Setup panel.',
            "Commit both to the default branch of the project's repository.",
          ],
          doneWhen: 'both files are on the default branch.',
        },
      },
      {
        key: 'developer-sign-in',
        action: 'Each ByteFlow developer signs in to Claude Code on their own machine',
        touches: 'ByteFlow developer machines',
        sensitive: false,
        humanOnly: true,
        howTo: {
          by: 'Each ByteFlow developer',
          steps: [
            'Install Claude Code: https://code.claude.com/docs/en/quickstart',
            "Run claude in the project's repository and sign in with your ByteFlow account when asked.",
          ],
          doneWhen: 'claude starts in the repository without asking you to sign in.',
        },
      },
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
      {
        key: 'workspace-setup',
        action: 'Set up workspace settings and recommended extensions on each ByteFlow developer machine',
        touches: 'ByteFlow developer machines',
        sensitive: false,
        howTo: {
          by: 'Each ByteFlow developer',
          steps: [
            "Clone the project's repository and open it in VS Code.",
            'Accept the recommended extensions and workspace settings when VS Code offers them.',
          ],
          doneWhen: 'the project opens without setup prompts.',
        },
      },
    ],
  },
  {
    id: 'paper',
    name: 'Paper',
    mode: 'manual',
    note: "Checklist: the client's own Paper workspace for the designs, shared with their team.",
    services: ['website'],
    planActions: [
      {
        key: 'create-workspace',
        action: "Create the client's Paper workspace for the website designs and share it with their team",
        touches: "A Paper workspace owned by the client; the client's team inboxes",
        sensitive: true,
        howTo: {
          by: 'The client',
          steps: ['Create a Paper workspace at paper.design and invite ByteFlow and their team.'],
          doneWhen: 'ByteFlow can open the workspace.',
        },
      },
    ],
  },
  {
    id: 'framer',
    name: 'Framer',
    mode: 'manual',
    note: "Checklist: the client's own Framer project, with their team invited.",
    services: ['website'],
    planActions: [
      {
        key: 'create-project',
        action: "Create the client's Framer project (in the client's Framer account) and invite their team",
        touches: "The client's Framer account; the client's team inboxes",
        sensitive: true,
        howTo: {
          by: 'The client',
          steps: [
            "Create a Framer project in their own account, or remix ByteFlow's starter link if ByteFlow sent one.",
            'Invite ByteFlow and their team to the project.',
          ],
          doneWhen: 'ByteFlow can open the project.',
        },
      },
    ],
  },
] as const satisfies readonly ToolDefinition[];

/** A registry entry with its id narrowed to ToolId (helpers return these, so callers never
 * need to cast `tool.id`). */
export type RegisteredTool = (typeof TOOL_REGISTRY)[number];
export type ToolId = RegisteredTool['id'];

// Compile-time check: every `needs` entry names a tool in this registry.
type NeedsOf<A> = A extends { needs: readonly (infer N)[] } ? N : never;
type AllNeeds = NeedsOf<RegisteredTool['planActions'][number]>;
const NEEDS_ARE_TOOLS: [AllNeeds] extends [ToolId] ? true : never = true;
void NEEDS_ARE_TOOLS;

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

/** The registry action for a step id or checklist key (`<toolId>.<key>` or
 * `plan.<toolId>.<key>`), or undefined if it is no longer in the registry. */
export function getPlanAction(id: string): PlanActionDef | undefined {
  const parts = id.split('.');
  const [toolId, key] = parts[0] === 'plan' ? [parts[1], parts[2]] : [parts[0], parts[1]];
  const tool = toolId ? getTool(toolId) : undefined;
  return (tool?.planActions as readonly PlanActionDef[] | undefined)?.find((a) => a.key === key);
}

/** THE filtering rule: tools offered for a set of selected services, in registry order. */
export function toolsForServices(services: readonly ServiceId[]): RegisteredTool[] {
  return TOOL_REGISTRY.filter((tool) =>
    (tool.services as readonly ServiceId[]).some((service) => services.includes(service)),
  );
}
