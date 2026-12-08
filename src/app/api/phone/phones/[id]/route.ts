import { notFound } from "@/server/errors";
import { route } from "@/server/http";
import { revokePhone } from "@/server/phone/pairing";

export const dynamic = "force-dynamic";

/** DELETE /api/phone/phones/:id — revokes a phone: its key is forgotten. */
export const DELETE = route(async ({ owner, db, params }) => {
  const id = typeof params.id === "string" ? params.id : "";
  if (!(await revokePhone(db, owner, id))) throw notFound("Phone");
  return new Response(null, { status: 204 });
});
