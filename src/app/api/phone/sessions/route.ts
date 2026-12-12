import { readJson, route } from "@/server/http";
import { listPhoneSessions, receiveSessions } from "@/server/phone/sessions";

export const dynamic = "force-dynamic";

/**
 * POST — a paired phone hands over the sessions it timed, signed and sealed. Reached through the
 * phone server, which passes the signature headers on.
 */
export const POST = route(async ({ req, owner, db }) => {
  const h = req.headers;
  const answer = await receiveSessions(
    db,
    owner,
    {
      device: h.get("x-atlas-device") ?? "",
      time: h.get("x-atlas-time") ?? "",
      nonce: h.get("x-atlas-nonce") ?? "",
      sig: h.get("x-atlas-sig") ?? "",
    },
    await readJson(req),
  );
  return Response.json(answer);
});

/** GET — the window reads them. Never forwarded by the phone server. */
export const GET = route(async ({ owner, db }) =>
  Response.json(
    { sessions: await listPhoneSessions(db, owner) },
    { headers: { "cache-control": "no-store" } },
  ),
);
