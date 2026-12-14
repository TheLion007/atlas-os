import { describe, expect, it } from "vitest";
import type { ApiEdge, ApiObject } from "./api-types";
import {
  DEFAULT_PLANNER,
  blocksOn,
  buildPlan,
  moveInOrder,
  planFromGraph,
  planTasks,
  projectOrder,
  sanitizeSettings,
  type PlanTask,
  type PlannerSettings,
} from "./planner";

const obj = (
  id: string,
  type: ApiObject["type"],
  details: object = {},
  status: ApiObject["status"] = "active",
): ApiObject =>
  ({
    id,
    type,
    title: id,
    status,
    tags: [],
    confidence: null,
    color: null,
    createdAt: "",
    updatedAt: "",
    details,
  }) as ApiObject;
const edge = (kind: ApiEdge["kind"], from: string, to: string): ApiEdge => ({
  id: `${kind}-${from}-${to}`,
  kind,
  from,
  to,
  label: null,
  dependencyType: null,
  lagDays: null,
  createdAt: "",
});
const task = (id: string, o: Partial<PlanTask> = {}): PlanTask => ({
  id,
  title: id,
  projectId: null,
  projectOrder: 0,
  due: null,
  dueFrom: null,
  minutes: 60,
  intensity: "medium",
  resume: null,
  after: [],
  ...o,
});

// 2026-12-07 is a Monday.
const MONDAY = "2026-12-07";
const S: PlannerSettings = { ...DEFAULT_PLANNER, dailyMinutes: 120, horizonDays: 14 };

describe("project order", () => {
  it("puts ranked projects first, then by priority, target date and name", () => {
    const ps = [
      obj("c", "project", { priority: 1 }),
      obj("b", "project", { planRank: 2 }),
      obj("a", "project", { planRank: 1, priority: 4 }),
      obj("d", "project", { priority: 1, targetDate: "2026-12-01" }),
      obj("done", "project", { planRank: 1 }, "done"),
    ];
    expect(projectOrder(ps).map((p) => p.id)).toEqual(["a", "b", "d", "c"]);
  });

  it("moves a project up or down and gives everyone an explicit rank", () => {
    expect(moveInOrder(["a", "b", "c"], "c", -1)).toEqual([
      { id: "a", rank: 1 },
      { id: "c", rank: 2 },
      { id: "b", rank: 3 },
    ]);
    expect(moveInOrder(["a", "b"], "a", -1).map((r) => r.id)).toEqual(["a", "b"]);
  });
});

describe("plan tasks", () => {
  it("reads project, inherited deadline, effort and dependencies from the graph", () => {
    const nodes = [
      obj("p", "project", { planRank: 1 }),
      obj("sub", "sub_project", { targetDate: "2026-12-20" }),
      obj("t1", "task", { effort: 1.5 }),
      obj("t2", "task", { due: "2026-12-10" }),
      obj("inbox", "task"),
      obj("finished", "task", {}, "done"),
    ];
    const edges = [
      edge("contains", "p", "sub"),
      edge("contains", "sub", "t1"),
      edge("contains", "p", "t2"),
      edge("depends_on", "t2", "t1"),
    ];
    const ts = planTasks(nodes, edges);
    const t1 = ts.find((t) => t.id === "t1");
    expect(t1).toMatchObject({ projectId: "p", projectOrder: 0, minutes: 90, due: "2026-12-20" });
    expect(t1?.dueFrom).toBe("container");
    expect(ts.find((t) => t.id === "t2")).toMatchObject({ due: "2026-12-10", after: ["t1"] });
    expect(ts.find((t) => t.id === "inbox")).toMatchObject({ projectId: null, projectOrder: 1 });
    expect(ts.some((t) => t.id === "finished")).toBe(false);
  });

  it("plans a task split into sub-tasks through its sub-tasks, and skips closed projects", () => {
    const nodes = [
      obj("parent", "task"),
      obj("child", "task"),
      obj("old", "project", {}, "done"),
      obj("leftover", "task"),
    ];
    const edges = [edge("contains", "parent", "child"), edge("contains", "old", "leftover")];
    expect(planTasks(nodes, edges).map((t) => t.id)).toEqual(["child"]);
  });
});

describe("plan", () => {
  it("serves the main project first and respects the daily load", () => {
    const plan = buildPlan(
      [
        task("second", { projectOrder: 1 }),
        task("main-1", { projectOrder: 0 }),
        task("main-2", { projectOrder: 0 }),
      ],
      MONDAY,
      S,
    );
    expect(blocksOn(plan, MONDAY).map((b) => [b.taskId, b.start, b.minutes])).toEqual([
      ["main-1", "09:00", 60],
      ["main-2", "10:00", 60],
    ]);
    expect(blocksOn(plan, "2026-12-08").map((b) => b.taskId)).toEqual(["second"]);
    expect(plan.days.every((d) => d.minutes <= d.capacity)).toBe(true);
  });

  it("brings a lower-ranked task forward when its deadline would otherwise be missed", () => {
    // Four hours of main-project work, one hour of secondary work due Tuesday: with two hours a
    // day, the secondary task must be done on Monday or Tuesday.
    const plan = buildPlan(
      [
        task("main", { projectOrder: 0, minutes: 240 }),
        task("urgent", { projectOrder: 1, due: "2026-12-08" }),
      ],
      MONDAY,
      S,
    );
    const day = plan.days.find((d) => d.blocks.some((b) => b.taskId === "urgent"))?.day;
    expect(day! <= "2026-12-08").toBe(true);
    expect(plan.late).toEqual([]);
  });

  it("puts overdue work first and flags it late", () => {
    const plan = buildPlan(
      [task("main", { projectOrder: 0 }), task("overdue", { projectOrder: 3, due: "2026-12-01" })],
      MONDAY,
      S,
    );
    const first = blocksOn(plan, MONDAY)[0];
    expect(first).toMatchObject({ taskId: "overdue", reason: "overdue", late: true });
    expect(plan.late).toEqual(["overdue"]);
  });

  it("tells work due that very day apart from overdue work", () => {
    const plan = buildPlan(
      [task("main", { projectOrder: 0 }), task("today", { projectOrder: 3, due: MONDAY })],
      MONDAY,
      S,
    );
    expect(blocksOn(plan, MONDAY)[0]).toMatchObject({
      taskId: "today",
      reason: "due",
      late: false,
    });
    expect(plan.late).toEqual([]);
  });

  it("never plans on a day off and waits for predecessors", () => {
    const plan = buildPlan(
      [task("b", { after: ["a"], projectOrder: 0 }), task("a", { projectOrder: 5 })],
      "2026-12-05", // a Saturday
      S,
    );
    expect(blocksOn(plan, "2026-12-05")).toEqual([]);
    expect(blocksOn(plan, "2026-12-06")).toEqual([]);
    expect(blocksOn(plan, MONDAY).map((b) => b.taskId)).toEqual(["a"]);
    expect(blocksOn(plan, "2026-12-08")[0]?.taskId).toBe("b");
  });

  it("splits a long task over several days", () => {
    const plan = buildPlan([task("big", { minutes: 300 })], MONDAY, S);
    const parts = plan.days.flatMap((d) => d.blocks).map((b) => [b.day, b.minutes, b.part]);
    expect(parts).toEqual([
      [MONDAY, 120, 1],
      ["2026-12-08", 120, 2],
      ["2026-12-09", 60, 3],
    ]);
  });

  it("lists what does not fit in the horizon, and a missed deadline as late", () => {
    const plan = buildPlan([task("huge", { minutes: 480, due: "2026-12-08" })], MONDAY, {
      ...S,
      horizonDays: 2,
    });
    expect(plan.unscheduled).toEqual([
      { task: expect.objectContaining({ id: "huge" }), minutesLeft: 240 },
    ]);
    expect(plan.late).toEqual(["huge"]);
  });

  it("re-plans when a project's rank changes (nothing is stored)", () => {
    const nodes = [
      obj("p1", "project", { planRank: 1 }),
      obj("p2", "project", { planRank: 2 }),
      obj("t1", "task"),
      obj("t2", "task"),
    ];
    const edges = [edge("contains", "p1", "t1"), edge("contains", "p2", "t2")];
    const one = { ...S, dailyMinutes: 60 };
    expect(blocksOn(planFromGraph(nodes, edges, MONDAY, one), MONDAY)[0]?.taskId).toBe("t1");
    const swapped = nodes.map((n) =>
      n.id === "p1"
        ? { ...n, details: { planRank: 2 } }
        : n.id === "p2"
          ? { ...n, details: { planRank: 1 } }
          : n,
    );
    expect(blocksOn(planFromGraph(swapped, edges, MONDAY, one), MONDAY)[0]?.taskId).toBe("t2");
  });

  it("re-plans when a due date changes", () => {
    const nodes = [obj("p1", "project", { planRank: 1 }), obj("a", "task"), obj("b", "task")];
    const edges = [edge("contains", "p1", "a")];
    const one = { ...S, dailyMinutes: 60 };
    expect(blocksOn(planFromGraph(nodes, edges, MONDAY, one), MONDAY)[0]?.taskId).toBe("a");
    const dueNow = nodes.map((n) => (n.id === "b" ? { ...n, details: { due: MONDAY } } : n));
    expect(blocksOn(planFromGraph(dueNow, edges, MONDAY, one), MONDAY)[0]?.taskId).toBe("b");
  });
});

describe("settings", () => {
  it("clamps untrusted values and keeps defaults for missing ones", () => {
    expect(
      sanitizeSettings({ dailyMinutes: "99999", workDays: "0,2,9,2", dayStart: "25:00" }),
    ).toEqual({
      dailyMinutes: 720,
      workDays: [0, 2],
      horizonDays: 28,
      dayStart: "09:00",
      defaultTaskMinutes: 60,
      heavyPerDay: 1,
    });
    expect(sanitizeSettings({})).toEqual(DEFAULT_PLANNER);
  });
});

describe("task intensity", () => {
  const heavy = (id: string, o: Partial<PlanTask> = {}) => task(id, { intensity: "heavy", ...o });
  const titles = (plan: ReturnType<typeof buildPlan>, day: string) =>
    blocksOn(plan, day).map((b) => b.taskId);
  const FOUR: PlannerSettings = { ...S, dailyMinutes: 240 };

  it("places one heavy task a day and fills the rest with lighter ones, in project order", () => {
    const plan = buildPlan(
      [
        heavy("h1"),
        heavy("h2"),
        task("m", { projectOrder: 1 }),
        task("l", { projectOrder: 1, intensity: "light" }),
      ],
      MONDAY,
      FOUR,
    );
    expect(titles(plan, MONDAY)).toEqual(["h1", "l", "m"]);
    expect(titles(plan, "2026-12-08")).toEqual(["h2"]);
    expect(blocksOn(plan, MONDAY)[0]).toMatchObject({ intensity: "heavy", beyondLimit: false });
  });

  it("leaves the day partly empty rather than add a second heavy task", () => {
    const plan = buildPlan([heavy("h1"), heavy("h2")], MONDAY, FOUR);
    expect(titles(plan, MONDAY)).toEqual(["h1"]);
    expect(plan.days[0]?.minutes).toBe(60);
  });

  it("follows the setting, 0 meaning no limit", () => {
    const tasks = [heavy("h1"), heavy("h2"), heavy("h3")];
    const two = buildPlan(tasks, MONDAY, { ...FOUR, heavyPerDay: 2 });
    expect(titles(two, MONDAY)).toEqual(["h1", "h2"]);
    const none = buildPlan(tasks, MONDAY, { ...FOUR, heavyPerDay: 0 });
    expect(titles(none, MONDAY)).toEqual(["h1", "h2", "h3"]);
    expect(blocksOn(none, MONDAY).some((b) => b.beyondLimit)).toBe(false);
  });

  it("lets overdue work and what is due that day go over the limit, and says so", () => {
    const plan = buildPlan(
      [heavy("late", { due: "2026-12-01" }), heavy("today", { due: MONDAY }), heavy("other")],
      MONDAY,
      FOUR,
    );
    expect(titles(plan, MONDAY)).toEqual(["late", "today"]);
    expect(blocksOn(plan, MONDAY)[1]).toMatchObject({ reason: "due", beyondLimit: true });
  });

  it("frees a heavy task from the limit when the limit alone would miss its deadline", () => {
    // Five 2 h tasks due tomorrow with 4 h a day: only four can make it, with or without limit.
    const tasks = ["a", "b", "c", "d", "e"].map((id) =>
      heavy(id, { minutes: 120, due: "2026-12-08" }),
    );
    const free = buildPlan(tasks, MONDAY, { ...FOUR, heavyPerDay: 0 });
    const plan = buildPlan(tasks, MONDAY, FOUR);
    expect(plan.late).toEqual(free.late);
    expect(titles(plan, MONDAY)).toHaveLength(2);
    expect(blocksOn(plan, MONDAY)[1]).toMatchObject({ reason: "deadline", beyondLimit: true });
  });

  it("frees the heavy task another one waits for", () => {
    const tasks = [
      heavy("first", { title: "z" }),
      heavy("other", { title: "a" }),
      task("report", { due: "2026-12-08", after: ["first"], minutes: 240 }),
    ];
    const plan = buildPlan(tasks, MONDAY, FOUR);
    expect(plan.late).toEqual([]);
    expect(titles(plan, MONDAY)).toContain("first");
  });

  it("reads the intensity of the task, medium when it has none", () => {
    const tasks = planTasks(
      [obj("a", "task", { intensity: "heavy" }), obj("b", "task"), obj("c", "task", {})],
      [],
    );
    expect(tasks.map((t) => t.intensity)).toEqual(["heavy", "medium", "medium"]);
    expect(sanitizeSettings({}).heavyPerDay).toBe(1);
    expect(sanitizeSettings({ heavyPerDay: "0" }).heavyPerDay).toBe(0);
    expect(sanitizeSettings({ heavyPerDay: 99 }).heavyPerDay).toBe(3);
  });
});

describe("tasks left unfinished", () => {
  const resumed = (id: string, o: Partial<PlanTask> = {}) =>
    task(id, { resume: { after: MONDAY, note: "page 2" }, ...o });

  it("is not planned the day it was left, then comes before the ordinary project order", () => {
    const plan = buildPlan([task("a"), resumed("later", { projectOrder: 3 })], MONDAY, S);
    expect(blocksOn(plan, MONDAY).map((b) => b.taskId)).toEqual(["a"]);
    const next = blocksOn(plan, "2026-12-08");
    expect(next[0]).toMatchObject({ taskId: "later", resume: true, note: "page 2" });
  });

  it("waits for a working day", () => {
    const friday = "2026-12-11";
    const plan = buildPlan([resumed("x", { resume: { after: friday, note: "" } })], friday, S);
    expect(plan.days.find((d) => d.blocks.length > 0)?.day).toBe("2026-12-14");
  });

  it("stays behind overdue work and deadlines", () => {
    const plan = buildPlan(
      [resumed("x"), task("late", { due: "2026-12-01", projectOrder: 5 })],
      "2026-12-08",
      S,
    );
    expect(blocksOn(plan, "2026-12-08").map((b) => b.taskId)).toEqual(["late", "x"]);
  });

  it("is planned for the work left, not the first estimate", () => {
    const [t] = planTasks(
      [
        obj("t", "task", {
          effort: 6,
          remainingEffort: 1.5,
          resumeAfter: MONDAY,
          resumeNote: "n",
        }),
      ],
      [],
    );
    expect(t).toMatchObject({ minutes: 90, resume: { after: MONDAY, note: "n" } });
  });
});
