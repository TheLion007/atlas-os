-- Atlas OS 1.4.0 — the backup code for pairing a phone by hand (see docs/PHONE-PAIRING.md).
--
-- A pending phone row now also carries the 8-character backup code shown next to the QR code,
-- a random server-side secret used in the key exchange (CPace), and the number of wrong tries.
-- After 5 wrong tries the row is deleted: the QR code and the backup code stop together.
--
-- Idempotent: applied to existing local databases when they open, and to fresh ones.

alter table public.phone_devices
  add column if not exists code text
    check (code is null or code ~ '^[2-9A-HJKMNP-Z]{8}$'),
  add column if not exists code_secret text,
  add column if not exists attempts integer not null default 0
    check (attempts between 0 and 5);
