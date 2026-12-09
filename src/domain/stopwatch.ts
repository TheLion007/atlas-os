/**
 * The stopwatch, next to the focus timer (./timer.ts, which it does not touch): it counts up with no
 * limit, for people who work until the task is done and want their real hours.
 *
 * Like the timer it is a pure state machine over timestamps, never over a counter: the time worked
 * is `workedMs` (what was banked before) plus `now - segmentStart` (the segment in progress), so a
 * closed window, a restart or a sleeping PC loses nothing and invents nothing.
 *
 * Automatic breaks: after `everyMin` minutes of work, counting stops and a rest of `restMin`
 * minutes begins. The rest is never counted as work. It can be skipped, or postponed by 10 minutes
 * of work. When a rest runs out the stopwatch waits, paused, for the person: it never starts
 * counting on its own (they may have walked away), and it never stops for good on its own either.
 */

export const MIN = 60_000;
export const HOUR = 60 * MIN;
/** A stopwatch that has run this long gets a question instead of being believed. */
export const LONG_RUN_MS = 8 * HOUR;
/** Not seen for this long while counting (closed, asleep, off): ask where the work really stopped. */
export const AWAY_MS = 5 * MIN;
export const POSTPONE_MIN = 10;

export interface StopwatchSettings {
  /** Automatic breaks on or off. */
  auto: boolean;
  /** Minutes of work between two breaks. */
  everyMin: number;
  /** Minutes of each break. */
  restMin: number;
}

export const DEFAULT_SETTINGS: StopwatchSettings = { auto: true, everyMin: 60, restMin: 10 };
export const EVERY_RANGE = [15, 240] as const;
export const REST_RANGE = [1, 60] as const;

const clamp = (n: number, [lo, hi]: readonly [number, number]) =>
  Math.min(hi, Math.max(lo, Math.round(Number.isFinite(n) ? n : lo)));

export function cleanSettings(s: Partial<StopwatchSettings> | undefined): StopwatchSettings {
  return {
    auto: s?.auto ?? DEFAULT_SETTINGS.auto,
    everyMin: clamp(s?.everyMin ?? DEFAULT_SETTINGS.everyMin, EVERY_RANGE),
    restMin: clamp(s?.restMin ?? DEFAULT_SETTINGS.restMin, REST_RANGE),
  };
}

export type StopwatchPhase = "idle" | "working" | "paused" | "resting";

export interface StopwatchState {
  phase: StopwatchPhase;
  /** When the session began (ms since epoch). */
  startedAt: number | null;
  /** When the counting segment in progress began; only while working. */
  segmentStart: number | null;
  /** Work banked before the segment in progress (ms). */
  workedMs: number;
  /** The amount of work (ms) at which the next break is due; null when automatic breaks are off. */
  dueAtMs: number | null;
  /** While resting: when the rest began and when it ends. */
  restStartedAt: number | null;
  restEndsAt: number | null;
  /** The last time the app saw this stopwatch alive (a heartbeat), to spot a sleep or a restart. */
  lastSeenAt: number | null;
  /** A question waiting for the person: where did the work really stop? */
  review: Review | null;
  /** Work (ms) at which "keep going" was answered to the 8 h question, so it is not asked again at once. */
  longAnsweredAt: number;
}

export interface Review {
  reason: "away" | "long";
  /** The last moment the app knew the stopwatch was alive (the suggested stop for "away"). */
  lastSeenAt: number;
}

export type StopwatchEvent =
  "break-start" | "break-end" | "break-skipped" | "break-postponed" | null;

/** A finished session: the real time worked, ready to be recorded. */
export interface StopwatchResult {
  startedAt: number;
  endedAt: number;
  minutes: number;
}

export const initialStopwatch = (): StopwatchState => ({
  phase: "idle",
  startedAt: null,
  segmentStart: null,
  workedMs: 0,
  dueAtMs: null,
  restStartedAt: null,
  restEndsAt: null,
  lastSeenAt: null,
  review: null,
  longAnsweredAt: 0,
});

export function workedMs(s: StopwatchState, now: number): number {
  return s.phase === "working" && s.segmentStart !== null
    ? s.workedMs + Math.max(0, now - s.segmentStart)
    : s.workedMs;
}

const dueAfter = (worked: number, settings: StopwatchSettings): number | null =>
  settings.auto ? worked + settings.everyMin * MIN : null;

/** Starts a session from zero. */
export function start(s: StopwatchState, now: number, settings: StopwatchSettings): StopwatchState {
  if (s.phase !== "idle") return s;
  return {
    ...initialStopwatch(),
    phase: "working",
    startedAt: now,
    segmentStart: now,
    dueAtMs: dueAfter(0, settings),
    lastSeenAt: now,
  };
}

export function pause(s: StopwatchState, now: number): StopwatchState {
  if (s.phase !== "working") return s;
  return { ...s, phase: "paused", workedMs: workedMs(s, now), segmentStart: null, lastSeenAt: now };
}

export function resume(s: StopwatchState, now: number): StopwatchState {
  if (s.phase !== "paused") return s;
  return { ...s, phase: "working", segmentStart: now, lastSeenAt: now };
}

/** The rest begins at the moment the break was due, even if the app only noticed later. */
function beginRest(s: StopwatchState, at: number, settings: StopwatchSettings): StopwatchState {
  return {
    ...s,
    phase: "resting",
    workedMs: s.dueAtMs ?? s.workedMs,
    segmentStart: null,
    restStartedAt: at,
    restEndsAt: at + settings.restMin * MIN,
  };
}

/**
 * Advances to `now`: a break falls due, or a rest runs out. While a question is waiting for the
 * person (`review`) nothing advances, so the answer is about what really happened.
 */
export function tick(
  s: StopwatchState,
  now: number,
  settings: StopwatchSettings,
): { state: StopwatchState; event: StopwatchEvent } {
  if (s.review) return { state: s, event: null };
  if (s.phase === "working" && s.dueAtMs !== null && s.segmentStart !== null) {
    if (workedMs(s, now) >= s.dueAtMs) {
      const dueAt = s.segmentStart + (s.dueAtMs - s.workedMs);
      const resting = beginRest(s, dueAt, settings);
      // A long sleep can swallow the whole rest too: then it is already over.
      return resting.restEndsAt !== null && now >= resting.restEndsAt
        ? { state: endRest(resting, settings), event: "break-end" }
        : { state: resting, event: "break-start" };
    }
  }
  if (s.phase === "resting" && s.restEndsAt !== null && now >= s.restEndsAt) {
    return { state: endRest(s, settings), event: "break-end" };
  }
  return { state: s, event: null };
}

/** The rest ran out: wait, paused, for the person. The next break is a full interval of work away. */
function endRest(s: StopwatchState, settings: StopwatchSettings): StopwatchState {
  return {
    ...s,
    phase: "paused",
    restStartedAt: null,
    restEndsAt: null,
    dueAtMs: dueAfter(s.workedMs, settings),
  };
}

/** "Passer la pause": back to work now, a full interval until the next break. */
export function skipBreak(
  s: StopwatchState,
  now: number,
  settings: StopwatchSettings,
): { state: StopwatchState; event: StopwatchEvent } {
  if (s.phase !== "resting") return { state: s, event: null };
  return {
    state: {
      ...s,
      phase: "working",
      segmentStart: now,
      restStartedAt: null,
      restEndsAt: null,
      dueAtMs: dueAfter(s.workedMs, settings),
      lastSeenAt: now,
    },
    event: "break-skipped",
  };
}

/** "Reporter de 10 min": back to work now, the break comes again after 10 more minutes of work. */
export function postponeBreak(
  s: StopwatchState,
  now: number,
): { state: StopwatchState; event: StopwatchEvent } {
  if (s.phase !== "resting") return { state: s, event: null };
  return {
    state: {
      ...s,
      phase: "working",
      segmentStart: now,
      restStartedAt: null,
      restEndsAt: null,
      dueAtMs: s.workedMs + POSTPONE_MIN * MIN,
      lastSeenAt: now,
    },
    event: "break-postponed",
  };
}

/** The settings changed mid-session: the next break is counted again from the work done so far. */
export function applySettings(
  s: StopwatchState,
  now: number,
  settings: StopwatchSettings,
): StopwatchState {
  if (s.phase === "idle" || s.phase === "resting") return s;
  return { ...s, dueAtMs: dueAfter(workedMs(s, now), settings) };
}

const result = (s: StopwatchState, worked: number, endedAt: number): StopwatchResult | null =>
  worked < MIN || s.startedAt === null
    ? null
    : { startedAt: s.startedAt, endedAt, minutes: Math.max(1, Math.round(worked / MIN)) };

/**
 * Ends the session now. The time worked is what to record (under a minute counts for nothing).
 * Ending during a rest ends the work where the rest began: rest is not work.
 */
export function stop(
  s: StopwatchState,
  now: number,
): { state: StopwatchState; done: StopwatchResult | null } {
  if (s.phase === "idle") return { state: s, done: null };
  const endedAt = s.phase === "resting" && s.restStartedAt !== null ? s.restStartedAt : now;
  return { state: initialStopwatch(), done: result(s, workedMs(s, now), endedAt) };
}

/**
 * Ends the session as of `at`, a moment the person says was the real end (a sleep, a crash, a
 * forgotten stopwatch). `at` is held inside the segment in progress: it cannot add work that was
 * never counted, nor remove work banked earlier.
 */
export function stopAt(
  s: StopwatchState,
  at: number,
  now: number,
): { state: StopwatchState; done: StopwatchResult | null } {
  if (s.phase !== "working" || s.segmentStart === null) return stop(s, now);
  const end = Math.min(now, Math.max(s.segmentStart, at));
  return { state: initialStopwatch(), done: result(s, s.workedMs + (end - s.segmentStart), end) };
}

/** A heartbeat: the app looked at the stopwatch and it is alive. Kept at most every `every` ms. */
export function beat(s: StopwatchState, now: number, every = 15_000): StopwatchState {
  if (s.phase !== "working" && s.phase !== "resting") return s;
  if (s.lastSeenAt !== null && now - s.lastSeenAt < every) return s;
  return { ...s, lastSeenAt: now };
}

/**
 * Should the person be asked something before the time is believed? Yes when a counting stopwatch
 * was not seen for a while (closed, asleep, rebooted), or has counted 8 hours since last asked.
 */
export function checkReview(s: StopwatchState, now: number): StopwatchState {
  if (s.review || s.phase !== "working") return s;
  const seen = s.lastSeenAt ?? now;
  if (now - seen > AWAY_MS) return { ...s, review: { reason: "away", lastSeenAt: seen } };
  if (workedMs(s, now) - s.longAnsweredAt >= LONG_RUN_MS)
    return { ...s, review: { reason: "long", lastSeenAt: seen } };
  return s;
}

/** "Keep going": the stopwatch is believed as it is. */
export function keepGoing(s: StopwatchState, now: number): StopwatchState {
  if (!s.review) return s;
  return {
    ...s,
    review: null,
    lastSeenAt: now,
    longAnsweredAt: s.review.reason === "long" ? workedMs(s, now) : s.longAnsweredAt,
  };
}
