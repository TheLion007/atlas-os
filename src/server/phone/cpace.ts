import { ristretto255, ristretto255_hasher } from "@noble/curves/ed25519.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { hmac } from "@noble/hashes/hmac.js";
import { sha256, sha512 } from "@noble/hashes/sha2.js";

/**
 * CPace, a password-authenticated key exchange (PAKE): the phone and the PC turn the short backup
 * code into a shared secret without ever sending the code or anything one can guess it from. Someone
 * listening to the Wi-Fi sees two group elements and learns nothing they can test a guess against
 * offline: each guess needs an answer from the PC, and the PC allows 5.
 *
 * This is draft-irtf-cfrg-cpace (CFRG), suite CPACE-RISTRETTO255-SHA512, initiator/responder, over
 * the audited @noble/curves and @noble/hashes. The test vectors of the draft (appendix B.3) are in
 * tests/cpace.test.mjs. The same file is used by Atlas OS (src/server/phone/cpace.ts) and the phone
 * app (src/protocol/cpace.ts): keep them identical.
 *
 * Pure: no randomness of its own (the caller passes the secret scalar bytes).
 */

const DSI = utf8("CPaceRistretto255");
const DSI_ISK = utf8("CPaceRistretto255_ISK");
const S_IN_BYTES = 128; // SHA-512 input block

function utf8(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of parts) {
    out.set(p, i);
    i += p.length;
  }
  return out;
}

/** The length of `data` in LEB128, then `data`. */
export function prependLen(data: Uint8Array): Uint8Array {
  const len: number[] = [];
  let n = data.length;
  for (;;) {
    len.push(n < 128 ? n : (n & 0x7f) + 0x80);
    n >>= 7;
    if (n === 0) break;
  }
  return concat(Uint8Array.from(len), data);
}

export function lvCat(...parts: Uint8Array[]): Uint8Array {
  return concat(...parts.map(prependLen));
}

/** The password-derived generator g (draft §7.3, ristretto255 element derivation of SHA-512). */
export function generator(prs: Uint8Array, ci: Uint8Array, sid: Uint8Array) {
  const zpad = Math.max(0, S_IN_BYTES - 1 - prependLen(prs).length - prependLen(DSI).length);
  const genStr = lvCat(DSI, prs, new Uint8Array(zpad), ci, sid);
  return ristretto255_hasher.deriveToCurve!(sha512(genStr));
}

/** A secret scalar from bytes (little endian, reduced modulo the group order); never zero. */
function scalar(bytes: Uint8Array): bigint {
  let n = 0n;
  for (let i = bytes.length - 1; i >= 0; i--) n = (n << 8n) | BigInt(bytes[i]!);
  n %= ristretto255.Point.Fn.ORDER;
  if (n === 0n) throw new Error("cpace: zero scalar");
  return n;
}

/** The message to send: y·g, encoded (32 bytes). `secret` is at least 32 random bytes (64 advised). */
export function publicShare(g: ReturnType<typeof generator>, secret: Uint8Array): Uint8Array {
  return g.multiply(scalar(secret)).toBytes();
}

/** The shared point K = y·Y; refuses a message that is not a valid element or gives the identity. */
export function sharedPoint(secret: Uint8Array, other: Uint8Array): Uint8Array {
  let point;
  try {
    point = ristretto255.Point.fromBytes(other);
  } catch {
    throw new Error("cpace: invalid element");
  }
  const k = point.multiply(scalar(secret));
  if (k.is0()) throw new Error("cpace: identity element");
  return k.toBytes();
}

/** The session key ISK (64 bytes), the same on both sides when the codes match. */
export function sessionKey(
  k: Uint8Array,
  sid: Uint8Array,
  ya: Uint8Array,
  ada: Uint8Array,
  yb: Uint8Array,
  adb: Uint8Array,
): Uint8Array {
  const transcript = concat(lvCat(ya, ada), lvCat(yb, adb));
  return sha512(concat(lvCat(DSI_ISK, sid, k), transcript));
}

/** What the two sides do with ISK, beyond the draft: the phone's key, and the two confirmations. */
export function deviceKeyFrom(isk: Uint8Array): Uint8Array {
  return hkdf(sha256, isk, new Uint8Array(0), utf8("atlas-phone/1 code device key"), 32);
}

export function confirmation(isk: Uint8Array, who: "phone" | "pc", sid: Uint8Array): Uint8Array {
  const key = hkdf(sha256, isk, new Uint8Array(0), utf8("atlas-phone/1 code confirm"), 32);
  return hmac(sha256, key, concat(utf8(`atlas-pair-code/1|${who}|`), sid));
}

/** Constant-time equality. */
export function same(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i]! ^ b[i]!;
  return d === 0;
}

/** Both sides use these fixed identities: the phone does not know the PC before it pairs. */
export const CI = lvCat(utf8("atlas-phone/1 initiator"), utf8("atlas-phone/1 responder"));
