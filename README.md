# Microsoft AI Experiences

Touch-first MAI demonstrations for the Innovation Hub Copenhagen. A React/TypeScript frontend and Express backend, styled to match the existing white-and-black kiosk demos. Independent of the other demo repositories; no Git remote or Azure infrastructure is required to develop locally.

## Experiences

| Direct URL | Experience | Live integration |
|---|---|---|
| `/demo/creative` | Generation, reference-image editing, before/after, iterative edits | MAI-Image-2.7 via `/mai/v1/images/generations` and `/mai/v1/images/edits` |
| `/demo/voice` | English, Danish and German preset voices, expression controls, up to three comparison takes | MAI-Voice-2.1 / Flash via Speech SSML |
| `/demo/transcribe` | Upload, consent-based recording, deterministic noise, original/noisy comparison, reference-based word error rate, speaker segments | MAI-Transcribe-2 via enhanced-mode Fast Transcription |
| `/demo/planner` | Fictional Hub visit, live function-call activity, visible station grounding, decision summaries, disruption and replanning, independent schedule checks | MAI-Thinking-1 via `/mai/v1/chat/completions` |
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
- The planner's station catalog and limits are fictional. Model explanations are concise public decision summaries, not hidden chain-of-thought. The application requires an actual `get_station_catalog` model function call before a `validate_visit_plan` call. The latter runs deterministic application checks, not model self-certification. A failed check is visibly returned to the model for another draft (maximum three drafts); invalid schedules are never silently corrected or published.
- Every live demo includes a **Behind the result** view explaining model work, inputs/grounding and application processing. Planner activity streams actual model-request and tool-execution events, source records and checks through `POST /api/plan/stream` (newline-delimited JSON); `POST /api/plan` retains its JSON result API and includes the same final trace and grounding. Cancellation, concurrency limits and the request deadline apply to both. The catalog is local: no web retrieval or live Hub booking integration is claimed.
- Image and Speech demos explicitly identify their direct API calls, references/settings and local processing rather than inventing reasoning or tool traces. Transcription vocabulary hints are not retrieved knowledge; the reference transcript is for local scoring only and is never sent to the model. No private/encrypted reasoning is requested, logged or shown. Inputs, traces and results clear with the existing session reset and are not persisted by the application.
- Twelve model requests per minute per IP, two concurrent requests per API process, bounded request sizes, output tokens and request deadlines. These are basic kiosk safeguards, not global spending controls or user authentication. Add ingress controls and Azure budgets/quotas before public deployment.
- The live sample button synthesizes its own short original script. Harbour/product samples are original SVG illustrations rasterized locally, not stock photographs or model results.

## Validation

```powershell
npm run typecheck
npm run lint
npm test
npm run build
```

Tests cover MAI protocol payloads, real planner tool-call sequencing and grounding, bounded invalid-draft correction, stream framing/errors, structured-output errors, missing configuration, origin checks, independent itinerary validation, noise/SNR and WAV encoding, word error rate, failed code-test reporting, and cancellation/stale-response suppression.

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

## Azure hosting and GitHub deployment

### Live kiosk deployment

- Application: https://mai-demos.politeisland-f7175ace.northeurope.azurecontainerapps.io/
- Kiosk launch: https://ca-launcher.politestone-0c2e3681.northeurope.azurecontainerapps.io/demo/iframe?demoId=b2eb1de1-d5de-4956-9fb6-491b3ee71593
- Registered as **Microsoft AI Models** under Vision, Speech, Language and Decision in the blob-backed kiosk registry. Existing entries were preserved.
- Verified December 2, 2026: real image generation/editing, constrained visit planning, and English/Danish voice synthesis and transcription through the deployed backend. Browser checks verified iframe loading, microphone policy delegation, Reset/Home clearing and the inactivity warning/reset. Physical microphone capture still requires visitor consent and a device check at the kiosk.
- Hosting is North Europe; the dedicated Foundry account is West Europe. Runtime authentication uses managed identity, and deployments use main-branch GitHub OIDC. **Fix the Bug remains disabled** until an isolated cloud execution worker is available.

This follows the other Hub demos: **Bicep, ACR Basic, Azure Container Apps, Log Analytics, user-assigned managed identity and GitHub OIDC**, defaulting to **North Europe**. There is intentionally one public Container App, rather than a separate SPA/API pair: this application already serves both from Express on port 3001, keeping the browser and API on the same origin.

The app runs with 0.25 vCPU / 0.5 GiB and 1-2 replicas, HTTPS-only ingress and all three health probes. The minimum of one replica matches the kiosk demos' warm-start behavior. **ACR Basic, warm Container Apps capacity, Log Analytics and model usage are billable.** Check the target subscription's pricing and quotas before provisioning. Foundry provisioning is an explicit operator option; no database or code worker is created.

### Deployment boundaries

- `infra/main.bicep`: one-time platform bootstrap: registry, environment/logs, runtime identity, separate deployment identity, main-branch GitHub federation, and scoped roles.
- `infra/app.bicep`: normal application deployment, using an image that already exists in ACR and selecting it by immutable digest.
- `infra/model-access.bicep`: optional runtime access grants on existing AI accounts, including accounts in another resource group/subscription.
- `infra/foundry.bicep`: dedicated, keyless AIServices S0 account with independently configurable MAI-Image-2.7 and MAI-Thinking-1 deployments. Its custom subdomain also supplies the Speech endpoint; Speech models are not ordinary Foundry model deployments.
- The runtime identity has `AcrPull` and only the explicitly granted account access. The deployment identity has Contributor on the **new app resource group** and AcrPush on its registry. It is not Owner, cannot assign roles and receives no inference/Speech role. A dedicated Foundry account in that group inherits its management-plane Contributor access; external accounts do not.
- Platform/IAM changes are a separate operator action, not silently performed on every push. Deployments use incremental mode and do not delete resources omitted from a template.
- No placeholder images, ignored provisioning failures, registry admin passwords, service-principal client secrets, API keys or subscription-wide role grants.
- OIDC trusts only the repository's exact main-branch subject. Bootstrap discovers GitHub's immutable-ID prefix where enabled (for example `repo:owner@123/repo@456:ref:refs/heads/main`), while supporting legacy name-only subjects. Protect `main` and restrict repository administration before enabling deployment. The workflow also rejects non-main dispatches.
- **Fix the Bug remains disabled in ACA**, even if its model is configured. This platform cannot run the local Docker worker. A separately reviewed remote execution service is required to enable all five experiences in a public deployment.

### 1. Validate locally, without provisioning

Requires PowerShell 7 and Azure CLI with Bicep. No Azure sign-in is needed to compile templates.

```powershell
.\scripts\Test-Deployment.ps1
```

This parses the PowerShell scripts, compiles all Bicep templates and the parameter file, and runs isolated mocked checks for bootstrap permissions, account/token restoration, model-access scope, safe parameter serialization and cleanup. It removes its temporary output and does not create resources. CI also runs this check.

### 2. Confirm the subscription, region and permissions

Use the **actual kiosk subscription**, not whichever subscription Azure CLI currently selects:

```powershell
az account list --query "[].{Name:name,Id:id,Tenant:tenantId}" --output table
```

The target is **HUB-Copenhagen**, subscription `b08ff0bb-b534-43f8-a26c-5e9f2940968f`, tenant `16b3c013-d300-468d-ac64-7eda0820b6d3`. Use the dedicated group **`rg-hub-demo-mai-demos`**, with North Europe hosting and a separate West Europe Foundry account **`hub-demo-mai-foundry`**. Do not reuse or alter the unreliable account in `rg-mai`.

The bootstrap operator needs resource creation permissions plus permission to assign roles in the new resource group (for example Owner, or Contributor plus Role Based Access Control Administrator). Optional AI account grants additionally require role-assignment permission on those existing accounts. Cross-tenant identities are not configured by these templates.

Preview the complete bootstrap action first:

```powershell
.\scripts\Initialize-Azure.ps1 `
  -SubscriptionId "b08ff0bb-b534-43f8-a26c-5e9f2940968f" `
  -ResourceGroup "rg-hub-demo-mai-demos" `
  -Location "northeurope" `
  -CreateDedicatedFoundry -ImageCapacity 1 `
  -WhatIf
```

`-WhatIf` makes no Azure or GitHub calls. The real invocation prompts for confirmation before creating billable resources or roles. There is no automatic provisioning just because these files exist.

### 3. Bootstrap the platform and configure GitHub

Sign in to the intended Azure tenant first. Ensure the subscription has the Microsoft.App, Microsoft.ContainerRegistry, Microsoft.OperationalInsights, Microsoft.ManagedIdentity and Microsoft.CognitiveServices providers registered and sufficient Container Apps consumption quota in the selected region.

**Dedicated AI infrastructure provisioned:** on December 2, 2026, `hub-demo-mai-foundry` in `rg-hub-demo-mai-demos` (West Europe) and both model deployments were verified in ARM as `Succeeded`. Key authentication is disabled. `MAI-Image-2.7` version `2026-11-02` has GlobalStandard capacity 1; `MAI-Thinking-1` version `2026-06-01` has GlobalStandard capacity 10. These are service allocation units, not a claim about tokens per minute. Image quota became available after the operator removed the old deployment; this setup did not modify `rg-mai`. App hosting, scoped runtime roles and live inference are now verified as described above.

Another account does not add subscription/region quota. The script rechecks model availability and quota on each run and does not take capacity from another account or downgrade to another image model.

To reproduce **only the dedicated AI account and image/Thinking deployments**, without hosting, GitHub configuration or role changes:

```powershell
.\scripts\Initialize-Foundry.ps1 `
  -SubscriptionId "b08ff0bb-b534-43f8-a26c-5e9f2940968f" `
  -ImageCapacity 1
```

The script checks model versions/SKUs and available quota before creating the resource group, then validates and deploys the Bicep template. It rejects adopting an account outside the demo's tagged group/region. `-WhatIf` makes no calls. Image capacity defaults to one unit and fails explicitly if unavailable; `-ImageCapacity 0` explicitly omits image creation. Key authentication is disabled; the printed endpoints do not establish live model readiness.

For the complete platform plus dedicated account and runtime grants:

```powershell
az login --tenant "16b3c013-d300-468d-ac64-7eda0820b6d3"

.\scripts\Initialize-Azure.ps1 `
  -SubscriptionId "b08ff0bb-b534-43f8-a26c-5e9f2940968f" `
  -ResourceGroup "rg-hub-demo-mai-demos" `
  -Location "northeurope" `
  -CreateDedicatedFoundry -ImageCapacity 1 `
  -ConfigureGitHub `
  -GitHubUser "jenschristianschroder"
```

Dedicated mode grants the runtime identity Cognitive Services User and Cognitive Services Speech User on the new account. With `-ConfigureGitHub`, it also sets both service endpoints and the configured deployment names, removes stale disabled model/code settings, and keeps automatic deployment disabled. It never uses `rg-mai`.

For other installations, omit `-CreateDedicatedFoundry` to provision hosting alone, or supply optional `-FoundryResourceId` and `-SpeechResourceId` to grant access to existing accounts. Existing-account mode does not configure endpoints or create/redeploy models. It cannot be combined with dedicated mode. The identities must belong to the same Entra tenant; existing-account grants can target another subscription in that tenant.

Repeated runs with the same names count this account's own current allocation as reusable quota. Include `-ConfigureGitHub` in the full bootstrap to update its model variables. Setting a capacity to zero omits creation/configuration; **incremental deployments do not delete or deallocate an existing model**. Inspect and explicitly approve any removal separately. GlobalStandard may process requests outside the account's region; an EU account location is not an EU-only processing guarantee.

`-ConfigureGitHub` uses `gh` to set the same four Actions **secret names** used in the other repos: `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `AZURE_RESOURCE_GROUP`. These contain identifiers, not a client password. It also sets `AZURE_LOCATION`, `AZURE_CONTAINER_REGISTRY`, `AZURE_APP_NAME` and **`AZURE_DEPLOY_ENABLED=false`** as repository variables. The deployment identity's client ID is different from the runtime identity's client ID, which Bicep injects into the app.

`-GitHubUser` uses that already-signed-in CLI account only for this process and restores the original environment token afterward; it does not change the global active account. The selected account's repository write access is checked before any Azure changes. `-ConfigureGitHub` reads the repository OIDC subject configuration before provisioning. Custom claim templates require an explicit `-GitHubSubject`; they are not guessed. To leave repository settings unchanged, omit `-ConfigureGitHub` and supply the actual main-branch `-GitHubSubject`. For this repository it is `repo:jenschristianschroder@24893229/mai-demos@1480322969:ref:refs/heads/main`; the parameter file also records it for manual Bicep deployments.

The script is repeatable with the same names. Re-running it with `-ConfigureGitHub` deliberately disables automatic deployment before updating settings; review and enable it again afterward. It never switches the global Azure subscription. Existing application revisions are not modified by bootstrap.

### 4. Set model configuration and explicitly enable deployment

Set these **repository variables** in GitHub Settings > Secrets and variables > Actions > Variables:

| Variable | Value |
|---|---|
| `FOUNDRY_ENDPOINT` | `https://hub-demo-mai-foundry.services.ai.azure.com` |
| `MAI_IMAGE_DEPLOYMENT` | `MAI-Image-2.7` |
| `MAI_THINKING_DEPLOYMENT` | `MAI-Thinking-1` |
| `SPEECH_ENDPOINT` | `https://hub-demo-mai-foundry.cognitiveservices.azure.com` |
| `MAI_VOICE_MODEL` | Optional; defaults to `MAI-Voice-2.1` |
| `KIOSK_ORIGIN` | Exact HTTPS launcher origin, without a trailing slash |
| `IDLE_TIMEOUT_SECONDS` | Optional; defaults to `120` |
| `MAI_CODE_RESPONSES_URL`, `MAI_CODE_DEPLOYMENT` | Optional future worker configuration; coding remains disabled on ACA |

Empty model settings are allowed: the deployed app will explicitly show that those demos need configuration. To enable deployment after reviewing the platform, permissions, quotas, branch protections and settings:

```powershell
# Use the CLI account with write access to this repository.
gh variable set AZURE_DEPLOY_ENABLED --repo jenschristianschroder/mai-demos --body true
gh workflow run deploy.yml --repo jenschristianschroder/mai-demos --ref main
```

Allow time for a new identity's federated credential and role assignments to propagate. Authentication or image-pull failures are surfaced, not ignored; inspect the failed run and retry after correcting access or waiting for propagation.

### Workflows and operational checks

- Pull requests run **CI**. Pushes to `main` run the deploy workflow's reusable CI job even when cloud deployment is disabled.
- CI runs lint/tests/build, Bicep and PowerShell validation, **both real Docker isolation tests** on the dedicated GitHub-hosted runner, a production Docker build, and HTTP/container smoke tests.
- Only after CI passes and `AZURE_DEPLOY_ENABLED` is exactly `true` does the deployment job authenticate with OIDC, push a commit-tagged image, and deploy its digest. Deployments are serialized.
- The deployment job compiles application configuration through the same Zod schema as the server before making application changes. It sends parameters via a temporary JSON file rather than interpolating model values into a shell command; the file is removed afterward.
- The final check verifies HTTPS health, direct-link hosting and capability output, then publishes the URL and image digest in the Actions summary. It **does not claim to verify live model access**.
- After deployment, run each configured experience from the kiosk origin to verify model access, regional availability and microphone delegation. Model readiness is deliberately distinct from process readiness.
- Preserve `KIOSK_ORIGIN` and delegate `microphone` on the launcher iframe. No launcher registration or other demo repositories are changed by these workflows.
- The original `/samples/harbour.svg` illustration explicitly allows cross-origin loading so the launcher can use it as its registry thumbnail. Other assets and API responses retain the same-origin resource policy.
- To roll back, revert the application commit on `main` and let CI redeploy it, or use a previously verified image digest with the app deployment script. Review changes in ARM deployment operations; no automatic deletion/cleanup of Azure infrastructure is performed.

These scripts and templates do not create resources until explicitly executed. Build/CI success is not evidence of Azure provisioning or live model access. Do not copy the developer machine's unrelated default subscription into production secrets.
