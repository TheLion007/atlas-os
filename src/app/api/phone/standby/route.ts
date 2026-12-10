import { projectColor } from "@/design/palette";
import { ApiError } from "@/server/errors";
import { route } from "@/server/http";
import { standbySnapshot } from "@/server/phone/serve";
import { planRequestFrom } from "@/server/planning";

export const dynamic = "force-dynamic";

/**
 * GET /api/phone/standby — what the desktop app keeps in memory to answer paired phones once the
 * database is stopped (step P4): each phone's key and its sealed bundle. It carries keys, so only
 * the desktop shell may ask: it holds a secret the window's pages never see. Anyone else, and any
 * server started without that secret, gets "not found".
 */
export const GET = route(async ({ req, owner, db }) => {
  const secret = process.env.ATLAS_STANDBY_SECRET;
  if (!secret || req.headers.get("x-atlas-standby") !== secret)
    throw new ApiError(404, "not_found", "Not found.");
  const snapshot = await standbySnapshot(
    db,
    owner,
    planRequestFrom(new URL(req.url).searchParams),
    { colorOf: projectColor },
  );
  return Response.json(snapshot, { headers: { "cache-control": "no-store" } });
});
