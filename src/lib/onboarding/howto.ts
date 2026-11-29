// Fill an action's `howTo` instructions for display (ONBOARD-10). The registry stores
// `{{token}}` placeholders; this replaces each with a value from the onboarding, its
// connections or a run's frozen parameters, or with a visible `[placeholder]` when the value
// isn't known yet — never an invented value. Pure; safe in the browser.

import { getPlanAction, type HowTo } from './tools';

export interface HowToValues {
  /** The client's name (the CRM organization). */
  client?: string | null;
  /** The client's GitHub organization login, once connected. */
  org?: string | null;
  /** The repository name: the run's frozen parameter, else suggested from the client name. */
  repo?: string | null;
  /** The developers chosen at Start setup. */
  developers?: readonly string[] | null;
  /** The client's Contentful space id, once connected. */
  space?: string | null;
}

export interface FilledHowTo {
  by: string;
  steps: string[];
  doneWhen: string;
}

const FALLBACK: Record<keyof HowToValues, string> = {
  client: '[client name]',
  org: "[the client's GitHub organization]",
  repo: '[client-slug]-website',
  developers: '[the developers chosen at Start setup]',
  space: '[space ID]',
};

/** A GitHub-safe slug of a client name ("Acme & Sons, Inc." → "acme-sons-inc"). */
export function slugify(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
}

/** The default repository name for a client, or null if the name has no usable letters. */
export function suggestedRepoName(clientName: string | null | undefined): string | null {
  const slug = clientName ? slugify(clientName) : '';
  return slug ? `${slug}-website` : null;
}

function valueFor(token: string, values: HowToValues): string {
  switch (token) {
    case 'client':
      return values.client?.trim() || FALLBACK.client;
    case 'org':
      return values.org?.trim() || FALLBACK.org;
    case 'repo':
      return values.repo?.trim() || suggestedRepoName(values.client) || FALLBACK.repo;
    case 'developers':
      return values.developers && values.developers.length > 0
        ? values.developers.join(' and ')
        : FALLBACK.developers;
    case 'space':
      return values.space?.trim() || FALLBACK.space;
    default:
      return `[${token}]`;
  }
}

function fill(text: string, values: HowToValues): string {
  return text.replace(/\{\{(\w+)\}\}/g, (_, token: string) => valueFor(token, values));
}

export function fillHowTo(howTo: HowTo, values: HowToValues): FilledHowTo {
  return {
    by: fill(howTo.by, values),
    steps: howTo.steps.map((s) => fill(s, values)),
    doneWhen: fill(howTo.doneWhen, values),
  };
}

/** Filled instructions for a plan step id or checklist key, or null if it is no longer
 * in the registry. */
export function howToFor(id: string, values: HowToValues): FilledHowTo | null {
  const action = getPlanAction(id);
  return action ? fillHowTo(action.howTo, values) : null;
}
