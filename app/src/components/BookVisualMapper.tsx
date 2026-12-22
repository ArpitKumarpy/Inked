import React, { useEffect, useRef, useState } from 'react';
import {
  BibleEntry,
  CanvasEdge,
  CanvasNode,
  CanvasNodeCategory,
  CanvasRelationType,
  ChapterNode,
  SceneNode,
} from '../types/novel';
import {
  Activity,
  ArrowLeftRight,
  BarChart3,
  BookMarked,
  Columns,
  Crosshair,
  ExternalLink,
  GitBranch,
  ImagePlus,
  LayoutGrid,
  Link2,
  Maximize2,
  Minimize2,
  Moon,
  Network,
  Plus,
  Scaling,
  Search,
  Sun,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  ChronologicalSwimlaneView,
  PovAndPacingBalanceDashboard,
} from './SwimlanesAndPacingDashboard';

interface BookVisualMapperProps {
  chapters: ChapterNode[];
  canvasNodes: CanvasNode[];
  canvasEdges: CanvasEdge[];
  bible: BibleEntry[];
  externalFocusRequest?: {
    nodeId?: string;
    subMode?: 'canvas' | 'directory';
    nonce: number;
  } | null;
  onClearExternalFocus?: () => void;
  onUpdateCanvas: (nodes: CanvasNode[], edges: CanvasEdge[]) => void;
  onUpdateChapters: (chapters: ChapterNode[]) => void;
  onJumpToScene: (chapterId: string, sceneId: string) => void;
}

const NODE_CATEGORY_STYLE: Record<
  CanvasNodeCategory,
  { badge: string; border: string; label: string; accent: string }
> = {
  character: {
    badge: 'bg-pink-950 text-pink-300 border-pink-700',
    border: 'border-pink-500/70',
    label: 'Character',
    accent: '#ec4899',
  },
  location: {
    badge: 'bg-emerald-950 text-emerald-300 border-emerald-700',
    border: 'border-emerald-500/70',
    label: 'Location',
    accent: '#10b981',
  },
  plot: {
    badge: 'bg-indigo-950 text-indigo-300 border-indigo-700',
    border: 'border-indigo-500/70',
    label: 'Plot Beat',
    accent: '#6366f1',
  },
  item: {
    badge: 'bg-rose-950 text-rose-300 border-rose-700',
    border: 'border-rose-500/70',
    label: 'Key Item',
    accent: '#f43f5e',
  },
  lore: {
    badge: 'bg-purple-950 text-purple-300 border-purple-700',
    border: 'border-purple-500/70',
    label: 'World Lore',
    accent: '#a855f7',
  },
  clue: {
    badge: 'bg-yellow-950 text-yellow-300 border-yellow-700',
    border: 'border-yellow-500/70',
    label: 'Clue / Mystery',
    accent: '#eab308',
  },
  timeline: {
    badge: 'bg-amber-950 text-amber-300 border-amber-700',
    border: 'border-amber-500/70',
    label: 'Timeline Event',
    accent: '#f59e0b',
  },
  scene: {
    badge: 'bg-blue-950 text-blue-300 border-blue-700',
    border: 'border-blue-500/70',
    label: 'Scene Anchor',
    accent: '#3b82f6',
  },
  theme: {
    badge: 'bg-teal-950 text-teal-300 border-teal-700',
    border: 'border-teal-500/70',
    label: 'Core Theme',
    accent: '#14b8a6',
  },
  note: {
    badge: 'bg-cyan-950 text-cyan-300 border-cyan-700',
    border: 'border-cyan-500/70',
    label: 'Visual Note',
    accent: '#06b6d4',
  },
};

const RELATION_STYLES: Record<
  CanvasRelationType,
  { label: string; color: string; defaultDash: 'solid' | 'dashed' | 'dotted' }
> = {
  causes: {
    label: 'Causes / Triggers',
    color: '#818cf8',
    defaultDash: 'solid',
  },
  conflict: {
    label: 'Conflict / Opposes',
    color: '#fb7185',
    defaultDash: 'dashed',
  },
  foreshadows: {
    label: 'Foreshadows / Clue',
    color: '#fbbf24',
    defaultDash: 'dotted',
  },
  bond: {
    label: 'Character Bond / Ally',
    color: '#34d399',
    defaultDash: 'solid',
  },
  timeline: {
    label: 'Chronological Next',
    color: '#38bdf8',
    defaultDash: 'solid',
  },
  custom: {
    label: 'Custom Connection',
    color: '#c084fc',
    defaultDash: 'dashed',
  },
};

type CardSizePreset = 'compact' | 'standard' | 'wide';

const CARD_SIZE_PRESETS: Record<
  CardSizePreset,
  { label: string; width: number; minHeight: number }
> = {
  compact: { label: 'Compact (230px)', width: 230, minHeight: 130 },
  standard: { label: 'Standard (280px)', width: 280, minHeight: 155 },
  wide: { label: 'Wide (340px)', width: 340, minHeight: 175 },
};

/**
 * Compresses an uploaded image file onto an offscreen canvas (max 480px width)
 * so local project files remain fast and lightweight on 8GB RAM devices.
 */
function compressImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        const maxWidth = 480;
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(ev.target?.result as string);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = reject;
      img.src = ev.target?.result as string;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export const BookVisualMapper: React.FC<BookVisualMapperProps> = ({
  chapters,
  canvasNodes,
  canvasEdges,
  bible,
  externalFocusRequest,
  onClearExternalFocus,
  onUpdateCanvas,
  onUpdateChapters,
  onJumpToScene,
}) => {
  const [subMode, setSubMode] = useState<
    'canvas' | 'directory' | 'corkboard' | 'swimlanes' | 'dashboard'
  >('canvas');
  const [directorySearchQuery, setDirectorySearchQuery] = useState<string>('');
  const [directoryCategoryFilter, setDirectoryCategoryFilter] = useState<
    'all' | CanvasNodeCategory
  >('all');
  const [directoryExpandedNotesId, setDirectoryExpandedNotesId] = useState<
    string | null
  >(null);
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 40, y: 30 });
  const [whiteboardLight, setWhiteboardLight] = useState<boolean>(() =>
    typeof document !== 'undefined'
      ? document.documentElement.classList.contains('theme-light')
      : false
  );

  // Uniform Card Size Preset + Double-Click Expanded Card ID
  const [cardSizePreset, setCardSizePreset] =
    useState<CardSizePreset>('standard');
  const [expandedNodeId, setExpandedNodeId] = useState<string | null>(null);

  // Dragging & Resizing Card state (Delta-based so cursor stays 100% locked to grab point!)
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);
  const [dragStart, setDragStart] = useState<{
    startX: number;
    startY: number;
    origNodeX: number;
    origNodeY: number;
  } | null>(null);
  const [resizingNodeId, setResizingNodeId] = useState<string | null>(null);
  const [resizeStart, setResizeStart] = useState<{
    startX: number;
    startY: number;
    origW: number;
    origH: number;
  } | null>(null);

  // Canvas panning tracking
  const [isPanningCanvas, setIsPanningCanvas] = useState<boolean>(false);
  const [panStart, setPanStart] = useState<{ x: number; y: number }>({
    x: 0,
    y: 0,
  });
  const didMoveDuringPanRef = useRef<boolean>(false);

  // Relationship & Connection Builder state
  const [connectSourceId, setConnectSourceId] = useState<string | null>(null);
  const [defaultRelationType, setDefaultRelationType] =
    useState<CanvasRelationType>('causes');
  const [newEdgeLabel, setNewEdgeLabel] = useState<string>('Triggers');
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);

  // Hidden file input for local image insertion on a specific card
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [imageTargetNodeId, setImageTargetNodeId] = useState<string | null>(
    null
  );

  // Flatten all scenes with chapter reference
  const allScenes: {
    chapter: ChapterNode;
    scene: SceneNode;
    words: number;
    avgTension: number;
  }[] = [];
  chapters.forEach((ch) => {
    ch.scenes.forEach((sc) => {
      const words = sc.blocks.reduce(
        (acc, b) =>
          acc + (b.text.trim() ? b.text.trim().split(/\s+/).length : 0),
        0
      );
      const avgTension =
        sc.blocks.length > 0
          ? sc.blocks.reduce((acc, b) => acc + b.tension, 0) / sc.blocks.length
          : 0;
      allScenes.push({ chapter: ch, scene: sc, words, avgTension });
    });
  });

  const basePreset = CARD_SIZE_PRESETS[cardSizePreset];

  const getCardDimensions = (node: CanvasNode) => {
    if (expandedNodeId === node.id) {
      return { width: 520, minHeight: 460, isExpanded: true };
    }
    return {
      width: node.width || basePreset.width,
      minHeight: node.height || basePreset.minHeight,
      isExpanded: false,
    };
  };

  /**
   * Clicking outside on the whiteboard background:
   * 1. Collapses any double-clicked expanded card (`expandedNodeId = null`)
   * 2. Closes any selected relationship popover (`selectedEdgeId = null`)
   * 3. Resets any individually resized cards so ALL cards become the exact same uniform size!
   */
  const normalizeAllCardsSameSize = () => {
    setExpandedNodeId(null);
    setSelectedEdgeId(null);
    setConnectSourceId(null);
    const hasCustomSizes = canvasNodes.some(
      (n) => n.width !== undefined || n.height !== undefined
    );
    if (hasCustomSizes) {
      onUpdateCanvas(
        canvasNodes.map((n) => ({
          ...n,
          width: undefined,
          height: undefined,
        })),
        canvasEdges
      );
    }
  };

  const addCanvasNode = (category: CanvasNodeCategory) => {
    const meta = NODE_CATEGORY_STYLE[category];
    const newNode: CanvasNode = {
      id: `node-${Date.now()}`,
      title: `New ${meta.label}`,
      category,
      summary: 'Write brief summary or notes...',
      notes: '',
      color: meta.accent,
      roleOrTag:
        category === 'character'
          ? 'Supporting Cast'
          : category === 'location'
          ? 'Key Setting'
          : category === 'item'
          ? 'Relic / Object'
          : meta.label,
      x: Math.round((220 - pan.x) / zoom),
      y: Math.round((140 - pan.y) / zoom),
      act: 1,
    };
    onUpdateCanvas([...canvasNodes, newNode], canvasEdges);
  };

  const locateCardOnWhiteboard = (node: CanvasNode) => {
    setSubMode('canvas');
    const targetX = Math.round(
      window.innerWidth / 2 - node.x * zoom - basePreset.width / 2
    );
    const targetY = Math.round(
      window.innerHeight / 2 - node.y * zoom - basePreset.minHeight / 2
    );
    setPan({ x: targetX, y: targetY });
    setExpandedNodeId(node.id);
  };

  useEffect(() => {
    if (!externalFocusRequest) return;
    if (externalFocusRequest.subMode) {
      setSubMode(externalFocusRequest.subMode);
    }
    if (externalFocusRequest.nodeId) {
      const target = canvasNodes.find(
        (n) => n.id === externalFocusRequest.nodeId
      );
      if (target) {
        if (externalFocusRequest.subMode === 'directory') {
          setDirectoryCategoryFilter('all');
          setDirectorySearchQuery('');
          setDirectoryExpandedNotesId(target.id);
        } else {
          locateCardOnWhiteboard(target);
        }
      }
    }
    onClearExternalFocus?.();
  }, [externalFocusRequest?.nonce]);

  const findSceneMentionsForNode = (node: CanvasNode) => {
    const token = node.title.split(' ')[0].toLowerCase().trim();
    const titleLower = node.title.toLowerCase().trim();
    const matches: {
      chapterId: string;
      sceneId: string;
      sceneTitle: string;
      count: number;
    }[] = [];

    chapters.forEach((ch) => {
      ch.scenes.forEach((sc) => {
        let count = 0;
        sc.blocks.forEach((b) => {
          const lower = b.text.toLowerCase();
          if (
            lower.includes(titleLower) ||
            (token.length >= 4 && lower.includes(token))
          ) {
            count++;
          }
        });
        if (count > 0) {
          matches.push({
            chapterId: ch.id,
            sceneId: sc.id,
            sceneTitle: sc.title,
            count,
          });
        }
      });
    });

    return matches;
  };

  const updateNode = (nodeId: string, patch: Partial<CanvasNode>) => {
    onUpdateCanvas(
      canvasNodes.map((n) => (n.id === nodeId ? { ...n, ...patch } : n)),
      canvasEdges
    );
  };

  const deleteNode = (nodeId: string) => {
    if (expandedNodeId === nodeId) setExpandedNodeId(null);
    onUpdateCanvas(
      canvasNodes.filter((n) => n.id !== nodeId),
      canvasEdges.filter(
        (e) => e.fromNodeId !== nodeId && e.toNodeId !== nodeId
      )
    );
  };

  const handleNodeConnectClick = (targetId: string) => {
    if (!connectSourceId) {
      setConnectSourceId(targetId);
      return;
    }
    if (connectSourceId === targetId) {
      setConnectSourceId(null);
      return;
    }
    const relMeta = RELATION_STYLES[defaultRelationType];
    const newEdge: CanvasEdge = {
      id: `edge-${Date.now()}`,
      fromNodeId: connectSourceId,
      toNodeId: targetId,
      label: newEdgeLabel.trim() || relMeta.label,
      relationType: defaultRelationType,
      lineStyle: relMeta.defaultDash,
    };
    onUpdateCanvas(canvasNodes, [...canvasEdges, newEdge]);
    setConnectSourceId(null);
    setSelectedEdgeId(newEdge.id);
  };

  const updateEdge = (edgeId: string, patch: Partial<CanvasEdge>) => {
    onUpdateCanvas(
      canvasNodes,
      canvasEdges.map((e) => (e.id === edgeId ? { ...e, ...patch } : e))
    );
  };

  const reverseEdgeDirection = (edgeId: string) => {
    onUpdateCanvas(
      canvasNodes,
      canvasEdges.map((e) =>
        e.id === edgeId
          ? { ...e, fromNodeId: e.toNodeId, toNodeId: e.fromNodeId }
          : e
      )
    );
  };

  const deleteEdge = (edgeId: string) => {
    if (selectedEdgeId === edgeId) setSelectedEdgeId(null);
    onUpdateCanvas(
      canvasNodes,
      canvasEdges.filter((e) => e.id !== edgeId)
    );
  };

  const triggerImageUploadForNode = (nodeId: string) => {
    setImageTargetNodeId(nodeId);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleFileInputChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file || !imageTargetNodeId) return;
    try {
      const compressedDataUrl = await compressImageFile(file);
      updateNode(imageTargetNodeId, {
        imageUrl: compressedDataUrl,
        imageCaption: file.name.replace(/\.[^.]+$/, ''),
      });
    } catch (err) {
      console.error('Image load error:', err);
    }
    setImageTargetNodeId(null);
  };

  /**
   * Fit all cards into the whiteboard viewport
   */
  const handleFitAllCards = () => {
    if (canvasNodes.length === 0) {
      setZoom(1);
      setPan({ x: 40, y: 40 });
      return;
    }
    const minX = Math.min(...canvasNodes.map((n) => n.x));
    const minY = Math.min(...canvasNodes.map((n) => n.y));
    const maxX = Math.max(...canvasNodes.map((n) => n.x + basePreset.width));
    const maxY = Math.max(...canvasNodes.map((n) => n.y + basePreset.minHeight));

    const contentW = Math.max(400, maxX - minX + 120);
    const contentH = Math.max(300, maxY - minY + 120);
    const nextZoom = Math.max(
      0.35,
      Math.min(1.25, Math.min(960 / contentW, 600 / contentH))
    );

    setZoom(Number(nextZoom.toFixed(2)));
    setPan({
      x: Math.round(50 - minX * nextZoom),
      y: Math.round(50 - minY * nextZoom),
    });
  };

  const whiteboardViewportRef = useRef<HTMLDivElement | null>(null);

  /**
   * Zoom around the center of the whiteboard viewport (used by +/- HUD buttons)
   */
  const zoomAroundViewportCenter = (nextZoomRaw: number) => {
    const nextZoom = Math.max(
      0.25,
      Math.min(2.5, Number(nextZoomRaw.toFixed(2)))
    );
    if (nextZoom === zoom) return;
    const rect = whiteboardViewportRef.current?.getBoundingClientRect();
    const centerX = rect ? rect.width / 2 : 480;
    const centerY = rect ? rect.height / 2 : 320;

    const worldX = (centerX - pan.x) / zoom;
    const worldY = (centerY - pan.y) / zoom;
    setZoom(nextZoom);
    setPan({
      x: Math.round(centerX - worldX * nextZoom),
      y: Math.round(centerY - worldY * nextZoom),
    });
  };

  /**
   * Smooth mouse-wheel / trackpad zoom around cursor on whiteboard
   */
  const handleWheelZoom = (e: React.WheelEvent<HTMLDivElement>) => {
    // Allow normal text scrolling inside a focused textarea on a card unless Ctrl/Meta is held
    const targetEl = e.target as HTMLElement | null;
    if (
      targetEl &&
      targetEl.tagName === 'TEXTAREA' &&
      !e.ctrlKey &&
      !e.metaKey &&
      targetEl.scrollHeight > targetEl.clientHeight
    ) {
      return;
    }

    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    // Proportional zoom step so both mouse wheels and trackpad pinch feel natural
    const step = Math.abs(e.deltaY) < 40 ? 0.06 : 0.12;
    const delta = e.deltaY < 0 ? step : -step;
    const nextZoom = Math.max(
      0.25,
      Math.min(2.5, Number((zoom + delta).toFixed(2)))
    );
    if (nextZoom === zoom) return;

    // Keep cursor anchored to same world coordinate while zooming
    const worldX = (mouseX - pan.x) / zoom;
    const worldY = (mouseY - pan.y) / zoom;
    const nextPanX = Math.round(mouseX - worldX * nextZoom);
    const nextPanY = Math.round(mouseY - worldY * nextZoom);

    setZoom(nextZoom);
    setPan({ x: nextPanX, y: nextPanY });
  };

  const applyPointerMove = (clientX: number, clientY: number) => {
    if (resizingNodeId && resizeStart) {
      const dx = (clientX - resizeStart.startX) / zoom;
      const dy = (clientY - resizeStart.startY) / zoom;
      updateNode(resizingNodeId, {
        width: Math.max(200, Math.round(resizeStart.origW + dx)),
        height: Math.max(120, Math.round(resizeStart.origH + dy)),
      });
      return;
    }

    if (draggingNodeId && dragStart) {
      const dx = (clientX - dragStart.startX) / zoom;
      const dy = (clientY - dragStart.startY) / zoom;
      updateNode(draggingNodeId, {
        x: Math.round(dragStart.origNodeX + dx),
        y: Math.round(dragStart.origNodeY + dy),
      });
    } else if (isPanningCanvas) {
      const nextX = clientX - panStart.x;
      const nextY = clientY - panStart.y;
      if (Math.abs(nextX - pan.x) > 3 || Math.abs(nextY - pan.y) > 3) {
        didMoveDuringPanRef.current = true;
      }
      setPan({ x: nextX, y: nextY });
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    applyPointerMove(e.clientX, e.clientY);
  };

  const handleMouseUp = () => {
    setDraggingNodeId(null);
    setDragStart(null);
    setResizingNodeId(null);
    setResizeStart(null);
    setIsPanningCanvas(false);
  };

  // Global window drag/pan tracking so fast cursor movements outside the canvas never get stuck
  useEffect(() => {
    if (!isPanningCanvas && !draggingNodeId && !resizingNodeId) return;

    const onWindowMouseMove = (ev: MouseEvent) => {
      applyPointerMove(ev.clientX, ev.clientY);
    };
    const onWindowMouseUp = () => {
      handleMouseUp();
    };

    window.addEventListener('mousemove', onWindowMouseMove);
    window.addEventListener('mouseup', onWindowMouseUp);
    return () => {
      window.removeEventListener('mousemove', onWindowMouseMove);
      window.removeEventListener('mouseup', onWindowMouseUp);
    };
  });

  const updateCorkboardScene = (
    chapterId: string,
    sceneId: string,
    patch: Partial<SceneNode>
  ) => {
    const nextChapters = chapters.map((ch) =>
      ch.id !== chapterId
        ? ch
        : {
            ...ch,
            scenes: ch.scenes.map((sc) =>
              sc.id === sceneId ? { ...sc, ...patch } : sc
            ),
          }
    );
    onUpdateChapters(nextChapters);
  };

  const selectedEdge = canvasEdges.find((e) => e.id === selectedEdgeId);

  const filteredDirectoryNodes = canvasNodes.filter((node) => {
    if (
      directoryCategoryFilter !== 'all' &&
      node.category !== directoryCategoryFilter
    ) {
      return false;
    }
    if (!directorySearchQuery.trim()) return true;
    const q = directorySearchQuery.toLowerCase().trim();
    const title = (node.title || '').toLowerCase();
    const summary = (node.summary || '').toLowerCase();
    const notes = (node.notes || '').toLowerCase();
    const role = (node.roleOrTag || '').toLowerCase();
    return (
      title.includes(q) ||
      summary.includes(q) ||
      notes.includes(q) ||
      role.includes(q)
    );
  });

  return (
    <div className="flex flex-col h-full min-h-0 min-w-0 bg-zinc-950 text-zinc-100 select-none">
      {/* Hidden File Input for Card Image Upload */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileInputChange}
        className="hidden"
      />

      {/* TOP WHITEBOARD & MACRO TOOLBAR */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-zinc-900 border-b border-zinc-800 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Main 2 Views for Story Cards: Whiteboard vs Codex Directory */}
          <div className="flex items-center bg-zinc-950 p-0.5 rounded border border-zinc-800">
            <button
              onClick={() => setSubMode('canvas')}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded transition ${
                subMode === 'canvas'
                  ? 'bg-indigo-600 text-white font-medium shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900'
              }`}
            >
              <Network className="w-3.5 h-3.5" />
              <span>Whiteboard Canvas ({canvasNodes.length})</span>
            </button>
            <button
              onClick={() => setSubMode('directory')}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded transition ${
                subMode === 'directory'
                  ? 'bg-indigo-600 text-white font-medium shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900'
              }`}
            >
              <BookMarked className="w-3.5 h-3.5" />
              <span>Codex Directory ({canvasNodes.length})</span>
            </button>
          </div>

          <div className="h-4 w-px bg-zinc-800 mx-0.5" />

          {/* Macro Book Visualizations */}
          <button
            onClick={() => setSubMode('corkboard')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded border transition ${
              subMode === 'corkboard'
                ? 'bg-indigo-600/25 border-indigo-500 text-indigo-200 font-medium'
                : 'bg-zinc-800 border-zinc-700 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            Corkboard ({allScenes.length} sc)
          </button>
          <button
            onClick={() => setSubMode('swimlanes')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded border transition ${
              subMode === 'swimlanes'
                ? 'bg-indigo-600/25 border-indigo-500 text-indigo-200 font-medium'
                : 'bg-zinc-800 border-zinc-700 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Columns className="w-3.5 h-3.5" />
            Swimlanes
          </button>
          <button
            onClick={() => setSubMode('dashboard')}
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded border transition ${
              subMode === 'dashboard'
                ? 'bg-indigo-600/25 border-indigo-500 text-indigo-200 font-medium'
                : 'bg-zinc-800 border-zinc-700 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            POV &amp; Pacing
          </button>

          {subMode === 'canvas' && (
            <>
              <div className="h-4 w-px bg-zinc-700 mx-1" />
              {/* Quick Add Cards to Canvas */}
              <button
                onClick={() => addCanvasNode('character')}
                className="flex items-center gap-1 px-2 py-1 rounded bg-pink-950/90 border border-pink-700 text-pink-200 hover:bg-pink-900"
              >
                <Plus className="w-3 h-3" /> Character
              </button>
              <button
                onClick={() => addCanvasNode('location')}
                className="flex items-center gap-1 px-2 py-1 rounded bg-emerald-950/90 border border-emerald-700 text-emerald-200 hover:bg-emerald-900"
              >
                <Plus className="w-3 h-3" /> Location
              </button>
              <button
                onClick={() => addCanvasNode('plot')}
                className="flex items-center gap-1 px-2 py-1 rounded bg-indigo-950/90 border border-indigo-700 text-indigo-200 hover:bg-indigo-900"
              >
                <Plus className="w-3 h-3" /> Plot
              </button>
              <button
                onClick={() => addCanvasNode('item')}
                className="flex items-center gap-1 px-2 py-1 rounded bg-rose-950/90 border border-rose-700 text-rose-200 hover:bg-rose-900"
              >
                <Plus className="w-3 h-3" /> Item
              </button>
              <button
                onClick={() => addCanvasNode('lore')}
                className="flex items-center gap-1 px-2 py-1 rounded bg-purple-950/90 border border-purple-700 text-purple-200 hover:bg-purple-900"
              >
                <Plus className="w-3 h-3" /> Lore
              </button>
              <button
                onClick={() => addCanvasNode('clue')}
                className="flex items-center gap-1 px-2 py-1 rounded bg-yellow-950/90 border border-yellow-700 text-yellow-200 hover:bg-yellow-900"
              >
                <Plus className="w-3 h-3" /> Clue
              </button>
              <button
                onClick={() => addCanvasNode('timeline')}
                className="flex items-center gap-1 px-2 py-1 rounded bg-amber-950/90 border border-amber-700 text-amber-200 hover:bg-amber-900"
              >
                <Plus className="w-3 h-3" /> Timeline
              </button>
              <button
                onClick={() => addCanvasNode('note')}
                className="flex items-center gap-1 px-2 py-1 rounded bg-cyan-950/90 border border-cyan-700 text-cyan-200 hover:bg-cyan-900"
              >
                <Plus className="w-3 h-3" /> Note
              </button>
            </>
          )}
        </div>

        {/* Right Side: Size Control, Relationship Preset, and Zoom Controls */}
        {subMode === 'canvas' && (
          <div className="flex flex-wrap items-center gap-2">
            {/* Uniform Card Size Control */}
            <label className="flex items-center gap-1 text-zinc-400">
              <Scaling className="w-3.5 h-3.5 text-indigo-400" />
              <span>Card Size:</span>
              <select
                value={cardSizePreset}
                onChange={(e) => {
                  setCardSizePreset(e.target.value as CardSizePreset);
                  normalizeAllCardsSameSize();
                }}
                className="bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-zinc-200"
              >
                {Object.entries(CARD_SIZE_PRESETS).map(([key, spec]) => (
                  <option key={key} value={key}>
                    {spec.label}
                  </option>
                ))}
              </select>
            </label>

            <button
              title="Reset all cards to the exact same uniform size & collapse expanded card"
              onClick={normalizeAllCardsSameSize}
              className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-300 flex items-center gap-1"
            >
              <Minimize2 className="w-3 h-3" /> Same Size All
            </button>

            <div className="h-4 w-px bg-zinc-700" />

            {/* Default Relationship Type Selector */}
            <select
              value={defaultRelationType}
              onChange={(e) => {
                const rt = e.target.value as CanvasRelationType;
                setDefaultRelationType(rt);
                setNewEdgeLabel(RELATION_STYLES[rt].label.split(' ')[0]);
              }}
              className="bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-zinc-200"
            >
              {Object.entries(RELATION_STYLES).map(([id, spec]) => (
                <option key={id} value={id}>
                  Link: {spec.label}
                </option>
              ))}
            </select>

            {/* Zoom Controls (30% - 200%) */}
            <div className="flex items-center gap-1 bg-zinc-800 border border-zinc-700 rounded px-2 py-0.5">
              <button
                title="Zoom Out"
                onClick={() =>
                  setZoom((z) => Math.max(0.3, Number((z - 0.1).toFixed(2))))
                }
                className="p-0.5 hover:text-white"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <input
                type="range"
                min={0.3}
                max={2.0}
                step={0.05}
                value={zoom}
                onChange={(e) => setZoom(Number(e.target.value))}
                className="w-16 accent-indigo-500"
              />
              <button
                onClick={() => setZoom(1)}
                className="font-mono text-[11px] px-1 hover:text-indigo-300"
                title="Click to reset zoom to 100%"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                title="Zoom In"
                onClick={() =>
                  setZoom((z) => Math.min(2.0, Number((z + 0.1).toFixed(2))))
                }
                className="p-0.5 hover:text-white"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                title="Fit All Cards in View"
                onClick={handleFitAllCards}
                className="p-0.5 hover:text-indigo-300 ml-1"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              title="Toggle Dark vs Light Whiteboard Surface"
              onClick={() => setWhiteboardLight(!whiteboardLight)}
              className="p-1.5 rounded bg-zinc-800 border border-zinc-700 text-zinc-300 hover:text-white"
            >
              {whiteboardLight ? (
                <Moon className="w-3.5 h-3.5 text-indigo-400" />
              ) : (
                <Sun className="w-3.5 h-3.5 text-amber-400" />
              )}
            </button>
          </div>
        )}
      </div>

      {/* SUB-MODE A: INTERACTIVE WHITEBOARD CANVAS */}
      {subMode === 'canvas' ? (
        <div
          ref={whiteboardViewportRef}
          onWheel={handleWheelZoom}
          onMouseDown={(e) => {
            // Pan the whiteboard whenever the user clicks on the background (not on a card, relation line, or UI popover)
            if (e.button !== 0 && e.button !== 1) return;
            const targetEl = e.target as Element | null;
            if (targetEl?.closest?.('[data-whiteboard-interactive="true"]')) {
              return;
            }
            e.preventDefault();
            didMoveDuringPanRef.current = false;
            setIsPanningCanvas(true);
            setPanStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
          }}
          onClick={(e) => {
            // Clicking outside on the whiteboard background normalizes all card sizes & collapses expanded view!
            const targetEl = e.target as Element | null;
            if (
              !didMoveDuringPanRef.current &&
              !targetEl?.closest?.('[data-whiteboard-interactive="true"]')
            ) {
              normalizeAllCardsSameSize();
            }
          }}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          className={`relative flex-1 overflow-hidden transition-colors ${
            isPanningCanvas ? 'cursor-grabbing' : 'cursor-grab'
          } ${whiteboardLight ? 'bg-[#efe9dc]' : 'bg-zinc-950'}`}
          style={{
            backgroundImage: whiteboardLight
              ? 'radial-gradient(circle, rgba(24,24,27,0.18) 1.2px, transparent 1.2px)'
              : 'radial-gradient(circle, rgba(161,161,170,0.22) 1.2px, transparent 1.2px)',
            backgroundSize: `${24 * zoom}px ${24 * zoom}px`,
            backgroundPosition: `${pan.x}px ${pan.y}px`,
          }}
        >
          {/* Floating Whiteboard Guide Banner */}
          <div className="absolute top-3 left-3 z-20 bg-zinc-900/95 border border-zinc-800 rounded-md px-3 py-1.5 text-xs text-zinc-300 flex flex-wrap items-center gap-2 pointer-events-none shadow-lg">
            <GitBranch className="w-3.5 h-3.5 text-indigo-400" />
            {connectSourceId ? (
              <span className="text-amber-300 font-semibold">
                Connecting from Card #{connectSourceId} — Click [Link] on any target card to create a [{RELATION_STYLES[defaultRelationType].label}] arrow
              </span>
            ) : expandedNodeId ? (
              <span className="text-emerald-300 font-medium">
                Expanded Card View Active — Click anywhere outside on the whiteboard background to restore all cards to the same uniform size
              </span>
            ) : (
              <span>
                <strong>Drag Background</strong>: Pan Canvas · <strong>Scroll Wheel</strong>: Zoom In/Out · <strong>Double-Click Card</strong>: Expand · <strong>Click Outside</strong>: Same Size All
              </span>
            )}
          </div>

          {/* Floating Bottom-Right On-Canvas Zoom & Pan HUD */}
          <div
            data-whiteboard-interactive="true"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="absolute bottom-4 right-4 z-30 flex items-center gap-1 bg-zinc-900/95 border border-zinc-700/90 rounded-lg px-2 py-1.5 shadow-2xl text-xs text-zinc-200"
          >
            <button
              title="Zoom Out (Scroll Down)"
              onClick={() => zoomAroundViewportCenter(zoom - 0.12)}
              className="p-1 rounded hover:bg-zinc-800 text-zinc-300 hover:text-white transition"
            >
              <ZoomOut className="w-4 h-4" />
            </button>
            <button
              title="Reset Zoom to 100%"
              onClick={() => zoomAroundViewportCenter(1)}
              className="px-2 py-0.5 rounded hover:bg-zinc-800 font-mono text-[11px] text-indigo-300 font-semibold"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              title="Zoom In (Scroll Up)"
              onClick={() => zoomAroundViewportCenter(zoom + 0.12)}
              className="p-1 rounded hover:bg-zinc-800 text-zinc-300 hover:text-white transition"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
            <div className="h-4 w-px bg-zinc-700 mx-0.5" />
            <button
              title="Center & Fit All Cards in Whiteboard"
              onClick={handleFitAllCards}
              className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 flex items-center gap-1 text-[11px]"
            >
              <Maximize2 className="w-3.5 h-3.5 text-indigo-400" />
              Fit All
            </button>
          </div>

          {/* Floating Selected Relationship Inspector Popover */}
          {selectedEdge && (
            <div
              data-whiteboard-interactive="true"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              className="absolute top-14 left-3 z-30 bg-zinc-900 border border-indigo-500/80 rounded-lg shadow-2xl p-3 w-80 space-y-2.5 text-xs"
            >
              <div className="flex items-center justify-between border-b border-zinc-800 pb-1.5">
                <span className="font-mono text-[11px] uppercase text-indigo-300 font-semibold">
                  Edit Relationship Connection
                </span>
                <button
                  onClick={() => setSelectedEdgeId(null)}
                  className="text-zinc-400 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="space-y-1.5">
                <label className="block text-[11px] text-zinc-400">
                  Relationship Label:
                </label>
                <input
                  type="text"
                  value={selectedEdge.label}
                  onChange={(e) =>
                    updateEdge(selectedEdge.id, { label: e.target.value })
                  }
                  className="w-full bg-zinc-950 border border-zinc-700 rounded px-2 py-1 text-zinc-100"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">
                    Relation Type:
                  </label>
                  <select
                    value={selectedEdge.relationType || 'causes'}
                    onChange={(e) => {
                      const rt = e.target.value as CanvasRelationType;
                      updateEdge(selectedEdge.id, {
                        relationType: rt,
                        lineStyle: RELATION_STYLES[rt].defaultDash,
                      });
                    }}
                    className="w-full bg-zinc-950 border border-zinc-700 rounded px-2 py-1 text-zinc-200"
                  >
                    {Object.entries(RELATION_STYLES).map(([id, spec]) => (
                      <option key={id} value={id}>
                        {spec.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] text-zinc-400 mb-1">
                    Line Style:
                  </label>
                  <select
                    value={selectedEdge.lineStyle || 'solid'}
                    onChange={(e) =>
                      updateEdge(selectedEdge.id, {
                        lineStyle: e.target.value as
                          | 'solid'
                          | 'dashed'
                          | 'dotted',
                      })
                    }
                    className="w-full bg-zinc-950 border border-zinc-700 rounded px-2 py-1 text-zinc-200"
                  >
                    <option value="solid">Solid Line</option>
                    <option value="dashed">Dashed Line</option>
                    <option value="dotted">Dotted Line</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-zinc-800">
                <button
                  onClick={() => reverseEdgeDirection(selectedEdge.id)}
                  className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 flex items-center gap-1"
                >
                  <ArrowLeftRight className="w-3 h-3" /> Reverse Arrow
                </button>
                <button
                  onClick={() => deleteEdge(selectedEdge.id)}
                  className="px-2.5 py-1 rounded bg-rose-950/80 hover:bg-rose-900 border border-rose-700 text-rose-200 flex items-center gap-1"
                >
                  <Trash2 className="w-3 h-3" /> Delete Link
                </button>
              </div>
            </div>
          )}

          {/* GPU-Accelerated Whiteboard Transform Layer */}
          <div
            style={{
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
              transformOrigin: '0 0',
              willChange: 'transform',
            }}
            className="absolute inset-0 pointer-events-none"
          >
            {/* SVG Curved Relationship Edges Layer — pointer-events-none on the SVG canvas so background clicks pass through, pointer-events-auto only on lines/labels */}
            <svg className="overflow-visible w-[4000px] h-[3000px] pointer-events-none">
              <defs>
                {Object.entries(RELATION_STYLES).map(([id, spec]) => (
                  <marker
                    key={id}
                    id={`arrow-${id}`}
                    markerWidth="10"
                    markerHeight="8"
                    refX="9"
                    refY="4"
                    orient="auto"
                  >
                    <polygon points="0 0, 10 4, 0 8" fill={spec.color} />
                  </marker>
                ))}
              </defs>

              {canvasEdges.map((edge) => {
                const from = canvasNodes.find((n) => n.id === edge.fromNodeId);
                const to = canvasNodes.find((n) => n.id === edge.toNodeId);
                if (!from || !to) return null;

                const fromDim = getCardDimensions(from);
                const toDim = getCardDimensions(to);

                const x1 = from.x + fromDim.width / 2;
                const y1 = from.y + fromDim.minHeight / 2;
                const x2 = to.x + toDim.width / 2;
                const y2 = to.y + toDim.minHeight / 2;

                const dx = x2 - x1;
                const dy = y2 - y1;
                const cx1 = x1 + dx * 0.35;
                const cy1 = y1 + dy * 0.1;
                const cx2 = x1 + dx * 0.65;
                const cy2 = y2 - dy * 0.1;

                const pathD = `M ${x1} ${y1} C ${cx1} ${cy1}, ${cx2} ${cy2}, ${x2} ${y2}`;
                const midX = (x1 + x2) / 2;
                const midY = (y1 + y2) / 2;

                const relType = edge.relationType || 'causes';
                const relSpec = RELATION_STYLES[relType];
                const dashArray =
                  edge.lineStyle === 'dotted'
                    ? '3,5'
                    : edge.lineStyle === 'dashed'
                    ? '7,5'
                    : undefined;
                const isSelected = selectedEdgeId === edge.id;

                return (
                  <g
                    key={edge.id}
                    data-whiteboard-interactive="true"
                    className="pointer-events-auto"
                  >
                    {/* Wide invisible hit target so thin relation curves are easy to click */}
                    <path
                      d={pathD}
                      fill="none"
                      stroke="transparent"
                      strokeWidth={16}
                      className="cursor-pointer"
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedEdgeId(edge.id);
                      }}
                    />
                    <path
                      d={pathD}
                      fill="none"
                      stroke={relSpec.color}
                      strokeWidth={isSelected ? 3.5 : 2.2}
                      strokeDasharray={dashArray}
                      markerEnd={`url(#arrow-${relType})`}
                      className="cursor-pointer"
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedEdgeId(edge.id);
                      }}
                    />

                    {/* Clickable Relationship Label Pill */}
                    <g
                      transform={`translate(${midX}, ${midY})`}
                      className="cursor-pointer"
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedEdgeId(edge.id);
                      }}
                    >
                      <rect
                        x={-72}
                        y={-12}
                        width={144}
                        height={24}
                        rx={6}
                        fill="#18181b"
                        stroke={isSelected ? '#ffffff' : relSpec.color}
                        strokeWidth={isSelected ? 2 : 1.2}
                      />
                      <text
                        textAnchor="middle"
                        dy={4}
                        fill="#f4f4f5"
                        fontSize={10}
                        fontFamily="monospace"
                      >
                        {edge.label.slice(0, 20)}
                      </text>
                    </g>
                  </g>
                );
              })}
            </svg>

            {/* Whiteboard Cards */}
            {canvasNodes.map((node) => {
              const styleMeta = NODE_CATEGORY_STYLE[node.category];
              const { width, minHeight, isExpanded } = getCardDimensions(node);
              const linkedSceneEntry = allScenes.find(
                (s) => s.scene.id === node.linkedSceneId
              );
              const isConnectSource = connectSourceId === node.id;

              const nodeOutgoing = canvasEdges.filter(
                (e) => e.fromNodeId === node.id
              );
              const nodeIncoming = canvasEdges.filter(
                (e) => e.toNodeId === node.id
              );

              return (
                <div
                  key={node.id}
                  data-whiteboard-interactive="true"
                  onMouseDown={(e) => {
                    // Allow dragging from anywhere on the card frame except interactive inputs/buttons
                    const tag = (e.target as HTMLElement).tagName;
                    if (
                      tag === 'INPUT' ||
                      tag === 'TEXTAREA' ||
                      tag === 'SELECT' ||
                      tag === 'BUTTON' ||
                      (e.target as HTMLElement).closest('button')
                    ) {
                      return;
                    }
                    e.stopPropagation();
                    setDraggingNodeId(node.id);
                    setDragStart({
                      startX: e.clientX,
                      startY: e.clientY,
                      origNodeX: node.x,
                      origNodeY: node.y,
                    });
                  }}
                  onDoubleClick={(e) => {
                    const tag = (e.target as HTMLElement).tagName;
                    if (
                      tag === 'INPUT' ||
                      tag === 'TEXTAREA' ||
                      tag === 'SELECT' ||
                      tag === 'BUTTON'
                    ) {
                      return;
                    }
                    e.stopPropagation();
                    setExpandedNodeId((prev) =>
                      prev === node.id ? null : node.id
                    );
                  }}
                  style={{
                    transform: `translate3d(${node.x}px, ${node.y}px, 0)`,
                    width: `${width}px`,
                    minHeight: `${minHeight}px`,
                    zIndex: isExpanded ? 30 : draggingNodeId === node.id ? 25 : 10,
                  }}
                  className={`absolute top-0 left-0 pointer-events-auto bg-zinc-900/95 border-2 rounded-lg shadow-2xl p-3 flex flex-col justify-between transition-shadow cursor-grab active:cursor-grabbing ${
                    isConnectSource
                      ? 'border-amber-400 ring-4 ring-amber-400/25'
                      : isExpanded
                      ? 'border-indigo-400 ring-4 ring-indigo-500/25'
                      : styleMeta.border
                  }`}
                >
                  <div>
                    {/* Card Drag Handle Header */}
                    <div className="flex items-center justify-between gap-1 pb-2 mb-2 border-b border-zinc-800 cursor-move">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`text-[10px] font-mono uppercase px-1.5 py-0.5 rounded border ${styleMeta.badge}`}
                        >
                          {styleMeta.label}
                        </span>
                        {isExpanded && (
                          <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-indigo-600 text-white">
                            EXPANDED
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        {/* Optional Image Upload Button */}
                        <button
                          title="Insert or Replace Image on Card"
                          onClick={(e) => {
                            e.stopPropagation();
                            triggerImageUploadForNode(node.id);
                          }}
                          className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-indigo-300 border border-zinc-700"
                        >
                          <ImagePlus className="w-3 h-3" />
                        </button>

                        {/* Connect Relationship Button */}
                        <button
                          title="Connect Card with Relationship Arrow"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleNodeConnectClick(node.id);
                          }}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono flex items-center gap-0.5 border ${
                            isConnectSource
                              ? 'bg-amber-500 text-zinc-950 border-amber-400 font-bold'
                              : 'bg-zinc-800 text-zinc-300 border-zinc-700 hover:bg-zinc-700'
                          }`}
                        >
                          <Link2 className="w-3 h-3" />
                          {isConnectSource ? 'From...' : 'Link'}
                        </button>

                        {/* Expand / Collapse Toggle */}
                        <button
                          title="Double-click card or click here to toggle Expanded View"
                          onClick={(e) => {
                            e.stopPropagation();
                            setExpandedNodeId(isExpanded ? null : node.id);
                          }}
                          className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
                        >
                          {isExpanded ? (
                            <Minimize2 className="w-3 h-3 text-indigo-400" />
                          ) : (
                            <Maximize2 className="w-3 h-3" />
                          )}
                        </button>

                        {/* Delete Card */}
                        <button
                          title="Delete Card"
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteNode(node.id);
                          }}
                          className="p-1 rounded bg-zinc-800 hover:bg-rose-950 text-zinc-400 hover:text-rose-400"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    {/* Optional Card Image Display */}
                    {node.imageUrl && (
                      <div className="relative group mb-2 rounded overflow-hidden border border-zinc-800 bg-zinc-950">
                        <img
                          src={node.imageUrl}
                          alt={node.imageCaption || node.title}
                          className={`w-full object-cover ${
                            isExpanded ? 'max-h-52' : 'h-24'
                          }`}
                        />
                        <button
                          title="Remove Image from Card"
                          onClick={(e) => {
                            e.stopPropagation();
                            updateNode(node.id, {
                              imageUrl: undefined,
                              imageCaption: undefined,
                            });
                          }}
                          className="opacity-0 group-hover:opacity-100 transition-opacity absolute top-1.5 right-1.5 p-1 rounded bg-black/75 text-rose-300 hover:text-rose-100"
                        >
                          <X className="w-3 h-3" />
                        </button>
                        {isExpanded && (
                          <input
                            type="text"
                            value={node.imageCaption || ''}
                            onChange={(e) =>
                              updateNode(node.id, {
                                imageCaption: e.target.value,
                              })
                            }
                            placeholder="Image caption..."
                            className="w-full bg-zinc-950/90 px-2 py-1 text-[10px] font-mono text-zinc-400 focus:outline-none"
                          />
                        )}
                      </div>
                    )}

                    {/* Card Title */}
                    <input
                      type="text"
                      value={node.title}
                      onChange={(e) =>
                        updateNode(node.id, { title: e.target.value })
                      }
                      className={`w-full bg-transparent font-semibold text-zinc-100 focus:outline-none border-b border-transparent focus:border-indigo-500 mb-1.5 ${
                        isExpanded ? 'text-sm' : 'text-xs'
                      }`}
                    />

                    {/* Card Summary */}
                    <textarea
                      value={node.summary}
                      rows={isExpanded ? 3 : 2}
                      onChange={(e) =>
                        updateNode(node.id, { summary: e.target.value })
                      }
                      placeholder="Card summary..."
                      className="w-full bg-zinc-950/70 border border-zinc-800 rounded p-1.5 text-[11px] text-zinc-300 focus:outline-none resize-none"
                    />

                    {/* EXPANDED VIEW DETAILS (Shown when expand button clicked or card double-clicked) */}
                    {isExpanded && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="mt-3 pt-3 border-t border-zinc-800 space-y-3 text-xs"
                      >
                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <span className="text-[11px] font-mono uppercase text-indigo-300 font-semibold flex items-center gap-1">
                              <span>Expanded Long Notes &amp; Story Beats:</span>
                            </span>
                            <span className="text-[10px] text-zinc-500">
                              {(node.notes || '').trim().split(/\s+/).filter(Boolean).length} words · Click outside to collapse
                            </span>
                          </div>
                          <textarea
                            value={node.notes || ''}
                            rows={8}
                            onChange={(e) =>
                              updateNode(node.id, { notes: e.target.value })
                            }
                            placeholder="Write comprehensive character arcs, scene beats, worldbuilding notes, or research lore here..."
                            className="w-full bg-zinc-950 border border-zinc-800 focus:border-indigo-500 rounded p-2.5 text-xs text-zinc-100 font-sans leading-relaxed focus:outline-none resize-y min-h-[160px] toolbar-blue-scrollbar"
                          />
                        </div>

                        {/* Image URL Paste Input */}
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={
                              node.imageUrl?.startsWith('data:')
                                ? ''
                                : node.imageUrl || ''
                            }
                            onChange={(e) =>
                              updateNode(node.id, {
                                imageUrl: e.target.value || undefined,
                              })
                            }
                            placeholder="Or paste image URL here..."
                            className="flex-1 bg-zinc-950 border border-zinc-800 rounded px-2 py-1 text-[11px] text-zinc-300"
                          />
                          <button
                            onClick={() => triggerImageUploadForNode(node.id)}
                            className="px-2 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[11px] text-indigo-300 flex items-center gap-1"
                          >
                            <ImagePlus className="w-3 h-3" /> Upload File
                          </button>
                        </div>

                        {/* Relationships List Inside Expanded Card */}
                        <div className="bg-zinc-950 border border-zinc-800 rounded p-2 space-y-1.5">
                          <div className="text-[10px] font-mono uppercase text-zinc-400">
                            Connections ({nodeOutgoing.length + nodeIncoming.length})
                          </div>
                          {nodeOutgoing.map((edge) => {
                            const target = canvasNodes.find(
                              (n) => n.id === edge.toNodeId
                            );
                            return (
                              <div
                                key={edge.id}
                                className="flex items-center justify-between text-[11px] bg-zinc-900 px-2 py-1 rounded"
                              >
                                <span className="truncate">
                                  → <strong>{edge.label}</strong>:{' '}
                                  {target?.title || 'Card'}
                                </span>
                                <button
                                  onClick={() => setSelectedEdgeId(edge.id)}
                                  className="text-[10px] text-indigo-400 hover:underline ml-2"
                                >
                                  Edit
                                </button>
                              </div>
                            );
                          })}
                          {nodeIncoming.map((edge) => {
                            const source = canvasNodes.find(
                              (n) => n.id === edge.fromNodeId
                            );
                            return (
                              <div
                                key={edge.id}
                                className="flex items-center justify-between text-[11px] bg-zinc-900 px-2 py-1 rounded"
                              >
                                <span className="truncate">
                                  ← <strong>{edge.label}</strong> from{' '}
                                  {source?.title || 'Card'}
                                </span>
                                <button
                                  onClick={() => setSelectedEdgeId(edge.id)}
                                  className="text-[10px] text-indigo-400 hover:underline ml-2"
                                >
                                  Edit
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Card Footer: Scene Link Selector & Jump Button */}
                  <div className="mt-2 pt-2 border-t border-zinc-800/80 space-y-1.5 text-[11px]">
                    <select
                      value={node.linkedSceneId || ''}
                      onChange={(e) =>
                        updateNode(node.id, {
                          linkedSceneId: e.target.value || undefined,
                        })
                      }
                      className="w-full bg-zinc-950 border border-zinc-800 rounded px-1.5 py-1 text-zinc-300 text-[11px]"
                    >
                      <option value="">— Link to Manuscript Scene —</option>
                      {allScenes.map(({ chapter, scene }) => (
                        <option key={scene.id} value={scene.id}>
                          {chapter.title.split(':')[0]} · {scene.title}
                        </option>
                      ))}
                    </select>

                    {linkedSceneEntry && (
                      <button
                        onClick={() =>
                          onJumpToScene(
                            linkedSceneEntry.chapter.id,
                            linkedSceneEntry.scene.id
                          )
                        }
                        className="w-full py-1 px-2 rounded bg-indigo-600/30 hover:bg-indigo-600/50 border border-indigo-500/50 text-indigo-200 flex items-center justify-center gap-1 font-medium transition"
                      >
                        <ExternalLink className="w-3 h-3" />
                        Open Scene ({linkedSceneEntry.words}w)
                      </button>
                    )}
                  </div>

                  {/* Bottom-Right Individual Card Resize Handle */}
                  {!isExpanded && (
                    <div
                      title="Drag corner to resize card (Click outside on whiteboard to make all cards same size)"
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        setResizingNodeId(node.id);
                        setResizeStart({
                          startX: e.clientX,
                          startY: e.clientY,
                          origW: width,
                          origH: minHeight,
                        });
                      }}
                      className="cursor-nwse-resize absolute bottom-0.5 right-0.5 w-3.5 h-3.5 flex items-end justify-end p-0.5 text-zinc-500 hover:text-indigo-400"
                    >
                      <svg width="8" height="8" viewBox="0 0 8 8">
                        <path
                          d="M 8 0 L 0 8 M 8 4 L 4 8"
                          stroke="currentColor"
                          strokeWidth="1.5"
                        />
                      </svg>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : subMode === 'directory' ? (
        /* SUB-MODE: CODEX DIRECTORY & LIST VIEW */
        <div className="flex-1 min-h-0 min-w-0 overflow-auto p-6 pb-16 space-y-6 toolbar-blue-scrollbar">
          {/* Filter & Search Bar */}
          <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[240px]">
                <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={directorySearchQuery}
                  onChange={(e) => setDirectorySearchQuery(e.target.value)}
                  placeholder="Search by name, role, notes, summary, tags..."
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-lg pl-9 pr-8 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-indigo-500"
                />
                {directorySearchQuery && (
                  <button
                    onClick={() => setDirectorySearchQuery('')}
                    className="absolute right-2.5 top-2.5 text-zinc-400 hover:text-zinc-200 text-xs"
                  >
                    ×
                  </button>
                )}
              </div>

              {/* Quick Add Buttons */}
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <button
                  onClick={() => addCanvasNode('character')}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-pink-950/90 border border-pink-700 text-pink-200 hover:bg-pink-900 transition"
                >
                  <Plus className="w-3.5 h-3.5" /> Character
                </button>
                <button
                  onClick={() => addCanvasNode('location')}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-emerald-950/90 border border-emerald-700 text-emerald-200 hover:bg-emerald-900 transition"
                >
                  <Plus className="w-3.5 h-3.5" /> Location
                </button>
                <button
                  onClick={() => addCanvasNode('item')}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-rose-950/90 border border-rose-700 text-rose-200 hover:bg-rose-900 transition"
                >
                  <Plus className="w-3.5 h-3.5" /> Item
                </button>
                <button
                  onClick={() => addCanvasNode('lore')}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-purple-950/90 border border-purple-700 text-purple-200 hover:bg-purple-900 transition"
                >
                  <Plus className="w-3.5 h-3.5" /> Lore
                </button>
                <button
                  onClick={() => addCanvasNode('plot')}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-indigo-950/90 border border-indigo-700 text-indigo-200 hover:bg-indigo-900 transition"
                >
                  <Plus className="w-3.5 h-3.5" /> Plot Beat
                </button>
                <button
                  onClick={() => addCanvasNode('clue')}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-yellow-950/90 border border-yellow-700 text-yellow-200 hover:bg-yellow-900 transition"
                >
                  <Plus className="w-3.5 h-3.5" /> Clue
                </button>
              </div>
            </div>

            {/* Category Filter Pills */}
            <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-zinc-800 text-xs">
              <span className="text-zinc-500 text-[11px] font-mono mr-1">Filter:</span>
              {(
                [
                  ['all', 'All Entries', canvasNodes.length],
                  [
                    'character',
                    'Characters',
                    canvasNodes.filter((n) => n.category === 'character').length,
                  ],
                  [
                    'location',
                    'Locations',
                    canvasNodes.filter((n) => n.category === 'location').length,
                  ],
                  [
                    'item',
                    'Items',
                    canvasNodes.filter((n) => n.category === 'item').length,
                  ],
                  [
                    'lore',
                    'Lore',
                    canvasNodes.filter((n) => n.category === 'lore').length,
                  ],
                  [
                    'plot',
                    'Plot Beats',
                    canvasNodes.filter((n) => n.category === 'plot').length,
                  ],
                  [
                    'clue',
                    'Clues',
                    canvasNodes.filter((n) => n.category === 'clue').length,
                  ],
                  [
                    'timeline',
                    'Timelines',
                    canvasNodes.filter((n) => n.category === 'timeline').length,
                  ],
                  [
                    'note',
                    'Notes',
                    canvasNodes.filter((n) => n.category === 'note').length,
                  ],
                ] as const
              ).map(([catKey, label, count]) => (
                <button
                  key={catKey}
                  onClick={() => setDirectoryCategoryFilter(catKey as any)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition ${
                    directoryCategoryFilter === catKey
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'bg-zinc-950 text-zinc-400 hover:text-zinc-200 border border-zinc-800'
                  }`}
                >
                  {label} ({count})
                </button>
              ))}
            </div>
          </div>

          {/* Cards Grid / List */}
          {filteredDirectoryNodes.length === 0 ? (
            <div className="text-center py-16 bg-zinc-900/50 border border-dashed border-zinc-800 rounded-xl space-y-3">
              <BookMarked className="w-10 h-10 mx-auto text-zinc-600" />
              <p className="text-sm font-medium text-zinc-400">
                {directorySearchQuery
                  ? `No story cards match "${directorySearchQuery}"`
                  : 'No story cards in this category yet.'}
              </p>
              <div className="flex items-center justify-center gap-2 text-xs">
                <button
                  onClick={() => addCanvasNode('character')}
                  className="px-3 py-1.5 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white font-medium"
                >
                  + Add Character
                </button>
                <button
                  onClick={() => addCanvasNode('location')}
                  className="px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
                >
                  + Add Location
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredDirectoryNodes.map((node) => {
                const styleMeta = NODE_CATEGORY_STYLE[node.category];
                const sceneMentions = findSceneMentionsForNode(node);
                const nodeOutgoing = canvasEdges.filter(
                  (e) => e.fromNodeId === node.id
                );
                const nodeIncoming = canvasEdges.filter(
                  (e) => e.toNodeId === node.id
                );
                const isNotesOpen = directoryExpandedNotesId === node.id;

                return (
                  <div
                    key={node.id}
                    style={{ borderLeftColor: node.color || styleMeta.accent }}
                    className="bg-zinc-900/90 border border-zinc-800 border-l-4 rounded-xl p-4 flex flex-col justify-between space-y-3.5 shadow-md hover:border-zinc-700/80 transition"
                  >
                    <div className="space-y-3">
                      {/* Top Header: Badge, Color Picker & Delete */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded border font-semibold ${styleMeta.badge}`}
                          >
                            {styleMeta.label}
                          </span>
                          <input
                            type="color"
                            value={node.color || styleMeta.accent}
                            onChange={(e) =>
                              updateNode(node.id, { color: e.target.value })
                            }
                            title="Custom Badge & Mention Color"
                            className="w-4 h-4 bg-transparent border-0 cursor-pointer rounded overflow-hidden"
                          />
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            title="Insert / Change Image"
                            onClick={() => triggerImageUploadForNode(node.id)}
                            className="p-1 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-indigo-300"
                          >
                            <ImagePlus className="w-3.5 h-3.5" />
                          </button>
                          <button
                            title="Delete Card"
                            onClick={() => deleteNode(node.id)}
                            className="p-1 rounded bg-zinc-800 hover:bg-rose-950 text-zinc-400 hover:text-rose-400 transition"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Image Thumbnail if Present */}
                      {node.imageUrl && (
                        <div className="relative group rounded-lg overflow-hidden border border-zinc-800 bg-zinc-950 max-h-36">
                          <img
                            src={node.imageUrl}
                            alt={node.title}
                            className="w-full h-28 object-cover"
                          />
                          <button
                            title="Remove Image"
                            onClick={() =>
                              updateNode(node.id, {
                                imageUrl: undefined,
                                imageCaption: undefined,
                              })
                            }
                            className="opacity-0 group-hover:opacity-100 transition-opacity absolute top-1.5 right-1.5 p-1 rounded bg-black/80 text-rose-300 hover:text-rose-100"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      )}

                      {/* Title & Role/Tag Inputs */}
                      <div className="grid grid-cols-5 gap-2">
                        <input
                          type="text"
                          value={node.title}
                          onChange={(e) =>
                            updateNode(node.id, { title: e.target.value })
                          }
                          placeholder="Entity Title / Name..."
                          className="col-span-3 bg-zinc-950 border border-zinc-800 focus:border-indigo-500 rounded px-2.5 py-1 text-sm font-semibold text-zinc-100 focus:outline-none"
                        />
                        <input
                          type="text"
                          value={node.roleOrTag || ''}
                          onChange={(e) =>
                            updateNode(node.id, { roleOrTag: e.target.value })
                          }
                          placeholder="Role / Tag..."
                          className="col-span-2 bg-zinc-950 border border-zinc-800 focus:border-indigo-500 rounded px-2 py-1 text-xs text-zinc-300 focus:outline-none"
                        />
                      </div>

                      {/* Card Summary */}
                      <div>
                        <label className="block text-[10px] font-mono text-zinc-500 mb-1">
                          SUMMARY / TRAITS:
                        </label>
                        <textarea
                          value={node.summary}
                          rows={2}
                          onChange={(e) =>
                            updateNode(node.id, { summary: e.target.value })
                          }
                          placeholder="Summary or key description..."
                          className="w-full bg-zinc-950 border border-zinc-800 rounded p-2 text-xs text-zinc-300 focus:outline-none focus:border-indigo-500 resize-none leading-relaxed"
                        />
                      </div>

                      {/* Expandable Long Notes / Backstory */}
                      <div className="pt-1">
                        <div className="flex items-center justify-between">
                          <button
                            onClick={() =>
                              setDirectoryExpandedNotesId(
                                isNotesOpen ? null : node.id
                              )
                            }
                            className="text-[11px] font-mono text-indigo-400 hover:underline flex items-center gap-1"
                          >
                            {isNotesOpen
                              ? '▾ Hide Long Notes'
                              : '▸ Expanded Notes & Lore'}
                            {(node.notes || '').trim() && (
                              <span className="text-[10px] text-zinc-500 font-sans">
                                (
                                {
                                  (node.notes || '')
                                    .trim()
                                    .split(/\s+/)
                                    .filter(Boolean).length
                                }
                                w)
                              </span>
                            )}
                          </button>
                        </div>

                        {isNotesOpen && (
                          <div className="mt-2 space-y-1.5">
                            <textarea
                              value={node.notes || ''}
                              rows={5}
                              onChange={(e) =>
                                updateNode(node.id, { notes: e.target.value })
                              }
                              placeholder="Write detailed backstory, character arc, world lore, clues, or motivations..."
                              className="w-full bg-zinc-950 border border-zinc-800 focus:border-indigo-500 rounded p-2 text-xs text-zinc-100 font-sans leading-relaxed focus:outline-none resize-y min-h-[90px] toolbar-blue-scrollbar"
                            />
                          </div>
                        )}
                      </div>

                      {/* Connected Relationship Links */}
                      {(nodeOutgoing.length > 0 || nodeIncoming.length > 0) && (
                        <div className="pt-2 border-t border-zinc-800/80 text-[11px]">
                          <div className="text-[10px] font-mono text-zinc-500 mb-1">
                            CONNECTIONS ON CANVAS:
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {nodeOutgoing.map((edge) => {
                              const target = canvasNodes.find(
                                (n) => n.id === edge.toNodeId
                              );
                              return (
                                <span
                                  key={edge.id}
                                  className="px-1.5 py-0.5 rounded bg-zinc-950 border border-zinc-800 text-[10px] text-zinc-300"
                                >
                                  ➔ <strong>{edge.label}</strong>{' '}
                                  {target?.title || 'Card'}
                                </span>
                              );
                            })}
                            {nodeIncoming.map((edge) => {
                              const source = canvasNodes.find(
                                (n) => n.id === edge.fromNodeId
                              );
                              return (
                                <span
                                  key={edge.id}
                                  className="px-1.5 py-0.5 rounded bg-zinc-950 border border-zinc-800 text-[10px] text-zinc-400"
                                >
                                  ← {source?.title || 'Card'} (
                                  <em>{edge.label}</em>)
                                </span>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Auto-detected scene mentions */}
                      {sceneMentions.length > 0 && (
                        <div className="pt-2 border-t border-zinc-800/80 text-[11px]">
                          <div className="text-[10px] font-mono text-zinc-500 mb-1">
                            DETECTED IN SCENES:
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {sceneMentions.map((sm) => (
                              <button
                                key={sm.sceneId}
                                onClick={() =>
                                  onJumpToScene(sm.chapterId, sm.sceneId)
                                }
                                className="px-2 py-0.5 rounded bg-indigo-950/70 border border-indigo-800 text-indigo-300 hover:bg-indigo-900 text-[10px] font-mono transition"
                              >
                                {sm.sceneTitle} ({sm.count}x)
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Card Action: Locate on Whiteboard */}
                    <div className="pt-2 border-t border-zinc-800/80 flex items-center justify-between text-xs">
                      <button
                        onClick={() => locateCardOnWhiteboard(node)}
                        className="w-full px-3 py-1.5 rounded-md bg-indigo-600/20 hover:bg-indigo-600/40 border border-indigo-500/40 text-indigo-200 flex items-center justify-center gap-1.5 font-medium transition"
                      >
                        <Crosshair className="w-3.5 h-3.5 text-indigo-400" />
                        <span>Locate on Whiteboard Canvas</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : subMode === 'swimlanes' ? (
        <ChronologicalSwimlaneView
          chapters={chapters}
          bible={bible}
          onUpdateChapters={onUpdateChapters}
          onJumpToScene={onJumpToScene}
        />
      ) : subMode === 'dashboard' ? (
        <PovAndPacingBalanceDashboard
          chapters={chapters}
          bible={bible}
          onUpdateChapters={onUpdateChapters}
          onJumpToScene={onJumpToScene}
        />
      ) : (
        /* SUB-MODE B: BOOK CORKBOARD & PACING / TENSION MATRIX */
        <div className="flex-1 min-h-0 min-w-0 overflow-auto p-6 pb-16 space-y-8 toolbar-blue-scrollbar">
          <div className="bg-zinc-900 border border-zinc-800 rounded-lg p-4">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2 text-xs font-mono uppercase text-zinc-300">
                <Activity className="w-4 h-4 text-orange-400" />
                Book-Level Narrative Pacing & Tension Curve (Scene-by-Scene)
              </div>
              <span className="text-[11px] text-zinc-400">
                Click any bar to jump directly to that scene
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {allScenes.map(({ chapter, scene, words, avgTension }) => {
                const pctWords = Math.min(
                  100,
                  Math.round((words / Math.max(1, scene.wordCountGoal)) * 100)
                );
                return (
                  <div
                    key={scene.id}
                    onClick={() => onJumpToScene(chapter.id, scene.id)}
                    className="bg-zinc-950 border border-zinc-800 hover:border-indigo-500/70 rounded p-3 cursor-pointer transition"
                  >
                    <div className="flex items-center justify-between text-[11px] text-zinc-400 font-mono">
                      <span>Act {chapter.act}</span>
                      <span className="text-orange-400">
                        Avg Tension: {avgTension.toFixed(1)} / 5
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-zinc-100 mt-0.5 truncate">
                      {scene.title}
                    </div>

                    <div className="flex items-end gap-1 h-10 mt-3 pt-2 border-b border-zinc-800">
                      {scene.blocks.map((b, idx) => (
                        <div
                          key={b.id}
                          title={`Block #${idx + 1} (${b.type}): Tension ${
                            b.tension
                          }/5`}
                          style={{ height: `${(b.tension / 5) * 100}%` }}
                          className={`flex-1 rounded-t ${
                            b.tension >= 4
                              ? 'bg-rose-500'
                              : b.tension === 3
                              ? 'bg-amber-500'
                              : 'bg-indigo-500'
                          }`}
                        />
                      ))}
                    </div>

                    <div className="flex items-center justify-between text-[10px] font-mono text-zinc-400 mt-2">
                      <span>{scene.blocks.length} DOM blocks</span>
                      <span>
                        {words} / {scene.wordCountGoal}w ({pctWords}%)
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Chapter & Scene Corkboard Index Cards */}
          <div className="space-y-6">
            {chapters.map((chapter) => (
              <div key={chapter.id} className="space-y-3">
                <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono px-2 py-0.5 rounded bg-indigo-950 text-indigo-300 border border-indigo-800">
                      ACT {chapter.act}
                    </span>
                    <h3 className="text-sm font-semibold text-zinc-100">
                      {chapter.title}
                    </h3>
                  </div>
                  <span className="text-xs font-mono text-zinc-500">
                    {chapter.scenes.length} scene(s)
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {chapter.scenes.map((scene) => {
                    const words = scene.blocks.reduce(
                      (acc, b) =>
                        acc +
                        (b.text.trim() ? b.text.trim().split(/\s+/).length : 0),
                      0
                    );
                    const pov = bible.find((b) => b.id === scene.povCharacterId);

                    return (
                      <div
                        key={scene.id}
                        className="bg-zinc-900 border border-zinc-800 rounded-md p-4 flex flex-col justify-between space-y-3"
                      >
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-mono text-zinc-500">
                              {scene.id}
                            </span>
                            <select
                              value={scene.status}
                              onChange={(e) =>
                                updateCorkboardScene(chapter.id, scene.id, {
                                  status: e.target.value as SceneNode['status'],
                                })
                              }
                              className="bg-zinc-950 border border-zinc-700 rounded px-2 py-0.5 text-[11px] text-zinc-200"
                            >
                              <option value="Planned">Planned</option>
                              <option value="Drafted">Drafted</option>
                              <option value="Revised">Revised</option>
                              <option value="Final">Final</option>
                            </select>
                          </div>

                          <input
                            type="text"
                            value={scene.title}
                            onChange={(e) =>
                              updateCorkboardScene(chapter.id, scene.id, {
                                title: e.target.value,
                              })
                            }
                            className="w-full bg-transparent text-sm font-semibold text-zinc-100 focus:outline-none border-b border-transparent focus:border-indigo-500"
                          />

                          <textarea
                            value={scene.synopsis}
                            rows={2}
                            onChange={(e) =>
                              updateCorkboardScene(chapter.id, scene.id, {
                                synopsis: e.target.value,
                              })
                            }
                            className="w-full bg-zinc-950 border border-zinc-800 rounded p-2 text-xs text-zinc-300 focus:outline-none resize-none"
                          />
                        </div>

                        <div className="pt-2 border-t border-zinc-800 flex items-center justify-between text-xs">
                          <div className="flex items-center gap-2">
                            {pov && (
                              <span
                                style={{ borderColor: pov.color, color: pov.color }}
                                className="text-[10px] px-1.5 py-0.5 rounded border bg-zinc-950"
                              >
                                POV: {pov.name}
                              </span>
                            )}
                            <span className="font-mono text-[11px] text-zinc-400">
                              {words}w
                            </span>
                          </div>

                          <button
                            onClick={() => onJumpToScene(chapter.id, scene.id)}
                            className="px-2.5 py-1 rounded bg-indigo-600/20 hover:bg-indigo-600/40 border border-indigo-500/40 text-indigo-200 text-xs flex items-center gap-1"
                          >
                            Edit Scene <ExternalLink className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
