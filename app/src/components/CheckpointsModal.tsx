import React, { useEffect, useState } from 'react';
import {
  NovelProject,
  ProjectBackupEntry,
  SceneNode,
  SceneSnapshot,
} from '../types/novel';
import {
  DiskBackupMetadata,
  exportManuscriptFile,
  listPhysicalBackups,
  loadPhysicalBackupFromDisk,
  openBackupsFolderInExplorer,
  openDataFolderInExplorer,
  readStudioLogs,
  RuntimeProfile,
} from '../lib/tauriBridge';
import {
  ArchiveRestore,
  Clock,
  Download,
  FileText,
  FolderOpen,
  HardDrive,
  History,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react';

interface CheckpointsModalProps {
  isOpen: boolean;
  initialTab?: 'checkpoints' | 'disk' | 'scene-diff' | 'storage';
  onClose: () => void;
  saveHistory: ProjectBackupEntry[];
  activeScene: SceneNode;
  runtimeProfile?: RuntimeProfile | null;
  onChangeDataDirectory?: () => Promise<void>;
  onResetDataDirectory?: () => Promise<void>;
  onUpdateActiveScene: (next: SceneNode, immediateHistory?: boolean) => void;
  onCreateProjectBackup: (label: string) => void;
  onRestoreProjectBackup: (entry: ProjectBackupEntry) => void;
  onRestoreFullProjectFromDiskBackup?: (restored: NovelProject) => void;
  onExportBackupFile: (entry: ProjectBackupEntry) => void;
}

export const CheckpointsModal: React.FC<CheckpointsModalProps> = ({
  isOpen,
  initialTab = 'checkpoints',
  onClose,
  saveHistory,
  activeScene,
  runtimeProfile,
  onChangeDataDirectory,
  onResetDataDirectory,
  onUpdateActiveScene,
  onCreateProjectBackup,
  onRestoreProjectBackup,
  onRestoreFullProjectFromDiskBackup,
  onExportBackupFile,
}) => {
  const [activeTab, setActiveTab] = useState<
    'checkpoints' | 'disk' | 'scene-diff' | 'storage'
  >(initialTab);
  const [backupLabel, setBackupLabel] = useState<string>('');
  const [snapshotLabel, setSnapshotLabel] = useState<string>('');
  const [selectedSnapshotId, setSelectedSnapshotId] = useState<string>(
    activeScene.snapshots[0]?.id || ''
  );
  const [diskBackups, setDiskBackups] = useState<DiskBackupMetadata[]>([]);
  const [diskFolderMsg, setDiskFolderMsg] = useState<string>('');
  const [studioLogs, setStudioLogs] = useState<string[]>([]);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);

  const refreshDiskBackups = async () => {
    setIsRefreshing(true);
    try {
      const [list, logs] = await Promise.all([
        listPhysicalBackups(),
        readStudioLogs(150),
      ]);
      setDiskBackups(list);
      setStudioLogs(logs);
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (isOpen) {
      void refreshDiskBackups();
    }
  }, [isOpen, saveHistory.length]);

  useEffect(() => {
    if (
      !activeScene.snapshots.some((s) => s.id === selectedSnapshotId)
    ) {
      setSelectedSnapshotId(activeScene.snapshots[0]?.id || '');
    }
  }, [activeScene.id, activeScene.snapshots, selectedSnapshotId]);

  // Keyboard shortcut: Escape to close
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const createSceneSnapshot = () => {
    const snap: SceneSnapshot = {
      id: `snap-${Date.now()}`,
      timestamp: new Date().toISOString(),
      label:
        snapshotLabel.trim() ||
        `Snapshot (${new Date().toLocaleTimeString()})`,
      blocks: JSON.parse(JSON.stringify(activeScene.blocks)),
    };
    const nextSnapshots = [snap, ...activeScene.snapshots];
    onUpdateActiveScene({ ...activeScene, snapshots: nextSnapshots }, true);
    setSelectedSnapshotId(snap.id);
    setSnapshotLabel('');
  };

  const selectedSnapshot =
    activeScene.snapshots.find((s) => s.id === selectedSnapshotId) ||
    activeScene.snapshots[0];

  const restoreSceneSnapshot = (snap: SceneSnapshot) => {
    onUpdateActiveScene(
      {
        ...activeScene,
        blocks: JSON.parse(JSON.stringify(snap.blocks)),
      },
      true
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[85vh] bg-zinc-900 border border-zinc-700/80 rounded-xl shadow-2xl flex flex-col overflow-hidden text-zinc-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-zinc-800 bg-zinc-950/80">
          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-indigo-500/10 border border-indigo-500/30 text-indigo-400">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-zinc-100">
                Checkpoints, Scene Diffs &amp; Physical Backups
              </h2>
              <p className="text-xs text-zinc-400">
                Review timestamped manuscript checkpoints, scene-level block diffs, and disk backups.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono bg-zinc-800 border border-zinc-700 rounded text-zinc-400">
              ESC
            </kbd>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 transition"
              title="Close"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Tab Strip & Actions Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3 bg-zinc-900 border-b border-zinc-800 text-xs">
          <div className="flex items-center gap-1.5 bg-zinc-950 p-1 rounded-lg border border-zinc-800">
            <button
              onClick={() => setActiveTab('checkpoints')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium transition ${
                activeTab === 'checkpoints'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>Project Checkpoints ({saveHistory.length})</span>
            </button>

            <button
              onClick={() => setActiveTab('disk')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium transition ${
                activeTab === 'disk'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900'
              }`}
            >
              <HardDrive className="w-3.5 h-3.5" />
              <span>Physical Disk Backups ({diskBackups.length})</span>
            </button>

            <button
              onClick={() => setActiveTab('scene-diff')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium transition ${
                activeTab === 'scene-diff'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              <span>Scene Diff Viewer ({activeScene.snapshots.length})</span>
            </button>

            <button
              onClick={() => {
                setActiveTab('storage');
                void refreshDiskBackups();
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md font-medium transition ${
                activeTab === 'storage'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>Storage &amp; Logs ({studioLogs.length})</span>
            </button>
          </div>

          {/* Quick Manual Checkpoint Creator */}
          {activeTab !== 'scene-diff' && activeTab !== 'storage' && (
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={backupLabel}
                onChange={(e) => setBackupLabel(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    onCreateProjectBackup(
                      backupLabel.trim() || 'Manual Checkpoint'
                    );
                    setBackupLabel('');
                  }
                }}
                placeholder="Label (e.g., Act 1 Climax drafted)..."
                className="bg-zinc-950 border border-zinc-700 rounded-md px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 w-56 focus:outline-none focus:border-indigo-500"
              />
              <button
                onClick={() => {
                  onCreateProjectBackup(
                    backupLabel.trim() || 'Manual Checkpoint'
                  );
                  setBackupLabel('');
                }}
                className="px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium flex items-center gap-1.5 transition shadow-sm"
              >
                <Plus className="w-3.5 h-3.5" /> Save Checkpoint
              </button>
            </div>
          )}
        </div>

        {/* Tab 1: In-Memory / Project Checkpoints */}
        {activeTab === 'checkpoints' && (
          <div className="flex-1 overflow-y-auto p-6 space-y-3">
            {saveHistory.length === 0 ? (
              <div className="text-center py-16 text-zinc-500 space-y-2">
                <Clock className="w-10 h-10 mx-auto opacity-40 text-zinc-400" />
                <p className="text-sm text-zinc-400">
                  No timestamped checkpoints recorded yet.
                </p>
                <p className="text-xs text-zinc-500">
                  Every manual save (Ctrl+S) or checkpoint creation writes a point-in-time snapshot here.
                </p>
              </div>
            ) : (
              saveHistory.map((entry, idx) => {
                const dateObj = new Date(entry.timestamp);
                const formattedDate = dateObj.toLocaleDateString(undefined, {
                  year: 'numeric',
                  month: 'short',
                  day: '2-digit',
                });
                const formattedTime = dateObj.toLocaleTimeString(undefined, {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                });

                return (
                  <div
                    key={entry.id}
                    className="bg-zinc-950/70 border border-zinc-800 hover:border-zinc-700/80 rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3 transition"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-indigo-950 text-indigo-300 border border-indigo-800">
                          #{saveHistory.length - idx}
                        </span>
                        <span className="text-sm font-semibold text-zinc-100 truncate">
                          {entry.label}
                        </span>
                        <span className="text-xs font-mono text-emerald-400 shrink-0">
                          {formattedDate} · {formattedTime}
                        </span>
                      </div>

                      <div className="text-xs font-mono text-zinc-400 flex items-center gap-2.5">
                        <span>{entry.totalWords.toLocaleString()} words</span>
                        <span>·</span>
                        <span>{entry.chapterCount} chapters</span>
                        <span>·</span>
                        <span>{entry.sceneCount} scenes</span>
                        {entry.diskPath && (
                          <>
                            <span>·</span>
                            <span
                              className="text-zinc-500 truncate max-w-xs"
                              title={entry.diskPath}
                            >
                              {entry.diskPath}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 text-xs shrink-0">
                      <button
                        onClick={() => onExportBackupFile(entry)}
                        className="px-2.5 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 flex items-center gap-1.5 transition"
                      >
                        <Download className="w-3.5 h-3.5 text-indigo-400" />
                        Export .ink
                      </button>

                      <button
                        onClick={() => {
                          onRestoreProjectBackup(entry);
                          onClose();
                        }}
                        className="px-3 py-1.5 rounded-md bg-amber-600/20 hover:bg-amber-600/35 border border-amber-500/50 text-amber-200 flex items-center gap-1.5 font-medium transition"
                      >
                        <ArchiveRestore className="w-3.5 h-3.5" />
                        Restore Snapshot
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* Tab 2: Physical Disk Backups (backups/*.ink) */}
        {activeTab === 'disk' && (
          <div className="flex-1 overflow-y-auto p-6 space-y-4">
            <div className="bg-zinc-950/80 border border-zinc-800 rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <div className="font-semibold text-emerald-400 flex items-center gap-1.5">
                  <HardDrive className="w-4 h-4" />
                  Physical Disk History: {runtimeProfile?.history_dir || 'InkedData/history/*.ink'}
                </div>
                <div className="text-zinc-400 mt-0.5">
                  Standalone complete project files auto-saved every 15 minutes and on manual checkpoints inside your Inked data folder.
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => void refreshDiskBackups()}
                  disabled={isRefreshing}
                  className="px-2.5 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 flex items-center gap-1.5 transition"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 text-zinc-400 ${
                      isRefreshing ? 'animate-spin' : ''
                    }`}
                  />
                  Refresh
                </button>
                <button
                  onClick={async () => {
                    const folder = await openBackupsFolderInExplorer();
                    setDiskFolderMsg(`Opened folder: ${folder}`);
                  }}
                  className="px-3 py-1.5 rounded-md bg-indigo-600/25 hover:bg-indigo-600/40 border border-indigo-500/50 text-indigo-200 flex items-center gap-1.5 font-medium transition"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-indigo-400" />
                  Open in Explorer
                </button>
              </div>
            </div>

            {diskFolderMsg && (
              <div className="text-xs font-mono text-emerald-400 bg-emerald-950/30 border border-emerald-800/50 rounded-md px-3 py-1.5">
                {diskFolderMsg}
              </div>
            )}

            {diskBackups.length === 0 ? (
              <div className="text-center py-12 text-zinc-500 text-xs">
                No physical backups detected on disk yet. Click &ldquo;Save Checkpoint&rdquo; above to generate one immediately.
              </div>
            ) : (
              <div className="space-y-2.5">
                {diskBackups.map((file) => (
                  <div
                    key={file.full_path}
                    className="bg-zinc-950/70 border border-zinc-800 hover:border-zinc-700/80 rounded-lg p-3 flex flex-wrap items-center justify-between gap-3 text-xs transition"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-mono font-semibold text-zinc-100 truncate">
                        {file.filename}
                      </div>
                      <div className="font-mono text-[11px] text-zinc-500 truncate">
                        {file.full_path} · {(file.size_bytes / 1024).toFixed(1)}{' '}
                        KB
                        {file.modified_epoch_ms > 0
                          ? ` · ${new Date(
                              file.modified_epoch_ms
                            ).toLocaleString()}`
                          : ''}
                      </div>
                    </div>

                    {onRestoreFullProjectFromDiskBackup && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          title="Choose any folder on disk to save a copy of this history snapshot"
                          onClick={async () => {
                            const loaded = await loadPhysicalBackupFromDisk(
                              file.full_path
                            );
                            if (loaded) {
                              const dest = await exportManuscriptFile(
                                file.filename,
                                JSON.stringify(loaded, null, 2),
                                { askSaveAs: true }
                              );
                              if (dest) {
                                setDiskFolderMsg(`Saved backup copy -> ${dest}`);
                              }
                            }
                          }}
                          className="px-2.5 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 flex items-center gap-1 transition"
                        >
                          <Download className="w-3.5 h-3.5 text-indigo-400" />
                          Save As…
                        </button>
                        <button
                          onClick={async () => {
                            const loaded = await loadPhysicalBackupFromDisk(
                              file.full_path
                            );
                            if (loaded) {
                              onRestoreFullProjectFromDiskBackup(loaded);
                              onClose();
                            }
                          }}
                          className="px-3 py-1.5 rounded-md bg-amber-600/20 hover:bg-amber-600/40 border border-amber-500/50 text-amber-200 flex items-center gap-1.5 font-medium transition"
                        >
                          <ArchiveRestore className="w-3.5 h-3.5" />
                          Load This .ink File
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Scene Snapshots & Visual Diff Viewer */}
        {activeTab === 'scene-diff' && (
          <div className="flex-1 overflow-y-auto p-6 space-y-5">
            <div className="bg-zinc-950/80 border border-zinc-800 rounded-lg p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-mono text-zinc-400">
                  ACTIVE SCENE FOR SNAPSHOT DIFFING:
                </div>
                <div className="text-sm font-semibold text-zinc-100">
                  {activeScene.title} ({activeScene.blocks.length} current blocks)
                </div>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={snapshotLabel}
                  onChange={(e) => setSnapshotLabel(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') createSceneSnapshot();
                  }}
                  placeholder="Scene snapshot name..."
                  className="bg-zinc-950 border border-zinc-700 rounded-md px-2.5 py-1.5 text-xs text-zinc-100 w-56 focus:outline-none focus:border-indigo-500"
                />
                <button
                  onClick={createSceneSnapshot}
                  className="px-3 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" /> Save Scene Snapshot
                </button>
              </div>
            </div>

            {activeScene.snapshots.length === 0 ? (
              <div className="text-center py-12 text-zinc-500 text-xs">
                No snapshots recorded for this scene yet. Click &ldquo;Save Scene Snapshot&rdquo; above to capture one for side-by-side diffing.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 bg-zinc-950/60 border border-zinc-800 rounded-lg p-3 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="text-zinc-400">Compare Snapshot:</span>
                    <select
                      value={selectedSnapshot?.id || ''}
                      onChange={(e) => setSelectedSnapshotId(e.target.value)}
                      className="bg-zinc-950 border border-zinc-700 rounded-md px-2.5 py-1 text-zinc-100"
                    >
                      {activeScene.snapshots.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label} — {new Date(s.timestamp).toLocaleString()}
                        </option>
                      ))}
                    </select>
                  </div>

                  {selectedSnapshot && (
                    <button
                      onClick={() => {
                        restoreSceneSnapshot(selectedSnapshot);
                        onClose();
                      }}
                      className="px-3 py-1.5 rounded-md bg-amber-600/20 hover:bg-amber-600/40 border border-amber-500/50 text-amber-200 flex items-center gap-1.5 font-medium"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Restore This Snapshot to Scene
                    </button>
                  )}
                </div>

                {selectedSnapshot && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="bg-zinc-950/60 border border-zinc-800 rounded-lg p-4 space-y-2">
                      <div className="text-xs font-mono uppercase text-amber-400 border-b border-zinc-800 pb-2">
                        Historical Snapshot: {selectedSnapshot.label} (
                        {selectedSnapshot.blocks.length} blocks)
                      </div>
                      {selectedSnapshot.blocks.map((oldBlk, idx) => {
                        const liveMatch = activeScene.blocks.find(
                          (b) => b.id === oldBlk.id
                        );
                        const isChanged =
                          !liveMatch || liveMatch.text !== oldBlk.text;

                        return (
                          <div
                            key={oldBlk.id}
                            style={{
                              overflowWrap: 'anywhere',
                              wordBreak: 'break-word',
                            }}
                            className={`p-2.5 rounded border text-xs ${
                              !liveMatch
                                ? 'bg-rose-950/30 border-rose-700/60 text-rose-200'
                                : isChanged
                                ? 'bg-amber-950/30 border-amber-700/60 text-amber-100'
                                : 'bg-zinc-950 border-zinc-800 text-zinc-400'
                            }`}
                          >
                            <div className="flex justify-between font-mono text-[10px] mb-1 opacity-75">
                              <span>
                                #{idx + 1} [{oldBlk.type}]
                              </span>
                              <span>
                                {!liveMatch
                                  ? 'REMOVED IN CURRENT'
                                  : isChanged
                                  ? 'MODIFIED'
                                  : 'UNCHANGED'}
                              </span>
                            </div>
                            <div>{oldBlk.text}</div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="bg-zinc-950/60 border border-zinc-800 rounded-lg p-4 space-y-2">
                      <div className="text-xs font-mono uppercase text-emerald-400 border-b border-zinc-800 pb-2">
                        Current Live Scene ({activeScene.blocks.length} blocks)
                      </div>
                      {activeScene.blocks.map((currBlk, idx) => {
                        const oldMatch = selectedSnapshot.blocks.find(
                          (b) => b.id === currBlk.id
                        );
                        const isModified =
                          oldMatch && oldMatch.text !== currBlk.text;

                        return (
                          <div
                            key={currBlk.id}
                            style={{
                              overflowWrap: 'anywhere',
                              wordBreak: 'break-word',
                            }}
                            className={`p-2.5 rounded border text-xs ${
                              !oldMatch
                                ? 'bg-emerald-950/30 border-emerald-700/60 text-emerald-100'
                                : isModified
                                ? 'bg-amber-950/30 border-amber-700/60 text-amber-100'
                                : 'bg-zinc-950 border-zinc-800 text-zinc-400'
                            }`}
                          >
                            <div className="flex justify-between font-mono text-[10px] mb-1 opacity-75">
                              <span>
                                #{idx + 1} [{currBlk.type}]
                              </span>
                              <span>
                                {!oldMatch
                                  ? 'NEW BLOCK'
                                  : isModified
                                  ? 'MODIFIED'
                                  : 'UNCHANGED'}
                              </span>
                            </div>
                            <div>{currBlk.text}</div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Tab 4: Desktop Local Storage Paths & Activity Logs */}
        {activeTab === 'storage' && (
          <div className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
            <div className="bg-zinc-950/80 border border-zinc-800 rounded-lg p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-zinc-100 flex items-center gap-2 text-sm">
                    <HardDrive className="w-4 h-4 text-emerald-400" />
                    Desktop Storage Folders (InkedData)
                  </div>
                  <p className="text-zinc-400 mt-0.5">
                    Default data directory lives inside your installed folder for saves, version history, exports, and logs. You can relocate it anytime.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {onChangeDataDirectory && (
                    <button
                      onClick={() => void onChangeDataDirectory()}
                      className="px-3 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white font-medium transition"
                    >
                      Change Default Data Folder…
                    </button>
                  )}
                  {runtimeProfile?.is_custom_data_dir && onResetDataDirectory && (
                    <button
                      onClick={() => void onResetDataDirectory()}
                      className="px-3 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 transition"
                    >
                      Reset to Installed Folder
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-1">
                {[
                  {
                    label: 'Installed App Folder',
                    path: runtimeProfile?.install_dir || 'Installed Folder',
                    sub: 'install' as const,
                  },
                  {
                    label: runtimeProfile?.is_custom_data_dir
                      ? 'Active Data Root (Custom)'
                      : 'Active Data Root (Default Inside Install)',
                    path: runtimeProfile?.data_dir || 'InkedData',
                    sub: 'data' as const,
                  },
                  {
                    label: 'Project Saves (.ink & Library)',
                    path: runtimeProfile?.saves_dir || 'InkedData/saves',
                    sub: 'saves' as const,
                  },
                  {
                    label: 'Version History & Checkpoints',
                    path: runtimeProfile?.history_dir || 'InkedData/history',
                    sub: 'history' as const,
                  },
                  {
                    label: 'Application Logs',
                    path: runtimeProfile?.logs_dir || 'InkedData/logs',
                    sub: 'logs' as const,
                  },
                  {
                    label: 'Default Exports Folder',
                    path: runtimeProfile?.exports_dir || 'InkedData/exports',
                    sub: 'exports' as const,
                  },
                ].map((item) => (
                  <div
                    key={item.sub}
                    className="p-2.5 rounded bg-zinc-900 border border-zinc-800 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-zinc-200">
                        {item.label}
                      </div>
                      <div
                        className="font-mono text-[10px] text-zinc-400 truncate"
                        title={item.path}
                      >
                        {item.path}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        const opened = await openDataFolderInExplorer(item.sub);
                        setDiskFolderMsg(`Opened: ${opened}`);
                      }}
                      className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-[10px] flex items-center gap-1 shrink-0"
                    >
                      <FolderOpen className="w-3 h-3 text-sky-400" />
                      Open
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-zinc-950/80 border border-zinc-800 rounded-lg p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-semibold text-zinc-100 flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-sky-400" />
                    Desktop Activity, Save &amp; Backup Logs
                  </div>
                  <div className="text-[11px] text-zinc-500 font-mono">
                    {runtimeProfile?.logs_dir || 'InkedData/logs'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void refreshDiskBackups()}
                  className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 flex items-center gap-1.5"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 text-zinc-400 ${
                      isRefreshing ? 'animate-spin' : ''
                    }`}
                  />
                  Refresh Logs
                </button>
              </div>

              <pre className="p-3 rounded bg-zinc-900 border border-zinc-800 text-[11px] font-mono text-zinc-300 max-h-60 overflow-y-auto whitespace-pre-wrap leading-relaxed">
                {studioLogs.length > 0
                  ? studioLogs.join('\n')
                  : 'No studio activity log lines recorded yet for this session.'}
              </pre>
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="px-6 py-3 bg-zinc-950/90 border-t border-zinc-800 flex items-center justify-between text-xs text-zinc-500">
          <span>
            Inked Native Safeguard · All backups &amp; scene snapshots are kept locally on your machine
          </span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 transition"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
