$ErrorActionPreference = 'Stop'
$calls = [Collections.Generic.List[object]]::new()
$global:MaiDeploymentTestState = @{ Calls = $calls; Mode = 'no-calls'; Parameters = $null; File = $null }

function Assert-True([bool]$Condition, [string]$Message) {
    if (-not $Condition) { throw $Message }
}

function az {
    $global:MaiDeploymentTestState.Calls.Add(@{ Tool = 'az'; Arguments = @($args) })
    if ($global:MaiDeploymentTestState.Mode -eq 'no-calls') { throw 'Unexpected Azure call.' }
    $global:LASTEXITCODE = 0
    if ($args[0] -eq 'group' -and $args[1] -eq 'exists') { return 'true' }
    if ($args[2] -eq 'validate') { return '{}' }
    if ($args[2] -eq 'create') {
        $template = $args[[Array]::IndexOf($args, '--template-file') + 1]
        if ($template -like '*model-access.bicep') { return '{}' }
        if ($template -like '*app.bicep') {
            $global:MaiDeploymentTestState.File = $args[[Array]::IndexOf($args, '--parameters') + 1].Substring(1)
            $global:MaiDeploymentTestState.Parameters = Get-Content -Raw -LiteralPath $global:MaiDeploymentTestState.File | ConvertFrom-Json
            return '{"appUrl":{"value":"https://mai-demos.example.com"}}'
        }
        return '{"properties":{"outputs":{"acrName":{"value":"maidemosacr12345"},"deployerClientId":{"value":"test-deployer-client"},"tenantId":{"value":"test-tenant"},"runtimePrincipalId":{"value":"test-runtime-principal"}}}}'
    }
    throw "Unexpected Azure command in fixture: $($args -join ' ')."
}

function gh {
    $global:MaiDeploymentTestState.Calls.Add(@{ Tool = 'gh'; Arguments = @($args) })
    if ($global:MaiDeploymentTestState.Mode -eq 'no-calls') { throw 'Unexpected GitHub call.' }
    $global:LASTEXITCODE = 0
    if ($args[0] -eq 'auth') { return 'test-only-token' }
    if ($args[0] -eq 'repo') {
        if ($global:MaiDeploymentTestState.Mode -eq 'read-only-github') { return 'READ' }
        return 'ADMIN'
    }
    if ($args[0] -in @('secret', 'variable')) { return }
    throw 'Unexpected GitHub command in fixture.'
}

$names = @(
    'GH_TOKEN', 'GITHUB_OUTPUT', 'AZURE_SUBSCRIPTION_ID', 'AZURE_RESOURCE_GROUP',
    'AZURE_LOCATION', 'ACR_NAME', 'APP_NAME', 'IMAGE_DIGEST', 'FOUNDRY_ENDPOINT',
    'MAI_IMAGE_DEPLOYMENT', 'MAI_THINKING_DEPLOYMENT', 'MAI_CODE_RESPONSES_URL',
    'MAI_CODE_DEPLOYMENT', 'SPEECH_ENDPOINT', 'MAI_VOICE_MODEL', 'KIOSK_ORIGIN',
    'IDLE_TIMEOUT_SECONDS'
)
$original = @{}
foreach ($name in $names) { $original[$name] = [Environment]::GetEnvironmentVariable($name) }
$bootstrap = Join-Path $PSScriptRoot 'Initialize-Azure.ps1'
$deploy = Join-Path $PSScriptRoot 'Deploy-App.ps1'
$subscription = '00000000-0000-0000-0000-000000000001'

try {
    foreach ($name in $names) { [Environment]::SetEnvironmentVariable($name, $null, 'Process') }
    $env:GH_TOKEN = 'original-test-token'
    & $bootstrap -SubscriptionId $subscription -ResourceGroup 'test-mai' -ConfigureGitHub -WhatIf
    Assert-True ($calls.Count -eq 0) 'WhatIf must not call Azure or GitHub.'

    $global:MaiDeploymentTestState.Mode = 'read-only-github'
    $rejected = $false
    try {
        & $bootstrap -SubscriptionId $subscription -ResourceGroup 'test-mai' -ConfigureGitHub -GitHubUser 'test-user' -Confirm:$false
    } catch {
        if ($_.Exception.Message -notlike '*cannot configure this repository*') { throw }
        $rejected = $true
    }
    Assert-True $rejected 'Read-only GitHub access must fail before provisioning.'
    Assert-True (@($calls | Where-Object Tool -eq 'az').Count -eq 0) 'Azure must not be changed after GitHub preflight fails.'
    Assert-True ($env:GH_TOKEN -eq 'original-test-token') 'GitHub token was not restored after failure.'

    $global:MaiDeploymentTestState.Mode = 'success'
    $calls.Clear()
    $null = & $bootstrap -SubscriptionId $subscription -ResourceGroup 'test-mai' -ConfigureGitHub -GitHubUser 'test-user' `
        -FoundryResourceId "/subscriptions/$subscription/resourceGroups/other-ai/providers/Microsoft.CognitiveServices/accounts/existing-foundry" -Confirm:$false
    $first = $calls[2]
    Assert-True ($first.Tool -eq 'gh' -and $first.Arguments[2] -eq 'AZURE_DEPLOY_ENABLED' -and $first.Arguments[-1] -eq 'false') 'Deployment must be disabled before Azure changes.'
    $access = @($calls | Where-Object { $_.Tool -eq 'az' -and ($_.Arguments -like '*model-access.bicep') })
    Assert-True ($access.Count -eq 1 -and $access[0].Arguments -contains 'other-ai') 'Model role assignment must use the model account resource group.'
    $client = @($calls | Where-Object { $_.Tool -eq 'gh' -and $_.Arguments[2] -eq 'AZURE_CLIENT_ID' })
    Assert-True ($client.Count -eq 1 -and $client[0].Arguments[-1] -eq 'test-deployer-client') 'Actions must receive the deployment identity, not the runtime identity.'
    Assert-True ($env:GH_TOKEN -eq 'original-test-token') 'GitHub token was not restored after success.'

    $calls.Clear()
    $env:AZURE_SUBSCRIPTION_ID = $subscription
    $env:AZURE_RESOURCE_GROUP = 'test-mai'
    $env:AZURE_LOCATION = 'northeurope'
    $env:ACR_NAME = 'maidemosacr12345'
    $env:IMAGE_DIGEST = "sha256:$('a' * 64)"
    $env:FOUNDRY_ENDPOINT = 'https://models.example.com'
    $env:MAI_IMAGE_DEPLOYMENT = 'model "quoted"; not shell code'
    & $deploy
    Assert-True ($global:MaiDeploymentTestState.Parameters.parameters.imageDeployment.value -eq $env:MAI_IMAGE_DEPLOYMENT) 'Model parameters must survive JSON escaping unchanged.'
    Assert-True (-not (Test-Path -LiteralPath $global:MaiDeploymentTestState.File)) 'Deployment parameter file was not removed.'

    $calls.Clear()
    $env:IMAGE_DIGEST = 'latest'
    $rejected = $false
    try { & $deploy } catch {
        if ($_.Exception.Message -notlike '*sha256 digest*') { throw }
        $rejected = $true
    }
    Assert-True ($rejected -and $calls.Count -eq 0) 'Invalid image digests must fail before Azure is called.'
    Write-Output 'Deployment behavior checks passed: dry run, permission preflight, scoped grants, token restoration, safe JSON parameters, cleanup and digest validation.'
} finally {
    foreach ($name in $names) { [Environment]::SetEnvironmentVariable($name, $original[$name], 'Process') }
    Remove-Variable -Name MaiDeploymentTestState -Scope Global
}
