import { useCallback, useEffect, useRef, useState } from "react";
import { rca, type RCAResult } from "../api/client";
import { classifyError, type AnalysisFailure } from "./failures";
import { formToIso } from "./format";
import { useElapsedSeconds } from "./hooks";
import { markPendingRun } from "./persistence";
import type { IncidentDraft } from "./types";

/** idle: nothing in flight. restoring: fetching a saved analysis. running: an analysis request is in flight. */
export type AnalysisPhase = "idle" | "restoring" | "running";

/** fresh: produced by a run in this session. saved: loaded from the backend, with its original completion time. */
export type ResultOrigin = "fresh" | "saved";

/**
 * One analysis at a time. The current result stays available while a re-run is in flight (the UI marks it as the
 * previous execution), and a second run is refused while one is already running, so a double click, a held Enter
 * key or a re-render can never start a duplicate analysis.
 */
export function useAnalysis() {
  const [phase, setPhase] = useState<AnalysisPhase>("idle");
  const [result, setResult] = useState<RCAResult | null>(null);
  const [origin, setOrigin] = useState<ResultOrigin | null>(null);
  const [failure, setFailure] = useState<AnalysisFailure | null>(null);
  const controller = useRef<AbortController | null>(null);
  const phaseRef = useRef<AnalysisPhase>("idle");
  const elapsedSeconds = useElapsedSeconds(phase === "running");

  const enter = (next: AnalysisPhase): void => {
    phaseRef.current = next;
    setPhase(next);
  };

  useEffect(() => () => controller.current?.abort(), []);

  const run = useCallback(async (draft: IncidentDraft): Promise<RCAResult | null> => {
    if (phaseRef.current === "running") return null;
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    enter("running");
    setFailure(null);
    markPendingRun({ startedAt: new Date().toISOString(), service: draft.service.trim(), start: formToIso(draft.start), end: formToIso(draft.end) });
    try {
      const next = await rca.analyze(
        { service: draft.service.trim(), start: formToIso(draft.start), end: formToIso(draft.end), symptom: draft.symptom },
        current.signal,
      );
      if (controller.current !== current) return null;
      setResult(next);
      setOrigin("fresh");
      markPendingRun(null);
      enter("idle");
      return next;
    } catch (error) {
      if (controller.current !== current) return null;
      setFailure(classifyError(error));
      markPendingRun(null);
      enter("idle");
      return null;
    }
  }, []);

  /** Open a saved analysis. Never calls the analysis endpoint. */
  const open = useCallback(async (id: string): Promise<RCAResult | null> => {
    if (phaseRef.current === "running") return null;
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    enter("restoring");
    setFailure(null);
    try {
      const saved = await rca.getAnalysis(id, current.signal);
      if (controller.current !== current) return null;
      setResult(saved);
      setOrigin("saved");
      enter("idle");
      return saved;
    } catch (error) {
      if (controller.current !== current) return null;
      setFailure(classifyError(error));
      enter("idle");
      return null;
    }
  }, []);

  const cancel = useCallback(() => {
    if (phaseRef.current === "running") markPendingRun(null);
    controller.current?.abort();
  }, []);

  /** Forget the current result (for example after deleting it). */
  const clear = useCallback(() => {
    setResult(null);
    setOrigin(null);
    setFailure(null);
  }, []);

  const dismissFailure = useCallback(() => setFailure(null), []);

  return { phase, result, origin, failure, elapsedSeconds, run, open, cancel, clear, dismissFailure };
}
