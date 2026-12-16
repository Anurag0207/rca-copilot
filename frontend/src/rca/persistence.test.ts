import { describe, expect, it } from "vitest";
import { makeResult } from "../test/fixtures";
import { INITIAL_INVESTIGATION } from "./investigation";
import {
  clearUiState, decodeSelection, encodeSelection, initialStateFor, loadPrefs, loadUiState, markPendingRun, parseUrlState, purgeLegacyHistory, readPendingRun,
  reconcileWithResult, sanitizeUiState, saveUiState, savePrefs, writeUrlState,
} from "./persistence";

class FakeStore {
  data = new Map<string, string>();
  getItem(key: string): string | null { return this.data.get(key) ?? null; }
  setItem(key: string, value: string): void { this.data.set(key, value); }
  removeItem(key: string): void { this.data.delete(key); }
}

describe("URL state", () => {
  it("parses the analysis id, tab, selection and view", () => {
    expect(parseUrlState("?a=abc&tab=evidence&sel=r.deploys%231&view=present")).toEqual({
      analysisId: "abc", tab: "evidence", selection: { kind: "record", id: "deploys#1" }, view: "present",
    });
    expect(parseUrlState("?sel=e.3").selection).toEqual({ kind: "event", index: 3 });
  });

  it("ignores values it does not understand", () => {
    expect(parseUrlState("?tab=nope&sel=zzz&view=huge")).toEqual({ analysisId: null, tab: null, selection: null, view: null });
    expect(decodeSelection("e.-1")).toBeNull();
    expect(decodeSelection("e.1.5")).toBeNull();
    expect(decodeSelection("r.")).toBeNull();
  });

  it("round-trips selections, including ids with special characters", () => {
    for (const selection of [{ kind: "event" as const, index: 7 }, { kind: "record" as const, id: "app-logs#500 & more" }]) {
      expect(decodeSelection(encodeSelection(selection))).toEqual(selection);
    }
    const search = writeUrlState("", { selection: { kind: "record", id: "app-logs#500 & more" } });
    expect(parseUrlState(search).selection).toEqual({ kind: "record", id: "app-logs#500 & more" });
  });

  it("changes only the parameters it owns and removes cleared ones", () => {
    const start = "a=abc&tab=evidence&sel=e.1&view=present&utm=keep";
    expect(writeUrlState(start, { tab: "causes", selection: null })).toBe("a=abc&view=present&utm=keep");
    expect(writeUrlState(start, { analysisId: "xyz" })).toContain("a=xyz");
    expect(writeUrlState("", { tab: "queries", analysisId: "q" })).toBe("a=q&tab=queries");
  });
});

describe("sanitizeUiState", () => {
  it("keeps valid fields", () => {
    const saved = {
      tab: "evidence", selection: { kind: "event", index: 2 }, hiddenCategories: ["deploy"], hiddenSources: ["metrics"], rangeMode: "full", range: [10, 20],
      evidenceFilters: { query: "timeout", sources: ["app-logs"], severities: ["error"], hypothesis: 2 }, hypothesisOpen: { 1: false, 3: true }, sourceOpen: { "app-logs": true },
    };
    expect(sanitizeUiState(saved)).toEqual({ ...saved, hypothesisOpen: { "1": false, "3": true } });
  });

  it("drops anything malformed instead of throwing", () => {
    expect(sanitizeUiState(null)).toEqual({});
    expect(sanitizeUiState("garbage")).toEqual({});
    const dirty = sanitizeUiState({
      tab: "hacked", selection: { kind: "event", index: -4 }, hiddenCategories: [1, 2], rangeMode: "sideways", range: [20, 10],
      evidenceFilters: { query: 5, sources: "x", severities: [1], hypothesis: 1.5 }, hypothesisOpen: { a: true, 2: "yes" }, sourceOpen: [1],
    });
    expect(dirty).toEqual({ evidenceFilters: { query: "", sources: [], severities: [], hypothesis: null } });
  });

  it("never restores the drawer, which is transient", () => {
    expect(sanitizeUiState({ drawer: "deploys#0" })).toEqual({});
  });
});

describe("reconcileWithResult", () => {
  const result = makeResult();

  it("drops a selection that this result does not contain", () => {
    expect(reconcileWithResult({ ...INITIAL_INVESTIGATION, selection: { kind: "event", index: 99 } }, result).selection).toBeNull();
    expect(reconcileWithResult({ ...INITIAL_INVESTIGATION, selection: { kind: "record", id: "ghost#1" } }, result).selection).toBeNull();
    expect(reconcileWithResult({ ...INITIAL_INVESTIGATION, selection: { kind: "record", id: "deploys#0" } }, result).selection).toEqual({ kind: "record", id: "deploys#0" });
    expect(reconcileWithResult({ ...INITIAL_INVESTIGATION, selection: { kind: "event", index: 1 } }, result).selection).toEqual({ kind: "event", index: 1 });
  });

  it("drops sources that are no longer part of the analysis", () => {
    const state = { ...INITIAL_INVESTIGATION, hiddenSources: ["metrics", "deploys"], evidenceFilters: { ...INITIAL_INVESTIGATION.evidenceFilters, sources: ["gone", "app-logs"] } };
    const next = reconcileWithResult(state, result);
    expect(next.hiddenSources).toEqual(["deploys"]);
    expect(next.evidenceFilters.sources).toEqual(["app-logs"]);
  });
});

describe("per-analysis UI state", () => {
  it("saves and loads, and survives corrupt storage", () => {
    const store = new FakeStore();
    saveUiState("a1", { ...INITIAL_INVESTIGATION, tab: "events", hiddenCategories: ["deploy"] }, store);
    expect(loadUiState("a1", store)).toMatchObject({ tab: "events", hiddenCategories: ["deploy"] });
    expect(loadUiState("never-saved", store)).toEqual({});
    store.setItem("rca-copilot-ui-v1:a1", "{corrupt");
    expect(loadUiState("a1", store)).toEqual({});
    expect(loadUiState("a1", null)).toEqual({});
  });

  it("keeps only the 30 most recent analyses", () => {
    const store = new FakeStore();
    for (let i = 0; i < 35; i++) saveUiState(`id-${i}`, INITIAL_INVESTIGATION, store);
    expect(store.getItem("rca-copilot-ui-v1:id-0")).toBeNull();
    expect(store.getItem("rca-copilot-ui-v1:id-4")).toBeNull();
    expect(store.getItem("rca-copilot-ui-v1:id-5")).not.toBeNull();
    expect(store.getItem("rca-copilot-ui-v1:id-34")).not.toBeNull();
  });

  it("clears one analysis or all of them", () => {
    const store = new FakeStore();
    saveUiState("a", INITIAL_INVESTIGATION, store);
    saveUiState("b", INITIAL_INVESTIGATION, store);
    clearUiState("a", store);
    expect(loadUiState("a", store)).toEqual({});
    expect(store.getItem("rca-copilot-ui-v1:b")).not.toBeNull();
    clearUiState(null, store);
    expect(store.getItem("rca-copilot-ui-v1:b")).toBeNull();
  });

  it("never stores results, logs or queries", () => {
    const store = new FakeStore();
    saveUiState("a", INITIAL_INVESTIGATION, store);
    const stored = [...store.data.values()].join("\n");
    expect(stored).not.toMatch(/HikariPool|query_used|hypotheses|message/);
  });
});

describe("initialStateFor", () => {
  const result = { ...makeResult(), analysis_id: "saved-1", completed_at: "2026-03-12T14:55:00Z" };
  const noUrl = { analysisId: null, tab: null, selection: null, view: null } as const;

  it("starts from defaults for a new analysis", () => {
    expect(initialStateFor(result, noUrl, new FakeStore())).toEqual(INITIAL_INVESTIGATION);
  });

  it("applies saved UI state, then lets the URL win for tab and selection", () => {
    const store = new FakeStore();
    saveUiState("saved-1", { ...INITIAL_INVESTIGATION, tab: "events", rangeMode: "full", selection: { kind: "event", index: 1 } }, store);
    const restored = initialStateFor(result, noUrl, store);
    expect(restored).toMatchObject({ tab: "events", rangeMode: "full", selection: { kind: "event", index: 1 } });
    const fromUrl = initialStateFor(result, { ...noUrl, tab: "queries", selection: { kind: "record", id: "deploys#0" } }, store);
    expect(fromUrl).toMatchObject({ tab: "queries", rangeMode: "full", selection: { kind: "record", id: "deploys#0" } });
  });

  it("drops a URL selection the result does not contain", () => {
    expect(initialStateFor(result, { ...noUrl, selection: { kind: "event", index: 50 } }, new FakeStore()).selection).toBeNull();
  });
});

describe("preferences and recovery markers", () => {
  it("defaults, saves and merges preferences", () => {
    const store = new FakeStore();
    expect(loadPrefs(store)).toEqual({ view: "investigation", lastAnalysisId: null });
    savePrefs({ view: "present" }, store);
    savePrefs({ lastAnalysisId: "x" }, store);
    expect(loadPrefs(store)).toEqual({ view: "present", lastAnalysisId: "x" });
    store.setItem("rca-copilot-prefs-v1", "nope");
    expect(loadPrefs(store)).toEqual({ view: "investigation", lastAnalysisId: null });
  });

  it("removes the old localStorage history that kept full results in the browser", () => {
    const store = new FakeStore();
    store.setItem("rca-copilot-history-v1", '[{"result":{}}]');
    purgeLegacyHistory(store);
    expect(store.getItem("rca-copilot-history-v1")).toBeNull();
  });

  it("marks and reads a run that was in flight", () => {
    const store = new FakeStore();
    const run = { startedAt: "2026-03-12T14:55:00Z", service: "svc", start: "2026-03-12T14:32:00Z", end: "2026-03-12T14:52:00Z" };
    markPendingRun(run, store);
    expect(readPendingRun(store)).toEqual(run);
    markPendingRun(null, store);
    expect(readPendingRun(store)).toBeNull();
    store.setItem("rca-copilot-pending-v1", '{"service":1}');
    expect(readPendingRun(store)).toBeNull();
  });
});

import { clearDraft, loadDraft, saveDraft } from "./persistence";

describe("unfinished form", () => {
  const draft = { service: "checkout-api", start: "2026-03-12T14:32", end: "2026-03-12T14:52", symptom: "errors" };

  it("round-trips what the user typed and nothing else", () => {
    const store = new FakeStore();
    saveDraft(draft, store);
    expect(loadDraft(store)).toEqual(draft);
    expect(Object.keys(JSON.parse(store.getItem("rca-copilot-draft-v1")!)).sort()).toEqual(["end", "service", "start", "symptom"]);
    clearDraft(store);
    expect(loadDraft(store)).toBeNull();
  });

  it("rejects malformed or hand-edited drafts", () => {
    const store = new FakeStore();
    for (const bad of ["{corrupt", '{"service":1}', JSON.stringify({ ...draft, start: "yesterday" }), JSON.stringify({ ...draft, symptom: 5 }), "null"]) {
      store.setItem("rca-copilot-draft-v1", bad);
      expect(loadDraft(store)).toBeNull();
    }
    expect(loadDraft(null)).toBeNull();
  });

  it("limits the size of stored text", () => {
    const store = new FakeStore();
    saveDraft({ ...draft, service: "s".repeat(1000), symptom: "x".repeat(10_000) }, store);
    const loaded = loadDraft(store)!;
    expect(loaded.service).toHaveLength(255);
    expect(loaded.symptom).toHaveLength(2000);
  });
});
