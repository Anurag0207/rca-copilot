/** Incident header: what happened, when, how fresh the result is, and the four metrics that matter. */

import React from "react";
import type { RCAResult } from "../api/client";
import type { OverviewMetric } from "./derive";
import { describeCompletion, formatSeconds, formatWindow, incidentTitle } from "./format";
import { Badge } from "./ui";
import type { ResultOrigin } from "./useAnalysis";

interface SummaryPanelProps {
  result: RCAResult;
  origin: ResultOrigin;
  metrics: OverviewMetric[];
  running: boolean;
  /** Omit both to hide the actions (Presentation mode). */
  onEdit?: () => void;
  onRerun?: () => void;
}

export function StatStrip({ metrics, className }: { metrics: OverviewMetric[]; className?: string }): React.JSX.Element {
  return (
    <div className={`rw-stats ${className ?? ""}`} role="list" aria-label="Incident metrics">
      {metrics.filter((m) => m.primary).map((metric) => (
        <div key={metric.id} className="rw-stat" role="listitem" data-tone={metric.tone}>
          <span className="rw-stat-label">{metric.label}</span>
          <span className="rw-stat-value">{metric.value}</span>
          {metric.detail && <span className="rw-stat-detail" title={metric.detail}>{metric.detail}</span>}
        </div>
      ))}
    </div>
  );
}

export function CompletionMeta({ result, origin }: { result: RCAResult; origin: ResultOrigin }): React.JSX.Element | null {
  if (!result.completed_at) return null;
  const { label, ago } = describeCompletion(result.completed_at);
  return (
    <>
      <span className="rw-sep" title={result.completed_at}>Analysed <strong>{label}</strong>{ago && ` (${ago})`}</span>
      {origin === "saved"
        ? <Badge tone="neutral" title="Loaded from the saved analysis. It was not re-run, and it shows the original completion time.">Saved result</Badge>
        : <Badge tone="ok" title="Produced by the analysis you just ran.">New analysis</Badge>}
    </>
  );
}

export default function SummaryPanel({ result, origin, metrics, running, onEdit, onRerun }: SummaryPanelProps): React.JSX.Element {
  const { incident } = result;
  const secondary = metrics.filter((m) => !m.primary);
  const stages = (["collect", "correlate", "rank"] as const).filter((stage) => stage in result.timings_ms);
  return (
    <section className="rw-panel" aria-label="Incident">
      <div className="rw-summary-top">
        <div className="rw-summary-main">
          <span className="rw-eyebrow">Incident investigation</span>
          <h2 className="rw-title">{incidentTitle(incident.symptom, incident.service)}</h2>
          <div className="rw-meta">
            <span><strong>{incident.service}</strong></span>
            <span className="rw-sep">{formatWindow(incident.start, incident.end)}</span>
            <CompletionMeta result={result} origin={origin} />
          </div>
        </div>
        {(onEdit || onRerun) && (
          <div className="rw-summary-actions">
            {onEdit && <button type="button" className="rw-btn" onClick={onEdit}>Edit</button>}
            {onRerun && <button type="button" className="rw-btn rw-btn-primary" onClick={onRerun} disabled={running} title="Run a new analysis with the same incident">Re-run analysis</button>}
          </div>
        )}
      </div>
      <StatStrip metrics={metrics} />
      <div className="rw-footnote">
        {secondary.map((metric) => <span key={metric.id}>{metric.label} <strong>{metric.value}</strong></span>)}
        {stages.length > 0 && <span>{stages.map((stage) => `${stage[0].toUpperCase()}${stage.slice(1)} ${formatSeconds(result.timings_ms[stage])}`).join(" · ")}</span>}
      </div>
    </section>
  );
}
