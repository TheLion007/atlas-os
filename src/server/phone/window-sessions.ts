import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { FocusSession } from "@/domain/timer";

/**
 * The sessions timed in the window. They live in the window's own storage, which the desktop app
 * mirrors to `preferences.json` in the data folder (electron/prefs-sync.cjs). Read only; anything
 * unexpected means no sessions, so the phone is simply offered the whole estimate.
 */

const session = z.object({
  id: z.string(),
  day: z.string(),
  from: z.string(),
  to: z.string(),
  minutes: z.number(),
  projectId: z.string().nullable(),
  task: z.string().nullable(),
});

export async function windowSessions(
  root: string | undefined = process.env.ATLAS_DATA_ROOT,
): Promise<FocusSession[]> {
  if (!root) return [];
  try {
    const file = JSON.parse(await readFile(path.join(root, "preferences.json"), "utf8"));
    const stored = JSON.parse(file.keys["atlas-timer"]).state.sessions as unknown[];
    return stored.flatMap((s) => {
      const parsed = session.safeParse(s);
      return parsed.success ? [parsed.data] : [];
    });
  } catch {
    return [];
  }
}
