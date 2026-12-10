"use strict";

/**
 * Light standby (phone sync, step P4). When the window is closed while a phone is paired, the
 * database is stopped and the device lock released, exactly as when quitting; only the phone
 * server stays. This module answers what that server forwards, from a snapshot taken just before
 * the database stopped: each paired phone's key and its sealed bundle. The snapshot lives in
 * memory only, nothing of it is written to disk, and the plan is not recomputed until Atlas OS is
 * opened again.
 *
 * The signature check is the app's own (src/server/phone/serve.ts), which cannot run without the
 * database; tests/api/phone-standby.test.ts holds both to the same answers.
 *
 * If the data folder is opened elsewhere (another PC takes the lock, or the database changes), the
 * snapshot may be out of date (a project may have been locked there): it is dropped.
 */
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const MAX_SKEW_MS = 5 * 60 * 1000;
const NONCE = /^[A-Za-z0-9_-]{16,64}$/;

/** What shows that nobody else wrote to the data folder since the snapshot. */
function watchData({ lockFile, dbDir }) {
  const mark = () => {
    try {
      const s = fs.statSync(path.join(dbDir, "global", "pg_control"));
      return `${s.mtimeMs}:${s.size}`;
    } catch {
      return "none";
    }
  };
  const before = mark();
  // A lock in the folder is someone else's: ours was released before standby began.
  return () => fs.existsSync(lockFile) || mark() !== before;
}

const reply = (status, body, headers = {}) => ({
  status,
  headers,
  text: body === undefined ? "" : JSON.stringify(body),
});
const failure = (status, code) => reply(status, { error: { code } });

/**
 * @param {object} opts
 * @param {{ pcId: string, phones: { device: string, key: string, envelope: { rev: string } }[] }} opts.snapshot
 * @param {() => boolean} [opts.isStale] True once the data may have changed elsewhere.
 * @param {() => void} [opts.onStale] Called once, the first time it does.
 * @param {() => number} [opts.now]
 * @returns the `forward` function of phone-server.cjs
 */
function standbyForward({ snapshot, isStale = () => false, onStale = () => {}, now = Date.now }) {
  const phones = new Map(snapshot.phones.map((p) => [p.device, p]));
  const seen = new Map();
  let stale = false;

  function checkStale() {
    if (!stale && isStale()) {
      stale = true;
      phones.clear();
      onStale();
    }
    return stale;
  }

  /** The phone, or the app's own refusal. */
  function verify(headers, what) {
    const device = headers["x-atlas-device"] ?? "";
    const time = headers["x-atlas-time"] ?? "";
    const nonce = headers["x-atlas-nonce"] ?? "";
    const sig = Buffer.from(headers["x-atlas-sig"] ?? "");
    const phone = phones.get(device);
    if (!phone || !Number.isFinite(Number(time)) || !NONCE.test(nonce) || !sig.length)
      return { refusal: failure(404, "not_found") };
    const auth = Buffer.from(
      crypto.hkdfSync(
        "sha256",
        Buffer.from(phone.key, "base64url"),
        Buffer.alloc(0),
        "atlas-phone/1 auth",
        32,
      ),
    );
    const expected = Buffer.from(
      crypto
        .createHmac("sha256", auth)
        .update(`atlas-${what}/1|${device}|${time}|${nonce}`, "utf8")
        .digest("base64url"),
    );
    if (expected.length !== sig.length || !crypto.timingSafeEqual(expected, sig))
      return { refusal: failure(404, "not_found") };
    const t = now();
    if (Math.abs(t - Number(time)) > MAX_SKEW_MS) return { refusal: failure(401, "stale_request") };
    for (const [k, until] of seen) if (until < t) seen.delete(k);
    if (seen.has(`${device}|${nonce}`)) return { refusal: failure(401, "replayed") };
    seen.set(`${device}|${nonce}`, t + 2 * MAX_SKEW_MS);
    return { phone };
  }

  return async (method, url, init = {}) => {
    checkStale();
    const route = url.split("?")[0];
    const headers = init.headers ?? {};
    // No code is ever on screen in standby: pairing needs the app.
    if (method === "GET" && route === "/api/phone")
      return reply(200, {
        phones: [...phones.keys()].map((id) => ({ id })),
        offer: null,
        expired: false,
      });
    if (method === "GET" && route === "/api/phone/hello") {
      const { refusal } = verify(headers, "hello");
      return refusal ?? reply(200, { format: "atlas-phone-server/1", pc: { id: snapshot.pcId } });
    }
    if (method === "GET" && route === "/api/phone/bundle") {
      const { phone, refusal } = verify(headers, "get");
      if (refusal) return refusal;
      const etag = phone.envelope.rev;
      if (headers["x-atlas-rev"] === etag) return reply(304, undefined, { etag });
      return reply(200, phone.envelope, { etag });
    }
    return failure(404, "not_found");
  };
}

module.exports = { standbyForward, watchData };
