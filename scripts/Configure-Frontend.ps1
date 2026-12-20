# Configure the frontend from your own CDK output or explicitly select the existing demo.
[CmdletBinding()]
param([switch]$UseExistingDemo)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if ($UseExistingDemo) {
    $config = Get-Content -LiteralPath (Join-Path $root 'config/deployed-public.json') -Raw | ConvertFrom-Json
} else {
    $config = (Get-Content -LiteralPath (Join-Path $root 'infra/cdk-outputs.json') -Raw | ConvertFrom-Json).SecretSantaSortedStack
}
if (-not $config.UserPoolId -or -not $config.UserPoolClientId -or -not $config.ApiUrl) {
    throw 'Missing Cognito or API configuration. Do not use placeholders.'
}
@(
    "VITE_USER_POOL_ID=$($config.UserPoolId)"
    "VITE_USER_POOL_CLIENT_ID=$($config.UserPoolClientId)"
    "VITE_API_URL=$($config.ApiUrl)"
) | Set-Content -LiteralPath (Join-Path $root 'frontend/.env') -Encoding ascii
Write-Host 'Frontend configuration written to frontend/.env (ignored by Git).'
