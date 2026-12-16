import { describe, expect, it } from "vitest";
import { makeResult } from "../test/fixtures";
import { makeDisplayNamer } from "./displayNames";
import { classifyError } from "./failures";
import { buildMarkdownReport, reportFilename } from "./report";

describe("classifyError", () => {
  it("recognises cancellation, timeouts, network and HTTP failures", () => {
    expect(classifyError({ code: "ERR_CANCELED" }).kind).toBe("cancelled");
    expect(classifyError({ code: "ECONNABORTED" }).kind).toBe("timeout");
    expect(classifyError({ response: { status: 504 } }).kind).toBe("timeout");
    expect(classifyError({ request: {} }).kind).toBe("network");
    expect(classifyError({ response: { status: 404 } }).kind).toBe("missing");
    expect(classifyError({ response: { status: 410, data: { detail: "old schema" } } })).toMatchObject({ kind: "incompatible", detail: "old schema" });
    expect(classifyError({ response: { status: 400, data: { detail: "unknown connector" } } })).toMatchObject({ kind: "bad_request", detail: "unknown connector" });
    expect(classifyError({ response: { status: 500 } }).kind).toBe("server");
    expect(classifyError(undefined).kind).toBe("network");
  });
});

describe("markdown report", () => {
  const report = buildMarkdownReport(makeResult());

  it("includes the incident, ranked causes with cited evidence, timeline and timings", () => {
    expect(report).toContain("# Root cause analysis: svc");
    expect(report).toContain("### #1 Connection pool size reduction (model-reported confidence 80%)");
    expect(report).toContain("`deploys#0`");
    expect(report).toContain("ERROR Pool-1 - Connection is not available");
    expect(report).toContain("Deployment: deploy: svc v2 rolled out");
    expect(report).toContain("collect 20.0s");
  });

  it("states the calibration and causation caveats", () => {
    expect(report).toContain("not a calibrated probability");
    expect(report).toContain("does not establish causation");
    expect(report).not.toContain("undefined");
  });

  it("applies display names and builds a safe filename", () => {
    const result = makeResult();
    expect(buildMarkdownReport(result, makeDisplayNamer(result.evidence, true))).toContain("`logs#500`");
    expect(reportFilename(result)).toBe("rca-svc-202601151000.md");
  });
});
