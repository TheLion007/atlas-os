import { chacha20poly1305 } from "@noble/ciphers/chacha.js";
import { z } from "zod";
import { asOwner, type Db } from "../db/types";
import { ApiError } from "../errors";
import { ackProof, upKey } from "./sessions";
import { verify, type SignedRequest } from "./serve";

/**
 * "Done" coming back from a paired phone (docs/PHONE-PAIRING.md, "Done from the phone"). Signed
 * (what = "done") and sealed like "Not finished", with its own format name in the additional data.
 * The entry is written to the journal first, then the task is closed if it is still open; sending
 * it again changes nothing, and a task closed meanwhile on the PC is left as it is.
 */

export const DONE_FORMAT = "atlas-phone-done/1";

const envelope = z.object({
  format: z.literal(DONE_FORMAT),
  nonce: z.string().length(16),
  ciphertext: z.string().min(22).max(20_000),
});

const entry = z.object({
  id: z.string().regex(/^\d{10,16}(\.\d{1,6})?$/),
  taskId: z.uuid(),
  title: z.string().max(300),
  madeAt: z.number().int().positive().max(8.64e15),
  day: z.iso.date(),
  time: z.string().regex(/^\d{2}:\d{2}$/),
  lang: z.enum(["fr", "en"]),
});

const payload = z.object({ entries: z.array(entry).length(1) });

const invalid = () => new ApiError(400, "validation", "Invalid entry.");

type Entry = z.infer<typeof entry>;

async function apply(tx: Db, e: Entry): Promise<void> {
  const [known] = await tx.query("select 1 from public.phone_done where id = $1", [e.id]);
  if (known) return;
  const [task] = await tx.query<{ status: string; deleted: boolean }>(
    `select status, deleted_at is not null as deleted from public.objects
     where id = $1 and type = 'task' for update`,
    [e.taskId],
  );
  let outcome: "applied" | "already" | "missing" = "missing";
  if (task && !task.deleted) {
    if (task.status === "draft" || task.status === "active") {
      await tx.query("update public.objects set status = 'done' where id = $1", [e.taskId]);
      outcome = "applied";
    } else outcome = "already";
  }
  await tx.query(
    `insert into public.phone_done (id, task_id, task_title, made_at, outcome)
     values ($1, $2, $3, $4, $5) on conflict do nothing`,
    [e.id, e.taskId, e.title, new Date(e.madeAt).toISOString(), outcome],
  );
}

export async function receiveDone(
  db: Db,
  owner: string,
  req: SignedRequest,
  body: unknown,
  now = new Date(),
): Promise<{ ids: string[]; proof: string }> {
  const key = await verify(db, owner, req, "done", now);
  const sealed = envelope.safeParse(body);
  if (!sealed.success) throw invalid();
  let opened: unknown;
  try {
    const aad = Buffer.from(`${DONE_FORMAT}|${req.device}|${req.time}|${req.nonce}`, "utf8");
    const cipher = chacha20poly1305(upKey(key), Buffer.from(sealed.data.nonce, "base64url"), aad);
    const plain = cipher.decrypt(Buffer.from(sealed.data.ciphertext, "base64url"));
    opened = JSON.parse(Buffer.from(plain).toString("utf8"));
  } catch {
    throw invalid();
  }
  const parsed = payload.safeParse(opened);
  if (!parsed.success) throw invalid();
  const [e] = parsed.data.entries as [Entry];
  await asOwner(db, owner, (tx) => apply(tx, e));
  return { ids: [e.id], proof: ackProof(key, req.nonce, [e.id]) };
}
