# Microsoft AI Experiences

Touch-first MAI demonstrations for the Innovation Hub Copenhagen. A React/TypeScript frontend and Express backend, styled to match the existing white-and-black kiosk demos. Independent of the other demo repositories; no Git remote or Azure infrastructure is required to develop locally.

## Experiences

| Direct URL | Experience | Live integration |
|---|---|---|
| `/demo/creative` | Generation, reference-image editing, before/after, iterative edits | MAI-Image-2.7 via `/mai/v1/images/generations` and `/mai/v1/images/edits` |
| `/demo/voice` | English, Danish and German preset voices, expression controls, up to three comparison takes | MAI-Voice-2.1 / Flash via Speech SSML |
| `/demo/transcribe` | Upload, consent-based recording, deterministic noise, original/noisy comparison, reference-based word error rate, speaker segments | MAI-Transcribe-2 via enhanced-mode Fast Transcription |
| `/demo/planner` | Fictional Hub visit, time/capacity/accessibility constraints, disruption and replanning, independent schedule checks | MAI-Thinking-1 via `/mai/v1/chat/completions` |
| `/demo/code` | Three small repair challenges, before/after code and actual test outcomes | MAI Code via a configured Responses endpoint; Docker-only test execution |

No simulated model answers or silent mock fallbacks. The UI starts without credentials and identifies missing configuration. Configuration readiness is **not** a live connectivity, quota or model-access check.

## Local development

Requires Node.js 22.18+ and npm. Node 24 LTS is recommended.

```powershell
npm ci
Copy-Item .env.example .env
npm run dev
```

Open `http://localhost:3000`. The API listens on `127.0.0.1:3001`; Vite proxies `/api` and `/health`. No Azure resources are provisioned.

For a production build:

```powershell
npm run build
npm start
```

Open `http://localhost:3001`. Express serves the compiled frontend, including direct-link routes. `npm run preview` previews only the static frontend; use `npm start` for the working API.

## Azure configuration

Set values in the server-only `.env` file. Never put credentials in `VITE_` variables or commit `.env`. The settings are documented in [.env.example](.env.example).

- **Images / planning:** `FOUNDRY_ENDPOINT` is the resource root, such as `https://<resource>.services.ai.azure.com`. Set `MAI_IMAGE_DEPLOYMENT` and `MAI_THINKING_DEPLOYMENT` to your actual deployment names. The image adapter targets MAI-Image-2.7 capabilities; do not point it at older generation-only models.
- **Code:** Set `MAI_CODE_DEPLOYMENT` and the exact `MAI_CODE_RESPONSES_URL` from that deployment's consume instructions. Model access can be gated. The backend sets `store: false`, accepts only a validated structured function response, and never enables provider tools.
- **Speech:** Set `SPEECH_ENDPOINT` to the Speech-enabled resource's custom-subdomain root, for example `https://<resource>.cognitiveservices.azure.com`. Synthesis uses `/tts/cognitiveservices/v1` on that host, not a regional host. Voice names use the `:MAI-Voice-2.1` suffix (or Flash). Transcription explicitly selects `MAI-Transcribe-2`, API version `2025-10-15`.
- **Authentication:** Optional `FOUNDRY_API_KEY` and `SPEECH_KEY`; otherwise the server uses `DefaultAzureCredential`. Run `az login` locally, or assign the appropriate Cognitive Services inference permissions to the hosting managed identity (including Cognitive Services Speech User for Speech). Speech Entra access requires a Speech-enabled custom-subdomain resource configured for Entra; verify access in the intended resource/region.
- **Embedding:** Set `KIOSK_ORIGIN` to the launcher's exact HTTPS origin (without a trailing slash). It is added to CSP `frame-ancestors`. Delegate `microphone` on the parent iframe for recording. Serve over HTTPS outside localhost.
- **Hosting:** Default bind address is loopback. Set `HOST=0.0.0.0` in a container. Set `TRUST_PROXY_HOPS` only to the actual trusted reverse-proxy hop count, or visitor rate limiting will be incorrect.

Model names and protocols were checked against Microsoft documentation on 2026-12-02. Preview versions, supported regions, access, quotas and data-processing geography must be verified for the target subscription. No live model calls have been validated by merely configuring an endpoint.

### Official API references

- [MAI Image 2.7 model card](https://ai.azure.com/catalog/models/MAI-Image-2.7)
- [MAI Voice SSML, voices and supported styles](https://learn.microsoft.com/azure/ai-services/speech-service/mai-voices)
- [MAI Transcribe enhanced mode and request options](https://learn.microsoft.com/azure/ai-services/speech-service/mai-transcribe)
- [MAI Thinking chat completions](https://learn.microsoft.com/azure/foundry/foundry-models/how-to/use-foundry-models-mai-thinking)
- [MAI Code model card](https://ai.azure.com/catalog/models/mai-code-2-flash)
- [Foundry Responses API](https://learn.microsoft.com/azure/foundry/agents/quickstarts/responses-api)

## Code execution: opt-in, dedicated worker only

Code execution is **off by default**. The app never evaluates generated code on its host. The server invokes the Docker CLI without a shell, sends only a fixed challenge and generated function over stdin, and starts a uniquely named disposable Linux container:

- No network, host mounts, credentials or Docker socket inside the worker.
- Read-only filesystem, unprivileged user, all Linux capabilities dropped, no-new-privileges.
- 96 MB memory, 0.5 CPU, 32 processes, 12-second outer timeout and bounded output.
- An inner Node VM bounds each synchronous function evaluation to 500 ms. The VM is defense in depth, **not** the isolation boundary.
- Only the exact container created by this request is force-removed on completion, failure or cancellation.
- Original tests must execute successfully as a test run before any coding-model request is made. Failed assertions are displayed as failures; infrastructure failure never becomes a passing test result.

For local development on a trusted machine with a **dedicated** Linux Docker engine:

```powershell
docker pull node:24-alpine
# In .env, set ENABLE_CODE_EXECUTION=true after reviewing the worker configuration.
# Configure MAI_CODE_DEPLOYMENT and MAI_CODE_RESPONSES_URL as well.
npm run dev
```

Use a reviewed image pinned by digest in `CODE_RUNNER_IMAGE` for an installation. The app never pulls images automatically.

**Public deployment boundary:** Docker shares a kernel; these restrictions do not constitute a hardened hostile-code service. Before enabling coding on a publicly reachable installation, run the API/runner on dedicated infrastructure with host-level isolation and operational monitoring, or replace the local Docker adapter with an approved remote sandbox service. Do not mount a host Docker socket into the publicly reachable app container. The included application Dockerfile intentionally contains neither a Docker engine nor a Docker socket; the coding demo stays disabled there until a separately reviewed execution architecture is supplied.

## Visitor data and limits

- No application database, cookies, browser storage or persisted visitor content.
- Inputs are submitted to Azure only by an explicit run action. The service's own processing/retention terms still apply.
- Reset, Home and inactivity unmount the demo, abort requests, stop recordings/playback and revoke audio object URLs. Idle reset is 120 seconds by default, with a 20-second warning.
- Cancellation is best-effort once an Azure call has started; it does not guarantee avoidance of upstream processing or billing.
- Image inputs: PNG/JPEG, 5 MB maximum. Audio: locally decoded, at most 30 seconds; upload limit 15 MB.
- Added noise is reproducible white noise, not a simulation of a specific room. Speech levels are matched and clipping avoided in the comparison.
- Word error rate measures edits against the supplied reference, ignores case/punctuation and may exceed 100%. It is not confidence or a general benchmark.
- The planner's station catalog and limits are fictional. Model explanations are not hidden reasoning. Invalid schedules are rejected rather than quietly corrected.
- Twelve model requests per minute per IP, two concurrent requests per API process, bounded request sizes, output tokens and request deadlines. These are basic kiosk safeguards, not global spending controls or user authentication. Add ingress controls and Azure budgets/quotas before public deployment.
- The live sample button synthesizes its own short original script. Harbour/product samples are original SVG illustrations rasterized locally, not stock photographs or model results.

## Validation

```powershell
npm run typecheck
npm run lint
npm test
npm run build
```

Tests cover MAI protocol payloads, structured-output errors, missing configuration, origin checks, independent itinerary validation, noise/SNR and WAV encoding, word error rate, failed code-test reporting, and cancellation/stale-response suppression.

Real Docker execution tests are deliberately opt-in:

```powershell
$env:RUN_DOCKER_TESTS = 'true'
npm test -- server/codeRunner.integration.test.ts
Remove-Item Env:\RUN_DOCKER_TESTS
```

They require a running dedicated Linux Docker engine and a pre-pulled runner image. All other tests use controlled in-process provider responses and do not call Azure. Passing those tests does not establish live deployment compatibility.

## Application container

```powershell
docker build -t mai-demos .
docker run --rm -p 3001:3001 --env-file .env mai-demos
```

Health routes: `/health/startup`, `/health/live`, `/health/ready`. They report process readiness, not model availability. The container runs as a non-root user and does not contain `.env`.
