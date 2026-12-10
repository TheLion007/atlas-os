import { norm } from "./triage";

/**
 * "Make me a schedule for this month" is not something to file: the planner already derives the
 * schedule (domain/planner.ts, shown in Calendar › Planning). These requests are recognised before
 * anything reads the text, with or without a model, so they can never become a project or a plan.
 *
 * Deliberately narrow: a task or a project that merely mentions a schedule (« Préparer le planning
 * de mariage », « Planifier les vacances ») is left alone.
 */

// Everything below matches text that went through `norm`: lower case, no accents.
const MONTH =
  "(?:janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre|january|february|march|april|may|june|july|august|september|october|november|december)";
const UNIT = "(?:mois|semaine|journee|jours?|week-?end|annee|trimestre|month|week|day|year)";
const WHEN =
  "(?:(?:ce|cet|cette|ces|le|la|les|mon|ma|mes|the|this|my)\\s+)?(?:(?:next|coming)\\s+)?" +
  `(?:(?:\\d+\\s+)?(?:prochaine?s?\\s+)?${UNIT}(?:[- ]ci)?(?:\\s+(?:prochaine?s?|qui (?:vient|arrive)))?(?:\\s+(?:de |d')?${MONTH})?|${MONTH}|aujourd'?hui|demain|today|tomorrow)`;
const FOR = "(?:(?:pour|de|du|des|d'|sur|for|of)\\s*)?";
const PERIOD = `${FOR}${WHEN}`;

const LEAD =
  "(?:(?:salut|bonjour|coucou|hello|hi|hey|ok|alors)[\\s,]+)?" +
  "(?:(?:stp|svp|s'il te plait|please)[\\s,]+)?" +
  "(?:(?:est[- ]ce que )?(?:tu )?(?:peux|pourrais)(?:[- ]tu)?\\s+(?:me\\s+|m')?|(?:can|could|would) you\\s+(?:please\\s+)?)?";

/** Someone asking the assistant: an imperative, or « je veux », « j'ai besoin de »… */
const ASK =
  "(?:(?:fais|fait|cree|genere|prepare|organise|propose|donne|etablis|construis|elabore|monte|make|create|build|generate|give|prepare)(?:[- ](?:moi|nous)| me| us)?" +
  "|(?:(?:me|m')\\s*)?(?:faire|creer|generer|preparer|organiser|proposer|donner)(?=\\s+(?:un|mon)\\s)" +
  "|(?:je (?:veux|voudrais|souhaite)|j'aimerais|il me faut|j'ai besoin d[e']|i (?:want|need|would like))(?: avoir)?)";

const SCHEDULE = "(?:planning|emploi du temps|plan(?= (?:pour|de|du|for)\\s)|schedule|timetable)";

const PATTERNS = [
  // « Fais-moi un planning (pour…) » : a request, whatever it is for.
  `${ASK}\\s*(?:(?:un|mon|a|my)\\s+(?:petit\\s+)?(?:planning|emploi du temps|schedule|timetable)\\b.*)`,
  // « Fais le planning de la semaine », « un plan pour ce mois » : only when it is about a period.
  `(?:${ASK}\\s+|(?:faire|creer|preparer|organiser)\\s+)?(?:(?:un|le|mon|a|my|the)\\s+)?${SCHEDULE}(?:\\s+${PERIOD})?(?:\\s+(?:pour|avec|for|with) (?:moi|me|mes (?:projets|taches)|my (?:projects|tasks)))?`,
  // « Planifie mon mois », « organise-moi ma semaine », « plan my week ».
  `(?:planifie|planifier|organise|organiser|plan|organize|schedule)(?:[- ](?:moi|nous)| me)?\\s+${WHEN}`,
].map((p) => new RegExp(`^${LEAD}${p}(?:[\\s,]+(?:stp|svp|s'il te plait|merci|please|thanks))?$`));

const PERIOD_NAME = new RegExp(
  `^(?:(?:planning|emploi du temps|schedule)\\s+${PERIOD}|(?=.*\\b(?:${UNIT}|aujourd'?hui|today)\\b)${PERIOD})$`,
);

/** « Ce mois ci », « Planning de la semaine » : a stretch of time, not the name of a project. */
export function isPeriodName(name: string): boolean {
  return PERIOD_NAME.test(norm(name).replace(/’/g, "'").replace(/\s+/g, " ").trim());
}

function isPlanningClause(clause: string): boolean {
  const text = norm(clause)
    .replace(/’/g, "'")
    .replace(/^[\s\-*•–—>]+/, "")
    .replace(/[\s.!?…:;,]+$/, "")
    .replace(/\s+/g, " ");
  return text !== "" && PATTERNS.some((p) => p.test(text));
}

/** Where a second, different request starts on the same line (« … et ajoute… »). */
const NEXT_REQUEST =
  /(?<=[.!?;])\s+|(?:\s*,\s*|\s+)(?:et|puis|and|then)\s+(?=(?:ajoute|crée|cree|note|rappelle|add|create)\b)/i;

/**
 * Takes the planning requests out of what was written. `found` says there was one; `rest` is what
 * is left to sort (empty when the text only asked for a schedule).
 */
export function splitPlanningRequest(text: string): { found: boolean; rest: string } {
  let found = false;
  const rest: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const clauses = line.split(NEXT_REQUEST);
    const kept = clauses.filter((c) => !isPlanningClause(c));
    if (kept.length === clauses.length) rest.push(line);
    else {
      found = true;
      if (kept.length) rest.push(kept.join(" "));
    }
  }
  return { found, rest: rest.join("\n").trim() };
}
