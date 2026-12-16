import { describe, expect, it } from "vitest";
import { MAX_HIGHLIGHT_CHARS, tokenizeJson, tokenizeLog } from "./highlight";

const join = (tokens: { text: string }[]): string => tokens.map((t) => t.text).join("");
const kinds = (tokens: { kind: string; text: string }[], kind: string): string[] => tokens.filter((t) => t.kind === kind).map((t) => t.text);

describe("tokenizeJson", () => {
  const sample = JSON.stringify({ index: "app-logs-*", size: 2000, ok: true, none: null, nested: { list: [1.5, "x"] } }, null, 2);

  it("never loses or reorders text", () => {
    expect(join(tokenizeJson(sample))).toBe(sample);
    expect(join(tokenizeJson('{"broken": "unterminated'))).toBe('{"broken": "unterminated');
  });

  it("classifies keys, strings, numbers, booleans and null", () => {
    const tokens = tokenizeJson(sample);
    expect(kinds(tokens, "key")).toEqual(['"index"', '"size"', '"ok"', '"none"', '"nested"', '"list"']);
    expect(kinds(tokens, "string")).toEqual(['"app-logs-*"', '"x"']);
    expect(kinds(tokens, "number")).toEqual(["2000", "1.5"]);
    expect(kinds(tokens, "bool")).toEqual(["true"]);
    expect(kinds(tokens, "null")).toEqual(["null"]);
  });

  it("skips highlighting for very large input", () => {
    const huge = "x".repeat(MAX_HIGHLIGHT_CHARS + 1);
    expect(tokenizeJson(huge)).toEqual([{ kind: "plain", text: huge }]);
  });
});

describe("tokenizeLog", () => {
  it("highlights durations, http verbs, quoted text and key=value pairs", () => {
    const line = 'POST /checkout 503 in 30546ms user="bob" retries=3 timed out after 29335ms';
    const tokens = tokenizeLog(line);
    expect(join(tokens)).toBe(line);
    expect(kinds(tokens, "keyword")).toEqual(["POST"]);
    expect(kinds(tokens, "unit")).toEqual(["30546ms", "29335ms"]);
    expect(kinds(tokens, "string")).toEqual(['"bob"']);
    expect(kinds(tokens, "key")).toEqual(["user", "retries"]);
  });

  it("is lossless for arbitrary text", () => {
    const text = "line one\n\tline <two> & {three}";
    expect(join(tokenizeLog(text))).toBe(text);
  });
});
