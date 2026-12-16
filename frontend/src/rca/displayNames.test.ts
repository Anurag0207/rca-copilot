import { describe, expect, it } from "vitest";
import type { EvidenceSummary } from "../api/client";
import { makeDisplayNamer } from "./displayNames";

const source = (name: string, type: string): EvidenceSummary => ({ source: name, source_type: type, record_count: 1, truncated: false, elapsed_ms: 1, query_used: "{}", planned_by: "llm", plan_note: "" });

describe("makeDisplayNamer", () => {
  const evidence = [source("app-logs", "elasticsearch"), source("deploys", "mongodb"), source("metrics", "mongodb")];

  it("gives two MongoDB sources different generic labels by name", () => {
    const namer = makeDisplayNamer(evidence, true);
    expect(namer.source("deploys")).toBe("deploys");
    expect(namer.source("metrics")).toBe("metrics");
    expect(namer.source("app-logs")).toBe("logs");
    expect(namer.type("mongodb", "metrics")).toBe("metrics");
    expect(namer.id("metrics#12")).toBe("metrics#12");
    expect(namer.id("app-logs#500")).toBe("logs#500");
  });

  it("falls back to the connector type when the name says nothing", () => {
    const namer = makeDisplayNamer([source("src-a", "elasticsearch"), source("src-b", "hive")], true);
    expect(namer.source("src-a")).toBe("logs");
    expect(namer.source("src-b")).toBe("metrics");
    expect(namer.source("unknown")).toBe("unknown");
  });

  it("is the identity when Presentation view is off", () => {
    const namer = makeDisplayNamer(evidence, false);
    expect(namer.source("app-logs")).toBe("app-logs");
    expect(namer.type("elasticsearch", "app-logs")).toBe("elasticsearch");
  });
});
