import { describe, expect, it } from "vitest";
import { useTimer } from "./timer-store";

const session = (id: string, minutes: number) => ({
  id,
  day: "2026-12-12",
  from: "14:00",
  to: "14:25",
  projectId: null,
  task: null,
  minutes,
});

describe("sessions from the phone", () => {
  it("are added once, in order, without changing a corrected one", () => {
    useTimer.setState({ sessions: [session("2000000000", 25)] });
    useTimer.getState().importSessions([session("1000000000.5", 10), session("2000000000", 99)]);
    expect(useTimer.getState().sessions.map((s) => [s.id, s.minutes])).toEqual([
      ["1000000000.5", 10],
      ["2000000000", 25],
    ]);
  });
});
