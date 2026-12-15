# Phone bundle — format `atlas-phone-bundle/1`

The contract between Atlas OS (this repository) and the phone app (separate repository). The phone
receives one **envelope**, opens it with its own key, and gets one **bundle**: the plan of the coming
days. Decision record: [`decisions/0003-phone-sync-proposal.fr.md`](./decisions/0003-phone-sync-proposal.fr.md).

- Built by `buildPhoneBundle()` ([`src/domain/phone-bundle.ts`](../src/domain/phone-bundle.ts)) from
  `exportablePlan()`: **locked projects, their content and their links are never in it** (same rule
  as the ICS file, see [PLANNING.md](./PLANNING.md)).
- Sealed by `sealBundle()` ([`src/server/phone/envelope.ts`](../src/server/phone/envelope.ts)).
- **Test vectors:** [`phone-bundle/vectors-v1.json`](./phone-bundle/vectors-v1.json). A phone
  implementation must open `envelope` with `key` and `device` to exactly `bundle`, and compute
  `envelope.rev` from `bundle`. Both repositories check these vectors in their tests.

How it travels (pairing, the local server) is not part of this format: see steps P2 and P3.

## Bundle (plaintext)

JSON, UTF-8. All days are the PC's local calendar days (`YYYY-MM-DD`), all times its local wall
clock (`HH:MM`, 24 h). All numbers are integers.

```jsonc
{
  "format": "atlas-phone-bundle/1",
  "generatedAt": "2026-12-07T08:00:00.000Z", // when the PC made it (UTC); "last sync X ago" uses the phone's clock
  "today": "2026-12-07", // the day the plan was computed for
  "from": "2026-12-07", // first day covered
  "to": "2027-01-03", // last day covered (28 days by default)
  "settings": { "dailyMinutes": 240, "dayStart": "09:00", "workDays": [0, 1, 2, 3, 4] }, // 0 = Monday
  "projects": [{ "id": "…", "title": "Maison", "color": "#5b6cf0" }], // only those referenced below
  "days": [
    {
      "day": "2026-12-07",
      "capacity": 240, // minutes this day may hold; 0 on a day off
      "minutes": 90, // sum of the blocks below
      "blocks": [
        {
          "taskId": "…",
          "title": "Peindre la cuisine",
          "projectId": "…", // or null (no project)
          "start": "09:00",
          "minutes": 90,
          "part": 1, // > 1 when a long task continues from a previous day
          "due": "2026-12-08", // or null
          "reason": "deadline", // "overdue" | "due" | "deadline" | "priority"
          "late": false, // planned after its due date
          "intensity": "heavy", // "light" or "heavy"; absent for a medium task (the default)
          "resume": true, // left unfinished and picked up again; absent otherwise
          "note": "Finish the ceiling", // the note left then; absent when there is none
        },
      ],
    },
  ],
  "items": [
    // deadlines ("due", all day) and reminders ("reminder", with a time or all day), not done
    { "id": "…", "kind": "due", "title": "…", "day": "2026-12-08", "time": null, "projectId": "…" },
  ],
  // tasks that do not fit between "from" and "to", with the work left; absent when everything fits
  "unscheduled": [{ "taskId": "…", "title": "…", "projectId": "…", "minutesLeft": 480 }],
}
```

`days` lists every day from `from` to `to`, in order, including days off and empty days. A phone
must ignore fields it does not know (later versions may add some); a different `format` value is a
different version and must be refused.

`minutes` counts only what is in the bundle: a locked block leaves a gap in the times, nothing else.

`tasks` (Atlas OS 1.5.6 and newer) holds, by task id and only for the tasks planned in `days`:
`intensity`, `effort` and `left` (minutes, `left` null unless declared), `note`, `since` (the day the
task was created) and `sessions` (`[id, minutes]` of the time already measured on it). The phone
starts “Not finished” from these; a PC that sends no `tasks` cannot receive it.

`done` (Atlas OS 1.6.0 and newer) lists the tasks finished on `today`, whether on the PC or from the
phone, so that the phone can keep them in the day instead of showing a new task in their place:
`taskId`, `title`, `projectId`, `intensity`, `minutes` (planned), `worked` (timed today, minutes)
and `at` (ISO, UTC). A task of a locked project, or the locked project itself, is never in it. It is
an array even when empty: its presence tells the phone that this PC can receive "Done".

## Envelope (what travels)

```json
{
  "format": "atlas-phone-envelope/1",
  "alg": "chacha20-poly1305",
  "device": "phone-test-1",
  "rev": "<base64url, 16 bytes>",
  "nonce": "<base64url, 12 bytes>",
  "ciphertext": "<base64url: ciphertext followed by the 16-byte tag>"
}
```

base64url is RFC 4648 §5 without padding.

### Keys

Each paired phone has its own random 32-byte `key`, given once through the pairing QR code. Two
sub-keys are derived with HKDF-SHA256 (RFC 5869), empty salt, 32 bytes of output:

```
encKey = HKDF(key, salt = "", info = "atlas-phone/1 enc")
revKey = HKDF(key, salt = "", info = "atlas-phone/1 rev")
```

### Revision tag

`rev` changes only when the content changes, so the phone can ask "anything new since `rev`?" and
skip a download. It is keyed, so it reveals nothing about the content to anyone else on the network.

```
content = canonical JSON of the bundle without the "generatedAt" key
rev     = base64url( HMAC-SHA256(revKey, UTF-8(content))[0..16] )
```

Canonical JSON: object keys sorted (by UTF-16 code units, i.e. JavaScript's default sort), no
whitespace, keys whose value is absent left out, strings escaped as `JSON.stringify` does
(non-ASCII characters are written as is, not as `\u` escapes).

### Sealing

```
aad        = UTF-8("atlas-phone-envelope/1|" + device + "|" + rev)
nonce      = 12 random bytes, new for every envelope
ciphertext = ChaCha20-Poly1305 (RFC 8439) with encKey, nonce, aad, over UTF-8(JSON of the bundle)
```

The JSON inside the envelope does not need to be canonical; only `rev` uses the canonical form.

### Opening (on the phone)

1. Refuse if `format` or `alg` is not the one above, or if `device` is not this phone's id.
2. Decrypt and verify the tag with `encKey`, `nonce` and the `aad` rebuilt from `device` and `rev`.
   Any change to the content, `rev` or `device` makes this fail: refuse the envelope.
3. Parse the JSON and check it is an `atlas-phone-bundle/1` (see `validateBundle()`); keep it.

Libraries that implement these primitives: Node `node:crypto` (not Electron's, which has no ChaCha20-Poly1305: Atlas OS uses `@noble/ciphers`), `@noble/ciphers` + `@noble/hashes`
(JavaScript, React Native), Python `cryptography`, libsodium (`crypto_aead_chacha20poly1305_ietf`).
The vector file was opened with Python's `cryptography` from this specification alone.

## Regenerating the vectors

Only when the format changes (then it is a new version, `/2`):

```
UPDATE_PHONE_VECTORS=1 npx vitest run tests/api/phone-bundle.test.ts
```
