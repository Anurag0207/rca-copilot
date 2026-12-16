import { describe, expect, it } from "vitest";
import { isTokenUsable, readStoredToken, TOKEN_STORAGE_KEY, tokenExpiresAt, writeStoredToken } from "./session";

const b64url = (value: object): string => btoa(JSON.stringify(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const jwt = (claims: object): string => `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url(claims)}.signature`;

class FakeStorage {
  data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
}

const NOW = Date.parse("2026-01-15T10:00:00Z");
const inSeconds = (seconds: number): number => Math.floor(NOW / 1000) + seconds;

describe("tokenExpiresAt", () => {
  it("reads the exp claim, including base64url payloads", () => {
    expect(tokenExpiresAt(jwt({ sub: "a?b>c", exp: 1_800_000_000 }))).toBe(1_800_000_000_000);
  });

  it("returns null when there is no readable exp", () => {
    expect(tokenExpiresAt(jwt({ sub: "x" }))).toBeNull();
    expect(tokenExpiresAt("not-a-jwt")).toBeNull();
    expect(tokenExpiresAt("a.%%%.c")).toBeNull();
  });
});

describe("isTokenUsable", () => {
  it("accepts a token that has not expired", () => {
    expect(isTokenUsable(jwt({ exp: inSeconds(3600) }), NOW)).toBe(true);
  });

  it("rejects expired tokens and those about to expire", () => {
    expect(isTokenUsable(jwt({ exp: inSeconds(-1) }), NOW)).toBe(false);
    expect(isTokenUsable(jwt({ exp: inSeconds(10) }), NOW)).toBe(false);
  });

  it("rejects malformed tokens and leaves a token without exp to the server", () => {
    expect(isTokenUsable("garbage", NOW)).toBe(false);
    expect(isTokenUsable(jwt({ sub: "x" }), NOW)).toBe(true);
  });
});

describe("stored token", () => {
  it("round-trips and clears", () => {
    const storage = new FakeStorage();
    const token = jwt({ exp: inSeconds(3600) });
    writeStoredToken(token, storage);
    expect(storage.getItem(TOKEN_STORAGE_KEY)).toBe(token);
    expect(readStoredToken(storage, NOW)).toBe(token);
    writeStoredToken(null, storage);
    expect(readStoredToken(storage, NOW)).toBeNull();
  });

  it("does not restore an expired or malformed token", () => {
    const storage = new FakeStorage();
    storage.setItem(TOKEN_STORAGE_KEY, jwt({ exp: inSeconds(-60) }));
    expect(readStoredToken(storage, NOW)).toBeNull();
    storage.setItem(TOKEN_STORAGE_KEY, "garbage");
    expect(readStoredToken(storage, NOW)).toBeNull();
  });

  it("survives blocked or throwing storage", () => {
    const broken = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    expect(readStoredToken(broken, NOW)).toBeNull();
    expect(() => writeStoredToken("a.b.c", broken)).not.toThrow();
    expect(() => writeStoredToken(null, broken)).not.toThrow();
    expect(readStoredToken(null, NOW)).toBeNull();
    expect(() => writeStoredToken("a.b.c", null)).not.toThrow();
  });
});
