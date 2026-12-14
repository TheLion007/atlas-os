import { describe, expect, it } from "vitest";
import { measuredMinutes, proposedRemaining } from "./unfinished";

const session = (task: string, projectId: string | null, minutes: number, day = "2026-12-14") => ({
  task,
  projectId,
  minutes,
  day,
});

describe("time measured on a task", () => {
  it("adds the sessions of that title and project, since the task exists", () => {
    const sessions = [
      session("Write", "p", 25),
      session("Write", "p", 50),
      session("Write", "other", 10),
      session("Read", "p", 10),
      session("Write", "p", 99, "2026-01-01"),
    ];
    expect(
      measuredMinutes(sessions, { title: "Write", projectId: "p", createdDay: "2026-12-01" }),
    ).toBe(75);
  });
});

describe("work left, as proposed", () => {
  const base = { effort: 3, declared: null, measured: 0, defaultTaskMinutes: 60 };

  it("is the first estimate minus the time measured", () => {
    expect(proposedRemaining({ ...base, measured: 75 })).toBe(105);
    expect(proposedRemaining({ ...base, effort: null, measured: 20 })).toBe(40);
  });

  it("is never more than already declared, nor under a quarter of an hour", () => {
    expect(proposedRemaining({ ...base, declared: 1 })).toBe(60);
    expect(proposedRemaining({ ...base, declared: 5, measured: 60 })).toBe(120);
    expect(proposedRemaining({ ...base, measured: 500 })).toBe(15);
  });
});
