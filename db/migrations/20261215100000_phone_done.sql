-- Atlas OS — "Done" coming back from a paired phone (docs/PHONE-PAIRING.md, "Done from the phone").
--
-- `phone_done` is a journal like `phone_unfinished`: every entry is kept as the phone wrote it,
-- whatever happened to it on the PC. `id` is the phone's, so sending an entry twice changes
-- nothing. `task_id` has no foreign key: the line outlives a purged task.
-- Idempotent.

create table if not exists public.phone_done (
  owner_id uuid not null default auth.uid(),
  id text not null check (id ~ '^[0-9]{10,16}(\.[0-9]{1,6})?$'),
  task_id uuid not null,
  task_title text not null default '' check (char_length(task_title) <= 300),
  made_at timestamptz not null,
  outcome text not null check (outcome in ('applied', 'already', 'missing')),
  received_at timestamptz not null default now(),
  primary key (owner_id, id)
);

alter table public.phone_done enable row level security;
drop policy if exists phone_done_owner_all on public.phone_done;
create policy phone_done_owner_all on public.phone_done
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
revoke all on public.phone_done from anon;
grant select, insert, update, delete on public.phone_done to authenticated;
