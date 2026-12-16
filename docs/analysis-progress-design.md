# Live analysis progress and re-attaching to a running analysis

Status: **design note, not implemented.** The UI does not claim any of this works.

## What exists today

`POST /rca/analyze` is one synchronous request. The browser waits, the engine runs collect, correlate and rank, and the response carries the whole result.

Consequences, all observed:

- **No stage progress.** The UI can show elapsed time and which sources are configured, but never "collecting 2 of 3". It shows an indeterminate state on purpose, and no percentages.
- **A reload cannot rejoin a run.** The browser's request is dropped.
- **The server keeps going anyway.** FastAPI does not cancel the handler when the client disconnects (measured: a client that disconnected after 15 s still got its analysis saved about four minutes later). So a finished analysis lands in *Recent investigations*, and the page watches the saved list for it after a reload. That is best-effort, not recovery: if the server restarts mid-run, the run is lost.

## What would be needed

1. **An execution record.** `POST /rca/analyses` creates a row (`status: queued | running | succeeded | failed`, `stage`, `started_at`) and returns `202` with its id. The engine runs as a background task, not inside the request.
2. **Stage events from the engine.** `RCAEngine.analyze` already has three clear phases. Add an optional `on_event(stage, detail)` callback and call it when collection starts per source, each source finishes (with its record count and any failure), correlation starts and finishes, and ranking starts and finishes. This does not change ranking or correlation logic.
3. **A stream the browser can resume.** `GET /rca/analyses/{id}/events` as Server-Sent Events, backed by the execution row plus an events table or list. `EventSource` reconnects with `Last-Event-ID`, so a reload re-attaches by id from the URL (`/?a=<id>` already carries it).
4. **A final result in the same shape.** When the run succeeds, the row stores the same `RCAResult` that `GET /rca/analyses/{id}` serves today. The frontend's existing "open a saved analysis" path then covers completed runs without change.
5. **Cancellation and limits.** `DELETE /rca/analyses/{id}` while running cancels the task; add a per-user concurrency limit, because the local model is the bottleneck (one Ollama instance serialises calls).

## Frontend changes that would follow

- Replace the indeterminate panel with real per-stage state, per-source results and a live record count, driven by the event stream.
- On load, if the URL's analysis is `running`, attach to its stream instead of showing "can't reattach".
- Keep the previous result visible during a re-run (already done).

## Trade-offs

- A worker process or in-process task registry is needed; in-process tasks die with the server, so a durable queue (for example the existing Redis) is the safer choice.
- Events must be bounded (counts and names, never log content) so streams stay small and nothing sensitive is broadcast.
- `Last-Event-ID` replay needs retained events for the life of the run only.
