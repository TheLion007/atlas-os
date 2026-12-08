import type { ApiEdge, ApiObject } from "./api-types";
import { descendantsOf } from "./project-view";

/**
 * The padlock. A project or sub-project whose `details.locked` is true is private, and so is:
 *
 *   1. everything inside it (its sub-projects, tasks, events… through `contains`, at any depth);
 *   2. anything linked to a private object (an event `about` it, a note that `references` it, a
 *      task that `depends_on` one of its tasks…), unless that thing belongs to a project that is
 *      not locked: another project's own content stays visible, only the link to the locked one
 *      disappears;
 *   3. every edge that touches a private object.
 *
 * `shareableView` is the only door through which planning data leaves the computer (ICS export,
 * external calendars, and later the phone). It is applied on the server, from the database, so a
 * client can never ask for a locked project to be included.
 */

const PROJECTISH = new Set<ApiObject["type"]>(["project", "sub_project"]);

export const isLocked = (n: ApiObject): boolean =>
  PROJECTISH.has(n.type) && n.details?.locked === true;

/** The ids that must never leave the computer. */
export function privateIds(nodes: readonly ApiObject[], edges: readonly ApiEdge[]): Set<string> {
  const out = new Set<string>();
  for (const n of nodes) {
    if (!isLocked(n)) continue;
    out.add(n.id);
    for (const id of descendantsOf(n.id, edges)) out.add(id);
  }
  if (out.size === 0) return out;

  // What sits inside a project that is not private keeps its place there.
  const housed = new Set<string>();
  for (const n of nodes) {
    if (!PROJECTISH.has(n.type) || out.has(n.id)) continue;
    housed.add(n.id);
    for (const id of descendantsOf(n.id, edges)) if (!out.has(id)) housed.add(id);
  }

  // Rule 2, followed until nothing changes: a loose object linked to a private one is private.
  let grew = true;
  while (grew) {
    grew = false;
    for (const e of edges) {
      for (const [a, b] of [
        [e.from, e.to],
        [e.to, e.from],
      ] as const) {
        if (out.has(a) && !out.has(b) && !housed.has(b)) {
          out.add(b);
          grew = true;
        }
      }
    }
  }
  return out;
}

/** The graph with every private object and every edge touching one removed. */
export function shareableView(
  nodes: readonly ApiObject[],
  edges: readonly ApiEdge[],
): { nodes: ApiObject[]; edges: ApiEdge[]; hidden: number } {
  const hide = privateIds(nodes, edges);
  return {
    nodes: nodes.filter((n) => !hide.has(n.id)),
    edges: edges.filter((e) => !hide.has(e.from) && !hide.has(e.to)),
    hidden: hide.size,
  };
}
