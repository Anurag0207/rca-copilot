/**
 * Everything shown for an analysis result, in one of two modes over the same data and state:
 *   Investigation: summary, metrics, full timeline controls, tabbed investigation views, context sidebar.
 *   Presentation:  a clean composition for demos (see PresentationView).
 */

import React, { useMemo } from "react";
import ContextSidebar from "./ContextSidebar";
import { deriveNotices, deriveOverview } from "./derive";
import EvidenceExplorer from "./EvidenceExplorer";
import HypothesesPanel from "./HypothesesPanel";
import type { TabId } from "./investigation";
import PresentationView from "./PresentationView";
import QueryInspector from "./QueryInspector";
import RecordDrawer from "./RecordDrawer";
import { NoticeList } from "./StatePanels";
import SummaryPanel from "./SummaryPanel";
import Timeline from "./Timeline";
import TimelineEvents from "./TimelineEvents";
import { Panel, Tabs, type TabSpec } from "./ui";
import type { ResultOrigin } from "./useAnalysis";
import { useWorkspace } from "./WorkspaceContext";

interface ResultViewProps {
  present: boolean;
  origin: ResultOrigin;
  running: boolean;
  onRetry: () => void;
  onEdit?: () => void;
  onRerun?: () => void;
}

export default function ResultView({ present, origin, running, onRetry, onEdit, onRerun }: ResultViewProps): React.JSX.Element {
  const { result, state, dispatch, namer, records, linkedEvents } = useWorkspace();
  const allNotices = useMemo(() => deriveNotices(result, namer), [result, namer]);
  // Presentation keeps only notices that change how much to trust the result.
  const notices = present ? allNotices.filter((n) => n.tone !== "info") : allNotices;
  const metrics = useMemo(() => deriveOverview(result, namer), [result, namer]);
  const sources = useMemo(() => result.evidence.map((e) => e.source), [result.evidence]);

  const tabs: TabSpec<TabId>[] = [
    { id: "causes", label: "Root causes", count: result.hypotheses.length },
    { id: "evidence", label: "Evidence", count: records.length },
    { id: "events", label: "Timeline events", count: result.correlation?.timeline.length ?? 0 },
    { id: "queries", label: "Query inspector", count: result.evidence.length },
  ];
  const active: TabId = tabs.some((tab) => tab.id === state.tab) ? state.tab : "causes";

  return (
    <>
      <NoticeList notices={notices} onRetry={onRetry} />
      {present ? (
        <PresentationView origin={origin} />
      ) : (
        <>
          <SummaryPanel result={result} origin={origin} metrics={metrics} running={running} onEdit={onEdit} onRerun={onRerun} />

          {result.correlation && (
            <div id="timeline-panel">
              <Panel title="Cross-source timeline" subtitle="UTC" label="Cross-source timeline">
                <Timeline report={result.correlation} sources={sources} namer={namer} investigation={state} dispatch={dispatch} linkedEvents={linkedEvents} />
              </Panel>
            </div>
          )}

          <div className="rw-split">
            <Panel flush label="Investigation">
              <Tabs tabs={tabs} active={active} onChange={(tab) => dispatch({ type: "tab", tab })} label="Investigation views" />
              <div className="rw-panel-body" role="tabpanel" id={`tabpanel-${active}`} aria-labelledby={`tab-${active}`} tabIndex={0}>
                {active === "causes" && (result.hypotheses.length ? <HypothesesPanel /> : <p className="rw-hint">No hypotheses to show. Evidence and the timeline are still available in the other views.</p>)}
                {active === "evidence" && <EvidenceExplorer />}
                {active === "events" && <TimelineEvents />}
                {active === "queries" && <QueryInspector />}
              </div>
            </Panel>
            <ContextSidebar />
          </div>
          <RecordDrawer />
        </>
      )}
    </>
  );
}
