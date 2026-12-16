/** Tabular view of every timeline event: the accessible alternative to the chart. */

import React from "react";
import { eventCategory, EVENT_STYLES } from "./derive";
import { clock, offsetLabel } from "./format";
import { Badge } from "./ui";
import { useWorkspace } from "./WorkspaceContext";

export default function TimelineEvents(): React.JSX.Element {
  const { result, state, dispatch, linkedEvents, namer, scrollToTimeline } = useWorkspace();
  const timeline = result.correlation?.timeline ?? [];
  const rows = timeline
    .map((event, index) => ({ event, index, category: eventCategory(event) }))
    .filter(({ event, category }) => !state.hiddenCategories.includes(category) && !state.hiddenSources.includes(event.source));
  const hidden = timeline.length - rows.length;

  if (timeline.length === 0) return <p className="rw-hint">The correlator found no timeline events for this window.</p>;

  function select(index: number, selected: boolean): void {
    dispatch({ type: "select", selection: selected ? null : { kind: "event", index } });
    if (!selected) scrollToTimeline();
  }

  return (
    <div className="rw-stack" style={{ gap: 8 }}>
      <div className="rw-table-scroll">
        <table className="rw-table">
          <thead>
            <tr><th>Time (UTC)</th><th>Offset</th><th>Type</th><th>Source</th><th>Description</th><th>Evidence</th></tr>
          </thead>
          <tbody>
            {rows.map(({ event, index, category }) => {
              const selected = state.selection?.kind === "event" && state.selection.index === index;
              const style = EVENT_STYLES[category];
              return (
                <tr
                  key={index}
                  data-row
                  tabIndex={0}
                  aria-selected={selected}
                  data-selected={selected ? "true" : undefined}
                  data-linked={linkedEvents.has(index) ? "true" : undefined}
                  onClick={() => select(index, selected)}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(index, selected); } }}
                >
                  <td className="rw-mono">{clock(event.timestamp)}</td>
                  <td className="rw-mono rw-muted">{offsetLabel(event.offset_seconds)}</td>
                  <td><Badge tone={style.tone}>{style.label}</Badge></td>
                  <td>{namer.source(event.source)}</td>
                  <td style={{ overflowWrap: "anywhere" }}>{event.description}</td>
                  <td className="rw-muted">{event.record_ids.length ? `${event.record_ids.length} ${event.record_ids.length === 1 ? "record" : "records"}` : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="rw-hint">
        {hidden > 0 ? `${hidden} ${hidden === 1 ? "event is" : "events are"} hidden by the timeline filters. ` : ""}Offsets are relative to the first detected anomaly. Select a row to trace it in the timeline and sidebar.
      </p>
    </div>
  );
}
