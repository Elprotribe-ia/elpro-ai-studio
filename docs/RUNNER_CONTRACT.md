# ELPRO AI STUDIO — Provider-neutral runner contract

This contract is a preparation artifact. It does not enable video generation or queue dispatch.

## Purpose

Keep the Cloudflare Queue consumer independent from the inference engine. The first adapter is planned for Wan2.2 through ComfyUI, but the consumer must depend only on this contract.

## Job input

The consumer may pass a runner:

- `jobId`: stable internal job identifier.
- `requestId`: client idempotency identifier.
- `pipeline`: one of `text-to-video`, `image-to-video`, or `ai-ad`.
- `prompt`: validated prompt text.
- `aspectRatio`: one of `16:9`, `9:16`, or `1:1`.
- `inputAssetRef`: optional internal reference to an input asset; never a public URL.

The runner must reject unsupported pipeline or aspect-ratio values explicitly.

## Runner operations

A runner adapter must expose equivalent operations:

1. `health()`: process is reachable.
2. `readiness()`: model, workflow, GPU runtime, and required storage are ready to accept work.
3. `submit(job)`: submit once using `jobId` as the idempotency key; return an opaque `runnerJobId`.
4. `getStatus(runnerJobId)`: return `queued`, `processing`, `succeeded`, or `failed`.
5. `fetchOutput(runnerJobId)`: return the completed output as a stream or temporary internal file handle, not a browser-facing URL.
6. `cancel(runnerJobId)`: best-effort cancellation where supported.

## Output contract

A successful output must include:

- a non-empty video stream;
- a verified media type;
- a measured byte length;
- a generated checksum where practical.

The consumer, not the runner, is responsible for writing the output to R2 and recording the R2 object key in D1. The job must not become `succeeded` until both operations are confirmed.

## Reliability requirements

- Use `jobId` as the stable idempotency key across retries.
- Apply bounded connect, submit, poll, and total execution timeouts.
- Retry transient errors only; do not retry invalid input or unsupported workflows.
- Limit concurrency according to actual GPU capacity.
- Never acknowledge a queue message before durable output and D1 state are confirmed.
- Do not log prompts containing private information, credentials, signed URLs, or media bytes.
- Keep runner credentials server-side and out of browser responses.

## Readiness gate before production dispatch

All checks must pass:

- runner health succeeds;
- readiness confirms the selected model and workflow are loaded;
- a test job completes end-to-end;
- output is persisted in R2 and retrieved successfully;
- D1 reaches a terminal state consistently;
- duplicate queue delivery does not create duplicate generations;
- retry and failure paths are tested.

Until then, the Worker must continue storing requests without dispatching queue messages or deducting credits.
