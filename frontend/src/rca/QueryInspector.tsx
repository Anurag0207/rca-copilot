/**
 * Developer view of what each source was asked: collapsed by default, with a formatted or compact, wrappable,
 * copyable query. Nothing here is specific to Elasticsearch or MongoDB: any connector's query_used payload renders.
 */

import React, { useMemo, useState } from "react";
import type { EvidenceSummary } from "../api/client";
import { sourceStatus, type SourceStatus, type Tone } from "./derive";
import { tokenizeJson } from "./highlight";
import { Badge, CodeBlock, CopyButton, Dot } from "./ui";
import { useWorkspace } from "./WorkspaceContext";

const STATUS: Record<SourceStatus, { label: string; tone: Tone }> = {
  healthy: { label: "Connected", tone: "ok" },
  unreachable: { label: "Unreachable", tone: "error" },
  failed: { label: "Failed this run", tone: "error" },
  unknown: { label: "Status unknown", tone: "neutral" },
};

/** Collapse a pretty-printed JSON query to one line; non-JSON text is returned unchanged. */
export function compactQuery(text: string): string {
  try {
    return JSON.stringify(JSON.parse(text));
  } catch {
    return text;
  }
}

export default function QueryInspector(): React.JSX.Element {
  const { result } = useWorkspace();
  return (
    <div className="rw-stack">
      <p className="rw-hint">The exact query each source ran, kept here for transparency and debugging. The collect stage plans one query per source; the correlate stage is deterministic.</p>
      <div>
        {result.evidence.map((summary) => <SourceCard key={summary.source} summary={summary} />)}
        {Object.entries(result.source_failures)
          .filter(([name]) => !result.evidence.some((e) => e.source === name))
          .map(([name, why]) => (
            <div key={name} className="rw-banner" data-tone="error" role="alert" style={{ marginTop: "var(--s2)" }}>
              <div className="rw-banner-body"><strong className="rw-banner-title">{name} did not run a query</strong><span>{why}</span></div>
            </div>
          ))}
      </div>
    </div>
  );
}

function SourceCard({ summary }: { summary: EvidenceSummary }): React.JSX.Element {
  const { result, health, namer, state, dispatch } = useWorkspace();
  const [compact, setCompact] = useState(false);
  const [wrap, setWrap] = useState(false);
  const status = sourceStatus(summary.source, result.source_failures, health);
  const failure = result.source_failures[summary.source];
  const text = useMemo(() => (compact ? compactQuery(summary.query_used) : summary.query_used), [compact, summary.query_used]);
  const tokens = useMemo(() => tokenizeJson(text), [text]);
  const open = state.sourceOpen[summary.source] ?? false;

  return (
    <details
      className="rw-source"
      open={open}
      onToggle={(event) => {
        const next = (event.currentTarget as HTMLDetailsElement).open;
        if (next !== open) dispatch({ type: "setSourceOpen", source: summary.source, open: next });
      }}
    >
      <summary>
        <Dot tone={STATUS[status].tone} />
        <strong>{namer.source(summary.source)}</strong>
        {namer.type(summary.source_type, summary.source) !== namer.source(summary.source) && <Badge>{namer.type(summary.source_type, summary.source)}</Badge>}
        <Badge tone={STATUS[status].tone}>{STATUS[status].label}</Badge>
        <span className="rw-muted rw-num" style={{ marginLeft: "auto" }}>{summary.record_count.toLocaleString("en-US")} records · {summary.elapsed_ms}ms</span>
      </summary>
      <div className="rw-source-body">
        <div className="rw-kv">
          <span>Purpose <strong>{summary.planned_by === "llm" ? "Collect evidence for the service and window (query planned by the language model)" : "Collect evidence for the service and window (fallback default query)"}</strong></span>
        </div>
        <div className="rw-kv">
          <span>Duration <strong>{summary.elapsed_ms}ms</strong></span>
          <span>Records <strong>{summary.record_count.toLocaleString("en-US")}</strong></span>
          {summary.truncated && <Badge tone="warn">Truncated at the row cap</Badge>}
        </div>
        {summary.plan_note && <p className="rw-hint">Planner note: {summary.plan_note}</p>}
        {failure && <p className="rw-error-text" role="alert">Error: {failure}</p>}
        <div style={{ display: "flex", gap: "var(--s2)", justifyContent: "flex-end", flexWrap: "wrap" }}>
          <button type="button" className="rw-btn rw-btn-sm" aria-pressed={compact} onClick={() => setCompact((v) => !v)}>{compact ? "Formatted" : "Compact"}</button>
          <button type="button" className="rw-btn rw-btn-sm" aria-pressed={wrap} onClick={() => setWrap((v) => !v)}>Wrap lines</button>
          <CopyButton text={text} label="Copy query" />
        </div>
        <CodeBlock tokens={tokens} label={`Query used for ${summary.source}`} wrap={wrap || compact} />
      </div>
    </details>
  );
}
