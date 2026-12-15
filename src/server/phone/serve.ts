import { createHmac, hkdfSync } from "node:crypto";
import type { PhoneBundle } from "@/domain/phone-bundle";
import { asOwner, type Db } from "../db/types";
import { ApiError } from "../errors";
import type { PlanRequest } from "../planning";
import { loadPhoneBundle } from "./bundle";
import { sameProof, sealBundle, type Envelope } from "./envelope";

/**
 * Serving a paired phone (step P3). Every request is signed by the phone with its key
 * (docs/PHONE-PAIRING.md, "Signed requests"):
 *
 *   sig = base64url(HMAC-SHA256(authKey, "atlas-<what>/1|" + device + "|" + time + "|" + nonce))
 *
 * with <what> = "get" for the bundle and "hello" for "are you my PC?". `time` is the phone's clock
 * in milliseconds and must be within 5 minutes of the PC's; a nonce is accepted once.
 *
 * Only paired phones get an answer: an unknown phone, a removed one and a wrong signature all get
 * the same "not found", so nothing tells an outsider that a PC is there. The clock and replay
 * errors can only be reached with a valid signature, by a paired phone.
 */

export const MAX_SKEW_MS = 5 * 60 * 1000;
export type SignedWhat = "get" | "hello" | "sessions" | "unfinished" | "done";

export interface SignedRequest {
  device: string;
  time: string;
  nonce: string;
  sig: string;
  /** The revision the phone already has, if any (bundle only). */
  rev?: string | null;
}

const NONCE = /^[A-Za-z0-9_-]{16,64}$/;

/** Nonces already seen, kept as long as their timestamp could still be accepted. */
const seen = new Map<string, number>();
function firstTime(device: string, nonce: string, now: number): boolean {
  for (const [k, until] of seen) if (until < now) seen.delete(k);
  const key = `${device}|${nonce}`;
  if (seen.has(key)) return false;
  seen.set(key, now + 2 * MAX_SKEW_MS);
  return true;
}

export function requestSignature(
  key: Buffer,
  device: string,
  time: string,
  nonce: string,
  what: SignedWhat = "get",
): string {
  const auth = Buffer.from(hkdfSync("sha256", key, Buffer.alloc(0), "atlas-phone/1 auth", 32));
  return createHmac("sha256", auth)
    .update(`atlas-${what}/1|${device}|${time}|${nonce}`, "utf8")
    .digest("base64url");
}

const notPaired = () => new ApiError(404, "not_found", "Not found.");

/** Checks a signed request; returns the phone's key. Marks the phone as seen. */
export async function verify(
  db: Db,
  owner: string,
  req: SignedRequest,
  what: SignedWhat,
  now: Date,
): Promise<Buffer> {
  const time = Number(req.time);
  if (!Number.isFinite(time) || !NONCE.test(req.nonce) || !req.sig || !req.device)
    throw notPaired();
  const row = (
    await asOwner(db, owner, (tx) =>
      tx.query<{ key: string }>(
        "select key from public.phone_devices where id = $1 and status = 'paired'",
        [req.device],
      ),
    )
  )[0];
  if (!row) throw notPaired();
  const key = Buffer.from(row.key, "base64url");
  if (!sameProof(requestSignature(key, req.device, req.time, req.nonce, what), req.sig))
    throw notPaired();
  if (Math.abs(now.getTime() - time) > MAX_SKEW_MS)
    throw new ApiError(401, "stale_request", "The phone's clock is too far from the PC's.");
  if (!firstTime(req.device, req.nonce, now.getTime()))
    throw new ApiError(401, "replayed", "This request was already used.");
  await asOwner(db, owner, (tx) =>
    tx.query("update public.phone_devices set last_seen_at = $2 where id = $1", [
      req.device,
      now.toISOString(),
    ]),
  );
  return key;
}

/** "Are you my PC?" — answered only to a paired phone (used to find the PC again). */
export async function helloPhone(
  db: Db,
  owner: string,
  req: SignedRequest,
  now = new Date(),
): Promise<{ pcId: string }> {
  await verify(db, owner, req, "hello", now);
  const [hub] = await asOwner(db, owner, (tx) =>
    tx.query<{ pc_id: string }>("select pc_id from public.phone_hub"),
  );
  return { pcId: hub!.pc_id };
}

export type ServeResult = { status: 200; envelope: Envelope } | { status: 304; rev: string };

export async function servePhone(
  db: Db,
  owner: string,
  req: SignedRequest,
  plan: PlanRequest,
  opts: { now?: Date; colorOf: (token: string | null, id: string) => string },
): Promise<ServeResult> {
  const now = opts.now ?? new Date();
  const key = await verify(db, owner, req, "get", now);
  const bundle: PhoneBundle = await loadPhoneBundle(db, owner, plan, {
    now,
    colorOf: opts.colorOf,
  });
  const envelope = sealBundle(bundle, { device: req.device, key });
  if (req.rev && req.rev === envelope.rev) return { status: 304, rev: envelope.rev };
  return { status: 200, envelope };
}

export interface StandbySnapshot {
  pcId: string;
  phones: { device: string; key: string; envelope: Envelope }[];
}

/**
 * Everything the desktop app needs to answer paired phones with the database stopped (step P4):
 * one bundle of the plan as it is now, sealed once for each phone.
 */
export async function standbySnapshot(
  db: Db,
  owner: string,
  plan: PlanRequest,
  opts: { now?: Date; colorOf: (token: string | null, id: string) => string },
): Promise<StandbySnapshot> {
  const rows = await asOwner(db, owner, (tx) =>
    tx.query<{ id: string; key: string }>(
      "select id, key from public.phone_devices where status = 'paired' order by created_at, id",
    ),
  );
  if (rows.length === 0) return { pcId: "", phones: [] };
  const [hub] = await asOwner(db, owner, (tx) =>
    tx.query<{ pc_id: string }>("select pc_id from public.phone_hub"),
  );
  const bundle = await loadPhoneBundle(db, owner, plan, {
    now: opts.now ?? new Date(),
    colorOf: opts.colorOf,
  });
  return {
    pcId: hub!.pc_id,
    phones: rows.map((r) => ({
      device: r.id,
      key: r.key,
      envelope: sealBundle(bundle, { device: r.id, key: Buffer.from(r.key, "base64url") }),
    })),
  };
}
