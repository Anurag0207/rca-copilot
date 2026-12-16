/** Markdown export of an analysis: summary, ranked causes with cited evidence, timeline, timings. */

import type { RCAResult } from "../api/client";
import { eventCategory, EVENT_STYLES } from "./derive";
import { IDENTITY_NAMER, type DisplayNamer } from "./displayNames";
import { clock, formatSeconds, formatWindow, offsetLabel } from "./format";

const CALIBRATION_NOTE = "Confidence is reported by the language model and is not a calibrated probability. Hypotheses are not confirmed root causes.";

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function buildMarkdownReport(result: RCAResult, namer: DisplayNamer = IDENTITY_NAMER): string {
  const { incident } = result;
  const lines: string[] = [
    `# Root cause analysis: ${incident.service}`,
    "",
    `- **Window:** ${formatWindow(incident.start, incident.end)}`,
    ...(incident.symptom ? [`- **Symptom:** ${oneLine(incident.symptom)}`] : []),
    "",
    "## Ranked root causes",
    "",
    `_${CALIBRATION_NOTE}_`,
    "",
  ];

  if (result.hypotheses.length === 0) lines.push("No evidence-backed hypotheses were produced.", "");
  for (const hypothesis of result.hypotheses) {
    lines.push(`### #${hypothesis.rank} ${hypothesis.title} (model-reported confidence ${(hypothesis.confidence * 100).toFixed(0)}%)`, "", oneLine(hypothesis.description), "", "Cited evidence:");
    for (const id of hypothesis.supporting_evidence_ids) {
      const record = result.cited_records[id];
      lines.push(record ? `- \`${namer.id(id)}\` ${clock(record.timestamp)} ${record.level ? `${record.level.toUpperCase()} ` : ""}${oneLine(record.message)}` : `- \`${namer.id(id)}\` (record not returned)`);
    }
    lines.push("");
  }

  if (result.correlation) {
    lines.push("## Timeline", "", "Times are UTC. Offsets are relative to the first detected anomaly. Proximity in time does not establish causation.", "");
    for (const event of result.correlation.timeline) {
      const offset = offsetLabel(event.offset_seconds);
      lines.push(`- ${clock(event.timestamp)}${offset ? ` (${offset})` : ""} · ${namer.source(event.source)} · ${EVENT_STYLES[eventCategory(event)].label}: ${oneLine(event.description)}`);
    }
    lines.push("");
  }

  const timings = Object.entries(result.timings_ms).map(([stage, ms]) => `${stage} ${formatSeconds(ms)}`);
  if (timings.length) lines.push("## Timings", "", timings.join(" · "), "");
  if (result.warnings.length || Object.keys(result.source_failures).length) {
    lines.push("## Warnings", "");
    for (const [name, why] of Object.entries(result.source_failures)) lines.push(`- ${namer.source(name)} failed: ${oneLine(why)}`);
    for (const warning of result.warnings) lines.push(`- ${oneLine(warning)}`);
    lines.push("");
  }
  return lines.join("\n");
}

export function reportFilename(result: RCAResult): string {
  const slug = result.incident.service.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "incident";
  return `rca-${slug}-${new Date(result.incident.start).toISOString().slice(0, 16).replace(/[-:T]/g, "")}.md`;
}
