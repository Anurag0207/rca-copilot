/**
 * Cross-source incident timeline: one lane per source on a shared UTC axis, per-minute error histograms,
 * selectable event pins, a focused or full-context range, drag-to-zoom, and kind/source filters.
 *
 * The incident window (the range the user asked about) is shaded; the first detected anomaly is a separate line.
 * Pins show when events were recorded. Nothing draws links between events: proximity in time is not causation.
 */

import React, { useMemo, useRef, useState } from "react";
import type { CorrelationReport, TimelineEvent } from "../api/client";
import { TIMELINE_TICK_TARGET } from "./config";
import { EVENT_STYLES, eventCategory, type EventCategory, type PinShape } from "./derive";
import type { DisplayNamer } from "./displayNames";
import { clock, computeTicks, hhmm } from "./format";
import { useElementWidth } from "./hooks";
import { clampRange, zoomRange, type InvestigationAction, type InvestigationState } from "./investigation";
import { focusRange, placeEvents, timelineDomain } from "./timelineMath";
import { Badge, Segmented } from "./ui";

const TOP = 24;
const LANE_H = 60;
const PIN_ROW_H = 14;
const MAX_STACK = 3;
const AXIS_H = 26;
const RIGHT_PAD = 22;
const FALLBACK_WIDTH = 900;
const MIN_WIDTH = 300;
const PIN_GAP_PX = 14;
const BRUSH_MIN_PX = 8;
const CLUSTER_ZOOM_MS = 4 * 60_000;

interface TimelineProps {
  report: CorrelationReport;
  /** Source names in lane order. */
  sources: string[];
  namer: DisplayNamer;
  investigation: InvestigationState;
  dispatch: React.Dispatch<InvestigationAction>;
  /** Event indices linked to the current selection (they get a highlight ring). */
  linkedEvents: ReadonlySet<number>;
  /** Read-only rendering for Presentation mode: no filters, zoom or brush. */
  readOnly?: boolean;
}

function PinGlyph({ shape, color, cx, cy }: { shape: PinShape; color: string; cx: number; cy: number }): React.JSX.Element {
  const common = { className: "rw-pin-shape", stroke: "var(--panel)", strokeWidth: 1 };
  switch (shape) {
    case "diamond":
      return <path {...common} fill={color} d={`M${cx} ${cy - 6.5} L${cx + 6.5} ${cy} L${cx} ${cy + 6.5} L${cx - 6.5} ${cy} Z`} />;
    case "triangle":
      return <path {...common} fill={color} d={`M${cx} ${cy - 6} L${cx + 6.5} ${cy + 5} L${cx - 6.5} ${cy + 5} Z`} />;
    case "square":
      return <rect {...common} fill={color} x={cx - 4.5} y={cy - 4.5} width={9} height={9} rx={1.5} />;
    case "ring":
      return <circle className="rw-pin-shape" cx={cx} cy={cy} r={4.5} fill="var(--panel)" stroke={color} strokeWidth={2} />;
    default:
      return <circle {...common} fill={color} cx={cx} cy={cy} r={5} />;
  }
}

/** The range being shown: a custom zoom, else the focused incident range, else everything. */
export function viewRange(report: CorrelationReport, investigation: Pick<InvestigationState, "range" | "rangeMode">): [number, number] {
  const domain = timelineDomain(report);
  if (investigation.range) return investigation.range;
  return investigation.rangeMode === "focus" ? focusRange(report) ?? domain : domain;
}

export default function Timeline({ report, sources, namer, investigation, dispatch, linkedEvents, readOnly = false }: TimelineProps): React.JSX.Element {
  const [wrapRef, measured] = useElementWidth<HTMLDivElement>();
  const width = Math.max(measured || FALLBACK_WIDTH, MIN_WIDTH);
  const labelW = width < 560 ? 56 : 84;
  const plotW = Math.max(width - labelW - RIGHT_PAD, 100);

  const domain = timelineDomain(report);
  const view = viewRange(report, investigation);
  const incidentStart = Date.parse(report.incident_window.start);
  const incidentEnd = Date.parse(report.incident_window.end);
  const firstAnomaly = report.first_anomaly_at ? Date.parse(report.first_anomaly_at) : null;

  const x = (ms: number): number => labelW + ((ms - view[0]) / (view[1] - view[0])) * plotW;
  const timeAt = (px: number): number => view[0] + ((px - labelW) / plotW) * (view[1] - view[0]);

  const lanes = sources.filter((name) => !investigation.hiddenSources.includes(name));
  const lanesH = Math.max(lanes.length, 1) * LANE_H;
  const height = TOP + lanesH + AXIS_H;
  const ticks = computeTicks(view[0], view[1], TIMELINE_TICK_TARGET);
  const barW = Math.max((plotW * 60_000) / (view[1] - view[0]), 1.5);

  const categories = useMemo(() => {
    const counts = new Map<EventCategory, number>();
    for (const event of report.timeline) {
      const category = eventCategory(event);
      counts.set(category, (counts.get(category) ?? 0) + 1);
    }
    return counts;
  }, [report.timeline]);

  /** Pins and clusters per lane, laid out for the current range and width. */
  const layout = useMemo(() => {
    return lanes.map((lane) => {
      const items = report.timeline
        .map((event, index) => ({ event, index, category: eventCategory(event) }))
        .filter((item) => item.event.source === lane && !investigation.hiddenCategories.includes(item.category))
        .map((item) => ({ ...item, px: labelW + ((Date.parse(item.event.timestamp) - view[0]) / (view[1] - view[0])) * plotW }))
        .filter((item) => item.px >= labelW - 6 && item.px <= labelW + plotW + 6);
      const placed = placeEvents(items.map((item) => ({ id: item.index, x: item.px })), PIN_GAP_PX, MAX_STACK);
      const byIndex = new Map(items.map((item) => [item.index, item]));
      return { lane, pins: placed.pins.map((pin) => ({ ...pin, ...byIndex.get(pin.id)! })), clusters: placed.clusters };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [report.timeline, lanes.join("|"), investigation.hiddenCategories, view[0], view[1], labelW, plotW]);

  const outside = useMemo(() => {
    const before = report.timeline.filter((e) => Date.parse(e.timestamp) < view[0] && !investigation.hiddenCategories.includes(eventCategory(e)));
    const after = report.timeline.filter((e) => Date.parse(e.timestamp) > view[1] && !investigation.hiddenCategories.includes(eventCategory(e)));
    return { before, after };
  }, [report.timeline, view, investigation.hiddenCategories]);

  const [tooltip, setTooltip] = useState<{ events: TimelineEvent[]; x: number; y: number } | null>(null);
  const [brush, setBrush] = useState<{ from: number; to: number } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const localX = (event: React.PointerEvent): number => event.clientX - (svgRef.current?.getBoundingClientRect().left ?? 0);

  function onPointerDown(event: React.PointerEvent): void {
    if (readOnly) return;
    (event.currentTarget as Element).setPointerCapture(event.pointerId);
    const px = localX(event);
    setBrush({ from: px, to: px });
  }
  function onPointerMove(event: React.PointerEvent): void {
    if (brush) setBrush({ ...brush, to: Math.min(Math.max(localX(event), labelW), labelW + plotW) });
  }
  function onPointerUp(): void {
    if (brush && Math.abs(brush.to - brush.from) >= BRUSH_MIN_PX) {
      dispatch({ type: "range", range: clampRange([timeAt(Math.min(brush.from, brush.to)), timeAt(Math.max(brush.from, brush.to))], domain) });
    }
    setBrush(null);
  }

  const custom = investigation.range !== null;
  const markerLeft = firstAnomaly !== null && firstAnomaly < incidentStart;
  const tooltipEvent = tooltip?.events[0] ?? null;
  const tooltipStyle = tooltipEvent ? EVENT_STYLES[eventCategory(tooltipEvent)] : null;
  const outsideCount = outside.before.length + outside.after.length;

  return (
    <div className="rw-stack" style={{ gap: "var(--s2)" }}>
      {!readOnly && (
        <div className="rw-tl-toolbar" role="group" aria-label="Timeline range, filters and zoom">
          <Segmented
            label="Time range"
            value={custom ? null : investigation.rangeMode}
            onChange={(mode) => dispatch({ type: "rangeMode", mode })}
            options={[{ id: "focus", label: "Focused" }, { id: "full", label: "Full context" }]}
          />
          {[...categories.entries()].map(([category, count]) => {
            const style = EVENT_STYLES[category];
            const visible = !investigation.hiddenCategories.includes(category);
            return (
              <button key={category} type="button" className="rw-chip" aria-pressed={visible} onClick={() => dispatch({ type: "toggleCategory", category })} title={`${visible ? "Hide" : "Show"} ${style.label.toLowerCase()} events`}>
                <svg width="12" height="12" aria-hidden="true"><PinGlyph shape={style.shape} color={style.color} cx={6} cy={6} /></svg>
                {style.label} <span className="rw-muted">{count}</span>
              </button>
            );
          })}
          {sources.length > 1 && sources.map((name) => (
            <button key={name} type="button" className="rw-chip" aria-pressed={!investigation.hiddenSources.includes(name)} onClick={() => dispatch({ type: "toggleSource", source: name })} title={`Show or hide the ${namer.source(name)} lane`}>
              {namer.source(name)}
            </button>
          ))}
          <span className="rw-panel-actions">
            <button type="button" className="rw-btn rw-btn-sm" onClick={() => dispatch({ type: "range", range: zoomRange(view, domain, 0.5) })} aria-label="Zoom in" title="Zoom in">+</button>
            <button type="button" className="rw-btn rw-btn-sm" onClick={() => dispatch({ type: "range", range: zoomRange(view, domain, 2) })} aria-label="Zoom out" title="Zoom out" disabled={view[1] - view[0] >= domain[1] - domain[0]}>−</button>
            <button type="button" className="rw-btn rw-btn-sm" onClick={() => dispatch({ type: "range", range: null })} disabled={!custom} title="Return to the Focused or Full context range">Reset zoom</button>
          </span>
        </div>
      )}

      {outsideCount > 0 && !readOnly && (
        <button type="button" className="rw-btn-quiet" onClick={() => dispatch({ type: "rangeMode", mode: "full" })} title="Switch to the full historical context">
          ◂ {outsideCount} {outsideCount === 1 ? "event is" : "events are"} outside this range
          {outside.before.length > 0 && ` (earliest ${clock(outside.before[0].timestamp)} UTC)`} · show full context
        </button>
      )}

      <div className="rw-tl-wrap" ref={wrapRef}>
        <svg ref={svgRef} width={width} height={height} role="group" aria-label={`Cross-source timeline, ${hhmm(view[0])} to ${hhmm(view[1])} UTC. Drag to zoom; use the buttons for keyboard zoom.`}>
          <defs>
            <clipPath id="rw-tl-clip"><rect x={labelW} y={0} width={plotW} height={TOP + lanesH} /></clipPath>
          </defs>

          {lanes.map((lane, i) => (
            <g key={`lane-${lane}`}>
              <rect className="rw-tl-lane-bg" data-alt={i % 2 === 1} x={labelW} y={TOP + i * LANE_H + 1} width={plotW} height={LANE_H - 2} rx={4} />
              <text className="rw-tl-lane-label" x={2} y={TOP + i * LANE_H + LANE_H / 2 + 4}>{namer.source(lane)}</text>
            </g>
          ))}

          <g clipPath="url(#rw-tl-clip)">
            <rect className="rw-tl-window" x={x(incidentStart)} y={TOP} width={Math.max(x(incidentEnd) - x(incidentStart), 0)} height={lanesH} />
            {ticks.map((tick) => <line key={`grid-${tick}`} className="rw-tl-grid" x1={x(tick)} x2={x(tick)} y1={TOP} y2={TOP + lanesH} />)}

            {lanes.map((lane, i) => {
              const buckets = report.activity[lane] ?? [];
              // A histogram is an error rate: lanes with no errors (deploys, metrics) show events only.
              if (!buckets.some((bucket) => bucket.errors > 0)) return null;
              const maxTotal = Math.max(...buckets.map((b) => b.total), 1);
              const base = TOP + i * LANE_H + LANE_H - 6;
              const barMax = LANE_H - 30;
              return (
                <g key={`bars-${lane}`}>
                  {buckets.map((b) => {
                    const bx = x(Date.parse(b.timestamp));
                    if (bx + barW < labelW || bx > labelW + plotW) return null;
                    const h = (b.total / maxTotal) * barMax;
                    const eh = (b.errors / maxTotal) * barMax;
                    return (
                      <g key={b.timestamp}>
                        <rect className="rw-tl-bar" x={bx} y={base - h} width={barW} height={h} />
                        <rect className="rw-tl-err" x={bx} y={base - eh} width={barW} height={eh} />
                      </g>
                    );
                  })}
                </g>
              );
            })}

            <line x1={x(incidentStart)} x2={x(incidentStart)} y1={TOP - 4} y2={TOP + lanesH} stroke="var(--text-2)" strokeDasharray="4 3" />
            {firstAnomaly !== null && <line x1={x(firstAnomaly)} x2={x(firstAnomaly)} y1={TOP - 4} y2={TOP + lanesH} stroke="var(--warn)" strokeWidth={1.5} />}
          </g>

          {x(incidentStart) >= labelW && x(incidentStart) <= labelW + plotW && (
            <text className="rw-tl-marker-label" x={x(incidentStart) + (markerLeft ? 5 : -5)} y={14} textAnchor={markerLeft ? "start" : "end"} fill="var(--text-2)">
              Incident window starts {hhmm(incidentStart)}
            </text>
          )}
          {firstAnomaly !== null && x(firstAnomaly) >= labelW && x(firstAnomaly) <= labelW + plotW && (
            <text className="rw-tl-marker-label" x={x(firstAnomaly) + (markerLeft ? -5 : 5)} y={14} textAnchor={markerLeft ? "end" : "start"} fill="var(--warn)">
              First anomaly {hhmm(firstAnomaly)}
            </text>
          )}

          {!readOnly && <rect x={labelW} y={TOP} width={plotW} height={lanesH} fill="transparent" style={{ cursor: "crosshair" }} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={() => setBrush(null)} />}
          {brush && <rect className="rw-brush" x={Math.min(brush.from, brush.to)} y={TOP} width={Math.abs(brush.to - brush.from)} height={lanesH} pointerEvents="none" />}

          {layout.map(({ lane, pins, clusters }) => {
            const laneTop = TOP + lanes.indexOf(lane) * LANE_H;
            return (
              <g key={`pins-${lane}`}>
                {clusters.map((cluster) => {
                  const cy = laneTop + 12;
                  const first = report.timeline[cluster.ids[0]];
                  const zoomTo = (): void => dispatch({ type: "range", range: clampRange([Date.parse(first.timestamp) - CLUSTER_ZOOM_MS / 2, Date.parse(first.timestamp) + CLUSTER_ZOOM_MS / 2], domain) });
                  return (
                    <g
                      key={`cluster-${cluster.x}`}
                      className="rw-pin"
                      role="button"
                      tabIndex={0}
                      aria-label={`${cluster.ids.length} events near ${clock(first.timestamp)} UTC in ${namer.source(lane)}. Activate to zoom in.`}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={zoomTo}
                      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); zoomTo(); } }}
                      onMouseEnter={() => setTooltip({ events: cluster.ids.map((id) => report.timeline[id]), x: cluster.x, y: cy })}
                      onMouseLeave={() => setTooltip(null)}
                      onFocus={() => setTooltip({ events: cluster.ids.map((id) => report.timeline[id]), x: cluster.x, y: cy })}
                      onBlur={() => setTooltip(null)}
                    >
                      <rect className="rw-cluster-shape rw-pin-ring" x={cluster.x - 13} y={cy - 8} width={26} height={16} rx={8} />
                      <text className="rw-cluster-text" x={cluster.x} y={cy + 3.5} textAnchor="middle">{cluster.ids.length}</text>
                    </g>
                  );
                })}
                {pins.map((pin) => {
                  const style = EVENT_STYLES[pin.category];
                  const cy = laneTop + 12 + pin.row * PIN_ROW_H;
                  const selected = investigation.selection?.kind === "event" && investigation.selection.index === pin.index;
                  const select = (): void => dispatch({ type: "select", selection: selected ? null : { kind: "event", index: pin.index } });
                  const show = (): void => setTooltip({ events: [pin.event], x: pin.px, y: cy });
                  return (
                    <g
                      key={pin.index}
                      className="rw-pin"
                      role="button"
                      tabIndex={0}
                      aria-pressed={selected}
                      aria-label={`${clock(pin.event.timestamp)} UTC, ${style.label}, ${namer.source(pin.event.source)}: ${pin.event.description}`}
                      data-selected={selected ? "true" : undefined}
                      data-linked={linkedEvents.has(pin.index) ? "true" : undefined}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={select}
                      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(); } }}
                      onMouseEnter={show}
                      onMouseLeave={() => setTooltip(null)}
                      onFocus={show}
                      onBlur={() => setTooltip(null)}
                    >
                      <circle className="rw-pin-ring" cx={pin.px} cy={cy} r={10} fill="transparent" stroke="transparent" />
                      <PinGlyph shape={style.shape} color={style.color} cx={pin.px} cy={cy} />
                    </g>
                  );
                })}
              </g>
            );
          })}

          <line className="rw-tl-grid" x1={labelW} x2={labelW + plotW} y1={TOP + lanesH} y2={TOP + lanesH} />
          {ticks.map((tick) => (
            <g key={`tick-${tick}`}>
              <line className="rw-tl-grid" x1={x(tick)} x2={x(tick)} y1={TOP + lanesH} y2={TOP + lanesH + 4} />
              <text className="rw-tl-axis-label" x={x(tick)} y={TOP + lanesH + 18} textAnchor="middle">{hhmm(tick)}</text>
            </g>
          ))}
          <text className="rw-tl-axis-label" x={labelW + plotW + RIGHT_PAD - 4} y={TOP + lanesH + 18} textAnchor="end" opacity={ticks.length && x(ticks[ticks.length - 1]) > labelW + plotW - 34 ? 0 : 1}>UTC</text>
        </svg>

        {tooltip && tooltipEvent && tooltipStyle && (
          <div className="rw-tooltip" role="tooltip" style={{ left: Math.min(Math.max(tooltip.x + 12, 0), Math.max(width - 300, 0)), top: tooltip.y + 14 }}>
            {tooltip.events.length === 1 ? (
              <>
                <span className="rw-tooltip-time">{clock(tooltipEvent.timestamp)} UTC</span>
                <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <Badge tone={tooltipStyle.tone}>{tooltipStyle.label}</Badge>
                  <Badge>{namer.source(tooltipEvent.source)}</Badge>
                </span>
                <span className="rw-tooltip-desc">{tooltipEvent.description}</span>
              </>
            ) : (
              <>
                <span className="rw-tooltip-time">{tooltip.events.length} events · activate to zoom in</span>
                {tooltip.events.slice(0, 4).map((event, i) => (
                  <span key={i} className="rw-tooltip-desc"><span className="rw-mono rw-muted">{clock(event.timestamp)}</span> {event.description.slice(0, 70)}</span>
                ))}
                {tooltip.events.length > 4 && <span className="rw-hint">+{tooltip.events.length - 4} more</span>}
              </>
            )}
          </div>
        )}
      </div>

      <div className="rw-legend">
        <span><svg width="12" height="12" aria-hidden="true"><rect width="12" height="12" rx="2" fill="var(--error)" /></svg>Errors per minute</span>
        <span><svg width="16" height="12" aria-hidden="true"><rect width="16" height="12" rx="2" fill="var(--accent)" opacity="0.3" /></svg>Incident window (as requested)</span>
        <span><svg width="16" height="12" aria-hidden="true"><line x1="8" x2="8" y1="0" y2="12" stroke="var(--warn)" strokeWidth="2" /></svg>First detected anomaly</span>
        {readOnly && [...categories.entries()].map(([category]) => {
          const style = EVENT_STYLES[category];
          return <span key={category}><svg width="12" height="12" aria-hidden="true"><PinGlyph shape={style.shape} color={style.color} cx={6} cy={6} /></svg>{style.label}</span>;
        })}
        {custom && <span>Zoomed {hhmm(view[0])}–{hhmm(view[1])} UTC</span>}
      </div>
      <p className="rw-hint">Pins show when events were recorded. Proximity in time does not establish causation.</p>
    </div>
  );
}
