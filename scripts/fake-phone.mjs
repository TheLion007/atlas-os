#!/usr/bin/env node
// A stand-in for the phone app, to test pairing and sync without a phone (phone sync, step P3).
// Written from docs/PHONE-PAIRING.md and docs/PHONE-BUNDLE.md only: it imports nothing from
// Atlas OS, so it also checks that the specifications are enough to build a client.
//
//   node scripts/fake-phone.mjs pair "<atlas-os://pair?… link from the QR code>" [name]
//   node scripts/fake-phone.mjs sync      fetch, open and summarise the plan (again: "nothing new")
//   node scripts/fake-phone.mjs find      look for the PC on the local /24 network by its id
//   node scripts/fake-phone.mjs use 192.168.1.20[:47613]   an address typed by hand (Settings › Phone)
//
// Run it from another device on the same Wi-Fi (a laptop) to test the real network path. To get
// the link, copy it from the QR code with any QR reader, or read `offer.uri` from GET /api/phone.
// State (the phone's key!) is kept in ./fake-phone.json by default (FAKE_PHONE_STATE overrides).
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";

const STATE = process.env.FAKE_PHONE_STATE || "fake-phone.json";
const b64 = (b) => Buffer.from(b).toString("base64url");
const authKey = (key) =>
  Buffer.from(crypto.hkdfSync("sha256", key, Buffer.alloc(0), "atlas-phone/1 auth", 32));
const encKey = (key) =>
  Buffer.from(crypto.hkdfSync("sha256", key, Buffer.alloc(0), "atlas-phone/1 enc", 32));
const hmac = (k, text) => crypto.createHmac("sha256", k).update(text, "utf8").digest();

function load() {
  try {
    return JSON.parse(fs.readFileSync(STATE, "utf8"));
  } catch {
    throw new Error(`No pairing yet (${STATE}). Run: node scripts/fake-phone.mjs pair "<link>"`);
  }
}
const save = (s) => fs.writeFileSync(STATE, JSON.stringify(s, null, 2));

async function request(hosts, port, path, init = {}) {
  let last;
  for (const h of hosts) {
    try {
      return {
        host: h,
        res: await fetch(`http://${h}:${port}${path}`, {
          ...init,
          signal: AbortSignal.timeout(5000),
        }),
      };
    } catch (e) {
      last = e;
    }
  }
  throw new Error(
    `PC not reachable on ${hosts.join(", ")}:${port} (${last?.cause?.code || last?.message})`,
  );
}

async function pair(link, name = `Faux téléphone (${os.hostname()})`) {
  if (!link?.startsWith("atlas-os://pair?")) throw new Error("Give the atlas-os://pair?… link.");
  const q = new URLSearchParams(link.slice("atlas-os://pair?".length));
  if (q.get("v") !== "1") throw new Error("Unknown pairing version.");
  const s = {
    pc: q.get("pc"),
    pcName: q.get("name"),
    hosts: (q.get("hosts") || "").split(",").filter(Boolean),
    port: Number(q.get("port")),
    device: q.get("device"),
    key: q.get("key"),
    rev: null,
  };
  if (Number(q.get("exp")) * 1000 < Date.now()) console.warn("Warning: this code looks expired.");
  const nonce = b64(crypto.randomBytes(16));
  const proof = b64(
    hmac(authKey(Buffer.from(s.key, "base64url")), `atlas-pair/1|${s.device}|${nonce}`),
  );
  const { host, res } = await request(s.hosts, s.port, "/phone/v1/pair", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ device: s.device, name, nonce, proof }),
  });
  const body = await res.json();
  if (res.status !== 201)
    throw new Error(`Pairing refused (${res.status}): ${JSON.stringify(body)}`);
  s.hosts = [host, ...s.hosts.filter((h) => h !== host)];
  save(s);
  console.log(`Paired with "${body.pc.name}" at ${host} as "${body.phone.name}".`);
}

function open(env, s) {
  if (env.format !== "atlas-phone-envelope/1" || env.alg !== "chacha20-poly1305")
    throw new Error("Unknown envelope.");
  if (env.device !== s.device) throw new Error("Sealed for another phone.");
  const sealed = Buffer.from(env.ciphertext, "base64url");
  const d = crypto.createDecipheriv(
    "chacha20-poly1305",
    encKey(Buffer.from(s.key, "base64url")),
    Buffer.from(env.nonce, "base64url"),
    { authTagLength: 16 },
  );
  d.setAAD(Buffer.from(`atlas-phone-envelope/1|${env.device}|${env.rev}`, "utf8"), {
    plaintextLength: 0,
  });
  d.setAuthTag(sealed.subarray(sealed.length - 16));
  const text = Buffer.concat([
    d.update(sealed.subarray(0, sealed.length - 16)),
    d.final(),
  ]).toString("utf8");
  const bundle = JSON.parse(text);
  if (bundle.format !== "atlas-phone-bundle/1") throw new Error("Unknown bundle format.");
  return bundle;
}

/** The signature headers: "get" for the bundle, "hello" for "are you my PC?". */
function signed(s, what) {
  const time = String(Date.now());
  const nonce = b64(crypto.randomBytes(16));
  const sig = b64(
    hmac(authKey(Buffer.from(s.key, "base64url")), `atlas-${what}/1|${s.device}|${time}|${nonce}`),
  );
  return {
    "x-atlas-device": s.device,
    "x-atlas-time": time,
    "x-atlas-nonce": nonce,
    "x-atlas-sig": sig,
  };
}

/** Is our PC at host:port? Only a paired phone gets an answer. */
async function isMyPc(s, host, port, timeoutMs = 800) {
  try {
    const r = await fetch(`http://${host}:${port}/phone/v1/hello`, {
      headers: signed(s, "hello"),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (r.status !== 200) return false;
    const j = await r.json();
    return j.pc?.id === s.pc;
  } catch {
    return false;
  }
}

async function sync() {
  const s = load();
  const headers = signed(s, "get");
  if (s.rev) headers["x-atlas-rev"] = s.rev;
  const { host, res } = await request(s.hosts, s.port, "/phone/v1/bundle", { headers });
  if (res.status === 304) return console.log(`Up to date (rev ${s.rev}) from ${host}.`);
  const body = await res.json();
  if (res.status !== 200) throw new Error(`Sync refused (${res.status}): ${JSON.stringify(body)}`);
  const b = open(body, s);
  s.rev = body.rev;
  s.lastSync = new Date().toISOString();
  save(s);
  const titles = new Map(b.projects.map((p) => [p.id, p.title]));
  console.log(`Plan from ${b.from} to ${b.to}, made ${b.generatedAt} (rev ${body.rev}):`);
  for (const d of b.days.filter((x) => x.blocks.length).slice(0, 3)) {
    console.log(`  ${d.day}`);
    for (const x of d.blocks)
      console.log(`    ${x.start} ${x.title}${x.projectId ? ` (${titles.get(x.projectId)})` : ""}`);
  }
  console.log(`  ${b.items.length} deadline(s)/reminder(s), ${b.projects.length} project(s).`);
}

async function find() {
  const s = load();
  const mine = Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === "IPv4" && !i.internal);
  for (const i of mine) {
    const base = i.address.split(".").slice(0, 3).join(".");
    const tries = Array.from({ length: 254 }, (_, k) => `${base}.${k + 1}`);
    const found = await Promise.all(
      tries.map(async (h) => {
        return (await isMyPc(s, h, s.port)) ? h : null;
      }),
    );
    const hit = found.find(Boolean);
    if (hit) {
      s.hosts = [hit, ...s.hosts.filter((h) => h !== hit)];
      save(s);
      return console.log(`Found "${s.pcName}" at ${hit}.`);
    }
  }
  console.log("PC not found on the local network.");
}

/** The address typed by hand (from Settings › Phone), checked with a signed hello first. */
async function use(address) {
  const s = load();
  const m = /^(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{1,5}))?$/.exec(address || "");
  if (!m) throw new Error("Give an address like 192.168.1.20 or 192.168.1.20:47613.");
  const port = m[2] ? Number(m[2]) : s.port;
  if (!(await isMyPc(s, m[1], port, 3000)))
    throw new Error(`No answer from this phone's PC at ${m[1]}:${port}.`);
  s.hosts = [m[1], ...s.hosts.filter((h) => h !== m[1])];
  s.port = port;
  save(s);
  console.log(`"${s.pcName}" found at ${m[1]}:${port}; it is used first from now on.`);
}

const [cmd, ...args] = process.argv.slice(2);
const run = { pair: () => pair(args[0], args[1]), sync, find, use: () => use(args[0]) }[cmd];
if (!run) {
  console.log(
    'Usage: node scripts/fake-phone.mjs pair "<atlas-os://pair?…>" [name] | sync | find | use <ip[:port]>',
  );
  process.exit(1);
}
run().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
