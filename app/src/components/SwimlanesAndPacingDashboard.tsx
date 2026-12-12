import React, { useState } from 'react';
import {
  BibleEntry,
  ChapterNode,
  ParagraphBlockType,
  SceneNode,
} from '../types/novel';
import {
  AlertCircle,
  BarChart3,
  Columns,
  ExternalLink,
  Plus,
  TrendingUp,
  Users,
} from 'lucide-react';

interface SwimlanesAndPacingProps {
  chapters: ChapterNode[];
  bible: BibleEntry[];
  onUpdateChapters: (chapters: ChapterNode[]) => void;
  onJumpToScene: (chapterId: string, sceneId: string) => void;
}

interface SwimlaneRow {
  id: string;
  name: string;
  kind: 'character' | 'subplot' | 'location' | 'unassigned';
  roleLabel: string;
  color: string;
}

const DEFAULT_SUBPLOT_LANES: SwimlaneRow[] = [
  {
    id: 'subplot-main-arc',
    name: 'Primary Plot / Core Mystery',
    kind: 'subplot',
    roleLabel: 'Main Story Thread',
    color: '#6366f1',
  },
  {
    id: 'subplot-b-story',
    name: 'B-Story / Relationship Arc',
    kind: 'subplot',
    roleLabel: 'Secondary Thread',
    color: '#ec4899',
  },
  {
    id: 'subplot-world-threat',
    name: 'Antagonist / World Escalation',
    kind: 'subplot',
    roleLabel: 'External Threat',
    color: '#f59e0b',
  },
];

function countSceneWords(scene: SceneNode): number {
  return scene.blocks.reduce(
    (sum, b) => sum + (b.text.trim() ? b.text.trim().split(/\s+/).length : 0),
    0
  );
}

function computeSceneAvgTension(scene: SceneNode): number {
  if (scene.blocks.length === 0) return 0;
  const total = scene.blocks.reduce((sum, b) => sum + b.tension, 0);
  return total / scene.blocks.length;
}

// ============================================================================
// 1. CHRONOLOGICAL SWIMLANE MATRIX (CHARACTERS / SUBPLOTS × CHAPTERS)
// ============================================================================

export const ChronologicalSwimlaneView: React.FC<SwimlanesAndPacingProps> = ({
  chapters,
  bible,
  onUpdateChapters,
  onJumpToScene,
}) => {
  const [laneFilter, setLaneFilter] = useState<
    'all' | 'characters' | 'subplots'
  >('all');
  const [customSubplots, setCustomSubplots] = useState<SwimlaneRow[]>(
    DEFAULT_SUBPLOT_LANES
  );
  const [newSubplotName, setNewSubplotName] = useState<string>('');
  const [showMentions, setShowMentions] = useState<boolean>(true);
  const [draggedScene, setDraggedScene] = useState<{
    sourceChapterId: string;
    sceneId: string;
  } | null>(null);
  const [hoverCellKey, setHoverCellKey] = useState<string | null>(null);

  // Build rows from Story Bible Characters + Custom Subplots + Locations + Unassigned POV
  const characterLanes: SwimlaneRow[] = bible
    .filter((b) => b.category === 'Character')
    .map((c) => ({
      id: c.id,
      name: c.name,
      kind: 'character',
      roleLabel: c.roleOrTag || 'Character POV',
      color: c.color || '#38bdf8',
    }));

  const locationOrLoreLanes: SwimlaneRow[] = bible
    .filter((b) => b.category !== 'Character')
    .map((l) => ({
      id: l.id,
      name: l.name,
      kind: l.category === 'Location' ? 'location' : 'subplot',
      roleLabel: `${l.category} · ${l.roleOrTag}`,
      color: l.color || '#10b981',
    }));

  const unassignedLane: SwimlaneRow = {
    id: '__unassigned_pov__',
    name: 'Unassigned / Omniscient POV',
    kind: 'unassigned',
    roleLabel: 'Scenes without explicit POV tag',
    color: '#71717a',
  };

  const allRows: SwimlaneRow[] = [
    ...(laneFilter !== 'subplots' ? characterLanes : []),
    ...(laneFilter !== 'characters' ? customSubplots : []),
    ...(laneFilter === 'all' ? locationOrLoreLanes : []),
    ...(laneFilter !== 'subplots' ? [unassignedLane] : []),
  ];

  const handleAddSubplotLane = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newSubplotName.trim();
    if (!trimmed) return;
    const palette = ['#a855f7', '#06b6d4', '#10b981', '#f97316', '#eab308'];
    const newRow: SwimlaneRow = {
      id: `subplot-${Date.now()}`,
      name: trimmed,
      kind: 'subplot',
      roleLabel: 'Custom Subplot Thread',
      color: palette[customSubplots.length % palette.length],
    };
    setCustomSubplots((prev) => [...prev, newRow]);
    setNewSubplotName('');
  };

  /**
   * Creates a new Scene Beat directly inside `[Row × Chapter]`
   */
  const handleCreateSceneInCell = (row: SwimlaneRow, chapter: ChapterNode) => {
    const nextSceneNum = chapter.scenes.length + 1;
    const newScene: SceneNode = {
      id: `sc-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      title: `Scene ${nextSceneNum}: ${row.name.split(' ')[0]} Beat`,
      synopsis: `Chronological beat for ${row.name} in ${chapter.title}.`,
      status: 'Planned',
      povCharacterId:
        row.kind === 'character'
          ? row.id
          : row.kind === 'unassigned'
          ? undefined
          : chapter.scenes[0]?.povCharacterId,
      swimlaneId: row.kind === 'subplot' || row.kind === 'location' ? row.id : undefined,
      wordCountGoal: 350,
      blocks: [
        {
          id: `blk-${Date.now()}`,
          type: 'narration',
          text: `Begin drafting ${row.name}'s scene in ${chapter.title}...`,
          paragraphGroupId: `pgrp-${Date.now()}`,
          povCharacterId: row.kind === 'character' ? row.id : undefined,
          tension: 2,
        },
      ],
      snapshots: [],
    };

    const nextChapters = chapters.map((ch) =>
      ch.id === chapter.id
        ? { ...ch, scenes: [...ch.scenes, newScene] }
        : ch
    );
    onUpdateChapters(nextChapters);
  };

  /**
   * Drops a dragged Scene Card into `[targetRow × targetChapter]`:
   * - Moves the scene to `targetChapter` (if different from `sourceChapterId` and source chapter has >1 scene, or clones/reassigns if needed)
   * - Updates `povCharacterId` (for character/unassigned rows) or `swimlaneId` (for subplot/location rows)
   */
  const handleDropSceneIntoCell = (
    targetRow: SwimlaneRow,
    targetChapterId: string
  ) => {
    setHoverCellKey(null);
    if (!draggedScene) return;

    const { sourceChapterId, sceneId } = draggedScene;
    const sourceChapter = chapters.find((c) => c.id === sourceChapterId);
    const sceneObj = sourceChapter?.scenes.find((s) => s.id === sceneId);
    if (!sourceChapter || !sceneObj) {
      setDraggedScene(null);
      return;
    }

    const updatedScene: SceneNode = {
      ...sceneObj,
      povCharacterId:
        targetRow.kind === 'character'
          ? targetRow.id
          : targetRow.kind === 'unassigned'
          ? undefined
          : sceneObj.povCharacterId,
      swimlaneId:
        targetRow.kind === 'subplot' || targetRow.kind === 'location'
          ? targetRow.id
          : sceneObj.swimlaneId,
    };

    if (sourceChapterId === targetChapterId) {
      const nextChapters = chapters.map((ch) =>
        ch.id !== targetChapterId
          ? ch
          : {
              ...ch,
              scenes: ch.scenes.map((s) =>
                s.id === sceneId ? updatedScene : s
              ),
            }
      );
      onUpdateChapters(nextChapters);
    } else {
      // Moving across chapters (ensure source chapter keeps at least 1 scene if it only had 1)
      const canRemoveFromSource = sourceChapter.scenes.length > 1;
      const nextChapters = chapters.map((ch) => {
        if (ch.id === sourceChapterId && canRemoveFromSource) {
          return {
            ...ch,
            scenes: ch.scenes.filter((s) => s.id !== sceneId),
          };
        }
        if (ch.id === targetChapterId) {
          return {
            ...ch,
            scenes: [
              ...ch.scenes,
              canRemoveFromSource
                ? updatedScene
                : { ...updatedScene, id: `sc-${Date.now()}` },
            ],
          };
        }
        return ch;
      });
      onUpdateChapters(nextChapters);
    }

    setDraggedScene(null);
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-zinc-950 text-xs">
      {/* Subheader Controls */}
      <div className="px-5 py-3 bg-zinc-900/80 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-[11px] uppercase tracking-wider text-indigo-300 flex items-center gap-1.5">
            <Columns className="w-3.5 h-3.5" />
            Chronological Swimlane Matrix (Rows: Characters &amp; Subplots × Columns: Chapters)
          </span>

          <div className="flex items-center bg-zinc-950 border border-zinc-800 rounded p-0.5 ml-2">
            <button
              onClick={() => setLaneFilter('all')}
              className={`px-2.5 py-1 rounded text-[11px] ${
                laneFilter === 'all'
                  ? 'bg-indigo-600 text-white font-medium'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              All Lanes ({characterLanes.length + customSubplots.length + locationOrLoreLanes.length + 1})
            </button>
            <button
              onClick={() => setLaneFilter('characters')}
              className={`px-2.5 py-1 rounded text-[11px] ${
                laneFilter === 'characters'
                  ? 'bg-indigo-600 text-white font-medium'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              POV Characters ({characterLanes.length + 1})
            </button>
            <button
              onClick={() => setLaneFilter('subplots')}
              className={`px-2.5 py-1 rounded text-[11px] ${
                laneFilter === 'subplots'
                  ? 'bg-indigo-600 text-white font-medium'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Subplot Threads ({customSubplots.length})
            </button>
          </div>

          <label className="flex items-center gap-1.5 text-zinc-400 cursor-pointer ml-2">
            <input
              type="checkbox"
              checked={showMentions}
              onChange={(e) => setShowMentions(e.target.checked)}
            />
            <span>Show Secondary Text Mentions</span>
          </label>
        </div>

        {/* Add Custom Subplot Thread Form */}
        <form onSubmit={handleAddSubplotLane} className="flex items-center gap-1.5">
          <input
            type="text"
            value={newSubplotName}
            onChange={(e) => setNewSubplotName(e.target.value)}
            placeholder="New Subplot Thread (e.g. 'Heist Prep')..."
            className="bg-zinc-950 border border-zinc-700 rounded px-2.5 py-1 text-zinc-200 w-56 focus:outline-none focus:border-indigo-500"
          />
          <button
            type="submit"
            className="px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-medium flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Subplot Lane
          </button>
        </form>
      </div>

      {/* Scrollable 2D Matrix Table */}
      <div className="flex-1 overflow-auto p-5">
        <div className="inline-block min-w-full align-middle border border-zinc-800 rounded-lg overflow-hidden bg-zinc-900/40">
          <table className="min-w-full border-collapse">
            <thead>
              <tr className="bg-zinc-900 border-b border-zinc-800">
                <th className="sticky left-0 z-20 bg-zinc-900 w-60 min-w-[240px] p-3 text-left font-mono text-[10px] uppercase tracking-wider text-zinc-400 border-r border-zinc-800">
                  Character / Subplot Lane
                </th>
                {chapters.map((chapter, cIdx) => {
                  const chWords = chapter.scenes.reduce(
                    (s, sc) => s + countSceneWords(sc),
                    0
                  );
                  return (
                    <th
                      key={chapter.id}
                      className="w-72 min-w-[270px] p-3 text-left border-r border-zinc-800 align-top"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className={`text-[10px] font-mono px-1.5 py-0.5 rounded border ${
                            chapter.act === 1
                              ? 'bg-sky-950/70 border-sky-700 text-sky-300'
                              : chapter.act === 2
                              ? 'bg-amber-950/70 border-amber-700 text-amber-300'
                              : 'bg-rose-950/70 border-rose-700 text-rose-300'
                          }`}
                        >
                          ACT {chapter.act} · CH {cIdx + 1}
                        </span>
                        <span className="text-[10px] font-mono text-zinc-400">
                          {chapter.scenes.length} sc · {chWords.toLocaleString()}w
                        </span>
                      </div>
                      <div className="font-semibold text-zinc-100 text-xs mt-1.5 truncate">
                        {chapter.title}
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>

            <tbody className="divide-y divide-zinc-800/80">
              {allRows.map((row) => {
                return (
                  <tr
                    key={row.id}
                    className="hover:bg-zinc-900/30 transition-colors"
                  >
                    {/* Sticky Left Lane Header */}
                    <td className="sticky left-0 z-10 bg-zinc-950 p-3 border-r border-zinc-800 align-top">
                      <div className="flex items-start gap-2">
                        <span
                          style={{ backgroundColor: row.color }}
                          className="w-2.5 h-2.5 rounded-full mt-1 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-zinc-100 text-xs truncate">
                            {row.name}
                          </div>
                          <div className="text-[10px] font-mono text-zinc-500 truncate mt-0.5">
                            {row.roleLabel}
                          </div>
                          <span className="inline-block mt-1.5 text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-zinc-400">
                            {row.kind}
                          </span>
                        </div>
                      </div>
                    </td>

                    {/* Chronological Chapter Cells */}
                    {chapters.map((chapter) => {
                      const cellKey = `${row.id}::${chapter.id}`;
                      const isDropHovered = hoverCellKey === cellKey;

                      // Primary Scenes belonging to this lane in this chapter
                      const primaryScenes = chapter.scenes.filter((sc) => {
                        if (row.kind === 'character') {
                          return sc.povCharacterId === row.id;
                        }
                        if (row.kind === 'unassigned') {
                          return !sc.povCharacterId;
                        }
                        if (sc.swimlaneId === row.id) {
                          return true;
                        }
                        // Also match default main plot lane if scene has no explicit swimlaneId and row is 'subplot-main-arc'
                        if (
                          row.id === 'subplot-main-arc' &&
                          !sc.swimlaneId &&
                          laneFilter === 'subplots'
                        ) {
                          return true;
                        }
                        return false;
                      });

                      // Secondary Mention Scenes (character/location name appears in text/synopsis, even if not primary POV)
                      const mentionedScenes =
                        showMentions &&
                        row.kind !== 'unassigned' &&
                        row.name.length >= 3
                          ? chapter.scenes.filter((sc) => {
                              if (primaryScenes.some((p) => p.id === sc.id)) {
                                return false;
                              }
                              const token = row.name
                                .split(' ')[0]
                                .toLowerCase();
                              if (token.length < 3) return false;
                              const inSynopsis = sc.synopsis
                                .toLowerCase()
                                .includes(token);
                              const inBlocks = sc.blocks.some((b) =>
                                b.text.toLowerCase().includes(token)
                              );
                              return inSynopsis || inBlocks;
                            })
                          : [];

                      return (
                        <td
                          key={cellKey}
                          onDragOver={(e) => {
                            e.preventDefault();
                            setHoverCellKey(cellKey);
                          }}
                          onDragLeave={() => setHoverCellKey(null)}
                          onDrop={(e) => {
                            e.preventDefault();
                            handleDropSceneIntoCell(row, chapter.id);
                          }}
                          className={`p-2.5 border-r border-zinc-800/80 align-top transition-colors ${
                            isDropHovered
                              ? 'bg-indigo-950/40 ring-1 ring-inset ring-indigo-500'
                              : ''
                          }`}
                        >
                          <div className="space-y-2 min-h-[86px] flex flex-col justify-between">
                            <div className="space-y-1.5">
                              {primaryScenes.map((sc) => {
                                const words = countSceneWords(sc);
                                const avgTension = computeSceneAvgTension(sc);
                                return (
                                  <div
                                    key={sc.id}
                                    draggable
                                    onDragStart={() =>
                                      setDraggedScene({
                                        sourceChapterId: chapter.id,
                                        sceneId: sc.id,
                                      })
                                    }
                                    onClick={() =>
                                      onJumpToScene(chapter.id, sc.id)
                                    }
                                    style={{
                                      borderLeftColor: row.color,
                                      borderLeftWidth: '3px',
                                    }}
                                    className="cursor-grab active:cursor-grabbing p-2 rounded bg-zinc-900 hover:bg-zinc-800/90 border border-zinc-800 shadow-sm transition group"
                                  >
                                    <div className="flex items-center justify-between gap-1">
                                      <span className="font-semibold text-zinc-100 text-[11px] truncate">
                                        {sc.title}
                                      </span>
                                      <ExternalLink className="w-3 h-3 text-zinc-500 group-hover:text-indigo-400 shrink-0" />
                                    </div>
                                    {sc.synopsis && (
                                      <p className="text-[10px] text-zinc-400 line-clamp-2 mt-1">
                                        {sc.synopsis}
                                      </p>
                                    )}
                                    <div className="flex items-center justify-between text-[10px] font-mono text-zinc-500 mt-1.5 pt-1 border-t border-zinc-800/80">
                                      <span>{words}w</span>
                                      <span className="text-orange-400">
                                        T:{avgTension.toFixed(1)}
                                      </span>
                                      <span className="px-1 rounded bg-zinc-950 text-zinc-300">
                                        {sc.status}
                                      </span>
                                    </div>
                                  </div>
                                );
                              })}

                              {mentionedScenes.map((sc) => (
                                <div
                                  key={`mention-${sc.id}`}
                                  onClick={() =>
                                    onJumpToScene(chapter.id, sc.id)
                                  }
                                  className="cursor-pointer px-2 py-1 rounded bg-zinc-950/80 hover:bg-zinc-900 border border-dashed border-zinc-800 text-[10px] text-zinc-400 flex items-center justify-between"
                                  title={`${row.name} is mentioned inside "${sc.title}"`}
                                >
                                  <span className="truncate">
                                    ↳ Mentioned in: <strong>{sc.title}</strong>
                                  </span>
                                  <ExternalLink className="w-2.5 h-2.5 text-zinc-500 shrink-0 ml-1" />
                                </div>
                              ))}
                            </div>

                            {/* Quick + Beat Button inside cell */}
                            <button
                              onClick={() =>
                                handleCreateSceneInCell(row, chapter)
                              }
                              className="w-full py-1 rounded border border-dashed border-zinc-800 hover:border-indigo-500/60 text-[10px] font-mono text-zinc-500 hover:text-indigo-300 flex items-center justify-center gap-1 transition opacity-60 hover:opacity-100"
                            >
                              <Plus className="w-3 h-3" /> Beat
                            </button>
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 2. POV & PACING BALANCE DASHBOARD (VOICE SHARE + ACT I/II/III TENSION CURVE)
// ============================================================================

export const PovAndPacingBalanceDashboard: React.FC<SwimlanesAndPacingProps> = ({
  chapters,
  bible,
  onUpdateChapters,
  onJumpToScene,
}) => {
  const characters = bible.filter((b) => b.category === 'Character');

  // Flatten all scenes in chronological reading order
  const chronologicalScenes: Array<{
    globalIndex: number;
    chapter: ChapterNode;
    scene: SceneNode;
    words: number;
    dialogueWords: number;
    avgTension: number;
    peakTension: number;
  }> = [];

  let totalBookWords = 0;

  chapters.forEach((chapter) => {
    chapter.scenes.forEach((scene) => {
      let words = 0;
      let dialogueWords = 0;
      let tensionSum = 0;
      let peakTension = 0;

      scene.blocks.forEach((b) => {
        const w = b.text.trim() ? b.text.trim().split(/\s+/).length : 0;
        words += w;
        if (b.type === 'dialogue') dialogueWords += w;
        tensionSum += b.tension;
        if (b.tension > peakTension) peakTension = b.tension;
      });

      const avgTension =
        scene.blocks.length > 0 ? tensionSum / scene.blocks.length : 2;
      totalBookWords += words;

      chronologicalScenes.push({
        globalIndex: chronologicalScenes.length + 1,
        chapter,
        scene,
        words,
        dialogueWords,
        avgTension,
        peakTension,
      });
    });
  });

  // 1. Compute POV Word Share Stats
  interface PovStatBucket {
    id: string;
    name: string;
    role: string;
    color: string;
    words: number;
    dialogueWords: number;
    sceneCount: number;
    blockCount: number;
    tensionWeightedSum: number;
  }

  const povMap = new Map<string, PovStatBucket>();
  characters.forEach((c) => {
    povMap.set(c.id, {
      id: c.id,
      name: c.name,
      role: c.roleOrTag || 'Character',
      color: c.color || '#6366f1',
      words: 0,
      dialogueWords: 0,
      sceneCount: 0,
      blockCount: 0,
      tensionWeightedSum: 0,
    });
  });

  const unassignedKey = '__unassigned__';
  povMap.set(unassignedKey, {
    id: unassignedKey,
    name: 'Unassigned / Omniscient POV',
    role: 'No POV character assigned',
    color: '#71717a',
    words: 0,
    dialogueWords: 0,
    sceneCount: 0,
    blockCount: 0,
    tensionWeightedSum: 0,
  });

  chapters.forEach((ch) => {
    ch.scenes.forEach((sc) => {
      const scenePovKey =
        sc.povCharacterId && povMap.has(sc.povCharacterId)
          ? sc.povCharacterId
          : unassignedKey;
      const sceneBucket = povMap.get(scenePovKey)!;
      sceneBucket.sceneCount += 1;

      sc.blocks.forEach((b) => {
        const blkPovKey =
          b.povCharacterId && povMap.has(b.povCharacterId)
            ? b.povCharacterId
            : scenePovKey;
        const bucket = povMap.get(blkPovKey) || povMap.get(unassignedKey)!;
        const w = b.text.trim() ? b.text.trim().split(/\s+/).length : 0;
        bucket.words += w;
        if (b.type === 'dialogue') bucket.dialogueWords += w;
        bucket.blockCount += 1;
        bucket.tensionWeightedSum += b.tension;
      });
    });
  });

  const povStats = Array.from(povMap.values())
    .filter((item) => item.words > 0 || item.sceneCount > 0 || item.id !== unassignedKey)
    .sort((a, b) => b.words - a.words);

  // 2. Compute Act I / Act II / Act III Word Share & Average Tension
  const actStats = ([1, 2, 3] as const).map((actNum) => {
    const scenesInAct = chronologicalScenes.filter(
      (s) => s.chapter.act === actNum
    );
    const words = scenesInAct.reduce((sum, s) => sum + s.words, 0);
    const sharePct =
      totalBookWords > 0 ? Math.round((words / totalBookWords) * 100) : 0;
    const avgTension =
      scenesInAct.length > 0
        ? scenesInAct.reduce((sum, s) => sum + s.avgTension, 0) /
          scenesInAct.length
        : 0;
    const targetPct = actNum === 1 ? 25 : actNum === 2 ? 50 : 25;
    const label =
      actNum === 1
        ? 'Act I: Setup & Inciting Incident'
        : actNum === 2
        ? 'Act II: Rising Action & Midpoint'
        : 'Act III: Climax & Resolution';
    return {
      actNum,
      label,
      sceneCount: scenesInAct.length,
      words,
      sharePct,
      targetPct,
      avgTension,
    };
  });

  // 3. Scenes currently missing a POV character (helpful after .doc / .docx raw import!)
  const scenesWithoutPov = chronologicalScenes.filter(
    (s) => !s.scene.povCharacterId
  );

  const handleAssignScenePov = (
    chapterId: string,
    sceneId: string,
    povCharacterId: string
  ) => {
    const nextChapters = chapters.map((ch) =>
      ch.id !== chapterId
        ? ch
        : {
            ...ch,
            scenes: ch.scenes.map((sc) =>
              sc.id !== sceneId
                ? sc
                : {
                    ...sc,
                    povCharacterId: povCharacterId || undefined,
                    blocks: sc.blocks.map((b) => ({
                      ...b,
                      povCharacterId: b.povCharacterId || povCharacterId || undefined,
                    })),
                  }
            ),
          }
    );
    onUpdateChapters(nextChapters);
  };

  // SVG Tension Curve coordinates
  const svgWidth = 860;
  const svgHeight = 220;
  const padX = 44;
  const padY = 26;
  const plotW = svgWidth - padX * 2;
  const plotH = svgHeight - padY * 2;
  const maxSceneWords = Math.max(
    100,
    ...chronologicalScenes.map((s) => s.words)
  );

  const curvePoints = chronologicalScenes.map((item, idx) => {
    const x =
      chronologicalScenes.length <= 1
        ? padX + plotW / 2
        : padX + (idx / (chronologicalScenes.length - 1)) * plotW;
    const y = padY + plotH - ((item.avgTension - 1) / 4) * plotH;
    return { x, y, item };
  });

  const polylinePoints = curvePoints.map((p) => `${p.x},${p.y}`).join(' ');
  const areaPoints =
    curvePoints.length > 0
      ? `${curvePoints[0].x},${padY + plotH} ${polylinePoints} ${
          curvePoints[curvePoints.length - 1].x
        },${padY + plotH}`
      : '';

  return (
    <div className="flex-1 overflow-y-auto p-6 bg-zinc-950 space-y-6 text-xs">
      {/* SECTION 1: POV BALANCE & WORD SHARE DASHBOARD */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-indigo-400" />
            <h3 className="text-sm font-semibold text-zinc-100">
              POV Character Word Share &amp; Narrative Voice Balance
            </h3>
          </div>
          <span className="font-mono text-[11px] text-zinc-400">
            Total Manuscript: {totalBookWords.toLocaleString()} words across{' '}
            {chronologicalScenes.length} scenes
          </span>
        </div>

        {/* Stacked Horizontal POV Share Bar */}
        <div className="space-y-1.5">
          <div className="h-4 w-full rounded-full bg-zinc-950 border border-zinc-800 overflow-hidden flex">
            {povStats.map((stat) => {
              const pct =
                totalBookWords > 0 ? (stat.words / totalBookWords) * 100 : 0;
              if (pct <= 0) return null;
              return (
                <div
                  key={stat.id}
                  style={{
                    width: `${pct}%`,
                    backgroundColor: stat.color,
                  }}
                  title={`${stat.name}: ${stat.words.toLocaleString()} words (${pct.toFixed(
                    1
                  )}%)`}
                  className="h-full transition-all"
                />
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-4 text-[11px]">
            {povStats.map((stat) => {
              const pct =
                totalBookWords > 0
                  ? Math.round((stat.words / totalBookWords) * 100)
                  : 0;
              return (
                <div key={stat.id} className="flex items-center gap-1.5">
                  <span
                    style={{ backgroundColor: stat.color }}
                    className="w-2.5 h-2.5 rounded-full"
                  />
                  <span className="text-zinc-200 font-medium">{stat.name}</span>
                  <span className="font-mono text-zinc-400">
                    {pct}% ({stat.words.toLocaleString()}w)
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Individual POV Character Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
          {povStats.map((stat) => {
            const wordSharePct =
              totalBookWords > 0
                ? Math.round((stat.words / totalBookWords) * 100)
                : 0;
            const dialogueRatio =
              stat.words > 0
                ? Math.round((stat.dialogueWords / stat.words) * 100)
                : 0;
            const avgTension =
              stat.blockCount > 0
                ? stat.tensionWeightedSum / stat.blockCount
                : 0;

            return (
              <div
                key={stat.id}
                style={{ borderTopColor: stat.color, borderTopWidth: '3px' }}
                className="bg-zinc-950 border border-zinc-800 rounded-md p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-semibold text-zinc-100 text-xs">
                      {stat.name}
                    </div>
                    <div className="text-[10px] font-mono text-zinc-500">
                      {stat.role}
                    </div>
                  </div>
                  <span className="text-sm font-mono font-bold text-indigo-300">
                    {wordSharePct}%
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px] font-mono bg-zinc-900/70 p-2 rounded border border-zinc-800/80">
                  <div>
                    <span className="text-zinc-500 block text-[9px]">WORDS</span>
                    <span className="text-zinc-200">
                      {stat.words.toLocaleString()}w
                    </span>
                  </div>
                  <div>
                    <span className="text-zinc-500 block text-[9px]">SCENES</span>
                    <span className="text-zinc-200">
                      {stat.sceneCount} sc ({stat.blockCount} blk)
                    </span>
                  </div>
                  <div>
                    <span className="text-zinc-500 block text-[9px]">
                      DIALOGUE RATIO
                    </span>
                    <span className="text-indigo-300">{dialogueRatio}%</span>
                  </div>
                  <div>
                    <span className="text-zinc-500 block text-[9px]">
                      AVG TENSION
                    </span>
                    <span className="text-orange-400">
                      {avgTension.toFixed(1)} / 5.0
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Quick POV Assigner for Unassigned Scenes (e.g. Imported .doc / .docx) */}
        {scenesWithoutPov.length > 0 && characters.length > 0 && (
          <div className="mt-3 p-3 rounded-md bg-amber-950/25 border border-amber-600/40 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-amber-200 font-medium flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 text-amber-400" />
                {scenesWithoutPov.length} scene(s) currently have no POV character assigned:
              </span>
              <span className="text-[10px] font-mono text-amber-300/80">
                Assign POV below to update balance
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {scenesWithoutPov.slice(0, 6).map(({ chapter, scene, words }) => (
                <div
                  key={scene.id}
                  className="flex items-center justify-between gap-2 bg-zinc-950 border border-zinc-800 rounded px-2.5 py-1.5"
                >
                  <div className="truncate">
                    <span className="text-zinc-200 font-medium">
                      {scene.title}
                    </span>{' '}
                    <span className="text-[10px] font-mono text-zinc-500">
                      ({words}w)
                    </span>
                  </div>
                  <select
                    value={scene.povCharacterId || ''}
                    onChange={(e) =>
                      handleAssignScenePov(chapter.id, scene.id, e.target.value)
                    }
                    className="bg-zinc-900 border border-zinc-700 rounded px-2 py-0.5 text-[11px] text-zinc-200"
                  >
                    <option value="">Assign POV...</option>
                    {characters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* SECTION 2: INTERACTIVE TENSION CURVE ACROSS ACTS I, II, AND III */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-orange-400" />
            <h3 className="text-sm font-semibold text-zinc-100">
              Narrative Tension &amp; Pacing Curve Across Acts I, II, and III
            </h3>
          </div>
          <span className="text-[11px] font-mono text-zinc-400">
            Click any scene node on the curve to open it in the Page Writer
          </span>
        </div>

        {/* SVG Tension & Word Volume Chart */}
        <div className="w-full overflow-x-auto bg-zinc-950 border border-zinc-800 rounded-lg p-3">
          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            className="w-full h-56 select-none"
          >
            <defs>
              <linearGradient id="tensionAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#f97316" stopOpacity="0.42" />
                <stop offset="100%" stopColor="#6366f1" stopOpacity="0.04" />
              </linearGradient>
            </defs>

            {/* Horizontal Tension Grid Lines (1 to 5) */}
            {[1, 2, 3, 4, 5].map((lvl) => {
              const y = padY + plotH - ((lvl - 1) / 4) * plotH;
              return (
                <g key={lvl}>
                  <line
                    x1={padX}
                    y1={y}
                    x2={svgWidth - padX}
                    y2={y}
                    stroke="#27272a"
                    strokeDasharray={lvl === 3 ? '4 4' : undefined}
                    strokeWidth="1"
                  />
                  <text
                    x={padX - 10}
                    y={y + 3}
                    textAnchor="end"
                    className="fill-zinc-500 text-[9px] font-mono"
                  >
                    T{lvl}
                  </text>
                </g>
              );
            })}

            {/* Word Count Bars behind curve */}
            {curvePoints.map(({ x, item }) => {
              const barH = (item.words / maxSceneWords) * (plotH * 0.65);
              const barY = padY + plotH - barH;
              const barColor =
                item.chapter.act === 1
                  ? 'rgba(56, 189, 248, 0.16)'
                  : item.chapter.act === 2
                  ? 'rgba(251, 191, 36, 0.16)'
                  : 'rgba(244, 63, 94, 0.18)';
              return (
                <rect
                  key={`bar-${item.scene.id}`}
                  x={x - 10}
                  y={barY}
                  width={20}
                  height={barH}
                  rx={2}
                  fill={barColor}
                />
              );
            })}

            {/* Shaded Area + Tension Polyline */}
            {areaPoints && (
              <polygon points={areaPoints} fill="url(#tensionAreaGrad)" />
            )}
            {polylinePoints && (
              <polyline
                fill="none"
                stroke="#f97316"
                strokeWidth="2.5"
                points={polylinePoints}
              />
            )}

            {/* Interactive Scene Nodes */}
            {curvePoints.map(({ x, y, item }) => {
              const actColor =
                item.chapter.act === 1
                  ? '#38bdf8'
                  : item.chapter.act === 2
                  ? '#fbbf24'
                  : '#fb7185';
              return (
                <g
                  key={`pt-${item.scene.id}`}
                  onClick={() =>
                    onJumpToScene(item.chapter.id, item.scene.id)
                  }
                  className="cursor-pointer group"
                >
                  <circle
                    cx={x}
                    cy={y}
                    r={6}
                    fill="#18181b"
                    stroke={actColor}
                    strokeWidth="2.5"
                  />
                  <title>
                    {`[Act ${item.chapter.act}] ${item.scene.title} — Avg Tension: ${item.avgTension.toFixed(
                      1
                    )}/5 (${item.words} words)`}
                  </title>
                  <text
                    x={x}
                    y={y - 10}
                    textAnchor="middle"
                    className="fill-zinc-300 text-[9px] font-mono"
                  >
                    {item.avgTension.toFixed(1)}
                  </text>
                  <text
                    x={x}
                    y={padY + plotH + 15}
                    textAnchor="middle"
                    className="fill-zinc-400 text-[9px] font-mono"
                  >
                    S{item.globalIndex} (A{item.chapter.act})
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Three-Act Structure Balance Cards (Act I, Act II, Act III) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {actStats.map((act) => {
            const diff = act.sharePct - act.targetPct;
            const statusText =
              act.sceneCount === 0
                ? 'No scenes in this Act yet'
                : Math.abs(diff) <= 12
                ? 'Balanced Act Proportion'
                : diff > 12
                ? `+${diff}% heavier than ${act.targetPct}% benchmark`
                : `${diff}% lighter than ${act.targetPct}% benchmark`;

            return (
              <div
                key={act.actNum}
                className="bg-zinc-950 border border-zinc-800 rounded-md p-3.5 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span
                    className={`font-mono text-[10px] px-2 py-0.5 rounded border ${
                      act.actNum === 1
                        ? 'bg-sky-950/70 border-sky-700 text-sky-300'
                        : act.actNum === 2
                        ? 'bg-amber-950/70 border-amber-700 text-amber-300'
                        : 'bg-rose-950/70 border-rose-700 text-rose-300'
                    }`}
                  >
                    ACT {act.actNum}
                  </span>
                  <span className="font-mono text-xs text-zinc-200 font-bold">
                    {act.sharePct}%{' '}
                    <span className="text-zinc-500 font-normal">
                      (Target ~{act.targetPct}%)
                    </span>
                  </span>
                </div>

                <div className="font-semibold text-zinc-100 text-xs">
                  {act.label}
                </div>

                <div className="h-2 w-full rounded bg-zinc-900 overflow-hidden">
                  <div
                    style={{ width: `${Math.min(100, act.sharePct)}%` }}
                    className={`h-full ${
                      act.actNum === 1
                        ? 'bg-sky-500'
                        : act.actNum === 2
                        ? 'bg-amber-500'
                        : 'bg-rose-500'
                    }`}
                  />
                </div>

                <div className="flex items-center justify-between text-[10px] font-mono text-zinc-400">
                  <span>
                    {act.words.toLocaleString()}w · {act.sceneCount} scene(s)
                  </span>
                  <span className="text-orange-400">
                    Avg Tension: {act.avgTension.toFixed(1)}
                  </span>
                </div>
                <div className="text-[10px] text-zinc-500">{statusText}</div>
              </div>
            );
          })}
        </div>
      </div>

      {/* SECTION 3: CHAPTER-BY-CHAPTER MICRO-DOM PROSE RHYTHM MIX */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-zinc-100">
              Chapter-by-Chapter Micro-DOM Prose Rhythm (Dialogue vs. Narration vs. Action)
            </h3>
          </div>
          <div className="flex items-center gap-3 text-[10px] font-mono">
            <span className="flex items-center gap-1 text-zinc-300">
              <span className="w-2 h-2 rounded-full bg-zinc-500" /> Narration
            </span>
            <span className="flex items-center gap-1 text-indigo-300">
              <span className="w-2 h-2 rounded-full bg-indigo-500" /> Dialogue
            </span>
            <span className="flex items-center gap-1 text-purple-300">
              <span className="w-2 h-2 rounded-full bg-purple-500" /> Monologue
            </span>
            <span className="flex items-center gap-1 text-amber-300">
              <span className="w-2 h-2 rounded-full bg-amber-500" /> Action
            </span>
            <span className="flex items-center gap-1 text-emerald-300">
              <span className="w-2 h-2 rounded-full bg-emerald-500" /> Description
            </span>
          </div>
        </div>

        <div className="space-y-2.5">
          {chapters.map((chapter) => {
            const typeWords: Record<ParagraphBlockType, number> = {
              narration: 0,
              dialogue: 0,
              monologue: 0,
              action: 0,
              description: 0,
              epigraph: 0,
              'scene-break': 0,
            };
            let chTotal = 0;
            chapter.scenes.forEach((sc) =>
              sc.blocks.forEach((b) => {
                const w = b.text.trim() ? b.text.trim().split(/\s+/).length : 0;
                typeWords[b.type] = (typeWords[b.type] || 0) + w;
                chTotal += w;
              })
            );

            const segments: Array<{
              type: ParagraphBlockType;
              color: string;
              words: number;
            }> = [
              { type: 'narration', color: '#71717a', words: typeWords.narration },
              { type: 'dialogue', color: '#6366f1', words: typeWords.dialogue },
              { type: 'monologue', color: '#a855f7', words: typeWords.monologue },
              { type: 'action', color: '#f59e0b', words: typeWords.action },
              {
                type: 'description',
                color: '#10b981',
                words: typeWords.description,
              },
              { type: 'epigraph', color: '#06b6d4', words: typeWords.epigraph },
            ];

            return (
              <div
                key={chapter.id}
                className="bg-zinc-950 border border-zinc-800 rounded p-3 space-y-1.5"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-zinc-200">
                    {chapter.title}{' '}
                    <span className="text-[10px] font-mono text-zinc-500">
                      (Act {chapter.act})
                    </span>
                  </span>
                  <span className="font-mono text-[11px] text-zinc-400">
                    {chTotal.toLocaleString()} words · Dialogue:{' '}
                    {chTotal > 0
                      ? Math.round((typeWords.dialogue / chTotal) * 100)
                      : 0}
                    %
                  </span>
                </div>
                <div className="h-3 w-full rounded bg-zinc-900 overflow-hidden flex">
                  {segments.map((seg) => {
                    const pct =
                      chTotal > 0 ? (seg.words / chTotal) * 100 : 0;
                    if (pct <= 0) return null;
                    return (
                      <div
                        key={seg.type}
                        style={{
                          width: `${pct}%`,
                          backgroundColor: seg.color,
                        }}
                        title={`${seg.type}: ${seg.words} words (${pct.toFixed(
                          1
                        )}%)`}
                        className="h-full"
                      />
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
