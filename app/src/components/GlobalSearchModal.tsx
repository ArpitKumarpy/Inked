import React, { useEffect, useState } from 'react';
import {
  ChapterNode,
  NovelProject,
} from '../types/novel';
import {
  BookMarked,
  FileText,
  Layers,
  Network,
  Replace,
  Search,
  X,
} from 'lucide-react';

interface GlobalSearchModalProps {
  isOpen: boolean;
  initialMode: 'search' | 'replace';
  project: NovelProject;
  activeSceneId: string;
  onClose: () => void;
  onJumpToSceneBlock: (chapterId: string, sceneId: string, blockId?: string) => void;
  onJumpToCanvasNode: (nodeId: string) => void;
  onJumpToBible: (entryId: string) => void;
  onUpdateChaptersWithUndo: (nextChapters: ChapterNode[], statusMsg: string) => void;
}

interface SearchHit {
  id: string;
  category: 'scene' | 'paragraph' | 'canvas' | 'bible';
  title: string;
  subtitle: string;
  snippet: string;
  badge: string;
  action: () => void;
}

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  isOpen,
  initialMode,
  project,
  activeSceneId,
  onClose,
  onJumpToSceneBlock,
  onJumpToCanvasNode,
  onJumpToBible,
  onUpdateChaptersWithUndo,
}) => {
  const [mode, setMode] = useState<'search' | 'replace'>(initialMode);
  const [query, setQuery] = useState<string>('');
  const [replaceWith, setReplaceWith] = useState<string>('');
  const [replaceScope, setReplaceScope] = useState<'scene' | 'book'>('scene');
  const [caseSensitive, setCaseSensitive] = useState<boolean>(false);
  const [selectedIndex, setSelectedIndex] = useState<number>(0);

  useEffect(() => {
    setMode(initialMode);
    setSelectedIndex(0);
  }, [initialMode, isOpen]);

  if (!isOpen) return null;

  const trimmedQuery = query.trim();
  const normalizedQuery = caseSensitive
    ? trimmedQuery
    : trimmedQuery.toLowerCase();

  const matchesText = (haystack: string): boolean => {
    if (!normalizedQuery) return true;
    return caseSensitive
      ? haystack.includes(normalizedQuery)
      : haystack.toLowerCase().includes(normalizedQuery);
  };

  // Build Omni-Search Results across Scenes, Paragraph Blocks, Whiteboard Cards, and Story Bible
  const searchHits: SearchHit[] = [];

  if (mode === 'search') {
    // 1. Scenes
    project.chapters.forEach((ch) => {
      ch.scenes.forEach((sc) => {
        if (
          matchesText(sc.title) ||
          matchesText(sc.synopsis) ||
          matchesText(ch.title)
        ) {
          searchHits.push({
            id: `sc-${sc.id}`,
            category: 'scene',
            title: sc.title,
            subtitle: `${ch.title} (Act ${ch.act})`,
            snippet: sc.synopsis || 'No synopsis',
            badge: `Scene · ${sc.status}`,
            action: () => {
              onJumpToSceneBlock(ch.id, sc.id);
              onClose();
            },
          });
        }
      });
    });

    // 2. Paragraph DOM Blocks
    if (normalizedQuery.length > 0) {
      project.chapters.forEach((ch) => {
        ch.scenes.forEach((sc) => {
          sc.blocks.forEach((blk, idx) => {
            if (matchesText(blk.text) || (blk.note && matchesText(blk.note))) {
              searchHits.push({
                id: `blk-${blk.id}`,
                category: 'paragraph',
                title: `${sc.title} — Block #${idx + 1}`,
                subtitle: ch.title,
                snippet: blk.text,
                badge: `${blk.type.toUpperCase()} · T${blk.tension}`,
                action: () => {
                  onJumpToSceneBlock(ch.id, sc.id, blk.id);
                  onClose();
                },
              });
            }
          });
        });
      });
    }

    // 3. Unified Story Canvas & Codex Cards
    const seenCanvasIds = new Set<string>();
    const seenCanvasTitles = new Set<string>();
    project.canvasNodes.forEach((node) => {
      seenCanvasIds.add(node.id);
      seenCanvasTitles.add((node.title || '').toLowerCase().trim());
      if (
        matchesText(node.title) ||
        matchesText(node.summary) ||
        (node.roleOrTag && matchesText(node.roleOrTag)) ||
        (node.notes && matchesText(node.notes))
      ) {
        searchHits.push({
          id: `node-${node.id}`,
          category: 'canvas',
          title: node.title,
          subtitle: node.roleOrTag
            ? `${node.category} · ${node.roleOrTag}`
            : `Story Canvas & Codex (${node.category})`,
          snippet: node.notes || node.summary,
          badge: `Codex · ${node.category}`,
          action: () => {
            onJumpToCanvasNode(node.id);
            onClose();
          },
        });
      }
    });

    // 4. Fallback for any unmerged legacy Bible Entries not present on Canvas
    project.bible.forEach((entry) => {
      if (
        seenCanvasIds.has(entry.id) ||
        seenCanvasTitles.has((entry.name || '').toLowerCase().trim())
      ) {
        return;
      }
      if (
        matchesText(entry.name) ||
        matchesText(entry.description) ||
        matchesText(entry.roleOrTag)
      ) {
        searchHits.push({
          id: `bib-${entry.id}`,
          category: 'bible',
          title: entry.name,
          subtitle: `${entry.category} · ${entry.roleOrTag}`,
          snippet: entry.description,
          badge: `Codex · ${entry.category}`,
          action: () => {
            onJumpToBible(entry.id);
            onClose();
          },
        });
      }
    });
  }

  // Compute Find & Replace Matches
  interface ReplaceTarget {
    chapterId: string;
    chapterTitle: string;
    sceneId: string;
    sceneTitle: string;
    blockId: string;
    blockIndex: number;
    blockText: string;
    occurrences: number;
  }

  const replaceTargets: ReplaceTarget[] = [];
  let totalReplaceOccurrences = 0;

  if (mode === 'replace' && trimmedQuery.length > 0) {
    const escaped = trimmedQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, caseSensitive ? 'g' : 'gi');

    project.chapters.forEach((ch) => {
      ch.scenes.forEach((sc) => {
        if (replaceScope === 'scene' && sc.id !== activeSceneId) return;
        sc.blocks.forEach((blk, idx) => {
          const found = blk.text.match(regex);
          if (found && found.length > 0) {
            totalReplaceOccurrences += found.length;
            replaceTargets.push({
              chapterId: ch.id,
              chapterTitle: ch.title,
              sceneId: sc.id,
              sceneTitle: sc.title,
              blockId: blk.id,
              blockIndex: idx,
              blockText: blk.text,
              occurrences: found.length,
            });
          }
        });
      });
    });
  }

  const performReplaceInBlock = (targetBlockId: string) => {
    if (!trimmedQuery) return;
    const escaped = trimmedQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, caseSensitive ? 'g' : 'gi');

    const nextChapters = project.chapters.map((ch) => ({
      ...ch,
      scenes: ch.scenes.map((sc) => ({
        ...sc,
        blocks: sc.blocks.map((b) =>
          b.id === targetBlockId
            ? { ...b, text: b.text.replace(regex, replaceWith) }
            : b
        ),
      })),
    }));

    onUpdateChaptersWithUndo(
      nextChapters,
      `Replaced "${trimmedQuery}" → "${replaceWith}" in block`
    );
  };

  const performReplaceAll = () => {
    if (!trimmedQuery || totalReplaceOccurrences === 0) return;
    const escaped = trimmedQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, caseSensitive ? 'g' : 'gi');

    const nextChapters = project.chapters.map((ch) => ({
      ...ch,
      scenes: ch.scenes.map((sc) => {
        if (replaceScope === 'scene' && sc.id !== activeSceneId) return sc;
        return {
          ...sc,
          blocks: sc.blocks.map((b) => ({
            ...b,
            text: b.text.replace(regex, replaceWith),
          })),
        };
      }),
    }));

    onUpdateChaptersWithUndo(
      nextChapters,
      `Replaced ${totalReplaceOccurrences} occurrence(s) of "${trimmedQuery}" → "${replaceWith}"`
    );
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      onClose();
      return;
    }
    if (mode === 'search' && searchHits.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((i) => (i + 1) % searchHits.length);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((i) => (i - 1 + searchHits.length) % searchHits.length);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const hit = searchHits[selectedIndex] || searchHits[0];
        if (hit) hit.action();
      }
    }
  };

  return (
    <div
      onClick={onClose}
      onKeyDown={handleKeyDown}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-start justify-center pt-16 px-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-zinc-900 border border-zinc-700 rounded-lg shadow-2xl overflow-hidden flex flex-col max-h-[78vh]"
      >
        {/* Top Modal Mode Switcher */}
        <div className="flex items-center justify-between px-4 py-2.5 bg-zinc-950 border-b border-zinc-800 text-xs">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setMode('search')}
              className={`flex items-center gap-1.5 px-3 py-1 rounded border ${
                mode === 'search'
                  ? 'bg-indigo-600/25 border-indigo-500 text-indigo-200 font-medium'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Search className="w-3.5 h-3.5" />
              Global Omni-Search (Ctrl+P)
            </button>
            <button
              onClick={() => setMode('replace')}
              className={`flex items-center gap-1.5 px-3 py-1 rounded border ${
                mode === 'replace'
                  ? 'bg-indigo-600/25 border-indigo-500 text-indigo-200 font-medium'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Replace className="w-3.5 h-3.5" />
              Find & Replace (Ctrl+F)
            </button>
          </div>

          <button
            onClick={onClose}
            className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search Input Bar */}
        <div className="p-3 bg-zinc-900 border-b border-zinc-800 space-y-2.5">
          <div className="flex items-center gap-2 bg-zinc-950 border border-zinc-700 focus-within:border-indigo-500 rounded-md px-3 py-2">
            <Search className="w-4 h-4 text-indigo-400 shrink-0" />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setSelectedIndex(0);
              }}
              placeholder={
                mode === 'search'
                  ? 'Search scenes, paragraphs, whiteboard cards, characters, locations...'
                  : 'Find word or phrase in manuscript...'
              }
              className="w-full bg-transparent text-sm text-zinc-100 focus:outline-none"
            />
            {query && (
              <button
                onClick={() => setQuery('')}
                className="text-xs text-zinc-500 hover:text-zinc-300"
              >
                Clear
              </button>
            )}
          </div>

          {/* Extra Controls for Find & Replace */}
          {mode === 'replace' && (
            <div className="space-y-2">
              <div className="flex items-center gap-2 bg-zinc-950 border border-zinc-700 focus-within:border-emerald-500 rounded-md px-3 py-2">
                <Replace className="w-4 h-4 text-emerald-400 shrink-0" />
                <input
                  type="text"
                  value={replaceWith}
                  onChange={(e) => setReplaceWith(e.target.value)}
                  placeholder="Replace with..."
                  className="w-full bg-transparent text-sm text-zinc-100 focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-1.5 text-zinc-400">
                    <span>Scope:</span>
                    <select
                      value={replaceScope}
                      onChange={(e) =>
                        setReplaceScope(e.target.value as 'scene' | 'book')
                      }
                      className="bg-zinc-950 border border-zinc-700 rounded px-2 py-1 text-zinc-200"
                    >
                      <option value="scene">Active Scene Only</option>
                      <option value="book">Entire Book (All Chapters)</option>
                    </select>
                  </label>

                  <label className="flex items-center gap-1 text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={caseSensitive}
                      onChange={(e) => setCaseSensitive(e.target.checked)}
                    />
                    <span>Match Case</span>
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  <span className="font-mono text-zinc-400">
                    {totalReplaceOccurrences} match(es) in{' '}
                    {replaceTargets.length} block(s)
                  </span>
                  <button
                    onClick={performReplaceAll}
                    disabled={totalReplaceOccurrences === 0}
                    className="px-3 py-1 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-30 text-white font-medium"
                  >
                    Replace All ({totalReplaceOccurrences})
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Results List */}
        <div className="flex-1 overflow-y-auto p-3 space-y-1.5 text-xs">
          {mode === 'search' ? (
            searchHits.length === 0 ? (
              <div className="text-center py-10 text-zinc-500">
                No matching scenes, paragraphs, canvas cards, or codex entries found.
              </div>
            ) : (
              searchHits.map((hit, idx) => {
                const isSelected = idx === selectedIndex;
                return (
                  <div
                    key={hit.id}
                    onClick={hit.action}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    className={`p-2.5 rounded border cursor-pointer transition flex items-start justify-between gap-3 ${
                      isSelected
                        ? 'bg-indigo-600/20 border-indigo-500 text-zinc-100'
                        : 'bg-zinc-950/70 border-zinc-800/80 text-zinc-300 hover:border-zinc-700'
                    }`}
                  >
                    <div className="space-y-0.5 min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        {hit.category === 'scene' && (
                          <FileText className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                        )}
                        {hit.category === 'paragraph' && (
                          <Layers className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        )}
                        {hit.category === 'canvas' && (
                          <Network className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        )}
                        {hit.category === 'bible' && (
                          <BookMarked className="w-3.5 h-3.5 text-pink-400 shrink-0" />
                        )}
                        <span className="font-semibold text-zinc-100 truncate">
                          {hit.title}
                        </span>
                        <span className="text-[10px] font-mono text-zinc-500 truncate">
                          · {hit.subtitle}
                        </span>
                      </div>
                      <p className="text-[11px] text-zinc-400 line-clamp-2 pl-5">
                        {hit.snippet}
                      </p>
                    </div>

                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-zinc-900 border border-zinc-700 text-zinc-300 shrink-0">
                      {hit.badge}
                    </span>
                  </div>
                );
              })
            )
          ) : (
            /* Find & Replace Preview List */
            replaceTargets.map((target) => (
              <div
                key={target.blockId}
                className="p-3 rounded bg-zinc-950 border border-zinc-800 flex items-start justify-between gap-3"
              >
                <div className="space-y-1 flex-1 min-w-0">
                  <div className="flex items-center gap-2 text-[11px] font-mono text-zinc-400">
                    <span className="text-indigo-300 font-semibold">
                      {target.sceneTitle}
                    </span>
                    <span>· Block #{target.blockIndex + 1}</span>
                    <span className="text-amber-400">
                      ({target.occurrences} match
                      {target.occurrences > 1 ? 'es' : ''})
                    </span>
                  </div>
                  <div className="text-xs text-zinc-200 leading-relaxed break-words">
                    {target.blockText}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() =>
                      onJumpToSceneBlock(
                        target.chapterId,
                        target.sceneId,
                        target.blockId
                      )
                    }
                    className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-[11px]"
                  >
                    Jump
                  </button>
                  <button
                    onClick={() => performReplaceInBlock(target.blockId)}
                    className="px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-medium"
                  >
                    Replace
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

