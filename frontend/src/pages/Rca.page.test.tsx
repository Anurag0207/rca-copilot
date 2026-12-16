import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { rca, type AnalysisSummary, type RCAResult } from "../api/client";
import { makeResult } from "../test/fixtures";
import Rca from "./Rca";

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return {
    ...actual,
    rca: { listAnalyses: vi.fn(), getAnalysis: vi.fn(), analyze: vi.fn(), connectorsHealth: vi.fn(), deleteAnalysis: vi.fn(), clearAnalyses: vi.fn() },
  };
});

const api = vi.mocked(rca);

const HEALTHY = [
  { name: "app-logs", source_type: "elasticsearch", healthy: true, latency_ms: 8, detail: "" },
  { name: "deploys", source_type: "mongodb", healthy: true, latency_ms: 2, detail: "" },
  { name: "metrics", source_type: "mongodb", healthy: true, latency_ms: 2, detail: "" },
];

function saved(id = "a-1", completedAt = "2026-01-15T10:30:00Z"): RCAResult {
  return { ...makeResult(), analysis_id: id, completed_at: completedAt };
}

function summaryOf(result: RCAResult): AnalysisSummary {
  return {
    id: result.analysis_id!, completed_at: result.completed_at!, service: result.incident.service, start: result.incident.start, end: result.incident.end,
    symptom: result.incident.symptom, hypothesis_count: result.hypotheses.length, evidence_count: 508, top_hypothesis: result.hypotheses[0]?.title ?? null, top_confidence: result.hypotheses[0]?.confidence ?? null,
  };
}

function Where(): React.JSX.Element {
  const { pathname, search } = useLocation();
  return <output data-testid="where">{pathname}{search}</output>;
}

function renderPage(path = "/"): void {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Where />
      <Routes>
        <Route path="/" element={<Rca />} />
        <Route path="/data-chat" element={<p>data chat page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

const where = (): string => screen.getByTestId("where").textContent ?? "";

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  vi.clearAllMocks();
  const one = saved();
  api.connectorsHealth.mockResolvedValue(HEALTHY);
  api.listAnalyses.mockResolvedValue([summaryOf(one)]);
  api.getAnalysis.mockImplementation(async (id: string) => saved(id));
  api.deleteAnalysis.mockResolvedValue(undefined);
  api.clearAnalyses.mockResolvedValue(1);
});

describe("Home", () => {
  it("shows the landing page with the real saved investigations", async () => {
    renderPage();
    expect(await screen.findByRole("heading", { name: /Trace incidents to likely causes/ })).toBeTruthy();
    expect(await screen.findByRole("button", { name: /^Open investigation:/ })).toBeTruthy();
    expect(api.analyze).not.toHaveBeenCalled();
    expect(api.getAnalysis).not.toHaveBeenCalled();
  });

  it("does not reopen the last investigation on a plain visit to Home", async () => {
    window.localStorage.setItem("rca-copilot-prefs-v1", JSON.stringify({ view: "investigation", lastAnalysisId: "a-1" }));
    renderPage("/");
    expect(await screen.findByRole("heading", { name: /Trace incidents to likely causes/ })).toBeTruthy();
    expect(api.getAnalysis).not.toHaveBeenCalled();
  });

  it("keeps an unfinished form across reloads", async () => {
    window.localStorage.setItem("rca-copilot-draft-v1", JSON.stringify({ service: "payment-service", start: "2026-03-12T10:00", end: "2026-03-12T10:30", symptom: "Latency is up" }));
    renderPage();
    expect(((await screen.findByLabelText(/^Service/)) as HTMLInputElement).value).toBe("payment-service");
    expect((screen.getByLabelText(/^Symptom/) as HTMLTextAreaElement).value).toBe("Latency is up");
  });

  it("loads a demo scenario into the form without running anything", async () => {
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Load scenario" }));
    expect((screen.getByLabelText(/^Service/) as HTMLInputElement).value).toBe("checkout-api");
    expect((screen.getByLabelText(/Start time/) as HTMLInputElement).value).toBe("2026-03-12T14:32");
    expect((screen.getByLabelText(/^Symptom/) as HTMLTextAreaElement).value).toMatch(/failed checkouts/);
    expect(api.analyze).not.toHaveBeenCalled();
  });

  it("searches the saved investigations from the header", async () => {
    api.listAnalyses.mockResolvedValue([summaryOf(saved("a-1")), { ...summaryOf(saved("a-2")), service: "payment-service", symptom: "Increased latency" }]);
    renderPage();
    await screen.findAllByRole("button", { name: /^Open investigation:/ });
    fireEvent.change(screen.getByRole("searchbox", { name: "Search saved investigations" }), { target: { value: "payment" } });
    await waitFor(() => expect(screen.getAllByRole("button", { name: /^Open investigation:/ })).toHaveLength(1), { timeout: 4000 });
    expect(screen.getByRole("button", { name: /^Open investigation:/ }).textContent).toMatch(/payment-service/);
  });
});

describe("opening saved investigations", () => {
  it("restores the saved result without running an analysis, with its original completion time", async () => {
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: /^Open investigation:/ }));
    expect(await screen.findByText("Saved result")).toBeTruthy();
    expect(api.getAnalysis).toHaveBeenCalledWith("a-1", expect.anything());
    expect(api.analyze).not.toHaveBeenCalled();
    expect(where()).toBe("/?a=a-1");
    expect(within(screen.getByRole("region", { name: "Incident" })).getByText(/2026-01-15 10:30 UTC/)).toBeTruthy();
  });

  it("restores an investigation, its tab and its selection from the URL on reload", async () => {
    renderPage("/?a=a-1&tab=evidence&sel=r.deploys%230");
    expect(await screen.findByText("Saved result")).toBeTruthy();
    expect(screen.getByRole("tab", { name: /^Evidence/ }).getAttribute("aria-selected")).toBe("true");
    expect(await screen.findByRole("heading", { name: /^Selection/ })).toBeTruthy();
    expect(api.analyze).not.toHaveBeenCalled();
  });

  it("writes the tab back to the URL as the user navigates", async () => {
    renderPage("/?a=a-1");
    await screen.findByText("Saved result");
    await userEvent.click(screen.getByRole("tab", { name: /^Evidence/ }));
    await waitFor(() => expect(where()).toContain("tab=evidence"));
  });

  it("falls back to Home with a clear message when the saved investigation is gone", async () => {
    api.getAnalysis.mockRejectedValue({ response: { status: 404 } });
    renderPage("/?a=gone");
    expect(await screen.findByText("This investigation is no longer available")).toBeTruthy();
    expect(await screen.findByRole("heading", { name: /Trace incidents to likely causes/ })).toBeTruthy();
    await waitFor(() => expect(where()).toBe("/"));
    expect(api.analyze).not.toHaveBeenCalled();
  });

  it("explains a saved investigation that can no longer be read", async () => {
    api.getAnalysis.mockRejectedValue({ response: { status: 410, data: { detail: "saved with an older version" } } });
    renderPage("/?a=old");
    expect(await screen.findByText("This investigation can't be opened")).toBeTruthy();
    expect(screen.getByText("saved with an older version")).toBeTruthy();
  });

  it("Home leaves the investigation without running anything", async () => {
    renderPage("/?a=a-1");
    await screen.findByText("Saved result");
    await userEvent.click(within(screen.getByRole("navigation", { name: "Primary" })).getByRole("button", { name: "Home" }));
    expect(await screen.findByRole("heading", { name: /Trace incidents to likely causes/ })).toBeTruthy();
    expect(where()).toBe("/");
    expect(api.analyze).not.toHaveBeenCalled();
  });

  it("shows presentation controls only while an investigation is open", async () => {
    renderPage();
    await screen.findByRole("heading", { name: /Trace incidents to likely causes/ });
    expect(screen.queryByRole("group", { name: "View mode" })).toBeNull();
    await userEvent.click(await screen.findByRole("button", { name: /^Open investigation:/ }));
    expect(await screen.findByRole("group", { name: "View mode" })).toBeTruthy();
  });
});

describe("running an analysis", () => {
  it("sends a single request however many times submit is triggered, then opens the new saved result", async () => {
    const run = deferred<RCAResult>();
    api.analyze.mockReturnValue(run.promise);
    renderPage();
    await screen.findByRole("button", { name: /Analyse incident/ });
    const form = screen.getByRole("form", { name: "Start an investigation" }) as HTMLFormElement;
    // Three submissions inside one event tick: before React has re-rendered, as with a double click or a held Enter key.
    act(() => { form.requestSubmit(); form.requestSubmit(); form.requestSubmit(); });
    expect(api.analyze).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("Analysis in progress")).toBeTruthy();

    run.resolve(saved("fresh-1", "2026-01-15T11:00:00Z"));
    expect(await screen.findByText("New analysis")).toBeTruthy();
    expect(where()).toBe("/?a=fresh-1");
    expect(api.getAnalysis).not.toHaveBeenCalled();
    expect(api.analyze).toHaveBeenCalledTimes(1);
  });

  it("keeps the previous result visible and labelled while a re-run is in progress", async () => {
    const run = deferred<RCAResult>();
    api.analyze.mockReturnValue(run.promise);
    renderPage("/?a=a-1");
    await screen.findByText("Saved result");
    await userEvent.click(screen.getByRole("button", { name: "Re-run analysis" }));
    expect(await screen.findByText("Showing the previous analysis")).toBeTruthy();
    expect(screen.getByRole("heading", { name: /svc is returning HTTP 500\/503 errors/ })).toBeTruthy();
    expect(screen.getByText(/previous result stays available/)).toBeTruthy();
    run.resolve(saved("fresh-2"));
    await waitFor(() => expect(screen.queryByText("Showing the previous analysis")).toBeNull());
  });

  it("returns to Home with the error when a first analysis fails", async () => {
    api.analyze.mockRejectedValue({ response: { status: 504 } });
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: /Analyse incident/ }));
    expect(await screen.findByText("The analysis timed out")).toBeTruthy();
    expect(screen.getByRole("heading", { name: /Trace incidents to likely causes/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });
});

describe("a reload during an analysis", () => {
  const pending = { startedAt: "2026-01-15T10:00:00Z", service: "svc", start: "2026-01-15T10:00:00Z", end: "2026-01-15T10:20:00Z" };

  it("says it cannot reattach and offers to re-run, without starting anything", async () => {
    window.sessionStorage.setItem("rca-copilot-pending-v1", JSON.stringify(pending));
    api.listAnalyses.mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText("An analysis was running when this page reloaded")).toBeTruthy();
    expect(screen.getByText(/can't reattach to a running analysis/)).toBeTruthy();
    expect(api.analyze).not.toHaveBeenCalled();
  });

  it("offers the finished result once the server has saved it", async () => {
    window.sessionStorage.setItem("rca-copilot-pending-v1", JSON.stringify(pending));
    const finished = { ...saved("finished-1", "2026-01-15T10:03:00Z"), incident: makeResult().incident };
    api.listAnalyses.mockResolvedValue([summaryOf(finished)]);
    renderPage();
    expect(await screen.findByText("The analysis that was running has finished")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Open result" }));
    expect(await screen.findByText("Saved result")).toBeTruthy();
    expect(api.getAnalysis).toHaveBeenCalledWith("finished-1", expect.anything());
    expect(api.analyze).not.toHaveBeenCalled();
  });
});

describe("history management", () => {
  it("deletes one investigation from the list and refreshes it", async () => {
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: /^Actions for/ }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete…" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Confirm delete" }));
    expect(api.deleteAnalysis).toHaveBeenCalledWith("a-1");
    await waitFor(() => expect(api.listAnalyses.mock.calls.length).toBeGreaterThan(1));
  });

  it("lists failures of the saved-list endpoint as an empty history instead of breaking the page", async () => {
    api.listAnalyses.mockRejectedValue(new Error("boom"));
    renderPage();
    expect(await screen.findByText("No saved investigations yet")).toBeTruthy();
  });
});
