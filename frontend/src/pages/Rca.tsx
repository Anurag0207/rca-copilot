/**
 * RCA Copilot: the landing page (Home) and the investigation workspace, in one route.
 *
 * Where state lives (see rca/persistence.ts):
 *   URL          /?a=<analysis id>&tab=&sel=&view=   Home is `/`; an investigation is `/?a=…`
 *   backend      the analysis results (/rca/analyses): opening one fetches the saved result and never re-runs it
 *   localStorage the unfinished form, per-analysis UI state (filters, zoom, expanded sections) and light preferences
 * A re-run is always an explicit action and creates a new saved analysis.
 */

import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { AnalysisSummary, ConnectorHealth, rca } from "../api/client";
import AppHeader, { downloadMarkdown } from "../rca/AppHeader";
import { scenarioDraft, type DemoScenario } from "../rca/demoScenarios";
import { IDENTITY_NAMER, makeDisplayNamer } from "../rca/displayNames";
import { defaultDraft, describeCompletion, isoToForm } from "../rca/format";
import IncidentConfig from "../rca/IncidentConfig";
import { INITIAL_INVESTIGATION, investigationReducer } from "../rca/investigation";
import Landing from "../rca/Landing";
import {
  clearUiState, initialStateFor, loadDraft, loadPrefs, markPendingRun, parseUrlState, purgeLegacyHistory, readPendingRun, saveDraft, saveUiState, savePrefs, writeUrlState,
  type PendingRun, type ViewMode,
} from "../rca/persistence";
import ResultView from "../rca/ResultView";
import { FailurePanel, InterruptedNotice, ProgressPanel, RestoringSkeleton, StaleBanner } from "../rca/StatePanels";
import type { IncidentDraft } from "../rca/types";
import { useAnalysis } from "../rca/useAnalysis";
import { WorkspaceProvider } from "../rca/WorkspaceContext";
import "../styles/rca.css";
import "../styles/rca-landing.css";

const RECOVERY_POLL_MS = 15_000;
const RECOVERY_GIVE_UP_MS = 8 * 60_000;
const DRAFT_SAVE_DELAY_MS = 400;

export default function Rca(): React.JSX.Element {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const url = useMemo(() => parseUrlState(searchParams.toString()), [searchParams]);
  const urlRef = useRef(url);
  urlRef.current = url;

  /** The Investigation/Presentation choice. `?view=` wins; without it the last chosen mode is used. */
  const [storedView, setStoredView] = useState<ViewMode>(() => loadPrefs().view);
  const view: ViewMode = url.view ?? storedView;
  const setView = useCallback((next: ViewMode): void => {
    setStoredView(next);
    savePrefs({ view: next });
    setSearchParams((prev) => new URLSearchParams(writeUrlState(prev.toString(), { view: next })), { replace: true });
  }, [setSearchParams]);

  const [draft, setDraft] = useState<IncidentDraft>(() => loadDraft() ?? defaultDraft());
  const [formOpen, setFormOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [investigation, dispatch] = useReducer(investigationReducer, INITIAL_INVESTIGATION);
  const analysis = useAnalysis();
  const { phase, result, origin, failure } = analysis;
  const running = phase === "running";

  const [health, setHealth] = useState<ConnectorHealth[] | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const loadHealth = useCallback(async (): Promise<void> => {
    setHealthError(null);
    try {
      const data = await rca.connectorsHealth();
      if (!Array.isArray(data)) throw new Error("unexpected health payload");
      setHealth(data);
    } catch {
      setHealth(null);
      setHealthError("Couldn't load source status");
    }
  }, []);

  /** null until the first load finishes, so the page can show a skeleton instead of a false "no investigations". */
  const [history, setHistory] = useState<AnalysisSummary[] | null>(null);
  const refreshHistory = useCallback(async (): Promise<void> => {
    try {
      setHistory(await rca.listAnalyses());
    } catch {
      setHistory([]);
    }
  }, []);

  /** Add or remove the analysis id in the URL. Pushing makes Back return to where the user was. */
  const showAnalysis = useCallback((id: string | null, replace = false): void => {
    setSearchParams((prev) => new URLSearchParams(writeUrlState(prev.toString(), { analysisId: id, tab: null, selection: null })), { replace });
  }, [setSearchParams]);

  useEffect(() => {
    purgeLegacyHistory();
    void loadHealth();
    void refreshHistory();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The URL names an analysis the page is not showing: fetch the saved result. This never starts an analysis.
  useEffect(() => {
    const id = url.analysisId;
    if (!id || running || analysis.result?.analysis_id === id) return;
    void analysis.open(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url.analysisId]);

  // A saved analysis that is gone or unreadable must not be retried on every reload.
  useEffect(() => {
    if ((failure?.kind === "missing" || failure?.kind === "incompatible") && urlRef.current.analysisId) showAnalysis(null, true);
  }, [failure, showAnalysis]);

  // When a different result becomes current, rebuild the investigation state from defaults, saved UI state and the URL.
  const resultKey = result ? `${result.analysis_id ?? "unsaved"}|${result.completed_at ?? ""}` : null;
  const restoredKey = useRef<string | null>(null);
  useEffect(() => {
    if (!result || !resultKey) return;
    dispatch({ type: "restore", state: initialStateFor(result, urlRef.current) });
    const { incident } = result;
    setDraft({ service: incident.service, start: isoToForm(incident.start), end: isoToForm(incident.end), symptom: incident.symptom });
    setFormOpen(false);
    restoredKey.current = resultKey;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resultKey]);

  // Keep the URL's tab and selection in step with the investigation (replace, so Back is not flooded).
  useEffect(() => {
    if (!result?.analysis_id || restoredKey.current !== resultKey || !urlRef.current.analysisId) return;
    setSearchParams((prev) => {
      const next = writeUrlState(prev.toString(), { tab: investigation.tab, selection: investigation.selection });
      return next === prev.toString() ? prev : new URLSearchParams(next);
    }, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [investigation.tab, investigation.selection, resultKey]);

  // Persist this analysis's UI state (filters, zoom, expanded sections) shortly after it changes.
  useEffect(() => {
    const id = result?.analysis_id;
    if (!id || restoredKey.current !== resultKey) return;
    const timer = window.setTimeout(() => saveUiState(id, investigation), 300);
    return () => window.clearTimeout(timer);
  }, [investigation, result?.analysis_id, resultKey]);

  // Keep an unfinished form across reloads: only what the user typed, never results or logs.
  useEffect(() => {
    const timer = window.setTimeout(() => saveDraft(draft), DRAFT_SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [draft]);

  // An analysis that was running when the page reloaded cannot be reattached to, but the server keeps working
  // and saves the result. Watch the saved list for it.
  const [interrupted, setInterrupted] = useState<PendingRun | null>(() => (url.analysisId ? null : readPendingRun()));
  const [recoveredId, setRecoveredId] = useState<string | null>(null);
  useEffect(() => {
    if (!interrupted) return;
    let cancelled = false;
    const check = async (): Promise<void> => {
      try {
        const list = await rca.listAnalyses(10);
        const match = list.find(
          (a) => a.service === interrupted.service && Date.parse(a.start) === Date.parse(interrupted.start) && Date.parse(a.end) === Date.parse(interrupted.end) && Date.parse(a.completed_at) >= Date.parse(interrupted.startedAt) - 5000,
        );
        if (!cancelled && match) {
          setHistory(list);
          setRecoveredId(match.id);
        }
      } catch {
        /* keep waiting */
      }
    };
    void check();
    const timer = window.setInterval(() => {
      if (Date.now() - Date.parse(interrupted.startedAt) > RECOVERY_GIVE_UP_MS) window.clearInterval(timer);
      else void check();
    }, RECOVERY_POLL_MS);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [interrupted]);
  const dismissInterrupted = (): void => {
    markPendingRun(null);
    setInterrupted(null);
    setRecoveredId(null);
  };

  // Home shows the landing page even if an unsaved result is still in memory; running again leaves it.
  const [leftUnsaved, setLeftUnsaved] = useState(false);

  const run = useCallback(async (): Promise<void> => {
    setInterrupted(null);
    setLeftUnsaved(false);
    const next = await analysis.run(draft);
    if (!next) return;
    if (next.analysis_id) {
      showAnalysis(next.analysis_id);
      void refreshHistory();
    } else {
      showAnalysis(null, true);
    }
  }, [analysis, draft, refreshHistory, showAnalysis]);

  const goHome = useCallback((): void => {
    setLeftUnsaved(true);
    analysis.dismissFailure();
    setFormOpen(false);
    showAnalysis(null);
  }, [analysis, showAnalysis]);

  const openSaved = useCallback((id: string): void => {
    if (!running) showAnalysis(id);
  }, [running, showAnalysis]);

  const forget = useCallback(async (id: string | null): Promise<void> => {
    try {
      if (id) await rca.deleteAnalysis(id);
      else await rca.clearAnalyses();
    } catch {
      /* the list is refreshed below, so a failed delete simply stays visible */
    }
    clearUiState(id);
    if (!id || id === result?.analysis_id) {
      analysis.clear();
      showAnalysis(null, true);
    }
    void refreshHistory();
  }, [analysis, refreshHistory, result?.analysis_id, showAnalysis]);

  const focusForm = (): void => {
    document.getElementById("new-investigation")?.scrollIntoView({ behavior: "smooth", block: "center" });
    window.setTimeout(() => document.getElementById("rca-service")?.focus(), 250);
  };

  const exportSaved = useCallback(async (id: string): Promise<void> => {
    try {
      downloadMarkdown(await rca.getAnalysis(id), IDENTITY_NAMER);
    } catch {
      /* a missing or unreadable analysis cannot be exported; the list refresh shows what remains */
      void refreshHistory();
    }
  }, [refreshHistory]);

  const loadScenario = (scenario: DemoScenario): void => {
    setDraft(scenarioDraft(scenario));
    focusForm();
  };
  const prefill = (entry: AnalysisSummary): void => {
    setDraft({ service: entry.service, start: isoToForm(entry.start), end: isoToForm(entry.end), symptom: entry.symptom });
    focusForm();
  };

  // Searching shows the matching saved investigations, which live on Home.
  const onQuery = (next: string): void => {
    setQuery(next);
    if (next.trim() && (url.analysisId || result)) goHome();
  };
  const goSources = (): void => {
    goHome();
    window.setTimeout(() => document.getElementById("sources-heading")?.scrollIntoView({ behavior: "smooth", block: "center" }), 120);
  };

  const onHome = !url.analysisId && !running && !(result && !result.analysis_id && !leftUnsaved);
  const page = onHome ? "home" : "investigation";
  const present = view === "present" && page === "investigation";

  // Escape cancels a running analysis, otherwise leaves Presentation mode.
  const cancelRef = useRef(analysis.cancel);
  cancelRef.current = analysis.cancel;
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      if (running) cancelRef.current();
      else if (present) setView("investigation");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [running, present, setView]);

  const namer = useMemo(() => makeDisplayNamer(result?.evidence ?? [], present), [result, present]);
  const serviceSuggestions = useMemo(() => [...new Set([draft.service, ...(history ?? []).map((h) => h.service)].filter(Boolean))], [draft.service, history]);
  const restoring = phase === "restoring" || (Boolean(url.analysisId) && !result && !failure);
  const completedLabel = result?.completed_at ? describeCompletion(result.completed_at).label : null;

  const notices = (
    <>
      {interrupted && !result && (
        <InterruptedNotice
          onOpen={recoveredId ? () => { const id = recoveredId; dismissInterrupted(); openSaved(id); } : null}
          onRerun={() => { setDraft((d) => ({ ...d, service: interrupted.service, start: isoToForm(interrupted.start), end: isoToForm(interrupted.end) })); dismissInterrupted(); focusForm(); }}
          onDismiss={dismissInterrupted}
        />
      )}
      {failure && !running && <FailurePanel failure={failure} onRetry={() => void run()} onNew={() => analysis.dismissFailure()} />}
    </>
  );

  return (
    <div className="rca-root" data-page={page}>
      <AppHeader
        page={page}
        onHome={goHome}
        onDataChat={() => navigate("/data-chat")}
        onSources={goSources}
        query={query}
        onQuery={onQuery}
        health={health}
        healthError={healthError}
        onRefreshHealth={() => void loadHealth()}
        history={history ?? []}
        currentId={page === "investigation" ? result?.analysis_id ?? null : null}
        onOpen={openSaved}
        onDelete={(id) => void forget(id)}
        onClearAll={() => void forget(null)}
        result={page === "investigation" ? result : null}
        view={view}
        onViewChange={setView}
        namer={namer}
      />

      <main className="rw-scroll">
        {page === "home" ? (
          <Landing
            draft={draft}
            onDraftChange={setDraft}
            onSubmit={() => void run()}
            running={running}
            serviceSuggestions={serviceSuggestions}
            health={health}
            healthError={healthError}
            onRefreshHealth={() => void loadHealth()}
            history={history}
            query={query}
            onClearQuery={() => setQuery("")}
            onOpen={openSaved}
            onRerun={prefill}
            onExport={(id) => void exportSaved(id)}
            onDelete={(id) => void forget(id)}
            onLoadScenario={loadScenario}
            notices={notices}
          />
        ) : (
          <div className="rw-column">
            {notices}

            {formOpen && !running && !restoring && (
              <IncidentConfig draft={draft} onChange={setDraft} onSubmit={() => { setFormOpen(false); void run(); }} running={running} serviceSuggestions={serviceSuggestions} hideImport={present} />
            )}

            {restoring && !result && <RestoringSkeleton />}
            {running && <ProgressPanel elapsedSeconds={analysis.elapsedSeconds} onCancel={analysis.cancel} sources={health?.map((h) => h.name)} hasPrevious={Boolean(result)} />}

            {result && origin && (
              <>
                {running && <StaleBanner completedLabel={completedLabel} />}
                <div className={running ? "rw-stale rw-stack" : "rw-stack"} aria-busy={running} style={{ gap: "var(--s4)" }}>
                  <WorkspaceProvider result={result} namer={namer} state={investigation} dispatch={dispatch} health={health}>
                    <ResultView
                      present={present}
                      origin={origin}
                      running={running}
                      onRetry={() => void run()}
                      onEdit={present ? undefined : () => setFormOpen(true)}
                      onRerun={present ? undefined : () => void run()}
                    />
                  </WorkspaceProvider>
                </div>
              </>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
