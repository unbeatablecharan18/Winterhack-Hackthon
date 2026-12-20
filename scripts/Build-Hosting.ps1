# Build and package the static frontend, without contacting AWS or publishing.
[CmdletBinding()]
param([string]$OutputPath = (Join-Path $HOME 'Downloads/Secret-Santa-Hosting-Step5.zip'))
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$frontend = Join-Path $root 'frontend'
if (-not (Test-Path -LiteralPath (Join-Path $frontend '.env'))) {
    throw 'Run Configure-Frontend.ps1 first.'
}
$OutputPath = [IO.Path]::GetFullPath($OutputPath)
if ($OutputPath -eq (Join-Path $frontend 'dist') -or $OutputPath.StartsWith((Join-Path $frontend 'dist') + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Choose a ZIP destination outside frontend/dist.'
}
Push-Location $frontend
try {
    npm.cmd ci
    if ($LASTEXITCODE -ne 0) { throw 'Frontend dependency install failed.' }
    npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw 'Frontend build failed.' }
    if (-not (Test-Path -LiteralPath 'dist/index.html')) { throw 'Build output missing index.html.' }
    $entries = @(Get-ChildItem -LiteralPath 'dist' -Force | ForEach-Object { $_.Name })
    tar.exe -a -cf $OutputPath -C dist @entries
    if ($LASTEXITCODE -ne 0) { throw 'ZIP packaging failed.' }
    $listing = @(tar.exe -tf $OutputPath)
    if ($LASTEXITCODE -ne 0 -or $listing -notcontains 'index.html' -or -not ($listing -match '^assets/.+\.js$')) {
        throw 'ZIP lacks required root index.html or assets JavaScript.'
    }
    if ($listing -match '\\') { throw 'ZIP contains Windows backslash paths.' }
    Write-Host "Verified hosting ZIP: $OutputPath"
} finally { Pop-Location }
