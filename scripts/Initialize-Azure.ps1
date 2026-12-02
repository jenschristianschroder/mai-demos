[CmdletBinding(SupportsShouldProcess, ConfirmImpact = 'High')]
param(
    [Parameter(Mandatory)]
    [guid]$SubscriptionId,
    [Parameter(Mandatory)]
    [ValidatePattern('^[a-zA-Z0-9._()-]+$')]
    [string]$ResourceGroup,
    [ValidatePattern('^[a-z]+$')]
    [string]$Location = 'northeurope',
    [ValidatePattern('^[a-z][a-z0-9-]{1,18}[a-z0-9]$')]
    [string]$AppName = 'mai-demos',
    [ValidatePattern('^[a-zA-Z0-9_.-]+/[a-zA-Z0-9_.-]+$')]
    [string]$GitHubRepository = 'jenschristianschroder/mai-demos',
    [string]$GitHubSubject,
    [string]$FoundryResourceId,
    [string]$SpeechResourceId,
    [switch]$CreateDedicatedFoundry,
    [ValidatePattern('^[a-z][a-z0-9-]{1,61}[a-z0-9]$')]
    [string]$FoundryName = 'hub-demo-mai-foundry',
    [ValidatePattern('^[a-z]+$')]
    [string]$FoundryLocation = 'westeurope',
    [ValidateRange(0, 1500)]
    [int]$ImageCapacity = 1,
    [ValidateRange(0, 1000000)]
    [int]$ThinkingCapacity = 10,
    [switch]$ConfigureGitHub,
    [string]$GitHubUser
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$subscription = $SubscriptionId.ToString()
if ($CreateDedicatedFoundry -and ($FoundryResourceId -or $SpeechResourceId)) {
    throw 'Choose the dedicated Foundry switch or existing resource IDs, not both.'
}
$roleScopes = @()
foreach ($item in @(
    @{ Id = $FoundryResourceId; Role = 'a97b65f3-24c7-4388-baec-2e87135dc908'; Name = 'foundry' },
    @{ Id = $SpeechResourceId; Role = 'f2dc8367-1007-4938-bd23-fe263f013447'; Name = 'speech' }
)) {
    if (-not $item.Id) { continue }
    if ($item.Id -notmatch '^/subscriptions/([0-9a-fA-F-]{36})/resourceGroups/([^/]+)/providers/Microsoft\.CognitiveServices/accounts/([^/]+)$') {
        throw "Invalid $($item.Name) Cognitive Services resource ID."
    }
    $roleScopes += @{
        Subscription = $Matches[1]; Group = $Matches[2]; Account = $Matches[3]
        Role = $item.Role; Name = $item.Name
    }
}

if (-not $PSCmdlet.ShouldProcess(
    "$subscription / $ResourceGroup ($Location)",
    "Create billable ACR, Container Apps environment and Log Analytics; create scoped identities/RBAC and optional model access; dedicated Foundry=$CreateDedicatedFoundry ($FoundryLocation, image capacity=$ImageCapacity, thinking capacity=$ThinkingCapacity); optionally configure GitHub with deployment disabled"
)) { return }

function Invoke-Azure {
    param([Parameter(Mandatory)][string[]]$Arguments)
    $result = & az @Arguments --only-show-errors --output json
    if ($LASTEXITCODE -ne 0) { throw "Azure command failed: $($Arguments[0..1] -join ' ')." }
    if ($result) { return (($result -join "`n") | ConvertFrom-Json) }
}

function Invoke-GitHub {
    param([Parameter(Mandatory)][string[]]$Arguments)
    & gh @Arguments
    if ($LASTEXITCODE -ne 0) { throw "GitHub command failed: $($Arguments[0..1] -join ' ')." }
}

$originalToken = $env:GH_TOKEN
try {
    $null = Get-Command az -ErrorAction Stop
    if ($ConfigureGitHub) {
        $null = Get-Command gh -ErrorAction Stop
        if ($GitHubUser) {
            $token = & gh auth token --hostname github.com --user $GitHubUser
            if ($LASTEXITCODE -ne 0 -or -not $token) { throw 'The selected GitHub account is not signed in.' }
            $env:GH_TOKEN = $token
            $token = $null
        }
        $permission = Invoke-GitHub -Arguments @('repo', 'view', $GitHubRepository, '--json', 'viewerPermission', '--jq', '.viewerPermission')
        if ($permission -notin @('ADMIN', 'MAINTAIN', 'WRITE')) {
            throw 'The selected GitHub account cannot configure this repository. No Azure changes were made.'
        }
        # Stop any previously enabled automatic deployment before changing its settings.
        Invoke-GitHub -Arguments @('variable', 'set', 'AZURE_DEPLOY_ENABLED', '--repo', $GitHubRepository, '--body', 'false')
        if (-not $GitHubSubject) {
            $oidc = (Invoke-GitHub -Arguments @('api', "repos/$GitHubRepository/actions/oidc/customization/sub")) | ConvertFrom-Json
            if ($oidc.use_default -ne $true) {
                throw 'Custom GitHub OIDC claims require an explicit -GitHubSubject. No Azure changes were made.'
            }
            $prefix = $oidc.sub_claim_prefix
            if (-not $prefix) {
                if ($oidc.use_immutable_subject -eq $true) {
                    throw 'GitHub did not return its immutable OIDC subject prefix. Supply -GitHubSubject explicitly.'
                }
                $prefix = "repo:$GitHubRepository"
            }
            $GitHubSubject = "${prefix}:ref:refs/heads/main"
        }
    }
    if (-not $GitHubSubject) {
        throw 'Supply -GitHubSubject, or use -ConfigureGitHub to discover the repository OIDC subject. No Azure changes were made.'
    }

    $foundry = $null
    if ($CreateDedicatedFoundry) {
        $foundry = & (Join-Path $PSScriptRoot 'Initialize-Foundry.ps1') -SubscriptionId $SubscriptionId `
            -ResourceGroup $ResourceGroup -AccountName $FoundryName -Location $FoundryLocation `
            -ResourceGroupLocation $Location -ImageCapacity $ImageCapacity -ThinkingCapacity $ThinkingCapacity -Confirm:$false
        foreach ($grant in @(
            @{ Role = 'a97b65f3-24c7-4388-baec-2e87135dc908'; Name = 'foundry' },
            @{ Role = 'f2dc8367-1007-4938-bd23-fe263f013447'; Name = 'speech' }
        )) {
            $roleScopes += @{ Subscription = $subscription; Group = $ResourceGroup; Account = $FoundryName; Role = $grant.Role; Name = $grant.Name }
        }
    }
    $exists = Invoke-Azure -Arguments @('group', 'exists', '--subscription', $subscription, '--name', $ResourceGroup)
    if (-not $exists) {
        $null = Invoke-Azure -Arguments @('group', 'create', '--subscription', $subscription, '--name', $ResourceGroup, '--location', $Location)
    }
    $arguments = @(
        'deployment', 'group', 'validate', '--subscription', $subscription,
        '--resource-group', $ResourceGroup, '--template-file', (Join-Path $root 'infra/main.bicep'),
        '--parameters', "location=$Location", "appName=$AppName", "githubRepository=$GitHubRepository", "githubSubject=$GitHubSubject"
    )
    $null = Invoke-Azure -Arguments $arguments
    $arguments[2] = 'create'
    $arguments += @('--name', "$AppName-platform", '--mode', 'Incremental')
    $deployment = Invoke-Azure -Arguments $arguments
    $outputs = $deployment.properties.outputs
    foreach ($name in @('acrName', 'deployerClientId', 'tenantId', 'runtimePrincipalId')) {
        if ([string]::IsNullOrWhiteSpace($outputs.$name.value)) {
            throw "Platform deployment did not return the required output: $name."
        }
    }

    foreach ($scope in $roleScopes) {
        $null = Invoke-Azure -Arguments @(
            'deployment', 'group', 'create', '--subscription', $scope.Subscription,
            '--resource-group', $scope.Group, '--name', "$AppName-$($scope.Name)-access", '--mode', 'Incremental',
            '--template-file', (Join-Path $root 'infra/model-access.bicep'),
            '--parameters', "accountName=$($scope.Account)", "principalId=$($outputs.runtimePrincipalId.value)", "roleId=$($scope.Role)"
        )
    }

    if ($ConfigureGitHub) {
        $secrets = @{
            AZURE_CLIENT_ID = $outputs.deployerClientId.value
            AZURE_TENANT_ID = $outputs.tenantId.value
            AZURE_SUBSCRIPTION_ID = $subscription
            AZURE_RESOURCE_GROUP = $ResourceGroup
        }
        foreach ($entry in $secrets.GetEnumerator()) {
            Invoke-GitHub -Arguments @('secret', 'set', $entry.Key, '--repo', $GitHubRepository, '--body', [string]$entry.Value)
        }
        $variables = @{
            AZURE_LOCATION = $Location
            AZURE_CONTAINER_REGISTRY = $outputs.acrName.value
            AZURE_APP_NAME = $AppName
        }
        if ($foundry) {
            $variables.FOUNDRY_ENDPOINT = $foundry.FoundryEndpoint
            $variables.MAI_IMAGE_DEPLOYMENT = $foundry.ImageDeployment
            $variables.MAI_THINKING_DEPLOYMENT = $foundry.ThinkingDeployment
            $variables.SPEECH_ENDPOINT = $foundry.SpeechEndpoint
            # Never keep a stale code endpoint pointing at a previously shared account.
            $variables.MAI_CODE_RESPONSES_URL = ''
            $variables.MAI_CODE_DEPLOYMENT = ''
        }
        $existingVariables = @()
        if ($foundry) {
            $existingVariables = @(Invoke-GitHub -Arguments @('variable', 'list', '--repo', $GitHubRepository, '--json', 'name', '--jq', '.[].name'))
        }
        foreach ($entry in $variables.GetEnumerator()) {
            if ([string]::IsNullOrEmpty($entry.Value)) {
                if ($entry.Key -in $existingVariables) {
                    Invoke-GitHub -Arguments @('variable', 'delete', $entry.Key, '--repo', $GitHubRepository)
                }
            } else {
                Invoke-GitHub -Arguments @('variable', 'set', $entry.Key, '--repo', $GitHubRepository, '--body', [string]$entry.Value)
            }
        }
    }

    [pscustomobject]@{
        SubscriptionId = $subscription
        ResourceGroup = $ResourceGroup
        Location = $Location
        Registry = $outputs.acrName.value
        DeployerClientId = $outputs.deployerClientId.value
        TenantId = $outputs.tenantId.value
        RuntimePrincipalId = $outputs.runtimePrincipalId.value
        DedicatedFoundry = $foundry
        AutomaticDeployment = if ($ConfigureGitHub) { 'Disabled; review configuration before enabling.' } else { 'GitHub settings were not changed.' }
    }
} finally {
    [Environment]::SetEnvironmentVariable('GH_TOKEN', $originalToken, 'Process')
}
