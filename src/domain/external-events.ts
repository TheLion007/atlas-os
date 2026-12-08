import { addDays } from "./dates";
import type { IcsLabels } from "./ics";
import type { ExportablePlan } from "./plan-export";

/**
 * The plan in the neutral shape an external calendar API takes: timed events in UTC (computed for
 * each day in the owner's time zone, so a summer-time change in the middle of the plan is right),
 * and deadlines as all-day events. Input is an `ExportablePlan`: locked projects are already out.
 */

export type ExternalEvent = {
  /** Stable across syncs: what the event is about. */
  key: string;
  title: string;
  description: string;
} & (
  | { allDay: false; startUtc: string; endUtc: string }
  | { allDay: true; startDay: string; endDay: string }
);

/** The UTC offset (minutes) of a time zone at an instant. */
function offsetAt(ms: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(ms));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second"),
  );
  return Math.round((asUtc - ms) / 60_000);
}

/** The UTC instant of a local wall-clock time in `timeZone` (an IANA name like Europe/Paris). */
export function zonedToUtc(day: string, hhmm: string, timeZone: string): string {
  const [y, mo, d] = day.split("-").map(Number) as [number, number, number];
  const [h, mi] = hhmm.split(":").map(Number) as [number, number];
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  let ms = wall - offsetAt(wall, timeZone) * 60_000;
  // Near a clock change the first guess can be one hour off: correct it once.
  ms = wall - offsetAt(ms, timeZone) * 60_000;
  return new Date(ms).toISOString();
}

export function isTimeZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function externalEvents(
  plan: Pick<ExportablePlan, "blocks" | "items" | "projectTitles">,
  timeZone: string,
  labels: IcsLabels,
): ExternalEvent[] {
  const out: ExternalEvent[] = [];
  const projectLine = (id: string | null) => {
    const p = id ? plan.projectTitles.get(id) : undefined;
    return p ? `${labels.project} : ${p}` : "";
  };
  for (const b of plan.blocks) {
    const startUtc = zonedToUtc(b.day, b.start, timeZone);
    out.push({
      key: `plan-${b.taskId}-${b.day}-${b.part}`,
      title: b.title,
      description: [projectLine(b.projectId), b.due ? `${labels.due} : ${b.due}` : ""]
        .filter(Boolean)
        .join("\n"),
      allDay: false,
      startUtc,
      endUtc: new Date(Date.parse(startUtc) + b.minutes * 60_000).toISOString(),
    });
  }
  for (const i of plan.items) {
    if (i.done) continue;
    if (i.kind === "reminder" && i.time !== null) {
      const startUtc = zonedToUtc(i.day, i.time, timeZone);
      out.push({
        key: `${i.kind}-${i.id}`,
        title: i.title,
        description: projectLine(i.projectId),
        allDay: false,
        startUtc,
        endUtc: new Date(Date.parse(startUtc) + 30 * 60_000).toISOString(),
      });
    } else {
      out.push({
        key: `${i.kind}-${i.id}`,
        title: i.kind === "due" ? `${labels.deadline} : ${i.title}` : i.title,
        description: projectLine(i.projectId),
        allDay: true,
        startDay: i.day,
        endDay: addDays(i.day, 1),
      });
    }
  }
  return out;
}
