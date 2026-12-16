import { describe, expect, it } from "vitest";
import { makeResult, RECORDS } from "../test/fixtures";
import { buildCitationIndex, deriveNotices, deriveOverview, eventCategory, evidenceCounts, extractValueChanges, formatDuration, hypothesisFacts, keyMoments, recordCategory, severityOf, sourceStatus } from "./derive";
import { makeDisplayNamer } from "./displayNames";

describe("eventCategory", () => {
  it("separates deployments from config changes using the description", () => {
    const base = { timestamp: "", source: "s", record_ids: [], offset_seconds: null };
    expect(eventCategory({ ...base, kind: "change", description: "deploy: v2 rolled out" })).toBe("deploy");
    expect(eventCategory({ ...base, kind: "change", description: "config_change: flag on" })).toBe("config");
    expect(eventCategory({ ...base, kind: "change", description: "something else" })).toBe("change");
    expect(eventCategory({ ...base, kind: "error_spike_onset", description: "" })).toBe("error_spike");
    expect(eventCategory({ ...base, kind: "new_error_signature", description: "" })).toBe("new_error");
    expect(eventCategory({ ...base, kind: "metric_anomaly", description: "" })).toBe("metric_anomaly");
  });
});

describe("records", () => {
  it("derives category and severity from the returned record", () => {
    expect(recordCategory(RECORDS["deploys#0"]).label).toBe("Deployment");
    expect(recordCategory(RECORDS["deploys#1"]).label).toBe("Config change");
    expect(recordCategory(RECORDS["app-logs#500"]).label).toBe("Error log");
    expect(severityOf({ ...RECORDS["app-logs#500"], level: "WARNING" })).toBe("warn");
    expect(severityOf(RECORDS["deploys#0"])).toBe("none");
  });
});

describe("formatDuration", () => {
  it.each([
    [0, "0s"],
    [45_000, "45s"],
    [97_000, "1m 37s"],
    [20 * 60_000, "20 min"],
    [3_900_000, "1h 05m"],
  ])("%i ms -> %s", (ms, text) => {
    expect(formatDuration(ms)).toBe(text);
  });
});

describe("deriveOverview", () => {
  const byId = (metrics: ReturnType<typeof deriveOverview>) => Object.fromEntries(metrics.map((m) => [m.id, m]));

  it("computes metrics only from the returned data", () => {
    const m = byId(deriveOverview(makeResult()));
    expect(m.window).toMatchObject({ value: "20 min", detail: "10:00 – 10:20 UTC", primary: false });
    expect(m.anomalies).toMatchObject({ value: "2", detail: "1 spike · 1 new error", primary: true });
    expect(m.peak).toMatchObject({ value: "39/min", detail: "in app-logs", primary: true });
    expect(m.changes).toMatchObject({ label: "Changes before anomaly", value: "2", primary: true });
    expect(m.evidence).toMatchObject({ label: "Records collected", value: "508", primary: true });
    expect(m.time).toMatchObject({ value: "47s", primary: false });
  });

  it("omits metrics that cannot be derived instead of inventing them", () => {
    const m = byId(deriveOverview(makeResult({ correlation: null, timings_ms: {} })));
    expect(m.anomalies).toBeUndefined();
    expect(m.peak).toBeUndefined();
    expect(m.changes).toBeUndefined();
    expect(m.time).toBeUndefined();
    expect(m.window).toBeDefined();
  });

  it("uses generic source labels in Presentation view", () => {
    const result = makeResult();
    expect(byId(deriveOverview(result, makeDisplayNamer(result.evidence, true))).peak.detail).toBe("in logs");
  });
});

describe("traceability", () => {
  it("indexes which hypotheses and timeline events cite each record", () => {
    const index = buildCitationIndex(makeResult());
    expect(index.recordHypotheses.get("deploys#0")).toEqual([1]);
    expect(index.recordHypotheses.get("deploys#1")).toEqual([2]);
    expect(index.recordEvents.get("app-logs#499")).toEqual([3]);
    expect(index.recordEvents.get("nope")).toBeUndefined();
  });

  it("derives hypothesis facts from cited records only", () => {
    const result = makeResult();
    const lead = hypothesisFacts(result.hypotheses[0], result.cited_records);
    expect(lead.trigger?.id).toBe("deploys#0");
    expect(lead.symptomCount).toBe(2);
    expect(lead.firstSymptom?.id).toBe("app-logs#500");
    expect(lead.tags.map((t) => `${t.label}:${t.count}`)).toEqual(["Deployment:1", "Error log:2"]);
    expect(lead.missing).toBe(0);

    const second = hypothesisFacts(result.hypotheses[1], result.cited_records);
    expect(second.trigger?.id).toBe("deploys#1");
    expect(second.symptomCount).toBe(0);

    expect(hypothesisFacts({ ...result.hypotheses[0], supporting_evidence_ids: ["ghost#9"] }, result.cited_records).missing).toBe(1);
  });
});

describe("deriveNotices", () => {
  it("has no notices for a healthy result", () => {
    expect(deriveNotices(makeResult())).toEqual([]);
  });

  it("reports partial data when some sources fail", () => {
    const result = makeResult({ evidence: makeResult().evidence.slice(0, 1), source_failures: { deploys: "connection refused" }, warnings: ["partial result: 1 of 2 sources failed"] });
    const [notice, ...rest] = deriveNotices(result);
    expect(notice).toMatchObject({ id: "partial", tone: "warn", title: "Partial data: 1 of 2 sources failed" });
    expect(notice.detail).toContain("deploys: connection refused");
    expect(rest).toEqual([]);
  });

  it("reports a source connection failure when nothing could be collected", () => {
    const result = makeResult({
      evidence: [],
      hypotheses: [],
      correlation: null,
      cited_records: {},
      source_failures: { "app-logs": "ConnectorError: refused", deploys: "timeout" },
      warnings: ["partial result: 2 of 2 sources failed", "no evidence could be collected; analysis skipped"],
    });
    const notices = deriveNotices(result);
    expect(notices.map((n) => n.id)).toEqual(["no-evidence"]);
    expect(notices[0].tone).toBe("error");
    expect(notices[0].detail).toContain("app-logs: ConnectorError: refused");
  });

  it("reports a ranking failure with evidence still available", () => {
    const result = makeResult({ hypotheses: [], warnings: ["ranking failed: LLM call failed: connection refused"] });
    const notices = deriveNotices(result);
    expect(notices.map((n) => n.id)).toEqual(["ranking-failed"]);
    expect(notices[0].detail).toContain("LLM call failed: connection refused");
    expect(notices[0].detail).not.toMatch(/^ranking failed/i);
  });

  it("reports when no anomalies were detected", () => {
    const base = makeResult();
    const result = makeResult({ correlation: { ...base.correlation!, timeline: base.correlation!.timeline.slice(0, 2) } });
    expect(deriveNotices(result).map((n) => n.id)).toEqual(["no-anomalies"]);
  });

  it("flags truncated sources and passes unknown warnings through", () => {
    const base = makeResult();
    const result = makeResult({ evidence: [{ ...base.evidence[0], truncated: true }, base.evidence[1]], warnings: ["something unexpected"] });
    expect(deriveNotices(result).map((n) => n.id)).toEqual(["truncated-app-logs", "warning-0"]);
  });
});

describe("sourceStatus", () => {
  it("prefers this run's failure, then live health", () => {
    const health = [
      { name: "a", healthy: true },
      { name: "b", healthy: false },
    ];
    expect(sourceStatus("a", { a: "boom" }, health)).toBe("failed");
    expect(sourceStatus("a", {}, health)).toBe("healthy");
    expect(sourceStatus("b", {}, health)).toBe("unreachable");
    expect(sourceStatus("c", {}, health)).toBe("unknown");
    expect(sourceStatus("a", {}, null)).toBe("unknown");
  });
});

describe("evidenceCounts", () => {
  it("keeps collected records, unique cited records and total citations distinct", () => {
    const base = makeResult();
    const result = makeResult({
      hypotheses: [
        { ...base.hypotheses[0], supporting_evidence_ids: ["deploys#0", "app-logs#500"] },
        { ...base.hypotheses[1], supporting_evidence_ids: ["deploys#0", "app-logs#500", "app-logs#499"] },
      ],
    });
    expect(evidenceCounts(result)).toEqual({ collected: 508, uniqueCited: 3, citations: 5, returned: 4 });
  });

  it("describes the difference in the metric detail, so the numbers are never interchangeable", () => {
    const base = makeResult();
    const result = makeResult({ hypotheses: [{ ...base.hypotheses[0], supporting_evidence_ids: ["deploys#0"] }, { ...base.hypotheses[1], supporting_evidence_ids: ["deploys#0"] }] });
    const evidence = deriveOverview(result).find((m) => m.id === "evidence")!;
    expect(evidence.value).toBe("508");
    expect(evidence.detail).toBe("1 unique record cited · 2 citations");
  });
});

describe("extractValueChanges", () => {
  it("reads before-and-after config values", () => {
    expect(extractValueChanges("checkout-api v2.4.1 rolled out (commit a3f9c21, PR #2187); changes: spring.datasource.hikari.maximum-pool-size 20 -> 5")).toEqual([
      { key: "spring.datasource.hikari.maximum-pool-size", from: "20", to: "5" },
    ]);
    expect(extractValueChanges("feature_flag.new_ui: false → true")).toEqual([{ key: "feature_flag.new_ui", from: "false", to: "true" }]);
    expect(extractValueChanges("timeouts changed: client-read-timeout 30s => 5s, retries 3 -> 1")).toEqual([{ key: "client-read-timeout", from: "30s", to: "5s" }]);
  });

  it("does not invent a key from plain prose", () => {
    expect(extractValueChanges("checkout-api log sampling rate changed 1.0 -> 0.5")).toEqual([]);
    expect(extractValueChanges("v2.4.1 rolled out")).toEqual([]);
  });
});

describe("keyMoments", () => {
  it("picks the changes before the anomaly and the first event of each anomaly kind, in time order", () => {
    expect(keyMoments(makeResult()).map((m) => [m.index, m.category])).toEqual([[0, "config"], [1, "deploy"], [2, "error_spike"], [3, "new_error"]]);
  });

  it("is empty without a correlation report", () => {
    expect(keyMoments(makeResult({ correlation: null }))).toEqual([]);
  });
});
