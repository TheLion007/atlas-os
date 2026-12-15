import { describe, expect, it } from "vitest";
import type { ApiEdge, ApiObject } from "./api-types";
import {
  BUNDLE_FORMAT,
  buildPhoneBundle,
  canonicalJson,
  contentOf,
  validateBundle,
} from "./phone-bundle";
import { exportablePlan } from "./plan-export";
import { DEFAULT_PLANNER } from "./planner";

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
const edge = (kind: ApiEdge["kind"], from: string, to: string): ApiEdge => ({
  id: `${kind}-${from}-${to}`,
  kind,
  from,
  to,
  label: null,
  dependencyType: null,
  lagDays: null,
  createdAt: "",
});

const nodes = [
  obj("home", "project", "Maison", { planRank: 2 }),
  obj("paint", "task", "Peindre", { due: "2026-12-09" }),
  obj("vault", "project", "Coffre", { planRank: 1, locked: true }),
  obj("hidden", "task", "Tâche cachée", { due: "2026-12-08" }),
  obj("idle", "project", "Projet sans tâche"),
];
const edges = [edge("contains", "home", "paint"), edge("contains", "vault", "hidden")];

const build = () =>
  buildPhoneBundle({
    plan: exportablePlan(nodes, edges, "2026-12-07", DEFAULT_PLANNER, 60),
    today: "2026-12-07",
    settings: DEFAULT_PLANNER,
    now: "2026-12-07T08:00:00.000Z",
    taskOf: () => null,
    doneToday: [],
    colorOf: () => "#5b6cf0",
  });

describe("phone bundle", () => {
  it("carries the plan, the deadlines and only the projects it needs", () => {
    const b = build();
    expect(b.format).toBe(BUNDLE_FORMAT);
    expect(b.from).toBe("2026-12-07");
    expect(b.to).toBe("2027-01-03");
    expect(b.days).toHaveLength(28);
    expect(b.days[0]?.blocks.map((x) => [x.title, x.start])).toEqual([["Peindre", "10:00"]]);
    expect(b.projects).toEqual([{ id: "home", title: "Maison", color: "#5b6cf0" }]);
    expect(b.items.map((i) => i.title)).toEqual(["Peindre"]);
    expect(validateBundle(b)).toEqual({ ok: true, bundle: b });
  });

  it("never contains a locked project, its tasks, or their minutes", () => {
    const b = build();
    const text = JSON.stringify(b);
    for (const w of ["vault", "Coffre", "hidden", "Tâche cachée"]) expect(text).not.toContain(w);
    // Only the visible hour counts on Monday, though the locked hour is planned on the PC.
    expect(b.days[0]?.minutes).toBe(60);
  });

  it("has a canonical form that ignores key order and the time it was made", () => {
    expect(canonicalJson({ b: 1, a: [{ d: 2, c: null }] })).toBe('{"a":[{"c":null,"d":2}],"b":1}');
    const one = build();
    const two = { ...build(), generatedAt: "2026-12-07T09:30:00.000Z" };
    expect(contentOf(one)).toBe(contentOf(two));
    expect(contentOf(one)).not.toContain("generatedAt");
  });

  it("refuses anything that is not a version-1 bundle, saying why", () => {
    expect(validateBundle(null)).toMatchObject({ ok: false });
    expect(validateBundle({ ...build(), format: "atlas-phone-bundle/2" })).toMatchObject({
      ok: false,
      reason: expect.stringContaining("format"),
    });
    const b = build();
    const broken = {
      ...b,
      days: [{ ...b.days[0], blocks: [{ ...b.days[0]!.blocks[0], start: "9h" }] }],
    };
    expect(validateBundle(broken)).toEqual({ ok: false, reason: "block" });
    expect(validateBundle({ ...b, projects: [{ id: "x", title: "x", color: "red" }] })).toEqual({
      ok: false,
      reason: "project",
    });
  });
});

describe("phone bundle, what does not fit", () => {
  const big = [
    obj("home", "project", "Maison"),
    obj("huge", "task", "Grosse tache", { effort: 60 }),
    obj("vault", "project", "Coffre", { locked: true }),
    obj("secret", "task", "Tache secrete", { effort: 60 }),
  ];
  const links = [edge("contains", "home", "huge"), edge("contains", "vault", "secret")];
  const of = (ns: ApiObject[], es: ApiEdge[]) =>
    buildPhoneBundle({
      plan: exportablePlan(ns, es, "2026-12-07", { ...DEFAULT_PLANNER, horizonDays: 1 }, 60),
      today: "2026-12-07",
      settings: DEFAULT_PLANNER,
      now: "2026-12-07T08:00:00.000Z",
      taskOf: () => null,
      doneToday: [],
      colorOf: () => "#5b6cf0",
    });

  it("lists it with the work left, never from a locked project", () => {
    const b = of(big, links);
    expect(b.unscheduled?.map((u) => [u.taskId, u.projectId])).toEqual([["huge", "home"]]);
    expect(b.unscheduled![0]!.minutesLeft).toBeGreaterThan(0);
    expect(b.projects.map((p) => p.id)).toEqual(["home"]);
    expect(JSON.stringify(b)).not.toMatch(/secret|Coffre|vault/);
  });

  it("leaves the field out when everything fits", () => {
    expect(build()).not.toHaveProperty("unscheduled");
  });
});
