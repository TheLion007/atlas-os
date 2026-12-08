-- Atlas OS — smart planning and locked projects. See docs/PLANNING.md.
--
-- `plan_rank`: the owner's explicit order of projects for the planner (1 = main project,
-- 2 = secondary, ...). Null means "not ranked": such projects come after the ranked ones, ordered
-- by their `priority`.
--
-- `locked`: a padlock. A locked project (or sub-project), everything inside it and everything
-- linked to it never leaves the computer: not in the ICS export, not in an external calendar,
-- not in a phone sync. The rule itself lives in src/domain/privacy.ts and is applied on the
-- server, before anything is written out.
--
-- `calendar_connections`: the optional, off-by-default links to an external calendar (Google,
-- Microsoft). One row per provider; the refresh token stays in this local database only.
--
-- Idempotent: applied to existing local databases when they open, and to fresh ones with every
-- other migration.

alter table public.project_details
  add column if not exists plan_rank smallint check (plan_rank is null or plan_rank between 1 and 999);

alter table public.project_details
  add column if not exists locked boolean not null default false;

create table if not exists public.calendar_connections (
  provider text not null check (provider in ('google', 'microsoft')),
  owner_id uuid not null default auth.uid(),
  -- The OAuth app the owner registered themself (see docs/PLANNING.md): never a shared one.
  client_id text not null check (char_length(client_id) between 1 and 300),
  client_secret text check (client_secret is null or char_length(client_secret) <= 300),
  refresh_token text,
  -- The dedicated "Atlas OS" calendar created on the provider's side; only it is ever written.
  calendar_id text,
  -- The PKCE verifier and state of a sign-in in progress (cleared once it completes).
  pending_state text,
  pending_verifier text,
  redirect_uri text,
  consented_at timestamptz,
  last_sync_at timestamptz,
  primary key (owner_id, provider)
);

alter table public.calendar_connections enable row level security;
drop policy if exists calendar_connections_owner_all on public.calendar_connections;
create policy calendar_connections_owner_all on public.calendar_connections
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
revoke all on public.calendar_connections from anon;
grant select, insert, update, delete on public.calendar_connections to authenticated;
