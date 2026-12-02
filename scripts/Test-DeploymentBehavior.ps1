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
    if ($args[0] -eq 'cognitiveservices') {
        if ($args[1] -eq 'account' -and $args[2] -eq 'list') {
            if ($global:MaiDeploymentTestState.Mode -eq 'foreign-foundry') {
                return '[{"name":"hub-demo-mai-foundry","resourceGroup":"rg-mai","location":"westeurope","kind":"AIServices","tags":{"application":"mai-demos"}}]'
            }
            if ($global:MaiDeploymentTestState.Mode -eq 'existing-foundry') {
                return '[{"name":"hub-demo-mai-foundry","resourceGroup":"test-mai","location":"westeurope","kind":"AIServices","tags":{"application":"mai-demos"}}]'
            }
            return '[]'
        }
        if ($args[1] -eq 'account' -and $args[2] -eq 'deployment') {
            return '[{"name":"MAI-Image-2.7","sku":{"name":"GlobalStandard","capacity":1},"properties":{"model":{"name":"MAI-Image-2.7"}}}]'
        }
        if ($args[1] -eq 'model') {
            return '[{"model":{"name":"MAI-Image-2.7","version":"2026-11-02","format":"Microsoft","skus":[{"name":"GlobalStandard"}]}},{"model":{"name":"MAI-Thinking-1","version":"2026-06-01","format":"Microsoft","skus":[{"name":"GlobalStandard"}]}}]'
        }
        if ($args[1] -eq 'usage') {
            return '[{"name":{"value":"AIServices.GlobalStandard.MAI-Image-2.7"},"currentValue":12,"limit":12},{"name":{"value":"AIServices.GlobalStandard.MAI-Thinking-1"},"currentValue":250,"limit":500}]'
        }
    }
    if ($args[0] -eq 'group' -and $args[1] -eq 'exists') { return 'true' }
    if ($args[2] -eq 'validate') { return '{}' }
    if ($args[2] -eq 'create') {
        $template = $args[[Array]::IndexOf($args, '--template-file') + 1]
        if ($template -like '*model-access.bicep') { return '{}' }
        if ($template -like '*foundry.bicep') {
            return '{"properties":{"outputs":{"resourceId":{"value":"/subscriptions/00000000-0000-0000-0000-000000000001/resourceGroups/test-mai/providers/Microsoft.CognitiveServices/accounts/hub-demo-mai-foundry"},"foundryEndpoint":{"value":"https://hub-demo-mai-foundry.services.ai.azure.com"},"speechEndpoint":{"value":"https://hub-demo-mai-foundry.cognitiveservices.azure.com"},"imageDeployment":{"value":""},"thinkingDeployment":{"value":"MAI-Thinking-1"}}}}'
        }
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
    if ($args[0] -eq 'api') {
        if ($global:MaiDeploymentTestState.Mode -eq 'legacy-oidc') { return '{"use_default":true}' }
        if ($global:MaiDeploymentTestState.Mode -eq 'custom-oidc') { return '{"use_default":false}' }
        return '{"use_default":true,"use_immutable_subject":true,"sub_claim_prefix":"repo:test-owner@123/test-repo@456"}'
    }
    if ($args[0] -eq 'variable' -and $args[1] -eq 'list') {
        return @('MAI_IMAGE_DEPLOYMENT', 'MAI_CODE_RESPONSES_URL', 'MAI_CODE_DEPLOYMENT')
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
$foundryBootstrap = Join-Path $PSScriptRoot 'Initialize-Foundry.ps1'
$deploy = Join-Path $PSScriptRoot 'Deploy-App.ps1'
$subscription = '00000000-0000-0000-0000-000000000001'

try {
    foreach ($name in $names) { [Environment]::SetEnvironmentVariable($name, $null, 'Process') }
    $env:GH_TOKEN = 'original-test-token'
    & $bootstrap -SubscriptionId $subscription -ResourceGroup 'test-mai' -ConfigureGitHub -WhatIf
    & $foundryBootstrap -SubscriptionId $subscription -WhatIf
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
    $platform = @($calls | Where-Object { $_.Tool -eq 'az' -and $_.Arguments[2] -eq 'create' -and ($_.Arguments -like '*main.bicep') })
    Assert-True ($platform.Count -eq 1 -and $platform[0].Arguments -contains 'githubSubject=repo:test-owner@123/test-repo@456:ref:refs/heads/main') 'Azure federation must match GitHub immutable subject IDs.'

    $calls.Clear()
    $global:MaiDeploymentTestState.Mode = 'legacy-oidc'
    $null = & $bootstrap -SubscriptionId $subscription -ResourceGroup 'test-mai' -ConfigureGitHub -Confirm:$false
    $platform = @($calls | Where-Object { $_.Tool -eq 'az' -and $_.Arguments[2] -eq 'create' -and ($_.Arguments -like '*main.bicep') })
    Assert-True ($platform[0].Arguments -contains 'githubSubject=repo:jenschristianschroder/mai-demos:ref:refs/heads/main') 'Legacy GitHub repositories must retain the name-only subject format.'

    $calls.Clear()
    $global:MaiDeploymentTestState.Mode = 'custom-oidc'
    $rejected = $false
    try { & $bootstrap -SubscriptionId $subscription -ResourceGroup 'test-mai' -ConfigureGitHub -Confirm:$false } catch {
        if ($_.Exception.Message -notlike '*explicit -GitHubSubject*') { throw }
        $rejected = $true
    }
    Assert-True ($rejected -and @($calls | Where-Object Tool -eq 'az').Count -eq 0) 'Unknown custom claims must fail before Azure changes.'
    $global:MaiDeploymentTestState.Mode = 'success'

    $calls.Clear()
    $rejected = $false
    try { & $foundryBootstrap -SubscriptionId $subscription -ResourceGroup 'test-mai' -Confirm:$false } catch {
        if ($_.Exception.Message -notlike '*Insufficient MAI-Image-2.7 quota*') { throw }
        $rejected = $true
    }
    Assert-True $rejected 'Fully allocated image quota must block provisioning without silently downgrading the model.'
    Assert-True (@($calls | Where-Object { $_.Arguments[0] -ne 'cognitiveservices' }).Count -eq 0) 'Quota failure must happen before any resource group or deployment mutations.'

    $calls.Clear()
    $global:MaiDeploymentTestState.Mode = 'foreign-foundry'
    $rejected = $false
    try { & $foundryBootstrap -SubscriptionId $subscription -ResourceGroup 'test-mai' -ImageCapacity 0 -Confirm:$false } catch {
        if ($_.Exception.Message -notlike '*not managed by this demo*') { throw }
        $rejected = $true
    }
    Assert-True ($rejected -and $calls.Count -eq 1) 'An account in another resource group must never be adopted or modified.'
    $global:MaiDeploymentTestState.Mode = 'success'

    $calls.Clear()
    $null = & $bootstrap -SubscriptionId $subscription -ResourceGroup 'test-mai' -CreateDedicatedFoundry -ImageCapacity 0 `
        -ConfigureGitHub -GitHubUser 'test-user' -Confirm:$false
    $access = @($calls | Where-Object { $_.Tool -eq 'az' -and ($_.Arguments -like '*model-access.bicep') })
    Assert-True ($access.Count -eq 2) 'The dedicated runtime needs both inference and Speech roles.'
    foreach ($grant in $access) {
        Assert-True ($grant.Arguments -contains 'test-mai' -and $grant.Arguments -contains 'accountName=hub-demo-mai-foundry') 'Dedicated grants must target only the new account/group.'
    }
    $endpoint = @($calls | Where-Object { $_.Tool -eq 'gh' -and $_.Arguments[2] -eq 'FOUNDRY_ENDPOINT' })
    Assert-True ($endpoint.Count -eq 1 -and $endpoint[0].Arguments[-1] -eq 'https://hub-demo-mai-foundry.services.ai.azure.com') 'GitHub must use the dedicated endpoint.'
    $removed = @($calls | Where-Object { $_.Tool -eq 'gh' -and $_.Arguments[1] -eq 'delete' } | ForEach-Object { $_.Arguments[2] })
    Assert-True ($removed.Count -eq 3 -and 'MAI_IMAGE_DEPLOYMENT' -in $removed -and 'MAI_CODE_RESPONSES_URL' -in $removed) 'Unavailable models must not retain stale shared configuration or prompt for empty values.'

    $calls.Clear()
    $global:MaiDeploymentTestState.Mode = 'existing-foundry'
    $null = & $foundryBootstrap -SubscriptionId $subscription -ResourceGroup 'test-mai' -Confirm:$false
    Assert-True (@($calls | Where-Object { $_.Arguments[0] -eq 'deployment' -and $_.Arguments[2] -eq 'create' }).Count -eq 1) 'Repeat deployment must count its own existing allocation as reusable quota.'
    $global:MaiDeploymentTestState.Mode = 'success'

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
    Write-Output 'Deployment behavior checks passed: dry run, permission preflight, quota rejection/reuse, dedicated account grants/configuration, token restoration, safe JSON parameters, cleanup and digest validation.'
} finally {
    foreach ($name in $names) { [Environment]::SetEnvironmentVariable($name, $original[$name], 'Process') }
    Remove-Variable -Name MaiDeploymentTestState -Scope Global
}
