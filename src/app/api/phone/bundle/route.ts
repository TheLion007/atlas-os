import { projectColor } from "@/design/palette";
import { route } from "@/server/http";
import { servePhone } from "@/server/phone/serve";
import { planRequestFrom } from "@/server/planning";

export const dynamic = "force-dynamic";

/**
 * GET /api/phone/bundle — the sealed bundle for one paired phone. Reached through the phone server
 * (electron/phone-server.cjs), which passes the phone's signature headers on and adds the owner's
 * planner settings as the same query as /api/calendar/ics. 304 when the phone is up to date.
 */
export const GET = route(async ({ req, owner, db }) => {
  const h = req.headers;
  const result = await servePhone(
    db,
    owner,
    {
      device: h.get("x-atlas-device") ?? "",
      time: h.get("x-atlas-time") ?? "",
      nonce: h.get("x-atlas-nonce") ?? "",
      sig: h.get("x-atlas-sig") ?? "",
      rev: h.get("x-atlas-rev"),
    },
    planRequestFrom(new URL(req.url).searchParams),
    { colorOf: projectColor },
  );
  if (result.status === 304)
    return new Response(null, { status: 304, headers: { etag: result.rev } });
  return Response.json(result.envelope, {
    headers: { etag: result.envelope.rev, "cache-control": "no-store" },
  });
});
