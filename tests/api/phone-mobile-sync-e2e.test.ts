import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import * as edgesRoute from "@/app/api/edges/route";
import * as objectRoute from "@/app/api/objects/[id]/route";
import * as objectsRoute from "@/app/api/objects/route";
import * as bundleRoute from "@/app/api/phone/bundle/route";
import * as helloRoute from "@/app/api/phone/hello/route";
import * as pairRoute from "@/app/api/phone/pair/route";
import * as sessionsRoute from "@/app/api/phone/sessions/route";
import * as standbyRoute from "@/app/api/phone/standby/route";
import { createOffer, revokePhone } from "@/server/phone/pairing";
import { call, createApiHarness, type ApiHarness } from "../support/pglite-db";

/**
 * End to end, the plan sync (phone step M3): the phone app's own sync code (the atlas-os-mobile
 * repository) against Atlas OS's real phone server over real HTTP, in front of the real API routes
 * and a throw-away database. Skipped without a checkout of the phone app (ATLAS_MOBILE_DIR,
 * default ../atlas-os-mobile with its dependencies installed).
 */
const mobileDir = resolve(process.env.ATLAS_MOBILE_DIR ?? "../atlas-os-mobile");
const present = existsSync(resolve(mobileDir, "src/sync/core.ts"));
const require = createRequire(import.meta.url);
const phoneServer = require("../../electron/phone-server.cjs");
const { standbyForward } = require("../../electron/phone-standby.cjs");

const load = (file: string) =>
  import(/* @vite-ignore */ pathToFileURL(resolve(mobileDir, file)).href);

describe.skipIf(!present)("the phone app syncs the plan from Atlas OS", () => {
  let h: ApiHarness;
  let user: string;
  let server: { stop(): Promise<void>; start(): Promise<void>; address: { port: number } | null };
  let syncOnce: (deps: any) => Promise<string>;
  let pairWithPc: (o: any, d: any) => Promise<any>;
  let parsePairingLink: (t: string) => any;

  beforeAll(async () => {
    h = await createApiHarness();
    process.env.ATLAS_STANDBY_SECRET = "standby-test-secret";
    syncOnce = (await load("src/sync/core.ts")).syncOnce;
    ({ pairWithPc, parsePairingLink } = await load("src/protocol/pairing.ts"));
  }, 60_000);
  afterAll(async () => {
    delete process.env.ATLAS_STANDBY_SECRET;
    await h.close();
  });
  afterEach(async () => {
    await server?.stop();
  });

  const ROUTES: Record<string, (req: Request) => Promise<Response>> = {
    "GET /api/phone/hello": helloRoute.GET as never,
    "POST /api/phone/pair": pairRoute.POST as never,
    "GET /api/phone/bundle": bundleRoute.GET as never,
    "POST /api/phone/sessions": sessionsRoute.POST as never,
  };
  const forward = async (
    method: string,
    path: string,
    init: { headers?: Record<string, string>; body?: string } = {},
  ) => {
    const route = path.split("?")[0]!;
    if (route === "/api/phone")
      return { status: 200, headers: {}, text: JSON.stringify({ phones: [{}], offer: {} }) };
    const handler = ROUTES[`${method} ${route}`];
    if (!handler) return { status: 404, headers: {}, text: "{}" };
    const res = await handler(
      new Request(`http://localhost${path}`, {
        method,
        headers: { ...(init.headers ?? {}), "x-test-user": user },
        body: init.body,
      }),
    );
    return { status: res.status, headers: Object.fromEntries(res.headers), text: await res.text() };
  };

  async function serve(handler: unknown): Promise<number> {
    await server?.stop();
    server = phoneServer.createPhoneServer({ forward: handler, port: 0, host: "127.0.0.1" });
    await server.start();
    return server.address!.port;
  }

  const make = async (type: string, title: string, details: object) => {
    const r = await call(objectsRoute.POST, "POST", "/api/objects", {
      user,
      body: { type, title, details },
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.id as string;
  };

  /** A project holding one task. */
  async function project(title: string, details: object) {
    const id = await make("project", title, details);
    const task = await make("task", `Tache ${title}`, {});
    const r = await call(edgesRoute.POST, "POST", "/api/edges", {
      user,
      body: { kind: "contains", from: id, to: task },
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return id;
  }

  const rank = async (id: string, planRank: number) => {
    const r = await call(objectRoute.PATCH, "PATCH", `/api/objects/${id}`, {
      user,
      id,
      body: { details: { planRank } },
    });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
  };

  /** A paired phone, with what it keeps in memory. */
  async function phone(port: number) {
    const offer = await createOffer(h.db, user, { hosts: ["127.0.0.1"] });
    const parsed = parsePairingLink(offer.uri);
    const paired = await pairWithPc(
      { ...parsed.offer, port },
      { name: "Pixel 8", nonce: randomBytes(16).toString("base64url"), now: Date.now, fetch },
    );
    expect(paired, JSON.stringify(paired)).toMatchObject({ ok: true });
    const mem = { pairing: paired.pairing, copy: null as any };
    const sync = () =>
      syncOnce({
        pairing: mem.pairing,
        network: async () => ({ local: true, ip: null }),
        fetch,
        now: Date.now,
        randomBytes: (n: number) => new Uint8Array(randomBytes(n)),
        readCopy: async () => mem.copy,
        writeCopy: async (c: unknown) => void (mem.copy = c),
        savePairing: async (p: unknown) => void (mem.pairing = p),
        stillPaired: () => true,
      });
    return { mem, sync };
  }

  /** The projects of the planned blocks, in the order they come. */
  const planned = (copy: { bundle: { days: { blocks: { title: string }[] }[] } }) =>
    copy.bundle.days.flatMap((d) => d.blocks.map((b) => b.title));

  it("follows the project order set on the PC, and never receives a locked project", async () => {
    user = h.newUser();
    const garden = await project("Jardin", { planRank: 1 });
    const kitchen = await project("Cuisine", { planRank: 2 });
    await project("Secret", { planRank: 3, locked: true });
    const { mem, sync } = await phone(await serve(forward));

    expect(await sync()).toBe("ok");
    expect(planned(mem.copy)).toEqual(["Tache Jardin", "Tache Cuisine"]);
    const first = mem.copy.rev;
    expect(await sync()).toBe("ok"); // 304: nothing changed
    expect(mem.copy.rev).toBe(first);

    await rank(kitchen, 1);
    await rank(garden, 2);
    expect(await sync()).toBe("ok");
    expect(planned(mem.copy)).toEqual(["Tache Cuisine", "Tache Jardin"]);
    expect(mem.copy.rev).not.toBe(first);
    expect(JSON.stringify(mem.copy)).not.toContain("Secret");

    // Settings › Phone › Remove.
    expect(await revokePhone(h.db, user, mem.pairing.device)).toBe(true);
    expect(await sync()).toBe("not_recognised");
  });

  it("syncs a plan with intensity and an unfinished task's note, whatever the phone's age", async () => {
    user = h.newUser();
    await make("task", "Poncer", {
      intensity: "heavy",
      resumeAfter: "2026-01-05",
      resumeNote: "Deuxieme couche",
      remainingEffort: 1,
    });
    const { mem, sync } = await phone(await serve(forward));
    expect(await sync()).toBe("ok");
    const block = mem.copy.bundle.days.flatMap((d: { blocks: object[] }) => d.blocks)[0];
    expect(block).toMatchObject({ intensity: "heavy", resume: true, note: "Deuxieme couche" });
  });

  it.skipIf(!existsSync(resolve(mobileDir, "src/sync/upload.ts")))(
    "hands its timed sessions to the PC, and keeps them while the PC is on standby",
    async () => {
      user = h.newUser();
      await project("Jardin", {});
      const { uploadSessions } = await load("src/sync/upload.ts");
      const { mem, sync } = await phone(await serve(forward));
      expect(await sync()).toBe("ok");
      let pending = [
        {
          id: "1765550000000.5",
          day: "2026-12-12",
          from: "14:00",
          to: "14:25",
          minutes: 25,
          projectId: null,
          task: "Tache Jardin",
        },
      ];
      const send = () =>
        uploadSessions({
          pairing: mem.pairing,
          pending: () => pending,
          sent: async (ids: string[]) =>
            void (pending = pending.filter((s) => !ids.includes(s.id))),
          fetch,
          now: Date.now,
          randomBytes: (n: number) => new Uint8Array(randomBytes(n)),
        });
      const standby = await (
        await standbyRoute.GET(
          new Request("http://localhost/api/phone/standby", {
            headers: { "x-test-user": user, "x-atlas-standby": "standby-test-secret" },
          }),
        )
      ).json();
      mem.pairing = {
        ...mem.pairing,
        port: await serve(standbyForward({ snapshot: standby })),
      };
      await send();
      expect(pending).toHaveLength(1);

      mem.pairing = { ...mem.pairing, port: await serve(forward) };
      await send();
      expect(pending).toHaveLength(0);
      const got = await call(sessionsRoute.GET, "GET", "/api/phone/sessions", { user });
      expect(got.body.sessions).toMatchObject([{ task: "Tache Jardin", minutes: 25 }]);
    },
  );

  it("syncs the same way from the PC's light standby", async () => {
    user = h.newUser();
    await project("Jardin", {});
    await project("Secret", { locked: true });
    const { mem, sync } = await phone(await serve(forward));
    const snapshot = await (
      await standbyRoute.GET(
        new Request("http://localhost/api/phone/standby", {
          headers: { "x-test-user": user, "x-atlas-standby": "standby-test-secret" },
        }),
      )
    ).json();
    // The window is closed: the same address now answers from memory.
    mem.pairing = { ...mem.pairing, port: await serve(standbyForward({ snapshot })) };

    expect(await sync()).toBe("ok");
    expect(planned(mem.copy)).toEqual(["Tache Jardin"]);
    expect(JSON.stringify(mem.copy)).not.toContain("Secret");
    expect(await sync()).toBe("ok"); // 304 from standby too
  });
});
