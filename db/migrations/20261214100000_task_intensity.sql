-- Atlas OS — how demanding a task is. See docs/PLANNING.md.
--
-- `intensity`: light, medium (the default) or heavy. The planner places at most a set number of
-- heavy tasks in a day (one by default), unless a deadline would be missed. A plain text column
-- with a check, not an enum type, so that the migration stays idempotent.
--
-- Idempotent: applied to existing local databases when they open, and to fresh ones with every
-- other migration. Existing tasks become "medium"; nothing else changes.

alter table public.task_details
  add column if not exists intensity text not null default 'medium'
    check (intensity in ('light', 'medium', 'heavy'));
