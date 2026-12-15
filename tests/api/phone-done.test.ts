import { chacha20poly1305 } from "@noble/ciphers/chacha.js";
import { createHmac, hkdfSync, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as objectRoute from "@/app/api/objects/[id]/route";
import * as objectsRoute from "@/app/api/objects/route";
import * as edgesRoute from "@/app/api/edges/route";
import * as doneRoute from "@/app/api/phone/done/route";
import { projectColor } from "@/design/palette";
import { loadPhoneBundle } from "@/server/phone/bundle";
import { pairingProof } from "@/server/phone/envelope";
import { completePairing, createOffer } from "@/server/phone/pairing";
import { requestSignature } from "@/server/phone/serve";
import { planRequestFrom } from "@/server/planning";
import { call, createApiHarness, type ApiHarness } from "../support/pglite-db";

/** "Done" from a paired phone, and the day's done tasks in the bundle. Throw-away database. */
let h: ApiHarness;
let user: string;
let device: string;
let key: Buffer;
let task: string;
let project: string;

const create = async (type: string, title: string, details: object = {}) => {
  const r = await call(objectsRoute.POST as never, "POST", "/api/objects", {
    user,
    body: { type, title, status: "active", details },
  });
  return r.body.id as string;
};
const status = async (id: string) =>
  (await call(objectRoute.GET as never, "GET", `/api/objects/${id}`, { user, id })).body.status;
const link = (from: string, to: string) =>
  call(edgesRoute.POST as never, "POST", "/api/edges", {
    user,
    body: { kind: "contains", from, to },
  });

beforeAll(async () => {
  h = await createApiHarness();
  user = h.newUser();
  project = await create("project", "House");
  task = await create("task", "Sand the floor", { effort: 1.5 });
  await link(project, task);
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
}, 60_000);

afterAll(async () => {
  await h.close();
});

let count = 0;
async function send(more: object = {}, sig = true) {
  const entry = {
    id: `${Date.now()}.${++count}`,
    taskId: task,
    title: "Sand the floor",
    madeAt: Date.now(),
    day: "2026-12-15",
    time: "10:30",
    lang: "en",
    ...more,
  };
  const time = String(Date.now());
  const nonce = randomBytes(16).toString("base64url");
  const iv = randomBytes(12);
  const up = Buffer.from(hkdfSync("sha256", key, Buffer.alloc(0), "atlas-phone/1 up", 32));
  const aad = Buffer.from(`atlas-phone-done/1|${device}|${time}|${nonce}`);
  const sealed = chacha20poly1305(up, iv, aad).encrypt(
    Buffer.from(JSON.stringify({ entries: [entry] })),
  );
  const response = await (doneRoute.POST as unknown as (r: Request) => Promise<Response>)(
    new Request("http://localhost/api/phone/done", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-test-user": user,
        "x-atlas-device": device,
        "x-atlas-time": time,
        "x-atlas-nonce": nonce,
        "x-atlas-sig": sig ? requestSignature(key, device, time, nonce, "done") : "bad",
      },
      body: JSON.stringify({
        format: "atlas-phone-done/1",
        nonce: iv.toString("base64url"),
        ciphertext: Buffer.from(sealed).toString("base64url"),
      }),
    }),
  );
  const proof = createHmac("sha256", up)
    .update(`atlas-ack/1|${nonce}|${entry.id}`)
    .digest("base64url");
  return { status: response.status, body: await response.json(), entry, proof };
}

const bundle = () => {
  const today = new Date().toISOString().slice(0, 10);
  return loadPhoneBundle(
    h.db,
    user,
    planRequestFrom(new URLSearchParams(`today=${today}&offset=0`)),
    {
      now: new Date(),
      colorOf: projectColor,
    },
  );
};

describe("“Done” from a paired phone", () => {
  it("answers 404 to a wrong signature and changes nothing", async () => {
    expect((await send({}, false)).status).toBe(404);
    expect(await status(task)).toBe("active");
  });

  it("closes the task, answers with a proof, and is harmless when sent again", async () => {
    expect((await bundle()).done).toEqual([]);
    const first = await send();
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ ids: [first.entry.id], proof: first.proof });
    expect(await status(task)).toBe("done");
    const again = await send({ id: first.entry.id });
    expect(again.status).toBe(200);
    expect(await status(task)).toBe("done");
  });

  it("keeps the finished task in the bundle of the day, with what was planned", async () => {
    const b = await bundle();
    expect(b.done).toHaveLength(1);
    expect(b.done![0]).toMatchObject({
      taskId: task,
      title: "Sand the floor",
      projectId: project,
      minutes: 90,
      worked: 0,
      intensity: "medium",
    });
    // The plan itself no longer holds it.
    expect(b.days.flatMap((d) => d.blocks).some((x) => x.taskId === task)).toBe(false);
    expect(b.projects.map((p) => p.id)).toContain(project);
  });

  it("files an unknown task as missing, without error", async () => {
    const r = await send({ taskId: "00000000-0000-4000-8000-000000000000" });
    expect(r.status).toBe(200);
  });

  it("never lists a task of a locked project", async () => {
    const vault = await create("project", "Vault", { locked: true });
    const secret = await create("task", "Secret", { effort: 1 });
    await link(vault, secret);
    expect((await send({ taskId: secret, title: "Secret" })).status).toBe(200);
    expect(await status(secret)).toBe("done");
    const b = await bundle();
    expect(JSON.stringify(b)).not.toContain("Secret");
    expect(JSON.stringify(b)).not.toContain(vault);
  });
});
