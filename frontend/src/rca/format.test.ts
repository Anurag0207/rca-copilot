import { describe, expect, it } from "vitest";
import { expandQueryUsed } from "../api/rcaAdapter";
import { computeTicks, demoDraft, describeCompletion, findEventIndexForRecord, formatElapsed, formatWindow, hhmm, incidentTitle, isValidWindow, offsetLabel, parseIncidentJson } from "./format";

describe("computeTicks", () => {
  const start = Date.parse("2026-01-15T09:00:00Z");
  const end = Date.parse("2026-01-15T10:20:00Z");

  it("returns evenly spaced ticks on round minutes inside the range", () => {
    const ticks = computeTicks(start, end, 7);
    expect(ticks.map(hhmm)).toEqual(["09:00", "09:15", "09:30", "09:45", "10:00", "10:15"]);
    expect(new Set(ticks.slice(1).map((t, i) => t - ticks[i])).size).toBe(1);
  });

  it("adapts the step when zoomed in", () => {
    const zoomed = computeTicks(Date.parse("2026-01-15T10:00:00Z"), Date.parse("2026-01-15T10:10:00Z"), 7);
    expect(zoomed.map(hhmm)).toEqual(["10:00", "10:02", "10:04", "10:06", "10:08", "10:10"]);
  });

  it("returns nothing for an empty or inverted range", () => {
    expect(computeTicks(start, start, 7)).toEqual([]);
    expect(computeTicks(end, start, 7)).toEqual([]);
  });
});

describe("incident input", () => {
  it("validates that end is after start", () => {
    expect(isValidWindow({ service: "a", start: "2026-01-15T10:00", end: "2026-01-15T10:20", symptom: "" })).toBe(true);
    expect(isValidWindow({ service: "a", start: "2026-01-15T10:20", end: "2026-01-15T10:20", symptom: "" })).toBe(false);
    expect(isValidWindow({ service: "a", start: "", end: "2026-01-15T10:20", symptom: "" })).toBe(false);
  });

  it("parses the JSON printed by the seed script and rejects anything else", () => {
    const text = '{"service":"x","start":"2026-01-15T10:00:00+00:00","end":"2026-01-15T10:20:00+00:00","symptom":"s"}';
    expect(parseIncidentJson(text)).toEqual({ service: "x", start: "2026-01-15T10:00", end: "2026-01-15T10:20", symptom: "s" });
    expect(parseIncidentJson('{"service":"x"}')).toBeNull();
    expect(parseIncidentJson("not json")).toBeNull();
    expect(parseIncidentJson('{"service":"x","start":"nope","end":"nope"}')).toBeNull();
  });

  it("builds the demo draft from the configured anchor", () => {
    expect(demoDraft()).toMatchObject({ start: "2026-03-12T14:32", end: "2026-03-12T14:52" });
  });
});

describe("formatting", () => {
  it("formats windows, offsets and elapsed time", () => {
    expect(formatWindow("2026-01-15T10:00:00Z", "2026-01-15T10:20:00Z")).toBe("2026-01-15 10:00 → 10:20 UTC");
    expect(formatWindow("2026-01-15T23:50:00Z", "2026-01-16T00:10:00Z")).toBe("2026-01-15 23:50 → 2026-01-16 00:10 UTC");
    expect(offsetLabel(-180)).toBe("-3m00s");
    expect(offsetLabel(7)).toBe("+0m07s");
    expect(offsetLabel(null)).toBe("");
    expect(formatElapsed(65)).toBe("1:05");
  });

  it("finds the timeline event that cites a record", () => {
    const events = [{ record_ids: ["a#0"] }, { record_ids: ["b#1", "b#2"] }] as never;
    expect(findEventIndexForRecord(events, "b#2")).toBe(1);
    expect(findEventIndexForRecord(events, "zzz")).toBe(-1);
  });
});

describe("expandQueryUsed", () => {
  it("expands the double-encoded context/focus payload built by the collector", () => {
    const inner = JSON.stringify({ index: "app-logs-*", query: { bool: { filter: [{ term: { service: "svc" } }] } }, size: 2000 });
    const parsed = JSON.parse(expandQueryUsed(JSON.stringify({ context: inner, focus: inner })));
    expect(typeof parsed.context).toBe("object");
    expect(parsed.focus.query.bool.filter[0].term.service).toBe("svc");
    expect(expandQueryUsed(JSON.stringify({ context: inner }))).not.toContain('\\"');
  });

  it("leaves single-encoded, non-JSON and plain values untouched", () => {
    expect(JSON.parse(expandQueryUsed('{"size":2000}'))).toEqual({ size: 2000 });
    expect(expandQueryUsed("not json {")).toBe("not json {");
    expect(JSON.parse(expandQueryUsed(JSON.stringify({ a: "{broken", b: "hello" })))).toEqual({ a: "{broken", b: "hello" });
  });
});

describe("describeCompletion", () => {
  const now = Date.parse("2026-03-12T15:00:00Z");

  it("shows the time for today and the date for earlier days", () => {
    expect(describeCompletion("2026-03-12T14:55:00Z", now)).toEqual({ label: "14:55 UTC", ago: "5 min ago" });
    expect(describeCompletion("2026-03-11T09:10:00Z", now)).toEqual({ label: "2026-03-11 09:10 UTC", ago: "1 d ago" });
    expect(describeCompletion("2026-03-12T14:59:50Z", now).ago).toBe("just now");
    expect(describeCompletion("2026-03-12T12:00:00Z", now).ago).toBe("3 h ago");
  });

  it("copes with unreadable timestamps", () => {
    expect(describeCompletion("not a date", now).label).toBe("unknown time");
  });
});

describe("incidentTitle", () => {
  it("uses the first sentence of the symptom, shortened if needed, or a generic title", () => {
    expect(incidentTitle("Checkout is failing. Customers are angry.", "svc")).toBe("Checkout is failing.");
    expect(incidentTitle("", "checkout-api")).toBe("checkout-api incident");
    expect(incidentTitle("x".repeat(300), "svc", 20)).toHaveLength(20);
  });
});

import { activePreset, formatWindowLong, presetWindow, WINDOW_PRESETS } from "./format";

describe("time-window shortcuts", () => {
  const now = new Date("2026-03-12T15:00:40Z");

  it("builds a window that ends now (to the minute) and starts N minutes earlier", () => {
    expect(presetWindow(30, now)).toEqual({ start: "2026-03-12T14:30", end: "2026-03-12T15:00" });
    expect(presetWindow(60, now)).toEqual({ start: "2026-03-12T14:00", end: "2026-03-12T15:00" });
  });

  it("recognises which shortcut a draft matches", () => {
    const draft = (minutes: number) => ({ service: "svc", symptom: "", ...presetWindow(minutes, now) });
    for (const preset of WINDOW_PRESETS) expect(activePreset(draft(preset.minutes), now)).toBe(preset.id);
    expect(activePreset(draft(45), now)).toBeNull();
    expect(activePreset({ service: "svc", symptom: "", start: "2026-03-12T10:00", end: "2026-03-12T10:30" }, now)).toBeNull();
    expect(activePreset({ service: "svc", symptom: "", start: "", end: "" }, now)).toBeNull();
  });

  it("writes long, readable windows", () => {
    expect(formatWindowLong("2026-03-12T14:32:00Z", "2026-03-12T14:52:00Z")).toBe("12 Mar 2026, 14:32 – 14:52 UTC");
    expect(formatWindowLong("2026-03-12T23:50:00Z", "2026-03-13T00:10:00Z")).toBe("12 Mar 2026, 23:50 – 13 Mar 2026, 00:10 UTC");
  });
});
