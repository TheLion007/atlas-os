import {
  buildPhoneBundle,
  type BundleDone,
  type BundleTask,
  type PhoneBundle,
} from "@/domain/phone-bundle";
import { exportablePlan } from "@/domain/plan-export";
import { privateIds } from "@/domain/privacy";
import type { FocusSession } from "@/domain/timer";
import { asOwner, type Db } from "../db/types";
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
  const doneToday = await loadDoneToday(db, owner, graph, sessions, r);
  return buildPhoneBundle({
    taskOf,
    doneToday,
    plan,
    today: r.today,
    settings: r.settings,
    now: opts.now.toISOString(),
    colorOf: (id) => opts.colorOf(tokens.get(id) ?? null, id),
  });
}

/**
 * Tasks closed on the PC's day `r.today`, as the work journal recorded it, without anything a
 * padlock protects (the task, or the project it counts for).
 */
async function loadDoneToday(
  db: Db,
  owner: string,
  graph: Awaited<ReturnType<typeof getGraph>>,
  sessions: ReadonlyMap<string, FocusSession>,
  r: PlanRequest,
): Promise<BundleDone[]> {
  const since = new Date(Date.now() - 3 * 86_400_000).toISOString();
  const rows = await asOwner(db, owner, (tx) =>
    tx.query<{ object_id: string; at: string | Date }>(
      `select object_id::text, at from public.progress_log
       where kind = 'task_done' and object_id is not null and at >= $1 order by at, id`,
      [since],
    ),
  );
  const closedAt = new Map<string, Date>();
  for (const row of rows) {
    const at = new Date(row.at);
    const local = new Date(at.getTime() + r.offsetMin * 60_000).toISOString().slice(0, 10);
    if (local === r.today) closedAt.set(row.object_id, at);
    else closedAt.delete(row.object_id);
  }
  const hide = privateIds(graph.nodes, graph.edges);
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const parent = new Map<string, string>();
  for (const e of graph.edges) if (e.kind === "contains") parent.set(e.to, e.from);
  const projectOf = (id: string): string | null => {
    for (let up = parent.get(id), n = 0; up && n < 12; up = parent.get(up), n++)
      if (byId.get(up)?.type === "project") return up;
    return null;
  };
  const out: BundleDone[] = [];
  for (const [id, at] of closedAt) {
    const node = byId.get(id);
    if (!node || node.type !== "task" || node.status !== "done" || hide.has(id)) continue;
    const projectId = projectOf(id);
    if (projectId && hide.has(projectId)) continue;
    const d = node.details ?? {};
    const effort = typeof d.effort === "number" && d.effort > 0 ? d.effort : null;
    out.push({
      taskId: id,
      title: node.title,
      projectId,
      intensity: d.intensity === "light" || d.intensity === "heavy" ? d.intensity : "medium",
      minutes:
        effort === null ? r.settings.defaultTaskMinutes : Math.max(1, Math.round(effort * 60)),
      worked: [...sessions.values()]
        .filter((s) => s.task === node.title && s.projectId === projectId && s.day === r.today)
        .reduce((n, s) => n + s.minutes, 0),
      at: at.toISOString(),
    });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at) || a.taskId.localeCompare(b.taskId));
}
