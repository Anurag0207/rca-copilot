/**
 * The incident form: service, UTC window with shortcuts, symptom, and a secondary JSON import.
 * Used on the landing page ("Start an investigation", one row of fields) and, compactly, when editing an open investigation.
 */

import React, { useId, useLayoutEffect, useRef, useState } from "react";
import { activePreset, isValidWindow, parseIncidentJson, presetWindow, WINDOW_PRESETS } from "./format";
import type { IncidentDraft } from "./types";

interface IncidentConfigProps {
  draft: IncidentDraft;
  onChange: (draft: IncidentDraft) => void;
  onSubmit: () => void;
  running: boolean;
  /** Previously analysed services, offered as suggestions in the service field. */
  serviceSuggestions: string[];
  /** Hides the Advanced import (Presentation mode). */
  hideImport: boolean;
  /** When set, the form shows this heading block and the one-row landing layout. */
  heading?: { title: string; subtitle: string };
  /** Loads the default demo scenario into the form. Omit when there is none to offer. */
  onLoadDemo?: () => void;
  demoDisabledReason?: string;
}

const SYMPTOM_MAX_HEIGHT = 168;

export type IconName = "calendar" | "clock" | "service" | "search" | "upload" | "flask" | "play";

export function Icon({ name, size = 16 }: { name: IconName; size?: number }): React.JSX.Element {
  const common = { width: size, height: size, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.4, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  switch (name) {
    case "calendar": return <svg {...common}><rect x="2" y="3" width="12" height="11" rx="2" /><path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3" /></svg>;
    case "clock": return <svg {...common}><circle cx="8" cy="8" r="6" /><path d="M8 4.5V8l2.5 1.5" /></svg>;
    case "service": return <svg {...common}><path d="M8 2 2 5l6 3 6-3-6-3Z" /><path d="m2 8 6 3 6-3M2 11l6 3 6-3" /></svg>;
    case "search": return <svg {...common}><circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 3 3" /></svg>;
    case "flask": return <svg {...common}><path d="M6 2h4M7 2v4.5L3 13a1 1 0 0 0 .9 1.5h8.2A1 1 0 0 0 13 13L9 6.5V2" /><path d="M5 10h6" /></svg>;
    case "play": return <svg {...common}><path d="M5 3.5v9l7-4.5-7-4.5Z" /></svg>;
    default: return <svg {...common}><path d="M8 10.5V2.5M5 5.5l3-3 3 3M2.5 11v2.5h11V11" /></svg>;
  }
}

export default function IncidentConfig({ draft, onChange, onSubmit, running, serviceSuggestions, hideImport, heading, onLoadDemo, demoDisabledReason }: IncidentConfigProps): React.JSX.Element {
  const [pasted, setPasted] = useState("");
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const symptomRef = useRef<HTMLTextAreaElement>(null);
  // Grow with the text (up to a cap) so the first line never sits behind a scrollbar.
  useLayoutEffect(() => {
    const el = symptomRef.current;
    if (!el) return;
    el.style.height = "auto";
    if (el.scrollHeight > 0) el.style.height = `${Math.min(el.scrollHeight + 2, SYMPTOM_MAX_HEIGHT)}px`;
  }, [draft.symptom]);
  const listId = useId();
  const errorId = useId();
  const importId = useId();
  const windowValid = isValidWindow(draft);
  const showWindowError = !windowValid && Boolean(draft.start) && Boolean(draft.end);
  const preset = activePreset(draft);
  const landing = Boolean(heading);

  function set<K extends keyof IncidentDraft>(key: K, value: IncidentDraft[K]): void {
    onChange({ ...draft, [key]: value });
  }

  function importPasted(): void {
    const parsed = parseIncidentJson(pasted);
    if (!parsed) {
      setPasteError("That isn't valid incident JSON (it needs service, start and end).");
      return;
    }
    onChange(parsed);
    setPasted("");
    setPasteError(null);
    setImportOpen(false);
  }

  function handleSubmit(event: React.FormEvent): void {
    event.preventDefault();
    if (!running && windowValid && draft.service.trim()) onSubmit();
  }

  const serviceField = (
    <div className="rw-field">
      <label htmlFor="rca-service">Service <span className="rl-req" aria-hidden="true">*</span></label>
      <div className="rw-iconfield">
        <Icon name="service" />
        <input id="rca-service" className="rw-input" list={listId} value={draft.service} onChange={(e) => set("service", e.target.value)} required autoComplete="off" placeholder="e.g. checkout-api" />
      </div>
      <datalist id={listId}>{serviceSuggestions.map((name) => <option key={name} value={name} />)}</datalist>
    </div>
  );
  const startField = (
    <div className="rw-field">
      <label htmlFor="rca-start">Start time (UTC) <span className="rl-req" aria-hidden="true">*</span></label>
      <div className="rw-iconfield">
        <Icon name="calendar" />
        <input id="rca-start" className="rw-input" type="datetime-local" value={draft.start} onChange={(e) => set("start", e.target.value)} required aria-invalid={showWindowError} aria-describedby={showWindowError ? errorId : undefined} />
      </div>
    </div>
  );
  const endField = (
    <div className="rw-field">
      <label htmlFor="rca-end">End time (UTC) <span className="rl-req" aria-hidden="true">*</span></label>
      <div className="rw-iconfield">
        <Icon name="clock" />
        <input id="rca-end" className="rw-input" type="datetime-local" value={draft.end} onChange={(e) => set("end", e.target.value)} required aria-invalid={showWindowError} aria-describedby={showWindowError ? errorId : undefined} />
      </div>
    </div>
  );
  const symptomField = (
    <div className="rw-field rl-symptom">
      <label htmlFor="rca-symptom">Symptom <span className="rw-muted">(optional)</span></label>
      <textarea
        id="rca-symptom"
        className="rw-input"
        rows={2}
        ref={symptomRef}
        value={draft.symptom}
        onChange={(e) => set("symptom", e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) handleSubmit(e); }}
        placeholder="e.g. returning HTTP 500/503 errors to customers"
      />
    </div>
  );
  const submit = (
    <button type="submit" className="rw-btn rw-btn-primary rl-analyse" disabled={running || !windowValid || !draft.service.trim()}>
      <Icon name="play" /> {running ? "Analysing…" : "Analyse incident"}
    </button>
  );

  const presets = (
    <div className="rl-presets" role="group" aria-label="Time window shortcuts">
      <span className="rw-hint">Window</span>
      {WINDOW_PRESETS.map((item) => (
        <button key={item.id} type="button" className="rw-chip rw-chip-choice" aria-pressed={preset === item.id} onClick={() => onChange({ ...draft, ...presetWindow(item.minutes) })}>{item.label}</button>
      ))}
      <button type="button" className="rw-chip rw-chip-choice" aria-pressed={preset === null} onClick={() => document.getElementById("rca-start")?.focus()} title="Set the start and end times yourself">Custom range</button>
    </div>
  );

  const importButton = !hideImport && (
    <button type="button" className="rl-link" aria-expanded={importOpen} aria-controls={importId} onClick={() => setImportOpen((v) => !v)}>
      <Icon name="upload" /> Advanced: import incident JSON
    </button>
  );

  return (
    <form className="rw-panel rw-config" id="new-investigation" onSubmit={handleSubmit} aria-label={heading?.title ?? "Incident configuration"}>
      {heading && (
        <div className="rl-form-head">
          <span className="rl-form-icon" aria-hidden="true"><Icon name="search" size={22} /></span>
          <div>
            <h2 className="rl-h2">{heading.title}</h2>
            <p className="rw-hint">{heading.subtitle}</p>
          </div>
        </div>
      )}

      {landing ? (
        <div className="rl-grid">{serviceField}{startField}{endField}{symptomField}{submit}</div>
      ) : (
        <>
          <div className="rw-config-grid">{serviceField}{startField}{endField}</div>
          {symptomField}
        </>
      )}

      {showWindowError && <p className="rw-error-text" id={errorId} role="alert">End time must be after the start time.</p>}

      {landing ? (
        <div className="rl-links">
          {onLoadDemo && (
            <>
              <button type="button" className="rl-link" onClick={onLoadDemo} disabled={Boolean(demoDisabledReason)} title={demoDisabledReason}><Icon name="flask" /> Load demo incident</button>
              <span className="rl-sep" aria-hidden="true" />
            </>
          )}
          {importButton}
          <span className="rl-sep" aria-hidden="true" />
          {presets}
        </div>
      ) : (
        <>
          {presets}
          <div className="rw-config-actions">{submit}{importButton}</div>
        </>
      )}

      {importOpen && !hideImport && (
        <div className="rw-import" id={importId}>
          <div className="rw-import-row">
            <input
              className="rw-input"
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); importPasted(); } }}
              aria-label="Incident JSON"
              placeholder='{"service": "…", "start": "…", "end": "…"}'
            />
            <button type="button" className="rw-btn" onClick={importPasted} disabled={!pasted.trim()}>Load</button>
          </div>
          {pasteError && <p className="rw-error-text" role="alert">{pasteError}</p>}
          <p className="rw-hint">Paste the JSON printed by <code>scripts/seed_incident.py</code>. Times are UTC. Enter submits the form; Ctrl+Enter works in the symptom box.</p>
        </div>
      )}
    </form>
  );
}
