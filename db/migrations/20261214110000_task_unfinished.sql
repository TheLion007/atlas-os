-- Atlas OS — "Not finished": what to remember to pick a task up again. See docs/PLANNING.md.
--
-- `resume_note`: where the owner got to and the next step. `remaining_effort`: the hours of work
-- left (the planner uses it instead of `effort`; `effort` keeps the first estimate).
-- `resume_after`: the day the task was left unfinished; the planner places it again on a later
-- working day. The plan itself is still computed, never stored.
--
-- Idempotent: applied to existing local databases when they open, and to fresh ones with every
-- other migration. Existing tasks get no note and no date; nothing else changes.

alter table public.task_details
  add column if not exists resume_note text not null default ''
    check (char_length(resume_note) <= 2000);

alter table public.task_details
  add column if not exists remaining_effort numeric check (remaining_effort > 0);

alter table public.task_details
  add column if not exists resume_after date;
