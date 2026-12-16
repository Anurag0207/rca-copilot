/**
 * A picture of the investigation workspace for the landing page, built from HTML and SVG.
 * Everything in it is illustrative and labelled as such; it is never presented as a real analysis.
 */

import React from "react";

const AXIS = ["14:25", "14:30", "14:35", "14:40", "14:45", "14:50", "14:55"];
const BARS = [3, 4, 5, 6, 8, 9, 10, 12, 11, 13, 12, 14, 13, 15, 14, 16, 15, 17, 16, 18];

function LaneIcon({ kind }: { kind: "db" | "deploy" | "chart" }): React.JSX.Element {
  const common = { width: 14, height: 14, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.3, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  if (kind === "db") return <svg {...common}><ellipse cx="8" cy="4" rx="5" ry="2" /><path d="M3 4v8c0 1.1 2.2 2 5 2s5-.9 5-2V4M3 8c0 1.1 2.2 2 5 2s5-.9 5-2" /></svg>;
  if (kind === "deploy") return <svg {...common}><path d="M9.5 2.5c2.5 0 4 1.5 4 4-1 3-3.5 5-6 5l-3-3c0-2.5 2-5 5-6Z" /><circle cx="9.7" cy="6.3" r="1" /><path d="M5 11l-2.5 2.5" /></svg>;
  return <svg {...common}><path d="M3 13V8M8 13V3M13 13V6" /></svg>;
}

export default function ProductPreview(): React.JSX.Element {
  return (
    <div className="rl-preview-wrap">
      <figure className="rl-preview" role="img" aria-label="Illustrative preview of an investigation: an incident timeline with markers, and a ranked root cause hypothesis">
        <div className="rl-preview-bar" aria-hidden="true">
          <span className="rl-preview-dots"><i /><i /><i /></span>
          <span className="rw-hint">Investigations › checkout-api</span>
        </div>
        <div className="rl-preview-body" aria-hidden="true">
          <div className="rl-preview-head">
            <span className="rl-preview-alert">
              <svg width="18" height="18" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><circle cx="8" cy="8" r="6" /><path d="m6 6 4 4M10 6l-4 4" /></svg>
            </span>
            <div style={{ flex: 1 }}>
              <div className="rl-preview-title">checkout-api – HTTP 500/503 errors</div>
              <div className="rw-hint">12 Mar 2026, 14:32 – 14:52 UTC · 20 min</div>
            </div>
            <span className="rw-badge" data-tone="accent">Suspected cause found</span>
          </div>

          <div className="rl-preview-stats">
            {[["Peak error rate", "50/min", "error"], ["Anomalies", "9", "warn"], ["Changes", "3", ""], ["Evidence records", "1,428", ""]].map(([label, value, tone]) => (
              <div key={label} className="rl-preview-stat" data-tone={tone || undefined}>
                <span>{label}</span>
                <strong>{value}</strong>
              </div>
            ))}
          </div>

          <div style={{ display: "flex", gap: 8 }}>
            <div style={{ display: "flex", flexDirection: "column", justifyContent: "space-around", color: "var(--violet-text)", paddingTop: 4, paddingBottom: 18 }}>
              <LaneIcon kind="db" /><LaneIcon kind="deploy" /><LaneIcon kind="chart" />
            </div>
            <svg viewBox="0 0 520 150" className="rl-preview-chart" preserveAspectRatio="none">
              <defs>
                <linearGradient id="rl-area" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#8b5cf6" stopOpacity="0.55" /><stop offset="100%" stopColor="#8b5cf6" stopOpacity="0.05" /></linearGradient>
              </defs>
              <line x1="190" x2="190" y1="2" y2="128" stroke="var(--text-2)" strokeDasharray="4 3" />
              {BARS.map((h, i) => <rect key={i} x={238 + i * 14.2} y={52 - h * 2.3} width="9" height={h * 2.3} fill="#fb4b63" opacity="0.9" />)}
              <path d="M240 12 l6 10 h-12 z" fill="#fb4b63" />
              <path d="M96 50 l6 6 -6 6 -6 -6 z" fill="var(--config)" />
              <circle cx="190" cy="56" r="5" fill="var(--deploy)" />
              <path d="M0 124 C60 120 120 118 180 112 S280 98 330 76 S420 64 520 90 L520 128 L0 128 Z" fill="url(#rl-area)" />
              <path d="M0 124 C60 120 120 118 180 112 S280 98 330 76 S420 64 520 90" fill="none" stroke="#8b5cf6" strokeWidth="1.5" />
              {AXIS.map((tick, i) => <text key={tick} x={i * 86.5} y="146" fill="var(--text-2)" fontSize="10" textAnchor={i === 0 ? "start" : i === AXIS.length - 1 ? "end" : "middle"}>{tick}</text>)}
            </svg>
          </div>

          <div className="rl-preview-hyp">
            <span className="rw-hyp-rank" style={{ color: "var(--violet-text)" }}>#1</span>
            <span>
              <strong>Database connection pool size reduction</strong>
              <span className="rw-hint" style={{ display: "block" }}>Top-ranked · suspected, not verified</span>
            </span>
            <span className="rl-preview-diff"><s>20</s> → <b>5</b></span>
            <span className="rw-conf-value">80%</span>
          </div>
        </div>
      </figure>
      <span className="rl-preview-caption">Product preview · synthetic demo incident, chart illustrative</span>
    </div>
  );
}
