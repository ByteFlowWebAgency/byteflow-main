# RECON-ONBOARDING.md: client onboarding app, phase 2 (recon, read-only)

- **Date:** 2026-11-27
- **Branch:** `feat/onboarding-app`, created from `origin/dev` @ `869f106` (there is no local `dev` branch).
- **Scope:** answers the eight questions in `ONBOARD-02-RECON.md`, then proposes the entity design, the route/folder layout, and risks. No application code was changed.

**Citation convention**

| Form | Means |
| --- | --- |
| `path:line` | Working tree, which is identical to `origin/dev` @ `869f106`. |
| `main:path:line` | Local `main` @ `ca8e167` (= `origin/main`). |
| `<sha>:path:line` | A file that exists only in git history. |
| **unknown** | Could not be determined from source; the reason is given. |

---

## 0. Summary

**No stop condition triggered.**

| Stop condition | Result |
| --- | --- |
| Storage cannot take new entities without changing CRM/budgets | **No.** It is additive: one union member plus two typed map entries, and the route is reused (§Q2). |
| Documents can only be created through a UI-only flow | **No.** Existing non-React functions create a document, and Site Audit already does it outside the builder UI (§Q4.3). It must run in the browser, because the editor reads only localStorage. |
| A new database or a client-side Supabase key would be needed | **No.** New tables go in the same Supabase project. The browser never gets a key (§Q6, §Q7). |

**Biggest surprises.** Each is detailed below and listed in §C.

1. **Supabase migrations are tracked in git.** `CLAUDE.md` says otherwise. `.gitignore:45-52` re-includes `supabase/migrations/*.sql`.
2. **Documents do not show under a client in the CRM.** The link exists only at the data level. The meetings feature reads it; no CRM view does. Phase 6's gate assumes they show.
3. **The Document Builder has 4 template categories and 16 templates, not 13 categories.** It has no merge fields and no per-client themes.
4. **Middleware does not gate `/api/*`.** Each API route gates itself.
5. **`main` and `dev` have diverged.**
   - The Docker/Caddy/compose-Postgres/`migrations/001` work is only on `main`.
   - `PROGRESS.md` and `RECON.md` were deleted on `dev`.
   - The compose Postgres container is not used by the app at all.
6. **No `--bf-*` font-size or spacing tokens exist.** Phase 4's gate asks for them.

**Decisions only Tyrone can make** are collected in §G.

---

## 0.1 Branch situation

- **Divergence.** `main` and `origin/dev` split at `c029d50` (Release v1.3.0).
  - **main only (7 commits):** `e7afbdf` docker + caddy, `e63bfc3` postgres service, `6ece1ce`, `894a3de` Tailscale port, `fb3d3a4`, `5e80076` dev postgres + `migrations/001_initial_schema.sql`, `ca8e167` `scripts/migrate-dev.sh`.
  - **dev only (4 commits):** `8e05340` site-audit microservice + Docker stack, `17b79c7` "remove stray working notes", `869f106` Render Blueprint, `47cc620` back-merge.
- **Files that differ** (`git diff --stat origin/dev main`): `Dockerfile`, `docker-compose.yml`, `docker-compose.dev.yml`, `Caddyfile`, `migrations/001_initial_schema.sql`, `scripts/migrate-dev.sh`, `PROGRESS.md`, `RECON.md`, `.env.example`, `.gitignore`, `render.yaml`.
- **Under `src/`, only `dev` has additions.** These are 10 site-audit files (the page, `SiteAuditApp`, `src/lib/audit-service/*`, `src/app/api/audit/route.ts`, plus small hub and header edits; `git diff --stat main -- src`). `main` has no `src/` changes of its own.
- **`supabase/migrations/` is identical on both branches** (`git diff HEAD main -- supabase/` is empty).
- **`PROGRESS.md` and `RECON.md` exist only on `main`.** `17b79c7` deleted them on dev. This recon reads them with `git show main:…` and does not recreate them.
- **Baseline checks** on the untouched branch, before any change:
  - `npm run lint`: clean.
  - `npx tsc --noEmit`: clean.
  - `npm run build`: compiles and typechecks, then fails in "Collecting page data" with `CONTENTFUL_ACCESS_TOKEN must be set` from `/work/case-studies/[slug]` `generateStaticParams`. This is environmental: the checkout has no `.env.local`. CI injects the Contentful secrets (`.github/workflows/ci.yml:65-69`).

---

## Q1. CRM client

- **Organization shape** (`src/lib/crm/types.ts:12-19`): `id`, `name`, `website?`, `orgType?` (free text), `notes?`, `createdAt`. That is the whole record.
- **Contacts** link to an organization through `organizationId?` (`types.ts:21-35`) and carry `email?`, `phone?`, `role?`, `source` and `referredByContactId?`.
- **Deals** link through `organizationId?` and `primaryContactId?` (`types.ts:46-62`) and carry `stage`, `services?: string[]` (`types.ts:53`) and `estimatedValue?`.
- **What onboarding would read:**
  - from the organization: `name`, `website`, `orgType`, `notes`;
  - from its contacts (by `organizationId`): name, email, phone, role;
  - from its deals: title, stage, services.
  - There is an existing reference helper (`src/lib/crm/references.ts:34-42`) and an existing contact/email readiness check (`src/lib/meetings/readiness.ts:48-110`).
- **No brand data.** There is no logo, colour, font or theme field. `website` is the only brand-adjacent field (`types.ts:15`).
- **No client vs prospect flag on Organization.** The closest notions are:
  - `Deal.stage === 'won'` (`types.ts:43`);
  - the contact source `'existing-client'` (`types.ts:9`).
  - Any org can be onboarded. Whether to require or suggest a won deal is a UX choice for phase 4, not a data constraint.
- **The CRM holds no start date and no delivery window** (`types.ts:12-62`). Both must live on the onboarding.

## Q2. Storage layer: cheapest correct way to add entities

**How the layer works:**
- `EntityName` (`src/lib/internal-tools/storage/types.ts:6-13`) is also the **table name**: `server.ts` calls `.from(entity)` at `:123,135,144,156,162`.
- **TypeScript enforces completeness.** Two maps are typed `Record<EntityName, …>`, so a new entity fails `tsc` until it has an entry in both:
  - `extractColumns` (`server.ts:70-105`);
  - `validators` (`validate.ts:56-166`).
- Every write goes through `toRow` (`server.ts:107-119`): `{ id, ...extractColumns, data: payload, updated_at: now, created_at }`, then a whole-row upsert on `id` (`server.ts:143-146, 150-159`).
- **Validation is structural only** (`validate.ts:1-4`). Enum checks have precedent: meetings `matchSource` (`validate.ts:120-122`) and budgets `kind` (`validate.ts:143-145`).
- **Every route runs the same checks in the same order** (`apiHandlers.ts:1-4, 28-41`): session (401) → configured (501) → validation (400 `VALIDATION`) → query (502 `UPSTREAM`). The response envelope is `{ data } | { error: { code, message } }` (`types.ts:40-53`).
- **The client store is generic.** `createStore<T>(entity)` (`client.ts:65-100`) routes `budgets` to `/api/budgets` and **every other entity** to `/api/crm/<entity>` (`client.ts:25-27`).
- **`CRM_ENTITIES`** (`types.ts:15-22`) is read only by `isCrmEntity` (`types.ts:26-28`), which is used only by the two CRM routes (`src/app/api/crm/[entity]/route.ts:22,28,34`; `[id]/route.ts:21,27`).
  - Verified by grep over `src/`.
  - `meetings` and `documents` are already in it and are not fetched by `CrmProvider` (`src/components/crm/CrmContext.tsx:24-29, 77-82`). Adding entities there changes no CRM screen.

**Recommendation: share `/api/crm/[entity]`.** Add the three entities to `EntityName` and `CRM_ENTITIES`.
- This follows the precedent set when `meetings` and `documents` were added the same way.
- It needs **zero new route files** and **no change to `client.ts`**.
- **Rejected alternative:** own `/api/onboarding/[entity]` routes. That means two route files duplicating `src/app/api/crm/[entity]/*` plus a new branch in `client.ts:25-27`. It is cosmetically cleaner but a second way of doing the same thing (`CLAUDE.md`: "don't invent a second one").
- **Bespoke operations** in later phases, such as a server-stamped plan approval, get their own routes under `src/app/api/onboarding/…`, and each **must call the session gate itself** (§Q6).

**Files phase 3 changes:** listed in §E.
- **Unchanged:** `client.ts`, `apiHandlers.ts`, both CRM route files, `src/middleware.ts`.

**Known limits:**
- `listEntities` has no filter. It returns every row's `data`, ordered by `created_at` (`server.ts:121-128`). Listing `workflow_items` returns the items of **all** onboardings, which the client filters. That is fine at tens of clients × ~20 items. A filtered read like `listDocumentSummaries` (`server.ts:200-212`) can be added if it grows.
- Upsert overwrites the whole row. Regenerating items must therefore **never re-send existing items** (§D.4).
- The installed postgrest-js 2.110.3 supports `upsert(…, { onConflict, ignoreDuplicates: true })`, i.e. `ON CONFLICT DO NOTHING` (`node_modules/@supabase/postgrest-js/dist/index.d.cts:4443-4454`). That is available if phase 5 wants an atomic insert-if-absent.

## Q3. Migrations

**Inventory**

| File | Tracked | Creates | RLS | Policies | Grants |
| --- | --- | --- | --- | --- | --- |
| `supabase/migrations/20260713123007_initial_crm_budget_schema.sql` | yes | organizations, contacts, deals, activities, budgets | on (`:71-75` of the file) | none | `grant all … to service_role; revoke all … from anon, authenticated` |
| `supabase/migrations/20260713180000_internal_auth.sql` | yes | internal_users + function (later dropped) | on | none | yes |
| `supabase/migrations/20260713190000_supabase_auth_internal.sql` | yes | drops the above; trigger `enforce_internal_email_domain` on `auth.users` (`:20-37`) | n/a | none | n/a |
| `supabase/migrations/20260715180000_google_calendar_and_meetings.sql` | yes | google_calendar_tokens, meetings | on | none | yes |
| `supabase/migrations/20260715200000_documents.sql` | yes | documents (`:13-27`) | on (`:32`) | none | yes (`:36-37`) |
| `main:migrations/001_initial_schema.sql` | main only (`5e80076`) | the same 8 tables | **no** | **no** | **no** |

**The five Supabase migrations are tracked**, not ignored:
- `.gitignore:45-52` ignores `supabase/*`, re-includes `supabase/migrations/`, ignores everything inside it, then re-includes `supabase/migrations/*.sql`.
- `git ls-files supabase/` lists all five on HEAD; `git ls-tree -r main supabase/` lists them on main.
- Only `supabase/config.toml` and local state are ignored (`git check-ignore -v supabase/config.toml` → `.gitignore:49`).
- **`CLAUDE.md`'s "`supabase/` is gitignored … not tracked" is stale**, as is `main:RECON.md:44-45`.

**`main:migrations/001_initial_schema.sql` is plain Postgres, not the same schema.** It has the same 8 table names, columns and types, but:
- **no RLS, no grants/revokes, no indexes**;
- default `NO ACTION` foreign keys instead of `on delete set null` (e.g. `main:migrations/001_initial_schema.sql:20`, compared with `supabase/migrations/20260715200000_documents.sql:20`);
- no FK from `google_calendar_tokens.user_id` to `auth.users`;
- `DEFAULT gen_random_uuid()` on ids;
- plain `CREATE TABLE`, so it cannot be re-run.
- It references no `auth` schema and no `anon`/`service_role` roles.

**`main:scripts/migrate-dev.sh`:**
- It sources `.env.dev` (`:2-4`), then pipes each `migrations/*.sql` file (`:6`) into `docker compose -f docker-compose.dev.yml exec -T db psql …` (`:8`). That targets the `postgres:18-alpine` `db` service (`main:docker-compose.dev.yml:4-12`).
- It never reads `supabase/migrations/` and keeps no migration history.
- The only reference to it is `main:package.json:13` (`db:migrate:dev`). No README, CI or doc mentions it.
- **It is not a supported path for the app's data.** That database is never read by the app (§Q7).

**The documented path is the Supabase CLI.** Every Supabase migration header says to apply it with `supabase db push` and never to paste it into the dashboard SQL editor:
- `supabase/migrations/20260713123007_initial_crm_budget_schema.sql:2-5`;
- `supabase/migrations/20260715200000_documents.sql:2`.

How earlier tables reached the live project:
- Calendar, meetings and documents were "applied to the live project (over the `aws-1` session pooler …)" (`main:PROGRESS.md:20-22`).
- CRM and budgets went through `supabase db push --db-url` (`da80680:docs/phase5/HANDOFF.md:11-18`; docs/ exists only in history now).

**The 42501 check** (`main:PROGRESS.md:20-22`): "Verified `service_role` reads both new tables and `anon` is blocked with `42501`."
- The exact command was never committed: **unknown**.
- The 42501 comes from the `revoke … from anon` grant block, not from RLS. With RLS on, zero policies and no revoke, an anon read returns `200 []`.
- So phase 3 must also prove "RLS on, zero policies" directly, with `pg_tables.rowsecurity` and `pg_policies` (see the recommendation below).

**Recommendation: one approach.**

Add one tracked file, `supabase/migrations/<UTC timestamp>_onboarding.sql`, in the existing style:
- `create table if not exists` for each table;
- `alter table … enable row level security`, with **no** policies;
- `grant all … to service_role; revoke all … from anon, authenticated`. The grant is mandatory: without it even the service-role key gets "permission denied" (`supabase/migrations/20260715200000_documents.sql:34-37`).

Test it on a **local Supabase stack** (`supabase start`). That stack replays every tracked migration, including the domain trigger, and has real `anon`/`service_role` roles, so a 42501 check is faithful. Apply it to live **only** with Tyrone's go-ahead: `supabase migration list` first to check drift, then `supabase db push`.

**History note:** a plain linked push has never worked in this repo; `supabase link` failed on a token from the wrong account (`c4a5291:docs/phase5/DISCOVERY.md:84-93`). Expect `supabase db push --db-url <session pooler>`, as in `da80680:docs/phase5/HANDOFF.md:11-17`, unless the token is fixed.

**What it costs:**
- **Supabase CLI:** not installed on this machine (`supabase: command not found`). Docker 29.7.2 is installed.
- **`supabase/config.toml`:** must be recreated with `supabase init` or restored from history (`d8bcc92:supabase/config.toml`).
- **Local `.env.local`:** must point at the local stack.
- **A Supabase access token** from the owning account, for any drift check or push to live. Only Tyrone can provide or run this.
- **Nothing from `main` is needed.**

**Rejected options:**

| Option | Why rejected |
| --- | --- |
| `migrations/` + `migrate-dev.sh` | It targets a database the app cannot reach, has no RLS or role semantics, and is a second schema source that already diverges. |
| Dashboard SQL editor | Forbidden by every migration header. |
| Writing each migration twice | Guaranteed drift. |

## Q4. Documents

**Q4.1 Storage.** There are two stores.

- **Browser localStorage is the editing store.**
  - Key `bf-docs:<id>` (`src/lib/document-builder/storage.ts:23`); CRUD at `storage.ts:278-334`.
  - The editor loads **only** from it (`src/components/internal-tools/document-builder/DocumentEditorApp.tsx:41-45`).
- **The Supabase `documents` table is a shared mirror.**
  - Defined in `supabase/migrations/20260715200000_documents.sql:9-27`. Its `id` equals the localStorage id.
  - It is a registered entity (`storage/types.ts:12,21`) served by `/api/crm/documents`, plus a summary route that never reads `data` (`src/app/api/documents/summaries/route.ts:15-37` → `server.ts:200-212`).
- **When sync happens:**
  - **Up** on every editor autosave, fire-and-forget (`DocumentEditorApp.tsx:62`).
  - **Up** on create (`DocumentsListApp.tsx:110`).
  - **Both ways** only when the documents list page mounts (`DocumentsListApp.tsx:68-80`; `src/lib/document-builder/sync.ts:97-140`).
  - The rule is last-writer-wins on `updatedAt` strings (`sync.ts:113,122`).
- **Delete:** deletes locally, then calls `DELETE /api/crm/documents/<id>` (`DocumentsListApp.tsx:267-283`; `sync.ts:81-94`). There are no tombstones.

**Q4.2 How the UI creates a document from a template.**
1. `TemplateChooser` groups templates by `category` (`TemplateChooser.tsx:50-58`).
2. Clicking a template runs `instantiateTemplate(t)` (`templateStorage.ts:130-141`): a new id, the name, `themeId`, `templateId`, and pages deep-copied with fresh ids via `clonePageFresh` (`editorState.ts:37-56`).
3. `createFrom` (`DocumentsListApp.tsx:88-112`) then:
   - sets `organizationId`, the name `"<Org> — <template>"` and `coverFields.clientName`, but **only** when the URL has `?forOrg=<uuid>` (`:58-62, 92-105`);
   - runs `saveDoc` (`:106`) → `pushDocumentToServer` (`:110`) → `router.push('/internal/documents/<id>')` (`:111`).
4. A template is a `BuiltDocument` with metadata (`templateTypes.ts:1-17`).
   - Built-in templates are in code (`builtInTemplates.ts:157-515`).
   - Custom templates live in localStorage only (`templateStorage.ts:15`).

**Q4.3 Programmatic creation: yes, client-side, using existing functions.**
- **Precedent** (exists on `dev` only):
  - The **Python audit service** builds a `BuiltDocument` with no builder UI (`wp-audit-service/audit/document_export.py:226`).
  - The browser fetches it through `/api/audit` (`src/lib/audit-service/browser.ts:53`).
  - It then runs `parseDocImport` → `saveDoc` → `pushDocumentToServer` → `router.push` (`SiteAuditApp.tsx:99-114`).
  - So **building** a document needs no browser. Only **persisting it to localStorage and opening it** does.
- **Reusable non-React functions:**
  - `getBuiltInTemplate` / `BUILT_IN_TEMPLATES` (`builtInTemplates.ts:157,517`);
  - `instantiateTemplate` (`templateStorage.ts:130`);
  - `createCoverPage`, `createBlock` and friends (`defaults.ts:25-135`);
  - `validateDocument`, `saveDoc` (`storage.ts:244,308`);
  - `pushDocumentToServer` (`sync.ts:66`).
- **Which parts need a browser:**
  - `saveDoc` needs localStorage (`storage.ts:308-323`).
  - `pushDocumentToServer` makes a relative fetch that needs the session cookie (`sync.ts:53-60`).
  - `storage.ts`, `templateStorage.ts` and `sync.ts` are `'use client'` modules (`storage.ts:9-11`; `templateStorage.ts:1`; `sync.ts:1`).
  - `validateDocument` / `parseDocImport` do **not** need localStorage (`storage.ts:331-334`).
  - Without a DOM, the sanitizer fails closed and strips every tag rather than throwing (`sanitize.ts:114-123`).
- **Server-only creation is possible but not useful.** `PUT /api/crm/documents` exists, but such a document **cannot be opened** at `/internal/documents/<id>` until that browser's list page has synced it down. The editor reads localStorage only (`DocumentEditorApp.tsx:41-45, 71-79`).
- **So phase 6 should create documents in the browser**, from the onboarding page's "Create document" click, by calling these functions the way Site Audit does. That is **not** a UI-only flow (stop condition not triggered), and it forks no builder logic.
- **A created document must have:**
  - a uuid `id` (`validate.ts:177`);
  - a non-empty `name`;
  - a non-empty `themeId`;
  - ISO `createdAt` / `updatedAt` (`validate.ts:129-135`);
  - known page and block kinds only, because one unknown kind makes the client reject the whole document (`storage.ts:128-130, 203-205, 250-253`);
  - a uuid `organizationId`, or it is silently dropped (`storage.ts:269-270`);
  - a cover page only at index 0 (`editorState.ts:78-92`).

**Q4.4 The document → client link.**
- **The link:** `BuiltDocument.organizationId?` (`src/lib/document-builder/types.ts:174-179`), mirrored to `documents.organization_id` with `on delete set null` (`supabase/migrations/20260715200000_documents.sql:17-20`; extraction at `server.ts:96-99`).
- **Where a new link is created:** only in `createFrom` via `?forOrg`, which is reached from the meetings dialog (`MeetingDialog.tsx:86, 193-197`).
- **Where an existing link is copied:**
  - Duplicate (`DocumentsListApp.tsx:114-125`, which spreads the source);
  - Import JSON (`:127-140` → `storage.ts:269-270`, including template-wrapped files, `storage.ts:360-363`);
  - sync download (`sync.ts:120-132`).
  - `instantiateTemplate` drops it (`templateStorage.ts:130-141`).
- **The editor cannot view or change it** (`editorState.ts:18-34`), and no UI can unlink a document.
- **Where it is read:** **only** by the meetings feature, through `listDocumentSummaries` → `resolveMeetings`. That drives the "Ready" badge and the "Documents for this client" links (`src/lib/meetings/resolve.ts:112-128, 220`; `MeetingDialog.tsx:154-164`).
- **The CRM UI shows no documents.** `OrganizationDetail` renders only Contacts and Deals (`src/components/crm/OrganizationsView.tsx:377-421`), and `organizationReferences` covers only contacts and deals (`src/lib/crm/references.ts:34-42`).
- **`main:PROGRESS.md:12,133-139`** ("documents linked to CRM clients") is true **at the data level only**. Its "deliberately not delete-propagating" (`main:PROGRESS.md:141-143`) is out of date (`sync.ts:81-94`).
- Both refutation-checked; see §B.

**Q4.5 Template categories.** There are **4 in code, plus "Start"/Blank** hard-coded in the chooser (`TemplateChooser.tsx:107-116`). There are **16** built-in templates. Categories are free-text strings (`templateTypes.ts:12-13`), and custom templates can add arbitrary groups (`templateTypes.ts:51`; `TemplateChooser.tsx:50-58`).

Where "13" comes from: commit `bea0e8a` ("template system — 13 built-ins … (Blank + 12) across 5 categories"). That is **13 templates including Blank**, across 5 headings including Start. It was never 13 categories, and the count has since grown to 16.

| Category (`builtInTemplates.ts`) | Templates |
| --- | --- |
| `Sales & Pitch` (`:81`) | One-Pager, Proposal — Full Design, Executive Pitch, Case Study, Proposal — Standard, Proposal — Retainer, Proposal — Dark Pitch |
| `Scoping & Delivery` (`:82`) | Scope Memo (`tpl-scope-memo`, `:309`), Project Overview (`tpl-project-overview`, `:331`), Migration Plan (`:353`), Meeting Brief (`tpl-meeting-brief`, `:376`) |
| `Diagnostic & Reporting` (`:83`) | Site Audit — Full Design, Local SEO Snapshot (`:411`), Monthly Client Report |
| `Client-Facing Extras` (`:84`) | Thank You / Onboarding Packet (`tpl-onboarding`, `:466`), Partnership Summary (Renewal) |

Closest fits, a suggestion for phase 6 to confirm:

| Onboarding document | Closest template | Note |
| --- | --- | --- |
| Requirements | `tpl-scope-memo` | Deliverables table plus "Out of scope" |
| Planning | `tpl-project-overview` | Goal / Timeline / Point of contact |
| Meeting timeline | `tpl-meeting-brief` | |
| Delivery timeline | `tpl-onboarding` | Week-by-week list plus a contact table |
| SEO plan | none | `tpl-audit-local-seo` is an audit, not a plan |

**Q4.6 Pre-fill.** There is **no merge-field mechanism**. Placeholders are literal `[bracketed]` text (`builtInTemplates.ts:7-8`).
- **Structured slots:**
  - `coverFields.clientName` (`types.ts:138`), which is the only one existing code fills;
  - the cover `date`, which renders only if it is `YYYY-MM-DD` (`src/lib/internal-tools/format.ts:23-35`).
- **Everything else** is a free-text block or table cell. Filling it means matching by label (e.g. a key/value row labelled "Timeline"), because row ids are regenerated on each instantiation (`editorState.ts:40-45`).

**Q4.7 Themes.** There is **no per-client theme**.
- Themes are built-in (`classic`, `dark`; `builtInThemes.ts:13-15, 36-38, 52`) or custom ones in browser localStorage (`bf-themes:`, `themeStorage.ts:8-13`), with no server table.
- `Organization` has no theme field (`src/lib/crm/types.ts:12-19`).
- A document carries `themeId`, default `'classic'` (`storage.ts:261`; `defaults.ts:132`). A missing theme resolves to Classic (`themeStorage.ts:63-67`).

**Q4.8 Delete.**
- Deletes the local key (`storage.ts:325-329`), then hard-deletes the server row (`server.ts:161-164`).
- **The document can come back** from any other browser that still holds a local copy (`sync.ts:110-117`).
- Nothing else references a document id (`templateId` is informational).

## Q5. Hub and UI

- **Hub registration:**
  - Hard-coded `<HubTile>` JSX in three `<section>` groups (`src/app/internal/(protected)/page.tsx:45-115`): **Pipeline** (CRM, Budgets), **Client deliverables** (Documents, Presentations, Site Audit), **Brand system** (Document Themes, Backgrounds). Meetings is the left column (`:34-42`).
  - Tile props: `title`, `description`, `monogram`, `href` (`src/components/internal-tools/HubTile.tsx:4-10`).
  - A **second registration** is needed in the header's `TOOLS` array (`src/components/internal-tools/InternalHeader.tsx:10-18`).
  - **Proposed:** an "Onboarding" tile under **Pipeline**, after Budgets, monogram `On`, plus a `TOOLS` entry.
- **Layout:**
  - `(protected)/layout.tsx:20-50` wraps every tool in `.bfScope` + shell, a pre-paint chrome-mode script, `InternalHeader`, `CrmProvider` → `BudgetsProvider` → children, and `InternalFooter`. It imports `tokens.css` (`:6`).
  - **An onboarding page gets `useCrm()` for free:** organizations, contacts, deals, and `saveOrganization` (`CrmContext.tsx:31-46, 107-110`).
  - Onboarding data must **not** be added to `CrmProvider`, because every protected page would then fetch it.
- **Tokens** (`src/components/internal-tools/tokens.css`, 53 definitions):
  - colours: bg, fg ×4, line ×2, glass ×2, accent / violet / cyan with soft variants, `error`, `warning`;
  - fonts: display, body, mono;
  - focus: ring, offset;
  - radius: `sm` 8, `md` 12, `lg` 16;
  - shell: header/footer bg;
  - paper ×7, gradients ×2.
  - **There are no spacing, font-size, weight, shadow, success or info tokens.** Every module uses raw px for size and spacing (e.g. `src/components/crm/CrmApp.module.css:24-36`).
  - **Dark/light:** dark is the default on `.bfScope`; light is `html[data-bf-chrome='light'] .bfScope` (`tokens.css:110-203`). The attribute is set before paint from `localStorage['bf-app-dark-mode']` (`layout.tsx:35-40`). There is no `prefers-color-scheme`.
- **Closest tool to copy: CRM.**
  - `DealForm` has a pick-or-create organization control (`PickerOrCreate`, `src/components/crm/DealForm.tsx:15-79, 194-200`), a checkbox group in a fieldset with a legend (`:251-267`), and `DatePicker` (`:286-292`).
  - `CrmApp.module.css` has the field, label, input, check-group, form-error, button, state-box and table classes (`:45-96, 176-213, 594-704`).
  - Loading and error states use `role=status` / `role=alert` with Retry (`CrmApp.tsx:95-107`).
  - API errors arrive as a `StorageError` message (`client.ts:13-23`) and are shown in a `formError` with `role=alert`, keeping the form open (`OrganizationsView.tsx:150-153, 215-219`).
- **Badges:** the only badge recipe that works in both modes is the meetings outline badge: a token colour, a `currentColor` border, and a glyph plus a word (`src/components/internal-tools/meetings/meetings.module.css:7-34`; `DocStatusBadge.tsx:8-38`). **Proposed** for mode and status badges:

  | Badge | Token |
  | --- | --- |
  | automated | `--bf-color-cyan-soft` |
  | assisted | `--bf-color-violet-soft` |
  | manual | `--bf-color-fg-dim` |
  | done | cyan-soft |
  | in progress | accent-soft |
  | not started | fg-dim |

- **Reuse:**
  - `useCrm().saveOrganization` is the CRM create path, used as-is (validation in `validate.ts:57-61` runs server-side on every save).
  - `ConfirmDialog` and `DatePicker` are self-contained.
  - **Copy rather than reuse** `OrgPicker` (`meetings/OrgPicker.tsx`): it hard-codes a meetings-only "leave unmatched" option (`:62-71`) and has no create option.
- **Accessibility patterns in use:**
  - `label htmlFor` everywhere; fieldset + legend for checkbox groups;
  - `:focus-visible` with `--bf-focus-ring`;
  - `role=alert` / `role=status`;
  - `DatePicker` has full keyboard support (`DatePicker.tsx:46-77, 111-139`).
  - The CRM form dialogs lack Escape handling and focus trapping. Do not copy that gap.

## Q6. Auth

- **A new page under `src/app/internal/(protected)/onboarding/`** is gated twice with no special handling:
  - the middleware matcher `/internal/:path*` redirects to `/internal/login` (`src/middleware.ts:53-55, 59-61`);
  - the layout's `getCurrentInternalUser()` check redirects too (`(protected)/layout.tsx:25-28`).
- **A new `/api/...` route is not gated by middleware.** The matcher is `/internal/:path*` only (`src/middleware.ts:59-61`).
  - Routes built on the shared handlers get the gate for free: `gate()` returns 401 `UNAUTHENTICATED` before anything else (`apiHandlers.ts:28-41`). That covers the recommended `/api/crm/[entity]` reuse.
  - **Any bespoke route must call `getCurrentInternalUser()` itself.** The pattern is `src/app/api/documents/summaries/route.ts:16-22`.
  - So the spec's "no special handling needed for either" holds only when the shared handlers are used.
- **The domain restriction is not in middleware.** Middleware only checks that a user exists (`src/middleware.ts:39-42`). `@byteflowsolutions.com` is enforced at account creation:
  - `src/app/api/internal-signup/route.ts:37,45`, via `src/lib/internal-tools/auth/env.ts:17-22`;
  - the DB trigger on `auth.users` (`supabase/migrations/20260713190000_supabase_auth_internal.sql:20-37`).
  - The effect is the same as `CLAUDE.md`'s description, but the mechanism differs.
- **No `NEXT_PUBLIC_SUPABASE_*` variable exists** on either branch. The only hits are the comment forbidding one (`.env.example:9-10`). Auth uses the anon key server-side only (`auth/env.ts:1-15`).

## Q7. Deployment

| Branch | Dockerfile | Compose | Other |
| --- | --- | --- | --- |
| `main` | node:20-alpine standalone with Contentful build args | `app`, `caddy:2` on 80/443, `db` postgres:18-alpine bound to a Tailscale IP | `Caddyfile` proxies `byteflow.us` → `app:3000` |
| `dev` | node:20-slim with a Contentful fail-fast guard | `audit-service` (Python) + `web`; **no db, no caddy** | `render.yaml` (Render Blueprint, `branch: dev`, `autoDeploy: true`) |

Citations for the table:
- main: `main:Dockerfile:11-16, 37`; `main:docker-compose.yml:4-38`; `main:Caddyfile:1-3`.
- dev: `Dockerfile:23-36`; `docker-compose.yml:15-63`; `render.yaml:22-79`.

**Nothing in the app uses the compose `db` container.**
- There is no Postgres driver in `package.json:16-37` on either branch. Dependencies are identical, and `package-lock.json` has no `pg`.
- `git grep` on both branches for `DATABASE_URL`, `POSTGRES_`, `pg`, `drizzle`, `prisma`, `kysely` and `postgres://` hits only `main:docker-compose.yml:32-34` and `main:scripts/migrate-dev.sh:8`.
- All data goes through supabase-js (PostgREST over HTTP) with `SUPABASE_URL` + the service-role key (`src/lib/internal-tools/storage/server.ts:22-46`). Auth goes through `@supabase/ssr` (`src/middleware.ts:2,25`).
- Neither compose file runs PostgREST or GoTrue, so `SUPABASE_URL` always points outside the stack.

**What source cannot tell:**
- whether the prod `db` container is running or holds data;
- whether anything outside the repo uses it over Tailscale;
- **which deploy target is live** (droplet + Caddy from `main`, or Render from `dev`).
- `CLAUDE.md` says droplet; `render.yaml` says Render auto-deploys `dev`. Whether that Blueprint is connected is **unknown**.

**CI** (`.github/workflows/ci.yml`, identical on both branches):
- runs lint, `tsc` and build, with no tests and no migrations;
- triggers on pushes to `main`/`develop` and PRs into `main` (`:3-7`);
- **never runs for `dev`.**

## Q8. Existing behavior to protect

**Things the onboarding work could break (and must not):**
1. **The CRM delete flow** (`CrmContext.tsx:129-148`) deletes the organization row last.
   - Any FK from a new table to `organizations` with `on delete restrict` / `no action` would make CRM deletes fail with a 502.
   - The new FK must be `cascade` or `set null` (§D.3).
2. **Typed entity maps:** a new `EntityName` must get `extractColumns` and `validators` entries (`server.ts:70`; `validate.ts:56`). `tsc` enforces this.
3. **`CrmProvider` loads exactly 4 entities** (`CrmContext.tsx:24-29`). Do not add onboarding data there.
4. **Backup is hard-coded.**
   - `ENTITY_ORDER`, `ADDED_AFTER_V1` and `RestoreCounts` (`src/lib/internal-tools/storage/backup.ts:18-32, 57-64, 119-126`).
   - The restore total message (`src/components/crm/BackupControls.tsx:119`).
   - New entities are left out unless these are updated (§G.4). Old backup files must keep restoring; `ADDED_AFTER_V1` exists for exactly that.
5. **The meetings "Ready" badge** flips as soon as **any** document is linked to the org (`src/lib/meetings/resolve.ts:220`). Phase 6 documents will flip it, placeholders and all.
6. **Every synced document is copied into every browser's localStorage** on list mount, against a budget of roughly 5 MB (`DocumentsListApp.tsx:27`; `sync.ts:119-137`). Keep generated documents few and created on click only.
7. **The hub is designed to fit one screen** (`page.tsx:15-17`). The header nav does not wrap and only scrolls at ≤720px (`InternalShell.module.css:79-88, 211-217`). An eighth link at mid widths is **unknown** until rendered (phase 4 gate checks 1440/1280/700).
8. **Global CSS:**
   - `.bfScope select` overrides a single-class `.select` (`tokens.css:67-77`);
   - `globals.css` resets lists and margins.
9. **`OrgPicker` is shared with the meetings dialog.** Don't modify it.
10. **Copying `CrmApp.module.css` brings its light-mode literals along:**
    - white disabled-button text (`CrmApp.module.css:93`);
    - literal error tints (`:187, 206-207`).
    - Replace them with tokens in the copy.

**Pre-existing defects found.** Not caused by and not fixed by this work. Recorded so later phases don't trip on them.

| # | Defect | Evidence |
| --- | --- | --- |
| P1 | After an org is deleted, its documents keep the stale `organizationId` in their JSON. The FK nulls only the column. The next push re-extracts the id, violates the FK and fails, and the editor ignores the failure. | `CrmContext.tsx:129-148`; `server.ts:96-99, 107-118`; `DocumentEditorApp.tsx:62`. Refutation result in §B. |
| P2 | Sync compares the server's write time (`updated_at: now`) with the client's `updatedAt`. | `server.ts:108-113`; `sync.ts:113,122` |
| P3 | Backup skips documents, despite the comment saying it covers them. | `backup.ts:18-25` vs `server.ts:187-188` |
| P4 | Deleted documents come back from other browsers (no tombstones). | `sync.ts:110-117` |
| P5 | `dev`'s `.gitignore` does not ignore `.env` or `.env.dev`; `main`'s compose and script use them for secrets. **A real `.env` with Supabase keys appeared untracked in this checkout during the recon**, at 19:04 local time, written outside this session's tools. It shows as `?? .env`, so `git add -A` would commit it. | `git check-ignore` printed nothing for either; `main:.gitignore:30-33`; `git status --short` |
| P8 | A plaintext seed password for the legacy `internal_users` admin is still in git history. It is reachable from `main`, `origin/dev` and six other remote branches. The table was later dropped, so the credential is probably dead, unless that password is reused elsewhere. The value is deliberately not reproduced here. | `c4a5291:supabase/migrations/20260713180000_internal_auth.sql:73`; dropped by `supabase/migrations/20260713190000_supabase_auth_internal.sql:13-14`; `git branch -a --contains c4a5291` |
| P6 | CI does not run on `dev`. | `ci.yml:3-7` |
| P7 | The light-mode focus ring stays `#22d3ee`, about 1.6:1 against `#eef0f7`. | `tokens.css:157`, agent calculation |

---

## B. Refutation attempts on the highest-stakes claims

Two independent agents each tried to refute one claim set from source, without seeing the recon author's conclusions. Below are their verdicts and the corrections they forced, all applied above.

### B.1 How documents link to clients, and whether documents can be created programmatically

| Claim | Verdict | What changed |
| --- | --- | --- |
| C1: the link is `organizationId` ↔ `documents.organization_id`, set only via `?forOrg` | **Partly refuted** | `?forOrg` is the only path that **creates** a link. Duplicate, Import JSON (including template-wrapped files) and sync download **copy** existing links (`DocumentsListApp.tsx:114-140`; `storage.ts:269-270, 360-363`; `sync.ts:120-132`). §Q4.4 corrected. |
| C2: the CRM UI shows no documents; only meetings reads the link | **Survives** | Searched every file under `src/components/crm` and `crm/page.tsx`. `OrganizationsView.tsx:367-433`, `references.ts:29-42` and the CSV/backup paths have no documents. Readers are `resolve.ts:118-128` → meetings UI only. |
| C3: client-side programmatic creation, with Site Audit as precedent | **Partly refuted (details)** | The Python service builds the document (`wp-audit-service/audit/document_export.py:226`); the browser only persists and opens it. The sanitizer fails closed without a DOM. §Q4.3 corrected. The core claim holds: no UI components are needed. |
| C4: a server-only document can't be opened until list-page sync | **Survives** | The only `syncDocuments` caller is `DocumentsListApp.tsx:68-80`; there is no global sync. Added nuance: a server row that fails `validateDocument` can **never** be opened in any browser (`sync.ts:131`). |
| C5: after an org is deleted, its documents' pushes fail the FK forever | **Survives** | Nothing clears or repairs a stale `organizationId`: not `CrmContext.tsx:129-148`, not `storage.ts:269-270`, not `validate.ts:131`, not `server.ts:96-99`, not `sync.ts:53-60`, and no trigger. Org-existence repair exists only for meetings (`resolve.ts:94-96, 130-131`). The failure becomes a 502 (`apiHandlers.ts:43-49, 90-95`) and is silent in the editor. **Defect P1 confirmed, and it drives §D.3.** |
| C6: 4 categories, 16 templates, no merge fields | **Survives** | "13" traced to commit `bea0e8a`: 13 templates including Blank, across 5 headings. §Q4.5 updated. |
| C7: no per-client theme | **Survives** | No theme reference in CRM, meetings or migrations. Custom themes are per-browser (`themeStorage.ts:13, 63-67`). |

### B.2 Which migration path is real

| Claim | Verdict | What changed |
| --- | --- | --- |
| M1: `supabase/migrations/*.sql` are tracked on both branches | **Survives** | History: untracked in `9063fb9`/`4a260fd` (Jul 14), re-tracked with the re-include rules in `8ee921e` (Jul 17). On `main` the rules sit at `.gitignore:46-53`. The stale "gitignored" text is in `main:RECON.md:44-45, 376-377`, written before the re-track. |
| M2: the Supabase CLI is the documented path; CI applies nothing | **Survives with caveats** | Only 4 of 5 headers forbid the dashboard (`documents.sql:2` says only "Apply with `supabase db push`"). A plain **linked** `supabase db push` has never worked here: `supabase link` failed on a token from the wrong account (`c4a5291:docs/phase5/DISCOVERY.md:84-93`). The one documented live push used `supabase db push --db-url` over the session pooler (`da80680:docs/phase5/HANDOFF.md:11-17`). Whether the Jul-15 migrations are recorded in the remote history is unverified. |
| M3: `main:migrations/001` is not equivalent | **Survives (understated)** | Plain postgres:18 has no `anon`/`service_role` roles and no PostgREST, so a 42501 test there is **impossible**, not merely unrepresentative. If 001 was exported from live, its id/data defaults would mean live was edited outside the migrations. Source can't tell. |
| M4: nothing in the app reads the compose db | **Survives** | Enumerated every `process.env`/`os.environ` key in `src/` and `wp-audit-service/`; none is DB-related. The Python service has no database (`wp-audit-service/README.md:12`). Correction: `migrate-dev.sh` targets the **local** `docker-compose.dev.yml` db, not the production one bound to Tailscale. |
| M5: a tracked migration plus a local-stack test fits precedent | **Survives, with a real counter-signal** | `main`'s Docker/Postgres/`migrations/001` commits (Sep 8–11, 2026) are the **newest in the repo**, about 2 months after the last Supabase migration, and the owner wrote them by hand on `main`. No commit, doc or comment states an intent to leave Supabase, and Supabase Auth (`auth.users`) is load-bearing. **The recommendation stands, and the direction question goes to Tyrone (§G.7).**

---

## C. Spec ↔ code contradictions (code wins; the reading taken is stated)

| # | Spec says | Code says | Reading taken |
| --- | --- | --- | --- |
| 1 | `CLAUDE.md`: "`supabase/` is gitignored … migrations there are not tracked" | Tracked (`.gitignore:45-52`, `git ls-files`) | New migrations go in tracked `supabase/migrations/` |
| 2 | ONBOARD-01 / phase 6: documents "linked to CRM clients"; phase 6 gate "shows under the client in the CRM" | Linked at the data level only; the CRM UI shows no documents (`OrganizationsView.tsx:377-421`) | The link exists. Showing it in the CRM needs a CRM UI addition, which is Tyrone's call (§G.2) |
| 3 | "13 template categories" | 4 categories plus Start; 16 templates (`builtInTemplates.ts:81-84`) | Use the 4 |
| 4 | Phase 6: "if a theme exists for the client, apply it" | No per-client theme exists (`src/lib/crm/types.ts:12-19`; `themeStorage.ts:8-13`) | Always the default `classic`; no themes created |
| 5 | Phase 4 gate: "No hard-coded colors or font sizes outside `--bf-*` tokens" | No font-size or spacing tokens exist (`tokens.css`, 53 definitions) | Strict on colours (grep-checked). Font sizes and spacing reuse CRM's existing px scale. No new tokens (`CLAUDE.md` rule 5) |
| 6 | `CLAUDE.md`: "Do not overwrite the existing `PROGRESS.md`"; context cites `PROGRESS.md` | `PROGRESS.md` / `RECON.md` exist only on `main` (deleted on dev in `17b79c7`) | Read via `git show main:`; neither is recreated on this branch |
| 7 | Q6: "no special handling needed for either" | Middleware does not cover `/api/*` (`src/middleware.ts:59-61`) | Reuse the shared handlers; bespoke routes must self-gate |
| 8 | `CLAUDE.md`: deployed as Docker + Caddy on a droplet | `dev` has no Caddyfile and deploys via `render.yaml` (`branch: dev`, autoDeploy); Caddy exists on `main` only | Live target unknown (§F) |
| 9 | `CLAUDE.md`: UI under `src/components/internal-tools/<tool>` | CRM, budgets and backgrounds use top-level folders; newer tools follow the convention | Follow `CLAUDE.md` (newer convention) |
| 10 | Master prompt: branch from `dev` | No local `dev` branch | Branched from `origin/dev` @ `869f106`; upstream unset so a push can't target `dev` |
| 11 | `CLAUDE.md` rule 4: auth "gated by `src/middleware.ts` (`@byteflowsolutions.com` accounts only)" | Middleware checks for a session only; the domain is enforced at sign-up plus the DB trigger | Same effect; noted for accuracy |
| 12 | Phase 6: "pre-fill … wherever the template supports it" | No merge fields; structured slots are `coverFields.clientName` and the cover date | Fill structured slots; label-matched rows only where the label is exact; never guess |

---

## D. Proposed entity design

This design follows the existing pattern exactly:
- one table per entity;
- the full JSON in `data jsonb`;
- a few extracted columns, for indexing and constraints only;
- RLS on with zero policies, plus the grant/revoke block;
- served by `/api/crm/[entity]` via `CRM_ENTITIES`.

### D.1 Domain types (`src/lib/onboarding/types.ts`, phase 3)

```ts
export const SERVICE_IDS = ['website', 'seo'] as const;           // labels: "Custom Website", "SEO"
export const TOOL_MODES = ['automated', 'assisted', 'manual'] as const;
export const WORKFLOW_ITEM_KINDS = ['document', 'task', 'meeting'] as const;
export const WORKFLOW_ITEM_STATUSES = ['not-started', 'in-progress', 'done'] as const;
export const ONBOARDING_STATUSES = ['draft', 'active', 'complete'] as const;
export const PLAN_STATUSES = ['draft', 'approved'] as const;
// ToolId comes from the registry in tools.ts (github, contentful, figma, claude-code, vscode, paper, framer).
```

- **Service ids are a static enum.** They do **not** come from the Contentful services list. That list changes at runtime and uses different names ("Custom Development", "SEO & Digital Growth"; `src/lib/internal-tools/serviceOptions.ts:9-34`).

### D.2 Records and tables

**`onboardings`** (one per CRM organization)

```ts
interface Onboarding {
  id: string;                 // uuid
  organizationId: string;     // uuid, required
  services: ServiceId[];      // ≥ 1
  tools: { toolId: ToolId; mode: ToolMode }[]; // mode snapshotted at save, so the record alone determines the plan (phase 7 determinism)
  startDate: string | null;   // YYYY-MM-DD
  deliveryWeeks: number;      // default from a named constant in phase 5 (8)
  status: OnboardingStatus;
  createdAt: string; updatedAt: string;
}
```

Columns:
- `id uuid primary key`
- `organization_id uuid not null unique references organizations(id) on delete cascade` (§D.3)
- `status text not null`
- `created_at`, `updated_at` (`timestamptz not null default now()`)
- `data jsonb not null`

Behaviour:
- **The `unique` makes "one per client" structural.** The UI looks up an existing onboarding by `organizationId` before creating one. A second create surfaces as a 502 `UPSTREAM` with Postgres' message, not as a duplicate.

**`workflow_items`**

```ts
interface WorkflowItem {
  id: string;                 // uuid
  onboardingId: string;       // uuid
  templateKey: string;        // stable key, e.g. "website.requirements.discovery-questionnaire"; plan checklist items use "plan.<toolId>.<action>"
  source: 'template' | 'plan';
  service: ServiceId | null;  // null for plan-derived checklist items
  phase: string; title: string; kind: WorkflowItemKind;
  placeholder: boolean;       // drives the "placeholder" label in the UI (phase 5)
  dueDate: string | null;     // YYYY-MM-DD
  status: WorkflowItemStatus;
  serviceRemoved?: boolean;   // phase 5 flag, never deleted silently
  documentId?: string;        // phase 6; deliberately NOT a column/FK (see below)
  createdAt: string; updatedAt: string;
}
```

Columns:
- `id uuid primary key`
- `onboarding_id uuid not null references onboardings(id) on delete cascade`
- `template_key text not null`
- `status text not null`
- `due_date date`
- `created_at`, `updated_at`, `data jsonb not null`
- `unique (onboarding_id, template_key)`

Behaviour:
- **The unique constraint enforces idempotent generation in the database.** It also serves as the `onboarding_id` index.
- **`documentId` stays JSON-only, with no FK.** A `set null` FK would cause the same stale-JSON violation as defect P1 once the document is deleted. Instead, phase 6 treats a `documentId` that is missing from `/api/documents/summaries` as "no document". That meets the phase 6 gate: deleting the document returns the item to "Create document".

**`setup_plans`** (one per onboarding)

```ts
interface SetupPlan {
  id: string; onboardingId: string;
  status: 'draft' | 'approved';
  steps: PlanStep[];          // phase 7 shape: toolId, action, mode, touches, flags, skipped
  basedOn: string;            // canonical fingerprint of onboarding.tools the plan was built from → invalidation (phase 7)
  approvedBy?: string; approvedAt?: string;
  log: { at: string; event: 'created' | 'edited' | 'approved' | 'invalidated'; actor?: string; detail?: string }[];
  createdAt: string; updatedAt: string;
}
```

Columns:
- `id uuid primary key`
- `onboarding_id uuid not null unique references onboardings(id) on delete cascade`
- `status text not null`
- `created_at`, `updated_at`, `data jsonb not null`

Note for phase 7:
- The generic `PUT` trusts the client's payload, so a client-sent `approvedBy` is self-declared.
- For a trustworthy audit trail, phase 7 should add one bespoke, self-gated route that stamps `approvedBy` and `approvedAt` from the session. That route must store state only.

### D.3 Deleting a CRM client (phase 3, task 5)

**Recommendation:**
- `onboardings.organization_id … on delete cascade`;
- `workflow_items` and `setup_plans` cascade from `onboardings`.
- **Result:** deleting a CRM organization atomically deletes its onboarding, workflow items and plan, leaving **no orphans**.
- **Documents created from the onboarding survive.** Their FK is `set null` (`supabase/migrations/20260715200000_documents.sql:17-20`), so the existing "never destroy the proposal you wrote for them" rule still holds for the artefacts that matter.

**Why not `set null`, the CRM's usual rule** (`src/lib/crm/references.ts:1-3`; `supabase/migrations/20260713123007_initial_crm_budget_schema.sql:77-80`)?
- `toRow` re-extracts `organization_id` from the JSON on every save (`server.ts:107-119`).
- An onboarding whose org was deleted would keep the dead id in `data.organizationId`, and every later save would violate the FK. That is the defect P1 mechanism.
- `organizationId` is required, so the row would become an unsaveable zombie.
- An onboarding has no meaning without its client.

**Why not `restrict`:** it would break the CRM delete flow (§Q8.1).

**Cost of cascade:** the CRM's delete confirmation lists only contacts and deals (`references.ts:34-42`; `CrmContext.tsx:129-148`), so it would not mention the onboarding it is about to delete. This **deviates from the CRM's stated never-cascade contract**, so it needs Tyrone's OK (§G.1). If he prefers no cascade, the fallback is to drop the FK on `organization_id` and show orphaned onboardings as "client deleted" with a delete action.

### D.4 Idempotent generation (input to phase 5)

- **Generation is a pure function:** `(onboarding, templates) → desired items`, each keyed by `templateKey`.
- **On save**, the client lists the onboarding's existing items and sends **only missing keys** via `saveMany`. It never re-sends existing items, because upsert overwrites the whole row and would wipe progress.
- **The database guarantees no duplicates** through `unique (onboarding_id, template_key)`.
- **A removed service never deletes anything.**
  - Its items with progress are flagged `serviceRemoved`.
  - Its untouched `not-started` items may be removed.
  - This is the rule phase 5 defines and documents.
- **Optional:** a server-side insert-if-absent using `ignoreDuplicates` (§Q2) if phase 5 wants atomicity.

## E. Files phase 3 will touch

| File | Change |
| --- | --- |
| `src/lib/internal-tools/storage/types.ts` | Add `'onboardings' \| 'workflow_items' \| 'setup_plans'` to `EntityName` and `CRM_ENTITIES` |
| `src/lib/internal-tools/storage/server.ts` | Three `extractColumns` entries (`organization_id`, `status`; `onboarding_id`, `template_key`, `status`, `due_date`; `onboarding_id`, `status`) |
| `src/lib/internal-tools/storage/validate.ts` | Three validators (structural plus enum checks, matching meetings/budgets precedent) |
| `src/lib/onboarding/types.ts` | **new**: domain types (§D.1, §D.2) |
| `src/lib/onboarding/tools.ts` | **new**: static tool registry; one entry per tool |
| `supabase/migrations/<UTC>_onboarding.sql` | **new**: 3 tables, constraints, indexes, RLS on, zero policies, grant/revoke |
| `src/lib/internal-tools/storage/backup.ts`, `src/components/crm/BackupControls.tsx` | **only if §G.4 = yes**: add to `ENTITY_ORDER`, `ADDED_AFTER_V1`, `RestoreCounts` and the restore total |
| **Unchanged** | `client.ts`, `apiHandlers.ts`, `src/app/api/crm/**`, `src/middleware.ts`, `CrmContext.tsx`, every `.env*` |

## F. Proposed route and folder layout

```
src/app/internal/(protected)/onboarding/
  page.tsx                 server shell (metadata, force-dynamic) → <OnboardingListApp/>: onboardings by client + "Start onboarding"
  new/page.tsx             → <OnboardingApp/> in create mode; optional ?client=<orgId> (mirrors the ?forOrg precedent, DocumentsListApp.tsx:58-62)
  [id]/page.tsx            → <OnboardingApp id/>: steps 1-3 (phase 4), workflow items (phase 5), documents (phase 6), plan (phase 7)

src/components/internal-tools/onboarding/
  OnboardingListApp.tsx, OnboardingApp.tsx ('use client')
  StepClient.tsx, StepServices.tsx, StepTools.tsx
  WorkflowList.tsx (phase 5), PlanReview.tsx (phase 7)
  ModeBadge.tsx, StatusBadge.tsx (DocStatusBadge recipe)
  useOnboardingData.ts     createStore<…>() hooks, scoped to the onboarding pages (NOT in the layout)
  OnboardingApp.module.css (CRM class names, light-mode literals replaced by tokens)

src/lib/onboarding/
  types.ts, tools.ts                     (phase 3)
  templates/website.ts, templates/seo.ts, generate.ts   (phase 5)
  documents.ts                           (phase 6: browser-side create via existing doc-builder functions)
  plan.ts                                (phase 7)

API: /api/crm/onboardings | workflow_items | setup_plans  (shared handlers, gated)
     src/app/api/onboarding/…            only for bespoke ops; each must call getCurrentInternalUser()
Hub: HubTile "Onboarding" (monogram "On") under Pipeline in (protected)/page.tsx, plus an entry in InternalHeader TOOLS
```

## G. Decisions for Tyrone

1. **Cascade on client delete** (§D.3). Recommended: `on delete cascade` from organization → onboarding → items/plan. It deviates from the CRM's never-cascade rule. The alternative is no FK plus visible orphans.
2. **Phase 6 gate "document shows under the client in the CRM."** The CRM shows no documents today. Options:
   - **(a)** allow a small read-only "Documents" list in `OrganizationDetail`, fed by `/api/documents/summaries`;
   - **(b)** drop that gate item and rely on the meetings dialog, which already lists a client's documents.
3. **Phase 4 token gate** (§C.5). Confirm the reading: strict no hard-coded colours, and reuse the existing px scale for sizes and spacing.
4. **Include onboarding entities in the one-click backup?** Recommended yes: additive, and old backups keep restoring via `ADDED_AFTER_V1`. It touches `backup.ts` and the CRM's `BackupControls` message.
5. **Dev database for phase 3.** Install the Supabase CLI, and either allow `supabase init` (recreating the ignored `config.toml`) or restore it from `d8bcc92`. Phase 3's gate needs a running local stack plus a `.env.local` pointing at it.
6. **Which deploy target is live**, and whether `main`'s Docker/Caddy work will be back-merged into `dev`. This affects where the migration ships and when.
7. **Is `main:migrations/` + `migrate-dev.sh` the intended future?** Those Sep-2026 commits are the newest in the repo (§B.2, M5).
   - If **no**: the onboarding tables go in `supabase/migrations/` only, as recommended.
   - If **yes** (a move off Supabase): phase 3 should also add a matching `migrations/00X_onboarding.sql`. A larger plan is then needed, because Supabase Auth and PostgREST are load-bearing for every internal tool.
8. **Which project the new `.env` points at.** If it is the **live** Supabase project, phase 3 must not run the app or the migration against it.
   - Rename it to `.env.local`, which is ignored (`.gitignore:30`), or have phase 3 add `.env` to `.gitignore`.
   - Phase 3 testing needs a separate `.env.local` for the local stack.
9. **The legacy seed password in history** (P8). Confirm it isn't reused anywhere. Rewriting history is a separate, destructive decision.

## H. Risks and unknowns

**Risks**
- **R1. Ordering at deploy.** `render.yaml` auto-deploys `dev` (if connected), and CI doesn't run on `dev`. Code that needs the new tables could go live before `supabase db push`, and its routes would return 502 `UPSTREAM`.
- **R2. Branch divergence.** Merging `main` ↔ `dev` later will conflict in `Dockerfile`, `docker-compose.yml`, `.gitignore`, `.dockerignore`, `package.json` and `next.config.mjs`. Main's compose passes the full app `.env`, including the service-role key, into the `db` container (`main:docker-compose.yml:29-30`).
- **R3. Document side effects** (phase 6):
  - meetings flip to "Ready" (§Q8.5);
  - localStorage budget (§Q8.6);
  - documents can come back after deletion (P4);
  - stale org ids after a client is deleted (P1).
- **R4. Unfiltered `listEntities`.** Workflow items of all clients load together (§Q2). This is fine now and is a scale limit later.
- **R5. Self-declared plan approver** through the generic `PUT` (§D.2).
- **R6. No test runner** (`package.json:6-15` has none).
  - Phase 5's idempotence and date checks need a scripted check.
  - Node 24 is local; CI uses Node 20 (`ci.yml:20`), which has no TypeScript type-stripping.
  - Either keep the checks local, or add a dev dependency with justification.
- **R7. Local build** fails without Contentful credentials (§0.1). "Build passes" can only be shown locally with a `.env.local`, or in CI.

**Unknowns**
- The exact historical 42501 command (never committed).
- Whether the live Supabase migration history matches the tracked files. Needs `supabase migration list` with the owner's token.
- Whether the prod compose `db` container runs, holds data, or is used over Tailscale.
- Which deploy target is live.
- Whether an eighth header-nav link overflows at mid widths. Phase 4 renders it.
