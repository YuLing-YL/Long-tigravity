[CmdletBinding()]
param(
    [string]$Repo = "",
    [switch]$ForceCopy,
    [switch]$SkipReleaseDownload
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$PluginSrcDir = Join-Path $ScriptDir "long-tigravity"
$TargetPluginsRoot = Join-Path $HOME ".gemini\config\plugins"
$TargetDir = Join-Path $TargetPluginsRoot "long-tigravity"
$LegacyTargetDir = Join-Path $TargetPluginsRoot "quota-monitor"

Write-Host "==> Installing Long-tigravity plugin for Windows..."

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
$npmCmd = Get-Command npm -ErrorAction SilentlyContinue
if (-not $nodeCmd -or -not $npmCmd) {
    Write-Error "Node.js 20+ and npm are required. Please install Node.js LTS first."
    exit 1
}

try {
    $nodeVerRaw = (& node -v).Trim() -replace '^v', ''
    $nodeMajor = [int]($nodeVerRaw.Split('.')[0])
    if ($nodeMajor -lt 20) {
        Write-Warning "Detected Node.js v$nodeVerRaw. Node.js 20+ is strongly recommended."
    }
} catch {
    # Ignore version parse failures
}

Push-Location $ScriptDir
try {
    Write-Host "==> Installing Node dependencies..."
    & npm install
    if ($LASTEXITCODE -ne 0) { throw "npm install failed with exit code $LASTEXITCODE" }

    $hasDotnet8 = $false
    $dotnetCmd = Get-Command dotnet -ErrorAction SilentlyContinue
    if ($dotnetCmd) {
        try {
            $sdks = (& dotnet --list-sdks 2>$null) -join "`n"
            if ($sdks -match '(?m)^(8|9|10)\.') {
                $hasDotnet8 = $true
            }
        } catch {
            $hasDotnet8 = $false
        }
    }

    if ($hasDotnet8) {
        Write-Host "==> Detected .NET 8+ SDK. Building bundle + native Windows HUD (quota-hud.exe)..."
        if ($env:LONG_TIGRAVITY_SKIP_HUD_BUILD) {
            Remove-Item Env:\LONG_TIGRAVITY_SKIP_HUD_BUILD -ErrorAction SilentlyContinue
        }
        & npm run build
        if ($LASTEXITCODE -ne 0) { throw "npm run build failed with exit code $LASTEXITCODE" }
    } else {
        Write-Host "==> .NET 8+ SDK not found. Building cross-platform JS/HTML bundle first..."
        $env:LONG_TIGRAVITY_SKIP_HUD_BUILD = "1"
        try {
            & npm run build
            if ($LASTEXITCODE -ne 0) { throw "npm run build failed with exit code $LASTEXITCODE" }
        } finally {
            Remove-Item Env:\LONG_TIGRAVITY_SKIP_HUD_BUILD -ErrorAction SilentlyContinue
        }

        $hudExePath = Join-Path $PluginSrcDir "dist\quota-hud.exe"
        if (-not $SkipReleaseDownload -and -not (Test-Path $hudExePath)) {
            $resolvedRepo = $Repo
            if ([string]::IsNullOrWhiteSpace($resolvedRepo) -and -not [string]::IsNullOrWhiteSpace($env:LONG_TIGRAVITY_REPO)) {
                $resolvedRepo = $env:LONG_TIGRAVITY_REPO.Trim()
            }
            if ([string]::IsNullOrWhiteSpace($resolvedRepo) -and (Get-Command git -ErrorAction SilentlyContinue)) {
                try {
                    $remoteUrl = (& git remote get-url origin 2>$null)
                    if ($remoteUrl -match 'github\.com[:/]([^/]+/[^/.]+?)(?:\.git)?$') {
                        $resolvedRepo = $Matches[1]
                    }
                } catch {
                    # Ignore git remote detection errors
                }
            }

            if (-not [string]::IsNullOrWhiteSpace($resolvedRepo)) {
                $arch = [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString()
                $assetName = if ($arch -ieq "Arm64") { "quota-hud-win-arm64.exe" } else { "quota-hud-win-x64.exe" }
                $downloadUrl = "https://github.com/$resolvedRepo/releases/latest/download/$assetName"
                Write-Host "==> Downloading prebuilt floating HUD ($assetName) from $resolvedRepo..."
                try {
                    Invoke-WebRequest -Uri $downloadUrl -OutFile $hudExePath -UseBasicParsing -ErrorAction Stop
                    Write-Host "==> Downloaded $hudExePath"
                } catch {
                    Write-Warning "Could not download prebuilt HUD from $downloadUrl ($($_.Exception.Message))."
                }
            } else {
                Write-Warning "GitHub repository slug unknown; skipping prebuilt quota-hud.exe download (pass -Repo owner/name to enable)."
            }
        }

        if (-not (Test-Path $hudExePath)) {
            Write-Host ""
            Write-Warning "Floating HUD binary (quota-hud.exe) is not present yet."
            Write-Host "    Sidebar quota panel & /check-quota work right now!"
            Write-Host "    To enable the transparent desktop pet HUD on Windows without a Release binary, install .NET 8 SDK:"
            Write-Host "      winget install Microsoft.DotNet.SDK.8"
            Write-Host "    Then re-run: npm run build"
            Write-Host ""
        }
    }
} finally {
    Pop-Location
}

New-Item -ItemType Directory -Force -Path $TargetPluginsRoot | Out-Null

function Remove-ExistingMount([string]$PathToRemove) {
    if (-not (Test-Path $PathToRemove)) { return }
    $item = Get-Item -LiteralPath $PathToRemove -Force
    if (($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
        [System.IO.Directory]::Delete($PathToRemove)
    } else {
        Remove-Item -LiteralPath $PathToRemove -Recurse -Force
    }
}

Remove-ExistingMount $LegacyTargetDir
Remove-ExistingMount $TargetDir

$mountedBy = ""
if (-not $ForceCopy) {
    try {
        New-Item -ItemType Junction -Path $TargetDir -Target $PluginSrcDir | Out-Null
        $mountedBy = "Junction"
    } catch {
        Write-Warning "NTFS Junction creation failed ($($_.Exception.Message)). Falling back to directory copy..."
    }
}

if ([string]::IsNullOrEmpty($mountedBy)) {
    Copy-Item -Path $PluginSrcDir -Destination $TargetDir -Recurse -Force
    $mountedBy = "Copy"
}

Write-Host "==> Mounted plugin ($mountedBy): $TargetDir -> $PluginSrcDir"

$agyCmd = Get-Command agy -ErrorAction SilentlyContinue
if ($agyCmd) {
    Write-Host "==> Validating plugin strictly with agy..."
    & agy plugin validate --strict $TargetDir
    if ($LASTEXITCODE -ne 0) {
        Write-Warning "agy plugin validate reported an issue (exit code $LASTEXITCODE)."
    }
}

Write-Host ""
Write-Host "Done! Please restart Antigravity (IDE/CLI) to load Long-tigravity."
Write-Host "Then use /quota-hud (floating pet) or /check-quota (quota panel)."
