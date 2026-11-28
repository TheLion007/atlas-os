import { describe, expect, it } from "vitest";
import { mergePrefs } from "./prefs-merge";

const prefs = (state: Record<string, unknown>) => JSON.stringify({ state, version: 2 });
const timer = (state: Record<string, unknown>) => JSON.stringify({ state, version: 1 });
const read = (raw: string | undefined) =>
  (JSON.parse(raw ?? "{}") as { state: Record<string, unknown> }).state;

describe("mergePrefs (merge import)", () => {
  it("keeps the higher points, so the mascot's level is never lost", () => {
    const local = {
      "atlas-prefs": prefs({ points: 0, theme: "dark", seasonTasks: {}, outfit: {} }),
    };
    const backup = {
      "atlas-prefs": prefs({
        points: 1240,
        theme: "light",
        seasonTasks: { "halloween-2026": 7 },
        outfit: { head: "cap" },
      }),
    };
    const s = read(mergePrefs(local, backup)["atlas-prefs"]);
    expect(s.points).toBe(1240);
    expect(s.seasonTasks).toEqual({ "halloween-2026": 7 });
    expect(s.outfit).toEqual({ head: "cap" });
    expect(s.theme).toBe("dark"); // this device's setting stays
  });

  it("never lowers what was earned here", () => {
    const local = {
      "atlas-prefs": prefs({ points: 900, seasonTasks: { x: 5 }, outfit: { head: "hat" } }),
    };
    const backup = {
      "atlas-prefs": prefs({ points: 300, seasonTasks: { x: 2, y: 1 }, outfit: { head: "cap" } }),
    };
    const s = read(mergePrefs(local, backup)["atlas-prefs"]);
    expect(s.points).toBe(900);
    expect(s.seasonTasks).toEqual({ x: 5, y: 1 });
    expect(s.outfit).toEqual({ head: "hat" });
  });

  it("joins the timer history of both devices, each session once", () => {
    const a = { id: "1000", day: "2026-11-01", minutes: 25 };
    const b = { id: "2000", day: "2026-11-02", minutes: 25 };
    const c = { id: "3000", day: "2026-11-27", minutes: 50 };
    const local = { "atlas-timer": timer({ sessions: [c], breaks: { "2026-11-27": 1 } }) };
    const backup = {
      "atlas-timer": timer({ sessions: [a, b, c], breaks: { "2026-11-01": 2, "2026-11-27": 0 } }),
    };
    const s = read(mergePrefs(local, backup)["atlas-timer"]);
    expect((s.sessions as { id: string }[]).map((x) => x.id)).toEqual(["1000", "2000", "3000"]);
    expect(s.breaks).toEqual({ "2026-11-27": 1, "2026-11-01": 2 });
  });

  it("takes from the backup what this device does not have at all", () => {
    const out = mergePrefs(
      {},
      { "atlas-timer": timer({ sessions: [] }), "atlas.sync.applied": "x" },
    );
    expect(out["atlas-timer"]).toBeDefined();
    expect(out["atlas.sync.applied"]).toBeUndefined();
  });

  it("ignores a damaged entry instead of breaking", () => {
    const local = { "atlas-prefs": prefs({ points: 10 }) };
    const out = mergePrefs(local, { "atlas-prefs": "{not json" });
    expect(read(out["atlas-prefs"]).points).toBe(10);
  });
});
