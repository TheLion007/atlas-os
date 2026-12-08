import { z } from "zod";
import { ApiError } from "@/server/errors";
import { readJson, route } from "@/server/http";
import { providerParam, redirectUriFor } from "@/server/calendar-sync/http";
import { disconnect, startConnect } from "@/server/calendar-sync/service";

export const dynamic = "force-dynamic";

const body = z.object({
  clientId: z.string().trim().min(1).max(300),
  clientSecret: z.string().trim().max(300).nullable().optional(),
  /** The owner ticked "I understand that data leaves this computer". Nothing starts without it. */
  consent: z.literal(true),
});

/**
 * POST /api/calendar-sync/:provider — starts connecting an external calendar. Returns the
 * provider's sign-in page to open in the browser. Refused without explicit consent.
 */
export const POST = route(async ({ req, owner, db, params }) => {
  const provider = providerParam(params);
  const parsed = body.safeParse(await readJson(req));
  if (!parsed.success)
    throw new ApiError(400, "consent_required", "Explicit consent and a client id are required.");
  const authUrl = await startConnect(db, owner, provider, {
    clientId: parsed.data.clientId,
    clientSecret: parsed.data.clientSecret || null,
    redirectUri: redirectUriFor(req, provider),
  });
  return Response.json({ authUrl });
});

/** DELETE /api/calendar-sync/:provider — forgets the connection and its token. */
export const DELETE = route(async ({ owner, db, params }) => {
  await disconnect(db, owner, providerParam(params));
  return new Response(null, { status: 204 });
});
