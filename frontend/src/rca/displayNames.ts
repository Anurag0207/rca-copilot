/**
 * Display-only labels for screenshots (Presentation view).
 *
 * When `present` is true, technology names (elasticsearch, mongodb, hive) and the
 * source names derived from them are shown as generic labels. This changes what is
 * rendered, never the API data or what is sent to the backend.
 */

import type { EvidenceSummary } from "../api/client";

/** Source names are matched first: two MongoDB sources can be "deploys" and "metrics". */
const NAME_LABELS: [RegExp, string][] = [
  [/log/i, "logs"],
  [/deploy|change|release/i, "deploys"],
  [/metric|telemetry|stat/i, "metrics"],
];

/** Fallback by connector type when the source name says nothing. */
const GENERIC_TYPE_LABELS: Record<string, string> = {
  elasticsearch: "logs",
  mongodb: "deploys",
  hive: "metrics",
};

function genericLabel(name: string, sourceType: string): string {
  return NAME_LABELS.find(([pattern]) => pattern.test(name))?.[1] ?? GENERIC_TYPE_LABELS[sourceType] ?? name;
}

export interface DisplayNamer {
  /** Label for a source name such as "app-logs". */
  source: (name: string) => string;
  /** Label for a connector type such as "elasticsearch"; pass the source name so it matches {@link source}. */
  type: (sourceType: string, sourceName?: string) => string;
  /** Label for an evidence id such as "app-logs#500" (only the source prefix is mapped). */
  id: (evidenceId: string) => string;
}

const identity = (value: string): string => value;
export const IDENTITY_NAMER: DisplayNamer = { source: identity, type: identity, id: identity };

export function makeDisplayNamer(evidence: EvidenceSummary[], present: boolean): DisplayNamer {
  if (!present) return IDENTITY_NAMER;
  const bySource = new Map(evidence.map((e) => [e.source, genericLabel(e.source, e.source_type)]));
  const source = (name: string): string => bySource.get(name) ?? name;
  return {
    source,
    type: (sourceType, sourceName = "") => genericLabel(sourceName, sourceType),
    id: (evidenceId) => {
      const hash = evidenceId.indexOf("#");
      return hash < 0 ? evidenceId : `${source(evidenceId.slice(0, hash))}${evidenceId.slice(hash)}`;
    },
  };
}
