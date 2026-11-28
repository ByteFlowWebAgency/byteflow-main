# PROGRESS-ONBOARD.md: client onboarding app

Phase log for the onboarding app specced in `ONBOARD-*.md`. Kept separate from `PROGRESS.md`, which exists only on `main`.

| Phase | Spec | Status |
| --- | --- | --- |
| 2 | `ONBOARD-02-RECON.md` | ✅ Complete, with a build caveat (below) |
| 3 | `ONBOARD-03-DATA-LAYER.md` | ⏸ Next. Blocked on Tyrone's decisions G.1, G.5, G.7, G.8 in `RECON-ONBOARDING.md` |
| 4–7 | | Not started |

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
