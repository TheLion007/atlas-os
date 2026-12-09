/**
 * The backup code for pairing a phone by hand: 8 characters, shown as two groups of 4
 * ("7K4M-9QX2"). It stands in for the QR code, so it is as short-lived (5 minutes), single use,
 * and only one is active at a time.
 *
 * The alphabet leaves out what is easily mistaken for something else: no 0, O, 1, I or L. That
 * leaves 31 characters, so 8 of them are about 40 bits. The code is never sent: phone and PC use
 * it as the password of a key exchange (CPace, see docs/PHONE-PAIRING.md), and the PC allows
 * 5 wrong tries before the code is burned.
 */

export const PHONE_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const PHONE_CODE_LENGTH = 8;
/** Wrong tries after which the code is burned. */
export const PHONE_CODE_MAX_ATTEMPTS = 5;
/** How long one address is paused after it used up its tries. */
export const PHONE_PAUSE_MS = 60 * 1000;

/** "7K4M9QX2" → "7K4M-9QX2". */
export function formatPhoneCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/**
 * What was typed → the 8 characters, or null. Case, spaces and dashes do not matter; a character
 * outside the alphabet (a 0, an O…) makes it invalid rather than being "corrected".
 */
export function normalizePhoneCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[\s-]/g, "");
  if (code.length !== PHONE_CODE_LENGTH) return null;
  for (const ch of code) if (!PHONE_CODE_ALPHABET.includes(ch)) return null;
  return code;
}

/** A code from a source of uniform integers below `n` (the server passes crypto.randomInt). */
export function makePhoneCode(randomBelow: (n: number) => number): string {
  let code = "";
  for (let i = 0; i < PHONE_CODE_LENGTH; i++) {
    const k = randomBelow(PHONE_CODE_ALPHABET.length);
    code += PHONE_CODE_ALPHABET[k]!;
  }
  return code;
}
