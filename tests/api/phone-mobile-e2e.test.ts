import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import * as helloRoute from "@/app/api/phone/hello/route";
import * as pairRoute from "@/app/api/phone/pair/route";
import * as finishRoute from "@/app/api/phone/pair-code/finish/route";
import * as startRoute from "@/app/api/phone/pair-code/start/route";
import * as statusRoute from "@/app/api/phone/route";
import { PAIRING_TTL_MS } from "@/domain/phone-pairing";
import { createOffer, revokePhone } from "@/server/phone/pairing";
import { createApiHarness, type ApiHarness } from "../support/pglite-db";

/**
 * End to end: the phone app's own pairing code (the atlas-os-mobile repository) against Atlas OS's
 * real phone server (electron/phone-server.cjs) over real HTTP, in front of the real API routes and
 * a throw-away database. Nothing is faked on the PC side.
 *
 * It needs a checkout of the phone app (ATLAS_MOBILE_DIR, default ../atlas-os-mobile with its
 * dependencies installed) and is skipped without one.
 */

const mobileDir = resolve(process.env.ATLAS_MOBILE_DIR ?? "../atlas-os-mobile");
const present = existsSync(resolve(mobileDir, "src/protocol/code-pairing.ts"));
const phoneServer = createRequire(import.meta.url)("../../electron/phone-server.cjs");

const load = (file: string) =>
  import(/* @vite-ignore */ pathToFileURL(resolve(mobileDir, file)).href);

type Handler = (req: Request, ctx?: never) => Promise<Response>;
const ROUTES: Record<string, Record<string, Handler>> = {
  "/api/phone": { GET: statusRoute.GET as Handler },
  "/api/phone/hello": { GET: helloRoute.GET as Handler },
  "/api/phone/pair": { POST: pairRoute.POST as Handler },
  "/api/phone/pair-code/start": { POST: startRoute.POST as Handler },
  "/api/phone/pair-code/finish": { POST: finishRoute.POST as Handler },
};

describe.skipIf(!present)("the phone app against Atlas OS's real phone server", () => {
  let h: ApiHarness;
  let user: string;
  let server: { stop(): Promise<void>; start(): Promise<void>; address: { port: number } | null };
  let base: string;
  // The phone app's code, loaded from its repository.
  let pairWithCode: (i: { address: string; code: string }, d: any) => Promise<any>;
  let pairWithPc: (o: any, d: any) => Promise<any>;
  let parsePairingLink: (t: string) => any;
  let checkPc: (p: any, d: any) => Promise<string>;
  let helloHeaders: (p: any, t: number, n: string) => Record<string, string>;

  beforeAll(async () => {
    h = await createApiHarness();
    const cp = await load("src/protocol/code-pairing.ts");
    const pr = await load("src/protocol/pairing.ts");
    pairWithCode = cp.pairWithCode;
    pairWithPc = pr.pairWithPc;
    parsePairingLink = pr.parsePairingLink;
    helloHeaders = pr.helloHeaders;
    checkPc = (await load("src/protocol/hello.ts")).checkPc;
  }, 60_000);

  afterAll(async () => {
    await h.close();
  });

  const forward = async (
    method: string,
    path: string,
    init: { headers?: Record<string, string>; body?: string } = {},
  ) => {
    const route = path.split("?")[0]!;
    const handler = ROUTES[route]?.[method];
    if (!handler) return { status: 404, headers: {}, text: "{}" };
    const res = await handler(
      new Request(`http://localhost${path}`, {
        method,
        headers: { ...(init.headers ?? {}), "x-test-user": user },
        body: init.body,
      }),
    );
    return { status: res.status, headers: {}, text: await res.text() };
  };

  const deps = (extra: Record<string, unknown> = {}) => ({
    name: "Pixel 8",
    randomBytes: (n: number) => new Uint8Array(randomBytes(n)),
    nonce: randomBytes(16).toString("base64url"),
    now: Date.now,
    fetch: (url: string, init: RequestInit) => fetch(url, init),
    ...extra,
  });
  const address = () => base.replace("http://", "");

  /** A fresh owner, a fresh phone server, one code on screen. */
  async function setup(opts: { past?: boolean; hosts?: string[] } = {}) {
    user = h.newUser();
    server = phoneServer.createPhoneServer({ forward, port: 0, host: "127.0.0.1" });
    const made = await createOffer(h.db, user, {
      now: opts.past ? new Date(Date.now() - PAIRING_TTL_MS - 1_000) : undefined,
      hosts: opts.hosts ?? ["127.0.0.1"],
    });
    await server.start();
    base = `http://127.0.0.1:${server.address!.port}`;
    const st = JSON.parse((await forward("GET", "/api/phone")).text);
    // `made` is what Settings showed (with the addresses chosen here); `st.offer` is null once expired.
    return { ...st, offer: st.offer ? made : null, made } as {
      offer: { code: string; uri: string; device: string } | null;
      made: { code: string; uri: string; device: string };
    };
  }
  afterEach(async () => {
    vi.useRealTimers();
    await server?.stop();
  });

  const otherCode = (code: string) => {
    const c = code.replace("-", "");
    return (c.startsWith("2") ? "3" : "2") + c.slice(1);
  };

  it("pairs with the right code; the PC then recognises the phone's derived key", async () => {
    const st = await setup();
    const code = st.offer!.code;
    const r = await pairWithCode({ address: address(), code }, deps());
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
    const pairing = r.pairing;
    expect(pairing.device).toBe(st.offer!.device);
    // A signed hello with the derived key is accepted: both sides hold the same key.
    const hello = await fetch(`${base}/phone/v1/hello`, {
      headers: helloHeaders(pairing, Date.now(), randomBytes(16).toString("base64url")),
    });
    expect(hello.status).toBe(200);
    expect((await hello.json()).pc.id).toBe(pairing.pcId);
    // And a wrong key is not.
    const forged = await fetch(`${base}/phone/v1/hello`, {
      headers: helloHeaders(
        { ...pairing, key: randomBytes(32).toString("base64url") },
        Date.now(),
        randomBytes(16).toString("base64url"),
      ),
    });
    expect(forged.status).toBe(404);
  });

  it("a removed phone gets the PC's neutral 404, and the app says the PC no longer recognises it", async () => {
    const st = await setup();
    const r = await pairWithCode({ address: address(), code: st.offer!.code }, deps());
    const pairing = r.pairing;
    const hello = () =>
      checkPc(pairing, deps({ fetch: (u: string, i: RequestInit) => fetch(u, i) }));
    expect(await hello()).toBe("ok");
    // Settings › Phone › Remove.
    expect(await revokePhone(h.db, user, pairing.device)).toBe(true);
    const signed = helloHeaders(pairing, Date.now(), randomBytes(16).toString("base64url"));
    const removed = await fetch(`${base}/phone/v1/hello`, { headers: signed });
    const outsider = await fetch(`${base}/phone/v1/hello`);
    expect([removed.status, await removed.text()]).toEqual([404, await outsider.text()]); // same answer
    expect(await hello()).toBe("not_recognised");
  });

  it("explains a wrong code, and the right one still works", async () => {
    const st = await setup();
    const wrong = await pairWithCode(
      { address: address(), code: otherCode(st.offer!.code) },
      deps(),
    );
    expect(wrong).toEqual({ ok: false, error: "bad_proof" });
    expect(await pairWithCode({ address: address(), code: st.offer!.code }, deps())).toMatchObject({
      ok: true,
    });
  });

  it("refuses a code with a confusable character without asking the PC", async () => {
    await setup();
    const fetchSpy = vi.fn();
    const r = await pairWithCode(
      { address: address(), code: "0K4M-9QX2" },
      deps({ fetch: fetchSpy }),
    );
    expect(r).toEqual({ ok: false, error: "invalid" });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("says the code has expired, to a phone that knows it and to nobody else", async () => {
    const st = await setup({ past: true });
    expect(st.offer).toBeNull(); // nothing on screen any more…
    const code = st.made.code;
    expect(await pairWithCode({ address: address(), code }, deps())).toEqual({
      ok: false,
      error: "expired_code",
    });
    // …but a phone that does not know the code learns nothing: same answer as with no code at all.
    expect(await pairWithCode({ address: address(), code: otherCode(code) }, deps())).toEqual({
      ok: false,
      error: "unknown_code",
    });
    const probe = await fetch(`${base}/phone/v1/pair-code/finish`, { method: "POST", body: "{}" });
    expect(probe.status).toBe(400); // malformed, and certainly not "expired"
    expect(await probe.text()).not.toContain("expired");
  });

  it("says the code was already used", async () => {
    const st = await setup();
    const code = st.offer!.code;
    expect(await pairWithCode({ address: address(), code }, deps())).toMatchObject({ ok: true });
    expect(await pairWithCode({ address: address(), code }, deps())).toEqual({
      ok: false,
      error: "unknown_code",
    });
  });

  it("blocks the code after 5 wrong tries, then pauses the address for a minute", async () => {
    const st = await setup();
    const code = st.offer!.code;
    const wrong = otherCode(code);
    const results = [];
    for (let i = 0; i < 5; i++)
      results.push(await pairWithCode({ address: address(), code: wrong }, deps()));
    expect(results.map((r) => r.error)).toEqual([
      "bad_proof",
      "bad_proof",
      "bad_proof",
      "bad_proof",
      "too_many",
    ]);
    // The code is burned on the PC (QR code too)…
    expect(JSON.parse((await forward("GET", "/api/phone")).text).offer).toBeNull();
    // …and this address is paused: even the right code gets "too many" for a minute.
    expect(await pairWithCode({ address: address(), code }, deps())).toEqual({
      ok: false,
      error: "too_many",
    });
    // After the minute the pause is over, but the code is gone for good.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 61_000);
    expect(await pairWithCode({ address: address(), code }, deps({ now: Date.now }))).toEqual({
      ok: false,
      error: "unknown_code",
    });
  });

  it("finds no PC at an address that does not answer", async () => {
    await setup();
    const r = await pairWithCode(
      { address: "127.0.0.1:1", code: "7K4M-9QX2" },
      deps({ timeoutMs: 1500 }),
    );
    expect(r).toEqual({ ok: false, error: "unreachable" });
  });

  describe("pairing by QR code across several addresses (the 'already used' mix-up)", () => {
    // The PC has two addresses. The first receives the pairing, the PC pairs the phone, but the
    // answer never comes back; the phone then tries the second address, which says the code is spent.
    const lossy = (lose: Set<string>) => (url: string, init: RequestInit) => {
      const u = new URL(url);
      const real = fetch(`http://127.0.0.1:${u.port}${u.pathname}${u.search}`, init);
      return lose.has(u.hostname)
        ? real.then(() => Promise.reject(new Error("answer lost")))
        : real;
    };

    it("keeps the pairing the PC did make, instead of reporting a spent code", async () => {
      const st = await setup({ hosts: ["192.168.1.20", "192.168.1.21"] });
      const parsed = parsePairingLink(st.made.uri);
      const offer = { ...parsed.offer, port: server.address!.port };
      const r = await pairWithPc(offer, deps({ fetch: lossy(new Set(["192.168.1.20"])) }));
      expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
      expect(r.pairing.hosts[0]).toBe("192.168.1.21");
      const status = JSON.parse((await forward("GET", "/api/phone")).text);
      expect(status.phones).toHaveLength(1);
    });

    it("still says the code is spent when it was replaced (nothing was paired)", async () => {
      const st = await setup({ hosts: ["192.168.1.20", "192.168.1.21"] });
      const parsed = parsePairingLink(st.made.uri);
      const offer = { ...parsed.offer, port: server.address!.port };
      await createOffer(h.db, user, { hosts: ["127.0.0.1"] }); // a new code replaces it
      const r = await pairWithPc(offer, deps({ fetch: lossy(new Set(["192.168.1.20"])) }));
      expect(r).toEqual({ ok: false, error: "unknown_code" });
    });
  });
});
