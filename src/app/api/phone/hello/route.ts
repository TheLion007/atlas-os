import { route } from "@/server/http";
import { PHONE_FORMAT_SERVER } from "@/domain/phone-pairing";
import { helloPhone } from "@/server/phone/serve";

export const dynamic = "force-dynamic";

/**
 * GET /api/phone/hello — "are you my PC?", signed by a paired phone (x-atlas-* headers, with
 * "atlas-hello/1"). Reached through the phone server. Anyone else gets "not found".
 */
export const GET = route(async ({ req, owner, db }) => {
  const h = req.headers;
  const { pcId } = await helloPhone(db, owner, {
    device: h.get("x-atlas-device") ?? "",
    time: h.get("x-atlas-time") ?? "",
    nonce: h.get("x-atlas-nonce") ?? "",
    sig: h.get("x-atlas-sig") ?? "",
  });
  return Response.json({ format: PHONE_FORMAT_SERVER, pc: { id: pcId } });
});
