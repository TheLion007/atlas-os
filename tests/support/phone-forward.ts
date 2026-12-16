import { expect } from "vitest";
import * as edgesRoute from "@/app/api/edges/route";
import * as objectRoute from "@/app/api/objects/[id]/route";
import * as objectsRoute from "@/app/api/objects/route";
import * as bundleRoute from "@/app/api/phone/bundle/route";
import * as helloRoute from "@/app/api/phone/hello/route";
import * as pairRoute from "@/app/api/phone/pair/route";
import * as codeFinishRoute from "@/app/api/phone/pair-code/finish/route";
import * as codeStartRoute from "@/app/api/phone/pair-code/start/route";
import * as statusRoute from "@/app/api/phone/route";
import * as doneRoute from "@/app/api/phone/done/route";
import * as sessionsRoute from "@/app/api/phone/sessions/route";
import * as unfinishedRoute from "@/app/api/phone/unfinished/route";
import { call } from "./pglite-db";

/** What the phone server calls: the real API routes, as the owner. */
const ROUTES: Record<string, unknown> = {
  "GET /api/phone": statusRoute.GET,
  "GET /api/phone/hello": helloRoute.GET,
  "POST /api/phone/pair": pairRoute.POST,
  "POST /api/phone/pair-code/start": codeStartRoute.POST,
  "POST /api/phone/pair-code/finish": codeFinishRoute.POST,
  "GET /api/phone/bundle": bundleRoute.GET,
  "POST /api/phone/sessions": sessionsRoute.POST,
  "POST /api/phone/unfinished": unfinishedRoute.POST,
  "POST /api/phone/done": doneRoute.POST,
};

export function phoneForward(owner: () => string, opts: { without?: string[] } = {}) {
  return async (
    method: string,
    path: string,
    init: { headers?: Record<string, string>; body?: string } = {},
  ) => {
    const key = `${method} ${path.split("?")[0]!}`;
    const handler = opts.without?.includes(key)
      ? undefined
      : (ROUTES[key] as ((req: Request) => Promise<Response>) | undefined);
    if (!handler) return { status: 404, headers: {}, text: "{}" };
    const res = await handler(
      new Request(`http://localhost${path}`, {
        method,
        headers: { ...(init.headers ?? {}), "x-test-user": owner() },
        body: init.body,
      }),
    );
    return { status: res.status, headers: Object.fromEntries(res.headers), text: await res.text() };
  };
}

/**
 * Made-up data: a project with a 2 hour task, and a locked project whose words ("SECRET") must
 * never reach a phone.
 */
export async function seed(user: string, opts: { crowd?: boolean } = {}) {
  const make = async (type: string, title: string, details: object = {}) => {
    const r = await call(objectsRoute.POST as never, "POST", "/api/objects", {
      user,
      body: { type, title, status: "active", details },
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.id as string;
  };
  const contains = async (from: string, to: string) => {
    const r = await call(edgesRoute.POST as never, "POST", "/api/edges", {
      user,
      body: { kind: "contains", from, to },
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
  };
  const project = await make("project", "Boutique", { planRank: 1 });
  const task = await make("task", "Fiches produits", { effort: 2, intensity: "heavy" });
  await contains(project, task);
  // A busy day: more work than one day holds, so that finishing a task makes the PC plan another.
  const crowd: string[] = [];
  if (opts.crowd)
    for (const title of [
      "Devis peintre",
      "Mise en ligne",
      "Photos produits",
      "Facture client",
      "Reunion equipe",
    ]) {
      const id = await make("task", title, { effort: 2 });
      await contains(project, id);
      crowd.push(id);
    }
  const secret = await make("project", "SECRET projet", { planRank: 2, locked: true });
  const secretTask = await make("task", "SECRET tache", {
    resumeNote: "SECRET note",
    resumeAfter: "2026-01-05",
    remainingEffort: 1,
  });
  await contains(secret, secretTask);

  const get = objectRoute.GET as never;
  return {
    project,
    task,
    crowd,
    secretTask,
    get,
    async status(id: string): Promise<string> {
      const r = await call(get, "GET", `/api/objects/${id}`, { user, id });
      return r.body.status;
    },
    async details(): Promise<Record<string, any>> {
      const r = await call(get, "GET", `/api/objects/${task}`, { user, id: task });
      return r.body.details;
    },
    async patch(body: object): Promise<void> {
      const r = await call(objectRoute.PATCH as never, "PATCH", `/api/objects/${task}`, {
        user,
        id: task,
        body,
      });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
    },
    async journal(): Promise<{ outcome: string; note: string; minutes: number }[]> {
      const r = await call(unfinishedRoute.GET as never, "GET", "/api/phone/unfinished", { user });
      return r.body.entries;
    },
    async sessions(): Promise<{ id: string; minutes: number }[]> {
      const r = await call(sessionsRoute.GET as never, "GET", "/api/phone/sessions", { user });
      return r.body.sessions;
    },
  };
}

export type Seed = Awaited<ReturnType<typeof seed>>;
