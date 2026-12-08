import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildPairingUri, parsePairingUri, PHONE_PORT, type PairingOffer } from "./phone-pairing";

/**
 * The pairing link is a contract with the phone app (repository atlas-os-mobile, step M2). The
 * cases below are published in docs/phone-bundle/pairing-links-v1.json; the phone app's tests read
 * the same file and must get exactly `offer` back from each `link` (and refuse each `refused`).
 * This test checks that Atlas OS writes exactly these links and reads them the same way.
 *
 * Regenerate only when the link format changes (then it is a new version):
 *   UPDATE_PHONE_VECTORS=1 npx vitest run src/domain/phone-pairing-compat.test.ts
 */

const FILE = join(process.cwd(), "docs", "phone-bundle", "pairing-links-v1.json");
const base: PairingOffer = {
  pcId: "21241f40-08f0-4669-bec7-9a6b1b6b03fe",
  pcName: "PC-de-tim",
  hosts: ["192.168.0.138"],
  port: PHONE_PORT,
  device: "9RvzYvu3BfYy26AsPbdZfkpj",
  key: "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8",
  exp: 1796766242,
};

const accepted: { why: string; offer: PairingOffer }[] = [
  { why: "a typical code", offer: base },
  {
    why: "a PC name with accents, spaces, &, +, = and an emoji",
    offer: { ...base, pcName: "Bureau de Timéo & co + 2=3 ✓" },
  },
  {
    why: "several addresses, in the PC's order",
    offer: { ...base, hosts: ["192.168.1.20", "10.0.0.5", "172.16.4.2"] },
  },
  {
    why: "the longest device id and a key full of - and _",
    offer: {
      ...base,
      device: "A".repeat(32) + "-_".repeat(16),
      key: "_-_-_-_-_-_-_-_-_-_-_-_-_-_-_-_-_-_-_-_-_-_",
    },
  },
];

const refused: { why: string; link: string }[] = [
  { why: "another scheme", link: "https://atlas-os.example/pair?v=1" },
  { why: "another version", link: buildPairingUri(base).replace("v=1", "v=2") },
  { why: "a short key", link: buildPairingUri({ ...base, key: "abc" }) },
  { why: "a short device id", link: buildPairingUri({ ...base, device: "x" }) },
  { why: "a PC id that is not a UUID", link: buildPairingUri({ ...base, pcId: "pc-1" }) },
  { why: "port 0", link: buildPairingUri({ ...base, port: 0 }) },
];

describe("pairing links: the contract with the phone app", () => {
  const cases = {
    description:
      "atlas-os://pair links written by Atlas OS. A reader must return exactly `offer` for each accepted link and refuse each refused one. Shared with the phone app (atlas-os-mobile).",
    accepted: accepted.map((c) => ({ why: c.why, link: buildPairingUri(c.offer), offer: c.offer })),
    refused,
  };
  if (process.env.UPDATE_PHONE_VECTORS === "1")
    writeFileSync(FILE, `${JSON.stringify(cases, null, 2)}\n`);
  const published = JSON.parse(readFileSync(FILE, "utf8")) as typeof cases;

  it("Atlas OS writes exactly the published links", () => {
    expect(published.accepted.map((c) => c.link)).toEqual(cases.accepted.map((c) => c.link));
  });

  it("Atlas OS reads each published link back to its offer, and refuses the others", () => {
    for (const c of published.accepted) expect(parsePairingUri(c.link), c.why).toEqual(c.offer);
    for (const c of published.refused) expect(parsePairingUri(c.link), c.why).toBeNull();
  });
});
