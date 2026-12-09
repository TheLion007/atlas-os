import { z } from "zod";
import { ApiError } from "@/server/errors";
import { readJson, route } from "@/server/http";
import { codeStart } from "@/server/phone/pairing";

export const dynamic = "force-dynamic";

const body = z.object({ sid: z.string().max(64), ya: z.string().max(64) });

/** POST /api/phone/pair-code/start — round 1 of pairing with the backup code (docs/PHONE-PAIRING.md). */
export const POST = route(async ({ req, owner, db }) => {
  const parsed = body.safeParse(await readJson(req));
  if (!parsed.success) throw new ApiError(400, "validation", "Invalid pairing request.");
  return Response.json(await codeStart(db, owner, parsed.data));
});
