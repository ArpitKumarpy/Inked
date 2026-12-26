#![windows_subsystem = "windows"]

use std::env;
use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;

const CREATE_NO_WINDOW: u32 = 0x08000000;

static INKED_EXE_BYTES: &[u8] = include_bytes!("../Inked.exe");
static INKED_ICO_BYTES: &[u8] = include_bytes!("../src-tauri/icons/icon.ico");
static INKED_README_BYTES: &[u8] = include_bytes!("../../README.md");

struct InstallOptions {
    install_dir: PathBuf,
    create_shortcuts: bool,
    associate_ink: bool,
    register_uninstall: bool,
    launch_after: bool,
    silent: bool,
}

fn default_install_dir() -> PathBuf {
    if let Ok(local_app_data) = env::var("LOCALAPPDATA") {
        return PathBuf::from(local_app_data).join("Inked");
    }
    PathBuf::from(r"C:\Users\Public\Inked")
}

fn run_hidden_powershell(script: &str, envs: &[(&str, &str)]) -> Result<String, String> {
    let temp_ps1 = env::temp_dir().join(format!("inked_setup_helper_{}.ps1", std::process::id()));
    fs::write(&temp_ps1, script.as_bytes())
        .map_err(|e| format!("Failed creating temp PowerShell script: {}", e))?;

    let mut cmd = Command::new("powershell");
    cmd.args([
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-STA",
        "-File",
        &temp_ps1.to_string_lossy(),
    ])
    .creation_flags(CREATE_NO_WINDOW);
    for (k, v) in envs {
        cmd.env(k, v);
    }

    let output = cmd.output();
    let _ = fs::remove_file(&temp_ps1);

    let out = output.map_err(|e| format!("Failed to invoke Windows PowerShell helper: {}", e))?;
    Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
}

fn show_gui_wizard(default_dir: &Path) -> Option<InstallOptions> {
    const WIZARD_PS: &str = r#"
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

[System.Windows.Forms.Application]::EnableVisualStyles()

$form = New-Object System.Windows.Forms.Form
$form.Text = 'Inked v1.5.0 — Install Desktop Novel Studio'
$form.Size = New-Object System.Drawing.Size(560, 400)
$form.StartPosition = 'CenterScreen'
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
$form.BackColor = [System.Drawing.Color]::FromArgb(24, 24, 27)
$form.ForeColor = [System.Drawing.Color]::FromArgb(244, 244, 245)

$titleLbl = New-Object System.Windows.Forms.Label
$titleLbl.Text = 'Inked v1.5.0 — Novel Writing & Manuscript Studio'
$titleLbl.Font = New-Object System.Drawing.Font('Segoe UI', 13, [System.Drawing.FontStyle]::Bold)
$titleLbl.Location = New-Object System.Drawing.Point(22, 18)
$titleLbl.Size = New-Object System.Drawing.Size(500, 28)
$form.Controls.Add($titleLbl)

$subLbl = New-Object System.Windows.Forms.Label
$subLbl.Text = 'Installs Inked on your Windows desktop with a default InkedData folder inside the installed directory for local saves, version history, activity logs, and exports.'
$subLbl.Font = New-Object System.Drawing.Font('Segoe UI', 9)
$subLbl.ForeColor = [System.Drawing.Color]::FromArgb(161, 161, 170)
$subLbl.Location = New-Object System.Drawing.Point(22, 50)
$subLbl.Size = New-Object System.Drawing.Size(505, 38)
$form.Controls.Add($subLbl)

$dirLbl = New-Object System.Windows.Forms.Label
$dirLbl.Text = 'Installation Folder (writable per-user location recommended):'
$dirLbl.Font = New-Object System.Drawing.Font('Segoe UI', 9, [System.Drawing.FontStyle]::Bold)
$dirLbl.Location = New-Object System.Drawing.Point(22, 98)
$dirLbl.Size = New-Object System.Drawing.Size(480, 20)
$form.Controls.Add($dirLbl)

$dirBox = New-Object System.Windows.Forms.TextBox
$dirBox.Text = $env:INKED_DEFAULT_DIR
$dirBox.Font = New-Object System.Drawing.Font('Consolas', 9.5)
$dirBox.BackColor = [System.Drawing.Color]::FromArgb(39, 39, 42)
$dirBox.ForeColor = [System.Drawing.Color]::White
$dirBox.BorderStyle = 'FixedSingle'
$dirBox.Location = New-Object System.Drawing.Point(22, 122)
$dirBox.Size = New-Object System.Drawing.Size(415, 26)
$form.Controls.Add($dirBox)

$browseBtn = New-Object System.Windows.Forms.Button
$browseBtn.Text = 'Browse...'
$browseBtn.BackColor = [System.Drawing.Color]::FromArgb(63, 63, 70)
$browseBtn.ForeColor = [System.Drawing.Color]::White
$browseBtn.FlatStyle = 'Flat'
$browseBtn.Location = New-Object System.Drawing.Point(445, 121)
$browseBtn.Size = New-Object System.Drawing.Size(85, 27)
$browseBtn.Add_Click({
    $fbd = New-Object System.Windows.Forms.FolderBrowserDialog
    $fbd.Description = 'Choose folder where Inked will be installed'
    $fbd.SelectedPath = $dirBox.Text
    $fbd.ShowNewFolderButton = $true
    if ($fbd.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
        $chosen = $fbd.SelectedPath
        if (-not $chosen.ToLower().EndsWith('\inked')) {
            $chosen = Join-Path $chosen 'Inked'
        }
        $dirBox.Text = $chosen
    }
})
$form.Controls.Add($browseBtn)

$dataHintLbl = New-Object System.Windows.Forms.Label
$dataHintLbl.Text = 'Default data folder created inside install path: <InstallFolder>\InkedData\ (saves, history, logs, exports)'
$dataHintLbl.Font = New-Object System.Drawing.Font('Segoe UI', 8.5)
$dataHintLbl.ForeColor = [System.Drawing.Color]::FromArgb(56, 189, 248)
$dataHintLbl.Location = New-Object System.Drawing.Point(22, 152)
$dataHintLbl.Size = New-Object System.Drawing.Size(510, 20)
$form.Controls.Add($dataHintLbl)

$chkShortcuts = New-Object System.Windows.Forms.CheckBox
$chkShortcuts.Text = 'Create Desktop and Start Menu shortcuts'
$chkShortcuts.Checked = $true
$chkShortcuts.Location = New-Object System.Drawing.Point(24, 184)
$chkShortcuts.Size = New-Object System.Drawing.Size(460, 22)
$form.Controls.Add($chkShortcuts)

$chkAssoc = New-Object System.Windows.Forms.CheckBox
$chkAssoc.Text = 'Associate .ink manuscript files with Inked (double-click to open)'
$chkAssoc.Checked = $true
$chkAssoc.Location = New-Object System.Drawing.Point(24, 210)
$chkAssoc.Size = New-Object System.Drawing.Size(460, 22)
$form.Controls.Add($chkAssoc)

$chkUninstall = New-Object System.Windows.Forms.CheckBox
$chkUninstall.Text = 'Register Inked in Windows Installed Apps (Add/Remove Programs)'
$chkUninstall.Checked = $true
$chkUninstall.Location = New-Object System.Drawing.Point(24, 236)
$chkUninstall.Size = New-Object System.Drawing.Size(460, 22)
$form.Controls.Add($chkUninstall)

$chkLaunch = New-Object System.Windows.Forms.CheckBox
$chkLaunch.Text = 'Launch Inked Novel Studio after installation'
$chkLaunch.Checked = $true
$chkLaunch.Location = New-Object System.Drawing.Point(24, 262)
$chkLaunch.Size = New-Object System.Drawing.Size(460, 22)
$form.Controls.Add($chkLaunch)

$cancelBtn = New-Object System.Windows.Forms.Button
$cancelBtn.Text = 'Cancel'
$cancelBtn.BackColor = [System.Drawing.Color]::FromArgb(63, 63, 70)
$cancelBtn.ForeColor = [System.Drawing.Color]::White
$cancelBtn.FlatStyle = 'Flat'
$cancelBtn.Location = New-Object System.Drawing.Point(325, 310)
$cancelBtn.Size = New-Object System.Drawing.Size(95, 32)
$cancelBtn.Add_Click({
    $form.Tag = 'CANCEL'
    $form.Close()
})
$form.Controls.Add($cancelBtn)

$installBtn = New-Object System.Windows.Forms.Button
$installBtn.Text = 'Install Inked'
$installBtn.Font = New-Object System.Drawing.Font('Segoe UI', 9.5, [System.Drawing.FontStyle]::Bold)
$installBtn.BackColor = [System.Drawing.Color]::FromArgb(13, 132, 232)
$installBtn.ForeColor = [System.Drawing.Color]::White
$installBtn.FlatStyle = 'Flat'
$installBtn.Location = New-Object System.Drawing.Point(430, 310)
$installBtn.Size = New-Object System.Drawing.Size(100, 32)
$installBtn.Add_Click({
    $form.Tag = 'OK'
    $form.Close()
})
$form.Controls.Add($installBtn)

$form.AcceptButton = $installBtn
$form.CancelButton = $cancelBtn
[void]$form.ShowDialog()

if ($form.Tag -eq 'OK' -and -not [string]::IsNullOrWhiteSpace($dirBox.Text)) {
    Write-Output ("OK|" + $dirBox.Text.Trim() + "|" + $chkShortcuts.Checked + "|" + $chkAssoc.Checked + "|" + $chkUninstall.Checked + "|" + $chkLaunch.Checked)
}
"#;

    let dir_str = default_dir.to_string_lossy().to_string();
    let out = run_hidden_powershell(WIZARD_PS, &[("INKED_DEFAULT_DIR", &dir_str)]).ok()?;
    if !out.starts_with("OK|") {
        return None;
    }
    let parts: Vec<&str> = out.splitn(6, '|').collect();
    if parts.len() < 6 {
        return None;
    }
    Some(InstallOptions {
        install_dir: PathBuf::from(parts[1]),
        create_shortcuts: parts[2].eq_ignore_ascii_case("true"),
        associate_ink: parts[3].eq_ignore_ascii_case("true"),
        register_uninstall: parts[4].eq_ignore_ascii_case("true"),
        launch_after: parts[5].eq_ignore_ascii_case("true"),
        silent: false,
    })
}

fn show_error_dialog(msg: &str) {
    const ERR_PS: &str = r#"
Add-Type -AssemblyName System.Windows.Forms
[void][System.Windows.Forms.MessageBox]::Show($env:INKED_MSG, 'Inked v1.5.0 Setup Error', 'OK', 'Error')
"#;
    let _ = run_hidden_powershell(ERR_PS, &[("INKED_MSG", msg)]);
}

fn show_success_dialog(install_dir: &Path, data_dir: &Path) {
    let msg = format!(
        "Inked v1.5.0 has been installed cleanly!\n\nInstalled Folder: {}\nDefault Local Data (Saves, History, Logs, Exports): {}",
        install_dir.to_string_lossy(),
        data_dir.to_string_lossy()
    );
    const OK_PS: &str = r#"
Add-Type -AssemblyName System.Windows.Forms
[void][System.Windows.Forms.MessageBox]::Show($env:INKED_MSG, 'Inked v1.5.0 Installation Complete', 'OK', 'Information')
"#;
    let _ = run_hidden_powershell(OK_PS, &[("INKED_MSG", &msg)]);
}

fn write_binary(target: &Path, data: &[u8]) -> Result<(), String> {
    let mut file =
        File::create(target).map_err(|e| format!("Failed creating {:?}: {}", target, e))?;
    file.write_all(data)
        .map_err(|e| format!("Failed writing {:?}: {}", target, e))?;
    let _ = file.sync_all();
    Ok(())
}

fn perform_install(opts: &InstallOptions) -> Result<(), String> {
    let install_dir = &opts.install_dir;
    fs::create_dir_all(install_dir)
        .map_err(|e| format!("Cannot create install directory {:?}: {}", install_dir, e))?;

    // Stop running Inked.exe gracefully if updating an existing install
    let _ = Command::new("taskkill")
        .args(["/F", "/IM", "Inked.exe"])
        .creation_flags(CREATE_NO_WINDOW)
        .output();

    let exe_path = install_dir.join("Inked.exe");
    let icon_path = install_dir.join("icon.ico");
    let readme_path = install_dir.join("README.md");

    write_binary(&exe_path, INKED_EXE_BYTES)?;
    write_binary(&icon_path, INKED_ICO_BYTES)?;
    write_binary(&readme_path, INKED_README_BYTES)?;

    // Initialize default InkedData folder inside the installed directory
    let data_dir = install_dir.join("InkedData");
    let saves_dir = data_dir.join("saves");
    let history_dir = data_dir.join("history");
    let logs_dir = data_dir.join("logs");
    let exports_dir = data_dir.join("exports");

    fs::create_dir_all(&saves_dir)
        .map_err(|e| format!("Cannot create InkedData/saves folder: {}", e))?;
    fs::create_dir_all(&history_dir)
        .map_err(|e| format!("Cannot create InkedData/history folder: {}", e))?;
    fs::create_dir_all(&logs_dir)
        .map_err(|e| format!("Cannot create InkedData/logs folder: {}", e))?;
    fs::create_dir_all(&exports_dir)
        .map_err(|e| format!("Cannot create InkedData/exports folder: {}", e))?;

    if let Ok(mut f) = OpenOptions::new()
        .create(true)
        .append(true)
        .open(logs_dir.join("installer.log"))
    {
        let _ = writeln!(
            f,
            "Installed Inked v1.5.0 to {} (Data root: {})",
            install_dir.to_string_lossy(),
            data_dir.to_string_lossy()
        );
    }

    // Create Clean Uninstaller script deriving its own directory safely (zero string interpolation)
    let uninstall_ps1_path = install_dir.join("Uninstall-Inked.ps1");
    let uninstall_cmd_path = install_dir.join("Uninstall Inked.cmd");

    const UNINSTALL_PS1: &str = r#"$ErrorActionPreference = 'SilentlyContinue'
$InstallDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Stop-Process -Name 'Inked' -Force -ErrorAction SilentlyContinue
Remove-Item -Path ([System.IO.Path]::Combine([Environment]::GetFolderPath('Desktop'), 'Inked.lnk')) -Force
Remove-Item -Path ([System.IO.Path]::Combine([Environment]::GetFolderPath('StartMenu'), 'Programs\Inked Novel Studio.lnk')) -Force
Remove-Item -Path 'HKCU:\Software\Classes\.ink' -Recurse -Force
Remove-Item -Path 'HKCU:\Software\Classes\Inked.Manuscript.1' -Recurse -Force
Remove-Item -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Inked' -Recurse -Force
Remove-Item -Path (Join-Path $InstallDir 'Inked.exe') -Force
Remove-Item -Path (Join-Path $InstallDir 'icon.ico') -Force
Remove-Item -Path (Join-Path $InstallDir 'README.md') -Force
Add-Type -AssemblyName System.Windows.Forms
[void][System.Windows.Forms.MessageBox]::Show("Inked program files and shortcuts were uninstalled cleanly.`nYour manuscripts and history inside:`n$InstallDir\InkedData`nwere kept safe so no writing is lost.", 'Inked Uninstalled', 'OK', 'Information')
"#;
    fs::write(&uninstall_ps1_path, UNINSTALL_PS1)
        .map_err(|e| format!("Failed writing uninstaller script: {}", e))?;

    let uninstall_cmd = "@echo off\r\npowershell -NoProfile -ExecutionPolicy Bypass -File \"%~dp0Uninstall-Inked.ps1\"\r\n";
    fs::write(&uninstall_cmd_path, uninstall_cmd)
        .map_err(|e| format!("Failed writing uninstaller launcher: {}", e))?;

    // Windows Shortcuts, .ink Association, & Programs Registry setup using env vars (zero injection risk)
    const CONFIG_PS: &str = r#"
$InstallDir = $env:INKED_INSTALL_DIR
$ExePath = $env:INKED_EXE_PATH
$IconPath = $env:INKED_ICON_PATH
$UninstallScript = $env:INKED_UNINST_SCRIPT
$DoShortcuts = ($env:INKED_DO_SHORTCUTS -eq 'true')
$DoAssoc = ($env:INKED_DO_ASSOC -eq 'true')
$DoUninstallReg = ($env:INKED_DO_REG -eq 'true')

if ($DoAssoc) {
    $ClassesRoot = 'HKCU:\Software\Classes'
    New-Item -Path "$ClassesRoot\.ink" -Force | Out-Null
    Set-ItemProperty -Path "$ClassesRoot\.ink" -Name '(Default)' -Value 'Inked.Manuscript.1'
    Set-ItemProperty -Path "$ClassesRoot\.ink" -Name 'Content Type' -Value 'application/json'

    New-Item -Path "$ClassesRoot\Inked.Manuscript.1" -Force | Out-Null
    Set-ItemProperty -Path "$ClassesRoot\Inked.Manuscript.1" -Name '(Default)' -Value 'Inked Novel Manuscript (.ink)'
    New-Item -Path "$ClassesRoot\Inked.Manuscript.1\DefaultIcon" -Force | Out-Null
    Set-ItemProperty -Path "$ClassesRoot\Inked.Manuscript.1\DefaultIcon" -Name '(Default)' -Value "`"$IconPath`",0"
    New-Item -Path "$ClassesRoot\Inked.Manuscript.1\shell\open\command" -Force | Out-Null
    Set-ItemProperty -Path "$ClassesRoot\Inked.Manuscript.1\shell\open\command" -Name '(Default)' -Value "`"$ExePath`" `"%1`""
}

if ($DoShortcuts) {
    $WshShell = New-Object -ComObject WScript.Shell
    $StartMenuDir = [Environment]::GetFolderPath('StartMenu')
    $StartShortcut = $WshShell.CreateShortcut((Join-Path $StartMenuDir 'Programs\Inked Novel Studio.lnk'))
    $StartShortcut.TargetPath = $ExePath
    $StartShortcut.WorkingDirectory = $InstallDir
    $StartShortcut.Description = 'Inked v1.5.0 — Desktop Novel Writing & Manuscript Studio'
    $StartShortcut.IconLocation = $IconPath
    $StartShortcut.Save()

    $DesktopDir = [Environment]::GetFolderPath('Desktop')
    $DesktopShortcut = $WshShell.CreateShortcut((Join-Path $DesktopDir 'Inked.lnk'))
    $DesktopShortcut.TargetPath = $ExePath
    $DesktopShortcut.WorkingDirectory = $InstallDir
    $DesktopShortcut.Description = 'Inked v1.5.0 — Desktop Novel Writing & Manuscript Studio'
    $DesktopShortcut.IconLocation = $IconPath
    $DesktopShortcut.Save()
}

if ($DoUninstallReg) {
    $RegPath = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Inked'
    New-Item -Path $RegPath -Force | Out-Null
    Set-ItemProperty -Path $RegPath -Name 'DisplayName' -Value 'Inked Novel Studio'
    Set-ItemProperty -Path $RegPath -Name 'DisplayVersion' -Value '1.5.0'
    Set-ItemProperty -Path $RegPath -Name 'Publisher' -Value 'Inked Studio'
    Set-ItemProperty -Path $RegPath -Name 'DisplayIcon' -Value $IconPath
    Set-ItemProperty -Path $RegPath -Name 'InstallLocation' -Value $InstallDir
    Set-ItemProperty -Path $RegPath -Name 'UninstallString' -Value "powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$UninstallScript`""
    Set-ItemProperty -Path $RegPath -Name 'NoModify' -Value 1 -Type DWord
    Set-ItemProperty -Path $RegPath -Name 'NoRepair' -Value 1 -Type DWord
}
"#;

    let install_s = install_dir.to_string_lossy().to_string();
    let exe_s = exe_path.to_string_lossy().to_string();
    let icon_s = icon_path.to_string_lossy().to_string();
    let uninst_s = uninstall_ps1_path.to_string_lossy().to_string();

    let _ = run_hidden_powershell(
        CONFIG_PS,
        &[
            ("INKED_INSTALL_DIR", &install_s),
            ("INKED_EXE_PATH", &exe_s),
            ("INKED_ICON_PATH", &icon_s),
            ("INKED_UNINST_SCRIPT", &uninst_s),
            (
                "INKED_DO_SHORTCUTS",
                if opts.create_shortcuts { "true" } else { "false" },
            ),
            (
                "INKED_DO_ASSOC",
                if opts.associate_ink { "true" } else { "false" },
            ),
            (
                "INKED_DO_REG",
                if opts.register_uninstall { "true" } else { "false" },
            ),
        ],
    )?;

    if opts.launch_after && !opts.silent {
        let _ = Command::new(&exe_path).current_dir(install_dir).spawn();
    }

    if !opts.silent && !opts.launch_after {
        show_success_dialog(install_dir, &data_dir);
    }

    Ok(())
}

fn parse_cli_args() -> Option<InstallOptions> {
    let args: Vec<String> = env::args().skip(1).collect();
    if args.is_empty() {
        return None;
    }

    let mut silent = false;
    let mut no_launch = false;
    let mut custom_dir: Option<PathBuf> = None;

    let mut i = 0;
    while i < args.len() {
        let a = args[i].to_ascii_lowercase();
        if a == "--silent" || a == "/silent" || a == "/s" {
            silent = true;
        } else if a == "--no-launch" {
            no_launch = true;
        } else if a == "--dir" && i + 1 < args.len() {
            custom_dir = Some(PathBuf::from(&args[i + 1]));
            i += 1;
        }
        i += 1;
    }

    if !silent && custom_dir.is_none() {
        return None;
    }

    Some(InstallOptions {
        install_dir: custom_dir.unwrap_or_else(default_install_dir),
        create_shortcuts: !silent,
        associate_ink: !silent,
        register_uninstall: !silent,
        launch_after: !silent && !no_launch,
        silent,
    })
}

fn main() {
    let opts = match parse_cli_args() {
        Some(cli) => cli,
        None => match show_gui_wizard(&default_install_dir()) {
            Some(gui_opts) => gui_opts,
            None => return,
        },
    };

    if let Err(err) = perform_install(&opts) {
        if !opts.silent {
            show_error_dialog(&err);
        }
        std::process::exit(1);
    }
}
