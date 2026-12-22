# ELPRO AI STUDIO — Video engine integration

## Current verified state

- The Cloudflare Worker stores authenticated video requests in D1.
- The intake endpoint is idempotent on (user_id, request_id).
- The endpoint does not enqueue work and does not deduct credits.
- The Render integration API is a connectivity/control skeleton; job creation is intentionally disabled.
- The Cloudflare Queue producer binding exists, but a queue consumer is not deployed.
- Persistent media storage (R2) is not yet configured.

## Selected open model path

Use Wan2.2 TI2V-5B through ComfyUI as the first local/self-hosted inference adapter. It supports both text-to-video and image-to-video. Model weights are published under Apache-2.0; deployment still requires suitable GPU compute, storage, and operating costs. Do not infer that a free always-on GPU is available.

Official references:
- https://github.com/Wan-Video/Wan2.2
- https://docs.comfy.org/tutorials/video/wan/wan2_2

## Required production architecture

1. Authenticated Worker request is validated and stored in D1.
2. Only after the consumer is deployed and health-checked, Worker dispatches a minimal job message to Cloudflare Queue.
3. Consumer claims the job with an idempotency key and updates D1 to processing.
4. Runner submits a supported ComfyUI workflow and tracks completion with bounded timeouts/retries.
5. Completed output is copied to Cloudflare R2; only the R2 object key is stored in D1.
6. Consumer marks the job succeeded and acknowledges the queue message only after durable output and state updates succeed.
7. Failures update D1 with a safe error code/message and follow bounded retry/dead-letter handling.

## Safety and billing invariants

- Do not dispatch queue messages until a working consumer exists.
- Do not mark a job successful until the output exists in R2 and can be retrieved.
- Do not debit credits on submission. Any future debit/refund flow must be atomic, idempotent, and explicitly reviewed.
- MaishaPay remains Sandbox-only. A provider acceptance response is not proof of settled payment.
- Never expose provider tokens, credentials, internal runner URLs, or private media URLs to browser clients.

## Implementation sequence

1. Configure and verify R2 bucket and Worker binding.
2. Define a provider-neutral runner contract and health/readiness probes.
3. Implement a queue consumer with retry, idempotency, concurrency limits, and bounded execution.
4. Implement the ComfyUI adapter and validate a small test workflow outside production.
5. Connect consumer output persistence to R2 and D1.
6. Add authenticated job-status and output-delivery endpoints.
7. Run end-to-end tests with test accounts and no credit debit.
8. Enable dispatch only after all checks pass.

## Current status

This document records the integration plan only. It does not enable generation, dispatch jobs, activate billing, or change the production Worker.
