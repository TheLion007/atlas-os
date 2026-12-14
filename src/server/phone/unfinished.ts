import { chacha20poly1305 } from "@noble/ciphers/chacha.js";
import { z } from "zod";
import { mergeUnfinished, type UnfinishedState } from "@/domain/phone-unfinished";
import { asOwner, type Db } from "../db/types";
import { ApiError } from "../errors";
import { ackProof, upKey } from "./sessions";
import { verify, type SignedRequest } from "./serve";

/**
 * "Not finished" coming back from a paired phone (docs/PHONE-PAIRING.md, "Not finished from the
 * phone"). Signed (what = "unfinished") and sealed like the sessions, with its own format name in
 * the additional data, so that one can never be taken for the other. Each entry is written to the
 * journal first, then met with the task; sending it again changes nothing.
 */

export const UNFINISHED_FORMAT = "atlas-phone-unfinished/1";

const envelope = z.object({
  format: z.literal(UNFINISHED_FORMAT),
  nonce: z.string().length(16),
  ciphertext: z.string().min(22).max(30_000),
});

const minutes = z.number().int().min(1).max(59_940);

const entry = z.object({
  id: z.string().regex(/^\d{10,16}(\.\d{1,6})?$/),
  taskId: z.uuid(),
  title: z.string().max(300),
  note: z.string().max(2_000),
  minutes,
  madeAt: z.number().int().positive().max(8.64e15),
  day: z.iso.date(),
  time: z.string().regex(/^\d{2}:\d{2}$/),
  lang: z.enum(["fr", "en"]),
  /** What the phone's copy said when the entry was made. */
  base: z.object({ note: z.string().max(6_000), minutes: minutes.nullable() }),
});

const payload = z.object({ entries: z.array(entry).length(1) });

const invalid = () => new ApiError(400, "validation", "Invalid entry.");

type Entry = z.infer<typeof entry>;

async function apply(tx: Db, e: Entry): Promise<void> {
  const [known] = await tx.query("select 1 from public.phone_unfinished where id = $1", [e.id]);
  if (known) return;
  const [task] = await tx.query<{
    status: string;
    deleted: boolean;
    updated_at: string | Date;
    resume_note: string;
    remaining: number | null;
    resume_after: string | null;
  }>(
    `select o.status, o.deleted_at is not null as deleted, o.updated_at, d.resume_note,
            d.remaining_effort::float8 as remaining, d.resume_after::text as resume_after
     from public.objects o join public.task_details d on d.id = o.id
     where o.id = $1 for update of o`,
    [e.taskId],
  );
  let outcome = "missing";
  if (task) {
    // Arrival order: the previous entry of a phone is what that phone itself last wrote here.
    const [last] = await tx.query<{ note: string; minutes: number }>(
      `select note, minutes from public.phone_unfinished
       where task_id = $1 and outcome = 'applied' order by received_at desc, id desc limit 1`,
      [e.taskId],
    );
    const merged = mergeUnfinished(
      {
        open: !task.deleted && (task.status === "draft" || task.status === "active"),
        note: task.resume_note,
        minutes: task.remaining === null ? null : Math.round(task.remaining * 60),
        resumeAfter: task.resume_after,
        updatedAt: new Date(task.updated_at).getTime(),
      },
      e.base,
      e,
      (last as UnfinishedState | undefined) ?? null,
    );
    outcome = merged.outcome;
    await tx.query(
      `update public.task_details
       set resume_note = $2, remaining_effort = $3, resume_after = $4::date where id = $1`,
      [e.taskId, merged.note, merged.minutes / 60, merged.resumeAfter],
    );
  }
  await tx.query(
    `insert into public.phone_unfinished (id, task_id, task_title, note, minutes, made_at, outcome)
     values ($1, $2, $3, $4, $5, $6, $7) on conflict do nothing`,
    [e.id, e.taskId, e.title, e.note, e.minutes, new Date(e.madeAt).toISOString(), outcome],
  );
}

export async function receiveUnfinished(
  db: Db,
  owner: string,
  req: SignedRequest,
  body: unknown,
  now = new Date(),
): Promise<{ ids: string[]; proof: string }> {
  const key = await verify(db, owner, req, "unfinished", now);
  const sealed = envelope.safeParse(body);
  if (!sealed.success) throw invalid();
  let opened: unknown;
  try {
    const aad = Buffer.from(`${UNFINISHED_FORMAT}|${req.device}|${req.time}|${req.nonce}`, "utf8");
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

export interface PhoneNote {
  id: string;
  title: string;
  note: string;
  minutes: number;
  outcome: "applied" | "merged" | "closed" | "missing";
  receivedAt: number;
}

/** For the window: what arrived lately, oldest first. */
export async function listPhoneUnfinished(db: Db, owner: string): Promise<PhoneNote[]> {
  const rows = await asOwner(db, owner, (tx) =>
    tx.query<{
      id: string;
      task_title: string;
      note: string;
      minutes: number;
      outcome: PhoneNote["outcome"];
      received_at: string | Date;
    }>(
      `select id, task_title, note, minutes, outcome, received_at from public.phone_unfinished
       order by received_at desc, id desc limit 50`,
    ),
  );
  return rows.reverse().map((r) => ({
    id: r.id,
    title: r.task_title,
    note: r.note,
    minutes: r.minutes,
    outcome: r.outcome,
    receivedAt: new Date(r.received_at).getTime(),
  }));
}
