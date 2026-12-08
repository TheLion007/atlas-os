import { isTimeZone } from "@/domain/external-events";
import { ApiError } from "@/server/errors";
import { route } from "@/server/http";
import { asApiError, providerParam } from "@/server/calendar-sync/http";
import { syncNow } from "@/server/calendar-sync/service";
import { planRequestFrom } from "@/server/planning";

export const dynamic = "force-dynamic";

/**
 * POST /api/calendar-sync/:provider/sync?tz=Europe/Paris&… — writes the current plan into the
 * provider's "Atlas OS" calendar (same query as /api/calendar/ics, plus `tz`). Locked projects are
 * never sent.
 */
export const POST = route(async ({ req, owner, db, params }) => {
  const provider = providerParam(params);
  const q = new URL(req.url).searchParams;
  const tz = q.get("tz");
  if (!isTimeZone(tz)) throw new ApiError(400, "validation", "A valid time zone is required.");
  try {
    return Response.json(await syncNow(db, owner, provider, planRequestFrom(q), tz));
  } catch (e) {
    throw asApiError(e);
  }
});
