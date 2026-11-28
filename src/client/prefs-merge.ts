/**
 * Merging the interface preferences of a backup into this window's, for an import in "merge" mode
 * (a "replace" import swaps them wholesale at the next start, see electron/prefs-sync.cjs).
 *
 * What is earned is never lost, whichever side it comes from:
 *  - atlas-prefs: the points (and so the mascot's level) and the season counts keep the higher
 *    value; the clothes worn come from the backup when nothing is worn here;
 *  - atlas-timer: the focus sessions of both sides are joined (each once, by id, in time order),
 *    the breaks per day keep the higher count.
 * The settings (theme, sounds, mascot…) stay those of this device; a key this device does not have
 * at all is taken from the backup.
 */
import { PREFS_KEY } from "@/lib/feedback/prefs";
import { TIMER_KEY } from "@/lib/timer-store";

type Prefs = Record<string, string>;
type Persisted = { state?: Record<string, unknown>; version?: number };

const KEEP_SESSIONS = 600;

const parse = (raw: string | undefined): Persisted | null => {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as unknown;
    return v && typeof v === "object" ? (v as Persisted) : null;
  } catch {
    return null;
  }
};

const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const rec = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};

/** Per key, the higher count of the two. */
function maxCounts(a: unknown, b: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(rec(a))) out[k] = num(v);
  for (const [k, v] of Object.entries(rec(b))) out[k] = Math.max(out[k] ?? 0, num(v));
  return out;
}

function mergeFeedbackPrefs(local: Persisted, incoming: Persisted): Persisted {
  const l = rec(local.state);
  const i = rec(incoming.state);
  const outfit = Object.keys(rec(l.outfit)).length ? l.outfit : (i.outfit ?? {});
  return {
    ...local,
    state: {
      ...l,
      points: Math.max(num(l.points), num(i.points)),
      seasonTasks: maxCounts(l.seasonTasks, i.seasonTasks),
      outfit,
    },
  };
}

interface Session {
  id: string;
  day?: string;
  from?: string;
}

function mergeTimer(local: Persisted, incoming: Persisted): Persisted {
  const l = rec(local.state);
  const i = rec(incoming.state);
  const byId = new Map<string, Session>();
  for (const s of [
    ...(Array.isArray(i.sessions) ? i.sessions : []),
    ...(Array.isArray(l.sessions) ? l.sessions : []),
  ] as Session[]) {
    if (s && typeof s === "object" && s.id != null) byId.set(String(s.id), s);
  }
  const sessions = [...byId.values()]
    .sort((a, b) => Number(a.id) - Number(b.id) || String(a.id).localeCompare(String(b.id)))
    .slice(-KEEP_SESSIONS);
  return {
    ...local,
    state: { ...l, sessions, breaks: maxCounts(l.breaks, i.breaks) },
  };
}

/** The preferences this window should hold after merging `incoming` (a backup's) into `local`. */
export function mergePrefs(local: Prefs, incoming: Prefs): Prefs {
  const out: Prefs = { ...local };
  for (const [k, v] of Object.entries(incoming)) {
    if (k.startsWith("atlas.sync")) continue;
    if (!(k in local)) {
      out[k] = v;
      continue;
    }
    const a = parse(local[k]);
    const b = parse(v);
    if (!a || !b) continue;
    if (k === PREFS_KEY) out[k] = JSON.stringify(mergeFeedbackPrefs(a, b));
    else if (k === TIMER_KEY) out[k] = JSON.stringify(mergeTimer(a, b));
  }
  return out;
}
