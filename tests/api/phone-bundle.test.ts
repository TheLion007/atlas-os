import { createCipheriv } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as collection from "@/app/api/objects/route";
import * as edgesRoute from "@/app/api/edges/route";
import { projectColor } from "@/design/palette";
import { validateBundle, type PhoneBundle } from "@/domain/phone-bundle";
import { loadPhoneBundle } from "@/server/phone/bundle";
import {
  ENVELOPE_FORMAT,
  EnvelopeError,
  newDeviceKey,
  openEnvelope,
  revisionOf,
  sealBundle,
} from "@/server/phone/envelope";
import { planIcs, planRequestFrom } from "@/server/planning";
import { call, createApiHarness, type ApiHarness } from "../support/pglite-db";

/**
 * Part 2, step P1: the bundle a phone receives and its encryption. Throw-away database only.
 * The test vectors in docs/phone-bundle/vectors-v1.json are the contract with the phone app's
 * repository: both must produce and open exactly these bytes.
 */

let h: ApiHarness;
beforeAll(async () => {
  h = await createApiHarness();
}, 60_000);
afterAll(async () => {
  await h.close();
});

const NOW = new Date("2026-12-07T08:00:00.000Z");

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

async function bundleFor(user: string): Promise<PhoneBundle> {
  return loadPhoneBundle(
    h.db,
    user,
    planRequestFrom(new URLSearchParams("today=2026-12-07&offset=60")),
    {
      now: NOW,
      colorOf: projectColor,
    },
  );
}

describe("the bundle from the database", () => {
  it("is a valid bundle without any locked project, sub-project, content or link", async () => {
    const user = h.newUser();
    const home = await make(user, "project", "Maison", { planRank: 2 });
    const paint = await make(user, "task", "Peindre la cuisine", { due: "2026-12-09" });
    await link(user, "contains", home, paint);
    const vault = await make(user, "project", "Coffre", { planRank: 1, locked: true });
    const sub = await make(user, "sub_project", "Sous-coffre");
    await link(user, "contains", vault, sub);
    const t = await make(user, "task", "Tâche cachée", { due: "2026-12-08" });
    await link(user, "contains", sub, t);
    const ev = await make(user, "event", "Rendez-vous discret", {
      startsAt: "2026-12-08T10:00:00.000Z",
    });
    await link(user, "references", ev, vault);
    await link(user, "references", home, vault);

    const b = await bundleFor(user);
    expect(validateBundle(b).ok).toBe(true);
    const text = JSON.stringify(b);
    expect(text).toContain("Peindre la cuisine");
    for (const w of [
      "Coffre",
      "Sous-coffre",
      "Tâche cachée",
      "Rendez-vous discret",
      vault,
      sub,
      t,
      ev,
    ])
      expect(text).not.toContain(w);
    expect(b.projects).toEqual([
      { id: home, title: "Maison", color: expect.stringMatching(/^#[0-9a-f]{6}$/i) },
    ]);
    // And it survives sealing and opening unchanged.
    const key = newDeviceKey();
    expect(openEnvelope(sealBundle(b, { device: "p1", key }), key, "p1")).toEqual(b);
  });
});

describe("the envelope", () => {
  const sample = async () => {
    const user = h.newUser();
    const p = await make(user, "project", "Maison");
    const x = await make(user, "task", "Peindre");
    await link(user, "contains", p, x);
    return bundleFor(user);
  };

  it("hides the content and opens only with the right key, for the right phone", async () => {
    const b = await sample();
    const key = newDeviceKey();
    const env = sealBundle(b, { device: "phone-a", key });
    expect(env.format).toBe(ENVELOPE_FORMAT);
    expect(JSON.stringify(env)).not.toContain("Peindre");
    expect(() => openEnvelope(env, newDeviceKey(), "phone-a")).toThrow(EnvelopeError);
    expect(() => openEnvelope(env, key, "phone-b")).toThrow(/another phone/);
    expect(() => openEnvelope({ ...env, format: "x" }, key, "phone-a")).toThrow(/envelope/);
  });

  it("detects any change: content, revision tag or device", async () => {
    const b = await sample();
    const key = newDeviceKey();
    const env = sealBundle(b, { device: "phone-a", key });
    const bytes = Buffer.from(env.ciphertext, "base64url");
    bytes[3] = bytes[3]! ^ 1;
    const flip = { ...env, ciphertext: bytes.toString("base64url") };
    const codeOf = (e: unknown) => {
      try {
        openEnvelope(e, key, "phone-a");
        return "opened";
      } catch (err) {
        return (err as EnvelopeError).code;
      }
    };
    expect(codeOf(flip)).toBe("tampered");
    expect(codeOf({ ...env, rev: "AAAAAAAAAAAAAAAAAAAAAA" })).toBe("tampered");
  });

  it("uses a new nonce each time, and the same revision while the content is the same", async () => {
    const b = await sample();
    const key = newDeviceKey();
    const one = sealBundle(b, { device: "d", key });
    const two = sealBundle({ ...b, generatedAt: "2026-12-07T10:00:00.000Z" }, { device: "d", key });
    expect(one.nonce).not.toBe(two.nonce);
    expect(one.ciphertext).not.toBe(two.ciphertext);
    expect(one.rev).toBe(two.rev);
    const changed = { ...b, today: "2026-12-08" };
    expect(revisionOf(key, changed)).not.toBe(one.rev);
    // The revision tag depends on the key: it says nothing about the content to someone else.
    expect(revisionOf(newDeviceKey(), b)).not.toBe(one.rev);
  });

  it("is standard ChaCha20-Poly1305 (RFC 8439, section 2.8.2 test vector)", () => {
    const key = Buffer.from(
      "808182838485868788898a8b8c8d8e8f909192939495969798999a9b9c9d9e9f",
      "hex",
    );
    const nonce = Buffer.from("070000004041424344454647", "hex");
    const aad = Buffer.from("50515253c0c1c2c3c4c5c6c7", "hex");
    const text =
      "Ladies and Gentlemen of the class of '99: If I could offer you only one tip for the future, sunscreen would be it.";
    const c = createCipheriv("chacha20-poly1305", key, nonce, { authTagLength: 16 });
    c.setAAD(aad, { plaintextLength: Buffer.byteLength(text) });
    const out = Buffer.concat([c.update(text, "utf8"), c.final()]);
    expect(out.subarray(0, 16).toString("hex")).toBe("d31a8d34648e60db7b86afbc53ef7ec2");
    expect(c.getAuthTag().toString("hex")).toBe("1ae10b594f09e26a7e902ecbd0600691");
  });
});

describe("test vectors (the contract with the phone app)", () => {
  const file = join(process.cwd(), "docs", "phone-bundle", "vectors-v1.json");
  const key = Buffer.from(Array.from({ length: 32 }, (_, i) => i));
  const nonce = Buffer.from(Array.from({ length: 12 }, (_, i) => 0xa0 + i));
  const device = "phone-test-1";
  const bundle: PhoneBundle = {
    format: "atlas-phone-bundle/1",
    generatedAt: "2026-12-07T08:00:00.000Z",
    today: "2026-12-07",
    from: "2026-12-07",
    to: "2026-12-08",
    settings: { dailyMinutes: 240, dayStart: "09:00", workDays: [0, 1, 2, 3, 4] },
    projects: [{ id: "p-1", title: "Maison é ✓", color: "#5b6cf0" }],
    days: [
      {
        day: "2026-12-07",
        capacity: 240,
        minutes: 90,
        blocks: [
          {
            taskId: "t-1",
            title: "Peindre la cuisine",
            projectId: "p-1",
            start: "09:00",
            minutes: 90,
            part: 1,
            due: "2026-12-08",
            reason: "deadline",
            late: false,
          },
        ],
      },
      { day: "2026-12-08", capacity: 240, minutes: 0, blocks: [] },
    ],
    items: [
      {
        id: "t-1",
        kind: "due",
        title: "Peindre la cuisine",
        day: "2026-12-08",
        time: null,
        projectId: "p-1",
      },
    ],
  };

  it("seals and opens exactly the published bytes", () => {
    const env = sealBundle(bundle, { device, key, nonce });
    const vectors = {
      description:
        "atlas-phone-envelope/1 test vector. key, nonce: base64url. The phone app must open `envelope` with `key` and `device` and get `bundle` back, and compute `envelope.rev` from `bundle`.",
      key: key.toString("base64url"),
      nonce: nonce.toString("base64url"),
      device,
      bundle,
      envelope: env,
    };
    if (process.env.UPDATE_PHONE_VECTORS === "1")
      writeFileSync(file, `${JSON.stringify(vectors, null, 2)}\n`);
    const published = JSON.parse(readFileSync(file, "utf8")) as typeof vectors;
    expect(published.envelope).toEqual(env);
    expect(published.bundle).toEqual(bundle);
    expect(
      openEnvelope(published.envelope, Buffer.from(published.key, "base64url"), published.device),
    ).toEqual(bundle);
  });
});

describe("a task left unfinished", () => {
  it("sends its note to the phone and the .ics file, never from a locked project", async () => {
    const user = h.newUser();
    const left = { resumeAfter: "2026-12-07", remainingEffort: 1.5, intensity: "heavy" };
    const home = await make(user, "project", "Maison");
    const open = await make(user, "task", "Peindre", {
      ...left,
      resumeNote: "Finir le plafond",
    });
    await link(user, "contains", home, open);
    const vault = await make(user, "project", "Coffre", { locked: true });
    const hidden = await make(user, "task", "Tâche cachée", {
      ...left,
      resumeNote: "Code du coffre",
    });
    await link(user, "contains", vault, hidden);

    const bundle = await bundleFor(user);
    expect(validateBundle(bundle)).toMatchObject({ ok: true });
    const blocks = bundle.days.flatMap((d) => d.blocks);
    expect(blocks).toEqual([
      expect.objectContaining({
        title: "Peindre",
        minutes: 90,
        resume: true,
        note: "Finir le plafond",
        intensity: "heavy",
      }),
    ]);
    // Older phones know only these reasons: a resumed task must not invent another.
    expect(["overdue", "due", "deadline", "priority"]).toContain(blocks[0]?.reason);
    expect(JSON.stringify(bundle)).not.toMatch(/Coffre|cachée|Code du coffre/);

    const request = planRequestFrom(new URLSearchParams("today=2026-12-07&lang=fr"));
    const ics = (await planIcs(h.db, user, request, NOW)).replaceAll("\r\n ", "");
    expect(ics).toContain("Reprise : Finir le plafond");
    expect(ics).not.toMatch(/Coffre|cachée|Code du coffre/);
  });
});
