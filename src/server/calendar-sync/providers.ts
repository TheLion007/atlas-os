import type { ExternalEvent } from "@/domain/external-events";

/**
 * The two optional external calendars. Each adapter knows its provider's sign-in addresses and the
 * four calls a sync needs: make sure the dedicated "Atlas OS" calendar exists, clear what Atlas OS
 * wrote there before, write the new plan. Only that dedicated calendar is ever touched: the
 * owner's other calendars are not read, not written.
 *
 * Plain `fetch`, no SDK: two small REST APIs do not need two large dependencies.
 */

export type ProviderId = "google" | "microsoft";
export const PROVIDERS: readonly ProviderId[] = ["google", "microsoft"];
export const isProvider = (v: unknown): v is ProviderId => v === "google" || v === "microsoft";

export interface TokenSet {
  accessToken: string;
  /** Present on first sign-in; Microsoft also rotates it on refresh. */
  refreshToken: string | null;
}

/** Why a sync stopped: `auth` means the owner must connect again. */
export class SyncFailure extends Error {
  constructor(
    readonly code: "auth" | "network" | "provider",
    message: string,
  ) {
    super(message);
  }
}

export interface Provider {
  id: ProviderId;
  /** What the provider calls the permission, shown to the owner before connecting. */
  scope: string;
  authUrl(p: { clientId: string; redirectUri: string; state: string; challenge: string }): string;
  tokenUrl: string;
  /** Extra fields the token request needs. */
  tokenExtras: Record<string, string>;
  ensureCalendar(token: string, calendarId: string | null, name: string): Promise<string>;
  /** Deletes the events Atlas OS wrote in its calendar between two instants. Returns how many. */
  clear(token: string, calendarId: string, fromUtc: string, toUtc: string): Promise<number>;
  insert(token: string, calendarId: string, ev: ExternalEvent, timeZone: string): Promise<void>;
}

async function call(url: string, token: string, init: RequestInit = {}): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers: {
        authorization: `Bearer ${token}`,
        ...(init.body ? { "content-type": "application/json" } : {}),
        ...init.headers,
      },
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new SyncFailure("network", "The calendar service could not be reached.");
  }
  if (res.status === 401 || res.status === 403)
    throw new SyncFailure("auth", "The calendar service refused access.");
  return res;
}

async function json<T>(res: Response): Promise<T> {
  if (!res.ok) throw new SyncFailure("provider", `The calendar service answered ${res.status}.`);
  return (await res.json()) as T;
}

const qs = (o: Record<string, string>) => new URLSearchParams(o).toString();

const GOOGLE_API = "https://www.googleapis.com/calendar/v3";

export const google: Provider = {
  id: "google",
  // Only calendars this app creates: Atlas OS cannot see the owner's other calendars.
  scope: "https://www.googleapis.com/auth/calendar.app.created",
  authUrl: (p) =>
    `https://accounts.google.com/o/oauth2/v2/auth?${qs({
      client_id: p.clientId,
      redirect_uri: p.redirectUri,
      response_type: "code",
      scope: google.scope,
      code_challenge: p.challenge,
      code_challenge_method: "S256",
      state: p.state,
      access_type: "offline",
      prompt: "consent",
    })}`,
  tokenUrl: "https://oauth2.googleapis.com/token",
  tokenExtras: {},
  async ensureCalendar(token, calendarId, name) {
    if (calendarId) {
      const res = await call(`${GOOGLE_API}/calendars/${encodeURIComponent(calendarId)}`, token);
      if (res.ok) return calendarId;
      if (res.status !== 404) await json(res);
    }
    const made = await json<{ id: string }>(
      await call(`${GOOGLE_API}/calendars`, token, {
        method: "POST",
        body: JSON.stringify({ summary: name }),
      }),
    );
    return made.id;
  },
  async clear(token, calendarId, fromUtc, toUtc) {
    const base = `${GOOGLE_API}/calendars/${encodeURIComponent(calendarId)}/events`;
    let n = 0;
    let page: string | undefined;
    do {
      const list = await json<{ items?: { id: string }[]; nextPageToken?: string }>(
        await call(
          `${base}?${qs({
            privateExtendedProperty: "atlas=1",
            timeMin: fromUtc,
            timeMax: toUtc,
            singleEvents: "true",
            maxResults: "2500",
            ...(page ? { pageToken: page } : {}),
          })}`,
          token,
        ),
      );
      for (const ev of list.items ?? []) {
        const res = await call(`${base}/${encodeURIComponent(ev.id)}`, token, { method: "DELETE" });
        if (!res.ok && res.status !== 404 && res.status !== 410) await json(res);
        n++;
      }
      page = list.nextPageToken;
    } while (page);
    return n;
  },
  async insert(token, calendarId, ev) {
    const when = ev.allDay
      ? { start: { date: ev.startDay }, end: { date: ev.endDay } }
      : { start: { dateTime: ev.startUtc }, end: { dateTime: ev.endUtc } };
    await json(
      await call(`${GOOGLE_API}/calendars/${encodeURIComponent(calendarId)}/events`, token, {
        method: "POST",
        body: JSON.stringify({
          summary: ev.title,
          description: ev.description,
          ...when,
          transparency: ev.allDay ? "transparent" : "opaque",
          reminders: { useDefault: false },
          extendedProperties: { private: { atlas: "1", key: ev.key } },
        }),
      }),
    );
  },
};

const GRAPH = "https://graph.microsoft.com/v1.0";
const MS_LOGIN = "https://login.microsoftonline.com/common/oauth2/v2.0";

export const microsoft: Provider = {
  id: "microsoft",
  scope: "offline_access Calendars.ReadWrite",
  authUrl: (p) =>
    `${MS_LOGIN}/authorize?${qs({
      client_id: p.clientId,
      redirect_uri: p.redirectUri,
      response_type: "code",
      response_mode: "query",
      scope: microsoft.scope,
      code_challenge: p.challenge,
      code_challenge_method: "S256",
      state: p.state,
    })}`,
  tokenUrl: `${MS_LOGIN}/token`,
  tokenExtras: { scope: "offline_access Calendars.ReadWrite" },
  async ensureCalendar(token, calendarId, name) {
    if (calendarId) {
      const res = await call(`${GRAPH}/me/calendars/${encodeURIComponent(calendarId)}`, token);
      if (res.ok) return calendarId;
      if (res.status !== 404) await json(res);
    }
    const made = await json<{ id: string }>(
      await call(`${GRAPH}/me/calendars`, token, {
        method: "POST",
        body: JSON.stringify({ name }),
      }),
    );
    return made.id;
  },
  async clear(token, calendarId, fromUtc, toUtc) {
    let n = 0;
    // The calendar is Atlas OS's own: everything in the window was written by it.
    let url: string | undefined =
      `${GRAPH}/me/calendars/${encodeURIComponent(calendarId)}/calendarView?${qs({
        startDateTime: fromUtc,
        endDateTime: toUtc,
        $select: "id",
        $top: "500",
      })}`;
    while (url) {
      const list: { value?: { id: string }[]; "@odata.nextLink"?: string } = await json(
        await call(url, token),
      );
      for (const ev of list.value ?? []) {
        const res = await call(`${GRAPH}/me/events/${encodeURIComponent(ev.id)}`, token, {
          method: "DELETE",
        });
        if (!res.ok && res.status !== 404) await json(res);
        n++;
      }
      url = list["@odata.nextLink"];
    }
    return n;
  },
  async insert(token, calendarId, ev, timeZone) {
    const when = ev.allDay
      ? {
          isAllDay: true,
          start: { dateTime: `${ev.startDay}T00:00:00`, timeZone },
          end: { dateTime: `${ev.endDay}T00:00:00`, timeZone },
          showAs: "free",
        }
      : {
          isAllDay: false,
          start: { dateTime: ev.startUtc.replace(/Z$/, ""), timeZone: "UTC" },
          end: { dateTime: ev.endUtc.replace(/Z$/, ""), timeZone: "UTC" },
          showAs: "busy",
        };
    await json(
      await call(`${GRAPH}/me/calendars/${encodeURIComponent(calendarId)}/events`, token, {
        method: "POST",
        body: JSON.stringify({
          subject: ev.title,
          body: { contentType: "text", content: ev.description },
          ...when,
          isReminderOn: false,
        }),
      }),
    );
  },
};

export const providerOf = (id: ProviderId): Provider => (id === "google" ? google : microsoft);
