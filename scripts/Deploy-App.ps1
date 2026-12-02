[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

foreach ($name in @('AZURE_SUBSCRIPTION_ID', 'AZURE_RESOURCE_GROUP', 'AZURE_LOCATION', 'ACR_NAME', 'IMAGE_DIGEST')) {
    if ([string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable($name))) {
        throw "Missing deployment setting: $name."
    }
}
if ($env:IMAGE_DIGEST -notmatch '^sha256:[a-f0-9]{64}$') {
    throw 'IMAGE_DIGEST must be the sha256 digest returned by the image build.'
}
if ($env:ACR_NAME -notmatch '^[a-z0-9]{5,50}$') {
    throw 'ACR_NAME must be the exact bootstrapped registry name.'
}

$appName = if ($env:APP_NAME) { $env:APP_NAME } else { 'mai-demos' }
if ($appName -notmatch '^[a-z][a-z0-9-]{1,18}[a-z0-9]$') {
    throw 'APP_NAME must be 3-20 lowercase letters, digits or hyphens, starting with a letter and ending with a letter or digit.'
}

$parameters = @{
    location = $env:AZURE_LOCATION
    appName = $appName
    acrName = $env:ACR_NAME
    imageDigest = $env:IMAGE_DIGEST
    foundryEndpoint = [string]$env:FOUNDRY_ENDPOINT
    imageDeployment = [string]$env:MAI_IMAGE_DEPLOYMENT
    thinkingDeployment = [string]$env:MAI_THINKING_DEPLOYMENT
    codeResponsesUrl = [string]$env:MAI_CODE_RESPONSES_URL
    codeDeployment = [string]$env:MAI_CODE_DEPLOYMENT
    speechEndpoint = [string]$env:SPEECH_ENDPOINT
    voiceModel = if ($env:MAI_VOICE_MODEL) { $env:MAI_VOICE_MODEL } else { 'MAI-Voice-2.1' }
    kioskOrigin = [string]$env:KIOSK_ORIGIN
    idleTimeoutSeconds = if ($env:IDLE_TIMEOUT_SECONDS) { [int]$env:IDLE_TIMEOUT_SECONDS } else { 120 }
}
$document = @{
    '$schema' = 'https://schema.management.azure.com/schemas/2019-04-01/deploymentParameters.json#'
    contentVersion = '1.0.0.0'
    parameters = @{}
}
foreach ($entry in $parameters.GetEnumerator()) {
    $document.parameters[$entry.Key] = @{ value = $entry.Value }
}

$file = Join-Path ([IO.Path]::GetTempPath()) "mai-demos-parameters-$([guid]::NewGuid().ToString('N')).json"
Push-Location $root
try {
    $document | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $file -Encoding utf8
    $validation = @'
import { readFileSync } from 'node:fs';
import { configSchema } from './server/config.ts';
const { parameters: p } = JSON.parse(readFileSync(process.argv[1], 'utf8'));
configSchema.parse({
  FOUNDRY_ENDPOINT: p.foundryEndpoint.value,
  MAI_IMAGE_DEPLOYMENT: p.imageDeployment.value,
  MAI_THINKING_DEPLOYMENT: p.thinkingDeployment.value,
  MAI_CODE_RESPONSES_URL: p.codeResponsesUrl.value,
  MAI_CODE_DEPLOYMENT: p.codeDeployment.value,
  SPEECH_ENDPOINT: p.speechEndpoint.value,
  MAI_VOICE_MODEL: p.voiceModel.value,
  KIOSK_ORIGIN: p.kioskOrigin.value,
  IDLE_TIMEOUT_SECONDS: p.idleTimeoutSeconds.value,
  ENABLE_CODE_EXECUTION: 'false',
});
'@
    & node --input-type=module --eval $validation $file
    if ($LASTEXITCODE -ne 0) { throw 'Application configuration validation failed; no Azure changes were made.' }
    $arguments = @(
        'deployment', 'group', 'create',
        '--subscription', $env:AZURE_SUBSCRIPTION_ID,
        '--resource-group', $env:AZURE_RESOURCE_GROUP,
        '--name', "$appName-app",
        '--mode', 'Incremental',
        '--template-file', (Join-Path $root 'infra/app.bicep'),
        '--parameters', "@$file",
        '--query', 'properties.outputs',
        '--output', 'json',
        '--only-show-errors'
    )
    $result = & az @arguments
    if ($LASTEXITCODE -ne 0) { throw 'Container App deployment failed. Review the ARM deployment operations; no failure is ignored.' }
    $outputs = ($result -join "`n") | ConvertFrom-Json
    $url = [string]$outputs.appUrl.value
    if ($url -notmatch '^https://[a-z0-9.-]+$') { throw 'The deployment did not return a valid application URL.' }
    if ($env:GITHUB_OUTPUT) {
        Add-Content -LiteralPath $env:GITHUB_OUTPUT -Value "appUrl=$url" -Encoding utf8
    }
    Write-Output "Application deployed: $url"
} finally {
    Pop-Location
    if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file }
}
