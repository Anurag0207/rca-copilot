/**
 * Adapters that normalise RCA API payloads for display. They never change what the
 * backend generated, only how it is represented.
 */

import type { RCAResult } from "./client";

/**
 * Decode JSON that was serialised twice. The collector stores each source's query as
 * json.dumps({"context": <already a JSON string>, "focus": <already a JSON string>}),
 * so nested objects arrive as escaped strings. Only strings that parse to an object or
 * array are expanded; every other value is left exactly as received.
 */
function expandNestedJson(value: unknown): unknown {
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
      try {
        return expandNestedJson(JSON.parse(trimmed));
      } catch {
        return value;
      }
    }
    return value;
  }
  if (Array.isArray(value)) return value.map(expandNestedJson);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, expandNestedJson(inner)]));
  }
  return value;
}

/** Pretty-print a query_used payload; falls back to the raw text if it is not JSON. */
export function expandQueryUsed(raw: string): string {
  try {
    return JSON.stringify(expandNestedJson(JSON.parse(raw)), null, 2);
  } catch {
    return raw;
  }
}

export function normalizeRcaResult(result: RCAResult): RCAResult {
  return {
    ...result,
    evidence: result.evidence.map((summary) => ({ ...summary, query_used: expandQueryUsed(summary.query_used) })),
  };
}
