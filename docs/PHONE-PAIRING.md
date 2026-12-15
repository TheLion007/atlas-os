# Pairing a phone — `atlas-os://pair`, version 1

Step P2 of the phone sync ([decision record](./decisions/0003-phone-sync-proposal.fr.md)). A phone
is paired once, by scanning a QR code shown in **Settings › Phone**. No account is involved: the
QR code itself gives the phone its secret key. What the phone then receives is specified in
[PHONE-BUNDLE.md](./PHONE-BUNDLE.md).

## The QR code

It holds one link (`buildPairingUri()` / `parsePairingUri()`,
[`src/domain/phone-pairing.ts`](../src/domain/phone-pairing.ts)):

```
atlas-os://pair?v=1&pc=<uuid>&name=<PC name>&hosts=<ipv4,ipv4>&port=47613&device=<id>&key=<key>&exp=<unix seconds>
```

| Field    | Meaning                                                                                      |
| -------- | -------------------------------------------------------------------------------------------- |
| `v`      | `1`. Any other value: refuse.                                                                |
| `pc`     | This installation's id (random, never the owner id). Lets the phone recognise its PC later.  |
| `name`   | The PC's name, to show (at most 60 characters).                                              |
| `hosts`  | The PC's private IPv4 addresses on the local network (10/8, 172.16/12, 192.168/16), up to 4. |
| `port`   | Where the phone server listens (step P3): 47613.                                             |
| `device` | The id given to this phone, 16–64 characters `[A-Za-z0-9_-]`.                                |
| `key`    | The phone's 32-byte secret key, base64url without padding (43 characters).                   |
| `exp`    | When the code stops working (5 minutes after it was shown).                                  |

The code is shown only on demand, works **for one phone only** (the first that proves it), and
**expires after 5 minutes**. Showing a new code cancels the previous one; so does "Cancel". The page
warns that the code holds a secret and must not be shared, not even as a screenshot.

### Compatibility with the phone app

[`phone-bundle/pairing-links-v1.json`](./phone-bundle/pairing-links-v1.json) lists links exactly
as Atlas OS writes them (accents, several addresses…), the offer a reader must get from each, and
links a reader must refuse. Atlas OS checks that it writes and reads exactly these
(`src/domain/phone-pairing-compat.test.ts`) and that the QR image it draws decodes back to each
link (`src/components/phone/qr-decode.test.tsx`, with the `jsqr` decoder). The phone app keeps a
copy of the file and checks that its own reader gets the same offers.

## Proving the scan

The phone answers with a random nonce and a proof that it holds the key (same key derivation as
the bundle):

```
authKey = HKDF-SHA256(key, salt = "", info = "atlas-phone/1 auth", 32 bytes)
proof   = base64url( HMAC-SHA256(authKey, "atlas-pair/1|" + device + "|" + nonce) )
```

```
POST /phone/v1/pair            (the phone server of step P3, on the local network)
→ forwarded to POST /api/phone/pair on the app's own local server
{ "device": "<id>", "name": "Pixel 8", "nonce": "<16–64 chars [A-Za-z0-9_-]>", "proof": "<base64url>" }

201 { "pc": { "id", "name" }, "phone": { "id", "name", "pairedAt", "lastSeenAt" } }
404 unknown_code   no such code (already used, cancelled, replaced, or never shown)
410 expired_code   the 5 minutes are over (for 10 minutes, and only to a request that carries this offer's `device`)
403 bad_proof      the proof does not match: the key is wrong
400 validation     missing name, bad nonce…
```

The name is cleaned before it is stored and shown: one line, trimmed, at most 60 characters.

## Backup code (Atlas OS 1.4.0)

When the camera cannot scan the QR code, the phone can pair by hand with the **address of the PC**
and an **8-character backup code**, both shown in Settings › Phone next to the QR code.

- **Alphabet:** `23456789ABCDEFGHJKMNPQRSTUVWXYZ` (31 characters: no 0, O, 1, I or L), made with
  Node's cryptographic generator; about 40 bits. Shown as `7K4M-9QX2`; case, spaces and the dash
  do not matter, a character outside the alphabet makes the code invalid (`normalizePhoneCode`,
  [`src/domain/phone-code.ts`](../src/domain/phone-code.ts)).
- **Same offer as the QR code:** valid 5 minutes, one phone, one active at a time ("New code"
  replaces both; Cancel hides both).
- **5 wrong tries burn it:** the 5th wrong proof deletes the offer (QR code included) and answers
  `429 too_many`. Wrong tries from every address count together.
- **One minute pause per address:** the phone server answers `429 slow_down` for 60 seconds to an
  address that got 5 wrong proofs, whatever it asks.
- **The code and the key never cross the network.** Phone and PC run **CPace**
  ([draft-irtf-cfrg-cpace](https://datatracker.ietf.org/doc/draft-irtf-cfrg-cpace/), suite
  CPACE-RISTRETTO255-SHA512, initiator/responder) with the code as the password. Someone listening
  to the Wi-Fi sees two group elements and cannot test a guess offline: every guess needs an answer
  from the PC, and the PC allows 5. Implementation:
  [`src/server/phone/cpace.ts`](../src/server/phone/cpace.ts), over `@noble/curves` and
  `@noble/hashes`, checked against the draft's test vectors (appendix B.3).

```
POST /phone/v1/pair-code/start    → /api/phone/pair-code/start
{ "sid": "<16 random bytes, base64url>", "ya": "<32 bytes: the phone's CPace message>" }
200 { "yb": "<32 bytes: the PC's CPace message>" }

POST /phone/v1/pair-code/finish   → /api/phone/pair-code/finish
{ "sid", "ya", "confirm": "<base64url HMAC>", "name": "Pixel 8" }
201 { "pc": { "id", "name" }, "device": "<id>", "confirm": "<the PC's HMAC>", "phone": { … } }
404 unknown_code   no code on screen (used, cancelled, replaced or burned)
410 expired_code   the 5 minutes are over. Given for 10 minutes, and only to a request that proves it
                   knows the code (in /finish); round 1 and any other request get what they get with no
                   code at all (404 unknown_code). After 10 minutes: 404.
403 bad_proof      the typed code is wrong (counts as a try)
429 too_many       the 5th wrong try: the code is burned      429 slow_down  this address is paused
```

```
CI      = lv_cat("atlas-phone/1 initiator", "atlas-phone/1 responder")      PRS = the 8 characters
g       = CPace generator(PRS, CI, sid)           ya = random scalar, Ya = ya·g, Yb = yb·g (no AD)
ISK     = CPace session key (initiator/responder, no associated data)
confirm = HMAC-SHA256(HKDF-SHA256(ISK, "", "atlas-phone/1 code confirm", 32), "atlas-pair-code/1|" + who + "|" + sid)
          with who = "phone" (sent in /finish) or "pc" (in the answer)
key     = HKDF-SHA256(ISK, salt = "", info = "atlas-phone/1 code device key", 32 bytes)
```

The PC's secret scalar is derived from a random secret stored with the pending code, the session
and the phone's message, so no state is kept in memory between the two requests. The phone checks
the PC's `confirm` too, so something answering in its place is detected. From then on the phone
is paired exactly like one that scanned the QR code, with `key` as its key and `device` as its id.

## The phone server (step P3)

Atlas OS's own server only listens on 127.0.0.1. A separate tiny server in the desktop app
([`electron/phone-server.cjs`](../electron/phone-server.cjs), no dependency) is the only thing that
listens on the local network, on port **47613**, and **only while a phone is paired or a QR code is
on screen** (it checks every 5 seconds). It serves private-network and loopback callers only, caps
bodies at 4 KB and limits each address to 120 requests a minute. Windows asks once to allow Atlas
OS on private networks the first time it listens.

**It answers only paired phones.** The one exception is pairing itself, and only during the
5 minutes a QR code is on screen. Everything else (an unknown path, an unpaired or removed phone,
a wrong signature, a pairing attempt with no code on screen) gets the very same answer,
`404 {"error":{"code":"not_found"}}`, so nothing tells an outsider that Atlas OS is there.

```
GET  /phone/v1/hello    → GET  /api/phone/hello    signed "hello" → { "format": "atlas-phone-server/1", "pc": { "id" } }
POST /phone/v1/pair     → POST /api/phone/pair     only while a QR code is shown (see "Proving the scan")
POST /phone/v1/pair-code/start|finish → /api/phone/pair-code/…   only while a code is shown (see "Backup code")
GET  /phone/v1/bundle   → GET  /api/phone/bundle   signed "get" (see below)
```

**Finding the PC again.** There is no mDNS (it would need a native dependency packaged outside
the app). The phone keeps the PC's id and addresses from the QR code. When none answers it can try
the addresses of its own /24 network, or **an address typed by hand**: Settings › Phone shows
"This PC's address" (for example `192.168.0.138:47613`). In both cases the phone sends a signed
`hello` and keeps the address only if the answer's `pc.id` is its PC.

## Light standby (step P4)

With the window closed the database is stopped, and the phone server answers from memory
([`electron/phone-standby.cjs`](../electron/phone-standby.cjs)): `hello` and `bundle` behave as
below, with the same refusals; the bundle is the one prepared when the window was closed, so its
`generatedAt` does not move; pairing is not possible. The desktop shell gets the keys and the sealed
bundles from `GET /api/phone/standby`, which answers only to a secret the window never sees.
Nothing changes for the phone.

## Signed requests

Requests from a paired phone are signed with its key:

```
x-atlas-device: <device id>
x-atlas-time:   <phone clock, Unix milliseconds>
x-atlas-nonce:  <16–64 chars [A-Za-z0-9_-], new for every request>
x-atlas-sig:    base64url(HMAC-SHA256(authKey, "atlas-<what>/1|" + device + "|" + time + "|" + nonce))
                with <what> = "hello" for /phone/v1/hello and "get" for /phone/v1/bundle
x-atlas-rev:    <the envelope rev the phone already has>   (bundle only, optional)
```

The two kinds cannot be swapped: a "get" signature is not a valid "hello" and the other way round.

```
GET /phone/v1/bundle
200 <atlas-phone-envelope/1>, ETag: <rev>      (PHONE-BUNDLE.md)
304                                             nothing new since x-atlas-rev
404 not_found         not paired, removed, or a wrong signature (indistinguishable)
401 stale_request     clock more than 5 min off   (only with a valid signature)
401 replayed          nonce already used          (only with a valid signature)
```

The desktop app adds the owner's planner settings (daily load, working days, day start) to the
request it forwards, so the phone gets the same plan as Calendar › Planning. A successful request
(hello or bundle) updates the phone's "last seen".

## Trying it without a phone

[`scripts/fake-phone.mjs`](../scripts/fake-phone.mjs) plays the phone, written from these
specifications only (it imports nothing from Atlas OS). From another computer on the same Wi-Fi,
with Node 22+:

```
node scripts/fake-phone.mjs pair "<the atlas-os://pair?… link>" "My laptop"
node scripts/fake-phone.mjs sync
node scripts/fake-phone.mjs find
node scripts/fake-phone.mjs use 192.168.0.138:47613
```

Read the link from the QR code with any QR reader app. `sync` prints the next planned days, then
"Up to date" while nothing changes. `use` is the address typed by hand. In development (without the desktop app), run the phone server
next to `npm run dev` with `node electron/phone-server.cjs http://127.0.0.1:3000`.

## On the PC

- Table `phone_devices` (owner-only RLS): one row per phone, `pending` while its code is on screen,
  `paired` after the proof. The key stays in the local database only; it is never returned once
  the code is spent.
- Table `phone_hub`: this installation's `pc_id`.
- **Settings › Phone** lists the paired phones (name, when paired, last seen) and removes one after
  confirmation. Removing a phone deletes its row and its key: it can no longer receive anything.

## API (the app's own local server, authenticated like every other route)

```
GET    /api/phone               { pc, phones, offer }
GET    /api/phone/bundle        the sealed bundle for a signed phone request (via the phone server)   offer = the code on screen, or null
POST   /api/phone/offer         show a new code (cancels the previous one)
DELETE /api/phone/offer         hide the code: it stops working
POST   /api/phone/pair          the phone's proof (see above)
DELETE /api/phone/phones/:id    remove a phone
```

Tests: `src/domain/phone-pairing.test.ts`, `tests/api/phone-pairing.test.ts`, `tests/api/phone-serve.test.ts`, `tests/unit/phone-server.test.ts`,
`src/components/phone/phone-card.test.tsx`.

## Sessions from the phone

The phone times work sessions (timer or stopwatch) and hands them back with
`POST /phone/v1/sessions`, signed like the other requests with `what = "sessions"`. The body is
sealed with a key of its own direction:

```
upKey = HKDF-SHA256(key, salt = "", info = "atlas-phone/1 up", 32 bytes)
aad   = "atlas-phone-sessions/1|" + device + "|" + time + "|" + request nonce
body  = { "format": "atlas-phone-sessions/1", "nonce": base64url(12 bytes),
          "ciphertext": base64url(ChaCha20-Poly1305(upKey, nonce, aad, {"sessions": [...]})) }
```

Each session: `id` (when it ended, in ms, made unique with a fraction), `day`, `from`, `to`,
`minutes`, `projectId`, `task`. At most 40 in a request; sending one twice changes nothing. The
answer is `{ ids, proof }` with `proof = base64url(HMAC-SHA256(upKey, "atlas-ack/1|" + request
nonce + "|" + ids joined by ","))`; the phone marks a session as sent only when the proof holds.
The PC answers only while Atlas OS is open (not from the standby): the phone keeps what it has not
handed over and tries again.

## Not finished from the phone

Atlas OS 1.5.6 and newer. The phone says a task is not finished with `POST /phone/v1/unfinished`,
signed with `what = "unfinished"` and sealed with the same key as the sessions, under its own name:

```
aad   = "atlas-phone-unfinished/1|" + device + "|" + time + "|" + request nonce
body  = { "format": "atlas-phone-unfinished/1", "nonce": base64url(12 bytes),
          "ciphertext": base64url(ChaCha20-Poly1305(upKey, nonce, aad, {"entries": [entry]})) }
```

One entry per request: `id` (as for sessions), `taskId`, `title`, `note` (at most 6000), `minutes`
(time left), `madeAt` (ms), `day`, `time`, `lang` and `base` (`note`, `minutes`: what the phone's
copy said). The answer is the same `{ ids, proof }`. Sending an entry twice changes nothing.

Each entry is written to the journal `phone_unfinished`, then met with the task:

| The task on the PC                          | What happens                                                               |
| ------------------------------------------- | -------------------------------------------------------------------------- |
| Its note and time are still those of `base` | The entry is applied; the task is picked up after `day`                    |
| Changed on the PC in between                | Both are kept in the note; the later one (`madeAt` or `updated_at`) counts |
| Done, dropped or in the trash               | Not reopened; the note and time are filed on it                            |
| Gone for good                               | Only the journal keeps it; the window shows the note                       |

A phone knows the PC can receive this from the bundle's `tasks` field. The standby does not take it:
the phone keeps the entry and sends it when Atlas OS is open.

## Done from the phone

Atlas OS 1.6.0 and newer. The phone says a task is done with `POST /phone/v1/done`, signed with
`what = "done"` and sealed like "Not finished", under its own name (`atlas-phone-done/1` in the
additional data and in `format`). One entry per request: `id` (as for sessions), `taskId`, `title`,
`madeAt` (ms), `day`, `time` and `lang`. The answer is the same `{ ids, proof }`; sending an entry
twice changes nothing.

Each entry is written to the journal `phone_done`; the task is then closed (status `done`, which
also writes the work journal) if it was still open. A task already closed, dropped or gone is left
as it is.

A phone knows the PC can receive this from the bundle's `done` field (an array, empty when nothing
was finished today). The standby does not take it: the phone keeps the entry and sends it when
Atlas OS is open.
