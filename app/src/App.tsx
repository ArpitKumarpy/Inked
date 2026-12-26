import React, { useCallback, useEffect, useRef, useState } from 'react';
import { INITIAL_PROJECT, SEED_PROJECTS_LIST } from './data/initialProject';
import {
  CanvasEdge,
  CanvasNode,
  ChapterNode,
  NovelProject,
  ParagraphBlock,
  ProjectBackupEntry,
  pruneProjectSaveHistory,
  SceneNode,
  syncCanvasNodesWithBible,
} from './types/novel';
import {
  analyzeBlocksNative,
  buildDefaultProjectPath,
  checkStartupInkFile,
  DomAnalyticsResult,
  exportManuscriptFile,
  getRuntimeInfo,
  importDocumentFileNativeOrWeb,
  loadDesktopSettings,
  loadProjectFromStorage,
  loadProjectsLibraryFromIDB,
  openInkFileNativeOrWeb,
  pickCustomDataDirectory,
  registerWindowCloseAutoFlush,
  resetDataDirectoryToInstalled,
  RuntimeProfile,
  saveDesktopSettings,
  saveInkFileAsNativeOrWeb,
  saveProjectsLibraryToIDB,
  saveProjectToStorage,
  writePhysicalBackupToDisk,
} from './lib/tauriBridge';
import { MesoPageWriter } from './components/MesoPageWriter';
import { ParagraphDomEditor } from './components/ParagraphDomEditor';
import { BookVisualMapper } from './components/BookVisualMapper';
import { ManuscriptTreeSidebar } from './components/ManuscriptTreeSidebar';
import { GlobalSearchModal } from './components/GlobalSearchModal';
import { BookExportModal, ExportFormatId } from './components/BookExportModal';
import { CheckpointsModal } from './components/CheckpointsModal';
import { HomeLauncherScreen } from './components/HomeLauncherScreen';
import inkedNibSvg from './assets/homepage/inked-nib.svg';
import inkedNibLightSvg from './assets/homepage/inked-nib-light.svg';
import {
  BookOpen,
  Cpu,
  Download,
  FileCode2,
  FileText,
  FolderOpen,
  HardDrive,
  Home,
  Layers,
  Minimize2,
  Moon,
  Network,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
  Redo2,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Sun,
  Target,
  Timer,
  Undo2,
} from 'lucide-react';

type WorkspaceMode = 'page' | 'paragraph' | 'book';

const MAX_UNDO_STEPS = 15; // Capped at 15 moves for low-RAM efficiency (8GB RAM target)
const PROJECTS_LIBRARY_KEY = 'inked_projects_library_v1';
const SESSION_GOAL_STORAGE_KEY = 'inked_session_word_goal_v1';
const AUTO_BACKUP_INTERVAL_MS = 15 * 60 * 1000; // Every 15 minutes

function computeDraftWords(chapters: ChapterNode[]): number {
  let count = 0;
  for (const ch of chapters) {
    for (const sc of ch.scenes) {
      for (const b of sc.blocks) {
        if (b.type === 'scene-break') continue;
        const trimmed = b.text.trim();
        if (trimmed) {
          count += trimmed.split(/\s+/).length;
        }
      }
    }
  }
  return count;
}

interface UndoSnapshot {
  chapters: ChapterNode[];
  canvasNodes: CanvasNode[];
  canvasEdges: CanvasEdge[];
}

function cloneChapters(chapters: ChapterNode[]): ChapterNode[] {
  return JSON.parse(JSON.stringify(chapters));
}

function createUndoSnap(proj: NovelProject): UndoSnapshot {
  return JSON.parse(
    JSON.stringify({
      chapters: proj.chapters,
      canvasNodes: proj.canvasNodes,
      canvasEdges: proj.canvasEdges,
    })
  );
}

// In-memory cache synchronized with desktop JSON + IndexedDB
let projectsLibraryCache: Record<string, NovelProject> | null = null;

function loadProjectsLibrary(): Record<string, NovelProject> {
  if (projectsLibraryCache && Object.keys(projectsLibraryCache).length > 0) {
    return projectsLibraryCache;
  }
  try {
    const raw = localStorage.getItem(PROJECTS_LIBRARY_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, NovelProject>;
      if (parsed && Object.keys(parsed).length > 0) {
        projectsLibraryCache = parsed;
        return parsed;
      }
    }
  } catch {
    // ignore
  }
  const seeded: Record<string, NovelProject> = {};
  SEED_PROJECTS_LIST.forEach((p) => {
    seeded[p.id] = p;
  });
  projectsLibraryCache = seeded;
  return seeded;
}

function saveToProjectsLibrary(proj: NovelProject) {
  const lib = loadProjectsLibrary();
  lib[proj.id] = proj;
  projectsLibraryCache = { ...lib };
  void saveProjectsLibraryToIDB(projectsLibraryCache);
}

export const App: React.FC = () => {
  const [showHomeScreen, setShowHomeScreen] = useState<boolean>(true);
  const [allProjects, setAllProjects] = useState<NovelProject[]>(() =>
    Object.values(loadProjectsLibrary())
  );
  const [project, setProject] = useState<NovelProject>(() => {
    const { canvasNodes: mergedNodes, bible: syncedBible } =
      syncCanvasNodesWithBible(
        INITIAL_PROJECT.canvasNodes || [],
        INITIAL_PROJECT.bible || []
      );
    return {
      ...INITIAL_PROJECT,
      canvasNodes: mergedNodes,
      bible: syncedBible,
      saveHistory: [
        {
          id: 'bak-initial',
          timestamp: new Date().toISOString(),
          label: 'Initial Project State',
          totalWords: 221,
          chapterCount: INITIAL_PROJECT.chapters.length,
          sceneCount: INITIAL_PROJECT.chapters.reduce(
            (acc, c) => acc + c.scenes.length,
            0
          ),
          chaptersSnapshot: cloneChapters(INITIAL_PROJECT.chapters),
        },
      ],
    };
  });

  const [activeWorkspace, setActiveWorkspace] = useState<WorkspaceMode>('page');
  const [activeChapterId, setActiveChapterId] = useState<string>(
    INITIAL_PROJECT.chapters[0].id
  );
  const [activeSceneId, setActiveSceneId] = useState<string>(
    INITIAL_PROJECT.chapters[0].scenes[0].id
  );
  const [externalFocusBlockId, setExternalFocusBlockId] = useState<
    string | null
  >(null);
  const [externalCanvasFocus, setExternalCanvasFocus] = useState<{
    nodeId?: string;
    subMode?: 'canvas' | 'directory';
    nonce: number;
  } | null>(null);

  const [showLeftTree, setShowLeftTree] = useState<boolean>(true);
  const [showRightInspector, setShowRightInspector] = useState<boolean>(true);

  // Global Search & Find/Replace Modal State
  const [searchModalOpen, setSearchModalOpen] = useState<boolean>(false);
  const [searchModalInitialMode, setSearchModalInitialMode] = useState<
    'search' | 'replace'
  >('search');

  const desktopSettingsHydratedRef = useRef<boolean>(false);

  // App Chrome Theme ('dark' | 'light' Warm Editorial)
  const [uiTheme, setUiTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = localStorage.getItem('inked_ui_theme_v1');
      return saved === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('theme-light', uiTheme === 'light');
    try {
      localStorage.setItem('inked_ui_theme_v1', uiTheme);
    } catch {
      // Ignore storage write errors
    }
    if (desktopSettingsHydratedRef.current) {
      void saveDesktopSettings({ uiTheme });
    }
  }, [uiTheme]);

  const toggleUiTheme = useCallback(() => {
    setUiTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  // Multi-Format Book Export Modal & File Menu State
  const [exportModalOpen, setExportModalOpen] = useState<boolean>(false);
  const [exportTargetProjectId, setExportTargetProjectId] = useState<
    string | undefined
  >(undefined);
  const [exportInitialFormat, setExportInitialFormat] = useState<
    ExportFormatId | undefined
  >(undefined);
  const [showCheckpointsModal, setShowCheckpointsModal] = useState<boolean>(false);
  const [checkpointsInitialTab, setCheckpointsInitialTab] = useState<
    'checkpoints' | 'disk' | 'scene-diff' | 'storage'
  >('checkpoints');
  const [showFileMenu, setShowFileMenu] = useState<boolean>(false);
  const [fileMenuAnchor, setFileMenuAnchor] = useState<{ left: number; top: number } | null>(null);
  const [showShortcutsModal, setShowShortcutsModal] = useState<boolean>(false);

  // Zen Fullscreen Distraction-Free Mode & Session Word Sprint Timer State
  const [isZenMode, setIsZenMode] = useState<boolean>(false);
  const [sprintDurationMins, setSprintDurationMins] = useState<number>(25);
  const [sprintSecondsLeft, setSprintSecondsLeft] = useState<number>(25 * 60);
  const [sprintRunning, setSprintRunning] = useState<boolean>(false);
  const [sprintBaselineWords, setSprintBaselineWords] = useState<number>(() =>
    computeDraftWords(INITIAL_PROJECT.chapters)
  );
  const sprintEndsAtMsRef = useRef<number | null>(null);
  const [sessionWordGoal, setSessionWordGoal] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(SESSION_GOAL_STORAGE_KEY));
      return Number.isFinite(saved) && saved >= 50 ? Math.round(saved) : 500;
    } catch {
      return 500;
    }
  });
  const [editingCustomGoal, setEditingCustomGoal] = useState<boolean>(false);
  const [customGoalDraft, setCustomGoalDraft] = useState<string>('');
  const [sessionBaselinesByProject, setSessionBaselinesByProject] = useState<
    Record<string, number>
  >(() => ({
    [INITIAL_PROJECT.id]: computeDraftWords(INITIAL_PROJECT.chapters),
  }));

  useEffect(() => {
    try {
      localStorage.setItem(SESSION_GOAL_STORAGE_KEY, String(sessionWordGoal));
    } catch {
      // Ignore storage write errors
    }
    if (desktopSettingsHydratedRef.current) {
      void saveDesktopSettings({ sessionWordGoal });
    }
  }, [sessionWordGoal]);

  const anchorTrackersForProject = useCallback(
    (targetProj: NovelProject, preserveExistingSession: boolean) => {
      const words = computeDraftWords(targetProj.chapters);
      setSessionBaselinesByProject((prev) => {
        if (preserveExistingSession && prev[targetProj.id] !== undefined) {
          return prev;
        }
        return { ...prev, [targetProj.id]: words };
      });
      sprintEndsAtMsRef.current = null;
      setSprintRunning(false);
      setSprintSecondsLeft(sprintDurationMins * 60);
      setSprintBaselineWords(words);
    },
    [sprintDurationMins]
  );

  const openExportModalForProject = useCallback(
    (targetProjId?: string, initialFmt?: ExportFormatId) => {
      setExportTargetProjectId(targetProjId ?? latestProjectRef.current.id);
      setExportInitialFormat(initialFmt);
      setExportModalOpen(true);
    },
    []
  );

  // Bounded Undo / Redo Stacks (Max 15 steps in memory)
  const [undoStack, setUndoStack] = useState<UndoSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<UndoSnapshot[]>([]);
  const lastTypingHistoryTimeRef = useRef<number>(0);

  const [runtimeProfile, setRuntimeProfile] = useState<RuntimeProfile | null>(
    null
  );
  const [sceneAnalytics, setSceneAnalytics] =
    useState<DomAnalyticsResult | null>(null);
  const [bookAnalytics, setBookAnalytics] =
    useState<DomAnalyticsResult | null>(null);
  const [saveStatus, setSaveStatus] = useState<string>('Loaded initial project');
  const [autosaveState, setAutosaveState] = useState<'saved' | 'saving' | 'error'>('saved');
  const [lastSavedTimeLabel, setLastSavedTimeLabel] = useState<string>('');
  const hasMountedAutosaveRef = useRef<boolean>(false);
  const [savedProjectsList, setSavedProjectsList] = useState<
    { id: string; title: string; author: string; lastSavedAt: string }[]
  >([]);

  const latestProjectRef = useRef<NovelProject>(project);
  latestProjectRef.current = project;
  const lastBackupModifiedAtRef = useRef<string>(project.lastSavedAt);

  const refreshSavedProjectsList = useCallback((currentProj: NovelProject) => {
    saveToProjectsLibrary(currentProj);
    const lib = loadProjectsLibrary();
    const fullProjects = Object.values(lib);
    setAllProjects(fullProjects);
    const list = fullProjects.map((p) => ({
      id: p.id,
      title: p.title,
      author: p.author,
      lastSavedAt: p.lastSavedAt,
    }));
    setSavedProjectsList(list);
  }, []);

  // Load persisted project + desktop library + settings + startup .ink file + runtime profile
  useEffect(() => {
    (async () => {
      const profile = await getRuntimeInfo();
      setRuntimeProfile(profile);

      const settings = await loadDesktopSettings();
      if (settings.uiTheme === 'light' || settings.uiTheme === 'dark') {
        setUiTheme(settings.uiTheme);
      }
      if (
        typeof settings.sessionWordGoal === 'number' &&
        settings.sessionWordGoal >= 50
      ) {
        setSessionWordGoal(Math.round(settings.sessionWordGoal));
      }
      desktopSettingsHydratedRef.current = true;

      const diskOrIdbLib = await loadProjectsLibraryFromIDB(SEED_PROJECTS_LIST);
      projectsLibraryCache = diskOrIdbLib;
      setAllProjects(Object.values(diskOrIdbLib));

      // 1. Check if launched by double-clicking a .ink file on disk
      const cliOpened = await checkStartupInkFile();
      if (cliOpened && cliOpened.chapters?.length > 0) {
        const hydrated: NovelProject = {
          ...cliOpened,
          id: cliOpened.id || `proj-${Date.now()}`,
          saveHistory: cliOpened.saveHistory || [],
        };
        setProject(hydrated);
        anchorTrackersForProject(hydrated, false);
        setActiveChapterId(hydrated.chapters[0].id);
        if (hydrated.chapters[0].scenes[0]) {
          setActiveSceneId(hydrated.chapters[0].scenes[0].id);
        }
        setShowHomeScreen(false);
        refreshSavedProjectsList(hydrated);
        setSaveStatus(`Opened ${hydrated.filePath || hydrated.title}`);
        return;
      }

      // 2. Otherwise load last active project from desktop disk / IndexedDB
      const loaded = await loadProjectFromStorage();
      if (loaded && loaded.chapters?.length > 0) {
        const hydrated = {
          ...loaded,
          saveHistory: loaded.saveHistory || [],
        };
        setProject(hydrated);
        anchorTrackersForProject(hydrated, false);
        setActiveChapterId(hydrated.chapters[0].id);
        if (hydrated.chapters[0].scenes[0]) {
          setActiveSceneId(hydrated.chapters[0].scenes[0].id);
        }
        refreshSavedProjectsList(hydrated);
        setSaveStatus(
          profile.isNativeTauri
            ? `Loaded from ${profile.saves_dir}`
            : 'Restored from IndexedDB / .ink file'
        );
      } else {
        refreshSavedProjectsList(INITIAL_PROJECT);
      }
    })();
  }, [refreshSavedProjectsList, anchorTrackersForProject]);

  const handleChangeDataDirectory = useCallback(async () => {
    const nextProfile = await pickCustomDataDirectory();
    if (!nextProfile) return;
    setRuntimeProfile(nextProfile);
    const updatedLib = await loadProjectsLibraryFromIDB(SEED_PROJECTS_LIST);
    projectsLibraryCache = updatedLib;
    setAllProjects(Object.values(updatedLib));
    setSaveStatus(`Storage folder changed -> ${nextProfile.data_dir}`);
  }, []);

  const handleResetDataDirectory = useCallback(async () => {
    const nextProfile = await resetDataDirectoryToInstalled();
    if (!nextProfile) return;
    setRuntimeProfile(nextProfile);
    const updatedLib = await loadProjectsLibraryFromIDB(SEED_PROJECTS_LIST);
    projectsLibraryCache = updatedLib;
    setAllProjects(Object.values(updatedLib));
    setSaveStatus(`Storage folder reset -> ${nextProfile.data_dir}`);
  }, []);

  // Window Close Auto-Flush & Crash Recovery Guard (Tauri onCloseRequested + beforeunload)
  useEffect(() => {
    const cleanup = registerWindowCloseAutoFlush(
      () => latestProjectRef.current,
      (latestProj) => {
        saveToProjectsLibrary(latestProj);
      }
    );
    return cleanup;
  }, []);

  // Resolve active chapter & scene safely
  const activeChapter: ChapterNode =
    project.chapters.find((c) => c.id === activeChapterId) ||
    project.chapters[0];
  const activeScene: SceneNode =
    activeChapter.scenes.find((s) => s.id === activeSceneId) ||
    activeChapter.scenes[0];

  // Push current project state onto bounded Undo Stack (max 15 moves)
  const recordUndoSnapshot = useCallback(
    (currentProj: NovelProject, immediate: boolean) => {
      const now = Date.now();
      if (!immediate && now - lastTypingHistoryTimeRef.current < 650) {
        return;
      }
      lastTypingHistoryTimeRef.current = now;
      const snap = createUndoSnap(currentProj);
      setUndoStack((prev) => [...prev.slice(-(MAX_UNDO_STEPS - 1)), snap]);
      setRedoStack([]);
    },
    []
  );

  // Undo (Ctrl+Z)
  const handleUndo = useCallback(() => {
    setUndoStack((prevUndo) => {
      if (prevUndo.length === 0) return prevUndo;
      const previousSnap = prevUndo[prevUndo.length - 1];
      const nextUndo = prevUndo.slice(0, -1);

      setProject((currProj) => {
        setRedoStack((prevRedo) => [
          ...prevRedo.slice(-(MAX_UNDO_STEPS - 1)),
          createUndoSnap(currProj),
        ]);
        return {
          ...currProj,
          lastSavedAt: new Date().toISOString(),
          chapters: previousSnap.chapters,
          canvasNodes: previousSnap.canvasNodes,
          canvasEdges: previousSnap.canvasEdges,
        };
      });
      setSaveStatus('Undid last action (Ctrl+Z)');
      return nextUndo;
    });
  }, []);

  // Redo (Ctrl+Y / Ctrl+Shift+Z)
  const handleRedo = useCallback(() => {
    setRedoStack((prevRedo) => {
      if (prevRedo.length === 0) return prevRedo;
      const nextSnap = prevRedo[prevRedo.length - 1];
      const remainingRedo = prevRedo.slice(0, -1);

      setProject((currProj) => {
        setUndoStack((prevUndo) => [
          ...prevUndo.slice(-(MAX_UNDO_STEPS - 1)),
          createUndoSnap(currProj),
        ]);
        return {
          ...currProj,
          lastSavedAt: new Date().toISOString(),
          chapters: nextSnap.chapters,
          canvasNodes: nextSnap.canvasNodes,
          canvasEdges: nextSnap.canvasEdges,
        };
      });
      setSaveStatus('Redid action (Ctrl+Y)');
      return remainingRedo;
    });
  }, []);

  /**
   * Creates a timestamped backup entry by Date & Time, saves to storage/disk,
   * and writes a physical timestamped .ink file into the `backups/` directory.
   */
  const createTimestampedBackup = useCallback(
    async (label: string) => {
      const curr = latestProjectRef.current;
      let totalWords = 0;
      let sceneCount = 0;
      curr.chapters.forEach((ch) => {
        sceneCount += ch.scenes.length;
        ch.scenes.forEach((sc) => {
          sc.blocks.forEach((b) => {
            totalWords += b.text.trim() ? b.text.trim().split(/\s+/).length : 0;
          });
        });
      });

      const nowIso = new Date().toISOString();
      const diskMeta = await writePhysicalBackupToDisk(curr, label);

      const newEntry: ProjectBackupEntry = {
        id: `bak-${Date.now()}`,
        timestamp: nowIso,
        label,
        totalWords,
        chapterCount: curr.chapters.length,
        sceneCount,
        chaptersSnapshot: cloneChapters(curr.chapters),
        diskPath: diskMeta.full_path,
      };

      const nextProject: NovelProject = {
        ...curr,
        lastSavedAt: nowIso,
        saveHistory: pruneProjectSaveHistory(
          [newEntry, ...(curr.saveHistory || [])],
          5
        ),
      };

      lastBackupModifiedAtRef.current = nowIso;
      setProject(nextProject);
      const savedPath = await saveProjectToStorage(nextProject);
      refreshSavedProjectsList(nextProject);
      setSaveStatus(
        `Saved + Disk Backup [${new Date(nowIso).toLocaleTimeString()}] → ${diskMeta.filename || savedPath.split(/[\\/]/).pop()
        }`
      );
    },
    [refreshSavedProjectsList]
  );

  // Automatic 15-Minute Physical Disk Backup Timer
  useEffect(() => {
    const interval = setInterval(() => {
      const curr = latestProjectRef.current;
      if (curr && curr.lastSavedAt !== lastBackupModifiedAtRef.current) {
        void createTimestampedBackup('Auto-Backup (15m)');
      }
    }, AUTO_BACKUP_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [createTimestampedBackup]);

  const handleSaveAsInkFile = useCallback(async () => {
    const curr = latestProjectRef.current;
    const chosenPath = await saveInkFileAsNativeOrWeb(curr);
    if (chosenPath) {
      const updated: NovelProject = {
        ...curr,
        filePath: chosenPath,
        lastSavedAt: new Date().toISOString(),
      };
      setProject(updated);
      refreshSavedProjectsList(updated);
      setSaveStatus(`Saved .ink As → ${chosenPath}`);
    }
  }, [refreshSavedProjectsList]);

  const handleOpenInkFileDialog = useCallback(async () => {
    const opened = await openInkFileNativeOrWeb();
    if (opened && opened.chapters?.length > 0) {
      saveToProjectsLibrary(latestProjectRef.current);
      const hydrated: NovelProject = {
        ...opened,
        id: opened.id || `proj-${Date.now()}`,
        saveHistory: opened.saveHistory || [],
      };
      setUndoStack([]);
      setRedoStack([]);
      setProject(hydrated);
      anchorTrackersForProject(hydrated, false);
      setActiveChapterId(hydrated.chapters[0].id);
      setActiveSceneId(hydrated.chapters[0].scenes[0]?.id || '');
      setShowHomeScreen(false);
      await saveProjectToStorage(hydrated);
      refreshSavedProjectsList(hydrated);
      setSaveStatus(`Opened "${hydrated.title}" (${hydrated.filePath || '.ink'})`);
    }
  }, [refreshSavedProjectsList, anchorTrackersForProject]);

  // Global Keyboard Shortcut Listener for Ctrl+Z, Ctrl+Y, Ctrl+S, Ctrl+Shift+S, Ctrl+O, Ctrl+P, Ctrl+K, Ctrl+F, Ctrl+E, Alt+Z
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        setIsZenMode((prev) => {
          const next = !prev;
          if (next) setActiveWorkspace('page');
          return next;
        });
        return;
      }
      if (e.key === 'Escape') {
        if (showShortcutsModal) {
          setShowShortcutsModal(false);
          return;
        }
        if (isZenMode) {
          setIsZenMode(false);
          return;
        }
      }
      if (e.ctrlKey || e.metaKey) {
        const key = e.key.toLowerCase();
        if (key === '/' || (e.code === 'Slash' && !e.altKey)) {
          e.preventDefault();
          setShowShortcutsModal((v) => !v);
          return;
        }
        if (e.code === 'Backslash' || e.key === '\\' || e.key === '|') {
          e.preventDefault();
          if (e.shiftKey) {
            setShowRightInspector((v) => !v);
          } else {
            setShowLeftTree((v) => !v);
          }
          return;
        }
        if (key === 's') {
          e.preventDefault();
          if (e.shiftKey) {
            void handleSaveAsInkFile();
          } else {
            void createTimestampedBackup('Saved Checkpoint (Ctrl+S)');
          }
          return;
        }
        if (key === 'o') {
          e.preventDefault();
          void handleOpenInkFileDialog();
          return;
        }
        if (key === 'p' || key === 'k') {
          e.preventDefault();
          setSearchModalInitialMode('search');
          setSearchModalOpen(true);
          return;
        }
        if (key === 'f') {
          e.preventDefault();
          setSearchModalInitialMode('replace');
          setSearchModalOpen(true);
          return;
        }
        if (key === 'e') {
          e.preventDefault();
          openExportModalForProject();
          return;
        }
        if (key === 'b' && e.shiftKey) {
          e.preventDefault();
          setShowCheckpointsModal(true);
          return;
        }
        if (key === 'z' && !e.shiftKey) {
          e.preventDefault();
          handleUndo();
        } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
          e.preventDefault();
          handleRedo();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleUndo,
    handleRedo,
    isZenMode,
    showShortcutsModal,
    createTimestampedBackup,
    handleSaveAsInkFile,
    handleOpenInkFileDialog,
    openExportModalForProject,
  ]);

  // Wall-clock accurate Sprint Countdown Timer Effect (resilient to WebView throttling)
  useEffect(() => {
    if (!sprintRunning) return;
    if (!sprintEndsAtMsRef.current) {
      sprintEndsAtMsRef.current = Date.now() + sprintSecondsLeft * 1000;
    }
    const tick = () => {
      if (!sprintEndsAtMsRef.current) return;
      const remaining = Math.max(
        0,
        Math.ceil((sprintEndsAtMsRef.current - Date.now()) / 1000)
      );
      setSprintSecondsLeft(remaining);
      if (remaining <= 0) {
        sprintEndsAtMsRef.current = null;
        setSprintRunning(false);
        setSaveStatus('Sprint finished! Great writing session.');
      }
    };
    tick();
    const interval = setInterval(tick, 250);
    return () => clearInterval(interval);
  }, [sprintRunning]);

  // Debounced autosave (300ms) + Native Rust DOM Analytics calculation
  useEffect(() => {
    if (hasMountedAutosaveRef.current) {
      setAutosaveState('saving');
    } else {
      hasMountedAutosaveRef.current = true;
    }

    const timer = setTimeout(async () => {
      try {
        const savedTarget = await saveProjectToStorage(project);
        refreshSavedProjectsList(project);
        const timeStr = new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
        });
        setLastSavedTimeLabel(timeStr);
        setAutosaveState('saved');
        setSaveStatus(`Autosaved (${timeStr}) → ${savedTarget.split(/[\\/]/).pop()}`);
      } catch {
        setAutosaveState('error');
        setSaveStatus('Autosave failed — use Ctrl+S to save manually');
      }
    }, 300);

    analyzeBlocksNative(activeScene.blocks).then(setSceneAnalytics);

    const allBookBlocks: ParagraphBlock[] = [];
    project.chapters.forEach((ch) =>
      ch.scenes.forEach((sc) => allBookBlocks.push(...sc.blocks))
    );
    analyzeBlocksNative(allBookBlocks).then((res) => {
      setBookAnalytics(res);
    });

    return () => clearTimeout(timer);
  }, [project, activeScene, refreshSavedProjectsList]);

  const updateActiveScene = (
    updatedScene: SceneNode,
    immediateHistory = false
  ) => {
    recordUndoSnapshot(project, immediateHistory);
    setProject((prev) => ({
      ...prev,
      lastSavedAt: new Date().toISOString(),
      chapters: prev.chapters.map((ch) =>
        ch.id !== activeChapter.id
          ? ch
          : {
            ...ch,
            scenes: ch.scenes.map((sc) =>
              sc.id === activeScene.id ? updatedScene : sc
            ),
          }
      ),
    }));
  };

  const handleRestoreProjectBackup = (entry: ProjectBackupEntry) => {
    recordUndoSnapshot(project, true);
    const restoredChapters = cloneChapters(entry.chaptersSnapshot);
    setProject((prev) => ({
      ...prev,
      lastSavedAt: new Date().toISOString(),
      chapters: restoredChapters,
    }));
    if (restoredChapters[0]) {
      setActiveChapterId(restoredChapters[0].id);
      if (restoredChapters[0].scenes[0]) {
        setActiveSceneId(restoredChapters[0].scenes[0].id);
      }
    }
    setSaveStatus(
      `Restored backup from ${new Date(entry.timestamp).toLocaleString()}`
    );
  };

  const handleExportBackupFile = async (entry: ProjectBackupEntry) => {
    const safeTimestamp = entry.timestamp
      .replace(/[:.]/g, '-')
      .replace('T', '_')
      .slice(0, 19);
    const filename = `${project.title
      .toLowerCase()
      .replace(/\s+/g, '_')}_backup_${safeTimestamp}.ink`;
    const backupPayload: NovelProject = {
      ...project,
      lastSavedAt: entry.timestamp,
      chapters: entry.chaptersSnapshot,
    };
    const path = await exportManuscriptFile(
      filename,
      JSON.stringify(backupPayload, null, 2),
      { askSaveAs: true }
    );
    if (path) {
      setSaveStatus(`Exported timestamped backup → ${path}`);
    }
  };

  const handleCreateNewProject = async (
    title: string,
    author: string,
    genre: string,
    customFilePath?: string,
    targetWordCount?: number
  ) => {
    saveToProjectsLibrary(project);
    const nowIso = new Date().toISOString();
    const firstSceneId = `sc-${Date.now()}`;
    const firstChapterId = `ch-${Date.now()}`;
    const slug =
      title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'untitled-novel';
    const initialCh: ChapterNode[] = [
      {
        id: firstChapterId,
        title: 'Chapter 1: Opening',
        act: 1,
        scenes: [
          {
            id: firstSceneId,
            title: 'Scene 1: Beginning',
            synopsis: 'Opening scene of the novel...',
            status: 'Drafted',
            wordCountGoal: 350,
            blocks: [
              {
                id: `blk-${Date.now()}`,
                type: 'narration',
                text: 'Start writing your new novel on this page...',
                paragraphGroupId: `pgrp-${Date.now()}`,
                tension: 2,
              },
            ],
            snapshots: [],
          },
        ],
      },
    ];

    const freshProject: NovelProject = {
      id: `proj-${Date.now()}`,
      title,
      author,
      genre,
      filePath:
        customFilePath || buildDefaultProjectPath(slug, runtimeProfile),
      targetWordCount: targetWordCount || 50000,
      lastSavedAt: nowIso,
      chapters: initialCh,
      canvasNodes: [
        {
          id: `node-${Date.now()}`,
          title: 'Opening Beat',
          category: 'plot',
          summary: 'First plot beat of the novel.',
          x: 100,
          y: 100,
          linkedSceneId: firstSceneId,
          act: 1,
        },
      ],
      canvasEdges: [],
      bible: [],
      pageConfig: project.pageConfig,
      saveHistory: [
        {
          id: `bak-${Date.now()}`,
          timestamp: nowIso,
          label: 'Created Project',
          totalWords: 8,
          chapterCount: 1,
          sceneCount: 1,
          chaptersSnapshot: cloneChapters(initialCh),
        },
      ],
    };

    setUndoStack([]);
    setRedoStack([]);
    setProject(freshProject);
    anchorTrackersForProject(freshProject, false);
    setActiveChapterId(firstChapterId);
    setActiveSceneId(firstSceneId);
    setActiveWorkspace('page');
    setShowHomeScreen(false);
    await saveProjectToStorage(freshProject);
    refreshSavedProjectsList(freshProject);
    setSaveStatus(`Created new project "${title}"`);
  };

  const handleSwitchProject = async (
    targetProjectId: string,
    targetWorkspace?: WorkspaceMode
  ) => {
    saveToProjectsLibrary(project);
    const lib = loadProjectsLibrary();
    const found = lib[targetProjectId];
    if (!found || !found.chapters?.[0]) return;
    setUndoStack([]);
    setRedoStack([]);
    const { canvasNodes: mergedNodes, bible: syncedBible } =
      syncCanvasNodesWithBible(
        found.canvasNodes || [],
        found.bible || []
      );
    const hydratedProject = {
      ...found,
      canvasNodes: mergedNodes,
      bible: syncedBible,
    };
    setProject(hydratedProject);
    anchorTrackersForProject(hydratedProject, true);
    setActiveChapterId(hydratedProject.chapters[0].id);
    setActiveSceneId(hydratedProject.chapters[0].scenes[0]?.id || '');
    if (targetWorkspace) {
      setActiveWorkspace(targetWorkspace);
    }
    setShowHomeScreen(false);
    await saveProjectToStorage(hydratedProject);
    refreshSavedProjectsList(hydratedProject);
    setSaveStatus(`Opened "${found.title}"`);
  };

  const handleDuplicateProject = async (sourceProjectId: string) => {
    saveToProjectsLibrary(project);
    const lib = loadProjectsLibrary();
    const source = lib[sourceProjectId];
    if (!source) return;
    const nowIso = new Date().toISOString();
    const cloned: NovelProject = JSON.parse(JSON.stringify(source));
    cloned.id = `proj-${Date.now()}`;
    cloned.title = `${source.title} (Copy)`;
    cloned.lastSavedAt = nowIso;
    const slug = cloned.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    cloned.filePath = buildDefaultProjectPath(slug, runtimeProfile);
    saveToProjectsLibrary(cloned);
    refreshSavedProjectsList(project);
    setSaveStatus(`Cloned project "${cloned.title}"`);
  };

  const handleDeleteProject = (targetProjectId: string) => {
    const lib = loadProjectsLibrary();
    if (Object.keys(lib).length <= 1) return;
    delete lib[targetProjectId];
    projectsLibraryCache = { ...lib };
    void saveProjectsLibraryToIDB(projectsLibraryCache);
    const remaining = Object.values(lib);
    setAllProjects(remaining);
    setSavedProjectsList(
      remaining.map((p) => ({
        id: p.id,
        title: p.title,
        author: p.author,
        lastSavedAt: p.lastSavedAt,
      }))
    );
    if (project.id === targetProjectId && remaining[0]) {
      setProject(remaining[0]);
      setActiveChapterId(remaining[0].chapters[0]?.id || '');
      setActiveSceneId(remaining[0].chapters[0]?.scenes[0]?.id || '');
    }
  };

  const handleResetDemoLibrary = () => {
    const lib = loadProjectsLibrary();
    SEED_PROJECTS_LIST.forEach((seed) => {
      lib[seed.id] = seed;
    });
    projectsLibraryCache = { ...lib };
    void saveProjectsLibraryToIDB(projectsLibraryCache);
    refreshSavedProjectsList(project);
    setSaveStatus('Restored sample manuscripts to Home library');
  };

  const handleImportProjectFile = async (imported: NovelProject) => {
    saveToProjectsLibrary(project);
    const hydrated: NovelProject = {
      ...imported,
      id: imported.id || `proj-${Date.now()}`,
      saveHistory: imported.saveHistory || [],
    };
    setUndoStack([]);
    setRedoStack([]);
    setProject(hydrated);
    anchorTrackersForProject(hydrated, false);
    if (hydrated.chapters[0]) {
      setActiveChapterId(hydrated.chapters[0].id);
      setActiveSceneId(hydrated.chapters[0].scenes[0]?.id || '');
    }
    setShowHomeScreen(false);
    await saveProjectToStorage(hydrated);
    refreshSavedProjectsList(hydrated);
    setSaveStatus(
      hydrated.importedFromRawDoc
        ? `Imported raw .doc/.docx "${hydrated.title}" (Paragraphs only · No Micro/Bible/POVs)`
        : `Opened "${hydrated.title}" from .ink file`
    );
  };

  const addChapter = () => {
    recordUndoSnapshot(project, true);
    const num = project.chapters.length + 1;
    const newScene: SceneNode = {
      id: `sc-${Date.now()}`,
      title: `Scene 1: Untold Beat`,
      synopsis: 'New scene synopsis...',
      status: 'Planned',
      povCharacterId: project.bible[0]?.id,
      wordCountGoal: 300,
      blocks: [
        {
          id: `blk-${Date.now()}`,
          type: 'narration',
          text: 'Begin drafting the first paragraph of this scene...',
          paragraphGroupId: `pgrp-${Date.now()}`,
          povCharacterId: project.bible[0]?.id,
          tension: 2,
        },
      ],
      snapshots: [],
    };
    const newChapter: ChapterNode = {
      id: `ch-${Date.now()}`,
      title: `Chapter ${num}: New Chapter`,
      act: num <= 2 ? 1 : num <= 4 ? 2 : 3,
      scenes: [newScene],
    };

    setProject((prev) => ({
      ...prev,
      chapters: [...prev.chapters, newChapter],
    }));
    setActiveChapterId(newChapter.id);
    setActiveSceneId(newScene.id);
  };

  const addSceneToChapter = (chapterId: string) => {
    recordUndoSnapshot(project, true);
    const targetChapter = project.chapters.find((c) => c.id === chapterId);
    if (!targetChapter) return;
    const nextNum = targetChapter.scenes.length + 1;
    const newScene: SceneNode = {
      id: `sc-${Date.now()}`,
      title: `Scene ${nextNum}: New Scene`,
      synopsis: 'Describe the conflict or discovery in this scene...',
      status: 'Planned',
      povCharacterId: project.bible[0]?.id,
      wordCountGoal: 300,
      blocks: [
        {
          id: `blk-${Date.now()}`,
          type: 'narration',
          text: 'Write the opening paragraph here...',
          paragraphGroupId: `pgrp-${Date.now()}`,
          povCharacterId: project.bible[0]?.id,
          tension: 2,
        },
      ],
      snapshots: [],
    };

    setProject((prev) => ({
      ...prev,
      chapters: prev.chapters.map((ch) =>
        ch.id === chapterId
          ? { ...ch, scenes: [...ch.scenes, newScene] }
          : ch
      ),
    }));
    setActiveChapterId(chapterId);
    setActiveSceneId(newScene.id);
  };

  const handleJumpToScene = (
    chapterId: string,
    sceneId: string,
    blockId?: string
  ) => {
    setActiveChapterId(chapterId);
    setActiveSceneId(sceneId);
    if (blockId) {
      setExternalFocusBlockId(blockId);
    }
    if (activeWorkspace === 'book') {
      setActiveWorkspace('page');
    }
  };

  const handleResetDemoProject = async () => {
    recordUndoSnapshot(project, true);
    const resetState: NovelProject = {
      ...INITIAL_PROJECT,
      saveHistory: project.saveHistory || [],
    };
    setProject(resetState);
    anchorTrackersForProject(resetState, false);
    setActiveChapterId(INITIAL_PROJECT.chapters[0].id);
    setActiveSceneId(INITIAL_PROJECT.chapters[0].scenes[0].id);
    await saveProjectToStorage(resetState);
    setSaveStatus('Reset to default demo project');
  };

  const totalDomNodes = project.chapters.reduce(
    (sum, ch) =>
      sum +
      1 +
      ch.scenes.reduce((sSum, sc) => sSum + 1 + sc.blocks.length, 0),
    0
  );

  // Synchronous live word tracking + Sprint & Session Word Goal Metrics
  const currentBookWords = computeDraftWords(project.chapters);
  const activeSessionStartWords =
    sessionBaselinesByProject[project.id] ?? currentBookWords;
  const sessionWordsWritten = Math.max(
    0,
    currentBookWords - activeSessionStartWords
  );
  const sessionGoalReached = sessionWordsWritten >= sessionWordGoal;
  const sessionGoalPercent = Math.min(
    100,
    Math.round((sessionWordsWritten / Math.max(1, sessionWordGoal)) * 100)
  );
  const sprintTotalSeconds = sprintDurationMins * 60;
  const sprintElapsedSeconds = Math.max(
    0,
    sprintTotalSeconds - sprintSecondsLeft
  );
  const sprintWordsWritten = Math.max(
    0,
    currentBookWords - sprintBaselineWords
  );
  const sprintWpm =
    sprintElapsedSeconds > 0 && sprintWordsWritten > 0
      ? Math.round(
        sprintWordsWritten / Math.max(5 / 60, sprintElapsedSeconds / 60)
      )
      : 0;
  const sprintTimePercent = Math.min(
    100,
    Math.round((sprintElapsedSeconds / Math.max(1, sprintTotalSeconds)) * 100)
  );

  const exportAvailableProjects = allProjects.some((p) => p.id === project.id)
    ? allProjects.map((p) => (p.id === project.id ? project : p))
    : [project, ...allProjects];

  const formatTimerMMSS = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const toggleSprintTimer = () => {
    if (!sprintRunning) {
      let nextRemaining = sprintSecondsLeft;
      if (
        sprintSecondsLeft === sprintDurationMins * 60 ||
        sprintSecondsLeft === 0
      ) {
        setSprintBaselineWords(currentBookWords);
        if (sprintSecondsLeft === 0) {
          nextRemaining = sprintDurationMins * 60;
          setSprintSecondsLeft(nextRemaining);
        }
      }
      sprintEndsAtMsRef.current = Date.now() + nextRemaining * 1000;
      setSprintRunning(true);
    } else {
      if (sprintEndsAtMsRef.current) {
        const remaining = Math.max(
          0,
          Math.ceil((sprintEndsAtMsRef.current - Date.now()) / 1000)
        );
        setSprintSecondsLeft(remaining);
      }
      sprintEndsAtMsRef.current = null;
      setSprintRunning(false);
    }
  };

  const resetSprintTimer = (mins = sprintDurationMins) => {
    sprintEndsAtMsRef.current = null;
    setSprintRunning(false);
    setSprintDurationMins(mins);
    setSprintSecondsLeft(mins * 60);
    setSprintBaselineWords(currentBookWords);
  };

  const resetSessionGoalBaseline = () => {
    setSessionBaselinesByProject((prev) => ({
      ...prev,
      [project.id]: currentBookWords,
    }));
    setSaveStatus('Session goal baseline reset to 0w');
  };

  if (showHomeScreen) {
    return (
      <>
        <BookExportModal
          isOpen={exportModalOpen}
          project={project}
          availableProjects={exportAvailableProjects}
          initialProjectId={exportTargetProjectId}
          initialFormat={exportInitialFormat}
          activeChapterId={activeChapter.id}
          onClose={() => setExportModalOpen(false)}
          onImportProjectFile={handleImportProjectFile}
          onExportComplete={(msg) => setSaveStatus(msg)}
        />
        <CheckpointsModal
          isOpen={showCheckpointsModal}
          initialTab={checkpointsInitialTab}
          onClose={() => setShowCheckpointsModal(false)}
          saveHistory={project.saveHistory || []}
          activeScene={activeScene}
          runtimeProfile={runtimeProfile}
          onChangeDataDirectory={handleChangeDataDirectory}
          onResetDataDirectory={handleResetDataDirectory}
          onUpdateActiveScene={updateActiveScene}
          onCreateProjectBackup={createTimestampedBackup}
          onRestoreProjectBackup={handleRestoreProjectBackup}
          onRestoreFullProjectFromDiskBackup={(loaded) =>
            void handleImportProjectFile(loaded)
          }
          onExportBackupFile={handleExportBackupFile}
        />
        <HomeLauncherScreen
          projects={exportAvailableProjects}
          activeProjectId={project.id}
          runtimeProfile={runtimeProfile}
          uiTheme={uiTheme}
          onToggleUiTheme={toggleUiTheme}
          onChangeDataDirectory={handleChangeDataDirectory}
          onResetDataDirectory={handleResetDataDirectory}
          onOpenStorageAndLogs={() => {
            setCheckpointsInitialTab('storage');
            setShowCheckpointsModal(true);
          }}
          onOpenProject={(projId, ws) => {
            if (ws === 'directory') {
              void handleSwitchProject(projId, 'book');
              setExternalCanvasFocus({
                subMode: 'directory',
                nonce: Date.now(),
              });
            } else {
              void handleSwitchProject(projId, ws);
              if (ws === 'book') {
                setExternalCanvasFocus({
                  subMode: 'canvas',
                  nonce: Date.now(),
                });
              }
            }
          }}
          onContinueLastProject={() => setShowHomeScreen(false)}
          onCreateNewProject={(title, author, genre, filePath, targetWords) =>
            handleCreateNewProject(title, author, genre, filePath, targetWords)
          }
          onDuplicateProject={handleDuplicateProject}
          onDeleteProject={handleDeleteProject}
          onImportProjectFile={handleImportProjectFile}
          onOpenExportPublisher={(targetProjId, initialFmt) =>
            openExportModalForProject(targetProjId, initialFmt)
          }
          onResetDemoLibrary={handleResetDemoLibrary}
        />
      </>
    );
  }

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-zinc-950 text-zinc-100 font-sans">
      {/* GLOBAL OMNI-SEARCH (Ctrl+P) & FIND/REPLACE (Ctrl+F) MODAL */}
      <GlobalSearchModal
        isOpen={searchModalOpen}
        initialMode={searchModalInitialMode}
        project={project}
        activeSceneId={activeScene.id}
        onClose={() => setSearchModalOpen(false)}
        onJumpToSceneBlock={(chId, scId, blkId) =>
          handleJumpToScene(chId, scId, blkId)
        }
        onJumpToCanvasNode={(nodeId) => {
          setActiveWorkspace('book');
          setExternalCanvasFocus({
            nodeId,
            subMode: 'canvas',
            nonce: Date.now(),
          });
        }}
        onJumpToBible={(entryId) => {
          setActiveWorkspace('book');
          setExternalCanvasFocus({
            nodeId: entryId,
            subMode: 'directory',
            nonce: Date.now(),
          });
        }}
        onUpdateChaptersWithUndo={(nextChapters, msg) => {
          recordUndoSnapshot(project, true);
          setProject((prev) => ({
            ...prev,
            lastSavedAt: new Date().toISOString(),
            chapters: nextChapters,
          }));
          setSaveStatus(msg);
        }}
      />

      {/* MULTI-FORMAT BOOK EXPORT & PUBLISHING MODAL (Ctrl+E) */}
      <BookExportModal
        isOpen={exportModalOpen}
        project={project}
        availableProjects={exportAvailableProjects}
        initialProjectId={exportTargetProjectId}
        initialFormat={exportInitialFormat}
        activeChapterId={activeChapter.id}
        onClose={() => setExportModalOpen(false)}
        onImportProjectFile={handleImportProjectFile}
        onExportComplete={(msg) => setSaveStatus(msg)}
      />

      {/* DEDICATED CHECKPOINTS, HISTORY, STORAGE & LOGS MODAL (Ctrl+Shift+B) */}
      <CheckpointsModal
        isOpen={showCheckpointsModal}
        initialTab={checkpointsInitialTab}
        onClose={() => setShowCheckpointsModal(false)}
        saveHistory={project.saveHistory || []}
        activeScene={activeScene}
        runtimeProfile={runtimeProfile}
        onChangeDataDirectory={handleChangeDataDirectory}
        onResetDataDirectory={handleResetDataDirectory}
        onUpdateActiveScene={updateActiveScene}
        onCreateProjectBackup={createTimestampedBackup}
        onRestoreProjectBackup={handleRestoreProjectBackup}
        onRestoreFullProjectFromDiskBackup={(loaded) =>
          void handleImportProjectFile(loaded)
        }
        onExportBackupFile={handleExportBackupFile}
      />

      {/* KEYBOARD SHORTCUTS QUICK REFERENCE MODAL (Ctrl+/) */}
      {showShortcutsModal && (
        <div
          className="fixed inset-0 z-[100] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowShortcutsModal(false);
          }}
        >
          <div className="w-full max-w-xl bg-zinc-900 border border-zinc-700 rounded-lg shadow-2xl overflow-hidden text-xs text-zinc-200">
            <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-800 bg-zinc-950/60">
              <div>
                <h2 className="text-sm font-semibold text-zinc-100">
                  Keyboard Shortcuts
                </h2>
                <p className="text-[11px] text-zinc-400">
                  Desktop navigation, formatting, zoom, and workspace controls
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowShortcutsModal(false)}
                className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[11px] text-zinc-300"
              >
                Esc
              </button>
            </div>

            <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4 max-h-[70vh] overflow-y-auto toolbar-blue-scrollbar">
              {[
                {
                  group: 'File & History',
                  items: [
                    ['Ctrl + S', 'Save .ink & Checkpoint'],
                    ['Ctrl + Shift + S', 'Save .ink As (Choose Folder)'],
                    ['Ctrl + O', 'Open .ink File'],
                    ['Ctrl + E', 'Export / Publish Book'],
                    ['Ctrl + Shift + B', 'Checkpoints, Diffs & Storage'],
                    ['Ctrl + Z / Ctrl + Y', 'Undo / Redo'],
                  ],
                },
                {
                  group: 'View & Panels',
                  items: [
                    ['Alt + Z', 'Toggle Zen Focus Mode'],
                    ['Ctrl + \\', 'Toggle Left Manuscript Sidebar'],
                    ['Ctrl + Shift + \\', 'Toggle Right Studio Inspector'],
                    ['Ctrl + + / Ctrl + −', 'Zoom Page In / Out'],
                    ['Ctrl + 0', 'Reset Page Zoom (100%)'],
                    ['Ctrl + /', 'Toggle This Shortcuts Guide'],
                  ],
                },
                {
                  group: 'Writing & Formatting',
                  items: [
                    ['Ctrl + B / I / U', 'Bold / Italic / Underline'],
                    ['Ctrl + C / X / V', 'Copy / Cut / Paste Text & Images'],
                    ['Delete', 'Remove Selected Image'],
                    ['Alt + -', 'Insert Em-Dash (—)'],
                    ['Alt + .', 'Insert Ellipsis (…)'],
                  ],
                },
                {
                  group: 'Search & Navigation',
                  items: [
                    ['Ctrl + P / Ctrl + K', 'Global Omni-Search'],
                    ['Ctrl + F', 'Find & Replace in Manuscript'],
                    ['@ / #', 'Insert Codex Character / Location'],
                    ['Right-Click', 'Text & Image Quick Properties'],
                  ],
                },
              ].map((section) => (
                <div
                  key={section.group}
                  className="bg-zinc-950/70 border border-zinc-800 rounded-md p-3 space-y-2"
                >
                  <div className="text-[11px] font-semibold text-zinc-200 border-b border-zinc-800 pb-1">
                    {section.group}
                  </div>
                  <div className="space-y-1.5">
                    {section.items.map(([keys, desc]) => (
                      <div
                        key={keys}
                        className="flex items-center justify-between gap-2 text-[11px]"
                      >
                        <span className="text-zinc-400">{desc}</span>
                        <kbd className="px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-700 font-mono text-[10px] text-zinc-200 shrink-0">
                          {keys}
                        </kbd>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* FLOATING ZEN FOCUS HUD PILL WHEN IN ZEN MODE (Alt+Z) */}
      {isZenMode && (
        <div className="fixed bottom-4 right-5 z-40 flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-zinc-900/90 border border-zinc-800 shadow-2xl text-xs backdrop-blur opacity-45 hover:opacity-100 focus-within:opacity-100 transition-opacity duration-200">
          <div className="flex items-center gap-1.5 text-[11px] text-zinc-400">
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${autosaveState === 'saving'
                ? 'bg-amber-400 animate-pulse'
                : autosaveState === 'error'
                  ? 'bg-rose-500'
                  : 'bg-emerald-500'
                }`}
            />
            <span>
              {autosaveState === 'saving'
                ? 'Saving…'
                : autosaveState === 'error'
                  ? 'Save Error'
                  : 'Saved'}
            </span>
          </div>

          <div className="h-3.5 w-px bg-zinc-800" />

          <div className="flex items-center gap-1.5 tabular-nums text-[11px]">
            <Timer
              className={`w-3.5 h-3.5 ${sprintRunning
                ? 'text-emerald-400 animate-pulse'
                : 'text-zinc-400'
                }`}
            />
            <span className="text-zinc-100 font-semibold">
              {formatTimerMMSS(sprintSecondsLeft)}
            </span>
            <button
              onClick={toggleSprintTimer}
              className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-[10px]"
            >
              {sprintRunning ? 'Pause' : sprintSecondsLeft === 0 ? 'Restart' : 'Start'}
            </button>
            {sprintElapsedSeconds > 0 && (
              <button
                title="Reset Sprint Timer"
                onClick={() => resetSprintTimer()}
                className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
            )}
            <span className="text-zinc-400">
              +{sprintWordsWritten}w
            </span>
          </div>

          <div className="h-3.5 w-px bg-zinc-800" />

          <div className="flex items-center gap-1.5 tabular-nums text-[11px]">
            <Target
              className={`w-3.5 h-3.5 ${sessionGoalReached ? 'text-emerald-400' : 'text-zinc-400'
                }`}
            />
            <span className={sessionGoalReached ? 'text-emerald-300 font-medium' : 'text-zinc-300'}>
              {sessionWordsWritten}/{sessionWordGoal}w ({sessionGoalPercent}%)
            </span>
          </div>

          <div className="h-3.5 w-px bg-zinc-800" />

          <button
            onClick={() => setIsZenMode(false)}
            className="flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-100 font-medium transition"
          >
            <Minimize2 className="w-3 h-3" />
            Exit Zen (Esc)
          </button>
        </div>
      )}

      {/* TOP GLOBAL SINGLE-LINE APPLICATION BAR (Hidden in Zen Fullscreen Mode) */}
      {!isZenMode && (
        <header className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 h-10 bg-zinc-900 border-b border-zinc-800 shrink-0 select-none relative z-40">
          {/* Left: Unified Brand + Title + Compact Save/Undo/Redo + Search + Backups */}
          <div className="flex items-center gap-1.5 min-w-0 w-full justify-self-start">
            {!showLeftTree && (
              <button
                title="Show Manuscript Sidebar"
                onClick={() => setShowLeftTree(true)}
                className="p-1.5 rounded bg-zinc-800/80 hover:bg-zinc-700 border border-zinc-700 text-zinc-300 shrink-0 transition"
              >
                <PanelLeftOpen className="w-3.5 h-3.5" />
              </button>
            )}

            <div className="flex items-center gap-2 px-2.5 h-7 bg-zinc-950/90 border border-zinc-800 rounded min-w-0">
              <button
                title="Return to Inked Home & Project Launcher"
                onClick={() => {
                  saveToProjectsLibrary(project);
                  refreshSavedProjectsList(project);
                  setShowHomeScreen(true);
                }}
                className="flex items-end gap-1.5 pb-[1px] hover:opacity-85 transition shrink-0"
              >
                <img
                  src={uiTheme === 'light' ? inkedNibLightSvg : inkedNibSvg}
                  alt=""
                  className="w-[10px] h-[14px] shrink-0 object-contain"
                />
                <span
                  style={{ fontFamily: "'Borel', cursive" }}
                  className="hidden sm:inline text-[15px] leading-[0.65] translate-y-[6px] text-zinc-100"
                >
                  inked
                </span>
              </button>
              <span className="text-zinc-700 text-xs leading-none">|</span>
              <input
                type="text"
                value={project.title}
                onChange={(e) =>
                  setProject({ ...project, title: e.target.value })
                }
                className="bg-transparent text-xs font-medium text-zinc-100 focus:outline-none min-w-[64px] w-24 xl:w-40 truncate"
              />
            </div>

            {showFileMenu && (
              <>
                <div
                  className="fixed inset-0 z-[80]"
                  onMouseDown={() => setShowFileMenu(false)}
                  onClick={() => setShowFileMenu(false)}
                />
                <div
                  style={{
                    left: fileMenuAnchor?.left ?? 280,
                    top: fileMenuAnchor?.top ?? 76,
                  }}
                  className="fixed z-[90] w-64 bg-zinc-900 border border-zinc-700 rounded-lg shadow-2xl py-1.5 text-xs text-zinc-200"
                >
                  <button
                    onClick={() => {
                      setShowFileMenu(false);
                      void handleOpenInkFileDialog();
                    }}
                    className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-zinc-800 text-left"
                  >
                    <span className="flex items-center gap-2">
                      <FolderOpen className="w-3.5 h-3.5 text-sky-400" />
                      Open .ink File...
                    </span>
                    <kbd className="text-[10px] font-mono text-zinc-500">
                      Ctrl+O
                    </kbd>
                  </button>
                  <button
                    onClick={async () => {
                      setShowFileMenu(false);
                      const imported = await importDocumentFileNativeOrWeb();
                      if (imported) {
                        await handleImportProjectFile(imported);
                      }
                    }}
                    className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-zinc-800 text-left"
                  >
                    <span className="flex items-center gap-2">
                      <FileText className="w-3.5 h-3.5 text-amber-400" />
                      Import .doc / .docx / .txt...
                    </span>
                  </button>

                  <div className="my-1 border-t border-zinc-800" />

                  <button
                    onClick={() => {
                      setShowFileMenu(false);
                      void createTimestampedBackup('Saved Checkpoint');
                    }}
                    className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-zinc-800 text-left"
                  >
                    <span className="flex items-center gap-2">
                      <Save className="w-3.5 h-3.5 text-emerald-400" />
                      Save .ink &amp; Backup
                    </span>
                    <kbd className="text-[10px] font-mono text-zinc-500">
                      Ctrl+S
                    </kbd>
                  </button>
                  <button
                    onClick={() => {
                      setShowFileMenu(false);
                      void handleSaveAsInkFile();
                    }}
                    className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-zinc-800 text-left"
                  >
                    <span className="flex items-center gap-2">
                      <Save className="w-3.5 h-3.5 text-zinc-400" />
                      Save .ink As (Choose Folder)...
                    </span>
                    <kbd className="text-[10px] font-mono text-zinc-500">
                      Ctrl+Shift+S
                    </kbd>
                  </button>
                  <button
                    onClick={() => {
                      setShowFileMenu(false);
                      setCheckpointsInitialTab('checkpoints');
                      setShowCheckpointsModal(true);
                    }}
                    className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-zinc-800 text-left"
                  >
                    <span className="flex items-center gap-2">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                      Checkpoints &amp; History...
                    </span>
                    <kbd className="text-[10px] font-mono text-zinc-500">
                      Ctrl+Shift+B
                    </kbd>
                  </button>
                  <button
                    onClick={() => {
                      setShowFileMenu(false);
                      setCheckpointsInitialTab('storage');
                      setShowCheckpointsModal(true);
                    }}
                    className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-zinc-800 text-left"
                  >
                    <span className="flex items-center gap-2">
                      <HardDrive className="w-3.5 h-3.5 text-sky-400" />
                      Desktop Storage &amp; Logs...
                    </span>
                  </button>
                  <button
                    onClick={() => {
                      setShowFileMenu(false);
                      openExportModalForProject();
                    }}
                    className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-zinc-800 text-left"
                  >
                    <span className="flex items-center gap-2">
                      <Download className="w-3.5 h-3.5 text-indigo-400" />
                      Export / Publish Book...
                    </span>
                    <kbd className="text-[10px] font-mono text-zinc-500">
                      Ctrl+E
                    </kbd>
                  </button>

                  <div className="my-1 border-t border-zinc-800" />

                  <button
                    onClick={() => {
                      setShowFileMenu(false);
                      toggleUiTheme();
                    }}
                    className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-zinc-800 text-left text-zinc-200"
                  >
                    <span className="flex items-center gap-2">
                      {uiTheme === 'light' ? (
                        <Moon className="w-3.5 h-3.5 text-indigo-400" />
                      ) : (
                        <Sun className="w-3.5 h-3.5 text-amber-400" />
                      )}
                      {uiTheme === 'light'
                        ? 'Switch to Dark Studio Theme'
                        : 'Switch to Warm Light Theme'}
                    </span>
                  </button>
                  <button
                    onClick={() => {
                      setShowFileMenu(false);
                      setShowShortcutsModal(true);
                    }}
                    className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-zinc-800 text-left text-zinc-200"
                  >
                    <span>Keyboard Shortcuts…</span>
                    <kbd className="text-[10px] font-mono text-zinc-500">
                      Ctrl+/
                    </kbd>
                  </button>

                  <div className="my-1 border-t border-zinc-800" />

                  <button
                    onClick={() => {
                      setShowFileMenu(false);
                      void handleResetDemoProject();
                    }}
                    className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-zinc-800 text-left text-zinc-300"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-zinc-400" />
                    Reset Demo Project
                  </button>
                  <button
                    onClick={() => {
                      setShowFileMenu(false);
                      saveToProjectsLibrary(project);
                      refreshSavedProjectsList(project);
                      setShowHomeScreen(true);
                    }}
                    className="w-full px-3 py-1.5 flex items-center gap-2 hover:bg-zinc-800 text-left text-zinc-300"
                  >
                    <Home className="w-3.5 h-3.5 text-sky-400" />
                    Return to Home Screen
                  </button>
                </div>
              </>
            )}

            {/* Quick-Access Toolbar: Save + Undo / Redo */}
            <div className="flex items-center bg-zinc-950/90 border border-zinc-800 rounded p-0.5 shrink-0">
              <button
                title="Quick Save .ink & Record Physical Backup (Ctrl+S)"
                onClick={() => void createTimestampedBackup('Saved Checkpoint')}
                className="p-1 rounded hover:bg-zinc-800 text-zinc-300 hover:text-white transition"
              >
                <Save className="w-3.5 h-3.5" />
              </button>
              <div className="w-px h-3.5 bg-zinc-800 mx-0.5" />
              <button
                title="Undo (Ctrl+Z) — Up to 15 moves stored in memory"
                onClick={handleUndo}
                disabled={undoStack.length === 0}
                className="flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-zinc-800 disabled:opacity-30 text-zinc-300"
              >
                <Undo2 className="w-3.5 h-3.5" />
                <span className="font-mono text-[10px] tabular-nums">{undoStack.length}</span>
              </button>
              <div className="w-px h-3.5 bg-zinc-800" />
              <button
                title="Redo (Ctrl+Y / Ctrl+Shift+Z)"
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                className="flex items-center gap-1 px-1.5 py-0.5 rounded hover:bg-zinc-800 disabled:opacity-30 text-zinc-300"
              >
                <Redo2 className="w-3.5 h-3.5" />
                <span className="font-mono text-[10px] tabular-nums">{redoStack.length}</span>
              </button>
            </div>

            <button
              title="Global Omni-Search (Ctrl+P) & Find/Replace (Ctrl+F)"
              onClick={() => {
                setSearchModalInitialMode('search');
                setSearchModalOpen(true);
              }}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-zinc-950/90 hover:bg-zinc-800 border border-zinc-800 text-xs text-zinc-300 hover:text-white transition shrink-0"
            >
              <Search className="w-3.5 h-3.5 text-zinc-400" />
              <span className="hidden lg:inline">Search</span>
              <kbd className="hidden xl:inline text-[10px] font-mono bg-zinc-900 px-1 rounded border border-zinc-700 text-zinc-400">
                Ctrl+P
              </kbd>
            </button>

            <button
              title="Checkpoints & Physical Backups (Ctrl+Shift+B)"
              onClick={() => setShowCheckpointsModal(true)}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-zinc-950/90 hover:bg-zinc-800 border border-zinc-800 text-xs text-zinc-300 hover:text-white transition shrink-0"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              <span className="hidden lg:inline">Backups</span>
              <span className="font-mono text-[10px] bg-zinc-900 px-1 rounded border border-zinc-700 text-zinc-300 tabular-nums">
                {project.saveHistory?.length || 0}
              </span>
            </button>
          </div>

          {/* Center: Clean Segmented Workspace Switcher */}
          <nav className="flex items-center gap-0.5 bg-zinc-950/90 p-0.5 rounded border border-zinc-800 text-xs shrink-0 justify-self-center">
            <button
              onClick={() => setActiveWorkspace('page')}
              className={`flex items-center gap-1.5 px-3 py-1 rounded transition whitespace-nowrap ${activeWorkspace === 'page'
                ? 'bg-indigo-600 text-white font-medium'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900'
                }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Editor</span>
            </button>

            <button
              onClick={() => setActiveWorkspace('paragraph')}
              className={`flex items-center gap-1.5 px-3 py-1 rounded transition whitespace-nowrap ${activeWorkspace === 'paragraph'
                ? 'bg-indigo-600 text-white font-medium'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900'
                }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Micro DOM</span>
            </button>

            <button
              onClick={() => setActiveWorkspace('book')}
              className={`flex items-center gap-1.5 px-3 py-1 rounded transition whitespace-nowrap ${activeWorkspace === 'book'
                ? 'bg-indigo-600 text-white font-medium'
                : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900'
                }`}
            >
              <Network className="w-3.5 h-3.5" />
              <span>Story Canvas</span>
            </button>
          </nav>

          {/* Right: Save Status + Export + Theme Toggle + Right Inspector Toggle */}
          <div className="flex items-center gap-1.5 text-xs shrink-0 justify-self-end">
            <button
              type="button"
              title={`${saveStatus}${lastSavedTimeLabel ? ` (Last saved ${lastSavedTimeLabel})` : ''} — Click to open Checkpoints & Storage`}
              onClick={() => {
                setCheckpointsInitialTab('storage');
                setShowCheckpointsModal(true);
              }}
              className="hidden lg:flex items-center gap-1.5 px-2 py-1 rounded bg-zinc-950/70 hover:bg-zinc-800 border border-zinc-800 text-[11px] text-zinc-400 hover:text-zinc-200 transition whitespace-nowrap"
            >
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${autosaveState === 'saving'
                  ? 'bg-amber-400 animate-pulse'
                  : autosaveState === 'error'
                    ? 'bg-rose-500'
                    : 'bg-emerald-500'
                  }`}
              />
              <span>
                {autosaveState === 'saving'
                  ? 'Saving…'
                  : autosaveState === 'error'
                    ? 'Save Error'
                    : lastSavedTimeLabel
                      ? `Saved ${lastSavedTimeLabel}`
                      : 'Saved'}
              </span>
            </button>

            <button
              title="Open Multi-Format Book Export Studio (.epub, .docx, .doc, Print PDF, .html, .md) — Ctrl+E"
              onClick={() => openExportModalForProject()}
              className="flex items-center gap-1.5 px-3 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-medium transition whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export</span>
            </button>

            <button
              title={
                uiTheme === 'light'
                  ? 'Switch Application Chrome to Dark Studio Mode'
                  : 'Switch Application Chrome to Warm Editorial Light Mode'
              }
              onClick={toggleUiTheme}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-xs font-medium transition"
            >
              {uiTheme === 'light' ? (
                <>
                  <Moon className="w-3.5 h-3.5 text-indigo-400" />
                  <span className="hidden xl:inline">Dark</span>
                </>
              ) : (
                <>
                  <Sun className="w-3.5 h-3.5 text-amber-400" />
                  <span className="hidden xl:inline">Light</span>
                </>
              )}
            </button>

            <button
              title={showRightInspector ? 'Hide Studio Inspector' : 'Show Studio Inspector'}
              onClick={() => setShowRightInspector(!showRightInspector)}
              className="p-1.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-300 hover:text-white transition"
            >
              {showRightInspector ? (
                <PanelRightClose className="w-3.5 h-3.5" />
              ) : (
                <PanelRightOpen className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </header>
      )}

      {/* MAIN 3-PANE WORKSPACE AREA */}
      <div className="flex flex-1 min-h-0 min-w-0 overflow-hidden">
        {/* LEFT PANEL: DRAG-AND-DROP MANUSCRIPT TREE & PROJECT MANAGER */}
        {showLeftTree && !isZenMode && (
          <ManuscriptTreeSidebar
            project={project}
            savedProjectsList={savedProjectsList}
            activeChapterId={activeChapter.id}
            activeSceneId={activeScene.id}
            onSelectScene={(chId, scId) => {
              setActiveChapterId(chId);
              setActiveSceneId(scId);
            }}
            onUpdateChapters={(nextChapters) => {
              recordUndoSnapshot(project, true);
              setProject((prev) => ({
                ...prev,
                lastSavedAt: new Date().toISOString(),
                chapters: nextChapters,
              }));
            }}
            onAddChapter={addChapter}
            onAddSceneToChapter={addSceneToChapter}
            showActLabels={Boolean(project.pageConfig.showActLabels)}
            onToggleShowActLabels={() =>
              setProject((prev) => ({
                ...prev,
                pageConfig: {
                  ...prev.pageConfig,
                  showActLabels: !prev.pageConfig.showActLabels,
                },
              }))
            }
            onCreateNewProject={handleCreateNewProject}
            onSwitchProject={handleSwitchProject}
            onImportProjectFile={handleImportProjectFile}
            onToggleSidebar={() => setShowLeftTree(false)}
          />
        )}

        {/* CENTER WORKSPACE VIEWPORT */}
        <main className="flex-1 min-h-0 min-w-0 overflow-hidden relative flex flex-col">
          {project.importedFromRawDoc && (
            <div className="bg-amber-950/75 border-b border-amber-600/40 px-4 py-1.5 text-xs text-amber-200 flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2">
                <FileText className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span>
                  <strong>Raw .doc / .docx Import Mode:</strong> Paragraphs were imported as plain{' '}
                  <code className="px-1 py-0.5 rounded bg-black/40 text-amber-300">Paragraph</code>{' '}
                  blocks without micro-level segregation (Dialogue, Monologue, Action, Description, Epigraph), POVs, or Story Bible entries. Highlight any line to micro-tag it or populate your Story Bible as you revise.
                </span>
              </div>
              <button
                onClick={() =>
                  setProject((prev) => ({ ...prev, importedFromRawDoc: false }))
                }
                className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-900/60 hover:bg-amber-800 text-amber-100 shrink-0"
              >
                Got it ×
              </button>
            </div>
          )}
          <div className="flex-1 min-h-0 min-w-0 overflow-hidden relative">
            {activeWorkspace === 'page' && (
              <MesoPageWriter
                bookTitle={project.title}
                authorName={project.author}
                chapter={activeChapter}
                scene={activeScene}
                bible={project.bible}
                config={project.pageConfig}
                isZenMode={isZenMode}
                onToggleZenMode={() => setIsZenMode((prev) => !prev)}
                onOpenFileMenu={(rect) => {
                  if (rect) {
                    setFileMenuAnchor({
                      left: Math.max(8, Math.min(rect.left, window.innerWidth - 270)),
                      top: rect.bottom + 4,
                    });
                  }
                  setShowFileMenu((v) => !v);
                }}
                externalFocusBlockId={externalFocusBlockId}
                onClearExternalFocus={() => setExternalFocusBlockId(null)}
                onUpdateConfig={(pageConfig) =>
                  setProject({ ...project, pageConfig })
                }
                onUpdateScene={updateActiveScene}
                onUpdateChapterTitle={(nextTitle) =>
                  setProject((prev) => ({
                    ...prev,
                    lastSavedAt: new Date().toISOString(),
                    chapters: prev.chapters.map((ch) =>
                      ch.id === activeChapter.id
                        ? { ...ch, title: nextTitle }
                        : ch
                    ),
                  }))
                }
              />
            )}

            {activeWorkspace === 'paragraph' && (
              <ParagraphDomEditor
                chapter={activeChapter}
                scene={activeScene}
                bible={project.bible}
                onUpdateScene={updateActiveScene}
              />
            )}

            {activeWorkspace === 'book' && (
              <BookVisualMapper
                chapters={project.chapters}
                canvasNodes={project.canvasNodes}
                canvasEdges={project.canvasEdges}
                bible={project.bible}
                externalFocusRequest={externalCanvasFocus}
                onClearExternalFocus={() => setExternalCanvasFocus(null)}
                onUpdateCanvas={(canvasNodes, canvasEdges) => {
                  recordUndoSnapshot(project, false);
                  const { bible: syncedBible } = syncCanvasNodesWithBible(
                    canvasNodes,
                    project.bible
                  );
                  setProject({
                    ...project,
                    canvasNodes,
                    canvasEdges,
                    bible: syncedBible,
                  });
                }}
                onUpdateChapters={(chapters) => {
                  recordUndoSnapshot(project, true);
                  setProject({ ...project, chapters });
                }}
                onJumpToScene={handleJumpToScene}
              />
            )}
          </div>
        </main>

        {/* RIGHT PANEL: SLEEK STUDIO INSPECTOR */}
        {showRightInspector && !isZenMode && (
          <aside className="w-64 bg-zinc-900/90 border-l border-zinc-800 flex flex-col shrink-0 overflow-y-auto p-2.5 space-y-2.5 text-xs">
            {/* Compact Inspector Header */}
            <div className="flex items-center justify-between px-1 pb-1.5 border-b border-zinc-800">
              <span className="text-[11px] font-semibold tracking-wide text-zinc-300">
                Studio Inspector
              </span>
            </div>

            {/* Session Word Goal & Sprint Tracker Card */}
            <div className="bg-zinc-950/70 border border-zinc-800 rounded-md p-2.5 space-y-2.5">
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[11px] font-semibold text-zinc-200 flex items-center gap-1.5">
                  <Target className="w-3.5 h-3.5 text-zinc-400" />
                  Session &amp; Sprint
                </span>
                <div className="flex items-center gap-1">
                  {editingCustomGoal ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        const val = Math.max(50, Math.round(Number(customGoalDraft) || sessionWordGoal));
                        setSessionWordGoal(val);
                        setEditingCustomGoal(false);
                      }}
                      className="flex items-center gap-1"
                    >
                      <input
                        type="number"
                        min={50}
                        step={50}
                        autoFocus
                        value={customGoalDraft}
                        onChange={(e) => setCustomGoalDraft(e.target.value)}
                        onBlur={() => {
                          const val = Number(customGoalDraft);
                          if (Number.isFinite(val) && val >= 50) {
                            setSessionWordGoal(Math.round(val));
                          }
                          setEditingCustomGoal(false);
                        }}
                        className="w-16 bg-zinc-900 border border-indigo-500 rounded px-1.5 py-0.5 text-[10px] text-zinc-100 focus:outline-none tabular-nums"
                      />
                    </form>
                  ) : (
                    <select
                      title="Session Word Count Goal"
                      value={
                        [250, 500, 750, 1000, 1500, 2000, 3000, 5000].includes(
                          sessionWordGoal
                        )
                          ? String(sessionWordGoal)
                          : `custom:${sessionWordGoal}`
                      }
                      onChange={(e) => {
                        if (e.target.value === 'edit-custom') {
                          setCustomGoalDraft(String(sessionWordGoal));
                          setEditingCustomGoal(true);
                        } else if (!e.target.value.startsWith('custom:')) {
                          setSessionWordGoal(Number(e.target.value));
                        }
                      }}
                      className="bg-zinc-900 border border-zinc-700 rounded px-1.5 py-0.5 text-[10px] text-zinc-200 tabular-nums"
                    >
                      {![250, 500, 750, 1000, 1500, 2000, 3000, 5000].includes(
                        sessionWordGoal
                      ) && (
                          <option value={`custom:${sessionWordGoal}`}>
                            Goal: {sessionWordGoal.toLocaleString()}w
                          </option>
                        )}
                      <option value="250">250w</option>
                      <option value="500">500w</option>
                      <option value="750">750w</option>
                      <option value="1000">1,000w</option>
                      <option value="1500">1,500w</option>
                      <option value="2000">2,000w</option>
                      <option value="3000">3,000w</option>
                      <option value="5000">5,000w</option>
                      <option value="edit-custom">Custom…</option>
                    </select>
                  )}
                  <button
                    title="Reset Session Word Count to 0w from current draft"
                    onClick={resetSessionGoalBaseline}
                    className="p-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-400 hover:text-zinc-200"
                  >
                    <RotateCcw className="w-2.5 h-2.5" />
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-[11px] tabular-nums">
                  <span className="text-zinc-400">
                    {sessionGoalReached ? (
                      <span className="text-emerald-400 font-medium">
                        Goal Reached
                      </span>
                    ) : (
                      'Progress'
                    )}
                  </span>
                  <span
                    className={`font-medium ${sessionGoalReached ? 'text-emerald-400' : 'text-zinc-100'
                      }`}
                  >
                    +{sessionWordsWritten.toLocaleString()} /{' '}
                    {sessionWordGoal.toLocaleString()}w ({sessionGoalPercent}%)
                  </span>
                </div>
                <div className="w-full h-1.5 bg-zinc-900 rounded-full overflow-hidden border border-zinc-800">
                  <div
                    style={{ width: `${sessionGoalPercent}%` }}
                    className={`h-full transition-all duration-300 ${sessionGoalReached
                      ? 'bg-emerald-500'
                      : 'bg-indigo-600'
                      }`}
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-zinc-800 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] tabular-nums">
                  <div className="flex items-center gap-1.5">
                    <Timer
                      className={`w-3 h-3 ${sprintRunning
                        ? 'text-emerald-400 animate-pulse'
                        : 'text-zinc-400'
                        }`}
                    />
                    <select
                      title="Sprint Duration"
                      value={sprintDurationMins}
                      onChange={(e) => resetSprintTimer(Number(e.target.value))}
                      className="bg-transparent text-[11px] text-zinc-400 focus:outline-none cursor-pointer"
                    >
                      <option value={5} className="bg-zinc-900">5m</option>
                      <option value={10} className="bg-zinc-900">10m</option>
                      <option value={15} className="bg-zinc-900">15m</option>
                      <option value={25} className="bg-zinc-900">25m</option>
                      <option value={45} className="bg-zinc-900">45m</option>
                      <option value={60} className="bg-zinc-900">60m</option>
                    </select>
                    <span className="font-semibold text-zinc-100">
                      {formatTimerMMSS(sprintSecondsLeft)}
                    </span>
                    <button
                      title={sprintRunning ? 'Pause Sprint' : 'Start Sprint'}
                      onClick={toggleSprintTimer}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-medium flex items-center gap-0.5 border transition ${sprintRunning
                        ? 'bg-amber-950/60 border-amber-700/50 text-amber-200'
                        : 'bg-zinc-800 hover:bg-zinc-700 border-zinc-700 text-zinc-200'
                        }`}
                    >
                      {sprintRunning ? (
                        <>
                          <Pause className="w-2.5 h-2.5" /> Pause
                        </>
                      ) : (
                        <>
                          <Play className="w-2.5 h-2.5" /> Start
                        </>
                      )}
                    </button>
                    {sprintElapsedSeconds > 0 && (
                      <button
                        title="Reset Sprint Timer"
                        onClick={() => resetSprintTimer()}
                        className="p-0.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-400 hover:text-zinc-200"
                      >
                        <RotateCcw className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </div>
                  <span className="text-zinc-400 text-[10px]">
                    +{sprintWordsWritten}w · {sprintWpm} wpm
                  </span>
                </div>
                <div className="w-full h-1 bg-zinc-900 rounded-full overflow-hidden border border-zinc-800">
                  <div
                    style={{ width: `${sprintTimePercent}%` }}
                    className={`h-full transition-all duration-300 ${sprintRunning ? 'bg-emerald-500' : 'bg-indigo-600/70'
                      }`}
                  />
                </div>
              </div>
            </div>

            {/* Active Scene Metrics */}
            <div className="bg-zinc-950/70 border border-zinc-800 rounded-md p-2.5 space-y-2">
              <div className="text-[11px] font-semibold text-zinc-200 flex items-center gap-1.5">
                <FileCode2 className="w-3.5 h-3.5 text-zinc-400" />
                Scene Metrics
              </div>

              {sceneAnalytics ? (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-1.5 text-[11px] tabular-nums">
                    <div className="bg-zinc-900/90 px-2 py-1.5 rounded border border-zinc-800">
                      <div className="text-zinc-500 text-[10px]">Words</div>
                      <div className="text-zinc-100 font-semibold">
                        {sceneAnalytics.word_count}
                      </div>
                    </div>
                    <div className="bg-zinc-900/90 px-2 py-1.5 rounded border border-zinc-800">
                      <div className="text-zinc-500 text-[10px]">Sentences</div>
                      <div className="text-zinc-100 font-semibold">
                        {sceneAnalytics.sentence_count}
                      </div>
                    </div>
                    <div className="bg-zinc-900/90 px-2 py-1.5 rounded border border-zinc-800">
                      <div className="text-zinc-500 text-[10px]">Dialogue</div>
                      <div className="text-zinc-100 font-semibold">
                        {sceneAnalytics.dialogue_ratio.toFixed(0)}%
                      </div>
                    </div>
                    <div className="bg-zinc-900/90 px-2 py-1.5 rounded border border-zinc-800">
                      <div className="text-zinc-500 text-[10px]">Avg Tension</div>
                      <div className="text-zinc-100 font-semibold">
                        {sceneAnalytics.avg_tension.toFixed(1)} / 5
                      </div>
                    </div>
                  </div>

                  {/* Block Type Breakdown */}
                  <div className="pt-1.5 border-t border-zinc-800 space-y-1">
                    <div className="text-[10px] font-medium text-zinc-500">
                      Paragraph Mix
                    </div>
                    <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11px] text-zinc-300 tabular-nums">
                      {Object.entries(sceneAnalytics.block_counts).map(
                        ([type, count]) => (
                          <div
                            key={type}
                            className="flex items-center justify-between"
                          >
                            <span className="capitalize text-zinc-400 truncate">{type}</span>
                            <span className="text-zinc-200 font-medium">{count}</span>
                          </div>
                        )
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-zinc-500">Calculating...</div>
              )}
            </div>

            {/* Book-Level Summary */}
            <div className="bg-zinc-950/70 border border-zinc-800 rounded-md p-2.5 space-y-1.5">
              <div className="text-[11px] font-semibold text-zinc-200">
                Book Totals
              </div>
              <div className="flex justify-between text-[11px] tabular-nums">
                <span className="text-zinc-400">Total Words</span>
                <span className="text-zinc-100 font-semibold">
                  {currentBookWords.toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between text-[11px] tabular-nums">
                <span className="text-zinc-400">Est. Read Time</span>
                <span className="text-zinc-200">
                  {Math.max(
                    1,
                    Math.ceil(
                      (bookAnalytics?.reading_time_minutes &&
                        bookAnalytics.reading_time_minutes) ||
                      currentBookWords / 225
                    )
                  )}{' '}
                  min
                </span>
              </div>
              <div className="flex justify-between text-[11px] tabular-nums">
                <span className="text-zinc-400">Undo History</span>
                <span className="text-zinc-300">
                  {undoStack.length} / {MAX_UNDO_STEPS}
                </span>
              </div>
            </div>

            {/* Recent Date/Time Backups Quick List */}
            <div className="bg-zinc-950/70 border border-zinc-800 rounded-md p-2.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-zinc-200">
                  Recent Backups
                </span>
                <button
                  onClick={() => {
                    setCheckpointsInitialTab('checkpoints');
                    setShowCheckpointsModal(true);
                  }}
                  className="text-[10px] text-indigo-400 hover:underline"
                >
                  View All →
                </button>
              </div>
              <div className="space-y-1.5">
                {(project.saveHistory || []).slice(0, 3).map((bak) => (
                  <div
                    key={bak.id}
                    className="px-2 py-1.5 rounded bg-zinc-900/90 border border-zinc-800 flex items-center justify-between gap-2"
                  >
                    <div className="truncate">
                      <div className="font-medium text-zinc-200 text-[11px] truncate">
                        {bak.label}
                      </div>
                      <div className="text-[10px] text-zinc-400 tabular-nums">
                        {new Date(bak.timestamp).toLocaleTimeString()} ·{' '}
                        {bak.totalWords}w
                      </div>
                    </div>
                    <button
                      onClick={() => handleRestoreProjectBackup(bak)}
                      className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-[10px] text-zinc-200 border border-zinc-700 shrink-0 transition"
                    >
                      Restore
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </aside>
        )}
      </div>

      {/* BOTTOM HARDWARE & STORAGE STATUS BAR (Hidden in Zen Mode) */}
      {!isZenMode && (
        <footer className="px-3 py-1 bg-zinc-900 border-t border-zinc-800 text-[11px] font-mono text-zinc-400 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1 text-emerald-400">
              <Cpu className="w-3.5 h-3.5" />
              {runtimeProfile?.engine || 'Tauri v2 + Rust'}
            </span>
            <span className="text-zinc-700">|</span>
            <span>
              {runtimeProfile?.hardware_profile ||
                'Low-Spec Mode (8GB RAM / GTX 1650 GPU Accelerated)'}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setShowShortcutsModal(true)}
              title="View Keyboard Shortcuts (Ctrl+/)"
              className="text-zinc-400 hover:text-zinc-100 transition"
            >
              Shortcuts (Ctrl+/)
            </button>
            <span className="text-zinc-700">|</span>
            <span>
              Undo: {undoStack.length}/{MAX_UNDO_STEPS}
            </span>
            <span className="text-zinc-700">|</span>
            <span>DOM Nodes: {totalDomNodes}</span>
            <span className="text-zinc-700">|</span>
            <button
              type="button"
              onClick={() => {
                setCheckpointsInitialTab('storage');
                setShowCheckpointsModal(true);
              }}
              title="Click to inspect InkedData folders (Saves, History, Logs) or change save directory"
              className="flex items-center gap-1 text-zinc-300 hover:text-white transition"
            >
              <HardDrive className="w-3 h-3 text-indigo-400" />
              {saveStatus}
            </button>
          </div>
        </footer>
      )}
    </div>
  );
};

export default App;
