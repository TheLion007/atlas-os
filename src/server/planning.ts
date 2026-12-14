import { buildIcs, type IcsLabels } from "@/domain/ics";
import { exportablePlan, type ExportablePlan } from "@/domain/plan-export";
import { sanitizeSettings, type PlannerSettings } from "@/domain/planner";
import { en, fr } from "@/i18n/messages";
import type { Db } from "./db/types";
import { getGraph } from "./objects/read-models";

/**
 * The server side of planning: the one place that reads the database and decides what may be
 * written out. The padlock filter (domain/privacy.ts via plan-export.ts) is always applied here,
 * from the stored data, whatever the caller asks for.
 */

export interface PlanRequest {
  today: string;
  /** The caller's offset from UTC in minutes (e.g. 60 in Paris in winter). */
  offsetMin: number;
  settings: PlannerSettings;
  lang: "fr" | "en";
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Reads a plan request from query parameters (all optional, all clamped). */
export function planRequestFrom(params: URLSearchParams, now = new Date()): PlanRequest {
  const offset = Number(params.get("offset"));
  const offsetMin = Number.isFinite(offset) ? Math.max(-840, Math.min(840, Math.round(offset))) : 0;
  const local = new Date(now.getTime() + offsetMin * 60_000).toISOString().slice(0, 10);
  const today = params.get("today") ?? "";
  return {
    today: DAY.test(today) ? today : local,
    offsetMin,
    settings: sanitizeSettings({
      dailyMinutes: params.get("dailyMinutes") ?? undefined,
      workDays: params.get("workDays") ?? undefined,
      horizonDays: params.get("horizonDays") ?? undefined,
      dayStart: params.get("dayStart") ?? undefined,
      heavyPerDay: params.get("heavyPerDay") ?? undefined,
    }),
    lang: params.get("lang") === "en" ? "en" : "fr",
  };
}

export async function loadExportablePlan(
  db: Db,
  owner: string,
  r: PlanRequest,
): Promise<ExportablePlan> {
  const graph = await getGraph(db, owner, { details: true });
  return exportablePlan(graph.nodes, graph.edges, r.today, r.settings, r.offsetMin);
}

export function icsLabels(lang: "fr" | "en"): IcsLabels {
  const m = lang === "en" ? en : fr;
  return {
    calendarName: m["plan.ics.calendar"],
    deadline: m["plan.ics.deadline"],
    project: m["plan.ics.project"],
    due: m["plan.ics.due"],
    part: m["plan.ics.part"],
    resume: m["plan.resume"],
  };
}

export async function planIcs(db: Db, owner: string, r: PlanRequest, now = new Date()) {
  const plan = await loadExportablePlan(db, owner, r);
  return buildIcs({ ...plan, now: now.toISOString(), labels: icsLabels(r.lang) });
}
