import { route } from "@/server/http";
import { cancelOffer, createOffer } from "@/server/phone/pairing";

export const dynamic = "force-dynamic";

/** POST /api/phone/offer — shows a new pairing QR code (5 minutes, one phone). */
export const POST = route(async ({ owner, db }) =>
  Response.json(await createOffer(db, owner), { status: 201 }),
);

/** DELETE /api/phone/offer — hides the QR code: it stops working at once. */
export const DELETE = route(async ({ owner, db }) => {
  await cancelOffer(db, owner);
  return new Response(null, { status: 204 });
});
