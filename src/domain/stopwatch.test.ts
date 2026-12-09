import { describe, expect, it } from "vitest";
import {
  AWAY_MS,
  applySettings,
  beat,
  checkReview,
  cleanSettings,
  DEFAULT_SETTINGS,
  initialStopwatch,
  keepGoing,
  LONG_RUN_MS,
  pause,
  postponeBreak,
  resume,
  skipBreak,
  start,
  stop,
  stopAt,
  tick,
  workedMs,
  type StopwatchSettings,
} from "./stopwatch";

const T0 = 1_000_000_000;
const MIN = 60_000;
const S: StopwatchSettings = DEFAULT_SETTINGS; // every 60, rest 10

describe("stopwatch", () => {
  it("counts up from zero, from timestamps", () => {
    const s = start(initialStopwatch(), T0, S);
    expect(workedMs(s, T0)).toBe(0);
    expect(workedMs(s, T0 + 37 * MIN)).toBe(37 * MIN);
  });

  it("pauses and resumes without counting the pause", () => {
    let s = start(initialStopwatch(), T0, S);
    s = pause(s, T0 + 20 * MIN);
    expect(workedMs(s, T0 + 90 * MIN)).toBe(20 * MIN);
    s = resume(s, T0 + 100 * MIN);
    expect(workedMs(s, T0 + 110 * MIN)).toBe(30 * MIN);
  });

  it("stops and returns the real time worked", () => {
    const s = pause(start(initialStopwatch(), T0, S), T0 + 50 * MIN);
    const r = stop(s, T0 + 500 * MIN);
    expect(r.done).toEqual({ startedAt: T0, endedAt: T0 + 500 * MIN, minutes: 50 });
    expect(r.state.phase).toBe("idle");
  });

  it("records nothing under a minute", () => {
    expect(stop(start(initialStopwatch(), T0, S), T0 + 20_000).done).toBeNull();
  });

  it("stops counting when the break falls due, and the rest is not work", () => {
    const s = start(initialStopwatch(), T0, S);
    expect(tick(s, T0 + 59 * MIN, S).event).toBeNull();
    const r = tick(s, T0 + 60 * MIN, S);
    expect(r.event).toBe("break-start");
    expect(r.state.phase).toBe("resting");
    expect(workedMs(r.state, T0 + 65 * MIN)).toBe(60 * MIN);
    expect(r.state.restEndsAt).toBe(T0 + 70 * MIN);
    // Stopping during the rest ends the work where the rest began.
    const e = stop(r.state, T0 + 66 * MIN);
    expect(e.done).toEqual({ startedAt: T0, endedAt: T0 + 60 * MIN, minutes: 60 });
  });

  it("the rest begins when the break was due, even if noticed late", () => {
    const s = start(initialStopwatch(), T0, S);
    const r = tick(s, T0 + 65 * MIN, S);
    expect(r.state.restStartedAt).toBe(T0 + 60 * MIN);
    expect(workedMs(r.state, T0 + 65 * MIN)).toBe(60 * MIN);
  });

  it("when the rest runs out it waits for the person: it neither counts nor stops for good", () => {
    const rest = tick(start(initialStopwatch(), T0, S), T0 + 60 * MIN, S).state;
    const r = tick(rest, T0 + 70 * MIN, S);
    expect(r.event).toBe("break-end");
    expect(r.state.phase).toBe("paused");
    expect(workedMs(r.state, T0 + 999 * MIN)).toBe(60 * MIN);
    const back = resume(r.state, T0 + 80 * MIN);
    expect(workedMs(back, T0 + 90 * MIN)).toBe(70 * MIN);
    // the next break is a full hour of work after the last one
    expect(tick(back, T0 + 80 * MIN + 59 * MIN, S).event).toBeNull();
    expect(tick(back, T0 + 80 * MIN + 60 * MIN, S).event).toBe("break-start");
  });

  it("a sleep that swallows the whole rest leaves it already over", () => {
    const r = tick(start(initialStopwatch(), T0, S), T0 + 600 * MIN, S);
    expect(r.event).toBe("break-end");
    expect(r.state.phase).toBe("paused");
    expect(workedMs(r.state, T0 + 600 * MIN)).toBe(60 * MIN);
  });

  it("skips the break: back to work, a full interval away", () => {
    const rest = tick(start(initialStopwatch(), T0, S), T0 + 60 * MIN, S).state;
    const r = skipBreak(rest, T0 + 62 * MIN, S);
    expect(r.state.phase).toBe("working");
    expect(workedMs(r.state, T0 + 72 * MIN)).toBe(70 * MIN);
    expect(tick(r.state, T0 + 62 * MIN + 59 * MIN, S).event).toBeNull();
    expect(tick(r.state, T0 + 62 * MIN + 60 * MIN, S).event).toBe("break-start");
  });

  it("postpones the break by 10 minutes of work", () => {
    const rest = tick(start(initialStopwatch(), T0, S), T0 + 60 * MIN, S).state;
    const r = postponeBreak(rest, T0 + 61 * MIN);
    expect(r.event).toBe("break-postponed");
    expect(tick(r.state, T0 + 61 * MIN + 9 * MIN, S).event).toBeNull();
    expect(tick(r.state, T0 + 61 * MIN + 10 * MIN, S).event).toBe("break-start");
  });

  it("never breaks when automatic breaks are off", () => {
    const off = { ...S, auto: false };
    const s = start(initialStopwatch(), T0, off);
    expect(tick(s, T0 + 5000 * MIN, off).event).toBeNull();
    expect(workedMs(s, T0 + 5000 * MIN)).toBe(5000 * MIN);
  });

  it("follows settings changed mid-session", () => {
    const s0 = start(initialStopwatch(), T0, S);
    const every30 = { ...S, everyMin: 30 };
    const s = applySettings(s0, T0 + 20 * MIN, every30);
    expect(tick(s, T0 + 49 * MIN, every30).event).toBeNull();
    expect(tick(s, T0 + 50 * MIN, every30).event).toBe("break-start");
    expect(applySettings(s0, T0 + 20 * MIN, { ...S, auto: false }).dueAtMs).toBeNull();
  });

  it("keeps settings inside sane limits", () => {
    expect(cleanSettings({ everyMin: 1, restMin: 999 })).toEqual({
      auto: true,
      everyMin: 15,
      restMin: 60,
    });
    expect(cleanSettings(undefined)).toEqual(DEFAULT_SETTINGS);
  });

  describe("honest time", () => {
    it("is exact after a long absence: the time is by timestamps, not a running counter", () => {
      const s = pause(start(initialStopwatch(), T0, S), T0 + 10 * MIN);
      const saved = JSON.parse(JSON.stringify(s));
      expect(workedMs(saved, T0 + 9999 * MIN)).toBe(10 * MIN);
    });

    it("asks where the work stopped when the app was not seen for a while", () => {
      const s = start(initialStopwatch(), T0, S);
      const seen = beat(s, T0 + 30 * MIN);
      expect(checkReview(seen, T0 + 30 * MIN + AWAY_MS - 1).review).toBeNull();
      const back = checkReview(seen, T0 + 300 * MIN);
      expect(back.review).toEqual({ reason: "away", lastSeenAt: T0 + 30 * MIN });
      // While asked, nothing advances (no break invented in the gap).
      expect(tick(back, T0 + 300 * MIN, S)).toEqual({ state: back, event: null });
    });

    it("lets the person stop at the real end instead of recording false time", () => {
      const seen = beat(start(initialStopwatch(), T0, S), T0 + 30 * MIN);
      const r = stopAt(seen, T0 + 30 * MIN, T0 + 300 * MIN);
      expect(r.done).toEqual({ startedAt: T0, endedAt: T0 + 30 * MIN, minutes: 30 });
    });

    it("keeps the stop time inside the segment in progress", () => {
      let s = start(initialStopwatch(), T0, S);
      s = resume(pause(s, T0 + 20 * MIN), T0 + 100 * MIN);
      // before the segment: cannot erase banked work (20 min stay)
      expect(stopAt(s, T0, T0 + 130 * MIN).done?.minutes).toBe(20);
      // after now: cannot add work that never happened
      expect(stopAt(s, T0 + 9999 * MIN, T0 + 130 * MIN).done?.minutes).toBe(50);
    });

    it("keeps a heartbeat only so often", () => {
      const s = start(initialStopwatch(), T0, S);
      expect(beat(s, T0 + 5000)).toBe(s);
      expect(beat(s, T0 + 20_000).lastSeenAt).toBe(T0 + 20_000);
    });

    it("asks after 8 hours of counting, and again only after 8 more", () => {
      let s = start(initialStopwatch(), T0, { ...S, auto: false });
      s = beat(s, T0 + LONG_RUN_MS - 1000);
      const asked = checkReview(s, T0 + LONG_RUN_MS);
      expect(asked.review?.reason).toBe("long");
      const kept = keepGoing(asked, T0 + LONG_RUN_MS);
      expect(kept.review).toBeNull();
      expect(
        checkReview(beat(kept, T0 + LONG_RUN_MS + 20_000), T0 + LONG_RUN_MS + 20_000).review,
      ).toBeNull();
      const later = T0 + 2 * LONG_RUN_MS;
      expect(checkReview(beat(kept, later - 1000), later).review?.reason).toBe("long");
    });

    it("does not ask about a paused stopwatch", () => {
      const s = pause(start(initialStopwatch(), T0, S), T0 + 10 * MIN);
      expect(checkReview(s, T0 + 9999 * MIN).review).toBeNull();
    });
  });
});
