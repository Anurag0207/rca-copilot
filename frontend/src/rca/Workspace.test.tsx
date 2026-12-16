import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React, { useReducer } from "react";
import { describe, expect, it, vi } from "vitest";
import type { RCAResult } from "../api/client";
import { normalizeRcaResult } from "../api/rcaAdapter";
import { makeResult } from "../test/fixtures";
import { makeDisplayNamer } from "./displayNames";
import IncidentConfig from "./IncidentConfig";
import { INITIAL_INVESTIGATION, investigationReducer } from "./investigation";
import ResultView from "./ResultView";
import { EmptyState, FailurePanel, InterruptedNotice, ProgressPanel, StaleBanner } from "./StatePanels";
import SummaryPanel from "./SummaryPanel";
import { StatStrip } from "./SummaryPanel";
import { deriveOverview } from "./derive";
import type { ResultOrigin } from "./useAnalysis";
import { WorkspaceProvider } from "./WorkspaceContext";

const withCompletion = (result: RCAResult): RCAResult => ({ ...result, analysis_id: "a-1", completed_at: "2026-03-12T14:55:00Z" });

function Harness({ result, present = false, origin = "fresh", onRetry = () => {} }: { result: RCAResult; present?: boolean; origin?: ResultOrigin; onRetry?: () => void }): React.JSX.Element {
  const [state, dispatch] = useReducer(investigationReducer, INITIAL_INVESTIGATION);
  return (
    <WorkspaceProvider result={result} namer={makeDisplayNamer(result.evidence, present)} state={state} dispatch={dispatch} health={null}>
      <ResultView present={present} origin={origin} running={false} onRetry={onRetry} onEdit={() => {}} onRerun={() => {}} />
    </WorkspaceProvider>
  );
}

const selection = (): HTMLElement => screen.getByRole("heading", { name: /^Selection/ }).closest(".rw-side-section") as HTMLElement;
const pins = (container: HTMLElement): Element[] => [...container.querySelectorAll(".rw-pin")];
const tab = (name: RegExp) => screen.getByRole("tab", { name });

describe("incident summary", () => {
  it("shows what happened, when it was analysed, and whether the result is saved or new", () => {
    const result = withCompletion(makeResult());
    const { rerender } = render(<SummaryPanel result={result} origin="saved" metrics={deriveOverview(result)} running={false} />);
    expect(screen.getByRole("heading", { name: "svc is returning HTTP 500/503 errors" })).toBeTruthy();
    expect(screen.getByText("Saved result")).toBeTruthy();
    expect(screen.getByText(/14:55 UTC|2026-03-12 14:55 UTC/)).toBeTruthy();
    rerender(<SummaryPanel result={result} origin="fresh" metrics={deriveOverview(result)} running={false} />);
    expect(screen.getByText("New analysis")).toBeTruthy();
  });

  it("leads with four primary metrics and keeps the rest as secondary metadata", () => {
    const result = makeResult();
    render(<SummaryPanel result={result} origin="fresh" metrics={deriveOverview(result)} running={false} />);
    const cells = within(screen.getByRole("list", { name: "Incident metrics" })).getAllByRole("listitem");
    expect(cells.map((c) => c.querySelector(".rw-stat-label")?.textContent)).toEqual(["Peak error rate", "Anomalies detected", "Changes before anomaly", "Records collected"]);
    expect(screen.getByText("Analysis window")).toBeTruthy();
  });

  it("keeps collected, unique cited and total citations as separate numbers", () => {
    const result = makeResult();
    render(<StatStrip metrics={deriveOverview(result)} />);
    expect(screen.getByText("508")).toBeTruthy();
    expect(screen.getByText("4 unique records cited · 4 citations")).toBeTruthy();
  });

  it("offers Edit and Re-run, and hides them when no handlers are given", async () => {
    const onRerun = vi.fn();
    const result = makeResult();
    const { rerender } = render(<SummaryPanel result={result} origin="fresh" metrics={[]} running={false} onEdit={() => {}} onRerun={onRerun} />);
    await userEvent.click(screen.getByRole("button", { name: "Re-run analysis" }));
    expect(onRerun).toHaveBeenCalledOnce();
    rerender(<SummaryPanel result={result} origin="fresh" metrics={[]} running={false} />);
    expect(screen.queryByRole("button", { name: "Re-run analysis" })).toBeNull();
  });
});

describe("hypotheses", () => {
  it("marks the top-ranked hypothesis as suspected, not verified", () => {
    render(<Harness result={makeResult()} />);
    const lead = screen.getByRole("article", { name: /Hypothesis 1/ });
    expect(within(lead).getByText(/Top-ranked hypothesis · suspected, not verified/)).toBeTruthy();
    expect(within(lead).getByText("80%")).toBeTruthy();
    expect(screen.getByText(/not a calibrated probability/)).toBeTruthy();
    expect(within(screen.getByRole("article", { name: /Hypothesis 2/ })).queryByText(/Top-ranked/)).toBeNull();
  });

  it("expands only the lead by default and remembers toggles in the shared state", async () => {
    render(<Harness result={makeResult()} />);
    const [lead, second] = screen.getAllByRole("button", { name: /^#\d/ });
    expect(lead.getAttribute("aria-expanded")).toBe("true");
    expect(second.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(second);
    expect(second.getAttribute("aria-expanded")).toBe("true");
    await userEvent.click(lead);
    expect(lead.getAttribute("aria-expanded")).toBe("false");
  });

  it("shows a configuration change as before and after values", () => {
    render(<Harness result={makeResult()} />);
    const change = screen.getByRole("group", { name: "Configuration change: pool-size from 20 to 5" });
    expect(within(change).getByText("20")).toBeTruthy();
    expect(within(change).getByText("5")).toBeTruthy();
    expect(within(change).getByText("pool-size")).toBeTruthy();
  });

  it("keeps full logs out of the hypothesis by default and invents no remediation or verification steps", () => {
    render(<Harness result={makeResult()} />);
    const lead = screen.getByRole("article", { name: /Hypothesis 1/ });
    expect((lead.querySelector("details.rw-disclosure") as HTMLDetailsElement).open).toBe(false);
    expect(within(lead).queryByText(/remediation|next steps|recommended|verification/i)).toBeNull();
  });

  it("stays compact with many competing hypotheses", () => {
    const base = makeResult();
    const many = makeResult({ hypotheses: Array.from({ length: 10 }, (_, i) => ({ ...base.hypotheses[0], rank: i + 1, title: `Hypothesis number ${i + 1}`, confidence: 0.9 - i * 0.08 })) });
    render(<Harness result={many} />);
    expect(screen.getAllByRole("article")).toHaveLength(10);
    expect(screen.getAllByRole("button", { name: /^#\d/ }).filter((b) => b.getAttribute("aria-expanded") === "true")).toHaveLength(1);
  });
});

describe("traceability", () => {
  async function openSupporting(rank: number): Promise<HTMLElement> {
    const article = screen.getByRole("article", { name: new RegExp(`Hypothesis ${rank}`) });
    await userEvent.click(within(article).getByText(/Supporting evidence \(/));
    return article;
  }

  it("tracing a cited record shows what cites it and highlights its timeline event", async () => {
    const { container } = render(<Harness result={makeResult()} />);
    const lead = await openSupporting(1);
    await userEvent.click(within(lead).getByRole("button", { name: "app-logs#500" }));
    expect(within(selection()).getByText("Cited by hypotheses")).toBeTruthy();
    expect(within(selection()).getByText("#1")).toBeTruthy();
    expect(within(selection()).getByText("Timeline events (1)")).toBeTruthy();
    expect(container.querySelectorAll('.rw-pin[data-linked="true"]')).toHaveLength(1);
  });

  it("selecting a timeline pin lists the records it cites", async () => {
    const { container } = render(<Harness result={makeResult()} />);
    const deploy = pins(container).find((pin) => pin.getAttribute("aria-label")?.includes("Deployment"))!;
    await userEvent.click(deploy);
    expect(deploy.getAttribute("aria-pressed")).toBe("true");
    expect(within(selection()).getByText("Evidence records (1)")).toBeTruthy();
    expect(within(selection()).getByRole("button", { name: "deploys#0" })).toBeTruthy();
  });

  it("pins are keyboard operable and show a tooltip on focus", async () => {
    const { container } = render(<Harness result={makeResult()} />);
    const pin = pins(container)[0] as SVGElement;
    pin.focus();
    expect(await screen.findByRole("tooltip")).toBeTruthy();
    await userEvent.keyboard("{Enter}");
    expect(pin.getAttribute("aria-pressed")).toBe("true");
  });

  it("opens the Evidence explorer filtered to a hypothesis", async () => {
    const { container } = render(<Harness result={makeResult()} />);
    await userEvent.click(screen.getAllByRole("button", { name: /View all in Evidence explorer/ })[0]);
    expect(tab(/^Evidence/).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("Cited by #1")).toBeTruthy();
    expect(container.querySelectorAll("[id^='ev-row-']")).toHaveLength(3);
  });

  it("shows key moments when nothing is selected, and they select the event", async () => {
    render(<Harness result={makeResult()} />);
    const moments = screen.getByRole("heading", { name: "Key moments" }).closest(".rw-side-section") as HTMLElement;
    const buttons = within(moments).getAllByRole("button");
    expect(buttons.length).toBe(4);
    await userEvent.click(buttons[1]);
    expect(within(selection()).getByText(/Evidence records \(1\)/)).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Key moments" })).toBeNull();
  });
});

describe("evidence explorer", () => {
  async function openEvidence(): Promise<HTMLElement> {
    const { container } = render(<Harness result={makeResult()} />);
    await userEvent.click(tab(/^Evidence/));
    return container;
  }

  it("lists cited records in a table and says that only cited records are returned", async () => {
    const container = await openEvidence();
    expect(container.querySelectorAll("[id^='ev-row-']")).toHaveLength(4);
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Time", "Source", "Level", "Message", "Actions"]);
    expect(screen.getByText(/collected 508 records and returns the ones it cited/)).toBeTruthy();
  });

  it("searches and filters by severity", async () => {
    const container = await openEvidence();
    await userEvent.type(screen.getByRole("searchbox", { name: "Search evidence" }), "29335");
    expect(container.querySelectorAll("[id^='ev-row-']")).toHaveLength(1);
    await userEvent.clear(screen.getByRole("searchbox", { name: "Search evidence" }));
    await userEvent.click(screen.getByRole("button", { name: "ERROR" }));
    expect(container.querySelectorAll("[id^='ev-row-']")).toHaveLength(2);
  });

  it("shows an empty message when nothing matches", async () => {
    await openEvidence();
    await userEvent.type(screen.getByRole("searchbox", { name: "Search evidence" }), "zzz-no-match");
    expect(screen.getByText("No cited records match these filters.")).toBeTruthy();
  });

  it("opens a details drawer with the raw record and the hypotheses that cite it, and closes it with Escape", async () => {
    await openEvidence();
    await userEvent.click(screen.getByRole("button", { name: "Open details for app-logs#500" }));
    const drawer = screen.getByRole("dialog", { name: "Record app-logs#500" });
    expect(within(drawer).getByText("Hypothesis #1")).toBeTruthy();
    const raw = within(drawer).getByLabelText("Raw record app-logs#500");
    expect(raw.querySelectorAll(".tok-key").length).toBeGreaterThan(3);
    expect(within(drawer).getByRole("button", { name: "Copy raw record" })).toBeTruthy();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("navigates from a record back to the hypothesis that cites it", async () => {
    await openEvidence();
    await userEvent.click(screen.getByRole("button", { name: "Open details for deploys#1" }));
    await userEvent.click(screen.getByRole("button", { name: "Hypothesis #2" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(tab(/^Root causes/).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("button", { name: /^#2/ }).getAttribute("aria-expanded")).toBe("true");
  });

  it("paginates large result sets instead of rendering everything", async () => {
    const records = Object.fromEntries(Array.from({ length: 120 }, (_, i) => [`app-logs#${i}`, { id: `app-logs#${i}`, timestamp: `2026-03-12T14:${String(i % 60).padStart(2, "0")}:00Z`, source: "app-logs", service: "svc", level: "error", message: `error number ${i}`, attributes: {} }]));
    const { container } = render(<Harness result={makeResult({ cited_records: records })} />);
    await userEvent.click(tab(/^Evidence/));
    expect(container.querySelectorAll("[id^='ev-row-']")).toHaveLength(50);
    await userEvent.click(screen.getByRole("button", { name: "Show 50 more" }));
    expect(container.querySelectorAll("[id^='ev-row-']")).toHaveLength(100);
  });
});

describe("timeline", () => {
  it("opens focused on the incident and says how many earlier events are out of range", () => {
    render(<Harness result={makeResult()} />);
    expect(within(screen.getByRole("group", { name: "Time range" })).getByRole("button", { name: "Focused" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: /1 event is outside this range/ })).toBeTruthy();
  });

  it("switches to the full historical context, which includes the earlier events", async () => {
    render(<Harness result={makeResult()} />);
    await userEvent.click(screen.getByRole("button", { name: /outside this range/ }));
    const range = screen.getByRole("group", { name: "Time range" });
    expect(within(range).getByRole("button", { name: "Full context" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByRole("button", { name: /outside this range/ })).toBeNull();
  });

  it("toggles event kinds from the legend chips", async () => {
    const { container } = render(<Harness result={makeResult()} />);
    const before = pins(container).length;
    const chip = within(screen.getByRole("group", { name: /Timeline range, filters and zoom/ })).getByRole("button", { name: /^Deployment/ });
    expect(chip.getAttribute("aria-pressed")).toBe("true");
    await userEvent.click(chip);
    expect(chip.getAttribute("aria-pressed")).toBe("false");
    expect(pins(container)).toHaveLength(before - 1);
  });

  it("zooms with the buttons and resets", async () => {
    render(<Harness result={makeResult()} />);
    await userEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(screen.getByText(/Zoomed \d\d:\d\d–\d\d:\d\d UTC/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Reset zoom" }));
    expect(screen.queryByText(/Zoomed/)).toBeNull();
  });

  it("separates the requested incident window from the first detected anomaly, and does not imply causation", () => {
    render(<Harness result={makeResult()} />);
    expect(screen.getAllByText(/Incident window/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/First (detected )?anomaly/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Proximity in time does not establish causation/)).toBeTruthy();
  });

  it("clusters a dense group of events and lists them all in the tooltip", async () => {
    const base = makeResult();
    const t0 = Date.parse("2026-01-15T10:04:00Z");
    const dense = Array.from({ length: 12 }, (_, i) => ({ timestamp: new Date(t0 + i * 1000).toISOString(), source: "app-logs", kind: "new_error_signature" as const, description: `signature ${i}`, record_ids: [], offset_seconds: i }));
    const result = makeResult({ correlation: { ...base.correlation!, timeline: [...base.correlation!.timeline, ...dense] } });
    const { container } = render(<Harness result={result} />);
    const cluster = pins(container).find((pin) => pin.getAttribute("aria-label")?.includes("events near"));
    expect(cluster).toBeTruthy();
    (cluster as SVGElement).focus();
    expect((await screen.findByRole("tooltip")).textContent).toMatch(/14 events/); // 12 added + the 2 fixture events in the same minute
  });

  it("offers the same events as an accessible table", async () => {
    render(<Harness result={makeResult()} />);
    await userEvent.click(tab(/^Timeline events/));
    expect(screen.getAllByRole("row")).toHaveLength(5);
  });
});

describe("tabs", () => {
  it("move with the arrow keys", async () => {
    render(<Harness result={makeResult()} />);
    tab(/^Root causes/).focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(tab(/^Evidence/).getAttribute("aria-selected")).toBe("true");
    await userEvent.keyboard("{End}");
    expect(tab(/^Query inspector/).getAttribute("aria-selected")).toBe("true");
  });
});

describe("query inspector", () => {
  it("keeps queries collapsed and shows them formatted rather than double-encoded", async () => {
    const { container } = render(<Harness result={normalizeRcaResult(makeResult())} />);
    await userEvent.click(tab(/^Query inspector/));
    const cards = [...container.querySelectorAll("details.rw-source")] as HTMLDetailsElement[];
    expect(cards).toHaveLength(2);
    expect(cards.every((card) => !card.open)).toBe(true);
    expect(within(cards[0]).getByText(/query planned by the language model/)).toBeTruthy();
    expect(within(cards[0]).getByRole("button", { name: "Copy query" })).toBeTruthy();
    const text = within(cards[0]).getByLabelText("Query used for app-logs").textContent!;
    expect(text).not.toContain('\\"');
    expect(JSON.parse(text).context.index).toBe("app-logs-*");
  });

  it("switches between formatted and compact and offers line wrapping", async () => {
    const { container } = render(<Harness result={normalizeRcaResult(makeResult())} />);
    await userEvent.click(tab(/^Query inspector/));
    const card = container.querySelector("details.rw-source") as HTMLElement;
    await userEvent.click(within(card).getByRole("button", { name: "Compact" }));
    const compact = within(card).getByLabelText("Query used for app-logs").textContent!;
    expect(compact).not.toContain("\n");
    await userEvent.click(within(card).getByRole("button", { name: "Formatted" }));
    expect(within(card).getByLabelText("Query used for app-logs").textContent).toContain("\n");
    expect(within(card).getByRole("button", { name: "Wrap lines" })).toBeTruthy();
  });

  it("shows source errors when a source failed", async () => {
    render(<Harness result={makeResult({ source_failures: { deploys: "ConnectorError: refused" } })} />);
    await userEvent.click(tab(/^Query inspector/));
    expect(screen.getByText("Error: ConnectorError: refused")).toBeTruthy();
    expect(screen.getAllByText("Failed this run").length).toBeGreaterThan(0);
  });

  it("copes with a very long query payload by scrolling inside its own box", async () => {
    const big = JSON.stringify({ context: JSON.stringify({ query: { terms: { host: Array.from({ length: 800 }, (_, i) => `pod-${i}`) } } }) });
    const base = makeResult();
    const { container } = render(<Harness result={normalizeRcaResult(makeResult({ evidence: [{ ...base.evidence[0], query_used: big }, base.evidence[1]] }))} />);
    await userEvent.click(tab(/^Query inspector/));
    expect(container.querySelector("pre.rw-code")?.textContent?.length).toBeGreaterThan(10_000);
  });
});

describe("Presentation mode", () => {
  it("is its own composition over the same data: no tabs, no sidebar, generic labels", () => {
    const result = makeResult();
    const { container } = render(<Harness result={result} present />);
    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.queryByRole("region", { name: "Investigation context" })).toBeNull();
    expect(container.textContent).not.toMatch(/elasticsearch|mongodb/i);
    expect(container.querySelector(".rw-tl-lane-label")?.textContent).toBe("logs");
    expect(result.evidence[0].source_type).toBe("elasticsearch");
  });

  it("states the most likely explanation as suspected, with the before and after change and supporting evidence", () => {
    render(<Harness result={makeResult()} present />);
    expect(screen.getByText(/Most likely explanation · suspected, not verified/i)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Connection pool size reduction" })).toBeTruthy();
    expect(screen.getByRole("group", { name: /pool-size from 20 to 5/ })).toBeTruthy();
    expect(screen.getByText("Supporting evidence")).toBeTruthy();
    expect(screen.getByText(/other hypotheses \(lower confidence\)/i)).toBeTruthy();
  });

  it("shows three supporting records and expands to every cited one", async () => {
    const result = makeResult();
    const base = result.cited_records["app-logs#500"];
    const extra = [1, 2, 3, 4].map((n) => ({ ...base, id: `app-logs#90${n}`, timestamp: new Date(Date.parse(base.timestamp) + n * 1000).toISOString(), message: `extra error ${n}` }));
    for (const record of extra) result.cited_records[record.id] = record;
    result.hypotheses[0].supporting_evidence_ids.push(...extra.map((record) => record.id));
    const { container } = render(<Harness result={result} present />);
    expect(container.querySelectorAll(".rp-evidence-row")).toHaveLength(3);
    await userEvent.click(screen.getByRole("button", { name: "Show all 7" }));
    expect(container.querySelectorAll(".rp-evidence-row")).toHaveLength(7);
    await userEvent.click(screen.getByRole("button", { name: "Show fewer" }));
    expect(container.querySelectorAll(".rp-evidence-row")).toHaveLength(3);
  });

  it("derives its summary from the data and invents no verification steps", () => {
    const { container } = render(<Harness result={makeResult()} present />);
    expect(container.querySelector(".rp-lede")?.textContent).toMatch(/first anomaly was detected at 10:04 UTC.*2 anomalies in total across 2 sources/);
    expect(container.textContent).not.toMatch(/recommended|next steps|remediation/i);
  });

  it("says so when there is nothing to explain", () => {
    render(<Harness result={makeResult({ hypotheses: [], warnings: ["ranking failed: LLM call failed: refused"] })} present />);
    expect(screen.getByText("No explanation available")).toBeTruthy();
    expect(screen.getByText("The language model did not produce a ranking")).toBeTruthy();
  });
});

describe("states", () => {
  it("shows a source connection failure when no evidence could be collected", () => {
    render(<Harness result={makeResult({ evidence: [], hypotheses: [], correlation: null, cited_records: {}, source_failures: { "app-logs": "ConnectorError: refused" }, warnings: ["no evidence could be collected; analysis skipped"] })} />);
    expect(screen.getByRole("alert").textContent).toContain("No evidence could be collected");
    expect(screen.getByRole("alert").textContent).toContain("app-logs: ConnectorError: refused");
  });

  it("offers a retry when the model failed to rank", async () => {
    const onRetry = vi.fn();
    render(<Harness result={makeResult({ hypotheses: [], warnings: ["ranking failed: LLM call failed: refused"] })} onRetry={onRetry} />);
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("shows partial data and no-anomaly notices", () => {
    const base = makeResult();
    render(<Harness result={makeResult({ evidence: base.evidence.slice(0, 1), source_failures: { deploys: "timeout" }, correlation: { ...base.correlation!, timeline: [] } })} />);
    expect(screen.getByText(/Partial data: 1 of 2 sources failed/)).toBeTruthy();
    expect(screen.getByText("No anomalies detected")).toBeTruthy();
  });

  it("shows indeterminate progress with real facts only, and can be cancelled", async () => {
    const onCancel = vi.fn();
    const { container } = render(<ProgressPanel elapsedSeconds={65} onCancel={onCancel} sources={["app-logs", "deploys"]} hasPrevious />);
    expect(screen.getByText("1:05")).toBeTruthy();
    expect(container.textContent).not.toMatch(/\d+\s?%/);
    expect(screen.getByText(/app-logs, deploys/)).toBeTruthy();
    expect(screen.getByText(/previous result stays available/)).toBeTruthy();
    expect(screen.getByText(/Reloading the page does not cancel the run on the server/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /Cancel/ }));
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("labels a result shown during a re-run as the previous execution", () => {
    render(<StaleBanner completedLabel="14:55 UTC" />);
    expect(screen.getByText("Showing the previous analysis")).toBeTruthy();
    expect(screen.getByText(/completed at 14:55 UTC/)).toBeTruthy();
  });

  it("offers Retry for run failures and a fresh start for investigations that are gone", async () => {
    const onRetry = vi.fn();
    const onNew = vi.fn();
    const { rerender } = render(<FailurePanel failure={{ kind: "timeout", title: "The analysis timed out", detail: "Retry." }} onRetry={onRetry} onNew={onNew} />);
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledOnce();
    rerender(<FailurePanel failure={{ kind: "missing", title: "This investigation is no longer available", detail: "Deleted or expired." }} onRetry={onRetry} onNew={onNew} />);
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Start a new analysis" }));
    expect(onNew).toHaveBeenCalledOnce();
  });

  it("is honest that a run interrupted by a reload cannot be reattached", async () => {
    const onRerun = vi.fn();
    const { rerender } = render(<InterruptedNotice onOpen={null} onRerun={onRerun} onDismiss={() => {}} />);
    expect(screen.getByText(/can't reattach to a running analysis/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Re-run" }));
    expect(onRerun).toHaveBeenCalledOnce();
    const onOpen = vi.fn();
    rerender(<InterruptedNotice onOpen={onOpen} onRerun={onRerun} onDismiss={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Open result" }));
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it("shows the empty state with a demo shortcut", async () => {
    const onLoadDemo = vi.fn();
    render(<EmptyState onLoadDemo={onLoadDemo} />);
    expect(screen.getByText("No incident selected")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Load demo incident" }));
    expect(onLoadDemo).toHaveBeenCalledOnce();
  });
});

describe("incident configuration", () => {
  const draft = { service: "svc", start: "2026-01-15T10:00", end: "2026-01-15T10:20", symptom: "errors" };
  const props = { onChange: () => {}, running: false, serviceSuggestions: ["svc"], hideImport: false, onLoadDemo: () => {} };

  it("submits with Enter and blocks submit while running", async () => {
    const onSubmit = vi.fn();
    const { rerender } = render(<IncidentConfig {...props} draft={draft} onSubmit={onSubmit} />);
    await userEvent.type(screen.getByLabelText(/^Service/), "{Enter}");
    expect(onSubmit).toHaveBeenCalledOnce();
    rerender(<IncidentConfig {...props} draft={draft} onSubmit={onSubmit} running />);
    expect((screen.getByRole("button", { name: "Analysing…" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("rejects an end time that is not after the start", () => {
    const onSubmit = vi.fn();
    render(<IncidentConfig {...props} draft={{ ...draft, end: draft.start }} onSubmit={onSubmit} />);
    expect(screen.getByRole("alert").textContent).toBe("End time must be after the start time.");
    expect((screen.getByRole("button", { name: "Analyse incident" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("imports incident JSON from Advanced and hides it in Presentation mode", async () => {
    const onChange = vi.fn();
    const { rerender } = render(<IncidentConfig {...props} draft={draft} onSubmit={() => {}} onChange={onChange} />);
    await userEvent.click(screen.getByText(/Advanced/));
    await userEvent.click(screen.getByLabelText("Incident JSON"));
    await userEvent.paste('{"service":"other","start":"2026-01-15T11:00:00Z","end":"2026-01-15T11:30:00Z"}');
    await userEvent.click(screen.getByRole("button", { name: "Load" }));
    expect(onChange).toHaveBeenCalledWith({ service: "other", start: "2026-01-15T11:00", end: "2026-01-15T11:30", symptom: "" });
    rerender(<IncidentConfig {...props} draft={draft} onSubmit={() => {}} hideImport />);
    expect(screen.queryByText(/Advanced/)).toBeNull();
  });

  it("states that times are UTC", () => {
    render(<IncidentConfig {...props} draft={draft} onSubmit={() => {}} />);
    expect(screen.getByLabelText(/Start time \(UTC\)/)).toBeTruthy();
    expect(screen.getByLabelText(/End time \(UTC\)/)).toBeTruthy();
  });
});
