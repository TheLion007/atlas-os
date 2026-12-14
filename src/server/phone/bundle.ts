import { buildPhoneBundle, type BundleTask, type PhoneBundle } from "@/domain/phone-bundle";
import { exportablePlan } from "@/domain/plan-export";
import type { FocusSession } from "@/domain/timer";
import type { Db } from "../db/types";
import { getGraph } from "../objects/read-models";
import type { PlanRequest } from "../planning";
import { listPhoneSessions } from "./sessions";
import { windowSessions } from "./window-sessions";

/**
 * The phone bundle of the owner, read from the database. Built through `exportablePlan`, so the
 * padlock applies here exactly as for the ICS file and the external calendars.
 *
 * `colorOf` turns a project's stored colour token into a hex colour; the caller passes the design
 * layer's `projectColor`, which keeps the server free of any design import.
 */
export async function loadPhoneBundle(
  db: Db,
  owner: string,
  r: PlanRequest,
  opts: { now: Date; colorOf: (token: string | null, id: string) => string },
): Promise<PhoneBundle> {
  const graph = await getGraph(db, owner, { details: true });
  const plan = exportablePlan(graph.nodes, graph.edges, r.today, r.settings, r.offsetMin);
  const tokens = new Map(graph.nodes.map((n) => [n.id, n.color]));
  // What was timed on this PC and what phones already sent, each session once.
  const sessions = new Map<string, FocusSession>();
  for (const s of await listPhoneSessions(db, owner)) sessions.set(s.id, s);
  for (const s of await windowSessions()) sessions.set(s.id, s);
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const projects = new Map(plan.blocks.map((b) => [b.taskId, b.projectId]));
  const taskOf = (id: string): BundleTask | null => {
    const node = byId.get(id);
    if (!node) return null;
    const d = node.details ?? {};
    const minutes = (hours: unknown) =>
      typeof hours === "number" && hours > 0 ? Math.max(1, Math.round(hours * 60)) : null;
    const since = new Date(new Date(node.createdAt).getTime() + r.offsetMin * 60_000)
      .toISOString()
      .slice(0, 10);
    const projectId = projects.get(id) ?? null;
    return {
      intensity: d.intensity === "light" || d.intensity === "heavy" ? d.intensity : "medium",
      effort: minutes(d.effort) ?? r.settings.defaultTaskMinutes,
      left: minutes(d.remainingEffort),
      note: typeof d.resumeNote === "string" ? d.resumeNote : "",
      since,
      sessions: [...sessions.values()]
        .filter((s) => s.task === node.title && s.projectId === projectId && s.day >= since)
        .slice(-200)
        .map((s) => [s.id, s.minutes]),
    };
  };
  return buildPhoneBundle({
    taskOf,
    plan,
    today: r.today,
    settings: r.settings,
    now: opts.now.toISOString(),
    colorOf: (id) => opts.colorOf(tokens.get(id) ?? null, id),
  });
}
