/**
 * One sidebar panel with three sections: the current selection (or, when nothing is selected, the key moments of
 * the incident), data source health, and analysis metadata. The incident itself is described once, in the header.
 */

import React, { useMemo } from "react";
import { EVENT_STYLES, eventCategory, keyMoments, recordCategory, severityOf, severityTone, sourceStatus, type Tone } from "./derive";
import { clock, describeCompletion, formatSeconds, offsetLabel } from "./format";
import { tokenizeLog } from "./highlight";
import { Badge, CopyButton, Dot } from "./ui";
import { useWorkspace } from "./WorkspaceContext";

export default function ContextSidebar(): React.JSX.Element {
  const { state } = useWorkspace();
  return (
    <section className="rw-panel rw-side" aria-label="Investigation context">
      {state.selection ? <SelectionSection /> : <KeyMomentsSection />}
      <SourcesSection />
      <AnalysisSection />
    </section>
  );
}

function KeyMomentsSection(): React.JSX.Element {
  const { result, dispatch, namer, scrollToTimeline } = useWorkspace();
  const moments = useMemo(() => keyMoments(result), [result]);
  return (
    <div className="rw-side-section">
      <h2 className="rw-side-title">Key moments</h2>
      {moments.length === 0 ? <p className="rw-hint">No timeline events were found for this window.</p> : (
        <div>
          {moments.map(({ index, event, category }) => {
            const style = EVENT_STYLES[category];
            return (
              <button key={index} type="button" className="rw-moment" onClick={() => { dispatch({ type: "select", selection: { kind: "event", index } }); scrollToTimeline(); }} title="Select this event in the timeline">
                <span className="rw-moment-time">{clock(event.timestamp).slice(0, 5)}</span>
                <span className="rw-dot" style={{ background: style.color, marginTop: 5 }} aria-hidden="true" />
                <span className="rw-moment-text"><span className="rw-moment-kind">{style.label} · {namer.source(event.source)}</span><br />{event.description.length > 96 ? `${event.description.slice(0, 95)}…` : event.description}</span>
              </button>
            );
          })}
        </div>
      )}
      <p className="rw-hint">Chosen by category and time only. Select one to trace it. A change before an anomaly is not necessarily its cause.</p>
    </div>
  );
}

function SelectionSection(): React.JSX.Element {
  const { result, state, dispatch, citations, namer, scrollToTimeline } = useWorkspace();
  const { selection } = state;
  const timeline = useMemo(() => result.correlation?.timeline ?? [], [result.correlation]);

  const body = useMemo(() => {
    if (!selection) return null;
    if (selection.kind === "event") {
      const event = timeline[selection.index];
      if (!event) return null;
      const records = event.record_ids.map((id) => result.cited_records[id]).filter(Boolean);
      const ranks = [...new Set(event.record_ids.flatMap((id) => citations.recordHypotheses.get(id) ?? []))].sort((a, b) => a - b);
      return { kind: "event" as const, event, category: EVENT_STYLES[eventCategory(event)], records, ranks };
    }
    const record = result.cited_records[selection.id];
    if (!record) return null;
    return { kind: "record" as const, record, ranks: citations.recordHypotheses.get(record.id) ?? [], events: citations.recordEvents.get(record.id) ?? [] };
  }, [selection, timeline, result.cited_records, citations]);

  return (
    <div className="rw-side-section" aria-label="Selection">
      <h2 className="rw-side-title">
        Selection
        <button type="button" className="rw-btn rw-btn-sm rw-btn-ghost" style={{ marginLeft: "auto" }} onClick={() => dispatch({ type: "select", selection: null })}>Clear</button>
      </h2>
      {!body && <p className="rw-hint">That selection is not part of this analysis.</p>}

      {body?.kind === "event" && (
        <>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <Badge tone={body.category.tone}>{body.category.label}</Badge>
            <Badge>{namer.source(body.event.source)}</Badge>
          </div>
          <p className="rw-mono">{clock(body.event.timestamp)} UTC {offsetLabel(body.event.offset_seconds) && <span className="rw-muted">({offsetLabel(body.event.offset_seconds)})</span>}</p>
          <p style={{ overflowWrap: "anywhere" }}>{body.event.description}</p>
          <span className="rw-label">Evidence records ({body.records.length})</span>
          {body.records.length === 0 ? <p className="rw-hint">This event does not reference returned records.</p> : (
            <ul className="rw-side-list">
              {body.records.map((record) => (
                <li key={record.id}>
                  <button type="button" className="rw-btn-link" onClick={() => dispatch({ type: "select", selection: { kind: "record", id: record.id } })}>{namer.id(record.id)}</button>
                  <span className="rw-hint">{record.message.slice(0, 80)}</span>
                </li>
              ))}
            </ul>
          )}
          <span className="rw-label">Cited by hypotheses</span>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{body.ranks.length ? body.ranks.map((rank) => <Badge key={rank} tone="accent">#{rank}</Badge>) : <span className="rw-hint">Not cited by any ranked hypothesis.</span>}</div>
        </>
      )}

      {body?.kind === "record" && (
        <>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {severityOf(body.record) !== "none" && <Badge tone={severityTone(severityOf(body.record))}>{severityOf(body.record).toUpperCase()}</Badge>}
            <Badge tone={recordCategory(body.record).tone}>{recordCategory(body.record).label}</Badge>
            <Badge>{namer.source(body.record.source)}</Badge>
          </div>
          <p className="rw-mono">{clock(body.record.timestamp)} UTC · {namer.id(body.record.id)}</p>
          <p className="rw-mono" style={{ overflowWrap: "anywhere" }}>
            {tokenizeLog(body.record.message).map((t, i) => (t.kind === "plain" ? t.text : <span key={i} className={`tok-${t.kind}`}>{t.text}</span>))}
          </p>
          <span className="rw-label">Cited by hypotheses</span>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{body.ranks.length ? body.ranks.map((rank) => <Badge key={rank} tone="accent">#{rank}</Badge>) : <span className="rw-hint">Not cited by any ranked hypothesis.</span>}</div>
          <span className="rw-label">Timeline events ({body.events.length})</span>
          {body.events.length === 0 ? <p className="rw-hint">No timeline event references this record.</p> : (
            <ul className="rw-side-list">
              {body.events.map((index) => (
                <li key={index}>
                  <button type="button" className="rw-btn-link" onClick={() => { dispatch({ type: "select", selection: { kind: "event", index } }); scrollToTimeline(); }}>{clock(timeline[index].timestamp)}</button>
                  <span className="rw-hint">{timeline[index].description.slice(0, 80)}</span>
                </li>
              ))}
            </ul>
          )}
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button type="button" className="rw-btn rw-btn-sm" onClick={() => dispatch({ type: "drawer", id: body.record.id })}>Open details</button>
            <button type="button" className="rw-btn rw-btn-sm" onClick={() => dispatch({ type: "tab", tab: "evidence" })}>Evidence explorer</button>
            <CopyButton text={body.record.message} label="Copy message" />
          </div>
        </>
      )}
    </div>
  );
}

function SourcesSection(): React.JSX.Element {
  const { result, health, namer } = useWorkspace();
  return (
    <div className="rw-side-section">
      <h2 className="rw-side-title">Data sources</h2>
      <ul className="rw-side-list">
        {result.evidence.map((summary) => {
          const status = sourceStatus(summary.source, result.source_failures, health);
          const tone: Tone = status === "healthy" ? "ok" : status === "unknown" ? "neutral" : "error";
          return (
            <li key={summary.source} style={{ alignItems: "center" }}>
              <Dot tone={tone} />
              <span style={{ flex: 1 }}>{namer.source(summary.source)}{namer.type(summary.source_type, summary.source) !== namer.source(summary.source) && <span className="rw-muted"> {namer.type(summary.source_type, summary.source)}</span>}</span>
              <span className="rw-muted rw-num">{summary.record_count.toLocaleString("en-US")}</span>
            </li>
          );
        })}
        {Object.entries(result.source_failures).map(([name, why]) => (
          <li key={`fail-${name}`}><Dot tone="error" /><span><strong>{namer.source(name)}</strong> <span className="rw-error-text">failed</span><br /><span className="rw-hint">{why}</span></span></li>
        ))}
      </ul>
    </div>
  );
}

function AnalysisSection(): React.JSX.Element {
  const { result } = useWorkspace();
  const stages = (["collect", "correlate", "rank"] as const).filter((stage) => stage in result.timings_ms);
  const completed = result.completed_at ? describeCompletion(result.completed_at) : null;
  return (
    <div className="rw-side-section">
      <h2 className="rw-side-title">Analysis</h2>
      <dl className="rw-def">
        {completed && (<><dt>Completed</dt><dd title={result.completed_at ?? undefined}>{completed.label}</dd></>)}
        {stages.map((stage) => (<React.Fragment key={stage}><dt style={{ textTransform: "capitalize" }}>{stage}</dt><dd>{formatSeconds(result.timings_ms[stage])}</dd></React.Fragment>))}
      </dl>
      <details className="rw-disclosure">
        <summary>How this was produced</summary>
        <p className="rw-hint" style={{ marginTop: "var(--s2)" }}>Collect uses language-model-planned source queries. Correlate is deterministic. Rank uses the language model and must cite real evidence. Confidence is model-reported and not calibrated.</p>
      </details>
    </div>
  );
}
