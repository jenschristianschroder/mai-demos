[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

foreach ($script in Get-ChildItem -LiteralPath $PSScriptRoot -Filter '*.ps1') {
    $parseErrors = $null
    $tokens = $null
    $null = [Management.Automation.Language.Parser]::ParseFile($script.FullName, [ref]$tokens, [ref]$parseErrors)
    if ($parseErrors.Count -gt 0) { throw ($parseErrors.Message -join "`n") }
}

& az bicep version
if ($LASTEXITCODE -ne 0) {
    & az bicep install
    if ($LASTEXITCODE -ne 0) { throw 'Bicep CLI is missing and could not be installed.' }
}

$files = @()
try {
    foreach ($template in @('main', 'app', 'model-access', 'foundry')) {
        $file = Join-Path ([IO.Path]::GetTempPath()) "mai-demos-$template-$([guid]::NewGuid().ToString('N')).json"
        $files += $file
        & az bicep build --file (Join-Path $root "infra/$template.bicep") --outfile $file
        if ($LASTEXITCODE -ne 0) { throw "Bicep compilation failed: $template." }
    }
    $parameters = Join-Path ([IO.Path]::GetTempPath()) "mai-demos-parameters-$([guid]::NewGuid().ToString('N')).json"
    $files += $parameters
    & az bicep build-params --file (Join-Path $root 'infra/main.bicepparam') --outfile $parameters
    if ($LASTEXITCODE -ne 0) { throw 'Bicep parameter-file compilation failed.' }
    & pwsh -NoProfile -File (Join-Path $PSScriptRoot 'Test-DeploymentBehavior.ps1')
    if ($LASTEXITCODE -ne 0) { throw 'Deployment behavior checks failed.' }
    Write-Output 'All Bicep templates, parameter files, and PowerShell scripts validated. No Azure resources were changed.'
} finally {
    foreach ($file in $files) {
        if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file }
    }
}
