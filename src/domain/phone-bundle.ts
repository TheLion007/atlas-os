import type { CalItem } from "./calendar";
import type { TaskIntensity } from "./enums";
import type { ExportablePlan } from "./plan-export";
import type { PlanReason, PlannerSettings } from "./planner";

/**
 * The phone bundle: what the phone app receives, keeps and shows (format `atlas-phone-bundle/1`,
 * specified in docs/PHONE-BUNDLE.md). It is built only from an `ExportablePlan`, so a locked
 * project can never be in it: there is no second privacy rule to keep in step.
 *
 * Pure: the caller passes the colours (the design layer) and the clock. Encryption is done on the
 * server (src/server/phone/envelope.ts).
 */

export const BUNDLE_FORMAT = "atlas-phone-bundle/1";

export interface BundleProject {
  id: string;
  title: string;
  /** `#rrggbb`, ready to paint. */
  color: string;
}

export interface BundleBlock {
  taskId: string;
  title: string;
  projectId: string | null;
  /** Local wall-clock time of the PC, `HH:MM`. */
  start: string;
  minutes: number;
  part: number;
  due: string | null;
  reason: PlanReason;
  late: boolean;
  /** Only for a light or heavy task (medium is the default). Older phones ignore it. */
  intensity?: TaskIntensity;
  /** Only for a task left unfinished and picked up again. Older phones ignore both. */
  resume?: true;
  note?: string;
}

/**
 * What the phone needs to offer "Not finished" on a planned task, offline: the same figures the PC
 * starts from. Its presence in the bundle is also how the phone knows this PC can receive it.
 */
export interface BundleTask {
  intensity: TaskIntensity;
  /** The first estimate, and what was declared left if it was left unfinished before (minutes). */
  effort: number;
  left: number | null;
  /** The note already on it ("" when none). */
  note: string;
  /** The day it was created: older sessions of the same name are not this task's. */
  since: string;
  /** Time already measured on it, one line per session: its id and minutes. */
  sessions: [string, number][];
}

/**
 * A task finished today, kept in the day so that nothing replaces it (Atlas OS 1.6.0 and newer).
 * Its presence in the bundle, even as an empty list, is how the phone knows this PC can receive
 * "Done" from it.
 */
export interface BundleDone {
  taskId: string;
  title: string;
  projectId: string | null;
  intensity: TaskIntensity;
  /** What was planned for it (minutes). */
  minutes: number;
  /** What was timed on it today (minutes; 0 when nothing was). */
  worked: number;
  /** When it was closed (ISO, UTC). */
  at: string;
}

export interface BundleDay {
  day: string;
  /** Planned work this day can hold, in minutes (0 on a day off). */
  capacity: number;
  minutes: number;
  blocks: BundleBlock[];
}

export interface BundleItem {
  id: string;
  kind: CalItem["kind"];
  title: string;
  day: string;
  /** `HH:MM`, or null for an all-day item. */
  time: string | null;
  projectId: string | null;
}

export interface PhoneBundle {
  format: typeof BUNDLE_FORMAT;
  /** When the PC made this bundle (ISO, UTC). The phone shows "last sync X ago" from its own clock. */
  generatedAt: string;
  /** The PC's local day the plan was computed for. */
  today: string;
  /** First and last day covered (inclusive). */
  from: string;
  to: string;
  settings: Pick<PlannerSettings, "dailyMinutes" | "dayStart" | "workDays">;
  projects: BundleProject[];
  days: BundleDay[];
  /**
   * By task id, for the tasks planned in `days`. Older phones ignore it; absent from an older PC,
   * which is how a phone knows it cannot send "Not finished".
   */
  tasks?: Record<string, BundleTask>;
  /** Tasks finished on `today`, locked projects left out. Absent from a PC older than 1.6.0. */
  done?: BundleDone[];
  /** Deadlines and reminders in the covered days, not done. */
  items: BundleItem[];
  /** Tasks that do not fit in the covered days. Absent when everything fits. */
  unscheduled?: ExportablePlan["unscheduled"];
}

export interface BuildInput {
  plan: ExportablePlan;
  today: string;
  settings: PlannerSettings;
  now: string;
  colorOf: (projectId: string) => string;
  /** The figures of a planned task; only asked for tasks that may leave the PC. */
  taskOf: (taskId: string) => BundleTask | null;
  /** Tasks finished today, already without anything the padlock protects. */
  doneToday: readonly BundleDone[];
}

export function buildPhoneBundle(input: BuildInput): PhoneBundle {
  const { plan } = input;
  const byDay = new Map<string, BundleBlock[]>();
  for (const b of plan.blocks) {
    const list = byDay.get(b.day) ?? [];
    list.push({
      taskId: b.taskId,
      title: b.title,
      projectId: b.projectId,
      start: b.start,
      minutes: b.minutes,
      part: b.part,
      due: b.due,
      reason: b.reason,
      late: b.late,
      ...(b.intensity !== "medium" ? { intensity: b.intensity } : {}),
      ...(b.resume ? { resume: true as const } : {}),
      ...(b.note ? { note: b.note } : {}),
    });
    byDay.set(b.day, list);
  }
  const days: BundleDay[] = plan.days.map((d) => {
    const blocks = byDay.get(d.day) ?? [];
    // The minutes shown are those of what may be shown: a locked block leaves no trace.
    return {
      day: d.day,
      capacity: d.capacity,
      minutes: blocks.reduce((n, b) => n + b.minutes, 0),
      blocks,
    };
  });
  const tasks: Record<string, BundleTask> = {};
  for (const b of plan.blocks) {
    const task = tasks[b.taskId] ? null : input.taskOf(b.taskId);
    if (task) tasks[b.taskId] = task;
  }
  const used = new Set<string>();
  for (const b of plan.blocks) if (b.projectId) used.add(b.projectId);
  for (const i of plan.items) if (i.projectId) used.add(i.projectId);
  for (const d of input.doneToday) if (d.projectId) used.add(d.projectId);
  for (const u of plan.unscheduled) if (u.projectId) used.add(u.projectId);
  const projects = [...plan.projectTitles]
    .filter(([id]) => used.has(id))
    .map(([id, title]) => ({ id, title, color: input.colorOf(id) }))
    .sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id));
  return {
    format: BUNDLE_FORMAT,
    generatedAt: input.now,
    today: input.today,
    from: days[0]?.day ?? input.today,
    to: days.at(-1)?.day ?? input.today,
    settings: {
      dailyMinutes: input.settings.dailyMinutes,
      dayStart: input.settings.dayStart,
      workDays: [...input.settings.workDays],
    },
    projects,
    days,
    tasks,
    done: input.doneToday.map((d) => ({ ...d })),
    items: plan.items
      .filter((i) => !i.done)
      .map((i) => ({
        id: i.id,
        kind: i.kind,
        title: i.title,
        day: i.day,
        time: i.time,
        projectId: i.projectId,
      })),
    ...(plan.unscheduled.length ? { unscheduled: plan.unscheduled.map((u) => ({ ...u })) } : {}),
  };
}

/**
 * The bundle as canonical text: keys sorted at every level, no spaces. Two bundles with the same
 * content give the same text, which is what the revision tag is computed from.
 */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.keys(value as object)
      // Like JSON: a key whose value is undefined is not there at all.
      .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(value ?? null);
}

/** What makes two bundles "the same" for the phone: everything but the time it was made. */
export const contentOf = (b: PhoneBundle): string =>
  canonicalJson({ ...b, generatedAt: undefined });

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Checks that a value really is a version-1 bundle (what a phone does after decrypting). Returns
 * the reason when it is not, so a mismatch between the two repositories is easy to find.
 */
export function validateBundle(
  v: unknown,
): { ok: true; bundle: PhoneBundle } | { ok: false; reason: string } {
  const fail = (reason: string) => ({ ok: false as const, reason });
  if (!v || typeof v !== "object") return fail("not an object");
  const b = v as Record<string, unknown>;
  if (b.format !== BUNDLE_FORMAT) return fail(`format is not ${BUNDLE_FORMAT}`);
  if (typeof b.generatedAt !== "string" || Number.isNaN(Date.parse(b.generatedAt)))
    return fail("generatedAt");
  for (const k of ["today", "from", "to"] as const)
    if (typeof b[k] !== "string" || !DAY.test(b[k] as string)) return fail(k);
  if (!Array.isArray(b.projects) || !Array.isArray(b.days) || !Array.isArray(b.items))
    return fail("projects/days/items");
  for (const p of b.projects as Record<string, unknown>[])
    if (
      typeof p.id !== "string" ||
      typeof p.title !== "string" ||
      !/^#[0-9a-f]{6}$/i.test(String(p.color))
    )
      return fail("project");
  for (const d of b.days as Record<string, unknown>[]) {
    if (typeof d.day !== "string" || !DAY.test(d.day) || !Array.isArray(d.blocks))
      return fail("day");
    for (const x of d.blocks as Record<string, unknown>[])
      if (
        typeof x.taskId !== "string" ||
        typeof x.title !== "string" ||
        !HHMM.test(String(x.start)) ||
        typeof x.minutes !== "number" ||
        x.minutes <= 0
      )
        return fail("block");
  }
  for (const i of b.items as Record<string, unknown>[])
    if (
      typeof i.id !== "string" ||
      (i.kind !== "due" && i.kind !== "reminder") ||
      !DAY.test(String(i.day)) ||
      (i.time !== null && !HHMM.test(String(i.time)))
    )
      return fail("item");
  return { ok: true, bundle: v as PhoneBundle };
}
