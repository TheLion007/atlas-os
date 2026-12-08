import { buildPhoneBundle, type PhoneBundle } from "@/domain/phone-bundle";
import { exportablePlan } from "@/domain/plan-export";
import type { Db } from "../db/types";
import { getGraph } from "../objects/read-models";
import type { PlanRequest } from "../planning";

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
  return buildPhoneBundle({
    plan,
    today: r.today,
    settings: r.settings,
    now: opts.now.toISOString(),
    colorOf: (id) => opts.colorOf(tokens.get(id) ?? null, id),
  });
}
