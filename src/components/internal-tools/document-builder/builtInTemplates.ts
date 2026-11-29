// The built-in Document Builder templates — the only template system in the app (the
// former standalone Proposal and Audit tools, and their own separate template system,
// were removed once every template they offered had a Document Builder equivalent here).
// "Blank" is handled specially by the chooser (createBlankDocument); everything else is a
// DocTemplate object built from the fixed page/block vocabulary in
// 02-BLOCKS-AND-PAGES.md — distinctiveness comes from which blocks are chosen and the
// theme, never new primitives. Placeholder copy is bracketed and obviously fake (no real
// client data).
//
// Pricing and audit-category vocabulary are shared, not duplicated: the pricingTable
// block renders through @/lib/internal-tools/pricing's calculateTotals, and the Site
// Audit templates' section pages come from @/lib/internal-tools/findingCategories.

import { newId } from '@/lib/document-builder/defaults';
import { CATEGORY_ORDER, CATEGORY_LABELS } from '@/lib/internal-tools/findingCategories';
import type { Block, BuiltDocument, DocumentPage } from '@/lib/document-builder/types';
import type { Pricing } from '@/lib/internal-tools/pricing';
import type { DocTemplate } from './templateTypes';

const id = () => newId();
const EPOCH = '2026-01-01T00:00:00.000Z';

// ---- terse block/page builders ----------------------------------------------------------
const heading = (level: 1 | 2 | 3, text: string): Block => ({ id: id(), type: 'heading', level, text });
const rich = (html: string): Block => ({ id: id(), type: 'richText', html });
const banner = (eyebrow: string, title: string, subtitle = ''): Block => ({
  id: id(),
  type: 'titleBanner',
  eyebrow,
  title,
  subtitle,
});
const callout = (html: string): Block => ({ id: id(), type: 'callout', html });
const kv = (items: [string, string][]): Block => ({
  id: id(),
  type: 'keyValueList',
  items: items.map(([label, value]) => ({ id: id(), label, value })),
});
const table = (header: string[], rows: string[][]): Block => ({ id: id(), type: 'table', header, rows });
const pricing = (p: Pricing, items: [string, number, boolean][] = []): Block => ({
  id: id(),
  type: 'pricingTable',
  pricing: p,
  lineItems: items.map(([description, amount, recurring]) => ({ id: id(), description, amount, recurring })),
});
const image = (caption = ''): Block => ({ id: id(), type: 'image', dataUrl: '', caption, alt: '', width: 'full' });
const divider = (): Block => ({ id: id(), type: 'divider' });
const spacer = (size: 'small' | 'medium' | 'large' = 'medium'): Block => ({ id: id(), type: 'spacer', size });

const cover = (title: string, subtitle: string, clientName = '[Client name]'): DocumentPage => ({
  id: id(),
  kind: 'cover',
  blocks: [],
  coverFields: { title, subtitle, clientName, date: '' },
});
const section = (eyebrow: string, title: string, subtitle = ''): DocumentPage => ({
  id: id(),
  kind: 'sectionTitle',
  blocks: [],
  sectionTitleFields: { eyebrow, title, subtitle },
});
const content = (...blocks: Block[]): DocumentPage => ({ id: id(), kind: 'content', blocks });
const closing = (...blocks: Block[]): DocumentPage => ({ id: id(), kind: 'closing', blocks });

const buildDoc = (name: string, themeId: string, pages: DocumentPage[]): BuiltDocument => ({
  id: id(),
  name,
  createdAt: EPOCH,
  updatedAt: EPOCH,
  themeId,
  pages,
});
const tpl = (
  tid: string,
  name: string,
  description: string,
  category: string,
  document: BuiltDocument,
): DocTemplate => ({ id: tid, name, description, category, isBuiltIn: true, document });

const SALES = 'Sales & Pitch';
const SCOPING = 'Scoping & Delivery';
const DIAG = 'Diagnostic & Reporting';
const EXTRAS = 'Client-Facing Extras';
const ONBOARDING = 'Client Onboarding';

const CONTACT = '<p>[Your name] · [email] · [phone] — <strong>ByteFlow Solutions</strong>, Akron, Ohio.</p>';

// ---- Proposal — Standard/Dark Pitch: shared page set, theme is the only difference ------
function standardProposalPages(): DocumentPage[] {
  return [
    cover('[Project title]', 'PROJECT PROPOSAL', '[Client name]'),
    section('01', 'Overview'),
    content(
      rich('<p>[Frame the engagement: the client’s goal, the outcome, and how you will get there.]</p>'),
      banner('PHASE 1', 'Discover'),
      rich('<p>[Describe the Discover phase for this engagement.]</p>'),
      banner('PHASE 2', 'Build'),
      rich('<p>[Describe the Build phase for this engagement.]</p>'),
      banner('PHASE 3', 'Scale'),
      rich('<p>[Describe the Scale phase for this engagement.]</p>'),
    ),
    section('02', 'Deliverables'),
    content(rich('<ul><li>[Deliverable one]</li><li>[Deliverable two]</li></ul>')),
    section('03', 'Investment'),
    content(
      pricing({ model: 'flat', totalAmount: 0, paymentSchedule: '[e.g. 50% upfront, 50% on completion]' }),
      kv([
        ['Payment terms', '[e.g. Net 15, due upon invoice]'],
        ['Proposal valid for', '30 days'],
      ]),
    ),
    section('04', 'Terms'),
    closing(
      rich(
        '<p><strong>What’s included:</strong> [scope summary]. <strong>Revisions:</strong> [revision-round policy]. <strong>Ownership:</strong> [IP/ownership terms]. <strong>Timeline assumptions:</strong> [dependencies/assumptions].</p>',
      ),
      rich(CONTACT),
    ),
  ];
}

// ---- #10 Site Audit — Full Design: section page per audit category (imported labels) -----
function siteAuditPages(): DocumentPage[] {
  const pages: DocumentPage[] = [cover('[site.com] — Site Audit', 'SITE AUDIT REPORT', '[Client name]')];
  CATEGORY_ORDER.forEach((cat, i) => {
    pages.push(section('CATEGORY', CATEGORY_LABELS[cat]));
    const blocks: Block[] = [
      callout('<p><strong>[Finding headline]</strong> — [what you found and why it matters to the client].</p>'),
      table(
        ['Issue', 'Severity', 'Recommendation'],
        [
          ['[Issue observed]', '[Critical / High / Medium / Low / Working well]', '[What to change]'],
          ['[Issue observed]', '[Severity]', '[What to change]'],
        ],
      ),
    ];
    if (i === 0) blocks.push(image('[Screenshot of the issue]'));
    pages.push(content(...blocks));
  });
  pages.push(section('SUMMARY', 'Top Recommendations'));
  pages.push(
    content(
      table(
        ['Priority', 'Recommendation', 'Expected impact'],
        [
          ['1', '[Highest-impact fix]', '[Impact]'],
          ['2', '[Next fix]', '[Impact]'],
          ['3', '[Next fix]', '[Impact]'],
        ],
      ),
    ),
  );
  pages.push(closing(rich('<p>Ready to turn these findings into results? [Next step].</p>'), rich(CONTACT)));
  return pages;
}

export const BUILT_IN_TEMPLATES: readonly DocTemplate[] = [
  // ---- Sales & Pitch ----
  tpl(
    'tpl-one-pager',
    'One-Pager',
    'A single-page leave-behind: the pitch, the numbers, the hook.',
    SALES,
    buildDoc('One-Pager', 'classic', [
      content(
        heading(1, '[Project / offer headline]'),
        rich('<p>[One or two sentences on the opportunity and why it matters right now.]</p>'),
        kv([
          ['Project', '[What we will build]'],
          ['Timeline', '[e.g. 6–8 weeks]'],
          ['Investment', '[$0]'],
        ]),
        callout('<p><strong>The hook:</strong> [the single most compelling reason to say yes].</p>'),
        divider(),
        rich(CONTACT),
      ),
    ]),
  ),
  tpl(
    'tpl-proposal-full',
    'Proposal — Full Design',
    'The block-based, fully restructurable sibling to the fixed Proposal tool.',
    SALES,
    buildDoc('Proposal — Full Design', 'classic', [
      cover('[Project title]', 'PROJECT PROPOSAL', '[Client name]'),
      section('01', 'Overview'),
      content(
        rich('<p>[Frame the engagement: the client’s goal, the outcome, and how you will get there.]</p>'),
        banner('APPROACH', 'How we work', 'Discover → Build → Scale'),
        banner('PHASE 1', 'Discover'),
        rich('<p>[What happens in discovery and what the client gets out of it.]</p>'),
        banner('PHASE 2', 'Build'),
        rich('<p>[What happens during build.]</p>'),
        banner('PHASE 3', 'Scale'),
        rich('<p>[What happens as we scale and support.]</p>'),
      ),
      section('02', 'Investment'),
      content(
        pricing(
          { model: 'flat', totalAmount: 0, paymentSchedule: '[e.g. 50% to start, 50% on delivery]' },
          [['[Optional add-on]', 0, false]],
        ),
        rich('<p>[Anything the client should know about scope, assumptions, or what’s excluded.]</p>'),
      ),
      section('03', 'Terms'),
      closing(
        rich('<p>[Validity window, next steps, and how to accept.]</p>'),
        rich(CONTACT),
      ),
    ]),
  ),
  tpl(
    'tpl-exec-pitch',
    'Executive Pitch',
    'Dark, slide-deck rhythm inside a PDF — for when the format should feel premium.',
    SALES,
    buildDoc('Executive Pitch', 'dark', [
      cover('[Big idea, in a few words]', 'A PITCH FOR [CLIENT]', '[Client name]'),
      content(banner('01', 'The Problem'), callout('<p>[The pain, stated plainly. One or two sentences.]</p>')),
      content(banner('02', 'Our Approach'), callout('<p>[How ByteFlow solves it — the essence.]</p>')),
      content(banner('03', 'Why ByteFlow'), callout('<p>[The proof: track record, edge, fit.]</p>')),
      content(
        banner('04', 'Investment'),
        pricing({ model: 'retainer', monthlyAmount: 0, termMonths: 12, includedScope: '[What each month includes]' }),
      ),
      closing(banner('05', 'Next Step'), callout('<p>[The one action you want them to take.]</p>'), rich(CONTACT)),
    ]),
  ),
  tpl(
    'tpl-case-study',
    'Case Study',
    'Challenge → approach → outcome, with a results metric and a screenshot.',
    SALES,
    buildDoc('Case Study', 'classic', [
      cover('[Client] — Case Study', 'CASE STUDY', '[Client name]'),
      content(
        banner('THE CHALLENGE', '[What the client was up against]'),
        rich('<p>[The situation before ByteFlow got involved.]</p>'),
        banner('THE APPROACH', '[What we did]'),
        rich('<p>[The work, in a few sentences.]</p>'),
        kv([
          ['Stack', '[Tech used]'],
          ['Timeline', '[Duration]'],
          ['Team', '[Who worked on it]'],
        ]),
        image('[Result screenshot]'),
        callout('<p><strong>Outcome:</strong> [the headline metric — e.g. “+43% organic traffic in 90 days”].</p>'),
      ),
      closing(rich('<p>Want results like this? [Next step].</p>'), rich(CONTACT)),
    ]),
  ),
  tpl(
    'tpl-proposal-standard',
    'Proposal — Standard',
    'The default project proposal: phases, deliverables, flat-fee investment, terms.',
    SALES,
    buildDoc('Proposal — Standard', 'classic', standardProposalPages()),
  ),
  tpl(
    'tpl-proposal-retainer',
    'Proposal — Retainer',
    'For ongoing work: recurring deliverables, monthly investment, renewal terms.',
    SALES,
    buildDoc('Proposal — Retainer', 'classic', [
      cover('[Project title]', 'RETAINER PROPOSAL', '[Client name]'),
      section('01', 'Overview'),
      content(
        rich('<p>[Frame the ongoing engagement: the client’s goal and how the retainer supports it.]</p>'),
        banner('PHASE 1', 'Discover'),
        rich('<p>[Describe the Discover phase for this engagement.]</p>'),
        banner('PHASE 2', 'Build'),
        rich('<p>[Describe the Build phase for this engagement.]</p>'),
        banner('PHASE 3', 'Scale'),
        rich('<p>[Describe the Scale phase for this engagement.]</p>'),
      ),
      section('02', 'Recurring Deliverables'),
      content(rich('<ul><li>[Recurring deliverable one]</li><li>[Recurring deliverable two]</li></ul>')),
      section('03', 'Investment'),
      content(
        pricing({
          model: 'retainer',
          monthlyAmount: 0,
          termMonths: 6,
          includedScope: '[Support hours, maintenance, reporting cadence, response times]',
        }),
        kv([
          ['Payment terms', '[e.g. Invoiced monthly in advance, Net 15]'],
          ['Proposal valid for', '30 days'],
        ]),
      ),
      section('04', 'Terms'),
      closing(
        rich(
          '<p><strong>Unused hours:</strong> [rollover / use-it-or-lose-it policy]. <strong>Scope changes:</strong> [how mid-term scope changes are handled]. <strong>Renewal &amp; exit:</strong> [notice period, renewal terms].</p>',
        ),
        rich(CONTACT),
      ),
    ]),
  ),
  tpl(
    'tpl-proposal-dark-pitch',
    'Proposal — Dark Pitch',
    'Same structure as Standard, in the dark full-bleed cover theme.',
    SALES,
    buildDoc('Proposal — Dark Pitch', 'dark', standardProposalPages()),
  ),

  // ---- Scoping & Delivery ----
  tpl(
    'tpl-scope-memo',
    'Scope Memo',
    'What’s in, what’s out — the exclusions that prevent disputes.',
    SCOPING,
    buildDoc('Scope Memo', 'classic', [
      cover('[Project] — Scope of Work', 'SCOPE MEMO', '[Client name]'),
      content(
        heading(1, 'Scope of Work'),
        rich('<p>[Summarize what this engagement covers.]</p>'),
        table(
          ['Deliverable', 'Included', 'Notes'],
          [
            ['[Deliverable]', 'Yes', '[Detail]'],
            ['[Deliverable]', 'Yes', '[Detail]'],
          ],
        ),
        callout('<p><strong>Out of scope:</strong> [list what is explicitly NOT included — this is the part that prevents disputes later].</p>'),
      ),
      closing(rich('<p>[Approval / sign-off line.]</p>'), rich(CONTACT)),
    ]),
  ),
  tpl(
    'tpl-project-overview',
    'Project Overview',
    'The mini-proposal for engagements too small for the full proposal tool.',
    SCOPING,
    buildDoc('Project Overview', 'classic', [
      cover('[Project name]', 'PROJECT OVERVIEW', '[Client name]'),
      content(
        heading(1, 'Overview'),
        rich('<p>[What we’re doing and why.]</p>'),
        kv([
          ['Goal', '[Outcome]'],
          ['Timeline', '[Duration]'],
          ['Point of contact', '[Name]'],
        ]),
        pricing({ model: 'flat', totalAmount: 0, paymentSchedule: '[Payment schedule]' }),
        spacer('medium'),
        callout('<p>[The one thing to keep front of mind.]</p>'),
      ),
      closing(rich('<p>[Next steps.]</p>'), rich(CONTACT)),
    ]),
  ),
  tpl(
    'tpl-migration-plan',
    'Migration Plan',
    'Phases, cutover windows, and the backup guarantee.',
    SCOPING,
    buildDoc('Migration Plan', 'classic', [
      cover('[System] Migration', 'MIGRATION PLAN', '[Client name]'),
      content(
        heading(1, 'Migration Overview'),
        rich('<p>[What is moving, from where to where, and the goal.]</p>'),
        table(
          ['Phase', 'Window', 'Rollback point'],
          [
            ['[Prep]', '[Date/time]', '[Snapshot / backup]'],
            ['[Cutover]', '[Date/time]', '[Snapshot / backup]'],
            ['[Verify]', '[Date/time]', '[Snapshot / backup]'],
          ],
        ),
        callout('<p><strong>Cutover window &amp; backup guarantee:</strong> [when the switch happens and how data is protected if we need to roll back].</p>'),
      ),
      closing(rich('<p>[Sign-off / go-live confirmation.]</p>'), rich(CONTACT)),
    ]),
  ),
  tpl(
    'tpl-meeting-brief',
    'Meeting Brief',
    'Discovery-meeting prep: what we know, what to ask, the outcome we want.',
    SCOPING,
    buildDoc('Meeting Brief', 'classic', [
      content(
        heading(1, '[Meeting name] — Brief'),
        kv([
          ['Org', '[Company]'],
          ['Attendees', '[Names]'],
          ['Date', '[Date]'],
          ['Goal', '[What success looks like]'],
        ]),
        rich('<p><strong>What we know:</strong> [context going in].</p>'),
        table(
          ['Questions to ask', 'Why it matters'],
          [
            ['[Question]', '[Reason]'],
            ['[Question]', '[Reason]'],
          ],
        ),
        callout('<p><strong>Desired outcome:</strong> [what we want to walk away with].</p>'),
      ),
    ]),
  ),

  // ---- Diagnostic & Reporting ----
  tpl(
    'tpl-site-audit-full',
    'Site Audit — Full Design',
    'The full audit report — a findings section page per category, plus top recommendations.',
    DIAG,
    buildDoc('Site Audit — Full Design', 'classic', siteAuditPages()),
  ),
  tpl(
    'tpl-audit-local-seo',
    'Local SEO Snapshot',
    'A short, single-page snapshot for cold outreach — GBP and on-page signals, one fastest win.',
    DIAG,
    buildDoc('Local SEO Snapshot', 'classic', [
      cover('[site.com] — Local SEO Snapshot', 'QUICK SNAPSHOT', '[Client name]'),
      content(
        rich(
          '<p>[One paragraph: Google Business Profile status, on-page signals, and the fastest wins available.]</p>',
        ),
        table(
          ['Area', 'Issue', 'Severity', 'Recommendation'],
          [
            [CATEGORY_LABELS['local-seo-gbp'], '[Issue observed]', '[Critical / High / Medium / Low]', '[What to change]'],
            [CATEGORY_LABELS['local-seo-gbp'], '[Issue observed]', '[Severity]', '[What to change]'],
            [CATEGORY_LABELS['on-page-seo'], '[Issue observed]', '[Severity]', '[What to change]'],
          ],
        ),
      ),
      closing(
        callout('<p><strong>Fastest win:</strong> [the single highest-impact, lowest-effort recommendation].</p>'),
        rich(CONTACT),
      ),
    ]),
  ),
  tpl(
    'tpl-monthly-report',
    'Monthly Client Report',
    'A reusable monthly report layout (placeholder data — no live source yet).',
    DIAG,
    buildDoc('Monthly Client Report', 'classic', [
      cover('[Client] — Monthly Report', '[Month Year]', '[Client name]'),
      content(
        kv([
          ['Period', '[Month Year]'],
          ['Client', '[Client name]'],
          ['Prepared by', '[Your name]'],
        ]),
        banner('THIS MONTH', 'Highlights'),
        table(
          ['Metric', 'Last month', 'This month', 'Change'],
          [
            ['[Metric]', '[0]', '[0]', '[+0%]'],
            ['[Metric]', '[0]', '[0]', '[+0%]'],
          ],
        ),
        callout('<p><strong>Wins:</strong> [what went well this month].</p>'),
        callout('<p><strong>Next month’s focus:</strong> [what we’ll prioritize].</p>'),
      ),
      closing(rich('<p>[Closing note.]</p>'), rich(CONTACT)),
    ]),
  ),

  // ---- Client-Facing Extras ----
  tpl(
    'tpl-onboarding',
    'Thank You / Onboarding Packet',
    'A warm welcome: what happens next, who to contact, how to reach us.',
    EXTRAS,
    buildDoc('Thank You / Onboarding Packet', 'classic', [
      cover('Welcome aboard', 'ONBOARDING', '[Client name]'),
      content(
        rich('<p>[A warm, human welcome — thank them and set the tone.]</p>'),
        kv([
          ['This week', '[What happens next]'],
          ['Week 2', '[Milestone]'],
          ['Week 3', '[Milestone]'],
        ]),
        table(
          ['Point of contact', 'Role', 'Email'],
          [
            ['[Name]', '[Role]', '[email]'],
            ['[Name]', '[Role]', '[email]'],
          ],
        ),
        callout('<p><strong>How to reach us:</strong> [the fastest way to get help].</p>'),
      ),
      closing(rich('<p>We’re glad you’re here. [Sign-off].</p>'), rich(CONTACT)),
    ]),
  ),
  tpl(
    'tpl-partnership-renewal',
    'Partnership Summary (Renewal)',
    'This past term, what was delivered, and the renewal terms.',
    EXTRAS,
    buildDoc('Partnership Summary', 'classic', [
      cover('[Client] — Partnership Summary', 'RENEWAL', '[Client name]'),
      content(
        banner('THIS PAST TERM', 'What we delivered'),
        table(
          ['Deliverable', 'Status'],
          [
            ['[Deliverable]', '[Delivered]'],
            ['[Deliverable]', '[Delivered]'],
          ],
        ),
        banner('RENEWAL TERMS', 'The next term'),
        pricing({ model: 'retainer', monthlyAmount: 0, termMonths: 12, includedScope: '[What the renewal includes each month]' }),
        callout('<p>[Why renewing is the obvious next step.]</p>'),
      ),
      closing(rich('<p>[How to renew / next steps.]</p>'), rich(CONTACT)),
    ]),
  ),
  // ---- Client Onboarding ----
  // Purpose-built for the client onboarding workflow (src/lib/onboarding/templates/website.ts
  // maps each document item to one of these). Field labels are chosen so the onboarding can
  // pre-fill them unambiguously from the CRM client and the onboarding record (Client, Project
  // start, Target launch, Delivery window, Services, the client's "Your team" table,
  // milestone dates) — everything else stays a [bracketed] placeholder.
  tpl(
    'tpl-onb-discovery',
    'Discovery Questionnaire',
    'What we need to know about the client before designing anything: organization, goals, content, technical details.',
    ONBOARDING,
    buildDoc('Discovery Questionnaire', 'classic', [
      cover('Discovery Questionnaire', 'WEBSITE PROJECT', '[Client name]'),
      content(
        heading(1, 'Before we start'),
        rich(
          '<p>These questions help us understand your organization, your audience and what success looks like before we design anything. Answer what you can — anything you’re unsure about, we’ll work through together at the kickoff meeting.</p>',
        ),
        kv([
          ['Client', '[Client name]'],
          ['Current website', '[website]'],
          ['Project start', '[Start date]'],
          ['Target launch', '[Launch date]'],
        ]),
        heading(2, 'Your team'),
        rich('<p>Who should we work with day to day, and who approves decisions?</p>'),
        table(
          ['Name', 'Role', 'Email'],
          [
            ['[Name]', '[Role]', '[email]'],
            ['[Name]', '[Role]', '[email]'],
          ],
        ),
      ),
      content(
        banner('SECTION 1', 'About your organization'),
        table(
          ['Question', 'Your answer'],
          [
            ['What does your organization do, in one or two sentences?', '[Answer]'],
            ['Who are your most important audiences?', '[Answer]'],
            ['What sets you apart from similar organizations?', '[Answer]'],
            ['What are the top three things a visitor should be able to do on your site?', '[Answer]'],
          ],
        ),
        banner('SECTION 2', 'Goals and success'),
        table(
          ['Question', 'Your answer'],
          [
            ['Why are you building a new website now?', '[Answer]'],
            ['What would make this project a success six months after launch?', '[Answer]'],
            ['Which results matter most — calls, bookings, donations, sign-ups, sales?', '[Answer]'],
            ['Is there a deadline or event the launch needs to meet?', '[Answer]'],
          ],
        ),
      ),
      content(
        banner('SECTION 3', 'Content and brand'),
        table(
          ['Question', 'Your answer'],
          [
            ['Do you have a logo, brand colors and fonts? Please share the files.', '[Answer]'],
            ['Who will write and approve the page content?', '[Answer]'],
            ['Do you have photos or video we can use, or will we need to source them?', '[Answer]'],
            ['Which pages must the new site have?', '[Answer]'],
            ['Which websites do you like, and what do you like about them?', '[Answer]'],
          ],
        ),
        banner('SECTION 4', 'Technical details'),
        table(
          ['Question', 'Your answer'],
          [
            ['Do you own your domain name? Who is it registered with?', '[Answer]'],
            ['Where is your current website hosted, and who manages it?', '[Answer]'],
            ['Which tools does the site need to connect to (forms, payments, booking, email, CRM)?', '[Answer]'],
            ['Who on your team will update the site after launch?', '[Answer]'],
          ],
        ),
        callout(
          '<p><strong>Next step:</strong> send your answers back before the kickoff meeting — we’ll review them together and turn them into the requirements document.</p>',
        ),
      ),
      closing(rich('<p>Thank you — questions are welcome at any point.</p>'), rich(CONTACT)),
    ]),
  ),
  tpl(
    'tpl-onb-requirements',
    'Website Requirements',
    'Goals, audiences, sitemap, functional requirements, quality standards and what is out of scope — signed off before design.',
    ONBOARDING,
    buildDoc('Website Requirements', 'classic', [
      cover('Website Requirements', 'REQUIREMENTS', '[Client name]'),
      section('01', 'Project overview'),
      content(
        kv([
          ['Client', '[Client name]'],
          ['Services', '[Services]'],
          ['Project start', '[Start date]'],
          ['Target launch', '[Launch date]'],
        ]),
        heading(2, 'Summary'),
        rich('<p>[In two or three sentences: what we are building, for whom, and why now.]</p>'),
        heading(2, 'Goals'),
        table(
          ['Goal', 'How we will measure it'],
          [
            ['[Goal]', '[Metric and target]'],
            ['[Goal]', '[Metric and target]'],
          ],
        ),
        heading(2, 'Audiences'),
        table(
          ['Audience', 'What they need from the site'],
          [
            ['[Audience]', '[Needs]'],
            ['[Audience]', '[Needs]'],
          ],
        ),
      ),
      section('02', 'Scope'),
      content(
        heading(2, 'Sitemap'),
        table(
          ['Page', 'Purpose', 'Priority'],
          [
            ['Home', '[Purpose]', 'Must'],
            ['About', '[Purpose]', 'Must'],
            ['Services', '[Purpose]', 'Must'],
            ['Contact', '[Purpose]', 'Must'],
            ['[Page]', '[Purpose]', '[Should / Could]'],
          ],
        ),
        heading(2, 'Functional requirements'),
        table(
          ['ID', 'Requirement', 'Priority'],
          [
            ['FR-1', 'Visitors can send an enquiry through a contact form that reaches [email].', 'Must'],
            ['FR-2', 'Your team can edit page content without a developer.', 'Must'],
            ['FR-3', '[Requirement]', '[Must / Should / Could]'],
          ],
        ),
        heading(2, 'Content and integrations'),
        kv([
          ['Content management', '[e.g. Contentful]'],
          ['Forms', '[Where submissions go]'],
          ['Analytics', '[e.g. Google Analytics]'],
          ['Other integrations', '[Booking, payments, email, CRM]'],
        ]),
      ),
      content(
        heading(2, 'Quality standards'),
        table(
          ['Area', 'Standard'],
          [
            ['Performance', '[e.g. Lighthouse performance score of 90 or higher on mobile]'],
            ['Accessibility', '[e.g. WCAG 2.2 AA]'],
            ['SEO', 'Page titles, meta descriptions, a sitemap and redirects in place at launch'],
            ['Browsers and devices', '[Current Chrome, Safari, Edge and Firefox; phones, tablets and desktops]'],
            ['Security', 'HTTPS everywhere; [other requirements]'],
          ],
        ),
        callout('<p><strong>Out of scope:</strong> [list what is explicitly not included, so expectations stay clear].</p>'),
      ),
      closing(
        heading(2, 'Sign-off'),
        kv([
          ['Approved by', '[Name, role]'],
          ['Date', '[Date]'],
        ]),
        rich(CONTACT),
      ),
    ]),
  ),
  tpl(
    'tpl-onb-project-plan',
    'Project Plan',
    'Phases and milestones, who does what, how we work together and the main risks.',
    ONBOARDING,
    buildDoc('Project Plan', 'classic', [
      cover('Project Plan', 'WEBSITE BUILD', '[Client name]'),
      content(
        kv([
          ['Client', '[Client name]'],
          ['Services', '[Services]'],
          ['Project start', '[Start date]'],
          ['Target launch', '[Launch date]'],
          ['Delivery window', '[Weeks]'],
        ]),
        heading(2, 'Approach'),
        rich(
          '<p>[How we will run this project: short phases, a working preview early, and regular check-ins so there are no surprises at launch.]</p>',
        ),
        heading(2, 'Phases and milestones'),
        table(
          ['Phase', 'Timing', 'Deliverable', 'What we need from you'],
          [
            ['Discovery and requirements', '[Week 1]', 'Signed-off requirements document', 'Questionnaire answers; kickoff meeting'],
            ['Planning', '[Weeks 1–2]', 'Sitemap and content plan', 'Content owners named'],
            ['Design', '[Weeks 2–4]', 'Approved page designs', 'Brand assets; design feedback within [2] business days'],
            ['Build', '[Weeks 4–7]', 'Working site on a preview link', 'Page content and images'],
            ['Content, QA and training', '[Week 7]', 'Content loaded and tested; editor training', 'Final content approval'],
            ['Launch', '[Week 8]', 'Site live on your domain', 'Domain and DNS access'],
          ],
        ),
      ),
      content(
        heading(2, 'Team and responsibilities'),
        table(
          ['Role', 'Name', 'Responsibilities'],
          [
            ['Project lead (ByteFlow)', '[Name]', 'Plan, communication, delivery'],
            ['Developer (ByteFlow)', '[Name]', 'Build, integrations, QA'],
            ['Decision-maker (your team)', '[Name]', 'Approves scope, designs and launch'],
            ['Content owner (your team)', '[Name]', 'Provides and approves content'],
          ],
        ),
        heading(2, 'How we will work together'),
        kv([
          ['Check-ins', '[Weekly, 30 minutes]'],
          ['Updates and questions', '[Email / shared channel]'],
          ['Feedback turnaround', '[2 business days]'],
          ['Change requests', 'Logged, estimated and approved before work starts'],
        ]),
        heading(2, 'Risks'),
        table(
          ['Risk', 'How we reduce it'],
          [
            ['Content arrives late', 'A content plan with a date for each page, agreed in week 2'],
            ['Scope grows mid-project', 'Changes go through the change-request process'],
            ['[Risk]', '[Mitigation]'],
          ],
        ),
      ),
      closing(rich('<p>[Next steps.]</p>'), rich(CONTACT)),
    ]),
  ),
  tpl(
    'tpl-onb-meetings',
    'Meeting Schedule & Agenda',
    'The project’s meeting cadence, the kickoff agenda and a repeatable check-in agenda.',
    ONBOARDING,
    buildDoc('Meeting Schedule & Agenda', 'classic', [
      content(
        heading(1, 'Meeting schedule and agenda'),
        kv([
          ['Client', '[Client name]'],
          ['Project start', '[Start date]'],
          ['Check-in cadence', '[Every week]'],
          ['Target launch', '[Launch date]'],
        ]),
        heading(2, 'Schedule'),
        table(
          ['Meeting', 'When', 'Who', 'Purpose'],
          [
            ['Kickoff', '[Date]', 'Both teams', 'Goals, questionnaire review, timeline'],
            ['Check-ins', '[Day and time]', 'Project lead and your main contact', 'Progress, decisions, blockers'],
            ['Design review', '[Date]', 'Decision-maker and designer', 'Approve page designs'],
            ['Pre-launch review', '[Date]', 'Both teams', 'Walk through the finished site; launch checklist'],
            ['Launch', '[Date]', 'Both teams', 'Go live and hand over'],
          ],
        ),
      ),
      content(
        banner('AGENDA', 'Kickoff meeting'),
        table(
          ['Time', 'Topic'],
          [
            ['5 min', 'Introductions and roles'],
            ['15 min', 'Goals and what success looks like'],
            ['15 min', 'Questionnaire review: open questions'],
            ['10 min', 'Timeline, milestones and what we need from you'],
            ['5 min', 'Next steps and owners'],
          ],
        ),
        banner('AGENDA', 'Weekly check-in'),
        rich(
          '<ul><li>What was completed since the last check-in</li><li>Decisions needed from your team</li><li>Blockers and risks</li><li>The plan until the next check-in</li></ul>',
        ),
        callout('<p><strong>Notes and action items</strong> from each meeting are recorded in [location] and shared the same day.</p>'),
      ),
    ]),
  ),
  tpl(
    'tpl-onb-delivery',
    'Delivery Timeline',
    'Client-facing timeline from kickoff to launch, with milestone dates and what we need from the client.',
    ONBOARDING,
    buildDoc('Delivery Timeline', 'classic', [
      cover('Delivery Timeline', 'WEBSITE PROJECT', '[Client name]'),
      content(
        rich(
          '<p>Here is how the project runs from kickoff to launch, and what we need from you along the way. Dates are targets — we confirm each one at the check-ins.</p>',
        ),
        kv([
          ['Client', '[Client name]'],
          ['Project start', '[Start date]'],
          ['Target launch', '[Launch date]'],
          ['Delivery window', '[Weeks]'],
        ]),
        heading(2, 'Milestones'),
        table(
          ['Milestone', 'Target date', 'Owner'],
          [
            ['Kickoff meeting', '[Date]', 'Both teams'],
            ['Requirements signed off', '[Date]', 'Your team'],
            ['Project plan approved', '[Date]', 'Your team'],
            ['Designs approved', '[Date]', 'Your team'],
            ['Site built on a preview link', '[Date]', 'ByteFlow'],
            ['Pre-launch review', '[Date]', 'Both teams'],
            ['Launch', '[Date]', 'Both teams'],
          ],
        ),
      ),
      content(
        heading(2, 'What we need from you'),
        table(
          ['Item', 'Needed by', 'Notes'],
          [
            ['Logo, brand colors and fonts', '[Date]', '[Notes]'],
            ['Page content (text)', '[Date]', '[Notes]'],
            ['Photos and video', '[Date]', '[Notes]'],
            ['Domain and DNS access', '[Date]', '[Notes]'],
            ['Access to existing tools (forms, analytics, email)', '[Date]', '[Notes]'],
          ],
        ),
        callout(
          '<p><strong>Keeping to the date:</strong> launch depends on content and approvals arriving on time. If something slips, we flag it straight away and agree a new date together.</p>',
        ),
      ),
      closing(rich('<p>We’re glad to be working with you.</p>'), rich(CONTACT)),
    ]),
  ),
];

export function getBuiltInTemplate(id_: string): DocTemplate | undefined {
  return BUILT_IN_TEMPLATES.find((t) => t.id === id_);
}
