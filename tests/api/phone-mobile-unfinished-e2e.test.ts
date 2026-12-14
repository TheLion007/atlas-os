import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path, { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as standbyRoute from "@/app/api/phone/standby/route";
import { localIsoDate } from "@/lib/today";
import { call, createApiHarness, type ApiHarness } from "../support/pglite-db";
import { phoneForward, seed, type Seed } from "../support/phone-forward";

/**
 * "Not finished", end to end: the phone app's own code (the atlas-os-mobile repository) against
 * Atlas OS's real phone server over real HTTP, the real API routes, a throw-away database and a
 * throw-away data folder. Skipped without a checkout of the phone app that has the feature.
 */
const mobileDir = resolve(process.env.ATLAS_MOBILE_DIR ?? "../atlas-os-mobile");
const present = existsSync(resolve(mobileDir, "src/unfinished/core.ts"));
const require = createRequire(import.meta.url);
const phoneServer = require("../../electron/phone-server.cjs");
const { standbyForward } = require("../../electron/phone-standby.cjs");
const load = (file: string) =>
  import(/* @vite-ignore */ pathToFileURL(resolve(mobileDir, file)).href);

describe.skipIf(!present)("“Not finished” from the phone app to Atlas OS", () => {
  let h: ApiHarness;
  let user: string;
  let made: Seed;
  let dir: string;
  let server: { stop(): Promise<void>; start(): Promise<void>; address: { port: number } | null };
  let core: any;
  let syncOnce: (deps: any) => Promise<string>;
  let uploadSessions: (deps: any) => Promise<void>;
  const mem = { pairing: null as any, copy: null as any };
  let queue: any[] = [];

  const serve = async (handler: unknown) => {
    await server?.stop();
    server = phoneServer.createPhoneServer({ forward: handler, port: 0, host: "127.0.0.1" });
    await server.start();
    mem.pairing = mem.pairing && { ...mem.pairing, port: server.address!.port };
    return server.address!.port;
  };
  const online = () => serve(phoneForward(() => user));
  /** Airplane mode: nothing answers. */
  const offline = () => server.stop();

  const random = (n: number) => new Uint8Array(randomBytes(n));
  const sync = () =>
    syncOnce({
      pairing: mem.pairing,
      network: async () => ({ local: true, ip: null }),
      fetch,
      now: Date.now,
      randomBytes: random,
      readCopy: async () => mem.copy,
      writeCopy: async (c: unknown) => void (mem.copy = c),
      savePairing: async (p: unknown) => void (mem.pairing = p),
      stillPaired: () => true,
      timeoutMs: 2000,
      scanTimeoutMs: 100,
    });
  const send = () =>
    core.sendWaiting({
      pairing: mem.pairing,
      queue: () => queue,
      sent: async (id: string) => void (queue = queue.filter((e) => e.id !== id)),
      fetch,
      now: Date.now,
      randomBytes: random,
      timeoutMs: 2000,
    }) as Promise<number>;

  const blocks = () => mem.copy.bundle.days.flatMap((d: any) => d.blocks) as any[];
  const mark = (note: string, minutes: number) => {
    queue = core.enqueue(queue, {
      pcId: mem.pairing.pcId,
      taskId: made.task,
      title: "Fiches produits",
      note,
      minutes,
      task: mem.copy.bundle.tasks[made.task],
      lang: "fr",
      now: Date.now(),
      random: Math.random(),
    });
    // What the phone writes on disk and reads back after being closed.
    queue = JSON.parse(JSON.stringify(queue));
  };

  beforeAll(async () => {
    h = await createApiHarness();
    process.env.ATLAS_STANDBY_SECRET = "standby-test-secret";
    dir = await mkdtemp(path.join(tmpdir(), "atlas-unfinished-e2e-"));
    process.env.ATLAS_DATA_ROOT = dir;
    core = await load("src/unfinished/core.ts");
    ({ syncOnce } = await load("src/sync/core.ts"));
    ({ uploadSessions } = await load("src/sync/upload.ts"));
    const { pairWithPc, parsePairingLink } = await load("src/protocol/pairing.ts");

    user = h.newUser();
    made = await seed(user);
    await writeFile(
      path.join(dir, "preferences.json"),
      JSON.stringify({
        keys: {
          "atlas-timer": JSON.stringify({
            state: {
              sessions: [
                {
                  id: "1797000000000",
                  day: localIsoDate(),
                  from: "08:00",
                  to: "08:30",
                  minutes: 30,
                  projectId: made.project,
                  task: "Fiches produits",
                },
              ],
            },
          }),
        },
      }),
    );
    const { createOffer } = await import("@/server/phone/pairing");
    // The phone server only listens once there is a code to scan or a paired phone.
    const offer = await createOffer(h.db, user, { hosts: ["127.0.0.1"] });
    const port = await online();
    const paired = await pairWithPc(
      { ...parsePairingLink(offer.uri).offer, port },
      { name: "Pixel", nonce: randomBytes(16).toString("base64url"), now: Date.now, fetch },
    );
    expect(paired, JSON.stringify(paired)).toMatchObject({ ok: true });
    mem.pairing = paired.pairing;
  }, 90_000);

  afterAll(async () => {
    await server?.stop();
    delete process.env.ATLAS_STANDBY_SECRET;
    delete process.env.ATLAS_DATA_ROOT;
    await rm(dir, { recursive: true, force: true });
    await h.close();
  });

  it("never receives anything of a locked project", async () => {
    expect(await sync()).toBe("ok");
    expect(JSON.stringify(mem.copy)).not.toMatch(/SECRET/i);
    expect(Object.keys(mem.copy.bundle.tasks)).toContain(made.task);
    expect(Object.keys(mem.copy.bundle.tasks)).not.toContain(made.secretTask);
  });

  it("proposes the effort less the time the PC and the phone measured", () => {
    const task = mem.copy.bundle.tasks[made.task];
    const local = [
      // Already counted by the PC: once only.
      {
        id: "1797000000000",
        day: localIsoDate(),
        task: "Fiches produits",
        projectId: made.project,
        minutes: 30,
      },
      {
        id: "1797000000001.5",
        day: localIsoDate(),
        task: "Fiches produits",
        projectId: made.project,
        minutes: 15,
      },
    ];
    const measured = core.measuredMinutes(
      task,
      { title: "Fiches produits", projectId: made.project },
      local,
    );
    expect(measured).toBe(45);
    expect(core.proposedMinutes(task, measured)).toBe(75);
  });

  it("keeps the note and the sessions through airplane mode, then hands both over once", async () => {
    let sessions = [
      {
        id: "1797000000002.5",
        day: localIsoDate(),
        from: "09:00",
        to: "09:20",
        minutes: 20,
        projectId: made.project,
        task: "Fiches produits",
      },
    ];
    const upload = () =>
      uploadSessions({
        pairing: mem.pairing,
        pending: () => sessions,
        sent: async (ids: string[]) =>
          void (sessions = sessions.filter((s) => !ids.includes(s.id))),
        fetch,
        now: Date.now,
        randomBytes: random,
        timeoutMs: 2000,
      });
    await offline();
    mark("Il reste les photos", 75);
    expect(await sync()).toBe("unreachable");
    await upload();
    expect(await send()).toBe(0);
    expect(queue).toHaveLength(1);
    expect(sessions).toHaveLength(1);

    await online();
    expect(await sync()).toBe("ok");
    await upload();
    const entry = queue[0];
    expect(await send()).toBe(1);
    expect(queue).toHaveLength(0);
    expect(sessions).toHaveLength(0);
    expect(await made.details()).toMatchObject({
      resumeNote: "Il reste les photos",
      remainingEffort: 1.25,
      resumeAfter: localIsoDate(),
    });
    // The answer lost on the way back: sent again, nothing doubles.
    queue = [entry];
    expect(await send()).toBe(1);
    expect(await made.journal()).toMatchObject([{ outcome: "applied", minutes: 75 }]);
    expect((await made.sessions()).map((s) => s.minutes)).toEqual([20]);

    // Planned again from the next working day, with the note.
    expect(await sync()).toBe("ok");
    const again = blocks().find((b) => b.taskId === made.task);
    expect(again).toMatchObject({ resume: true, note: "Il reste les photos" });
    const day = mem.copy.bundle.days.find((d: any) =>
      d.blocks.some((b: any) => b.taskId === made.task),
    );
    expect(day.day > localIsoDate()).toBe(true);
  });

  it("keeps it while the PC is on standby or too old to take it", async () => {
    await online();
    expect(await sync()).toBe("ok");
    mark("Attente", 60);
    const snapshot = await (
      await standbyRoute.GET(
        new Request("http://localhost/api/phone/standby", {
          headers: { "x-test-user": user, "x-atlas-standby": "standby-test-secret" },
        }),
      )
    ).json();
    await serve(standbyForward({ snapshot }));
    expect(await send()).toBe(0);
    await serve(phoneForward(() => user, { without: ["POST /api/phone/unfinished"] }));
    expect(await send()).toBe(0);
    expect(queue).toHaveLength(1);
    await online();
    expect(await send()).toBe(1);
  });

  it("keeps both notes and both times when the PC changed the task meanwhile", async () => {
    await online();
    expect(await sync()).toBe("ok");
    await offline();
    mark("Depuis le téléphone", 45);
    await made.patch({ details: { resumeNote: "Depuis le PC", remainingEffort: 3 } });
    await online();
    expect(await send()).toBe(1);
    const d = await made.details();
    expect(d.resumeNote).toContain("Depuis le téléphone");
    expect(d.resumeNote).toContain("Depuis le PC");
    expect((await made.journal()).at(-1)).toMatchObject({
      outcome: "merged",
      note: "Depuis le téléphone",
    });
  });

  it("does not reopen a task finished on the PC, and still files the note", async () => {
    await online();
    expect(await sync()).toBe("ok");
    mark("Trop tard", 30);
    await made.patch({ status: "done" });
    expect(await send()).toBe(1);
    expect((await made.details()).resumeNote).toContain("Trop tard");
    expect((await made.journal()).at(-1)).toMatchObject({ outcome: "closed" });
    const object = await call(made.get, "GET", `/api/objects/${made.task}`, {
      user,
      id: made.task,
    });
    expect(object.body.status).toBe("done");
  });
});
