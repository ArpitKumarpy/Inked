import React, { useRef, useState } from 'react';
import { NovelProject } from '../types/novel';
import {
  buildDefaultProjectPath,
  importDocumentFileNativeOrWeb,
  isTauriEnvironment,
  openDataFolderInExplorer,
  openInkFileNativeOrWeb,
  pickFolderPath,
  RuntimeProfile,
} from '../lib/tauriBridge';
import inkedNibSvg from '../assets/homepage/inked-nib.svg';
import inkedNibLightSvg from '../assets/homepage/inked-nib-light.svg';
import bgVectorLeftSvg from '../assets/homepage/bg-vector-left.svg';
import bgVectorLeftLightSvg from '../assets/homepage/bg-vector-left-light.svg';
import bgVectorRightSvg from '../assets/homepage/bg-vector-right.svg';
import bgVectorRightLightSvg from '../assets/homepage/bg-vector-right-light.svg';
import {
  BookOpen,
  Clock,
  Copy,
  Edit3,
  FileText,
  Folder,
  FolderOpen,
  HardDrive,
  Moon,
  Search,
  Settings,
  SquarePen,
  Sun,
  Trash2,
  X,
} from 'lucide-react';

interface HomeLauncherScreenProps {
  projects: NovelProject[];
  activeProjectId: string;
  runtimeProfile?: RuntimeProfile | null;
  uiTheme?: 'dark' | 'light';
  onToggleUiTheme?: () => void;
  onChangeDataDirectory?: () => Promise<void>;
  onResetDataDirectory?: () => Promise<void>;
  onOpenStorageAndLogs?: () => void;
  onOpenProject: (
    projectId: string,
    targetWorkspace?: 'page' | 'paragraph' | 'book' | 'directory'
  ) => void;
  onContinueLastProject: () => void;
  onCreateNewProject: (
    title: string,
    author: string,
    genre: string,
    filePath: string,
    targetWordCount: number
  ) => void;
  onDuplicateProject: (projectId: string) => void;
  onDeleteProject: (projectId: string) => void;
  onImportProjectFile: (imported: NovelProject) => void;
  onOpenExportPublisher: (
    targetProjectId?: string,
    initialFormat?: 'epub3-binary' | 'docx-binary' | 'print-pdf-book'
  ) => void;
  onResetDemoLibrary: () => void;
}

function countProjectWords(project: NovelProject): number {
  let words = 0;
  project.chapters.forEach((ch) =>
    ch.scenes.forEach((sc) =>
      sc.blocks.forEach((b) => {
        words += b.text.trim() ? b.text.trim().split(/\s+/).length : 0;
      })
    )
  );
  return words;
}

function formatRelativeTime(isoDate: string): string {
  const time = new Date(isoDate).getTime();
  if (Number.isNaN(time)) return 'Just now';
  const diffSec = Math.max(0, Math.floor((Date.now() - time) / 1000));
  if (diffSec < 90) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} hour${diffHr === 1 ? '' : 's'} ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays === 1) return 'Yesterday';
  return `${diffDays} days ago`;
}

export const HomeLauncherScreen: React.FC<HomeLauncherScreenProps> = ({
  projects,
  activeProjectId,
  runtimeProfile,
  uiTheme = 'dark',
  onToggleUiTheme,
  onChangeDataDirectory,
  onResetDataDirectory,
  onOpenStorageAndLogs,
  onOpenProject,
  onContinueLastProject,
  onCreateNewProject,
  onDuplicateProject,
  onDeleteProject,
  onImportProjectFile,
  onOpenExportPublisher,
  onResetDemoLibrary,
}) => {
  const [showNewProjectModal, setShowNewProjectModal] =
    useState<boolean>(false);
  const [showHistoryDrawer, setShowHistoryDrawer] = useState<boolean>(false);
  const [showSearchFilter, setShowSearchFilter] = useState<boolean>(false);
  const [showSettingsModal, setShowSettingsModal] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showAllProjects, setShowAllProjects] = useState<boolean>(false);
  const [pendingDeleteProject, setPendingDeleteProject] =
    useState<NovelProject | null>(null);
  const [fileErrorBanner, setFileErrorBanner] = useState<string | null>(null);

  // New Project Form State
  const [newTitle, setNewTitle] = useState<string>('');
  const [newAuthor, setNewAuthor] = useState<string>('A. Writer');
  const [newGenre, setNewGenre] = useState<string>('Novel');
  const [newCustomPath, setNewCustomPath] = useState<string>('');
  const [newTargetWordsInput, setNewTargetWordsInput] =
    useState<string>('50000');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Sort projects by most recently saved first
  const sortedProjects = [...projects].sort(
    (a, b) =>
      new Date(b.lastSavedAt).getTime() - new Date(a.lastSavedAt).getTime()
  );

  const filteredProjects = sortedProjects.filter((p) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      p.title.toLowerCase().includes(q) ||
      p.author.toLowerCase().includes(q) ||
      p.genre.toLowerCase().includes(q) ||
      (p.filePath || '').toLowerCase().includes(q)
    );
  });

  const visibleCount = showAllProjects ? filteredProjects.length : 2;
  const visibleProjects = filteredProjects.slice(0, visibleCount);

  const derivedPathSlug = (newTitle.trim() || 'untitled-novel')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  const effectivePath =
    newCustomPath.trim() ||
    buildDefaultProjectPath(derivedPathSlug, runtimeProfile);

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const finalTitle = newTitle.trim() || 'Untitled Manuscript';
    const parsedTarget = Number.parseInt(newTargetWordsInput, 10);
    const finalTargetWords = Number.isFinite(parsedTarget)
      ? Math.max(100, parsedTarget)
      : 50000;
    onCreateNewProject(
      finalTitle,
      newAuthor.trim() || 'Author',
      newGenre.trim() || 'Novel',
      effectivePath,
      finalTargetWords
    );
    setNewTitle('');
    setNewCustomPath('');
    setNewTargetWordsInput('50000');
    setShowNewProjectModal(false);
  };

  const handleDiskFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as NovelProject;
        if (parsed && Array.isArray(parsed.chapters)) {
          setFileErrorBanner(null);
          onImportProjectFile(parsed);
        } else {
          setFileErrorBanner('Selected file is missing valid manuscript chapters.');
        }
      } catch {
        setFileErrorBanner('Invalid .ink or .json manuscript file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const isLight = uiTheme === 'light';

  return (
    <div
      data-home-launcher="true"
      className={`flex h-screen w-screen font-sans select-none overflow-hidden transition-colors ${
        isLight
          ? 'bg-[#cfc7b2] text-[#473504]'
          : 'bg-[#1c1c1c] text-[#e1e1e1]'
      }`}
    >
      {/* Hidden File Input for Opening .ink Projects */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".ink,.json"
        onChange={handleDiskFileUpload}
        className="hidden"
      />

      {/* LEFT SLIM ICON SIDEBAR (Figma 7:150 Light & 19:39 Dark) */}
      <aside
        className={`relative z-20 w-[44px] shadow-[8px_4px_4px_0px_rgba(0,0,0,0.25)] flex flex-col items-center justify-between py-5 shrink-0 transition-colors ${
          isLight ? 'bg-[#473504]' : 'bg-[#201f1f]'
        }`}
      >
        <div className="flex flex-col items-center gap-3.5">
          <button
            title="Open Active Project Workspace"
            onClick={onContinueLastProject}
            className={`w-[24px] h-[24px] rounded-[3px] flex items-center justify-center transition ${
              isLight
                ? 'bg-[#c4b281] hover:bg-[#d3c295] text-[#473504]'
                : 'bg-[#343437] hover:bg-[#444449] text-[#e1e1e1]'
            }`}
          >
            <BookOpen className="w-[14px] h-[14px]" />
          </button>

          <button
            title="Search Recent Manuscripts"
            onClick={() => setShowSearchFilter((prev) => !prev)}
            className={`w-[24px] h-[24px] rounded-[3px] flex items-center justify-center transition ${
              showSearchFilter
                ? isLight
                  ? 'bg-[#c4b281] text-[#473504] border border-[#eeddb0]'
                  : 'bg-[#152541] text-[#0a69b8] border border-[#0a69b8]'
                : isLight
                ? 'text-[#c4b281] hover:text-[#eeddb0] hover:bg-[#62471e]'
                : 'text-zinc-400 hover:text-[#e1e1e1] hover:bg-[#343437]/70'
            }`}
          >
            <Search className="w-[14px] h-[14px]" />
          </button>

          <button
            title="Projects & History"
            onClick={() => setShowHistoryDrawer((prev) => !prev)}
            className={`w-[24px] h-[24px] rounded-[3px] flex items-center justify-center transition ${
              showHistoryDrawer
                ? isLight
                  ? 'bg-[#c4b281] text-[#473504] border border-[#eeddb0]'
                  : 'bg-[#152541] text-[#0a69b8] border border-[#0a69b8]'
                : isLight
                ? 'text-[#c4b281] hover:text-[#eeddb0] hover:bg-[#62471e]'
                : 'text-zinc-400 hover:text-[#e1e1e1] hover:bg-[#343437]/70'
            }`}
          >
            <Clock className="w-[14px] h-[14px]" />
          </button>
        </div>

        <div className="flex flex-col items-center gap-3.5">
          {onToggleUiTheme && (
            <button
              title={
                isLight
                  ? 'Switch to Dark Studio Theme'
                  : 'Switch to Warm Parchment Light Theme'
              }
              onClick={onToggleUiTheme}
              className={`w-[24px] h-[24px] rounded-[3px] flex items-center justify-center transition ${
                isLight
                  ? 'text-[#c4b281] hover:text-[#eeddb0] hover:bg-[#62471e]'
                  : 'text-[#eab308] hover:bg-[#343437]/70'
              }`}
            >
              {isLight ? (
                <Moon className="w-[15px] h-[15px]" />
              ) : (
                <Sun className="w-[15px] h-[15px]" />
              )}
            </button>
          )}
          <button
            title="Studio Settings & Desktop Storage"
            onClick={() => setShowSettingsModal(true)}
            className={`w-[24px] h-[24px] rounded-[3px] flex items-center justify-center transition ${
              isLight
                ? 'text-[#c4b281] hover:text-[#eeddb0] hover:bg-[#62471e]'
                : 'text-zinc-400 hover:text-[#e1e1e1] hover:bg-[#343437]/70'
            }`}
          >
            <Settings className="w-[15px] h-[15px]" />
          </button>
        </div>
      </aside>

      {/* MAIN CENTERED HOME LAUNCHER CANVAS */}
      <main className="relative flex-1 overflow-y-auto overflow-x-hidden flex flex-col items-center justify-center px-6 py-10">
        {/* Decorative Ink Calligraphic Background Vectors anchored strictly to viewport edges */}
        <div
          aria-hidden="true"
          className="pointer-events-none select-none fixed inset-0 left-[44px] overflow-hidden z-0"
        >
          {/* Bottom-Left Ink Loop (Figma 6:114) */}
          <img
            src={isLight ? bgVectorLeftLightSvg : bgVectorLeftSvg}
            alt=""
            style={{
              left: '-84px',
              bottom: '-62px',
              width: '390px',
              height: '296px',
              transform: 'rotate(-143.33deg)',
            }}
            className="absolute max-w-none object-contain opacity-85"
          />
          {/* Right Ink Flourish (Figma 6:111) */}
          <img
            src={isLight ? bgVectorRightLightSvg : bgVectorRightSvg}
            alt=""
            style={{
              right: '-260px',
              top: '52%',
              width: 'max(960px, 138vh)',
              height: 'auto',
              transform: 'translateY(-44%) rotate(-54.51deg)',
            }}
            className="absolute max-w-none object-contain opacity-85"
          />
        </div>

        <div className="relative z-10 flex flex-col items-center w-full max-w-[440px]">
          {/* Hero Logo + Wordmark + Version Pill (Figma 3:5 & 4:17) */}
          <div className="flex flex-col items-end mb-7">
            <div className="flex items-baseline gap-3.5">
              <img
                src={isLight ? inkedNibLightSvg : inkedNibSvg}
                alt="Inked fountain pen nib"
                className="w-[50px] h-[76px] shrink-0 object-contain"
              />
              <span
                style={{ fontFamily: "'Borel', cursive" }}
                className={`text-[64px] leading-none tracking-tight select-none ${
                  isLight ? 'text-[#473504]' : 'text-[#e1e1e1]'
                }`}
              >
                inked
              </span>
            </div>
            <div
              className={`mt-1 mr-1 inline-flex items-center justify-center px-2.5 h-[19px] rounded-[10px] border ${
                isLight
                  ? 'bg-[#c4b281] border-[#473504]'
                  : 'bg-[#152541] border-[#0a69b8]'
              }`}
            >
              <span
                style={{ fontFamily: "'Chivo Mono', monospace" }}
                className={`text-[10px] leading-none tracking-wide ${
                  isLight ? 'text-[#473504]' : 'text-[#0a69b8]'
                }`}
              >
                v1.0.0
              </span>
            </div>
          </div>

          {/* Primary Action Button + 3 Square Quick-Action Tiles (Figma 4:59, 5:79, 6:101, 6:102) */}
          <div className="w-[276px] space-y-3.5">
            <button
              onClick={() => setShowNewProjectModal(true)}
              style={{ fontFamily: "'Chivo', sans-serif" }}
              className={`w-full h-[46px] rounded-[6px] shadow-[inset_0px_4px_4px_0px_rgba(0,0,0,0.25)] text-[13px] tracking-[-0.3px] flex items-center justify-center gap-2 transition ${
                isLight
                  ? 'bg-[#c4b281] hover:bg-[#cbb98a] active:bg-[#b5a270] text-black'
                  : 'bg-[#0a69b8] hover:bg-[#1078cf] active:bg-[#085ba0] text-[#e1e1e1]'
              }`}
            >
              <Edit3 className="w-[16px] h-[16px]" />
              <span>Start a New Project</span>
            </button>

            <div className="grid grid-cols-3 gap-3.5">
              <button
                onClick={() => setShowHistoryDrawer((prev) => !prev)}
                style={{ fontFamily: "'Chivo', sans-serif" }}
                title="View all saved projects and backup history"
                className={`h-[72px] px-1.5 rounded-[3px] border shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] text-[10.5px] leading-[12px] tracking-[-0.3px] flex flex-col items-center justify-center gap-1.5 text-center transition ${
                  isLight
                    ? 'bg-[#62471e] hover:bg-[#725324] border-[#473504] text-[#e1e1e1]'
                    : 'bg-[#323131] hover:bg-[#3d3c3c] border-[#0d426e] hover:border-[#1a68ab] text-[#e1e1e1]'
                }`}
              >
                <Clock className="w-[16px] h-[16px] shrink-0" />
                <span>projects &amp; history</span>
              </button>

              <button
                onClick={async () => {
                  const hasModernPicker =
                    isTauriEnvironment() ||
                    typeof (
                      window as unknown as { showOpenFilePicker?: unknown }
                    ).showOpenFilePicker === 'function';
                  if (hasModernPicker) {
                    const opened = await openInkFileNativeOrWeb();
                    if (opened) {
                      onImportProjectFile(opened);
                    }
                  } else {
                    fileInputRef.current?.click();
                  }
                }}
                style={{ fontFamily: "'Chivo', sans-serif" }}
                title="Open an existing .ink manuscript file from your computer"
                className={`h-[72px] px-1.5 rounded-[3px] border shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25)] text-[10.5px] leading-[12px] tracking-[-0.3px] flex flex-col items-center justify-center gap-1.5 text-center transition ${
                  isLight
                    ? 'bg-[#62471e] hover:bg-[#725324] border-[#473504] text-[#e1e1e1]'
                    : 'bg-[#323131] hover:bg-[#3d3c3c] border-[#0d426e] hover:border-[#1a68ab] text-[#e1e1e1]'
                }`}
              >
                <Folder className="w-[17px] h-[17px] shrink-0" />
                <span>open .ink from desktop</span>
              </button>

              <button
                onClick={async () => {
                  const imported = await importDocumentFileNativeOrWeb();
                  if (imported) {
                    setFileErrorBanner(null);
                    onImportProjectFile(imported);
                  }
                }}
                style={{ fontFamily: "'Chivo', sans-serif" }}
                title="Import paragraphs from a .doc, .docx, .txt, or .md manuscript"
                className={`h-[72px] px-1.5 rounded-[3px] border shadow-[0px_4px_4px_0px_rgba(0,0,0,0.25),inset_0px_4px_6px_1px_rgba(0,0,0,0.25)] text-[10px] leading-[12px] tracking-[-0.3px] flex flex-col items-center justify-center gap-1 text-center transition ${
                  isLight
                    ? 'bg-[#908159] hover:bg-[#9e8e64] border-[#62471e] text-[#e1e1e1]'
                    : 'bg-[#be994e] hover:bg-[#cca65a] border-[#62471e] text-[#e1e1e1]'
                }`}
              >
                <FileText className="w-[15px] h-[15px] shrink-0" />
                <span>import .doc/.docx manuscript</span>
              </button>
            </div>
          </div>

          {/* File Error Notice */}
          {fileErrorBanner && (
            <div className="w-[416px] max-w-full mt-4 rounded-[3px] bg-rose-950/70 border border-rose-500/50 px-3 py-2 text-[11px] text-rose-200 flex items-center justify-between">
              <span>{fileErrorBanner}</span>
              <button
                onClick={() => setFileErrorBanner(null)}
                className="text-rose-300 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Optional Search Input When Sidebar Search Icon Clicked */}
          {showSearchFilter && (
            <div className="relative w-[416px] max-w-full mt-4">
              <Search
                className={`w-3.5 h-3.5 absolute left-2.5 top-2 ${
                  isLight ? 'text-[#62471e]' : 'text-zinc-400'
                }`}
              />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter projects by title, genre, or path..."
                style={{ fontFamily: "'Chivo Mono', monospace" }}
                className={`w-full rounded-[3px] border pl-8 pr-7 py-1.5 text-[11px] focus:outline-none ${
                  isLight
                    ? 'bg-[#e2d2b0] border-[#62471e] text-[#473504] placeholder:text-[#62471e]/70 focus:border-[#473504]'
                    : 'bg-[#201f1f] border-[#403e3e] text-[#e1e1e1] focus:border-[#0a69b8]'
                }`}
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className={`absolute right-2 top-1.5 ${
                    isLight
                      ? 'text-[#62471e] hover:text-[#473504]'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          {/* Project History Drawer (When "projects & history" or sidebar Clock is active) */}
          {showHistoryDrawer && (
            <div
              className={`w-[416px] max-w-full mt-4 rounded-[3px] border shadow-[2px_4px_4px_0px_rgba(0,0,0,0.25)] p-3 space-y-2 text-xs ${
                isLight
                  ? 'bg-[#a18151] border-[#473504] text-[#eeddb0]'
                  : 'bg-[#201f1f] border-[#403e3e] text-[#e1e1e1]'
              }`}
            >
              <div
                className={`flex items-center justify-between border-b pb-1.5 ${
                  isLight ? 'border-[#62471e]' : 'border-[#323131]'
                }`}
              >
                <span
                  style={{ fontFamily: "'Chivo Mono', monospace" }}
                  className="text-[11px] flex items-center gap-1.5"
                >
                  <Clock
                    className={`w-3.5 h-3.5 ${
                      isLight ? 'text-[#473504]' : 'text-[#0a69b8]'
                    }`}
                  />
                  all projects ({sortedProjects.length})
                </span>
                <button
                  onClick={() => setShowHistoryDrawer(false)}
                  className={
                    isLight
                      ? 'text-[#eeddb0] hover:text-white'
                      : 'text-zinc-400 hover:text-white'
                  }
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
                {sortedProjects.map((proj) => {
                  const wds = countProjectWords(proj);
                  const backupsCount = proj.saveHistory?.length || 0;
                  return (
                    <div
                      key={proj.id}
                      onClick={() => onOpenProject(proj.id, 'page')}
                      className={`p-2 rounded-[2px] border flex items-center justify-between gap-2 cursor-pointer transition ${
                        isLight
                          ? 'bg-[#62471e] hover:bg-[#473504] border-[#473504]'
                          : 'bg-[#1c1c1c] hover:bg-[#2a2929] border-[#323131]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-[11px] text-[#eeddb0] truncate font-medium">
                          {proj.title}
                        </div>
                        <div
                          style={{ fontFamily: "'Chivo Mono', monospace" }}
                          className={`text-[9px] ${
                            isLight ? 'text-[#cebf92]' : 'text-[#a1a1aa]'
                          }`}
                        >
                          {proj.chapters.length} ch · {wds.toLocaleString()} wds ·{' '}
                          {backupsCount} backups · {formatRelativeTime(proj.lastSavedAt)}
                        </div>
                      </div>
                      <span
                        style={{ fontFamily: "'Chivo Mono', monospace" }}
                        className={`text-[9px] shrink-0 ${
                          isLight ? 'text-[#e2d2b0]' : 'text-[#38bdf8]'
                        }`}
                      >
                        open →
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Recent Projects 2-Column Grid (Figma 7:151, 7:169, 7:170, 7:182 & 19:48-19:67) */}
          <div className="w-[416px] max-w-full mt-8 space-y-3">
            <div
              style={{ fontFamily: "'Chivo Mono', monospace" }}
              className={`text-[12.5px] ${
                isLight ? 'text-[#62471e]' : 'text-[#e1e1e1]'
              }`}
            >
              recent projects
            </div>

            {visibleProjects.length === 0 ? (
              <div
                style={{ fontFamily: "'Chivo Mono', monospace" }}
                className={`rounded-[2px] border p-4 text-center text-[11px] ${
                  isLight
                    ? 'bg-[#a18151] border-[#403e3e] text-[#eeddb0]'
                    : 'bg-[#201f1f] border-[#403e3e] text-[#a1a1aa]'
                }`}
              >
                No matching projects found.
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-4">
                {visibleProjects.map((proj) => {
                  const words = countProjectWords(proj);
                  const slug = proj.title
                    .toLowerCase()
                    .replace(/[^a-z0-9]+/g, '-')
                    .replace(/^-|-$/g, '');
                  const displayPath =
                    proj.filePath ||
                    buildDefaultProjectPath(slug || 'novel', runtimeProfile);
                  const isActive = proj.id === activeProjectId;

                  return (
                    <div
                      key={proj.id}
                      onClick={() => onOpenProject(proj.id, 'page')}
                      style={{ fontFamily: "'Chivo Mono', monospace" }}
                      className={`group relative rounded-[2px] border shadow-[2px_4px_4px_0px_rgba(0,0,0,0.25)] px-3.5 py-2.5 min-h-[96px] flex flex-col justify-between cursor-pointer transition ${
                        isLight
                          ? 'bg-[#a18151] hover:bg-[#957649] border-[#403e3e] hover:border-[#473504]'
                          : 'bg-[#201f1f] hover:bg-[#272626] border-[#403e3e] hover:border-[#0a69b8]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div
                          className={`text-[12px] leading-[15px] truncate ${
                            isLight
                              ? 'text-[#eeddb0] group-hover:text-white'
                              : 'text-[#c4c1c1] group-hover:text-white'
                          }`}
                          title={proj.title}
                        >
                          {proj.title}
                        </div>
                        <div className="mt-1.5">
                          <span
                            className={`inline-block px-1.5 py-[1.5px] rounded-[4px] border text-[8.5px] leading-[11px] ${
                              isLight
                                ? 'bg-[#323131] border-[#484848] text-[#cebf92]'
                                : 'bg-[#323131] border-[#423838] text-[#e1e1e1]'
                            }`}
                          >
                            {proj.genre || 'Novel'}
                          </span>
                        </div>
                        <div
                          className={`mt-1.5 text-[8.5px] leading-[11px] truncate ${
                            isLight ? 'text-[#cebf92]' : 'text-[#e1e1e1]/85'
                          }`}
                          title={displayPath}
                        >
                          {displayPath}
                        </div>
                      </div>

                      {/* Default Bottom Row: Word Count + Active Badge */}
                      <div className="mt-2 flex items-center justify-between gap-1.5 group-hover:hidden">
                        <div className="text-[11px] leading-none truncate">
                          <span
                            className={
                              isLight ? 'text-[#e2d2b0]' : 'text-[#e1e1e1]'
                            }
                          >
                            {words.toLocaleString()}
                          </span>{' '}
                          <span
                            className={`text-[10px] ${
                              isLight ? 'text-[#cebf92]' : 'text-[#e1e1e1]/80'
                            }`}
                          >
                            words
                          </span>
                        </div>
                        {isActive && (
                          <span
                            className={`px-2 py-[2px] rounded-[4px] border text-[8px] leading-none shrink-0 ${
                              isLight
                                ? 'bg-[#c4b281] border-[#62471e] text-[#473504]'
                                : 'bg-[#152541] border-[#0a69b8] text-[#e1e1e1]'
                            }`}
                          >
                            Active
                          </span>
                        )}
                      </div>

                      {/* Hover Quick Actions: Publish / Clone / Delete (Integrated in Light & Dark styles) */}
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="mt-2 hidden group-hover:flex items-center justify-between gap-1"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <button
                            type="button"
                            title="Publish or Export this Manuscript (HTML, PDF, DOCX, EPUB)"
                            onClick={() =>
                              onOpenExportPublisher(proj.id, 'print-pdf-book')
                            }
                            className={`px-2 py-[3px] rounded-[3px] border text-[9px] leading-none flex items-center gap-1 transition ${
                              isLight
                                ? 'bg-[#473504] hover:bg-[#332502] border-[#c4b281] text-[#eeddb0]'
                                : 'bg-[#152541] hover:bg-[#0a69b8] border-[#0a69b8] text-[#e1e1e1]'
                            }`}
                          >
                            <BookOpen className="w-2.5 h-2.5 shrink-0" />
                            <span>Publish</span>
                          </button>
                          <button
                            type="button"
                            title="Clone Project as a New Independent Copy"
                            onClick={() => onDuplicateProject(proj.id)}
                            className={`px-2 py-[3px] rounded-[3px] border text-[9px] leading-none flex items-center gap-1 transition ${
                              isLight
                                ? 'bg-[#62471e] hover:bg-[#473504] border-[#473504] text-[#eeddb0]'
                                : 'bg-[#323131] hover:bg-[#424040] border-[#484848] text-[#e1e1e1]'
                            }`}
                          >
                            <Copy className="w-2.5 h-2.5 shrink-0" />
                            <span>Clone</span>
                          </button>
                        </div>
                        {projects.length > 1 && (
                          <button
                            type="button"
                            title="Delete Project from Library"
                            onClick={() => setPendingDeleteProject(proj)}
                            className={`p-1 rounded-[3px] border shrink-0 transition ${
                              isLight
                                ? 'bg-[#62471e] hover:bg-rose-900 border-[#473504] text-[#eeddb0] hover:text-white'
                                : 'bg-[#323131] hover:bg-rose-950/90 border-[#484848] hover:border-rose-500/70 text-[#8c8c96] hover:text-rose-300'
                            }`}
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Showing X/Y show more > Footer (Figma 7:182 & 19:13) */}
            <div
              style={{ fontFamily: "'Chivo Mono', monospace" }}
              className={`flex items-center justify-end gap-1.5 text-[10.5px] ${
                isLight ? 'text-[#62471e]' : 'text-[#e1e1e1]'
              }`}
            >
              <span>
                Showing {visibleProjects.length}/{filteredProjects.length}
              </span>
              {filteredProjects.length > 2 && (
                <button
                  type="button"
                  onClick={() => setShowAllProjects((prev) => !prev)}
                  className={`transition ${
                    isLight
                      ? 'text-[#473504] hover:text-black underline-offset-2 hover:underline'
                      : 'text-[#e1e1e1] hover:text-[#38bdf8]'
                  }`}
                >
                  {showAllProjects ? 'show less' : 'show more >'}
                </button>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* MODAL: START A NEW PROJECT */}
      {showNewProjectModal && (
        <div
          onClick={() => setShowNewProjectModal(false)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[#222222] border border-zinc-700 rounded-xl shadow-2xl overflow-hidden text-xs"
          >
            <div className="flex items-center justify-between px-4 py-3 bg-[#1a1a1a] border-b border-zinc-800">
              <div className="flex items-center gap-2 font-semibold text-sm text-white">
                <SquarePen className="w-4 h-4 text-[#0d84e8]" />
                <span>Start a New Manuscript Project</span>
              </div>
              <button
                onClick={() => setShowNewProjectModal(false)}
                className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="p-4 space-y-3.5">
              <p className="text-[11px] text-zinc-400 leading-relaxed">
                Creates a brand-new, self-contained project workspace with its
                own Manuscript Tree, Meso Page Writer, Micro DOM, and unified
                Story Canvas &amp; Codex Directory.
              </p>

              <div>
                <label className="block text-[11px] font-medium text-zinc-300 mb-1">
                  Project / Book Title
                </label>
                <input
                  type="text"
                  autoFocus
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. The Obsidian Archive"
                  className="w-full bg-[#161616] border border-zinc-700 rounded-md px-3 py-2 text-zinc-100 focus:outline-none focus:border-[#0d84e8]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-zinc-300 mb-1">
                    Author Name
                  </label>
                  <input
                    type="text"
                    value={newAuthor}
                    onChange={(e) => setNewAuthor(e.target.value)}
                    placeholder="Author name"
                    className="w-full bg-[#161616] border border-zinc-700 rounded-md px-2.5 py-1.5 text-zinc-100 focus:outline-none focus:border-[#0d84e8]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-zinc-300 mb-1">
                    Category Tag
                  </label>
                  <select
                    value={newGenre}
                    onChange={(e) => setNewGenre(e.target.value)}
                    className="w-full bg-[#161616] border border-zinc-700 rounded-md px-2.5 py-1.5 text-zinc-100 focus:outline-none focus:border-[#0d84e8]"
                  >
                    <option value="Novel">Novel</option>
                    <option value="Sci-Fi">Sci-Fi</option>
                    <option value="Fantasy">Fantasy</option>
                    <option value="Mystery">Mystery / Noir</option>
                    <option value="Thriller">Thriller</option>
                    <option value="Novella">Novella</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-zinc-300 mb-1">
                    Target Word Goal
                  </label>
                  <input
                    type="number"
                    min={100}
                    step={1}
                    value={newTargetWordsInput}
                    onChange={(e) => setNewTargetWordsInput(e.target.value)}
                    placeholder="50000"
                    className="w-full bg-[#161616] border border-zinc-700 rounded-md px-2.5 py-1.5 font-mono text-zinc-100 focus:outline-none focus:border-[#0d84e8]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-zinc-300 mb-1">
                    Save Location Path (.ink)
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={newCustomPath}
                      onChange={(e) => setNewCustomPath(e.target.value)}
                      placeholder={effectivePath}
                      className="flex-1 min-w-0 bg-[#161616] border border-zinc-700 rounded-md px-2.5 py-1.5 font-mono text-[11px] text-zinc-300 focus:outline-none focus:border-[#0d84e8]"
                    />
                    <button
                      type="button"
                      title="Choose custom folder where this .ink project will be saved"
                      onClick={async () => {
                        const chosenDir = await pickFolderPath(
                          'Choose Folder to Save New Project (.ink)',
                          runtimeProfile?.saves_dir
                        );
                        if (chosenDir) {
                          const sep = chosenDir.includes('\\') ? '\\' : '/';
                          const cleanDir = chosenDir.replace(/[\\/]+$/, '');
                          setNewCustomPath(
                            `${cleanDir}${sep}${derivedPathSlug || 'untitled-novel'}.ink`
                          );
                        }
                      }}
                      className="px-2 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-[11px] font-medium shrink-0 flex items-center gap-1"
                    >
                      <FolderOpen className="w-3 h-3 text-sky-400" />
                      Browse…
                    </button>
                  </div>
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-zinc-800">
                <button
                  type="button"
                  onClick={() => setShowNewProjectModal(false)}
                  className="px-3 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded bg-[#0d84e8] hover:bg-[#1890f5] text-white font-semibold"
                >
                  Create &amp; Open Project
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: STUDIO SETTINGS */}
      {showSettingsModal && (
        <div
          onClick={() => setShowSettingsModal(false)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-[#222222] border border-zinc-700 rounded-xl shadow-2xl p-4 space-y-3 text-xs"
          >
            <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
              <span className="font-semibold text-sm text-white flex items-center gap-2">
                <Settings className="w-4 h-4 text-sky-400" />
                Inked Studio Settings
              </span>
              <button
                onClick={() => setShowSettingsModal(false)}
                className="text-zinc-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 text-zinc-300">
              {onToggleUiTheme && (
                <div className="p-2.5 rounded bg-[#181818] border border-zinc-800 flex items-center justify-between">
                  <div>
                    <div className="font-semibold text-zinc-100">
                      Studio Appearance Theme
                    </div>
                    <div className="text-[11px] text-zinc-400">
                      Choose between Dark Studio or Warm Editorial Parchment Light Mode.
                    </div>
                  </div>
                  <button
                    onClick={onToggleUiTheme}
                    className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 shrink-0"
                  >
                    {uiTheme === 'light' ? (
                      <>
                        <Moon className="w-3.5 h-3.5 text-indigo-400" />
                        <span>Dark Mode</span>
                      </>
                    ) : (
                      <>
                        <Sun className="w-3.5 h-3.5 text-amber-400" />
                        <span>Warm Light</span>
                      </>
                    )}
                  </button>
                </div>
              )}

              <div className="p-2.5 rounded bg-[#181818] border border-zinc-800 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-zinc-100 flex items-center gap-1.5">
                    <HardDrive className="w-3.5 h-3.5 text-emerald-400" />
                    Desktop Storage Folder (Saves, History, Logs)
                  </div>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300">
                    {runtimeProfile?.is_custom_data_dir
                      ? 'Custom Folder'
                      : 'Inside Install Dir'}
                  </span>
                </div>
                <div className="text-[10px] font-mono text-zinc-400 bg-zinc-950 border border-zinc-800 rounded p-2 space-y-1">
                  <div className="truncate" title={runtimeProfile?.data_dir}>
                    Root: <span className="text-zinc-200">{runtimeProfile?.data_dir || 'InkedData'}</span>
                  </div>
                  <div className="truncate text-zinc-500">
                    Saves: {runtimeProfile?.saves_dir || 'InkedData/saves'}
                  </div>
                  <div className="truncate text-zinc-500">
                    History: {runtimeProfile?.history_dir || 'InkedData/history'} · Logs: {runtimeProfile?.logs_dir || 'InkedData/logs'}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void openDataFolderInExplorer('data')}
                    className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 flex items-center gap-1"
                  >
                    <FolderOpen className="w-3 h-3 text-sky-400" />
                    Open Folder
                  </button>
                  {onChangeDataDirectory && (
                    <button
                      type="button"
                      onClick={() => void onChangeDataDirectory()}
                      className="px-2 py-1 rounded bg-[#0d84e8]/20 hover:bg-[#0d84e8]/30 border border-[#0d84e8]/50 text-sky-200"
                    >
                      Change Default Folder…
                    </button>
                  )}
                  {runtimeProfile?.is_custom_data_dir && onResetDataDirectory && (
                    <button
                      type="button"
                      onClick={() => void onResetDataDirectory()}
                      className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-300"
                    >
                      Reset to Installed Folder
                    </button>
                  )}
                  {onOpenStorageAndLogs && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowSettingsModal(false);
                        onOpenStorageAndLogs();
                      }}
                      className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 ml-auto"
                    >
                      View Logs &amp; History
                    </button>
                  )}
                </div>
              </div>

              <div className="p-2.5 rounded bg-[#181818] border border-zinc-800">
                <div className="font-semibold text-zinc-100">
                  Hardware Optimization Profile
                </div>
                <div className="text-[11px] text-zinc-400 mt-0.5">
                  Low-RAM Desktop Target (8 GB RAM / GTX 1650 GPU). Undo buffer
                  capped at 15 steps; canvas images compressed automatically.
                </div>
              </div>

              <div className="p-2.5 rounded bg-[#181818] border border-zinc-800 flex items-center justify-between">
                <div>
                  <div className="font-semibold text-zinc-100">
                    Restore Default Demo Manuscripts
                  </div>
                  <div className="text-[11px] text-zinc-400">
                    Re-adds the 3 sample manuscripts if they were deleted.
                  </div>
                </div>
                <button
                  onClick={() => {
                    onResetDemoLibrary();
                    setShowSettingsModal(false);
                  }}
                  className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 shrink-0"
                >
                  Restore Samples
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CONFIRM PROJECT DELETION */}
      {pendingDeleteProject && (
        <div
          onClick={() => setPendingDeleteProject(null)}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-[#222222] border border-rose-500/40 rounded-xl shadow-2xl p-4 space-y-3 text-xs"
          >
            <div className="flex items-center gap-2 font-semibold text-sm text-white">
              <Trash2 className="w-4 h-4 text-rose-400" />
              <span>Delete &ldquo;{pendingDeleteProject.title}&rdquo;?</span>
            </div>
            <p className="text-zinc-400 leading-relaxed">
              This removes the project from your Inked library. Any{' '}
              <code className="text-zinc-200">.ink</code> files and physical
              snapshots in <code className="text-zinc-200">backups/</code>{' '}
              stay on disk and can be reopened later.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-800">
              <button
                onClick={() => setPendingDeleteProject(null)}
                className="px-3 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
              >
                Cancel
              </button>
              <button
                autoFocus
                onClick={() => {
                  onDeleteProject(pendingDeleteProject.id);
                  setPendingDeleteProject(null);
                }}
                className="px-3 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-semibold"
              >
                Delete Project
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
