import { describe, expect, it } from "vitest";
import { makeResult } from "../test/fixtures";
import { FOCUS_LEAD_MS, focusRange, placeEvents, sameRange, timelineDomain } from "./timelineMath";

describe("focusRange", () => {
  const report = makeResult().correlation!;

  it("focuses from shortly before the incident to its end, inside the full domain", () => {
    const range = focusRange(report)!;
    const [start, end] = timelineDomain(report);
    expect(range[0]).toBe(Date.parse(report.incident_window.start) - FOCUS_LEAD_MS);
    expect(range[1]).toBe(end);
    expect(range[0]).toBeGreaterThan(start);
  });

  it("starts earlier when the first anomaly precedes the incident window", () => {
    const early = { ...report, first_anomaly_at: new Date(Date.parse(report.incident_window.start) - 20 * 60_000).toISOString() };
    expect(focusRange(early)![0]).toBe(Date.parse(report.incident_window.start) - 30 * 60_000);
  });

  it("returns null when the focus would be almost the whole range anyway", () => {
    const short = { ...report, baseline_window: { start: new Date(Date.parse(report.incident_window.start) - 5 * 60_000).toISOString(), end: report.incident_window.start } };
    expect(focusRange(short)).toBeNull();
  });

  it("compares ranges by value", () => {
    expect(sameRange([1, 2], [1, 2])).toBe(true);
    expect(sameRange([1, 2], [1, 3])).toBe(false);
    expect(sameRange(null, null)).toBe(true);
    expect(sameRange(null, [1, 2])).toBe(false);
  });
});

describe("placeEvents", () => {
  it("leaves well separated events as single pins in the first row", () => {
    const { pins, clusters } = placeEvents([{ id: 0, x: 100 }, { id: 1, x: 200 }, { id: 2, x: 300 }], 14, 3);
    expect(pins.map((p) => p.row)).toEqual([0, 0, 0]);
    expect(clusters).toEqual([]);
  });

  it("stacks a few close events in separate rows without moving them horizontally", () => {
    const { pins, clusters } = placeEvents([{ id: 0, x: 100 }, { id: 1, x: 105 }, { id: 2, x: 110 }, { id: 3, x: 300 }], 14, 3);
    expect(pins.filter((p) => p.id < 3).map((p) => [p.id, p.x, p.row])).toEqual([[0, 100, 0], [1, 105, 1], [2, 110, 2]]);
    expect(pins.find((p) => p.id === 3)?.row).toBe(0);
    expect(clusters).toEqual([]);
  });

  it("collapses a dense group into one cluster that still lists every event", () => {
    const { pins, clusters } = placeEvents([100, 104, 108, 112, 116].map((x, id) => ({ id, x })), 14, 3);
    expect(pins).toEqual([]);
    expect(clusters).toHaveLength(1);
    expect(clusters[0].ids).toEqual([0, 1, 2, 3, 4]);
    expect(clusters[0].x).toBe(108);
  });

  it("copes with unsorted input and many events", () => {
    const items = Array.from({ length: 200 }, (_, id) => ({ id, x: (id * 37) % 1000 }));
    const { pins, clusters } = placeEvents(items, 14, 3);
    const placed = pins.length + clusters.reduce((sum, c) => sum + c.ids.length, 0);
    expect(placed).toBe(200);
  });
});
