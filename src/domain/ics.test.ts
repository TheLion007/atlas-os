import { describe, expect, it } from "vitest";
import type { ApiEdge, ApiObject } from "./api-types";
import { buildIcs, escapeText, foldLine, type IcsLabels } from "./ics";
import { exportablePlan } from "./plan-export";
import { DEFAULT_PLANNER } from "./planner";

const L: IcsLabels = {
  calendarName: "Atlas OS",
  deadline: "Échéance",
  project: "Projet",
  due: "Pour le",
  part: "Partie",
  resume: "Reprise",
};

const obj = (id: string, type: ApiObject["type"], title: string, details: object = {}) =>
  ({
    id,
    type,
    title,
    status: "active",
    tags: [],
    confidence: null,
    color: null,
    createdAt: "",
    updatedAt: "",
    details,
  }) as ApiObject;
const contains = (from: string, to: string): ApiEdge => ({
  id: `${from}-${to}`,
  kind: "contains",
  from,
  to,
  label: null,
  dependencyType: null,
  lagDays: null,
  createdAt: "",
});

describe("ics", () => {
  it("escapes text and folds long lines at 75 octets without splitting a character", () => {
    expect(escapeText("a,b;c\\d\ne")).toBe("a\\,b\\;c\\\\d\\ne");
    const long = `SUMMARY:${"é".repeat(60)}`;
    const folded = foldLine(long);
    const enc = new TextEncoder();
    for (const part of folded.split("\r\n"))
      expect(enc.encode(part).length).toBeLessThanOrEqual(75);
    expect(folded.split("\r\n ").join("")).toBe(long);
  });

  it("writes planned blocks, deadlines and reminders as a valid calendar", () => {
    const ics = buildIcs({
      blocks: [
        {
          taskId: "t1",
          title: "Écrire, relire",
          projectId: "p",
          day: "2026-12-07",
          start: "23:30",
          minutes: 60,
          part: 2,
          due: "2026-12-09",
          reason: "priority",
          late: false,
          intensity: "medium",
          beyondLimit: false,
          resume: true,
          note: "Reprendre au plan, page 2",
        },
      ],
      items: [
        {
          id: "m",
          type: "milestone",
          title: "Lancement",
          kind: "due",
          day: "2026-12-09",
          time: null,
          projectId: "p",
          done: false,
        },
        {
          id: "e",
          type: "event",
          title: "Rendez-vous",
          kind: "reminder",
          day: "2026-12-08",
          time: "14:00",
          projectId: null,
          done: false,
        },
        {
          id: "old",
          type: "task",
          title: "Fait",
          kind: "due",
          day: "2026-12-08",
          time: null,
          projectId: null,
          done: true,
        },
      ],
      projectTitles: new Map([["p", "Maison"]]),
      now: "2026-12-07T08:00:00.000Z",
      labels: L,
    });
    expect(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("DTSTAMP:20261207T080000Z");
    // A block that crosses midnight ends the next day.
    expect(ics).toContain("DTSTART:20261207T233000\r\nDTEND:20261208T003000");
    expect(ics).toContain("SUMMARY:Écrire\\, relire");
    // Lines are folded at 75 octets: unfold before reading the description.
    expect(ics.replaceAll("\r\n ", "")).toContain(
      "DESCRIPTION:Projet : Maison\\nPour le : 2026-12-09\\nPartie 2\\nReprise : Reprendre au plan\\, page 2",
    );
    expect(ics).toContain("UID:plan-t1-2026-12-07-2@atlas-os.local");
    expect(ics).toContain("DTSTART;VALUE=DATE:20261209\r\nDTEND;VALUE=DATE:20261210");
    expect(ics).toContain("SUMMARY:Échéance : Lancement");
    expect(ics).toContain("DTSTART:20261208T140000\r\nDTEND:20261208T143000");
    expect(ics).not.toContain("Fait");
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(3);
    expect(ics.match(/END:VEVENT/g)).toHaveLength(3);
  });
});

describe("exportable plan", () => {
  it("never lets a locked project, its content or its links out", () => {
    const nodes = [
      obj("open", "project", "Visible", { planRank: 2 }),
      obj("o1", "task", "Tâche visible"),
      obj("secret", "project", "Projet secret", {
        planRank: 1,
        locked: true,
        targetDate: "2026-12-10",
      }),
      obj("s-sub", "sub_project", "Sous-projet secret"),
      obj("s1", "task", "Tâche secrète", { due: "2026-12-08" }),
      obj("ev", "event", "RDV secret", { startsAt: "2026-12-08T10:00:00.000Z" }),
    ];
    const edges = [
      contains("open", "o1"),
      contains("secret", "s-sub"),
      contains("s-sub", "s1"),
      { ...contains("ev", "secret"), kind: "about" as const },
    ];
    const out = exportablePlan(nodes, edges, "2026-12-07", DEFAULT_PLANNER, 0);
    const text =
      JSON.stringify(out.blocks) + JSON.stringify(out.items) + [...out.projectTitles.values()];
    for (const secret of ["secret", "Secret", "s1", "s-sub", "ev", "RDV"])
      expect(text).not.toContain(secret);
    expect(out.blocks.map((b) => b.taskId)).toEqual(["o1"]);
    // The plan is computed with the locked work in it: the visible task comes after it.
    expect(out.blocks[0]?.start).toBe("10:00");
    expect(out.withheld).toBe(4);
    const ics = buildIcs({ ...out, now: "2026-12-07T08:00:00.000Z", labels: L });
    expect(ics).not.toMatch(/secr/i);
  });
});
