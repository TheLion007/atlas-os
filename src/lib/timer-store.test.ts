// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { useTimer } from "./timer-store";
import { focusMinutes } from "@/domain/focus";
import { initialStopwatch } from "@/domain/stopwatch";
import { initialTimer } from "@/domain/timer";

const T0 = new Date(2026, 11, 9, 9, 0, 0).getTime();
const MIN = 60_000;

beforeEach(() => {
  useTimer.setState({
    timer: initialTimer(25),
    mode: "timer",
    stopwatch: initialStopwatch(),
    projectId: null,
    task: null,
    sessions: [],
    breaks: {},
  });
});

describe("stopwatch in the timer store", () => {
  it("records the real time on stop, against the project and the task, in the month's total", () => {
    const s = useTimer.getState();
    s.setMode("stopwatch");
    s.setProject("p1", "Write the report");
    s.swToggle(T0);
    const done = useTimer.getState().swFinish(T0 + 135 * MIN);
    expect(done?.minutes).toBe(135);
    const [rec] = useTimer.getState().sessions;
    expect(rec).toMatchObject({
      projectId: "p1",
      task: "Write the report",
      minutes: 135,
      from: "09:00",
      to: "11:15",
      day: "2026-12-09",
    });
    expect(focusMinutes(useTimer.getState().sessions, "2026-12-01", "2026-12-31")).toBe(135);
    expect(useTimer.getState().stopwatch.phase).toBe("idle");
  });

  it("does not count the break as work", () => {
    const s = useTimer.getState();
    s.swToggle(T0);
    for (let m = 1; m < 60; m++) useTimer.getState().swTick(T0 + m * MIN);
    expect(useTimer.getState().swTick(T0 + 60 * MIN)).toBe("break-start");
    expect(useTimer.getState().stopwatch.phase).toBe("resting");
    useTimer.getState().swSkipBreak(T0 + 62 * MIN);
    useTimer.getState().swFinish(T0 + 92 * MIN);
    expect(useTimer.getState().sessions[0]?.minutes).toBe(90); // 60 + 30, not 92
  });

  it("lets a recorded duration be corrected", () => {
    useTimer.getState().swToggle(T0);
    useTimer.getState().swFinish(T0 + 30 * MIN);
    const id = useTimer.getState().sessions[0]!.id;
    useTimer.getState().editSession(id, 45);
    expect(useTimer.getState().sessions[0]?.minutes).toBe(45);
    useTimer.getState().editSession(id, -5);
    expect(useTimer.getState().sessions[0]?.minutes).toBe(1);
  });

  it("offers to correct the stop time after a gap, and records the corrected one", () => {
    useTimer.getState().swToggle(T0);
    for (let m = 1; m <= 20; m++) useTimer.getState().swTick(T0 + m * MIN); // alive until 20 min
    expect(useTimer.getState().swTick(T0 + 600 * MIN)).toBeNull(); // back after a sleep
    const review = useTimer.getState().stopwatch.review;
    expect(review).toEqual({ reason: "away", lastSeenAt: T0 + 20 * MIN });
    useTimer.getState().swFinishAt(T0 + 25 * MIN, T0 + 600 * MIN);
    expect(useTimer.getState().sessions[0]?.minutes).toBe(25);
  });

  it("changes mode only between sessions", () => {
    useTimer.getState().swToggle(T0);
    useTimer.getState().setMode("timer");
    expect(useTimer.getState().mode).toBe("timer"); // unchanged: default was timer, stopwatch busy
    useTimer.setState({ stopwatch: initialStopwatch() });
    useTimer.getState().setMode("stopwatch");
    expect(useTimer.getState().mode).toBe("stopwatch");
    useTimer.setState({ timer: { ...initialTimer(25), running: true, endsAt: T0 + 25 * MIN } });
    useTimer.getState().setMode("timer");
    expect(useTimer.getState().mode).toBe("stopwatch");
  });

  it("follows the break settings, and can switch them off", () => {
    useTimer.getState().setSwSettings({ auto: false }, T0);
    useTimer.getState().swToggle(T0);
    expect(useTimer.getState().swTick(T0 + 1000 * MIN)).toBeNull();
    expect(useTimer.getState().stopwatch.phase).not.toBe("resting");
  });
});

describe("the existing timer is untouched", () => {
  it("still counts down, ends into a mandatory break and records a focus session", () => {
    const s = useTimer.getState();
    s.toggle(T0);
    expect(useTimer.getState().timer.running).toBe(true);
    const done = useTimer.getState().tick(T0 + 25 * MIN);
    expect(done).toMatchObject({ kind: "focus", minutes: 25 });
    expect(useTimer.getState().timer.mode).toBe("break");
    expect(useTimer.getState().sessions).toHaveLength(1);
    // the break cannot be paused, as before
    useTimer.getState().toggle(T0 + 26 * MIN);
    expect(useTimer.getState().timer.running).toBe(true);
    expect(useTimer.getState().tick(T0 + 30 * MIN)).toEqual({ kind: "break" });
    expect(useTimer.getState().timer.mode).toBe("focus");
  });

  it("finish records the minutes spent, and a stopwatch does not interfere", () => {
    useTimer.getState().toggle(T0);
    useTimer.getState().finish(T0 + 12 * MIN);
    expect(useTimer.getState().sessions[0]?.minutes).toBe(12);
    expect(useTimer.getState().stopwatch.phase).toBe("idle");
  });
});
