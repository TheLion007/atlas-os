-- Atlas OS — work sessions timed on a paired phone (timer or stopwatch), received over the phone
-- sync. The window reads them and adds them to its own list of sessions; `id` is the phone's, so
-- sending a session twice changes nothing. See docs/PHONE-PAIRING.md, "Sessions from the phone".
-- Idempotent.

create table if not exists public.phone_sessions (
  owner_id uuid not null default auth.uid(),
  id text not null check (id ~ '^[0-9]{10,16}(\.[0-9]{1,6})?$'),
  day text not null check (day ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  from_time text not null check (from_time ~ '^[0-9]{2}:[0-9]{2}$'),
  to_time text not null check (to_time ~ '^[0-9]{2}:[0-9]{2}$'),
  minutes integer not null check (minutes between 1 and 1440),
  project_id text check (project_id is null or char_length(project_id) <= 64),
  task text check (task is null or char_length(task) <= 300),
  received_at timestamptz not null default now(),
  primary key (owner_id, id)
);

alter table public.phone_sessions enable row level security;
drop policy if exists phone_sessions_owner_all on public.phone_sessions;
create policy phone_sessions_owner_all on public.phone_sessions
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
revoke all on public.phone_sessions from anon;
grant select, insert, update, delete on public.phone_sessions to authenticated;
