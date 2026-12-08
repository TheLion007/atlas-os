import { createHash, randomBytes } from "node:crypto";
import { addDays } from "@/domain/dates";
import { externalEvents, zonedToUtc } from "@/domain/external-events";
import { asOwner, type Db } from "../db/types";
import { ApiError } from "../errors";
import { icsLabels, loadExportablePlan, type PlanRequest } from "../planning";
import { providerOf, SyncFailure, type ProviderId, type TokenSet } from "./providers";

/**
 * The optional link to an external calendar, off by default. Nothing here runs unless the owner
 * connected a provider themself, after a warning that data then leaves the computer. What is sent
 * comes from `loadExportablePlan`: locked projects are never part of it.
 *
 * The refresh token is kept in the local database only. Access tokens are never stored.
 */

export interface ConnectionStatus {
  provider: ProviderId;
  connected: boolean;
  /** A sign-in was started and not finished yet. */
  pending: boolean;
  consentedAt: string | null;
  lastSyncAt: string | null;
  clientId: string | null;
}

interface Row {
  provider: ProviderId;
  client_id: string;
  client_secret: string | null;
  refresh_token: string | null;
  calendar_id: string | null;
  pending_state: string | null;
  pending_verifier: string | null;
  redirect_uri: string | null;
  consented_at: unknown;
  last_sync_at: unknown;
  [key: string]: unknown;
}

const iso = (v: unknown) =>
  v ? new Date(String(v instanceof Date ? v.toISOString() : v)).toISOString() : null;
const b64url = (buf: Buffer) => buf.toString("base64url");

export async function connectionStatus(db: Db, owner: string): Promise<ConnectionStatus[]> {
  const rows = await asOwner(db, owner, (tx) =>
    tx.query<Row>("select * from public.calendar_connections"),
  );
  return (["google", "microsoft"] as const).map((provider) => {
    const r = rows.find((x) => x.provider === provider);
    return {
      provider,
      connected: !!r?.refresh_token,
      pending: !!r?.pending_state,
      consentedAt: iso(r?.consented_at),
      lastSyncAt: iso(r?.last_sync_at),
      clientId: r?.client_id ?? null,
    };
  });
}

/**
 * Starts a sign-in: remembers a one-time `state` and PKCE verifier, and returns the provider's
 * page to open in the browser. `state` starts with the owner id so the callback, which arrives
 * from the system browser without the app's credentials, can find the right row.
 */
export async function startConnect(
  db: Db,
  owner: string,
  provider: ProviderId,
  input: { clientId: string; clientSecret: string | null; redirectUri: string },
): Promise<string> {
  const verifier = b64url(randomBytes(48));
  const challenge = b64url(createHash("sha256").update(verifier).digest());
  const state = `${owner}.${b64url(randomBytes(24))}`;
  await asOwner(db, owner, (tx) =>
    tx.query(
      `insert into public.calendar_connections
         (provider, owner_id, client_id, client_secret, pending_state, pending_verifier, redirect_uri, consented_at)
       values ($1, $2, $3, $4, $5, $6, $7, now())
       on conflict (owner_id, provider) do update set
         client_id = excluded.client_id, client_secret = excluded.client_secret,
         pending_state = excluded.pending_state, pending_verifier = excluded.pending_verifier,
         redirect_uri = excluded.redirect_uri, consented_at = now()`,
      [provider, owner, input.clientId, input.clientSecret, state, verifier, input.redirectUri],
    ),
  );
  return providerOf(provider).authUrl({
    clientId: input.clientId,
    redirectUri: input.redirectUri,
    state,
    challenge,
  });
}

async function tokenRequest(
  provider: ProviderId,
  row: Pick<Row, "client_id" | "client_secret">,
  form: Record<string, string>,
): Promise<TokenSet> {
  const p = providerOf(provider);
  const body = new URLSearchParams({
    client_id: row.client_id,
    ...(row.client_secret ? { client_secret: row.client_secret } : {}),
    ...p.tokenExtras,
    ...form,
  });
  let res: Response;
  try {
    res = await fetch(p.tokenUrl, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    throw new SyncFailure("network", "The sign-in service could not be reached.");
  }
  const data = (await res.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
  };
  if (!res.ok || !data.access_token)
    throw new SyncFailure("auth", "The sign-in service did not give access.");
  return { accessToken: data.access_token, refreshToken: data.refresh_token ?? null };
}

/** The end of a sign-in: checks the one-time state, exchanges the code, keeps the refresh token. */
export async function finishConnect(
  db: Db,
  provider: ProviderId,
  state: string,
  code: string,
): Promise<void> {
  const owner = state.split(".")[0] ?? "";
  if (!/^[0-9a-f-]{36}$/i.test(owner)) throw new ApiError(400, "bad_state", "Unknown sign-in.");
  const row = await asOwner(db, owner, async (tx) => {
    const rows = await tx.query<Row>(
      "select * from public.calendar_connections where provider = $1 and pending_state = $2",
      [provider, state],
    );
    return rows[0];
  });
  if (!row?.pending_verifier || !row.redirect_uri)
    throw new ApiError(400, "bad_state", "Unknown or expired sign-in.");
  const tokens = await tokenRequest(provider, row, {
    grant_type: "authorization_code",
    code,
    code_verifier: row.pending_verifier,
    redirect_uri: row.redirect_uri,
  });
  if (!tokens.refreshToken)
    throw new SyncFailure("auth", "The provider gave no lasting access (refresh token).");
  await asOwner(db, owner, (tx) =>
    tx.query(
      `update public.calendar_connections
         set refresh_token = $2, pending_state = null, pending_verifier = null
       where provider = $1`,
      [provider, tokens.refreshToken],
    ),
  );
}

/** Forgets a connection (and, for Google, revokes the access on its side). */
export async function disconnect(db: Db, owner: string, provider: ProviderId): Promise<void> {
  const rows = await asOwner(db, owner, (tx) =>
    tx.query<Row>(
      "delete from public.calendar_connections where provider = $1 returning refresh_token",
      [provider],
    ),
  );
  const token = rows[0]?.refresh_token;
  if (provider === "google" && token)
    await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, {
      method: "POST",
      signal: AbortSignal.timeout(10_000),
    }).catch(() => undefined);
}

export interface SyncResult {
  written: number;
  removed: number;
  /** Objects a padlock kept out. */
  withheld: number;
}

/**
 * Replaces the plan in the provider's "Atlas OS" calendar, from today to the end of the horizon,
 * with the plan computed now. One-way: nothing is read back into Atlas OS.
 */
export async function syncNow(
  db: Db,
  owner: string,
  provider: ProviderId,
  r: PlanRequest,
  timeZone: string,
): Promise<SyncResult> {
  const row = (
    await asOwner(db, owner, (tx) =>
      tx.query<Row>("select * from public.calendar_connections where provider = $1", [provider]),
    )
  )[0];
  if (!row?.refresh_token)
    throw new ApiError(409, "not_connected", "This calendar is not connected.");
  const p = providerOf(provider);
  const tokens = await tokenRequest(provider, row, {
    grant_type: "refresh_token",
    refresh_token: row.refresh_token,
  });
  const labels = icsLabels(r.lang);
  const calendarId = await p.ensureCalendar(
    tokens.accessToken,
    row.calendar_id,
    labels.calendarName,
  );
  const plan = await loadExportablePlan(db, owner, r);
  const events = externalEvents(plan, timeZone, labels);
  const from = zonedToUtc(r.today, "00:00", timeZone);
  const to = zonedToUtc(addDays(r.today, r.settings.horizonDays + 1), "00:00", timeZone);
  const removed = await p.clear(tokens.accessToken, calendarId, from, to);
  for (const ev of events) await p.insert(tokens.accessToken, calendarId, ev, timeZone);
  await asOwner(db, owner, (tx) =>
    tx.query(
      `update public.calendar_connections
         set calendar_id = $2, last_sync_at = now(), refresh_token = coalesce($3, refresh_token)
       where provider = $1`,
      [provider, calendarId, tokens.refreshToken],
    ),
  );
  return { written: events.length, removed, withheld: plan.withheld };
}
