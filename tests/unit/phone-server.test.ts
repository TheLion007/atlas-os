import { createRequire } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";

/** electron/phone-server.cjs on its own, with a stand-in for the app's server. Loopback only. */
const require = createRequire(import.meta.url);
const phone = require("../../electron/phone-server.cjs");

type Fwd = { status: number; headers: Record<string, string>; text: string };
const json = (status: number, body: unknown, headers: Record<string, string> = {}): Fwd => ({
  status,
  headers,
  text: JSON.stringify(body),
});

function app(state: { phones: unknown[]; offer: unknown }) {
  const calls: {
    method: string;
    path: string;
    init?: { headers?: Record<string, string>; body?: string };
  }[] = [];
  const forward = vi.fn(
    async (
      method: string,
      path: string,
      init?: { headers?: Record<string, string>; body?: string },
    ) => {
      calls.push({ method, path, init });
      if (path === "/api/phone") return json(200, { pc: { id: "pc-1", name: "PC" }, ...state });
      if (path.startsWith("/api/phone/pair-code/"))
        return init?.body?.includes("wrong")
          ? json(403, { error: { code: "bad_proof", message: "The code does not match." } })
          : init?.body?.includes("good")
            ? json(201, { ok: true })
            : json(200, { yb: "x" });
      if (path === "/api/phone/pair")
        return init?.body?.includes("used")
          ? json(404, {
              error: { code: "unknown_code", message: "This QR code is not valid any more." },
            })
          : json(201, { ok: true });
      // The app answers hello only to a signed request from a paired phone.
      if (path === "/api/phone/hello")
        return init?.headers?.["x-atlas-sig"] === "good"
          ? json(200, { format: "atlas-phone-server/1", pc: { id: "pc-1" } })
          : json(404, { error: { code: "not_found", message: "Not found." } });
      if (path.startsWith("/api/phone/bundle"))
        return init?.headers?.["x-atlas-device"] === "removed"
          ? json(404, { error: { code: "not_found", message: "Not found.", detail: "x" } })
          : init?.headers?.["x-atlas-rev"] === "r1"
            ? { status: 304, headers: { etag: "r1" }, text: "" }
            : json(200, { rev: "r1" }, { etag: "r1" });
      return json(404, {});
    },
  );
  return { forward, calls };
}

let servers: { stop: () => Promise<void> }[] = [];
afterEach(async () => {
  await Promise.all(servers.map((s) => s.stop()));
  servers = [];
});

async function started(state: { phones: unknown[]; offer: unknown }, plannerQuery = () => "") {
  const a = app(state);
  const s = phone.createPhoneServer({
    forward: a.forward,
    port: 0,
    host: "127.0.0.1",
    plannerQuery,
  });
  servers.push(s);
  await s.start();
  const base = s.listening ? `http://127.0.0.1:${s.address.port}` : "";
  return { s, a, base };
}

describe("the phone server", () => {
  it("does not listen while no phone is paired and no code is shown", async () => {
    const { s } = await started({ phones: [], offer: null });
    expect(s.listening).toBe(false);
  });

  it("listens while a code is on screen, and stops when it is gone", async () => {
    const state = { phones: [] as unknown[], offer: { device: "x" } as unknown };
    const { s } = await started(state);
    expect(s.listening).toBe(true);
    state.offer = null;
    await s.refresh();
    expect(s.listening).toBe(false);
  });

  it("answers hello only to a paired phone, and the same 404 to everything else", async () => {
    const { base, a } = await started({ phones: [{}], offer: null });
    const hello = await fetch(`${base}/phone/v1/hello`, {
      headers: { "x-atlas-device": "d", "x-atlas-sig": "good", cookie: "no" },
    });
    expect(await hello.json()).toEqual({ format: "atlas-phone-server/1", pc: { id: "pc-1" } });
    expect(a.calls.find((c) => c.path === "/api/phone/hello")?.init?.headers).toEqual({
      "x-atlas-device": "d",
      "x-atlas-sig": "good",
    });
    const answers = await Promise.all(
      [
        fetch(`${base}/phone/v1/hello`),
        fetch(`${base}/phone/v1/hello`, { headers: { "x-atlas-sig": "forged" } }),
        fetch(`${base}/phone/v1/bundle`, { headers: { "x-atlas-device": "removed" } }),
        fetch(`${base}/api/graph`),
        fetch(`${base}/phone/v1/bundle`, { method: "POST" }),
      ].map(async (p) => {
        const r = await p;
        return [r.status, await r.text()];
      }),
    );
    // Identical, so an outsider cannot tell one case (or Atlas OS) from another.
    for (const ans of answers) expect(ans).toEqual([404, '{"error":{"code":"not_found"}}']);
  });

  it("refuses to pair while no code is on screen, without reading or forwarding anything", async () => {
    const { base, a } = await started({ phones: [{}], offer: null });
    const res = await fetch(`${base}/phone/v1/pair`, { method: "POST", body: '{"device":"d"}' });
    expect([res.status, await res.text()]).toEqual([404, '{"error":{"code":"not_found"}}']);
    expect(a.calls.some((c) => c.path === "/api/phone/pair")).toBe(false);
  });

  it("forwards a pairing while a code is shown, with its precise refusal, and caps the body", async () => {
    const { base, a } = await started({ phones: [], offer: {} });
    const ok = await fetch(`${base}/phone/v1/pair`, { method: "POST", body: '{"device":"d"}' });
    expect(ok.status).toBe(201);
    expect(a.calls.find((c) => c.path === "/api/phone/pair")?.init?.body).toBe('{"device":"d"}');
    const used = await fetch(`${base}/phone/v1/pair`, {
      method: "POST",
      body: '{"device":"used"}',
    });
    expect(used.status).toBe(404);
    expect(((await used.json()) as { error: { code: string } }).error.code).toBe("unknown_code");
    const big = await fetch(`${base}/phone/v1/pair`, {
      method: "POST",
      body: "x".repeat(5000),
    }).catch(() => null);
    expect(big === null || big.status === 413).toBe(true);
  });

  it("passes only the signature headers and the planner settings, and relays 304", async () => {
    const { base, a } = await started({ phones: [{}], offer: null }, () => "dailyMinutes=180");
    const res = await fetch(`${base}/phone/v1/bundle`, {
      headers: {
        "x-atlas-device": "d",
        "x-atlas-sig": "s",
        cookie: "secret",
        "x-atlas-token": "nope",
      },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("etag")).toBe("r1");
    const call = a.calls.find((c) => c.path.startsWith("/api/phone/bundle"))!;
    expect(call.path).toBe("/api/phone/bundle?dailyMinutes=180");
    expect(call.init?.headers).toEqual({ "x-atlas-device": "d", "x-atlas-sig": "s" });
    const same = await fetch(`${base}/phone/v1/bundle`, { headers: { "x-atlas-rev": "r1" } });
    expect(same.status).toBe(304);
  });

  it("slows down an address that asks too much", async () => {
    const { base } = await started({ phones: [{}], offer: null });
    let last = 0;
    for (let i = 0; i < 125; i++) last = (await fetch(`${base}/phone/v1/hello`)).status;
    expect(last).toBe(429);
  });
});

describe("pairing with the backup code", () => {
  const post = (base: string, step: string, body: string) =>
    fetch(`${base}/phone/v1/pair-code/${step}`, { method: "POST", body });

  it("answers nothing without a code on screen", async () => {
    const { base, a } = await started({ phones: [{}], offer: null });
    expect((await post(base, "start", "{}")).status).toBe(404);
    expect(a.calls.some((c) => c.path.startsWith("/api/phone/pair-code/"))).toBe(false);
  });

  it("forwards both rounds while a code is shown", async () => {
    const { base, a } = await started({ phones: [], offer: { device: "d" } });
    expect((await post(base, "start", "{}")).status).toBe(200);
    expect((await post(base, "finish", '{"good":1}')).status).toBe(201);
    expect(a.calls.map((c) => c.path)).toEqual(
      expect.arrayContaining(["/api/phone/pair-code/start", "/api/phone/pair-code/finish"]),
    );
  });

  it("pauses an address for a minute after 5 wrong tries, whatever it asks", async () => {
    const { base } = await started({ phones: [], offer: { device: "d" } });
    for (let i = 0; i < 5; i++)
      expect((await post(base, "finish", '{"wrong":1}')).status, `try ${i + 1}`).toBe(403);
    for (const step of ["start", "finish"]) {
      const paused = await post(base, step, '{"good":1}');
      expect(paused.status).toBe(429);
      expect(((await paused.json()) as { error: { code: string } }).error.code).toBe("slow_down");
    }
  });

  it("does not pause an address that gets it right in time", async () => {
    const { base } = await started({ phones: [], offer: { device: "d" } });
    for (let i = 0; i < 4; i++) await post(base, "finish", '{"wrong":1}');
    expect((await post(base, "finish", '{"good":1}')).status).toBe(201);
    for (let i = 0; i < 4; i++) await post(base, "finish", '{"wrong":1}');
    expect((await post(base, "finish", '{"good":1}')).status).toBe(201);
  });
});

describe("helpers", () => {
  it("serves only private-network and loopback peers", () => {
    for (const ip of ["127.0.0.1", "::1", "::ffff:192.168.1.5", "10.0.0.2", "172.20.1.1"])
      expect(phone.isAllowedPeer(ip)).toBe(true);
    for (const ip of ["8.8.8.8", "::ffff:8.8.8.8", "172.32.0.1", "fe80::1", "", undefined])
      expect(phone.isAllowedPeer(ip)).toBe(false);
  });

  it("turns the stored planner settings into the bundle query", () => {
    const q = new URLSearchParams(
      phone.plannerQueryFrom({
        "atlas-planner": JSON.stringify({
          state: {
            settings: { dailyMinutes: 180, workDays: [0, 2], horizonDays: 14, dayStart: "08:30" },
          },
        }),
      }),
    );
    expect(q.get("dailyMinutes")).toBe("180");
    expect(q.get("workDays")).toBe("0,2");
    expect(q.get("dayStart")).toBe("08:30");
    expect(q.get("offset")).toMatch(/^-?\d+$/);
    expect(new URLSearchParams(phone.plannerQueryFrom({})).get("dailyMinutes")).toBeNull();
  });
});
