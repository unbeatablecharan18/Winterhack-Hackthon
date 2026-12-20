# Publishes a prebuilt ZIP to an EXISTING Amplify Hosting app/branch.
# Requires explicit confirmation; never creates a new app, auth pool or database.
[CmdletBinding(SupportsShouldProcess=$true, ConfirmImpact='High')]
param(
    [Parameter(Mandatory=$true)][string]$AppId,
    [Parameter(Mandatory=$true)][string]$ZipPath,
    [string]$Branch='main',
    [string]$Region='ap-southeast-2',
    [string]$Profile='default'
)
$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath $ZipPath -PathType Leaf)) { throw 'ZIP not found.' }
$ZipPath = (Resolve-Path -LiteralPath $ZipPath).Path
$files = @(tar.exe -tf $ZipPath)
if ($LASTEXITCODE -ne 0 -or $files -notcontains 'index.html' -or -not ($files -match '^assets/.+\.js$') -or ($files -match '\\')) {
    throw 'Invalid hosting ZIP. Run Build-Hosting.ps1 first.'
}
if (-not $PSCmdlet.ShouldProcess("$AppId/$Branch in $Region", "Publish website from $ZipPath (AWS usage may consume credits)")) { return }
$deploymentJson = aws amplify create-deployment --app-id $AppId --branch-name $Branch --region $Region --profile $Profile --output json
if ($LASTEXITCODE -ne 0) { throw 'Could not create hosting deployment.' }
$deployment = $deploymentJson | ConvertFrom-Json
if (-not $deployment.zipUploadUrl -or -not $deployment.jobId) { throw 'AWS did not return the expected upload URL and job ID.' }
# Never print or persist the presigned upload URL.
curl.exe --fail --silent --show-error --upload-file $ZipPath "$($deployment.zipUploadUrl)"
if ($LASTEXITCODE -ne 0) { throw 'Hosting upload failed. Deployment was not started.' }
aws amplify start-deployment --app-id $AppId --branch-name $Branch --job-id $deployment.jobId --region $Region --profile $Profile --query 'jobSummary.{JobId:jobId,Status:status}'
if ($LASTEXITCODE -ne 0) { throw 'Could not start hosting deployment.' }
Write-Host "Check status with: aws amplify get-job --app-id $AppId --branch-name $Branch --job-id $($deployment.jobId) --region $Region --profile $Profile --query job.summary.status"
