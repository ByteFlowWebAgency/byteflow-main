// The starter Contentful content model (ONBOARD-13 task 4, S2.12). A PLACEHOLDER — Tyrone
// didn't pick one on 2026-11-28, so this is the suggested set (page, SEO metadata,
// navigation, site settings) with fixed ids. TODO(tyrone): replace with the real model.
// Pure and browser-safe: the provisioner creates exactly these, and the Setup panel offers
// the same model as a CLI import file and a field list for creating it by hand.

export const MODEL_VERSION = '0.1-placeholder';
export const MODEL_IS_PLACEHOLDER = true;

export interface ModelField {
  id: string;
  name: string;
  type: 'Symbol' | 'Text' | 'Boolean' | 'Link' | 'Array' | 'Integer';
  required: boolean;
  localized: boolean;
  linkType?: 'Entry' | 'Asset';
  items?: { type: 'Link'; linkType: 'Entry' };
}

export interface ModelContentType {
  id: string;
  name: string;
  description: string;
  displayField: string;
  fields: ModelField[];
}

const f = (id: string, name: string, type: ModelField['type'], required = false, extra: Partial<ModelField> = {}): ModelField => ({
  id, name, type, required, localized: false, ...extra,
});

export const STARTER_MODEL: readonly ModelContentType[] = [
  {
    id: 'seoMetadata',
    name: 'SEO metadata',
    description: 'Title and description for search engines and link previews.',
    displayField: 'title',
    fields: [f('title', 'Title', 'Symbol', true), f('description', 'Description', 'Text'), f('noIndex', 'Hide from search engines', 'Boolean')],
  },
  {
    id: 'page',
    name: 'Page',
    description: 'A page of the website.',
    displayField: 'title',
    fields: [
      f('title', 'Title', 'Symbol', true),
      f('slug', 'Slug', 'Symbol', true),
      f('body', 'Body', 'Text'),
      f('seo', 'SEO metadata', 'Link', false, { linkType: 'Entry' }),
    ],
  },
  {
    id: 'navigation',
    name: 'Navigation',
    description: 'A menu: an ordered list of pages.',
    displayField: 'name',
    fields: [f('name', 'Name', 'Symbol', true), f('items', 'Items', 'Array', false, { items: { type: 'Link', linkType: 'Entry' } })],
  },
  {
    id: 'siteSettings',
    name: 'Site settings',
    description: 'Site-wide settings: name, default SEO, main menu.',
    displayField: 'siteName',
    fields: [
      f('siteName', 'Site name', 'Symbol', true),
      f('defaultSeo', 'Default SEO metadata', 'Link', false, { linkType: 'Entry' }),
      f('mainNavigation', 'Main navigation', 'Link', false, { linkType: 'Entry' }),
    ],
  },
];

/** The body for PUT /content_types/{id}. */
export function contentTypeBody(t: ModelContentType) {
  return { name: t.name, description: t.description, displayField: t.displayField, fields: t.fields };
}

/** A file for `contentful space import --content-model-only` (the by-hand path). */
export function cliImportFile(): string {
  return JSON.stringify(
    {
      contentTypes: STARTER_MODEL.map((t) => ({ sys: { id: t.id }, ...contentTypeBody(t) })),
      editorInterfaces: [],
      entries: [],
      assets: [],
      locales: [],
    },
    null,
    2,
  );
}

/** Plain-text field list for creating the types by hand in the web app. */
export function fieldListText(): string {
  return STARTER_MODEL.map(
    (t) =>
      `${t.name} (ID: ${t.id}; entry title: ${t.displayField})\n` +
      t.fields
        .map((x) => `  - ${x.name} (ID: ${x.id}): ${x.type === 'Link' ? `Reference to ${x.linkType === 'Asset' ? 'media' : 'one entry'}` : x.type === 'Array' ? 'References, many' : x.type}${x.required ? ', required' : ''}`)
        .join('\n'),
  ).join('\n\n');
}
