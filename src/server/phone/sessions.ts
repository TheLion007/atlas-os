import { chacha20poly1305 } from "@noble/ciphers/chacha.js";
import { createHmac, hkdfSync } from "node:crypto";
import { z } from "zod";
import type { FocusSession } from "@/domain/timer";
import { asOwner, type Db } from "../db/types";
import { ApiError } from "../errors";
import { verify, type SignedRequest } from "./serve";

/**
 * Work sessions coming back from a paired phone (docs/PHONE-PAIRING.md, "Sessions from the phone").
 * The request is signed like the others (what = "sessions") and its body is sealed with a key of
 * its own direction:
 *
 *   upKey = HKDF-SHA256(key, salt = "", info = "atlas-phone/1 up", 32 bytes)
 *   aad   = "atlas-phone-sessions/1|" + device + "|" + time + "|" + request nonce
 *   body  = { format, nonce, ciphertext: ChaCha20-Poly1305(upKey, nonce, aad, JSON({ sessions })) }
 *
 * The answer names the sessions kept, with a proof only this PC can make, so that the phone never
 * takes a stranger's word for it.
 */

export const SESSIONS_FORMAT = "atlas-phone-sessions/1";
export const MAX_BATCH = 40;
const KEEP = 600;

const envelope = z.object({
  format: z.literal(SESSIONS_FORMAT),
  nonce: z.string().length(16),
  ciphertext: z.string().min(22).max(30_000),
});

const session = z.object({
  id: z.string().regex(/^\d{10,16}(\.\d{1,6})?$/),
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  from: z.string().regex(/^\d{2}:\d{2}$/),
  to: z.string().regex(/^\d{2}:\d{2}$/),
  minutes: z.number().int().min(1).max(1440),
  projectId: z.string().max(64).nullable(),
  task: z.string().max(300).nullable(),
});

const payload = z.object({ sessions: z.array(session).min(1).max(MAX_BATCH) });

const invalid = () => new ApiError(400, "validation", "Invalid sessions.");

export const upKey = (key: Buffer): Buffer =>
  Buffer.from(hkdfSync("sha256", key, Buffer.alloc(0), "atlas-phone/1 up", 32));

export const ackProof = (key: Buffer, nonce: string, ids: string[]): string =>
  createHmac("sha256", upKey(key))
    .update(`atlas-ack/1|${nonce}|${ids.join(",")}`, "utf8")
    .digest("base64url");

export async function receiveSessions(
  db: Db,
  owner: string,
  req: SignedRequest,
  body: unknown,
  now = new Date(),
): Promise<{ ids: string[]; proof: string }> {
  const key = await verify(db, owner, req, "sessions", now);
  const sealed = envelope.safeParse(body);
  if (!sealed.success) throw invalid();
  let opened: unknown;
  try {
    const aad = Buffer.from(`${SESSIONS_FORMAT}|${req.device}|${req.time}|${req.nonce}`, "utf8");
    const cipher = chacha20poly1305(upKey(key), Buffer.from(sealed.data.nonce, "base64url"), aad);
    const plain = cipher.decrypt(Buffer.from(sealed.data.ciphertext, "base64url"));
    opened = JSON.parse(Buffer.from(plain).toString("utf8"));
  } catch {
    throw invalid();
  }
  const parsed = payload.safeParse(opened);
  if (!parsed.success) throw invalid();
  const { sessions } = parsed.data;
  await asOwner(db, owner, async (tx) => {
    for (const s of sessions)
      await tx.query(
        `insert into public.phone_sessions (id, day, from_time, to_time, minutes, project_id, task)
         values ($1, $2, $3, $4, $5, $6, $7) on conflict do nothing`,
        [s.id, s.day, s.from, s.to, s.minutes, s.projectId, s.task],
      );
  });
  const ids = sessions.map((s) => s.id);
  return { ids, proof: ackProof(key, req.nonce, ids) };
}

/** What the phones sent, for the window: the newest, oldest first. */
export async function listPhoneSessions(db: Db, owner: string): Promise<FocusSession[]> {
  const rows = await asOwner(db, owner, (tx) =>
    tx.query<{
      id: string;
      day: string;
      from_time: string;
      to_time: string;
      minutes: number;
      project_id: string | null;
      task: string | null;
    }>(
      `select id, day, from_time, to_time, minutes, project_id, task from public.phone_sessions
       order by day desc, to_time desc limit ${KEEP}`,
    ),
  );
  return rows.reverse().map((r) => ({
    id: r.id,
    day: r.day,
    from: r.from_time,
    to: r.to_time,
    minutes: r.minutes,
    projectId: r.project_id,
    task: r.task,
  }));
}
