/**
 * Where investigation state lives, and what is allowed to be stored.
 *
 *   URL          navigation: which analysis, tab, selection and view mode (shareable, survives reload)
 *   localStorage per-analysis UI state (filters, zoom, expanded sections) and light preferences
 *   backend      the analysis results themselves (see /rca/analyses): never stored in the browser
 *
 * localStorage never holds results, log lines, queries or credentials. Everything read back is validated,
 * because stored data can be missing, stale, edited by hand or written by an older version.
 */

import type { EventCategory } from "./derive";
import { EMPTY_EVIDENCE_FILTERS, INITIAL_INVESTIGATION, type EvidenceFilters, type InvestigationState, type RangeMode, type Selection, type TabId } from "./investigation";
import type { RCAResult } from "../api/client";
import type { IncidentDraft } from "./types";

// ── URL state ───────────────────────────────────────────────────────────────

export type ViewMode = "investigation" | "present";

export interface UrlState {
  analysisId: string | null;
  tab: TabId | null;
  selection: Selection;
  view: ViewMode | null;
}

const TABS: readonly TabId[] = ["causes", "evidence", "events", "queries"];

export function encodeSelection(selection: Selection): string | null {
  if (!selection) return null;
  return selection.kind === "event" ? `e.${selection.index}` : `r.${selection.id}`;
}

export function decodeSelection(raw: string | null): Selection {
  if (!raw) return null;
  if (raw.startsWith("e.")) {
    const index = Number(raw.slice(2));
    return Number.isInteger(index) && index >= 0 ? { kind: "event", index } : null;
  }
  return raw.startsWith("r.") && raw.length > 2 ? { kind: "record", id: raw.slice(2) } : null;
}

export function parseUrlState(search: string): UrlState {
  const params = new URLSearchParams(search);
  const tab = params.get("tab");
  const view = params.get("view");
  return {
    analysisId: params.get("a") || null,
    tab: TABS.includes(tab as TabId) ? (tab as TabId) : null,
    selection: decodeSelection(params.get("sel")),
    view: view === "present" || view === "investigation" ? view : null,
  };
}

/** Apply changes to a query string, leaving parameters this module does not own untouched. `null` removes a value. */
export function writeUrlState(search: string, patch: { analysisId?: string | null; tab?: TabId | null; selection?: Selection; view?: ViewMode | null }): string {
  const params = new URLSearchParams(search);
  const set = (key: string, value: string | null): void => (value === null ? params.delete(key) : params.set(key, value));
  if ("analysisId" in patch) set("a", patch.analysisId ?? null);
  if ("tab" in patch) set("tab", patch.tab && patch.tab !== "causes" ? patch.tab : null);
  if ("selection" in patch) set("sel", encodeSelection(patch.selection ?? null));
  if ("view" in patch) set("view", patch.view ?? null);
  return params.toString();
}

// ── Per-analysis UI state ───────────────────────────────────────────────────

const UI_PREFIX = "rca-copilot-ui-v1:";
const UI_INDEX = "rca-copilot-ui-index";
const UI_KEEP = 30;
const LEGACY_HISTORY_KEY = "rca-copilot-history-v1";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function defaultStore(): Store | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const isStringArray = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string");
const isRecordOf = <T>(value: unknown, check: (item: unknown) => item is T): value is Record<string, T> =>
  typeof value === "object" && value !== null && !Array.isArray(value) && Object.values(value).every(check);
const isBool = (value: unknown): value is boolean => typeof value === "boolean";

/** Turn untrusted stored data into a safe partial state; anything malformed is dropped, never thrown. */
export function sanitizeUiState(raw: unknown): Partial<InvestigationState> {
  if (typeof raw !== "object" || raw === null) return {};
  const input = raw as Record<string, unknown>;
  const out: Partial<InvestigationState> = {};
  if (TABS.includes(input.tab as TabId)) out.tab = input.tab as TabId;
  if (input.selection === null || (typeof input.selection === "object" && input.selection !== null)) {
    const sel = input.selection as { kind?: unknown; index?: unknown; id?: unknown } | null;
    if (sel === null) out.selection = null;
    else if (sel.kind === "event" && Number.isInteger(sel.index) && (sel.index as number) >= 0) out.selection = { kind: "event", index: sel.index as number };
    else if (sel.kind === "record" && typeof sel.id === "string" && sel.id) out.selection = { kind: "record", id: sel.id };
  }
  if (isStringArray(input.hiddenCategories)) out.hiddenCategories = input.hiddenCategories as EventCategory[];
  if (isStringArray(input.hiddenSources)) out.hiddenSources = input.hiddenSources;
  if (input.rangeMode === "focus" || input.rangeMode === "full") out.rangeMode = input.rangeMode as RangeMode;
  if (Array.isArray(input.range) && input.range.length === 2 && input.range.every((n) => typeof n === "number" && Number.isFinite(n)) && input.range[0] < input.range[1]) {
    out.range = [input.range[0], input.range[1]];
  } else if (input.range === null) out.range = null;
  if (typeof input.evidenceFilters === "object" && input.evidenceFilters !== null) {
    const f = input.evidenceFilters as Record<string, unknown>;
    const filters: EvidenceFilters = {
      query: typeof f.query === "string" ? f.query : "",
      sources: isStringArray(f.sources) ? f.sources : [],
      severities: isStringArray(f.severities) ? f.severities : [],
      hypothesis: typeof f.hypothesis === "number" && Number.isInteger(f.hypothesis) ? f.hypothesis : null,
    };
    out.evidenceFilters = filters;
  }
  if (isRecordOf(input.hypothesisOpen, isBool)) {
    out.hypothesisOpen = Object.fromEntries(Object.entries(input.hypothesisOpen).filter(([key]) => Number.isInteger(Number(key)))) as Record<number, boolean>;
  }
  if (isRecordOf(input.sourceOpen, isBool)) out.sourceOpen = input.sourceOpen;
  return out;
}

/** Drop references to things the result does not contain (a selection from a different run, a stale zoom). */
export function reconcileWithResult(state: InvestigationState, result: RCAResult): InvestigationState {
  const events = result.correlation?.timeline.length ?? 0;
  const { selection } = state;
  const valid =
    selection === null ||
    (selection.kind === "event" ? selection.index < events : selection.id in result.cited_records);
  const sources = new Set(result.evidence.map((e) => e.source));
  return {
    ...state,
    selection: valid ? selection : null,
    hiddenSources: state.hiddenSources.filter((s) => sources.has(s)),
    evidenceFilters: { ...state.evidenceFilters, sources: state.evidenceFilters.sources.filter((s) => sources.has(s)) },
  };
}

export function saveUiState(analysisId: string, state: InvestigationState, store: Store | null = defaultStore()): void {
  if (!store) return;
  try {
    store.setItem(UI_PREFIX + analysisId, JSON.stringify(state));
    const index = [analysisId, ...(JSON.parse(store.getItem(UI_INDEX) ?? "[]") as string[]).filter((id) => id !== analysisId)];
    for (const stale of index.slice(UI_KEEP)) store.removeItem(UI_PREFIX + stale);
    store.setItem(UI_INDEX, JSON.stringify(index.slice(0, UI_KEEP)));
  } catch {
    /* storage blocked or full: UI state is a convenience */
  }
}

export function loadUiState(analysisId: string, store: Store | null = defaultStore()): Partial<InvestigationState> {
  if (!store) return {};
  try {
    return sanitizeUiState(JSON.parse(store.getItem(UI_PREFIX + analysisId) ?? "null"));
  } catch {
    return {};
  }
}

export function clearUiState(analysisId: string | null, store: Store | null = defaultStore()): void {
  if (!store) return;
  try {
    const index = JSON.parse(store.getItem(UI_INDEX) ?? "[]") as string[];
    const doomed = analysisId ? [analysisId] : index;
    for (const id of doomed) store.removeItem(UI_PREFIX + id);
    store.setItem(UI_INDEX, JSON.stringify(analysisId ? index.filter((id) => id !== analysisId) : []));
  } catch {
    /* ignore */
  }
}

/** The investigation state to show for a result: defaults, then saved UI state, then the URL, validated against the result. */
export function initialStateFor(result: RCAResult, url: UrlState, store: Store | null = defaultStore()): InvestigationState {
  const saved = result.analysis_id ? loadUiState(result.analysis_id, store) : {};
  const merged: InvestigationState = {
    ...INITIAL_INVESTIGATION,
    ...saved,
    evidenceFilters: { ...EMPTY_EVIDENCE_FILTERS, ...(saved.evidenceFilters ?? {}) },
    ...(url.tab ? { tab: url.tab } : {}),
    ...(url.selection ? { selection: url.selection } : {}),
  };
  return reconcileWithResult(merged, result);
}

// ── Light preferences ───────────────────────────────────────────────────────

const PREFS_KEY = "rca-copilot-prefs-v1";
const PENDING_KEY = "rca-copilot-pending-v1";

export interface Prefs {
  view: ViewMode;
  lastAnalysisId: string | null;
}

export function loadPrefs(store: Store | null = defaultStore()): Prefs {
  try {
    const raw = JSON.parse(store?.getItem(PREFS_KEY) ?? "null") as Partial<Prefs> | null;
    return { view: raw?.view === "present" ? "present" : "investigation", lastAnalysisId: typeof raw?.lastAnalysisId === "string" ? raw.lastAnalysisId : null };
  } catch {
    return { view: "investigation", lastAnalysisId: null };
  }
}

export function savePrefs(patch: Partial<Prefs>, store: Store | null = defaultStore()): void {
  if (!store) return;
  try {
    store.setItem(PREFS_KEY, JSON.stringify({ ...loadPrefs(store), ...patch }));
  } catch {
    /* ignore */
  }
}

/** Remove the previous localStorage history, which kept full results (including log lines) in the browser. */
export function purgeLegacyHistory(store: Store | null = defaultStore()): void {
  try {
    store?.removeItem(LEGACY_HISTORY_KEY);
  } catch {
    /* ignore */
  }
}

// ── Marker for an analysis that was running when the page reloaded ─────────

export interface PendingRun {
  startedAt: string;
  service: string;
  start: string;
  end: string;
}

function sessionStore(): Store | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function markPendingRun(run: PendingRun | null, store: Store | null = sessionStore()): void {
  try {
    if (run) store?.setItem(PENDING_KEY, JSON.stringify(run));
    else store?.removeItem(PENDING_KEY);
  } catch {
    /* ignore */
  }
}

export function readPendingRun(store: Store | null = sessionStore()): PendingRun | null {
  try {
    const raw = JSON.parse(store?.getItem(PENDING_KEY) ?? "null") as Partial<PendingRun> | null;
    return raw && typeof raw.startedAt === "string" && typeof raw.service === "string" && typeof raw.start === "string" && typeof raw.end === "string" ? (raw as PendingRun) : null;
  } catch {
    return null;
  }
}

// ── Unfinished incident form ────────────────────────────────────────────────

const DRAFT_KEY = "rca-copilot-draft-v1";
const FORM_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/** The form the user was filling in. It holds only what they typed (service, window, symptom): no results or secrets. */
export function loadDraft(store: Store | null = defaultStore()): IncidentDraft | null {
  try {
    const raw = JSON.parse(store?.getItem(DRAFT_KEY) ?? "null") as Partial<IncidentDraft> | null;
    if (!raw || typeof raw.service !== "string" || typeof raw.symptom !== "string") return null;
    if (typeof raw.start !== "string" || typeof raw.end !== "string" || !FORM_TIME.test(raw.start) || !FORM_TIME.test(raw.end)) return null;
    return { service: raw.service.slice(0, 255), start: raw.start, end: raw.end, symptom: raw.symptom.slice(0, 2000) };
  } catch {
    return null;
  }
}

export function saveDraft(draft: IncidentDraft, store: Store | null = defaultStore()): void {
  try {
    store?.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    /* ignore */
  }
}

export function clearDraft(store: Store | null = defaultStore()): void {
  try {
    store?.removeItem(DRAFT_KEY);
  } catch {
    /* ignore */
  }
}
