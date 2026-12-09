import { createHash, randomBytes, randomInt } from "node:crypto";
import { hostname, networkInterfaces } from "node:os";
import {
  buildPairingUri,
  cleanDeviceName,
  isLanAddress,
  PAIRING_TTL_MS,
  PHONE_PORT,
} from "@/domain/phone-pairing";
import {
  formatPhoneCode,
  makePhoneCode,
  normalizePhoneCode,
  PHONE_CODE_MAX_ATTEMPTS,
} from "@/domain/phone-code";
import { asOwner, type Db } from "../db/types";
import {
  CI,
  confirmation,
  deviceKeyFrom,
  generator,
  publicShare,
  same,
  sessionKey,
  sharedPoint,
} from "./cpace";
import { ApiError } from "../errors";
import { newDeviceKey, pairingProof, sameProof } from "./envelope";

/**
 * Pairing phones (step P2): show a QR code, let the phone that scans it prove it, list and revoke
 * paired phones. The QR code holds a fresh key; it can be scanned for 5 minutes and by one phone
 * only. Showing a new code cancels the previous one.
 */

export interface PairedPhone {
  id: string;
  name: string;
  pairedAt: string;
  lastSeenAt: string | null;
}

export interface PhoneStatus {
  pc: { id: string; name: string };
  phones: PairedPhone[];
  /** Where a phone can reach this PC (to type by hand if the QR addresses stop working). */
  addresses: string[];
  port: number;
  /** The QR code on screen, while it can still be scanned. */
  offer: { device: string; uri: string; expiresAt: string; code: string } | null;
  /**
   * A code that ran out of time less than 10 minutes ago. The phone server still answers a phone
   * that tries it, with the precise reason ("expired") instead of a bare "not found".
   */
  expired: boolean;
}

interface DeviceRow {
  id: string;
  status: "pending" | "paired";
  name: string | null;
  key: string;
  code: string | null;
  code_secret: string | null;
  attempts: number;
  expires_at: unknown;
  paired_at: unknown;
  last_seen_at: unknown;
  [k: string]: unknown;
}

/** How long after its 5 minutes a code still gets the precise answer "expired". */
const EXPIRED_GRACE_MS = 10 * 60 * 1000;

const iso = (v: unknown) => (v instanceof Date ? v : new Date(String(v))).toISOString();

/** This PC's addresses on the local network, for the phone to try. Overridable in tests. */
export function lanAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((i) => i && i.family === "IPv4" && !i.internal && isLanAddress(i.address))
    .map((i) => i!.address)
    .slice(0, 4);
}

async function pcOf(tx: Db): Promise<{ id: string; name: string }> {
  await tx.query("insert into public.phone_hub default values on conflict do nothing");
  const [row] = await tx.query<{ pc_id: string }>("select pc_id from public.phone_hub");
  return { id: row!.pc_id, name: (process.env.ATLAS_DEVICE_NAME || hostname()).slice(0, 60) };
}

function offerOf(pc: { id: string; name: string }, row: DeviceRow, hosts: string[]) {
  const expiresAt = iso(row.expires_at);
  return {
    device: row.id,
    expiresAt,
    code: formatPhoneCode(row.code ?? ""),
    uri: buildPairingUri({
      pcId: pc.id,
      pcName: pc.name,
      hosts,
      port: PHONE_PORT,
      device: row.id,
      key: row.key,
      exp: Math.floor(Date.parse(expiresAt) / 1000),
    }),
  };
}

export async function phoneStatus(
  db: Db,
  owner: string,
  opts: { now?: Date; hosts?: string[] } = {},
): Promise<PhoneStatus> {
  const now = opts.now ?? new Date();
  return asOwner(db, owner, async (tx) => {
    const pc = await pcOf(tx);
    // A code that expired a while ago is forgotten for good.
    await tx.query(
      "delete from public.phone_devices where status = 'pending' and expires_at < $1",
      [new Date(now.getTime() - EXPIRED_GRACE_MS).toISOString()],
    );
    const rows = await tx.query<DeviceRow>(
      "select * from public.phone_devices order by created_at, id",
    );
    const phones = rows
      .filter((r) => r.status === "paired")
      .map((r) => ({
        id: r.id,
        name: r.name ?? "?",
        pairedAt: iso(r.paired_at),
        lastSeenAt: r.last_seen_at ? iso(r.last_seen_at) : null,
      }));
    const pending = rows.find(
      (r) => r.status === "pending" && Date.parse(iso(r.expires_at)) > now.getTime(),
    );
    const hosts = opts.hosts ?? lanAddresses();
    return {
      pc,
      phones,
      addresses: hosts,
      port: PHONE_PORT,
      offer: pending ? offerOf(pc, pending, hosts) : null,
      expired: !pending && rows.some((r) => r.status === "pending"),
    };
  });
}

/**
 * Shows a new QR code and its backup code: a new phone id, key and code, valid 5 minutes. Any
 * previous code stops working. There is only ever one active.
 */
export async function createOffer(
  db: Db,
  owner: string,
  opts: { now?: Date; hosts?: string[] } = {},
): Promise<NonNullable<PhoneStatus["offer"]>> {
  const now = opts.now ?? new Date();
  return asOwner(db, owner, async (tx) => {
    const pc = await pcOf(tx);
    await tx.query("delete from public.phone_devices where status = 'pending'");
    const [row] = await tx.query<DeviceRow>(
      `insert into public.phone_devices (id, status, key, code, code_secret, expires_at, created_at)
       values ($1, 'pending', $2, $3, $4, $5, $6) returning *`,
      [
        randomBytes(18).toString("base64url"),
        newDeviceKey().toString("base64url"),
        makePhoneCode((n) => randomInt(n)),
        randomBytes(32).toString("base64url"),
        new Date(now.getTime() + PAIRING_TTL_MS).toISOString(),
        now.toISOString(),
      ],
    );
    return offerOf(pc, row!, opts.hosts ?? lanAddresses());
  });
}

export async function cancelOffer(db: Db, owner: string): Promise<void> {
  await asOwner(db, owner, (tx) =>
    tx.query("delete from public.phone_devices where status = 'pending'"),
  );
}

/**
 * The phone that scanned the code proves it holds the key. Single use: once paired, the code is
 * spent; an expired code is refused. Returns this PC's identity for the phone to keep.
 */
export async function completePairing(
  db: Db,
  owner: string,
  input: { device: string; name: unknown; nonce: string; proof: string },
  now = new Date(),
): Promise<{ pc: { id: string; name: string }; phone: PairedPhone }> {
  const name = cleanDeviceName(input.name);
  if (!name) throw new ApiError(400, "validation", "The phone needs a name.");
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(input.nonce))
    throw new ApiError(400, "validation", "Bad nonce.");
  return asOwner(db, owner, async (tx) => {
    const [row] = await tx.query<DeviceRow>(
      "select * from public.phone_devices where id = $1 and status = 'pending'",
      [input.device],
    );
    if (!row) throw new ApiError(404, "unknown_code", "This QR code is not valid any more.");
    if (Date.parse(iso(row.expires_at)) <= now.getTime())
      throw new ApiError(410, "expired_code", "This QR code has expired.");
    const expected = pairingProof(Buffer.from(row.key, "base64url"), row.id, input.nonce);
    if (!sameProof(expected, input.proof))
      throw new ApiError(403, "bad_proof", "The phone did not prove it scanned the code.");
    const [paired] = await tx.query<DeviceRow>(
      `update public.phone_devices
         set status = 'paired', name = $2, paired_at = $3, expires_at = null, last_seen_at = $3
       where id = $1 returning *`,
      [row.id, name, now.toISOString()],
    );
    return {
      pc: await pcOf(tx),
      phone: {
        id: paired!.id,
        name,
        pairedAt: iso(paired!.paired_at),
        lastSeenAt: iso(paired!.last_seen_at),
      },
    };
  });
}

/** Forgets a phone and its key: it can no longer receive anything. */
export async function revokePhone(db: Db, owner: string, id: string): Promise<boolean> {
  const rows = await asOwner(db, owner, (tx) =>
    tx.query("delete from public.phone_devices where id = $1 and status = 'paired' returning id", [
      id,
    ]),
  );
  return rows.length > 0;
}

/* ---------------------------------------------------------------------------------------------
 * Pairing by hand with the backup code (CPace, see docs/PHONE-PAIRING.md "Backup code").
 *
 * Two requests, no state kept in memory: the PC's secret for the exchange is derived from a
 * random secret stored with the pending code, so a restart loses nothing.
 * ------------------------------------------------------------------------------------------- */

const SID_BYTES = 16;
const decode = (s: unknown, bytes: number, what: string): Uint8Array => {
  const b =
    typeof s === "string" && /^[A-Za-z0-9_-]+$/.test(s) ? Buffer.from(s, "base64url") : null;
  if (!b || b.length !== bytes) throw new ApiError(400, "validation", `Bad ${what}.`);
  return new Uint8Array(b);
};

/**
 * The one pending code, with whether it ran out of time. An expired code is NOT reported here: the
 * answer "expired" is a fact about this PC's recent code, so it is only given to a request that
 * proves it knows that code (see codeFinish). Any other request is treated as if there were none.
 */
async function activeCode(tx: Db, now: Date): Promise<{ row: DeviceRow; expired: boolean }> {
  const [row] = await tx.query<DeviceRow>(
    "select * from public.phone_devices where status = 'pending' and code is not null",
  );
  if (!row) throw new ApiError(404, "unknown_code", "There is no backup code on screen.");
  return { row, expired: Date.parse(iso(row.expires_at)) <= now.getTime() };
}

/** The PC's secret scalar for this exchange: fixed by the stored secret, the session and the phone's message. */
function responderSecret(row: DeviceRow, sid: Uint8Array, ya: Uint8Array): Uint8Array {
  return new Uint8Array(
    createHash("sha512")
      .update(`atlas-phone/1 cpace responder|${row.code_secret}|`)
      .update(sid)
      .update(ya)
      .digest(),
  );
}

const prsOf = (row: DeviceRow) =>
  new TextEncoder().encode(normalizePhoneCode(row.code ?? "") ?? "");

/** Round 1: the phone sends its CPace message (and a session id), the PC answers with its own. */
export async function codeStart(
  db: Db,
  owner: string,
  input: { sid: unknown; ya: unknown },
  now = new Date(),
): Promise<{ yb: string }> {
  const sid = decode(input.sid, SID_BYTES, "session");
  const ya = decode(input.ya, 32, "message");
  return asOwner(db, owner, async (tx) => {
    // Same answer for a live and an expired code: nothing is revealed before the proof.
    const { row } = await activeCode(tx, now);
    const yb = publicShare(generator(prsOf(row), CI, sid), responderSecret(row, sid, ya));
    return { yb: Buffer.from(yb).toString("base64url") };
  });
}

type CodeOutcome =
  | {
      ok: true;
      result: {
        pc: { id: string; name: string };
        device: string;
        confirm: string;
        phone: PairedPhone;
      };
    }
  | { ok: false; burned: boolean };

/**
 * Round 2: the phone proves it derived the same key, which it can only do with the right code.
 * Every wrong proof counts; the 5th burns the code (the row is deleted, so the QR code stops too).
 * Success pairs the phone with the key both sides derived: it never crossed the network.
 */
export async function codeFinish(
  db: Db,
  owner: string,
  input: { sid: unknown; ya: unknown; confirm: unknown; name: unknown },
  now = new Date(),
): Promise<NonNullable<Extract<CodeOutcome, { ok: true }>["result"]>> {
  const name = cleanDeviceName(input.name);
  if (!name) throw new ApiError(400, "validation", "The phone needs a name.");
  const sid = decode(input.sid, SID_BYTES, "session");
  const ya = decode(input.ya, 32, "message");
  const theirs = decode(input.confirm, 32, "confirmation");

  const outcome = await asOwner<CodeOutcome>(db, owner, async (tx) => {
    const { row, expired } = await activeCode(tx, now);
    const secret = responderSecret(row, sid, ya);
    const yb = publicShare(generator(prsOf(row), CI, sid), secret);
    let isk: Uint8Array | null = null;
    try {
      isk = sessionKey(sharedPoint(secret, ya), sid, ya, new Uint8Array(), yb, new Uint8Array());
    } catch {
      isk = null; // not a valid message: counts as a wrong try like any other
    }
    const proven = isk !== null && same(confirmation(isk, "phone", sid), theirs);
    if (expired) {
      // Only someone who knows this code is told it expired; everyone else gets the plain "none".
      throw new ApiError(
        proven ? 410 : 404,
        proven ? "expired_code" : "unknown_code",
        proven ? "This code has expired." : "There is no backup code on screen.",
      );
    }
    if (!isk || !proven) {
      const [u] = await tx.query<{ attempts: number }>(
        "update public.phone_devices set attempts = attempts + 1 where id = $1 and status = 'pending' returning attempts",
        [row.id],
      );
      const burned = (u?.attempts ?? PHONE_CODE_MAX_ATTEMPTS) >= PHONE_CODE_MAX_ATTEMPTS;
      if (burned) await tx.query("delete from public.phone_devices where id = $1", [row.id]);
      return { ok: false, burned };
    }
    const [paired] = await tx.query<DeviceRow>(
      `update public.phone_devices
         set status = 'paired', name = $2, key = $3, code = null, code_secret = null, attempts = 0,
             paired_at = $4, expires_at = null, last_seen_at = $4
       where id = $1 returning *`,
      [row.id, name, Buffer.from(deviceKeyFrom(isk)).toString("base64url"), now.toISOString()],
    );
    return {
      ok: true,
      result: {
        pc: await pcOf(tx),
        device: row.id,
        confirm: Buffer.from(confirmation(isk, "pc", sid)).toString("base64url"),
        phone: {
          id: paired!.id,
          name,
          pairedAt: iso(paired!.paired_at),
          lastSeenAt: iso(paired!.last_seen_at),
        },
      },
    };
  });
  if (outcome.ok) return outcome.result;
  if (outcome.burned)
    throw new ApiError(429, "too_many", "Too many wrong tries: this code is blocked.");
  throw new ApiError(403, "bad_proof", "The code does not match.");
}
