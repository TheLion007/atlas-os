import type { ApiEdge, ApiObject } from "./api-types";
import { addDays, diffDays } from "./dates";
import { TASK_INTENSITIES, type TaskIntensity } from "./enums";
import { weekdayOf } from "./history";
import { descendantsOf } from "./project-view";

/**
 * The planner: spreads the open tasks over the coming days, in the order the owner ranked the
 * projects, without missing a deadline it can still meet and without loading a day beyond what
 * was set as reasonable.
 *
 * Like every derived value in Atlas OS, the plan is never stored: it is recomputed from the data
 * each time. Changing a project's rank, a priority or a due date therefore re-plans at once.
 *
 * How a day is filled, task after task, until its load is reached:
 *
 *   1. what is overdue or due that day comes first;
 *   2. then what is "tight": the tasks whose deadline cannot be met if they wait (the work due by a
 *      date, earliest first, already takes most of the time left until that date);
 *   3. then everything else, by project rank, then by due date, then by name.
 *
 * A task waits for the tasks it `depends_on`. A task larger than what is left of a day is split
 * over several days. What does not fit in the horizon is listed as `unscheduled`.
 *
 * Intensity: a day holds at most `heavyPerDay` heavy tasks; the rest of it is filled with light and
 * medium ones. Deadlines come first: what is overdue, due that day or tight ignores the limit, and
 * a heavy task that would miss a deadline only because of the limit is freed from it.
 *
 * Not finished: a task left unfinished (`resumeAfter`) is planned again on a later working day, for
 * the work that is left, just after the deadlines and before the ordinary project order.
 */

export interface PlannerSettings {
  /** A reasonable amount of planned work per working day, in minutes. */
  dailyMinutes: number;
  /** Working days, 0 = Monday … 6 = Sunday. */
  workDays: readonly number[];
  /** How many days ahead the plan goes. */
  horizonDays: number;
  /** When the first block of a day starts (local `HH:MM`). */
  dayStart: string;
  /** The length of a task that has no effort set. */
  defaultTaskMinutes: number;
  /** How many heavy tasks a day may hold; 0 = no limit. */
  heavyPerDay: number;
}

export const DEFAULT_PLANNER: PlannerSettings = {
  dailyMinutes: 240,
  workDays: [0, 1, 2, 3, 4],
  horizonDays: 28,
  dayStart: "09:00",
  defaultTaskMinutes: 60,
  heavyPerDay: 1,
};
/** The largest number of heavy tasks a day that can be asked for (above: no limit, 0). */
export const MAX_HEAVY_PER_DAY = 3;

/** No block shorter than this is planned (a sliver of a day is left empty instead). */
export const MIN_SLICE = 15;
/** Work due by a date that takes this share of the time left before it is "tight". */
export const TIGHT_RATIO = 0.8;
const MAX_TASK_MINUTES = 8 * 60;

/** Why a block sits where it is: past its due date, due that very day, a deadline that cannot
 * wait, or simply the project order. */
export type PlanReason = "overdue" | "due" | "deadline" | "priority";

export interface PlanTask {
  id: string;
  title: string;
  /** The top-level project the task belongs to, or null (inbox). */
  projectId: string | null;
  /** 0 for the main project, 1 for the next…; the inbox comes last. */
  projectOrder: number;
  /** The task's own due date, or else the nearest target date above it. */
  due: string | null;
  dueFrom: "task" | "container" | null;
  minutes: number;
  intensity: TaskIntensity;
  /** Left unfinished: not planned until after that day, with the note to pick it up again. */
  resume: { after: string; note: string } | null;
  /** Tasks that must be planned first (`depends_on`). */
  after: string[];
}

export interface PlanBlock {
  taskId: string;
  title: string;
  projectId: string | null;
  day: string;
  /** Local `HH:MM`. */
  start: string;
  minutes: number;
  /** 1-based part number when the task is split over several days. */
  part: number;
  due: string | null;
  reason: PlanReason;
  /** Planned after its due date (it could not fit before). */
  late: boolean;
  intensity: TaskIntensity;
  /** A heavy task placed above the day's limit, because a deadline comes first. */
  beyondLimit: boolean;
  /** Left unfinished before: being picked up again. */
  resume: boolean;
  /** The note left then ("" when none). */
  note: string;
}

export interface PlanDay {
  day: string;
  capacity: number;
  minutes: number;
  blocks: PlanBlock[];
}

export interface Plan {
  today: string;
  days: PlanDay[];
  /** Tasks (or what is left of them) that did not fit within the horizon. */
  unscheduled: { task: PlanTask; minutesLeft: number }[];
  /** Tasks that will finish after their due date, or not at all within the horizon. */
  late: string[];
  /** The projects in the order the planner served them. */
  projectOrder: string[];
}

const OPEN = new Set<ApiObject["status"]>(["draft", "active"]);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null =>
  typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;

/**
 * The projects in planning order: ranked ones first (1, 2, 3…), then the others by priority
 * (1 = critical), then by target date, then by name. Done and dropped projects are left out.
 */
export function projectOrder(nodes: readonly ApiObject[]): ApiObject[] {
  return nodes
    .filter((n) => n.type === "project" && n.status !== "dropped" && n.status !== "done")
    .sort(
      (a, b) =>
        (num(a.details?.planRank) ?? 1e6) - (num(b.details?.planRank) ?? 1e6) ||
        (num(a.details?.priority) ?? 2) - (num(b.details?.priority) ?? 2) ||
        (str(a.details?.targetDate) ?? "9999").localeCompare(
          str(b.details?.targetDate) ?? "9999",
        ) ||
        a.title.localeCompare(b.title) ||
        a.id.localeCompare(b.id),
    );
}

/**
 * Moves one project up (-1) or down (+1) in the order and returns the rank every project should
 * now carry (1…n). Writing all of them makes the order explicit and stable.
 */
export function moveInOrder(
  order: readonly string[],
  id: string,
  dir: -1 | 1,
): { id: string; rank: number }[] {
  const list = [...order];
  const i = list.indexOf(id);
  const j = i + dir;
  if (i >= 0 && j >= 0 && j < list.length) [list[i], list[j]] = [list[j] as string, id];
  return list.map((pid, k) => ({ id: pid, rank: k + 1 }));
}

/** The tasks the planner works with, each with its project, deadline, length and predecessors. */
export function planTasks(
  nodes: readonly ApiObject[],
  edges: readonly ApiEdge[],
  settings: PlannerSettings = DEFAULT_PLANNER,
): PlanTask[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const order = projectOrder(nodes);
  const projectOf = new Map<string, { id: string; order: number }>();
  order.forEach((p, k) => {
    for (const id of descendantsOf(p.id, edges)) projectOf.set(id, { id: p.id, order: k });
  });
  const parent = new Map<string, string>();
  for (const e of edges) if (e.kind === "contains") parent.set(e.to, e.from);
  const hasOpenChildTask = new Set<string>();
  for (const e of edges) {
    const child = byId.get(e.to);
    if (e.kind === "contains" && child?.type === "task" && OPEN.has(child.status))
      hasOpenChildTask.add(e.from);
  }

  const deadline = (n: ApiObject): { due: string | null; from: PlanTask["dueFrom"] } => {
    const own = str(n.details?.due);
    if (own) return { due: own, from: "task" };
    const seen = new Set<string>();
    for (let up = parent.get(n.id); up && !seen.has(up); up = parent.get(up)) {
      seen.add(up);
      const c = byId.get(up);
      const d = c?.type === "task" ? str(c.details?.due) : str(c?.details?.targetDate);
      if (d) return { due: d, from: "container" };
    }
    return { due: null, from: null };
  };

  const tasks = nodes.filter(
    (n) =>
      n.type === "task" &&
      OPEN.has(n.status) &&
      // A task split into sub-tasks is planned through its sub-tasks.
      !hasOpenChildTask.has(n.id) &&
      // Inside a project or sub-project that is done or dropped there is nothing left to plan.
      !isInsideClosedProject(n.id, parent, byId),
  );
  const open = new Set(tasks.map((n) => n.id));
  const after = new Map<string, string[]>();
  for (const e of edges)
    if (e.kind === "depends_on" && open.has(e.from) && open.has(e.to))
      after.set(e.from, [...(after.get(e.from) ?? []), e.to]);

  return tasks.map((n) => {
    const resumeAfter = str(n.details?.resumeAfter);
    const note = typeof n.details?.resumeNote === "string" ? n.details.resumeNote : "";
    const effort = num(n.details?.remainingEffort) ?? num(n.details?.effort);
    const minutes =
      effort === null
        ? settings.defaultTaskMinutes
        : Math.min(MAX_TASK_MINUTES, Math.max(MIN_SLICE, Math.round(effort * 60)));
    const p = projectOf.get(n.id) ?? null;
    const { due, from } = deadline(n);
    return {
      id: n.id,
      title: n.title,
      projectId: p?.id ?? null,
      projectOrder: p?.order ?? order.length,
      due,
      dueFrom: from,
      minutes,
      intensity: TASK_INTENSITIES.find((i) => i === n.details?.intensity) ?? "medium",
      resume: resumeAfter ? { after: resumeAfter, note } : null,
      after: after.get(n.id) ?? [],
    };
  });
}

function isInsideClosedProject(
  id: string,
  parent: ReadonlyMap<string, string>,
  byId: ReadonlyMap<string, ApiObject>,
): boolean {
  const seen = new Set<string>();
  for (let up = parent.get(id); up && !seen.has(up); up = parent.get(up)) {
    seen.add(up);
    const n = byId.get(up);
    if (n && (n.type === "project" || n.type === "sub_project") && !OPEN.has(n.status)) return true;
  }
  return false;
}

const toMinutes = (hhmm: string): number => {
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  return h * 60 + m;
};
const toHhmm = (min: number): string =>
  `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** The local `HH:MM` at which a block ends. */
export const blockEnd = (b: Pick<PlanBlock, "start" | "minutes">): string =>
  toHhmm(toMinutes(b.start) + b.minutes);

/** Plans `tasks` from `today` on. Pure and deterministic. */
export function buildPlan(
  tasks: readonly PlanTask[],
  today: string,
  settings: PlannerSettings = DEFAULT_PLANNER,
  projectIds: readonly string[] = [],
): Plan {
  const exempt = new Set<string>();
  const run = () => fillDays(tasks, today, settings, projectIds, exempt);
  let plan = run();
  if (settings.heavyPerDay === 0 || !tasks.some((t) => t.intensity === "heavy")) return plan;

  // The limit never costs a deadline: what is late only because of it is freed from it (with the
  // heavy tasks it waits for), and the days are filled again.
  const free = new Set(
    fillDays(tasks, today, { ...settings, heavyPerDay: 0 }, projectIds, exempt).late,
  );
  const byId = new Map(tasks.map((t) => [t.id, t]));
  for (;;) {
    const missed = plan.late.filter((id) => !free.has(id));
    if (missed.length === 0) return plan;
    const chain = new Set(missed);
    for (const id of chain) for (const p of byId.get(id)?.after ?? []) chain.add(p);
    const blocked = (t: PlanTask | undefined) => t?.intensity === "heavy" && !exempt.has(t.id);
    let add = [...chain].filter((id) => blocked(byId.get(id)));
    // Nothing in the chain was held back: free every heavy task that has a deadline.
    if (add.length === 0) add = tasks.filter((t) => t.due !== null && blocked(t)).map((t) => t.id);
    if (add.length === 0) return plan;
    for (const id of add) exempt.add(id);
    plan = run();
  }
}

/** One pass over the horizon; `exempt` tasks ignore the limit of heavy tasks a day. */
function fillDays(
  tasks: readonly PlanTask[],
  today: string,
  settings: PlannerSettings,
  projectIds: readonly string[],
  exempt: ReadonlySet<string>,
): Plan {
  const left = new Map(tasks.map((t) => [t.id, t.minutes]));
  const parts = new Map<string, number>();
  const lastDay = new Map<string, string>();
  const isWork = (d: string) => settings.workDays.includes(weekdayOf(d));
  const capacityOn = (d: string) => (isWork(d) ? Math.max(0, settings.dailyMinutes) : 0);
  const days: PlanDay[] = [];

  for (let k = 0; k < settings.horizonDays; k++) {
    const day = addDays(today, k);
    const capacity = capacityOn(day);
    const pd: PlanDay = { day, capacity, minutes: 0, blocks: [] };
    days.push(pd);
    if (capacity === 0) continue;
    const doneBefore = new Set([...left].filter(([, m]) => m === 0).map(([id]) => id));
    // Capacity from tomorrow up to a date (inclusive), for the "tight" check.
    const capacityUntil = (to: string, usedToday: number): number => {
      let total = capacity - usedToday;
      for (let d = addDays(day, 1); d <= to; d = addDays(d, 1)) total += capacityOn(d);
      return total;
    };

    let used = 0;
    const heavy = new Set<string>();
    const overLimit = (t: PlanTask) =>
      settings.heavyPerDay > 0 &&
      t.intensity === "heavy" &&
      !heavy.has(t.id) &&
      heavy.size >= settings.heavyPerDay;
    while (capacity - used >= MIN_SLICE) {
      const ready = tasks.filter(
        (t) =>
          (left.get(t.id) ?? 0) > 0 &&
          (t.resume === null || day > t.resume.after) &&
          t.after.every((p) => doneBefore.has(p)),
      );
      if (ready.length === 0) break;

      // Earliest deadline first: a prefix whose work exceeds the time left before its last
      // deadline is tight, and every task in it must not wait.
      const tight = new Set<string>();
      let cum = 0;
      const prefix: string[] = [];
      for (const t of ready
        .filter((t) => t.due !== null && t.due >= day)
        .sort((a, b) => (a.due as string).localeCompare(b.due as string))) {
        cum += left.get(t.id) ?? 0;
        prefix.push(t.id);
        if (cum >= capacityUntil(t.due as string, used) * TIGHT_RATIO)
          for (const id of prefix) tight.add(id);
      }
      const reasonOf = (t: PlanTask): PlanReason =>
        t.due !== null && t.due < day
          ? "overdue"
          : t.due === day
            ? "due"
            : tight.has(t.id)
              ? "deadline"
              : "priority";
      const rank: Record<PlanReason, number> = { overdue: 0, due: 0, deadline: 1, priority: 2 };
      // A heavy task above the limit waits, unless its deadline cannot.
      const open = ready.filter(
        (t) => !overLimit(t) || exempt.has(t.id) || reasonOf(t) !== "priority",
      );
      if (open.length === 0) break;
      // What is being picked up again goes just before the ordinary project order.
      const place = (t: PlanTask) =>
        rank[reasonOf(t)] - (t.resume !== null && reasonOf(t) === "priority" ? 0.5 : 0);
      open.sort(
        (a, b) =>
          place(a) - place(b) ||
          (reasonOf(a) === "priority" ? a.projectOrder - b.projectOrder : 0) ||
          (a.due ?? "9999").localeCompare(b.due ?? "9999") ||
          a.projectOrder - b.projectOrder ||
          a.title.localeCompare(b.title) ||
          a.id.localeCompare(b.id),
      );
      const t = open[0] as PlanTask;
      const beyondLimit = overLimit(t);
      if (t.intensity === "heavy") heavy.add(t.id);
      const remaining = left.get(t.id) as number;
      const slice = Math.min(remaining, capacity - used);
      // Do not cut a task into a sliver when a whole one could start tomorrow.
      if (slice < remaining && slice < MIN_SLICE) break;
      const part = (parts.get(t.id) ?? 0) + 1;
      parts.set(t.id, part);
      left.set(t.id, remaining - slice);
      lastDay.set(t.id, day);
      pd.blocks.push({
        taskId: t.id,
        title: t.title,
        projectId: t.projectId,
        day,
        start: toHhmm(toMinutes(settings.dayStart) + used),
        minutes: slice,
        part,
        due: t.due,
        // Above the limit, only a deadline explains why it is there.
        reason: beyondLimit && reasonOf(t) === "priority" ? "deadline" : reasonOf(t),
        late: t.due !== null && day > t.due,
        intensity: t.intensity,
        beyondLimit,
        resume: t.resume !== null,
        note: t.resume?.note ?? "",
      });
      used += slice;
    }
    pd.minutes = used;
  }

  const unscheduled = tasks
    .filter((t) => (left.get(t.id) ?? 0) > 0)
    .map((t) => ({ task: t, minutesLeft: left.get(t.id) as number }));
  const late = tasks
    .filter((t) => {
      if (t.due === null) return false;
      if ((left.get(t.id) ?? 0) > 0) return diffDays(today, t.due) < settings.horizonDays;
      const last = lastDay.get(t.id);
      return last !== undefined && last > t.due;
    })
    .map((t) => t.id);
  return { today, days, unscheduled, late, projectOrder: [...projectIds] };
}

/** The whole plan, straight from the graph. */
export function planFromGraph(
  nodes: readonly ApiObject[],
  edges: readonly ApiEdge[],
  today: string,
  settings: PlannerSettings = DEFAULT_PLANNER,
): Plan {
  return buildPlan(
    planTasks(nodes, edges, settings),
    today,
    settings,
    projectOrder(nodes).map((p) => p.id),
  );
}

/** The blocks of one day. */
export const blocksOn = (plan: Plan, day: string): PlanBlock[] =>
  plan.days.find((d) => d.day === day)?.blocks ?? [];

/** Settings read from untrusted input (a URL, a stored preference), clamped to sane values. */
export function sanitizeSettings(input: Partial<Record<keyof PlannerSettings, unknown>>) {
  const int = (v: unknown, lo: number, hi: number, dflt: number) => {
    const n = typeof v === "string" ? Number(v) : v;
    return typeof n === "number" && Number.isFinite(n)
      ? Math.min(hi, Math.max(lo, Math.round(n)))
      : dflt;
  };
  const rawDays = Array.isArray(input.workDays)
    ? input.workDays
    : typeof input.workDays === "string"
      ? input.workDays.split(",")
      : null;
  const workDays = rawDays
    ? [
        ...new Set(rawDays.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)),
      ].sort()
    : [...DEFAULT_PLANNER.workDays];
  const start =
    typeof input.dayStart === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(input.dayStart)
      ? input.dayStart
      : DEFAULT_PLANNER.dayStart;
  return {
    dailyMinutes: int(input.dailyMinutes, 30, 12 * 60, DEFAULT_PLANNER.dailyMinutes),
    workDays,
    horizonDays: int(input.horizonDays, 1, 90, DEFAULT_PLANNER.horizonDays),
    dayStart: start,
    defaultTaskMinutes: int(input.defaultTaskMinutes, MIN_SLICE, 8 * 60, 60),
    heavyPerDay: int(input.heavyPerDay, 0, MAX_HEAVY_PER_DAY, DEFAULT_PLANNER.heavyPerDay),
  } satisfies PlannerSettings;
}
