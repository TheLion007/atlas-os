import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import * as edgesRoute from "@/app/api/edges/route";
import * as bundleRoute from "@/app/api/phone/bundle/route";
import * as helloRoute from "@/app/api/phone/hello/route";
import * as standbyRoute from "@/app/api/phone/standby/route";
import * as objectsRoute from "@/app/api/objects/route";
import { createOffer, completePairing } from "@/server/phone/pairing";
import { openEnvelope, pairingProof } from "@/server/phone/envelope";
import { requestSignature } from "@/server/phone/serve";
import { call, createApiHarness, type ApiHarness } from "../support/pglite-db";

/**
 * Light standby (step P4): the snapshot taken before the database stops, served by the real phone
 * server over real HTTP, from a throw-away database.
 */
const require = createRequire(import.meta.url);
const phoneServer = require("../../electron/phone-server.cjs");
const { standbyForward, watchData } = require("../../electron/phone-standby.cjs");

const SECRET = "standby-test-secret";
let h: ApiHarness;
let server: { stop(): Promise<void>; start(): Promise<void>; address: { port: number } | null };

beforeAll(async () => {
  h = await createApiHarness();
  process.env.ATLAS_STANDBY_SECRET = SECRET;
}, 60_000);
afterAll(async () => {
  delete process.env.ATLAS_STANDBY_SECRET;
  await h.close();
});
afterEach(async () => {
  await server?.stop();
});

/** An owner with one paired phone and a task in an open and in a locked project. */
async function setup() {
  const user = h.newUser();
  const make = async (type: string, title: string, details: object) => {
    const r = await call(objectsRoute.POST, "POST", "/api/objects", {
      user,
      body: { type, title, details },
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.id as string;
  };
  for (const [title, locked] of [
    ["Jardin", false],
    ["Secret", true],
  ] as const) {
    const project = await make("project", title, { locked });
    const task = await make("task", `Tache ${title}`, { dueDate: "2026-12-31" });
    const r = await call(edgesRoute.POST, "POST", "/api/edges", {
      user,
      body: { kind: "contains", from: project, to: task },
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
  }
  const offer = await createOffer(h.db, user, { hosts: ["127.0.0.1"] });
  const key = Buffer.from(new URL(offer.uri).searchParams.get("key")!, "base64url");
  const nonce = randomBytes(16).toString("base64url");
  await completePairing(h.db, user, {
    device: offer.device,
    name: "Pixel 8",
    nonce,
    proof: pairingProof(key, offer.device, nonce),
  });
  return { user, device: offer.device, key };
}

const snapshotOf = (user: string, secret = SECRET) =>
  standbyRoute.GET(
    new Request("http://localhost/api/phone/standby?offset=60", {
      headers: { "x-test-user": user, "x-atlas-standby": secret },
    }),
  );

const signed = (
  p: { device: string; key: Buffer },
  what: "get" | "hello",
  time = Date.now(),
  nonce = randomBytes(16).toString("base64url"),
) => ({
  "x-atlas-device": p.device,
  "x-atlas-time": String(time),
  "x-atlas-nonce": nonce,
  "x-atlas-sig": requestSignature(p.key, p.device, String(time), nonce, what),
});

async function serve(forward: unknown) {
  server = phoneServer.createPhoneServer({ forward, port: 0, host: "127.0.0.1" });
  await server.start();
  return `http://127.0.0.1:${server.address!.port}/phone/v1`;
}

describe("light standby", () => {
  it("gives the keys to the desktop shell only", async () => {
    const p = await setup();
    expect((await snapshotOf(p.user, "wrong")).status).toBe(404);
    delete process.env.ATLAS_STANDBY_SECRET;
    expect((await snapshotOf(p.user, "")).status).toBe(404);
    process.env.ATLAS_STANDBY_SECRET = SECRET;
    expect((await snapshotOf(p.user)).status).toBe(200);
  });

  it("serves the sealed plan without the database, never a locked project", async () => {
    const p = await setup();
    const snapshot = await (await snapshotOf(p.user)).json();
    const base = await serve(standbyForward({ snapshot }));

    const hello = await fetch(`${base}/hello`, { headers: signed(p, "hello") });
    expect((await hello.json()).pc.id).toBe(snapshot.pcId);

    const res = await fetch(`${base}/bundle`, { headers: signed(p, "get") });
    expect(res.status).toBe(200);
    const bundle = openEnvelope(await res.json(), p.key, p.device);
    const text = JSON.stringify(bundle);
    expect(text).toContain("Tache Jardin");
    expect(text).not.toContain("Secret");

    const again = await fetch(`${base}/bundle`, {
      headers: { ...signed(p, "get"), "x-atlas-rev": res.headers.get("etag")! },
    });
    expect(again.status).toBe(304);
  });

  it("refuses what the app refuses, with the same status", async () => {
    const p = await setup();
    const snapshot = await (await snapshotOf(p.user)).json();
    const forward = standbyForward({ snapshot });
    const live = {
      "/api/phone/hello": helloRoute.GET,
      "/api/phone/bundle": bundleRoute.GET,
    } as const;
    const replayed = randomBytes(16).toString("base64url");
    for (const [path, route] of Object.entries(live)) {
      const what = path.endsWith("hello") ? "hello" : "get";
      const cases = [
        signed({ ...p, key: randomBytes(32) }, what),
        signed({ ...p, device: "someone-else-0123456789" }, what),
        signed(p, what === "get" ? "hello" : "get"),
        signed(p, what, Date.now() - 6 * 60_000),
        signed(p, what, Date.now(), "short"),
        signed(p, what, Date.now(), `${replayed}${what}`),
        signed(p, what, Date.now(), `${replayed}${what}`),
        {},
      ];
      for (const headers of cases) {
        const a = await route(
          new Request(`http://localhost${path}`, {
            headers: { ...headers, "x-test-user": p.user },
          }),
        );
        const b = await forward("GET", path, { headers });
        expect(b.status, `${path} ${JSON.stringify(headers)}`).toBe(a.status);
      }
    }
  });

  it("does not take a pairing, there being no code on screen", async () => {
    const p = await setup();
    const snapshot = await (await snapshotOf(p.user)).json();
    const base = await serve(standbyForward({ snapshot }));
    for (const path of ["/pair", "/pair-code/start", "/pair-code/finish"]) {
      const r = await fetch(`${base}${path}`, { method: "POST", body: "{}" });
      expect(r.status).toBe(404);
    }
  });

  it("drops the prepared plan as soon as the data is opened or changed elsewhere", async () => {
    const p = await setup();
    const snapshot = await (await snapshotOf(p.user)).json();
    for (const change of ["lock", "database"] as const) {
      const dir = mkdtempSync(join(tmpdir(), "atlas-standby-"));
      const dbDir = join(dir, "db");
      mkdirSync(join(dbDir, "global"), { recursive: true });
      writeFileSync(join(dbDir, "global", "pg_control"), "a");
      const lockFile = join(dir, "atlas.lock");
      let dropped = 0;
      const forward = standbyForward({
        snapshot,
        isStale: watchData({ lockFile, dbDir }),
        onStale: () => dropped++,
      });
      const get = () => forward("GET", "/api/phone/bundle", { headers: signed(p, "get") });
      expect((await get()).status).toBe(200);
      if (change === "lock") writeFileSync(lockFile, "{}");
      else writeFileSync(join(dbDir, "global", "pg_control"), "changed");
      expect((await get()).status).toBe(404);
      if (change === "lock") rmSync(lockFile); // closed again: the plan stays dropped
      expect((await get()).status).toBe(404);
      expect(dropped).toBe(1);
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
