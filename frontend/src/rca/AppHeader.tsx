/**
 * Application header: branding, primary navigation (Home, Investigations, Data chat), data source status.
 * Export and the Investigation/Presentation switch appear only while an investigation is open, where they apply.
 */

import React, { useEffect, useRef, useState } from "react";
import type { AnalysisSummary, ConnectorHealth, RCAResult } from "../api/client";
import type { DisplayNamer } from "./displayNames";
import { describeCompletion } from "./format";
import type { ViewMode } from "./persistence";
import { buildMarkdownReport, reportFilename } from "./report";
import { copyText, Dot, Segmented, useDismiss } from "./ui";

export type HeaderPage = "home" | "investigation";

function NavIcon({ name }: { name: "home" | "layers" | "chat" | "database" | "search" }): React.JSX.Element {
  const common = { width: 16, height: 16, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.4, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  switch (name) {
    case "home": return <svg {...common}><path d="M2 7.5 8 2l6 5.5V14H2V7.5Z" /><path d="M6.5 14V9.5h3V14" /></svg>;
    case "layers": return <svg {...common}><path d="M8 2 2 5l6 3 6-3-6-3Z" /><path d="m2 8 6 3 6-3M2 11l6 3 6-3" /></svg>;
    case "chat": return <svg {...common}><path d="M2.5 3h11v7.5h-6L4.5 13v-2.5h-2V3Z" /></svg>;
    case "database": return <svg {...common}><ellipse cx="8" cy="4" rx="5" ry="2" /><path d="M3 4v8c0 1.1 2.2 2 5 2s5-.9 5-2V4M3 8c0 1.1 2.2 2 5 2s5-.9 5-2" /></svg>;
    default: return <svg {...common}><circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 3 3" /></svg>;
  }
}

interface AppHeaderProps {
  page: HeaderPage;
  onHome: () => void;
  onDataChat: () => void;
  /** Take the user to the data sources panel on the landing page. */
  onSources: () => void;
  /** Search over saved investigations (shown on the landing page list). */
  query: string;
  onQuery: (query: string) => void;
  health: ConnectorHealth[] | null;
  healthError: string | null;
  onRefreshHealth: () => void;
  history: AnalysisSummary[];
  currentId: string | null;
  onOpen: (id: string) => void;
  onDelete: (id: string) => void;
  onClearAll: () => void;
  /** The open investigation, if any. */
  result: RCAResult | null;
  view: ViewMode;
  onViewChange: (view: ViewMode) => void;
  namer: DisplayNamer;
}

export default function AppHeader(props: AppHeaderProps): React.JSX.Element {
  const { page, health, healthError, view, result, namer } = props;
  const present = view === "present" && page === "investigation";
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <header className="rw-header">
      <button type="button" className="rw-brand rw-brand-button" onClick={props.onHome} aria-label="RCA Copilot home">
        <span className="rw-brand-mark" aria-hidden="true">
          <svg width="12" height="12" viewBox="0 0 14 14" fill="none"><path d="M2 10 5 6l3 2 4-5" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </span>
        <span className="rw-brand-name">RCA Copilot</span>
      </button>

      {present ? <div style={{ flex: 1 }} /> : <nav className="rw-nav" aria-label="Primary">
        <button type="button" className="rw-nav-item" aria-current={page === "home" ? "page" : undefined} onClick={props.onHome}><NavIcon name="home" /><span className="rw-nav-label">Home</span></button>
        <HistoryMenu {...props} />
        <button type="button" className="rw-nav-item" onClick={props.onSources}><NavIcon name="database" /><span className="rw-nav-label">Data sources</span></button>
        <button type="button" className="rw-nav-item" onClick={props.onDataChat}><NavIcon name="chat" /><span className="rw-nav-label">Data chat</span></button>
      </nav>}

      <div className="rw-header-right">
        {page === "home" && (
          <label className="rw-search">
            <NavIcon name="search" />
            <input ref={searchRef} className="rw-input" type="search" value={props.query} onChange={(e) => props.onQuery(e.target.value)} placeholder="Search investigations…" aria-label="Search saved investigations" />
            <kbd className="rw-kbd" aria-hidden="true">Ctrl K</kbd>
          </label>
        )}
        {!present && (
          <div className="rw-sources" aria-label="Data source status">
            {healthError && <span className="rw-error-text rw-hint">{healthError}</span>}
            {health?.length === 0 && <span className="rw-hint">No sources enabled</span>}
            {health?.map((h) => (
              <span key={h.name} className="rw-source-chip" title={`${h.source_type}${h.healthy && h.latency_ms !== null ? ` · ${h.latency_ms}ms` : ""}${h.detail ? ` · ${h.detail}` : ""}`}>
                <Dot tone={h.healthy ? "ok" : "error"} />
                {h.name}
              </span>
            ))}
            <button type="button" className="rw-btn rw-btn-ghost rw-btn-sm" onClick={props.onRefreshHealth} aria-label="Refresh data source status" title="Refresh status">↻</button>
          </div>
        )}
        {page === "investigation" && result && !present && <ExportMenu result={result} namer={namer} />}
        {page === "investigation" && result && (
          <Segmented<ViewMode>
            label="View mode"
            value={view}
            onChange={props.onViewChange}
            options={[{ id: "investigation", label: "Investigation" }, { id: "present", label: "Presentation" }]}
          />
        )}
      </div>
    </header>
  );
}

function HistoryMenu({ history, currentId, onOpen, onDelete, onClearAll }: AppHeaderProps): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const close = React.useCallback(() => { setOpen(false); setConfirming(false); }, []);
  const root = useDismiss(open, close);

  return (
    <div className="rw-menu" ref={root}>
      <button type="button" className="rw-nav-item" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <NavIcon name="layers" /><span className="rw-nav-label">Investigations</span>{history.length > 0 ? <span className="rw-tab-count">{history.length}</span> : null} <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="rw-menu-list" role="menu" aria-label="Saved investigations" style={{ left: 0, right: "auto" }}>
          {history.length === 0 && <p className="rw-hint" style={{ padding: "var(--s3)" }}>No saved investigations yet. Completed analyses are saved here for 30 days.</p>}
          {history.map((entry) => {
            const { label, ago } = describeCompletion(entry.completed_at);
            return (
              <div key={entry.id} style={{ display: "flex", alignItems: "stretch" }}>
                <button type="button" role="menuitem" className="rw-menu-item" aria-current={entry.id === currentId ? "true" : undefined} onClick={() => { onOpen(entry.id); close(); }}>
                  <span style={{ fontWeight: 500 }}>{entry.service} <span className="rw-muted" style={{ fontWeight: 400 }}>· {label} ({ago})</span></span>
                  <span className="rw-hint">{entry.top_hypothesis ? `${entry.top_hypothesis}${entry.top_confidence !== null ? ` · ${Math.round(entry.top_confidence * 100)}%` : ""}` : "No hypotheses"}</span>
                </button>
                <button type="button" className="rw-btn rw-btn-ghost rw-btn-sm" style={{ alignSelf: "center" }} aria-label={`Delete saved investigation for ${entry.service} at ${label}`} onClick={() => onDelete(entry.id)}>✕</button>
              </div>
            );
          })}
          {history.length > 0 && (
            <>
              <div className="rw-menu-sep" />
              {confirming ? (
                <div style={{ display: "flex", gap: "var(--s2)", padding: "var(--s2) var(--s3)", alignItems: "center" }}>
                  <span className="rw-hint" style={{ flex: 1 }}>Delete all {history.length}?</span>
                  <button type="button" className="rw-btn rw-btn-sm" onClick={() => { onClearAll(); close(); }}>Delete all</button>
                  <button type="button" className="rw-btn rw-btn-sm rw-btn-ghost" onClick={() => setConfirming(false)}>Cancel</button>
                </div>
              ) : (
                <button type="button" role="menuitem" className="rw-menu-item" onClick={() => setConfirming(true)}>Clear saved investigations…</button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function ExportMenu({ result, namer }: { result: RCAResult; namer: DisplayNamer }): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const close = React.useCallback(() => setOpen(false), []);
  const root = useDismiss(open, close);

  async function copyReport(): Promise<void> {
    setNote((await copyText(buildMarkdownReport(result, namer))) ? "Report copied" : "Copy failed");
    setOpen(false);
    window.setTimeout(() => setNote(""), 2000);
  }

  return (
    <div className="rw-menu" ref={root}>
      <button type="button" className="rw-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>Export ▾</button>
      {note && <span className="rw-sr-only" role="status">{note}</span>}
      {open && (
        <div className="rw-menu-list" role="menu" style={{ minWidth: 200 }}>
          <button type="button" role="menuitem" className="rw-menu-item" onClick={() => void copyReport()}>Copy report (Markdown)</button>
          <button type="button" role="menuitem" className="rw-menu-item" onClick={() => { downloadMarkdown(result, namer); setOpen(false); }}>Download Markdown</button>
        </div>
      )}
    </div>
  );
}

export function downloadMarkdown(result: RCAResult, namer: DisplayNamer): void {
  const url = URL.createObjectURL(new Blob([buildMarkdownReport(result, namer)], { type: "text/markdown" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = reportFilename(result);
  link.click();
  URL.revokeObjectURL(url);
}
