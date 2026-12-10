import { describe, expect, it } from "vitest";
import { buildProposal, buildWorkspace } from "./assistant-plan";
import { isPeriodName, splitPlanningRequest } from "./planning-request";

describe("planning requests", () => {
  it.each([
    "fais un planning pour ce mois ci",
    "Fais-moi un planning pour ce mois-ci.",
    "Peux-tu me faire un emploi du temps pour la semaine prochaine ?",
    "j'ai besoin d’un planning",
    "Je voudrais un planning pour mes révisions",
    "planning du mois de décembre",
    "un plan pour ce mois",
    "Organise ma semaine stp",
    "planifie-moi mon mois",
    "fais le planning de la semaine",
    "salut, génère un planning avec mes tâches",
    "make me a schedule for this month",
    "plan my week",
  ])("recognises « %s »", (text) => {
    expect(splitPlanningRequest(text)).toEqual({ found: true, rest: "" });
  });

  it.each([
    "Préparer le planning de mariage",
    "faire le planning des cours",
    "Planifier les vacances en Italie",
    "Ajoute la tâche faire un planning",
    "Créer un projet Planning de mariage",
    "Fais le plan de la maison",
    "Organiser la réunion de lundi",
    "Envoyer le planning à Marc",
    "plan marketing",
  ])("leaves « %s » alone", (text) => {
    expect(splitPlanningRequest(text)).toEqual({ found: false, rest: text });
  });

  it("keeps everything else that was written", () => {
    expect(splitPlanningRequest("fais un planning pour ce mois ci\nacheter du lait")).toEqual({
      found: true,
      rest: "acheter du lait",
    });
    expect(splitPlanningRequest("fais un planning pour ce mois et ajoute acheter du lait")).toEqual(
      { found: true, rest: "ajoute acheter du lait" },
    );
  });
});

describe("a stretch of time is never a project", () => {
  it("tells periods from names", () => {
    for (const n of ["Ce mois ci", "Cette semaine", "Planning du mois", "Aujourd’hui"])
      expect(isPeriodName(n), n).toBe(true);
    for (const n of ["Mars", "Planning de mariage", "Voyage de l'année 2027", "Planning"])
      expect(isPeriodName(n), n).toBe(false);
  });

  it("drops what the model would make of it, and keeps the tasks", () => {
    const proposal = buildProposal(
      [
        { type: "create_plan", name: "Ce mois ci" },
        { type: "create_project", name: "Planning du mois", plan: "Ce mois ci" },
        { type: "add_task", title: "Acheter du lait", project: "Ce mois ci" },
      ],
      buildWorkspace([], []),
    );
    expect(proposal.nodes.map((n) => n.title)).toEqual(["À classer", "Acheter du lait"]);
  });
});
