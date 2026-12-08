import { route } from "@/server/http";
import { planIcs, planRequestFrom } from "@/server/planning";

export const dynamic = "force-dynamic";

/**
 * GET /api/calendar/ics — the planned calendar as an .ics file any calendar app can import.
 * Query (all optional): today, offset (minutes from UTC), dailyMinutes, workDays (0 = Monday, comma
 * separated), horizonDays, dayStart (HH:MM), lang (fr|en). Locked projects are never included.
 */
export const GET = route(async ({ req, owner, db }) => {
  const r = planRequestFrom(new URL(req.url).searchParams);
  const body = await planIcs(db, owner, r);
  return new Response(body, {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": `attachment; filename="atlas-os-planning-${r.today}.ics"`,
      "cache-control": "no-store",
    },
  });
});
