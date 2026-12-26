use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Serialize, Deserialize)]
pub struct ParagraphInput {
    pub id: String,
    pub block_type: String,
    pub text: String,
    pub tension: u8,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct DomAnalyticsResult {
    pub word_count: usize,
    pub char_count: usize,
    pub sentence_count: usize,
    pub reading_time_minutes: f32,
    pub avg_tension: f32,
    pub dialogue_ratio: f32,
    pub block_counts: HashMap<String, usize>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct RuntimeProfile {
    pub engine: String,
    pub hardware_profile: String,
    pub install_dir: String,
    pub data_dir: String,
    pub saves_dir: String,
    pub history_dir: String,
    pub logs_dir: String,
    pub exports_dir: String,
    pub storage_file: String,
    pub backups_dir: String,
    pub is_custom_data_dir: bool,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct OpenedInkFile {
    pub path: String,
    pub content: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ImportedDocumentPayload {
    pub filename: String,
    pub path: String,
    pub bytes: Vec<u8>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct DiskBackupMetadata {
    pub filename: String,
    pub full_path: String,
    pub size_bytes: u64,
    pub modified_epoch_ms: u128,
}

#[derive(Debug, Clone)]
struct DesktopPaths {
    install_dir: PathBuf,
    data_dir: PathBuf,
    saves_dir: PathBuf,
    history_dir: PathBuf,
    logs_dir: PathBuf,
    exports_dir: PathBuf,
    config_file: PathBuf,
    library_file: PathBuf,
    active_project_file: PathBuf,
    is_custom_data_dir: bool,
}

fn probe_dir_writable(dir: &Path) -> bool {
    if fs::create_dir_all(dir).is_err() {
        return false;
    }
    let probe = dir.join(format!(".inked_probe_{}", std::process::id()));
    match File::create(&probe) {
        Ok(mut f) => {
            let ok = f.write_all(b"inked").is_ok();
            drop(f);
            let _ = fs::remove_file(&probe);
            ok
        }
        Err(_) => false,
    }
}

fn resolve_install_dir() -> PathBuf {
    let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));

    // Check executable path first so installed/portable Inked.exe keeps its data inside its own installed folder
    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(exe_dir) = exe_path.parent() {
            let exe_lower = exe_dir.to_string_lossy().to_lowercase();
            let is_cargo_target = exe_lower.contains("\\target\\debug")
                || exe_lower.contains("\\target\\release")
                || exe_lower.contains("/target/debug")
                || exe_lower.contains("/target/release");
            if !is_cargo_target {
                return exe_dir.to_path_buf();
            }
        }
    }

    // Development / cargo test fallback: resolve workspace root
    if cwd.ends_with("src-tauri") {
        if let Some(parent) = cwd.parent() {
            return parent.to_path_buf();
        }
    }
    if cwd.join("package.json").exists() || cwd.join("InkedData").exists() {
        return cwd;
    }

    cwd
}

fn appdata_root_dir() -> Option<PathBuf> {
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        let dir = PathBuf::from(local_app_data).join("Inked");
        if fs::create_dir_all(&dir).is_ok() {
            return Some(dir);
        }
    }
    None
}

fn data_override_pointer_file() -> Option<PathBuf> {
    appdata_root_dir().map(|dir| dir.join("data_root_override.txt"))
}

fn build_desktop_paths_for_root(
    install_dir: PathBuf,
    data_dir: PathBuf,
    is_custom_data_dir: bool,
) -> DesktopPaths {
    let saves_dir = data_dir.join("saves");
    let history_dir = data_dir.join("history");
    let logs_dir = data_dir.join("logs");
    let exports_dir = data_dir.join("exports");

    let _ = fs::create_dir_all(&saves_dir);
    let _ = fs::create_dir_all(&history_dir);
    let _ = fs::create_dir_all(&logs_dir);
    let _ = fs::create_dir_all(&exports_dir);

    let config_file = data_dir.join("config.json");
    let library_file = saves_dir.join("projects_library.json");
    let active_project_file = saves_dir.join("project_data.ink");

    DesktopPaths {
        install_dir,
        data_dir,
        saves_dir,
        history_dir,
        logs_dir,
        exports_dir,
        config_file,
        library_file,
        active_project_file,
        is_custom_data_dir,
    }
}

fn migrate_legacy_root_data(paths: &DesktopPaths) {
    // 1. Migrate legacy root project_data.ink into InkedData/saves/project_data.ink
    let legacy_project = paths.install_dir.join("project_data.ink");
    if legacy_project.exists() && !paths.active_project_file.exists() {
        if let Ok(content) = fs::read_to_string(&legacy_project) {
            if is_valid_ink_json(&content) {
                let _ = atomic_write_file(&paths.active_project_file, &content);
            }
        }
    }

    // 2. Migrate any legacy root backups/*.ink into InkedData/history/ if absent
    let legacy_backups = paths.install_dir.join("backups");
    if legacy_backups.exists() {
        if let Ok(entries) = fs::read_dir(&legacy_backups) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_file() {
                    if let Some(fname) = path.file_name() {
                        let dest = paths.history_dir.join(fname);
                        if !dest.exists() {
                            let _ = fs::copy(&path, &dest);
                        }
                    }
                }
            }
        }
    }
}

fn resolve_desktop_paths() -> DesktopPaths {
    let install_dir = resolve_install_dir();
    let default_data_dir = install_dir.join("InkedData");

    // 1. Respect explicit user override if configured and writable
    if let Some(ptr_file) = data_override_pointer_file() {
        if let Ok(raw_override) = fs::read_to_string(&ptr_file) {
            let trimmed = raw_override.trim();
            if !trimmed.is_empty() {
                let custom_dir = PathBuf::from(trimmed);
                if probe_dir_writable(&custom_dir) {
                    let is_custom = custom_dir != default_data_dir;
                    let paths = build_desktop_paths_for_root(install_dir, custom_dir, is_custom);
                    migrate_legacy_root_data(&paths);
                    return paths;
                }
            }
        }
    }

    // 2. Default: InkedData/ right inside the installed folder
    if probe_dir_writable(&default_data_dir) {
        let paths = build_desktop_paths_for_root(install_dir, default_data_dir, false);
        migrate_legacy_root_data(&paths);
        return paths;
    }

    // 3. Safe fallback when launched from a locked directory (e.g., admin-only Program Files)
    if let Some(appdata) = appdata_root_dir() {
        let fallback_data = appdata.join("InkedData");
        if probe_dir_writable(&fallback_data) {
            let paths = build_desktop_paths_for_root(install_dir, fallback_data, false);
            migrate_legacy_root_data(&paths);
            return paths;
        }
    }

    build_desktop_paths_for_root(install_dir, default_data_dir, false)
}

fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = y + if m <= 2 { 1 } else { 0 };
    (year, m as u32, d as u32)
}

fn utc_date_and_timestamp() -> (String, String) {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let days = secs.div_euclid(86_400);
    let rem = secs.rem_euclid(86_400);
    let hour = rem / 3_600;
    let min = (rem % 3_600) / 60;
    let sec = rem % 60;
    let (year, month, day) = civil_from_days(days);
    let date_str = format!("{:04}-{:02}-{:02}", year, month, day);
    let ts_str = format!("{}T{:02}:{:02}:{:02}Z", date_str, hour, min, sec);
    (date_str, ts_str)
}

fn write_log_to_dir(
    logs_dir: &Path,
    level: &str,
    category: &str,
    message: &str,
) -> Result<(), String> {
    fs::create_dir_all(logs_dir)
        .map_err(|e| format!("Failed to create logs dir {:?}: {}", logs_dir, e))?;
    let (date_str, ts_str) = utc_date_and_timestamp();
    let log_file = logs_dir.join(format!("inked_{}.log", date_str));
    let clean_msg = message.replace('\r', " ").replace('\n', " ");
    let line = format!(
        "[{}] [{}] [{}] {}\n",
        ts_str,
        level.trim().to_uppercase(),
        category.trim(),
        clean_msg
    );
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&log_file)
        .map_err(|e| format!("Failed to open log file {:?}: {}", log_file, e))?;
    file.write_all(line.as_bytes())
        .map_err(|e| format!("Failed to append log line: {}", e))?;
    Ok(())
}

fn log_studio_event(paths: &DesktopPaths, level: &str, category: &str, message: &str) {
    let _ = write_log_to_dir(&paths.logs_dir, level, category, message);
}

fn ensure_ink_extension(path: PathBuf) -> PathBuf {
    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        let lower = ext.to_lowercase();
        if lower == "ink" || lower == "json" {
            return path;
        }
    }
    let mut os_str = path.into_os_string();
    os_str.push(".ink");
    PathBuf::from(os_str)
}

fn resolve_project_path(custom_path: Option<String>, paths: &DesktopPaths) -> PathBuf {
    if let Some(p) = custom_path {
        let trimmed = p.trim();
        if !trimmed.is_empty() {
            let candidate = ensure_ink_extension(PathBuf::from(trimmed));
            if let Some(parent) = candidate.parent() {
                if !parent.as_os_str().is_empty() {
                    if probe_dir_writable(parent) {
                        return candidate;
                    }
                } else {
                    return paths.saves_dir.join(candidate);
                }
            }
            if let Some(fname) = candidate.file_name() {
                return paths.saves_dir.join(fname);
            }
        }
    }
    paths.active_project_file.clone()
}

fn sanitize_slug(input: &str) -> String {
    let s: String = input
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() {
                c.to_ascii_lowercase()
            } else {
                '-'
            }
        })
        .collect();
    let collapsed = s
        .split('-')
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("-");
    if collapsed.is_empty() {
        "manuscript".to_string()
    } else {
        collapsed
    }
}

fn atomic_write_bytes(target: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = target.parent() {
        if !parent.as_os_str().is_empty() {
            let _ = fs::create_dir_all(parent);
        }
    }
    let mut tmp_os = target.as_os_str().to_os_string();
    tmp_os.push(".tmp");
    let tmp_path = PathBuf::from(tmp_os);

    {
        let mut file = File::create(&tmp_path)
            .map_err(|e| format!("Failed to create temporary file {:?}: {}", tmp_path, e))?;
        file.write_all(bytes)
            .map_err(|e| format!("Failed to write temporary file {:?}: {}", tmp_path, e))?;
        let _ = file.sync_all();
    }

    if fs::rename(&tmp_path, target).is_err() {
        fs::write(target, bytes)
            .map_err(|e| format!("Failed to write target file {:?}: {}", target, e))?;
        let _ = fs::remove_file(&tmp_path);
    }

    Ok(())
}

fn atomic_write_file(target: &Path, content: &str) -> Result<(), String> {
    atomic_write_bytes(target, content.as_bytes())
}

fn is_valid_ink_json(content: &str) -> bool {
    if content.trim().is_empty() {
        return false;
    }
    if let Ok(val) = serde_json::from_str::<serde_json::Value>(content) {
        if let Some(chapters) = val.get("chapters").and_then(|c| c.as_array()) {
            return !chapters.is_empty();
        }
    }
    false
}

fn read_configured_export_dir(paths: &DesktopPaths) -> Option<PathBuf> {
    let raw = fs::read_to_string(&paths.config_file).ok()?;
    let val = serde_json::from_str::<serde_json::Value>(&raw).ok()?;
    let custom = val.get("defaultExportDir").and_then(|v| v.as_str())?;
    let trimmed = custom.trim();
    if trimmed.is_empty() {
        return None;
    }
    let dir = PathBuf::from(trimmed);
    if probe_dir_writable(&dir) {
        Some(dir)
    } else {
        None
    }
}

fn copy_dir_missing_files(src: &Path, dst: &Path) {
    if !src.exists() || src == dst {
        return;
    }
    let _ = fs::create_dir_all(dst);
    if let Ok(entries) = fs::read_dir(src) {
        for entry in entries.flatten() {
            let from = entry.path();
            let to = dst.join(entry.file_name());
            if from.is_dir() {
                copy_dir_missing_files(&from, &to);
            } else if from.is_file() && !to.exists() {
                let _ = fs::copy(&from, &to);
            }
        }
    }
}

fn build_runtime_profile(paths: &DesktopPaths) -> RuntimeProfile {
    RuntimeProfile {
        engine: "Tauri v2 + Rust Desktop Local Storage".to_string(),
        hardware_profile: "Low-RAM Target (8GB RAM / GTX 1650 GPU Accelerated)".to_string(),
        install_dir: paths.install_dir.to_string_lossy().to_string(),
        data_dir: paths.data_dir.to_string_lossy().to_string(),
        saves_dir: paths.saves_dir.to_string_lossy().to_string(),
        history_dir: paths.history_dir.to_string_lossy().to_string(),
        logs_dir: paths.logs_dir.to_string_lossy().to_string(),
        exports_dir: paths.exports_dir.to_string_lossy().to_string(),
        storage_file: paths.active_project_file.to_string_lossy().to_string(),
        backups_dir: paths.history_dir.to_string_lossy().to_string(),
        is_custom_data_dir: paths.is_custom_data_dir,
    }
}

#[tauri::command]
fn save_project_to_disk(content: String, custom_path: Option<String>) -> Result<String, String> {
    if !is_valid_ink_json(&content) {
        return Err("Refusing to write invalid or empty .ink manuscript JSON".to_string());
    }
    let paths = resolve_desktop_paths();
    let target = resolve_project_path(custom_path, &paths);
    atomic_write_file(&target, &content)?;

    // Keep InkedData/saves/project_data.ink synced as crash-recovery pointer
    if target != paths.active_project_file {
        let _ = atomic_write_file(&paths.active_project_file, &content);
    }

    log_studio_event(
        &paths,
        "INFO",
        "save",
        &format!("Saved manuscript to {}", target.to_string_lossy()),
    );

    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
fn load_project_from_disk(custom_path: Option<String>) -> Result<Option<String>, String> {
    let paths = resolve_desktop_paths();
    let target = resolve_project_path(custom_path, &paths);
    if target.exists() {
        if let Ok(content) = fs::read_to_string(&target) {
            if is_valid_ink_json(&content) {
                log_studio_event(
                    &paths,
                    "INFO",
                    "load",
                    &format!("Loaded manuscript from {}", target.to_string_lossy()),
                );
                return Ok(Some(content));
            }
        }
    }

    // Automatic recovery scan across InkedData/history and legacy backups
    if let Ok(backups) = list_physical_backups() {
        for bak in backups {
            if let Ok(bak_content) = fs::read_to_string(&bak.full_path) {
                if is_valid_ink_json(&bak_content) {
                    let _ = atomic_write_file(&target, &bak_content);
                    log_studio_event(
                        &paths,
                        "WARN",
                        "recovery",
                        &format!("Recovered active manuscript from {}", bak.full_path),
                    );
                    return Ok(Some(bak_content));
                }
            }
        }
    }

    Ok(None)
}

#[tauri::command]
fn save_desktop_library(content: String) -> Result<String, String> {
    let paths = resolve_desktop_paths();
    serde_json::from_str::<serde_json::Value>(&content)
        .map_err(|e| format!("Invalid library JSON: {}", e))?;
    atomic_write_file(&paths.library_file, &content)?;
    Ok(paths.library_file.to_string_lossy().to_string())
}

#[tauri::command]
fn load_desktop_library() -> Result<Option<String>, String> {
    let paths = resolve_desktop_paths();
    if !paths.library_file.exists() {
        return Ok(None);
    }
    let raw = fs::read_to_string(&paths.library_file)
        .map_err(|e| format!("Failed to read desktop library: {}", e))?;
    if raw.trim().is_empty() {
        return Ok(None);
    }
    Ok(Some(raw))
}

#[tauri::command]
fn save_desktop_settings(content: String) -> Result<String, String> {
    let paths = resolve_desktop_paths();
    serde_json::from_str::<serde_json::Value>(&content)
        .map_err(|e| format!("Invalid desktop config JSON: {}", e))?;
    atomic_write_file(&paths.config_file, &content)?;
    log_studio_event(
        &paths,
        "INFO",
        "settings",
        &format!(
            "Updated desktop config {}",
            paths.config_file.to_string_lossy()
        ),
    );
    Ok(paths.config_file.to_string_lossy().to_string())
}

#[tauri::command]
fn load_desktop_settings() -> Result<Option<String>, String> {
    let paths = resolve_desktop_paths();
    if !paths.config_file.exists() {
        return Ok(None);
    }
    let raw = fs::read_to_string(&paths.config_file)
        .map_err(|e| format!("Failed to read desktop config: {}", e))?;
    Ok(Some(raw))
}

#[tauri::command]
fn append_studio_log(level: String, category: String, message: String) -> Result<(), String> {
    let paths = resolve_desktop_paths();
    write_log_to_dir(&paths.logs_dir, &level, &category, &message)
}

#[tauri::command]
fn read_studio_logs(max_lines: Option<usize>) -> Result<Vec<String>, String> {
    let paths = resolve_desktop_paths();
    let limit = max_lines.unwrap_or(120).clamp(10, 1000);
    if !paths.logs_dir.exists() {
        return Ok(Vec::new());
    }

    let mut log_files: Vec<PathBuf> = fs::read_dir(&paths.logs_dir)
        .map_err(|e| format!("Failed to read logs directory: {}", e))?
        .flatten()
        .map(|e| e.path())
        .filter(|p| {
            p.is_file()
                && p.extension()
                    .and_then(|e| e.to_str())
                    .map(|e| e.eq_ignore_ascii_case("log"))
                    .unwrap_or(false)
        })
        .collect();

    // Sort chronologically ascending by filename (inked_YYYY-MM-DD.log)
    log_files.sort();

    let mut lines: Vec<String> = Vec::new();
    for file in log_files
        .iter()
        .rev()
        .take(4)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
    {
        if let Ok(content) = fs::read_to_string(file) {
            for line in content.lines() {
                if !line.trim().is_empty() {
                    lines.push(line.to_string());
                }
            }
        }
    }

    if lines.len() > limit {
        Ok(lines.split_off(lines.len() - limit))
    } else {
        Ok(lines)
    }
}

#[tauri::command]
fn write_physical_backup(
    project_title: String,
    label: String,
    timestamp_tag: String,
    content: String,
    custom_project_path: Option<String>,
) -> Result<DiskBackupMetadata, String> {
    let paths = resolve_desktop_paths();
    let _ = fs::create_dir_all(&paths.history_dir);

    let title_slug = sanitize_slug(&project_title);
    let label_slug = sanitize_slug(&label);
    let safe_time: String = timestamp_tag
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '-'
            }
        })
        .collect();

    let filename = format!("{}_{}_{}.ink", title_slug, safe_time, label_slug);
    let target = paths.history_dir.join(&filename);

    atomic_write_file(&target, &content)
        .map_err(|e| format!("Failed to write physical backup .ink: {}", e))?;

    let is_auto_backup = label_slug.starts_with("auto-backup");
    if is_auto_backup {
        prune_auto_backups_in_dir(&paths.history_dir, &title_slug, 5);
    }

    // If the project also has an external folder outside InkedData, mirror into <project_folder>/history/
    if let Some(ref custom_p) = custom_project_path {
        let resolved_proj = resolve_project_path(Some(custom_p.clone()), &paths);
        if let Some(parent) = resolved_proj.parent() {
            let project_history_dir = parent.join("history");
            if parent != paths.saves_dir
                && project_history_dir != paths.history_dir
                && probe_dir_writable(&project_history_dir)
            {
                let _ = atomic_write_file(&project_history_dir.join(&filename), &content);
                if is_auto_backup {
                    prune_auto_backups_in_dir(&project_history_dir, &title_slug, 5);
                }
            }
        }
    }

    // Record compact event line inside history/history_events.jsonl
    let (_, ts_str) = utc_date_and_timestamp();
    let hist_entry = serde_json::json!({
        "timestamp": ts_str,
        "title": project_title,
        "label": label,
        "file": target.to_string_lossy().to_string(),
    });
    if let Ok(mut f) = OpenOptions::new()
        .create(true)
        .append(true)
        .open(paths.history_dir.join("history_events.jsonl"))
    {
        let _ = writeln!(f, "{}", hist_entry);
    }

    log_studio_event(
        &paths,
        "INFO",
        "history",
        &format!(
            "Recorded checkpoint '{}' -> {}",
            label,
            target.to_string_lossy()
        ),
    );

    let meta = fs::metadata(&target).ok();
    let size_bytes = meta
        .as_ref()
        .map(|m| m.len())
        .unwrap_or(content.len() as u64);
    let modified_epoch_ms = meta
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis())
        .unwrap_or(0);

    Ok(DiskBackupMetadata {
        filename,
        full_path: target.to_string_lossy().to_string(),
        size_bytes,
        modified_epoch_ms,
    })
}

fn prune_auto_backups_in_dir(dir: &Path, title_slug: &str, max_keep: usize) {
    if !dir.exists() {
        return;
    }
    let prefix = format!("{}_", title_slug.to_ascii_lowercase());
    let mut matching: Vec<(u128, String, PathBuf)> = Vec::new();

    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let Some(fname) = path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            let lower = fname.to_ascii_lowercase();
            if lower.starts_with(&prefix)
                && lower.contains("_auto-backup")
                && lower.ends_with(".ink")
            {
                let modified_ms = entry
                    .metadata()
                    .ok()
                    .and_then(|m| m.modified().ok())
                    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                    .map(|d| d.as_millis())
                    .unwrap_or(0);
                matching.push((modified_ms, lower, path));
            }
        }
    }

    // Sort newest first (by mtime desc, then timestamped filename desc)
    matching.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| b.1.cmp(&a.1)));

    for (_, _, old_path) in matching.into_iter().skip(max_keep) {
        let _ = fs::remove_file(old_path);
    }
}

fn collect_ink_backups_from_dir(
    dir: &Path,
    seen_names: &mut HashSet<String>,
    out: &mut Vec<DiskBackupMetadata>,
) {
    if !dir.exists() {
        return;
    }
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_file() {
                if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
                    if ext.eq_ignore_ascii_case("ink") || ext.eq_ignore_ascii_case("json") {
                        let filename = path
                            .file_name()
                            .map(|f| f.to_string_lossy().to_string())
                            .unwrap_or_default();
                        if !seen_names.insert(filename.clone()) {
                            continue;
                        }
                        let meta = entry.metadata().ok();
                        let size_bytes = meta.as_ref().map(|m| m.len()).unwrap_or(0);
                        let modified_epoch_ms = meta
                            .and_then(|m| m.modified().ok())
                            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                            .map(|d| d.as_millis())
                            .unwrap_or(0);
                        out.push(DiskBackupMetadata {
                            filename,
                            full_path: path.to_string_lossy().to_string(),
                            size_bytes,
                            modified_epoch_ms,
                        });
                    }
                }
            }
        }
    }
}

#[tauri::command]
fn list_physical_backups() -> Result<Vec<DiskBackupMetadata>, String> {
    let paths = resolve_desktop_paths();
    let mut list = Vec::new();
    let mut seen = HashSet::new();

    collect_ink_backups_from_dir(&paths.history_dir, &mut seen, &mut list);
    collect_ink_backups_from_dir(&paths.install_dir.join("backups"), &mut seen, &mut list);

    list.sort_by(|a, b| b.modified_epoch_ms.cmp(&a.modified_epoch_ms));
    Ok(list)
}

fn is_path_within_allowed_backup_dirs(candidate: &Path, paths: &DesktopPaths) -> bool {
    let Ok(canon_file) = fs::canonicalize(candidate) else {
        return false;
    };
    let has_valid_ext = canon_file
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("ink") || e.eq_ignore_ascii_case("json"))
        .unwrap_or(false);
    if !has_valid_ext {
        return false;
    }

    let allowed_roots = [paths.history_dir.clone(), paths.install_dir.join("backups")];
    for root in &allowed_roots {
        if let Ok(canon_root) = fs::canonicalize(root) {
            if canon_file.starts_with(&canon_root) {
                return true;
            }
        }
    }
    false
}

#[tauri::command]
fn load_physical_backup(full_path: String) -> Result<String, String> {
    let paths = resolve_desktop_paths();
    let path = PathBuf::from(&full_path);
    if !path.exists() {
        return Err(format!("Backup file not found: {}", full_path));
    }
    if !is_path_within_allowed_backup_dirs(&path, &paths) {
        return Err("Access denied: backup path is outside Inked history directory".to_string());
    }
    fs::read_to_string(&path).map_err(|e| format!("Failed to read backup file: {}", e))
}

#[tauri::command]
fn open_data_folder_in_explorer(subfolder: Option<String>) -> Result<String, String> {
    let paths = resolve_desktop_paths();
    let target = match subfolder
        .as_deref()
        .map(|s| s.trim().to_ascii_lowercase())
        .as_deref()
    {
        Some("saves") => &paths.saves_dir,
        Some("history") | Some("backups") => &paths.history_dir,
        Some("logs") => &paths.logs_dir,
        Some("exports") => &paths.exports_dir,
        Some("install") => &paths.install_dir,
        _ => &paths.data_dir,
    };
    let _ = fs::create_dir_all(target);
    let dir_str = target.to_string_lossy().to_string();

    #[cfg(target_os = "windows")]
    {
        let _ = std::process::Command::new("explorer.exe")
            .arg(&dir_str)
            .spawn();
    }

    Ok(dir_str)
}

#[tauri::command]
fn open_backups_folder_in_explorer() -> Result<String, String> {
    open_data_folder_in_explorer(Some("history".to_string()))
}

#[cfg(target_os = "windows")]
fn run_hidden_powershell_sta(ps_script: &str, envs: &[(&str, &str)]) -> Result<String, String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;

    let mut cmd = std::process::Command::new("powershell");
    cmd.args(["-NoProfile", "-STA", "-Command", ps_script])
        .creation_flags(CREATE_NO_WINDOW);
    for (k, v) in envs {
        cmd.env(k, v);
    }

    let output = cmd
        .output()
        .map_err(|e| format!("Failed to launch dialog helper: {}", e))?;

    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

#[tauri::command]
fn pick_folder_path(
    title: Option<String>,
    initial_dir: Option<String>,
) -> Result<Option<String>, String> {
    #[cfg(target_os = "windows")]
    {
        let paths = resolve_desktop_paths();
        let desc = title
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| "Select Folder for Inked Studio".to_string());
        let start_dir = initial_dir
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| paths.data_dir.to_string_lossy().to_string());

        const PS_SCRIPT: &str = r#"
Add-Type -AssemblyName System.Windows.Forms
$dlg = New-Object System.Windows.Forms.FolderBrowserDialog
$dlg.Description = $env:INKED_DLG_TITLE
$dlg.SelectedPath = $env:INKED_DLG_INIT_DIR
$dlg.ShowNewFolderButton = $true
if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
    Write-Output $dlg.SelectedPath
}
"#;

        let selected = run_hidden_powershell_sta(
            PS_SCRIPT,
            &[
                ("INKED_DLG_TITLE", &desc),
                ("INKED_DLG_INIT_DIR", &start_dir),
            ],
        )?;
        if selected.is_empty() {
            return Ok(None);
        }
        return Ok(Some(selected));
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (title, initial_dir);
        Ok(None)
    }
}

#[tauri::command]
fn pick_custom_data_directory() -> Result<Option<RuntimeProfile>, String> {
    let old_paths = resolve_desktop_paths();
    let Some(chosen) = pick_folder_path(
        Some("Select Default Inked Storage Folder (Saves, History, Logs & Exports)".to_string()),
        Some(old_paths.data_dir.to_string_lossy().to_string()),
    )?
    else {
        return Ok(None);
    };

    let target_root = PathBuf::from(&chosen);
    let final_data_dir = if target_root
        .file_name()
        .and_then(|n| n.to_str())
        .map(|n| n.eq_ignore_ascii_case("InkedData"))
        .unwrap_or(false)
        || target_root.join("saves").exists()
    {
        target_root
    } else {
        target_root.join("InkedData")
    };

    if !probe_dir_writable(&final_data_dir) {
        return Err(format!(
            "Selected directory is not writable: {}",
            final_data_dir.to_string_lossy()
        ));
    }

    if let Some(ptr_file) = data_override_pointer_file() {
        atomic_write_file(&ptr_file, &final_data_dir.to_string_lossy())?;
    }

    let new_paths = resolve_desktop_paths();
    // Migrate existing saves, history, and logs cleanly without overwriting newer files
    copy_dir_missing_files(&old_paths.saves_dir, &new_paths.saves_dir);
    copy_dir_missing_files(&old_paths.history_dir, &new_paths.history_dir);
    copy_dir_missing_files(&old_paths.logs_dir, &new_paths.logs_dir);

    log_studio_event(
        &new_paths,
        "INFO",
        "storage",
        &format!(
            "Switched Inked data folder to {}",
            new_paths.data_dir.to_string_lossy()
        ),
    );

    Ok(Some(build_runtime_profile(&new_paths)))
}

#[tauri::command]
fn reset_data_directory_to_installed() -> Result<RuntimeProfile, String> {
    if let Some(ptr_file) = data_override_pointer_file() {
        if ptr_file.exists() {
            let _ = fs::remove_file(&ptr_file);
        }
    }
    let paths = resolve_desktop_paths();
    log_studio_event(
        &paths,
        "INFO",
        "storage",
        &format!(
            "Reset Inked data folder to installed default {}",
            paths.data_dir.to_string_lossy()
        ),
    );
    Ok(build_runtime_profile(&paths))
}

#[tauri::command]
fn pick_open_ink_file() -> Result<Option<OpenedInkFile>, String> {
    #[cfg(target_os = "windows")]
    {
        let paths = resolve_desktop_paths();
        let init_dir = paths.saves_dir.to_string_lossy().to_string();
        const PS_SCRIPT: &str = r#"
Add-Type -AssemblyName System.Windows.Forms
$dlg = New-Object System.Windows.Forms.OpenFileDialog
$dlg.Title = 'Open Inked Manuscript (.ink)'
$dlg.InitialDirectory = $env:INKED_DLG_INIT_DIR
$dlg.Filter = 'Inked Manuscript (*.ink;*.json)|*.ink;*.json|All Files (*.*)|*.*'
if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
    Write-Output $dlg.FileName
}
"#;
        let selected = run_hidden_powershell_sta(PS_SCRIPT, &[("INKED_DLG_INIT_DIR", &init_dir)])?;
        if selected.is_empty() {
            return Ok(None);
        }
        let path = PathBuf::from(&selected);
        if !path.exists() {
            return Ok(None);
        }
        let content = fs::read_to_string(&path)
            .map_err(|e| format!("Failed to read selected .ink file: {}", e))?;
        log_studio_event(
            &paths,
            "INFO",
            "open",
            &format!("Opened .ink file {}", selected),
        );
        return Ok(Some(OpenedInkFile {
            path: selected,
            content,
        }));
    }

    #[cfg(not(target_os = "windows"))]
    {
        Ok(None)
    }
}

#[tauri::command]
fn pick_save_ink_file(
    default_name: String,
    content: String,
    initial_dir: Option<String>,
) -> Result<Option<String>, String> {
    #[cfg(target_os = "windows")]
    {
        let paths = resolve_desktop_paths();
        let init_dir = initial_dir
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| paths.saves_dir.to_string_lossy().to_string());

        let safe_default = ensure_ink_extension(PathBuf::from(sanitize_slug(&default_name)))
            .to_string_lossy()
            .to_string();

        const PS_SCRIPT: &str = r#"
Add-Type -AssemblyName System.Windows.Forms
$dlg = New-Object System.Windows.Forms.SaveFileDialog
$dlg.Title = 'Save Inked Manuscript As (.ink)'
$dlg.InitialDirectory = $env:INKED_DLG_INIT_DIR
$dlg.Filter = 'Inked Manuscript (*.ink)|*.ink|JSON Manuscript (*.json)|*.json'
$dlg.DefaultExt = 'ink'
$dlg.FileName = $env:INKED_DLG_FILENAME
if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
    Write-Output $dlg.FileName
}
"#;
        let selected = run_hidden_powershell_sta(
            PS_SCRIPT,
            &[
                ("INKED_DLG_INIT_DIR", &init_dir),
                ("INKED_DLG_FILENAME", &safe_default),
            ],
        )?;
        if selected.is_empty() {
            return Ok(None);
        }
        let target = ensure_ink_extension(PathBuf::from(&selected));
        atomic_write_file(&target, &content)
            .map_err(|e| format!("Failed to save .ink file to selected path: {}", e))?;
        log_studio_event(
            &paths,
            "INFO",
            "save-as",
            &format!("Saved manuscript as {}", target.to_string_lossy()),
        );
        return Ok(Some(target.to_string_lossy().to_string()));
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (default_name, content, initial_dir);
        Ok(None)
    }
}

#[tauri::command]
fn get_startup_ink_file() -> Result<Option<OpenedInkFile>, String> {
    for arg in std::env::args().skip(1) {
        let lower = arg.to_lowercase();
        if lower.ends_with(".ink") || lower.ends_with(".json") {
            let path = PathBuf::from(&arg);
            if path.exists() && path.is_file() {
                if let Ok(content) = fs::read_to_string(&path) {
                    return Ok(Some(OpenedInkFile {
                        path: path.to_string_lossy().to_string(),
                        content,
                    }));
                }
            }
        }
    }
    Ok(None)
}

#[tauri::command]
fn get_default_export_dir() -> String {
    let paths = resolve_desktop_paths();
    read_configured_export_dir(&paths)
        .unwrap_or(paths.exports_dir)
        .to_string_lossy()
        .to_string()
}

#[tauri::command]
fn pick_export_directory(initial_dir: Option<String>) -> Result<Option<String>, String> {
    let paths = resolve_desktop_paths();
    pick_folder_path(
        Some("Choose Export Folder for Novel Manuscript (Default: InkedData\\exports)".to_string()),
        initial_dir.or_else(|| Some(paths.exports_dir.to_string_lossy().to_string())),
    )
}

fn is_allowed_export_extension(path: &Path) -> bool {
    let Some(ext) = path.extension().and_then(|e| e.to_str()) else {
        return false;
    };
    matches!(
        ext.to_ascii_lowercase().as_str(),
        "epub" | "docx" | "doc" | "html" | "md" | "ink" | "json" | "txt"
    )
}

fn resolve_export_target_path(
    filename: &str,
    custom_dir: Option<String>,
    ask_save_as: Option<bool>,
) -> Result<Option<PathBuf>, String> {
    let paths = resolve_desktop_paths();
    let default_dir = read_configured_export_dir(&paths).unwrap_or(paths.exports_dir.clone());
    let base_dir = custom_dir
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .filter(|p| probe_dir_writable(p))
        .unwrap_or(default_dir);

    let safe_name = filename
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '.' || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect::<String>()
        .trim_start_matches('.')
        .to_string();

    if safe_name.is_empty() || !is_allowed_export_extension(Path::new(&safe_name)) {
        return Err("Unsupported or disallowed export file extension".to_string());
    }

    if ask_save_as.unwrap_or(false) {
        #[cfg(target_os = "windows")]
        {
            let ext = Path::new(&safe_name)
                .extension()
                .and_then(|e| e.to_str())
                .unwrap_or("txt")
                .to_lowercase();

            let filter = match ext.as_str() {
                "epub" => "EPUB 3.0 eBook (*.epub)|*.epub|All Files (*.*)|*.*",
                "docx" => "MS Word OpenXML Document (*.docx)|*.docx|All Files (*.*)|*.*",
                "doc" => "MS Word Standard Manuscript (*.doc)|*.doc|All Files (*.*)|*.*",
                "html" => "HTML5 Book Edition (*.html)|*.html|All Files (*.*)|*.*",
                "md" => "Markdown Manuscript (*.md)|*.md|All Files (*.*)|*.*",
                "ink" => "Inked Project Bundle (*.ink)|*.ink|All Files (*.*)|*.*",
                _ => "All Files (*.*)|*.*",
            };

            let init_dir_str = base_dir.to_string_lossy().to_string();

            const PS_SCRIPT: &str = r#"
Add-Type -AssemblyName System.Windows.Forms
$dlg = New-Object System.Windows.Forms.SaveFileDialog
$dlg.Title = 'Save Exported Novel As'
$dlg.InitialDirectory = $env:INKED_DLG_INIT_DIR
$dlg.FileName = $env:INKED_DLG_FILENAME
$dlg.DefaultExt = $env:INKED_DLG_EXT
$dlg.Filter = $env:INKED_DLG_FILTER
if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
    Write-Output $dlg.FileName
}
"#;

            let selected = run_hidden_powershell_sta(
                PS_SCRIPT,
                &[
                    ("INKED_DLG_INIT_DIR", &init_dir_str),
                    ("INKED_DLG_FILENAME", &safe_name),
                    ("INKED_DLG_EXT", &ext),
                    ("INKED_DLG_FILTER", filter),
                ],
            )?;
            if selected.is_empty() {
                return Ok(None);
            }
            let chosen = PathBuf::from(selected);
            if !is_allowed_export_extension(&chosen) {
                return Err("Selected export filename has an unsupported extension".to_string());
            }
            return Ok(Some(chosen));
        }
    }

    Ok(Some(base_dir.join(safe_name)))
}

#[tauri::command]
fn export_manuscript_file(
    filename: String,
    content: String,
    custom_dir: Option<String>,
    ask_save_as: Option<bool>,
) -> Result<Option<String>, String> {
    let paths = resolve_desktop_paths();
    let Some(target) = resolve_export_target_path(&filename, custom_dir, ask_save_as)? else {
        return Ok(None);
    };
    atomic_write_file(&target, &content).map_err(|e| format!("Export failed: {}", e))?;
    log_studio_event(
        &paths,
        "INFO",
        "export",
        &format!("Exported manuscript {}", target.to_string_lossy()),
    );
    Ok(Some(target.to_string_lossy().to_string()))
}

#[tauri::command]
fn export_binary_file(
    filename: String,
    data: Vec<u8>,
    custom_dir: Option<String>,
    ask_save_as: Option<bool>,
) -> Result<Option<String>, String> {
    let paths = resolve_desktop_paths();
    let Some(target) = resolve_export_target_path(&filename, custom_dir, ask_save_as)? else {
        return Ok(None);
    };
    atomic_write_bytes(&target, &data).map_err(|e| format!("Binary export failed: {}", e))?;
    log_studio_event(
        &paths,
        "INFO",
        "export",
        &format!(
            "Exported binary book ({} bytes) -> {}",
            data.len(),
            target.to_string_lossy()
        ),
    );
    Ok(Some(target.to_string_lossy().to_string()))
}

#[tauri::command]
fn pick_import_document_file() -> Result<Option<ImportedDocumentPayload>, String> {
    #[cfg(target_os = "windows")]
    {
        let paths = resolve_desktop_paths();
        let ps_script = r#"
Add-Type -AssemblyName System.Windows.Forms
$dlg = New-Object System.Windows.Forms.OpenFileDialog
$dlg.Title = 'Import Manuscript Document (.doc, .docx, .txt, .md, .rtf)'
$dlg.Filter = 'Word & Text Manuscripts (*.docx;*.doc;*.txt;*.md;*.rtf)|*.docx;*.doc;*.txt;*.md;*.rtf|All Files (*.*)|*.*'
if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {
    Write-Output $dlg.FileName
}
"#;
        let selected = run_hidden_powershell_sta(ps_script, &[])?;
        if selected.is_empty() {
            return Ok(None);
        }
        let path = PathBuf::from(&selected);
        if !path.exists() {
            return Ok(None);
        }
        let filename = path
            .file_name()
            .map(|f| f.to_string_lossy().to_string())
            .unwrap_or_else(|| "imported.doc".to_string());
        let bytes =
            fs::read(&path).map_err(|e| format!("Failed to read selected document file: {}", e))?;
        log_studio_event(
            &paths,
            "INFO",
            "import",
            &format!("Imported document {} ({} bytes)", selected, bytes.len()),
        );
        return Ok(Some(ImportedDocumentPayload {
            filename,
            path: selected,
            bytes,
        }));
    }

    #[cfg(not(target_os = "windows"))]
    {
        Ok(None)
    }
}

#[tauri::command]
fn analyze_novel_dom(paragraphs: Vec<ParagraphInput>) -> DomAnalyticsResult {
    let mut word_count = 0usize;
    let mut char_count = 0usize;
    let mut sentence_count = 0usize;
    let mut tension_sum = 0usize;
    let mut dialogue_words = 0usize;
    let mut block_counts: HashMap<String, usize> = HashMap::new();

    for p in &paragraphs {
        *block_counts.entry(p.block_type.clone()).or_insert(0) += 1;
        let words = p.text.split_whitespace().count();
        word_count += words;
        char_count += p.text.chars().count();
        let sentences = p
            .text
            .chars()
            .filter(|&c| c == '.' || c == '!' || c == '?')
            .count()
            .max(if words > 0 { 1 } else { 0 });
        sentence_count += sentences;
        tension_sum += p.tension as usize;
        if p.block_type == "dialogue" {
            dialogue_words += words;
        }
    }

    let total_blocks = paragraphs.len();
    let avg_tension = if total_blocks > 0 {
        (tension_sum as f32) / (total_blocks as f32)
    } else {
        0.0
    };
    let dialogue_ratio = if word_count > 0 {
        ((dialogue_words as f32) / (word_count as f32)) * 100.0
    } else {
        0.0
    };
    let reading_time_minutes = (word_count as f32) / 225.0;

    DomAnalyticsResult {
        word_count,
        char_count,
        sentence_count,
        reading_time_minutes,
        avg_tension,
        dialogue_ratio,
        block_counts,
    }
}

#[tauri::command]
fn get_runtime_profile() -> RuntimeProfile {
    let paths = resolve_desktop_paths();
    build_runtime_profile(&paths)
}

#[tauri::command]
fn quit_application(app_handle: tauri::AppHandle) {
    let paths = resolve_desktop_paths();
    log_studio_event(&paths, "INFO", "shutdown", "Inked Studio exiting cleanly");
    app_handle.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Immediately ensure <InstalledDir>/InkedData/{saves,history,logs,exports} exists on launch
    let startup_paths = resolve_desktop_paths();
    log_studio_event(
        &startup_paths,
        "INFO",
        "startup",
        &format!(
            "Inked v1.5.0 started (install_dir={}, data_dir={})",
            startup_paths.install_dir.to_string_lossy(),
            startup_paths.data_dir.to_string_lossy()
        ),
    );

    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            save_project_to_disk,
            load_project_from_disk,
            save_desktop_library,
            load_desktop_library,
            save_desktop_settings,
            load_desktop_settings,
            append_studio_log,
            read_studio_logs,
            write_physical_backup,
            list_physical_backups,
            load_physical_backup,
            open_data_folder_in_explorer,
            open_backups_folder_in_explorer,
            pick_folder_path,
            pick_custom_data_directory,
            reset_data_directory_to_installed,
            pick_open_ink_file,
            pick_save_ink_file,
            get_startup_ink_file,
            get_default_export_dir,
            pick_export_directory,
            export_manuscript_file,
            export_binary_file,
            pick_import_document_file,
            analyze_novel_dom,
            get_runtime_profile,
            quit_application
        ])
        .run(tauri::generate_context!())
        .expect("error while running Inked Tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_sanitize_slug() {
        assert_eq!(sanitize_slug("The Hollow City!"), "the-hollow-city");
        assert_eq!(sanitize_slug("   ---   "), "manuscript");
    }

    #[test]
    fn test_is_valid_ink_json() {
        assert!(!is_valid_ink_json(""));
        assert!(!is_valid_ink_json("{broken json"));
        assert!(!is_valid_ink_json(r#"{"title":"Book","chapters":[]}"#));
        assert!(is_valid_ink_json(
            r#"{"title":"Book","chapters":[{"id":"ch-1","scenes":[]}]}"#
        ));
    }

    #[test]
    fn test_analyze_novel_dom_metrics() {
        let blocks = vec![
            ParagraphInput {
                id: "b1".into(),
                block_type: "narration".into(),
                text: "The bells of Aethelgard rang twice.".into(),
                tension: 3,
            },
            ParagraphInput {
                id: "b2".into(),
                block_type: "dialogue".into(),
                text: "\"Keep moving!\" Lyra whispered.".into(),
                tension: 5,
            },
        ];
        let res = analyze_novel_dom(blocks);
        assert_eq!(res.word_count, 10);
        assert_eq!(res.sentence_count, 3);
        assert_eq!(res.avg_tension, 4.0);
        assert_eq!(res.dialogue_ratio, 40.0);
    }

    #[test]
    fn test_atomic_write_file() {
        let temp_dir = std::env::temp_dir();
        let test_path = temp_dir.join("inked_atomic_write_test.ink");
        let payload = r#"{"title":"Test Novel","chapters":[{"id":"ch-1","scenes":[]}]}"#;
        atomic_write_file(&test_path, payload).expect("atomic write should succeed");
        let read_back = fs::read_to_string(&test_path).expect("should read back file");
        assert_eq!(read_back, payload);
        let _ = fs::remove_file(&test_path);
    }

    #[test]
    fn test_atomic_write_bytes() {
        let temp_dir = std::env::temp_dir();
        let test_path = temp_dir.join("inked_atomic_binary_test.epub");
        let pkzip_header: Vec<u8> = vec![0x50, 0x4b, 0x03, 0x04, 0x14, 0x00];
        atomic_write_bytes(&test_path, &pkzip_header).expect("atomic binary write should succeed");
        let read_back = fs::read(&test_path).expect("should read back binary file");
        assert_eq!(read_back, pkzip_header);
        let _ = fs::remove_file(&test_path);
    }

    #[test]
    fn test_desktop_data_dirs_and_logs() {
        let temp_root =
            std::env::temp_dir().join(format!("inked_paths_test_{}", std::process::id()));
        let data_root = temp_root.join("InkedData");
        let paths = build_desktop_paths_for_root(temp_root.clone(), data_root.clone(), false);

        assert!(paths.saves_dir.exists());
        assert!(paths.history_dir.exists());
        assert!(paths.logs_dir.exists());
        assert!(paths.exports_dir.exists());

        write_log_to_dir(&paths.logs_dir, "INFO", "test", "Desktop storage unit test")
            .expect("log write should succeed");
        let (date_str, _) = utc_date_and_timestamp();
        let expected_log = paths.logs_dir.join(format!("inked_{}.log", date_str));
        let log_content = fs::read_to_string(&expected_log).expect("log file should exist");
        assert!(log_content.contains("[INFO] [test] Desktop storage unit test"));

        let _ = fs::remove_dir_all(&temp_root);
    }

    #[test]
    fn test_backup_path_traversal_blocked() {
        let temp_root = std::env::temp_dir().join(format!("inked_sec_test_{}", std::process::id()));
        let data_root = temp_root.join("InkedData");
        let paths = build_desktop_paths_for_root(temp_root.clone(), data_root, false);

        let inside_ok = paths.history_dir.join("valid_snapshot.ink");
        let outside_secret = temp_root.join("secret.txt");
        let outside_ink = temp_root.join("outside.ink");
        let _ = fs::write(&inside_ok, "{}");
        let _ = fs::write(&outside_secret, "secret");
        let _ = fs::write(&outside_ink, "{}");

        assert!(is_path_within_allowed_backup_dirs(&inside_ok, &paths));
        assert!(!is_path_within_allowed_backup_dirs(&outside_secret, &paths));
        assert!(!is_path_within_allowed_backup_dirs(&outside_ink, &paths));

        let _ = fs::remove_dir_all(&temp_root);
    }

    #[test]
    fn test_safe_export_extension_allowlist() {
        assert!(is_allowed_export_extension(Path::new("novel.epub")));
        assert!(is_allowed_export_extension(Path::new("novel.docx")));
        assert!(is_allowed_export_extension(Path::new("novel.html")));
        assert!(!is_allowed_export_extension(Path::new("payload.exe")));
        assert!(!is_allowed_export_extension(Path::new("script.ps1")));
        assert!(!is_allowed_export_extension(Path::new("run.bat")));
    }

    #[test]
    fn test_auto_backup_pruning_keeps_last_5_and_preserves_manual() {
        let temp_dir =
            std::env::temp_dir().join(format!("inked_prune_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&temp_dir);
        fs::create_dir_all(&temp_dir).unwrap();

        // Create 7 auto-backups and 2 manual saves for "my-novel"
        for i in 1..=7 {
            let name = format!("my-novel_2026-11-28_10-0{}-00_auto-backup-15m.ink", i);
            fs::write(temp_dir.join(name), "{}").unwrap();
        }
        for i in 1..=2 {
            let name = format!("my-novel_2026-11-28_11-0{}-00_saved-checkpoint.ink", i);
            fs::write(temp_dir.join(name), "{}").unwrap();
        }
        // Also create an auto-backup for a different project (must NOT be pruned)
        fs::write(
            temp_dir.join("other-book_2026-11-28_10-01-00_auto-backup-15m.ink"),
            "{}",
        )
        .unwrap();

        prune_auto_backups_in_dir(&temp_dir, "my-novel", 5);

        let remaining: Vec<String> = fs::read_dir(&temp_dir)
            .unwrap()
            .flatten()
            .filter_map(|e| e.file_name().into_string().ok())
            .collect();

        let my_auto_count = remaining
            .iter()
            .filter(|n| n.starts_with("my-novel_") && n.contains("_auto-backup"))
            .count();
        let my_manual_count = remaining
            .iter()
            .filter(|n| n.starts_with("my-novel_") && n.contains("saved-checkpoint"))
            .count();
        let other_count = remaining
            .iter()
            .filter(|n| n.starts_with("other-book_"))
            .count();

        assert_eq!(
            my_auto_count, 5,
            "Should keep only last 5 auto-backups per project"
        );
        assert_eq!(my_manual_count, 2, "Must preserve all manual saves");
        assert_eq!(other_count, 1, "Must not prune other projects' backups");

        let _ = fs::remove_dir_all(&temp_dir);
    }
}
