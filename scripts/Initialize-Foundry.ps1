[CmdletBinding(SupportsShouldProcess, ConfirmImpact = 'High')]
param(
    [Parameter(Mandatory)]
    [guid]$SubscriptionId,
    [ValidatePattern('^[a-zA-Z0-9._()-]+$')]
    [string]$ResourceGroup = 'rg-hub-demo-mai-demos',
    [ValidatePattern('^[a-z][a-z0-9-]{1,61}[a-z0-9]$')]
    [string]$AccountName = 'hub-demo-mai-foundry',
    [ValidatePattern('^[a-z]+$')]
    [string]$Location = 'westeurope',
    [ValidatePattern('^[a-z]+$')]
    [string]$ResourceGroupLocation = 'northeurope',
    [ValidateRange(0, 1500)]
    [int]$ImageCapacity = 1,
    [ValidateRange(0, 1000000)]
    [int]$ThinkingCapacity = 10
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$subscription = $SubscriptionId.ToString()
if (-not $PSCmdlet.ShouldProcess(
    "$subscription / $ResourceGroup / $AccountName ($Location)",
    "Create/update dedicated keyless Foundry S0; allocate MAI-Image-2.7=$ImageCapacity and MAI-Thinking-1=$ThinkingCapacity GlobalStandard capacity units. Existing accounts outside this group are not modified"
)) { return }

function Invoke-FoundryAzure {
    param([Parameter(Mandatory)][string[]]$Arguments)
    $result = & az @Arguments --subscription $subscription --only-show-errors --output json
    if ($LASTEXITCODE -ne 0) { throw "Azure command failed: $($Arguments[0..1] -join ' ')." }
    if ($result) { return (($result -join "`n") | ConvertFrom-Json) }
}

$accounts = @(Invoke-FoundryAzure -Arguments @('cognitiveservices', 'account', 'list'))
$existing = @($accounts | Where-Object name -eq $AccountName)
$deployments = @()
if ($existing.Count -gt 0) {
    $account = $existing[0]
    if ($account.resourceGroup -ne $ResourceGroup -or $account.location -ne $Location -or
        $account.kind -ne 'AIServices' -or $account.tags.application -ne 'mai-demos') {
        throw 'The account name belongs to an account not managed by this demo in the requested group/region. No changes were made.'
    }
    $deployments = @(Invoke-FoundryAzure -Arguments @('cognitiveservices', 'account', 'deployment', 'list', '--resource-group', $ResourceGroup, '--name', $AccountName))
}

$models = @(Invoke-FoundryAzure -Arguments @('cognitiveservices', 'model', 'list', '--location', $Location))
$usages = @(Invoke-FoundryAzure -Arguments @('cognitiveservices', 'usage', 'list', '--location', $Location))
foreach ($requested in @(
    @{ Model = 'MAI-Image-2.7'; Version = '2026-11-02'; Capacity = $ImageCapacity },
    @{ Model = 'MAI-Thinking-1'; Version = '2026-06-01'; Capacity = $ThinkingCapacity }
)) {
    if ($requested.Capacity -eq 0) {
        Write-Warning "$($requested.Model) creation is explicitly disabled. Existing deployments are not deleted by incremental deployment."
        continue
    }
    $supported = @($models | Where-Object {
        $_.model.name -eq $requested.Model -and $_.model.version -eq $requested.Version -and
        $_.model.format -eq 'Microsoft' -and 'GlobalStandard' -in $_.model.skus.name
    })
    if ($supported.Count -eq 0) { throw "$($requested.Model) $($requested.Version) GlobalStandard is not advertised in $Location. No changes were made." }
    $usageName = "AIServices.GlobalStandard.$($requested.Model)"
    $quota = @($usages | Where-Object { $_.name.value -eq $usageName })
    if ($quota.Count -ne 1) { throw "Could not establish quota for $usageName in $Location. No changes were made." }
    $ownCapacity = 0
    foreach ($deployment in $deployments | Where-Object { $_.name -eq $requested.Model }) {
        if ($deployment.properties.model.name -ne $requested.Model -or $deployment.sku.name -ne 'GlobalStandard') {
            throw "Deployment name $($requested.Model) is occupied by a different model/SKU. No changes were made."
        }
        $ownCapacity += [int]$deployment.sku.capacity
    }
    $available = $quota[0].limit - $quota[0].currentValue + $ownCapacity
    if ($available -lt $requested.Capacity) {
        throw "Insufficient $($requested.Model) quota in ${Location}: requested $($requested.Capacity), available $available. Existing deployments will not be reduced. Request more quota, or explicitly set its capacity to 0 to provision the other capabilities."
    }
}

$exists = Invoke-FoundryAzure -Arguments @('group', 'exists', '--name', $ResourceGroup)
if (-not $exists) {
    $null = Invoke-FoundryAzure -Arguments @('group', 'create', '--name', $ResourceGroup, '--location', $ResourceGroupLocation)
}
$arguments = @(
    'deployment', 'group', 'validate', '--resource-group', $ResourceGroup,
    '--template-file', (Join-Path $root 'infra\foundry.bicep'),
    '--parameters', "accountName=$AccountName", "location=$Location",
    "imageCapacity=$ImageCapacity", "thinkingCapacity=$ThinkingCapacity"
)
$null = Invoke-FoundryAzure -Arguments $arguments
$arguments[2] = 'create'
$arguments += @('--name', 'mai-demos-foundry', '--mode', 'Incremental')
$result = Invoke-FoundryAzure -Arguments $arguments
$outputs = $result.properties.outputs
foreach ($name in @('resourceId', 'foundryEndpoint', 'speechEndpoint', 'imageDeployment', 'thinkingDeployment')) {
    if ($null -eq $outputs.$name -or $null -eq $outputs.$name.value) {
        throw "Foundry deployment did not return the required output: $name."
    }
}
[pscustomobject]@{
    ResourceId = $outputs.resourceId.value
    FoundryEndpoint = $outputs.foundryEndpoint.value
    SpeechEndpoint = $outputs.speechEndpoint.value
    ImageDeployment = $outputs.imageDeployment.value
    ThinkingDeployment = $outputs.thinkingDeployment.value
}
