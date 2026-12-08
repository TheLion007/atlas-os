import { describe, expect, it } from "vitest";
import type { ApiEdge, ApiObject } from "./api-types";
import { zonedToUtc } from "./external-events";
import { assistantContext } from "./ollama";
import { planContextLines, todayBrief } from "./plan-brief";
import { DEFAULT_PLANNER, planFromGraph } from "./planner";

const obj = (id: string, type: ApiObject["type"], details: object = {}): ApiObject =>
  ({
    id,
    type,
    title: `${id}-title`,
    status: "active",
    tags: [],
    confidence: null,
    color: null,
    createdAt: "",
    updatedAt: "",
    details,
  }) as ApiObject;
const contains = (from: string, to: string): ApiEdge => ({
  id: `${from}-${to}`,
  kind: "contains",
  from,
  to,
  label: null,
  dependencyType: null,
  lagDays: null,
  createdAt: "",
});

const nodes = [
  obj("main", "project", { planRank: 1 }),
  obj("side", "project", { planRank: 2 }),
  obj("a", "task"),
  obj("b", "task", { due: "2026-12-08" }),
];
const edges = [contains("main", "a"), contains("side", "b")];

describe("what to do today", () => {
  it("answers from the plan of the day", () => {
    const plan = planFromGraph(nodes, edges, "2026-12-07", DEFAULT_PLANNER);
    const brief = todayBrief(plan);
    expect(brief).toMatchObject({ day: "2026-12-07", isToday: true, minutes: 120, late: 0 });
    expect(brief?.blocks.map((b) => b.taskId).sort()).toEqual(["a", "b"]);
  });

  it("shows the next working day when today is a day off", () => {
    const plan = planFromGraph(nodes, edges, "2026-12-05", DEFAULT_PLANNER); // Saturday
    expect(todayBrief(plan)).toMatchObject({ day: "2026-12-07", isToday: false });
  });

  it("is empty when nothing is left to do", () => {
    expect(todayBrief(planFromGraph([], [], "2026-12-07", DEFAULT_PLANNER))).toBeNull();
  });

  it("gives the local model the project order and the plan", () => {
    const plan = planFromGraph(nodes, edges, "2026-12-07", DEFAULT_PLANNER);
    const lines = planContextLines(plan, new Map(nodes.map((n) => [n.id, n])));
    expect(lines).toContain("1. main-title (projet principal)");
    expect(lines).toContain("2. side-title (secondaire)");
    expect(lines).toContain("2026-12-07 (aujourd'hui) :");
    const ctx = assistantContext(nodes, edges, "2026-12-07", null, plan);
    expect(ctx).toContain("Planning calculé par Atlas OS");
    // Without a plan the context is what it was.
    expect(assistantContext(nodes, edges, "2026-12-07")).not.toContain("Planning");
  });
});

describe("time zones for external calendars", () => {
  it("turns a local time into UTC, summer time included", () => {
    expect(zonedToUtc("2026-12-07", "09:00", "Europe/Paris")).toBe("2026-12-07T08:00:00.000Z");
    expect(zonedToUtc("2026-07-07", "09:00", "Europe/Paris")).toBe("2026-07-07T07:00:00.000Z");
    expect(zonedToUtc("2026-03-29", "09:00", "Europe/Paris")).toBe("2026-03-29T07:00:00.000Z");
    expect(zonedToUtc("2026-12-07", "09:00", "UTC")).toBe("2026-12-07T09:00:00.000Z");
  });
});
