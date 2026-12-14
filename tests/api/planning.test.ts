import { createHash } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import * as collection from "@/app/api/objects/route";
import * as objectRoute from "@/app/api/objects/[id]/route";
import * as edgesRoute from "@/app/api/edges/route";
import * as icsRoute from "@/app/api/calendar/ics/route";
import * as statusRoute from "@/app/api/calendar-sync/route";
import * as providerRoute from "@/app/api/calendar-sync/[provider]/route";
import * as callbackRoute from "@/app/api/calendar-sync/[provider]/callback/route";
import * as syncRoute from "@/app/api/calendar-sync/[provider]/sync/route";
import { call, createApiHarness, type ApiHarness } from "../support/pglite-db";

/**
 * The planning exports, end to end against a throw-away database: the ICS file and the optional
 * external calendars. Google and Microsoft are fakes (a stubbed `fetch`): no network is used.
 * The thread through every test: a locked project never comes out.
 */

let h: ApiHarness;
beforeAll(async () => {
  h = await createApiHarness();
}, 60_000);
afterAll(async () => {
  await h.close();
});
afterEach(() => vi.unstubAllGlobals());

const SECRET_WORDS = ["Coffre", "Tâche cachée", "Sous-coffre", "Rendez-vous discret"];
const TODAY = "2026-12-07"; // a Monday

async function make(user: string, type: string, title: string, details: object = {}) {
  const res = await call(collection.POST, "POST", "/api/objects", {
    user,
    body: { type, title, details },
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.id as string;
}
async function link(user: string, kind: string, from: string, to: string) {
  const res = await call(edgesRoute.POST, "POST", "/api/edges", { user, body: { kind, from, to } });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
}

/** One open project with a task, one locked project with a sub-project, a task and an event. */
async function workspace() {
  const user = h.newUser();
  const open = await make(user, "project", "Maison", { planRank: 2 });
  const t = await make(user, "task", "Peindre la cuisine", { due: "2026-12-09" });
  await link(user, "contains", open, t);
  const vault = await make(user, "project", "Coffre", { planRank: 1, locked: true });
  const sub = await make(user, "sub_project", "Sous-coffre");
  await link(user, "contains", vault, sub);
  const st = await make(user, "task", "Tâche cachée", { due: "2026-12-08" });
  await link(user, "contains", sub, st);
  const ev = await make(user, "event", "Rendez-vous discret", {
    startsAt: "2026-12-08T10:00:00.000Z",
  });
  await link(user, "references", ev, vault);
  // A link from the open project to the locked one.
  await link(user, "references", open, vault);
  return user;
}

const req = (path: string, user: string | null, init: RequestInit = {}, host = "localhost") =>
  new Request(`http://${host}${path}`, {
    ...init,
    headers: { host, ...(user ? { "x-test-user": user } : {}), ...init.headers },
  });
const params = (provider: string) => ({ params: Promise.resolve({ provider }) });

describe("ICS export", () => {
  it("downloads the plan as a calendar file without any locked project", async () => {
    const user = await workspace();
    const res = await icsRoute.GET(
      req(`/api/calendar/ics?today=${TODAY}&offset=60&dailyMinutes=240&lang=fr`, user),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/^text\/calendar/);
    expect(res.headers.get("content-disposition")).toContain(".ics");
    const ics = await res.text();
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("SUMMARY:Peindre la cuisine");
    expect(ics).toContain("CATEGORIES:Maison");
    for (const w of SECRET_WORDS) expect(ics).not.toContain(w);
  });

  it("needs the owner", async () => {
    const res = await icsRoute.GET(req("/api/calendar/ics", null));
    expect(res.status).toBe(401);
  });
});

/** A fake provider: answers the calls a sync makes and records every request. */
function fakeProvider() {
  const calls: { method: string; url: string; body: string }[] = [];
  let verifier = "";
  const events: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const body = init?.body ? String(init.body) : "";
      const method = init?.method ?? "GET";
      calls.push({ method, url, body });
      if (url.includes("/token")) {
        const form = new URLSearchParams(body);
        if (form.get("grant_type") === "authorization_code")
          verifier = form.get("code_verifier") ?? "";
        return Response.json({ access_token: "access-1", refresh_token: "refresh-1" });
      }
      if (url.includes("/revoke")) return new Response(null, { status: 200 });
      // Google
      if (url.endsWith("/calendar/v3/calendars") && method === "POST")
        return Response.json({ id: "g-cal" });
      if (url.includes("/calendars/g-cal/events?"))
        return Response.json({ items: [{ id: "old" }] });
      if (url.includes("/calendars/g-cal/events/old")) return new Response(null, { status: 204 });
      if (url.includes("/calendars/g-cal/events") && method === "POST") {
        events.push(body);
        return Response.json({ id: `e${events.length}` });
      }
      // Microsoft
      if (url.endsWith("/me/calendars") && method === "POST") return Response.json({ id: "m-cal" });
      if (url.includes("/me/calendars/m-cal/calendarView"))
        return Response.json({ value: [{ id: "old" }] });
      if (url.includes("/me/events/old")) return new Response(null, { status: 204 });
      if (url.includes("/me/calendars/m-cal/events") && method === "POST") {
        events.push(body);
        return Response.json({ id: `e${events.length}` });
      }
      return new Response("not found", { status: 404 });
    }),
  );
  return { calls, events, verifier: () => verifier };
}

async function connect(user: string, provider: "google" | "microsoft") {
  const res = await providerRoute.POST(
    req(`/api/calendar-sync/${provider}`, user, {
      method: "POST",
      body: JSON.stringify({ clientId: "my-client", clientSecret: "s3cret", consent: true }),
    }),
    params(provider),
  );
  expect(res.status).toBe(200);
  return new URL(((await res.json()) as { authUrl: string }).authUrl);
}

describe("external calendars (optional, off by default)", () => {
  it("is off until the owner turns it on", async () => {
    const user = h.newUser();
    const res = await call(statusRoute.GET, "GET", "/api/calendar-sync", { user });
    expect(res.body).toEqual([
      expect.objectContaining({ provider: "google", connected: false, pending: false }),
      expect.objectContaining({ provider: "microsoft", connected: false, pending: false }),
    ]);
  });

  it("refuses to start without explicit consent", async () => {
    const user = h.newUser();
    for (const body of [{ clientId: "x" }, { clientId: "x", consent: false }]) {
      const res = await providerRoute.POST(
        req("/api/calendar-sync/google", user, { method: "POST", body: JSON.stringify(body) }),
        params("google"),
      );
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
        "consent_required",
      );
    }
  });

  it("refuses to sync a calendar that is not connected", async () => {
    const user = h.newUser();
    const res = await syncRoute.POST(
      req(`/api/calendar-sync/google/sync?tz=Europe/Paris&today=${TODAY}`, user, {
        method: "POST",
      }),
      params("google"),
    );
    expect(res.status).toBe(409);
  });

  it("connects Google with PKCE, then syncs the plan without the locked project", async () => {
    const user = await workspace();
    const fake = fakeProvider();
    const auth = await connect(user, "google");
    expect(auth.origin).toBe("https://accounts.google.com");
    expect(auth.searchParams.get("scope")).toBe(
      "https://www.googleapis.com/auth/calendar.app.created",
    );
    expect(auth.searchParams.get("redirect_uri")).toBe(
      "http://127.0.0.1/api/calendar-sync/google/callback",
    );
    const state = auth.searchParams.get("state")!;
    const challenge = auth.searchParams.get("code_challenge")!;
    // Nothing has been sent anywhere yet.
    expect(fake.calls).toEqual([]);

    // The callback is refused from anything but this PC, and with a made-up state.
    const remote = await callbackRoute.GET(
      req(`/api/calendar-sync/google/callback?state=${state}&code=c`, null, {}, "evil.example"),
      params("google"),
    );
    expect(remote.status).toBe(403);
    const forged = await callbackRoute.GET(
      req(`/api/calendar-sync/google/callback?state=${user}.forged&code=c`, null),
      params("google"),
    );
    expect(forged.status).toBe(400);

    const ok = await callbackRoute.GET(
      req(`/api/calendar-sync/google/callback?state=${encodeURIComponent(state)}&code=c`, null),
      params("google"),
    );
    expect(ok.status).toBe(200);
    expect(await ok.text()).toContain("Atlas OS est connecté");
    expect(createHash("sha256").update(fake.verifier()).digest("base64url")).toBe(challenge);
    // The state is single-use.
    const replay = await callbackRoute.GET(
      req(`/api/calendar-sync/google/callback?state=${encodeURIComponent(state)}&code=c`, null),
      params("google"),
    );
    expect(replay.status).toBe(400);

    const status = await call(statusRoute.GET, "GET", "/api/calendar-sync", { user });
    expect(status.body[0]).toMatchObject({ provider: "google", connected: true, pending: false });

    const sync = await syncRoute.POST(
      req(`/api/calendar-sync/google/sync?tz=Europe/Paris&today=${TODAY}&offset=60&lang=fr`, user, {
        method: "POST",
      }),
      params("google"),
    );
    expect(sync.status).toBe(200);
    const result = (await sync.json()) as { written: number; removed: number; withheld: number };
    expect(result.removed).toBe(1);
    expect(result.withheld).toBe(4);
    expect(result.written).toBe(fake.events.length);
    const sent = fake.calls.map((c) => c.url + c.body).join("\n");
    expect(sent).toContain("Peindre la cuisine");
    for (const w of SECRET_WORDS) expect(sent).not.toContain(w);
    // The locked task (main project) is planned 09:00–10:00, so the painting starts at 10:00 in
    // Paris, which is 09:00 UTC in December. The gap is all an outsider sees of the locked work.
    const painting = fake.events
      .map((e) => JSON.parse(e))
      .find((e) => e.summary === "Peindre la cuisine");
    expect(painting.start.dateTime).toBe("2026-12-07T09:00:00.000Z");
    expect(painting.extendedProperties.private.atlas).toBe("1");

    const off = await providerRoute.DELETE(
      req("/api/calendar-sync/google", user, { method: "DELETE" }),
      params("google"),
    );
    expect(off.status).toBe(204);
    expect(fake.calls.some((c) => c.url.includes("/revoke"))).toBe(true);
    const after = await call(statusRoute.GET, "GET", "/api/calendar-sync", { user });
    expect(after.body[0]).toMatchObject({ connected: false });
  });

  it("syncs Microsoft into its own calendar, never the locked project", async () => {
    const user = await workspace();
    const fake = fakeProvider();
    const auth = await connect(user, "microsoft");
    expect(auth.origin).toBe("https://login.microsoftonline.com");
    const state = auth.searchParams.get("state")!;
    const ok = await callbackRoute.GET(
      req(`/api/calendar-sync/microsoft/callback?state=${encodeURIComponent(state)}&code=c`, null),
      params("microsoft"),
    );
    expect(ok.status).toBe(200);
    const sync = await syncRoute.POST(
      req(`/api/calendar-sync/microsoft/sync?tz=Europe/Paris&today=${TODAY}`, user, {
        method: "POST",
      }),
      params("microsoft"),
    );
    expect(sync.status).toBe(200);
    const sent = fake.calls.map((c) => c.url + c.body).join("\n");
    expect(sent).toContain("https://graph.microsoft.com/v1.0/me/calendars/m-cal/events");
    for (const w of SECRET_WORDS) expect(sent).not.toContain(w);
    // Two token requests: the sign-in, then the refresh before the sync.
    expect(fake.calls.filter((c) => c.url.includes("/token"))).toHaveLength(2);
  });

  it("asks to reconnect when the provider no longer accepts the token", async () => {
    const user = await workspace();
    fakeProvider();
    const auth = await connect(user, "google");
    await callbackRoute.GET(
      req(
        `/api/calendar-sync/google/callback?state=${encodeURIComponent(auth.searchParams.get("state")!)}&code=c`,
        null,
      ),
      params("google"),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ error: "invalid_grant" }, { status: 400 })),
    );
    const sync = await syncRoute.POST(
      req(`/api/calendar-sync/google/sync?tz=Europe/Paris&today=${TODAY}`, user, {
        method: "POST",
      }),
      params("google"),
    );
    expect(sync.status).toBe(409);
    expect(((await sync.json()) as { error: { code: string } }).error.code).toBe("reconnect");
  });
});

describe("task intensity", () => {
  it("is medium by default, is saved on the task and is checked", async () => {
    const user = h.newUser();
    const id = await make(user, "task", "Poncer le parquet");
    const read = async () =>
      (await call(objectRoute.GET, "GET", `/api/objects/${id}`, { user, id })).body.details;
    expect((await read()).intensity).toBe("medium");

    const patch = (intensity: string) =>
      call(objectRoute.PATCH, "PATCH", `/api/objects/${id}`, {
        user,
        id,
        body: { details: { intensity } },
      });
    expect((await patch("heavy")).status).toBe(200);
    expect((await read()).intensity).toBe("heavy");
    expect((await patch("enormous")).status).toBe(400);
    expect((await read()).intensity).toBe("heavy");
  });
});
