-- Atlas OS — phones paired to this PC (phone sync, step P2). See docs/PHONE-PAIRING.md.
--
-- `phone_hub`: this installation's identity as the phones see it (a random id, never the owner id).
-- `phone_devices`: one row per phone. A row starts `pending` when a QR code is shown (it carries the
-- key the QR gives away and expires after 5 minutes), and becomes `paired` once the phone proves it
-- scanned it. Revoking a phone deletes its row, and its key with it.
--
-- Keys stay in this local database only. Idempotent: applied to existing local databases when they
-- open, and to fresh ones with every other migration.

create table if not exists public.phone_hub (
  owner_id uuid primary key default auth.uid(),
  pc_id uuid not null default gen_random_uuid()
);

create table if not exists public.phone_devices (
  id text not null check (id ~ '^[A-Za-z0-9_-]{16,64}$'),
  owner_id uuid not null default auth.uid(),
  status text not null check (status in ('pending', 'paired')),
  name text check (name is null or char_length(name) between 1 and 60),
  -- 32 random bytes, base64url.
  key text not null check (char_length(key) = 43),
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  paired_at timestamptz,
  last_seen_at timestamptz,
  primary key (owner_id, id),
  check ((status = 'pending') = (expires_at is not null)),
  check ((status = 'paired') = (paired_at is not null))
);

alter table public.phone_hub enable row level security;
alter table public.phone_devices enable row level security;
drop policy if exists phone_hub_owner_all on public.phone_hub;
create policy phone_hub_owner_all on public.phone_hub
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
drop policy if exists phone_devices_owner_all on public.phone_devices;
create policy phone_devices_owner_all on public.phone_devices
  for all to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
revoke all on public.phone_hub from anon;
revoke all on public.phone_devices from anon;
grant select, insert, update, delete on public.phone_hub to authenticated;
grant select, insert, update, delete on public.phone_devices to authenticated;
