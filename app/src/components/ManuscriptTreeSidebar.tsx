import React, { useRef, useState } from 'react';
import {
  ChapterNode,
  NovelProject,
  renumberChaptersAndScenes,
  SceneNode,
} from '../types/novel';
import { importDocumentFileNativeOrWeb } from '../lib/tauriBridge';
import {
  Check,
  Copy,
  Edit3,
  FileText,
  FolderOpen,
  FolderPlus,
  FolderTree,
  GripVertical,
  PanelLeftClose,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';

interface ManuscriptTreeSidebarProps {
  project: NovelProject;
  savedProjectsList: { id: string; title: string; author: string; lastSavedAt: string }[];
  activeChapterId: string;
  activeSceneId: string;
  onSelectScene: (chapterId: string, sceneId: string) => void;
  onUpdateChapters: (nextChapters: ChapterNode[]) => void;
  onAddChapter: () => void;
  onAddSceneToChapter: (chapterId: string) => void;
  showActLabels?: boolean;
  onToggleShowActLabels?: () => void;
  onToggleSidebar?: () => void;
  onCreateNewProject: (title: string, author: string, genre: string) => void;
  onSwitchProject: (projectId: string) => void;
  onImportProjectFile: (imported: NovelProject) => void;
}

interface TreeDragItem {
  kind: 'chapter';
  chapterId: string;
}

export const ManuscriptTreeSidebar: React.FC<ManuscriptTreeSidebarProps> = ({
  project,
  savedProjectsList,
  activeChapterId,
  activeSceneId,
  onSelectScene,
  onUpdateChapters,
  onAddChapter,
  onAddSceneToChapter,
  showActLabels = false,
  onToggleShowActLabels,
  onToggleSidebar,
  onCreateNewProject,
  onSwitchProject,
  onImportProjectFile,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<string>('');
  const [dragItem, setDragItem] = useState<TreeDragItem | null>(null);
  const [dropHoverId, setDropHoverId] = useState<string | null>(null);

  // Project Manager Drawer State
  const [showProjectModal, setShowProjectModal] = useState<boolean>(false);
  const [newProjTitle, setNewProjTitle] = useState<string>('');
  const [newProjAuthor, setNewProjAuthor] = useState<string>(project.author);
  const [newProjGenre, setNewProjGenre] = useState<string>('Fiction');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const startRename = (id: string, currentTitle: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingId(id);
    setEditDraft(currentTitle);
  };

  const commitRenameChapter = (chapterId: string) => {
    if (!editDraft.trim()) {
      setEditingId(null);
      return;
    }
    onUpdateChapters(
      project.chapters.map((ch) =>
        ch.id === chapterId ? { ...ch, title: editDraft.trim() } : ch
      )
    );
    setEditingId(null);
  };

  const commitRenameScene = (chapterId: string, sceneId: string) => {
    if (!editDraft.trim()) {
      setEditingId(null);
      return;
    }
    onUpdateChapters(
      project.chapters.map((ch) =>
        ch.id !== chapterId
          ? ch
          : {
              ...ch,
              scenes: ch.scenes.map((sc) =>
                sc.id === sceneId ? { ...sc, title: editDraft.trim() } : sc
              ),
            }
      )
    );
    setEditingId(null);
  };

  const changeChapterAct = (chapterId: string, nextAct: 1 | 2 | 3) => {
    onUpdateChapters(
      project.chapters.map((ch) =>
        ch.id === chapterId ? { ...ch, act: nextAct } : ch
      )
    );
  };

  const deleteChapter = (chapterId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (project.chapters.length <= 1) return;
    const nextChapters = renumberChaptersAndScenes(
      project.chapters.filter((ch) => ch.id !== chapterId)
    );
    onUpdateChapters(nextChapters);
    if (activeChapterId === chapterId && nextChapters[0]) {
      onSelectScene(
        nextChapters[0].id,
        nextChapters[0].scenes[0]?.id || ''
      );
    }
  };

  const duplicateScene = (
    chapterId: string,
    scene: SceneNode,
    sceneIdx: number,
    e: React.MouseEvent
  ) => {
    e.stopPropagation();
    const cloned: SceneNode = {
      ...JSON.parse(JSON.stringify(scene)),
      id: `sc-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      title: `${scene.title} (Copy)`,
      blocks: scene.blocks.map((b) => ({
        ...b,
        id: `blk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      })),
    };
    const nextChapters = renumberChaptersAndScenes(
      project.chapters.map((ch) => {
        if (ch.id !== chapterId) return ch;
        const nextScenes = [...ch.scenes];
        nextScenes.splice(sceneIdx + 1, 0, cloned);
        return { ...ch, scenes: nextScenes };
      })
    );
    onUpdateChapters(nextChapters);
    onSelectScene(chapterId, cloned.id);
  };

  const deleteScene = (
    chapterId: string,
    sceneId: string,
    e: React.MouseEvent
  ) => {
    e.stopPropagation();
    const targetCh = project.chapters.find((c) => c.id === chapterId);
    if (!targetCh || targetCh.scenes.length <= 1) return;

    const nextChapters = renumberChaptersAndScenes(
      project.chapters.map((ch) =>
        ch.id !== chapterId
          ? ch
          : { ...ch, scenes: ch.scenes.filter((s) => s.id !== sceneId) }
      )
    );
    onUpdateChapters(nextChapters);

    if (activeSceneId === sceneId) {
      const updatedCh = nextChapters.find((c) => c.id === chapterId);
      if (updatedCh && updatedCh.scenes[0]) {
        onSelectScene(chapterId, updatedCh.scenes[0].id);
      }
    }
  };

  /**
   * Drag-and-Drop Reordering for Chapters only (auto-renumbers Chapter 1, 2, 3...).
   */
  const handleDropOnChapter = (targetChapterId: string) => {
    setDropHoverId(null);
    if (!dragItem || dragItem.kind !== 'chapter') {
      setDragItem(null);
      return;
    }

    if (dragItem.chapterId === targetChapterId) {
      setDragItem(null);
      return;
    }
    const nextChapters = [...project.chapters];
    const fromIdx = nextChapters.findIndex((c) => c.id === dragItem.chapterId);
    const toIdx = nextChapters.findIndex((c) => c.id === targetChapterId);
    if (fromIdx === -1 || toIdx === -1) {
      setDragItem(null);
      return;
    }
    const [movedChapter] = nextChapters.splice(fromIdx, 1);
    nextChapters.splice(toIdx, 0, movedChapter);
    onUpdateChapters(renumberChaptersAndScenes(nextChapters));
    setDragItem(null);
  };

  const handleImportFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const parsed = JSON.parse(ev.target?.result as string) as NovelProject;
        if (parsed && Array.isArray(parsed.chapters)) {
          onImportProjectFile(parsed);
          setShowProjectModal(false);
        }
      } catch (err) {
        console.error('Failed to parse .ink file:', err);
      }
    };
    reader.readAsText(file);
  };

  return (
    <aside className="w-68 bg-zinc-900/80 border-r border-zinc-800 flex flex-col shrink-0 select-none">
      {/* Hidden File Input for Opening .ink Files */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".ink,.json"
        onChange={handleImportFileChange}
        className="hidden"
      />

      {/* Project Manager Bar */}
      <div className="p-2.5 border-b border-zinc-800 bg-zinc-950/50 space-y-2">
        <div className="flex items-center justify-between gap-1.5">
          <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400 flex items-center gap-1.5 whitespace-nowrap">
            <FolderTree className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
            Manuscript
          </span>

          <div className="flex items-center gap-1">
            <button
              title="Project Manager (New Book / Open .ink File / Switch Project)"
              onClick={() => setShowProjectModal(!showProjectModal)}
              className={`text-[11px] px-2 py-0.5 rounded border flex items-center gap-1 ${
                showProjectModal
                  ? 'bg-indigo-600/30 border-indigo-500 text-indigo-200'
                  : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border-zinc-700'
              }`}
            >
              <FolderOpen className="w-3 h-3 text-amber-400" /> Projects
            </button>

            {onToggleSidebar && (
              <button
                title="Collapse Manuscript Sidebar"
                onClick={onToggleSidebar}
                className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-zinc-100 border border-zinc-700"
              >
                <PanelLeftClose className="w-3 h-3" />
              </button>
            )}

            {onToggleShowActLabels && (
              <button
                title="Three-Act Structure (optional): Act 1 = Setup (~25%), Act 2 = Confrontation (~50%), Act 3 = Climax & Resolution (~25%). Click to show/hide Act badges alongside chapters."
                onClick={onToggleShowActLabels}
                className={`text-[10px] font-mono px-1.5 py-0.5 rounded border transition ${
                  showActLabels
                    ? 'bg-indigo-600/30 border-indigo-500 text-indigo-200'
                    : 'bg-zinc-900 hover:bg-zinc-800 text-zinc-400 border-zinc-800'
                }`}
              >
                {showActLabels ? 'Acts: On' : 'Acts: Off'}
              </button>
            )}

            <button
              title="Add New Chapter"
              onClick={onAddChapter}
              className="text-[11px] px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 flex items-center gap-1"
            >
              <Plus className="w-3 h-3" /> Ch
            </button>
          </div>
        </div>

        {/* Collapsible Project Manager Drawer */}
        {showProjectModal && (
          <div className="p-2.5 rounded bg-zinc-900 border border-indigo-500/60 space-y-2.5 text-xs shadow-xl">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-1">
              <span className="font-mono text-[10px] uppercase text-indigo-300 font-semibold">
                Project Workspace Manager
              </span>
              <button
                onClick={() => setShowProjectModal(false)}
                className="text-zinc-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Open .ink file from disk */}
            <button
              onClick={() => fileInputRef.current?.click()}
              className="w-full py-1.5 px-2 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 flex items-center justify-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5 text-emerald-400" />
              Open .ink File from Disk...
            </button>

            {/* Import Raw .doc / .docx / .txt Manuscript */}
            <button
              onClick={async () => {
                const imported = await importDocumentFileNativeOrWeb();
                if (imported) {
                  onImportProjectFile(imported);
                  setShowProjectModal(false);
                }
              }}
              className="w-full py-1.5 px-2 rounded bg-amber-950/50 hover:bg-amber-900/60 border border-amber-600/50 text-amber-200 flex items-center justify-center gap-1.5"
              title="Imports paragraphs from .doc/.docx/.txt as plain Paragraph blocks without micro-segregation, POVs, or Story Bible"
            >
              <FileText className="w-3.5 h-3.5 text-amber-400" />
              Import .doc / .docx (Raw Paragraphs)
            </button>

            {/* Saved Local Projects Switcher */}
            {savedProjectsList.length > 0 && (
              <div className="space-y-1">
                <div className="text-[10px] font-mono text-zinc-500">
                  RECENT LOCAL PROJECTS:
                </div>
                <div className="max-h-28 overflow-y-auto space-y-1">
                  {savedProjectsList.map((item) => (
                    <button
                      key={item.id}
                      onClick={() => {
                        onSwitchProject(item.id);
                        setShowProjectModal(false);
                      }}
                      className={`w-full text-left px-2 py-1 rounded border text-[11px] flex items-center justify-between ${
                        item.id === project.id
                          ? 'bg-indigo-950/80 border-indigo-600 text-indigo-200 font-semibold'
                          : 'bg-zinc-950 border-zinc-800 text-zinc-300 hover:bg-zinc-800'
                      }`}
                    >
                      <span className="truncate">{item.title}</span>
                      <span className="text-[9px] font-mono text-zinc-500 shrink-0 ml-1">
                        {item.id === project.id ? 'ACTIVE' : 'OPEN'}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Create New Novel Form */}
            <div className="pt-2 border-t border-zinc-800 space-y-1.5">
              <div className="text-[10px] font-mono text-zinc-400 flex items-center gap-1">
                <FolderPlus className="w-3 h-3 text-indigo-400" />
                CREATE NEW NOVEL:
              </div>
              <input
                type="text"
                value={newProjTitle}
                onChange={(e) => setNewProjTitle(e.target.value)}
                placeholder="New Book Title..."
                className="w-full bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-xs text-zinc-100"
              />
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="text"
                  value={newProjAuthor}
                  onChange={(e) => setNewProjAuthor(e.target.value)}
                  placeholder="Author..."
                  className="bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-[11px] text-zinc-200"
                />
                <input
                  type="text"
                  value={newProjGenre}
                  onChange={(e) => setNewProjGenre(e.target.value)}
                  placeholder="Genre..."
                  className="bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-[11px] text-zinc-200"
                />
              </div>
              <button
                onClick={() => {
                  if (!newProjTitle.trim()) return;
                  onCreateNewProject(
                    newProjTitle.trim(),
                    newProjAuthor.trim() || 'Author',
                    newProjGenre.trim() || 'Fiction'
                  );
                  setNewProjTitle('');
                  setShowProjectModal(false);
                }}
                className="w-full py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs"
              >
                + Start New Novel
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Drag & Drop Chapter + Scene Hierarchy List */}
      <div className="flex-1 overflow-y-auto p-2 space-y-3 text-xs">
        {project.chapters.map((ch) => {
          const isEditingCh = editingId === ch.id;
          const isDropTargetCh = dropHoverId === ch.id;

          return (
            <div
              key={ch.id}
              onDragOver={(e) => {
                e.preventDefault();
                setDropHoverId(ch.id);
              }}
              onDragLeave={() => setDropHoverId(null)}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                handleDropOnChapter(ch.id);
              }}
              className={`space-y-1 rounded transition ${
                isDropTargetCh ? 'ring-1 ring-indigo-500 bg-indigo-950/20' : ''
              }`}
            >
              {/* Chapter Header Row */}
              <div
                draggable={!isEditingCh}
                onDragStart={(e) => {
                  e.stopPropagation();
                  setDragItem({ kind: 'chapter', chapterId: ch.id });
                }}
                className="group flex items-center justify-between gap-1 px-1.5 py-1 rounded bg-zinc-950/90 border border-zinc-800/90 hover:border-zinc-700"
              >
                <div className="flex items-center gap-1 min-w-0 flex-1">
                  <GripVertical className="w-3 h-3 text-zinc-600 group-hover:text-zinc-400 cursor-grab shrink-0" />

                  {/* Optional Act Badge Selector (Three-Act Story Structure: Setup / Confrontation / Resolution) */}
                  {showActLabels && (
                    <select
                      title="Three-Act Story Structure: Act 1 (Setup), Act 2 (Confrontation), Act 3 (Climax & Resolution)"
                      value={ch.act}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) =>
                        changeChapterAct(ch.id, Number(e.target.value) as 1 | 2 | 3)
                      }
                      className="bg-indigo-950/80 text-indigo-300 border border-indigo-800/70 rounded px-1 py-0.2 text-[9px] font-mono focus:outline-none shrink-0"
                    >
                      <option value={1}>A1 · Setup</option>
                      <option value={2}>A2 · Mid</option>
                      <option value={3}>A3 · End</option>
                    </select>
                  )}

                  {isEditingCh ? (
                    <div className="flex items-center gap-1 flex-1 min-w-0">
                      <input
                        type="text"
                        autoFocus
                        value={editDraft}
                        onChange={(e) => setEditDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') commitRenameChapter(ch.id);
                          if (e.key === 'Escape') setEditingId(null);
                        }}
                        className="w-full bg-zinc-900 border border-indigo-500 rounded px-1 py-0.5 text-xs text-zinc-100 focus:outline-none"
                      />
                      <button
                        onClick={() => commitRenameChapter(ch.id)}
                        className="text-emerald-400 hover:text-emerald-300"
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <span
                      onDoubleClick={(e) => startRename(ch.id, ch.title, e)}
                      className="truncate font-semibold text-zinc-200 cursor-pointer"
                      title={`${ch.title} (Double-click to rename)`}
                    >
                      {ch.title}
                    </span>
                  )}
                </div>

                {/* Chapter Quick Actions */}
                <div className="flex items-center gap-0.5 shrink-0 opacity-70 group-hover:opacity-100">
                  <button
                    title="Rename Chapter"
                    onClick={(e) => startRename(ch.id, ch.title, e)}
                    className="p-0.5 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200"
                  >
                    <Edit3 className="w-3 h-3" />
                  </button>
                  <button
                    title="Add Scene to Chapter"
                    onClick={() => onAddSceneToChapter(ch.id)}
                    className="p-0.5 rounded hover:bg-zinc-800 text-indigo-400 hover:text-indigo-200"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                  {project.chapters.length > 1 && (
                    <button
                      title="Delete Chapter"
                      onClick={(e) => deleteChapter(ch.id, e)}
                      className="p-0.5 rounded hover:bg-rose-950 text-zinc-500 hover:text-rose-400"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>

              {/* Scenes Inside Chapter */}
              <div className="pl-2.5 space-y-1">
                {ch.scenes.map((sc, scIdx) => {
                  const isSelected =
                    ch.id === activeChapterId && sc.id === activeSceneId;
                  const isEditingSc = editingId === sc.id;
                  const words = sc.blocks.reduce(
                    (acc, b) =>
                      acc +
                      (b.text.trim() ? b.text.trim().split(/\s+/).length : 0),
                    0
                  );

                  return (
                    <div
                      key={sc.id}
                      onClick={() => onSelectScene(ch.id, sc.id)}
                      className={`group w-full text-left px-2 py-1.5 rounded border transition flex flex-col gap-0.5 cursor-pointer ${
                        isSelected
                          ? 'bg-indigo-600/20 border-indigo-500/80 text-indigo-100'
                          : 'bg-zinc-900/40 border-transparent hover:border-zinc-800 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <div className="flex items-center gap-1 min-w-0 flex-1">
                          {isEditingSc ? (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="flex items-center gap-1 flex-1 min-w-0"
                            >
                              <input
                                type="text"
                                autoFocus
                                value={editDraft}
                                onChange={(e) => setEditDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter')
                                    commitRenameScene(ch.id, sc.id);
                                  if (e.key === 'Escape') setEditingId(null);
                                }}
                                className="w-full bg-zinc-950 border border-indigo-500 rounded px-1 py-0.5 text-xs text-zinc-100 focus:outline-none"
                              />
                              <button
                                onClick={() => commitRenameScene(ch.id, sc.id)}
                                className="text-emerald-400"
                              >
                                <Check className="w-3 h-3" />
                              </button>
                            </div>
                          ) : (
                            <span
                              onDoubleClick={(e) =>
                                startRename(sc.id, sc.title, e)
                              }
                              className="font-medium truncate"
                              title="Double-click to rename scene, or drag to reorder"
                            >
                              {sc.title}
                            </span>
                          )}
                        </div>

                        <span className="text-[10px] font-mono opacity-75 shrink-0">
                          {words}w
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-[10px] font-mono pl-4">
                        <span className="opacity-60">
                          {sc.blocks.length} blocks · {sc.status}
                        </span>

                        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                          <button
                            title="Rename Scene"
                            onClick={(e) => startRename(sc.id, sc.title, e)}
                            className="p-0.5 hover:text-white"
                          >
                            <Edit3 className="w-2.5 h-2.5" />
                          </button>
                          <button
                            title="Duplicate Scene"
                            onClick={(e) =>
                              duplicateScene(ch.id, sc, scIdx, e)
                            }
                            className="p-0.5 hover:text-indigo-300"
                          >
                            <Copy className="w-2.5 h-2.5" />
                          </button>
                          {ch.scenes.length > 1 && (
                            <button
                              title="Delete Scene"
                              onClick={(e) => deleteScene(ch.id, sc.id, e)}
                              className="p-0.5 hover:text-rose-400"
                            >
                              <Trash2 className="w-2.5 h-2.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
};

