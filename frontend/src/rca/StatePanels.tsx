/** Empty, loading, in-progress, failure and notice states for the investigation workspace. */

import React from "react";
import { DEMO_SEED_COMMAND } from "./config";
import type { ResultNotice } from "./derive";
import type { AnalysisFailure } from "./failures";
import { formatElapsed } from "./format";
import { Banner, Panel, Skeleton } from "./ui";

export function EmptyState({ onLoadDemo }: { onLoadDemo: () => void }): React.JSX.Element {
  return (
    <Panel flush label="No incident selected">
      <div className="rw-empty">
        <h2>No incident selected</h2>
        <p>
          Enter a service and a time window, or open a recent analysis, then run the analysis. Results show a cross-source timeline, ranked
          root-cause hypotheses with their cited evidence, and the queries each source ran.
        </p>
        <button type="button" className="rw-btn" onClick={onLoadDemo}>Load demo incident</button>
        <p className="rw-hint">The demo incident uses synthetic data. Seed it with <code>{DEMO_SEED_COMMAND}</code></p>
      </div>
    </Panel>
  );
}

/** Shown while a saved analysis is fetched. It never triggers a new analysis. */
export function RestoringSkeleton(): React.JSX.Element {
  return (
    <div className="rw-stack" role="status" aria-live="polite" aria-label="Loading the saved investigation">
      <span className="rw-sr-only">Loading the saved investigation</span>
      <div className="rw-panel" style={{ padding: "var(--s5)", display: "grid", gap: "var(--s3)" }}>
        <Skeleton height={12} width={160} />
        <Skeleton height={24} width="60%" />
        <Skeleton height={14} width="40%" />
      </div>
      <div className="rw-panel" style={{ padding: "var(--s5)", display: "grid", gap: "var(--s3)" }}>
        <Skeleton height={14} width={180} />
        <Skeleton height={140} />
      </div>
    </div>
  );
}

const STAGES = [
  { name: "Collect", text: "Queries each connected source in parallel. The language model plans one bounded query per source." },
  { name: "Correlate", text: "Deterministic spike detection, error clustering and a cross-source timeline." },
  { name: "Rank", text: "The language model ranks hypotheses that must cite real evidence." },
] as const;

interface ProgressProps {
  elapsedSeconds: number;
  onCancel: () => void;
  /** Names of the enabled sources, from the live connector list (not execution state). */
  sources?: string[];
  /** True when a previous result is still shown below. */
  hasPrevious: boolean;
}

/**
 * The backend answers one request and does not stream stage events, so no stage is marked done and there is no
 * percentage. What is shown is real: elapsed time, and which sources the analysis will use.
 */
export function ProgressPanel({ elapsedSeconds, onCancel, sources, hasPrevious }: ProgressProps): React.JSX.Element {
  return (
    <Panel
      title="Analysis in progress"
      actions={<><span className="rw-mono rw-muted" aria-label="Elapsed time">{formatElapsed(elapsedSeconds)}</span><button type="button" className="rw-btn rw-btn-sm" onClick={onCancel}>Cancel (Esc)</button></>}
    >
      <div role="status" aria-live="polite" className="rw-sr-only">Analysis running, {formatElapsed(elapsedSeconds)} elapsed</div>
      <div className="rw-indeterminate" aria-hidden="true" />
      <ol className="rw-stages">
        {STAGES.map((stage, index) => (
          <li key={stage.name} className="rw-stage">
            <strong>{index + 1}. {stage.name}</strong>
            <span className="rw-hint">{stage.text}</span>
          </li>
        ))}
      </ol>
      {sources && sources.length > 0 && <p className="rw-hint">Sources this analysis will query: <strong style={{ color: "var(--text)", fontWeight: 500 }}>{sources.join(", ")}</strong></p>}
      <p className="rw-hint">
        The server reports one result when the run completes, so per-stage progress isn't shown. Local models can take several minutes on CPU.
        {hasPrevious ? " The previous result stays available below." : ""} Reloading the page does not cancel the run on the server; if it finishes, it appears under Recent analyses.
      </p>
    </Panel>
  );
}

export function StaleBanner({ completedLabel }: { completedLabel: string | null }): React.JSX.Element {
  return (
    <Banner tone="info" title="Showing the previous analysis">
      {completedLabel ? `It completed at ${completedLabel}. ` : ""}A new analysis is running and will replace it when it finishes.
    </Banner>
  );
}

export function FailurePanel({ failure, onRetry, onNew }: { failure: AnalysisFailure; onRetry: () => void; onNew: () => void }): React.JSX.Element {
  const unavailable = failure.kind === "missing" || failure.kind === "incompatible";
  return (
    <Banner
      tone={failure.kind === "cancelled" ? "info" : "error"}
      title={failure.title}
      actions={
        unavailable
          ? <button type="button" className="rw-btn rw-btn-sm" onClick={onNew}>Start a new analysis</button>
          : <button type="button" className="rw-btn rw-btn-sm" onClick={onRetry}>Retry</button>
      }
    >
      {failure.detail}
    </Banner>
  );
}

export function InterruptedNotice({ onOpen, onRerun, onDismiss }: { onOpen: (() => void) | null; onRerun: () => void; onDismiss: () => void }): React.JSX.Element {
  return (
    <Banner
      tone="warn"
      title={onOpen ? "The analysis that was running has finished" : "An analysis was running when this page reloaded"}
      actions={
        <div style={{ display: "flex", gap: "var(--s2)" }}>
          {onOpen ? <button type="button" className="rw-btn rw-btn-sm rw-btn-primary" onClick={onOpen}>Open result</button> : <button type="button" className="rw-btn rw-btn-sm" onClick={onRerun}>Re-run</button>}
          <button type="button" className="rw-btn rw-btn-sm rw-btn-ghost" onClick={onDismiss}>Dismiss</button>
        </div>
      }
    >
      {onOpen
        ? "It completed on the server while the page was reloading. Its result was saved."
        : "The browser can't reattach to a running analysis. The server keeps working, so it should appear under Recent analyses when it finishes. This notice updates if it does."}
    </Banner>
  );
}

export function NoticeList({ notices, onRetry }: { notices: ResultNotice[]; onRetry?: () => void }): React.JSX.Element | null {
  if (notices.length === 0) return null;
  return (
    <div className="rw-stack" style={{ gap: "var(--s2)" }}>
      {notices.map((notice) => (
        <Banner
          key={notice.id}
          tone={notice.tone}
          title={notice.title}
          actions={notice.id === "ranking-failed" && onRetry ? <button type="button" className="rw-btn rw-btn-sm" onClick={onRetry}>Retry</button> : undefined}
        >
          {notice.detail}
        </Banner>
      ))}
    </div>
  );
}
