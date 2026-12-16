/** Searchable, filterable table of the evidence records the analysis cited, with a details drawer for any record. */

import React, { memo, useEffect, useMemo, useState } from "react";
import type { EvidenceRecord } from "../api/client";
import { recordCategory, severityOf, severityTone } from "./derive";
import { clock } from "./format";
import { tokenizeLog } from "./highlight";
import { filterRecords } from "./investigation";
import { Badge, CopyButton } from "./ui";
import { useWorkspace } from "./WorkspaceContext";

const PAGE_SIZE = 50;
const SEVERITY_ORDER = ["error", "warn", "info", "debug", "none"];

export default function EvidenceExplorer(): React.JSX.Element {
  const { result, records, state, dispatch, citations, namer } = useWorkspace();
  const filters = state.evidenceFilters;
  const [limit, setLimit] = useState(PAGE_SIZE);

  const sources = useMemo(() => [...new Set(records.map((r) => r.source))], [records]);
  const severities = useMemo(() => SEVERITY_ORDER.filter((level) => records.some((r) => severityOf(r) === level)), [records]);
  const visible = useMemo(() => filterRecords(records, filters, citations.recordHypotheses), [records, filters, citations]);
  const collected = result.evidence.reduce((sum, e) => sum + e.record_count, 0);
  const active = filters.query || filters.sources.length || filters.severities.length || filters.hypothesis !== null;

  useEffect(() => setLimit(PAGE_SIZE), [filters]);

  useEffect(() => {
    if (state.selection?.kind !== "record") return;
    document.getElementById(`ev-row-${state.selection.id}`)?.scrollIntoView({ block: "nearest" });
  }, [state.selection]);

  const toggle = (list: string[], value: string): string[] => (list.includes(value) ? list.filter((item) => item !== value) : [...list, value]);

  return (
    <div className="rw-stack">
      <div className="rw-ev-toolbar" role="search">
        <input
          className="rw-input"
          style={{ flex: "1 1 220px", maxWidth: 380 }}
          type="search"
          value={filters.query}
          onChange={(e) => dispatch({ type: "filterEvidence", patch: { query: e.target.value } })}
          placeholder="Search message, source or id"
          aria-label="Search evidence"
        />
        {sources.length > 1 && sources.map((source) => (
          <button key={source} type="button" className="rw-chip" aria-pressed={filters.sources.length === 0 || filters.sources.includes(source)} onClick={() => dispatch({ type: "filterEvidence", patch: { sources: toggle(filters.sources, source) } })}>
            {namer.source(source)}
          </button>
        ))}
        {severities.map((level) => (
          <button key={level} type="button" className="rw-chip" aria-pressed={filters.severities.length === 0 || filters.severities.includes(level)} onClick={() => dispatch({ type: "filterEvidence", patch: { severities: toggle(filters.severities, level) } })}>
            {level === "none" ? "No severity" : level.toUpperCase()}
          </button>
        ))}
        {filters.hypothesis !== null && <Badge tone="accent">Cited by #{filters.hypothesis}</Badge>}
        {active ? <button type="button" className="rw-btn rw-btn-sm" onClick={() => dispatch({ type: "clearEvidenceFilters" })}>Clear filters</button> : null}
      </div>

      <p className="rw-hint" role="status">
        Showing {Math.min(visible.length, limit)} of {visible.length} cited {visible.length === 1 ? "record" : "records"}
        {records.length !== visible.length ? ` (${records.length} cited in total)` : ""}. The analysis collected {collected.toLocaleString("en-US")} records and returns the ones it cited.
      </p>

      {visible.length === 0 ? (
        <p className="rw-hint">No cited records match these filters.</p>
      ) : (
        <div className="rw-etable" role="table" aria-label="Cited evidence records">
          <div className="rw-erow" data-head role="row">
            <span role="columnheader">Time</span><span role="columnheader">Source</span><span role="columnheader">Level</span><span role="columnheader">Message</span><span role="columnheader" style={{ textAlign: "right" }}>Actions</span>
          </div>
          {visible.slice(0, limit).map((record) => <EvidenceRow key={record.id} record={record} />)}
        </div>
      )}
      {visible.length > limit && <button type="button" className="rw-btn" onClick={() => setLimit((n) => n + PAGE_SIZE)}>Show {Math.min(PAGE_SIZE, visible.length - limit)} more</button>}
    </div>
  );
}

const EvidenceRow = memo(function EvidenceRow({ record }: { record: EvidenceRecord }): React.JSX.Element {
  const { state, dispatch, citations, linkedRecords, namer } = useWorkspace();
  const [open, setOpen] = useState(false);
  const selected = state.selection?.kind === "record" && state.selection.id === record.id;
  const linked = linkedRecords.has(record.id) && !selected;
  const severity = severityOf(record);
  const category = recordCategory(record);
  const cited = citations.recordHypotheses.get(record.id) ?? [];
  const messageTokens = useMemo(() => tokenizeLog(record.message), [record.message]);

  return (
    <div
      id={`ev-row-${record.id}`}
      className="rw-erow rw-row"
      role="row"
      data-open={open ? "true" : undefined}
      data-selected={selected ? "true" : undefined}
      data-linked={linked ? "true" : undefined}
      onClick={() => {
        setOpen((value) => !value);
        dispatch({ type: "select", selection: { kind: "record", id: record.id } });
      }}
    >
      <span className="rw-ecell rw-etime" role="cell" title={record.timestamp}>{clock(record.timestamp)}</span>
      <span className="rw-ecell" role="cell"><Badge title={record.source}>{namer.source(record.source)}</Badge></span>
      <span className="rw-ecell" role="cell">{severity !== "none" ? <Badge tone={severityTone(severity)}>{severity.toUpperCase()}</Badge> : <Badge tone={category.tone}>{category.label}</Badge>}</span>
      <span className="rw-ecell" role="cell" style={{ flexDirection: "column", alignItems: "stretch", gap: 4 }}>
        <span className="rw-emsg">{messageTokens.map((token, i) => (token.kind === "plain" ? token.text : <span key={i} className={`tok-${token.kind}`}>{token.text}</span>))}</span>
        {open && (
          <span className="rw-ev-ids" style={{ display: "flex", gap: 4, flexWrap: "wrap", alignItems: "center" }}>
            <code className="rw-muted">{namer.id(record.id)}</code>
            {severity !== "none" && <Badge tone={category.tone}>{category.label}</Badge>}
            {cited.map((rank) => <Badge key={rank} tone="accent">cited by #{rank}</Badge>)}
            {linked && <Badge tone="accent">linked to selection</Badge>}
          </span>
        )}
      </span>
      <span className="rw-ecell rw-eactions" role="cell" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="rw-btn rw-btn-sm" onClick={() => dispatch({ type: "drawer", id: record.id })} aria-label={`Open details for ${record.id}`}>Details</button>
        <CopyButton text={record.message} label="Copy" />
      </span>
    </div>
  );
});
