import { route } from "@/server/http";
import { connectionStatus } from "@/server/calendar-sync/service";

export const dynamic = "force-dynamic";

/** GET /api/calendar-sync — which optional external calendars are connected (none by default). */
export const GET = route(async ({ owner, db }) => Response.json(await connectionStatus(db, owner)));
