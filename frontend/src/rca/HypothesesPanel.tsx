/**
 * Ranked hypotheses: compact rows, the lead marked by a thin accent edge. Only facts derivable from the cited evidence
 * are shown. A hypothesis is a suspected cause to verify, never a confirmed root cause.
 */

import React, { memo, useId } from "react";
import type { Hypothesis } from "../api/client";
import { extractValueChanges, hypothesisFacts, severityOf, type ValueChange } from "./derive";
import { clock } from "./format";
import { Badge } from "./ui";
import { useWorkspace } from "./WorkspaceContext";

const SUPPORTING_PREVIEW = 6;

export default function HypothesesPanel(): React.JSX.Element {
  const { result } = useWorkspace();
  return (
    <div className="rw-stack">
      <p className="rw-note">
        <span aria-hidden="true">ⓘ</span>
        <span>Confidence is reported by the language model and is not a calibrated probability. These are suspected causes to verify, not confirmed root causes.</span>
      </p>
      <div className="rw-hyp-list">
        {result.hypotheses.map((hypothesis, index) => <HypothesisRow key={hypothesis.rank} hypothesis={hypothesis} lead={index === 0} />)}
      </div>
    </div>
  );
}

export function ChangeDiff({ change, when, large }: { change: ValueChange; when?: string; large?: boolean }): React.JSX.Element {
  return (
    <div className={large ? "rp-change" : "rw-change"} role="group" aria-label={`Configuration change: ${change.key} from ${change.from} to ${change.to}`}>
      <span className="rw-change-key">{change.key}</span>
      <div className="rw-change-values">
        <span className="rw-change-from">{change.from}</span>
        <span className="rw-change-arrow" aria-hidden="true">→</span>
        <span className="rw-change-to">{change.to}</span>
        {when && <span className="rw-change-when">{when}</span>}
      </div>
    </div>
  );
}

const HypothesisRow = memo(function HypothesisRow({ hypothesis, lead }: { hypothesis: Hypothesis; lead: boolean }): React.JSX.Element {
  const { result, namer, state, dispatch } = useWorkspace();
  const open = state.hypothesisOpen[hypothesis.rank] ?? lead;
  const bodyId = useId();
  const facts = hypothesisFacts(hypothesis, result.cited_records);
  const percent = Math.round(hypothesis.confidence * 100);
  const changes = facts.trigger ? extractValueChanges(facts.trigger.message) : [];
  const ids = hypothesis.supporting_evidence_ids;

  return (
    <article className="rw-hyp" data-lead={lead ? "true" : undefined} aria-label={`Hypothesis ${hypothesis.rank}: ${hypothesis.title}`}>
      <button type="button" className="rw-hyp-head" aria-expanded={open} aria-controls={bodyId} onClick={() => dispatch({ type: "toggleHypothesis", rank: hypothesis.rank, open: !open })}>
        <span className="rw-hyp-rank">#{hypothesis.rank}</span>
        <span>
          <span className="rw-hyp-title">{hypothesis.title}</span>
          <span className="rw-hyp-sub">{lead ? "Top-ranked hypothesis · suspected, not verified" : `${ids.length} supporting ${ids.length === 1 ? "record" : "records"}`}</span>
        </span>
        <span className="rw-conf" title="Model-reported confidence, not a calibrated probability">
          <span className="rw-conf-track" aria-hidden="true"><span className="rw-conf-fill" style={{ width: `${percent}%` }} /></span>
          <span className="rw-conf-value">{percent}%</span>
        </span>
        <span className="rw-muted" aria-hidden="true">{open ? "▾" : "▸"}</span>
      </button>

      {open && (
        <div className="rw-hyp-body" id={bodyId}>
          <p className="rw-hyp-desc">{hypothesis.description}</p>

          {changes.length > 0 && facts.trigger && changes.slice(0, 2).map((change) => (
            <ChangeDiff key={change.key} change={change} when={`${clock(facts.trigger!.timestamp)} UTC`} />
          ))}
          {changes.length === 0 && facts.trigger && (
            <p className="rw-hint"><strong style={{ color: "var(--text)", fontWeight: 500 }}>Key change</strong> · {clock(facts.trigger.timestamp)} UTC · {facts.trigger.message}</p>
          )}

          <div className="rw-hyp-facts">
            <span><strong>{ids.length}</strong> supporting {ids.length === 1 ? "record" : "records"}</span>
            {facts.symptomCount > 0 && facts.firstSymptom && <span><strong>{facts.symptomCount}</strong> error or warning {facts.symptomCount === 1 ? "record" : "records"}, first at {clock(facts.firstSymptom.timestamp)} UTC</span>}
            {facts.missing > 0 && <span>{facts.missing} not returned by the API</span>}
          </div>

          <div style={{ display: "flex", gap: "var(--s4)", flexWrap: "wrap", alignItems: "center" }}>
            <button type="button" className="rw-btn-quiet" onClick={() => dispatch({ type: "showEvidenceFor", rank: hypothesis.rank })}>View all in Evidence explorer →</button>
            {facts.tags.map((tag) => <Badge key={tag.key} tone={tag.tone}>{tag.label}{tag.count > 1 ? ` · ${tag.count}` : ""}</Badge>)}
          </div>

          <details className="rw-disclosure">
            <summary>Supporting evidence ({ids.length})</summary>
            <div className="rw-compact-list">
              {ids.slice(0, SUPPORTING_PREVIEW).map((id) => {
                const record = result.cited_records[id];
                const selected = state.selection?.kind === "record" && state.selection.id === id;
                const severity = record ? severityOf(record) : "none";
                return (
                  <div key={id} className="rw-compact-row rw-row" data-selected={selected ? "true" : undefined}>
                    <button type="button" className="rw-btn-link" aria-pressed={selected} onClick={() => dispatch({ type: "select", selection: selected ? null : { kind: "record", id } })} title="Trace this record in the timeline and sidebar">{namer.id(id)}</button>
                    <span className="rw-etime">{record ? clock(record.timestamp) : "—"}</span>
                    <span className="rw-dot" data-tone={severity === "error" ? "error" : severity === "warn" ? "warn" : undefined} aria-label={severity === "none" ? undefined : severity} />
                    <span className="rw-compact-msg" title={record?.message}>{record ? record.message : "record not returned"}</span>
                  </div>
                );
              })}
              {ids.length > SUPPORTING_PREVIEW && (
                <button type="button" className="rw-btn-quiet" style={{ marginTop: "var(--s2)" }} onClick={() => dispatch({ type: "showEvidenceFor", rank: hypothesis.rank })}>
                  + {ids.length - SUPPORTING_PREVIEW} more in the Evidence explorer
                </button>
              )}
            </div>
          </details>
        </div>
      )}
    </article>
  );
});
