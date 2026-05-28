# High Concurrency and Large Table Import Design

## Goal
Enable the app to accept very large logic-grid table imports and handle many concurrent Gemini analysis requests safely without overwhelming the server or the model provider. The first version will keep text paste import and file upload import, add a service-side FIFO queue with page-controlled concurrency capped at 200, normalize large inputs before Gemini calls, and expose queue/status feedback in the UI.

## Non-Goals
- Distributed queueing, Redis, or cross-process job coordination.
- Worker threads or background job infra.
- Automatic horizontal scaling behavior.
- Full spreadsheet editing or restructuring features.
- New puzzle generation features unrelated to import and analysis.
- XLSX support in the new upload-backed analysis flow; the first version focuses on csv/tsv/txt uploads.

## Context
Today `/api/analyze-level` in `server.ts` accepts raw `tableText` and forwards it directly to Gemini. The current frontend import panel in `src/App.tsx` only shows a textarea submission flow for Gemini-backed parsing, while the existing file path is a separate Excel bulk import that parses workbook rows locally. This design keeps the app’s current minimal Express + React structure, but adds a controlled request pipeline so the server can absorb bursts, large payloads, and multiple users without timing out or flooding the model provider.

The codebase already has runtime API configuration handling, JSON error normalization, and a shared `Level` shape in `src/types.ts`. That makes it practical to add a queue job contract, import normalization helpers, and UI state for pending/running/completed/error states without introducing a new service layer.

## Proposed Architecture

### 1) Server-side FIFO queue with controlled concurrency
Replace the direct Gemini call path in `server.ts` with an in-memory FIFO queue that accepts analysis jobs and runs only a bounded number in parallel. Each job is assigned an id, queued in arrival order, and processed by a dispatcher that never exceeds the concurrency limit selected for the page session, while also enforcing a hard maximum of 200.

The server will expose a small job API:
- `POST /api/analyze-level` submits a job and returns `jobId`, `status`, `queuePosition`, and the active concurrency setting.
- `GET /api/analyze-level/:jobId` returns job state and the final result or error.
- `GET /api/analyze-level/stats` returns queue depth, active count, configured concurrency, and hard-cap metadata for UI polling.

This keeps the system simple: one process, one FIFO, one dispatcher. It is enough for the approved scope and avoids the complexity of durable queues.

### 2) Page-adjustable concurrency setting
Add a concurrency control in the import UI so the user can choose the number of simultaneous analysis jobs for the current page session. The UI will clamp the value to a safe range and display the hard cap of 200. The selected value is sent with each submission and echoed back by the server, but the server remains authoritative and clamps it again.

This setting is page-local rather than global because the feature is intended to help a person tune throughput during an import session, not to change deployment-wide infrastructure behavior.

### 3) Large input preprocessing and normalization
Before calling Gemini, the server will normalize imported table text into a compact, consistent format. The preprocessing stage will:
- trim and remove empty lines,
- normalize line endings and repeated whitespace,
- detect likely tabular separators (`\t`, comma, pipe, semicolon),
- preserve quoted multi-cell content where possible,
- extract and retain metadata rows when present,
- cap or summarize obviously redundant noise when the input is very large,
- emit structured validation warnings for suspiciously small, malformed, or oversized content.

The output of preprocessing becomes the prompt input, not the raw upload text. This reduces prompt bloat and makes large imports more reliable.

### 4) File upload import for csv/tsv/txt
Add a file upload path in the import panel that accepts `.csv`, `.tsv`, and `.txt`. Uploaded files are read client-side, normalized into the same table-text shape as pasted content, and submitted through the same queue-backed API path. The existing Excel bulk import can remain separate for now, but it is not part of the first queue-backed analyzer path.

### 5) Queue/status visibility in the UI
The import panel will show:
- current concurrency setting,
- queue depth and active jobs,
- the submitted job id,
- pending/running/completed/error state,
- size indicators such as line count, character count, and file name,
- clear retryable error messages when validation or provider calls fail.

The UI should poll job status until completion, then render the resulting level as it does today. If the queue is busy, the user should see that the request is accepted rather than appearing frozen.

### 6) Validation and error handling
Validation happens in two stages. First, the client blocks obviously empty uploads and surfaces basic file/type issues. Second, the server validates request shape, clamps concurrency, checks input size, and turns provider failures into stable error codes. Errors should distinguish between:
- malformed or empty input,
- queue rejection or server saturation,
- provider/network failure,
- invalid model output,
- payload too large.

This separation is important because the UI needs to know whether to ask the user to fix the import, wait for capacity, or retry later.

## Files To Change
- `server.ts` — add the queue, job state store, status/stats endpoints, preprocessing pipeline, and queue-aware analyze route.
- `src/App.tsx` — add concurrency controls, upload support for csv/tsv/txt, queue status display, polling, and richer error messaging.
- `src/types.ts` — add shared types for queue jobs, status payloads, import metadata, and analysis responses.
- `src/lib/importNormalization.ts` — new helper for client-side file/text normalization and input metrics.
- `src/lib/analyzeQueue.ts` — new helper for queue/job state coordination and concurrency clamping on the server.

## Testing Strategy
- Unit test preprocessing and normalization with large pasted samples, quoted values, mixed delimiters, and malformed rows.
- Unit test queue behavior to confirm FIFO ordering, concurrency clamping, job completion, and error propagation.
- Integration test `POST /api/analyze-level`, `GET /api/analyze-level/:jobId`, and `GET /api/analyze-level/stats` with mocked Gemini responses.
- Frontend test the import panel for paste input, csv/tsv/txt upload, concurrency adjustment, polling, and visible queue/error states.
- Run existing static checks plus build verification to ensure the new types and UI state compile cleanly.

## Risks And Mitigations
1. **Risk: in-memory jobs are lost on server restart.**
   - Mitigation: explicitly treat the queue as session-scoped v1 behavior and surface that the queue is non-durable; keep job lifetimes short and retry-friendly.
2. **Risk: large uploads still create heavy prompts or slow parses.**
   - Mitigation: normalize before Gemini, cap noisy input, expose input metrics early, and reject clearly unusable payloads before queueing.
3. **Risk: users misinterpret concurrency as a guaranteed throughput gain.**
   - Mitigation: label it as a page-level limit, show the live active/pending counts, and keep the hard cap visible so expectations stay realistic.
4. **Risk: queue status polling adds UI complexity and failure states.**
   - Mitigation: keep the status contract small, use one polling loop per job, and always fall back to a readable error state with retry guidance.

## Decision Summary
- Use a single-process in-memory FIFO queue.
- Keep controlled concurrency service-side, with a page-adjustable user setting and a hard cap of 200.
- Normalize large imports on the server before the Gemini call.
- Support pasted text and csv/tsv/txt file uploads in the first version.
- Keep queue visibility in the UI with polling and explicit status/error messaging.
- Defer Redis, worker threads, distributed queueing, and XLSX in the new analyzer path.
