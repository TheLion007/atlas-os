import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as collection from "@/app/api/objects/route";
import * as edgesRoute from "@/app/api/edges/route";
import * as statusRoute from "@/app/api/phone/route";
import * as offerRoute from "@/app/api/phone/offer/route";
import * as pairRoute from "@/app/api/phone/pair/route";
import * as bundleRoute from "@/app/api/phone/bundle/route";
import * as helloRoute from "@/app/api/phone/hello/route";
import * as phoneRoute from "@/app/api/phone/phones/[id]/route";
import { parsePairingUri } from "@/domain/phone-pairing";
import { openEnvelope, pairingProof } from "@/server/phone/envelope";
import { requestSignature } from "@/server/phone/serve";
import { call, createApiHarness, type ApiHarness } from "../support/pglite-db";

/**
 * Part 2, step P3: a paired phone asks for its bundle. Throw-away database and loopback only.
 * The last test runs the whole chain: scripts/fake-phone.mjs (written from the specs alone) →
 * electron/phone-server.cjs → the app's own routes.
 */

const require = createRequire(import.meta.url);
const phone = require("../../electron/phone-server.cjs");
const run = promisify(execFile);

let h: ApiHarness;
let tmp: string;
beforeAll(async () => {
  h = await createApiHarness();
  tmp = mkdtempSync(join(tmpdir(), "atlas-phone-test-"));
}, 60_000);
afterAll(async () => {
  await h.close();
  rmSync(tmp, { recursive: true, force: true });
});

async function make(user: string, type: string, title: string, details: object = {}) {
  const res = await call(collection.POST, "POST", "/api/objects", {
    user,
    body: { type, title, details },
  });
  expect(res.status, JSON.stringify(res.body)).toBe(201);
  return res.body.id as string;
}
async function link(user: string, kind: string, from: string, to: string) {
  expect(
    (await call(edgesRoute.POST, "POST", "/api/edges", { user, body: { kind, from, to } })).status,
  ).toBe(201);
}

/** An owner with one open and one locked project, and one paired phone. */
async function setup() {
  const user = h.newUser();
  const home = await make(user, "project", "Maison", { planRank: 2 });
  const t = await make(user, "task", "Peindre la cuisine", { due: "2027-01-08" });
  await link(user, "contains", home, t);
  const vault = await make(user, "project", "Coffre", { planRank: 1, locked: true });
  const s = await make(user, "task", "Tâche cachée");
  await link(user, "contains", vault, s);
  const offer = (await call(offerRoute.POST, "POST", "/api/phone/offer", { user })).body;
  const o = parsePairingUri(offer.uri)!;
  const nonce = randomBytes(16).toString("base64url");
  const key = Buffer.from(o.key, "base64url");
  const paired = await call(pairRoute.POST, "POST", "/api/phone/pair", {
    user,
    body: { device: o.device, name: "Pixel", nonce, proof: pairingProof(key, o.device, nonce) },
  });
  expect(paired.status).toBe(201);
  return { user, device: o.device, key, uri: offer.uri as string };
}

function signedHeaders(
  user: string,
  device: string,
  key: Buffer,
  extra: { time?: number; nonce?: string; rev?: string; sig?: string } = {},
  what: "get" | "hello" = "get",
) {
  const time = String(extra.time ?? Date.now());
  const nonce = extra.nonce ?? randomBytes(16).toString("base64url");
  const headers: Record<string, string> = {
    host: "127.0.0.1",
    "x-test-user": user,
    "x-atlas-device": device,
    "x-atlas-time": time,
    "x-atlas-nonce": nonce,
    "x-atlas-sig": extra.sig ?? requestSignature(key, device, time, nonce, what),
  };
  if (extra.rev) headers["x-atlas-rev"] = extra.rev;
  return headers;
}
const signed = (...a: Parameters<typeof signedHeaders>) =>
  bundleRoute.GET(
    new Request("http://127.0.0.1/api/phone/bundle?offset=60", { headers: signedHeaders(...a) }),
  );
const hello = (user: string, device: string, key: Buffer, what: "get" | "hello" = "hello") =>
  helloRoute.GET(
    new Request("http://127.0.0.1/api/phone/hello", {
      headers: signedHeaders(user, device, key, {}, what),
    }),
  );

describe("a paired phone asks for its bundle", () => {
  it("gets it sealed for itself, without the locked project, then 'nothing new'", async () => {
    const { user, device, key } = await setup();
    const res = await signed(user, device, key);
    expect(res.status).toBe(200);
    const env = await res.json();
    expect(res.headers.get("etag")).toBe(env.rev);
    const bundle = openEnvelope(env, key, device);
    const text = JSON.stringify(bundle);
    expect(text).toContain("Peindre la cuisine");
    expect(text).not.toMatch(/Coffre|Tâche cachée/);
    const again = await signed(user, device, key, { rev: env.rev });
    expect(again.status).toBe(304);
    const status = (await call(statusRoute.GET, "GET", "/api/phone", { user })).body;
    expect(status.phones[0].lastSeenAt).toEqual(expect.any(String));
  });

  it("refuses a wrong signature, an old or replayed request, and another owner", async () => {
    const { user, device, key } = await setup();
    const code = async (r: Response) =>
      ((await r.json()) as { error: { code: string } }).error.code;
    // A wrong signature looks exactly like "no such phone".
    const forged = await signed(user, device, randomBytes(32));
    expect([forged.status, await code(forged)]).toEqual([404, "not_found"]);
    const old = await signed(user, device, key, { time: Date.now() - 10 * 60 * 1000 });
    expect([old.status, await code(old)]).toEqual([401, "stale_request"]);
    const nonce = randomBytes(16).toString("base64url");
    expect((await signed(user, device, key, { nonce })).status).toBe(200);
    const replay = await signed(user, device, key, { nonce });
    expect([replay.status, await code(replay)]).toEqual([401, "replayed"]);
    const other = await signed(h.newUser(), device, key);
    expect(other.status).toBe(404);
  });

  it('answers hello ("is this my PC?") only to a paired phone\'s own signature', async () => {
    const { user, device, key, uri } = await setup();
    const ok = await hello(user, device, key);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({
      format: "atlas-phone-server/1",
      pc: { id: parsePairingUri(uri)!.pcId },
    });
    // A bundle signature cannot be replayed as a hello, nor the other way round.
    expect((await hello(user, device, key, "get")).status).toBe(404);
    expect((await hello(user, device, randomBytes(32))).status).toBe(404);
    expect((await hello(user, "x".repeat(24), key)).status).toBe(404);
    await call(phoneRoute.DELETE, "DELETE", `/api/phone/phones/${device}`, { user, id: device });
    expect((await hello(user, device, key)).status).toBe(404);
  });

  it("gives the address to type by hand in the status", async () => {
    const { user } = await setup();
    const status = (await call(statusRoute.GET, "GET", "/api/phone", { user })).body;
    expect(status.port).toBe(47613);
    expect(Array.isArray(status.addresses)).toBe(true);
    for (const a of status.addresses) expect(a).toMatch(/^(10|172|192)\./);
  });

  it("gives nothing to a removed phone", async () => {
    const { user, device, key } = await setup();
    await call(phoneRoute.DELETE, "DELETE", `/api/phone/phones/${device}`, { user, id: device });
    const res = await signed(user, device, key);
    expect(res.status).toBe(404);
  });
});

describe("the whole chain: fake phone → phone server → app", () => {
  it("pairs from the QR link and syncs, then says it is up to date", async () => {
    const { user } = await setup(); // a first phone, so the server is listening
    const offer = (await call(offerRoute.POST, "POST", "/api/phone/offer", { user })).body;
    // The app's routes, called in-process as the desktop app's server would answer them.
    const routes: Record<string, (r: Request) => Promise<Response>> = {
      "GET /api/phone": (r) => statusRoute.GET(r),
      "POST /api/phone/pair": (r) => pairRoute.POST(r),
      "GET /api/phone/bundle": (r) => bundleRoute.GET(r),
      "GET /api/phone/hello": (r) => helloRoute.GET(r),
    };
    const forward = async (
      method: string,
      path: string,
      init: { headers?: Record<string, string>; body?: string } = {},
    ) => {
      const handler = routes[`${method} ${path.split("?")[0]}`];
      const res = await handler!(
        new Request(`http://127.0.0.1${path}`, {
          method,
          headers: { ...(init.headers ?? {}), "x-test-user": user },
          body: init.body,
        }),
      );
      const etag = res.headers.get("etag");
      return {
        status: res.status,
        headers: etag ? { etag } : {},
        text: res.status === 304 ? "" : await res.text(),
      };
    };
    const server = phone.createPhoneServer({ forward, port: 0, host: "127.0.0.1" });
    await server.start();
    try {
      expect(server.listening).toBe(true);
      const port = server.address.port as number;
      // The QR link, pointing at this test's loopback server instead of the PC's Wi-Fi address.
      const link = offer.uri
        .replace(/hosts=[^&]*/, "hosts=127.0.0.1")
        .replace(/port=\d+/, `port=${port}`);
      const env = { ...process.env, FAKE_PHONE_STATE: join(tmp, "phone.json") };
      const script = join(process.cwd(), "scripts", "fake-phone.mjs");
      const paired = await run(process.execPath, [script, "pair", link, "Faux Pixel"], { env });
      expect(paired.stdout).toMatch(/Paired with ".+" at 127\.0\.0\.1 as "Faux Pixel"/);
      const first = await run(process.execPath, [script, "sync"], { env });
      expect(first.stdout).toContain("Peindre la cuisine");
      expect(first.stdout).not.toMatch(/Coffre|Tâche cachée/);
      const second = await run(process.execPath, [script, "sync"], { env });
      expect(second.stdout).toMatch(/Up to date/);
      // An unsigned hello learns nothing; the paired phone finds its PC at a typed address.
      const anon = await fetch(`http://127.0.0.1:${port}/phone/v1/hello`);
      expect([anon.status, await anon.text()]).toEqual([404, '{"error":{"code":"not_found"}}']);
      const typed = await run(process.execPath, [script, "use", `127.0.0.1:${port}`], { env });
      expect(typed.stdout).toMatch(/found at 127\.0\.0\.1:\d+/);
      const wrong = run(process.execPath, [script, "use", "127.0.0.1:9"], { env });
      await expect(wrong).rejects.toThrow(/No answer from this phone's PC/);
    } finally {
      await server.stop();
    }
    expect(server.listening).toBe(false);
  }, 30_000);
});
