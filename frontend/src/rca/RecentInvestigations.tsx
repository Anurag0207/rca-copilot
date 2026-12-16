/** Saved investigations: a compact list over the real saved data. Opening one restores it; it never re-runs the analysis. */

import React, { useCallback, useMemo, useState } from "react";
import type { AnalysisSummary } from "../api/client";
import { formatDuration } from "./derive";
import { describeCompletion, formatWindowLong, incidentTitle } from "./format";
import { Skeleton, useDismiss } from "./ui";

const COLLAPSED_ROWS = 5;

/** The saved investigations that match what was typed in the search box (service, title, top hypothesis). */
export function filterInvestigations(entries: AnalysisSummary[], query: string): AnalysisSummary[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return entries;
  return entries.filter((e) => [e.service, e.symptom, e.top_hypothesis ?? ""].some((field) => field.toLowerCase().includes(needle)));
}

interface RecentInvestigationsProps {
  /** null while the list is loading. */
  entries: AnalysisSummary[] | null;
  query: string;
  onClearQuery: () => void;
  onOpen: (id: string) => void;
  /** Prefill the form from this investigation; it does not start an analysis. */
  onRerun: (entry: AnalysisSummary) => void;
  onExport: (id: string) => void;
  onDelete: (id: string) => void;
}

function HistoryIcon(): React.JSX.Element {
  return <svg width="22" height="22" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2.5 8a5.5 5.5 0 1 0 1.8-4.1L2.5 5.5M2.5 2v3.5H6M8 5v3l2 1.2" /></svg>;
}
function HypothesisIcon(): React.JSX.Element {
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="5.5" /><circle cx="8" cy="8" r="2.5" /></svg>;
}
function RecordsIcon(): React.JSX.Element {
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 1.5h5L12.5 5v9.5H4v-13Z" /><path d="M9 1.5V5h3.5M6 8.5h4.5M6 11h4.5" /></svg>;
}

export default function RecentInvestigations({ entries, query, onClearQuery, onOpen, onRerun, onExport, onDelete }: RecentInvestigationsProps): React.JSX.Element {
  const [showAll, setShowAll] = useState(false);
  const matching = useMemo(() => filterInvestigations(entries ?? [], query), [entries, query]);
  const visible = showAll ? matching : matching.slice(0, COLLAPSED_ROWS);

  return (
    <section className="rl-section" aria-labelledby="recent-heading">
      <header className="rl-section-head">
        <div className="rl-section-title">
          <span className="rl-section-icon"><HistoryIcon /></span>
          <div>
            <h2 className="rl-h2" id="recent-heading">Recent investigations</h2>
            <p className="rw-hint">Continue where you left off or review past analyses. Opening one restores its saved results; it never runs the analysis again.</p>
          </div>
        </div>
        {matching.length > COLLAPSED_ROWS && (
          <button type="button" className="rw-btn-quiet" onClick={() => setShowAll((v) => !v)}>{showAll ? "Show fewer" : `View all ${matching.length} →`}</button>
        )}
      </header>

      {entries === null ? (
        <div className="rw-panel" style={{ padding: "var(--s4)", display: "grid", gap: "var(--s3)" }} role="status" aria-label="Loading saved investigations">
          <Skeleton height={20} /><Skeleton height={20} /><Skeleton height={20} />
        </div>
      ) : entries.length === 0 ? (
        <div className="rw-panel rl-empty">
          <strong>No saved investigations yet</strong>
          <span className="rw-hint">Completed analyses are saved here for 30 days, so you can reopen them without waiting for another run.</span>
        </div>
      ) : matching.length === 0 ? (
        <div className="rw-panel rl-empty">
          <strong>No investigations match “{query.trim()}”</strong>
          <span><button type="button" className="rw-btn-quiet" onClick={onClearQuery}>Clear search</button></span>
        </div>
      ) : (
        <div className="rw-panel rl-table" role="table" aria-label="Recent investigations">
          <div className="rl-row" data-head role="row">
            <span role="columnheader">Status</span><span role="columnheader">Investigation</span><span role="columnheader">Time window</span><span role="columnheader">State</span><span role="columnheader">Hypotheses</span><span role="columnheader">Evidence</span><span role="columnheader">Actions</span>
          </div>
          {visible.map((entry) => <Row key={entry.id} entry={entry} {...{ onOpen, onRerun, onExport, onDelete }} />)}
        </div>
      )}
    </section>
  );
}

function Row({ entry, onOpen, onRerun, onExport, onDelete }: { entry: AnalysisSummary } & Pick<RecentInvestigationsProps, "onOpen" | "onRerun" | "onExport" | "onDelete">): React.JSX.Element {
  const [menu, setMenu] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const close = useCallback(() => { setMenu(false); setConfirming(false); }, []);
  const root = useDismiss(menu, close);
  const { label, ago } = describeCompletion(entry.completed_at);
  const title = `${entry.service} – ${incidentTitle(entry.symptom, entry.service, 70).replace(new RegExp(`^${entry.service}\\s*(is|:|-|–)?\\s*`, "i"), "")}`;
  const noHypotheses = entry.hypothesis_count === 0;
  const minutes = Math.round((Date.parse(entry.end) - Date.parse(entry.start)) / 60_000);

  return (
    <div className="rl-row" role="row">
      <span role="cell" className="rl-status-icon" data-tone={noHypotheses ? "warn" : "ok"} title={noHypotheses ? "Finished without hypotheses" : "Finished with ranked hypotheses"}>
        {noHypotheses
          ? <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M8 4v5M8 12h.01" /></svg>
          : <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7" /></svg>}
      </span>
      <span role="cell" className="rl-main">
        <button type="button" className="rl-open" onClick={() => onOpen(entry.id)} aria-label={`Open investigation: ${title}`}>
          <span className="rl-title">{title}</span>
        </button>
        <span className="rw-hint">{entry.top_hypothesis ? `Top-ranked: ${entry.top_hypothesis}${entry.top_confidence !== null ? ` (${Math.round(entry.top_confidence * 100)}%)` : ""}` : "No hypotheses were ranked"}</span>
      </span>
      <span role="cell" className="rl-when" title={entry.completed_at}>
        {formatWindowLong(entry.start, entry.end)} ({formatDuration(minutes * 60_000)})
        <span className="rw-hint">Analysed {label} · {ago}</span>
      </span>
      <span role="cell"><span className="rl-pillbadge" data-tone={noHypotheses ? "warn" : undefined}>{noHypotheses ? "No hypotheses" : "Completed"}</span></span>
      <span role="cell" className="rl-stat"><HypothesisIcon />{entry.hypothesis_count} {entry.hypothesis_count === 1 ? "hypothesis" : "hypotheses"}</span>
      <span role="cell" className="rl-stat"><RecordsIcon />{entry.evidence_count.toLocaleString("en-US")} records</span>
      <span role="cell" className="rw-menu" ref={root} style={{ justifySelf: "end" }}>
        <button type="button" className="rw-btn rw-btn-ghost rw-btn-sm" aria-haspopup="menu" aria-expanded={menu} aria-label={`Actions for ${title}`} onClick={() => setMenu((v) => !v)}>⋯</button>
        {menu && (
          <div className="rw-menu-list" role="menu" style={{ minWidth: 220 }}>
            <button type="button" role="menuitem" className="rw-menu-item" onClick={() => { close(); onOpen(entry.id); }}>Open investigation</button>
            <button type="button" role="menuitem" className="rw-menu-item" onClick={() => { close(); onRerun(entry); }}>Re-run with the same incident…</button>
            <button type="button" role="menuitem" className="rw-menu-item" onClick={() => { close(); onExport(entry.id); }}>Export Markdown</button>
            <div className="rw-menu-sep" />
            {confirming
              ? <button type="button" role="menuitem" className="rw-menu-item" style={{ color: "var(--error)" }} onClick={() => { close(); onDelete(entry.id); }}>Confirm delete</button>
              : <button type="button" role="menuitem" className="rw-menu-item" onClick={() => setConfirming(true)}>Delete…</button>}
          </div>
        )}
      </span>
    </div>
  );
}
