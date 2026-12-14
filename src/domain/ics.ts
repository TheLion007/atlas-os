import { addDays } from "./dates";
import type { CalItem } from "./calendar";
import type { PlanBlock } from "./planner";

/**
 * The plan as an iCalendar file (RFC 5545), the format every calendar app reads: Google Calendar,
 * Outlook, Apple Calendar, Thunderbird, phone calendars…
 *
 * Planned work is written in "floating" local time (no time zone): 09:00 in Atlas OS is 09:00 in
 * the calendar, wherever it is opened. Deadlines are all-day events. Reminders (`event` objects)
 * carry their exact instant, in UTC.
 *
 * This module only formats. What goes in is decided before, on the server: locked projects are
 * already removed (see privacy.ts).
 */

export interface IcsLabels {
  calendarName: string;
  /** Prefix of a deadline's title, e.g. "Deadline". */
  deadline: string;
  project: string;
  due: string;
  part: string;
  /** Prefix of the note of a task left unfinished, e.g. "Resuming". */
  resume: string;
}

export interface IcsInput {
  blocks: readonly PlanBlock[];
  /** Deadlines and reminders from the calendar (already filtered). */
  items: readonly CalItem[];
  /** Project titles by id, for descriptions and categories. */
  projectTitles: ReadonlyMap<string, string>;
  /** The instant the file is made (`DTSTAMP`), ISO. Passed in so output is reproducible. */
  now: string;
  labels: IcsLabels;
}

/** Escapes a TEXT value (RFC 5545 §3.3.11). */
export function escapeText(s: string): string {
  return s
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/** Folds a content line at 75 octets, never inside a UTF-8 character (RFC 5545 §3.1). */
export function foldLine(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = "";
  let size = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    // The first line holds 75 octets; continuation lines start with a space, so 74 more.
    if (size + n > (out.length === 0 ? 75 : 74)) {
      out.push(cur);
      cur = "";
      size = 0;
    }
    cur += ch;
    size += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}

const compactDay = (day: string) => day.replace(/-/g, "");
const floating = (day: string, hhmm: string) => `${compactDay(day)}T${hhmm.replace(":", "")}00`;
const utcStamp = (iso: string) =>
  new Date(iso)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");

function addMinutes(day: string, hhmm: string, minutes: number): { day: string; time: string } {
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  const total = h * 60 + m + minutes;
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    day: addDays(day, Math.floor(total / 1440)),
    time: `${pad(Math.floor((total % 1440) / 60))}:${pad(total % 60)}`,
  };
}

/** A stable identifier, so re-importing the file updates events instead of duplicating them. */
const uid = (...parts: string[]) => `${parts.join("-")}@atlas-os.local`;

export function buildIcs(input: IcsInput): string {
  const { labels } = input;
  const stamp = utcStamp(input.now);
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Atlas OS//Planning//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeText(labels.calendarName)}`,
  ];
  const project = (id: string | null) => (id ? input.projectTitles.get(id) : undefined);

  for (const b of input.blocks) {
    const end = addMinutes(b.day, b.start, b.minutes);
    const p = project(b.projectId);
    const desc = [
      p ? `${labels.project} : ${p}` : null,
      b.due ? `${labels.due} : ${b.due}` : null,
      b.part > 1 ? `${labels.part} ${b.part}` : null,
      b.note ? `${labels.resume} : ${b.note}` : null,
    ].filter((x): x is string => x !== null);
    lines.push(
      "BEGIN:VEVENT",
      `UID:${uid("plan", b.taskId, b.day, String(b.part))}`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${floating(b.day, b.start)}`,
      `DTEND:${floating(end.day, end.time)}`,
      `SUMMARY:${escapeText(b.title)}`,
      ...(desc.length ? [`DESCRIPTION:${escapeText(desc.join("\n"))}`] : []),
      ...(p ? [`CATEGORIES:${escapeText(p)}`] : []),
      "TRANSP:OPAQUE",
      "END:VEVENT",
    );
  }

  for (const i of input.items) {
    if (i.done) continue;
    const p = project(i.projectId);
    const common = [
      `DTSTAMP:${stamp}`,
      ...(p ? [`CATEGORIES:${escapeText(p)}`] : []),
      ...(p ? [`DESCRIPTION:${escapeText(`${labels.project} : ${p}`)}`] : []),
    ];
    if (i.kind === "due" || i.time === null) {
      lines.push(
        "BEGIN:VEVENT",
        `UID:${uid(i.kind, i.id)}`,
        ...common,
        `DTSTART;VALUE=DATE:${compactDay(i.day)}`,
        `DTEND;VALUE=DATE:${compactDay(addDays(i.day, 1))}`,
        `SUMMARY:${escapeText(i.kind === "due" ? `${labels.deadline} : ${i.title}` : i.title)}`,
        "TRANSP:TRANSPARENT",
        "END:VEVENT",
      );
    } else {
      const end = addMinutes(i.day, i.time, 30);
      lines.push(
        "BEGIN:VEVENT",
        `UID:${uid(i.kind, i.id)}`,
        ...common,
        `DTSTART:${floating(i.day, i.time)}`,
        `DTEND:${floating(end.day, end.time)}`,
        `SUMMARY:${escapeText(i.title)}`,
        "END:VEVENT",
      );
    }
  }

  lines.push("END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}
