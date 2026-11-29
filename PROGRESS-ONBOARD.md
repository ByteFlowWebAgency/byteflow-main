# PROGRESS-ONBOARD.md: client onboarding app

Phase log for the onboarding app specced in `ONBOARD-*.md`. Kept separate from `PROGRESS.md`, which exists only on `main`.

| Phase | Spec | Status |
| --- | --- | --- |
| 2 | `ONBOARD-02-RECON.md` | ✅ Complete, with a build caveat (below) |
| 3 | `ONBOARD-03-DATA-LAYER.md` | ✅ Complete. Migration **applied to live 2026-11-27** on Tyrone's instruction (see "Live deployment") |
| 4 | `ONBOARD-04-INTAKE-FLOW.md` | ✅ Complete |
| 5 | `ONBOARD-05-WORKFLOW-TEMPLATES.md` | ✅ Complete |
| 6 | `ONBOARD-06-DOCUMENTS.md` | ✅ Complete |
| 7 | `ONBOARD-07-PLAN-PREVIEW.md` | ✅ Complete. **Stage 1 is done.** |
| 9 | `ONBOARD-09-STAGE2-RECON.md` | ✅ Complete (`RECON-STAGE2.md`) |
| 10 | `ONBOARD-10-REGISTRY-DATA.md` | ✅ Complete. Migration on the **local stack only**; live commands for Tyrone below |
| 11 | `ONBOARD-11-EXECUTOR.md` | ✅ Complete (fake provisioners; no outbound calls) |
| 12 | `ONBOARD-12-GITHUB.md` | ✅ Built and contract-tested against a **local mock** of GitHub. **Sandbox run not done:** it needs Tyrone to register the app and go ahead |
| 13 | `ONBOARD-13-CONTENTFUL.md` | ✅ Built and contract-tested against a **local mock** of Contentful. **Sandbox run not done:** it needs Tyrone to register the app and go ahead |
| 14 | `ONBOARD-14-PILOT.md` | ✅ Runbook, disconnect and readiness built and tested. **Pilot not run:** it needs Tyrone's go-ahead |

Stage 2 (phases 8–14) was specced on 2026-11-28 and **confirmed by Tyrone the same day**, with his answers recorded in `ONBOARD-08` §Tyrone's answers. The specs live next to the others, outside the repo.

On 2026-11-27, Tyrone said to keep going through the phases and to use the recon's recommended defaults where his decisions are still open. Each default taken is recorded in that phase's entry.

---

## Phase 2: Recon (read-only)

- **Date:** 2026-11-27
- **Branch:** `feat/onboarding-app`, created from `origin/dev` @ `869f106`. There is no local `dev`. Upstream was unset so nothing can be pushed to `dev` by accident.
- **Commit:** the single commit that adds this entry and `RECON-ONBOARDING.md`. Find it with `git log -1 --format=%h -- RECON-ONBOARDING.md`.
- **Deliverable:** `RECON-ONBOARDING.md`.

### Gate evidence

- [x] **Every claim has a `file:line` citation or is marked unknown.**
  - Citation forms are defined at the top of the recon: `path:line`, `main:path:line`, `<sha>:path:line`.
  - The recon author verified the storage, auth, CRM-context and migration citations directly.
  - The `main:` and history citations were spot-checked with `git show`: `main:PROGRESS.md:12,20-22,133-143`; `main:RECON.md:44-45`; `main:scripts/migrate-dev.sh:1-9`; `main:package.json:13`; `main:docker-compose.yml:26-38`; `d8bcc92:supabase/config.toml:42`.
  - Unknowns are listed in §H with reasons.
- [x] **All eight questions are answered.** They are §Q1–§Q8. Sub-points that could not be determined are marked unknown with the reason: the 42501 command, live migration history, the prod compose db, the live deploy target, nav overflow.
- [x] **The migration recommendation names one approach** (§Q3). It is a tracked `supabase/migrations/<UTC>_onboarding.sql`, tested on a local Supabase CLI stack and applied to live with `supabase db push` only on Tyrone's go-ahead. The rejected options and their costs are listed.
- [x] **The verified claims show their refutation attempt and result** (§B).
  - **B.1, document↔client linkage and programmatic creation:** 2 claims partly refuted (corrected in the doc), 5 survive. This includes defect P1.
  - **B.2, migration path:** all 5 survive, with caveats and one counter-signal (§G.7).
- [x] **No application code was changed.** `git diff --stat` for the phase commit shows only `RECON-ONBOARDING.md` and `PROGRESS-ONBOARD.md`; output is under "Diff check" below.

### Lint, typecheck, build

These ran on the untouched branch. The phase adds only Markdown, so the results apply unchanged.

| Check | Result |
| --- | --- |
| `npm run lint` | ✔ No ESLint warnings or errors |
| `npx tsc --noEmit` | ✔ exit 0 |
| `npm run build` | ⚠ Compiles, then fails at "Collecting page data" with `CONTENTFUL_ACCESS_TOKEN must be set` from `/work/case-studies/[slug]` |

The build failure is **environmental, not caused by this phase.** It happens on the untouched branch too: the checkout has no Contentful credentials, and CI injects them (`.github/workflows/ci.yml:65-69`). A full local build needs Contentful variables in an ignored env file.

### Stop conditions

None triggered.

| Stop condition | Why it didn't trigger |
| --- | --- |
| Storage can't take new entities without changing CRM/budgets | Adding an entity is additive (§Q2). |
| Documents can only be created through a UI-only flow | Existing non-React functions create documents in the browser (§Q4.3, B.1 C3). |
| A new database or client-side Supabase key is needed | Neither is needed (§Q6, §Q7). |

### Method

- Three parallel read-only recon agents covered the Document Builder, migrations/deployment, and hub/UI/tokens.
- The recon author read the storage layer, CRM types and context, API routes, middleware and auth directly.
- Two separate adversarial agents then tried to refute the two highest-stakes claim sets.
- Every correction they forced was applied to the recon.

### Deviations from the spec, and why

1. **No local `dev` branch.** Branched from `origin/dev` @ `869f106` and unset the upstream.
2. **`PROGRESS.md` and `RECON.md` don't exist on `dev`** (deleted in `17b79c7`). They were read via `git show main:…`. Neither was recreated, and `PROGRESS.md` was not touched.
3. **`CLAUDE.md` and the `ONBOARD-*.md` specs were not copied into the repo.**
   - The gate allows only the two files above in this phase's diff.
   - `CLAUDE.md` line 33 ("`supabase/` is gitignored … not tracked") is stale (§C.1), and copying it as-is would spread the error.
   - Recommendation: add them in a separate commit with line 33 corrected.
4. **Spec↔code contradictions:** 12 recorded in §C. Each states the reading taken. The safer reading was always chosen.

### Open items for Tyrone

The full list, with context, is in `RECON-ONBOARDING.md` §G.

1. **G.1:** approve `on delete cascade` (CRM org → onboarding → items/plan), or choose the no-FK alternative.
2. **G.2:** phase 6's "document shows under the client in the CRM": (a) add a read-only Documents list to the CRM org detail, or (b) drop that gate item.
3. **G.3:** confirm the phase 4 token-gate reading. Colours are strict; sizes and spacing reuse the existing px scale, because no font-size or spacing tokens exist.
4. **G.4:** include the onboarding entities in the one-click backup? Recommended yes.
5. **G.5:** dev database for phase 3. Install the Supabase CLI, allow `supabase init` (or restoring `config.toml` from `d8bcc92`), and provide a `.env.local` pointing at the local stack.
6. **G.6:** which deploy target is live (Render from `dev`, or droplet+Caddy from `main`), and whether `main` will be back-merged.
7. **G.7:** is `main:migrations/` + `migrate-dev.sh` the intended future (a move off Supabase)?
8. **G.8:** an untracked `.env` holding Supabase keys appeared during this session, and this branch does not ignore `.env`.
   - Rename it to `.env.local`.
   - Confirm which project it targets. Phase 3 must not touch the live project.
9. **G.9:** a legacy plaintext seed password is still in git history (P8). Confirm it isn't reused anywhere.

### Diff check

`git diff --cached --stat`, taken just before the commit (the line counts below exclude this appended block):

```
 PROGRESS-ONBOARD.md |  89 +++++++
 RECON-ONBOARDING.md | 677 ++++++++++++++++++++++++++++++++++++++++++++++++++++
 2 files changed, 766 insertions(+)
```

The untracked `.env` was deliberately **not** staged.

---

## Phase 3: Data layer

- **Date:** 2026-11-27
- **Branch:** `feat/onboarding-app`
- **Commit:** the commit that adds this entry (`git log -1 --format=%h -- supabase/migrations/20261128001000_onboarding.sql`).

### What changed

| File | Change |
| --- | --- |
| `src/lib/internal-tools/storage/types.ts` | `onboardings`, `workflow_items`, `setup_plans` added to `EntityName` and `CRM_ENTITIES`, so they are served by the existing gated `/api/crm/[entity]` routes. No route files and no `client.ts` change. |
| `src/lib/internal-tools/storage/server.ts` | Three `extractColumns` entries. |
| `src/lib/internal-tools/storage/validate.ts` | Three validators: structural checks plus enum checks, following the meetings/budgets precedent. Includes a strict real-calendar-date check for `startDate` and `dueDate`. |
| `src/lib/onboarding/types.ts` | New: the domain model. |
| `src/lib/onboarding/tools.ts` | New: the static registry. `ToolId` is derived from it, so adding a tool is one entry. The service filter rule (`toolsForServices`) lives here too. |
| `supabase/migrations/20261128001000_onboarding.sql` | New: 3 tables, idempotent, RLS on with **zero** policies, and the grant/revoke block. |
| `.gitignore` | Now ignores `.env`, which holds real Supabase keys locally (Tyrone's request). |

### Decisions taken on Tyrone's "keep going" instruction

**G.1, deleting a client.** I went with **no FK from `onboardings.organization_id` to `organizations`**. That is the recon's fallback, not its cascade recommendation.
- An adversarial review of the cascade showed the CRM's delete confirmation would tell Tyrone "Nothing references this organization" or "the records themselves survive" (`OrganizationsView.tsx:427-434`) while silently deleting the onboarding, its workflow progress and its plan's approval log.
- That breaks the CRM's never-cascade rule (`references.ts:1-3`), which Tyrone has not approved breaking.

**What happens when a CRM client is deleted** (precise, and verified by the gate script):
- The onboarding, its workflow items and its plan **stay**.
- The onboarding can still be saved; there is no stale-FK trap.
- The onboarding screens show it as "client deleted" and offer an explicit, confirmed delete.
- Restoring the organization with the same id re-links it.
- `workflow_items` and `setup_plans` **do** cascade from `onboardings` (`on delete cascade`). Deleting an onboarding removes its items and plan.
- Switching to the cascade later means one migration plus a CRM confirm-dialog change.

**G.4, backup.** The new entities are **not** added to the one-click backup yet.
- The reviewer found that restore would fail partway on the new unique keys (`organization_id`, and the pair `(onboarding_id, template_key)`) if an onboarding had been recreated since the backup.
- That needs a restore-side merge rule first. Still open.

**G.5, dev database.** I used a local Supabase stack:
- Docker Desktop, plus `npx --yes supabase@3.4.0 start -x studio,realtime,storage-api,imgproxy,mailpit,edge-runtime,logflare,vector,postgres-meta,supavisor`.
- `supabase/config.toml` (gitignored) was restored from `d8bcc92:supabase/config.toml`.
- The Supabase CLI was not added to `package.json`.
- The app ran against the stack through process env overrides, which take precedence over `.env`. **Tyrone's live project was never contacted.**
- Proof: the QA user `onboarding-qa@byteflowsolutions.com` exists only in local `auth.users`.

**G.7, migrations folder.** The migration is in `supabase/migrations/` only.

### Gate evidence

**Lint, typecheck, build**
- `npm run lint` ✔ and `npx tsc --noEmit` ✔. Both were run on the phase-3-only tree, with the phase 4 files stashed.
- `npx next build --experimental-build-mode=compile` ✔ (exit 0): every route compiles.
- A full `npm run build` still stops at Contentful page-data collection because there are no Contentful credentials locally. That is the same baseline as phase 2. CI is the authority.

**Database round trip**
- The scratchpad script `qa/phase3-gate.mjs` signed in through the app's own `/api/internal-signup` and `/api/internal-login` against the local stack.
- **67 / 67 checks passed:**
  - create, read-back (deep equal), update, list and delete for all three entities;
  - unique `organization_id` and unique `(onboarding_id, template_key)` refuse duplicates;
  - deleting an org keeps the onboarding, items and plan, and the onboarding still saves;
  - deleting an onboarding cascades its items and plan;
  - restoring an org re-links it.

**401 with no session.** GET list, GET one, PUT and DELETE on each new route all return 401.

**Anon key refused.** Direct PostgREST calls with the local anon key, read and write on each table, all return HTTP 401 with:
```
{"code":"42501",…,"message":"permission denied for table onboardings"}   (same for workflow_items, setup_plans)
```
The service-role control returns `[] HTTP200`. In addition:
- `pg_tables.rowsecurity = t` on all three tables;
- `pg_policies` has **0** rows;
- `information_schema.role_table_grants` has no anon/authenticated rows;
- `service_role` has every privilege.

**Validation.** Every malformed payload returns **400 `VALIDATION`**, never 500:
- 5 for onboardings, 4 for workflow items, 3 for plans;
- a non-JSON body;
- 4 impossible dates (`2026-02-30`, `2026-02-29`, `2026-04-31`, `0000-01-01`).

**Existing behaviour unchanged.** In the same run:
- organizations, contacts and deals passed the full round trip; activities passed create;
- documents passed the round trip, and summaries still show the org link;
- budgets passed create, read and delete;
- GETs without a session on organizations and budgets return 401.

**Diff gate.** `git diff -- src/middleware.ts` is empty. There is no `NEXT_PUBLIC_SUPABASE_*` anywhere in the diff or `src/`.

**Idempotency.** Re-applying the migration on the populated database gives only "already exists, skipping" notices, with no errors.

### Adversarial review: findings and what was done

| # | Finding | Disposition |
| --- | --- | --- |
| 1 | Cascade plus a misleading CRM confirmation | Fixed by switching to no FK (G.1 above) |
| 2 | New entities aren't in backup | Left open (G.4) |
| 3 | Restore would conflict with the unique secondary keys | Recorded; blocks G.4 |
| 4 | The registry helpers widened `ToolId` to `string`, forcing a cast | Fixed: `RegisteredTool` type, cast removed |
| 5 | Impossible calendar dates got a 502 | Fixed for the onboarding fields. `deals.nextStepDue` has the same pre-existing hole, which I left alone |
| 6 | Minor validator vs type nits (null vs undefined) | No column impact; left |

### To apply to the live project (Tyrone only; not run)

```bash
# 1. See what the remote migration history has (drift check) — read-only
npx --yes supabase@3.4.0 migration list --db-url "postgresql://postgres.<project-ref>:<db-password>@<session-pooler-host>:5432/postgres"
# 2. Dry run: must list ONLY 20261128001000_onboarding.sql as pending
npx --yes supabase@3.4.0 db push --dry-run --db-url "<same url>"
# 3. Apply
npx --yes supabase@3.4.0 db push --db-url "<same url>"
```

The session-pooler URL is the route that worked historically (`da80680:docs/phase5/HANDOFF.md:11-17`).
- If step 1 shows the Jul-15 migrations as not recorded remotely, **stop**. The history needs repairing first.

### Open items

- G.4: backup inclusion, which needs a restore merge rule.
- The tool→service mapping for SEO-only clients is a guess, marked `TODO(tyrone)` in `tools.ts`.

---

## Phase 4: Intake flow (UI)

- **Date:** 2026-11-27
- **Commit:** the commit that adds this entry (`git log -1 --format=%h -- src/components/internal-tools/onboarding/OnboardingApp.tsx`).

### What was built

**Routes** (server shells, `force-dynamic`, same shape as `crm/page.tsx`):
- `/internal/onboarding`: the list.
- `/internal/onboarding/new`: create. Optional `?client=<org uuid>` preselects the client, like the documents list's `?forOrg`.
- `/internal/onboarding/[id]`: edit or reopen.

**Hub:** an "Onboarding" tile (monogram `On`) under **Pipeline**, after Budgets.

**UI** (`src/components/internal-tools/onboarding/`):
- `OnboardingApp` holds the three steps as numbered sections of one form: 01 Client, 02 Services, 03 Tools.
- `OnboardingListApp`, `ClientSummary` ("what's on file": org fields, contacts, deals), `ModeBadge`, `stores.ts`.
- `onboarding.module.css`.

**Lib:** `src/lib/onboarding/labels.ts`; `defaults.ts` (`DEFAULT_DELIVERY_WEEKS = 8`).

**How it behaves**
- **New clients go through the CRM's own path.** That is `useCrm().saveOrganization`, i.e. PUT `/api/crm/organizations` with the CRM's server-side validation. No CRM validation code is duplicated.
- **After a client is created, a retry reuses it.** If the org was created but the onboarding save then failed, a retry never creates a second org.
- **One onboarding per client.** Picking an already-onboarded client shows a warning with a link to the existing onboarding and disables Save. The database also enforces this (unique `organization_id`).
- **Tools are filtered by the registry rule** (`toolsForServices` in `tools.ts`, one place). Tools that are no longer offered after a services change are listed as "removed when you save".
- **Modes are snapshotted** from the registry on save.
- **Orphans** (from the phase 3 deletion rule): if the client was deleted in the CRM, the onboarding shows "Client deleted" with an explanation. **Delete onboarding** asks for confirmation through the shared `ConfirmDialog`, then deletes the onboarding with its items and plan (cascade). The CRM client and documents are untouched.

### Deviations from the spec, and why

1. **No header-nav link.**
   - Adding an eighth `TOOLS` entry widened the shared header from 1268 to 1374 px, so it overflowed at 1280 and 1366 (measured).
   - Only the hub tile is added, which is what the spec asks for.
   - The header already overflows at every width from 721 to 1267 px **without** this change: 168 px at 1100, 547 px at 721. That is pre-existing defect **P9** for Tyrone, and fixing it touches the chrome every tool shares.
2. **The three steps are sections of one page, not separate screens.** That keeps the keyboard flow linear and the save atomic. Every step is still separately labelled, with its own empty state ("Choose the services first").
3. **Start date and delivery window are not on the intake form.** They are saved as `null` and the default 8 weeks, and arrive with workflow generation in phase 5, where the due dates use them.

### Gate evidence

**Lint, typecheck, build.** Lint ✔ and tsc ✔. `next build --experimental-build-mode=compile` ✔ (see the commit run). A full build is Contentful-blocked as in the baseline.

**Browser run** (scratchpad `qa/phase4-browser.mjs`, system Edge via `playwright-core`, local stack). **43 / 43 checks passed:**
- **No session:** `/internal/onboarding`, `/new` and `/[id]` all redirect to `/internal/login`.
- **New-client path, keyboard only:**
  - Tab reaches the client select; End picks "＋ New client…".
  - Typed name, website and type; Tab to the service radios, then Space and ArrowRight ×2 to pick **Both**.
  - Tab and Space ×3 to check **three tools**; Tab to Save, then Enter.
  - The page lands on `/internal/onboarding/<id>?saved=1` with "Saved.".
  - **Reload restores** Both and the 3 tools.
  - Edit (uncheck GitHub, check Paper), re-save and reload: restored.
  - Every control focused during the walk had a visible label and a visible focus outline. This was checked per focus event.
- **Existing-client path:**
  - `?client=` preselects the client; the "on file" summary shows the contact, deal and website.
  - SEO only offers 4 tools (no Figma, Paper or Framer). With 3 checked, save and reload restore everything.
  - The org, its contact, its deal and an unrelated org are **deep-equal before and after**. The org count rose by exactly 1, from the keyboard path only.
- **The new client is a normal CRM record.** Name, website and type are stored as entered. A separate run (`qa/phase4-crm-display.mjs`, 2 / 2) shows it in the **CRM UI**: the organization detail form and the Organizations tab. Stop condition clear.
- **States:**
  - loading (`role=status`);
  - empty, with a Start action;
  - list API 502, showing the envelope message plus Retry;
  - detail API 502, showing the message;
  - unknown id, showing "not found";
  - save 400, showing the message with the form and unsaved choice kept.
- **Orphan:** the onboarding is flagged and the list shows "Client deleted". Delete onboarding confirms first; afterwards the API returns 404.
- **No console errors**, apart from the deliberately simulated 4xx/5xx responses.

**Screenshots.** Rendered at 1440, 1280 and 700 px in dark and light, for the list, new and detail pages: 18 files, plus orphan, hub and CRM-display shots.
- They are in `docs/onboarding-qa/phase4/`, which is gitignored, kept local and not committed.
- `data-bf-chrome=light` was present only in the light runs.
- No horizontal page overflow at any width or theme.

**No hard-coded colours.**
- `grep -nEi "#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|\b(white|black|…)\b"` over the onboarding CSS, TSX and routes found only `white-space`, a false positive.
- Every colour declaration in `onboarding.module.css` uses `var(--bf-*)`, or `transparent`/`currentColor`.
- There are no inline `style` props.
- **Font sizes** reuse the CRM's px scale: 11, 12, 13, 14, 16, 28 and 34 px. No `--bf-*` font-size token exists, per decision G.3.

### Pre-existing issues seen during QA (not caused or changed here)

- **P9:** the header overflows from 721 to 1267 px (above).
- **P10:** in light chrome, every internal page logs a React hydration-mismatch error, shown as the dev overlay's "1 Issue". The pre-paint script sets `data-bf-chrome` before hydration. Reproduced on `/internal/crm` and `/internal/budgets`.
- **P11:** in light chrome, native checkboxes and radios render dark, because the document's `color-scheme` stays `dark`. The CRM's New deal form looks the same (`compare-crm-newdeal-1280-light.png`). The CRM's disabled primary button is nearly invisible in light mode; the onboarding copy uses a token there.

---

## Phase 5: Workflow templates

- **Date:** 2026-11-27
- **Commit:** the commit that adds this entry (`git log -1 --format=%h -- src/lib/onboarding/generate.ts`).

### What was built

**Template registry** (`src/lib/onboarding/templates/`):
- `website.ts`, with the phases in order: Requirement building, Planning, Meeting timeline, Delivery timeline. It has 10 placeholder items and `// TODO(tyrone): fill in remaining SDLC phases`.
- `seo.ts`, with one placeholder phase, "SEO setup", holding 2 items and a `TODO(tyrone)`.
- `index.ts`, which holds `TEMPLATES` and `PHASE_ORDER`.

**Template entries.** Each entry has a stable `key`, `phase`, `title`, `kind`, `placeholder: true` and a due rule:
- `start + days`;
- `delivery + days`, where delivery = start + the onboarding's window × 7;
- `cadence × MEETING_CADENCE_DAYS`.

**Named constants** (`src/lib/onboarding/defaults.ts`):
- `DEFAULT_DELIVERY_WEEKS = 8`, editable per onboarding in the new Schedule step;
- `MEETING_CADENCE_DAYS = 7`.

**Engine** (`src/lib/onboarding/generate.ts`, pure). **THE REGENERATION RULE** is documented at the top of that file:
1. Create missing template items.
2. Refresh the template-owned fields (phase, title, kind, placeholder, due date) of existing ones. **Status and the linked document are never touched.**
3. For a service that is no longer selected:
   - items with **no progress** (not started, no document) are **deleted**, since nothing is lost and re-selecting recreates them;
   - items **with progress** are **kept and flagged** `serviceRemoved`, never silently deleted.
4. Plan-derived items (`source: 'plan'`) are never touched.

**Backstop.** The database's unique `(onboarding_id, template_key)` makes duplicates impossible even under races.

**Dates** (`src/lib/onboarding/dates.ts`): UTC calendar maths on `YYYY-MM-DD`, so there is no DST or timezone drift.

**UI:**
- A **Schedule** step (04): the start date through the existing `DatePicker`, plus the website delivery window in weeks (1 to 104).
- Saving runs generation (`syncWorkflow` in `OnboardingApp.tsx`). It is idempotent, so "Save again" retries a partial failure.
- **Workflow** section (`WorkflowList.tsx`):
  - grouped by service, then by phase in template order, plus a "Removed services" group;
  - each item shows its kind, a **Placeholder** badge, the due date (or "No date" with a notice), and a labelled **Status** select that saves immediately.

### Gate evidence

**Lint, typecheck, build.** Lint ✔ and tsc ✔. `next build --experimental-build-mode=compile` ✔. A full build is Contentful-blocked as in the baseline.

**Engine checks** (`qa/phase5-engine.ts`, bundled with esbuild and run in Node against the real `generate.ts`). **28 / 28 passed:**
- **Website only** gives the 10 website items and nothing else. **SEO only** gives the 2 SEO items. **Both** gives 12, with no duplicate keys.
- **Idempotence:** a second and a third save produce `create=0 update=0 remove=0`, and the item set is deep-equal (ids and contents).
- **Removing Website** with Kickoff in progress, Sitemap done and Discovery holding a linked document:
  - those 3 are kept, flagged, and keep their status and link;
  - the other 7 untouched website items are deleted;
  - SEO is untouched.
- **Re-adding Website** recreates the 7, clears the flags, and keeps the ids and statuses. Plan items are never touched.
- **Dates:**

  | Case | Result |
  | --- | --- |
  | 2026-01-28 + 3 | 2026-01-31 |
  | 2026-01-28 + 7 | **2026-02-04** (month boundary) |
  | 2026-12-28 + 7 | **2027-01-04** (year boundary) |
  | 2026-12-28 + 14 | 2027-01-11 |
  | Delivery from 2026-12-01 + 8 weeks | 2027-01-26 |
  | Delivery − 7 | 2027-01-19 |
  | Cadence 1 | 2026-12-08 |
  | Leap year: 2028-02-25 + 7 | 2028-03-03 |
  | No start date | every due date is null |

- **Window 8 → 10 weeks** changes only the two delivery-relative items, and only their `dueDate`, by +14 days. **Cadence 7 → 9** changes only the cadence item.

**Constant demonstration** (edit, regenerate, diff, revert): `DEFAULT_DELIVERY_WEEKS` 8 → 10 in `defaults.ts`.
- The generated-set diff shows exactly two lines: `pre-launch-review` 2027-01-19 → 2027-02-02, and `launch` 2027-01-26 → 2027-02-09.
- Everything else is identical.
- Reverted; the file is byte-identical to before.

**One-entry demonstration** (add, regenerate, revert): one 8-line object added to `WEBSITE_TEMPLATE` (`planning.analytics-setup`).
- The generated-set diff shows exactly one new item.
- Re-saving an existing onboarding gives `create=1 update=0 remove=0`.
- Reverted; `website.ts` and the generated set are byte-identical to before.

**End to end** (`qa/phase5-browser.mjs`, Edge, local stack). **22 / 22 passed:**
- The start date is picked through the DatePicker UI (Dec 28, 2026). Saving Both generates **12** items with no duplicates.
- The groups are "Custom Website" and "SEO", and the phases appear in template order. **All 12 carry a visible "Placeholder" badge.**
- Due dates as rendered:
  - Kickoff: December 30, 2026;
  - Requirements document: **January 4, 2027** (year boundary);
  - Site goes live: February 22, 2027.
- **Re-saving unchanged keeps the same 12 ids.** Status changes persist across reload.
- SEO only leaves 4 items: 2 SEO plus the in-progress Kickoff and the done Sitemap. Those two are flagged and shown under **"Removed services"** with a "Service removed" badge.
- Both again gives 12, with flags cleared and statuses kept.
- Window 8 → 10 moves only the two delivery items; "Site goes live" shows March 8, 2027.
- No horizontal overflow at 1440 light, 700 light or 700 dark.
- Deleting the onboarding cascades its items.

**Screenshots** are in `docs/onboarding-qa/phase5/` (gitignored).

**Regression.** The phase 4 browser suite was re-run after these changes: **43 / 43**.

### Notes and deviations

- **Due dates are derived and refreshed on each save** from the start date and window. Hand-editing a due date isn't offered; the spec only asks for a changeable status.
- **Where generation runs.** It runs client-side through the existing gated store routes, with no new API route. Cost: each save lists all `workflow_items` across all onboardings, because the generic list can't filter (recon R4). That's fine at the current scale.
- **The tests ran from the scratchpad**, not from the repo. The repo has no test runner (recon R6), and I didn't add a dependency.

### Adversarial review: findings and what was done

A separate agent ran the real engine against a fake store that behaves like the database (whole-row upsert plus the unique key). All 6 findings reproduced; all are now fixed and re-verified.

| # | Finding | Fix | Verified by |
| --- | --- | --- | --- |
| 1 | A Save could delete an item that had just gained progress, or overwrite a fresh status. Removes and updates came from a stale snapshot, and the status selects stayed live during Save. | **Save waits for in-flight status saves** (button disabled). **Status selects lock while saving.** **Every delete is re-checked against the server immediately before it happens** (only `not-started` with no document). After sync the UI re-reads the server's list. | `qa/phase5-review.mjs`, 4 checks |
| 2 | A failed sync left stale rows on screen that could be written back | The error path re-reads the items; the message is corrected to "the workflow update didn't finish". | Code path; partial failure covered by idempotent retry |
| 3 | **Past 1000 rows the unfiltered list is truncated** (PostgREST `max_rows`), so newer onboardings lost their workflow and every save failed | **Server-side filtered list.** `LIST_FILTERS` in `storage/types.ts` allows only `workflow_items`/`setup_plans` by `onboardingId` and `onboardings` by `organizationId`. `handleList` applies the filter with `.eq()` via `listEntitiesBy`, and `createStore().listBy()` calls it. A non-uuid value, an unknown field or several params return 400 `VALIDATION`, never a silent full list. Requests with no query string are unchanged. | With **1,100 unrelated rows seeded**, the unfiltered list returns 1000 while the new onboarding still generates its 12 items. `qa/phase5-api.mjs` 8 / 8 (filter, 400s, 401). |
| 4 | A create-mode generation failure was silent | Redirect with `?workflow=failed`. **On load, a dry run of the rule detects any drift** and shows "out of date, press Save" or "generation failed, press Save to retry". A successful save drops the one-shot query flags. | `qa/phase5-review.mjs`: failure notice, recovery, flag dropped on reload, drift after a manually deleted item, repair |
| 5 | An item whose key left the template kept a stale "Service removed" flag after its service was re-selected | The flag now tracks its service in both directions | Engine checks, now 31 / 31 (+3) |
| 6 | The `defaults.ts` comment overclaimed | Reworded: changing the default affects onboardings created afterwards; existing ones keep their stored window | n/a |

**Known limit, documented in `syncWorkflow`.** Two tabs editing the **same** item at the same moment is last-write-wins, because the layer does whole-row upserts. A field-scoped jsonb merge would need a database function; that's left for later.

**Pre-existing, not fixed:** the unfiltered `listEntities` cap of 1000 rows also applies to the CRM's own lists (**P12**). It affects the CRM once a table passes 1000 rows.

### Regression after the review fixes

| Suite | Result |
| --- | --- |
| Phase 3 API | 67 / 67 |
| Phase 4 browser | 43 / 43 |
| Phase 5 browser | 22 / 22 |
| Filter API | 8 / 8 |
| Engine | 31 / 31 |
| Review | 10 / 10 |

---

## Phase 6: Document generation

- **Date:** 2026-11-27
- **Commit:** the commit that adds this entry (`git log -1 --format=%h -- src/lib/onboarding/documents.ts`).

### What was built

**`src/lib/onboarding/documents.ts`** creates a Document Builder document without the builder UI, by calling the builder's **own** functions:
- `getBuiltInTemplate` → `instantiateTemplate` (fresh ids) → `saveDoc` (validation and sanitising, into localStorage) → `pushDocumentToServer` (the shared server copy).
- That is the same path as the documents list's `createFrom` and Site Audit. **No builder code was forked or edited** (`git diff` on `src/lib/document-builder` and `src/components/internal-tools/document-builder` is empty).
- It runs in the browser, because the editor reads only localStorage (recon §Q4.3).

**Duplicate-proof by construction.** **The document id is the workflow item id.**
- Create twice, a second tab, or a retry after a partial failure all land on one document.
- `ensureItemDocument`:
  - never overwrites an existing local copy;
  - pulls an existing server copy instead of recreating it;
  - never pushes over an existing server copy, which may hold a teammate's newer edits;
  - restores the server copy only when it is missing.
- The item stores `documentId` (JSON only, no FK; recon §D.2).

**Template mapping**, recorded in `templates/website.ts` and shown on each item ("Template: … · category"). These are the closest existing built-ins (recon §Q4.5); no templates were added or changed.

| Workflow item | Template | Category |
| --- | --- | --- |
| Discovery questionnaire | Meeting Brief (`tpl-meeting-brief`) | Scoping & Delivery |
| Requirements document | Scope Memo (`tpl-scope-memo`) | Scoping & Delivery |
| Project plan | Project Overview (`tpl-project-overview`) | Scoping & Delivery |
| Meeting schedule and agenda | Meeting Brief | Scoping & Delivery |
| Delivery timeline | Thank You / Onboarding Packet (`tpl-onboarding`) | Client-Facing Extras |

SEO items are tasks, with no document.

**Linkage.** The document gets `organizationId` = the CRM org, which is the existing mechanism (`documents.organization_id`). For an orphaned onboarding whose client was deleted, Create is disabled with a reason, because linking would violate the FK.

**Theme.** No per-client theme exists (recon §Q4.7), so each document uses its template's default theme (`classic`) exactly as existing documents do. No themes were created.

**UI:** a `DocumentAction` on each document item shows "Create document" or "Open document". It shares the Save/status interlock.

**CRM.** A read-only **Documents** list was added to the CRM organization detail (`src/components/crm/OrganizationDocuments.tsx`, plus 2 lines in `OrganizationsView.tsx`). It is fed by the summaries index through a new `fetchDocumentSummaries()` in `storage/client.ts`, and links like the meetings dialog does.
- **Decision G.2 was taken as option (a).** It is additive: no CRM data or behaviour changes, and loading and error states are handled.

### Pre-fill mapping (every value traces to a record field; nothing invented)

| Document field | Value written | Source field(s) |
| --- | --- | --- |
| Document name | `<org name> — <item title>` | `Organization.name`; `WorkflowItem.title` (from the template) |
| `organizationId` | org id | `Onboarding.organizationId` = `Organization.id` |
| Cover "Prepared for" (`coverFields.clientName`), every template with a cover | org name | `Organization.name` |
| Key/value row **Org** (Meeting Brief only) | org name | `Organization.name` |
| Key/value row **Timeline** (Project Overview only) | `December 1, 2026 → January 26, 2027 (8 weeks)` | `Onboarding.startDate`; `Onboarding.deliveryWeeks` (end = start + weeks × 7). Left as the placeholder when there is no start date. |
| Table **Deliverable / Included / Notes** (Scope Memo only) | one row per service: `Custom Website · Yes · [Detail]`, `SEO · Yes · [Detail]`. Other cells keep the template's own placeholder. | `Onboarding.services` (labels from `SERVICE_LABELS`) |
| `themeId` | the template's default (`classic`) | the built-in template; no client theme exists |

**Rules are keyed by template id** (`RULES` in `documents.ts`), never by label alone, so a future template with a similar label is never filled by accident.

**Deliberately left as the template's own `[placeholders]`**, because filling them would be a guess:
- the cover title, subtitle and date;
- Goal; Attendees; the Meeting Brief "Date";
- the week rows; pricing; all rich text and callouts;
- **every "Point of contact" slot.**

**Contacts are not pre-filled anywhere.** The review (F5) pointed out that on these client-facing documents, "Point of contact" most likely means a **ByteFlow** person, not the client's contact. No chosen template has a slot that unambiguously means "the client's contacts". **Open item for Tyrone:** if a slot should take CRM contacts, it is one rule in `RULES`.

### Gate evidence

**Lint, typecheck, build.** Lint ✔ and tsc ✔. Compile-mode build ✔ (see the commit run).

**Browser run** (scratchpad `qa/phase6-browser.mjs`, Edge, local stack). **34 / 34 passed** after the review fixes; the first run, before the fixes, was 29 / 29. Fixtures: a client with 2 contacts and a won deal naming one as primary, plus one unrelated pre-existing document.
- The 5 document items show "Create document" and name their template. Non-document items have no button.
- **Create on Project plan:**
  - document id = item id, saved in this browser;
  - on the server, **linked to the client** (`organization_id`);
  - the item stores `documentId`.
- **Double-click Create** on Requirements gives **exactly one** document. The client has 2 documents and no duplicates.
- **Pre-fill, read from the server copy:**
  - name "`<client> — Project plan`"; cover "Prepared for <client>";
  - Timeline "December 1, 2026 → January 26, 2027 (8 weeks)";
  - Point of contact left as `[Name]` (see F5 below);
  - theme `classic` / `tpl-project-overview`; Goal still `[Outcome]`;
  - Scope Memo deliverables = Custom Website and SEO, with Notes still `[Detail]`;
  - Onboarding Packet: cover = client; its ByteFlow point-of-contact table and week rows are still placeholders;
  - Meeting Brief Org = client, with Attendees and Date still placeholders.
- **It opens in the builder** with no "not found" and the client name on the cover. **`/internal/documents` lists it.**
- **CRM:** the organization detail's **Documents** section lists the client's 5 documents.
- **Delete in the Document Builder** (list page Delete → confirm) removes the server copy. The onboarding item goes back to **"Create document" with no error**. Re-create gives one document with the same id.
- **Existing documents unchanged:** the pre-existing document is deep-equal before and after, and no other document was created, changed or removed. Templates are unchanged (no builder files in the diff). No uncaught page errors.

**Screenshots** are in `docs/onboarding-qa/phase6/` (gitignored): the workflow with documents, the builder, and the CRM Documents section.

### Adversarial review: findings and what was done

The reviewer ran `prefillDocument` on all 16 built-ins through `validateDocument` (all valid), plus `ensureItemDocument` scenarios with stubbed storage.

| # | Finding | Disposition |
| --- | --- | --- |
| F1 | **Data loss.** "Open" kept a stale local copy, and the editor's next autosave would overwrite a teammate's newer server edits. | **Fixed.** `ensureLocalCopy` applies the builder's own sync rule for one document: the newer `updatedAt` wins, pulling via `saveDoc` or pushing. It runs before every open. Browser check F1: a teammate's newer server copy is pulled in, and the server still holds it afterwards. |
| F12 | CRM document links opened "not found" for documents not yet in this browser | **Fixed.** CRM links go through `ensureLocalCopy` too. Browser check F12: a server-only document opens. |
| F5 / F8 | Client contacts were written into "Point of contact" slots that mean ByteFlow staff | **Fixed:** contacts are no longer pre-filled (above). Flagged for Tyrone. |
| F7 | Label-only matching could mis-fill a future template, e.g. Case Study's "Timeline" | **Fixed:** rules keyed by template id |
| F6 | Unknown cells became `""` | **Fixed:** they keep the template's own placeholder |
| F9 | The unvalidated copy was pushed | **Fixed:** pushes the validated copy that `saveDoc` stored |
| F3 | Linking a document could clobber a status change made meanwhile | **Fixed.** The item is re-read and only `documentId` is merged. All item writes on the page are serialised: status selects and document buttons are locked while any is in flight. |
| F4 | Misleading error; an unlinked item could be deleted and the document duplicated later | **Fixed.** The message now says the document exists and the link failed, and to retry. `syncWorkflow`'s pre-delete check also refuses to delete an item whose document exists on the server or locally. |
| F2 | The failed-push warning promised a sync that may not happen; there is a create race window | **Reworded** to say teammates will see "Create document" until it reaches the server, and to open it again to retry. The two-browsers-same-second create race is an accepted limit: both pushes target the same id, so the result is one document, last writer wins. |
| F10 | An org deleted after the CRM loaded makes the push fail | Edge case; covered by the honest warning. The stale-org FK issue is pre-existing (P1). |
| F11 | A stale local copy in another browser can resurrect a deleted document | **Pre-existing builder semantics** (no tombstones, P4). Documented in `ensureLocalCopy`. |
| F13 | Summaries aren't paginated | Pre-existing; same class as P12 |

**Regression after the fixes:**

| Suite | Result |
| --- | --- |
| Phase 4 | 43 / 43 |
| Phase 5 | 22 / 22 |
| Review | 10 / 10 |
| Filter API | 8 / 8 |
| Phase 6 | 34 / 34 |

### Notes

- **Meetings side effect** (recon Q8.5): linking a document to a client makes that client's meetings show "Ready". That is existing meetings behaviour, triggered here only by an explicit Create click.
- **Opening on another browser.** A document created in one browser opens in another once that browser pulls it. "Open document" does that automatically by fetching the server copy into the browser first.

---

## Phase 7: Plan preview (dry run)

- **Date:** 2026-11-27
- **Commit:** the commit that adds this entry (`git log -1 --format=%h -- src/lib/onboarding/plan.ts`).

### What was built

**Registry** (`src/lib/onboarding/tools.ts`):
- Every tool has **`planActions`**: a plain-language action; what it touches; `sensitive` (creates an account or paid resource, or touches a client-facing system); and `humanOnly` (only a person can do it).
- The plan is built **only** from these, never from UI text.

**Plan builder** (`src/lib/onboarding/plan.ts`, pure and deterministic). It uses the **mode snapshotted in the onboarding**:
- manual tool → every action is a checklist item;
- `humanOnly` action (the manual part of an assisted tool) → checklist item;
- otherwise → a plan step.

Steps are ordered by tool and then by registry action order. **The same onboarding record always produces the same plan.**

**Checklist items** become workflow items with `source: 'plan'`, under "Tool setup checklist":
- `reconcileChecklist` follows the same rule as templates: create missing, delete untouched, keep items with progress;
- it never touches template items.

**Review screen** (`PlanReview.tsx`):
- Shows the full plan: tool, mode badge, action, "Touches: …".
- Steps can be **removed** or **skipped**, and nothing else.
- Sensitive steps carry a **"Needs confirmation"** badge and an **"I confirm this step"** checkbox. Approve stays disabled, with the reasons listed, until every flagged step that isn't skipped is confirmed.
- The plan's checklist items are listed.
- An ordered **audit log** with timestamps and actors sits under the plan.

**Approval** (`POST /api/onboarding/plan-approval`, a bespoke route that gates itself):
- re-checks the plan against the onboarding's current tools **and the registry**;
- stamps the approver from the **session** and the time from the server;
- **stores the plan and does nothing else.**
- The `STAGE 2 ATTACH POINT` comment in the route marks where the executor will attach; there is no code there.

**Invalidation.** `syncPlanWithTools` runs on **every save, using the server's copy of the plan**, and on **every page load**. If the plan no longer matches the onboarding's tools, or what a tool's setup involves (the registry hash in `basedOn`):
- the plan is rebuilt and returned to draft;
- any approval is withdrawn and logged as `invalidated`;
- a clear message is shown.

**`isApprovalValid(plan, onboarding)`** is exported. **Stage 2 must use it, not `status`.**

### Gate evidence

**Lint, typecheck, build.** Lint ✔ and tsc ✔. `next build --experimental-build-mode=compile` ✔ (see the commit run).

**No third-party calls (search):**

```
$ grep -rniE "fetch\(|axios|XMLHttpRequest|https?://|api\.github|github\.com|octokit|contentful|api\.figma|figma\.com|anthropic|claude\.ai|api\.claude|WebSocket|EventSource|sendBeacon" \
    src/lib/onboarding src/components/internal-tools/onboarding src/app/api/onboarding "src/app/internal/(protected)/onboarding"
src/lib/onboarding/tools.ts:58/59/64   (data: the tool name "Contentful" and its plan-action text)
src/lib/onboarding/types.ts:11         (a comment)
src/components/internal-tools/onboarding/OnboardingApp.tsx   placeholder="https://"   (a URL input placeholder)
src/app/api/onboarding/plan-approval/route.ts:10   (a comment saying no third-party calls)
```

Every import in the onboarding code is internal (`@/lib/…`, `@/components/…`, relative), `next/*` or `react`. There is **no HTTP client and no SDK** (no octokit, contentful, figma or anthropic). The only network path is same-origin `/api/*`, through `storage/client.ts` and the builder's `sync.ts`.

**Plan for GitHub + Contentful + Figma + Paper** (engine `qa/phase7-engine.ts`; browser `qa/phase7-browser.mjs`).

| Kind | Items |
| --- | --- |
| Steps | `github.create-repo`, `github.grant-access` (Automated); `contentful.create-space` (Automated, **flagged**); `contentful.import-model` (Automated); `figma.create-file` (Assisted) |
| Checklist | `plan.figma.invite-client` (the human-only part of assisted Figma); **`plan.paper.create-file`** |

**Paper is a checklist item and never a plan step.** Every step's mode matches the registry.

**Remove, approve, then change tools:**
- The "Give the ByteFlow team access" step was removed.
- The content-model step was skipped.
- The flagged Contentful-space step was explicitly confirmed, then the plan approved. The stored record: `approved`, `approvedBy` = the session user, a server timestamp, and 4 steps with 1 skipped.
- Then Framer was checked and saved. The plan went **back to draft**, with the approver and timestamp cleared, `invalidated` logged, and the message "the approval was withdrawn and the plan was rebuilt" shown.

**Audit log.** After the reload it shows `Plan created → Edited (Removed step…) → Edited (Skipped step…) → Approved → Approval withdrawn`, with timestamps present and non-decreasing.

**Approve with outbound network blocked:**
- **Server side.** The dev server ran with `NODE_OPTIONS=--require qa/block-outbound.cjs`, which makes every non-loopback TCP connection fail and logs it. Between the `MARK before-approve` and `MARK after-approve` lines in the log: **0 blocked attempts**. The approve request returned 200.
- **Browser side.** All non-localhost requests were aborted and recorded: **0** during approval, and 0 in the whole run.
- **What the blocker did catch** (93 to 345 attempts per run, **none from onboarding code**): `registry.npmjs.org` (npx), `fonts.googleapis.com` (`next/font` in dev) and `cdn.contentful.com` (the layout's pre-existing `getServiceOptions`).

**Reload** restores the plan, its status and the log: both the Approved state and the later Draft + withdrawn state, with all 5 events.

**Browser gate result: 30 / 30**, re-run after the review fixes.

### Adversarial review: findings and what was done

The reviewer ran the real `plan.ts`, `generate.ts` and `validate.ts`. **Claims 1 (approval has no side effects) and 5 (checklist rules) held.** The rest was fixed and verified (`qa/phase7-guards.ts`, **19 / 19** through the real routes; engine **41 / 41**).

| # | Finding | Fix |
| --- | --- | --- |
| B4 | The approval route trusted stored step fields: a step made non-sensitive, or an injected step, could be approved | `approvePlan` requires every stored step to **equal the registry's** (only `skipped` may differ), so sensitivity is always the registry's. Verified: a tampered plan returns 400 "steps don't match the tool registry". |
| B5 | Generic `PUT /api/crm/setup_plans` could forge an approval, and DELETE removed the audit log | Guard in the shared handler (`planWriteProblem`). A generic write can't carry `approved`/`approvedBy`/`approvedAt`. A bulk POST is refused, and a direct DELETE is refused (a plan goes with its onboarding, by cascade). |
| B6 / B1 | A stale tab could overwrite a newer plan, erasing an approval from the log | The **audit log is append-only**: a write whose log doesn't extend the stored log returns 400 "changed since it was loaded", and the panel reloads the stored plan. Save **re-reads the plan from the server** before syncing. |
| B2 / B3 | An approval could survive a tools change: wrong write order, or a direct API write to the onboarding | The invalidated plan is written **before** the onboarding, so a failure only withdraws the approval early. **Every page load repairs** a plan that no longer matches. `isApprovalValid` is provided for stage 2. Verified: a bypass write left the DB "approved"; the next page load set it to draft, logged `invalidated` and showed the message. |
| R3 | The fingerprint ignored registry changes | `basedOn` includes a hash of each selected tool's `planActions`. A deploy that changes them withdraws stale approvals (verified in the engine). |
| R2 | Log timestamps and actors came from the browser | The server **stamps every log entry a write adds** with the session user and server time, and the log is kept monotonic. Verified: a browser-sent actor and a 2020 time were replaced. |
| R1 | Same-tab races (Approve or Build vs Save) | Plan actions join the page's write interlock: Save is disabled while one is in flight, and the plan panel is disabled while saving. |
| Nits | Checklist order; a failed `onPlanCreated` stranding the panel; confirmations carried over a rebuild | Checklist sorted by registry order. The plan is shown before its checklist syncs. Confirmations reset on rebuild or status change. Left: kept checklist items for a removed tool aren't flagged. |

**Known limit.** Review edits and invalidation still go through the generic store route with the server-side guard. A plan-edit route that applies remove/skip on the server would remove the remaining client involvement. Not needed for stage 1.

### What this changes for earlier phases

**The `setup_plans` round trip has a new contract** under the write guard:
- **Read-back:** the log entries a write adds are server-stamped, so a read returns the session user and server time, not what the browser sent.
- **Updates:** they must **extend** the stored log.
- **Delete:** a direct DELETE returns 400; a plan is deleted **with its onboarding** (cascade).

The phase 3 gate script was updated to assert this. It now passes **68 / 68**: the 67 before, with the plan's checks rewritten, plus the cascade check.

### Full regression after the phase 7 fixes (normal dev server, local stack)

| Suite | Result |
| --- | --- |
| Phase 3 API | 68 / 68 |
| Phase 4 browser | 43 / 43 |
| Phase 5 browser | 22 / 22 |
| Phase 5 review | 10 / 10 |
| Filter API | 8 / 8 |
| Phase 6 browser | 34 / 34 |
| Phase 7 guards | 19 / 19 |
| Phase 5 engine | 31 / 31 |
| Phase 7 engine | 41 / 41 |
| Phase 7 browser (network blocked) | 30 / 30 |

### Stop conditions

None triggered:
- **No third-party token** is needed or stored.
- **The plan is deterministic** from the onboarding record (tools plus snapshotted modes) and the registry. A registry change is detected explicitly through `basedOn`.

---

## Stage 1 complete: hand-off for Tyrone

**Commits on `feat/onboarding-app`:**

| Phase | Commit |
| --- | --- |
| 2 Recon | `918bcd0` |
| 3 Data layer | `0d5e38a` |
| 4 Intake UI | `a85fe5b` |
| 5 Workflow | `5b25942` |
| 6 Documents | `ffe0f1a` |
| 7 Plan | (this commit) |

Nothing was pushed, deployed, or applied to the live Supabase project.

**What he needs to do by hand**
1. **Apply the migration to live** when ready. Run the commands in the phase 3 entry: `migration list` first, then `db push --dry-run`, then `db push`.
2. **CI never runs on `dev`** (P6). Make sure the migration is applied **before** this code reaches a deployed environment, or every onboarding route returns 502.
3. **Confirm or change these defaults:**
   - **G.1:** no cascade from CRM client to onboarding.
   - **G.2(a):** a read-only Documents list in the CRM.
   - **G.3:** the token reading.
   - **G.4:** backup excluded for now; it needs a restore rule for the unique keys.
   - **G.7:** `supabase/migrations` only.
   - The SEO tool mapping (`TODO(tyrone)` in `tools.ts`).
   - The template-to-document mapping (`website.ts`).
   - **Contacts are not pre-filled** (phase 6 F5).
   - **Tool modes and plan actions** are guesses to confirm against real API coverage before stage 2.
4. **Fill in the placeholders.** The real SDLC phases and items go in `templates/website.ts`; the SEO flow goes in `templates/seo.ts`.
5. **Pre-existing issues found along the way** (not fixed; out of scope):
   - P1: stale org id makes documents unsyncable.
   - P2: sync timestamp comparison.
   - P3: backup skips documents.
   - P4: no delete tombstones.
   - P5: `.env` was not ignored; **fixed in phase 3**.
   - P6: no CI on `dev`.
   - P7: light-mode focus-ring contrast.
   - P8: a legacy seed password in git history.
   - P9: header overflow at 721–1267 px.
   - P10: light-mode hydration error.
   - P11: dark native checkboxes in light mode.
   - P12: unfiltered lists capped at 1000 rows.

**Local QA setup, for reference (not in the repo):**
- the local Supabase stack, started via `npx supabase@3.4.0`;
- `supabase/config.toml` restored from `d8bcc92` (gitignored);
- screenshots in `docs/onboarding-qa/` (gitignored). The QA scripts were left in a temporary session folder; on 2026-11-28 (phase 9, R9) they were copied to `docs/onboarding-qa/scripts/` (gitignored), with import paths fixed;
- the QA user exists only on the local stack.

---

## Live deployment of the migration, and the full build

**Date:** 2026-11-27. Tyrone explicitly asked: "You apply the migrations".

### The migration on live

- **Project:** `lspriwychwhdankeyanb`.
- **Method:** `npx supabase@3.4.0 db push --db-url <session pooler>`, with the connection string read from `SUPABASE_DB_URL` in `.env` (gitignored) and never printed.

**Pre-checks**, all read-only:

| Check | Result |
| --- | --- |
| `migration list` | All 5 earlier migrations recorded remotely, so no history repair was needed. Only `20261128001000_onboarding` was pending. |
| Live data API | `onboardings`, `workflow_items` and `setup_plans` did **not** exist (`PGRST205`), so nothing would clash with `create table if not exists` |
| `db push --dry-run` | Would push exactly `20261128001000_onboarding.sql` |

**Applied** `20261128001000_onboarding.sql`. Live's migration history now records it, so local and remote agree.

**Verified on live:**
- **Structure**, through a read-only Postgres session (`default_transaction_read_only = on`):
  - RLS is **on** for all three tables, with **0 policies**;
  - no `anon`/`authenticated` grants, and `service_role` has every privilege;
  - foreign keys `workflow_items.onboarding_id` and `setup_plans.onboarding_id` are `ON DELETE CASCADE`, and `onboardings.organization_id` has none (G.1);
  - unique constraints `onboardings_organization_id_key`, `workflow_items_onboarding_template_key_key` and `setup_plans_onboarding_id_key` are present;
  - every table has 0 rows.
- **Access**, through the live data API:
  - with the **anon key**, reads and writes on each table return `42501 permission denied` (HTTP 401);
  - with the **service-role key**, reads return `[]` (HTTP 200).

**No data was written to live**: the only change was the migration.

### Full production build

`npm run build` **passes** (exit 0) now that Contentful credentials are in `.env`. That covers the typecheck, lint and all 26 static pages, with `/internal/onboarding`, `/internal/onboarding/[id]`, `/internal/onboarding/new` and `/api/onboarding/plan-approval` built. The only warning is the pre-existing supabase-js Edge Runtime notice, which the baseline shows too. **This closes the build caveat recorded in phases 2 to 7.**

### Follow-up for Tyrone

`.env` now holds the database password (`SUPABASE_DB_URL`), and the app never uses it. Remove that line when you don't need it, or keep it; `.env` is ignored by git either way.

---

## After stage 1: Tyrone's feedback (2026-11-27)

Tyrone tested the app and asked for three changes.

### 1. Plans set up the client's own accounts

> "all the services except for like VS Code will be created for the client, not anything BYTEFLOW proprietary"

**The registry was rewritten** (`src/lib/onboarding/tools.ts`):
- Every tool except developer-machine tooling now sets up **the client's own** account or project: their GitHub organization and repository, their Contentful account and space, their Figma team and file, their Paper workspace, their Framer project.
- VS Code, and the Claude Code developer sign-in, stay ByteFlow-side by design.
- Nothing references a ByteFlow-owned account, template or content model any more.
- Steps that only the client can do become **checklist items** (`humanOnly`): creating or confirming their GitHub organization or Figma team, and sharing the design file with their reviewers.
- **Every step that creates an account, grants access or contacts the client's team is flagged** and needs explicit confirmation.

**Plan for GitHub + Contentful + Figma + Paper:**

| Kind | Items |
| --- | --- |
| 6 steps | Create the website repository in the client's GitHub org; Give ByteFlow's developers collaborator access; Create the client's Contentful account and space; Set up the website content model; Invite the client's team to their Contentful space; Create the design file in the client's Figma team |
| 4 checklist items | The client creates or confirms their GitHub org; …their Figma team; Share the design file with the client's reviewers; Create the client's Paper workspace |

Because `basedOn` includes a hash of each tool's actions, **any plan built before this change is automatically rebuilt to draft** (with any approval withdrawn and logged) the next time its onboarding opens.

### 2. A layout that isn't one long column

The chosen design is **Tabs + board**:
- **Summary bar:** services, schedule (start → launch), tools, plan status, and a native `<progress>` bar for workflow items done.
- **Tabs: Workflow | Setup | Plan.** It's an ARIA tablist with arrow, Home and End keys, and the open tab is kept in the URL hash. The Workflow tab shows done/total and the Plan tab shows Draft or Approved.
- **Workflow:** a **board with one column per phase**, side by side, each column with a done count. Items are cards with the due date, status and document action. Done cards get a highlighted border.
- **Setup:** two columns. Client, Services and Schedule on the left; Tools on the right.
- **Plan:** steps and Approve on the left; the checklist and audit log in a side column.
- **Create mode** shows the two-column setup only.
- **Notices above the tabs:** "Onboarding saved" after a create, and the deleted-client warning, are now visible whichever tab is open.
- Fixed: "Approving…" showed while a plan was being built. Each button now shows its own pending label.

### 3. Purpose-built document templates

**Five built-in Document Builder templates** were added in a new **"Client Onboarding"** category (`builtInTemplates.ts`):

| Template id | Name | Contents |
| --- | --- | --- |
| `tpl-onb-discovery` | Discovery Questionnaire | Project details; **Your team** (the client's people); four question sections: organization, goals, content and brand, technical |
| `tpl-onb-requirements` | Website Requirements | Overview; goals; audiences; sitemap; functional requirements; content and integrations; quality standards; out of scope; sign-off |
| `tpl-onb-project-plan` | Project Plan | Project details; phases and milestones; team and responsibilities; how we work together; risks |
| `tpl-onb-meetings` | Meeting Schedule & Agenda | Meeting schedule; kickoff agenda; weekly check-in agenda |
| `tpl-onb-delivery` | Delivery Timeline | Project details; milestone dates; what we need from you |

- They appear in the Document Builder's **"+ New document"** chooser.
- Each workflow document item maps to its own template (`templates/website.ts`), replacing the earlier closest-fit general templates.
- **"Create document" now opens the editor immediately** on the new, pre-filled document.

**Pre-fill**, keyed by template id (`RULES` in `documents.ts`):
- **Project details:** Client, Current website, Services, Project start, Target launch (start + window), Delivery window, and Check-in cadence (`MEETING_CADENCE_DAYS`).
- **Discovery "Your team"** gets the client's CRM contacts (name, role, email). That table exists to mean the client's people, so this isn't a guess.
- **Meetings "When" and Delivery "Target date":** the workflow's own due dates for Kickoff, Requirements signed off, Project plan approved, Pre-launch review and Launch.
- Everything else, and every row the workflow doesn't schedule, keeps the template's `[placeholder]`.

### Verification

Lint, typecheck and the compile build pass. The browser suites were updated for the tabs, the new wording and the templates, and all pass on the final code:

| Suite | Result |
| --- | --- |
| Phase 3 API | 68 / 68 |
| Phase 4 browser | 43 / 43 |
| Phase 5 browser | 22 / 22 |
| Phase 5 review | 10 / 10 |
| Filter API | 8 / 8 |
| Phase 6 browser | 41 / 41 |
| Phase 7 guards | 19 / 19 |
| Phase 7 browser (network blocked) | 31 / 31 |
| Phase 5 engine | 31 / 31 |
| Phase 7 engine | 43 / 43 |

What the suites now cover:
- **Phase 4:** the keyboard-only walkthrough with the new field order (Schedule before Tools); dark and light at 1440, 1280 and 700 px with no overflow.
- **Phase 6:**
  - each document item names its own template;
  - Create opens the editor;
  - a double-click still makes one document;
  - every template's pre-fill is checked field by field;
  - the five templates show in the builder's chooser;
  - the CRM Documents list, F1, F12 and the delete/re-create path still work.
- **Phase 7:** the six client-owned steps and four checklist items; all flagged steps must be confirmed; approval makes **no outbound connection** (server blocker log and browser).
- **Engine:** two new checks. No step mentions a ByteFlow-owned account, and every non-developer step touches the client.

**Screenshots** are in `docs/onboarding-qa/layout/` and `phase4`–`phase7/` (gitignored).

**Live project:** no schema change was needed. These changes are code only.

---

## Phase 9: Stage 2 recon (read-only)

Deliverable: `RECON-STAGE2.md`. It holds the summary, decisions R1–R10, the data design, the route list and the risks, plus the four working reports verbatim as appendices A–D.

### Tyrone's answers that shaped it (2026-11-28)

- "I like the decisions." S2.1–S2.14 are confirmed.
- "if we cannot connect to the API for Contentful and the others, let's just make sure there are checklist for the manual stuff I need to complete." This produced:
  - S2.8, rewritten: no token fallback. If the Contentful app path fails, `import-model` becomes a checklist item.
  - S2.15, new: every plan step can be done by hand.
  - `howTo` instructions on every action.
- "The droplet is live." G.6 is closed.
- Developer accounts `Tjohnson245` and `tyrone-johnson245`, with a per-client choice of which to invite (S2.10).
- "The GH app & Contentful app I should be able to choose the email." This became S2.16: the account and email are chosen at registration, and nothing about them goes in code.
- The sandbox: "sure". Question 3 (the starter content model) wasn't answered, so the suggested placeholder set is used.

### Gate evidence

- **Citations.** Every code claim cites `path:line` and every vendor claim a URL read 2026-11-28, or is marked unverifiable with the reason. See the appendices.
- **All eight questions are answered.** Q4 names one primitive: the `onboarding_step_locks` insert lock.
- **Refutation attempts:**
  - (a) GitHub holds with caveats. "Zero repositories selected" is refuted as worded, which led to R7.
  - (b) Contentful holds with caveats. Cross-organization install on Free and Lite is unverifiable from docs, so the sandbox decides.
  - (c) The lock **held** in every race on the local stack: raw Postgres and supabase-js through PostgREST, 10 rounds × 20 each; an expired-lock race; a live lock; 20 separate processes.
- **Diff check.** `git diff --stat` shows only `RECON-STAGE2.md` and `PROGRESS-ONBOARD.md`.
- **No vendor API was called.** Only public docs were read.
  - The deploy check made 4 read-only GETs to the public byteflow.us site to see which stack answers.
  - The lock test ran on the local stack only, on a throwaway table that was dropped. The repo's `.env` was never read.

### Notes

- **Stage 1 QA scripts.** `PROGRESS-ONBOARD.md` said they were in `docs/onboarding-qa/`, but they were only in a temporary session folder. They're now in `docs/onboarding-qa/scripts/`. The phase 7 engine suite was re-run from there: **all checks passed**.
- **Deploy facts for later, not acted on:**
  - the droplet runs `main`'s Docker and Caddy stack, deployed by hand;
  - this branch is 13 ahead of `main` and 7 behind, with 6 conflicting files;
  - its compose file must not replace `main`'s on the droplet.

---

## Phase 10: Registry rewrite and stage 2 data layer

No outbound calls, no provisioners, no executor. Everything below ran on the local stack.

### What changed

- **Registry** (`src/lib/onboarding/tools.ts`), per `ONBOARD-08` §Registry:
  - Figma is now `manual` and Contentful `assisted`.
  - New actions: `github.accept-invites`, and `contentful.client-account`, `client-space`, `api-keys` and `invite-team`. `contentful.create-account` was replaced.
  - New fields on `PlanActionDef`:
    - `executor`, from a closed `EXECUTOR_KEYS` list in `types.ts`;
    - `needs` (Claude Code's briefing files need GitHub), with a compile-time check that each entry names a real tool;
    - `howTo`, required on every action.
  - The `howTo` text is `ONBOARD-08` §Manual checklist with the recon's menu-path corrections (`RECON-STAGE2.md` Q6). `getPlanAction` resolves a step id or a checklist key.
- **Step rule** (`plan.ts`; the rule is documented at the top of the file).
  - An action is a step only if all of these hold: its mode isn't manual, it isn't humanOnly, it has an executor, and every tool it `needs` is selected.
  - A step that needs other tools is stable-sorted after every step of those tools.
  - `PlanStep` gains `executor`, and `stepsMatchRegistry` compares it.
- **Fingerprint.** `toolsFingerprint` now hashes only the runtime fields: `key`, `action`, `touches`, `sensitive`, `humanOnly`, `executor` and `needs`. Editing `howTo` never withdraws an approval.
- **Instructions in the UI.**
  - `howto.ts` fills the `{{client}}`, `{{org}}`, `{{repo}}`, `{{developers}}` and `{{space}}` placeholders. Values it doesn't know show as visible `[placeholders]`.
  - `HowToDetails.tsx` is a collapsed "How to do this" `<details>`. It's on every checklist item in the Workflow's "Tool setup checklist" (through `renderExtra`) and in the Plan tab's checklist list.
  - The group hint now reads "Steps a person does, from the setup plan. Open one to see how."
- **Data layer.**
  - `tool_connections` and `provisioning_runs` are new `EntityName`s, listed in a new `SERVER_ONLY_ENTITIES`.
  - A compile-time check keeps them out of `CRM_ENTITIES`. `createStore` and the backup take `BrowserEntityName`, so browser code can't name them.
  - Their extracted columns are in `server.ts`.
  - Their validators **reject unknown keys** at every level (record, account, step, log entry, params). They limit step results to short ids, names and URLs, and allow only the collaborators and permission `push` in params.
  - `setup_plans` steps now need a known `executor`.
- **Migration** `supabase/migrations/20261128200000_onboarding_stage2.sql`:
  - `tool_connections`, unique on `(onboarding_id, tool_id)`;
  - `provisioning_runs`, unique on `(onboarding_id, approved_at)`;
  - `onboarding_step_locks` (R1).
  
  All three cascade from `onboardings`, have RLS enabled with zero policies, and use the same grant/revoke block. There's no secrets table.
- **Route.** `GET /api/onboarding/connections?onboardingId=` is self-gated and returns status and a label only.
- **Delete dialog.** It now also says that setup connections and run history are deleted, and that nothing in the client's own accounts is.
- **`.env.example`.** Every `ONBOARDING_*` variable is documented without values: where it's set (the droplet's `.env`, then `docker compose up -d`), the base64 PEM encoding commands, and that each one fails closed.
- **`tsconfig.json`** now excludes `docs/`. That folder is gitignored and now holds the QA scripts (R9), which would otherwise be type-checked by `tsc` and `next build`.

### Gate evidence

- **Lint, typecheck and build.**
  - `next lint` on every changed file: no warnings or errors.
  - `tsc --noEmit`: clean.
  - `next build`: exit 0, with `/api/onboarding/connections` listed.
- **Engine** (`docs/onboarding-qa/scripts/phase10-engine.ts`): **54 / 54 passed**, including the 12 review checks below. It covers:
  - GitHub + Contentful + Figma + Paper + Claude Code give **exactly** the 4 steps and 11 checklist items in `ONBOARD-08`, in order;
  - Claude Code without GitHub makes `briefing-files` a checklist item;
  - an automated-mode action with no executor is a checklist item;
  - a manual tool has no steps;
  - a `needs` step follows GitHub's steps whatever the tool order;
  - 3 runs give deep-equal results;
  - Paper is never a step;
  - every action has `howTo` with who, steps and a "done when";
  - a `howTo`-only edit leaves `basedOn` unchanged, while an action-text edit or a removed executor changes it;
  - a stage 1 approved plan is not valid and syncs back to draft with `invalidated`;
  - validators: a `token` field anywhere is refused, collaborators must be chosen, and admin permission is refused.
- **Database, local stack** (`phase10-db.ts` through `run-local.sh`, which refuses any URL but `127.0.0.1:54321`): **15 / 15 passed**.
  - `saveEntity` itself refuses a credential-shaped value or an unknown field, and writes nothing.
  - A round trip through `server.ts` for both entities.
  - The unique keys refuse duplicates.
  - The anon key gets **`42501`** on all three tables.
  - Deleting the onboarding cascades.
  - `pg_policies`: **0 rows**. RLS is on for all three.
  - Re-applying the migration gives only `already exists, skipping` notices.
- **Routes and browser** (`phase10-browser.mjs`, Edge, outbound-blocked dev server): **23 / 23 passed**, before and after the review fixes.
  - `GET` list, `GET` by id, `PUT`, `POST` and `DELETE` on `/api/crm/tool_connections` and `/api/crm/provisioning_runs` all return **404**.
  - The connections route returns 401 without a session, 400 for a bad id, and 200 `[]`.
  - The Plan tab shows 4 steps in order and 11 checklist items, each with "How to do this".
  - The GitHub install instructions cover the one-repository rule (R7). The Figma instructions are filled with the client's name. The Claude Code link goes to the official quickstart.
  - The Workflow's checklist shows 11 items with instructions.
  - A plan approved under the stage 1 registry, written straight into the local database, opens as **draft**. "Approval withdrawn" and the rebuild message show, and it's stored back with `invalidated` and executors.
  - The delete-dialog text is correct.
- **No outbound calls.**
  - Command: `grep -rniE "fetch\(|axios|XMLHttpRequest|node:https?|from 'https?'|undici|api\.github|octokit|api\.contentful|api\.figma|anthropic|WebSocket|EventSource|sendBeacon" src/lib/onboarding src/components/internal-tools/onboarding src/app/api/onboarding "src/app/internal/(protected)/onboarding"`. Result: no matches (exit 1).
  - Browser: no request left localhost.
  - Server blocker: the only attempts were the known pre-existing `cdn.contentful.com` calls from the layout's `getServiceOptions` (recorded in phase 7). None went to a setup vendor API.

### Stage 1 suites after the registry change

| Suite | Result | What changed in it, and why |
| --- | --- | --- |
| Phase 3 API | 68 / 68 | Its fixture plan step gained `executor: 'github.create-repo'`, because the validator now requires one. |
| Phase 4 browser | All functional checks pass (`SKIP_SHOTS=1`) | **The screenshot loop crashes headless Edge 158 on this machine.** It reproduced on the onboarding list and the CRM list, pages phase 10 didn't change, after about 13 navigations with full-page screenshots and no page errors. A one-time retry for `ERR_ABORTED` was added, and `SKIP_SHOTS=1` skips the loop; with it skipped, the two layout checks are vacuous. **Re-run the layout screenshots on a stable browser before relying on them.** |
| Phase 5 browser / review / API / engine | All pass | — |
| Phase 6 browser | All pass | — |
| Phase 7 engine | All pass | Contentful now has only `import-model` as a step, and Figma has none. The checklist set grows from 4 to 10 items. The tamper test moved from the removed `contentful.create-account` to `github.create-repo`. The R3 injected action gained an executor, since without one it's a checklist item. |
| Phase 7 guards | All pass | The stale-write and tamper tests moved from `figma.create-file` and `contentful.create-account` to `contentful.import-model` and `github.create-repo`. |
| Phase 7 browser (network blocked) | All pass | 6 steps become 3; Contentful mode shows Assisted with no Figma step; the checklist set is 10; removing a step leaves 2. |

### Decisions taken under "keep going"

- **`howTo` is stored with `{{token}}` placeholders and filled only when displayed.** Unknown values render as visible `[placeholders]`, so nothing is invented.
- **Old onboardings keep their snapshotted modes** (for example Figma `assisted`) until they're next saved, when the save re-snapshots them from the registry. The step rule no longer depends on that: an action without an executor is a checklist item whatever the mode.
- **QA scripts live in `docs/onboarding-qa/scripts/`** (gitignored, R9), so `tsconfig.json` excludes `docs/`.
- **The local test database was briefly unavailable.** Docker Desktop had stopped and was restarted locally; the local Supabase containers came back on their own.

### Adversarial review: findings and what was done

A separate reviewer read the diff cold. There were no crash bugs. Findings, all fixed unless noted:

1. **The new validators never ran.** `saveEntity` didn't validate, and the server-only entities never pass through the generic handlers. **Fixed:** `server.ts` now validates `SERVER_ONLY_ENTITIES` on every `saveEntity` and `saveEntities` call and throws `InvalidRecordError` without writing. The generic `apiHandlers` now take `BrowserEntityName`, so they can't be handed a server-only entity.
2. **A token could still be stored** under an arbitrary step-result key, or in long free-text fields. **Fixed:**
   - result keys are restricted per executor (`STEP_RESULT_KEYS` in `types.ts`);
   - every string in a server-only record is scanned for credential shapes (`gh*_`, `github_pat_`, `CFPAT-`, PEM blocks, JWTs, bearer values);
   - email and identifier fields are capped in length.
3. **Step order and dependencies weren't enforced at approval.** **Fixed:**
   - `stepsMatchRegistry` now requires the stored steps to keep the registry's relative order;
   - the new `stepDependencies` covers the earlier steps of the same tool plus the steps of every tool in `needs`;
   - `approvalProblems` refuses a plan in which a step that will run relies on one that was removed or skipped.
4. **Smaller items:**
   - **Fixed:**
     - repository names `.` and `..` are refused;
     - the GitHub login pattern is relaxed to letters, digits and hyphens, not leading, which is still path-safe;
     - `rank` keeps a `needs` step in place when its tool already comes after what it needs;
     - a run's `approvedAt` must use the exact `toISOString` spelling;
     - "How to do this" links only URLs written in the registry, so a client name that is a URL never becomes a link, and trailing punctuation is trimmed;
     - each disclosure has a visually hidden item title for screen readers;
     - `.env.example` wording is fixed, and the PowerShell command uses `Resolve-Path`.
   - **"Outside production" is now an explicit flag:** `ONBOARDING_ALLOW_CLIENT_ACCOUNTS=true`, set on the live droplet only. Anywhere else, only sandbox accounts can be touched. `NODE_ENV` isn't used, because it is `production` under any `next start`. S2.13 in `ONBOARD-08` and phases 11 and 14 were updated to match.
   - **Not changed:** an onboarding saved before phase 10 keeps its old snapshotted modes until it's next saved. That save withdraws an approval made in between, even when the steps are the same. This is a one-time effect of the existing fingerprint design and is acceptable.

### To apply to the live project (Tyrone only; not run)

From the repo root, with the Supabase CLI linked to the live project:

```
npx supabase@3.4.0 db push --dry-run   # should list only 20261128200000_onboarding_stage2.sql
npx supabase@3.4.0 db push
```

Nothing in phase 10 needs it live yet: no code writes the new tables until phase 11. Apply it together with the deploy that ships phase 11 or later.

---

## Phase 11: Executor core (fake provisioners)

This phase adds the machinery that runs an approved plan's steps, with **fake provisioners only**. It makes **no outbound call**: `ALLOW_RULES` in `http.ts` is empty, and no real provisioner exists yet.

### What was built

- **Attach point** (`plan-approval/route.ts`, `STAGE 2 ATTACH POINT`).
  - After the approved plan is stored, `ensureRunAfterApproval` creates the `provisioning_runs` record: status `ready`, steps `pending`, steps skipped in review marked `skipped`.
  - A run from an earlier approval becomes `superseded`.
  - It's store-only and best effort: if it fails or the lock is busy, the provision routes create the run lazily (R3).
- **Pure run rules** (`src/lib/onboarding/run.ts`, browser-safe):
  - `newRun`, `runStepProblem`, which enforces strict order, Start-first, too-soon and by-hand-required;
  - `markByHand`: dependants become `by-hand-required`, using `stepDependencies`;
  - `withCompletion`, `stopRun`, `supersedeRun`;
  - a monotonic, server-stamped `appendRunLog`.
- **Provisioner contract** (`provision/types.ts`):
  - `{ check, run }`, where `check` returns `done` (adopt), `absent` or `conflict` (block; never overwrite);
  - `RetryableError` (with `notBefore`), `PermanentError` and `RevokedError`;
  - the context carries `earlier` (this run's results) and `previous` (this step's results from earlier runs, so ownership can be proved by stored ids after a re-approval).
- **Executor** (`provision/executor.ts`, server-only).
  - Checks, in order:
    1. kill switch;
    2. `ONBOARDING_PROVISIONERS`;
    3. onboarding exists and its client isn't deleted;
    4. `isApprovalValid`;
    5. run and step state;
    6. strict order;
    7. connection and the sandbox rule (`ONBOARDING_ALLOW_CLIENT_ACCOUNTS`, else `ONBOARDING_SANDBOX_ACCOUNTS`);
    8. the lock;
    9. **all of it re-read and re-checked under the lock**.
  - Then `check()` → `run()`.
  - The attempt is recorded **before** calling out, so a crash leaves a trace.
  - Every run write is compare-and-set (`saveEntityIfUnchanged` on `data->>updatedAt`) and happens under the lock. The lock is released in `finally`; a failed release can't mask the outcome, and the TTL frees it.
  - Start setup checks that collaborators come from `ONBOARDING_GITHUB_COLLABORATORS` (S2.10).
  - `markStepByHand` makes no outbound call. It skips checks 1, 2, 6 and 7 and is open to any signed-in user (S2.15).
  - `GET` reconciles lazily (R4), as actor `system`: it stops runs whose approval is invalid, supersedes old ones, and makes sure a run exists. Once an approval is withdrawn, it returns the latest stopped run.
- **Outbound boundary** (`provision/http.ts`):
  - hosts allow-listed exactly; HTTPS; `redirect: 'error'`;
  - an anchored method and path allow-list, with no `DELETE` at either the type or runtime level;
  - path checks: no dot segments, no encoded slashes, no unencoded segments;
  - a per-request timeout capped by the step deadline, and nothing is sent once the deadline has passed;
  - errors: 429, rate-limited 403 (including a body saying "secondary rate limit") and 5xx are `retryable`. A 5xx waits only for `Retry-After`. Any 4xx the provisioner didn't `accept` throws `PermanentError`;
  - redaction, including registered minted tokens through `Outbound.redact`;
  - a `blocked` test mode that's ignored in production builds.
- **Lock** (`server.ts`):
  - `tryAcquireStepLock`: delete the expired row, then INSERT; `23505` means held;
  - `releaseStepLock`, by holder token;
  - `stepLockHeldBy` and `stepLockBusy`.
  - TTL is 120 s and the step deadline 60 s. Outside production builds, tests may shorten the TTL with `ONBOARDING_LOCK_TTL_MS`.
- **Fakes** (`provision/fakes.ts`, test-only): `ok`, `fail-once`, `fail-permanent`, `exists-ours`, `exists-not-ours` and `slow`.
  - They're chosen per onboarding through a JSON file, `ONBOARDING_FAKE_CONFIG`.
  - Every call is logged to `ONBOARDING_FAKE_LOG`, so tests can prove "exactly once". Created state goes to `ONBOARDING_FAKE_STATE`, so a step killed mid-flight is adopted after a restart.
  - `registry.ts` consults them **only when `NODE_ENV !== 'production'`**, and they never reach a client bundle.
- **Routes.** `GET` and `POST /api/onboarding/provision`, with POST actions `start`, `run` and `by-hand`. Both are self-gated, and there's one step per request.
- **Setup panel** (`SetupPanel.tsx`, on the Plan tab once approved):
  - **Showing state:** each step's status, attempts, result links, error and retry time; the run's status badge; a collapsible server-stamped "Setup log"; earlier runs.
  - **Starting and continuing:** Start setup (with a confirm listing the steps) runs the steps in order from the browser and stops at the first that doesn't finish. Continue setup and Retry (both disabled until `notBefore`) carry on from there.
  - **By hand:** "Do it by hand" opens the step's `howTo` and offers **Mark done by hand**, with a confirm.
  - **When automatic setup isn't available** (off, not on the allow-list, or not configured), the panel says why in one line, hides Start, and opens every step's by-hand instructions.
  - **Busy and withdrawn states:** while a step holds the lock, the panel re-checks every 3 s and offers Refresh. When an approval is withdrawn, it shows what the stopped run had already done.
  - It joins the page's write interlock.
- **Plan tab copy.** "Approving only stores the plan and prepares a setup run: nothing is executed and no third-party service is contacted. Nothing runs until you press Start setup, and every step can be done by hand."

### Gate evidence

Everything ran on the local stack, through `dev-local-p11.sh`: the outbound blocker preloaded, fakes only, lock TTL 8 s, slow fake 3 s.

| Suite | Result |
| --- | --- |
| `phase11-engine.ts` (run rules and `http.ts` with an injected fetch) | **42 / 42** |
| `phase11-api.ts main` (real routes) | **all passed**, two runs |
| `phase11-api.ts other-user` (a second local user, not on the allow-list) | **3 / 3** |
| `phase11-api.ts kill-1` / `kill-2` (server killed mid-step) | **all passed**, before and after the review fixes |
| `phase11-api.ts off` and `phase11-browser.ts off` (kill switch off) | **all passed** |
| `phase11-browser.ts on` (approve in the UI → Start setup → all done) | **8 / 8** |
| `phase10-db.ts` (now also compare-and-set) | **17 / 17** |

Spec gate items:

- **Network blocked.**
  - A full run of a **4-step** plan with fakes made **0** attempts to any setup vendor; the server blocker log was checked.
  - Approval through the UI made none either. (The spec said a six-step plan; the stage 2 registry produces at most 4.)
  - The browser made no request outside localhost.
- **Refusals with no attempt recorded and no fake called:**
  - kill switch off → **503 OFF** with a clear message, and the panel says so;
  - user not on the list → **403 NOT_ALLOWED**, and the panel says "not-allowed";
  - account not on the sandbox list → **403 NOT_SANDBOX**;
  - no connection → **409**, "Waiting: the client installs the ByteFlow Setup app…".
- **Tools changed after approval** in "another tab" (a direct PUT of the onboarding): the next step gets **409 NOT_APPROVED**, the run is `stopped` with the reason logged, nothing is called, and a by-hand mark is refused too. GET still shows the stopped run.
- **Exactly once.** Of **20 concurrent POSTs** for one step, exactly **one returned 200 and nineteen 409**, and the fake `run()` was called **exactly once**.
- **fail-once:** the first attempt is `retryable` with `notBefore`; an immediate retry gets 409 "Too soon"; a retry after 1.3 s succeeds with **2 attempts**.
- **fail-permanent:** `failed`, with no automatic retry: still 1 call and 1 attempt after waiting.
- **Order:** running step 2 before step 1 → **409**, "Earlier steps must finish first". Before Start setup → 409 "Start setup first".
- **Killed mid-step.** The dev server was killed while the slow fake was running. After a restart and the lock TTL:
  - the step is `pending`, with 1 attempt recorded;
  - Retry runs `check()`, which **adopts** what the killed attempt created;
  - `run()` was called once in total, so there's no duplicate.
- **exists-not-ours:** `blocked`, with a plain explanation. Only `check()` was called; `run()` never was.
- **Reload** restores the run state and the log. Timestamps are in non-decreasing order, and every entry has an actor.
- **By hand:**
  - with the kill switch off, all 4 steps were marked by hand, with 4 server-stamped `by-hand` entries, 0 fake calls and 0 vendor attempts;
  - marking step 1 by hand makes the invite and briefing steps `by-hand-required`, and an automatic run of one is refused;
  - a `failed` or `blocked` step can be finished by hand, and the run continues and completes.
- **Generic routes:** `/api/crm/provisioning_runs` and `/api/crm/tool_connections` → **404**.
- **Lint and typecheck:** clean. **`next build` exit 0**, with `/api/onboarding/provision` listed. No client chunk references the fakes.
- **Stage 1 and phase 10 suites after phase 11:** all passed: phase 3, 4 (`SKIP_SHOTS=1`; see phase 10), 5 (browser, review and API), 6, 7 (guards and browser) and 10 (browser and database).
- **One test update:** phase 7 browser now targets the withdrawal alert. The stopped run's log, newly shown in the Setup panel, also contains the words "approval was withdrawn".
- **Server blocker over the whole session:** only `cdn.contentful.com` (744) and `registry.npmjs.org` (6). Both are pre-existing and known; there was no setup vendor. Two orphan onboardings left by the crashed phase 4 runs were deleted from the local database before the rerun.

### Adversarial review: findings and what was done

A separate reviewer read the code cold. Everything below was fixed, and the fixes are tested.

- **Bugs:**
  - **Setup could stall.** After the Start loop stopped, a step with 0 attempts had no button. Fixed with **Continue setup**, and Retry now carries on after a success.
  - **A run with every step skipped never completed.** Fixed: it completes on creation and on start.
  - **A failed lock release could replace the real outcome.** It's now caught; the TTL frees the lock.
  - **A 5xx could be delayed by GitHub's routine `x-ratelimit-reset`.** A 5xx now waits only for `Retry-After`. A secondary-limit 403 identified by its body is now retryable, waiting at least 60 s.
- **Risks:**
  - a 2xx whose body read fails is now `retryable`, never a crash;
  - nothing is sent past the deadline;
  - collaborators must come from `ONBOARDING_GITHUB_COLLABORATORS`;
  - exact-value redaction uses the registered minted tokens;
  - the check-then-write fence is replaced by a **compare-and-set** write;
  - `previous` results are passed to `check()` so a real provisioner can adopt after a re-approval;
  - a 4xx not in `accept` now throws `PermanentError`.
- **UI:**
  - busy state re-polls, with a Refresh button;
  - Retry and Mark buttons get step-specific `aria-label`s;
  - Retry is disabled until `notBefore`;
  - stopped runs are shown when an approval is withdrawn;
  - lazy reconcile logs as `system`;
  - the `token` redaction no longer eats ordinary prose.

---

## Phase 12: GitHub provisioner

This phase builds the GitHub steps. **No request was sent to the real GitHub.** Every test used a local mock of the GitHub API, either in-process or served on `127.0.0.1:4010`. The spec's final gate item, the **sandbox run, is not done**: it needs Tyrone's explicit go-ahead, a registered app and a practice organization (below).

### What was built

- **App registration fields.** `src/lib/onboarding/provision/github/app-manifest.json`, outside the gitignored `docs/`, lists:
  - a public app, installable by any account;
  - repository permissions only: Repository creation (write), Administration (write), Contents (write), Metadata (read);
  - no webhook, setup URL, callback or user authorization.
  
  Tyrone registers it under whichever account he chooses (S2.16).
- **Keys** (`provision/keys.ts`). A base64 single-line PEM, validated (alphabet, header, `createPrivateKey`, RSA ≥ 2048), cached by raw value. Errors name the variable, never the value.
- **Auth** (`github/auth.ts`):
  - an RS256 app JWT, with `iat` 60 s back, `exp` 9 minutes ahead, and `iss` set to the app id;
  - installation tokens minted per step and scoped to the new repository for the later steps;
  - both are registered for redaction, kept in memory only, and never stored or returned;
  - a 404 or 403 when minting means revoked.
- **Connect, with no inbound redirect** (`github/connect.ts` and `POST /api/onboarding/connections`):
  1. `check` looks up `GET /orgs/{org}/installation` with the app JWT and verifies it: an Organization, matching login, not suspended, repository selection reported, and administration/contents write plus metadata read.
  2. `save` re-verifies, requires the same installation id as the check, and stores `installationId`, `accountId` and `accountLogin` under the step lock.
  3. Switching to a **different** organization while the active run has done GitHub work is refused (`ACCOUNT_CHANGE`).
  
  The lookup is outbound, so it sits behind the kill switch, the allow-list, "GitHub configured" and the sandbox rule.
- **Provisioners** (`github/provisioners.ts`):
  - **`create-repo`**:
    - adopts only by the stored repository id (from this run or an earlier run, matching the owner id);
    - a taken name with no stored id, or a 301 (renamed), is a **conflict**, never adopted by name;
    - it runs `POST /orgs/{org}/repos` with `private: true, auto_init: true`, and a 422 there is a conflict.
  - **`grant-access`**:
    - checks each frozen developer **per user**, plus live, non-expired invitations;
    - never re-invites and never PUTs an existing collaborator, which could lower their access;
    - invites with `push`, one at a time, at least 1 s apart.
  - **`commit-briefing`**:
    - one commit through the Git Data API, `force: false`, with a marker in the message, so `check()` finds it;
    - it **refuses to overwrite** an existing `CLAUDE.md` or `docs/PROJECT.md`;
    - only a genuine non-fast-forward is retried; a protected branch or organization rule fails with GitHub's reason.
  - **Inaccessible repository:** retried for 3 attempts, then a permanent failure with a plain explanation.
- **Briefing files** (`src/lib/onboarding/briefing.ts`, pure). `CLAUDE.md` and `docs/PROJECT.md` are rendered only from the record: client name (tidied to one line, with `|` escaped), services, tools, start date and target launch. Everything else is a `[placeholder]`. The same function serves the provisioner and the Setup panel's **Download** buttons, which are the by-hand path.
- **Outbound** (`http.ts`):
  - 18 anchored GitHub rules, and **no `DELETE`**;
  - `redirect: 'manual'` with a 3xx reported, never followed, and not retried forever;
  - `ONBOARDING_MOCK_API_ORIGIN` points requests at a loopback mock for tests. It's ignored in production builds and accepts only `http://127.0.0.1` or `localhost`.
- **Setup panel UI**:
  - the **GitHub connect card**: status, the install link with the one-repository rule, the organization field, Check, and "Yes — connect `<org>`";
  - the **Start setup form**: repository name (suggested `<client-slug>-website`), developer checkboxes from `ONBOARDING_GITHUB_COLLABORATORS` with none pre-ticked, and exact confirm text;
  - by-hand instructions filled with the frozen repository, the developers and the connected organization;
  - briefing downloads.
  
  Start setup requires the GitHub details when GitHub steps will run, and at least one developer only when the invite step runs.
- **Deviation: where the connect card lives.** It's in the Setup panel on the Plan tab, not the onboarding form's Setup tab, so that connecting, starting and the step statuses are in one place.

### Gate evidence

| Suite | Result |
| --- | --- |
| `phase12-contract.ts` (provisioners, auth and connect against an in-process mock) | **39 / 39** |
| `phase12-e2e.ts` (real routes and UI, dev server → mock on loopback) | **31 / 31**, twice after the review fixes |
| Regression on the fake-provisioner server: phase 3, 7 guards, 7 browser, 10 browser, 10 engine, 11 engine, 11 API, 11 browser | all pass |

Spec gate items:

- **Contract tests against a local mock** (no real calls):
  - created;
  - 422 for a taken name with no stored id → conflict; another onboarding wanting the same name is **blocked**;
  - 409 (repository initialising) → retryable, then success;
  - 403 with `Retry-After` → recorded with `notBefore` about 90 s later, and no immediate retry;
  - an invitation already pending → no re-invite (one PUT on the retry); an expired one is re-sent;
  - a personal account, a suspended installation or missing permissions → refused at connect;
  - an org not on the sandbox list → 403 before any call;
  - a revoked installation → step `failed`, connection `revoked`, "reconnect", and the next run is refused, so nothing loops;
  - a developer not in the env list, or none ticked → refused before any call.
- **End to end:**
  - connect → start → three steps run for real against the mock → complete, with one repository, one invite and one commit;
  - **re-approval → re-run → every step adopted, with no duplicates**.
- **The only way out.** Only `provision/http.ts` calls `fetch` in `src/lib/onboarding`.
- **No secrets leaked and nothing deleted:**
  - no allow-list rule uses DELETE, and the mock never received one;
  - no minted token or JWT appears in any result, error, database row or the dev-server log; the minted values were searched for;
  - the dev server's blocker log shows **no** attempt to reach the real GitHub.
- **Lint, typecheck and `next build`:** pass. No client chunk contains the mock-origin or fake switches.
- **Sandbox run: NOT DONE.** It needs, from Tyrone:
  - the GitHub App registered from `app-manifest.json`;
  - the `ONBOARDING_GITHUB_*` values;
  - a practice organization with the app installed;
  - his explicit go-ahead in a session.

### Adversarial review: findings and what was done

All of these were fixed, and the fixes are tested:

1. **A protected branch was retried forever.** A 422 on the ref update was always treated as "the branch moved". Now only "not a fast forward" retries; anything else is permanent with GitHub's reason.
2. **Redirects looked like network errors.** A 301 counted as a retryable network error. Now a 3xx is a permanent "moved" result, and on the name lookup it's a conflict.
3. **Skipping the invite step still sent a developer.** It now sends none; Start setup requires a developer only when invites run.
4. **Some failures could retry forever, and the org could be switched mid-run.** "Not visible yet" now becomes permanent after 3 attempts. The connection save takes the lock and refuses an organization switch mid-run.
5. **One token wasn't scoped to the repository.** Tokens for the later steps are now scoped from the start.
6. **The briefing commit could overwrite edited files.** It now refuses if either file already exists.
7. **Expired invitations counted as pending.** They're now ignored.
8. **Smaller fixes:**
   - collaborators are checked per user, and an existing collaborator is never PUT;
   - the conflict text is clearer;
   - the repository name field no longer snaps back when cleared;
   - the connect card has `role="group"`;
   - the client name is tidied in the briefing files;
   - the `http.ts` header comment is updated.

---

## Phase 13: Contentful provisioner

This phase builds the content-model step. **No request was sent to the real Contentful.** Every test used a local mock of the Management API. The **sandbox run isn't done**: it needs Tyrone's go-ahead, a registered app and a practice space.

### What was built

- **Starter model** (`src/lib/onboarding/contentfulModel.ts`, pure). This is the **placeholder** set, marked `TODO(tyrone)` (S2.12), with fixed ids: `seoMetadata`, `page`, `navigation` and `siteSettings`, version `0.1-placeholder`. The same model renders a `contentful space import` file and a field list for the by-hand path.
- **App identity** (`provision/contentful/auth.ts`):
  - an RS256 JWT with `iss` set to the app definition id and at most 10 minutes' life, exchanged for an app access token for one space environment (`POST …/app_installations/{app}/access_tokens`);
  - the token is in memory only and registered for redaction;
  - a 403 or 404 means not installed or revoked;
  - a 401 means our key or id is misconfigured (permanent).
  
  The reviewer confirmed that the JWT claims, the path and the response field match `contentful-management`'s `createAppAccessToken` in `node_modules`.
- **Connect** (`POST /api/onboarding/connections`, `toolId: 'contentful'`):
  - `check` proves the installation (the token exchange works only there), reads the environment (it must be `ready`) and, best effort, the space's own name;
  - `save` stores the space id, environment id, app definition id and label under the step lock.
  
  It uses the same gates as GitHub: kill switch, allow-list, configured, and the sandbox rule on the space id. Switching spaces mid-run is refused.
- **Provisioner** `contentful.content-model`. For each type:
  - absent → `PUT`, then publish;
  - present, **identical** (name, description, display field, and fields including validations and defaults) and published → adopt;
  - identical but unpublished → publish;
  - different, even only in a draft → **conflict**, never overwritten or published;
  - a `409 VersionMismatch` → re-read and decide again (bounded), never forced.
  
  Requests are paced at about 6 per second, and a 429 uses `X-Contentful-RateLimit-Reset`. If the server's app id differs from the one the space was connected with, that's a permanent config error, not "revoked".
- **Outbound:** 6 Contentful rules — the token, `GET` space, `GET` environment, `GET`/`PUT` content type, and publish. No entries, assets, users, spaces writes or API keys, and **no `DELETE`**.
- **Start setup:** the **server** freezes the content-model parameters (current version and ids) and ignores whatever the browser sends.
- **UI:**
  - the Contentful connect card, with the install deeplink, space ID and environment, Check, and a confirm that shows the space name where it can be read;
  - the Start form names the 4 types, "placeholder model" and the space;
  - the step shows "Placeholder model (0.1-placeholder)";
  - by hand: download `content-model.json` (CLI import) and the field list.
  
  The `howTo` now says to publish after a CLI import.
- **S2.8 is not triggered.** Nothing so far shows the app path can't work; the sandbox decides. If it fails, removing `executor` from `contentful.import-model` makes it a checklist item with the downloads above. No token fallback exists.

### Gate evidence

| Suite | Result |
| --- | --- |
| `phase13-contract.ts` (in-process mock) | **20 / 20** |
| `phase13-e2e.ts` (real routes and a short UI check, dev server → loopback mock) | **16 / 16**, twice after the review fixes |
| Regression: phase 12 contract and e2e; phase 10 browser and engine; phase 11 engine, API and browser | all pass |

Spec gate items:

- **Contract tests:**
  - absent → created and published;
  - identical → adopted with **0 writes**;
  - different → conflict with **0 writes**: a changed field, a draft that only adds a validation, or a changed description;
  - `409 VersionMismatch` → re-read and published with the current version;
  - 429 with the reset header → retryable, not before about 7 s;
  - app not installed → connect refused;
  - app uninstalled later → `revoked`.
- **End to end:**
  - connect → start → 4 types created and published;
  - re-approval → re-run → **every type adopted, 0 writes**;
  - a type renamed by hand → **blocked**, nothing overwritten;
  - uninstalled → failed and revoked;
  - a space not on the sandbox list → 403 before any call.
- **The only way out:** only `http.ts` calls `fetch`. There's no `DELETE` in the rules, and the mock never received one.
- **No secrets:** no app token appears in any result, error, database row or the server log; the minted values were searched for.
- **Lint, typecheck and `next build`:** pass.
- **Sandbox run: NOT DONE.** It needs, from Tyrone:
  - the Contentful app definition registered in the organization he chooses;
  - its key pair;
  - a practice space with the app installed;
  - his explicit go-ahead.
  
  It settles the one unverifiable vendor point: whether a Free or Lite organization can install another organization's app.

### Adversarial review: findings and what was done

1. **The confirm step didn't identify the space.** Fixed: the space name is read when the app may, the space ID and environment are shown, and Tyrone is told to match the ID to what the client sent.
2. **"Identical" ignored validations, defaults and the description,** so a client's draft could be published. Fixed: those are compared, so any difference is a conflict.
3. **The browser could send an empty or stale model.** Fixed: the server sets the parameters.
4. **A wrong app id on our side could mark a client's connection revoked.** Fixed: an app-id mismatch is a permanent config error; connect says "not installed — or this server's app id is wrong".
5. **Smaller fixes:**
   - `run()` checks that the environment is ready, and paces that read;
   - `environmentId` is validated, and the id pattern refuses `.` and `..`;
   - the "adopted" log text no longer claims stored-id proof;
   - the `howTo` adds "publish after import", and the environment wording isn't hard-coded to master.

---

## Phase 14: Runbook, disconnect, readiness (pilot NOT run)

### What was built

- **`RUNBOOK-ONBOARDING-SETUP.md`** at the repo root covers:
  - **One-time setup**, as a tick-box list: sandbox accounts, registering both apps under accounts Tyrone chooses, the droplet `.env` table with the base64 key commands, `docker compose up -d`, the Server setup check, the live migration commands, and deploying via a merge into `main`.
  - **Per client:** the client's tasks, connecting, and the Start setup form.
  - **When a step doesn't finish:** each state, what it means, and what to do.
  - **Undoing a setup by hand:** what each step creates and where a person removes it.
  - **The sandbox run** script.
  - **Key rotation.**
- **Disconnect** (`POST /api/onboarding/connections { action: 'disconnect' }`, executor `disconnect()`):
  - it removes ByteFlow's connection record under the step lock; nothing in the client's account changes, and run history is kept;
  - it returns exactly what the client must uninstall;
  - the **Disconnect** button on each connect card confirms first.
  
  There's no "app deletes its own installation" action: the app has no `DELETE` anywhere (S2.5).
- **Revocation** was already built in phases 12–13: an uninstalled app → `revoked` on next use → "reconnect", and nothing retries in a loop.
- **Readiness** (`GET /api/onboarding/readiness`, self-gated) returns yes/no and counts only:
  - kill switch, allow-list set, "you are on it";
  - GitHub id, slug and key usable, and the number of developer accounts;
  - Contentful id and key usable;
  - client accounts allowed, or the number of sandbox accounts.
  
  The Setup panel shows it as **Server setup check**.

### Gate evidence

- **`phase14-e2e.ts`** (real routes and UI, mock vendors on loopback): **all passed, three runs in a row**.
  - **Disconnect:**
    - returns 200 with the uninstall instructions;
    - a database query proves the record is gone, while the run history is intact (step 1 still succeeded);
    - the next GitHub step is refused **409 NOT_CONNECTED**, "Waiting: the client installs…";
    - the other tool's connection is untouched, and a second disconnect gets 404.
  - **Readiness:** everything reads present, and the JSON contains **none** of these values, searched for directly: app id, slug, Contentful app id, developer username, sandbox org, sandbox space, both ends of the base64 key, the user's email. No session → 401.
  - **UI:** Disconnect asks first and then shows the uninstall steps. The Server setup check lists items with no values.
- **A bug the tests found and fixed:** the "Disconnected" message lived in the button, which unmounts once the connection is gone. The connect card now keeps it.
- **Regression after phase 14:**
  - phase 12 e2e and 13 e2e;
  - phase 11 API and browser;
  - phases 3, 5 API, 6 browser, 7 guards, 7 browser and 10 browser;
  - all engines.
  
  All pass. The phase 6 fixture gave both contacts the same `createdAt`, so their order was arbitrary on a tie. That's a pre-existing test fragility, now fixed in the fixture; the document code is unchanged since stage 1.
- **Lint, typecheck and `next build`:** pass, with `/api/onboarding/readiness` listed.

### Not done, and why

The **runbook walk-through by someone reading only the runbook** and the **pilot** both need real accounts and Tyrone's explicit go-ahead. Each item below needs him:

1. Register the GitHub App and the Contentful app (runbook A2–A3).
2. Put the settings on the droplet (A4).
3. Apply the stage 2 migration to the live database (A5.1).
4. Deploy the branch: merge into `main` and deploy (A5.2).
5. Say "go" for the sandbox run (E), then for one real client.

---

## Stage 2: hand-off for Tyrone (2026-11-28)

| Phase | Commit | State |
| --- | --- | --- |
| 9 Recon | `4f63566` | Done |
| 10 Registry and data | `dbdc555` | Done (migration on the local stack only) |
| 11 Executor | `568cdeb` | Done (fakes) |
| 12 GitHub | `1b8cba3` | Done against a mock; **sandbox run waits for you** |
| 13 Contentful | `29b5a64` | Done against a mock; **sandbox run waits for you** |
| 14 Runbook, disconnect, readiness | this commit | Done; **pilot waits for you** |

**What it does today, with nothing configured.** The Plan tab shows every step with **How to do this** and **Mark done by hand**, and the Workflow's checklist has instructions on every item. Automatic setup stays off until the settings in the runbook are on the droplet: kill switch, allow-list and app keys. With them, it sets up GitHub (repository, invitations, briefing files) and the Contentful content model in the client's own accounts.

**Nothing has touched a live system:**
- no push and no deploy;
- no live database change;
- no call to GitHub or Contentful;
- all testing on the local stack, with vendor mocks on loopback.

---

## Release merge into `main` (2026-11-28)

Tyrone said: "make sure everything works and go ahead and complete the end to end merging". The merge was done locally on `release/onboarding-stage2` (`ba4c0d1`), and local `main` was then fast-forwarded to it. **Nothing was pushed, deployed or applied to the live database.**

### What the merge brings into `main`

- **The onboarding work:** stage 1 and stage 2 (15 commits).
- **Four commits from `dev`, which the onboarding branch was based on:**
  - the **site-audit** tool: a `/internal` page and API, plus a separate Python service in `wp-audit-service/`;
  - a Render blueprint (`render.yaml`, branch `dev`).
  
  On the droplet, the site-audit page reports "not configured" (501) until `AUDIT_SERVICE_URL` points at a running audit service. Running that service on the droplet (about 2 GB RAM) is Tyrone's decision.

### Conflicts and how they were resolved

| File | Resolution |
| --- | --- |
| `Dockerfile`, `docker-compose.yml`, `Caddyfile` | **`main`'s versions, unchanged**: the live droplet stack (app + Caddy) |
| dev's `docker-compose.yml` (app + Python audit service) | Kept as **`docker-compose.local.yml`**, for local use only. `npm run docker:up` / `docker:down` point at it. |
| `.dockerignore` | dev's stricter version: keeps `.env*`, docs and the Python service out of the web image. Nothing the build reads is excluded. |
| `.gitignore`, `package.json` | Both sides combined. There are no dependency changes against `main`, and the lockfile is consistent (`npm install --package-lock-only` changes nothing). |

### Verification of the merged tree

- **`tsc`:** clean. **`next lint`**, the whole project: no warnings or errors. A clean **`next build`** succeeds; its only warning is the existing Supabase-in-Edge-middleware note.
- **Docker image built exactly as the droplet does** (`docker compose -f docker-compose.yml build app`, with `main`'s Dockerfile): it **builds** (313 MB).
- **That production image, run against the local Supabase stack** (Supabase env overridden to the local stack; the live database was not used):
  - `/` and `/internal/login` return 200;
  - `/api/onboarding/readiness` and `/api/onboarding/provision` return 401 without a session;
  - phase 3 API gate: **68 / 68**;
  - phase 5 API: **all passed**;
  - phase 4 browser (functional; screenshots skipped, see phase 10), phase 5 browser and phase 6 browser: **all passed**;
  - smoke test: the onboarding list renders, readiness shows automatic setup **off** with no values, and the Setup view says "off" so the plan works as a checklist. Running a step is refused, and nothing is called.
- **The dev-server suites (phases 7–14)** were last run on the feature branch. The merged tree differs from it only in the infrastructure files above and `main`'s own `migrations/` and `scripts/migrate-dev.sh`, with no application code.

### Still to do (each needs Tyrone's explicit go-ahead)

1. **Push `main`** (and the feature branch, for history).
2. **Apply `20261128200000_onboarding_stage2.sql` to the live project**, the same way as stage 1: `db push --dry-run`, then `db push --db-url` from `SUPABASE_DB_URL`, then read-only checks.
3. **Deploy on the droplet**, using Tyrone's usual procedure, which isn't recorded in the repo. **Leave all `ONBOARDING_*` settings out at first**, so automatic setup stays off.

### Pushed and migrated (2026-11-28, Tyrone's go-ahead: "Push + live migration")

- **Pushed** `main` (`ca8e167` → `8a3a08c`) and `feat/onboarding-app`. **CI on `main` passed**: lint, typecheck and build.
- **CodeQL** raised one alert in the new code: `js/incomplete-sanitization` in `briefing.ts`, where backslashes in the client name weren't escaped before pipes. It was fixed in `f92731d`, and CI and CodeQL passed again. No open alert remains in the onboarding code; the 21 open alerts elsewhere in the repository predate this work.
- **Live migration** `20261128200000_onboarding_stage2.sql` on project `lspriwychwhdankeyanb`, the same method as stage 1:
  - **before**, read-only: the migration list showed every earlier migration recorded and only stage 2 pending; the dry run would push exactly that file; the three tables did not exist;
  - **applied** with `db push --yes`. The CLI requires explicit consent in agent mode, and the first attempt without it changed nothing;
  - **after**, in a read-only Postgres session:
    - RLS is **on** for all three tables, with **0 policies**;
    - grants only to `postgres` and `service_role`;
    - all foreign keys `ON DELETE CASCADE`;
    - the unique keys `tool_connections_onboarding_tool_key` and `provisioning_runs_onboarding_approval_key` are present;
    - 0 rows;
    - the migration history records it.
  - **Live data API:** the anon key gets **401 / 42501** on each table, and the service-role key gets 200 `[]`.
  - No data was written.
- **Not done:** the droplet deploy is Tyrone's; see the runbook.
