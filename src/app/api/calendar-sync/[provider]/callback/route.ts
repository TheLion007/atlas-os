import { getContext } from "@/server/context";
import { isLoopback, providerParam } from "@/server/calendar-sync/http";
import { finishConnect } from "@/server/calendar-sync/service";
import { en, fr } from "@/i18n/messages";

export const dynamic = "force-dynamic";

const page = (ok: boolean, status: number) => {
  const line = (key: "plan.sync.callbackOk" | "plan.sync.callbackFailed") =>
    `<p lang="fr">${fr[key]}</p><p lang="en">${en[key]}</p>`;
  return new Response(
    `<!doctype html><meta charset="utf-8"><title>Atlas OS</title>` +
      `<body style="font-family:system-ui;max-width:32rem;margin:4rem auto;line-height:1.5">` +
      line(ok ? "plan.sync.callbackOk" : "plan.sync.callbackFailed") +
      `</body>`,
    {
      status,
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
    },
  );
};

/**
 * GET /api/calendar-sync/:provider/callback — where the provider sends the browser back after the
 * owner allowed access. It arrives from the system browser, without the app's own credentials:
 * it is accepted only on the loopback address and only with the one-time `state` this app made.
 */
export async function GET(req: Request, ctx: { params: Promise<Record<string, string>> }) {
  if (!isLoopback(req)) return page(false, 403);
  let provider;
  try {
    provider = providerParam(await ctx.params);
  } catch {
    return page(false, 404);
  }
  const q = new URL(req.url).searchParams;
  const state = q.get("state");
  const code = q.get("code");
  if (!state || !code || q.get("error")) return page(false, 400);
  try {
    await finishConnect(getContext().getDb(), provider, state, code);
    return page(true, 200);
  } catch {
    return page(false, 400);
  }
}
