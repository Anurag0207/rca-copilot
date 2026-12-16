/** Pure helpers for the RCA page: UTC time formatting, timeline axis ticks, id lookups. */

import type { TimelineEvent } from "../api/client";
import { DEFAULT_WINDOW_MINUTES, DEMO_ANCHOR_ISO, DEMO_INCIDENT_MINUTES, DEMO_SERVICE, DEMO_SYMPTOM } from "./config";
import type { IncidentDraft } from "./types";

/** "2026-01-15T12:00" (UTC wall time from the form) -> ISO string with Z. */
export function formToIso(value: string): string {
  return `${value}:00Z`;
}

/** ISO string -> "YYYY-MM-DDTHH:mm" for datetime-local inputs, in UTC. */
export function isoToForm(iso: string): string {
  return new Date(iso).toISOString().slice(0, 16);
}

export function clock(iso: string): string {
  return new Date(iso).toISOString().slice(11, 19);
}

export function hhmm(ms: number): string {
  return new Date(ms).toISOString().slice(11, 16);
}

export function offsetLabel(seconds: number | null): string {
  if (seconds === null) return "";
  const sign = seconds < 0 ? "-" : "+";
  const abs = Math.abs(Math.round(seconds));
  return `${sign}${Math.floor(abs / 60)}m${String(abs % 60).padStart(2, "0")}s`;
}

export function formatSeconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

/** 65 -> "1:05". */
export function formatElapsed(totalSeconds: number): string {
  const whole = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** "2026-01-15 10:00 → 10:20 UTC" (the end repeats its date only when the window crosses midnight). */
export function formatWindow(startIso: string, endIso: string): string {
  const start = new Date(startIso).toISOString();
  const end = new Date(endIso).toISOString();
  const endText = end.slice(0, 10) === start.slice(0, 10) ? end.slice(11, 16) : `${end.slice(0, 10)} ${end.slice(11, 16)}`;
  return `${start.slice(0, 10)} ${start.slice(11, 16)} → ${endText} UTC`;
}

const NICE_STEPS_MINUTES = [1, 2, 5, 10, 15, 30, 60, 120, 180, 360, 720, 1440];

/**
 * Evenly spaced tick times (epoch ms) inside [startMs, endMs], on round minute boundaries.
 * The step is the smallest round value that yields at most `targetCount` ticks.
 */
export function computeTicks(startMs: number, endMs: number, targetCount: number): number[] {
  if (!(endMs > startMs) || targetCount < 2) return [];
  const rawStepMinutes = (endMs - startMs) / 60_000 / (targetCount - 1);
  const stepMinutes = NICE_STEPS_MINUTES.find((m) => m >= rawStepMinutes) ?? NICE_STEPS_MINUTES[NICE_STEPS_MINUTES.length - 1];
  const step = stepMinutes * 60_000;
  const ticks: number[] = [];
  for (let t = Math.ceil(startMs / step) * step; t <= endMs; t += step) ticks.push(t);
  return ticks;
}

/** Index of the first timeline event that cites this evidence record, or -1. */
export function findEventIndexForRecord(events: TimelineEvent[], recordId: string): number {
  return events.findIndex((event) => event.record_ids.includes(recordId));
}

export function timelineRowId(index: number): string {
  return `tl-event-${index}`;
}

export function defaultDraft(now: Date = new Date()): IncidentDraft {
  const end = new Date(now);
  end.setUTCSeconds(0, 0);
  const start = new Date(end.getTime() - DEFAULT_WINDOW_MINUTES * 60_000);
  return { service: DEMO_SERVICE, start: isoToForm(start.toISOString()), end: isoToForm(end.toISOString()), symptom: "" };
}

export function demoDraft(): IncidentDraft {
  const start = new Date(DEMO_ANCHOR_ISO);
  const end = new Date(start.getTime() + DEMO_INCIDENT_MINUTES * 60_000);
  return { service: DEMO_SERVICE, start: isoToForm(start.toISOString()), end: isoToForm(end.toISOString()), symptom: DEMO_SYMPTOM };
}

/** End must be after start (both "YYYY-MM-DDTHH:mm"). */
export function isValidWindow(draft: IncidentDraft): boolean {
  return Boolean(draft.start) && Boolean(draft.end) && formToIso(draft.end) > formToIso(draft.start);
}

/** Parse the incident JSON printed by scripts/seed_incident.py; null when it is not valid. */
export function parseIncidentJson(text: string): IncidentDraft | null {
  try {
    const parsed = JSON.parse(text) as Partial<Record<"service" | "start" | "end" | "symptom", unknown>>;
    if (typeof parsed.service !== "string" || typeof parsed.start !== "string" || typeof parsed.end !== "string") return null;
    if (Number.isNaN(new Date(parsed.start).getTime()) || Number.isNaN(new Date(parsed.end).getTime())) return null;
    return {
      service: parsed.service,
      start: isoToForm(parsed.start),
      end: isoToForm(parsed.end),
      symptom: typeof parsed.symptom === "string" ? parsed.symptom : "",
    };
  } catch {
    return null;
  }
}

/** "14:55 UTC" today, "2026-03-12 14:55 UTC" otherwise, plus a coarse "3 min ago". */
export function describeCompletion(iso: string, now: number = Date.now()): { label: string; ago: string } {
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return { label: "unknown time", ago: "" };
  const stamp = new Date(at).toISOString();
  const sameDay = stamp.slice(0, 10) === new Date(now).toISOString().slice(0, 10);
  const seconds = Math.max(0, Math.round((now - at) / 1000));
  const ago =
    seconds < 45 ? "just now" :
    seconds < 3600 ? `${Math.round(seconds / 60)} min ago` :
    seconds < 86_400 ? `${Math.round(seconds / 3600)} h ago` :
    `${Math.round(seconds / 86_400)} d ago`;
  return { label: `${sameDay ? "" : `${stamp.slice(0, 10)} `}${stamp.slice(11, 16)} UTC`, ago };
}

/** A short incident title: the first sentence of the symptom, or a generic one. */
export function incidentTitle(symptom: string, service: string, maxLength = 120): string {
  const flat = symptom.replace(/\s+/g, " ").trim();
  if (!flat) return `${service} incident`;
  const firstSentence = flat.split(/(?<=[.!?])\s/)[0];
  return firstSentence.length > maxLength ? `${firstSentence.slice(0, maxLength - 1)}…` : firstSentence;
}

// ── Time-window shortcuts ───────────────────────────────────────────────────

export type WindowPreset = "15m" | "30m" | "1h";

export const WINDOW_PRESETS: { id: WindowPreset; label: string; minutes: number }[] = [
  { id: "15m", label: "Last 15 min", minutes: 15 },
  { id: "30m", label: "Last 30 min", minutes: 30 },
  { id: "1h", label: "Last hour", minutes: 60 },
];

/** A window that ends now (UTC, to the minute) and starts `minutes` earlier. */
export function presetWindow(minutes: number, now: Date = new Date()): Pick<IncidentDraft, "start" | "end"> {
  const end = new Date(now);
  end.setUTCSeconds(0, 0);
  return { start: isoToForm(new Date(end.getTime() - minutes * 60_000).toISOString()), end: isoToForm(end.toISOString()) };
}

/** Which shortcut the draft currently matches (ending within two minutes of now with the preset's length), else null. */
export function activePreset(draft: IncidentDraft, now: Date = new Date()): WindowPreset | null {
  if (!isValidWindow(draft)) return null;
  const end = Date.parse(formToIso(draft.end));
  const length = (end - Date.parse(formToIso(draft.start))) / 60_000;
  if (Math.abs(end - now.getTime()) > 2 * 60_000) return null;
  return WINDOW_PRESETS.find((preset) => preset.minutes === length)?.id ?? null;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "12 Mar 2026, 14:32 – 14:52 UTC" (the end repeats its date only when the window crosses midnight). */
export function formatWindowLong(startIso: string, endIso: string): string {
  const day = (d: Date): string => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  const start = new Date(startIso);
  const end = new Date(endIso);
  const endText = day(end) === day(start) ? hhmm(end.getTime()) : `${day(end)}, ${hhmm(end.getTime())}`;
  return `${day(start)}, ${hhmm(start.getTime())} – ${endText} UTC`;
}
