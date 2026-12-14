/**
 * "Not finished" sent by a phone, met with the task as it is now on the PC. Pure.
 *
 * The phone says what it had in front of it (`base`), so the PC knows whether the task's own
 * "Not finished" was changed in between. When it was, nothing is thrown away: the later of the two
 * counts for the plan, and the other one is written under it, with its time.
 */

export const NOTE_LIMIT = 6_000;

export interface PhoneEntry {
  note: string;
  /** Time left, in minutes. */
  minutes: number;
  /** The phone's clock: when (ms), and its local day and time. */
  madeAt: number;
  day: string;
  time: string;
  lang: "fr" | "en";
}

export interface UnfinishedState {
  note: string;
  /** Time declared left, in minutes, or null. */
  minutes: number | null;
}

export interface CurrentTask extends UnfinishedState {
  /** Still to do: not done, not dropped, not in the trash. */
  open: boolean;
  resumeAfter: string | null;
  /** ms */
  updatedAt: number;
}

export interface Merged {
  outcome: "applied" | "merged" | "closed";
  note: string;
  minutes: number;
  resumeAfter: string | null;
}

const same = (a: UnfinishedState, b: UnfinishedState) =>
  a.note === b.note && a.minutes === b.minutes;

/** 90 → "1 h 30". */
function span(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return rest
    ? `${Math.floor(minutes / 60)} h ${String(rest).padStart(2, "0")}`
    : `${minutes / 60} h`;
}

/** The note that counts, then the other one under its heading. */
function join(first: string, heading: string, other: string): string {
  const under = `— ${heading}${other ? `\n${other}` : ""}`;
  return (first ? `${first}\n\n${under}` : under).slice(0, NOTE_LIMIT);
}

export function mergeUnfinished(
  current: CurrentTask,
  base: UnfinishedState,
  entry: PhoneEntry,
  /** What the previous entry from a phone wrote: that is not a change made on the PC. */
  previous: UnfinishedState | null,
): Merged {
  const fr = entry.lang === "fr";
  const phone = { note: entry.note, minutes: entry.minutes };
  const changed =
    !same(current, base) && !(previous && same(current, previous)) && !same(current, phone);
  const [y, m, d] = entry.day.split("-");
  const when = fr ? `${d}/${m} ${entry.time}` : `${y}-${m}-${d} ${entry.time}`;
  const left = (minutes: number) => (fr ? `reste ${span(minutes)}` : `${span(minutes)} left`);
  const phoneHeading = `${fr ? "Téléphone" : "Phone"}, ${when}, ${left(entry.minutes)}`;
  const pcHeading = `PC${current.minutes === null ? "" : `, ${left(current.minutes)}`}`;

  if (!current.open) {
    // Never reopened, never planned: the words and the time are simply filed on it.
    return {
      outcome: "closed",
      note: join(current.note, phoneHeading, entry.note),
      minutes: entry.minutes,
      resumeAfter: current.resumeAfter,
    };
  }
  if (!changed)
    return { outcome: "applied", note: entry.note, minutes: entry.minutes, resumeAfter: entry.day };
  const phoneIsLater = entry.madeAt >= current.updatedAt;
  return phoneIsLater
    ? {
        outcome: "merged",
        note:
          current.note || current.minutes !== null
            ? join(entry.note, pcHeading, current.note)
            : entry.note,
        minutes: entry.minutes,
        resumeAfter: entry.day,
      }
    : {
        outcome: "merged",
        note: join(current.note, phoneHeading, entry.note),
        minutes: current.minutes ?? entry.minutes,
        resumeAfter: current.resumeAfter ?? entry.day,
      };
}
