/** Pure timeline layout helpers: the default focused range, and how nearby event pins are stacked or clustered. */

import type { CorrelationReport } from "../api/client";
import { clampRange } from "./investigation";

/** The focused view starts this long before the incident, so the lead-up is visible. */
export const FOCUS_LEAD_MS = 10 * 60_000;
/** Do not bother focusing when it would show almost the whole range anyway. */
const FOCUS_USEFUL_BELOW = 0.85;

export function timelineDomain(report: CorrelationReport): [number, number] {
  return [Date.parse(report.baseline_window.start), Date.parse(report.incident_window.end)];
}

/**
 * The default focused range: from shortly before the incident (or the first anomaly, if earlier) to the end of
 * the incident window. Returns null when that is nearly the full range, so "Focused" and "Full" would be the same.
 * Earlier events are never discarded: they stay reachable through the full-context view.
 */
export function focusRange(report: CorrelationReport): [number, number] | null {
  const domain = timelineDomain(report);
  const incidentStart = Date.parse(report.incident_window.start);
  const firstAnomaly = report.first_anomaly_at ? Date.parse(report.first_anomaly_at) : Number.POSITIVE_INFINITY;
  const range = clampRange([Math.min(incidentStart, firstAnomaly) - FOCUS_LEAD_MS, domain[1]], domain);
  return (range[1] - range[0]) / (domain[1] - domain[0]) >= FOCUS_USEFUL_BELOW ? null : range;
}

export function sameRange(a: [number, number] | null, b: [number, number] | null): boolean {
  return a === b || (a !== null && b !== null && a[0] === b[0] && a[1] === b[1]);
}

export interface PlaceInput {
  id: number;
  x: number;
}

export interface PlacedPin extends PlaceInput {
  row: number;
}

export interface Cluster {
  x: number;
  ids: number[];
}

/**
 * Lay out event pins along one lane. Pins closer than `gap` pixels form a group: a group of up to `maxStack`
 * pins is stacked in separate rows (each keeps its true x position), a larger group becomes one cluster marker.
 * Nothing is hidden: a cluster lists every event it contains.
 */
export function placeEvents(items: PlaceInput[], gap: number, maxStack: number): { pins: PlacedPin[]; clusters: Cluster[] } {
  const sorted = [...items].sort((a, b) => a.x - b.x);
  const groups: PlaceInput[][] = [];
  for (const item of sorted) {
    const last = groups[groups.length - 1];
    if (last && item.x - last[last.length - 1].x < gap) last.push(item);
    else groups.push([item]);
  }
  const pins: PlacedPin[] = [];
  const clusters: Cluster[] = [];
  for (const group of groups) {
    if (group.length <= maxStack) group.forEach((item, row) => pins.push({ ...item, row }));
    else clusters.push({ x: group.reduce((sum, item) => sum + item.x, 0) / group.length, ids: group.map((item) => item.id) });
  }
  return { pins, clusters };
}
