/**
 * Presentation mode: the same investigation data, composed for a screenshot, screen recording or live demo.
 * It shows the headline, the metrics, a read-only timeline, the most likely explanation with its before-and-after
 * change, and a few supporting records. Debugging controls and low-level metadata stay in Investigation mode.
 * Nothing here is invented: every sentence is derived from the analysis result.
 */

import React, { useMemo, useState } from "react";
import { ANOMALY_CATEGORIES, deriveOverview, eventCategory, extractValueChanges, hypothesisFacts, severityOf } from "./derive";
import { clock, formatWindow, hhmm, incidentTitle } from "./format";
import { ChangeDiff } from "./HypothesesPanel";
import { StatStrip, CompletionMeta } from "./SummaryPanel";
import Timeline from "./Timeline";
import { Panel } from "./ui";
import type { ResultOrigin } from "./useAnalysis";
import { useWorkspace } from "./WorkspaceContext";

const EVIDENCE_SHOWN = 3;

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

export default function PresentationView({ origin }: { origin: ResultOrigin }): React.JSX.Element {
  const { result, namer, state, dispatch, linkedEvents } = useWorkspace();
  const { incident, correlation, hypotheses } = result;
  const metrics = useMemo(() => deriveOverview(result, namer), [result, namer]);
  const lead = hypotheses[0];
  const facts = lead ? hypothesisFacts(lead, result.cited_records) : null;
  const change = facts?.trigger ? extractValueChanges(facts.trigger.message)[0] : undefined;

  const lede = useMemo(() => {
    const parts: string[] = [];
    const anomalies = correlation?.timeline.filter((e) => ANOMALY_CATEGORIES.has(eventCategory(e))).length ?? 0;
    const sources = new Set(correlation?.timeline.map((e) => e.source) ?? []).size;
    const first = correlation?.first_anomaly_at ? Date.parse(correlation.first_anomaly_at) : null;
    if (anomalies > 0 && first !== null) {
      const minutes = Math.round((first - Date.parse(incident.start)) / 60_000);
      const offset = minutes === 0 ? "as the incident window opened" : minutes > 0 ? `${plural(minutes, "minute")} into the incident window` : `${plural(-minutes, "minute")} before the incident window`;
      parts.push(`The first anomaly was detected at ${hhmm(first)} UTC, ${offset}. ${plural(anomalies, "anomaly", "anomalies")} in total across ${plural(sources, "source")}.`);
    } else {
      parts.push("No anomalies were detected in this window.");
    }
    return parts.join(" ");
  }, [correlation, incident.start]);

  const [showAll, setShowAll] = useState(false);
  const { preview, all } = useMemo(() => {
    if (!lead) return { preview: [], all: [] };
    const cited = lead.supporting_evidence_ids
      .map((id) => result.cited_records[id])
      .filter(Boolean)
      .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
    const errors = cited.filter((record) => severityOf(record) === "error");
    return { preview: (errors.length ? errors : cited).slice(0, EVIDENCE_SHOWN), all: cited };
  }, [lead, result.cited_records]);
  const evidence = showAll ? all : preview;

  return (
    <div className="rp-root">
      <header className="rp-hero">
        <span className="rw-eyebrow">Incident investigation</span>
        <h2 className="rp-title">{incidentTitle(incident.symptom, incident.service, 160)}</h2>
        <div className="rw-meta">
          <span><strong>{incident.service}</strong></span>
          <span className="rw-sep">{formatWindow(incident.start, incident.end)}</span>
          <CompletionMeta result={result} origin={origin} />
        </div>
        <p className="rp-lede">{lede}</p>
      </header>

      <div className="rw-panel"><StatStrip metrics={metrics} className="rp-stats" /></div>

      {correlation && (
        <section className="rp-section" aria-label="Incident timeline">
          <Panel title="Incident timeline" subtitle="UTC">
            <Timeline report={correlation} sources={result.evidence.map((e) => e.source)} namer={namer} investigation={state} dispatch={dispatch} linkedEvents={linkedEvents} readOnly />
          </Panel>
        </section>
      )}

      {lead && facts ? (
        <section className="rp-section" aria-label="Most likely explanation">
          <span className="rw-eyebrow">Most likely explanation · suspected, not verified</span>
          <div className="rp-answer">
            <div className="rw-stack" style={{ gap: "var(--s3)" }}>
              <h2>{lead.title}</h2>
              <div className="rp-conf" title="Model-reported confidence, not a calibrated probability">
                <span className="rw-conf-track" aria-hidden="true"><span className="rw-conf-fill" style={{ width: `${Math.round(lead.confidence * 100)}%`, background: "var(--accent-text)" }} /></span>
                <span><strong style={{ color: "var(--text)", fontWeight: 600 }}>{Math.round(lead.confidence * 100)}%</strong> model-reported confidence</span>
              </div>
              <p>{lead.description}</p>
              {evidence.length > 0 && (
                <div className="rw-stack" style={{ gap: "var(--s2)" }}>
                  <span className="rw-label">Supporting evidence</span>
                  <div className="rp-evidence">
                    {evidence.map((record) => (
                      <div key={record.id} className="rp-evidence-row">
                        <span className="rw-etime">{clock(record.timestamp)}</span>
                        <span className="rw-mono" style={{ overflowWrap: "anywhere" }}>{record.message}</span>
                      </div>
                    ))}
                  </div>
                  {all.length > preview.length && (
                    <button type="button" className="rw-btn rw-btn-ghost rw-btn-sm rp-more" aria-expanded={showAll} onClick={() => setShowAll((v) => !v)}>
                      {showAll ? `Show fewer` : `Show all ${all.length}`}
                    </button>
                  )}
                </div>
              )}
            </div>
            <div className="rw-stack" style={{ gap: "var(--s3)" }}>
              {change && facts.trigger ? (
                <>
                  <span className="rw-label">Configuration change</span>
                  <ChangeDiff change={change} when={`${clock(facts.trigger.timestamp)} UTC`} large />
                </>
              ) : facts.trigger ? (
                <>
                  <span className="rw-label">Key change</span>
                  <p className="rw-hint">{clock(facts.trigger.timestamp)} UTC · {facts.trigger.message}</p>
                </>
              ) : null}
              <p className="rw-hint">{plural(lead.supporting_evidence_ids.length, "supporting record")} cited. Confidence is reported by the language model and is not a calibrated probability.</p>
            </div>
          </div>
          {hypotheses.length > 1 && (
            <div className="rp-also">
              <span className="rw-label">Other hypotheses (lower confidence)</span>
              <span className="rw-hint">Model-ranked and not verified. Some may describe symptoms rather than causes; see Investigation mode for their evidence.</span>
              {hypotheses.slice(1, 5).map((h) => <span key={h.rank}>#{h.rank} {h.title} · {Math.round(h.confidence * 100)}%</span>)}
              {hypotheses.length > 5 && <span>+ {hypotheses.length - 5} more in Investigation mode</span>}
            </div>
          )}
        </section>
      ) : (
        <Panel title="No explanation available">
          <p className="rw-hint">This analysis produced no evidence-backed hypotheses. Switch to Investigation mode to see the evidence and timeline.</p>
        </Panel>
      )}
    </div>
  );
}
