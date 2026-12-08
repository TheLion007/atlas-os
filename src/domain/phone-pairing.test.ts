import { describe, expect, it } from "vitest";
import {
  buildPairingUri,
  cleanDeviceName,
  isLanAddress,
  parsePairingUri,
  PHONE_PORT,
  type PairingOffer,
} from "./phone-pairing";

const offer: PairingOffer = {
  pcId: "0f8a6c1e-2b3d-4e5f-8a9b-0c1d2e3f4a5b",
  pcName: "PC de Tim & co",
  hosts: ["192.168.1.20", "10.0.0.5"],
  port: PHONE_PORT,
  device: "aB3_dE5-fG7hI9jK1lM3",
  key: "AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8",
  exp: 1796000000,
};

describe("pairing link", () => {
  it("round-trips everything the phone needs", () => {
    const uri = buildPairingUri(offer);
    expect(uri.startsWith("atlas-os://pair?v=1&")).toBe(true);
    expect(parsePairingUri(uri)).toEqual(offer);
  });

  it("refuses anything else: another scheme or version, a bad key, device or PC id", () => {
    const uri = buildPairingUri(offer);
    expect(parsePairingUri("https://example.com")).toBeNull();
    expect(parsePairingUri(uri.replace("v=1", "v=2"))).toBeNull();
    expect(parsePairingUri(buildPairingUri({ ...offer, key: "short" }))).toBeNull();
    expect(parsePairingUri(buildPairingUri({ ...offer, device: "x" }))).toBeNull();
    expect(parsePairingUri(buildPairingUri({ ...offer, pcId: "not-a-uuid" }))).toBeNull();
    expect(parsePairingUri(buildPairingUri({ ...offer, port: 0 }))).toBeNull();
  });

  it("drops host entries that are not IPv4 addresses", () => {
    const parsed = parsePairingUri(
      buildPairingUri({ ...offer, hosts: ["evil.example", "192.168.1.2"] }),
    );
    expect(parsed?.hosts).toEqual(["192.168.1.2"]);
  });
});

describe("pairing rules", () => {
  it("makes a phone's name safe to show", () => {
    expect(cleanDeviceName("  Pixel\n8\t Pro  ")).toBe("Pixel 8 Pro");
    expect(cleanDeviceName("x".repeat(80))).toHaveLength(60);
    expect(cleanDeviceName("   ")).toBeNull();
    expect(cleanDeviceName(42)).toBeNull();
  });

  it("only offers private network addresses", () => {
    for (const ip of ["192.168.1.20", "10.1.2.3", "172.16.0.1", "172.31.255.254"])
      expect(isLanAddress(ip)).toBe(true);
    for (const ip of ["8.8.8.8", "172.32.0.1", "169.254.1.1", "127.0.0.1", "999.1.1.1", "fe80::1"])
      expect(isLanAddress(ip)).toBe(false);
  });
});
