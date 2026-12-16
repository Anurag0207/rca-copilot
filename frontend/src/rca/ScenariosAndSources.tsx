/** Demo scenario cards and the connected-sources panel for the landing page. */

import React from "react";
import type { ConnectorHealth } from "../api/client";
import { DEMO_SCENARIOS, scenarioAvailability, SOURCE_LABELS, sourceKind, type DemoScenario } from "./demoScenarios";
import { Badge, Dot } from "./ui";

/** A response slower than this is shown as degraded. The API reports only healthy or not, plus latency. */
export const SLOW_SOURCE_MS = 1000;

const TYPE_LABELS: Record<string, string> = { elasticsearch: "Elasticsearch", mongodb: "MongoDB", hive: "Hive" };

interface ScenariosProps {
  health: ConnectorHealth[] | null;
  onLoad: (scenario: DemoScenario) => void;
}

export function DemoScenarios({ health, onLoad }: ScenariosProps): React.JSX.Element {
  return (
    <section className="rl-section" aria-labelledby="scenarios-heading">
      <header className="rl-section-head">
        <div>
          <h2 className="rl-h2" id="scenarios-heading">Explore demo scenarios</h2>
          <p className="rw-hint">Synthetic incidents with real data behind them. Load one into the form, then run the investigation.</p>
        </div>
      </header>
      <div className="rl-cards">
        {DEMO_SCENARIOS.map((scenario) => {
          const availability = scenarioAvailability(scenario, health);
          return (
            <article key={scenario.id} className="rw-panel rl-card" aria-label={scenario.name}>
              <div className="rl-card-top">
                <h3 className="rl-card-title">{scenario.name}</h3>
                <Badge>{scenario.complexity}</Badge>
              </div>
              <p className="rl-card-symptom">“{scenario.symptom}”</p>
              <p className="rw-hint">{scenario.highlights}</p>
              <div className="rl-card-sources">
                {scenario.sources.map((kind) => <Badge key={kind}>{SOURCE_LABELS[kind]}</Badge>)}
              </div>
              <div className="rl-card-foot">
                <button type="button" className="rw-btn rw-btn-sm" onClick={() => onLoad(scenario)} disabled={!availability.available}>Load scenario</button>
                {!availability.available && <span className="rw-hint" role="status">{availability.reason}</span>}
              </div>
            </article>
          );
        })}
      </div>
      <details className="rw-disclosure rl-troubleshoot">
        <summary>Demo data not showing up?</summary>
        <div className="rw-stack" style={{ marginTop: "var(--s2)" }}>
          <p className="rw-hint">The scenarios read synthetic data from your own Elasticsearch and MongoDB. If an investigation finds no evidence, seed the data once:</p>
          {DEMO_SCENARIOS.map((scenario) => <code key={scenario.id} className="rl-command">{scenario.seedCommand}</code>)}
        </div>
      </details>
    </section>
  );
}

function friendlyName(name: string, type: string): string {
  const kind = sourceKind(name, type);
  return kind ? SOURCE_LABELS[kind] : name;
}

interface SourcesProps {
  health: ConnectorHealth[] | null;
  error: string | null;
  onRefresh: () => void;
}

export function ConnectedSources({ health, error, onRefresh }: SourcesProps): React.JSX.Element {
  return (
    <section className="rl-section" aria-labelledby="sources-heading">
      <header className="rl-section-head">
        <div>
          <h2 className="rl-h2" id="sources-heading">Connected data sources</h2>
          <p className="rw-hint">Where investigations look for evidence.</p>
        </div>
        <button type="button" className="rw-btn rw-btn-ghost rw-btn-sm" onClick={onRefresh} aria-label="Refresh data source status" title="Refresh status">↻ Refresh</button>
      </header>
      <div className="rw-panel">
        {error && <p className="rw-error-text rw-hint" style={{ padding: "var(--s4)" }} role="alert">{error}. Check that the backend is running.</p>}
        {health?.length === 0 && <p className="rw-hint" style={{ padding: "var(--s4)" }}>No evidence sources are enabled (RCA_CONNECTORS).</p>}
        <ul className="rl-sources">
          {health?.map((source) => {
            const slow = source.healthy && source.latency_ms !== null && source.latency_ms > SLOW_SOURCE_MS;
            const tone = !source.healthy ? "error" : slow ? "warn" : "ok";
            return (
              <li key={source.name}>
                <Dot tone={tone} />
                <span className="rl-source-name">
                  {friendlyName(source.name, source.source_type)}
                  <span className="rw-hint" style={{ display: "block" }}>{TYPE_LABELS[source.source_type] ?? source.source_type} · {source.name}</span>
                </span>
                <span className="rl-source-state">
                  <span style={{ color: `var(--${tone})` }}>{!source.healthy ? "Unreachable" : slow ? "Slow" : "Connected"}</span>
                  {source.healthy && source.latency_ms !== null && <span className="rw-hint rw-num" style={{ display: "block" }}>{source.latency_ms}ms</span>}
                </span>
                {!source.healthy && source.detail && <span className="rw-hint rl-source-detail">{source.detail}</span>}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
