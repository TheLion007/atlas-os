import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { applyMigration, createMigratedDb, OWNER } from "./helpers";

/** The planning migrations on a database that already holds tasks, then applied a second time. */
const FILE = "20261214100000_task_intensity.sql";
const UNFINISHED = "20261214110000_task_unfinished.sql";
const TASK = "33333333-3333-4333-8333-333333333333";
let db: PGlite;

beforeAll(async () => {
  db = await createMigratedDb({ before: FILE });
  await db.exec(`
    insert into public.objects (id, type, title, owner_id)
      values ('${TASK}', 'task', 'Sand the floor', '${OWNER}');
    insert into public.task_details (id, owner_id, description, due, effort)
      values ('${TASK}', '${OWNER}', 'two coats', '2026-12-20', 2);
  `);
  await applyMigration(db, FILE);
  await applyMigration(db, UNFINISHED);
}, 60_000);

afterAll(async () => {
  await db.close();
});

const row = async () =>
  (
    await db.query<Record<string, unknown>>(
      "select description, due::text, effort::float, intensity from public.task_details",
    )
  ).rows;

describe("task planning migrations", () => {
  it("give existing tasks no note and nothing to pick up", async () => {
    const { rows } = await db.query(
      "select resume_note, remaining_effort, resume_after from public.task_details",
    );
    expect(rows).toEqual([{ resume_note: "", remaining_effort: null, resume_after: null }]);
    await applyMigration(db, UNFINISHED);
  });

  it("keeps existing tasks as they were and makes them medium", async () => {
    expect(await row()).toEqual([
      { description: "two coats", due: "2026-12-20", effort: 2, intensity: "medium" },
    ]);
  });

  it("can run again, and refuses an unknown intensity", async () => {
    await applyMigration(db, FILE);
    expect(await row()).toHaveLength(1);
    await expect(db.exec("update public.task_details set intensity = 'huge'")).rejects.toThrow();
  });
});
