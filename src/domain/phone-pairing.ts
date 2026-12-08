/**
 * Pairing a phone, as pure logic: the link the QR code carries and the rules around it. The
 * format is the contract with the phone app (docs/PHONE-PAIRING.md).
 *
 *   atlas-os://pair?v=1&pc=<uuid>&name=<PC name>&hosts=<ip,ip>&port=<n>&device=<id>&key=<b64url>&exp=<unix s>
 *
 * The key is what makes the QR code precious: it is shown once, for a few minutes, and only works
 * for the one phone that scans it first.
 */

export const PAIRING_VERSION = 1;
/** How long a QR code can be scanned. */
export const PAIRING_TTL_MS = 5 * 60 * 1000;
/** The port the phone server of step P3 listens on (on the local network only). */
export const PHONE_PORT = 47613;
/** What the phone server answers to a signed hello. */
export const PHONE_FORMAT_SERVER = "atlas-phone-server/1";

export interface PairingOffer {
  pcId: string;
  pcName: string;
  hosts: string[];
  port: number;
  device: string;
  /** 32 bytes, base64url (43 characters). */
  key: string;
  /** Unix time in seconds after which the code no longer works. */
  exp: number;
}

const DEVICE = /^[A-Za-z0-9_-]{16,64}$/;
const KEY = /^[A-Za-z0-9_-]{43}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

export function buildPairingUri(o: PairingOffer): string {
  const q = new URLSearchParams({
    v: String(PAIRING_VERSION),
    pc: o.pcId,
    name: o.pcName,
    hosts: o.hosts.join(","),
    port: String(o.port),
    device: o.device,
    key: o.key,
    exp: String(o.exp),
  });
  return `atlas-os://pair?${q}`;
}

/** Reads a pairing link (what the phone does after scanning). Null when it is not a valid one. */
export function parsePairingUri(text: string): PairingOffer | null {
  if (!text.startsWith("atlas-os://pair?")) return null;
  const q = new URLSearchParams(text.slice("atlas-os://pair?".length));
  if (q.get("v") !== String(PAIRING_VERSION)) return null;
  const hosts = (q.get("hosts") ?? "").split(",").filter((h) => IPV4.test(h));
  const port = Number(q.get("port"));
  const exp = Number(q.get("exp"));
  const o = {
    pcId: q.get("pc") ?? "",
    pcName: (q.get("name") ?? "").slice(0, 60),
    hosts,
    port,
    device: q.get("device") ?? "",
    key: q.get("key") ?? "",
    exp,
  };
  if (!UUID.test(o.pcId) || !DEVICE.test(o.device) || !KEY.test(o.key)) return null;
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !Number.isInteger(exp)) return null;
  return o;
}

/** The name a phone gives itself, made safe to show: one line, trimmed, at most 60 characters. */
export function cleanDeviceName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  // Control characters (line breaks, tabs, escapes) become spaces.
  const one = [...raw]
    .map((c) => (c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 ? " " : c))
    .join("");
  const name = one.replace(/\s+/g, " ").trim().slice(0, 60).trim();
  return name.length > 0 ? name : null;
}

/** Private IPv4 addresses a phone on the same Wi-Fi can reach (never public or link-local ones). */
export function isLanAddress(ip: string): boolean {
  if (!IPV4.test(ip)) return false;
  const [a, b] = ip.split(".").map(Number) as [number, number];
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}
