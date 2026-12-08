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
410 expired_code   the 5 minutes are over
403 bad_proof      the proof does not match: the key is wrong
400 validation     missing name, bad nonce…
```

The name is cleaned before it is stored and shown: one line, trimmed, at most 60 characters.

## On the PC

- Table `phone_devices` (owner-only RLS): one row per phone, `pending` while its code is on screen,
  `paired` after the proof. The key stays in the local database only; it is never returned once
  the code is spent.
- Table `phone_hub`: this installation's `pc_id`.
- **Settings › Phone** lists the paired phones (name, when paired, last seen) and removes one after
  confirmation. Removing a phone deletes its row and its key: it can no longer receive anything.

## API (the app's own local server, authenticated like every other route)

```
GET    /api/phone               { pc, phones, offer }   offer = the code on screen, or null
POST   /api/phone/offer         show a new code (cancels the previous one)
DELETE /api/phone/offer         hide the code: it stops working
POST   /api/phone/pair          the phone's proof (see above)
DELETE /api/phone/phones/:id    remove a phone
```

Tests: `src/domain/phone-pairing.test.ts`, `tests/api/phone-pairing.test.ts`,
`src/components/phone/phone-card.test.tsx`.
