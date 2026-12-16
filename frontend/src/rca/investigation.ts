/**
 * Investigation state: which tab is open, what is selected, and the evidence/timeline filters.
 * Kept as a pure reducer so cross-linking behaviour (hypothesis -> evidence -> timeline) is testable.
 */

import type { EvidenceRecord, TimelineEvent } from "../api/client";
import { severityOf, type EventCategory } from "./derive";

export type TabId = "causes" | "evidence" | "events" | "queries";

/** What the engineer is currently tracing. Selecting an event or a record highlights everything linked to it. */
export type Selection = { kind: "event"; index: number } | { kind: "record"; id: string } | null;

export interface EvidenceFilters {
  query: string;
  /** Selected source names; empty means all. */
  sources: string[];
  /** Selected severities; empty means all. */
  severities: string[];
  /** Only records cited by this hypothesis rank. */
  hypothesis: number | null;
}

/** Which time range the timeline shows: the automatic focus on the incident, or the full historical context. */
export type RangeMode = "focus" | "full";

export interface InvestigationState {
  tab: TabId;
  selection: Selection;
  evidenceFilters: EvidenceFilters;
  hiddenCategories: EventCategory[];
  hiddenSources: string[];
  rangeMode: RangeMode;
  /** A custom zoomed range [startMs, endMs] (drag or zoom buttons); overrides rangeMode while set. */
  range: [number, number] | null;
  /** Hypothesis cards the user opened or closed, by rank. Unlisted cards use their default (the lead is open). */
  hypothesisOpen: Record<number, boolean>;
  /** Query inspector sources the user opened or closed, by source name. Unlisted sources are collapsed. */
  sourceOpen: Record<string, boolean>;
  /** Evidence record shown in the details drawer. Transient: not restored after a reload. */
  drawer: string | null;
}

export const EMPTY_EVIDENCE_FILTERS: EvidenceFilters = { query: "", sources: [], severities: [], hypothesis: null };

export const INITIAL_INVESTIGATION: InvestigationState = {
  tab: "causes",
  selection: null,
  evidenceFilters: EMPTY_EVIDENCE_FILTERS,
  hiddenCategories: [],
  hiddenSources: [],
  rangeMode: "focus",
  range: null,
  hypothesisOpen: {},
  sourceOpen: {},
  drawer: null,
};

export type InvestigationAction =
  | { type: "reset" }
  | { type: "tab"; tab: TabId }
  | { type: "select"; selection: Selection }
  | { type: "showEvidenceFor"; rank: number }
  | { type: "filterEvidence"; patch: Partial<EvidenceFilters> }
  | { type: "clearEvidenceFilters" }
  | { type: "toggleCategory"; category: EventCategory }
  | { type: "toggleSource"; source: string }
  | { type: "range"; range: [number, number] | null }
  | { type: "rangeMode"; mode: RangeMode }
  | { type: "toggleHypothesis"; rank: number; open: boolean }
  | { type: "setSourceOpen"; source: string; open: boolean }
  | { type: "drawer"; id: string | null }
  | { type: "restore"; state: InvestigationState };

function toggled<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

export function investigationReducer(state: InvestigationState, action: InvestigationAction): InvestigationState {
  switch (action.type) {
    case "reset":
      return INITIAL_INVESTIGATION;
    case "tab":
      return { ...state, tab: action.tab };
    case "select":
      return { ...state, selection: action.selection };
    case "showEvidenceFor":
      return { ...state, tab: "evidence", evidenceFilters: { ...EMPTY_EVIDENCE_FILTERS, hypothesis: action.rank } };
    case "filterEvidence":
      return { ...state, evidenceFilters: { ...state.evidenceFilters, ...action.patch } };
    case "clearEvidenceFilters":
      return { ...state, evidenceFilters: EMPTY_EVIDENCE_FILTERS };
    case "toggleCategory":
      return { ...state, hiddenCategories: toggled(state.hiddenCategories, action.category) };
    case "toggleSource":
      return { ...state, hiddenSources: toggled(state.hiddenSources, action.source) };
    case "range":
      return { ...state, range: action.range };
    case "rangeMode":
      return { ...state, rangeMode: action.mode, range: null };
    case "toggleHypothesis":
      return { ...state, hypothesisOpen: { ...state.hypothesisOpen, [action.rank]: action.open } };
    case "setSourceOpen":
      return { ...state, sourceOpen: { ...state.sourceOpen, [action.source]: action.open } };
    case "drawer":
      return { ...state, drawer: action.id };
    case "restore":
      return action.state;
  }
}

/** Evidence record ids linked to the current selection (an event's cited records, or the record itself). */
export function linkedRecordIds(selection: Selection, timeline: TimelineEvent[]): ReadonlySet<string> {
  if (!selection) return new Set();
  if (selection.kind === "record") return new Set([selection.id]);
  return new Set(timeline[selection.index]?.record_ids ?? []);
}

export function filterRecords(
  records: EvidenceRecord[],
  filters: EvidenceFilters,
  recordHypotheses: ReadonlyMap<string, number[]>,
): EvidenceRecord[] {
  const needle = filters.query.trim().toLowerCase();
  return records.filter((record) => {
    if (filters.sources.length && !filters.sources.includes(record.source)) return false;
    if (filters.severities.length && !filters.severities.includes(severityOf(record))) return false;
    if (filters.hypothesis !== null && !recordHypotheses.get(record.id)?.includes(filters.hypothesis)) return false;
    if (!needle) return true;
    return [record.message, record.id, record.source, record.level ?? ""].some((field) => field.toLowerCase().includes(needle));
  });
}

// ── Timeline range maths ────────────────────────────────────────────────────

const MIN_RANGE_MS = 60_000;

/** Keep a range inside the domain and at least one minute wide. */
export function clampRange(range: [number, number], domain: [number, number]): [number, number] {
  const width = Math.min(Math.max(range[1] - range[0], MIN_RANGE_MS), domain[1] - domain[0]);
  const start = Math.min(Math.max(range[0], domain[0]), domain[1] - width);
  return [start, start + width];
}

/** Zoom around the view's centre; factor < 1 zooms in, > 1 zooms out. Zooming out to the full domain returns null. */
export function zoomRange(view: [number, number], domain: [number, number], factor: number): [number, number] | null {
  const centre = (view[0] + view[1]) / 2;
  const half = ((view[1] - view[0]) * factor) / 2;
  const next = clampRange([centre - half, centre + half], domain);
  return next[1] - next[0] >= domain[1] - domain[0] ? null : next;
}
