/**
 * Persisted login session.
 *
 * The JWT is kept in localStorage so a reload (or a second tab) stays signed in. Trade-off: unlike an
 * in-memory token, script running on this origin can read it, so the app must stay free of XSS and the
 * token is checked against its own expiry on every load, cleared on sign-out and on any 401.
 * Every storage access is guarded because storage can be blocked or full.
 */

export const TOKEN_STORAGE_KEY = "rca-copilot-token";

/** Treat tokens that expire within this window as already expired. */
const EXPIRY_SKEW_MS = 30_000;

type ReadStorage = Pick<Storage, "getItem">;
type WriteStorage = Pick<Storage, "setItem" | "removeItem">;

/** Expiry time (epoch ms) from a JWT's `exp` claim; null when absent or unreadable. */
export function tokenExpiresAt(token: string): number | null {
  try {
    const payload = token.split(".")[1];
    if (!payload) return null;
    const json = atob(payload.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(payload.length / 4) * 4, "="));
    const exp = (JSON.parse(json) as { exp?: unknown }).exp;
    return typeof exp === "number" ? exp * 1000 : null;
  } catch {
    return null;
  }
}

/** A malformed token is unusable; a token without an `exp` claim is kept and left to the server to reject. */
export function isTokenUsable(token: string, now: number = Date.now()): boolean {
  if (token.split(".").length !== 3) return false;
  const expiresAt = tokenExpiresAt(token);
  return expiresAt === null || expiresAt - EXPIRY_SKEW_MS > now;
}

function defaultStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readStoredToken(storage: ReadStorage | null = defaultStorage(), now: number = Date.now()): string | null {
  if (!storage) return null;
  try {
    const token = storage.getItem(TOKEN_STORAGE_KEY);
    return token && isTokenUsable(token, now) ? token : null;
  } catch {
    return null;
  }
}

/** Save a token, or remove the stored one when `token` is null. Failures are ignored: the session then lasts until reload. */
export function writeStoredToken(token: string | null, storage: WriteStorage | null = defaultStorage()): void {
  if (!storage) return;
  try {
    if (token) storage.setItem(TOKEN_STORAGE_KEY, token);
    else storage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    /* storage blocked or full */
  }
}
