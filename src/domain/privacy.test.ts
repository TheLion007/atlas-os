import { describe, expect, it } from "vitest";
import type { ApiEdge, ApiObject } from "./api-types";
import { isLocked, privateIds, shareableView } from "./privacy";

const obj = (id: string, type: ApiObject["type"], details: object = {}): ApiObject =>
  ({
    id,
    type,
    title: id,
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

// secret (locked) ⊃ s-sub ⊃ s-task ; open ⊃ o-task ; a loose event about secret ; a note about both
const nodes = [
  obj("secret", "project", { locked: true }),
  obj("s-sub", "sub_project"),
  obj("s-task", "task"),
  obj("open", "project"),
  obj("o-task", "task"),
  obj("loose-event", "event"),
  obj("loose-note", "note"),
  obj("chained", "note"),
];
const edges = [
  edge("contains", "secret", "s-sub"),
  edge("contains", "s-sub", "s-task"),
  edge("contains", "open", "o-task"),
  edge("about", "loose-event", "secret"),
  // a link from the open project's task to the locked one's task
  edge("depends_on", "o-task", "s-task"),
  // a link between the two projects themselves
  edge("references", "open", "secret"),
  edge("references", "loose-note", "s-sub"),
  edge("references", "chained", "loose-note"),
];

describe("padlock", () => {
  it("only projects and sub-projects can be locked", () => {
    expect(isLocked(obj("p", "project", { locked: true }))).toBe(true);
    expect(isLocked(obj("s", "sub_project", { locked: true }))).toBe(true);
    expect(isLocked(obj("t", "task", { locked: true }))).toBe(false);
    expect(isLocked(obj("p", "project"))).toBe(false);
  });

  it("hides a locked project, its sub-projects, their content and what hangs off them", () => {
    const hide = privateIds(nodes, edges);
    expect([...hide].sort()).toEqual(
      ["chained", "loose-event", "loose-note", "s-sub", "s-task", "secret"].sort(),
    );
  });

  it("keeps another project and its own content, but drops the links to the locked one", () => {
    const view = shareableView(nodes, edges);
    expect(view.nodes.map((n) => n.id).sort()).toEqual(["o-task", "open"]);
    expect(view.edges.map((e) => e.id)).toEqual(["contains-open-o-task"]);
    expect(view.hidden).toBe(6);
  });

  it("locks a sub-project on its own, inside an open project", () => {
    const ns = [obj("p", "project"), obj("sub", "sub_project", { locked: true }), obj("t", "task")];
    const es = [edge("contains", "p", "sub"), edge("contains", "sub", "t")];
    expect([...privateIds(ns, es)].sort()).toEqual(["sub", "t"]);
  });

  it("hides nothing when nothing is locked", () => {
    expect(
      privateIds(
        nodes.map((n) => ({ ...n, details: {} })),
        edges,
      ).size,
    ).toBe(0);
  });
});
