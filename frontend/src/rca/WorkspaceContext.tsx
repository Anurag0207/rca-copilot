/** Read-only view of the current analysis plus the investigation state, shared by every panel. */

import React, { createContext, useContext, useMemo } from "react";
import type { ConnectorHealth, EvidenceRecord, RCAResult } from "../api/client";
import { buildCitationIndex, type CitationIndex } from "./derive";
import type { DisplayNamer } from "./displayNames";
import { linkedRecordIds, type InvestigationAction, type InvestigationState } from "./investigation";

export interface Workspace {
  result: RCAResult;
  namer: DisplayNamer;
  state: InvestigationState;
  dispatch: React.Dispatch<InvestigationAction>;
  citations: CitationIndex;
  health: ConnectorHealth[] | null;
  /** Cited evidence records, oldest first. */
  records: EvidenceRecord[];
  /** Record ids tied to the current selection. */
  linkedRecords: ReadonlySet<string>;
  /** Timeline event indices tied to the current selection (excluding a directly selected event). */
  linkedEvents: ReadonlySet<number>;
  /** Move the viewport to the timeline panel. */
  scrollToTimeline: () => void;
}

const WorkspaceContext = createContext<Workspace | null>(null);

export function useWorkspace(): Workspace {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error("useWorkspace must be used inside <WorkspaceProvider>");
  return value;
}

interface ProviderProps {
  result: RCAResult;
  namer: DisplayNamer;
  state: InvestigationState;
  dispatch: React.Dispatch<InvestigationAction>;
  health: ConnectorHealth[] | null;
  children: React.ReactNode;
}

export function WorkspaceProvider({ result, namer, state, dispatch, health, children }: ProviderProps): React.JSX.Element {
  const citations = useMemo(() => buildCitationIndex(result), [result]);
  const records = useMemo(() => Object.values(result.cited_records).sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp)), [result]);
  const timeline = result.correlation?.timeline;
  const linkedRecords = useMemo(() => linkedRecordIds(state.selection, timeline ?? []), [state.selection, timeline]);
  const linkedEvents = useMemo(() => {
    const events = new Set<number>();
    if (state.selection?.kind === "record") citations.recordEvents.get(state.selection.id)?.forEach((index) => events.add(index));
    return events;
  }, [state.selection, citations]);

  const value = useMemo<Workspace>(
    () => ({
      result, namer, state, dispatch, citations, health, records, linkedRecords, linkedEvents,
      scrollToTimeline: () => document.getElementById("timeline-panel")?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }),
    }),
    [result, namer, state, dispatch, citations, health, records, linkedRecords, linkedEvents],
  );
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}
