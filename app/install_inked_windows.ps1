# =============================================================================
# Inked v1.0.0 — Desktop Novel Writing & Manuscript Studio
# Per-User Windows Installer: Initializes InkedData Folders, .ink Association,
# Desktop + Start Menu Shortcuts & Uninstaller Entry
# =============================================================================

param(
    [string]$InstallDir = "",
    [switch]$PortableInPlace
)

$ErrorActionPreference = "Stop"
$SourceDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$SourceExe = Join-Path $SourceDir "Inked.exe"

if (-not (Test-Path $SourceExe)) {
    Write-Host "Error: Inked.exe not found at $SourceExe" -ForegroundColor Red
    exit 1
}

if ([string]::IsNullOrWhiteSpace($InstallDir)) {
    $TargetDir = if ($PortableInPlace) { $SourceDir } else { Join-Path $env:LOCALAPPDATA "Inked" }
} else {
    $TargetDir = $InstallDir
}

New-Item -ItemType Directory -Path $TargetDir -Force | Out-Null

$TargetExe = Join-Path $TargetDir "Inked.exe"
if ((Resolve-Path $SourceDir).Path -ne (Resolve-Path $TargetDir).Path) {
    Write-Host "Installing Inked.exe to $TargetDir..." -ForegroundColor Cyan
    Copy-Item -Force $SourceExe $TargetExe
    if (Test-Path (Join-Path $SourceDir "README.md")) {
        Copy-Item -Force (Join-Path $SourceDir "README.md") (Join-Path $TargetDir "README.md")
    }
}

$CandidateIcons = @(
    (Join-Path $SourceDir "src-tauri\icons\icon.ico"),
    (Join-Path $SourceDir "icon.ico")
)
$IconSource = $CandidateIcons | Where-Object { Test-Path $_ } | Select-Object -First 1
$TargetIcon = Join-Path $TargetDir "icon.ico"
if ($IconSource -and ((Resolve-Path $IconSource).Path -ne $TargetIcon)) {
    Copy-Item -Force $IconSource $TargetIcon
}

Write-Host "1. Creating InkedData subfolders inside $TargetDir..." -ForegroundColor Cyan
$DataDir = Join-Path $TargetDir "InkedData"
foreach ($sub in @("saves", "history", "logs", "exports")) {
    New-Item -ItemType Directory -Path (Join-Path $DataDir $sub) -Force | Out-Null
}

$IconSpec = if (Test-Path $TargetIcon) { "`"$TargetIcon`",0" } else { "`"$TargetExe`",0" }

Write-Host "2. Registering .ink file extension in Windows Registry (Current User)..." -ForegroundColor Cyan
$ClassesRoot = "HKCU:\Software\Classes"

New-Item -Path "$ClassesRoot\.ink" -Force | Out-Null
Set-ItemProperty -Path "$ClassesRoot\.ink" -Name "(Default)" -Value "Inked.Manuscript.1"
Set-ItemProperty -Path "$ClassesRoot\.ink" -Name "Content Type" -Value "application/json"

New-Item -Path "$ClassesRoot\Inked.Manuscript.1" -Force | Out-Null
Set-ItemProperty -Path "$ClassesRoot\Inked.Manuscript.1" -Name "(Default)" -Value "Inked Novel Manuscript (.ink)"

New-Item -Path "$ClassesRoot\Inked.Manuscript.1\DefaultIcon" -Force | Out-Null
Set-ItemProperty -Path "$ClassesRoot\Inked.Manuscript.1\DefaultIcon" -Name "(Default)" -Value $IconSpec

New-Item -Path "$ClassesRoot\Inked.Manuscript.1\shell\open\command" -Force | Out-Null
Set-ItemProperty -Path "$ClassesRoot\Inked.Manuscript.1\shell\open\command" -Name "(Default)" -Value "`"$TargetExe`" `"%1`""

Write-Host "3. Creating Desktop and Start Menu Shortcuts..." -ForegroundColor Cyan
$WshShell = New-Object -ComObject WScript.Shell
$StartMenuDir = [Environment]::GetFolderPath("StartMenu")
$ShortcutPath = Join-Path $StartMenuDir "Programs\Inked Novel Studio.lnk"
$Shortcut = $WshShell.CreateShortcut($ShortcutPath)
$Shortcut.TargetPath = $TargetExe
$Shortcut.WorkingDirectory = $TargetDir
$Shortcut.Description = "Inked v1.0.0 — Desktop Novel Writing & Manuscript Studio"
$Shortcut.IconLocation = if (Test-Path $TargetIcon) { $TargetIcon } else { "$TargetExe,0" }
$Shortcut.Save()

$DesktopDir = [Environment]::GetFolderPath("Desktop")
$DesktopLnk = Join-Path $DesktopDir "Inked.lnk"
$DeskShortcut = $WshShell.CreateShortcut($DesktopLnk)
$DeskShortcut.TargetPath = $TargetExe
$DeskShortcut.WorkingDirectory = $TargetDir
$DeskShortcut.Description = "Inked v1.0.0 — Desktop Novel Writing & Manuscript Studio"
$DeskShortcut.IconLocation = if (Test-Path $TargetIcon) { $TargetIcon } else { "$TargetExe,0" }
$DeskShortcut.Save()

Write-Host "Done! Installed to $TargetDir with InkedData\{saves,history,logs,exports}." -ForegroundColor Green
