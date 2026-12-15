import { mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "vitest";
import { createOffer } from "@/server/phone/pairing";
import { createApiHarness } from "../support/pglite-db";
import { phoneForward, seed } from "../support/phone-forward";

/**
 * Not a test of its own: Atlas OS's real phone server on the network, over a throw-away database
 * with made-up data, for the phone app's emulator walk (atlas-os-mobile, tools/emulator).
 *
 *   ATLAS_PHONE_LIVE=1 npx vitest run tests/api/phone-live
 *
 * A control port (this computer only) lets the walk ask for a pairing code, read what arrived,
 * change the task as its owner would, and stop.
 */
const require = createRequire(import.meta.url);
const phoneServer = require("../../electron/phone-server.cjs");
const PHONE_PORT = 47613;
const CONTROL_PORT = 47614;
/** Every day a working day, so the walk finds its task whenever it runs. */
const PLANNER = "dailyMinutes=600&workDays=0,1,2,3,4,5,6&dayStart=09:00";

describe.skipIf(!process.env.ATLAS_PHONE_LIVE)("the live phone server", () => {
  it("serves until told to stop", { timeout: 45 * 60_000 }, async () => {
    const h = await createApiHarness();
    const dir = await mkdtemp(path.join(tmpdir(), "atlas-live-"));
    process.env.ATLAS_DATA_ROOT = dir;
    const user = h.newUser();
    const made = await seed(user, { crowd: process.env.ATLAS_PHONE_CROWD === "1" });
    const phones = phoneServer.createPhoneServer({
      forward: phoneForward(() => user),
      plannerQuery: () => PLANNER,
      port: PHONE_PORT,
    });
    await phones.start();

    let stop = () => {};
    const stopped = new Promise<void>((resolve) => (stop = resolve));
    const control = http.createServer((req, res) => {
      void (async () => {
        const answer = (body: unknown) => {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify(body));
        };
        if (req.url === "/offer") {
          const offer = await createOffer(h.db, user, { hosts: ["10.0.2.2"] });
          return answer({ code: offer.code });
        }
        if (req.url === "/state") {
          const paired = await h.pg.query<{ n: number }>(
            "select count(*)::int as n from public.phone_devices where status = 'paired'",
          );
          return answer({
            phones: paired.rows[0]!.n,
            task: await made.details(),
            journal: await made.journal(),
            sessions: await made.sessions(),
            done: (
              await h.pg.query<{ task_id: string; outcome: string }>(
                "select task_id, outcome from public.phone_done order by received_at",
              )
            ).rows,
            ids: [made.task, ...made.crowd],
            statuses: Object.fromEntries(
              await Promise.all(
                [made.task, ...made.crowd].map(async (id) => [id, await made.status(id)] as const),
              ),
            ),
          });
        }
        if (req.url === "/edit") {
          await made.patch({ details: { resumeNote: "Note du PC", remainingEffort: 3 } });
          return answer({});
        }
        if (req.url === "/stop") {
          answer({});
          return stop();
        }
        res.writeHead(404).end();
      })().catch((e) => res.writeHead(500).end(String(e)));
    });
    await new Promise<void>((resolve) => control.listen(CONTROL_PORT, "127.0.0.1", resolve));
    console.log("live phone server ready");
    await stopped;
    control.close();
    await phones.stop();
    await rm(dir, { recursive: true, force: true });
    await h.close();
  });
});
