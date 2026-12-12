import { chacha20poly1305 } from "@noble/ciphers/chacha.js";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as offerRoute from "@/app/api/phone/offer/route";
import * as pairRoute from "@/app/api/phone/pair/route";
import * as sessionsRoute from "@/app/api/phone/sessions/route";
import { parsePairingUri } from "@/domain/phone-pairing";
import { pairingProof } from "@/server/phone/envelope";
import { requestSignature } from "@/server/phone/serve";
import { ackProof, upKey } from "@/server/phone/sessions";
import { call, createApiHarness, type ApiHarness } from "../support/pglite-db";

/** Sessions timed on a paired phone come back to the PC. Throw-away database, loopback only. */

const require = createRequire(import.meta.url);
const phoneServer = require("../../electron/phone-server.cjs");

let h: ApiHarness;
beforeAll(async () => {
  h = await createApiHarness();
}, 60_000);
afterAll(async () => {
  await h.close();
});

async function pair() {
  const user = h.newUser();
  const offer = (await call(offerRoute.POST, "POST", "/api/phone/offer", { user })).body;
  const o = parsePairingUri(offer.uri)!;
  const nonce = randomBytes(16).toString("base64url");
  const key = Buffer.from(o.key, "base64url");
  const paired = await call(pairRoute.POST, "POST", "/api/phone/pair", {
    user,
    body: { device: o.device, name: "Pixel", nonce, proof: pairingProof(key, o.device, nonce) },
  });
  expect(paired.status).toBe(201);
  return { user, device: o.device, key };
}

const session = (id: string, over: object = {}) => ({
  id,
  day: "2026-12-12",
  from: "14:00",
  to: "14:25",
  minutes: 25,
  projectId: null,
  task: "Peindre",
  ...over,
});

function request(
  phone: { device: string; key: Buffer },
  sessions: object[],
  opts: { sealKey?: Buffer } = {},
) {
  const time = String(Date.now());
  const nonce = randomBytes(16).toString("base64url");
  const iv = randomBytes(12);
  const aad = Buffer.from(`atlas-phone-sessions/1|${phone.device}|${time}|${nonce}`);
  const sealed = chacha20poly1305(upKey(opts.sealKey ?? phone.key), iv, aad).encrypt(
    Buffer.from(JSON.stringify({ sessions })),
  );
  return {
    nonce,
    headers: {
      "content-type": "application/json",
      "x-atlas-device": phone.device,
      "x-atlas-time": time,
      "x-atlas-nonce": nonce,
      "x-atlas-sig": requestSignature(phone.key, phone.device, time, nonce, "sessions"),
    },
    body: JSON.stringify({
      format: "atlas-phone-sessions/1",
      nonce: iv.toString("base64url"),
      ciphertext: Buffer.from(sealed).toString("base64url"),
    }),
  };
}

const post = (user: string, r: ReturnType<typeof request>) =>
  sessionsRoute.POST(
    new Request("http://127.0.0.1/api/phone/sessions", {
      method: "POST",
      headers: { ...r.headers, "x-test-user": user },
      body: r.body,
    }),
  );
const listed = async (user: string) =>
  (await call(sessionsRoute.GET, "GET", "/api/phone/sessions", { user })).body.sessions;

describe("sessions from a paired phone", () => {
  it("keeps them once, and proves it did", async () => {
    const phone = await pair();
    const two = [session("1765550000000.1"), session("1765550900000.2", { task: null })];
    const r = request(phone, two);
    const res = await post(phone.user, r);
    expect(res.status).toBe(200);
    const ids = two.map((s) => s.id);
    expect(await res.json()).toEqual({ ids, proof: ackProof(phone.key, r.nonce, ids) });
    expect((await post(phone.user, request(phone, two))).status).toBe(200);
    expect((await listed(phone.user)).map((s: { id: string }) => s.id).sort()).toEqual(ids);
    // Another owner sees none of them.
    expect(await listed(h.newUser())).toEqual([]);
  });

  it("refuses a stranger, a body sealed with another key, and nonsense", async () => {
    const phone = await pair();
    const stranger = { device: phone.device, key: randomBytes(32) };
    expect((await post(phone.user, request(stranger, [session("1765550000000.1")]))).status).toBe(
      404,
    );
    const forged = request(phone, [session("1765550000000.1")], { sealKey: randomBytes(32) });
    expect((await post(phone.user, forged)).status).toBe(400);
    const huge = request(phone, [session("1765550000000.1", { minutes: 5000 })]);
    expect((await post(phone.user, huge)).status).toBe(400);
    expect(await listed(phone.user)).toEqual([]);
  });

  it("passes through the phone server, which never lets a phone read the list", async () => {
    const phone = await pair();
    const forward = async (
      method: string,
      path: string,
      init: { headers?: Record<string, string>; body?: string } = {},
    ) => {
      if (path === "/api/phone")
        return { status: 200, headers: {}, text: JSON.stringify({ phones: [{}], offer: null }) };
      expect([method, path]).toEqual(["POST", "/api/phone/sessions"]);
      const res = await sessionsRoute.POST(
        new Request(`http://127.0.0.1${path}`, {
          method,
          headers: { ...init.headers, "x-test-user": phone.user },
          body: init.body,
        }),
      );
      return { status: res.status, headers: {}, text: await res.text() };
    };
    const server = phoneServer.createPhoneServer({ forward, port: 0, host: "127.0.0.1" });
    await server.start();
    try {
      const url = `http://127.0.0.1:${server.address.port}/phone/v1/sessions`;
      // More than the 4 KB of a pairing request.
      const many = Array.from({ length: 40 }, (_, i) => session(`17655500000${10 + i}.5`));
      const r = request(phone, many);
      const res = await fetch(url, { method: "POST", headers: r.headers, body: r.body });
      expect(res.status).toBe(200);
      expect((await res.json()).ids).toHaveLength(40);
      expect((await fetch(url)).status).toBe(404);
    } finally {
      await server.stop();
    }
  });
});
