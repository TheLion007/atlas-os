import { ApiError } from "../errors";
import { isProvider, SyncFailure, type ProviderId } from "./providers";

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "::1"];

/** The provider named in the URL, or a 404. */
export function providerParam(params: Record<string, string | string[]>): ProviderId {
  const p = params.provider;
  if (!isProvider(p)) throw new ApiError(404, "not_found", "Unknown calendar provider.");
  return p;
}

/** The request reached this PC by its loopback name (never through another host name). */
export function isLoopback(req: Request): boolean {
  const host = (req.headers.get("host") ?? new URL(req.url).host)
    .replace(/:\d+$/, "")
    .replace(/^\[|\]$/g, "");
  return LOCAL_HOSTS.includes(host);
}

/** Where the provider sends the browser back: this local server, on the loopback address. */
export function redirectUriFor(req: Request, provider: ProviderId): string {
  const port = new URL(req.url).port;
  return `http://127.0.0.1${port ? `:${port}` : ""}/api/calendar-sync/${provider}/callback`;
}

/** A provider failure as an API error the screen can explain. */
export function asApiError(e: unknown): unknown {
  if (!(e instanceof SyncFailure)) return e;
  if (e.code === "auth") return new ApiError(409, "reconnect", e.message);
  if (e.code === "network") return new ApiError(502, "provider_unreachable", e.message);
  return new ApiError(502, "provider_error", e.message);
}
