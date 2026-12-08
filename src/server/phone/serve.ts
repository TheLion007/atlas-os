import { createHmac, hkdfSync } from "node:crypto";
import type { PhoneBundle } from "@/domain/phone-bundle";
import { asOwner, type Db } from "../db/types";
import { ApiError } from "../errors";
import type { PlanRequest } from "../planning";
import { loadPhoneBundle } from "./bundle";
import { sameProof, sealBundle, type Envelope } from "./envelope";

/**
 * Serving a paired phone (step P3). Every request is signed by the phone with its key
 * (docs/PHONE-PAIRING.md, "Asking for the bundle"):
 *
 *   sig = base64url(HMAC-SHA256(authKey, "atlas-get/1|" + device + "|" + time + "|" + nonce))
 *
 * `time` is the phone's clock in milliseconds and must be within 5 minutes of the PC's; a nonce is
 * accepted once. A removed phone has no row any more: it gets nothing.
 */

export const MAX_SKEW_MS = 5 * 60 * 1000;

export interface SignedRequest {
  device: string;
  time: string;
  nonce: string;
  sig: string;
  /** The revision the phone already has, if any. */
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

export function requestSignature(key: Buffer, device: string, time: string, nonce: string): string {
  const auth = Buffer.from(hkdfSync("sha256", key, Buffer.alloc(0), "atlas-phone/1 auth", 32));
  return createHmac("sha256", auth)
    .update(`atlas-get/1|${device}|${time}|${nonce}`, "utf8")
    .digest("base64url");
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
  const time = Number(req.time);
  if (!Number.isFinite(time) || !NONCE.test(req.nonce) || !req.sig)
    throw new ApiError(400, "validation", "Missing or malformed signature headers.");
  const row = (
    await asOwner(db, owner, (tx) =>
      tx.query<{ key: string }>(
        "select key from public.phone_devices where id = $1 and status = 'paired'",
        [req.device],
      ),
    )
  )[0];
  if (!row) throw new ApiError(404, "unknown_phone", "This phone is not paired (any more).");
  const key = Buffer.from(row.key, "base64url");
  if (!sameProof(requestSignature(key, req.device, req.time, req.nonce), req.sig))
    throw new ApiError(401, "bad_signature", "The request is not signed by this phone.");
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
  const bundle: PhoneBundle = await loadPhoneBundle(db, owner, plan, {
    now,
    colorOf: opts.colorOf,
  });
  const envelope = sealBundle(bundle, { device: req.device, key });
  if (req.rev && req.rev === envelope.rev) return { status: 304, rev: envelope.rev };
  return { status: 200, envelope };
}
