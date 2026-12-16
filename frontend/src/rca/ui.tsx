/** Small presentational primitives shared across the investigation workspace. */

import React, { useEffect, useRef, useState } from "react";
import type { Tone } from "./derive";

export function Badge({ tone = "neutral", children, title }: { tone?: Tone; children: React.ReactNode; title?: string }): React.JSX.Element {
  return (
    <span className="rw-badge" data-tone={tone} title={title}>
      {children}
    </span>
  );
}

export function Dot({ tone = "neutral" }: { tone?: Tone }): React.JSX.Element {
  return <span className="rw-dot" data-tone={tone} aria-hidden="true" />;
}

interface PanelProps {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  label?: string;
  /** Render the children without the padded body wrapper. */
  flush?: boolean;
}

export function Panel({ title, subtitle, actions, children, label, flush }: PanelProps): React.JSX.Element {
  return (
    <section className="rw-panel" aria-label={label ?? (typeof title === "string" ? title : undefined)}>
      {(title || actions) && (
        <header className="rw-panel-head">
          {title && <h2 className="rw-panel-title">{title}</h2>}
          {subtitle && <span className="rw-panel-sub">{subtitle}</span>}
          {actions && <div className="rw-panel-actions">{actions}</div>}
        </header>
      )}
      {flush ? children : <div className="rw-panel-body">{children}</div>}
    </section>
  );
}

interface BannerProps {
  tone: "warn" | "error" | "info";
  title: string;
  children?: React.ReactNode;
  actions?: React.ReactNode;
}

export function Banner({ tone, title, children, actions }: BannerProps): React.JSX.Element {
  return (
    <div className="rw-banner" data-tone={tone} role={tone === "error" ? "alert" : "status"}>
      <span className="rw-dot" data-tone={tone === "info" ? "neutral" : tone} style={{ marginTop: 6 }} aria-hidden="true" />
      <div className="rw-banner-body">
        <strong className="rw-banner-title">{title}</strong>
        {children && <div style={{ whiteSpace: "pre-line" }}>{children}</div>}
      </div>
      {actions}
    </div>
  );
}

export interface TabSpec<T extends string> {
  id: T;
  label: string;
  count?: number;
}

interface TabsProps<T extends string> {
  tabs: TabSpec<T>[];
  active: T;
  onChange: (id: T) => void;
  label: string;
}

/** WAI-ARIA tabs: arrow keys, Home and End move between tabs. */
export function Tabs<T extends string>({ tabs, active, onChange, label }: TabsProps<T>): React.JSX.Element {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});

  function onKeyDown(event: React.KeyboardEvent): void {
    const index = tabs.findIndex((tab) => tab.id === active);
    const next = event.key === "ArrowRight" ? (index + 1) % tabs.length : event.key === "ArrowLeft" ? (index - 1 + tabs.length) % tabs.length : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : -1;
    if (next < 0) return;
    event.preventDefault();
    onChange(tabs[next].id);
    refs.current[tabs[next].id]?.focus();
  }

  return (
    <div className="rw-tabs" role="tablist" aria-label={label} onKeyDown={onKeyDown}>
      {tabs.map((tab) => (
        <button
          key={tab.id}
          ref={(node) => { refs.current[tab.id] = node; }}
          type="button"
          role="tab"
          id={`tab-${tab.id}`}
          aria-selected={tab.id === active}
          aria-controls={`tabpanel-${tab.id}`}
          tabIndex={tab.id === active ? 0 : -1}
          className="rw-tab"
          onClick={() => onChange(tab.id)}
        >
          {tab.label}
          {tab.count !== undefined && <span className="rw-tab-count">{tab.count}</span>}
        </button>
      ))}
    </div>
  );
}

const COPY_FEEDBACK_MS = 1600;

/** Copy text to the clipboard, falling back to a hidden textarea on non-secure origins. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(area);
      return ok;
    } catch {
      return false;
    }
  }
}

export function CopyButton({ text, label = "Copy", small = true }: { text: string | (() => string); label?: string; small?: boolean }): React.JSX.Element {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    if (state === "idle") return;
    const timer = window.setTimeout(() => setState("idle"), COPY_FEEDBACK_MS);
    return () => window.clearTimeout(timer);
  }, [state]);

  async function handleClick(event: React.MouseEvent): Promise<void> {
    event.stopPropagation();
    setState((await copyText(typeof text === "function" ? text() : text)) ? "copied" : "failed");
  }

  return (
    <button type="button" className={`rw-btn${small ? " rw-btn-sm" : ""}`} onClick={(e) => void handleClick(e)} aria-live="polite">
      {state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : label}
    </button>
  );
}

/** Syntax-highlighted, scrollable code block (JSON or log text). */
export function CodeBlock({ tokens, label, wrap }: { tokens: { kind: string; text: string }[]; label: string; wrap?: boolean }): React.JSX.Element {
  return (
    <pre className="rw-code" tabIndex={0} aria-label={label} data-wrap={wrap ? "true" : undefined}>
      {tokens.map((token, i) => (token.kind === "plain" ? token.text : <span key={i} className={`tok-${token.kind}`}>{token.text}</span>))}
    </pre>
  );
}

interface SegmentedProps<T extends string> {
  options: { id: T; label: string }[];
  /** The pressed option, or null when none applies (for example a custom zoom). */
  value: T | null;
  onChange: (id: T) => void;
  label: string;
}

export function Segmented<T extends string>({ options, value, onChange, label }: SegmentedProps<T>): React.JSX.Element {
  return (
    <div className="rw-seg" role="group" aria-label={label}>
      {options.map((option) => (
        <button key={option.id} type="button" aria-pressed={value === option.id} onClick={() => onChange(option.id)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function Skeleton({ height = 16, width = "100%" }: { height?: number; width?: number | string }): React.JSX.Element {
  return <div className="rw-skeleton" style={{ height, width }} aria-hidden="true" />;
}

/** Close a popup on outside click or Escape. */
export function useDismiss(open: boolean, close: () => void): React.RefObject<HTMLDivElement> {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent): void => { if (!root.current?.contains(event.target as Node)) close(); };
    const onKey = (event: KeyboardEvent): void => { if (event.key === "Escape") close(); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open, close]);
  return root;
}
