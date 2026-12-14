-- Atlas OS — "Not finished" sent by a paired phone. See docs/PHONE-PAIRING.md, "Not finished from
-- the phone".
--
-- `phone_unfinished` is a journal: every entry is kept as the phone wrote it, whatever happened to
-- it on the PC, so that neither the note nor the time can be lost. `id` is the phone's, so sending
-- an entry twice changes nothing. `task_id` has no foreign key: the line outlives a purged task.
--
-- A note written on both sides is kept from both, so the note of a task may now be longer.
-- Idempotent.

create table if not exists public.phone_unfinished (
  owner_id uuid not null default auth.uid(),
  id text not null check (id ~ '^[0-9]{10,16}(\.[0-9]{1,6})?$'),
  task_id uuid not null,
  task_title text not null default '' check (char_length(task_title) <= 300),
  note text not null default '' check (char_length(note) <= 6000),
  minutes integer not null check (minutes between 1 and 59940),
  made_at timestamptz not null,
  outcome text not null check (outcome in ('applied', 'merged', 'closed', 'missing')),
  received_at timestamptz not null default now(),
  primary key (owner_id, id)
);

alter table public.phone_unfinished enable row level security;
drop policy if exists phone_unfinished_owner_all on public.phone_unfinished;
create policy phone_unfinished_owner_all on public.phone_unfinished
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
revoke all on public.phone_unfinished from anon;
grant select, insert, update, delete on public.phone_unfinished to authenticated;

alter table public.task_details drop constraint if exists task_details_resume_note_check;
alter table public.task_details
  add constraint task_details_resume_note_check check (char_length(resume_note) <= 6000);
