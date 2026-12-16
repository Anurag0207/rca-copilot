/** @vitest-environment node */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const css = readFileSync(fileURLToPath(new URL("../styles/rca.css", import.meta.url)), "utf8");

/** WCAG 2.x contrast checks against the colours the stylesheet actually defines. */

function token(name: string): string {
  const match = css.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`));
  if (!match) throw new Error(`token --${name} not found`);
  return match[1];
}

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const SURFACES = ["bg", "panel", "panel-inset", "panel-raised"];

describe("palette", () => {
  it("uses the specified design tokens", () => {
    expect(token("bg").toLowerCase()).toBe("#0b1018");
    expect(token("panel").toLowerCase()).toBe("#141c28");
    expect(token("border").toLowerCase()).toBe("#263244");
    expect(token("accent").toLowerCase()).toBe("#6366f1");
    expect(token("text").toLowerCase()).toBe("#e6edf3");
    expect(token("text-2").toLowerCase()).toBe("#94a3b8");
    expect(token("error").toLowerCase()).toBe("#f87171");
    expect(token("warn").toLowerCase()).toBe("#fbbf24");
    expect(token("ok").toLowerCase()).toBe("#34d399");
    expect(token("deploy").toLowerCase()).toBe("#60a5fa");
  });

  it.each(["text", "text-2", "accent-text", "error", "warn", "ok", "deploy", "config"])("%s meets WCAG AA (4.5:1) on every surface", (name) => {
    for (const surface of SURFACES) expect(ratio(token(name), token(surface)), `${name} on ${surface}`).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps white text on the primary button readable, including on hover", () => {
    expect(ratio("#ffffff", token("accent-button"))).toBeGreaterThanOrEqual(4.5);
    expect(ratio("#ffffff", token("accent-button-hover"))).toBeGreaterThanOrEqual(4.5);
  });
});
