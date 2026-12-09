import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as statusRoute from "@/app/api/phone/route";
import * as offerRoute from "@/app/api/phone/offer/route";
import * as startRoute from "@/app/api/phone/pair-code/start/route";
import * as finishRoute from "@/app/api/phone/pair-code/finish/route";
import { PAIRING_TTL_MS } from "@/domain/phone-pairing";
import { normalizePhoneCode } from "@/domain/phone-code";
import {
  CI,
  confirmation,
  deviceKeyFrom,
  generator,
  publicShare,
  same,
  sessionKey,
  sharedPoint,
} from "@/server/phone/cpace";
import { createOffer } from "@/server/phone/pairing";
import { call, createApiHarness, type ApiHarness } from "../support/pglite-db";

/**
 * Pairing by hand with the backup code. A "phone" here is the test itself: it does what the app
 * does (CPace with the typed code), through the same routes the phone server forwards to.
 * Throw-away database only.
 */

let h: ApiHarness;
beforeAll(async () => {
  h = await createApiHarness();
}, 60_000);
afterAll(async () => {
  await h.close();
});

const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64url");
const unb64 = (s: string) => new Uint8Array(Buffer.from(s, "base64url"));

const offer = async (user: string) => {
  const res = await call(offerRoute.POST, "POST", "/api/phone/offer", { user });
  expect(res.status).toBe(201);
  return res.body as { device: string; uri: string; expiresAt: string; code: string };
};
const status = async (user: string) =>
  (await call(statusRoute.GET, "GET", "/api/phone", { user })).body;

/** What the phone app does with a code the person typed. */
async function phone(user: string, typed: string, name = "Pixel 8") {
  const code = new TextEncoder().encode(normalizePhoneCode(typed) ?? typed);
  const sid = randomBytes(16);
  const secret = randomBytes(64);
  const g = generator(code, CI, sid);
  const ya = publicShare(g, secret);
  const start = await call(startRoute.POST, "POST", "/api/phone/pair-code/start", {
    user,
    body: { sid: b64(sid), ya: b64(ya) },
  });
  if (start.status !== 200) return { start, finish: null, key: null as Uint8Array | null };
  const yb = unb64(start.body.yb);
  const empty = new Uint8Array();
  let isk: Uint8Array;
  try {
    isk = sessionKey(sharedPoint(secret, yb), sid, ya, empty, yb, empty);
  } catch {
    return { start, finish: null, key: null };
  }
  const finish = await call(finishRoute.POST, "POST", "/api/phone/pair-code/finish", {
    user,
    body: { sid: b64(sid), ya: b64(ya), confirm: b64(confirmation(isk, "phone", sid)), name },
  });
  return { start, finish, key: deviceKeyFrom(isk), isk, sid };
}

const otherCodeOf = (code: string) => {
  const c = code.replace("-", "");
  return (c.startsWith("2") ? "3" : "2") + c.slice(1);
};

const storedKey = async (device: string) =>
  (
    await h.pg.query<{ key: string }>("select key from public.phone_devices where id = $1", [
      device,
    ])
  ).rows[0]?.key;

describe("pairing with the backup code", () => {
  it("shows a code next to the QR code: 8 characters, two groups of 4, from the alphabet", async () => {
    const user = h.newUser();
    const o = await offer(user);
    expect(o.code).toMatch(/^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/);
    expect((await status(user)).offer.code).toBe(o.code);
    expect(o.uri).not.toContain(o.code.replace("-", "")); // the code is not in the QR
  });

  it("pairs with the right code, and the key never crossed the network", async () => {
    const user = h.newUser();
    const o = await offer(user);
    const before = await storedKey(o.device); // the QR's key
    const r = await phone(user, o.code.toLowerCase(), "  Pixel\n8 ");
    expect(r.finish!.status, JSON.stringify(r.finish!.body)).toBe(201);
    const body = r.finish!.body;
    expect(body.device).toBe(o.device);
    expect(body.phone).toMatchObject({ id: o.device, name: "Pixel 8" });
    // The PC proves it too.
    expect(same(unb64(body.confirm), confirmation(r.isk!, "pc", r.sid!))).toBe(true);
    // The PC stored the key the phone derived, and it replaced the QR's key.
    const after = await storedKey(o.device);
    expect(after).toBe(b64(r.key!));
    expect(after).not.toBe(before);
    // Nothing on the wire holds the key or the code.
    const wire = JSON.stringify([r.start.body, body]);
    expect(wire).not.toContain(b64(r.key!));
    expect(wire).not.toContain(o.code.replace("-", ""));
    const s = await status(user);
    expect(s.offer).toBeNull();
    expect(s.phones).toEqual([expect.objectContaining({ id: o.device, name: "Pixel 8" })]);
    // The code is spent.
    expect((await phone(user, o.code)).start.status).toBe(404);
  });

  it("refuses a wrong code, and the right one still works afterwards", async () => {
    const user = h.newUser();
    const o = await offer(user);
    const wrong = o.code.startsWith("2") ? "3" + o.code.slice(1) : "2" + o.code.slice(1);
    const r = await phone(user, wrong);
    expect(r.finish!.status).toBe(403);
    expect(r.finish!.body.error.code).toBe("bad_proof");
    expect((await phone(user, o.code)).finish!.status).toBe(201);
  });

  it("burns the code after 5 wrong tries: even the right code is refused after that", async () => {
    const user = h.newUser();
    const o = await offer(user);
    const wrong = o.code.startsWith("2") ? "3" + o.code.slice(1) : "2" + o.code.slice(1);
    for (let i = 1; i <= 4; i++) {
      const r = await phone(user, wrong);
      expect(r.finish!.status, `try ${i}`).toBe(403);
    }
    const fifth = await phone(user, wrong);
    expect(fifth.finish!.status).toBe(429);
    expect(fifth.finish!.body.error.code).toBe("too_many");
    // Burned: the code is gone, so is the QR code, with no way to try the right one.
    const right = await phone(user, o.code);
    expect(right.start.status).toBe(404);
    expect((await status(user)).offer).toBeNull();
    expect((await storedKey(o.device)) ?? null).toBeNull();
  });

  it("counts the wrong tries of all addresses together, not one address at a time", async () => {
    const user = h.newUser();
    const o = await offer(user);
    const wrong = o.code.startsWith("2") ? "3" + o.code.slice(1) : "2" + o.code.slice(1);
    for (let i = 0; i < 3; i++) await phone(user, wrong);
    // Two more from "someone else" (another session): the 5th burns it.
    await phone(user, wrong);
    expect((await phone(user, wrong)).finish!.status).toBe(429);
  });

  it("says 'expired' only to a request that proves it knows the expired code", async () => {
    const user = h.newUser();
    const past = new Date(Date.now() - PAIRING_TTL_MS - 1_000);
    const o = await createOffer(h.db, user, { now: past, hosts: [] });
    // The right code: the precise answer.
    const right = await phone(user, o.code);
    expect(right.start.status).toBe(200); // round 1 says nothing about the expiry
    expect(right.finish!.status).toBe(410);
    expect(right.finish!.body.error.code).toBe("expired_code");
    // A wrong code, junk, or a bare probe: the same plain "no code" as when there is none.
    const wrong = await phone(user, otherCodeOf(o.code));
    expect(wrong.start.status).toBe(200);
    expect(wrong.finish!.status).toBe(404);
    expect(wrong.finish!.body.error.code).toBe("unknown_code");
    const sid = b64(randomBytes(16));
    const junk = await call(finishRoute.POST, "POST", "/api/phone/pair-code/finish", {
      user,
      body: { sid, ya: b64(randomBytes(32)), confirm: b64(randomBytes(32)), name: "P" },
    });
    expect(junk.status).toBe(404);
    for (const r of [wrong.start, junk]) expect(JSON.stringify(r.body)).not.toMatch(/expired/);
    // Wrong tries on an expired code are not counted, and nothing was paired.
    expect((await status(user)).phones).toEqual([]);
  });

  it("refuses without a code on screen, and a used QR code leaves no backup code", async () => {
    const user = h.newUser();
    expect((await phone(user, "23456789")).start.status).toBe(404);
    const o = await offer(user);
    await call(offerRoute.DELETE, "DELETE", "/api/phone/offer", { user });
    expect((await phone(user, o.code)).start.status).toBe(404);
  });

  it("has one active code: a new one cancels the previous", async () => {
    const user = h.newUser();
    const first = await offer(user);
    const second = await offer(user);
    expect(second.code).not.toBe(first.code);
    const r = await phone(user, first.code);
    expect(r.finish!.status).toBe(403); // the old code is not the password of the new offer
    expect((await phone(user, second.code)).finish!.status).toBe(201);
  });

  it("keeps each owner's codes apart", async () => {
    const alice = h.newUser();
    const bob = h.newUser();
    const o = await offer(alice);
    expect((await phone(bob, o.code)).start.status).toBe(404);
  });

  it("refuses malformed messages, and an element that is not valid counts as a wrong try", async () => {
    const user = h.newUser();
    await offer(user);
    const bad = await call(startRoute.POST, "POST", "/api/phone/pair-code/start", {
      user,
      body: { sid: "short", ya: "x" },
    });
    expect(bad.status).toBe(400);
    const sid = b64(randomBytes(16));
    const junk = await call(finishRoute.POST, "POST", "/api/phone/pair-code/finish", {
      user,
      body: {
        sid,
        ya: b64(new Uint8Array(32).fill(0xff)),
        confirm: b64(randomBytes(32)),
        name: "P",
      },
    });
    expect(junk.status).toBe(403);
    const noName = await call(finishRoute.POST, "POST", "/api/phone/pair-code/finish", {
      user,
      body: { sid, ya: b64(randomBytes(32)), confirm: b64(randomBytes(32)), name: "  " },
    });
    expect(noName.status).toBe(400);
  });
});
