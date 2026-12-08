import type { ApiObject } from "./api-types";
import type { Plan, PlanBlock } from "./planner";

/**
 * "What should I do today?", answered from the plan. No model is needed: the plan is already the
 * answer. When today has nothing planned (a day off, or nothing left), the brief shows the next
 * day that has something.
 */
export interface TodayBrief {
  day: string;
  isToday: boolean;
  blocks: PlanBlock[];
  minutes: number;
  /** Tasks in the whole plan that will miss their deadline. */
  late: number;
}

export function todayBrief(plan: Plan): TodayBrief | null {
  const day =
    plan.days.find((d) => d.day === plan.today && d.blocks.length > 0) ??
    plan.days.find((d) => d.blocks.length > 0);
  if (!day) return null;
  return {
    day: day.day,
    isToday: day.day === plan.today,
    blocks: day.blocks,
    minutes: day.minutes,
    late: plan.late.length,
  };
}

const end = (b: PlanBlock) => {
  const [h, m] = b.start.split(":").map(Number) as [number, number];
  const t = h * 60 + m + b.minutes;
  return `${String(Math.floor(t / 60) % 24).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
};

const REASON = {
  overdue: "en retard",
  due: "à rendre ce jour-là",
  deadline: "échéance proche",
  priority: "priorité",
} as const;

/**
 * The plan, as lines for the local model's context (in French, like its instructions): the
 * project order and the next few planned days. It goes to the Ollama on this PC only.
 */
export function planContextLines(
  plan: Plan,
  byId: ReadonlyMap<string, Pick<ApiObject, "title">>,
  days = 3,
): string[] {
  const title = (id: string | null) => (id ? (byId.get(id)?.title ?? "?") : "sans projet");
  const lines = ["", "Ordre de priorité des projets (choisi par l'utilisateur) :"];
  if (plan.projectOrder.length === 0) lines.push("- (aucun projet)");
  plan.projectOrder.forEach((id, k) =>
    lines.push(
      `${k + 1}. ${title(id)}${k === 0 ? " (projet principal)" : k === 1 ? " (secondaire)" : ""}`,
    ),
  );
  lines.push(
    "",
    "Planning calculé par Atlas OS (ordre des projets, échéances, charge raisonnable par jour) :",
  );
  const shown = plan.days.filter((d) => d.blocks.length > 0).slice(0, days);
  if (shown.length === 0) lines.push("- (rien de planifié)");
  for (const d of shown) {
    lines.push(`${d.day}${d.day === plan.today ? " (aujourd'hui)" : ""} :`);
    for (const b of d.blocks)
      lines.push(
        `- ${b.start}–${end(b)} ${b.title} [${title(b.projectId)}] (${b.late ? "en retard" : REASON[b.reason]}${b.due ? `, pour le ${b.due}` : ""})`,
      );
  }
  if (plan.late.length > 0)
    lines.push(`Attention : ${plan.late.length} tâche(s) ne tiendront pas leur échéance.`);
  if (plan.unscheduled.length > 0)
    lines.push(`${plan.unscheduled.length} tâche(s) ne rentrent pas dans les prochaines semaines.`);
  return lines;
}
