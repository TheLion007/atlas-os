import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as statusRoute from "@/app/api/phone/route";
import * as offerRoute from "@/app/api/phone/offer/route";
import * as pairRoute from "@/app/api/phone/pair/route";
import * as phoneRoute from "@/app/api/phone/phones/[id]/route";
import { parsePairingUri, PAIRING_TTL_MS } from "@/domain/phone-pairing";
import { pairingProof } from "@/server/phone/envelope";
import { completePairing, createOffer } from "@/server/phone/pairing";
import { call, createApiHarness, type ApiHarness } from "../support/pglite-db";

/**
 * Part 2, step P2: pairing a phone with a QR code. Throw-away database only. A "phone" here is
 * the test itself: it reads the link the QR code carries and answers like the app will.
 */

let h: ApiHarness;
beforeAll(async () => {
  h = await createApiHarness();
}, 60_000);
afterAll(async () => {
  await h.close();
});

const nonce = () => randomBytes(16).toString("base64url");

/** What the phone app does after scanning: prove it holds the key, and give its name. */
function answer(uri: string, name = "Pixel 8") {
  const o = parsePairingUri(uri)!;
  const n = nonce();
  return {
    device: o.device,
    name,
    nonce: n,
    proof: pairingProof(Buffer.from(o.key, "base64url"), o.device, n),
  };
}

const status = async (user: string) =>
  (await call(statusRoute.GET, "GET", "/api/phone", { user })).body;
const offer = async (user: string) => {
  const res = await call(offerRoute.POST, "POST", "/api/phone/offer", { user });
  expect(res.status).toBe(201);
  return res.body as { device: string; uri: string; expiresAt: string };
};
const pair = (user: string, body: unknown) =>
  call(pairRoute.POST, "POST", "/api/phone/pair", { user, body });

describe("pairing a phone", () => {
  it("starts with no phone and no code, and a stable PC id that is not the owner id", async () => {
    const user = h.newUser();
    const one = await status(user);
    expect(one).toMatchObject({ phones: [], offer: null });
    expect(one.pc.id).not.toBe(user);
    expect((await status(user)).pc.id).toBe(one.pc.id);
  });

  it("shows a code valid 5 minutes, that pairs one phone, once", async () => {
    const user = h.newUser();
    const o = await offer(user);
    const parsed = parsePairingUri(o.uri)!;
    expect(parsed.device).toBe(o.device);
    expect(Date.parse(o.expiresAt) - Date.now()).toBeGreaterThan(PAIRING_TTL_MS - 5_000);
    expect((await status(user)).offer).toMatchObject({ device: o.device, uri: o.uri });

    const res = await pair(user, answer(o.uri, "  Pixel\n8 "));
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    expect(res.body.pc.id).toBe(parsed.pcId);
    expect(res.body.phone).toMatchObject({ id: o.device, name: "Pixel 8" });

    const after = await status(user);
    expect(after.offer).toBeNull();
    expect(after.phones).toEqual([
      expect.objectContaining({ id: o.device, name: "Pixel 8", lastSeenAt: expect.any(String) }),
    ]);
    // The key never comes back once the code is spent.
    expect(JSON.stringify(after)).not.toContain(parsed.key);

    // A second phone scanning the same (photographed) code gets nothing.
    const again = await pair(user, answer(o.uri, "Autre"));
    expect(again.status).toBe(404);
    expect(again.body.error.code).toBe("unknown_code");
  });

  it("refuses a phone that cannot prove it scanned the code", async () => {
    const user = h.newUser();
    const o = await offer(user);
    const forged = { ...answer(o.uri), proof: pairingProof(randomBytes(32), o.device, nonce()) };
    const res = await pair(user, forged);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("bad_proof");
    // The code is still there for the right phone.
    expect((await pair(user, answer(o.uri))).status).toBe(201);
  });

  it("refuses an expired code", async () => {
    const user = h.newUser();
    const past = new Date(Date.now() - PAIRING_TTL_MS - 1_000);
    const o = await createOffer(h.db, user, { now: past, hosts: [] });
    expect((await status(user)).offer).toBeNull();
    await expect(completePairing(h.db, user, answer(o.uri))).rejects.toMatchObject({
      code: "expired_code",
    });
  });

  it("a new code cancels the previous one, and Cancel hides it", async () => {
    const user = h.newUser();
    const first = await offer(user);
    const second = await offer(user);
    expect(second.device).not.toBe(first.device);
    expect((await pair(user, answer(first.uri))).status).toBe(404);
    const del = await call(offerRoute.DELETE, "DELETE", "/api/phone/offer", { user });
    expect(del.status).toBe(204);
    expect((await pair(user, answer(second.uri))).status).toBe(404);
    expect((await status(user)).offer).toBeNull();
  });

  it("keeps each owner's phones and codes apart", async () => {
    const alice = h.newUser();
    const bob = h.newUser();
    const o = await offer(alice);
    expect((await pair(bob, answer(o.uri))).status).toBe(404);
    expect((await status(bob)).offer).toBeNull();
  });

  it("revokes a phone: it disappears with its key", async () => {
    const user = h.newUser();
    const o = await offer(user);
    await pair(user, answer(o.uri));
    const res = await call(phoneRoute.DELETE, "DELETE", `/api/phone/phones/${o.device}`, {
      user,
      id: o.device,
    });
    expect(res.status).toBe(204);
    expect((await status(user)).phones).toEqual([]);
    const twice = await call(phoneRoute.DELETE, "DELETE", `/api/phone/phones/${o.device}`, {
      user,
      id: o.device,
    });
    expect(twice.status).toBe(404);
  });

  it("validates what the phone sends", async () => {
    const user = h.newUser();
    const o = await offer(user);
    expect((await pair(user, { ...answer(o.uri), name: "   " })).status).toBe(400);
    expect((await pair(user, { ...answer(o.uri), nonce: "x" })).status).toBe(400);
    expect((await pair(user, { device: o.device })).status).toBe(400);
  });

  it("needs the owner (only the app itself may show a code)", async () => {
    expect((await call(offerRoute.POST, "POST", "/api/phone/offer", {})).status).toBe(401);
    expect((await call(statusRoute.GET, "GET", "/api/phone", {})).status).toBe(401);
  });
});
