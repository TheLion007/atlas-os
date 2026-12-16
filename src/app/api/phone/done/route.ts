import { readJson, route } from "@/server/http";
import { receiveDone } from "@/server/phone/done";

export const dynamic = "force-dynamic";

/**
 * POST — a paired phone says a task is done, signed and sealed. Reached through the phone server,
 * which passes the signature headers on.
 */
export const POST = route(async ({ req, owner, db }) => {
  const h = req.headers;
  const answer = await receiveDone(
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
