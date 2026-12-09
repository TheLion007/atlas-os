import { describe, expect, it } from "vitest";
import {
  confirmation,
  deviceKeyFrom,
  generator,
  lvCat,
  prependLen,
  publicShare,
  same,
  sessionKey,
  sharedPoint,
} from "./cpace";

const hex = (s: string) => Uint8Array.from(Buffer.from(s.replace(/\s/g, ""), "hex"));
const toHex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const utf8 = (s: string) => new TextEncoder().encode(s);

// draft-irtf-cfrg-cpace-20, appendix B.3 (CPACE-RISTRETTO255-SHA512)
const PRS = utf8("Password");
const CI = hex("0b415f696e69746961746f720b425f726573706f6e646572");
const SID = hex("7e4b4791d6a8ef019b936c79fb7f2c57");
const ya = hex("da3d23700a9e5699258aef94dc060dfda5ebb61f02a5ea77fad53f4ff0976d08");
const yb = hex("d2316b454718c35362d83d69df6320f38578ed5984651435e2949762d900b80d");

describe("CPace, against the draft's test vectors", () => {
  it("prepend_len and lv_cat", () => {
    expect(toHex(prependLen(new Uint8Array()))).toBe("00");
    expect(toHex(prependLen(utf8("1234")))).toBe("0431323334");
    expect(toHex(prependLen(Uint8Array.from({ length: 128 }, (_, i) => i))).slice(0, 6)).toBe(
      "800100",
    );
    expect(toHex(lvCat(utf8("a"), utf8("bc")))).toBe("0161026263");
  });

  it("generator, messages, shared point and ISK", () => {
    const g = generator(PRS, CI, SID);
    expect(toHex(g.toBytes())).toBe(
      "222b6b195fe84b1652badb6f6a3ae3d24341e7306967f0b8115b40d5698c7e56",
    );
    const Ya = publicShare(g, ya);
    const Yb = publicShare(g, yb);
    expect(toHex(Ya)).toBe("d6bac480f2c386c394efc7c47adb9925dcd2630b64f240c50f8d0eec482b9157");
    expect(toHex(Yb)).toBe("3ea7e0b19560d7c0b0f5734f63b955286dfa8232b5ebe63324e2d9e7433f7258");
    const K = "80b69a8a76457ab6a4d7f887a4bf6b55a2f80ac19c333f917a05fc9887c8b40f";
    expect(toHex(sharedPoint(ya, Yb))).toBe(K);
    expect(toHex(sharedPoint(yb, Ya))).toBe(K);
    const isk = sessionKey(sharedPoint(ya, Yb), SID, Ya, utf8("ADa"), Yb, utf8("ADb"));
    expect(toHex(isk)).toBe(
      "b69effbf61b51d56401c0f65601abe428de8206feaaf0e32198896dcae7b35cd2b38950a39dfd5d4a79164614c2984f7daa460b588c1e80c3fa2068af7900447",
    );
  });

  it("a different code gives different keys and confirmations", () => {
    const run = (a: string, b: string) => {
      const Ya = publicShare(generator(utf8(a), CI, SID), ya);
      const Yb = publicShare(generator(utf8(b), CI, SID), yb);
      const empty = new Uint8Array();
      return [
        sessionKey(sharedPoint(ya, Yb), SID, Ya, empty, Yb, empty),
        sessionKey(sharedPoint(yb, Ya), SID, Ya, empty, Yb, empty),
      ] as const;
    };
    const [a1, b1] = run("7K4M9QX2", "7K4M9QX2");
    expect(same(confirmation(a1, "phone", SID), confirmation(b1, "phone", SID))).toBe(true);
    expect(same(deviceKeyFrom(a1), deviceKeyFrom(b1))).toBe(true);
    const [a2, b2] = run("7K4M9QX2", "7K4M9QX3");
    expect(same(confirmation(a2, "phone", SID), confirmation(b2, "phone", SID))).toBe(false);
    expect(same(deviceKeyFrom(a2), deviceKeyFrom(b2))).toBe(false);
  });

  it("refuses an invalid or identity element", () => {
    expect(() => sharedPoint(ya, new Uint8Array(32))).toThrow(/identity|invalid/);
    expect(() => sharedPoint(ya, new Uint8Array(32).fill(0xff))).toThrow(/invalid/);
  });
});
