/** The landing page: what the product does, a form to start an investigation, and the user's saved work. */

import React from "react";
import type { AnalysisSummary, ConnectorHealth } from "../api/client";
import { DEMO_SCENARIOS, scenarioAvailability, type DemoScenario } from "./demoScenarios";
import IncidentConfig from "./IncidentConfig";
import ProductPreview from "./ProductPreview";
import RecentInvestigations from "./RecentInvestigations";
import { ConnectedSources, DemoScenarios } from "./ScenariosAndSources";
import type { IncidentDraft } from "./types";

const CAPABILITIES = ["Correlate events across sources", "Rank root-cause hypotheses", "Trace evidence with queries"] as const;

function CapabilityIcon({ index }: { index: number }): React.JSX.Element {
  const common = { width: 22, height: 22, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.3, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  if (index === 0) return <svg {...common}><path d="M9 1.5 3.5 9H8l-1 5.5L12.5 7H8l1-5.5Z" /></svg>;
  if (index === 1) return <svg {...common}><circle cx="8" cy="8" r="6" /><circle cx="8" cy="8" r="3.2" /><circle cx="8" cy="8" r="0.8" fill="currentColor" /></svg>;
  return <svg {...common}><path d="M4 1.5h5.5L12.5 4.5v10h-8.5v-13Z" /><path d="M9 1.5v3.5h3.5M6 8.5h4.5M6 11h4.5" /></svg>;
}

const REPO_URL = "https://github.com/Anurag0207/rca-copilot";

/** Pipeline stages and the measured evaluation figures. Source: docs/evaluation.md (10 synthetic scenarios, 5 runs each). */
const STAGES = [
  { name: "Collect", how: "LLM-planned queries per source", median: "4.4 s" },
  { name: "Correlate", how: "Deterministic timeline and anomaly rules", median: "0.03 s" },
  { name: "Rank", how: "LLM ranks hypotheses over cited evidence", median: "15.7 s" },
] as const;

function HowItWorks(): React.JSX.Element {
  return (
    <section className="rl-how" aria-label="How it works and how well it works">
      <div>
        <h3 className="rl-section-title">How it works</h3>
        <ol className="rl-stages">
          {STAGES.map((stage, index) => (
            <li key={stage.name}>
              <span className="rl-stage-n">{index + 1}</span>
              <strong>{stage.name}</strong>
              <span className="rw-hint">{stage.how}</span>
              <span className="rl-stage-time">median {stage.median}</span>
            </li>
          ))}
        </ol>
        <p className="rw-hint">Stage medians are from the evaluation runs on a laptop with a local model, not from this session.</p>
      </div>
      <aside className="rl-accuracy" aria-label="Evaluation results">
        <h3 className="rl-section-title">Measured accuracy</h3>
        <div className="rl-acc-figures">
          <div><strong>56%</strong><span>top-1</span></div>
          <div><strong>72%</strong><span>top-3</span></div>
        </div>
        <p className="rw-hint">Strict matching, 10 synthetic scenarios × 5 runs. Not production incidents; the confidence shown on a hypothesis is the model's own and is a different number.</p>
        <a href={`${REPO_URL}#evaluation`} target="_blank" rel="noreferrer">Read the evaluation</a>
      </aside>
    </section>
  );
}

interface LandingProps {
  draft: IncidentDraft;
  onDraftChange: (draft: IncidentDraft) => void;
  onSubmit: () => void;
  running: boolean;
  serviceSuggestions: string[];
  health: ConnectorHealth[] | null;
  healthError: string | null;
  onRefreshHealth: () => void;
  /** null while the saved list is loading. */
  history: AnalysisSummary[] | null;
  /** Text typed in the header search box; filters the saved list. */
  query: string;
  onClearQuery: () => void;
  onOpen: (id: string) => void;
  onRerun: (entry: AnalysisSummary) => void;
  onExport: (id: string) => void;
  onDelete: (id: string) => void;
  onLoadScenario: (scenario: DemoScenario) => void;
  /** Notices that belong above the form (a failed analysis, an interrupted run). */
  notices?: React.ReactNode;
}

export default function Landing(props: LandingProps): React.JSX.Element {
  const demo = DEMO_SCENARIOS[0];
  const availability = demo ? scenarioAvailability(demo, props.health) : null;
  return (
    <div className="rl-page">
      <section className="rl-hero" aria-label="About RCA Copilot">
        <div className="rl-hero-copy">
          <span className="rl-pill">
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 1.5 9.4 6 14 7.5 9.4 9 8 13.5 6.6 9 2 7.5 6.6 6 8 1.5Z" /></svg>
            AI-powered incident debugging
          </span>
          <h2 className="rl-h1">Trace incidents to likely causes,<br /><span>with the evidence</span></h2>
          <p className="rl-lede">RCA Copilot correlates logs, deploys, configs and metrics using LLMs to explain incidents, rank likely causes, and show the supporting evidence. Suspected causes are never verified automatically.</p>
          <ul className="rl-caps">
            {CAPABILITIES.map((capability, index) => (
              <li key={capability}>
                <span className="rl-cap-icon"><CapabilityIcon index={index} /></span>
                <strong>{capability}</strong>
              </li>
            ))}
          </ul>
        </div>
        <ProductPreview />
      </section>

      {props.notices}

      <IncidentConfig
        draft={props.draft}
        onChange={props.onDraftChange}
        onSubmit={props.onSubmit}
        running={props.running}
        serviceSuggestions={props.serviceSuggestions}
        hideImport={false}
        heading={{ title: "Start an investigation", subtitle: "Analyse an incident using logs, deploys, config changes and metrics." }}
        onLoadDemo={demo ? () => props.onLoadScenario(demo) : undefined}
        demoDisabledReason={availability && !availability.available ? availability.reason : undefined}
      />

      <RecentInvestigations entries={props.history} query={props.query} onClearQuery={props.onClearQuery} onOpen={props.onOpen} onRerun={props.onRerun} onExport={props.onExport} onDelete={props.onDelete} />

      <div className="rl-two-col">
        <DemoScenarios health={props.health} onLoad={props.onLoadScenario} />
        <ConnectedSources health={props.health} error={props.healthError} onRefresh={props.onRefreshHealth} />
      </div>

      <HowItWorks />

      <footer className="rl-footer">
        <span className="rl-synthetic" title="All bundled demo incidents are generated by scripts/seed_incident.py">Synthetic demo data</span>
        <span>RCA Copilot · MIT licence</span>
        <a href={REPO_URL} target="_blank" rel="noreferrer">GitHub</a>
        <a href={`${REPO_URL}#evaluation`} target="_blank" rel="noreferrer">Evaluation</a>
      </footer>
    </div>
  );
}
