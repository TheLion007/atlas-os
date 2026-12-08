import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { contentOf, validateBundle, type PhoneBundle } from "@/domain/phone-bundle";

/**
 * The phone bundle, sealed for one phone (format `atlas-phone-envelope/1`, see
 * docs/PHONE-BUNDLE.md). Each paired phone has its own 32-byte key, given once through the QR
 * code. Anyone else on the Wi-Fi can see that a sync happens and its size, nothing more: the
 * content is encrypted and any change to it is detected.
 *
 *   encKey = HKDF-SHA256(key, salt = "", info = "atlas-phone/1 enc", 32 bytes)
 *   revKey = HKDF-SHA256(key, salt = "", info = "atlas-phone/1 rev", 32 bytes)
 *   rev    = base64url(HMAC-SHA256(revKey, canonical content without generatedAt)[0..16])
 *   aad    = "atlas-phone-envelope/1|" + device + "|" + rev
 *   sealed = ChaCha20-Poly1305 (RFC 8439, 12-byte random nonce)(encKey, nonce, aad, JSON(bundle))
 *
 * Only Node's own crypto is used: no dependency. The phone side needs ChaCha20-Poly1305, HKDF and
 * HMAC-SHA256, available in every mainstream crypto library.
 */

export const ENVELOPE_FORMAT = "atlas-phone-envelope/1";
export const KEY_BYTES = 32;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

export interface Envelope {
  format: typeof ENVELOPE_FORMAT;
  alg: "chacha20-poly1305";
  /** The paired phone this is sealed for. */
  device: string;
  /** Changes only when the content changes: the phone can ask "anything new since rev X?". */
  rev: string;
  nonce: string;
  /** Ciphertext followed by the 16-byte tag, base64url. */
  ciphertext: string;
}

export class EnvelopeError extends Error {
  constructor(
    readonly code: "format" | "device" | "tampered" | "invalid",
    message: string,
  ) {
    super(message);
  }
}

const b64 = (b: Buffer) => b.toString("base64url");
const unb64 = (s: string) => Buffer.from(s, "base64url");

/** A fresh key for a newly paired phone. */
export const newDeviceKey = (): Buffer => randomBytes(KEY_BYTES);

function subKey(key: Buffer, use: "enc" | "rev" | "auth"): Buffer {
  if (key.length !== KEY_BYTES) throw new EnvelopeError("invalid", "A phone key is 32 bytes.");
  return Buffer.from(hkdfSync("sha256", key, Buffer.alloc(0), `atlas-phone/1 ${use}`, KEY_BYTES));
}

/** The revision tag of a bundle's content. Keyed, so it reveals nothing about the content. */
export function revisionOf(key: Buffer, bundle: PhoneBundle): string {
  return b64(
    createHmac("sha256", subKey(key, "rev"))
      .update(contentOf(bundle), "utf8")
      .digest()
      .subarray(0, 16),
  );
}

/**
 * The proof a phone gives that it scanned the QR code (docs/PHONE-PAIRING.md):
 *   authKey = HKDF-SHA256(key, salt = "", info = "atlas-phone/1 auth")
 *   proof   = base64url(HMAC-SHA256(authKey, "atlas-pair/1|" + device + "|" + nonce))
 */
export function pairingProof(key: Buffer, device: string, nonce: string): string {
  return b64(
    createHmac("sha256", subKey(key, "auth"))
      .update(`atlas-pair/1|${device}|${nonce}`, "utf8")
      .digest(),
  );
}

/** Compares two proofs in constant time. */
export const sameProof = (a: string, b: string): boolean => timingSafeEqualText(a, b);

const aadOf = (device: string, rev: string) =>
  Buffer.from(`${ENVELOPE_FORMAT}|${device}|${rev}`, "utf8");

export function sealBundle(
  bundle: PhoneBundle,
  opts: { device: string; key: Buffer; nonce?: Buffer },
): Envelope {
  const nonce = opts.nonce ?? randomBytes(NONCE_BYTES);
  if (nonce.length !== NONCE_BYTES) throw new EnvelopeError("invalid", "The nonce is 12 bytes.");
  const rev = revisionOf(opts.key, bundle);
  const cipher = createCipheriv("chacha20-poly1305", subKey(opts.key, "enc"), nonce, {
    authTagLength: TAG_BYTES,
  });
  cipher.setAAD(aadOf(opts.device, rev), { plaintextLength: 0 });
  const body = Buffer.concat([cipher.update(JSON.stringify(bundle), "utf8"), cipher.final()]);
  return {
    format: ENVELOPE_FORMAT,
    alg: "chacha20-poly1305",
    device: opts.device,
    rev,
    nonce: b64(nonce),
    ciphertext: b64(Buffer.concat([body, cipher.getAuthTag()])),
  };
}

/** Opens an envelope (what the phone does). Throws `EnvelopeError` on anything wrong. */
export function openEnvelope(env: unknown, key: Buffer, device: string): PhoneBundle {
  const e = env as Partial<Envelope> | null;
  if (!e || e.format !== ENVELOPE_FORMAT || e.alg !== "chacha20-poly1305")
    throw new EnvelopeError("format", "Not an atlas-phone-envelope/1.");
  if (typeof e.device !== "string" || !timingSafeEqualText(e.device, device))
    throw new EnvelopeError("device", "Sealed for another phone.");
  if (typeof e.rev !== "string" || typeof e.nonce !== "string" || typeof e.ciphertext !== "string")
    throw new EnvelopeError("format", "Missing fields.");
  const nonce = unb64(e.nonce);
  const sealed = unb64(e.ciphertext);
  if (nonce.length !== NONCE_BYTES || sealed.length < TAG_BYTES)
    throw new EnvelopeError("format", "Bad sizes.");
  let text: string;
  try {
    const decipher = createDecipheriv("chacha20-poly1305", subKey(key, "enc"), nonce, {
      authTagLength: TAG_BYTES,
    });
    decipher.setAAD(aadOf(e.device, e.rev), { plaintextLength: 0 });
    decipher.setAuthTag(sealed.subarray(sealed.length - TAG_BYTES));
    text = Buffer.concat([
      decipher.update(sealed.subarray(0, sealed.length - TAG_BYTES)),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw new EnvelopeError("tampered", "Wrong key, or the envelope was changed.");
  }
  const checked = validateBundle(JSON.parse(text));
  if (!checked.ok) throw new EnvelopeError("invalid", `Not a valid bundle: ${checked.reason}.`);
  return checked.bundle;
}

function timingSafeEqualText(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}
