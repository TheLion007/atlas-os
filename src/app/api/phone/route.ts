import { route } from "@/server/http";
import { phoneStatus } from "@/server/phone/pairing";

export const dynamic = "force-dynamic";

/** GET /api/phone — this PC as phones see it, the paired phones, and the QR code on screen. */
export const GET = route(async ({ owner, db }) => Response.json(await phoneStatus(db, owner)));
