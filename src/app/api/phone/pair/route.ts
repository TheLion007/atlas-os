import { z } from "zod";
import { ApiError } from "@/server/errors";
import { readJson, route } from "@/server/http";
import { completePairing } from "@/server/phone/pairing";

export const dynamic = "force-dynamic";

const body = z.object({
  device: z.string().min(16).max(64),
  name: z.string().max(200),
  nonce: z.string().min(16).max(64),
  proof: z.string().min(1).max(100),
});

/**
 * POST /api/phone/pair — a phone that scanned the QR code proves it (docs/PHONE-PAIRING.md).
 * Reached through the app's own local server only; the phone server of step P3 forwards to it.
 */
export const POST = route(async ({ req, owner, db }) => {
  const parsed = body.safeParse(await readJson(req));
  if (!parsed.success) throw new ApiError(400, "validation", "Invalid pairing request.");
  return Response.json(await completePairing(db, owner, parsed.data), { status: 201 });
});
