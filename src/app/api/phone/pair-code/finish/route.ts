import { z } from "zod";
import { ApiError } from "@/server/errors";
import { readJson, route } from "@/server/http";
import { codeFinish } from "@/server/phone/pairing";

export const dynamic = "force-dynamic";

const body = z.object({
  sid: z.string().max(64),
  ya: z.string().max(64),
  confirm: z.string().max(64),
  name: z.string().max(200),
});

/** POST /api/phone/pair-code/finish — round 2: the phone proves it derived the same key. */
export const POST = route(async ({ req, owner, db }) => {
  const parsed = body.safeParse(await readJson(req));
  if (!parsed.success) throw new ApiError(400, "validation", "Invalid pairing request.");
  return Response.json(await codeFinish(db, owner, parsed.data), { status: 201 });
});
