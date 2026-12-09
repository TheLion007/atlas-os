import { randomInt } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  formatPhoneCode,
  makePhoneCode,
  normalizePhoneCode,
  PHONE_CODE_ALPHABET,
  PHONE_CODE_LENGTH,
} from "./phone-code";

describe("the backup code", () => {
  it("has 31 characters and none of 0, O, 1, I, L", () => {
    expect(PHONE_CODE_ALPHABET).toHaveLength(31);
    expect(new Set(PHONE_CODE_ALPHABET).size).toBe(31);
    for (const bad of "01OIL") expect(PHONE_CODE_ALPHABET).not.toContain(bad);
  });

  it("is made of 8 characters of the alphabet, from a cryptographic source", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 300; i++) {
      const code = makePhoneCode((n) => randomInt(n));
      expect(code).toMatch(/^[2-9A-HJKMNP-Z]{8}$/);
      expect(code).toHaveLength(PHONE_CODE_LENGTH);
      seen.add(code);
    }
    expect(seen.size).toBe(300);
  });

  it("uses every character, uniformly enough", () => {
    const count = new Map<string, number>();
    for (let i = 0; i < 4000; i++)
      for (const ch of makePhoneCode((n) => randomInt(n))) count.set(ch, (count.get(ch) ?? 0) + 1);
    expect(count.size).toBe(31);
    for (const n of count.values()) expect(n).toBeGreaterThan(700); // expected ≈ 1032
  });

  it("is shown as two groups of four and read back whatever the case or separators", () => {
    expect(formatPhoneCode("7K4M9QX2")).toBe("7K4M-9QX2");
    for (const typed of ["7K4M-9QX2", "7k4m 9qx2", " 7K4M9QX2 "])
      expect(normalizePhoneCode(typed)).toBe("7K4M9QX2");
  });

  it("refuses a confusable character or a wrong length instead of correcting it", () => {
    for (const bad of [
      "0K4M9QX2",
      "7KOM9QX2",
      "1K4M9QX2",
      "7I4M9QX2",
      "7L4M9QX2",
      "7K4M9QX",
      "7K4M9QX22",
      "",
    ])
      expect(normalizePhoneCode(bad), bad).toBeNull();
  });
});
