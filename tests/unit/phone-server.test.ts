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
      if (path === "/api/phone/pair") return json(201, { ok: true });
      if (path.startsWith("/api/phone/bundle"))
        return init?.headers?.["x-atlas-rev"] === "r1"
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

  it("answers hello with the PC's identity, and 404 to anything else", async () => {
    const { base } = await started({ phones: [{}], offer: null });
    const hello = await fetch(`${base}/phone/v1/hello`);
    expect(await hello.json()).toEqual({
      format: "atlas-phone-server/1",
      pc: { id: "pc-1", name: "PC" },
    });
    expect((await fetch(`${base}/api/graph`)).status).toBe(404);
    expect((await fetch(`${base}/phone/v1/bundle`, { method: "POST" })).status).toBe(404);
  });

  it("forwards a pairing, and refuses a body over 4 KB", async () => {
    const { base, a } = await started({ phones: [], offer: {} });
    const ok = await fetch(`${base}/phone/v1/pair`, { method: "POST", body: '{"device":"d"}' });
    expect(ok.status).toBe(201);
    expect(a.calls.find((c) => c.path === "/api/phone/pair")?.init?.body).toBe('{"device":"d"}');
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
