-- Client onboarding, stage 2 (ONBOARD-10): setup connections, provisioning runs and the
-- one-step-at-a-time lock. Apply with `supabase db push`. Do NOT paste into the dashboard
-- SQL Editor — one dashboard schema edit desynchronizes the migration history. Idempotent.
--
-- Same pattern as every other internal-tools table: the full entity JSON lives in `data`
-- (jsonb) and a few columns are extracted for constraints/indexing only, written by toRow()
-- in src/lib/internal-tools/storage/server.ts. RLS is enabled with ZERO policies: only the
-- service-role key (server-side) can read or write. Do not add policies.
--
-- No secrets live here (decision S2.2): connections hold vendor account ids only, runs hold
-- result ids/URLs and sanitized errors, and the lock holds a random token. Vendor tokens are
-- minted per request from the app keys in env and never stored.
--
-- Deletion (S2.7): all three cascade from onboardings — deleting an onboarding is an
-- explicit, confirmed action, and these have no meaning without it. Nothing in the
-- client's own accounts is ever deleted.

create table if not exists tool_connections (
  id uuid primary key,
  onboarding_id uuid not null references onboardings(id) on delete cascade,
  tool_id text not null,
  status text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  data jsonb not null,
  -- One connection per onboarding and tool.
  constraint tool_connections_onboarding_tool_key unique (onboarding_id, tool_id)
);

create table if not exists provisioning_runs (
  id uuid primary key,
  onboarding_id uuid not null references onboardings(id) on delete cascade,
  status text not null,
  -- The plan approval this run belongs to (the plan's approvedAt, ISO text). Unique per
  -- onboarding: "ensure the run for this approval" can never create a second one.
  approved_at text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  data jsonb not null,
  constraint provisioning_runs_onboarding_approval_key unique (onboarding_id, approved_at)
);

-- At most one executing step (or run write) per onboarding (RECON-STAGE2 R1). Acquire =
-- delete an expired row, then a plain INSERT: a held lock makes the insert fail with 23505.
-- Release deletes by holder token. Not an EntityName: no `data` blob, bespoke functions in
-- server.ts only.
create table if not exists onboarding_step_locks (
  onboarding_id uuid primary key references onboardings(id) on delete cascade,
  holder text not null,
  step_id text not null,
  acquired_by text not null,
  acquired_at timestamptz not null,
  expires_at timestamptz not null
);

alter table tool_connections enable row level security;
alter table provisioning_runs enable row level security;
alter table onboarding_step_locks enable row level security;

-- Mandatory: RLS-bypass does not bypass SQL GRANTs, and without this even the service-role
-- key gets "permission denied". The revoke is belt-and-braces on top of RLS-with-no-policies
-- and is what makes an anon-key request fail with 42501.
grant all on table tool_connections, provisioning_runs, onboarding_step_locks to service_role;
revoke all on table tool_connections, provisioning_runs, onboarding_step_locks from anon, authenticated;
