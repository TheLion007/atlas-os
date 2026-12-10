import type { ApiEdge, ApiObject } from "./api-types";
import { calendarItems, type CalItem } from "./calendar";
import { planFromGraph, type PlanBlock, type PlannerSettings } from "./planner";
import { privateIds } from "./privacy";

/**
 * What may leave the computer: the planned blocks and the calendar's deadlines and reminders,
 * minus everything the padlock protects. The ICS export and the external calendars both go
 * through this one function, so the rule cannot be forgotten in one of them.
 *
 * The plan is computed on the whole graph first, then filtered: the times of the other blocks
 * stay exactly what Atlas OS shows, and a locked project only leaves an unexplained gap.
 */
export interface ExportablePlan {
  blocks: PlanBlock[];
  items: CalItem[];
  projectTitles: Map<string, string>;
  /** Every day of the plan with its capacity (0 on a day off); `minutes` counts all planned work. */
  days: { day: string; capacity: number; minutes: number }[];
  /** Work that does not fit within the horizon, with what is left of it. */
  unscheduled: { taskId: string; title: string; projectId: string | null; minutesLeft: number }[];
  /** How many objects were held back by a padlock (shown to the owner, never exported). */
  withheld: number;
}

export function exportablePlan(
  nodes: readonly ApiObject[],
  edges: readonly ApiEdge[],
  today: string,
  settings: PlannerSettings,
  offsetMin: number,
): ExportablePlan {
  const hide = privateIds(nodes, edges);
  const plan = planFromGraph(nodes, edges, today, settings);
  const blocks = plan.days
    .flatMap((d) => d.blocks)
    .filter((b) => !hide.has(b.taskId) && (b.projectId === null || !hide.has(b.projectId)));
  const until = plan.days.at(-1)?.day ?? today;
  const items = calendarItems(nodes, edges, offsetMin).filter(
    (i) =>
      !hide.has(i.id) &&
      (i.projectId === null || !hide.has(i.projectId)) &&
      i.day >= today &&
      i.day <= until,
  );
  const projectTitles = new Map(
    nodes
      .filter((n) => (n.type === "project" || n.type === "sub_project") && !hide.has(n.id))
      .map((n) => [n.id, n.title]),
  );
  const days = plan.days.map((d) => ({ day: d.day, capacity: d.capacity, minutes: d.minutes }));
  const unscheduled = plan.unscheduled
    .filter(
      (u) => !hide.has(u.task.id) && (u.task.projectId === null || !hide.has(u.task.projectId)),
    )
    .map((u) => ({
      taskId: u.task.id,
      title: u.task.title,
      projectId: u.task.projectId,
      minutesLeft: u.minutesLeft,
    }));
  return { blocks, items, projectTitles, days, unscheduled, withheld: hide.size };
}
