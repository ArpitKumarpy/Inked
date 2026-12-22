import React, { useEffect, useRef, useState } from 'react';
import {
  BibleEntry,
  ChapterNode,
  normalizeAndCoalesceBlocks,
  ParagraphBlock,
  ParagraphBlockType,
  SceneNode,
} from '../types/novel';
import {
  ArrowDown,
  ArrowUp,
  Code,
  Flame,
  GitMerge,
  Layers,
  MessageSquare,
  Plus,
  Scissors,
  Trash2,
  User,
} from 'lucide-react';

interface ParagraphDomEditorProps {
  chapter: ChapterNode;
  scene: SceneNode;
  bible: BibleEntry[];
  onUpdateScene: (updated: SceneNode, immediateHistory?: boolean) => void;
}

const BLOCK_TYPES: {
  value: ParagraphBlockType;
  label: string;
  badgeClass: string;
}[] = [
  {
    value: 'narration',
    label: 'Paragraph (Narration)',
    badgeClass: 'bg-zinc-800 text-zinc-200 border-zinc-700',
  },
  {
    value: 'dialogue',
    label: 'Dialogue',
    badgeClass: 'bg-indigo-950/80 text-indigo-300 border-indigo-700/60',
  },
  {
    value: 'monologue',
    label: 'Internal Monologue',
    badgeClass: 'bg-purple-950/80 text-purple-300 border-purple-700/60',
  },
  {
    value: 'action',
    label: 'Action / Beat',
    badgeClass: 'bg-amber-950/80 text-amber-300 border-amber-700/60',
  },
  {
    value: 'description',
    label: 'Description',
    badgeClass: 'bg-emerald-950/80 text-emerald-300 border-emerald-700/60',
  },
  {
    value: 'epigraph',
    label: 'Epigraph',
    badgeClass: 'bg-cyan-950/80 text-cyan-300 border-cyan-700/60',
  },
  {
    value: 'scene-break',
    label: 'Scene Break (***)',
    badgeClass: 'bg-zinc-900 text-zinc-400 border-zinc-700',
  },
];

/**
 * Auto-growing editable text area for Micro Mode that wraps unbroken long strings
 * (`[overflow-wrap:anywhere]`) and expands vertically without internal scrollbars.
 */
const AutoExpandingBlockEditor: React.FC<{
  block: ParagraphBlock;
  onChange: (newText: string) => void;
}> = ({ block, onChange }) => {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const syncHeight = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(44, el.scrollHeight)}px`;
  };

  useEffect(() => {
    syncHeight();
  }, [block.text]);

  return (
    <textarea
      ref={textareaRef}
      value={block.text}
      rows={1}
      onChange={(e) => {
        onChange(e.target.value);
        syncHeight();
      }}
      placeholder="Edit micro-block content..."
      style={{ overflowWrap: 'anywhere', wordBreak: 'break-word' }}
      className={`w-full overflow-hidden resize-none bg-zinc-950/80 border border-zinc-800/80 focus:border-indigo-500/80 rounded p-2.5 text-sm leading-relaxed text-zinc-100 focus:outline-none whitespace-pre-wrap break-words ${
        block.type === 'dialogue'
          ? 'text-indigo-100'
          : block.type === 'monologue'
          ? 'italic text-purple-200'
          : block.type === 'epigraph'
          ? 'italic text-cyan-200 text-center'
          : block.type === 'scene-break'
          ? 'text-center font-mono tracking-widest text-zinc-400'
          : ''
      }`}
    />
  );
};

export const ParagraphDomEditor: React.FC<ParagraphDomEditorProps> = ({
  chapter,
  scene,
  bible,
  onUpdateScene,
}) => {
  const [filterType, setFilterType] = useState<ParagraphBlockType | 'all'>('all');
  const [filterPov, setFilterPov] = useState<string>('all');
  const [colorMode, setColorMode] = useState<'type' | 'tension' | 'pov'>('type');
  const [showRawDomTree, setShowRawDomTree] = useState<boolean>(false);

  const characters = bible.filter((b) => b.category === 'Character');

  const commitBlocks = (rawBlocks: ParagraphBlock[], immediateHistory = false) => {
    const coalesced = normalizeAndCoalesceBlocks(rawBlocks);
    onUpdateScene({ ...scene, blocks: coalesced }, immediateHistory);
  };

  const updateBlock = (
    blockId: string,
    patch: Partial<ParagraphBlock>,
    immediateHistory = false
  ) => {
    const idx = scene.blocks.findIndex((b) => b.id === blockId);
    if (idx === -1) return;

    const current = scene.blocks[idx];
    const nextBlocks = [...scene.blocks];

    // If changing a non-narration block back to 'narration' (Paragraph),
    // allow it to coalesce back into its parent paragraph group or adjacent narration block
    if (patch.type === 'narration' && current.type !== 'narration') {
      const neighborGroupId =
        current.paragraphGroupId ||
        (idx > 0 && nextBlocks[idx - 1].type === 'narration'
          ? nextBlocks[idx - 1].paragraphGroupId || `pgrp-merge-${Date.now()}`
          : undefined);

      if (neighborGroupId && idx > 0 && nextBlocks[idx - 1].type === 'narration') {
        nextBlocks[idx - 1] = {
          ...nextBlocks[idx - 1],
          paragraphGroupId: neighborGroupId,
        };
      }
      if (
        neighborGroupId &&
        idx < nextBlocks.length - 1 &&
        nextBlocks[idx + 1].type === 'narration' &&
        nextBlocks[idx + 1].paragraphGroupId === current.paragraphGroupId
      ) {
        nextBlocks[idx + 1] = {
          ...nextBlocks[idx + 1],
          paragraphGroupId: neighborGroupId,
        };
      }

      nextBlocks[idx] = {
        ...current,
        ...patch,
        paragraphGroupId: neighborGroupId,
      };
      commitBlocks(nextBlocks, true);
      return;
    }

    nextBlocks[idx] = { ...current, ...patch };
    commitBlocks(nextBlocks, immediateHistory);
  };

  const addBlockAfter = (
    index: number,
    defaultType: ParagraphBlockType = 'narration'
  ) => {
    const newBlock: ParagraphBlock = {
      id: `blk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: defaultType,
      text: defaultType === 'scene-break' ? '* * *' : '',
      paragraphGroupId: `pgrp-${Date.now()}`,
      povCharacterId: scene.povCharacterId,
      tension: 3,
    };
    const nextBlocks = [...scene.blocks];
    nextBlocks.splice(index + 1, 0, newBlock);
    onUpdateScene({ ...scene, blocks: nextBlocks }, true);
  };

  const moveBlock = (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= scene.blocks.length) return;
    const nextBlocks = [...scene.blocks];
    const [moved] = nextBlocks.splice(index, 1);
    nextBlocks.splice(targetIndex, 0, moved);
    onUpdateScene({ ...scene, blocks: nextBlocks }, true);
  };

  const deleteBlock = (index: number) => {
    if (scene.blocks.length <= 1) return;
    const nextBlocks = scene.blocks.filter((_, idx) => idx !== index);
    commitBlocks(nextBlocks, true);
  };

  const splitBlockInHalf = (index: number) => {
    const blk = scene.blocks[index];
    const sentences = blk.text.split(/(?<=[.!?])\s+/);
    if (sentences.length < 2) {
      addBlockAfter(index, blk.type);
      return;
    }
    const mid = Math.ceil(sentences.length / 2);
    const firstPart = sentences.slice(0, mid).join(' ');
    const secondPart = sentences.slice(mid).join(' ');

    const secondBlock: ParagraphBlock = {
      id: `blk-${Date.now()}`,
      type: blk.type,
      text: secondPart,
      paragraphGroupId: `pgrp-${Date.now()}`,
      povCharacterId: blk.povCharacterId,
      tension: blk.tension,
    };
    const nextBlocks = [...scene.blocks];
    nextBlocks[index] = { ...blk, text: firstPart };
    nextBlocks.splice(index + 1, 0, secondBlock);
    onUpdateScene({ ...scene, blocks: nextBlocks }, true);
  };

  const mergeWithPrevious = (index: number) => {
    if (index <= 0) return;
    const prev = scene.blocks[index - 1];
    const curr = scene.blocks[index];
    const merged: ParagraphBlock = {
      ...prev,
      text: `${prev.text.trim()} ${curr.text.trim()}`.trim(),
      tension: Math.max(prev.tension, curr.tension),
    };
    const nextBlocks = [...scene.blocks];
    nextBlocks.splice(index - 1, 2, merged);
    onUpdateScene({ ...scene, blocks: nextBlocks }, true);
  };

  const getDetectedEntities = (text: string): BibleEntry[] => {
    const lower = text.toLowerCase();
    return bible.filter((entry) => {
      const firstToken = entry.name.split(' ')[0].toLowerCase();
      return (
        lower.includes(entry.name.toLowerCase()) ||
        (firstToken.length >= 4 && lower.includes(firstToken))
      );
    });
  };

  const getLeftBorderStyle = (block: ParagraphBlock): string => {
    if (colorMode === 'tension') {
      const map: Record<number, string> = {
        1: 'border-l-4 border-l-sky-500',
        2: 'border-l-4 border-l-emerald-500',
        3: 'border-l-4 border-l-yellow-500',
        4: 'border-l-4 border-l-orange-500',
        5: 'border-l-4 border-l-rose-500',
      };
      return map[block.tension] || 'border-l-4 border-l-zinc-600';
    }
    if (colorMode === 'pov') {
      const char = bible.find((b) => b.id === block.povCharacterId);
      return char ? 'border-l-4' : 'border-l-4 border-l-zinc-700';
    }
    const typeMap: Record<ParagraphBlockType, string> = {
      narration: 'border-l-4 border-l-zinc-500',
      dialogue: 'border-l-4 border-l-indigo-500',
      monologue: 'border-l-4 border-l-purple-500',
      action: 'border-l-4 border-l-amber-500',
      description: 'border-l-4 border-l-emerald-500',
      epigraph: 'border-l-4 border-l-cyan-500',
      'scene-break': 'border-l-4 border-l-zinc-700',
    };
    return typeMap[block.type];
  };

  const visibleBlocks = scene.blocks
    .map((block, originalIndex) => ({
      block,
      originalIndex,
    }))
    .filter(({ block }) => {
      if (filterType !== 'all' && block.type !== filterType) return false;
      if (filterPov !== 'all' && block.povCharacterId !== filterPov) return false;
      return true;
    });

  return (
    <div className="flex flex-col h-full min-h-0 min-w-0 bg-zinc-950 text-zinc-100">
      {/* Micro-Level DOM Inspector Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-zinc-900 border-b border-zinc-800 text-xs shrink-0">
        <div className="flex items-center gap-2">
          <Layers className="w-4 h-4 text-indigo-400" />
          <span className="font-mono uppercase tracking-wider text-zinc-200">
            Micro-Level DOM Inspector ({scene.blocks.length} Segregated Blocks)
          </span>
        </div>

        {/* Visual Filters & Color Encoding */}
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1 text-zinc-400">
            <span>Gutter Color:</span>
            <select
              value={colorMode}
              onChange={(e) =>
                setColorMode(e.target.value as 'type' | 'tension' | 'pov')
              }
              className="bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-zinc-200"
            >
              <option value="type">Block Type (Semantic)</option>
              <option value="tension">Tension Heatmap (1-5)</option>
              <option value="pov">POV Character</option>
            </select>
          </label>

          <label className="flex items-center gap-1 text-zinc-400">
            <span>Filter Type:</span>
            <select
              value={filterType}
              onChange={(e) =>
                setFilterType(e.target.value as ParagraphBlockType | 'all')
              }
              className="bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-zinc-200"
            >
              <option value="all">All Types ({scene.blocks.length})</option>
              {BLOCK_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center gap-1 text-zinc-400">
            <span>Filter POV:</span>
            <select
              value={filterPov}
              onChange={(e) => setFilterPov(e.target.value)}
              className="bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-zinc-200"
            >
              <option value="all">All Characters</option>
              {characters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>

          <button
            onClick={() => setShowRawDomTree(!showRawDomTree)}
            className={`flex items-center gap-1 px-2.5 py-1 rounded border ${
              showRawDomTree
                ? 'bg-emerald-600/20 border-emerald-500 text-emerald-300'
                : 'bg-zinc-800 border-zinc-700 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Code className="w-3.5 h-3.5" />
            Raw JSON AST
          </button>
        </div>
      </div>

      {/* Main Micro-DOM Block List */}
      <div className="flex-1 min-h-0 min-w-0 overflow-auto px-6 pt-5 pb-16 space-y-4 toolbar-blue-scrollbar">
        <div className="max-w-4xl mx-auto space-y-3">
          {visibleBlocks.map(({ block, originalIndex }) => {
            const typeMeta =
              BLOCK_TYPES.find((t) => t.value === block.type) || BLOCK_TYPES[0];
            const wordCount = block.text.trim()
              ? block.text.trim().split(/\s+/).length
              : 0;
            const detectedEntities = getDetectedEntities(block.text);
            const povChar = bible.find((b) => b.id === block.povCharacterId);

            return (
              <div
                key={block.id}
                style={
                  colorMode === 'pov' && povChar
                    ? { borderLeftColor: povChar.color }
                    : undefined
                }
                className={`overflow-hidden bg-zinc-900/90 border border-zinc-800 rounded-md p-3 transition hover:border-zinc-700 ${getLeftBorderStyle(
                  block
                )}`}
              >
                {/* Paragraph Node Header Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 mb-2 border-b border-zinc-800/80 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-zinc-950 text-zinc-500 border border-zinc-800">
                      #{originalIndex + 1} · {block.id}
                    </span>

                    {block.paragraphGroupId && (
                      <span
                        title="Carved from parent paragraph group — switching back to Paragraph (Narration) merges it back into its parent paragraph"
                        className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-indigo-950/60 text-indigo-300 border border-indigo-800/60"
                      >
                        grp:{block.paragraphGroupId.slice(-6)}
                      </span>
                    )}

                    {/* Block Semantic Type Selector */}
                    <select
                      value={block.type}
                      onChange={(e) =>
                        updateBlock(
                          block.id,
                          {
                            type: e.target.value as ParagraphBlockType,
                          },
                          true
                        )
                      }
                      className={`px-2 py-0.5 rounded border text-xs font-medium ${typeMeta.badgeClass}`}
                    >
                      {BLOCK_TYPES.map((t) => (
                        <option
                          key={t.value}
                          value={t.value}
                          className="bg-zinc-900 text-zinc-100"
                        >
                          {t.label}
                        </option>
                      ))}
                    </select>

                    {/* Quick 1-click Merge Back to Paragraph button when block is non-narration */}
                    {block.type !== 'narration' && (
                      <button
                        onClick={() =>
                          updateBlock(block.id, { type: 'narration' }, true)
                        }
                        className="px-2 py-0.5 rounded bg-emerald-950/80 hover:bg-emerald-900 border border-emerald-700 text-emerald-200 text-[11px] flex items-center gap-1"
                      >
                        <GitMerge className="w-3 h-3" />
                        Revert to Paragraph & Merge
                      </button>
                    )}

                    {/* Speaker / POV Selector */}
                    <div className="flex items-center gap-1 bg-zinc-950 border border-zinc-800 rounded px-2 py-0.5">
                      <User className="w-3 h-3 text-zinc-400" />
                      <select
                        value={block.povCharacterId || ''}
                        onChange={(e) =>
                          updateBlock(
                            block.id,
                            {
                              povCharacterId: e.target.value || undefined,
                            },
                            true
                          )
                        }
                        className="bg-transparent text-zinc-300 focus:outline-none text-xs"
                      >
                        <option value="" className="bg-zinc-900">
                          No POV/Speaker
                        </option>
                        {characters.map((c) => (
                          <option
                            key={c.id}
                            value={c.id}
                            className="bg-zinc-900"
                          >
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Tension Pacing Selector (1-5) */}
                    <div className="flex items-center gap-1 bg-zinc-950 border border-zinc-800 rounded px-2 py-0.5">
                      <Flame className="w-3 h-3 text-orange-400" />
                      <span className="text-[11px] text-zinc-400">Tension:</span>
                      {[1, 2, 3, 4, 5].map((lvl) => (
                        <button
                          key={lvl}
                          onClick={() =>
                            updateBlock(block.id, { tension: lvl }, true)
                          }
                          className={`w-4 h-4 rounded text-[10px] font-mono ${
                            block.tension >= lvl
                              ? 'bg-orange-500/80 text-zinc-950 font-bold'
                              : 'bg-zinc-800 text-zinc-500'
                          }`}
                        >
                          {lvl}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* DOM Block Manipulation Actions */}
                  <div className="flex items-center gap-1">
                    <span className="font-mono text-[11px] text-zinc-500 mr-2">
                      {wordCount}w
                    </span>
                    <button
                      title="Move Block Up"
                      onClick={() => moveBlock(originalIndex, -1)}
                      disabled={originalIndex === 0}
                      className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-30"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      title="Move Block Down"
                      onClick={() => moveBlock(originalIndex, 1)}
                      disabled={originalIndex === scene.blocks.length - 1}
                      className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-30"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      title="Split Block in Half"
                      onClick={() => splitBlockInHalf(originalIndex)}
                      className="p-1 rounded bg-zinc-800 hover:bg-zinc-700"
                    >
                      <Scissors className="w-3.5 h-3.5" />
                    </button>
                    <button
                      title="Merge with Previous Block"
                      onClick={() => mergeWithPrevious(originalIndex)}
                      disabled={originalIndex === 0}
                      className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-30"
                    >
                      <GitMerge className="w-3.5 h-3.5" />
                    </button>
                    <button
                      title="Insert Block Below"
                      onClick={() => addBlockAfter(originalIndex, 'narration')}
                      className="p-1 rounded bg-zinc-800 hover:bg-indigo-600/40 text-indigo-300"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      title="Delete Block"
                      onClick={() => deleteBlock(originalIndex)}
                      disabled={scene.blocks.length <= 1}
                      className="p-1 rounded bg-zinc-800 hover:bg-rose-900/60 text-rose-400 disabled:opacity-30"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Editable Auto-Expanding Block Content (Wraps Long Unbroken Strings Cleanly!) */}
                <AutoExpandingBlockEditor
                  block={block}
                  onChange={(newText) =>
                    updateBlock(block.id, { text: newText }, false)
                  }
                />

                {/* Footer: Marginalia Note + Auto-detected Story Bible References */}
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5 flex-1 min-w-[200px]">
                    <MessageSquare className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                    <input
                      type="text"
                      value={block.note || ''}
                      onChange={(e) =>
                        updateBlock(block.id, { note: e.target.value }, false)
                      }
                      placeholder="Add paragraph margin note / revision clue..."
                      className="w-full bg-transparent text-xs text-zinc-400 focus:text-zinc-200 focus:outline-none border-b border-transparent focus:border-zinc-700"
                    />
                  </div>

                  {detectedEntities.length > 0 && (
                    <div className="flex items-center gap-1 flex-wrap">
                      <span className="text-[10px] text-zinc-500">
                        Bible refs:
                      </span>
                      {detectedEntities.map((ent) => (
                        <span
                          key={ent.id}
                          style={{ borderColor: ent.color, color: ent.color }}
                          className="text-[10px] px-1.5 py-0.5 rounded border bg-zinc-950"
                        >
                          {ent.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Collapsible Live Raw Novel DOM Tree Inspector */}
        {showRawDomTree && (
          <div className="max-w-4xl mx-auto mt-6 bg-zinc-900 border border-zinc-700 rounded-md p-4">
            <div className="text-xs font-mono text-emerald-400 mb-2">
              LIVE NOVEL DOM TREE (Chapter → Scene → ParagraphBlock[] AST)
            </div>
            <pre className="text-[11px] font-mono text-zinc-300 overflow-x-auto max-h-64 bg-zinc-950 p-3 rounded border border-zinc-800 whitespace-pre-wrap break-all">
              {JSON.stringify(
                {
                  chapterId: chapter.id,
                  act: chapter.act,
                  sceneId: scene.id,
                  sceneTitle: scene.title,
                  status: scene.status,
                  paragraphDomNodes: scene.blocks,
                },
                null,
                2
              )}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
};
