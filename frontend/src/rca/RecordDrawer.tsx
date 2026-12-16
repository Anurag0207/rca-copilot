/** Side drawer with everything known about one evidence record, and links to the hypotheses and events that use it. */

import React, { useEffect, useMemo, useRef } from "react";
import { recordCategory, severityOf, severityTone } from "./derive";
import { clock } from "./format";
import { tokenizeJson, tokenizeLog } from "./highlight";
import { Badge, CodeBlock, CopyButton } from "./ui";
import { useWorkspace } from "./WorkspaceContext";

export default function RecordDrawer(): React.JSX.Element | null {
  const { result, state, dispatch, citations, namer, scrollToTimeline } = useWorkspace();
  const record = state.drawer ? result.cited_records[state.drawer] : undefined;
  const closeRef = useRef<HTMLButtonElement>(null);
  const rawText = useMemo(() => (record ? JSON.stringify(record, null, 2) : ""), [record]);
  const rawTokens = useMemo(() => tokenizeJson(rawText), [rawText]);
  const messageTokens = useMemo(() => (record ? tokenizeLog(record.message) : []), [record]);

  useEffect(() => {
    if (!record) return;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") dispatch({ type: "drawer", id: null });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [record, dispatch]);

  if (!record) return null;
  const severity = severityOf(record);
  const category = recordCategory(record);
  const ranks = citations.recordHypotheses.get(record.id) ?? [];
  const events = citations.recordEvents.get(record.id) ?? [];
  const timeline = result.correlation?.timeline ?? [];
  const attributes = Object.entries(record.attributes ?? {});

  return (
    <aside className="rw-drawer" role="dialog" aria-label={`Record ${record.id}`}>
      <header className="rw-drawer-head">
        <strong style={{ flex: 1, fontWeight: 600 }} className="rw-mono">{namer.id(record.id)}</strong>
        <button ref={closeRef} type="button" className="rw-btn rw-btn-sm" onClick={() => dispatch({ type: "drawer", id: null })} aria-label="Close details">Close (Esc)</button>
      </header>
      <div className="rw-drawer-body">
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          {severity !== "none" && <Badge tone={severityTone(severity)}>{severity.toUpperCase()}</Badge>}
          <Badge tone={category.tone}>{category.label}</Badge>
          <Badge>{namer.source(record.source)}</Badge>
        </div>
        <dl className="rw-def">
          <dt>Time</dt><dd className="rw-mono">{record.timestamp.replace("T", " ").replace(/\+00:00$|Z$/, "")} UTC</dd>
          {record.service && (<><dt>Service</dt><dd>{record.service}</dd></>)}
          {attributes.slice(0, 8).map(([key, value]) => (<React.Fragment key={key}><dt>{key}</dt><dd className="rw-mono">{typeof value === "string" ? value : JSON.stringify(value)}</dd></React.Fragment>))}
        </dl>

        <section className="rw-stack" style={{ gap: "var(--s2)" }}>
          <div style={{ display: "flex", alignItems: "center" }}>
            <span className="rw-label" style={{ flex: 1 }}>Message</span>
            <CopyButton text={record.message} label="Copy message" />
          </div>
          <p className="rw-mono" style={{ overflowWrap: "anywhere", whiteSpace: "pre-wrap", fontSize: "var(--fs-meta)" }}>
            {messageTokens.map((token, i) => (token.kind === "plain" ? token.text : <span key={i} className={`tok-${token.kind}`}>{token.text}</span>))}
          </p>
        </section>

        <section className="rw-stack" style={{ gap: "var(--s2)" }}>
          <span className="rw-label">Used by</span>
          {ranks.length === 0 && events.length === 0 && <p className="rw-hint">Not cited by a hypothesis or a timeline event.</p>}
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {ranks.map((rank) => (
              <button key={rank} type="button" className="rw-btn rw-btn-sm" onClick={() => { dispatch({ type: "toggleHypothesis", rank, open: true }); dispatch({ type: "tab", tab: "causes" }); dispatch({ type: "drawer", id: null }); }}>
                Hypothesis #{rank}
              </button>
            ))}
            {events.map((index) => (
              <button key={index} type="button" className="rw-btn rw-btn-sm" onClick={() => { dispatch({ type: "select", selection: { kind: "event", index } }); dispatch({ type: "drawer", id: null }); scrollToTimeline(); }}>
                Event {clock(timeline[index].timestamp)}
              </button>
            ))}
          </div>
        </section>

        <section className="rw-stack" style={{ gap: "var(--s2)" }}>
          <div style={{ display: "flex", alignItems: "center" }}>
            <span className="rw-label" style={{ flex: 1 }}>Raw record</span>
            <CopyButton text={rawText} label="Copy raw record" />
          </div>
          <CodeBlock tokens={rawTokens} label={`Raw record ${record.id}`} wrap />
        </section>
      </div>
    </aside>
  );
}
