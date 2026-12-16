/** Dependency-free tokenizers for JSON and log lines. Tokens always re-join to the exact input text. */

export type TokenKind = "key" | "string" | "number" | "bool" | "null" | "punct" | "plain" | "keyword" | "unit";

export interface Token {
  kind: TokenKind;
  text: string;
}

/** Above this size highlighting is skipped to keep large payloads responsive. */
export const MAX_HIGHLIGHT_CHARS = 40_000;

function pushToken(tokens: Token[], kind: TokenKind, text: string): void {
  const last = tokens[tokens.length - 1];
  if (kind === "plain" && last?.kind === "plain") last.text += text;
  else tokens.push({ kind, text });
}

export function tokenizeJson(text: string): Token[] {
  if (text.length > MAX_HIGHLIGHT_CHARS) return [{ kind: "plain", text }];
  const pattern = /("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)(?![\w.])|\b(true|false)\b|\b(null)\b|([{}[\],:])|([\s\S])/g;
  const tokens: Token[] = [];
  for (const match of text.matchAll(pattern)) {
    if (match[1] !== undefined) {
      if (match[2] !== undefined) {
        pushToken(tokens, "key", match[1]);
        pushToken(tokens, "punct", match[2]);
      } else {
        pushToken(tokens, "string", match[1]);
      }
    } else if (match[3] !== undefined) pushToken(tokens, "number", match[3]);
    else if (match[4] !== undefined) pushToken(tokens, "bool", match[4]);
    else if (match[5] !== undefined) pushToken(tokens, "null", match[5]);
    else if (match[6] !== undefined) pushToken(tokens, "punct", match[6]);
    else pushToken(tokens, "plain", match[7]);
  }
  return tokens;
}

export function tokenizeLog(text: string): Token[] {
  if (text.length > MAX_HIGHLIGHT_CHARS) return [{ kind: "plain", text }];
  const pattern = /("[^"\n]*"|'[^'\n]*')|\b(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b|\b(\d+(?:\.\d+)?(?:ms|s|%|KB|MB|GB)\b)|\b(\d+(?:\.\d+)?)\b|\b([A-Za-z_][\w.-]*)(?==)|([\s\S])/g;
  const tokens: Token[] = [];
  for (const match of text.matchAll(pattern)) {
    if (match[1] !== undefined) pushToken(tokens, "string", match[1]);
    else if (match[2] !== undefined) pushToken(tokens, "keyword", match[2]);
    else if (match[3] !== undefined) pushToken(tokens, "unit", match[3]);
    else if (match[4] !== undefined) pushToken(tokens, "number", match[4]);
    else if (match[5] !== undefined) pushToken(tokens, "key", match[5]);
    else pushToken(tokens, "plain", match[6]);
  }
  return tokens;
}
