import { randomBytes } from "node:crypto";
import { hostname, networkInterfaces } from "node:os";
import {
  buildPairingUri,
  cleanDeviceName,
  isLanAddress,
  PAIRING_TTL_MS,
  PHONE_PORT,
} from "@/domain/phone-pairing";
import { asOwner, type Db } from "../db/types";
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
  offer: { device: string; uri: string; expiresAt: string } | null;
}

interface DeviceRow {
  id: string;
  status: "pending" | "paired";
  name: string | null;
  key: string;
  expires_at: unknown;
  paired_at: unknown;
  last_seen_at: unknown;
  [k: string]: unknown;
}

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
    };
  });
}

/** Shows a new QR code: a new phone id and key, valid 5 minutes. Any previous code stops working. */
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
      `insert into public.phone_devices (id, status, key, expires_at, created_at)
       values ($1, 'pending', $2, $3, $4) returning *`,
      [
        randomBytes(18).toString("base64url"),
        newDeviceKey().toString("base64url"),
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
