/**
 * Demo scenarios that have real synthetic data behind them (written by scripts/seed_incident.py).
 *
 * A scenario is listed only because its data generator exists. To add one: write its data in the seed script,
 * then describe it here. A card never reveals the root cause: that is what the investigation is for.
 */

import type { ConnectorHealth } from "../api/client";
import { DEMO_ANCHOR_ISO, DEMO_INCIDENT_MINUTES, DEMO_SEED_COMMAND, DEMO_SERVICE, DEMO_SYMPTOM } from "./config";
import { isoToForm } from "./format";
import type { IncidentDraft } from "./types";

export type SourceKind = "logs" | "deploys" | "metrics";

export interface DemoScenario {
  id: string;
  name: string;
  /** What an engineer would see and report: the symptom only, never the cause. */
  symptom: string;
  service: string;
  anchorIso: string;
  minutes: number;
  /** Evidence sources the scenario writes data to. */
  sources: SourceKind[];
  complexity: "Introductory" | "Intermediate" | "Advanced";
  /** What makes it interesting to investigate, without naming the cause. */
  highlights: string;
  seedCommand: string;
}

export const DEMO_SCENARIOS: DemoScenario[] = [
  {
    id: "checkout-failures",
    name: "Failing checkouts after a release",
    symptom: DEMO_SYMPTOM,
    service: DEMO_SERVICE,
    anchorIso: DEMO_ANCHOR_ISO,
    minutes: DEMO_INCIDENT_MINUTES,
    sources: ["logs", "deploys", "metrics"],
    complexity: "Intermediate",
    highlights: "Several deploys and config changes, multiple error signatures and competing explanations.",
    seedCommand: DEMO_SEED_COMMAND,
  },
];

export const SOURCE_LABELS: Record<SourceKind, string> = { logs: "Application logs", deploys: "Deployment events", metrics: "Application metrics" };

export function scenarioDraft(scenario: DemoScenario): IncidentDraft {
  const start = new Date(scenario.anchorIso);
  const end = new Date(start.getTime() + scenario.minutes * 60_000);
  return { service: scenario.service, start: isoToForm(start.toISOString()), end: isoToForm(end.toISOString()), symptom: scenario.symptom };
}

/** The scenario an incident belongs to (same service and start), if any. */
export function matchDemoScenario(incident: { service: string; start: string }): DemoScenario | null {
  return DEMO_SCENARIOS.find((s) => s.service === incident.service && Date.parse(s.anchorIso) === Date.parse(incident.start)) ?? null;
}

/** Which kind of source a configured connector is, judged by its name first and its type second. */
export function sourceKind(name: string, type: string): SourceKind | null {
  if (/log/i.test(name)) return "logs";
  if (/deploy|change|release/i.test(name)) return "deploys";
  if (/metric|telemetry|stat/i.test(name)) return "metrics";
  return ({ elasticsearch: "logs", hive: "metrics" } as Record<string, SourceKind>)[type] ?? null;
}

export interface Availability {
  available: boolean;
  /** Why not, in words an engineer can act on. */
  reason?: string;
}

/**
 * A scenario can run when every source kind it writes has a healthy connector. This cannot prove the data was
 * seeded, so the investigation result explains that when it finds nothing.
 */
export function scenarioAvailability(scenario: DemoScenario, health: ConnectorHealth[] | null): Availability {
  if (health === null) return { available: false, reason: "Source status is unavailable, so this scenario can't be checked." };
  const configured = new Map<SourceKind, boolean>();
  for (const connector of health) {
    const kind = sourceKind(connector.name, connector.source_type);
    if (kind) configured.set(kind, (configured.get(kind) ?? false) || connector.healthy);
  }
  const missing = scenario.sources.filter((kind) => !configured.has(kind));
  if (missing.length) return { available: false, reason: `${missing.map((k) => SOURCE_LABELS[k]).join(" and ")} ${missing.length > 1 ? "aren't" : "isn't"} configured, and this scenario needs ${missing.length > 1 ? "them" : "it"}.` };
  const down = scenario.sources.filter((kind) => !configured.get(kind));
  if (down.length) return { available: false, reason: `${down.map((k) => SOURCE_LABELS[k]).join(" and ")} ${down.length > 1 ? "are" : "is"} unreachable right now.` };
  return { available: true };
}
