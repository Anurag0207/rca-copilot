import { describe, expect, it } from "vitest";
import { makeResult } from "../test/fixtures";
import { buildCitationIndex } from "./derive";
import { clampRange, EMPTY_EVIDENCE_FILTERS, filterRecords, INITIAL_INVESTIGATION, investigationReducer, linkedRecordIds, zoomRange } from "./investigation";

describe("investigationReducer", () => {
  it("opens the Evidence tab filtered to a hypothesis", () => {
    const next = investigationReducer({ ...INITIAL_INVESTIGATION, evidenceFilters: { ...EMPTY_EVIDENCE_FILTERS, query: "old" } }, { type: "showEvidenceFor", rank: 2 });
    expect(next.tab).toBe("evidence");
    expect(next.evidenceFilters).toEqual({ query: "", sources: [], severities: [], hypothesis: 2 });
  });

  it("selects, merges filter patches, toggles lists and resets", () => {
    let state = investigationReducer(INITIAL_INVESTIGATION, { type: "select", selection: { kind: "record", id: "a#1" } });
    expect(state.selection).toEqual({ kind: "record", id: "a#1" });
    state = investigationReducer(state, { type: "filterEvidence", patch: { query: "timeout" } });
    state = investigationReducer(state, { type: "filterEvidence", patch: { severities: ["error"] } });
    expect(state.evidenceFilters).toMatchObject({ query: "timeout", severities: ["error"] });
    state = investigationReducer(state, { type: "toggleCategory", category: "deploy" });
    state = investigationReducer(state, { type: "toggleSource", source: "deploys" });
    expect(state.hiddenCategories).toEqual(["deploy"]);
    expect(state.hiddenSources).toEqual(["deploys"]);
    state = investigationReducer(state, { type: "toggleCategory", category: "deploy" });
    expect(state.hiddenCategories).toEqual([]);
    expect(investigationReducer(state, { type: "reset" })).toBe(INITIAL_INVESTIGATION);
  });
});

describe("linkedRecordIds", () => {
  const timeline = makeResult().correlation!.timeline;
  it("links an event to the records it cites and a record to itself", () => {
    expect([...linkedRecordIds({ kind: "event", index: 3 }, timeline)]).toEqual(["app-logs#500", "app-logs#499"]);
    expect([...linkedRecordIds({ kind: "record", id: "x#1" }, timeline)]).toEqual(["x#1"]);
    expect(linkedRecordIds(null, timeline).size).toBe(0);
  });
});

describe("filterRecords", () => {
  const result = makeResult();
  const records = Object.values(result.cited_records);
  const { recordHypotheses } = buildCitationIndex(result);
  const ids = (filters: Partial<typeof EMPTY_EVIDENCE_FILTERS>) => filterRecords(records, { ...EMPTY_EVIDENCE_FILTERS, ...filters }, recordHypotheses).map((r) => r.id);

  it("returns everything without filters", () => expect(ids({})).toHaveLength(4));

  it("searches message, id and source case-insensitively", () => {
    expect(ids({ query: "29335MS" })).toEqual(["app-logs#500"]);
    expect(ids({ query: "deploys#1" })).toEqual(["deploys#1"]);
    expect(ids({ query: "  " })).toHaveLength(4);
  });

  it("filters by source, severity and citing hypothesis", () => {
    expect(ids({ sources: ["deploys"] })).toEqual(["deploys#0", "deploys#1"]);
    expect(ids({ severities: ["error"] })).toEqual(["app-logs#500", "app-logs#499"]);
    expect(ids({ hypothesis: 2 })).toEqual(["deploys#1"]);
    expect(ids({ hypothesis: 1, severities: ["error"], query: "30240" })).toEqual(["app-logs#499"]);
  });
});

describe("zoom maths", () => {
  const domain: [number, number] = [0, 100 * 60_000];

  it("keeps ranges inside the domain and at least a minute wide", () => {
    expect(clampRange([-500, 10_000], domain)).toEqual([0, 60_000]);
    expect(clampRange([99 * 60_000, 120 * 60_000], domain)[1]).toBe(domain[1]);
  });

  it("zooms around the centre and returns null at full range", () => {
    expect(zoomRange(domain, domain, 0.5)).toEqual([25 * 60_000, 75 * 60_000]);
    expect(zoomRange([25 * 60_000, 75 * 60_000], domain, 2)).toBeNull();
  });
});
