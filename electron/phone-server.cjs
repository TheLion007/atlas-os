"use strict";

/**
 * The phone server (phone sync, step P3). Atlas OS's own server only ever listens on 127.0.0.1;
 * this tiny one is the only thing that listens on the local network, and only while at least one
 * phone is paired or a pairing QR code is on screen. It forwards these requests to the app's own
 * server, which does all the checking:
 *
 *   GET  /phone/v1/hello    → GET  /api/phone/hello    (signed by a paired phone: "is this my PC?")
 *   POST /phone/v1/pair     → POST /api/phone/pair     (only while a QR code is on screen)
 *   POST /phone/v1/pair-code/start | finish → /api/phone/pair-code/…  (the backup code, same rule)
 *   GET  /phone/v1/bundle   → GET  /api/phone/bundle   (signed by a paired phone; sealed answer)
 *   POST /phone/v1/sessions → POST /api/phone/sessions (signed by a paired phone; sealed body)
 *   POST /phone/v1/unfinished → POST /api/phone/unfinished (the same, "Not finished" on a task)
 *   POST /phone/v1/done → POST /api/phone/done (the same, a task done)
 *
 * It answers only paired phones (and, during the 5 minutes a QR code is shown, the phone pairing
 * with it). Everything else — an unknown path, an unpaired or removed phone, a wrong signature,
 * pairing without a code on screen — gets the same 404, so nothing tells an outsider that Atlas OS
 * is there. Only private-network and loopback callers are served, bodies are capped at 4 KB (32 KB for work sessions, 96 KB for "Not finished"), and
 * each address is limited to 120 requests a minute. No dependency: Node's `http`.
 *
 * Finding the PC: no mDNS (it would need a native dependency packaged outside the app). The phone
 * keeps the addresses from the QR code; if they stop answering it tries its subnet, or an address
 * typed by hand (shown in Settings › Phone), with a signed hello.
 */
const http = require("node:http");

const NOT_FOUND = { error: { code: "not_found" } };
const SIGNED = ["x-atlas-device", "x-atlas-time", "x-atlas-nonce", "x-atlas-sig"];
const PHONE_PORT = 47613;
const MAX_BODY = 4 * 1024;
// A batch of work sessions is bigger than a pairing request, and two long notes more still.
const MAX_SESSIONS_BODY = 32 * 1024;
const MAX_UNFINISHED_BODY = 96 * 1024;
const MAX_DONE_BODY = 16 * 1024;
const RATE_PER_MIN = 120;
const POLL_MS = 5_000;
// Backup-code pairing: an address that got 5 wrong tries is paused for a minute (the code itself
// is burned by the app after 5 wrong tries, whoever they come from).
const MAX_FAILS = 5;
const PAUSE_MS = 60_000;
const FAIL_MEMORY_MS = 10 * 60_000;

function isAllowedPeer(address) {
  const ip = String(address || "").replace(/^::ffff:/, "");
  if (ip === "127.0.0.1" || ip === "::1") return true;
  const m = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(ip);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

function send(res, status, body, headers = {}) {
  const text = body === undefined ? "" : JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    ...headers,
  });
  res.end(text);
}

function readBody(req, max = MAX_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > max) {
        reject(Object.assign(new Error("too large"), { code: "too_large" }));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

/**
 * @param {object} opts
 * @param {(method: string, path: string, init?: { headers?: Record<string,string>, body?: string })
 *   => Promise<{ status: number, headers: Record<string,string>, text: string }>} opts.forward
 *   Calls the app's own server (with its credentials).
 * @param {() => string | Promise<string>} [opts.plannerQuery] The owner's planner settings as a query string.
 * @param {number} [opts.port]
 * @param {string} [opts.host]
 * @param {(line: string) => void} [opts.log]
 */
function createPhoneServer(opts) {
  const port = opts.port ?? PHONE_PORT;
  const host = opts.host ?? "0.0.0.0";
  const log = opts.log ?? (() => {});
  const plannerQuery = opts.plannerQuery ?? (() => "");
  const hits = new Map();
  const fails = new Map();
  let offerShown = false;
  let server = null;
  let timer = null;

  function limited(ip) {
    const now = Date.now();
    const h = hits.get(ip);
    if (!h || h.until < now) {
      hits.set(ip, { count: 1, until: now + 60_000 });
      return false;
    }
    h.count += 1;
    return h.count > RATE_PER_MIN;
  }

  function paused(ip) {
    const f = fails.get(ip);
    if (!f) return false;
    const now = Date.now();
    if (f.until > now) return true;
    if (f.until || f.last + FAIL_MEMORY_MS < now) fails.delete(ip);
    return false;
  }

  function noteFailure(ip) {
    const now = Date.now();
    const f = fails.get(ip) ?? { count: 0, until: 0, last: now };
    f.count += 1;
    f.last = now;
    if (f.count >= MAX_FAILS) f.until = now + PAUSE_MS;
    fails.set(ip, f);
  }

  async function handle(req, res) {
    const peer = req.socket.remoteAddress;
    if (!isAllowedPeer(peer)) return send(res, 403, { error: { code: "not_local" } });
    if (limited(String(peer))) return send(res, 429, { error: { code: "slow_down" } });
    const url = new URL(req.url || "/", "http://phone.local");
    try {
      if (req.method === "GET" && url.pathname === "/phone/v1/hello") {
        const r = await opts.forward("GET", "/api/phone/hello", { headers: pick(req, SIGNED) });
        return relay(res, r);
      }
      if (req.method === "POST" && url.pathname === "/phone/v1/pair") {
        // Without a QR code on screen there is nothing to pair with: not even the body is read.
        // (The code may have just appeared: look once before saying no.)
        if (!offerShown) await refresh();
        if (!offerShown) return send(res, 404, NOT_FOUND);
        const body = await readBody(req);
        const r = await opts.forward("POST", "/api/phone/pair", {
          headers: { "content-type": "application/json" },
          body,
        });
        // The phone holding the code on screen gets the precise reason (expired, already used…).
        return relay(res, r, { exact404: true });
      }
      if (
        req.method === "POST" &&
        (url.pathname === "/phone/v1/pair-code/start" ||
          url.pathname === "/phone/v1/pair-code/finish")
      ) {
        // The backup code, two requests (CPace). Like /pair: nothing without a code on screen.
        if (!offerShown) await refresh();
        if (!offerShown) return send(res, 404, NOT_FOUND);
        if (paused(String(peer))) return send(res, 429, { error: { code: "slow_down" } });
        const body = await readBody(req);
        const r = await opts.forward("POST", url.pathname.replace("/phone/v1/", "/api/phone/"), {
          headers: { "content-type": "application/json" },
          body,
        });
        if (url.pathname.endsWith("/finish")) {
          if (r.status === 403 || r.status === 429) noteFailure(String(peer));
          else if (r.status === 201) fails.delete(String(peer));
        }
        return relay(res, r, { exact404: true });
      }
      if (
        req.method === "POST" &&
        (url.pathname === "/phone/v1/sessions" ||
          url.pathname === "/phone/v1/unfinished" ||
          url.pathname === "/phone/v1/done")
      ) {
        const max = url.pathname.endsWith("/unfinished")
          ? MAX_UNFINISHED_BODY
          : url.pathname.endsWith("/done")
            ? MAX_DONE_BODY
            : MAX_SESSIONS_BODY;
        const body = await readBody(req, max);
        const r = await opts.forward("POST", url.pathname.replace("/phone/v1/", "/api/phone/"), {
          headers: { ...pick(req, SIGNED), "content-type": "application/json" },
          body,
        });
        return relay(res, r);
      }
      if (req.method === "GET" && url.pathname === "/phone/v1/bundle") {
        const q = await plannerQuery();
        const r = await opts.forward("GET", `/api/phone/bundle${q ? `?${q}` : ""}`, {
          headers: pick(req, [...SIGNED, "x-atlas-rev"]),
        });
        return relay(res, r);
      }
      return send(res, 404, NOT_FOUND);
    } catch (e) {
      if (e && e.code === "too_large") return send(res, 413, { error: { code: "too_large" } });
      log(`phone server: ${e && e.message ? e.message : e}`);
      return send(res, 502, { error: { code: "unavailable" } });
    }
  }

  /** Only the named headers, short ones, are passed on. */
  function pick(req, names) {
    const out = {};
    for (const h of names) {
      const v = req.headers[h];
      if (typeof v === "string" && v.length <= 200) out[h] = v;
    }
    return out;
  }

  /** The app's answer, with every "not found" made identical (no detail for an outsider). */
  function relay(res, r, { exact404 = false } = {}) {
    if (r.status === 404 && !exact404) return send(res, 404, NOT_FOUND);
    const headers = {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    };
    if (r.headers.etag) headers.etag = r.headers.etag;
    res.writeHead(r.status, headers);
    res.end(r.status === 304 ? "" : r.text);
  }

  function listen() {
    if (server) return Promise.resolve(true);
    return new Promise((resolve) => {
      const s = http.createServer((req, res) => void handle(req, res));
      s.requestTimeout = 15_000;
      s.headersTimeout = 10_000;
      s.once("error", (e) => {
        log(`phone server could not listen on ${host}:${port}: ${e.code || e.message}`);
        resolve(false);
      });
      s.listen(port, host, () => {
        server = s;
        log(`phone server listening on ${host}:${port}`);
        resolve(true);
      });
    });
  }

  function close() {
    if (!server) return Promise.resolve();
    const s = server;
    server = null;
    log("phone server stopped");
    return new Promise((resolve) => s.close(() => resolve()));
  }

  /** Looks at the app's status: listen while a phone is paired or a code is on screen. */
  async function refresh() {
    try {
      const r = await opts.forward("GET", "/api/phone");
      if (r.status !== 200) return;
      const s = JSON.parse(r.text);
      // A code that just expired still counts: the phone is told so, not "not found".
      offerShown = !!s.offer || !!s.expired;
      if (s.phones.length > 0 || offerShown) await listen();
      else await close();
    } catch (e) {
      log(`phone server: status check failed (${e && e.message ? e.message : e})`);
    }
  }

  return {
    async start() {
      await refresh();
      timer = setInterval(() => void refresh(), POLL_MS);
      if (timer.unref) timer.unref();
    },
    async stop() {
      if (timer) clearInterval(timer);
      timer = null;
      await close();
    },
    refresh,
    get listening() {
      return server !== null;
    },
    get address() {
      return server ? server.address() : null;
    },
  };
}

/** `forward` for the desktop app: its own server, with the window's secret token. */
function forwardTo(origin, tokenHeader, token) {
  return async (method, path, init = {}) => {
    const res = await fetch(`${origin}${path}`, {
      method,
      headers: { ...(init.headers || {}), ...(token ? { [tokenHeader]: token } : {}) },
      body: init.body,
      signal: AbortSignal.timeout(30_000),
    });
    const headers = {};
    const etag = res.headers.get("etag");
    if (etag) headers.etag = etag;
    return { status: res.status, headers, text: res.status === 304 ? "" : await res.text() };
  };
}

/** The owner's planner settings (localStorage "atlas-planner") as the ICS route's query. */
function plannerQueryFrom(prefs) {
  const q = new URLSearchParams({ offset: String(-new Date().getTimezoneOffset()) });
  try {
    const s = JSON.parse(prefs["atlas-planner"] || "{}").state?.settings;
    if (s) {
      if (Number.isFinite(s.dailyMinutes)) q.set("dailyMinutes", String(s.dailyMinutes));
      if (Array.isArray(s.workDays)) q.set("workDays", s.workDays.join(","));
      if (Number.isFinite(s.horizonDays)) q.set("horizonDays", String(s.horizonDays));
      if (typeof s.dayStart === "string") q.set("dayStart", s.dayStart);
      if (Number.isFinite(s.heavyPerDay)) q.set("heavyPerDay", String(s.heavyPerDay));
    }
  } catch {
    /* defaults */
  }
  return q.toString();
}

module.exports = {
  createPhoneServer,
  forwardTo,
  plannerQueryFrom,
  isAllowedPeer,
  PHONE_PORT,
};

// Development helper: run the phone server next to `npm run dev` (no desktop app needed).
//   node electron/phone-server.cjs http://127.0.0.1:3000
if (require.main === module) {
  const origin = process.argv[2] || "http://127.0.0.1:3000";
  const s = createPhoneServer({
    forward: forwardTo(origin, "x-atlas-token", null),
    log: console.log,
  });
  void s.start();
}
