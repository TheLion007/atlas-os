import { describe, expect, it } from "vitest";
import { mergeUnfinished, type CurrentTask, type PhoneEntry } from "./phone-unfinished";

const task: CurrentTask = {
  open: true,
  note: "draft done",
  minutes: 120,
  resumeAfter: "2026-12-10",
  updatedAt: 1_000,
};
const base = { note: "draft done", minutes: 120 };
const entry: PhoneEntry = {
  note: "figures checked",
  minutes: 90,
  madeAt: 2_000,
  day: "2026-12-14",
  time: "18:30",
  lang: "fr",
};

describe("a phone's “Not finished” met with the task on the PC", () => {
  it("applies as sent when the PC has not moved", () => {
    expect(mergeUnfinished(task, base, entry, null)).toEqual({
      outcome: "applied",
      note: "figures checked",
      minutes: 90,
      resumeAfter: "2026-12-14",
    });
  });

  it("does not take its own earlier entry for a change made on the PC", () => {
    const after = { ...task, note: "first", minutes: 60 };
    expect(mergeUnfinished(after, base, entry, { note: "first", minutes: 60 }).outcome).toBe(
      "applied",
    );
  });

  it("keeps both notes and times, the later one first", () => {
    const pc = { ...task, note: "on the PC", minutes: 30, resumeAfter: "2026-12-12" };
    const phoneLater = mergeUnfinished(pc, base, entry, null);
    expect(phoneLater).toMatchObject({ outcome: "merged", minutes: 90, resumeAfter: "2026-12-14" });
    expect(phoneLater.note).toBe("figures checked\n\n— PC, reste 30 min\non the PC");
    const pcLater = mergeUnfinished({ ...pc, updatedAt: 3_000 }, base, entry, null);
    expect(pcLater).toMatchObject({ outcome: "merged", minutes: 30, resumeAfter: "2026-12-12" });
    expect(pcLater.note).toBe(
      "on the PC\n\n— Téléphone, 14/12 18:30, reste 1 h 30\nfigures checked",
    );
  });

  it("never reopens a closed task, but files the note and the time on it", () => {
    const merged = mergeUnfinished({ ...task, open: false }, base, { ...entry, lang: "en" }, null);
    expect(merged).toMatchObject({ outcome: "closed", minutes: 90, resumeAfter: "2026-12-10" });
    expect(merged.note).toBe(
      "draft done\n\n— Phone, 2026-12-14 18:30, 1 h 30 left\nfigures checked",
    );
  });
});
