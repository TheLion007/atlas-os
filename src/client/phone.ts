import type { FocusSession } from "@/domain/timer";
import { DataSourceError } from "./data-source";

/** The browser side of phone pairing (step P2). The server holds the keys; the page shows the QR. */

export interface PairedPhone {
  id: string;
  name: string;
  pairedAt: string;
  lastSeenAt: string | null;
}

export interface PhoneStatus {
  pc: { id: string; name: string };
  phones: PairedPhone[];
  addresses: string[];
  port: number;
  offer: { device: string; uri: string; expiresAt: string; code: string } | null;
}

async function call<T>(path: string, method = "GET"): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: { accept: "application/json" },
    });
  } catch {
    throw new DataSourceError(0, "network", "Could not reach the server.");
  }
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as {
      error?: { code?: string; message?: string };
    } | null;
    throw new DataSourceError(
      res.status,
      body?.error?.code ?? "error",
      body?.error?.message ?? `The server answered ${res.status}.`,
    );
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export interface PhoneNote {
  id: string;
  title: string;
  note: string;
  minutes: number;
  outcome: "applied" | "merged" | "closed" | "missing";
  receivedAt: number;
}

/** The "Not finished" entries phones sent lately. */
export const phoneUnfinished = () => call<{ entries: PhoneNote[] }>("/api/phone/unfinished");
/** What paired phones timed and sent to this PC. */
export const phoneSessions = () => call<{ sessions: FocusSession[] }>("/api/phone/sessions");
export const phoneStatus = () => call<PhoneStatus>("/api/phone");
export const newOffer = () => call<NonNullable<PhoneStatus["offer"]>>("/api/phone/offer", "POST");
export const cancelOffer = () => call<void>("/api/phone/offer", "DELETE");
export const revokePhone = (id: string) =>
  call<void>(`/api/phone/phones/${encodeURIComponent(id)}`, "DELETE");
