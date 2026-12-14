import type { PlannerSettings } from "@/domain/planner";
import { DataSourceError } from "./data-source";

/**
 * The browser side of the planning exports. The server computes and filters (locked projects
 * never leave); the page only says which day it is, its time zone and the owner's settings.
 */

export interface PlanContext {
  today: string;
  settings: PlannerSettings;
  lang: "fr" | "en";
}

export function planQuery(c: PlanContext, now = new Date()): URLSearchParams {
  return new URLSearchParams({
    today: c.today,
    offset: String(-now.getTimezoneOffset()),
    dailyMinutes: String(c.settings.dailyMinutes),
    workDays: c.settings.workDays.join(","),
    horizonDays: String(c.settings.horizonDays),
    dayStart: c.settings.dayStart,
    heavyPerDay: String(c.settings.heavyPerDay),
    lang: c.lang,
  });
}

async function failure(res: Response): Promise<DataSourceError> {
  const body = (await res.json().catch(() => null)) as {
    error?: { code?: string; message?: string };
  } | null;
  return new DataSourceError(
    res.status,
    body?.error?.code ?? "error",
    body?.error?.message ?? `The server answered ${res.status}.`,
  );
}

/** Downloads the plan as an .ics file. */
export async function downloadIcs(c: PlanContext): Promise<void> {
  const res = await fetch(`/api/calendar/ics?${planQuery(c)}`, { credentials: "same-origin" });
  if (!res.ok) throw await failure(res);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `atlas-os-planning-${c.today}.ics`;
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

export type SyncProvider = "google" | "microsoft";

export interface SyncStatus {
  provider: SyncProvider;
  connected: boolean;
  pending: boolean;
  consentedAt: string | null;
  lastSyncAt: string | null;
  clientId: string | null;
}

async function json<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      credentials: "same-origin",
      ...init,
      headers: {
        accept: "application/json",
        ...(init?.body ? { "content-type": "application/json" } : {}),
      },
    });
  } catch {
    throw new DataSourceError(0, "network", "Could not reach the server.");
  }
  if (!res.ok) throw await failure(res);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export const syncStatus = () => json<SyncStatus[]>("/api/calendar-sync");

/** Starts connecting: returns the provider's sign-in page (opened in the system browser). */
export const startSync = (provider: SyncProvider, clientId: string, clientSecret: string) =>
  json<{ authUrl: string }>(`/api/calendar-sync/${provider}`, {
    method: "POST",
    body: JSON.stringify({ clientId, clientSecret: clientSecret || null, consent: true }),
  });

export const stopSync = (provider: SyncProvider) =>
  json<void>(`/api/calendar-sync/${provider}`, { method: "DELETE" });

export const syncNow = (provider: SyncProvider, c: PlanContext) => {
  const q = planQuery(c);
  q.set("tz", Intl.DateTimeFormat().resolvedOptions().timeZone);
  return json<{ written: number; removed: number; withheld: number }>(
    `/api/calendar-sync/${provider}/sync?${q}`,
    { method: "POST" },
  );
};
