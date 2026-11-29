-- Client onboarding (ONBOARD-03): onboardings, workflow_items, setup_plans.
-- Apply with `supabase db push`. Do NOT paste into the dashboard SQL Editor — one dashboard
-- schema edit desynchronizes the migration history. Idempotent.
--
-- Same pattern as every other internal-tools table: the full entity JSON lives in `data`
-- (jsonb) and a few columns are extracted for constraints/indexing only, written by toRow()
-- in src/lib/internal-tools/storage/server.ts. RLS is enabled with ZERO policies: only the
-- service-role key (server-side) can read or write. Do not add policies.
--
-- Deletion (RECON-ONBOARDING.md §D.3, decision G.1 pending Tyrone):
-- * onboardings.organization_id deliberately has NO foreign key. The CRM's contract is
--   "deleting an organization never destroys other work" (null references, never cascade),
--   and its delete confirmation cannot see onboardings — a cascade would silently delete
--   the onboarding, its workflow progress and its plan's approval log. `on delete set null`
--   is no option either: the JSON keeps the deleted id and toRow() re-extracts it on every
--   save, so the row could never be saved again. Without an FK, deleting a CRM client
--   leaves its onboarding intact; the onboarding screens flag it as "client deleted" and
--   offer an explicit delete. Restoring the organization (same id) re-links it.
-- * workflow_items and setup_plans DO cascade from onboardings: they have no meaning
--   outside their onboarding, and deleting an onboarding is an explicit, confirmed action.

create table if not exists onboardings (
  id uuid primary key,
  -- The client (a CRM organization id). One onboarding per client. No FK — see above.
  organization_id uuid not null unique,
  status text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  data jsonb not null
);

create table if not exists workflow_items (
  id uuid primary key,
  onboarding_id uuid not null references onboardings(id) on delete cascade,
  -- Stable key of the template (or plan checklist) item the row was generated from. The
  -- unique pair below makes regeneration idempotent at the database level: re-running
  -- generation can never create a second row for the same item.
  template_key text not null,
  status text not null,
  due_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  data jsonb not null,
  constraint workflow_items_onboarding_template_key_key unique (onboarding_id, template_key)
);

create table if not exists setup_plans (
  id uuid primary key,
  -- One plan per onboarding.
  onboarding_id uuid not null unique references onboardings(id) on delete cascade,
  status text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  data jsonb not null
);

create index if not exists idx_workflow_items_due_date on workflow_items(due_date);

alter table onboardings enable row level security;
alter table workflow_items enable row level security;
alter table setup_plans enable row level security;

-- Mandatory: RLS-bypass does not bypass SQL GRANTs, and without this even the service-role
-- key gets "permission denied". The revoke is belt-and-braces on top of RLS-with-no-policies
-- and is what makes an anon-key request fail with 42501.
grant all on table onboardings, workflow_items, setup_plans to service_role;
revoke all on table onboardings, workflow_items, setup_plans from anon, authenticated;
