import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { AnalysisSummary, ConnectorHealth } from "../api/client";
import { DEMO_SCENARIOS, matchDemoScenario, scenarioAvailability, scenarioDraft, sourceKind } from "./demoScenarios";
import Landing from "./Landing";
import RecentInvestigations, { filterInvestigations } from "./RecentInvestigations";
import { ConnectedSources, DemoScenarios, SLOW_SOURCE_MS } from "./ScenariosAndSources";

const healthy: ConnectorHealth[] = [
  { name: "app-logs", source_type: "elasticsearch", healthy: true, latency_ms: 12, detail: "" },
  { name: "deploys", source_type: "mongodb", healthy: true, latency_ms: 3, detail: "" },
  { name: "metrics", source_type: "mongodb", healthy: true, latency_ms: 2, detail: "" },
];

const entry = (overrides: Partial<AnalysisSummary> = {}): AnalysisSummary => ({
  id: "a-1", completed_at: "2026-03-12T14:55:00Z", service: "checkout-api", start: "2026-03-12T14:32:00Z", end: "2026-03-12T14:52:00Z",
  symptom: "checkout-api is returning HTTP 500/503 errors", hypothesis_count: 5, evidence_count: 1428, top_hypothesis: "Database Connection Pool Size Reduction", top_confidence: 0.8, ...overrides,
});

const rowProps = { query: "", onClearQuery: () => {}, onOpen: () => {}, onRerun: () => {}, onExport: () => {}, onDelete: () => {} };

describe("recent investigations", () => {
  it("lists real saved data: title, window, status, top hypothesis, counts", () => {
    render(<RecentInvestigations entries={[entry()]} {...rowProps} />);
    const row = within(screen.getByRole("table", { name: "Recent investigations" })).getAllByRole("row")[1];
    expect(within(row).getByText(/checkout-api – /)).toBeTruthy();
    expect(within(row).getByText(/12 Mar 2026, 14:32 – 14:52 UTC \(20 min\)/)).toBeTruthy();
    expect(within(row).getByText("Completed")).toBeTruthy();
    expect(within(row).getByText(/Top-ranked: Database Connection Pool Size Reduction \(80%\)/)).toBeTruthy();
    expect(within(row).getByText("5 hypotheses")).toBeTruthy();
    expect(within(row).getByText("1,428 records")).toBeTruthy();
  });

  it("marks an analysis that ranked nothing instead of calling it a success", () => {
    render(<RecentInvestigations entries={[entry({ hypothesis_count: 0, top_hypothesis: null, top_confidence: null })]} {...rowProps} />);
    expect(screen.getByText("No hypotheses")).toBeTruthy();
    expect(screen.getByText("No hypotheses were ranked")).toBeTruthy();
    expect(screen.queryByText("Completed")).toBeNull();
  });

  it("opens an investigation from its title, and says that opening does not re-run it", async () => {
    const onOpen = vi.fn();
    render(<RecentInvestigations entries={[entry({ id: "abc" })]} {...rowProps} onOpen={onOpen} />);
    expect(screen.getByText(/never runs the analysis again/)).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /^Open investigation:/ }));
    expect(onOpen).toHaveBeenCalledWith("abc");
  });

  it("offers open, re-run, export and delete, and asks before deleting", async () => {
    const onDelete = vi.fn();
    const onRerun = vi.fn();
    const saved = entry({ id: "x1" });
    render(<RecentInvestigations entries={[saved]} {...rowProps} onDelete={onDelete} onRerun={onRerun} />);
    await userEvent.click(screen.getByRole("button", { name: /^Actions for/ }));
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["Open investigation", "Re-run with the same incident…", "Export Markdown", "Delete…"]);
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete…" }));
    expect(onDelete).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("menuitem", { name: "Confirm delete" }));
    expect(onDelete).toHaveBeenCalledWith("x1");
    await userEvent.click(screen.getByRole("button", { name: /^Actions for/ }));
    await userEvent.click(screen.getByRole("menuitem", { name: /Re-run/ }));
    expect(onRerun).toHaveBeenCalledWith(saved);
  });

  it("shows a skeleton while loading and a compact empty state with no history, never fake rows", () => {
    const { rerender } = render(<RecentInvestigations entries={null} {...rowProps} />);
    expect(screen.getByRole("status", { name: "Loading saved investigations" })).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    rerender(<RecentInvestigations entries={[]} {...rowProps} />);
    expect(screen.getByText("No saved investigations yet")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("collapses long histories and expands on request", async () => {
    const many = Array.from({ length: 8 }, (_, i) => entry({ id: `id-${i}` }));
    render(<RecentInvestigations entries={many} {...rowProps} />);
    expect(screen.getAllByRole("row")).toHaveLength(1 + 5);
    await userEvent.click(screen.getByRole("button", { name: "View all 8 →" }));
    expect(screen.getAllByRole("row")).toHaveLength(1 + 8);
  });

  it("filters by service, symptom and top hypothesis, and explains an empty match", async () => {
    const entries = [entry({ id: "1" }), entry({ id: "2", service: "payment-service", symptom: "Increased latency", top_hypothesis: "Slow dependency" })];
    expect(filterInvestigations(entries, "payment").map((e) => e.id)).toEqual(["2"]);
    expect(filterInvestigations(entries, "POOL SIZE").map((e) => e.id)).toEqual(["1"]);
    expect(filterInvestigations(entries, "  ")).toHaveLength(2);
    const onClear = vi.fn();
    render(<RecentInvestigations entries={entries} {...rowProps} query="zzz" onClearQuery={onClear} />);
    expect(screen.getByText("No investigations match “zzz”")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(onClear).toHaveBeenCalled();
  });
});

describe("demo scenarios", () => {
  const scenario = DEMO_SCENARIOS[0];

  it("lists only scenarios with real data, shows their sources, and never reveals the cause", () => {
    const { container } = render(<DemoScenarios health={healthy} onLoad={() => {}} />);
    const cards = screen.getAllByRole("article");
    expect(cards).toHaveLength(DEMO_SCENARIOS.length);
    expect(within(cards[0]).getByText(scenario.name)).toBeTruthy();
    expect(within(cards[0]).getByText("Application logs")).toBeTruthy();
    expect(within(cards[0]).getByText("Deployment events")).toBeTruthy();
    expect(within(cards[0]).getByText("Application metrics")).toBeTruthy();
    expect(container.querySelector("article")?.textContent).not.toMatch(/pool|connection|root cause is/i);
  });

  it("loads a scenario into the form on request", async () => {
    const onLoad = vi.fn();
    render(<DemoScenarios health={healthy} onLoad={onLoad} />);
    await userEvent.click(screen.getByRole("button", { name: "Load scenario" }));
    expect(onLoad).toHaveBeenCalledWith(scenario);
  });

  it("is disabled, with an accurate reason, when a needed source is missing or unreachable", () => {
    const withoutMetrics = healthy.filter((h) => h.name !== "metrics");
    const { rerender } = render(<DemoScenarios health={withoutMetrics} onLoad={() => {}} />);
    expect((screen.getByRole("button", { name: "Load scenario" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("status").textContent).toMatch(/Application metrics isn't configured/);
    rerender(<DemoScenarios health={healthy.map((h) => (h.name === "app-logs" ? { ...h, healthy: false } : h))} onLoad={() => {}} />);
    expect(screen.getByRole("status").textContent).toMatch(/Application logs is unreachable/);
    rerender(<DemoScenarios health={null} onLoad={() => {}} />);
    expect(screen.getByRole("status").textContent).toMatch(/Source status is unavailable/);
  });

  it("keeps the seed command out of the main page and inside an expandable troubleshooting section", () => {
    const { container } = render(<DemoScenarios health={healthy} onLoad={() => {}} />);
    const details = container.querySelector("details") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(within(details).getByText(scenario.seedCommand)).toBeTruthy();
    expect(within(screen.getByRole("article")).queryByText(scenario.seedCommand)).toBeNull();
  });

  it("fills the form with the scenario's own service, window and symptom", () => {
    expect(scenarioDraft(scenario)).toEqual({ service: "checkout-api", start: "2026-03-12T14:32", end: "2026-03-12T14:52", symptom: scenario.symptom });
    expect(matchDemoScenario({ service: "checkout-api", start: "2026-03-12T14:32:00+00:00" })).toBe(scenario);
    expect(matchDemoScenario({ service: "other", start: "2026-03-12T14:32:00+00:00" })).toBeNull();
  });

  it("works out source kinds and availability from the configured connectors", () => {
    expect(sourceKind("app-logs", "elasticsearch")).toBe("logs");
    expect(sourceKind("deploys", "mongodb")).toBe("deploys");
    expect(sourceKind("metrics", "mongodb")).toBe("metrics");
    expect(sourceKind("custom", "hive")).toBe("metrics");
    expect(sourceKind("custom", "mongodb")).toBeNull();
    expect(scenarioAvailability(scenario, healthy).available).toBe(true);
    expect(scenarioAvailability(scenario, []).available).toBe(false);
  });
});

describe("connected sources", () => {
  it("shows real names, types, status and latency, with green only for healthy sources", () => {
    const slow = healthy.map((h) => (h.name === "deploys" ? { ...h, latency_ms: SLOW_SOURCE_MS + 500 } : h));
    const down = slow.map((h) => (h.name === "metrics" ? { ...h, healthy: false, latency_ms: null, detail: "Connection refused" } : h));
    render(<ConnectedSources health={down} error={null} onRefresh={() => {}} />);
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(within(items[0]).getByText("Application logs")).toBeTruthy();
    expect(within(items[0]).getByText("Connected")).toBeTruthy();
    expect(within(items[0]).getByText("12ms")).toBeTruthy();
    expect((within(items[0]).getByText("Connected") as HTMLElement).style.color).toBe("var(--ok)");
    expect(within(items[1]).getByText("Slow")).toBeTruthy();
    expect((within(items[1]).getByText("Slow") as HTMLElement).style.color).toBe("var(--warn)");
    expect(within(items[2]).getByText("Unreachable")).toBeTruthy();
    expect(within(items[2]).getByText("Connection refused")).toBeTruthy();
    expect((within(items[2]).getByText("Unreachable") as HTMLElement).style.color).toBe("var(--error)");
  });

  it("explains when status can't be loaded, and refreshes on request", async () => {
    const onRefresh = vi.fn();
    render(<ConnectedSources health={null} error="Couldn't load source status" onRefresh={onRefresh} />);
    expect(screen.getByRole("alert").textContent).toContain("Couldn't load source status");
    await userEvent.click(screen.getByRole("button", { name: "Refresh data source status" }));
    expect(onRefresh).toHaveBeenCalled();
  });
});

describe("landing page", () => {
  const props = {
    draft: { service: "checkout-api", start: "2026-03-12T14:32", end: "2026-03-12T14:52", symptom: "" },
    onDraftChange: () => {}, onSubmit: () => {}, running: false, serviceSuggestions: ["checkout-api"], health: healthy, healthError: null, onRefreshHealth: () => {},
    history: [entry()], query: "", onClearQuery: () => {}, onOpen: () => {}, onRerun: () => {}, onExport: () => {}, onDelete: () => {}, onLoadScenario: () => {},
  };

  it("introduces the product, labels the preview as illustrative, and leads with the form", () => {
    render(<Landing {...props} />);
    expect(screen.getByRole("heading", { name: /Trace incidents to likely causes/ })).toBeTruthy();
    expect(screen.getByText(/Product preview · synthetic demo incident, chart illustrative/)).toBeTruthy();
    expect(screen.getByRole("form", { name: "Start an investigation" })).toBeTruthy();
    expect(screen.getByText("Correlate events across sources")).toBeTruthy();
  });

  it("shows the measured accuracy with its caveat, the pipeline stages and the licence footer", () => {
    render(<Landing {...props} />);
    expect(screen.getByText("56%")).toBeTruthy();
    expect(screen.getByText(/10 synthetic scenarios/)).toBeTruthy();
    expect(screen.getByText("Collect")).toBeTruthy();
    expect(screen.getByText("Synthetic demo data")).toBeTruthy();
    expect(screen.getByText(/MIT licence/)).toBeTruthy();
  });

  it("offers one demo shortcut in the form and loads the demo scenario from it", async () => {
    const onLoadScenario = vi.fn();
    render(<Landing {...props} onLoadScenario={onLoadScenario} />);
    await userEvent.click(screen.getByRole("button", { name: "Load demo incident" }));
    expect(onLoadScenario).toHaveBeenCalledWith(DEMO_SCENARIOS[0]);
  });

  it("disables the demo shortcut when its sources are not available", () => {
    render(<Landing {...props} health={healthy.slice(0, 1)} />);
    expect((screen.getByRole("button", { name: "Load demo incident" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("applies a time-window shortcut to the draft", async () => {
    const onDraftChange = vi.fn();
    render(<Landing {...props} onDraftChange={onDraftChange} />);
    await userEvent.click(screen.getByRole("button", { name: "Last 30 min" }));
    const next = onDraftChange.mock.calls[0][0];
    expect((Date.parse(`${next.end}:00Z`) - Date.parse(`${next.start}:00Z`)) / 60_000).toBe(30);
  });

  it("keeps import behind a secondary action", async () => {
    render(<Landing {...props} />);
    expect(screen.queryByLabelText("Incident JSON")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /Advanced: import incident JSON/ }));
    expect(screen.getByLabelText("Incident JSON")).toBeTruthy();
  });

  it("shows the real saved investigations and no seed commands outside troubleshooting", () => {
    const { container } = render(<Landing {...props} />);
    expect(screen.getAllByRole("row")).toHaveLength(2);
    const outside = [...container.querySelectorAll("code")].filter((c) => !c.closest("details"));
    expect(outside.map((c) => c.textContent).join(" ")).not.toMatch(/seed_incident\.py --anchor/);
  });
});
