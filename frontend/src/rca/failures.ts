/** Turn request errors into something an engineer can act on. Duck-typed so it needs no axios import. */

export type FailureKind = "cancelled" | "timeout" | "network" | "bad_request" | "server" | "missing" | "incompatible";

export interface AnalysisFailure {
  kind: FailureKind;
  title: string;
  detail: string;
}

interface ErrorLike {
  code?: string;
  name?: string;
  message?: string;
  response?: { status?: number; data?: { detail?: unknown } };
  request?: unknown;
}

export function classifyError(error: unknown): AnalysisFailure {
  const err = (error ?? {}) as ErrorLike;
  const status = err.response?.status;
  const detail = typeof err.response?.data?.detail === "string" ? err.response.data.detail : "";

  if (err.code === "ERR_CANCELED" || err.name === "CanceledError" || err.name === "AbortError") {
    return { kind: "cancelled", title: "Analysis cancelled", detail: "The request was cancelled before it finished." };
  }
  if (err.code === "ECONNABORTED" || err.code === "ETIMEDOUT" || status === 504 || status === 408) {
    return {
      kind: "timeout",
      title: "The analysis timed out",
      detail: "The backend did not answer in time. Local models can be slow on CPU. Retry, or narrow the time window.",
    };
  }
  if (!err.response) {
    return { kind: "network", title: "Can't reach the RCA API", detail: "The request never got a response. Check that the backend is running and you are signed in." };
  }
  if (status === 404) {
    return { kind: "missing", title: "This investigation is no longer available", detail: "It may have been deleted or expired. Start a new analysis, or pick another from Recent analyses." };
  }
  if (status === 410) {
    return { kind: "incompatible", title: "This investigation can't be opened", detail: detail || "It was saved by an older version of the app. Run the analysis again." };
  }
  if (status !== undefined && status >= 400 && status < 500) {
    return { kind: "bad_request", title: "The request was rejected", detail: detail || `The API returned ${status}.` };
  }
  return { kind: "server", title: "The analysis failed", detail: detail || `The API returned ${status ?? "an error"}. Check the backend logs.` };
}
