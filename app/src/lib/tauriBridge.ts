import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import {
  CURRENT_INK_SCHEMA_VERSION,
  migrateAndValidateProject,
  NovelProject,
  ParagraphBlock,
} from '../types/novel';
import { parseImportedDocumentToProject } from './docImporterAndZip';

export interface DomAnalyticsResult {
  word_count: number;
  char_count: number;
  sentence_count: number;
  reading_time_minutes: number;
  avg_tension: number;
  dialogue_ratio: number;
  block_counts: Record<string, number>;
}

export interface RuntimeProfile {
  engine: string;
  hardware_profile: string;
  install_dir: string;
  data_dir: string;
  saves_dir: string;
  history_dir: string;
  logs_dir: string;
  exports_dir: string;
  storage_file: string;
  backups_dir?: string;
  is_custom_data_dir?: boolean;
  isNativeTauri: boolean;
}

export interface DesktopSettings {
  uiTheme?: 'dark' | 'light';
  sessionWordGoal?: number;
  defaultExportDir?: string;
  lastOpenedProjectId?: string;
}

export interface OpenedInkFile {
  path: string;
  content: string;
}

export interface DiskBackupMetadata {
  filename: string;
  full_path: string;
  size_bytes: number;
  modified_epoch_ms: number;
}

const LOCAL_STORAGE_KEY = 'inked_novel_project_v1';
const PROJECTS_LIBRARY_KEY = 'inked_projects_library_v1';
const DESKTOP_SETTINGS_KEY = 'inked_desktop_settings_v1';
const CRASH_RECOVERY_KEY = 'inked_crash_recovery_meta_v1';

// IndexedDB Constants (Web/Browser fallback & cache mirror)
const IDB_NAME = 'inked_studio_idb_v1';
const IDB_VERSION = 1;
const STORE_KV = 'kv_store';
const STORE_BACKUPS = 'backups_store';

let idbPromise: Promise<IDBDatabase | null> | null = null;
let cachedRuntimeProfile: RuntimeProfile | null = null;
const memoryLogBuffer: string[] = [];

function recordMemoryLog(level: string, category: string, message: string) {
  const line = `[${new Date().toISOString()}] [${level.toUpperCase()}] [${category}] ${message}`;
  memoryLogBuffer.push(line);
  if (memoryLogBuffer.length > 250) {
    memoryLogBuffer.splice(0, memoryLogBuffer.length - 250);
  }
}

export function getDefaultSavesDirectorySync(): string {
  return cachedRuntimeProfile?.saves_dir || 'InkedData/saves';
}

export function getDefaultExportsDirectorySync(): string {
  return cachedRuntimeProfile?.exports_dir || 'InkedData/exports';
}

export function buildDefaultProjectPath(
  slug: string,
  runtime?: RuntimeProfile | null
): string {
  const safeSlug = slug.trim() || 'untitled-novel';
  const baseSaves = runtime?.saves_dir || getDefaultSavesDirectorySync();
  const sep = baseSaves.includes('\\') ? '\\' : '/';
  const cleaned = baseSaves.replace(/[\\/]+$/, '');
  return `${cleaned}${sep}${safeSlug}.ink`;
}

function openInkedIndexedDB(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  if (idbPromise) return idbPromise;

  idbPromise = new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(IDB_NAME, IDB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_KV)) {
          db.createObjectStore(STORE_KV);
        }
        if (!db.objectStoreNames.contains(STORE_BACKUPS)) {
          db.createObjectStore(STORE_BACKUPS, { keyPath: 'filename' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return idbPromise;
}

export async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openInkedIndexedDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_KV, 'readonly');
      const store = tx.objectStore(STORE_KV);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function idbSet<T>(key: string, value: T): Promise<boolean> {
  const db = await openInkedIndexedDB();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_KV, 'readwrite');
      const store = tx.objectStore(STORE_KV);
      const req = store.put(value, key);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export function isTauriEnvironment(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function appendStudioLog(
  level: 'INFO' | 'WARN' | 'ERROR',
  category: string,
  message: string
): Promise<void> {
  recordMemoryLog(level, category, message);
  if (isTauriEnvironment()) {
    try {
      await invoke('append_studio_log', { level, category, message });
    } catch {
      // ignore logging error
    }
  }
}

export async function readStudioLogs(maxLines = 120): Promise<string[]> {
  if (isTauriEnvironment()) {
    try {
      return await invoke<string[]>('read_studio_logs', { maxLines });
    } catch {
      // fall through
    }
  }
  return memoryLogBuffer.slice(-maxLines);
}

export async function loadDesktopSettings(): Promise<DesktopSettings> {
  if (isTauriEnvironment()) {
    try {
      const raw = await invoke<string | null>('load_desktop_settings');
      if (raw) {
        const parsed = JSON.parse(raw) as DesktopSettings;
        if (parsed && typeof parsed === 'object') {
          try {
            localStorage.setItem(DESKTOP_SETTINGS_KEY, raw);
          } catch {
            // ignore
          }
          return parsed;
        }
      }
    } catch {
      // fallback
    }
  }

  try {
    const raw = localStorage.getItem(DESKTOP_SETTINGS_KEY);
    if (raw) {
      return JSON.parse(raw) as DesktopSettings;
    }
  } catch {
    // ignore
  }
  return {};
}

export async function saveDesktopSettings(
  partial: Partial<DesktopSettings>
): Promise<DesktopSettings> {
  const current = await loadDesktopSettings();
  const merged: DesktopSettings = { ...current, ...partial };
  const serialized = JSON.stringify(merged, null, 2);

  try {
    localStorage.setItem(DESKTOP_SETTINGS_KEY, serialized);
  } catch {
    // ignore
  }

  if (isTauriEnvironment()) {
    try {
      await invoke<string>('save_desktop_settings', { content: serialized });
    } catch (err) {
      console.warn('save_desktop_settings failed:', err);
    }
  }

  return merged;
}

/**
 * Loads the multi-project workspace library.
 * On Desktop (Tauri), prefers `<InkedData>/saves/projects_library.json` and migrates any existing
 * IndexedDB/localStorage library onto desktop disk automatically on first launch.
 */
export async function loadProjectsLibraryFromIDB(
  seedProjects: NovelProject[]
): Promise<Record<string, NovelProject>> {
  if (isTauriEnvironment()) {
    try {
      const diskRaw = await invoke<string | null>('load_desktop_library');
      if (diskRaw) {
        const parsedDisk = JSON.parse(diskRaw) as Record<string, NovelProject>;
        if (parsedDisk && Object.keys(parsedDisk).length > 0) {
          await idbSet(PROJECTS_LIBRARY_KEY, parsedDisk);
          return parsedDisk;
        }
      }
    } catch (err) {
      console.warn('Tauri load_desktop_library fallback:', err);
    }
  }

  const fromIdb = await idbGet<Record<string, NovelProject>>(PROJECTS_LIBRARY_KEY);
  if (fromIdb && Object.keys(fromIdb).length > 0) {
    if (isTauriEnvironment()) {
      void saveProjectsLibraryToIDB(fromIdb);
    }
    return fromIdb;
  }

  // Migrate from localStorage if present
  try {
    const raw = localStorage.getItem(PROJECTS_LIBRARY_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, NovelProject>;
      if (parsed && Object.keys(parsed).length > 0) {
        await saveProjectsLibraryToIDB(parsed);
        return parsed;
      }
    }
  } catch {
    // ignore
  }

  const seeded: Record<string, NovelProject> = {};
  seedProjects.forEach((p) => {
    const slug =
      p.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || p.id;
    seeded[p.id] = {
      ...p,
      filePath: buildDefaultProjectPath(slug, cachedRuntimeProfile),
    };
  });
  await saveProjectsLibraryToIDB(seeded);
  return seeded;
}

export async function saveProjectsLibraryToIDB(
  lib: Record<string, NovelProject>
): Promise<void> {
  await idbSet(PROJECTS_LIBRARY_KEY, lib);
  const serialized = JSON.stringify(lib);
  try {
    localStorage.setItem(PROJECTS_LIBRARY_KEY, serialized);
  } catch {
    // IndexedDB holds unlimited data even when localStorage exceeds 5 MB
  }

  if (isTauriEnvironment()) {
    try {
      await invoke<string>('save_desktop_library', {
        content: JSON.stringify(lib, null, 2),
      });
    } catch (err) {
      console.warn('Tauri save_desktop_library warning:', err);
    }
  }
}

export async function getRuntimeInfo(): Promise<RuntimeProfile> {
  if (isTauriEnvironment()) {
    try {
      const profile = await invoke<Omit<RuntimeProfile, 'isNativeTauri'>>(
        'get_runtime_profile'
      );
      const full: RuntimeProfile = { ...profile, isNativeTauri: true };
      cachedRuntimeProfile = full;
      return full;
    } catch {
      // fallback
    }
  }
  const webProfile: RuntimeProfile = {
    engine: 'WebView / Localhost Studio (IndexedDB + Export Fallback)',
    hardware_profile: 'Low-Spec Target (8GB RAM / GTX 1650 GPU Accelerated)',
    install_dir: 'Browser Localhost Origin',
    data_dir: 'IndexedDB://inked_studio_idb_v1',
    saves_dir: 'InkedData/saves (IndexedDB)',
    history_dir: 'InkedData/history (IndexedDB)',
    logs_dir: 'InkedData/logs (Session Memory)',
    exports_dir: 'Browser Downloads',
    storage_file: 'IndexedDB (inked_studio_idb_v1)',
    backups_dir: 'InkedData/history (IndexedDB)',
    is_custom_data_dir: false,
    isNativeTauri: false,
  };
  cachedRuntimeProfile = webProfile;
  return webProfile;
}

export async function saveProjectToStorage(
  project: NovelProject,
  customPathOverride?: string
): Promise<string> {
  const stamped: NovelProject = {
    ...project,
    schemaVersion: CURRENT_INK_SCHEMA_VERSION,
  };
  const effectivePath = customPathOverride ?? stamped.filePath ?? null;
  const serialized = JSON.stringify(stamped, null, 2);

  // 1. Primary Browser/Hybrid Mirror: IndexedDB
  await idbSet(LOCAL_STORAGE_KEY, stamped);

  // 2. Best-effort mirror to localStorage + crash recovery timestamp
  try {
    localStorage.setItem(
      CRASH_RECOVERY_KEY,
      JSON.stringify({
        schemaVersion: CURRENT_INK_SCHEMA_VERSION,
        id: stamped.id,
        title: stamped.title,
        lastSavedAt: stamped.lastSavedAt,
        filePath: effectivePath,
      })
    );
    localStorage.setItem(LOCAL_STORAGE_KEY, serialized);
  } catch {
    // Ignore 5MB localStorage quota error since IndexedDB succeeded
  }

  // 3. Native Rust Desktop Disk Persistence (saves atomically inside InkedData/saves/ + custom path)
  if (isTauriEnvironment()) {
    try {
      const savedPath = await invoke<string>('save_project_to_disk', {
        content: serialized,
        customPath: effectivePath,
      });
      return savedPath;
    } catch (err) {
      console.warn('Tauri disk save fallback:', err);
    }
  }

  recordMemoryLog('INFO', 'save', `Saved "${stamped.title}" to IndexedDB`);
  return effectivePath
    ? `${effectivePath}${effectivePath.endsWith('.ink') ? '' : '.ink'} (IndexedDB)`
    : 'IndexedDB://inked_studio_idb_v1';
}

export async function loadProjectFromStorage(
  customPath?: string
): Promise<NovelProject | null> {
  if (isTauriEnvironment()) {
    try {
      const diskContent = await invoke<string | null>('load_project_from_disk', {
        customPath: customPath ?? null,
      });
      if (diskContent) {
        const migrated = migrateAndValidateProject(JSON.parse(diskContent));
        if (migrated) {
          await idbSet(LOCAL_STORAGE_KEY, migrated);
          return migrated;
        }
      }
    } catch (err) {
      console.warn('Tauri disk load fallback:', err);
    }
  }

  // Try IndexedDB first (supports >5MB projects with whiteboard images)
  const idbProject = await idbGet<NovelProject>(LOCAL_STORAGE_KEY);
  const migratedIdb = migrateAndValidateProject(idbProject);
  if (migratedIdb) {
    return migratedIdb;
  }

  // Migrate from legacy localStorage if present
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      const migratedLocal = migrateAndValidateProject(JSON.parse(raw));
      if (migratedLocal) {
        await idbSet(LOCAL_STORAGE_KEY, migratedLocal);
        return migratedLocal;
      }
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * Checks if the desktop app was launched by double-clicking a .ink file on disk.
 */
export async function checkStartupInkFile(): Promise<NovelProject | null> {
  if (!isTauriEnvironment()) return null;
  try {
    const opened = await invoke<OpenedInkFile | null>('get_startup_ink_file');
    if (opened && opened.content) {
      const parsed = JSON.parse(opened.content) as NovelProject;
      if (parsed && Array.isArray(parsed.chapters)) {
        return {
          ...parsed,
          filePath: opened.path,
        };
      }
    }
  } catch (err) {
    console.warn('Startup .ink check failed:', err);
  }
  return null;
}

/**
 * Native Windows Explorer / Web File System Access API "Open .ink" picker.
 */
export async function openInkFileNativeOrWeb(): Promise<NovelProject | null> {
  // 1. Tauri Native Windows File Dialog
  if (isTauriEnvironment()) {
    try {
      const opened = await invoke<OpenedInkFile | null>('pick_open_ink_file');
      if (opened && opened.content) {
        const parsed = JSON.parse(opened.content) as NovelProject;
        if (parsed && Array.isArray(parsed.chapters)) {
          return {
            ...parsed,
            filePath: opened.path,
          };
        }
      }
      return null;
    } catch (err) {
      console.warn('Native open dialog fallback:', err);
    }
  }

  // 2. Modern Browser File System Access API (showOpenFilePicker)
  const win = window as unknown as {
    showOpenFilePicker?: (opts: unknown) => Promise<
      Array<{
        name: string;
        getFile: () => Promise<File>;
      }>
    >;
  };

  if (typeof win.showOpenFilePicker === 'function') {
    try {
      const handles = await win.showOpenFilePicker({
        multiple: false,
        types: [
          {
            description: 'Inked Manuscript Project (.ink)',
            accept: {
              'application/json': ['.ink', '.json'],
            },
          },
        ],
      });
      if (handles && handles[0]) {
        const file = await handles[0].getFile();
        const text = await file.text();
        const parsed = JSON.parse(text) as NovelProject;
        if (parsed && Array.isArray(parsed.chapters)) {
          return {
            ...parsed,
            filePath:
              parsed.filePath ||
              `${getDefaultSavesDirectorySync()}/${file.name}`,
          };
        }
      }
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * Native Windows Explorer / Web File System Access API "Save As .ink..." dialog.
 */
export async function saveInkFileAsNativeOrWeb(
  project: NovelProject,
  initialDir?: string
): Promise<string | null> {
  const slug =
    project.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'manuscript';
  const defaultFilename = `${slug}.ink`;

  // 1. Tauri Native Windows SaveFileDialog
  if (isTauriEnvironment()) {
    try {
      const serialized = JSON.stringify(project, null, 2);
      const chosenPath = await invoke<string | null>('pick_save_ink_file', {
        defaultName: defaultFilename,
        content: serialized,
        initialDir: initialDir || getDefaultSavesDirectorySync(),
      });
      if (chosenPath) {
        const updatedProject: NovelProject = {
          ...project,
          filePath: chosenPath,
        };
        await saveProjectToStorage(updatedProject, chosenPath);
        return chosenPath;
      }
      return null;
    } catch (err) {
      console.warn('Native Save As dialog fallback:', err);
    }
  }

  // 2. Modern Browser File System Access API (showSaveFilePicker)
  const win = window as unknown as {
    showSaveFilePicker?: (opts: unknown) => Promise<{
      name: string;
      createWritable: () => Promise<{
        write: (data: string) => Promise<void>;
        close: () => Promise<void>;
      }>;
    }>;
  };

  if (typeof win.showSaveFilePicker === 'function') {
    try {
      const handle = await win.showSaveFilePicker({
        suggestedName: defaultFilename,
        types: [
          {
            description: 'Inked Manuscript Project (.ink)',
            accept: {
              'application/json': ['.ink'],
            },
          },
        ],
      });
      const chosenName = handle.name || defaultFilename;
      const updatedProject: NovelProject = {
        ...project,
        filePath: `${getDefaultSavesDirectorySync()}/${chosenName}`,
      };
      const writable = await handle.createWritable();
      await writable.write(JSON.stringify(updatedProject, null, 2));
      await writable.close();
      await saveProjectToStorage(updatedProject);
      return updatedProject.filePath!;
    } catch {
      return null;
    }
  }

  // 3. Universal browser download fallback
  const serialized = JSON.stringify(project, null, 2);
  await exportManuscriptFile(defaultFilename, serialized);
  return `Downloaded ${defaultFilename}`;
}

/**
 * Prompts the user to select any folder on disk (native FolderBrowserDialog on Desktop).
 */
export async function pickFolderPath(
  title?: string,
  initialDir?: string
): Promise<string | null> {
  if (isTauriEnvironment()) {
    try {
      return await invoke<string | null>('pick_folder_path', {
        title: title || null,
        initialDir: initialDir || null,
      });
    } catch (err) {
      console.warn('pick_folder_path failed:', err);
    }
  }
  const win = window as unknown as {
    showDirectoryPicker?: (opts?: unknown) => Promise<{ name: string }>;
  };
  if (typeof win.showDirectoryPicker === 'function') {
    try {
      const handle = await win.showDirectoryPicker({ mode: 'readwrite' });
      if (handle?.name) {
        return handle.name;
      }
    } catch {
      return null;
    }
  }
  return null;
}

export async function pickCustomDataDirectory(): Promise<RuntimeProfile | null> {
  if (!isTauriEnvironment()) return null;
  try {
    const res = await invoke<RuntimeProfile | null>('pick_custom_data_directory');
    if (res) {
      const full: RuntimeProfile = { ...res, isNativeTauri: true };
      cachedRuntimeProfile = full;
      return full;
    }
  } catch (err) {
    console.warn('pick_custom_data_directory failed:', err);
  }
  return null;
}

export async function resetDataDirectoryToInstalled(): Promise<RuntimeProfile | null> {
  if (!isTauriEnvironment()) return null;
  try {
    const res = await invoke<RuntimeProfile>('reset_data_directory_to_installed');
    const full: RuntimeProfile = { ...res, isNativeTauri: true };
    cachedRuntimeProfile = full;
    return full;
  } catch (err) {
    console.warn('reset_data_directory_to_installed failed:', err);
  }
  return null;
}

/**
 * Writes a timestamped .ink backup file into the physical `InkedData/history/` folder on disk
 * (and into the IndexedDB `backups_store` in browser mode).
 */
export async function writePhysicalBackupToDisk(
  project: NovelProject,
  label: string
): Promise<DiskBackupMetadata> {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const timestampTag = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(
    now.getDate()
  )}_${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;

  const serialized = JSON.stringify(project, null, 2);

  if (isTauriEnvironment()) {
    try {
      const meta = await invoke<DiskBackupMetadata>('write_physical_backup', {
        projectTitle: project.title,
        label,
        timestampTag,
        content: serialized,
        customProjectPath: project.filePath ?? null,
      });
      return meta;
    } catch (err) {
      console.warn('Tauri physical backup fallback to IDB:', err);
    }
  }

  // Browser IndexedDB physical backup store
  const slug =
    project.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'manuscript';
  const labelSlug =
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'backup';
  const filename = `${slug}_${timestampTag}_${labelSlug}.ink`;
  const full_path = `InkedData/history/${filename}`;
  const size_bytes = new Blob([serialized]).size;
  const modified_epoch_ms = Date.now();

  recordMemoryLog('INFO', 'history', `Recorded checkpoint "${label}" (${filename})`);

  const db = await openInkedIndexedDB();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_BACKUPS, 'readwrite');
        tx.objectStore(STORE_BACKUPS).put({
          filename,
          full_path,
          size_bytes,
          modified_epoch_ms,
          content: serialized,
        });
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  return {
    filename,
    full_path,
    size_bytes,
    modified_epoch_ms,
  };
}

export async function listPhysicalBackups(): Promise<DiskBackupMetadata[]> {
  if (isTauriEnvironment()) {
    try {
      return await invoke<DiskBackupMetadata[]>('list_physical_backups');
    } catch (err) {
      console.warn('Fallback to IDB backup list:', err);
    }
  }

  const db = await openInkedIndexedDB();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_BACKUPS, 'readonly');
      const req = tx.objectStore(STORE_BACKUPS).getAll();
      req.onsuccess = () => {
        const items = (req.result || []) as DiskBackupMetadata[];
        items.sort((a, b) => b.modified_epoch_ms - a.modified_epoch_ms);
        resolve(items);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function loadPhysicalBackupFromDisk(
  fullPathOrFilename: string
): Promise<NovelProject | null> {
  if (isTauriEnvironment()) {
    try {
      const raw = await invoke<string>('load_physical_backup', {
        fullPath: fullPathOrFilename,
      });
      return JSON.parse(raw) as NovelProject;
    } catch (err) {
      console.warn('Tauri load_physical_backup fallback:', err);
    }
  }

  const db = await openInkedIndexedDB();
  if (!db) return null;
  const key = fullPathOrFilename.split(/[\\/]/).pop() || fullPathOrFilename;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_BACKUPS, 'readonly');
      const req = tx.objectStore(STORE_BACKUPS).get(key);
      req.onsuccess = () => {
        const record = req.result as { content?: string } | undefined;
        if (record?.content) {
          resolve(JSON.parse(record.content) as NovelProject);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function openDataFolderInExplorer(
  subfolder: 'data' | 'saves' | 'history' | 'logs' | 'exports' | 'install' = 'data'
): Promise<string> {
  if (isTauriEnvironment()) {
    try {
      return await invoke<string>('open_data_folder_in_explorer', {
        subfolder,
      });
    } catch (err) {
      console.warn('Could not open explorer:', err);
    }
  }
  return `InkedData/${subfolder === 'data' ? '' : subfolder} (Browser mode — install Windows desktop build for Explorer folder access)`;
}

export async function openBackupsFolderInExplorer(): Promise<string> {
  return openDataFolderInExplorer('history');
}

/**
 * Registers both Tauri Window `onCloseRequested` and Browser `beforeunload`/`visibilitychange`
 * guards so unsaved edits are flushed to disk & IndexedDB before exit.
 */
export function registerWindowCloseAutoFlush(
  getLatestProject: () => NovelProject,
  onFlushSideEffects?: (proj: NovelProject) => void
): () => void {
  let isFlushingClose = false;

  const flushSynchronouslyAndAsync = () => {
    const latest = getLatestProject();
    if (!latest) return;
    onFlushSideEffects?.(latest);
    void saveProjectToStorage(latest);
  };

  const handleBeforeUnload = () => {
    flushSynchronouslyAndAsync();
  };

  const handleVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      flushSynchronouslyAndAsync();
    }
  };

  window.addEventListener('beforeunload', handleBeforeUnload);
  document.addEventListener('visibilitychange', handleVisibilityChange);

  let unlistenTauriClose: (() => void) | null = null;
  if (isTauriEnvironment()) {
    try {
      const appWindow = getCurrentWindow();
      appWindow
        .onCloseRequested(async (event) => {
          if (isFlushingClose) {
            return;
          }
          event.preventDefault();
          isFlushingClose = true;
          try {
            const latest = getLatestProject();
            if (latest) {
              onFlushSideEffects?.(latest);
              await Promise.race([
                saveProjectToStorage(latest),
                new Promise((resolve) => setTimeout(resolve, 1200)),
              ]);
            }
          } catch {
            // ignore errors on shutdown
          } finally {
            try {
              await invoke('quit_application');
            } catch {
              try {
                await appWindow.destroy();
              } catch {
                try {
                  await appWindow.close();
                } catch {
                  isFlushingClose = false;
                }
              }
            }
          }
        })
        .then((unlisten) => {
          unlistenTauriClose = unlisten;
        })
        .catch(() => {
          // ignore if window permission not active
        });
    } catch {
      // ignore in browser mode
    }
  }

  return () => {
    window.removeEventListener('beforeunload', handleBeforeUnload);
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    if (unlistenTauriClose) {
      unlistenTauriClose();
    }
  };
}

export async function analyzeBlocksNative(
  blocks: ParagraphBlock[]
): Promise<DomAnalyticsResult> {
  if (isTauriEnvironment()) {
    try {
      const payload = blocks.map((b) => ({
        id: b.id,
        block_type: b.type,
        text: b.text,
        tension: b.tension,
      }));
      return await invoke<DomAnalyticsResult>('analyze_novel_dom', {
        paragraphs: payload,
      });
    } catch (err) {
      console.warn('Fallback to JS analyzer:', err);
    }
  }

  // Fast JS fallback matching Rust logic
  let word_count = 0;
  let char_count = 0;
  let sentence_count = 0;
  let tension_sum = 0;
  let dialogue_words = 0;
  const block_counts: Record<string, number> = {};

  for (const b of blocks) {
    block_counts[b.type] = (block_counts[b.type] || 0) + 1;
    const words = b.text.trim() ? b.text.trim().split(/\s+/).length : 0;
    word_count += words;
    char_count += b.text.length;
    const sentences = Math.max(
      (b.text.match(/[.!?]+/g) || []).length,
      words > 0 ? 1 : 0
    );
    sentence_count += sentences;
    tension_sum += b.tension;
    if (b.type === 'dialogue') {
      dialogue_words += words;
    }
  }

  const total = blocks.length;
  return {
    word_count,
    char_count,
    sentence_count,
    reading_time_minutes: word_count / 225,
    avg_tension: total > 0 ? tension_sum / total : 0,
    dialogue_ratio: word_count > 0 ? (dialogue_words / word_count) * 100 : 0,
    block_counts,
  };
}

export async function getDefaultExportDirectory(): Promise<string> {
  if (isTauriEnvironment()) {
    try {
      return await invoke<string>('get_default_export_dir');
    } catch {
      // ignore
    }
  }
  return getDefaultExportsDirectorySync();
}

export async function pickExportDirectory(
  initialDir?: string
): Promise<string | null> {
  if (isTauriEnvironment()) {
    try {
      return await invoke<string | null>('pick_export_directory', {
        initialDir: initialDir || null,
      });
    } catch (err) {
      console.warn('pick_export_directory fallback:', err);
    }
  }
  return null;
}

export interface ExportSaveOptions {
  customDir?: string;
  askSaveAs?: boolean;
}

export async function exportManuscriptFile(
  filename: string,
  content: string,
  options?: ExportSaveOptions
): Promise<string | null> {
  if (isTauriEnvironment()) {
    try {
      return await invoke<string | null>('export_manuscript_file', {
        filename,
        content,
        customDir: options?.customDir || null,
        askSaveAs: Boolean(options?.askSaveAs),
      });
    } catch (err) {
      console.warn('Fallback browser download:', err);
    }
  }

  const mimeType = filename.endsWith('.doc')
    ? 'application/msword;charset=utf-8'
    : filename.endsWith('.html')
    ? 'text/html;charset=utf-8'
    : filename.endsWith('.ink') || filename.endsWith('.json')
    ? 'application/json;charset=utf-8'
    : 'text/plain;charset=utf-8';

  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  recordMemoryLog('INFO', 'export', `Downloaded ${filename}`);
  return `Downloaded ${filename}`;
}

export async function exportBinaryManuscriptFile(
  filename: string,
  bytes: Uint8Array,
  options?: ExportSaveOptions
): Promise<string | null> {
  if (isTauriEnvironment()) {
    try {
      return await invoke<string | null>('export_binary_file', {
        filename,
        data: Array.from(bytes),
        customDir: options?.customDir || null,
        askSaveAs: Boolean(options?.askSaveAs),
      });
    } catch (err) {
      console.warn('Fallback browser binary download:', err);
    }
  }

  const mimeType = filename.endsWith('.epub')
    ? 'application/epub+zip'
    : filename.endsWith('.docx')
    ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    : 'application/octet-stream';

  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
  recordMemoryLog('INFO', 'export', `Downloaded binary ${filename}`);
  return `Downloaded ${filename}`;
}

export interface ImportedDocumentPayload {
  filename: string;
  path: string;
  bytes: number[];
}

/**
 * Opens a native Windows file dialog (or browser file picker) to import a `.doc`, `.docx`,
 * `.txt`, `.md`, or `.rtf` file. Recognizes paragraphs as plain `'narration'` blocks without
 * micro-level segregation, POVs, or Story Bible entries.
 */
export async function importDocumentFileNativeOrWeb(): Promise<NovelProject | null> {
  if (isTauriEnvironment()) {
    try {
      const payload = await invoke<ImportedDocumentPayload | null>(
        'pick_import_document_file'
      );
      if (payload && payload.bytes && payload.bytes.length > 0) {
        const rawBytes = new Uint8Array(payload.bytes);
        return await parseImportedDocumentToProject(
          payload.filename,
          rawBytes,
          payload.path
        );
      }
      return null;
    } catch (err) {
      console.warn('Tauri pick_import_document_file fallback:', err);
    }
  }

  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.doc,.docx,.txt,.md,.rtf';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      try {
        const ab = await file.arrayBuffer();
        const proj = await parseImportedDocumentToProject(
          file.name,
          new Uint8Array(ab),
          `${getDefaultSavesDirectorySync()}/${file.name}`
        );
        resolve(proj);
      } catch (err) {
        console.warn('Failed to parse imported document:', err);
        resolve(null);
      }
    };
    input.click();
  });
}
