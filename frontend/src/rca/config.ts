/** Tunable values for the RCA page. Nothing here depends on the backend. */

/** Target number of HH:MM ticks on the timeline axis (the step snaps to a round minute value). */
export const TIMELINE_TICK_TARGET = 7;

/** How long a timeline row stays highlighted after a cited evidence ID is clicked. */
export const HIGHLIGHT_MS = 2500;

/** Default incident window length when the form opens blank. */
export const DEFAULT_WINDOW_MINUTES = 20;

/**
 * Synthetic demo incident. Must match what `scripts/seed_incident.py --anchor` writes:
 * the incident starts at the anchor and lasts INCIDENT_MINUTES in that script.
 */
export const DEMO_ANCHOR_ISO = "2026-03-12T14:32:00+00:00";
export const DEMO_INCIDENT_MINUTES = 20;
export const DEMO_SERVICE = "checkout-api";
export const DEMO_SYMPTOM = "Customers see failed checkouts: POST /api/v1/checkout is returning HTTP 500/503 with p99 latency above 30s";
export const DEMO_SEED_COMMAND = `python scripts/seed_incident.py --anchor ${DEMO_ANCHOR_ISO} --skip-hive`;
