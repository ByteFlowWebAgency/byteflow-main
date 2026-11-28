# Stage 2 recon (ONBOARD-09)

Read-only recon for stage 2 of the client onboarding app: setup in the client's own GitHub and Contentful accounts through vendor apps the client installs. Done 2026-11-28 on `feat/onboarding-app` @ `21cb695`.

- **Sources.** The specs are `ONBOARD-08` (context and decisions S2.1–S2.16) and `ONBOARD-09` (this phase). Tyrone confirmed the decisions on 2026-11-28.
- **Citations.** Code claims cite `path:line`. Vendor claims cite a URL read on 2026-11-28. The four working reports are kept verbatim as appendices A–D, and this summary cites them as `[A Q4]`, `[C G2]` and so on.
- **What was called.**
  - No GitHub, Contentful, Figma, Paper or Framer **API** was called, and nothing was signed in to. Only public docs, changelogs and forum threads were read.
  - The deploy check made four read-only HTTP requests to the public byteflow.us site, to see which stack answers (`[B 1]`).
  - The lock race ran only against the local Supabase stack, on a throwaway table that was dropped afterwards (`[A Q4]`).
- **No application code changed.**

## Answers

### Q1. Attach points: all confirmed `[A Q1]`

- **`plan.ts`:**
  - `toolsFingerprint` is at `src/lib/onboarding/plan.ts:40-45`. It hashes the **whole** `planActions` (`:42`), so phase 10 must narrow it to leave `howTo` out.
  - The step rule `isChecklist` is at `:47-49`. `buildPlanSteps` is at `:62-74`. `isApprovalValid` is at `:183-190`, and needs the full `Onboarding`. `syncPlanWithTools` is at `:214-239`.
- **The approval route:** the `STAGE 2 ATTACH POINT` is at `src/app/api/onboarding/plan-approval/route.ts:69-73`, after the plan is saved (`:67`).
- **The `setup_plans` guard:** `src/lib/internal-tools/storage/apiHandlers.ts:114-123`.
- **The UI:**
  - `PlanReview.tsx`: the checklist aside is at `:276-285` and the approved line at `:158-163`.
  - `WorkflowList.tsx`: `checklistGroups` is at `:81-96`, and `renderExtra` is the hook for "how to" (`:195`, `:242`).
  - `OnboardingApp.tsx`: `renderExtra` is at `:918-935`, `prefillSource` (for filling placeholders) at `:288-297`, and the delete dialog at `:976-978`.
- **Two findings that change the design:**
  1. **The server never notices an invalidation by itself.** `syncPlanWithTools` runs only in the browser (`OnboardingApp.tsx:221-227`, `:369-378`). The executor and the provision GET therefore check `isApprovalValid` server-side and stop the run lazily (decision R4).
  2. **Approval and run creation aren't atomic.** The attach point runs after the approved plan is saved. Run creation is therefore an idempotent "ensure the run for this approval", also called lazily by the provision routes (decision R3).

### Q2. Exposure `[A Q2]`

- **What the generic routes serve.** `CRM_ENTITIES` (`src/lib/internal-tools/storage/types.ts:21-31`) is the allow-list for `/api/crm/[entity]`. `isCrmEntity` (`:47-49`) is checked first in every generic handler (`src/app/api/crm/[entity]/route.ts:22,28,34`; `[id]/route.ts:21,27`). Unknown names get **404** (`route.ts:13-18`).
- **A stored entity doesn't have to be served.** `budgets` is the precedent: it's an `EntityName` (`types.ts:13`) but isn't in `CRM_ENTITIES`, and is served only by its own routes.
- **New entities must be added to:**
  - the `EntityName` union;
  - `extractColumns` (`server.ts:70-122`);
  - `validators` (`validate.ts:101-322`).

  tsc enforces the last two.
- **They must stay out of** `CRM_ENTITIES`, `LIST_FILTERS` and the backup's `ENTITY_ORDER` (`backup.ts:18-25`).
- **Hazard:** the `apiHandlers` functions accept any `EntityName`, so stage 2 routes must never hand them a server-only entity.

### Q3. Deploy target and env `[B]`

- **What the droplet runs.** Tyrone confirmed the droplet is live. It runs **`main`'s** Docker Compose stack (`app` + `caddy:2`; `main:docker-compose.yml:4-38`, `main:Caddyfile:1-3`). Live routes that exist only on `dev` or this branch return 404, so Render isn't serving the site `[B 1]`.
- **Deploys are manual.** There's no deploy workflow on any ref (`ci.yml` only).
- **Env.**
  - The droplet's `.env` reaches the app through `env_file`.
  - Server-only vars are read at request time; Next inlines only `NEXT_PUBLIC_*` (`[B 2]`).
  - After editing `.env`, run `docker compose up -d`; `restart` doesn't re-read it.
- **PEM keys: single-line base64** in `ONBOARDING_GITHUB_APP_PRIVATE_KEY` and `ONBOARDING_CONTENTFUL_APP_PRIVATE_KEY`.
  - A server-only resolver checks the alphabet, decodes, matches the PEM header, runs `createPrivateKey`, and requires RSA of at least 2048 bits.
  - Error messages name the variable, never the value (`[B 3]`; decision R5).
- **Timeouts.** Nothing in Caddy or the Next standalone server caps response time, and `maxDuration` is ignored off Vercel. A 10–60 s route is safe; a redeploy kills in-flight requests (`[B 4]`).
- **No inbound endpoint is needed** (S2.9). Caddy blocks no path, so every new route gates itself (`[B 5]`; middleware covers only `/internal/:path*`, `src/middleware.ts:60`).
- **Getting this branch to the droplet.** It's 13 commits ahead of `main` and 7 behind, with six files that will conflict. Its `docker-compose.yml` has no Caddy and reads `.env.local`, so it **must not** replace `main`'s on the droplet (`[B 6]`). That's a merge decision for Tyrone, not part of stage 2.

### Q4. One step at a time `[A Q4]`

- **Chosen primitive: (a), a dedicated lock table** `onboarding_step_locks`, one row per onboarding (decision R1):
  - acquiring deletes an expired row, then does a plain `INSERT`, where `23505` means held;
  - releasing deletes by holder token in `finally`.
- **Why the existing save path can't be used.** `saveEntity` is a whole-row upsert (`server.ts:176`), and 20 concurrent upserts all "succeeded".
- **Error codes don't reach callers today.** `server.ts` drops the supabase-js `code` and wraps only the message in `UpstreamError` (`server.ts:50`, `:143-195`). The lock functions branch on `error.code === '23505'` inside `server.ts`.
- **Refutation (c), the race, run on the local stack. It held:**
  - raw Postgres, 10 rounds × 20: exactly 1 winner each round;
  - the app's own supabase-js through PostgREST, 10 × 20: 1 × 201 and 19 × 409 each round;
  - 20 racing over an expired lock: exactly 1 winner;
  - a live lock: 0 winners;
  - stale-token release: deletes nothing;
  - 20 separate Node processes: 1 winner.
- **Rejected:**
  - RPC: no `.rpc(` precedent, and it needs a grant block.
  - Advisory locks: they leak or release across PostgREST's pooled connections.
  - A compare-and-set on the run row: it mixes lock state into a row that is upserted whole.

### Q5. Secrets `[A Q5]`

- **No encryption helper exists in `src`.** The grep and its empty result are in `[A Q5]`.
- **`google_calendar_tokens.refresh_token` is plaintext:** `supabase/migrations/20260715180000_google_calendar_and_meetings.sql:23`, written raw at `server.ts:264-270`. That's **P13**, unchanged here.
- **Stage 2 stores no per-client secret.**
  - Connections hold vendor ids.
  - Runs hold results and sanitized errors.
  - The lock holds a random token.
  - Vendor tokens are minted per request from the two env keys and stay in memory.
- **There is no token fallback** (S2.8).

### Q6. Vendor re-check `[C]`, `[D]`

| Claim | Status | Consequence |
| --- | --- | --- |
| G1 `repository_creation: write` lets an installation token call `POST /orgs/{org}/repos`; the org owner approves it | Confirmed `[C G1]` | Keep. Administration write is still needed for collaborators `[C G4]`. |
| **G2 Install with "Only select repositories" and none selected** | **Refuted as worded** `[C G2]`, `[D (a)]`. The Install button stays disabled until a repository is picked (community discussion #191059). | **The client picks any one existing repository, or "All repositories" if the org has none yet.** The `howTo` says so (decision R7). |
| G2b The app gets access to repositories it creates | Documented. A launch bug was reported **fixed for organization installs** on 2026-11-03; later reports cover personal accounts only `[D (a)]`. | Mint a **fresh** installation token after creating the repository. If the new repository still isn't reachable, the step fails with a plain message, and the by-hand path (S2.15) covers it. The sandbox run settles it. |
| Org setting "repository creation" also applies to apps | Caveat `[D (a)]` | `client-org`'s `howTo` asks the client to allow private repositories to be created. |
| G3 `GET /orgs/{org}/installation` with an app JWT; G5 409 on an empty repository; G6 rate limits; G7 JWT and token lifetimes | Confirmed | Keep. |
| G4 Collaborators: Administration write; 201 invited / 204 added; 7-day expiry; at most 50 invitations per repository per day | Confirmed `[C G4]` | Keep. |
| G8 An app can delete its own installation (`DELETE /app/installations/{id}`, 202) | Confirmed `[C G8]` | Not used: there's no `DELETE` (S2.5). |
| C1 A backend-only Contentful app (name and key pair, no UI location) | Confirmed `[C C1]` | Keep. |
| **C2 An app from organization A installed in organization B** | Mechanism confirmed (AccessGrant plus an install deeplink). **Plan availability (Free/Lite) is unverifiable from docs.** The docs show grants only to **all** organizations, and one page contradicts them `[C C2]`, `[D (b)]`. | Build it. **The sandbox decides.** If it fails, apply S2.8 (`import-model` becomes a checklist item). An all-organizations grant means anyone with the app id could install it, but the app only ever acts on a space Tyrone connects and confirms. |
| C3 App token: about 10 minutes, one space environment; C4 can create and publish content types | Confirmed `[C C3, C4]` | Keep. The token exchange may return 201 or 200; accept both. |
| C5 No API keys or invitations through an app token | Confirmed by omission | Those stay human. |
| C6 7 requests per second on Free, `X-Contentful-RateLimit-Reset`, version header and 409; C7 Free isn't for commercial use, Lite is $300 a month, invitations need Premium | Confirmed | Keep. Free and Lite spaces cap content types at 25 `[D (b)]`; the starter model uses 4. |
| F1 Figma, P1 Paper, R1 Framer | Confirmed `[C]` | They stay manual. |

**Refutations (a) and (b)** both **hold with caveats** `[D]`. Neither is refuted outright, so there's no stop condition. The exact sandbox tests are in `[D]`, and phases 12 and 13 run them only with Tyrone's go-ahead.

**`howTo` menu paths `[C M1-M4]`.** Phase 10 uses these corrections:
- **GitHub:**
  - creating an organization is profile picture → Settings → Organizations → New organization;
  - accept an invitation from GitHub's email or notifications (the `/invitations` URL isn't documented);
  - collaborators are under Settings → Collaborators and teams → Add people;
  - when registering the app, choose **Any account** under "Where can this GitHub App be installed?".
- **Contentful:**
  - new people are invited by an org owner or admin at Organization settings & subscriptions → Users → Invite users;
  - a space admin then adds them to the space, under Space settings → Users;
  - CLI import is `contentful space import --space-id <id> --environment-id <env> --content-file <file> --content-model-only`, after `contentful login`.
- **Figma:** on Starter and Professional, invites are under All folders → Share → Invite by email, with a seat type. Files are shared with Share → invite → can view or can edit.
- **Claude Code:** install and sign in per https://code.claude.com/docs/en/quickstart (run `claude` and sign in on first use).

### Q7. Outbound boundary `[A Q7]`

- **There's no outbound call in the onboarding code today.** The exact grep over `src/lib/onboarding`, `src/components/internal-tools/onboarding`, `src/app/api/onboarding` and the onboarding pages, and its benign hits, are in `[A Q7]`.
- **`src/lib/onboarding/provision/http.ts`** (phases 11–13):
  - **Server only.** It's the single `fetch` in `src/lib/onboarding/**`.
  - **Host and method/path allow-list.** Exact host `api.github.com` or `api.contentful.com`, HTTPS, and `redirect: 'error'`. Anchored method and path patterns, with `Method = 'GET' | 'POST' | 'PUT' | 'PATCH'`, so **`DELETE` can't be expressed**, plus a runtime refusal.
  - **Timeouts.** 10 s per request, inside a step deadline.
  - **Errors.** Network errors, 429, 5xx and a rate-limited 403 are `retryable`, with `notBefore` from `Retry-After` or the vendor's reset header. Any other 4xx is `failed`. Only GETs are retried, at most once, in-request.
  - **Redaction.** Strip bearer and `token` values, JWTs, `gh*_` tokens, PEM blocks, and the exact value of every minted token.
  - **Test seam.** An injected `fetch` and a `blocked` mode that counts attempts. Neither can be enabled in a production build.

### Q8. Behavior to protect `[A Q8]`

- **There's no test runner or test file in the repo** (`package.json:6-15`).
  - The stage 1 QA scripts survive only in an earlier session's temporary scratchpad.
  - `PROGRESS-ONBOARD.md:752` says they're in `docs/onboarding-qa/`, but that folder holds only screenshots.
  - Decision R9 fixes this.
- **Invariants to keep:**
  - approval is store-only;
  - the write guard (no generic approve, bulk write or delete);
  - the append-only, server-stamped plan log;
  - plan determinism;
  - invalidation on load and on save;
  - RLS on with zero policies.
- **Suites that change with the registry:**
  - phase 7 engine `:21-27,60-85`;
  - phase 7 guards `:43-49`, where `figma.create-file` and `contentful.create-account` stop being steps;
  - phase 7 browser `:51-62`, where 6 steps become 4;
  - phase 4 browser `:273`, for the delete-dialog text.

## Decisions taken in this phase

| # | Decision | Why |
| --- | --- | --- |
| R1 | **Lock:** an `onboarding_step_locks` table. It's not an `EntityName`; it uses bespoke `server.ts` functions (the google-tokens precedent). TTL **120 s**. Every write to a run happens under it. | The race test proved it, and the existing upsert can't serve as a lock. |
| R2 | **`tool_connections` and `provisioning_runs` become `EntityName`s,** listed in a new `SERVER_ONLY_ENTITIES` with a compile-time check that it's disjoint from `CRM_ENTITIES`. `createStore`'s type is narrowed so the browser store can't name them. | The generic routes return 404 for them by construction. |
| R3 | **Ensure the run idempotently:** at the attach point, and lazily in the provision GET and POST, under the lock. A unique index on `(onboarding_id, approved_at)` is the backstop. | Approval and run creation aren't atomic. |
| R4 | **Stop lazily:** whenever the server sees `!isApprovalValid` for a run's plan, the run becomes `stopped`, with a log entry. | Invalidation happens in the browser only. |
| R5 | **PEM keys as single-line base64,** with a validating resolver in `src/lib/onboarding/provision/env.ts`. A missing key means "not configured", never a crash. | Docker Compose `.env` parsing of multi-line values is fragile. |
| R6 | **Time budget:** 10 s per request, 60 s per step, 120 s lock TTL. | Nothing caps requests on the droplet; the TTL must be longer than the worst step. |
| R7 | **GitHub install:** "Only select repositories" with **one** existing repository, or "All repositories" if the org has none. Plus the org must allow private repository creation. Mint a new installation token after creating the repository. | G2 is refuted as worded; the other caveats are in `[D (a)]`. |
| R8 | **Contentful:** build the app path; the sandbox decides plan availability; S2.8 if it fails. | C2's plan availability is unverifiable from docs. |
| R9 | **QA scripts kept durably** in `docs/onboarding-qa/scripts/`. It's gitignored, like the screenshots already there, so it's local but outside temporary folders. The stage 1 scripts are copied there, and the stage 2 suites live there. `PROGRESS-ONBOARD.md` records the location. | The repo has no test runner, and adding one is out of scope. |
| R10 | **Pure renderers run in the browser:** the briefing files (`CLAUDE.md`, `docs/PROJECT.md`) and the content model file are rendered from the record for the by-hand downloads, so the downloads need no route. The provisioners import the same functions. | One source for the by-hand and automatic paths. |

## Data design (phase 10)

### `tool_connections` (an `EntityName`, server-only)

**Columns:**
- `id uuid primary key`
- `onboarding_id uuid not null references onboardings(id) on delete cascade`
- `tool_id text not null`
- `status text not null`
- `data jsonb not null`
- `created_at`, `updated_at`

**Unique key:** `(onboarding_id, tool_id)`.

```ts
interface ToolConnection {
  id: string; onboardingId: string;
  toolId: 'github' | 'contentful';
  status: 'connected' | 'revoked';
  account:
    | { kind: 'github'; installationId: number; accountId: number; accountLogin: string }
    | { kind: 'contentful'; spaceId: string; environmentId: string; appDefinitionId: string; label?: string };
  connectedBy: string; connectedAt: string;
  revokedAt?: string; revokedReason?: string;
  createdAt: string; updatedAt: string;
}
```

There are no tokens. The validator rejects unknown keys.

### `provisioning_runs` (an `EntityName`, server-only)

**Columns:**
- `id uuid primary key`
- `onboarding_id uuid not null references onboardings(id) on delete cascade`
- `status text not null`
- `approved_at text not null`
- `data jsonb not null`
- `created_at`, `updated_at`

**Unique key:** `(onboarding_id, approved_at)`.

```ts
type RunStatus = 'ready' | 'active' | 'complete' | 'stopped' | 'superseded';
type StepStatus = 'pending' | 'skipped' | 'succeeded' | 'retryable' | 'failed'
                | 'blocked' | 'done-by-hand' | 'by-hand-required';
interface RunStep {
  stepId: string; executor: ExecutorKey;
  status: StepStatus; attempts: number;
  startedAt?: string; finishedAt?: string;
  result?: Record<string, string | number | boolean | string[]>;  // ids and URLs only
  adopted?: boolean; error?: string; notBefore?: string; doneBy?: string;
}
interface ProvisioningRun {
  id: string; onboardingId: string; planId: string;
  approvedAt: string; approvedBy: string; basedOn: string;
  status: RunStatus;
  params?: RunParams;            // frozen at Start setup
  startedBy?: string; startedAt?: string;
  steps: RunStep[];
  log: RunLogEntry[];            // append-only, server-stamped
  createdAt: string; updatedAt: string;
}
```

A step that is executing isn't stored as a status. "Busy" comes from the lock, so a server killed mid-step leaves nothing stuck once the TTL passes.

### `onboarding_step_locks` (not an `EntityName`)

As in `[A Q4]`:
- `onboarding_id uuid primary key references onboardings on delete cascade`
- `holder text`
- `step_id text`
- `acquired_by text`
- `acquired_at`, `expires_at timestamptz`

### Migration

`supabase/migrations/<UTC>_onboarding_stage2.sql`:
- idempotent;
- RLS enabled on all three tables, **zero policies**;
- the grant/revoke block copied from `20261128001000_onboarding.sql:59-67`;
- cascade from `onboardings` (S2.7).

There's no secrets table.

### Files phase 10 touches

- `src/lib/onboarding/tools.ts`, `plan.ts`, `types.ts`, `labels.ts`, and a new `howto.ts` (fills placeholders).
- `src/lib/internal-tools/storage/types.ts`, `server.ts`, `validate.ts`, `client.ts` (type narrowing), and `backup.ts` (a comment).
- `src/app/api/onboarding/connections/route.ts` (new).
- `src/components/internal-tools/onboarding/PlanReview.tsx`, `WorkflowList.tsx`, `OnboardingApp.tsx`, and `onboarding.module.css`.
- `.env.example`, the migration, and `PROGRESS-ONBOARD.md`.

## Routes (every route self-gated with `getCurrentInternalUser()` first)

| Route | Phase | Purpose |
| --- | --- | --- |
| `POST /api/onboarding/plan-approval` (exists) | 11 | The attach point ensures the run (store-only) |
| `GET /api/onboarding/connections?onboardingId=` | 10 | Connection status and account labels only |
| `POST /api/onboarding/connections` `{ action: 'check' \| 'save' \| 'disconnect', … }` | 12–14 | Look up and verify (`check` stores nothing); `save` re-verifies and stores after Tyrone confirms; `disconnect` removes the record |
| `GET /api/onboarding/provision?onboardingId=` | 11 | Run state, plus whether automatic setup is available to this user and why not (no variable names or values) |
| `POST /api/onboarding/provision` `{ action: 'start' \| 'run' \| 'by-hand', onboardingId, stepId?, params? }` | 11–12 | Freeze the parameters and start; run one step; mark one step done by hand |

## Risks and unknowns

1. **Contentful cross-organization install on Free or Lite** is unverifiable from docs (C2). The sandbox decides; if it fails, S2.8 applies.
2. **GitHub app access to the repositories it creates:** a launch bug was fixed for organizations on 2026-11-03. The sandbox confirms it; if it fails, the by-hand path covers it.
3. **Getting this branch to the droplet** needs a merge into `main` that keeps `main`'s Docker and Caddy files, with six conflicting files. That's Tyrone's call; nothing in stage 2 deploys.
4. **The droplet's `.env` is shared with the unused `db` container**, so the new private keys would reach it too. It's optional to move app secrets to their own env file (`[B 3]`).
5. **Every `/api/onboarding/*` route is public at the proxy.** Self-gating is the only gate, and it's enforced by the review checklist in each phase.

### Questions for Tyrone (none of them block phases 10–13)

From `[B 7]`, they matter at deploy time:
1. What's the exact deploy procedure on the droplet: checkout path, branch, and command?
2. Does the droplet's compose file or Caddyfile differ from `main`'s?
3. Is `render.yaml` connected to Render anywhere? If it is, pushing `dev` deploys there.
4. How should this branch reach the droplet: a merge into `main`, or something else?
5. May the app's secrets move to their own env file?

---

# Appendix A: code recon (verbatim)


- Repo `C:\Users\tajoh\Git\byteflow-main`, branch `feat/onboarding-app` @ `21cb695`. `git status --porcelain` was empty before and after; no repo file was changed.
- Citations are `path:line`, relative to the repo root unless they're absolute.
- `CLAUDE.md` is **not in the repo**. It lives at `C:\Users\tajoh\Downloads\CLAUDE.md`, next to the `ONBOARD-*.md` specs.
  - Rule 1 (one door to the DB) is at `Downloads\CLAUDE.md:13`.
  - Rule 6 (secrets) is at `:18`.
  - Rule 7 (no outbound calls) is at `:19`.
  - The line saying "supabase/ is gitignored" (`:31`) is stale: `git ls-files supabase` lists all 6 migrations.

---

## Q1 Attach points

### `src/lib/onboarding/plan.ts` (all confirmed)

| Symbol | Lines | What it does now | What stage 2 changes |
|---|---|---|---|
| `toolsFingerprint` | 40-45 | Sorted `toolId:mode:hash(JSON.stringify(planActions))`. Hashes the **whole** `planActions` object (`:42`). | It must hash only key/action/touches/sensitive/humanOnly/executor/needs and leave `howTo` out (ONBOARD-10 task 1). Otherwise every `howTo` edit withdraws approvals. |
| `isChecklist` (the step rule) | 47-49 | `mode === 'manual' \|\| humanOnly`. | Add "has `executor`" and "every `needs` tool is selected". |
| `buildPlanSteps` | 62-74 | Step id is `${toolId}.${key}` (`:66`). Keeps registry order. | Order steps by `needs`. Possibly add `executor` to `PlanStep`. |
| `plannedChecklist` | 77-86 | Returns `{templateKey: plan.<tool>.<key>, title, sensitive, dueDate}`. | No `howTo` is returned. The UI looks it up from the registry by `templateKey`. |
| `reconcileChecklist` | 94-134 | Creates, updates or removes `source:'plan'` items. Removes an item only if it is untouched (`:129`). | Unchanged. The registry change produces 11 checklist items. |
| `checklistOrder` | 150-155 | Registry index × 100 + action index. | Unchanged. |
| `stepsMatchRegistry` | 163-176 | Field-by-field comparison. | Add `executor` (and validate.ts:283-293) if `PlanStep` gains it. |
| `isApprovalValid` | 183-190 | `status==='approved'` + same onboarding + `basedOn` matches + `stepsMatchRegistry`. Needs the **full** `Onboarding`, so the executor must `getEntity('onboardings')` the way route.ts:54 does. | — |
| `syncPlanWithTools` | 214-239 | Returns null if unchanged. Otherwise rebuilds the plan as draft, logs `invalidated` if it was approved, and deletes the approver fields. | — |

- `CHECKLIST_PHASE = 'Manual steps'` (`:25`).
- `approvePlan` is store-only (`:305-326`).
- `planWriteProblem` is at `:337-353` and `stampNewLogEntries` at `:359-369`.

**`syncPlanWithTools` runs only in the browser:**
- on page load (OnboardingApp.tsx:221-227);
- before saving the onboarding (OnboardingApp.tsx:369-378).

So the server never learns about an invalidation by itself. The executor must check `isApprovalValid` server-side, which the spec does at steps 4 and 9. A run should become `stopped` either:
- server-side in the `setup_plans` branch of `handleSave`, when the stored plan is `approved` and the incoming one is `draft` (apiHandlers.ts:114-123); or
- lazily, in the executor or GET, whenever `!isApprovalValid`.

### Approval route: `src/app/api/onboarding/plan-approval/route.ts`

- **Self-gated.** The route checks `getCurrentInternalUser` first (`:35-36`). Middleware covers only `/internal/:path*` (src/middleware.ts:60), so every `/api/onboarding/*` route must gate itself.
- **Order of operations:**
  1. load the onboarding and plan (`:54-57`);
  2. `approvePlan` (`:61`);
  3. `validateEntity` (`:65`);
  4. `saveEntity` (`:67`).
- **`STAGE 2 ATTACH POINT` is at `:69-73`.** It sits after the save, inside the same `try`. Its `catch` maps any `UpstreamError` to 502 (`:76-79`).
- **Risk: approval and run creation are not atomic.** If creating the run fails after `:67`, the plan is approved but the user sees a 502 and no run exists. Make run creation idempotent ("ensure the run for this `approvedAt`"), and let the provision GET or POST create it lazily.

### `setup_plans` write guard: `src/lib/internal-tools/storage/apiHandlers.ts`

- **PUT** (`:114-123`):
  - `getEntity` (`:118`), then `planWriteProblem` (`:119-120`), then `stampNewLogEntries` with the session user and server time (`:121-122`), then `saveEntity` (`:124`).
  - Check-then-write is **not atomic**. It's a TOCTOU window and can't serve as a lock.
- **Bulk POST** is refused (`:143-146`).
- **DELETE** is refused (`:166-169`).

### Plan tab and workflow checklist UI

**OnboardingApp.tsx**
- The tabs are `TABS` (`:105-110`). The Plan panel is at `:949-969`, and `<PlanReview>` is at `:956-967`, with `disabled={saving || statusBusy > 0}` (`:960`).
- **The write interlock** is `statusBusy` (`:160`) together with `onBusyChange` (`:962`). It works within one tab only.
- **The workflow** is `<WorkflowList groups={[...templateGroups(items), ...checklistGroups(items)]}>` (`:910-911`). Its `renderExtra` (`:918-935`) returns `null` for anything that isn't a document item (`:920`). **That is the hook for a plan item's "how to".**
- The CRM org, contacts and onboarding for filling placeholders are already built as `prefillSource` (`:288-297`).
- The delete dialog text is at `:976-978`. ONBOARD-10 task 7 changes it.

**PlanReview.tsx**
- The "Dry run…" notice (`:130-133`) must change.
- The approved line (`:158-163`) is where the Setup panel / Start setup goes.
- Steps are an `<ol>` (`:172-244`), one `li.planStep` each (`:177`), with per-step actions shown only while the plan is a draft (`:198-239`).
- The checklist aside is a plain `<li>{c.title}</li>` (`:276-285`). **Add an expandable `howTo` here**, for example `<details>`.
- The audit log is at `:287-299`, and `EVENT_LABELS` at `:25-30`.

**WorkflowList.tsx**
- `checklistGroups` (`:81-96`) builds a group titled "Tool setup checklist" (`:90`), with the hint "the app does not do these" (`:91`). That hint becomes untrue in stage 2.
- **How an item renders.** `ItemRow` (`:98-181`) renders `li.itemCard`:
  - the title (`:133-135`);
  - the kind and badges (`:136-150`);
  - the due date (`:151-153`);
  - the status `<select>`, which saves immediately through `workflowItemStore.save` (`:115-129`, `:158-171`);
  - then `{extra}` (`:173`).
- **Where "how to" goes:** in `extra`, through `renderExtra` (`:195`, `:242`). Don't fork `ItemRow`.

### Every file stage 2 will touch

**Modified**
- `src/lib/onboarding/tools.ts`: the registry (`:45-127`). Figma becomes `manual`, Contentful becomes `assisted`, actions are added, and `executor`, `needs` and `howTo` are added to `PlanActionDef` (`:28-41`).
- `src/lib/onboarding/plan.ts`: see the table above.
- `src/lib/onboarding/types.ts`: `PlanStep` (`:89-101`); new `ToolConnection` and `ProvisioningRun` types and status unions (including `done-by-hand` and `by-hand-required`).
- `src/lib/onboarding/labels.ts`: step and run status labels, following the `ITEM_STATUS_LABELS` pattern (`:52`).
- `src/lib/internal-tools/storage/types.ts`, `server.ts`, `validate.ts`: see Q2. Plus the `UpstreamError` code and the lock functions from Q4.
- `src/lib/internal-tools/storage/apiHandlers.ts`: stopping the run (optional, above).
- `src/lib/internal-tools/storage/backup.ts`: a G.4 comment only.
- `src/lib/internal-tools/storage/client.ts`: fetch helpers following the `approveSetupPlan` pattern (`:79-87`). Optionally narrow `createStore`'s entity type (`:88-90`).
- `src/app/api/onboarding/plan-approval/route.ts`: the attach point (`:69-73`).
- `src/components/internal-tools/onboarding/PlanReview.tsx`, `OnboardingApp.tsx`, `WorkflowList.tsx` and `onboarding.module.css`: `.planStep` (`:747`) and `.planGrid`/`.planAside` (`:1011-1034`).
- `.env.example`: it exists at the repo root and was **not** opened.

**New**
- `supabase/migrations/<UTC>_onboarding_stage2.sql`
- `src/lib/onboarding/provision/{http,types,executor,fakes,github,contentful}.ts`, plus a `howTo` placeholder-filler.
- `src/app/api/onboarding/provision/route.ts` and `src/app/api/onboarding/connections/route.ts`
- UI components: the Setup panel, a "how to" disclosure and the connection cards.

**Docs**
- `PROGRESS-ONBOARD.md`, `RECON-STAGE2.md`

---

## Q2 Exposure

### What the generic routes serve

- `CRM_ENTITIES` (types.ts:21-31) is the allow-list. `isCrmEntity` (types.ts:47-49) is `CRM_ENTITIES.includes(value)`.
- Every generic handler checks it first:
  - `/api/crm/[entity]` GET, PUT and POST: `src/app/api/crm/[entity]/route.ts:22,28,34`;
  - `/api/crm/[entity]/[id]` GET and DELETE: `src/app/api/crm/[entity]/[id]/route.ts:21,27`.
- A name that isn't in the list gets **404 "Unknown CRM entity."** (route.ts:13-18).

### Can a new `EntityName` be stored without being served?

**Yes. There are two precedents:**
- `budgets` is in `EntityName` (types.ts:13) but not in `CRM_ENTITIES`. It is served only by its own explicit routes (`src/app/api/budgets/route.ts:11,15,19`; `[id]/route.ts:13,18`).
- `google_calendar_tokens` is not an `EntityName` at all. It uses bespoke `server.ts` functions (server.ts:246-309) and is never exposed.

The `server.ts` CRUD functions take any `EntityName` (server.ts:138-196).

**Hazard:** the `apiHandlers` functions also take any `EntityName` (apiHandlers.ts:56,83,101,131,159). New stage 2 routes must never pass a server-only entity to `handleList`, `handleGet`, `handleSave` or the other handlers.

### Every place that enumerates entities

| Place | Kind | What to do for `tool_connections` and `provisioning_runs` |
|---|---|---|
| `EntityName` union, types.ts:6-16 | type | **Add both names** |
| `CRM_ENTITIES`, types.ts:21-31 | generic route allow-list | **Must NOT add.** Recommended: `SERVER_ONLY_ENTITIES` plus a compile-time disjointness check. |
| `LIST_FILTERS`, types.ts:41-45 | generic GET filter (`Partial`) | Don't add. It only matters to the generic routes. |
| `extractColumns`, server.ts:70-122 | `Record<EntityName,…>`: tsc fails if an entry is missing | **Add both**, e.g. `onboarding_id` and `tool_id` / `status` and `plan_id` |
| `toRow`, server.ts:124-136 | needs `id`, `data`, `updated_at`, `created_at` columns (`activities` is the only special case, `:133`) | The migration must give both tables these columns |
| `validators`, validate.ts:101-322 | `Record<EntityName,…>`: tsc fails if an entry is missing | **Add both.** `validateEntity` also checks `id` is a uuid (validate.ts:324-331). |
| `ENTITY_ORDER`, backup.ts:18-25; `RestoreCounts`, backup.ts:57-64 | backup/restore, through `createStore`, so through the routes | Leave both out, with a G.4 comment. Backup can't reach server-only entities anyway. |
| `BackupFile.data: Record<EntityName,…>`, backup.ts:38 | built by cast (`:45`) | No tsc error. The type becomes slightly untrue; harmless. |
| `baseUrl`, client.ts:25-27 | any non-budgets name maps to `/api/crm/<name>` | A `createStore('provisioning_runs')` would 404, which fails closed. Narrow the type so it can't compile. |
| Migration grant/revoke + RLS, onboarding.sql:59-67 | DB | Copy the same pattern. Cascade from `onboardings` like `:34`/`:50` (S2.7). |

**The lock should not be an `EntityName`.** It has no `data` blob. Use bespoke functions, following the google-tokens precedent (server.ts:246-250).

---

## Q4 One step at a time

### Where supabase-js error codes surface, and whether 23505 survives

- supabase-js 2.110.3 returns `{error}`, a `PostgrestError` with `code`, `details`, `hint` and `message`. See `node_modules/@supabase/postgrest-js/dist/index.d.cts:26-29`.
- `server.ts` wraps every failure as `new UpstreamError(error.message)`: `:143`, `:158`, `:171`, `:177`, `:189`, `:195`. `UpstreamError` is `class UpstreamError extends Error {}` (`:50`).
- **So `code` is dropped. A 23505 does not survive to the caller.**
- The route layer then turns it into a 502 UPSTREAM carrying only the message (apiHandlers.ts:46-52; route.ts:76-79).
- **Fix:** a dedicated `tryAcquireStepLock` in `server.ts` that branches on `error.code === '23505'` internally and returns `null` (meaning held). Optionally add `readonly code?: string` to `UpstreamError`. Never parse message text.

### (a) Lock row: INSERT fails with 23505 while held, plus expiry delete

- **Works.** The race tests below prove it.
- **It needs `.insert()`, not `saveEntity`.** `saveEntity` is an upsert (server.ts:176). Test T2 showed 20 concurrent upserts all "succeed", last writer wins: no exclusion at all.

### (b) Postgres function over RPC

- **Pros:** atomic, uses the database clock, one round trip.
- **Cons:**
  - There is **no `.rpc(` anywhere in `src`**: `grep -rniE "\.rpc\(|\.insert\(|23505|onConflict|advisory|…" src` found only a comment at WorkflowList.tsx:196.
  - The only past function, `verify_internal_login`, was dropped (`supabase/migrations/20260713190000_supabase_auth_internal.sql:13`).
  - It would add a second pattern and the execute grant/revoke block (`20260713180000_internal_auth.sql:63-66`).
  - It still needs the error-code passthrough.
- **Advisory locks over PostgREST are rejected.** The transaction-level form is released when the RPC ends. The session-level form leaks across pooled connections.

### (c) Anything the code already has

| Existing mechanism | Why it can't be the step lock |
|---|---|
| Upsert only (server.ts:176,188) | T2 above: no exclusion |
| Unique keys for idempotency (onboarding.sql:25,44,50) | Not a lock |
| The plan guard (apiHandlers.ts:118-124) | Read-then-write, not atomic |
| The UI interlock (OnboardingApp.tsx:160,913,960) | Per-tab only |
| A filtered-UPDATE compare-and-set on lock columns of `provisioning_runs` | Atomic, but rejected: it mixes lock state into a row that `saveEntity` upserts whole |

### Recommendation: (a), a dedicated lock table

```sql
create table if not exists onboarding_step_locks (
  onboarding_id uuid primary key references onboardings(id) on delete cascade,
  holder        text not null,        -- random uuid per acquisition (release/fence token)
  step_id       text not null,
  acquired_by   text not null,        -- session email
  acquired_at   timestamptz not null,
  expires_at    timestamptz not null
);
alter table onboarding_step_locks enable row level security;
grant all on table onboarding_step_locks to service_role;
revoke all on table onboarding_step_locks from anon, authenticated;
```

**Operations** (new `server.ts` functions; the lock is not an `EntityName`):

| Operation | Calls |
|---|---|
| Acquire | `delete().eq('onboarding_id',id).lt('expires_at',nowIso)`, then `insert(row)`. 23505 means held, so return 409. |
| Release (in `finally`) | `delete().eq('onboarding_id',id).eq('holder',token)` |
| Fence (before persisting a result) | `select … eq holder` |

**Rules:**
- TTL must be longer than the worst-case step: the sum of `http.ts` timeouts plus DB time. Suggest **120 s**, matched to the proxy timeout found in Q3.
- `expires_at` and the expiry filter both use the app server's clock (a single droplet process).
- Every write to a run (creating or superseding it at the attach point, `markStepByHand`, persisting a step, stopping a run) happens under this lock.

### Race test (local stack only; the repo's `.env` was never read)

**Setup**
- **Table:** `zz_recon_lock_test`, the same shape minus `acquired_by` and the FK.
- **Created with:** `docker exec -i supabase_db_byteflow-main psql -U postgres -d postgres -v ON_ERROR_STOP=1 < scratchpad/recon/locktest/create.sql`
- **Keys:** from `npx --yes supabase@3.4.0 status -o env`. `API_URL` was `http://127.0.0.1:54321`, and the script refuses any other value. Keys were never printed.

**Scripts** (in `C:\Users\tajoh\AppData\Local\Temp\claude\150a94f7ab4ebf64\02832634-4d90-48cc-827a-61b06f526277\scratchpad\recon\locktest\`):
- `race-pg.cjs`: raw Postgres, 20 separate connections opened first, then 20 INSERTs fired together per round.
- `run-postgrest.sh` → `race-postgrest.cjs`: the repo's own supabase-js going through local Kong/PostgREST, which is the app's real path.
- Outputs are in `*.out`.

**Results**

| Test | Result |
|---|---|
| Raw pg, 10 rounds × 20 | **Every round: 1 succeeded, 19 × `23505`, 1 row** |
| T1 PostgREST, 10 rounds × 20 | **Every round: 1 × HTTP 201, 19 × HTTP 409 `23505`** |
| T1 loser's error | `details: "Key (onboarding_id)=(…) already exists."` and `message: duplicate key value violates unique constraint "zz_recon_lock_test_pkey"`. Wrapped as `new UpstreamError(message)`, `code` is undefined. |
| T2 20 concurrent upserts (the `saveEntity` path) | 20/20 "ok". **Not a lock.** |
| T3a An expired lock is still present | INSERT gets `23505` |
| T3b Expiry delete (`expires_at=lt.now`) | Removed 1 row |
| T3c Re-acquire after expiry | ok |
| T3d Expiry delete on a live lock | Removed 0 rows |
| T3e Release with a stale token | Deleted 0; the new holder keeps the lock |
| T3f Release with the holder's token | Deleted 1 |
| T4 Expired lock, 5 rounds × 20 concurrent delete-expired-then-insert | **Every round: exactly 1 winner, 19 × `23505`**. Exactly 1 deleter removed the expired row. |
| T5 Live lock, 20 concurrent acquirers | 0 winners, 20 × `23505`; the holder is untouched |
| T6 20 **separate Node processes** started at one wall-clock instant | 1 winner, 19 × `23505`; send spread 9 ms |

**Cleanup**
- `drop table public.zz_recon_lock_test`. It had 29 rows before the drop.
- Afterwards `to_regclass` is null, and there are 0 `zz_%` tables.

**How phase 11 should re-test this**
- Use the same harness through the real route: 20 concurrent `POST /api/onboarding/provision` calls for one step, using a "slow" fake whose `run` counts its invocations.
- Assert:
  - `run` was called exactly once;
  - there is 1 × 200 and 19 × 409;
  - after killing the server mid-step and waiting out the TTL, Retry adopts the result through `check()`.

---

## Q5 Secrets

- **No encryption helper exists in `src`.**
  - Command: `grep -rniE "encrypt|decrypt|createCipher|cipheriv|aes-|aes256|subtle\.|libsodium|sodium|tweetnacl|kms|pgp_sym|pgcrypto|scrypt|pbkdf2|createHmac|timingSafeEqual" src`
  - Result: no output, exit 1.
  - In migrations, the only hits are `pgcrypto` for the bcrypt in the dropped internal login (`20260713180000_internal_auth.sql:6,11,13,15`).
  - The only `node:crypto` uses are `randomUUID` (google/connect/route.ts:6) and `createHash` (lib/meetings/resolve.ts:7).
- **`google_calendar_tokens.refresh_token` is plaintext.**
  - The column is `refresh_token text not null` (`supabase/migrations/20260715180000_google_calendar_and_meetings.sql:23`).
  - It is written raw (server.ts:264-270) from `api/google/callback/route.ts:99-104`.
  - It is read raw (server.ts:275-283).
  - This is P13; not fixed here.
- **The stage 2 design needs no stored per-client secret:**
  - `tool_connections` holds the status, vendor account **ids**, `connectedBy` and `connectedAt`.
  - Installation and app tokens are minted per request from the two app private keys in env (S2.2). They stay in memory and are never persisted or returned.
  - `provisioning_runs` holds results (ids and URLs) and sanitized errors.
  - The lock holds a random token, which is not a credential.
- **What could break that rule later:**
  - caching a minted token in a run or connection;
  - error text that echoes an `Authorization` header;
  - a GET that reveals env details.

  Defend with validators that reject unknown or secret-looking fields, plus the `http.ts` redaction below.

---

## Q7 Outbound boundary

### The search

**Command** (run from the repo root):
```
grep -rniE "fetch\(|axios|XMLHttpRequest|https?://|node:https?|from 'https?'|require\('https?'\)|node:net|undici|api\.github|github\.com|octokit|contentful|api\.figma|figma\.com|anthropic|claude\.ai|api\.claude|@supabase|supabase|WebSocket|EventSource|sendBeacon" src/lib/onboarding src/components/internal-tools/onboarding src/app/api/onboarding "src/app/internal/(protected)/onboarding"
```

**Output, every hit, all benign:**
```
src/lib/onboarding/tools.ts:47,62,63,65,68,69,70   (registry data/comments: the word "Contentful")
src/lib/onboarding/types.ts:5,11                   (comments)
src/components/internal-tools/onboarding/OnboardingApp.tsx:584   placeholder="https://"
src/app/api/onboarding/plan-approval/route.ts:10   (comment: no third-party calls)
src/app/api/onboarding/plan-approval/route.ts:16,37 (isSupabaseConfigured)
```

**Imports.** Every import in these directories is `react`, `next/*`, `@/…` or relative; there is no HTTP client or SDK. The only network paths are:
- the app's own database, through `storage/server.ts` (route.ts:14-20);
- same-origin `/api`, through `storage/client.ts:29-35`.

**There is no outbound third-party call today.**

**Precedents to reuse:**
- the server-only guard in `src/lib/audit-service/client.ts:9-10` and `server.ts:12-14`;
- `AbortSignal.timeout` (`audit-service/client.ts:45`).

### Proposed `src/lib/onboarding/provision/http.ts`

- **Server only.** Throw if `typeof window !== 'undefined'`. It is the only `fetch` in `src/lib/onboarding/**`; enforce that with an ESLint `no-restricted-globals` override in `.eslintrc.json` (currently just `next/core-web-vitals`), plus a gate grep.
- **Host allow-list:** `api.github.com` and `api.contentful.com`, matched exactly. HTTPS only.
  - Build every URL as `https://${host}${path}`.
  - Reject an absolute or `//` path, `..`, and any unencoded segment.
  - Use `redirect: 'error'`, so a 3xx can't carry `Authorization` to another host.
- **Method + path allow-list.** Entries are `{ host, method, pattern: /^…$/ }` with anchored patterns. The type is `type Method = 'GET'|'POST'|'PUT'|'PATCH'`, so **DELETE doesn't exist** at the type level, and a runtime check refuses it before the network (S2.5). `PUT` is allowed only on the paths that need it (e.g. publishing a content type). Initial entries follow the executor keys; the vendor recon (Q6) confirms the exact paths.
- **Timeouts.**
  - Per request: `AbortSignal.timeout(10_000)`, combined (`AbortSignal.any`) with a step deadline passed in `ctx`.
  - Step deadline < lock TTL < proxy timeout.
- **Errors and `Retry-After`.**
  - Network errors, aborts, 429 and 5xx are `retryable`. So is a 403 that carries rate-limit headers.
  - Compute `notBefore` from `Retry-After` (seconds or an HTTP-date), or from vendor reset headers.
  - Never sleep longer than about 2 s inside a request. Return `{kind:'retryable', notBefore}` and let the executor store it.
  - Only GET is auto-retried, at most once. POST is never retried; `check()` adoption covers it.
  - Any other 4xx is `failed`.
- **Redaction.**
  - Errors carry only `method`, the path template, `status`, a vendor error code, and the vendor message passed through `redact()`.
  - Never include request headers or bodies, and never log a `Response` or `Headers` object.
  - `redact()` strips:
    - `Bearer\s+\S+` and `token\s+\S+`;
    - JWTs (`eyJ…\.…\.…`);
    - `gh[pousr]_…` and `github_pat_…`;
    - `CFPAT-…`;
    - PEM blocks;
    - the exact value of every minted token, registered when it's minted.
  - The logger passed in `ctx` applies `redact()` to every argument.
- **Test seam.**
  - Shape: `createOutbound({ fetch = globalThis.fetch, now, sleep, allow, mode })`, a lazily created default, with every call counted.
  - Tests inject a fake `fetch` that records each call.
  - `mode: 'blocked'` throws `NetworkBlockedError` before reaching `fetch`, and counts the attempt. It is set by tests, or by env, **only when `NODE_ENV !== 'production'`**.
  - Fakes can't be enabled in a production build.
  - The phase 7 socket blocker `block-outbound.cjs` (see Q8) stays as the independent check, server-side.

---

## Q8 Behavior to protect

### There is no automated test infrastructure in the repo

- `package.json:6-15` has no `test` script and no test runner.
- There are no `*.test.*` or `*.spec.*` files.
- **The stage 1 suites exist only in a previous session's scratchpad:** `C:\Users\tajoh\AppData\Local\Temp\claude\150a94f7ab4ebf64\d8ac8a63-71ad-4f7d-8763-de1b73fc0c07\scratchpad\qa\`.
  - It holds `block-outbound.cjs`, `session.mjs`, `dev-local.sh` and `dev-local-blocked.sh`.
  - Temp folders can be cleared, so this is a risk. **Recommend copying them somewhere durable.**
- `PROGRESS-ONBOARD.md:752` says "QA scripts and screenshots in `docs/onboarding-qa/`". **That's inaccurate:** that folder (gitignored, `.gitignore:56`) holds only PNGs.

| Suite (file) | Last result | Needs updating for the registry change? |
|---|---|---|
| Phase 3 API (`phase3-gate.mjs`) | 68/68 | Fixture uses `figma: 'assisted'` (`:34`). It still passes, since the validator checks only the mode enum. Optional refresh. |
| Phase 4 browser (`phase4-browser.mjs`) | 43/43 | `:273` checks the delete-dialog text, which ONBOARD-10 task 7 changes |
| Phase 5 browser, review, API, engine | 22, 10, 8, 31 | No |
| Phase 6 browser | 41/41 | No |
| **Phase 7 engine (`phase7-engine.ts`)** | 43/43 | **Yes:** see the list below |
| **Phase 7 guards (`phase7-guards.ts`)** | 19/19 | **Yes:** see the list below |
| **Phase 7 browser, network blocked (`phase7-browser.mjs`)** | 31/31 | **Yes:** see the list below |

**Phase 7 engine** (`phase7-engine.ts`):
- `:21`: GitHub steps, plus the new `accept-invites` checklist item.
- `:22`: "all Contentful actions are steps" becomes only `import-model`.
- `:25`: Figma "assisted" step becomes all-checklist.
- `:27` and `:68`: `contentful.create-account` no longer exists. The tamper test becomes vacuous; retarget it to `github.create-repo`.
- `:60` and `:65`: the checklist sets (4 items → 11).
- `:79-85`: R3. Add "a `howTo`-only edit leaves `basedOn` unchanged" and the `executor`/`needs` rules.

**Phase 7 guards** (`phase7-guards.ts`):
- `:43` and `:46`: `removeStep('figma.create-file')` will throw "not in the plan".
- `:49`: the `contentful.create-account` tamper.

**Phase 7 browser** (`phase7-browser.mjs`):
- `:51`: "6 steps" becomes 4.
- `:54`: the Contentful account step.
- `:59`: the checklist set.
- `:62`: the group title, if it changes.
- `:64`, `:74`, `:130`: the flagged-confirm flow still applies through GitHub's flagged steps.

### Invariants stage 2 must keep green

1. **Approval is store-only.** See route.ts:9-10 and `:67-75`, and plan.ts:300-326. Phase 7 proved 0 outbound attempts during approval with the socket blocker. The attach point may only write the run.
2. **The write guard.** A generic write can't approve, is append-only, can't bulk-write and can't delete: apiHandlers.ts:114-123, `:143-146`, `:166-169`, and plan.ts:337-353. Stage 2 entities stay off the generic routes, which means 404 (route.ts:13-18).
3. **An append-only, server-stamped, monotonic plan log.** See plan.ts:143-147 and `:359-369`, and apiHandlers.ts:121-122. The run log should copy this pattern.
4. **Plan determinism.** See plan.ts:1-4, the sorted fingerprint (`:40-45`) and registry order (`:62-74`). Every stored step must equal the registry's (`:163-176`, `:289-292`). Use `isApprovalValid`, never `status` (`:178-190`).
5. **Invalidation on load and on save,** with the plan written before the onboarding: OnboardingApp.tsx:221-227 and `:369-378`.
6. **RLS on, zero policies, and the grant/revoke block** (onboarding.sql:59-67). The anon key must get `42501`.

---

# Appendix B: deploy recon (verbatim, addresses redacted)


Repo: `C:\Users\tajoh\Git\byteflow-main`. Unmarked paths are on the feature-branch worktree (`feat/onboarding-app` @ `21cb695`). Paths marked `main:` come from `git show main:<path>`; local `main` = `origin/main` = `ca8e167`, last fetched 2026-11-27 18:48. No repo files were changed and no state-changing git commands were run. I made four read-only public HTTP requests to byteflow.us; their results are marked "live".

## 1. What the droplet runs and how it gets there

**Stack (only on `main`).**
- **`app`:** built on the host from the checkout (`main:docker-compose.yml:4-10`). It has `expose: 3000` only, so it is not published on the host (`:12-13`), and it uses `env_file: .env` (`:14`).
- **`caddy`:** the `caddy:2` image on ports 80/443 (`:16-24`), using `main:Caddyfile:1-3`, which is just `byteflow.us, www.byteflow.us { reverse_proxy app:3000 }`. Caddy handles TLS automatically.
- **`db`:** `postgres:18-alpine`. It also has `env_file: .env` (`:26-38`) and publishes 5432 only on the Tailscale IP [address redacted] (`:36`). The app does not use it (RECON-ONBOARDING.md:37).
- **Image:** `main:Dockerfile` is node:20-alpine, multi-stage, standalone `server.js`. Its build args are `CONTENTFUL_SPACE_ID`, `CONTENTFUL_ACCESS_TOKEN` and `CONTENTFUL_PERSONAL_ACCESS_TOKEN` (`:11-18`). Standalone output comes from `main:next.config.mjs:3`.
- **Origin:** this stack was added in `e7afbdf` "Add docker + caddy config" on 2026-09-08, followed by `e63bfc3`, `6ece1ce`, `894a3de` and `fb3d3a4`.

**Live confirmation.**
- byteflow.us and www both resolve to [address redacted], a DigitalOcean address range.
- Responses carry `Via: 1.1 Caddy` and `Alt-Svc: h3`. There is no `cf-ray` header, so no Cloudflare in front.
- Route probes match `main`, not `dev`. `GET /api/audit` returns 404; that route exists only on dev/feat, and `main` has no `src/app/api/audit`. `GET /api/onboarding/plan-approval` returns 404 (feat only). `GET /api/contentful/revalidate` returns 405 and `GET /api/crm/organizations` returns 401; both routes exist on `main`.
- So the Render/dev line (`render.yaml:27,44` branch `dev`, `autoDeploy: true`) is not what serves byteflow.us.
- Side note: commit `8fc2279` (July) mentions the proxy forwarding to `localhost:10000`. That is Render's default PORT, which suggests the site was on Render before the September move to the droplet.

**How code gets there.**
- **No deploy automation exists in any ref.** Every branch, local and remote, has only `.github/workflows/ci.yml`, and it has no SSH or deploy step. `git grep` for appleboy/ssh/scp/rsync/doctl/"docker compose up" across all refs found nothing.
- **CI is lint, typecheck and build only.** It runs on pushes to `main` and `develop` and on PRs into `main` (`.github/workflows/ci.yml:3-7`, identical on `main`).
- **There is no `scripts/` deploy script.** `main:scripts/migrate-dev.sh` only runs dev SQL migrations.
- **No README covers the droplet.** `main:README.md:129-132` and `README.md:162-166` say "e.g. Vercel". The feature-branch README section `README.md:21-52` documents local `docker compose --env-file .env.local up --build`.
- **Conclusion.** `main` is the branch the droplet runs, but deploys appear manual: on the droplet, `git pull` then `docker compose up -d --build`, which builds there because there is no `image:`. A push does not deploy automatically, unless a hook exists outside the repo (see §7).
- A weak hint the `main` Docker commit was made on a Linux box: `e7afbdf` added `Read(//run/**)` and `getent group` to `main:.claude/settings.local.json:12-13`.

## 2. How env vars reach the app

**Path on the droplet (`main`).**
- The droplet's gitignored `.env` (`main:.gitignore` adds `.env` and `.env*`) is used in two ways:
  - **Compose interpolation.** Compose auto-loads the project `.env`, which supplies the build args at `main:docker-compose.yml:8-10`.
  - **Container env.** `env_file: .env` provides runtime env to `app` (`:14`) and also to `db` (`:29-30`). So every app secret, including future private keys, also lands in the Postgres container's environment.
- **`.env` is not in the image.** `main:.dockerignore:5-6` (`.env` and `.env*.local`) and the feature-branch `.dockerignore:14-15` (`.env` and `.env.*`) both exclude it. The standalone server reads only `process.env`.

**Build time vs runtime.**
- **Build time:** only Contentful credentials are needed (`Dockerfile:23-37` on feat, with a fail-fast guard; `main:Dockerfile:11-16`).
- **Runtime:** everything else (Supabase, Google, SendGrid, audit). See `Dockerfile:18-22` and `docker-compose.yml:44-57`.

**Inlining.**
- Next 15.5.12 inlines only `NEXT_PUBLIC_*` and the next.config `env` key, for client, node and edge builds alike (`node_modules/next/dist/build/define-env.js:53-58`).
- `next.config.mjs` has no `env` key (`:2-31`).
- `src/` has no `NEXT_PUBLIC_` vars. The only mentions are comments forbidding them: `src/lib/audit-service/env.ts:2`, `src/lib/google/env.ts:2`, `src/lib/internal-tools/auth/env.ts:4`.
- So server-only vars are read from `process.env` at request time in the standalone image.

**Rules for the new vars.**
- Never prefix them `NEXT_PUBLIC_`.
- Read them only in server modules or `runtime='nodejs'` route handlers, lazily, inside a resolver that returns null. Follow the precedent in `src/lib/google/env.ts:7-12` and `src/lib/audit-service/env.ts:10-20`, and have the route return 501 `NOT_CONFIGURED` (`src/app/api/audit/route.ts:39-40`).
- Do not read or throw at module top level. `next build` evaluates route modules and has no runtime secrets.
- After editing `.env`, run `docker compose up -d` to recreate the container. `docker compose restart` does not re-read `env_file`.

## 3. Multi-line PEMs

**Risk.**
- Current Compose v2 does document single-quoted multi-line values and `"\n"` escapes in double quotes (docs.docker.com, variable-interpolation and container-spec env_file).
- Even so, a raw PEM in `.env` is fragile:
  - **Version-dependent parsing.** It depends on the droplet's Compose version, which is unknown.
  - **Breaks compose up.** The same `.env` is parsed for interpolation of the whole compose file, so a malformed paste can stop `docker compose up` for every service.
  - **Silent truncation.** Unquoted newlines turn each body line into a key with no `=`, which leaves it unset; the key is silently truncated.
  - **Other parsers.** Shell `source` and other tooling read the file differently.

**Recommendation: single-line base64 of the whole PEM file.**
- **Names:** `ONBOARDING_GITHUB_APP_PRIVATE_KEY` (and the same scheme for the second key, e.g. `ONBOARDING_CONTENTFUL_APP_PRIVATE_KEY`).
- **Why it is safe:** the base64 alphabet `[A-Za-z0-9+/=]` contains no `$`, `#`, space or quote, so it survives interpolation and inline-comment rules unquoted, and only the first `=` splits the line.
- **Encoding:**
  - Linux: `base64 -w0 key.pem`
  - macOS: `base64 -i key.pem | tr -d '\n'`
  - PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes('key.pem'))`

**Decode and validate in a server-only module** (e.g. `src/lib/onboarding/env.ts`, with a `typeof window` guard like `src/lib/audit-service/client.ts:9-11`):

```ts
import { createPrivateKey, type KeyObject } from 'node:crypto';
const cache = new Map<string, KeyObject>();
export function resolvePrivateKey(name: string): KeyObject | null {   // null => route returns 501 NOT_CONFIGURED
  const cached = cache.get(name); if (cached) return cached;
  const raw = process.env[name]?.trim();
  if (!raw) return null;
  const b64 = raw.replace(/\s+/g, '');
  // Buffer.from(...,'base64') silently drops bad chars, so check the alphabet first.
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64) || b64.length % 4 !== 0) throw new Error(`${name} is not valid base64`);
  const pem = Buffer.from(b64, 'base64').toString('utf8');
  if (!/^-----BEGIN (RSA )?PRIVATE KEY-----\r?\n[\s\S]+\r?\n-----END (RSA )?PRIVATE KEY-----\s*$/.test(pem))
    throw new Error(`${name} does not decode to a PEM private key`);
  let key: KeyObject;
  try { key = createPrivateKey({ key: pem, format: 'pem' }); }          // throws on corrupt or encrypted keys
  catch { throw new Error(`${name} is not a parseable private key`); }  // never echo the value or the cause
  if (key.type !== 'private' || key.asymmetricKeyType !== 'rsa' || (key.asymmetricKeyDetails?.modulusLength ?? 0) < 2048)
    throw new Error(`${name} must be an RSA private key of at least 2048 bits`);
  cache.set(name, key);
  return key;
}
```

- Error messages name the variable only; never log the value or a fragment of it.
- GitHub App keys download as PKCS#1 (`BEGIN RSA PRIVATE KEY`), and the regex also accepts PKCS#8.
- Pass the `KeyObject` (or `key.export({type:'pkcs8',format:'pem'})`) to the JWT signer.
- Optional: a startup or health check that calls the resolver, so a bad key shows up after deploy rather than on first use.
- Optional: move app secrets to their own env file for `app` only, so `db` stops receiving them (`main:docker-compose.yml:29-30`). This is an owner decision.

## 4. Request timeouts

- **Caddy.** No timeouts are configured (`main:Caddyfile:1-3`).
  - `reverse_proxy` http transport defaults: `dial_timeout` 3s, `keepalive` 2m; `response_header_timeout`, `read_timeout` and `write_timeout` have no timeout (caddyserver.com/docs/caddyfile/directives/reverse_proxy).
  - Server defaults: `read_header` 1m (client headers only), `read_body` and `write` no timeout, `idle` 5m (caddyserver.com/docs/caddyfile/options).
- **Next 15.5.12 standalone.** `start-server.js` sets only `keepAliveTimeout` (`node_modules/next/dist/server/lib/start-server.js:250-251`) and never reads `maxDuration`, which only Vercel honors.
  - Node 20's default `requestTimeout` (300s) limits how long the server waits to receive the request, not how long the response takes.
  - The existing precedent is `src/app/api/audit/route.ts:12-16` (`maxDuration = 600`, feat only); its comment says self-hosted Node has no hard limit.
  - No other route sets `maxDuration`.
- **No CDN in front (live headers).**
- **Verdict: a 10–30 s API route is safe.** Caveat: `docker compose up -d --build` recreates the container and kills in-flight requests, so multi-step GitHub/Contentful provisioning should be idempotent and resumable.

## 5. Inbound endpoints

- The design needs none. Nothing in the infra would block one either.
- Caddy proxies every path on byteflow.us and www to `app:3000`, with no matchers, auth or path filtering (`main:Caddyfile:1-3`).
- The flip side is that every new route is public. Middleware gates only `/internal/:path*` (`src/middleware.ts:60`), and each `/api/*` route gates itself (`src/app/api/onboarding/plan-approval/route.ts:7,35-36`).
- Existing inbound routes, for the record:
  - Contentful webhook `POST /api/contentful/revalidate`, checked by the `x-contentful-webhook-secret` header (`src/app/api/contentful/revalidate/route.ts:24-36`). It exists on `main`; live returns 405 to GET.
  - Google OAuth redirect `/api/google/callback` (`src/lib/google/env.ts:69`).
- Other exposure: the app port is not published on `main` (`main:docker-compose.yml:12-13`), and Postgres listens only on the Tailscale IP (`:36`).

## 6. `main` vs `feat/onboarding-app`

**History.**
- Merge base: `c029d50` "Release v1.3.0", 2026-07-17.
- `main..feat`: 13 commits.
  - 4 come from `origin/dev`: `47cc620` back-merge, `8e05340` site-audit plus Docker stack, `17b79c7`, `869f106` Render Blueprint.
  - 9 are onboarding commits, `918bcd0`..`21cb695`.
- `feat..main`: 7 commits: `e7afbdf`, `e63bfc3`, `6ece1ce`, `894a3de`, `fb3d3a4`, `5e80076`, `ca8e167` (Docker/Caddy/Postgres, migrations/001, migrate-dev.sh).
- The feature branch is `origin/dev` plus 9 commits that are only local. It has no upstream and appears in no remote ref.

**Files changed on both sides since the merge base:**
- `Dockerfile`, `docker-compose.yml` and `.dockerignore` were each created independently on both branches (add/add).
- `.gitignore`, `next.config.mjs` and `package.json` were edited on both.
- All six will conflict on merge.

**Files on one side only:**
- Only on `main`: `Caddyfile`, `docker-compose.dev.yml`, `migrations/001_initial_schema.sql`, `scripts/migrate-dev.sh`.
- Only on feat: `render.yaml`, `.env.docker.example`, `wp-audit-service/`, `supabase/migrations/20261128001000_onboarding.sql` (already applied to live Supabase, PROGRESS-ONBOARD.md:757-787).

**What the branch needs to reach the droplet:**
- **Keep `main`'s compose and Caddyfile.** The feature branch's `docker-compose.yml`:
  - has no `caddy` (so no TLS) and no `db`;
  - publishes `3000:3000` (`:58-59`);
  - reads `env_file` `.env.local` / `.env.docker`, not `.env` (`:48-57`). On the droplet that means no runtime secrets.
- **Contentful build args.** The feature-branch Dockerfile fails fast without them (`Dockerfile:30-36`), and `main`'s compose already passes them.
- **Site-audit (optional).** It needs the `audit-service` container; Render sizes it at 2 GB (`render.yaml:29-30`). Without it, `/api/audit` returns 501 (`src/app/api/audit/route.ts:39-40`), which is not fatal.
- **Ignore rules.** `main`'s `.gitignore` rule `.env*` with `!.env.example` would ignore `.env.docker.example`. It is already tracked, so this only matters for new copies.
- **CI.** CI does not run on `dev` or `feat` (`ci.yml:3-7`).

## 7. Questions for the owner (not answerable from source)

1. What is the exact deploy procedure on the droplet: checkout path, which branch is checked out there, and the command (`git pull && docker compose up -d --build`?)? Is there any cron, Watchtower, webhook or GitHub deploy key outside the repo?
2. Is the droplet's compose file or Caddyfile identical to `main`'s committed versions, or does it have local edits?
3. Is the droplet `.env` at the checkout root the only secrets file? And what does `docker compose version` report? This matters only if raw multi-line PEMs are ever wanted.
4. Is the Render Blueprint (`render.yaml`, `branch: dev`, autoDeploy) connected anywhere? Pushing `dev` would then deploy it to Render.
5. How will this branch reach the droplet: merged into `main` with `main`'s Docker/Caddy files kept in the conflicts, or checked out on the droplet directly? Should site-audit (audit-service, about 2 GB RAM) also run there? What is the droplet's RAM?
6. May app secrets move out of the shared `.env` so that the unused `db` container stops receiving them, including the new private keys?
7. Is there a DigitalOcean Cloud Firewall or any other proxy in front? Live headers show Caddy directly, with no CDN.

---

# Appendix C: vendor re-check (verbatim)


All sources read 2026-11-28. No vendor API was called, no sign-in. Status: CONFIRMED / CHANGED / UNVERIFIABLE.
Where a statement is my inference rather than doc text, it says "inference".

## GitHub

**G1. Repository creation permission: CONFIRMED, with details**
- The permission is `repository_creation:write`. The UI calls it "Repository creation", it is a **repository** permission, and the only level is write. Docs: "Allows the caller to create a repository in the account where it's granted." Source: https://github.blog/changelog/2026-10-13-github-app-improvements-for-least-privilege-and-management (read 2026-11-28)
- Owner approval: Repository creation is one of "three sensitive permission sets that require organization owner approval". The other two are all org-level permissions and Repository administration. Also: "An app using this permission still requires an organization administrator to install the app." Same URL (read 2026-11-28).
- Installation tokens: `POST /orgs/{org}/repos` is listed under "Repository permissions for 'Repository creation'" (write, UAT and IAT). It is also listed under "Administration" (write). Both rows carry the "Additional permissions" checkmark, which the page defines as "one of several permissions can grant access". Inference: either Administration write or Repository creation write works, so Administration write is accepted but no longer needed. Source: https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps (read 2026-11-28)
- The IAT endpoint list includes `POST /orgs/{org}/repos`. Source: https://docs.github.com/en/rest/authentication/endpoints-available-for-github-app-installation-access-tokens (read 2026-11-28)
- The endpoint reference page has no fine-grained permission box for this endpoint, only classic scopes. It also says "The authenticated user must be a member of the organization." Source: https://docs.github.com/en/rest/repos/repos#create-an-organization-repository (read 2026-11-28)

**G2. App gets access to repos it creates: CONFIRMED. The "none selected" premise is UNVERIFIABLE (likely impossible)**
- Install docs: "If the app creates any repositories, the app will automatically be granted access to those repositories as well." Source: https://docs.github.com/en/apps/using-github-apps/installing-a-github-app-from-a-third-party (read 2026-11-28)
- Changelog: "When the repository is created, the app or user that created it will be given access to it." Source: the G1 changelog URL (read 2026-11-28)
- Risk to the premise: GitHub docs do not say whether "Only select repositories" can be saved with zero repositories. Pulumi's docs (third-party) say "apps cannot be installed with no repositories selected." Source: https://www.pulumi.com/registry/packages/github/api-docs/appinstallationrepositories (read 2026-11-28)
- Inference: Repository creation is a repository permission, so the repository-access choice will be shown at install. Plan for the client to pick one placeholder repo, or "All repositories".

**G3. GET /orgs/{org}/installation: CONFIRMED**
- "You must use a JWT to access this endpoint."
- The response includes `account` (login, id, type, ...), `suspended_at` (date-time or null), `suspended_by`, `repository_selection` (all or selected), `permissions`, `id`, `app_id`, `target_type` and `events`.
- Source: https://docs.github.com/en/rest/apps/apps#get-an-organization-installation-for-the-authenticated-app (read 2026-11-28)

**G4. Add repository collaborator: CONFIRMED**
- Needs repository "Administration" write (UAT and IAT). Source: https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps (read 2026-11-28)
- 201 means "a new invitation is created". 204 means an existing collaborator or an org member was added. `permission` accepts pull, triage, moderate, push, maintain or admin. The default is `push`, and the parameter is "only valid on organization-owned repositories". Limit: 50 invitations per repository per 24 hours, with no limit for org members. Source: https://docs.github.com/en/rest/collaborators/collaborators#add-a-repository-collaborator (read 2026-11-28)
- 7-day expiry: "Invitations to join an organization or become a collaborator on a repository will expire seven days after they are created." Source: https://github.blog/changelog/2020-02-05-self-expiring-repository-and-organization-invitations/ (read 2026-11-28). The current REST page only shows an `expired` boolean.

**G5. Git Data API on an empty repo: CONFIRMED**
- The Git database API "will return a 409 Conflict if the Git repository is empty or unavailable". Initialise the repo first, for example with the contents API. Source: https://docs.github.com/en/rest/guides/using-the-rest-api-to-interact-with-your-git-database (read 2026-11-28)
- `auto_init`: "Pass true to create an initial commit with empty README." Source: https://docs.github.com/en/rest/repos/repos#create-an-organization-repository (read 2026-11-28)
- Refs page: "You are unable to create new references for empty repositories." Source: https://docs.github.com/en/rest/git/refs#create-a-reference (read 2026-11-28)

**G6. Secondary rate limits: CONFIRMED**
- Content creation: 80 content-generating requests per minute and 500 per hour.
- Other secondary limits: 100 concurrent requests, 900 points per minute, and 90 s of CPU time per 60 s.
- When limited: honour `retry-after`. If `x-ratelimit-remaining` is 0, wait until `x-ratelimit-reset` (epoch seconds). Otherwise wait at least 1 minute, then back off exponentially.
- The installation token primary limit is 5,000 per hour, plus 50 per repo above 20 repos, up to 12,500.
- Source: https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api (read 2026-11-28)

**G7. App JWT and installation token: CONFIRMED**
- The JWT is RS256. Set `iat` 60 s in the past. `exp` must be "no more than 10 minutes into the future". `iss` is the client ID or app ID. Source: https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-json-web-token-jwt-for-a-github-app (read 2026-11-28)
- The installation token expires after 1 hour. It can be narrowed with `repositories` or `repository_ids` (up to 500) and with `permissions`. Note: a new `ghs_APPID_JWT` token format is rolling out, so do not assume 40-character tokens. Source: https://docs.github.com/en/rest/apps/apps#create-an-installation-access-token-for-an-app (read 2026-11-28)

**G8. App deletes its own installation: CONFIRMED**
- `DELETE /app/installations/{installation_id}` uses a JWT. It "Uninstalls a GitHub App on a user, organization, or enterprise account." It returns 202 Accepted (not 204), or 404.
- Source: https://docs.github.com/en/rest/apps/apps#delete-an-installation-for-the-authenticated-app (read 2026-11-28)

## Contentful App Framework

**C1. Backend-only app with no UI locations: CONFIRMED (via tutorial)**
- The backend-app tutorial says: create the AppDefinition, and "You only need to enter a name for now." Then add a key pair on the Security tab, and events if needed. No locations and no app URL are used. Source: https://www.contentful.com/developers/docs/extensibility/app-framework/app-identities-and-events/ (read 2026-11-28)
- The Locations page says app-config "is entirely optional", and "All apps can be installed programmatically using the CMA." Source: https://www.contentful.com/developers/docs/extensibility/app-framework/locations/ (read 2026-11-28)
- The CMA reference does not mark any AppDefinition field as required. Source: https://www.contentful.com/developers/docs/references/content-management-api/app-definitions/ (read 2026-11-28)

**C2. App from org A installed in org B: mechanism CONFIRMED. Plan availability UNVERIFIABLE**
- An AccessGrant "is used to manage which organization can install an App". By default an app installs only in the owning organization's spaces. A grant can name a specific organization, or one grant can cover all organizations. You share a deeplink in the form `https://app.contentful.com/deeplink?link=apps&id=APP_DEFINITION_ID`, which is on the definition's sharing tab. Source: https://www.contentful.com/developers/docs/extensibility/app-framework/access-grant/ (read 2026-11-28)
- API: `POST /organizations/{org}/app_definitions/{def}/access_grants`. The only documented body is `{"granteeId":"all","granteeType":"all"}`, so the API shows no per-organization grantee. The reference says "An AccessGrant allows all organizations to install the AppDefinition." Sources: https://www.contentful.com/developers/docs/references/content-management-api/app-access-grants/create-one-access-grant/ and https://www.contentful.com/developers/docs/references/content-management-api/app-access-grants/ (read 2026-11-28)
- The feature launched 2021-10-05: "shared across organizations with a click" and "will automatically receive updates". Source: https://www.contentful.com/developers/changelog/app-sharing-easy-app-installation-outside-the-contentful-marketplace/ (read 2026-11-28)
- A shared app cannot be deleted. Source: https://www.contentful.com/developers/changelog/updates-to-app-definition-deletion-rules-and-usage/ (read 2026-11-28)
- Doc conflict: the App Framework overview says a custom app is "not accessible by other organizations". The Marketplace is "open to only a select group of technology and integration partners." Source: https://www.contentful.com/developers/docs/extensibility/app-framework/overview/ (read 2026-11-28)
- Plans: no page I read limits sharing or AccessGrants to a plan. The pricing page lists "Custom apps" and "App Framework", but the per-plan checkmarks do not come through in page text. Source: https://www.contentful.com/pricing/ (read 2026-11-28)
- Free plan limits: 10 app definitions per org and 10 installations per environment. Paid plans: 250 and 50. Source: https://www.contentful.com/developers/docs/platform/technical-limits/ (read 2026-11-28)
- Next step: test it with two orgs you own (Free plus Free), or ask Contentful sales/support.

**C3. App identity token: CONFIRMED**
- Endpoint: `POST /spaces/{space_id}/environments/{environment_id}/app_installations/{app_definition_id}/access_tokens`. Source: https://www.contentful.com/developers/docs/references/content-management-api/app-access-token/issue-a-token-for-an-app-installation-in-a-space-environment/ (read 2026-11-28)
- The official toolkit signs `{}` with RS256, `iss` = app definition ID, `expiresIn: '10m'` and an optional `keyid`. It sends `Authorization: Bearer <JWT>` and expects HTTP 201. The CMA reference page says 200. Source: https://raw.githubusercontent.com/contentful/node-apps-toolkit/master/src/keys/get-management-token.ts (read 2026-11-28)
- The token is "valid for short time period (10 minutes)". Source: https://www.contentful.com/developers/docs/extensibility/app-framework/app-identity/ (read 2026-11-28)
- The token acts "in the space environment of the app installation", and the app must be installed there. Source: https://www.contentful.com/developers/docs/extensibility/app-framework/app-identities-and-events/ (read 2026-11-28)

**C4. Create and publish content types with an app token: CONFIRMED**
- "App identities can perform all actions on" Asset, ContentType, EditorInterface, Entry, Locale, Release, ReleaseAction, ScheduledAction, Snapshot, Tag, Task and its own AppInstallation.
- Snapshot is master-only. Changes are attributed to the app.
- Source: https://www.contentful.com/developers/docs/extensibility/app-framework/app-identity/ (read 2026-11-28)

**C5. App token cannot create API keys or invite users: CONFIRMED (inference from the documented entity list)**
- ApiKey, SpaceMembership and Invitation are not in the list. Source: https://www.contentful.com/developers/docs/extensibility/app-framework/app-identity/ (read 2026-11-28)
- Org invitations (`POST /organizations/{org}/invitations`) are alpha, and "Only admins and owners can send invitations". Source: https://www.contentful.com/developers/docs/references/user-management-api/invitations/create-an-invitation/ (read 2026-11-28)

**C6. Rate limits and versioning: CONFIRMED**
- CMA: 7 requests per second per space on Free, 10 on paid plans. Source: https://www.contentful.com/developers/docs/platform/technical-limits/ (read 2026-11-28)
- 429 Too Many Requests. `X-Contentful-RateLimit-Reset` is "The number of seconds until the next request can be made". `X-Contentful-RateLimit-Second-Remaining` also exists. Updates need the current `X-Contentful-Version`. Source: https://www.contentful.com/developers/docs/references/content-management-api/ (read 2026-11-28)
- 409 `VersionMismatch` happens when the version is missing or outdated, on "an existing asset, entry or content type". Source: https://www.contentful.com/developers/docs/references/errors/ (read 2026-11-28)

**C7. Plans and commercial use: CONFIRMED**
- Free "may only be used to test and learn about Contentful's product" and "may not be used to support commercial use cases" (version November 9, 2026). Source: https://www.contentful.com/help/admin/usage/usage-limit/ (read 2026-11-28)
- FAQ: "It is not intended for commercial purposes." Source: https://www.contentful.com/help/admin/billing-subscription/contentful-free-plan/ (read 2026-11-28)
- Lite is "$300 / month". Free has 10 users, 2 roles and 100K API calls per month with no overages. Source: https://www.contentful.com/pricing/ (read 2026-11-28)
- "The User Management API is available for Premium/Enterprise customers on current pricing plans." Source: https://www.contentful.com/developers/docs/references/user-management-api/ (read 2026-11-28)

## Figma, Paper, Framer

**F1. Figma: CONFIRMED, with a nuance**
- The REST API has no endpoint that creates a blank file. Source: https://developers.figma.com/docs/rest-api/file-endpoints/ (read 2026-11-28)
- `POST /v1/files/:file_key/duplicate` exists, with scope `file_duplicate:write`. It is "available only to private OAuth apps associated with an Enterprise plan". Same URL.
- `POST /v1/teams` (`teams:write`) and `POST /v1/teams/:team_id/invites` (`team_members:write`, role viewer, editor or admin) are also limited to private OAuth apps on an Enterprise plan. Source: https://developers.figma.com/docs/rest-api/teams-endpoints/ (read 2026-11-28)
- Nuance: the separate Figma MCP server has a `create_new_file` tool that makes a blank file in drafts. It is a user-authorised MCP tool, not part of the REST API. Source: https://developers.figma.com/docs/figma-mcp-server/tools-and-prompts (read 2026-11-28 via search result)

**P1. Paper: CONFIRMED**
- The docs list no public REST API. The only programmatic interface is MCP: local Desktop at `http://localhost:[port]/mcp` or `paper mcp`, and remote at `https://mcp.paper.design`, which needs user sign-in. Remote is in early access. Nothing documented creates files or invites people.
- Sources: https://paper.design/docs and https://paper.design/docs/mcp (read 2026-11-28)

**R1. Framer: CONFIRMED**
- The Server API is "free during open beta". Source: https://www.framer.com/updates/server-api (read 2026-11-28)
- Keys "are bound to a specific project" and are made in Site Settings > General. Source: https://www.framer.com/developers/server-api-quick-start (read 2026-11-28)
- Methods are connect to an existing project, publish, deploy and change info. Nothing creates projects or invites people. Source: https://www.framer.com/developers/server-api-reference (read 2026-11-28)

## Manual checklist menu paths

**M1. GitHub**
- **Create an organization: CHANGED.** The path is profile picture → **Settings** → "Access" sidebar → **Organizations** → **New organization**, then follow the prompts. Source: https://docs.github.com/en/organizations/collaborating-with-groups-in-organizations/creating-a-new-organization-from-scratch (read 2026-11-28)
- **Install the app with "Only select repositories": CONFIRMED.** Pick the account, choose "All repositories" or "Only select repositories", pick the repos, review permissions, then click **Install**. The button may instead read "Install and request" or "Request". See G2 for the zero-repo caveat. Source: https://docs.github.com/en/apps/using-github-apps/installing-a-github-app-from-a-third-party (read 2026-11-28)
- **Add a collaborator: CHANGED / UNVERIFIABLE for org repos.** For personal repos the documented path is repo **Settings** → "Access" → **Collaborators** → **Add people** → pick the user → **Add NAME to REPOSITORY**. Source: https://docs.github.com/en/account-and-profile/setting-up-and-managing-your-personal-account-on-github/managing-access-to-your-personal-repositories/inviting-collaborators-to-a-personal-repository (read 2026-11-28)
  - The org-repo article (Collaborators and teams) returned 404 at https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/repository-access-and-collaboration/managing-teams-and-people-with-access-to-your-repository (read 2026-11-28).
  - Suggested wording: "repo Settings → Access → Collaborators (labelled 'Collaborators and teams' on org repos) → Add people".
- **Accepting an invitation via `github.com/<owner>/<repo>/invitations`: UNVERIFIABLE.** Current docs do not document that URL. They say the invitee gets an email and can accept from the email, the notifications page, or the API.
  - Write it as "open the invitation email from GitHub (or your GitHub notifications) and click Accept". Source: https://docs.github.com/en/rest/collaborators/collaborators#add-a-repository-collaborator (read 2026-11-28)
  - Invitations expire after 7 days (see G4).
- **Register a GitHub App: CONFIRMED.**
  - Personal account: profile picture → **Settings** → **Developer settings** → **GitHub Apps** → **New GitHub App**.
  - Organization: account settings → **Your organizations** → **Settings** next to the org → Developer settings → GitHub Apps → New GitHub App.
  - Choose "Any account" under "Where can this GitHub App be installed?" so client orgs can install it.
  - Source: https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/registering-a-github-app (read 2026-11-28)

**M2. Contentful**
- **Space ID: CONFIRMED.** **Settings** → **General settings** (under Space settings) → "General" section. Only space admins can see it. Source: https://www.contentful.com/help/spaces/find-space-id/ (read 2026-11-28)
- **API keys: CONFIRMED.** **Settings** → **API keys** → **Add API key**, which opens the "Access tokens" form. Each key gives a Delivery token and a Preview token. Sources: https://www.contentful.com/guides/api/api-key/ and https://www.contentful.com/developers/docs/references/authentication/ (read 2026-11-28)
- **Invite users: CHANGED.**
  - New people are invited at org level: environment switcher → org name → **Organization settings & subscriptions** → **Users** → **Invite users** → **Send invitations**. Only owners or admins can do this, and invitations expire after 7 days. Source: https://www.contentful.com/help/inviting-users/ (read 2026-11-28)
  - A space admin then adds them from the User tab under Space settings and picks a role. Source: https://www.contentful.com/help/managing-space-roles-and-permissions/ (read 2026-11-28)
  - "you may invite somebody to your space only if they already belong to the organization." Source: https://www.contentful.com/help/getting-started/spaces-and-organizations/ (read 2026-11-28)
- **Add a content type: CONFIRMED.** **Content model** tab → **+ Add content type** → Name → **Create** → **+ Add field** → **Save**. Source: https://www.contentful.com/help/content-types/create-a-content-type/ (read 2026-11-28)
- **CLI import: CONFIRMED.**
  - Command: `contentful space import --space-id <id> [--environment-id <env>] --content-file <file.json> [--content-model-only]`, or `--config <json>`.
  - The file is the JSON produced by `contentful space export`. Top-level keys are contentTypes, editorInterfaces, entries, assets, locales, webhooks and roles. Source: https://www.contentful.com/developers/docs/tutorials/cli/import-and-export/ (read 2026-11-28)
  - Auth: `contentful login` (browser), or `contentful login --management-token <CMA token>`, which stores the token in `~/.contentfulrc.json`. Alternatively pass `--management-token` on the command. Source: https://www.contentful.com/developers/docs/tutorials/cli/authentication/ (read 2026-11-28)

**M3. Figma**
- **Invite to a team: CHANGED (depends on plan).**
  - Starter and Professional (single team per plan since the change starting 2026-08-03): file browser → **All folders** → **Share** → **Invite by email** → enter email and pick a seat type → **Invite**. Joining the plan does not grant access to files. Sources: https://help.figma.com/hc/en-us/articles/42200195268119-Invite-users-to-your-Starter-or-Professional-plan and https://help.figma.com/hc/en-us/articles/41753150926103-Updates-to-Figma-s-file-management (read 2026-11-28)
  - Organization and Enterprise: **All teams** → pick the team → **Share** → enter email and set "can edit" or "can view" → **Invite**. Source: https://help.figma.com/hc/en-us/articles/360039481034-Invite-team-members (read 2026-11-28)
- **Share a file: CONFIRMED.** Open the file → **Share** (top right) → enter emails → set each person's permission (view or edit) → **Send invite**. Editing also needs a seat that covers that product. Source: https://help.figma.com/hc/en-us/articles/360040531773-Share-files-and-prototypes (read 2026-11-28)

**M4. Claude Code: CONFIRMED**
- Install:
  - macOS, Linux or WSL: `curl -fsSL https://claude.ai/install.sh | bash`
  - Windows PowerShell: `irm https://claude.ai/install.ps1 | iex`
  - Windows CMD: `curl -fsSL https://claude.ai/install.cmd -o install.cmd && install.cmd && del install.cmd`
  - Or Homebrew `brew install --cask claude-code`, or WinGet `winget install Anthropic.ClaudeCode`.
- Check the install with `claude --version`.
- Then `cd <project>` and run `claude`. It "prompts you to log in on first use", and `/login` switches accounts later. Accounts can be Pro, Max, Ultra, Team or Enterprise, or a Console account. Git for Windows is recommended on native Windows.
- Source: https://code.claude.com/docs/en/quickstart (read 2026-11-28)

---

# Appendix D: refutation attempts (verbatim)


Method: public docs, changelogs, community threads only. No GitHub/Contentful API calls, no sign-in. All evidence read 2026-11-28. Quotes are short excerpts as returned by the fetch tool. Where a quote is paraphrased that is stated.

---

## Claim (a): third-party public GitHub App, "Only select repositories" with zero repos, creates a private org repo and immediately uses it

### Evidence FOR the claim (what docs promise)

- A1. Changelog defines `repository_creation:write` as "Allows the caller to create a repository in the account where it's granted" and "When the repository is created, the app or user that created it will be given access to it." Lists "Repository creation" as one of "three sensitive permission sets that require organization owner approval" (with "All organization-level permissions" and "Repository administration").
  https://github.blog/changelog/2026-10-13-github-app-improvements-for-least-privilege-and-management (read 2026-11-28)
- A2. Install docs: "If the app creates any repositories, the app will automatically be granted access to those repositories as well."
  https://docs.github.com/en/apps/using-github-apps/installing-a-github-app-from-a-third-party (read 2026-11-28)
- A3. Modify-installation docs: "If the GitHub App creates any repositories later, the app will automatically be granted access to those repositories as well."
  https://docs.github.com/en/apps/using-github-apps/reviewing-and-modifying-installed-github-apps (read 2026-11-28)
- A4. Choosing-permissions docs: "Your app is automatically given access to repositories it creates." Recommends "Repository creation" instead of Administration when only creation is needed.
  https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/choosing-permissions-for-a-github-app (read 2026-11-28)
- A5. Permissions table lists `POST /orgs/{org}/repos` under both "Administration" (write, UAT+IAT) and "Repository creation" (write, UAT+IAT), each with the "Additional permissions" checkmark ("Some endpoints require more than one permission. Other endpoints work with any one permission from a set"). `PUT /repos/{owner}/{repo}/collaborators/{username}` is Administration write, IAT allowed, no additional permissions.
  https://docs.github.com/en/rest/authentication/permissions-required-for-github-apps (read 2026-11-28)

### Evidence AGAINST / catches

- C1. **Zero-repo install is not possible in the UI (as reported).** Feature request: "Choosing "Only select repositories" leaves the "Install" button disabled unless at least 1 repository is selected." Opened 2026-03-29, still "Unanswered", last reply 2026-09-19 ("did you figure a way to bypass this?"). No staff reply. No changelog found that adds a zero-repo option. The only workarounds mentioned are a dummy repo or granting an existing repo, which defeats the "no repositories" premise.
  https://github.com/orgs/community/discussions/191059 (read 2026-11-28)
  Search for a 2026 changelog adding zero-repo install found none; only an enterprise-admin API `repository_selection: none` value "Only use when the app does not request repository permissions" (not applicable here).
  https://docs.github.com/en/enterprise-cloud@latest/rest/enterprise-admin/organization-installations (read 2026-11-28)
- C2. **The auto-access promise was broken in production after launch, and is only partly fixed.** In the official announcement thread:
  - kalintro (Oct 25): org-owned private app, Free plan org, "Only select repositories", perms `repository_creation: write`, `contents: write`, `metadata: read`; `POST /orgs/{org}/repos` returned 201 but the app could not see the repo until an org owner added it manually. "Expected: the app can access the repository it just created without manual action, as the changelog describes."
  - SamyPesse (Nov 2): same; "a bit useless as the app can create a repo but then can't do anything with it."
  - hpsin (GitHub, Nov 3): "We've fixed this and you should see the change in prod now."
  - mikhailrivkin-tech (Nov 9) and BrotaOne (Nov 17): still reproduce on personal-account installations (`POST /user/repos`); "Fresh installation tokens, including one with no permission reduction, cannot access the new repository"; a token scoped to the new repo returned 422 "There is at least one repository that does not exist or is not accessible to the parent installation." No staff reply to these.
  https://github.com/orgs/community/discussions/210226 (read 2026-11-28)
  Net: the org path is claimed fixed by staff on Nov 3; no public confirmation of the fix for a public third-party app, and the behaviour regressed/was missing on at least one path weeks after GA.
- C3. **Whether a token minted BEFORE creation covers the new repo is undocumented.** Token docs only say "the installation access token will have access to all repositories that the installation was granted access to" and "will expire after 1 hour"; nothing about repos added after minting.
  https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app (read 2026-11-28)
  Installation tokens are now stateless JWTs (`ghs_APPID_JWT`, ~520 chars), "Token permissions, repository scoping, the one-hour expiration" unchanged; the JWT "contains details about the token such as the target installation, the application, and basic validation details". Neither post says whether repo access is snapshotted at mint time. Safe assumption: mint a new token after creation.
  https://github.blog/changelog/2026-10-02-stateless-github-app-installation-tokens-rolled-out/ (read 2026-11-28)
  https://github.blog/changelog/2026-04-24-notice-about-upcoming-new-format-for-github-app-installation-tokens/ (read 2026-11-28)
  Any token minted with `repositories`/`repository_ids` is necessarily fixed to that list (same token docs page).
- C4. **Org repo-creation policy applies to GitHub Apps.** "You can choose whether members and GitHub Apps can create repositories in your organization." "Organization owners can always create any type of repository." Owners can allow "both public and private repositories or public repositories only". If the client org disabled member creation or set public-only, private creation by the app fails. Enterprise policy can also override org settings (page silent on precedence).
  https://docs.github.com/en/organizations/managing-organization-settings/restricting-repository-creation-in-your-organization (read 2026-11-28)
- C5. **Adding a collaborator is usually an invitation, not access.** `PUT .../collaborators/{username}`: 201 = "A new invitation was created" (invitee must accept); 204 only for existing collaborators/org members. 50 invitations per repo per 24 h. Enterprise/org admins "may restrict adding outside collaborators". For EMU, no invitation, added automatically "but only within their enterprise"; 422 for EMU/non-EMU mismatch.
  https://docs.github.com/en/rest/collaborators/collaborators (read 2026-11-28)
  Restricting outside-collaborator invites to owners only requires GitHub Enterprise Cloud (so not an issue on Free orgs; docs silent on whether it binds apps).
  https://docs.github.com/en/organizations/managing-organization-settings/setting-permissions-for-adding-outside-collaborators (read 2026-11-28)
- C6. **EMU:** "Only private and internal repositories can be created in organizations owned by an enterprise with managed users"; managed users can only collaborate within the enterprise, so agency staff with personal accounts cannot be added as collaborators.
  https://docs.github.com/en/enterprise-cloud@latest/admin/managing-iam/understanding-iam-for-enterprises/abilities-and-restrictions-of-managed-user-accounts (read 2026-11-28)
- C7. **IP allow list (GHEC orgs):** restricts "GitHub App user-to-server or installation tokens"; passes only if the org enables adding installed apps' declared IP lists. Agency backend egress IPs must be declared on the app.
  https://docs.github.com/en/enterprise-cloud@latest/organizations/keeping-your-organization-secure/managing-security-settings-for-your-organization/managing-allowed-ip-addresses-for-your-organization (read 2026-11-28)
- C8. **auto_init race:** "The REST API will return a 409 Conflict if the Git repository is empty or unavailable." "An unavailable repository typically means GitHub is in the process of creating the repository." Retry with backoff after 201.
  https://docs.github.com/en/rest/guides/using-the-rest-api-to-interact-with-your-git-database (read 2026-11-28)
  Git refs create/update endpoints are also listed under "Workflows" permission; if the initial commit contains `.github/workflows/*`, Workflows: write is needed (inference from table).
  https://docs.github.com/en/rest/authentication/permissions-required-for-fine-grained-personal-access-tokens (read 2026-11-28)
- C9. **Permission updates:** if the app adds a permission later, "the owner of each account where the app was installed will be prompted to approve"; "their installation will continue to use the old permissions" until approved. Not a blocker if installed with the full set.
  https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/choosing-permissions-for-a-github-app (read 2026-11-28)
- Non-issues: OAuth app access restrictions describe OAuth apps only ("members and outside collaborators can't authorize OAuth apps"), GitHub Apps are governed by installation.
  https://docs.github.com/en/organizations/managing-oauth-access-to-your-organizations-data/about-oauth-app-access-restrictions (read 2026-11-28)
  Free orgs get "unlimited private repositories with a limited feature set".
  https://docs.github.com/en/get-started/learning-about-github/githubs-plans (read 2026-11-28)

### Verdict (a): HOLDS WITH CAVEATS (one premise is refuted as worded)

1. "No repositories selected" at install is refuted as a UI flow (C1): the client must select at least one repo (or pick All repositories). Plan for a sacrificial/placeholder repo or ask the owner to remove it afterwards (behaviour of removing the last repo is undocumented).
2. Auto-access to app-created repos is documented, but was broken in prod Oct 13 to Nov 3 and is still reported broken for personal-account installs (C2). Treat as fragile; detect and fall back to asking the owner to add the repo.
3. Mint a NEW installation token after the 201; do not rely on the pre-creation token (C3).
4. Client org must allow members/apps to create private repos (C4); enterprise policy may override.
5. Collaborator add for non-members creates a pending invitation (C5); EMU orgs cannot add non-enterprise users (C6).
6. GHEC IP allow lists need the app's IP list declared and enabled by the org (C7).
7. Retry on 409/404 right after creation (C8); Workflows: write if seeding workflow files.

### Sandbox test that settles (a)
Two throwaway orgs (agency org owning a PUBLIC app; client org on GitHub Free) plus one personal account:
1. Register public app with Administration: write, Repository creation: write, Contents: write, Metadata: read. As client org owner, open install page, choose "Only select repositories" with none selected; record whether Install is enabled. If not, install with one dummy repo, then try removing it and record whether the installation survives.
2. Mint token T1. Call `GET /installation/repositories` (record list). `POST /orgs/{org}/repos` {private:true, auto_init:true} with T1. Record status.
3. Immediately with T1: `GET /repos/{o}/{r}`, `GET /repos/{o}/{r}/git/ref/heads/main` (retry 0.5/1/2/4 s on 404/409), then Git Data commit (blob, tree, commit, PATCH ref), then `PUT /collaborators/{agency-user}` (expect 201 invite) and `PUT /collaborators/{org-member}` (expect 204).
4. Repeat step 3 with fresh token T2 and with a token scoped `repositories:[r]`. Check `GET /installation/repositories` now lists r.
5. Repeat with the client org's "Repository creation" member setting set to public-only and to disabled; record error codes.

---

## Claim (b): agency-owned Contentful app installed by a client org admin on Free/Lite, agency backend creates and publishes content types via app identity

### Evidence FOR

- B1. Cross-org install exists: "By default, an AppDefinition can only be installed into spaces which belong to the same organization"; an AccessGrant "can be created as a sub-resource of an AppDefinition in order to allow other organizations to install it"; deeplink `https://app.contentful.com/deeplink?link=apps&id=APP_DEFINITION_ID` on the sharing tab.
  https://www.contentful.com/developers/docs/extensibility/app-framework/access-grant/ (read 2026-11-28)
- B2. Changelog (2021-10-05): "Apps can now be easily shared across organizations with a click, using a link or an embeddable share button." Shared apps "automatically receive updates".
  https://www.contentful.com/developers/changelog/app-sharing-easy-app-installation-outside-the-contentful-marketplace/ (read 2026-11-28)
  Still live in 2024: "If your app is shared, it cannot be deleted, as deletion would impact other Contentful organizations." (2024-02-23)
  https://www.contentful.com/developers/changelog/updates-to-app-definition-deletion-rules-and-usage/ (read 2026-11-28)
- B3. App identity can manage content types: tokens allow all actions on ContentType, EditorInterface, Entry, Asset, Locale, Tag, Task, Snapshot (master only), and the app's own AppInstallation; "scoped to a specific space environment matching the space environment of an app installation"; JWT RS256, `iss` = AppDefinition sys.id, `exp` max 10 min; token valid 10 minutes.
  https://contentful.com/developers/docs/references/content-management-api/app-access-token (read 2026-11-28)
  App-identity page list also includes ContentType; "They are only valid for short time period (10 minutes)".
  https://www.contentful.com/developers/docs/extensibility/app-framework/app-identity/ (read 2026-11-28)
  Endpoint: `POST /spaces/{space_id}/environments/{environment_id}/app_installations/{app_definition_id}/access_tokens`.
  https://contentful.com/developers/docs/references/content-management-api/app-access-token/issue-a-token-for-an-app-installation-in-a-space-environment.md (read 2026-11-28)
- B4. No UI needed: backend-app guide says to create the app "You only need to enter a name for now"; install via "Install to space" or the space Apps tab.
  https://contentful.com/developers/docs/extensibility/app-framework/app-identities-and-events.md (read 2026-11-28)
- B5. Free plans can hold apps: technical limits list "App definitions (for Free plans)": 10 per organization; "App installations (for Free plans)": 10 per environment (paid: 250 / 50); "App access grants": 1,000 per app definition.
  https://www.contentful.com/developers/docs/technical-limits/ (read 2026-11-28)

### Evidence AGAINST / catches

- D1. **Docs contradict each other on cross-org.** Overview: a custom app "is fully under your control and not accessible by other organizations." vs AccessGrant docs above.
  https://contentful.com/developers/docs/extensibility/app-framework/overview.md (read 2026-11-28)
- D2. **Sharing is all-or-nothing per docs.** API docs only show `{"granteeId": "all", "granteeType": "all"}`; reference text says a grant "allows all organizations to install the AppDefinition it belongs to". No documented per-organization grant. So any Contentful org with the app ID can install it, and the agency backend can mint tokens for any space that does. Backend must allowlist space IDs.
  https://contentful.com/developers/docs/references/content-management-api/app-access-grants/create-one-access-grant.md (read 2026-11-28)
  https://contentful.com/developers/docs/references/content-management-api/app-access-grants.md (read 2026-11-28)
- D3. **Free plan is not for commercial use.** "may only be used to test and learn about Contentful's product" and "may not be used to support commercial use cases" (page version November 9, 2026). Onboarding paying agency clients onto Free risks suspension.
  https://www.contentful.com/help/admin/usage/usage-limit/ (read 2026-11-28)
- D4. **Content-type quotas.** Starter Space (Free, and the one included in Lite): "25 content types, two environments, and 10,000 records"; Lite Space add-on: "50 content types, four environments". A template larger than 25 types fails on Free/Lite starter spaces. Free CMA rate limit 7 req/s; 100K API calls/month with no overages.
  https://www.contentful.com/pricing/ (read 2026-11-28)
  https://www.contentful.com/developers/docs/technical-limits/ (read 2026-11-28)
- D5. **Plan entitlement for "Custom apps" not verifiable.** The pricing table has rows "Custom apps", "App Framework", "Marketplace apps" but the per-plan marks are images without alt text; I could not confirm Free/Lite tick marks. Technical limits (B5) imply Free can hold app definitions/installations.
  https://www.contentful.com/pricing/ (read 2026-11-28)
- D6. **Undocumented gaps:** no doc states that app identity tokens work for installations in a foreign org, whether Free/Lite orgs may install shared apps, who may create AccessGrants, or whether a deeplink install works for an app with zero locations. No community/issue reports found either way.
- D7. Installation is per space environment; token is scoped to that environment only ("App identities only have access to entities within the space environment the app is installed in"). Content types for a second environment need a second installation.
  https://contentful.com/developers/docs/extensibility/app-framework/app-identities-and-events.md (read 2026-11-28)
- D8. Org token access control (users must "explicitly authorize each token") is described for personal access tokens only; app tokens not mentioned, so likely not a blocker.
  https://www.contentful.com/help/faq/personal-access-tokens/ (read 2026-11-28)

### Verdict (b): HOLDS WITH CAVEATS (core cross-org mechanism partly UNVERIFIABLE FROM DOCS)

1. Sharing makes the app installable by ALL orgs (D2); restrict on the backend by space allowlist.
2. Free plan forbids commercial use (D3); Lite or higher is the honest target.
3. 25 content-type cap on Starter spaces, 2 environments, 7 CMA req/s on Free (D4).
4. Plan entitlement for custom/shared apps on Free/Lite not confirmed from public pages (D5).
5. Cross-org app-token issuance, Free/Lite install of a shared app, and zero-location install are not documented (D6). Only a sandbox can confirm.
6. Tokens last 10 minutes and cover one environment; re-mint per call batch (B3, D7).
7. Shared app definition cannot be deleted while shared (B2).

### Sandbox test that settles (b)
1. Agency org (any plan): create app definition with name only (no locations), generate key pair, create AccessGrant `{"granteeType":"all","granteeId":"all"}` via sharing tab.
2. Client org on Free (new signup) and a second on Lite trial: as space admin open the deeplink, install into `master`. Record whether the install button exists and whether a configuration screen is required.
3. From agency backend: sign RS256 JWT (iss = app def id, exp <= 600 s), `POST /spaces/{client_space}/environments/master/app_installations/{app_def}/access_tokens`. Record status.
4. With the token: `PUT /content_types/{id}` then `PUT /content_types/{id}/published` (X-Contentful-Version), `PUT /editor_interfaces`, create + publish one entry. Record statuses.
5. Create 26 content types on the Free space to observe the quota error. Try token against a non-installed environment (expect 403/404).
6. Install from a third unrelated org to confirm "all orgs" exposure.
