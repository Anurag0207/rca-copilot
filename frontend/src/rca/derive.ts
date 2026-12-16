/**
 * Pure derivations over an RCAResult. Everything shown in the overview, hypothesis facts and
 * notices is computed from the data the API returned. Nothing is estimated or invented.
 */

import type { EvidenceRecord, EvidenceSummary, Hypothesis, RCAResult, TimelineEvent } from "../api/client";
import { IDENTITY_NAMER, type DisplayNamer } from "./displayNames";
import { hhmm } from "./format";

export type Tone = "neutral" | "error" | "warn" | "ok" | "deploy" | "config" | "accent";

// ── Timeline event categories ───────────────────────────────────────────────

export type EventCategory = "deploy" | "config" | "change" | "error_spike" | "new_error" | "metric_anomaly";
export type PinShape = "circle" | "diamond" | "triangle" | "ring" | "square";

export interface EventStyle {
  label: string;
  tone: Tone;
  color: string;
  /** Shape as well as colour, so categories stay distinguishable without colour vision. */
  shape: PinShape;
}

export const EVENT_STYLES: Record<EventCategory, EventStyle> = {
  deploy: { label: "Deployment", tone: "deploy", color: "var(--deploy)", shape: "circle" },
  config: { label: "Config change", tone: "config", color: "var(--config)", shape: "diamond" },
  change: { label: "Change", tone: "deploy", color: "var(--deploy)", shape: "circle" },
  error_spike: { label: "Error spike", tone: "error", color: "var(--error)", shape: "triangle" },
  new_error: { label: "New error signature", tone: "error", color: "var(--error)", shape: "ring" },
  metric_anomaly: { label: "Metric anomaly", tone: "warn", color: "var(--warn)", shape: "square" },
};

export const CHANGE_CATEGORIES: ReadonlySet<EventCategory> = new Set<EventCategory>(["deploy", "config", "change"]);
export const ANOMALY_CATEGORIES: ReadonlySet<EventCategory> = new Set<EventCategory>(["error_spike", "new_error", "metric_anomaly"]);

/** The API folds deployments and config changes into kind "change"; the description says which ("deploy: …", "config_change: …"). */
export function eventCategory(event: TimelineEvent): EventCategory {
  switch (event.kind) {
    case "error_spike_onset":
      return "error_spike";
    case "new_error_signature":
      return "new_error";
    case "metric_anomaly":
      return "metric_anomaly";
    default: {
      const text = event.description.trim().toLowerCase();
      if (text.startsWith("config")) return "config";
      if (text.startsWith("deploy") || text.startsWith("rollback")) return "deploy";
      return "change";
    }
  }
}

// ── Evidence records ────────────────────────────────────────────────────────

export interface RecordCategory {
  key: string;
  label: string;
  tone: Tone;
}

/** Category of a cited record: the change kind when the source recorded one, otherwise derived from severity. */
export function recordCategory(record: EvidenceRecord): RecordCategory {
  const kind = record.attributes?.kind;
  if (typeof kind === "string" && kind) {
    const normalised = kind.toLowerCase();
    if (normalised.startsWith("config")) return { key: "config", label: "Config change", tone: "config" };
    if (normalised.startsWith("deploy") || normalised.startsWith("rollback")) return { key: "deploy", label: "Deployment", tone: "deploy" };
    return { key: normalised, label: kind.replace(/_/g, " "), tone: "neutral" };
  }
  const level = severityOf(record);
  if (level === "error") return { key: "error-log", label: "Error log", tone: "error" };
  if (level === "warn") return { key: "warn-log", label: "Warning log", tone: "warn" };
  return { key: "log", label: "Log", tone: "neutral" };
}

/** Normalised severity: "error" | "warn" | "info" | "debug" | "none". */
export function severityOf(record: EvidenceRecord): string {
  const level = (record.level ?? "").toLowerCase();
  if (!level) return "none";
  if (level === "warning") return "warn";
  if (level === "fatal" || level === "critical") return "error";
  return level;
}

export function severityTone(severity: string): Tone {
  if (severity === "error") return "error";
  if (severity === "warn") return "warn";
  return "neutral";
}

// ── Evidence counts ─────────────────────────────────────────────────────────

/**
 * Three different numbers that are easy to conflate:
 * - collected: records the sources returned to the collector (after each source's row cap)
 * - uniqueCited: distinct records cited by at least one hypothesis
 * - citations: total citations across hypotheses (a record cited twice counts twice)
 * `returned` is how many records the API sent back for display (hypothesis and timeline citations).
 */
export interface EvidenceCounts {
  collected: number;
  uniqueCited: number;
  citations: number;
  returned: number;
}

export function evidenceCounts(result: RCAResult): EvidenceCounts {
  const cited = new Set<string>();
  let citations = 0;
  for (const hypothesis of result.hypotheses) {
    for (const id of hypothesis.supporting_evidence_ids) cited.add(id);
    citations += hypothesis.supporting_evidence_ids.length;
  }
  return {
    collected: result.evidence.reduce((sum, e) => sum + e.record_count, 0),
    uniqueCited: cited.size,
    citations,
    returned: Object.keys(result.cited_records).length,
  };
}

// ── Overview metrics ────────────────────────────────────────────────────────

export interface OverviewMetric {
  id: string;
  label: string;
  value: string;
  detail?: string;
  tone?: "error" | "warn";
  /** Primary metrics are shown prominently; the rest are secondary metadata. */
  primary: boolean;
}

/** "45s", "20 min", "1h 05m". */
export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const minutes = Math.floor(totalSeconds / 60);
  if (minutes < 60) return totalSeconds % 60 === 0 || minutes >= 10 ? `${minutes} min` : `${minutes}m ${String(totalSeconds % 60).padStart(2, "0")}s`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

export function deriveOverview(result: RCAResult, namer: DisplayNamer = IDENTITY_NAMER): OverviewMetric[] {
  const metrics: OverviewMetric[] = [];
  const startMs = Date.parse(result.incident.start);
  const endMs = Date.parse(result.incident.end);
  const { correlation } = result;

  if (correlation) {
    const windowStart = Date.parse(correlation.incident_window.start);
    const windowEnd = Date.parse(correlation.incident_window.end);
    let peak = 0;
    let peakSource = "";
    for (const [source, buckets] of Object.entries(correlation.activity)) {
      for (const bucket of buckets) {
        const at = Date.parse(bucket.timestamp);
        if (at >= windowStart && at <= windowEnd && bucket.errors > peak) {
          peak = bucket.errors;
          peakSource = source;
        }
      }
    }
    if (peak > 0) metrics.push({ id: "peak", label: "Peak error rate", value: `${peak}/min`, detail: `in ${namer.source(peakSource)}`, tone: "error", primary: true });

    const anomalies = correlation.timeline.map(eventCategory).filter((category) => ANOMALY_CATEGORIES.has(category));
    const count = (category: EventCategory): number => anomalies.filter((c) => c === category).length;
    const parts = [
      count("error_spike") ? plural(count("error_spike"), "spike") : "",
      count("new_error") ? plural(count("new_error"), "new error") : "",
      count("metric_anomaly") ? plural(count("metric_anomaly"), "metric anomaly", "metric anomalies") : "",
    ].filter(Boolean);
    metrics.push({ id: "anomalies", label: "Anomalies detected", value: String(anomalies.length), detail: parts.join(" · ") || "none found", tone: anomalies.length ? "warn" : undefined, primary: true });

    const firstAnomaly = correlation.first_anomaly_at ? Date.parse(correlation.first_anomaly_at) : null;
    const cutoff = firstAnomaly ?? windowStart;
    const changes = correlation.timeline.filter((e) => CHANGE_CATEGORIES.has(eventCategory(e)) && Date.parse(e.timestamp) < cutoff);
    metrics.push({ id: "changes", label: firstAnomaly ? "Changes before anomaly" : "Changes before incident", value: String(changes.length), detail: changes.length ? "deploys and config changes" : "none recorded", primary: true });
  }

  const counts = evidenceCounts(result);
  metrics.push({
    id: "evidence",
    label: "Records collected",
    value: counts.collected.toLocaleString("en-US"),
    detail: `${plural(counts.uniqueCited, "unique record")} cited · ${plural(counts.citations, "citation")}`,
    primary: true,
  });

  if (Number.isFinite(startMs) && Number.isFinite(endMs)) {
    metrics.push({ id: "window", label: "Analysis window", value: formatDuration(endMs - startMs), detail: `${hhmm(startMs)} – ${hhmm(endMs)} UTC`, primary: false });
  }
  const totalMs = Object.values(result.timings_ms).reduce((sum, ms) => sum + ms, 0);
  if (totalMs > 0) metrics.push({ id: "time", label: "Analysis time", value: formatDuration(totalMs), detail: `${(totalMs / 1000).toFixed(1)}s end to end`, primary: false });

  return metrics;
}

// ── Value changes and key moments ───────────────────────────────────────────

export interface ValueChange {
  key: string;
  from: string;
  to: string;
}

/**
 * Before-and-after values written as "key old -> new" in a change message, for example
 * "spring.datasource.hikari.maximum-pool-size 20 -> 5". Returns nothing when the message has no such pattern.
 */
export function extractValueChanges(message: string): ValueChange[] {
  // A config-style key (it contains . - _ or /), then "old -> new". Plain words such as "changed" are not keys.
  const pattern = /([A-Za-z_]\w*(?:[.\-/]\w+)+|[A-Za-z]\w*_\w+)\s*[:=]?\s+(\S+)\s*(?:->|→|=>)\s*(\S+?)(?=[\s,;)]|$)/g;
  return [...message.matchAll(pattern)].map((m) => ({ key: m[1], from: m[2].replace(/[,;]$/, ""), to: m[3] }));
}

export interface KeyMoment {
  index: number;
  event: TimelineEvent;
  category: EventCategory;
}

/**
 * The few events that tell the story, in time order: changes before the first anomaly, the first error spike,
 * and the first event of each other anomaly category. Selected by category and time only; no causation implied.
 */
export function keyMoments(result: RCAResult, limit = 6): KeyMoment[] {
  const timeline = result.correlation?.timeline ?? [];
  const firstAnomaly = result.correlation?.first_anomaly_at ? Date.parse(result.correlation.first_anomaly_at) : null;
  const seen = new Set<EventCategory>();
  const picked: KeyMoment[] = [];
  timeline.forEach((event, index) => {
    const category = eventCategory(event);
    const isChange = CHANGE_CATEGORIES.has(category);
    const relevantChange = isChange && (firstAnomaly === null || Date.parse(event.timestamp) <= firstAnomaly + 5 * 60_000);
    if (relevantChange || (ANOMALY_CATEGORIES.has(category) && !seen.has(category))) {
      seen.add(category);
      picked.push({ index, event, category });
    }
  });
  return picked.sort((a, b) => Date.parse(a.event.timestamp) - Date.parse(b.event.timestamp)).slice(0, limit);
}

// ── Traceability ────────────────────────────────────────────────────────────

export interface CitationIndex {
  /** Evidence record id -> ranks of the hypotheses that cite it. */
  recordHypotheses: Map<string, number[]>;
  /** Evidence record id -> indices of the timeline events that reference it. */
  recordEvents: Map<string, number[]>;
}

export function buildCitationIndex(result: RCAResult): CitationIndex {
  const recordHypotheses = new Map<string, number[]>();
  const recordEvents = new Map<string, number[]>();
  for (const hypothesis of result.hypotheses) {
    for (const id of hypothesis.supporting_evidence_ids) {
      recordHypotheses.set(id, [...(recordHypotheses.get(id) ?? []), hypothesis.rank]);
    }
  }
  result.correlation?.timeline.forEach((event, index) => {
    for (const id of event.record_ids) recordEvents.set(id, [...(recordEvents.get(id) ?? []), index]);
  });
  return { recordHypotheses, recordEvents };
}

// ── Hypothesis facts ────────────────────────────────────────────────────────

export interface HypothesisFacts {
  /** First cited change record (deploy or config change), if the hypothesis cites one. */
  trigger: EvidenceRecord | null;
  symptomCount: number;
  firstSymptom: EvidenceRecord | null;
  /** Counts of cited records per category, for tags such as "Deployment" or "Error log (3)". */
  tags: { key: string; label: string; tone: Tone; count: number }[];
  /** Cited ids with no returned record. */
  missing: number;
}

export function hypothesisFacts(hypothesis: Hypothesis, records: Record<string, EvidenceRecord>): HypothesisFacts {
  const found = hypothesis.supporting_evidence_ids.map((id) => records[id]).filter((r): r is EvidenceRecord => Boolean(r));
  const byTime = [...found].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
  const symptoms = byTime.filter((r) => severityOf(r) === "error" || severityOf(r) === "warn");
  const tagMap = new Map<string, { key: string; label: string; tone: Tone; count: number }>();
  for (const record of byTime) {
    const category = recordCategory(record);
    const existing = tagMap.get(category.key);
    if (existing) existing.count += 1;
    else tagMap.set(category.key, { ...category, count: 1 });
  }
  return {
    trigger: byTime.find((r) => ["deploy", "config"].includes(recordCategory(r).key)) ?? null,
    symptomCount: symptoms.length,
    firstSymptom: symptoms[0] ?? null,
    tags: [...tagMap.values()],
    missing: hypothesis.supporting_evidence_ids.length - found.length,
  };
}

// ── Result notices (partial data, failures, empty states) ──────────────────

export interface ResultNotice {
  id: string;
  tone: "warn" | "error" | "info";
  title: string;
  detail: string;
}

export function deriveNotices(result: RCAResult, namer: DisplayNamer = IDENTITY_NAMER): ResultNotice[] {
  const notices: ResultNotice[] = [];
  const failures = Object.entries(result.source_failures);
  const total = result.evidence.length + failures.filter(([name]) => !result.evidence.some((e) => e.source === name)).length;
  const rankingFailure = result.warnings.find((w) => /^ranking failed/i.test(w));
  const noEvidence = result.warnings.some((w) => /no evidence could be collected/i.test(w)) || (failures.length > 0 && result.evidence.every((e) => e.record_count === 0));

  if (noEvidence) {
    notices.push({
      id: "no-evidence",
      tone: "error",
      title: "No evidence could be collected",
      detail: failures.length
        ? failures.map(([name, why]) => `${namer.source(name)}: ${why}`).join("\n")
        : "No connected source returned records for this service and window.",
    });
  } else if (failures.length > 0) {
    notices.push({
      id: "partial",
      tone: "warn",
      title: `Partial data: ${failures.length} of ${Math.max(total, failures.length)} sources failed`,
      detail: `${failures.map(([name, why]) => `${namer.source(name)}: ${why}`).join("\n")}\nThe analysis below uses the remaining sources only.`,
    });
  }

  if (rankingFailure) {
    notices.push({
      id: "ranking-failed",
      tone: "error",
      title: "The language model did not produce a ranking",
      detail: `${rankingFailure.replace(/^ranking failed:\s*/i, "")}\nEvidence and the timeline are still shown. Check that the model server is running and the model is pulled, then retry.`,
    });
  }

  if (!noEvidence && result.correlation && !result.correlation.timeline.some((e) => ANOMALY_CATEGORIES.has(eventCategory(e)))) {
    notices.push({
      id: "no-anomalies",
      tone: "info",
      title: "No anomalies detected",
      detail: "No error-rate spikes, new error signatures or metric anomalies were found in this window. Check the window and service name, or widen the time range.",
    });
  }

  if (!noEvidence && !rankingFailure && result.hypotheses.length === 0) {
    notices.push({ id: "no-hypotheses", tone: "info", title: "No evidence-backed hypotheses", detail: "The ranker returned no hypothesis that cites real evidence for this incident." });
  }

  for (const summary of result.evidence.filter((e: EvidenceSummary) => e.truncated)) {
    notices.push({ id: `truncated-${summary.source}`, tone: "info", title: `${namer.source(summary.source)} was truncated`, detail: "The source hit its row cap; the newest rows (the incident window) were kept." });
  }

  const handled = /^(partial result|no evidence could be collected|ranking failed)/i;
  for (const [index, warning] of result.warnings.entries()) {
    if (!handled.test(warning)) notices.push({ id: `warning-${index}`, tone: "info", title: "Analysis note", detail: warning });
  }
  return notices;
}

// ── Source summaries for the query inspector and sidebar ───────────────────

export type SourceStatus = "healthy" | "unreachable" | "failed" | "unknown";

/** Connection status of a source: a failure in this run wins, then live health, otherwise unknown. */
export function sourceStatus(name: string, failures: Record<string, string>, health: { name: string; healthy: boolean }[] | null): SourceStatus {
  if (name in failures) return "failed";
  const entry = health?.find((h) => h.name === name);
  if (!entry) return "unknown";
  return entry.healthy ? "healthy" : "unreachable";
}
