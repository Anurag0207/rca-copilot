/** Synthetic RCA results for tests. Not used by the application. */

import type { EvidenceRecord, EvidenceSummary, RCAResult, TimelineEvent } from "../api/client";

const T0 = Date.parse("2026-01-15T10:00:00Z");
const at = (minutes: number, seconds = 0): string => new Date(T0 + minutes * 60_000 + seconds * 1000).toISOString();

export const RECORDS: Record<string, EvidenceRecord> = {
  "deploys#0": { id: "deploys#0", timestamp: at(1), source: "deploys", service: "svc", level: null, message: "svc v2 rolled out; changes: pool-size 20 -> 5", attributes: { kind: "deploy" } },
  "deploys#1": { id: "deploys#1", timestamp: at(-35), source: "deploys", service: "svc", level: null, message: "svc feature flag new_ui enabled for 10% of users", attributes: { kind: "config_change" } },
  "app-logs#500": { id: "app-logs#500", timestamp: at(4, 7), source: "app-logs", service: "svc", level: "error", message: 'Pool-1 - Connection is not available, request timed out after 29335ms', attributes: {} },
  "app-logs#499": { id: "app-logs#499", timestamp: at(4, 10), source: "app-logs", service: "svc", level: "error", message: "Pool-1 - Connection is not available, request timed out after 30240ms", attributes: {} },
};

const EVENTS: TimelineEvent[] = [
  { timestamp: at(-35), source: "deploys", kind: "change", description: "config_change: svc feature flag new_ui enabled for 10% of users", record_ids: ["deploys#1"], offset_seconds: -2340 },
  { timestamp: at(1), source: "deploys", kind: "change", description: "deploy: svc v2 rolled out; changes: pool-size 20 -> 5", record_ids: ["deploys#0"], offset_seconds: -180 },
  { timestamp: at(4), source: "app-logs", kind: "error_spike_onset", description: "error rate spike (peak 39/min, z=38.93, baseline 0.067/min)", record_ids: [], offset_seconds: 0 },
  { timestamp: at(4, 7), source: "app-logs", kind: "new_error_signature", description: "new error x292: pool-<n> - connection is not available", record_ids: ["app-logs#500", "app-logs#499"], offset_seconds: 7 },
];

const EVIDENCE: EvidenceSummary[] = [
  { source: "app-logs", source_type: "elasticsearch", record_count: 506, truncated: false, elapsed_ms: 249, query_used: JSON.stringify({ context: JSON.stringify({ index: "app-logs-*", size: 2000 }), focus: JSON.stringify({ index: "app-logs-*", size: 2000 }) }), planned_by: "llm", plan_note: "" },
  { source: "deploys", source_type: "mongodb", record_count: 2, truncated: false, elapsed_ms: 33, query_used: JSON.stringify({ context: JSON.stringify({ collection: "deploy_events" }) }), planned_by: "llm", plan_note: "" },
];

export function makeResult(overrides: Partial<RCAResult> = {}): RCAResult {
  const activity = Array.from({ length: 21 }, (_, minute) => ({ timestamp: at(minute), total: minute >= 4 ? 40 : 2, errors: minute >= 4 ? 39 : 0 }));
  return {
    incident: { service: "svc", start: at(0), end: at(20), symptom: "svc is returning HTTP 500/503 errors", connectors: null },
    hypotheses: [
      { rank: 1, title: "Connection pool size reduction", description: "The pool was reduced from 20 to 5 by the deploy, then timeouts started.", confidence: 0.8, supporting_evidence_ids: ["deploys#0", "app-logs#500", "app-logs#499"] },
      { rank: 2, title: "Feature flag change", description: "A feature flag was enabled earlier.", confidence: 0.6, supporting_evidence_ids: ["deploys#1"] },
    ],
    correlation: {
      baseline_window: { start: at(-60), end: at(0) },
      incident_window: { start: at(0), end: at(20) },
      first_anomaly_at: at(4),
      timeline: EVENTS,
      activity: { "app-logs": activity, deploys: [] },
    },
    evidence: EVIDENCE,
    cited_records: RECORDS,
    source_failures: {},
    warnings: [],
    timings_ms: { collect: 20000, correlate: 30, rank: 27000 },
    ...overrides,
  };
}
