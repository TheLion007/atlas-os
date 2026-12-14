import { chacha20poly1305 } from "@noble/ciphers/chacha.js";
import { createHmac, hkdfSync, randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as objectRoute from "@/app/api/objects/[id]/route";
import * as objectsRoute from "@/app/api/objects/route";
import * as edgesRoute from "@/app/api/edges/route";
import * as unfinishedRoute from "@/app/api/phone/unfinished/route";
import { planRequestFrom } from "@/server/planning";
import { openEnvelope, pairingProof } from "@/server/phone/envelope";
import { completePairing, createOffer } from "@/server/phone/pairing";
import { requestSignature, servePhone } from "@/server/phone/serve";
import { windowSessions } from "@/server/phone/window-sessions";
import { call, createApiHarness, type ApiHarness } from "../support/pglite-db";

let h: ApiHarness;
let user: string;
let device: string;
let key: Buffer;
let task: string;
let project: string;
let dir: string;

const create = async (type: string, title: string, details: object = {}) => {
  const r = await call(objectsRoute.POST as never, "POST", "/api/objects", {
    user,
    body: { type, title, status: "active", details },
  });
  return r.body.id as string;
};
const read = async (id: string) =>
  (await call(objectRoute.GET as never, "GET", `/api/objects/${id}`, { user, id })).body.details;

beforeAll(async () => {
  h = await createApiHarness();
  user = h.newUser();
  project = await create("project", "House");
  task = await create("task", "Sand the floor", { effort: 3 });
  await call(edgesRoute.POST as never, "POST", "/api/edges", {
    user,
    body: { kind: "contains", from: project, to: task },
  });
  const offer = await createOffer(h.db, user, { hosts: ["127.0.0.1"] });
  key = Buffer.from(new URL(offer.uri).searchParams.get("key")!, "base64url");
  device = offer.device;
  const nonce = randomBytes(16).toString("base64url");
  await completePairing(h.db, user, {
    device,
    name: "Pixel",
    nonce,
    proof: pairingProof(key, device, nonce),
  });
  dir = await mkdtemp(path.join(tmpdir(), "atlas-unfinished-"));
}, 60_000);

afterAll(async () => {
  delete process.env.ATLAS_DATA_ROOT;
  await rm(dir, { recursive: true, force: true });
  await h.close();
});

let count = 0;
/** What the phone does: seals one entry and signs the request. */
async function send(more: object, opts: { what?: "sessions" | "unfinished" } = {}) {
  const entry = {
    id: `${Date.now()}.${++count}`,
    taskId: task,
    title: "Sand the floor",
    note: "second coat next",
    minutes: 90,
    madeAt: Date.now(),
    day: "2026-12-14",
    time: "18:30",
    lang: "en",
    base: { note: "", minutes: null },
    ...more,
  };
  const time = String(Date.now());
  const nonce = randomBytes(16).toString("base64url");
  const iv = randomBytes(12);
  const up = Buffer.from(hkdfSync("sha256", key, Buffer.alloc(0), "atlas-phone/1 up", 32));
  const aad = Buffer.from(`atlas-phone-unfinished/1|${device}|${time}|${nonce}`);
  const sealed = chacha20poly1305(up, iv, aad).encrypt(
    Buffer.from(JSON.stringify({ entries: [entry] })),
  );
  const response = await (unfinishedRoute.POST as unknown as (r: Request) => Promise<Response>)(
    new Request("http://localhost/api/phone/unfinished", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-test-user": user,
        "x-atlas-device": device,
        "x-atlas-time": time,
        "x-atlas-nonce": nonce,
        "x-atlas-sig": requestSignature(key, device, time, nonce, opts.what ?? "unfinished"),
      },
      body: JSON.stringify({
        format: "atlas-phone-unfinished/1",
        nonce: iv.toString("base64url"),
        ciphertext: Buffer.from(sealed).toString("base64url"),
      }),
    }),
  );
  const res = { status: response.status, body: await response.json() };
  const proof = createHmac("sha256", up)
    .update(`atlas-ack/1|${nonce}|${entry.id}`)
    .digest("base64url");
  return { res, entry, proof };
}

const journal = async () =>
  (await call(unfinishedRoute.GET as never, "GET", "/api/phone/unfinished", { user })).body.entries;

describe("“Not finished” from a paired phone", () => {
  it("is applied to the task, kept in the journal and answered with a proof", async () => {
    const { res, entry, proof } = await send({});
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ids: [entry.id], proof });
    expect(await read(task)).toMatchObject({
      resumeNote: "second coat next",
      remainingEffort: 1.5,
      resumeAfter: "2026-12-14",
    });
    expect((await journal()).at(-1)).toMatchObject({ outcome: "applied", minutes: 90 });

    // Sent again (the answer was lost): acknowledged, nothing changes.
    await call(objectRoute.PATCH as never, "PATCH", `/api/objects/${task}`, {
      user,
      id: task,
      body: { details: { resumeNote: "changed on the PC" } },
    });
    const again = await send({ id: entry.id });
    expect(again.res.status).toBe(200);
    expect((await read(task)).resumeNote).toBe("changed on the PC");
    expect(await journal()).toHaveLength(1);
  });

  it("keeps both when the PC changed it in between", async () => {
    const { res } = await send({
      note: "from the phone",
      base: { note: "second coat next", minutes: 90 },
      madeAt: Date.now() + 60_000,
    });
    expect(res.status).toBe(200);
    const d = await read(task);
    expect(d.resumeNote).toContain("from the phone");
    expect(d.resumeNote).toContain("changed on the PC");
  });

  it("does not reopen a finished task, and keeps the note of a task that is gone", async () => {
    await call(objectRoute.PATCH as never, "PATCH", `/api/objects/${task}`, {
      user,
      id: task,
      body: { status: "done" },
    });
    await send({ note: "after it was done" });
    expect((await read(task)).resumeNote).toContain("after it was done");
    expect((await journal()).at(-1).outcome).toBe("closed");
    await send({ taskId: "99999999-9999-4999-8999-999999999999", note: "nowhere to go" });
    expect((await journal()).at(-1)).toMatchObject({
      outcome: "missing",
      note: "nowhere to go",
    });
  });

  it("takes a long note whole", async () => {
    const note = "é".repeat(6_000);
    expect((await send({ note, base: { note, minutes: 90 } })).res.status).toBe(200);
    expect((await journal()).at(-1).note).toHaveLength(6_000);
  });

  it("refuses a signature made for something else", async () => {
    expect((await send({}, { what: "sessions" })).res.status).toBe(404);
  });

  it("gives the phone the figures to start from, the window's sessions included", async () => {
    await call(objectRoute.PATCH as never, "PATCH", `/api/objects/${task}`, {
      user,
      id: task,
      body: { status: "active" },
    });
    const today = new Date().toISOString().slice(0, 10);
    const session = {
      id: "1797000000000",
      day: today,
      from: "09:00",
      to: "09:40",
      minutes: 40,
      projectId: project,
      task: "Sand the floor",
    };
    await writeFile(
      path.join(dir, "preferences.json"),
      JSON.stringify({
        savedAt: today,
        keys: { "atlas-timer": JSON.stringify({ state: { sessions: [session, { bad: 1 }] } }) },
      }),
    );
    process.env.ATLAS_DATA_ROOT = dir;
    expect(await windowSessions()).toEqual([session]);
    expect(await windowSessions(path.join(dir, "nowhere"))).toEqual([]);

    const time = String(Date.now());
    const nonce = randomBytes(16).toString("base64url");
    const served = await servePhone(
      h.db,
      user,
      { device, time, nonce, sig: requestSignature(key, device, time, nonce) },
      planRequestFrom(new URLSearchParams()),
      { colorOf: () => "#123456" },
    );
    if (served.status !== 200) throw new Error("expected a bundle");
    const bundle = openEnvelope(served.envelope, key, device);
    expect(bundle.tasks![task]).toMatchObject({
      intensity: "medium",
      effort: 180,
      sessions: [["1797000000000", 40]],
      since: today,
    });
    expect(bundle.tasks![task]!.left).toBeGreaterThan(0);
  });
});
