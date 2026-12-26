import React, { useEffect, useRef, useState } from 'react';
import {
  applySmartTypography,
  BibleEntry,
  BookFontFamilyId,
  ChapterNode,
  ImageContourMode,
  ImageWrapMode,
  InlineComment,
  InlineFormatMarker,
  LITERARY_SYMBOLS_CATALOG,
  LiterarySymbolItem,
  normalizeAndCoalesceBlocks,
  PageLayoutConfig,
  PaperThemeId,
  ParagraphBlock,
  ParagraphBlockType,
  polishManuscriptTypography,
  renderSliceDomWithFormatTags,
  SCENE_BREAK_ORNAMENTS,
  SceneBreakOrnamentId,
  SceneAttachment,
  SceneNode,
  toggleInlineFormattingWrapper,
  TrimSizeId,
} from '../types/novel';
import {
  buildContourSvgPolygonPoints,
  buildCssClipPolygon,
  createSampleTransparentCarAttachment,
  DEFAULT_IMAGE_WRAP_PADDING_PX,
  processImageFileToAttachment,
} from '../lib/imageContourEngine';
import {
  BOOK_FONT_STACKS,
  PageBlockSlice,
  paginateBlocksIntoFixedPages,
  TRIM_SPECS,
  VirtualPage,
} from '../lib/bookPaginator';
import {
  AlignCenterVertical,
  ArrowDownToLine,
  ArrowUpToLine,
  Bold,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Columns,
  Eye,
  FileText,
  Flame,
  ImagePlus,
  Italic,
  Layers,
  Maximize2,
  MessageSquare,
  MessageSquarePlus,
  Minimize2,
  Palette,
  Quote,
  Sparkles,
  Strikethrough,
  Tag,
  Trash2,
  Underline,
  User,
} from 'lucide-react';

interface MesoPageWriterProps {
  bookTitle: string;
  authorName: string;
  chapter: ChapterNode;
  scene: SceneNode;
  bible: BibleEntry[];
  config: PageLayoutConfig;
  isZenMode?: boolean;
  onToggleZenMode?: () => void;
  onOpenFileMenu?: (anchorRect?: DOMRect) => void;
  externalFocusBlockId?: string | null;
  onClearExternalFocus?: () => void;
  onUpdateConfig: (next: PageLayoutConfig) => void;
  onUpdateScene: (next: SceneNode, immediateHistory?: boolean) => void;
  onUpdateChapterTitle?: (nextTitle: string) => void;
}

const PAPER_THEMES: Record<
  PaperThemeId,
  {
    label: string;
    sheetClasses: string;
    headerClasses: string;
    titleClasses: string;
    ruleClasses: string;
    isDark: boolean;
  }
> = {
  paper: {
    label: 'Warm Print Paper',
    sheetClasses: 'bg-[#fbf9f3] text-stone-900 border-stone-300',
    headerClasses: 'text-stone-400 border-stone-200',
    titleClasses: 'text-stone-900',
    ruleClasses: 'bg-stone-300',
    isDark: false,
  },
  sepia: {
    label: 'Aged Sepia Parchment',
    sheetClasses: 'bg-[#f3ead6] text-[#2c2013] border-[#d6c49e]',
    headerClasses: 'text-[#846e4b] border-[#dfd0ae]',
    titleClasses: 'text-[#24190e]',
    ruleClasses: 'bg-[#c9b489]',
    isDark: false,
  },
  'e-ink': {
    label: 'Crisp E-Ink Reader',
    sheetClasses: 'bg-[#e8e8e5] text-[#111111] border-zinc-400',
    headerClasses: 'text-zinc-600 border-zinc-300',
    titleClasses: 'text-[#09090b]',
    ruleClasses: 'bg-zinc-400',
    isDark: false,
  },
  dark: {
    label: 'Midnight Slate Dark',
    sheetClasses: 'bg-zinc-900 text-zinc-100 border-zinc-800',
    headerClasses: 'text-zinc-500 border-zinc-800',
    titleClasses: 'text-zinc-100',
    ruleClasses: 'bg-zinc-700',
    isDark: true,
  },
};

function renderTagIcon(type: ParagraphBlockType) {
  switch (type) {
    case 'narration':
      return <FileText className="w-3.5 h-3.5" />;
    case 'dialogue':
      return <MessageSquare className="w-3.5 h-3.5 text-indigo-400" />;
    case 'monologue':
      return <Sparkles className="w-3.5 h-3.5 text-purple-400" />;
    case 'action':
      return <Flame className="w-3.5 h-3.5 text-amber-400" />;
    case 'scene-break':
      return <span className="font-serif font-bold text-xs text-amber-300">⁂</span>;
    case 'epigraph':
      return <Quote className="w-3.5 h-3.5 text-sky-400" />;
    default:
      return <Tag className="w-3.5 h-3.5" />;
  }
}

const TAG_DEFINITIONS: {
  type: ParagraphBlockType;
  label: string;
  shortLabel: string;
  gutterColor: string;
  pillClass: string;
}[] = [
  {
    type: 'narration',
    label: 'Paragraph (Narration)',
    shortLabel: 'Paragraph',
    gutterColor: '#71717a',
    pillClass: 'bg-zinc-800 text-zinc-200 border-zinc-600',
  },
  {
    type: 'dialogue',
    label: 'Dialogue',
    shortLabel: 'Dialogue',
    gutterColor: '#6366f1',
    pillClass: 'bg-indigo-950 text-indigo-200 border-indigo-500',
  },
  {
    type: 'monologue',
    label: 'Internal Monologue',
    shortLabel: 'Monologue',
    gutterColor: '#a855f7',
    pillClass: 'bg-purple-950 text-purple-200 border-purple-500',
  },
  {
    type: 'action',
    label: 'Action / Beat',
    shortLabel: 'Action',
    gutterColor: '#f59e0b',
    pillClass: 'bg-amber-950 text-amber-200 border-amber-500',
  },
  {
    type: 'description',
    label: 'Description',
    shortLabel: 'Description',
    gutterColor: '#10b981',
    pillClass: 'bg-emerald-950 text-emerald-200 border-emerald-500',
  },
  {
    type: 'epigraph',
    label: 'Epigraph',
    shortLabel: 'Epigraph',
    gutterColor: '#06b6d4',
    pillClass: 'bg-cyan-950 text-cyan-200 border-cyan-500',
  },
  {
    type: 'scene-break',
    label: 'Scene Break (***)',
    shortLabel: 'Break ***',
    gutterColor: '#52525b',
    pillClass: 'bg-zinc-900 text-zinc-400 border-zinc-700',
  },
];

interface SelectionSlice {
  blockId: string;
  startOffset: number; // global offset within block.text
  endOffset: number; // global offset within block.text
  selectedText: string;
}

interface FocusRequest {
  blockId: string;
  globalOffset: number; // character offset inside the full block.text
}

function isIgnoredSentinelBr(brNode: Element, root: HTMLElement): boolean {
  if (brNode.tagName !== 'BR') return false;
  if (brNode.parentElement !== root || brNode !== root.lastChild) return false;
  return (
    (!root.textContent && root.childNodes.length === 1) ||
    brNode.previousSibling?.nodeName === 'BR'
  );
}

function serializeRichDomNode(node: Node, root: HTMLElement): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent || '';
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return '';
  const elNode = node as HTMLElement;
  if (
    elNode.getAttribute('data-warp-spacer') === 'true' ||
    elNode.getAttribute('contenteditable') === 'false'
  ) {
    return '';
  }
  if (elNode.tagName === 'BR') {
    return isIgnoredSentinelBr(elNode, root) ? '' : '\n';
  }
  let inner = '';
  for (let i = 0; i < elNode.childNodes.length; i++) {
    inner += serializeRichDomNode(elNode.childNodes[i], root);
  }
  const fmtOpen = elNode.getAttribute('data-fmt-open');
  const fmtClose = elNode.getAttribute('data-fmt-close');
  if (fmtOpen !== null || fmtClose !== null) {
    const o = fmtOpen ?? '';
    const c = fmtClose ?? '';
    if (!inner && o && c) return '';
    return `${o}${inner}${c}`;
  }
  return inner;
}

function serializeRichDomToMarkedText(el: HTMLElement): string {
  let out = '';
  for (let i = 0; i < el.childNodes.length; i++) {
    out += serializeRichDomNode(el.childNodes[i], el);
  }
  return out;
}

function domPointToMarkedOffset(
  root: HTMLElement,
  targetNode: Node,
  targetOffset: number
): number {
  let count = 0;
  let found = false;

  const walk = (node: Node) => {
    if (found) return;
    if (node.nodeType === Node.TEXT_NODE) {
      const textLen = node.textContent?.length || 0;
      if (node === targetNode) {
        count += Math.min(targetOffset, textLen);
        found = true;
        return;
      }
      count += textLen;
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const elNode = node as HTMLElement;
    if (
      elNode.getAttribute('data-warp-spacer') === 'true' ||
      elNode.getAttribute('contenteditable') === 'false'
    ) {
      return;
    }
    if (elNode.tagName === 'BR') {
      if (!isIgnoredSentinelBr(elNode, root)) {
        count += 1;
      }
      return;
    }

    const fmtOpen = elNode.getAttribute('data-fmt-open');
    const fmtClose = elNode.getAttribute('data-fmt-close');
    const isFmtSpan = fmtOpen !== null || fmtClose !== null;
    const openLen = fmtOpen ? fmtOpen.length : 0;
    const closeLen = fmtClose ? fmtClose.length : 0;

    if (isFmtSpan) {
      // Skip empty paired span markers matching serializeRichDomNode
      if (!elNode.textContent && openLen > 0 && closeLen > 0) {
        if (node === targetNode) {
          found = true;
        }
        return;
      }
      count += openLen;
    }

    for (let i = 0; i < elNode.childNodes.length; i++) {
      if (node === targetNode && i === targetOffset) {
        found = true;
        return;
      }
      walk(elNode.childNodes[i]);
      if (found) return;
    }

    if (node === targetNode && targetOffset >= elNode.childNodes.length) {
      found = true;
      return;
    }

    if (isFmtSpan) {
      count += closeLen;
    }
  };

  walk(root);
  return count;
}

function getSelectionOffsetsInElement(el: HTMLElement): {
  start: number;
  end: number;
  selectedText: string;
} | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!el.contains(range.commonAncestorContainer)) return null;

  const rawStart = domPointToMarkedOffset(
    el,
    range.startContainer,
    range.startOffset
  );
  const rawEnd = range.collapsed
    ? rawStart
    : domPointToMarkedOffset(el, range.endContainer, range.endOffset);
  const start = Math.min(rawStart, rawEnd);
  const end = Math.max(rawStart, rawEnd);
  const selectedText = range.toString();

  return { start, end, selectedText };
}

function setCaretOffsetInElement(el: HTMLElement, targetOffset: number) {
  el.focus();
  const sel = window.getSelection();
  if (!sel) return;

  const range = document.createRange();
  let charIndex = 0;
  let found = false;

  const traverse = (node: Node) => {
    if (found) return;
    if (node.nodeType === Node.TEXT_NODE) {
      const nextCharIndex = charIndex + (node.textContent?.length || 0);
      if (targetOffset <= nextCharIndex) {
        const localOffset = Math.max(0, targetOffset - charIndex);
        range.setStart(node, localOffset);
        range.collapse(true);
        found = true;
        return;
      }
      charIndex = nextCharIndex;
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const elNode = node as HTMLElement;
    if (
      elNode.getAttribute('data-warp-spacer') === 'true' ||
      elNode.getAttribute('contenteditable') === 'false'
    ) {
      return;
    }
    if (elNode.tagName === 'BR') {
      if (isIgnoredSentinelBr(elNode, el)) return;
      if (targetOffset <= charIndex) {
        range.setStartBefore(elNode);
        range.collapse(true);
        found = true;
        return;
      }
      charIndex += 1;
      if (targetOffset === charIndex && !elNode.nextSibling) {
        range.setStartAfter(elNode);
        range.collapse(true);
        found = true;
        return;
      }
      return;
    }

    const fmtOpen = elNode.getAttribute('data-fmt-open');
    const fmtClose = elNode.getAttribute('data-fmt-close');
    const isFmtSpan = fmtOpen !== null || fmtClose !== null;
    const openLen = fmtOpen ? fmtOpen.length : 0;
    const closeLen = fmtClose ? fmtClose.length : 0;

    if (isFmtSpan) {
      if (!elNode.textContent && openLen > 0 && closeLen > 0) return;
      charIndex += openLen;
    }

    for (let i = 0; i < elNode.childNodes.length; i++) {
      traverse(elNode.childNodes[i]);
      if (found) return;
    }

    if (isFmtSpan) {
      charIndex += closeLen;
    }
  };

  traverse(el);

  if (!found) {
    range.selectNodeContents(el);
    range.collapse(false);
  }

  sel.removeAllRanges();
  sel.addRange(range);
}

interface EditableSliceViewProps {
  slice: PageBlockSlice;
  isFirstNarrativeOnPageOne: boolean;
  isFocused: boolean;
  isDimmed: boolean;
  paperDark: boolean;
  config: PageLayoutConfig;
  gutterMode: 'tag' | 'pov' | 'tension' | 'none';
  povChar?: BibleEntry;
  registerSliceRef: (sliceKey: string, el: HTMLDivElement | null) => void;
  onFocusSlice: (blockId: string) => void;
  onSelectionChange: (sel: SelectionSlice | null) => void;
  onSliceTextChange: (slice: PageBlockSlice, newSliceText: string, localCaret: number) => void;
  onEnterSplit: (blockId: string, globalStart: number, globalEnd: number) => void;
  onBackspaceAtStart: (slice: PageBlockSlice) => void;
  onDeleteAtEnd: (slice: PageBlockSlice) => void;
  onArrowNavigate: (slice: PageBlockSlice, direction: 'up' | 'down') => void;
  onInlineFormat: (
    slice: PageBlockSlice,
    marker: InlineFormatMarker
  ) => void;
  onToggleResolveComment: (blockId: string, commentId: string) => void;
  onDeleteComment: (blockId: string, commentId: string) => void;
  onContextMenuSlice: (
    e: React.MouseEvent<HTMLDivElement>,
    slice: PageBlockSlice,
    el: HTMLDivElement | null
  ) => void;
}

const EditableSliceView: React.FC<EditableSliceViewProps> = ({
  slice,
  isFirstNarrativeOnPageOne,
  isFocused,
  isDimmed,
  paperDark,
  config,
  gutterMode,
  povChar,
  registerSliceRef,
  onFocusSlice,
  onSelectionChange,
  onSliceTextChange,
  onEnterSplit,
  onBackspaceAtStart,
  onDeleteAtEnd,
  onArrowNavigate,
  onInlineFormat,
  onToggleResolveComment,
  onDeleteComment,
  onContextMenuSlice,
}) => {
  const localRef = useRef<HTMLDivElement | null>(null);
  const { block } = slice;

  // Only indent the FIRST slice of a paragraph block (not continuation slices across page breaks!)
  const shouldIndent =
    slice.isStartOfBlock &&
    config.firstLineIndent &&
    !isFirstNarrativeOnPageOne &&
    block.type !== 'epigraph' &&
    block.type !== 'scene-break';

  const hasContourWarp = Boolean(
    slice.warpedLines &&
      slice.warpedLines.some((l) => l.gapPx > 0 || l.isBlockedLine)
  );

  const warpSignature = hasContourWarp
    ? slice
        .warpedLines!.map(
          (l) =>
            `${l.start}-${l.end}:${l.leftWidthPx}:${l.gapPx}:${l.rightWidthPx}:${l.isBlockedLine ? 1 : 0}`
        )
        .join('|')
    : '';

  const lineHeightPx =
    Math.round((config.fontSizePx || 16) * (config.lineHeight || 1.72) * 10) /
    10;

  useEffect(() => {
    const el = localRef.current;
    if (!el) return;

    if (!hasContourWarp || !slice.warpedLines) {
      const targetHtml = renderSliceDomWithFormatTags(slice.sliceText);
      const targetFmtCount = (targetHtml.match(/data-fmt-open=/g) || []).length;
      const domFmtCount = el.querySelectorAll('[data-fmt-open]').length;
      const domMarked = serializeRichDomToMarkedText(el);

      if (
        el.querySelector('[data-warp-row]') ||
        domMarked !== slice.sliceText ||
        domFmtCount !== targetFmtCount
      ) {
        const isActiveFocused =
          document.activeElement === el || el.contains(document.activeElement);
        const savedCaret = isActiveFocused
          ? getSelectionOffsetsInElement(el)?.start ?? null
          : null;
        el.innerHTML = targetHtml;
        if (isActiveFocused && savedCaret !== null) {
          setCaretOffsetInElement(el, savedCaret);
        }
      }
      return;
    }

    // Preserve active caret offset if user is currently typing inside this warped slice
    const isActiveFocused =
      document.activeElement === el || el.contains(document.activeElement);
    const savedCaret = isActiveFocused
      ? getSelectionOffsetsInElement(el)?.start ?? null
      : null;

    el.innerHTML = '';
    let segCursor = 0;
    slice.warpedLines.forEach((seg, lineIdx) => {
      const row = document.createElement('span');
      row.setAttribute('data-warp-row', 'true');
      row.style.display = 'flex';
      row.style.width = '100%';
      row.style.minHeight = `${lineHeightPx}px`;
      row.style.lineHeight = `${lineHeightPx}px`;
      row.style.alignItems = 'baseline';
      row.style.whiteSpace = 'pre';

      const renderWarpedSegment = (targetSpan: HTMLSpanElement, text: string) => {
        if (slice.sliceText.startsWith(text, segCursor)) {
          targetSpan.innerHTML = renderSliceDomWithFormatTags(
            text,
            slice.sliceText,
            segCursor,
            segCursor + text.length
          );
          segCursor += text.length;
        } else {
          targetSpan.innerHTML = renderSliceDomWithFormatTags(text);
        }
      };

      if (seg.isBlockedLine) {
        const blockedSpacer = document.createElement('span');
        blockedSpacer.setAttribute('contenteditable', 'false');
        blockedSpacer.setAttribute('data-warp-spacer', 'true');
        blockedSpacer.style.display = 'inline-block';
        blockedSpacer.style.width = '100%';
        blockedSpacer.style.height = `${lineHeightPx}px`;
        blockedSpacer.style.userSelect = 'none';
        blockedSpacer.style.pointerEvents = 'none';
        row.appendChild(blockedSpacer);
      } else if (seg.gapPx === 0) {
        const fullSpan = document.createElement('span');
        fullSpan.style.display = 'inline-block';
        fullSpan.style.width = '100%';
        fullSpan.style.overflow = 'hidden';
        if (shouldIndent && lineIdx === 0) {
          fullSpan.style.paddingLeft = '24px';
        }
        renderWarpedSegment(fullSpan, seg.leftText);
        row.appendChild(fullSpan);
      } else {
        // Line splits around image contour or straight box!
        if (seg.leftWidthPx > 0) {
          const leftSpan = document.createElement('span');
          leftSpan.style.display = 'inline-block';
          leftSpan.style.width = `${seg.leftWidthPx}px`;
          leftSpan.style.flexShrink = '0';
          leftSpan.style.overflow = 'hidden';
          if (shouldIndent && lineIdx === 0) {
            leftSpan.style.paddingLeft = '20px';
          }
          renderWarpedSegment(leftSpan, seg.leftText);
          row.appendChild(leftSpan);
        }

        const gapSpacer = document.createElement('span');
        gapSpacer.setAttribute('contenteditable', 'false');
        gapSpacer.setAttribute('data-warp-spacer', 'true');
        gapSpacer.style.display = 'inline-block';
        gapSpacer.style.width = `${seg.gapPx}px`;
        gapSpacer.style.height = '1px';
        gapSpacer.style.flexShrink = '0';
        gapSpacer.style.userSelect = 'none';
        gapSpacer.style.pointerEvents = 'none';
        row.appendChild(gapSpacer);

        if (seg.rightWidthPx > 0) {
          const rightSpan = document.createElement('span');
          rightSpan.style.display = 'inline-block';
          rightSpan.style.width = `${seg.rightWidthPx}px`;
          rightSpan.style.flexShrink = '0';
          rightSpan.style.overflow = 'hidden';
          renderWarpedSegment(rightSpan, seg.rightText);
          row.appendChild(rightSpan);
        }
      }

      el.appendChild(row);
    });

    if (isActiveFocused && savedCaret !== null) {
      setCaretOffsetInElement(el, savedCaret);
    }
  }, [
    slice.sliceText,
    slice.sliceKey,
    slice.block.text,
    slice.isEndOfBlock,
    hasContourWarp,
    warpSignature,
    lineHeightPx,
    shouldIndent,
  ]);

  const handleCheckSelection = () => {
    const el = localRef.current;
    if (!el) return;
    const offsets = getSelectionOffsetsInElement(el);
    if (offsets && offsets.end > offsets.start && offsets.selectedText.trim().length > 0) {
      onSelectionChange({
        blockId: block.id,
        startOffset: slice.startChar + offsets.start,
        endOffset: slice.startChar + offsets.end,
        selectedText: offsets.selectedText,
      });
    } else {
      onSelectionChange(null);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    // Allow global Ctrl+Z / Ctrl+Y undo/redo handler to handle undo/redo
    if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'z' || e.key.toLowerCase() === 'y')) {
      return;
    }

    // Inline Rich-Text Span Formatting Shortcuts: Ctrl+B, Ctrl+I, Ctrl+U, Ctrl+Shift+X, Ctrl+Shift+O
    if (e.ctrlKey || e.metaKey) {
      const k = e.key.toLowerCase();
      if (k === 'b' && !e.shiftKey) {
        e.preventDefault();
        onInlineFormat(slice, '**');
        return;
      }
      if (k === 'i' && !e.shiftKey) {
        e.preventDefault();
        onInlineFormat(slice, '*');
        return;
      }
      if (k === 'u' && !e.shiftKey) {
        e.preventDefault();
        onInlineFormat(slice, '__');
        return;
      }
      if (k === 'x' && e.shiftKey) {
        e.preventDefault();
        onInlineFormat(slice, '~~');
        return;
      }
      if (k === 'o' && e.shiftKey) {
        e.preventDefault();
        onInlineFormat(slice, '^^');
        return;
      }
    }

    const el = localRef.current;
    if (!el) return;
    const rawCurrentText = serializeRichDomToMarkedText(el);

    // Direct Literary Punctuation Shortcuts: Alt+- (Em-Dash —), Alt+Shift+- (En-Dash –), Alt+. (Ellipsis …)
    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      if (e.key === '-' || e.key === '_' || e.key === '.') {
        e.preventDefault();
        const glyph = e.key === '.' ? '…' : e.shiftKey || e.key === '_' ? '–' : '—';
        const offsets = getSelectionOffsetsInElement(el) || {
          start: rawCurrentText.length,
          end: rawCurrentText.length,
          selectedText: '',
        };
        const nextSliceText =
          rawCurrentText.slice(0, offsets.start) +
          glyph +
          rawCurrentText.slice(offsets.end);
        onSliceTextChange(slice, nextSliceText, offsets.start + glyph.length);
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const offsets = getSelectionOffsetsInElement(el) || {
        start: rawCurrentText.length,
        end: rawCurrentText.length,
        selectedText: '',
      };
      onEnterSplit(
        block.id,
        slice.startChar + offsets.start,
        slice.startChar + offsets.end
      );
      return;
    }

    if (e.key === 'Backspace') {
      const offsets = getSelectionOffsetsInElement(el);
      if (offsets && offsets.start === 0 && offsets.end === 0) {
        e.preventDefault();
        onBackspaceAtStart(slice);
        return;
      }
    }

    if (e.key === 'Delete') {
      const offsets = getSelectionOffsetsInElement(el);
      const len = rawCurrentText.length;
      if (offsets && offsets.start === len && offsets.end === len) {
        e.preventDefault();
        onDeleteAtEnd(slice);
        return;
      }
    }

    if (e.key === 'ArrowUp') {
      const offsets = getSelectionOffsetsInElement(el);
      if (offsets && offsets.start === 0 && offsets.end === 0) {
        e.preventDefault();
        onArrowNavigate(slice, 'up');
        return;
      }
    }

    if (e.key === 'ArrowDown') {
      const offsets = getSelectionOffsetsInElement(el);
      const len = rawCurrentText.length;
      if (offsets && offsets.start >= len && offsets.end >= len) {
        e.preventDefault();
        onArrowNavigate(slice, 'down');
        return;
      }
    }
  };

  const tagMeta =
    TAG_DEFINITIONS.find((t) => t.type === block.type) || TAG_DEFINITIONS[0];

  let gutterBarColor = 'transparent';
  if (gutterMode === 'tag') {
    gutterBarColor = block.type === 'narration' ? 'transparent' : tagMeta.gutterColor;
  } else if (gutterMode === 'pov') {
    gutterBarColor = povChar?.color || 'transparent';
  } else if (gutterMode === 'tension') {
    const tColors: Record<number, string> = {
      1: '#38bdf8',
      2: '#34d399',
      3: '#facc15',
      4: '#fb923c',
      5: '#f43f5e',
    };
    gutterBarColor = tColors[block.tension] || '#71717a';
  }

  const getTypographyClasses = () => {
    if (block.type === 'epigraph') {
      return `italic text-center px-6 my-2 py-1 border-y ${
        paperDark
          ? 'border-cyan-800/40 text-cyan-200/90 bg-cyan-950/15'
          : 'border-stone-300 text-stone-700 bg-stone-200/40'
      }`;
    }
    if (block.type === 'scene-break') {
      return `text-center tracking-[0.45em] font-mono my-3 py-1 ${
        paperDark ? 'text-zinc-400' : 'text-stone-500'
      }`;
    }
    if (block.type === 'monologue') {
      return `italic ${paperDark ? 'text-purple-200' : 'text-purple-950'}`;
    }
    if (block.type === 'dialogue') {
      return paperDark ? 'text-indigo-100' : 'text-stone-900';
    }
    if (block.type === 'action') {
      return paperDark ? 'text-amber-100' : 'text-stone-900';
    }
    if (block.type === 'description') {
      return paperDark ? 'text-emerald-100' : 'text-stone-800';
    }
    return paperDark ? 'text-zinc-100' : 'text-stone-900';
  };

  const showDropCap =
    !hasContourWarp &&
    slice.isStartOfBlock &&
    config.dropCapFirstParagraph &&
    isFirstNarrativeOnPageOne &&
    block.type !== 'epigraph' &&
    block.type !== 'scene-break' &&
    slice.sliceText.length > 0;

  return (
    <div
      className={`group relative transition-all ${
        isDimmed ? 'opacity-25' : 'opacity-100'
      }`}
    >
      {/* Left Gutter Bar */}
      {gutterMode !== 'none' && (
        <div
          style={{ backgroundColor: gutterBarColor }}
          className="absolute -left-3.5 top-0.5 bottom-0.5 w-1 rounded-full transition-colors"
        />
      )}

      {/* Editable Slice Content (Wraps unbroken long strings & flows across pages!) */}
      <div
        ref={(el) => {
          localRef.current = el;
          registerSliceRef(slice.sliceKey, el);
        }}
        contentEditable
        suppressContentEditableWarning
        spellCheck={config.spellcheckEnabled !== false}
        onFocus={() => onFocusSlice(block.id)}
        onMouseUp={handleCheckSelection}
        onKeyUp={handleCheckSelection}
        onKeyDown={handleKeyDown}
        onContextMenu={(e) => onContextMenuSlice(e, slice, localRef.current)}
        onInput={(e) => {
          const newSliceText = serializeRichDomToMarkedText(e.currentTarget);
          const offsets = getSelectionOffsetsInElement(e.currentTarget);
          const localCaret = offsets ? offsets.start : newSliceText.length;
          onSliceTextChange(slice, newSliceText, localCaret);
        }}
        style={{
          fontFamily:
            (BOOK_FONT_STACKS[config.fontFamily] || BOOK_FONT_STACKS.serif)
              .cssStack,
          fontSize: `${config.fontSizePx}px`,
          lineHeight: config.lineHeight || 1.72,
          overflowWrap: 'anywhere',
          wordBreak: 'break-word',
        }}
        className={`w-full outline-none whitespace-pre-wrap break-words py-0.5 transition-colors ${getTypographyClasses()} ${
          shouldIndent && !hasContourWarp ? 'indent-7' : ''
        } ${
          showDropCap
            ? 'first-letter:float-left first-letter:text-4xl first-letter:font-bold first-letter:pr-2 first-letter:leading-none'
            : ''
        } ${
          config.showBlockDomBorders
            ? 'border border-dashed border-indigo-500/40 rounded px-2 my-0.5'
            : ''
        } ${
          isFocused
            ? paperDark
              ? 'bg-indigo-500/[0.06] rounded-sm'
              : 'bg-amber-500/[0.08] rounded-sm'
            : ''
        }`}
      />

      {/* Optional inline margin note on final slice of block */}
      {slice.isEndOfBlock && block.note && (
        <div
          contentEditable={false}
          className="select-none mt-0.5 text-[11px] font-sans italic text-amber-500/90 flex items-center gap-1"
        >
          <MessageSquare className="w-3 h-3 shrink-0" />
          <span>{block.note}</span>
        </div>
      )}

      {/* Phrase-Anchored Inline Revision Comments on final slice of block */}
      {slice.isEndOfBlock &&
        block.inlineComments &&
        block.inlineComments.length > 0 && (
          <div
            contentEditable={false}
            className="select-none mt-1 space-y-1 font-sans"
          >
            {block.inlineComments.map((cmt) => (
              <div
                key={cmt.id}
                className={`px-2.5 py-1 rounded border text-[11px] flex items-center justify-between gap-2 ${
                  cmt.resolved
                    ? 'bg-emerald-950/20 border-emerald-700/40 text-emerald-500/70 line-through'
                    : paperDark
                    ? 'bg-amber-950/40 border-amber-600/50 text-amber-200'
                    : 'bg-amber-100/90 border-amber-400 text-amber-950'
                }`}
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <MessageSquare className="w-3 h-3 text-amber-500 shrink-0" />
                  <span className="font-mono text-[10px] opacity-80 truncate max-w-[140px]">
                    &ldquo;{cmt.quotedText}&rdquo;:
                  </span>
                  <span className="font-medium truncate">{cmt.note}</span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    title={
                      cmt.resolved ? 'Reopen Revision Note' : 'Mark Resolved'
                    }
                    onClick={() => onToggleResolveComment(block.id, cmt.id)}
                    className="p-0.5 rounded hover:bg-black/20 text-emerald-500"
                  >
                    <Check className="w-3 h-3" />
                  </button>
                  <button
                    title="Delete Revision Note"
                    onClick={() => onDeleteComment(block.id, cmt.id)}
                    className="p-0.5 rounded hover:bg-black/20 text-rose-400"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
    </div>
  );
};

export const MesoPageWriter: React.FC<MesoPageWriterProps> = ({
  bookTitle,
  authorName,
  chapter,
  scene,
  bible,
  config,
  isZenMode = false,
  onToggleZenMode,
  onOpenFileMenu,
  externalFocusBlockId,
  onClearExternalFocus,
  onUpdateConfig,
  onUpdateScene,
  onUpdateChapterTitle,
}) => {
  const [layoutMode, setLayoutMode] = useState<'page-stack' | 'spread' | 'continuous'>(
    config.spreadView ? 'spread' : 'page-stack'
  );
  const [gutterMode, setGutterMode] = useState<'tag' | 'pov' | 'tension' | 'none'>('tag');
  const [filterTag, setFilterTag] = useState<ParagraphBlockType | 'all'>('all');
  const [filterPov, setFilterPov] = useState<string>('all');
  const [autoDetectDialogue, setAutoDetectDialogue] = useState<boolean>(true);

  const paperThemeId: PaperThemeId = config.paperTheme || 'paper';
  const themeSpec = PAPER_THEMES[paperThemeId] || PAPER_THEMES.paper;
  const paperDark = themeSpec.isDark;
  const typewriterScrolling = Boolean(config.typewriterScrolling);
  const focusSpotlight = Boolean(config.focusSpotlight);
  const smartTypographyEnabled = config.smartTypography !== false;
  const spellcheckEnabled = config.spellcheckEnabled !== false;
  const activeLineHeight = config.lineHeight || 1.72;
  const [manualActivePage, setManualActivePage] = useState<number | null>(null);

  const [focusedBlockId, setFocusedBlockId] = useState<string>(
    scene.blocks[0]?.id || ''
  );
  const [activeSelection, setActiveSelection] = useState<SelectionSlice | null>(
    null
  );
  const [pendingFocus, setPendingFocus] = useState<FocusRequest | null>(null);
  const [showRevisionNoteInput, setShowRevisionNoteInput] =
    useState<boolean>(false);
  const [revisionNoteDraft, setRevisionNoteDraft] = useState<string>('');
  const [showSymbolPalette, setShowSymbolPalette] = useState<boolean>(false);
  const [polishSuccessNotice, setPolishSuccessNotice] = useState<string | null>(
    null
  );
  const [activeRibbonTab, setActiveRibbonTab] = useState<
    'home' | 'insert' | 'layout' | 'review' | 'picture'
  >('home');
  const [isRibbonCollapsed, setIsRibbonCollapsed] = useState<boolean>(false);
  const symbolButtonRef = useRef<HTMLButtonElement | null>(null);
  const [symbolPopoverCoords, setSymbolPopoverCoords] = useState<{
    top: number;
    left: number;
  }>({ top: 84, left: 200 });
  const [showFontSizeMenu, setShowFontSizeMenu] = useState<boolean>(false);
  const [fontSizeDraft, setFontSizeDraft] = useState<string>(
    String(config.fontSizePx || 16)
  );
  const [fontSizePopoverCoords, setFontSizePopoverCoords] = useState<{
    top: number;
    left: number;
  }>({ top: 108, left: 420 });
  const [pageZoom, setPageZoom] = useState<number>(1);
  const [showZoomMenu, setShowZoomMenu] = useState<boolean>(false);
  const [zoomPopoverCoords, setZoomPopoverCoords] = useState<{
    top: number;
    left: number;
  }>({ top: 76, left: 600 });
  const pageScrollRef = useRef<HTMLDivElement | null>(null);
  const activeOrnamentId: SceneBreakOrnamentId =
    config.sceneBreakOrnament || 'stars';
  const activeOrnamentGlyph =
    (SCENE_BREAK_ORNAMENTS[activeOrnamentId] || SCENE_BREAK_ORNAMENTS.stars)
      .glyph;

  // Page Image Attachments & Contour Text-Warp State
  const sceneAttachments: SceneAttachment[] = scene.attachments || [];
  const [selectedAttachmentId, setSelectedAttachmentId] = useState<
    string | null
  >(null);
  const selectedAttachment =
    sceneAttachments.find((a) => a.id === selectedAttachmentId) || null;
  const attachmentFileInputRef = useRef<HTMLInputElement | null>(null);
  const [copiedAttachment, setCopiedAttachment] =
    useState<SceneAttachment | null>(null);

  // Floating Right-Click Context Mini-Toolbox for Text (selected/hovered word) & Images
  const [contextToolbox, setContextToolbox] = useState<
    | {
        kind: 'text';
        x: number;
        y: number;
        slice: PageBlockSlice;
        label: string;
        fromSelection: boolean;
      }
    | {
        kind: 'image';
        x: number;
        y: number;
        attachmentId: string;
      }
    | null
  >(null);

  useEffect(() => {
    if (!contextToolbox) return;
    const onPointerDown = (ev: MouseEvent) => {
      // Only dismiss on left-click outside the toolbox so right-click native menu stays paired cleanly
      if (
        ev.button === 0 &&
        !(ev.target as HTMLElement)?.closest('[data-context-toolbox="true"]')
      ) {
        setContextToolbox(null);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setContextToolbox(null);
      }
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [contextToolbox]);

  useEffect(() => {
    if (
      contextToolbox?.kind === 'text' &&
      contextToolbox.fromSelection &&
      !activeSelection
    ) {
      setContextToolbox(null);
    }
  }, [activeSelection, contextToolbox]);

  useEffect(() => {
    if (contextToolbox?.kind === 'image' && !selectedAttachmentId) {
      setContextToolbox(null);
    }
  }, [selectedAttachmentId, contextToolbox]);

  const computeSymbolPopoverCoords = (btnEl?: HTMLElement | null) => {
    const el = btnEl || symbolButtonRef.current;
    const rect = el?.getBoundingClientRect();
    const panelW = Math.min(384, Math.max(280, window.innerWidth - 32));
    const panelH = Math.min(480, Math.max(260, window.innerHeight - 80));
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let left = vw / 2 - panelW / 2;
    let top = 70;

    if (rect) {
      if (rect.left + panelW < vw - 24) {
        left = rect.left;
      } else {
        left = rect.right - panelW;
      }
      top = rect.bottom + 6;
    }

    const clampedLeft = Math.max(16, Math.min(vw - panelW - 16, left));
    const clampedTop = Math.max(48, Math.min(vh - panelH - 16, top));
    return { top: clampedTop, left: clampedLeft };
  };

  const openOrToggleSymbolPalette = (btnEl?: HTMLElement | null) => {
    setShowSymbolPalette((prev) => {
      const next = !prev;
      if (next) {
        setSymbolPopoverCoords(computeSymbolPopoverCoords(btnEl));
      }
      return next;
    });
  };

  useEffect(() => {
    if (!showSymbolPalette) return;
    const handleResize = () => {
      setSymbolPopoverCoords(computeSymbolPopoverCoords());
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [showSymbolPalette]);

  useEffect(() => {
    if (selectedAttachmentId) {
      setActiveRibbonTab('picture');
      setIsRibbonCollapsed(false);
    } else {
      setActiveRibbonTab((prev) => (prev === 'picture' ? 'home' : prev));
    }
  }, [selectedAttachmentId]);
  const [draggingAttachment, setDraggingAttachment] = useState<{
    id: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const [resizingAttachment, setResizingAttachment] = useState<{
    id: string;
    startX: number;
    startY: number;
    origW: number;
    origH: number;
    aspectRatio: number;
  } | null>(null);

  // @Character / #Location Inline Mention Autocomplete State
  const [mentionQuery, setMentionQuery] = useState<{
    blockId: string;
    triggerChar: '@' | '#';
    query: string;
    tokenStartGlobal: number;
    tokenEndGlobal: number;
  } | null>(null);
  const [inspectedBibleEntry, setInspectedBibleEntry] =
    useState<BibleEntry | null>(null);

  const sliceRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const registerSliceRef = (sliceKey: string, el: HTMLDivElement | null) => {
    if (el) {
      sliceRefs.current[sliceKey] = el;
    } else {
      delete sliceRefs.current[sliceKey];
    }
  };

  const characters = bible.filter((b) => b.category === 'Character');
  const focusedBlock =
    scene.blocks.find((b) => b.id === focusedBlockId) || scene.blocks[0];

  // Compute pages & slices with dynamic fontSize and lineHeight scaling so fixed pages never elongate
  const trimSpec = TRIM_SPECS[config.trimSize];
  const fontScale = 16 / Math.max(12, Math.min(24, config.fontSizePx || 16));
  const lineSpacingScale = 1.72 / Math.max(1.3, Math.min(2.2, activeLineHeight));
  const scaledMaxLinesPerPage = Math.max(
    8,
    Math.floor(trimSpec.maxLinesPerPage * fontScale * lineSpacingScale)
  );
  const scaledCharsPerLine = Math.max(
    28,
    Math.floor(trimSpec.charsPerLine * fontScale)
  );

  const pageOuterWidthPx =
    layoutMode === 'continuous' ? 740 : trimSpec.widthPx;
  // Unified 120px horizontal padding across 1-page and 2-page spread so text and images match export 1:1
  const pageHorizontalPadPx = 120;
  const pageContentWidthPx = Math.max(
    240,
    pageOuterWidthPx - pageHorizontalPadPx
  );
  const activeLineHeightPx =
    Math.round((config.fontSizePx || 16) * activeLineHeight * 10) / 10;
  const activeFontCss = `${config.fontSizePx || 16}px ${
    (BOOK_FONT_STACKS[config.fontFamily] || BOOK_FONT_STACKS.serif).cssStack
  }`;

  const isChapterOpenerScene = chapter.scenes[0]?.id === scene.id;

  const pages: VirtualPage[] =
    layoutMode === 'continuous'
      ? paginateBlocksIntoFixedPages(
          scene.blocks,
          9999,
          scaledCharsPerLine,
          sceneAttachments,
          activeLineHeightPx,
          pageContentWidthPx,
          config.firstLineIndent,
          activeFontCss
        )
      : paginateBlocksIntoFixedPages(
          scene.blocks,
          scaledMaxLinesPerPage,
          scaledCharsPerLine,
          sceneAttachments,
          activeLineHeightPx,
          pageContentWidthPx,
          config.firstLineIndent,
          activeFontCss,
          isChapterOpenerScene ? 3 : 0
        );

  // Typewriter Vertical Centering Effect when enabled
  useEffect(() => {
    if (!typewriterScrolling || !focusedBlockId) return;
    const firstSliceEl = sliceRefs.current[`${focusedBlockId}::0`];
    if (firstSliceEl) {
      firstSliceEl.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, [typewriterScrolling, focusedBlockId]);

  // Restore caret focus to the exact slice containing `pendingFocus.globalOffset`!
  useEffect(() => {
    if (!pendingFocus) return;
    const allSlices = pages.flatMap((p) => p.slices);
    const matchingSlices = allSlices.filter(
      (s) => s.block.id === pendingFocus.blockId
    );
    if (matchingSlices.length === 0) {
      setPendingFocus(null);
      return;
    }

    // Find which slice contains `globalOffset` (at a slice boundary, advance to the next slice)
    let chosenSlice =
      matchingSlices.find(
        (s) =>
          pendingFocus.globalOffset >= s.startChar &&
          (s.isEndOfBlock
            ? pendingFocus.globalOffset <= s.endChar
            : pendingFocus.globalOffset < s.endChar)
      ) || matchingSlices[matchingSlices.length - 1];

    const el = sliceRefs.current[chosenSlice.sliceKey];
    if (el) {
      const localOffset = Math.max(
        0,
        Math.min(
          chosenSlice.sliceText.length,
          pendingFocus.globalOffset - chosenSlice.startChar
        )
      );
      setCaretOffsetInElement(el, localOffset);
      setFocusedBlockId(pendingFocus.blockId);
    }
    setPendingFocus(null);
  }, [pendingFocus, pages]);

  // Focus block when jumped to from Global Search (Ctrl+P)
  useEffect(() => {
    if (!externalFocusBlockId) return;
    const found = scene.blocks.find((b) => b.id === externalFocusBlockId);
    if (found) {
      setFocusedBlockId(found.id);
      setPendingFocus({ blockId: found.id, globalOffset: 0 });
    }
    onClearExternalFocus?.();
  }, [externalFocusBlockId, scene.blocks, onClearExternalFocus]);

  const commitBlocks = (
    rawBlocks: ParagraphBlock[],
    focusReq?: FocusRequest,
    immediateHistory = true
  ) => {
    const coalesced = normalizeAndCoalesceBlocks(rawBlocks);
    onUpdateScene({ ...scene, blocks: coalesced }, immediateHistory);
    if (focusReq) {
      setPendingFocus(focusReq);
    }
  };

  /**
   * Updates the edited slice within `block.text` and keeps caret tracking across page breaks!
   */
  const handleSliceTextChange = (
    slice: PageBlockSlice,
    newSliceText: string,
    localCaret: number
  ) => {
    const { block, startChar, endChar } = slice;
    const processedSliceText = applySmartTypography(
      newSliceText,
      smartTypographyEnabled
    );
    const processedPrefix = applySmartTypography(
      newSliceText.slice(0, localCaret),
      smartTypographyEnabled
    );
    const adjustedLocalCaret = Math.max(
      0,
      Math.min(processedSliceText.length, processedPrefix.length)
    );

    const updatedFullText =
      block.text.slice(0, startChar) +
      processedSliceText +
      block.text.slice(endChar);
    let newGlobalCaret = startChar + adjustedLocalCaret;

    // Detect @Character or #Location mention trigger right before the caret
    const textBeforeCaret = updatedFullText.slice(0, newGlobalCaret);
    const mentionMatch = textBeforeCaret.match(
      /(?:^|\s)([@#])([a-zA-Z0-9_-]{0,18})$/
    );
    if (mentionMatch) {
      const triggerChar = mentionMatch[1] as '@' | '#';
      const q = mentionMatch[2];
      const tokenLen = 1 + q.length;
      setMentionQuery({
        blockId: block.id,
        triggerChar,
        query: q,
        tokenStartGlobal: newGlobalCaret - tokenLen,
        tokenEndGlobal: newGlobalCaret,
      });
    } else {
      setMentionQuery(null);
    }

    const nextBlocks = scene.blocks.map((b) => {
      if (b.id !== block.id) return b;
      let nextType = b.type;
      let finalBlockText = updatedFullText;

      if (autoDetectDialogue) {
        const trimmed = updatedFullText.trim();
        if (
          trimmed === '***' ||
          trimmed === '* * *' ||
          trimmed === '~~~' ||
          trimmed === '# # #' ||
          trimmed === '⁂' ||
          trimmed === '❦'
        ) {
          nextType = 'scene-break';
          finalBlockText = activeOrnamentGlyph;
          newGlobalCaret = finalBlockText.length;
        } else if (
          b.type === 'narration' &&
          (trimmed.startsWith('"') ||
            trimmed.startsWith('“') ||
            trimmed.startsWith('«'))
        ) {
          nextType = 'dialogue';
        }
      }
      return { ...b, text: finalBlockText, type: nextType };
    });

    onUpdateScene({ ...scene, blocks: nextBlocks }, false);
    setPendingFocus({ blockId: block.id, globalOffset: newGlobalCaret });
  };

  /**
   * Inserts a literary symbol at the active caret OR wraps the highlighted selection if `item.wrapPair` is defined
   */
  const handleInsertLiterarySymbol = (item: LiterarySymbolItem) => {
    const targetBlockId = activeSelection?.blockId || focusedBlockId;
    const targetBlock =
      scene.blocks.find((b) => b.id === targetBlockId) || scene.blocks[0];
    if (!targetBlock) return;

    let start = activeSelection?.startOffset ?? targetBlock.text.length;
    let end = activeSelection?.endOffset ?? targetBlock.text.length;

    if (!activeSelection) {
      // Check if any slice of `targetBlock` currently has a DOM selection
      const matchingKey = Object.keys(sliceRefs.current).find((k) =>
        k.startsWith(`${targetBlock.id}::`)
      );
      const el = matchingKey ? sliceRefs.current[matchingKey] : null;
      const offsets = el ? getSelectionOffsetsInElement(el) : null;
      if (offsets) {
        const sliceObj = pages
          .flatMap((p) => p.slices)
          .find((s) => s.sliceKey === matchingKey);
        const base = sliceObj ? sliceObj.startChar : 0;
        start = base + offsets.start;
        end = base + offsets.end;
      }
    }

    let nextText: string;
    let nextCaret: number;

    if (item.wrapPair) {
      const [openMark, closeMark] = item.wrapPair;
      const selected = targetBlock.text.slice(start, end);
      const wrapped = `${openMark}${selected}${closeMark}`;
      nextText =
        targetBlock.text.slice(0, start) +
        wrapped +
        targetBlock.text.slice(end);
      nextCaret =
        selected.length > 0
          ? start + wrapped.length
          : start + openMark.length;
    } else {
      nextText =
        targetBlock.text.slice(0, start) +
        item.symbol +
        targetBlock.text.slice(end);
      nextCaret = start + item.symbol.length;
    }

    const nextBlocks = scene.blocks.map((b) =>
      b.id === targetBlock.id ? { ...b, text: nextText } : b
    );
    setActiveSelection(null);
    commitBlocks(
      nextBlocks,
      { blockId: targetBlock.id, globalOffset: nextCaret },
      true
    );
  };

  /**
   * Inserts a formatted Scene Break (Dinkus) block right below the active paragraph
   */
  const handleInsertSceneBreakBlock = () => {
    const idx = scene.blocks.findIndex((b) => b.id === focusedBlockId);
    const insertAfterIdx = idx >= 0 ? idx : scene.blocks.length - 1;
    const breakId = `blk-brk-${Date.now().toString(36)}`;
    const followId = `blk-nar-${Date.now().toString(36)}-next`;

    const breakBlock: ParagraphBlock = {
      id: breakId,
      type: 'scene-break',
      text: activeOrnamentGlyph,
      tension: 2,
    };

    const nextBlocks = [...scene.blocks];
    if (insertAfterIdx === nextBlocks.length - 1) {
      const followBlock: ParagraphBlock = {
        id: followId,
        type: 'narration',
        text: '',
        paragraphGroupId: `pgrp-${Date.now()}`,
        povCharacterId: scene.povCharacterId,
        tension: 2,
      };
      nextBlocks.splice(insertAfterIdx + 1, 0, breakBlock, followBlock);
      commitBlocks(
        nextBlocks,
        { blockId: followId, globalOffset: 0 },
        true
      );
    } else {
      nextBlocks.splice(insertAfterIdx + 1, 0, breakBlock);
      commitBlocks(
        nextBlocks,
        { blockId: breakId, globalOffset: activeOrnamentGlyph.length },
        true
      );
    }
    setShowSymbolPalette(false);
  };

  /**
   * Changes the book's Scene Break Ornament (Dinkus) style and updates existing scene breaks
   */
  const handleChangeSceneBreakOrnament = (ornamentId: SceneBreakOrnamentId) => {
    const glyph = SCENE_BREAK_ORNAMENTS[ornamentId].glyph;
    onUpdateConfig({
      ...config,
      sceneBreakOrnament: ornamentId,
    });
    const hasSceneBreaks = scene.blocks.some((b) => b.type === 'scene-break');
    if (hasSceneBreaks) {
      const nextBlocks = scene.blocks.map((b) =>
        b.type === 'scene-break' ? { ...b, text: glyph } : b
      );
      onUpdateScene({ ...scene, blocks: nextBlocks }, true);
    }
  };

  /**
   * Retroactively polishes all paragraphs in the current scene to book-grade novel typography
   */
  const handlePolishSceneTypography = () => {
    let changedCount = 0;
    const nextBlocks = scene.blocks.map((b) => {
      if (b.type === 'scene-break') {
        if (b.text !== activeOrnamentGlyph) {
          changedCount++;
          return { ...b, text: activeOrnamentGlyph };
        }
        return b;
      }
      const polished = polishManuscriptTypography(b.text);
      let nextType = b.type;
      const trimmed = polished.trim();
      if (
        autoDetectDialogue &&
        b.type === 'narration' &&
        (trimmed.startsWith('“') || trimmed.startsWith('«'))
      ) {
        nextType = 'dialogue';
      }
      if (polished !== b.text || nextType !== b.type) {
        changedCount++;
      }
      return { ...b, text: polished, type: nextType };
    });

    onUpdateScene({ ...scene, blocks: nextBlocks }, true);
    setPolishSuccessNotice(
      changedCount > 0
        ? `Polished ${changedCount} paragraph${changedCount === 1 ? '' : 's'}`
        : 'All paragraphs already book-polished'
    );
    setTimeout(() => setPolishSuccessNotice(null), 3200);
  };

  /**
   * Scene Image Attachments & Alpha-Contour Word Warping Handlers
   */
  const commitAttachments = (
    nextAttachments: SceneAttachment[],
    immediateHistory = true
  ) => {
    onUpdateScene({ ...scene, attachments: nextAttachments }, immediateHistory);
  };

  const updateAttachment = (
    attachmentId: string,
    patch: Partial<SceneAttachment>,
    immediateHistory = true
  ) => {
    const next = sceneAttachments.map((att) =>
      att.id === attachmentId ? { ...att, ...patch } : att
    );
    commitAttachments(next, immediateHistory);
  };

  const deleteAttachment = (attachmentId: string) => {
    const next = sceneAttachments.filter((att) => att.id !== attachmentId);
    if (selectedAttachmentId === attachmentId) {
      setSelectedAttachmentId(null);
    }
    if (
      contextToolbox?.kind === 'image' &&
      contextToolbox.attachmentId === attachmentId
    ) {
      setContextToolbox(null);
    }
    commitAttachments(next, true);
  };

  const copyAttachmentToClipboard = (att: SceneAttachment) => {
    setCopiedAttachment(JSON.parse(JSON.stringify(att)) as SceneAttachment);
  };

  const cutAttachmentToClipboard = (att: SceneAttachment) => {
    copyAttachmentToClipboard(att);
    deleteAttachment(att.id);
  };

  const pasteCopiedAttachment = () => {
    if (!copiedAttachment) return;
    const targetPage = getTargetPageForAttachment();
    const maxLayer = sceneAttachments.reduce(
      (max, a, idx) => Math.max(max, a.layerOrder ?? idx + 1),
      0
    );
    const pasted: SceneAttachment = {
      ...JSON.parse(JSON.stringify(copiedAttachment)),
      id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      pageNumber: targetPage,
      x: Math.max(
        Math.round(-copiedAttachment.width - 32),
        Math.min(Math.round(pageContentWidthPx + 16), copiedAttachment.x + 20)
      ),
      y: Math.max(
        Math.round(-copiedAttachment.height - 8),
        Math.min(Math.round(trimSpec.heightPx - 120), copiedAttachment.y + 20)
      ),
      layerOrder: maxLayer + 1,
    };
    const next = [...sceneAttachments, pasted];
    commitAttachments(next, true);
    setSelectedAttachmentId(pasted.id);
    setActiveRibbonTab('picture');
  };

  // Keyboard shortcuts for selected Image: Delete/Backspace to remove, Ctrl+C / Ctrl+X / Ctrl+V for Image Copy/Cut/Paste
  useEffect(() => {
    const handleImageKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement as HTMLElement | null;
      const isEditingText =
        activeEl &&
        (activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'TEXTAREA' ||
          activeEl.isContentEditable);

      if (selectedAttachmentId && !isEditingText) {
        const targetAtt = sceneAttachments.find(
          (a) => a.id === selectedAttachmentId
        );
        if (targetAtt) {
          if (e.key === 'Delete' || e.key === 'Backspace') {
            e.preventDefault();
            deleteAttachment(targetAtt.id);
            return;
          }
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
            e.preventDefault();
            copyAttachmentToClipboard(targetAtt);
            return;
          }
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'x') {
            e.preventDefault();
            cutAttachmentToClipboard(targetAtt);
            return;
          }
        }
      }

      if (
        (e.ctrlKey || e.metaKey) &&
        e.key.toLowerCase() === 'v' &&
        copiedAttachment &&
        !isEditingText
      ) {
        e.preventDefault();
        pasteCopiedAttachment();
      }
    };

    const handleClipboardImagePaste = async (e: ClipboardEvent) => {
      const items = Array.from(e.clipboardData?.items || []);
      const imgItem = items.find((it) => it.type.startsWith('image/'));
      if (!imgItem) return;
      const file = imgItem.getAsFile();
      if (!file) return;
      e.preventDefault();
      try {
        const targetPage = getTargetPageForAttachment();
        const att = await processImageFileToAttachment(
          file,
          targetPage,
          pageContentWidthPx
        );
        const maxLayer = sceneAttachments.reduce(
          (max, a, idx) => Math.max(max, a.layerOrder ?? idx + 1),
          0
        );
        const layered = { ...att, layerOrder: maxLayer + 1 };
        commitAttachments([...sceneAttachments, layered], true);
        setSelectedAttachmentId(layered.id);
        setActiveRibbonTab('picture');
      } catch (err) {
        console.warn('Clipboard image paste failed:', err);
      }
    };

    window.addEventListener('keydown', handleImageKeyDown);
    window.addEventListener('paste', handleClipboardImagePaste);
    return () => {
      window.removeEventListener('keydown', handleImageKeyDown);
      window.removeEventListener('paste', handleClipboardImagePaste);
    };
  });

  const handleTextToolboxCopy = async (liveBlock: ParagraphBlock) => {
    const txt =
      activeSelection && activeSelection.blockId === liveBlock.id
        ? activeSelection.selectedText
        : liveBlock.text;
    try {
      await navigator.clipboard.writeText(txt);
    } catch {
      document.execCommand?.('copy');
    }
  };

  const handleTextToolboxCut = async (liveBlock: ParagraphBlock) => {
    await handleTextToolboxCopy(liveBlock);
    if (
      activeSelection &&
      activeSelection.blockId === liveBlock.id &&
      activeSelection.endOffset > activeSelection.startOffset
    ) {
      const nextText =
        liveBlock.text.slice(0, activeSelection.startOffset) +
        liveBlock.text.slice(activeSelection.endOffset);
      const nextBlocks = scene.blocks.map((b) =>
        b.id === liveBlock.id ? { ...b, text: nextText } : b
      );
      setActiveSelection(null);
      commitBlocks(
        nextBlocks,
        { blockId: liveBlock.id, globalOffset: activeSelection.startOffset },
        true
      );
    }
  };

  const handleTextToolboxPaste = async (liveBlock: ParagraphBlock) => {
    try {
      const clipText = await navigator.clipboard.readText();
      if (clipText) {
        const start =
          activeSelection && activeSelection.blockId === liveBlock.id
            ? activeSelection.startOffset
            : liveBlock.text.length;
        const end =
          activeSelection && activeSelection.blockId === liveBlock.id
            ? activeSelection.endOffset
            : liveBlock.text.length;
        const nextText =
          liveBlock.text.slice(0, start) + clipText + liveBlock.text.slice(end);
        const nextBlocks = scene.blocks.map((b) =>
          b.id === liveBlock.id ? { ...b, text: nextText } : b
        );
        setActiveSelection(null);
        commitBlocks(
          nextBlocks,
          { blockId: liveBlock.id, globalOffset: start + clipText.length },
          true
        );
        return;
      }
    } catch {
      // Fallback to pasted copied image if clipboard text is empty/unavailable
    }
    if (copiedAttachment) {
      pasteCopiedAttachment();
    }
  };

  /**
   * Reorders an image's stacking layer relative to other images on the same page
   * (`front` / `forward` / `backward` / `back`) so pictures can layer cleanly over/under each other.
   */
  const reorderAttachmentLayer = (
    attachmentId: string,
    action: 'front' | 'forward' | 'backward' | 'back'
  ) => {
    const target = sceneAttachments.find((a) => a.id === attachmentId);
    if (!target) return;

    const samePage = sceneAttachments
      .map((att, idx) => ({ att, idx }))
      .filter(({ att }) => att.pageNumber === target.pageNumber)
      .sort(
        (a, b) => (a.att.layerOrder ?? a.idx) - (b.att.layerOrder ?? b.idx)
      );

    const curPos = samePage.findIndex(({ att }) => att.id === attachmentId);
    if (curPos === -1) return;

    const orderedIds = samePage.map(({ att }) => att.id);
    const [moved] = orderedIds.splice(curPos, 1);
    if (action === 'front') {
      orderedIds.push(moved);
    } else if (action === 'back') {
      orderedIds.unshift(moved);
    } else if (action === 'forward') {
      orderedIds.splice(Math.min(orderedIds.length, curPos + 1), 0, moved);
    } else if (action === 'backward') {
      orderedIds.splice(Math.max(0, curPos - 1), 0, moved);
    }

    const orderById = new Map<string, number>();
    orderedIds.forEach((id, idx) => orderById.set(id, idx + 1));

    const next = sceneAttachments.map((att) =>
      orderById.has(att.id)
        ? { ...att, layerOrder: orderById.get(att.id)! }
        : att
    );
    commitAttachments(next, true);
  };

  const openTextContextToolbox = (
    e: React.MouseEvent<HTMLDivElement>,
    slice: PageBlockSlice,
    el: HTMLDivElement | null
  ) => {
    // Do NOT call e.preventDefault() so the native Windows context menu (Emoji, Voice Typing,
    // Spellcheck, Writing Direction, Paste as plain text) remains fully available alongside our Mini-Toolbox!
    e.stopPropagation();
    setFocusedBlockId(slice.block.id);

    let offsets = el ? getSelectionOffsetsInElement(el) : null;
    let fromSelection = Boolean(
      offsets && offsets.end > offsets.start && offsets.selectedText.trim().length > 0
    );

    if (!fromSelection && el) {
      const docWithCaret = document as Document & {
        caretRangeFromPoint?: (x: number, y: number) => Range | null;
      };
      const caretRange = docWithCaret.caretRangeFromPoint?.(e.clientX, e.clientY);
      if (caretRange && el.contains(caretRange.startContainer)) {
        const sel = window.getSelection();
        if (sel) {
          sel.removeAllRanges();
          sel.addRange(caretRange);
          offsets = getSelectionOffsetsInElement(el);
        }
      }
    }

    let snippet = slice.block.text.slice(0, 28);
    if (offsets && offsets.end > offsets.start) {
      const globalStart = slice.startChar + offsets.start;
      const globalEnd = slice.startChar + offsets.end;
      setActiveSelection({
        blockId: slice.block.id,
        startOffset: globalStart,
        endOffset: globalEnd,
        selectedText: offsets.selectedText,
      });
      snippet = offsets.selectedText.trim();
    } else if (offsets) {
      const text = slice.block.text;
      const globalPos = Math.min(text.length, slice.startChar + offsets.start);
      const wordRe = /[A-Za-z0-9’'-]/;
      let wStart = globalPos;
      let wEnd = globalPos;
      while (wStart > 0 && wordRe.test(text[wStart - 1])) wStart--;
      while (wEnd < text.length && wordRe.test(text[wEnd])) wEnd++;
      if (wEnd > wStart) {
        const word = text.slice(wStart, wEnd);
        setActiveSelection({
          blockId: slice.block.id,
          startOffset: wStart,
          endOffset: wEnd,
          selectedText: word,
        });
        snippet = word;
      }
    }

    // Position cleanly ABOVE the cursor (MS Word Mini-Toolbar pattern) so it never covers the native Windows menu
    const boxW = 324;
    const boxH = 228;
    const x = Math.max(12, Math.min(window.innerWidth - boxW - 12, e.clientX - 24));
    const aboveY = e.clientY - boxH - 14;
    const y =
      aboveY >= 44
        ? aboveY
        : Math.max(44, Math.min(window.innerHeight - boxH - 12, e.clientY + 18));
    setContextToolbox({
      kind: 'text',
      x,
      y,
      slice,
      label: snippet.length > 24 ? `${snippet.slice(0, 24)}…` : snippet || 'Paragraph',
      fromSelection,
    });
  };

  const openImageContextToolbox = (
    e: React.MouseEvent,
    att: SceneAttachment
  ) => {
    // Keep native Windows context menu available while placing Inked's Image Mini-Toolbox cleanly above cursor
    e.stopPropagation();
    (document.activeElement as HTMLElement | null)?.blur?.();
    setSelectedAttachmentId(att.id);
    const boxW = 310;
    const boxH = 300;
    const x = Math.max(12, Math.min(window.innerWidth - boxW - 12, e.clientX - 24));
    const aboveY = e.clientY - boxH - 14;
    const y =
      aboveY >= 44
        ? aboveY
        : Math.max(44, Math.min(window.innerHeight - boxH - 12, e.clientY + 18));
    setContextToolbox({
      kind: 'image',
      x,
      y,
      attachmentId: att.id,
    });
  };

  const getTargetPageForAttachment = (): number => {
    const foundPage = pages.find((p) =>
      p.slices.some((s) => s.block.id === focusedBlockId)
    );
    return manualActivePage ?? foundPage?.pageNumber ?? 1;
  };

  const handleUploadAttachmentFiles = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const targetPage = getTargetPageForAttachment();
    const added: SceneAttachment[] = [];

    for (const file of files) {
      try {
        const att = await processImageFileToAttachment(
          file,
          targetPage,
          pageContentWidthPx
        );
        added.push(att);
      } catch (err) {
        console.error('Failed to process image attachment:', err);
      }
    }

    if (added.length > 0) {
      const next = [...sceneAttachments, ...added];
      commitAttachments(next, true);
      setSelectedAttachmentId(added[added.length - 1].id);
    }
    e.target.value = '';
  };

  const handleInsertSampleCarAttachment = () => {
    const targetPage = getTargetPageForAttachment();
    const sampleCar = createSampleTransparentCarAttachment(
      targetPage,
      pageContentWidthPx
    );
    const next = [...sceneAttachments, sampleCar];
    commitAttachments(next, true);
    setSelectedAttachmentId(sampleCar.id);
  };

  // Global mousemove / mouseup listeners for dragging and resizing page attachments
  useEffect(() => {
    if (!draggingAttachment && !resizingAttachment) return;

    const handleMouseMove = (e: MouseEvent) => {
      if (draggingAttachment) {
        const dx = (e.clientX - draggingAttachment.startX) / pageZoom;
        const dy = (e.clientY - draggingAttachment.startY) / pageZoom;
        const target = sceneAttachments.find(
          (a) => a.id === draggingAttachment.id
        );
        if (!target) return;
        // Allow full-bleed / out-of-bounds placement on all 4 edges (clipped at physical page sheet)
        // while keeping a ~32px grabbable strip inside the page so the image can always be dragged back.
        const minX = Math.round(-target.width - 32);
        const maxX = Math.round(pageContentWidthPx + 16);
        const minY = Math.round(-target.height - 8);
        const maxY = Math.round(trimSpec.heightPx - 120);
        const nextX = Math.max(
          minX,
          Math.min(maxX, Math.round(draggingAttachment.origX + dx))
        );
        const nextY = Math.max(
          minY,
          Math.min(maxY, Math.round(draggingAttachment.origY + dy))
        );
        updateAttachment(
          draggingAttachment.id,
          { x: nextX, y: nextY },
          false
        );
      } else if (resizingAttachment) {
        const dx = (e.clientX - resizingAttachment.startX) / pageZoom;
        const maxW = Math.max(Math.round(trimSpec.widthPx * 2.2), 1400);
        const nextW = Math.max(
          48,
          Math.min(
            maxW,
            Math.round(resizingAttachment.origW + dx)
          )
        );
        const nextH = Math.max(
          36,
          Math.round(nextW / Math.max(0.25, resizingAttachment.aspectRatio))
        );
        updateAttachment(
          resizingAttachment.id,
          { width: nextW, height: nextH },
          false
        );
      }
    };

    const handleMouseUp = () => {
      setDraggingAttachment(null);
      setResizingAttachment(null);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [
    draggingAttachment,
    resizingAttachment,
    sceneAttachments,
    pageZoom,
    pageContentWidthPx,
    trimSpec.widthPx,
    trimSpec.heightPx,
  ]);

  /**
   * Inline Rich-Text Span Formatting (Bold, Italic, Underline, Strikethrough, Overline)
   */
  const handleInlineFormat = (
    marker: InlineFormatMarker,
    explicitSlice?: PageBlockSlice
  ) => {
    let targetBlockId =
      activeSelection?.blockId || explicitSlice?.block.id || focusedBlockId;
    let start = activeSelection?.startOffset ?? 0;
    let end = activeSelection?.endOffset ?? 0;

    if (!activeSelection) {
      let resolved = false;
      if (explicitSlice) {
        const el = sliceRefs.current[explicitSlice.sliceKey];
        const offsets = el ? getSelectionOffsetsInElement(el) : null;
        if (offsets) {
          targetBlockId = explicitSlice.block.id;
          start = explicitSlice.startChar + offsets.start;
          end = explicitSlice.startChar + offsets.end;
          resolved = true;
        }
      }
      if (!resolved) {
        for (const p of pages) {
          for (const s of p.slices) {
            if (targetBlockId && s.block.id !== targetBlockId) continue;
            const el = sliceRefs.current[s.sliceKey];
            const offsets = el ? getSelectionOffsetsInElement(el) : null;
            if (offsets) {
              targetBlockId = s.block.id;
              start = s.startChar + offsets.start;
              end = s.startChar + offsets.end;
              resolved = true;
              break;
            }
          }
          if (resolved) break;
        }
      }
    }

    const targetBlock = scene.blocks.find((b) => b.id === targetBlockId);
    if (!targetBlock) return;

    const { nextText, nextSelStart, nextSelEnd } =
      toggleInlineFormattingWrapper(targetBlock.text, start, end, marker);

    const nextBlocks = scene.blocks.map((b) =>
      b.id === targetBlock.id ? { ...b, text: nextText } : b
    );

    if (activeSelection) {
      setActiveSelection({
        blockId: targetBlock.id,
        startOffset: nextSelStart,
        endOffset: nextSelEnd,
        selectedText: nextText.slice(nextSelStart, nextSelEnd),
      });
    }

    commitBlocks(
      nextBlocks,
      { blockId: targetBlock.id, globalOffset: nextSelEnd },
      true
    );
  };

  const handleAddInlineComment = () => {
    if (!activeSelection || !revisionNoteDraft.trim()) return;
    const newComment: InlineComment = {
      id: `cmt-${Date.now()}`,
      quotedText: activeSelection.selectedText.slice(0, 80),
      note: revisionNoteDraft.trim(),
      createdAt: new Date().toISOString(),
      resolved: false,
    };

    const nextBlocks = scene.blocks.map((b) =>
      b.id === activeSelection.blockId
        ? {
            ...b,
            inlineComments: [...(b.inlineComments || []), newComment],
          }
        : b
    );

    setRevisionNoteDraft('');
    setShowRevisionNoteInput(false);
    onUpdateScene({ ...scene, blocks: nextBlocks }, true);
  };

  const handleToggleResolveComment = (blockId: string, commentId: string) => {
    const nextBlocks = scene.blocks.map((b) =>
      b.id === blockId
        ? {
            ...b,
            inlineComments: (b.inlineComments || []).map((c) =>
              c.id === commentId ? { ...c, resolved: !c.resolved } : c
            ),
          }
        : b
    );
    onUpdateScene({ ...scene, blocks: nextBlocks }, true);
  };

  const handleDeleteComment = (blockId: string, commentId: string) => {
    const nextBlocks = scene.blocks.map((b) =>
      b.id === blockId
        ? {
            ...b,
            inlineComments: (b.inlineComments || []).filter(
              (c) => c.id !== commentId
            ),
          }
        : b
    );
    onUpdateScene({ ...scene, blocks: nextBlocks }, true);
  };

  /**
   * Pressing Enter inside any slice splits the underlying block at `globalStart`
   */
  const handleEnterSplit = (
    blockId: string,
    globalStart: number,
    globalEnd: number
  ) => {
    const idx = scene.blocks.findIndex((b) => b.id === blockId);
    if (idx === -1) return;

    const current = scene.blocks[idx];
    const beforeText = current.text.slice(0, globalStart);
    const afterText = current.text.slice(globalEnd);

    const newBlockId = `blk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newGroupId = `pgrp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;

    const updatedCurrent: ParagraphBlock = {
      ...current,
      text: beforeText,
    };

    const newParagraph: ParagraphBlock = {
      id: newBlockId,
      type: 'narration',
      text: afterText,
      paragraphGroupId: newGroupId,
      povCharacterId: current.povCharacterId || scene.povCharacterId,
      tension: current.tension,
    };

    const nextBlocks = [...scene.blocks];
    nextBlocks.splice(idx, 1, updatedCurrent, newParagraph);

    setActiveSelection(null);
    commitBlocks(nextBlocks, { blockId: newBlockId, globalOffset: 0 }, true);
  };

  /**
   * Pressing Backspace at offset 0 of a slice:
   * - If it's a continuation slice (`!slice.isStartOfBlock`), deletes the character just before `slice.startChar` in the same block!
   * - If it's the start of the block (`slice.isStartOfBlock`), merges the block into the previous block!
   */
  const handleBackspaceAtStart = (slice: PageBlockSlice) => {
    const { block } = slice;
    if (!slice.isStartOfBlock && slice.startChar > 0) {
      // Continuation slice on Page N+1: delete the last char of the previous slice in the same block!
      const newText =
        block.text.slice(0, slice.startChar - 1) +
        block.text.slice(slice.startChar);
      const nextBlocks = scene.blocks.map((b) =>
        b.id === block.id ? { ...b, text: newText } : b
      );
      commitBlocks(
        nextBlocks,
        { blockId: block.id, globalOffset: slice.startChar - 1 },
        false
      );
      return;
    }

    const idx = scene.blocks.findIndex((b) => b.id === block.id);
    if (idx <= 0) return;

    const prev = scene.blocks[idx - 1];
    const curr = scene.blocks[idx];

    const prevText = prev.text;
    const currText = curr.text;
    const needsSpace =
      prevText.length > 0 &&
      currText.length > 0 &&
      !prevText.endsWith(' ') &&
      !currText.startsWith(' ');

    const joinOffset = prevText.length + (needsSpace ? 1 : 0);
    const mergedText = `${prevText}${needsSpace ? ' ' : ''}${currText}`;

    const mergedBlock: ParagraphBlock = {
      ...prev,
      text: mergedText,
      tension: Math.max(prev.tension, curr.tension),
    };

    const nextBlocks = [...scene.blocks];
    nextBlocks.splice(idx - 1, 2, mergedBlock);

    setActiveSelection(null);
    commitBlocks(
      nextBlocks,
      { blockId: prev.id, globalOffset: joinOffset },
      true
    );
  };

  const handleDeleteAtEnd = (slice: PageBlockSlice) => {
    const { block } = slice;
    if (!slice.isEndOfBlock && slice.endChar < block.text.length) {
      const newText =
        block.text.slice(0, slice.endChar) +
        block.text.slice(slice.endChar + 1);
      const nextBlocks = scene.blocks.map((b) =>
        b.id === block.id ? { ...b, text: newText } : b
      );
      commitBlocks(
        nextBlocks,
        { blockId: block.id, globalOffset: slice.endChar },
        false
      );
      return;
    }

    const idx = scene.blocks.findIndex((b) => b.id === block.id);
    if (idx === -1 || idx >= scene.blocks.length - 1) return;

    const curr = scene.blocks[idx];
    const next = scene.blocks[idx + 1];

    const currText = curr.text;
    const nextText = next.text;
    const needsSpace =
      currText.length > 0 &&
      nextText.length > 0 &&
      !currText.endsWith(' ') &&
      !nextText.startsWith(' ');

    const caretOffset = currText.length;
    const mergedBlock: ParagraphBlock = {
      ...curr,
      text: `${currText}${needsSpace ? ' ' : ''}${nextText}`,
    };

    const nextBlocks = [...scene.blocks];
    nextBlocks.splice(idx, 2, mergedBlock);

    setActiveSelection(null);
    commitBlocks(
      nextBlocks,
      { blockId: curr.id, globalOffset: caretOffset },
      true
    );
  };

  const handleArrowNavigate = (
    slice: PageBlockSlice,
    direction: 'up' | 'down'
  ) => {
    const allSlices = pages.flatMap((p) => p.slices);
    const currentSliceIdx = allSlices.findIndex(
      (s) => s.sliceKey === slice.sliceKey
    );
    if (currentSliceIdx === -1) return;

    const targetSliceIdx =
      direction === 'up' ? currentSliceIdx - 1 : currentSliceIdx + 1;
    if (targetSliceIdx < 0 || targetSliceIdx >= allSlices.length) return;

    const targetSlice = allSlices[targetSliceIdx];
    const targetGlobalOffset =
      direction === 'up' ? targetSlice.endChar : targetSlice.startChar;
    setPendingFocus({
      blockId: targetSlice.block.id,
      globalOffset: targetGlobalOffset,
    });
  };

  /**
   * Apply a micro-level tag to either the highlighted substring OR the focused block
   */
  const applyMicroTag = (newType: ParagraphBlockType) => {
    if (activeSelection) {
      const idx = scene.blocks.findIndex((b) => b.id === activeSelection.blockId);
      if (idx !== -1) {
        const block = scene.blocks[idx];
        const { startOffset, endOffset } = activeSelection;
        const beforeText = block.text.slice(0, startOffset).trim();
        const selectedText = block.text.slice(startOffset, endOffset).trim();
        const afterText = block.text.slice(endOffset).trim();

        const isPartialSelection =
          selectedText.length > 0 &&
          (beforeText.length > 0 || afterText.length > 0);

        if (isPartialSelection) {
          const sharedGroupId =
            block.paragraphGroupId || `pgrp-${block.id}`;
          const replacementBlocks: ParagraphBlock[] = [];

          if (beforeText.length > 0) {
            replacementBlocks.push({
              ...block,
              id: `${block.id}-pre-${Date.now().toString(36).slice(-3)}`,
              text: beforeText,
              paragraphGroupId: sharedGroupId,
            });
          }

          const carvedId = `blk-${Date.now()}-${Math.random()
            .toString(36)
            .slice(2, 5)}`;
          replacementBlocks.push({
            ...block,
            id: carvedId,
            type: newType,
            text: selectedText,
            paragraphGroupId: sharedGroupId,
          });

          if (afterText.length > 0) {
            replacementBlocks.push({
              ...block,
              id: `${block.id}-post-${Date.now().toString(36).slice(-3)}`,
              text: afterText,
              paragraphGroupId: sharedGroupId,
            });
          }

          const nextBlocks = [...scene.blocks];
          nextBlocks.splice(idx, 1, ...replacementBlocks);
          setActiveSelection(null);
          commitBlocks(
            nextBlocks,
            {
              blockId: carvedId,
              globalOffset: selectedText.length,
            },
            true
          );
          return;
        }
      }
    }

    if (!focusedBlock) return;
    const idx = scene.blocks.findIndex((b) => b.id === focusedBlock.id);
    if (idx === -1) return;

    const current = scene.blocks[idx];
    const nextBlocks = [...scene.blocks];

    if (newType === 'narration' && current.type !== 'narration') {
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
        type: 'narration',
        paragraphGroupId: neighborGroupId,
      };
    } else {
      nextBlocks[idx] = {
        ...current,
        type: newType,
      };
    }

    setActiveSelection(null);
    commitBlocks(nextBlocks, undefined, true);
  };

  const updateFocusedMetadata = (patch: Partial<ParagraphBlock>) => {
    if (!focusedBlock) return;
    const nextBlocks = scene.blocks.map((b) =>
      b.id === focusedBlock.id ? { ...b, ...patch } : b
    );
    onUpdateScene({ ...scene, blocks: nextBlocks }, true);
  };

  /**
   * Inserts a selected @Character or #Location Story Bible mention at the active token position
   */
  const insertMentionEntity = (entry: BibleEntry) => {
    if (!mentionQuery) return;
    const targetBlk = scene.blocks.find((b) => b.id === mentionQuery.blockId);
    if (!targetBlk) return;

    const before = targetBlk.text.slice(0, mentionQuery.tokenStartGlobal);
    const after = targetBlk.text.slice(mentionQuery.tokenEndGlobal);
    const newText = `${before}${entry.name}${after}`;
    const nextCaret = before.length + entry.name.length;

    const nextBlocks = scene.blocks.map((b) =>
      b.id === targetBlk.id
        ? {
            ...b,
            text: newText,
            povCharacterId:
              b.povCharacterId ||
              (entry.category === 'Character' ? entry.id : undefined),
          }
        : b
    );

    setMentionQuery(null);
    commitBlocks(
      nextBlocks,
      { blockId: targetBlk.id, globalOffset: nextCaret },
      true
    );
  };

  const insertBibleEntityNameAtCursor = (entry: BibleEntry) => {
    const targetBlockId = activeSelection?.blockId || focusedBlockId;
    const targetBlock =
      scene.blocks.find((b) => b.id === targetBlockId) || scene.blocks[0];
    if (!targetBlock) return;
    let start = activeSelection?.startOffset ?? targetBlock.text.length;
    let end = activeSelection?.endOffset ?? targetBlock.text.length;
    if (!activeSelection) {
      for (const p of pages) {
        for (const s of p.slices) {
          if (s.block.id !== targetBlock.id) continue;
          const el = sliceRefs.current[s.sliceKey];
          const offsets = el ? getSelectionOffsetsInElement(el) : null;
          if (offsets) {
            start = s.startChar + offsets.start;
            end = s.startChar + offsets.end;
            break;
          }
        }
      }
    }
    const nextText =
      targetBlock.text.slice(0, start) +
      entry.name +
      targetBlock.text.slice(end);
    const nextCaret = start + entry.name.length;
    const nextBlocks = scene.blocks.map((b) =>
      b.id === targetBlock.id ? { ...b, text: nextText } : b
    );
    setActiveSelection(null);
    commitBlocks(
      nextBlocks,
      { blockId: targetBlock.id, globalOffset: nextCaret },
      true
    );
  };

  const matchingMentionEntries = mentionQuery
    ? bible.filter((entry) => {
        const q = mentionQuery.query.toLowerCase();
        const matchesCat =
          mentionQuery.triggerChar === '@'
            ? entry.category === 'Character'
            : entry.category !== 'Character';
        const nameMatch = entry.name.toLowerCase().includes(q);
        return (matchesCat || bible.length <= 6) && nameMatch;
      })
    : [];

  const focusedDetectedEntities = focusedBlock
    ? bible.filter((entry) => {
        const lower = focusedBlock.text.toLowerCase();
        const firstToken = entry.name.split(' ')[0].toLowerCase();
        return (
          lower.includes(entry.name.toLowerCase()) ||
          (firstToken.length >= 4 && lower.includes(firstToken))
        );
      })
    : [];

  // Group pages into spreads if 2-page spread mode is selected
  const spreads: VirtualPage[][] = [];
  if (layoutMode === 'spread') {
    for (let i = 0; i < pages.length; i += 2) {
      spreads.push(pages.slice(i, i + 2));
    }
  } else {
    pages.forEach((p) => spreads.push([p]));
  }

  const fontClass =
    config.fontFamily === 'mono'
      ? 'font-mono'
      : config.fontFamily === 'sans'
      ? 'font-sans'
      : 'font-serif';

  // Keyboard shortcuts for Page Zoom (Ctrl+= / Ctrl+- / Ctrl+0)
  useEffect(() => {
    const onZoomKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (e.key === '=' || e.key === '+' || e.code === 'NumpadAdd') {
        e.preventDefault();
        setPageZoom((z) => Math.min(1.5, Math.round((z + 0.1) * 100) / 100));
      } else if (e.key === '-' || e.code === 'NumpadSubtract') {
        e.preventDefault();
        setPageZoom((z) => Math.max(0.5, Math.round((z - 0.1) * 100) / 100));
      } else if (e.key === '0' || e.code === 'Numpad0') {
        e.preventDefault();
        setPageZoom(1);
      }
    };
    window.addEventListener('keydown', onZoomKeyDown);
    return () => window.removeEventListener('keydown', onZoomKeyDown);
  }, []);

  const handleFitPageWidth = () => {
    const scroller = pageScrollRef.current;
    if (!scroller) return;
    const avail = Math.max(280, scroller.clientWidth - 48);
    const targetWidth =
      layoutMode === 'spread' ? trimSpec.widthPx * 2 : trimSpec.widthPx;
    const fit = Math.max(
      0.5,
      Math.min(1.5, Math.floor((avail / Math.max(1, targetWidth)) * 100) / 100)
    );
    setPageZoom(fit);
    setShowZoomMenu(false);
  };

  // Viewport Page Virtualization for 100k+ word scenes on 8 GB RAM:
  // Always keep the page containing `focusedBlockId` (or `manualActivePage`) + ±4 neighbor pages mounted.
  const focusedPageObj = pages.find((p) =>
    p.slices.some((s) => s.block.id === focusedBlockId)
  );
  const centerVirtualPage =
    manualActivePage ?? focusedPageObj?.pageNumber ?? 1;
  const isLargeSceneVirtualized = pages.length > 10;

  return (
    <div className="flex flex-col h-full min-h-0 min-w-0 bg-zinc-950 text-zinc-100">
      {/* Hidden File Input for Image Attachments (always mounted for Ribbon actions) */}
      <input
        ref={attachmentFileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
        multiple
        onChange={handleUploadAttachmentFiles}
        className="hidden"
      />

      {/* MICROSOFT-STYLE TABBED WRITER RIBBON (Row 1: Compact Tab Strip + Contextual Tools) */}
      {!isZenMode && (
      <div className="bg-zinc-900 border-b border-zinc-800 shrink-0 select-none relative z-30">
        <div className="flex items-center justify-between gap-2 px-3 min-h-[34px] border-b border-zinc-800/80 text-xs overflow-x-auto toolbar-blue-scrollbar">
          {/* Left: Ribbon Tabs */}
          <div className="flex items-center gap-0.5 shrink-0 h-full">
            {onOpenFileMenu && (
              <button
                title="File Menu (Open, Save, Export, Import)"
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => onOpenFileMenu(e.currentTarget.getBoundingClientRect())}
                className="px-3 h-full flex items-center gap-1 text-xs font-semibold text-indigo-400 hover:text-white hover:bg-zinc-800/50 border-b-2 border-transparent transition whitespace-nowrap"
              >
                File
              </button>
            )}
            {(
              [
                { id: 'home', label: 'Home' },
                { id: 'insert', label: 'Insert' },
                { id: 'layout', label: 'Layout' },
                { id: 'review', label: 'Review & View' },
              ] as const
            ).map((tab) => {
              const active = !isRibbonCollapsed && activeRibbonTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    if (activeRibbonTab === tab.id && !isRibbonCollapsed) {
                      setIsRibbonCollapsed(true);
                    } else {
                      setActiveRibbonTab(tab.id);
                      setIsRibbonCollapsed(false);
                    }
                  }}
                  className={`px-3 h-full flex items-center text-xs transition border-b-2 whitespace-nowrap ${
                    active
                      ? 'border-indigo-500 text-white font-semibold bg-zinc-800/50'
                      : 'border-transparent text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800/30'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}

            {(selectedAttachment || sceneAttachments.length > 0) && (
              <button
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setActiveRibbonTab('picture');
                  setIsRibbonCollapsed(false);
                }}
                className={`ml-1 px-2.5 h-full flex items-center gap-1 text-xs transition border-b-2 whitespace-nowrap ${
                  !isRibbonCollapsed && activeRibbonTab === 'picture'
                    ? 'border-amber-400 text-amber-200 font-semibold bg-amber-950/30'
                    : 'border-transparent text-amber-300/80 hover:text-amber-200 hover:bg-amber-950/20'
                }`}
              >
                <ImagePlus className="w-3 h-3" />
                <span>Picture Format</span>
                {selectedAttachment && (
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                )}
              </button>
            )}
          </div>

          {/* Right: Contextual Selection Pill / Detected Lore Chips / Quick Symbols / Zen / Collapse */}
          <div className="flex items-center gap-1.5 shrink-0">
            {activeSelection ? (
              <div className="flex items-center gap-1 bg-amber-950/60 border border-amber-600/60 rounded px-2 py-0.5 text-[11px] text-amber-100">
                <span className="truncate max-w-[110px] italic text-amber-200">
                  &ldquo;{activeSelection.selectedText.slice(0, 18)}
                  {activeSelection.selectedText.length > 18 ? '…' : ''}&rdquo;
                </span>
                <div className="w-px h-3 bg-amber-700/60 mx-0.5" />
                <button
                  title="Bold Selection (Ctrl+B)"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleInlineFormat('**')}
                  className="px-1 rounded hover:bg-amber-500/20 font-bold"
                >
                  B
                </button>
                <button
                  title="Italic Selection (Ctrl+I)"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleInlineFormat('*')}
                  className="px-1 rounded hover:bg-amber-500/20 italic"
                >
                  I
                </button>
                <button
                  title="Underline Selection (Ctrl+U)"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleInlineFormat('__')}
                  className="px-1 rounded hover:bg-amber-500/20 underline"
                >
                  U
                </button>
                <button
                  title="Strikethrough Selection (Ctrl+Shift+X)"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleInlineFormat('~~')}
                  className="px-1 rounded hover:bg-amber-500/20 line-through"
                >
                  S
                </button>
                <button
                  title="Overline Selection (Ctrl+Shift+O)"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleInlineFormat('^^')}
                  className="px-1 rounded hover:bg-amber-500/20"
                >
                  <span style={{ textDecoration: 'overline' }}>O</span>
                </button>
                <div className="w-px h-3 bg-amber-700/60 mx-0.5" />
                <button
                  title="Add Revision Note to Highlighted Phrase"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setShowRevisionNoteInput((prev) => !prev)}
                  className="px-1.5 py-0.2 rounded bg-zinc-900/90 hover:bg-zinc-800 border border-amber-500/50 text-amber-200 flex items-center gap-1"
                >
                  <MessageSquarePlus className="w-3 h-3 text-amber-400" />
                  <span>Note</span>
                </button>
                <button
                  title="Clear Selection"
                  onClick={() => {
                    setActiveSelection(null);
                    setShowRevisionNoteInput(false);
                  }}
                  className="px-1 text-amber-300 hover:text-white font-bold"
                >
                  ×
                </button>
              </div>
            ) : (
              focusedDetectedEntities.length > 0 && (
                <div className="hidden md:flex items-center gap-1">
                  <span className="text-[10px] font-mono text-zinc-500">
                    Lore:
                  </span>
                  {focusedDetectedEntities.slice(0, 3).map((ent) => (
                    <button
                      key={ent.id}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() =>
                        setInspectedBibleEntry((prev) =>
                          prev?.id === ent.id ? null : ent
                        )
                      }
                      style={{ borderColor: ent.color, color: ent.color }}
                      className="px-1.5 py-0.2 rounded border bg-zinc-950 hover:bg-zinc-800 text-[10px] font-medium"
                    >
                      {ent.name}
                    </button>
                  ))}
                </div>
              )
            )}

            {/* Compact Page Zoom Control */}
            <div className="flex items-center bg-zinc-800 border border-zinc-700 rounded overflow-hidden text-[11px] shrink-0">
              <button
                type="button"
                title="Zoom Out (Ctrl+-)"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() =>
                  setPageZoom((z) =>
                    Math.max(0.5, Math.round((z - 0.1) * 100) / 100)
                  )
                }
                className="px-1.5 py-0.5 hover:bg-zinc-700 text-zinc-300 font-mono leading-none"
              >
                −
              </button>
              <button
                type="button"
                title="Page Zoom (Click for Presets or Fit Width • Ctrl+0 to reset)"
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  setZoomPopoverCoords({
                    top: rect.bottom + 6,
                    left: Math.max(8, Math.min(rect.left - 24, window.innerWidth - 140)),
                  });
                  setShowZoomMenu((v) => !v);
                }}
                className="px-1.5 py-0.5 hover:bg-zinc-700 text-zinc-200 font-mono tabular-nums leading-none"
              >
                {Math.round(pageZoom * 100)}%
              </button>
              <button
                type="button"
                title="Zoom In (Ctrl++)"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() =>
                  setPageZoom((z) =>
                    Math.min(1.5, Math.round((z + 0.1) * 100) / 100)
                  )
                }
                className="px-1.5 py-0.5 hover:bg-zinc-700 text-zinc-300 font-mono leading-none"
              >
                +
              </button>
            </div>

            {showZoomMenu && (
              <>
                <div
                  className="fixed inset-0 z-[80]"
                  onMouseDown={() => setShowZoomMenu(false)}
                />
                <div
                  style={{
                    top: zoomPopoverCoords.top,
                    left: zoomPopoverCoords.left,
                  }}
                  className="fixed z-[90] w-32 bg-zinc-900 border border-zinc-700 rounded-md shadow-2xl py-1 text-xs text-zinc-200"
                >
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={handleFitPageWidth}
                    className="w-full px-2.5 py-1 text-left text-[11px] font-medium text-indigo-300 hover:bg-zinc-800 border-b border-zinc-800"
                  >
                    Fit Width
                  </button>
                  {[0.5, 0.75, 0.85, 1, 1.15, 1.25, 1.5].map((z) => (
                    <button
                      key={z}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setPageZoom(z);
                        setShowZoomMenu(false);
                      }}
                      className={`w-full px-2.5 py-1 text-left font-mono text-[11px] flex items-center justify-between hover:bg-zinc-800 ${
                        Math.round(pageZoom * 100) === Math.round(z * 100)
                          ? 'text-indigo-300 font-semibold bg-zinc-800/60'
                          : 'text-zinc-200'
                      }`}
                    >
                      <span>{Math.round(z * 100)}%</span>
                      {Math.round(pageZoom * 100) === Math.round(z * 100) && (
                        <span className="text-[10px]">✓</span>
                      )}
                    </button>
                  ))}
                </div>
              </>
            )}

            <button
              ref={symbolButtonRef}
              title="Insert Literary Symbols (—, –, ⸺, …, “”, «», ⁂, ❦, §), choose Scene Break Ornament, or Polish Scene Typography"
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => openOrToggleSymbolPalette(e.currentTarget)}
              className={`flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] transition ${
                showSymbolPalette
                  ? 'bg-indigo-600/30 border-indigo-400 text-indigo-100 font-medium'
                  : 'bg-zinc-800 border-zinc-700 text-zinc-200 hover:text-white'
              }`}
            >
              <Sparkles className="w-3 h-3 text-amber-400" />
              <span>+ Symbol</span>
            </button>

            {onToggleZenMode && (
              <button
                title="Toggle Zen Fullscreen Mode (Alt+Z)"
                onClick={onToggleZenMode}
                className={`flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] transition ${
                  isZenMode
                    ? 'bg-indigo-600 border-indigo-400 text-white font-medium'
                    : 'bg-zinc-800 border-zinc-700 text-zinc-300 hover:text-white'
                }`}
              >
                {isZenMode ? (
                  <>
                    <Minimize2 className="w-3 h-3" />
                    <span>Exit Zen</span>
                  </>
                ) : (
                  <>
                    <Maximize2 className="w-3 h-3 text-indigo-400" />
                    <span>Zen</span>
                  </>
                )}
              </button>
            )}

            <button
              title={
                isRibbonCollapsed
                  ? 'Expand Writer Ribbon'
                  : 'Collapse Writer Ribbon for More Page Space'
              }
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setIsRibbonCollapsed((v) => !v)}
              className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-zinc-100"
            >
              {isRibbonCollapsed ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronUp className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* Row 2: Active Microsoft Ribbon Command Band (Clean Fixed-Height Horizontal Strip with Group Labels) */}
        {!isRibbonCollapsed && (
          <div className="px-3 py-1 bg-zinc-900 border-b border-zinc-800/80 flex items-stretch gap-2.5 overflow-x-auto text-xs toolbar-blue-scrollbar h-[84px] shrink-0">
            {/* HOME TAB */}
            {activeRibbonTab === 'home' && (
              <>
                {/* Group: Font & Formatting */}
                <div className="flex flex-col justify-between items-start shrink-0 px-1.5 h-full">
                  <div className="flex items-center gap-1.5">
                    <select
                      title="Literary Book Font Pack"
                      value={config.fontFamily}
                      onChange={(e) =>
                        onUpdateConfig({
                          ...config,
                          fontFamily: e.target.value as BookFontFamilyId,
                        })
                      }
                      className="bg-zinc-800 border border-zinc-700 rounded px-2 py-0.5 text-zinc-200 text-[11px] h-6"
                    >
                      {Object.entries(BOOK_FONT_STACKS).map(([id, spec]) => (
                        <option key={id} value={id}>
                          {spec.label}
                        </option>
                      ))}
                    </select>

                    <div className="flex items-center bg-zinc-800 border border-zinc-700 rounded overflow-hidden h-6">
                      <button
                        title="Decrease Font Size"
                        onClick={() =>
                          onUpdateConfig({
                            ...config,
                            fontSizePx: Math.max(
                              12,
                              (config.fontSizePx || 16) - 1
                            ),
                          })
                        }
                        className="px-1.5 py-0.5 hover:bg-zinc-700 text-zinc-300 font-mono text-[11px]"
                      >
                        A-
                      </button>
                      {showFontSizeMenu ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const parsed = Number(fontSizeDraft);
                            if (Number.isFinite(parsed) && parsed > 0) {
                              onUpdateConfig({
                                ...config,
                                fontSizePx: Math.max(12, Math.min(24, Math.round(parsed))),
                              });
                            }
                            setShowFontSizeMenu(false);
                          }}
                          className="inline-flex items-center"
                        >
                          <input
                            type="number"
                            min={12}
                            max={24}
                            autoFocus
                            value={fontSizeDraft}
                            onFocus={(e) => e.currentTarget.select()}
                            onChange={(e) => setFontSizeDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') {
                                setShowFontSizeMenu(false);
                              }
                            }}
                            className="w-9 px-1 py-0.5 bg-zinc-900 border-x border-indigo-500 text-center font-mono text-[11px] text-zinc-100 focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                          />
                        </form>
                      ) : (
                        <button
                          type="button"
                          title="Click to type font size or choose a preset (12–24px)"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={(e) => {
                            const rect = e.currentTarget.getBoundingClientRect();
                            setFontSizeDraft(String(config.fontSizePx || 16));
                            setFontSizePopoverCoords({
                              top: rect.bottom + 6,
                              left: Math.max(8, Math.min(rect.left - 24, window.innerWidth - 130)),
                            });
                            setShowFontSizeMenu(true);
                          }}
                          className="px-1.5 py-0.5 hover:bg-zinc-700 font-mono text-[11px] text-indigo-300 tabular-nums cursor-pointer"
                        >
                          {config.fontSizePx || 16}
                        </button>
                      )}
                      {showFontSizeMenu && (
                        <>
                          <div
                            className="fixed inset-0 z-[80]"
                            onMouseDown={() => {
                              const parsed = Number(fontSizeDraft);
                              if (Number.isFinite(parsed) && parsed > 0) {
                                onUpdateConfig({
                                  ...config,
                                  fontSizePx: Math.max(12, Math.min(24, Math.round(parsed))),
                                });
                              }
                              setShowFontSizeMenu(false);
                            }}
                          />
                          <div
                            style={{
                              top: fontSizePopoverCoords.top,
                              left: fontSizePopoverCoords.left,
                            }}
                            className="fixed z-[90] w-24 bg-zinc-900 border border-zinc-700 rounded-md shadow-2xl py-1 text-xs text-zinc-200"
                          >
                            <div className="px-2 py-0.5 text-[10px] font-medium text-zinc-500 border-b border-zinc-800">
                              Font Size (px)
                            </div>
                            {[12, 13, 14, 15, 16, 18, 20, 22, 24].map((sz) => (
                              <button
                                key={sz}
                                type="button"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => {
                                  onUpdateConfig({ ...config, fontSizePx: sz });
                                  setFontSizeDraft(String(sz));
                                  setShowFontSizeMenu(false);
                                }}
                                className={`w-full px-2.5 py-1 text-left font-mono text-[11px] flex items-center justify-between hover:bg-zinc-800 ${
                                  (config.fontSizePx || 16) === sz
                                    ? 'text-indigo-300 font-semibold bg-zinc-800/60'
                                    : 'text-zinc-200'
                                }`}
                              >
                                <span>{sz}px</span>
                                {(config.fontSizePx || 16) === sz && (
                                  <span className="text-[10px]">✓</span>
                                )}
                              </button>
                            ))}
                          </div>
                        </>
                      )}
                      <button
                        title="Increase Font Size"
                        onClick={() =>
                          onUpdateConfig({
                            ...config,
                            fontSizePx: Math.min(
                              24,
                              (config.fontSizePx || 16) + 1
                            ),
                          })
                        }
                        className="px-1.5 py-0.5 hover:bg-zinc-700 text-zinc-300 font-mono text-[11px]"
                      >
                        A+
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <div className="flex items-center bg-zinc-950 border border-zinc-800 rounded p-0.5 h-6">
                      <button
                        title="Bold — Ctrl+B"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => handleInlineFormat('**')}
                        className="p-1 rounded hover:bg-zinc-800 text-zinc-300 hover:text-white"
                      >
                        <Bold className="w-3 h-3" />
                      </button>
                      <button
                        title="Italic — Ctrl+I"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => handleInlineFormat('*')}
                        className="p-1 rounded hover:bg-zinc-800 text-zinc-300 hover:text-white"
                      >
                        <Italic className="w-3 h-3" />
                      </button>
                      <button
                        title="Underline — Ctrl+U"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => handleInlineFormat('__')}
                        className="p-1 rounded hover:bg-zinc-800 text-zinc-300 hover:text-white"
                      >
                        <Underline className="w-3 h-3" />
                      </button>
                      <button
                        title="Strikethrough — Ctrl+Shift+X"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => handleInlineFormat('~~')}
                        className="p-1 rounded hover:bg-zinc-800 text-zinc-300 hover:text-white"
                      >
                        <Strikethrough className="w-3 h-3" />
                      </button>
                      <button
                        title="Overline — Ctrl+Shift+O"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => handleInlineFormat('^^')}
                        className="px-1.5 py-0.5 rounded hover:bg-zinc-800 text-zinc-300 hover:text-white text-xs font-medium leading-none flex items-center justify-center"
                      >
                        <span style={{ textDecoration: 'overline' }}>O</span>
                      </button>
                    </div>

                    <button
                      title="Smart Typography: Curly book quotes, em-dash (—), en-dash (–), ellipsis (…)"
                      onClick={() =>
                        onUpdateConfig({
                          ...config,
                          smartTypography: !smartTypographyEnabled,
                        })
                      }
                      className={`flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] h-6 transition ${
                        smartTypographyEnabled
                          ? 'bg-sky-950/60 border-sky-500 text-sky-200 font-medium'
                          : 'bg-zinc-800 border-zinc-700 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <Quote className="w-3 h-3" />
                      <span>Smart</span>
                    </button>
                  </div>

                  <div className="w-full text-[9.5px] text-center text-zinc-500 font-medium uppercase tracking-wider select-none">
                    Font
                  </div>
                </div>

                <div className="w-px bg-zinc-800 self-stretch my-1 shrink-0" />

                {/* Group: Paragraph Role & Micro-Tags */}
                <div className="flex flex-col justify-between items-center shrink-0 px-1.5 h-full">
                  <div className="flex items-center gap-1 my-auto">
                    {TAG_DEFINITIONS.map((tag) => {
                      const isCurrent =
                        !activeSelection && focusedBlock?.type === tag.type;
                      return (
                        <button
                          key={tag.type}
                          title={`Format active block as ${tag.label}`}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => applyMicroTag(tag.type)}
                          className={`flex flex-col items-center justify-center px-2 py-1 min-w-[46px] h-[50px] rounded border transition text-center gap-0.5 group ${
                            isCurrent
                              ? `${tag.pillClass} font-semibold ring-1 ring-indigo-400 shadow-sm`
                              : 'bg-zinc-800/80 border-zinc-700/80 text-zinc-300 hover:bg-zinc-700 hover:text-white'
                          }`}
                        >
                          <span className="flex items-center justify-center">{renderTagIcon(tag.type)}</span>
                          <span className="text-[10px] leading-tight font-medium whitespace-nowrap">
                            {tag.shortLabel}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="w-full text-[9.5px] text-center text-zinc-500 font-medium uppercase tracking-wider select-none">
                    Paragraph Role
                  </div>
                </div>

                {focusedBlock && (
                  <>
                    <div className="w-px bg-zinc-800 self-stretch my-1 shrink-0" />

                    {/* Group: Paragraph Metadata (POV, Tension, Margin Note) */}
                    <div className="flex flex-col justify-between items-start shrink-0 px-1.5 h-full">
                      <div className="flex items-center gap-1.5">
                        <div className="flex items-center gap-1 bg-zinc-950 border border-zinc-800 rounded px-1.5 py-0.5 h-6">
                          <User className="w-3 h-3 text-zinc-400" />
                          <select
                            title="Block POV Character"
                            value={focusedBlock.povCharacterId || ''}
                            onChange={(e) =>
                              updateFocusedMetadata({
                                povCharacterId: e.target.value || undefined,
                              })
                            }
                            className="bg-transparent text-zinc-200 focus:outline-none text-[11px]"
                          >
                            <option value="" className="bg-zinc-900">
                              No POV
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

                        <div className="flex items-center gap-0.5 bg-zinc-950 border border-zinc-800 rounded px-1.5 py-0.5 h-6">
                          <Flame className="w-3 h-3 text-orange-400 mr-0.5" />
                          {[1, 2, 3, 4, 5].map((lvl) => (
                            <button
                              key={lvl}
                              title={`Scene Tension Level ${lvl}`}
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={() =>
                                updateFocusedMetadata({ tension: lvl })
                              }
                              className={`w-3.5 h-4 rounded text-[10px] font-mono leading-none ${
                                focusedBlock.tension >= lvl
                                  ? 'bg-orange-500 text-zinc-950 font-bold'
                                  : 'bg-zinc-800 text-zinc-500'
                              }`}
                            >
                              {lvl}
                            </button>
                          ))}
                        </div>
                      </div>

                      <input
                        type="text"
                        value={focusedBlock.note || ''}
                        onChange={(e) =>
                          updateFocusedMetadata({ note: e.target.value })
                        }
                        placeholder="Margin note for active paragraph..."
                        className="bg-zinc-950 border border-zinc-800 rounded px-2 py-0.5 text-[11px] text-zinc-300 w-56 h-6 focus:outline-none focus:border-indigo-500"
                      />

                      <div className="w-full text-[9.5px] text-center text-zinc-500 font-medium uppercase tracking-wider select-none">
                        Metadata
                      </div>
                    </div>
                  </>
                )}
              </>
            )}

            {/* INSERT TAB */}
            {activeRibbonTab === 'insert' && (
              <>
                {/* Group: Pages & Breaks */}
                <div className="flex flex-col justify-between items-center shrink-0 px-1.5 h-full">
                  <div className="flex items-center gap-1.5 my-auto">
                    <button
                      title="Insert Scene Break Ornament"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={handleInsertSceneBreakBlock}
                      className="flex flex-col items-center justify-center px-2 py-1 min-w-[54px] h-[50px] rounded border border-indigo-500/60 bg-indigo-950/60 hover:bg-indigo-900/60 text-indigo-200 transition text-center gap-0.5"
                    >
                      <span className="font-serif text-sm font-bold text-amber-300">
                        {activeOrnamentGlyph}
                      </span>
                      <span className="text-[10px] leading-tight font-medium">
                        + Break
                      </span>
                    </button>

                    <div className="flex flex-col gap-1">
                      <select
                        title="Active Scene Break Ornament Style"
                        value={activeOrnamentId}
                        onChange={(e) =>
                          handleChangeSceneBreakOrnament(
                            e.target.value as SceneBreakOrnamentId
                          )
                        }
                        className="bg-zinc-800 border border-zinc-700 rounded px-2 py-0.5 text-zinc-200 font-serif text-[11px] h-6"
                      >
                        {(
                          Object.entries(SCENE_BREAK_ORNAMENTS) as [
                            SceneBreakOrnamentId,
                            { label: string; glyph: string },
                          ][]
                        ).map(([id, spec]) => (
                          <option key={id} value={id}>
                            {spec.glyph} — {spec.label}
                          </option>
                        ))}
                      </select>

                      <button
                        title="Insert Opening Epigraph Quote"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => applyMicroTag('epigraph')}
                        className="flex items-center justify-center gap-1 px-2 py-0.5 rounded border bg-zinc-800 border-zinc-700 text-zinc-200 text-[11px] h-6 hover:bg-zinc-700"
                      >
                        <Quote className="w-3 h-3 text-amber-300" />
                        <span>Epigraph</span>
                      </button>
                    </div>
                  </div>
                  <div className="w-full text-[9.5px] text-center text-zinc-500 font-medium uppercase tracking-wider select-none">
                    Pages &amp; Breaks
                  </div>
                </div>

                <div className="w-px bg-zinc-800 self-stretch my-1 shrink-0" />

                {/* Group: Illustrations */}
                <div className="flex flex-col justify-between items-center shrink-0 px-1.5 h-full">
                  <div className="flex items-center gap-1.5 my-auto">
                    <button
                      title="Attach Image (.png, .jpg, .webp, .svg) with text-wrap"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => attachmentFileInputRef.current?.click()}
                      className="flex flex-col items-center justify-center px-2 py-1 min-w-[50px] h-[50px] rounded border border-indigo-500/70 bg-indigo-950/70 hover:bg-indigo-900/80 text-indigo-200 transition text-center gap-0.5"
                    >
                      <ImagePlus className="w-4 h-4 text-indigo-400" />
                      <span className="text-[10px] leading-tight font-medium">
                        Picture
                      </span>
                    </button>

                    <button
                      title="Insert sample transparent PNG car to test contour wrap"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={handleInsertSampleCarAttachment}
                      className="flex flex-col items-center justify-center px-2 py-1 min-w-[54px] h-[50px] rounded border border-amber-500/60 bg-amber-950/60 hover:bg-amber-900/70 text-amber-200 transition text-center gap-0.5"
                    >
                      <Sparkles className="w-4 h-4 text-amber-400" />
                      <span className="text-[10px] leading-tight font-medium">
                        Sample PNG
                      </span>
                    </button>

                    {sceneAttachments.length > 0 && (
                      <div className="flex items-center gap-1 bg-zinc-950 border border-zinc-800 rounded px-2 py-1 h-6 self-center">
                        <Layers className="w-3 h-3 text-indigo-400" />
                        <select
                          title="Select page image attachment"
                          value={selectedAttachmentId || ''}
                          onChange={(e) =>
                            setSelectedAttachmentId(e.target.value || null)
                          }
                          className="bg-transparent text-zinc-200 focus:outline-none text-[11px]"
                        >
                          <option value="" className="bg-zinc-900">
                            Attachments ({sceneAttachments.length})…
                          </option>
                          {sceneAttachments.map((att, idx) => (
                            <option
                              key={att.id}
                              value={att.id}
                              className="bg-zinc-900"
                            >
                              #{idx + 1} {att.name} (P.{att.pageNumber})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                  <div className="w-full text-[9.5px] text-center text-zinc-500 font-medium uppercase tracking-wider select-none">
                    Illustrations
                  </div>
                </div>

                <div className="w-px bg-zinc-800 self-stretch my-1 shrink-0" />

                {/* Group: Story Bible Mentions */}
                <div className="flex flex-col justify-between items-center shrink-0 px-1.5 h-full">
                  <div className="flex items-center gap-1 my-auto">
                    {bible.slice(0, 4).map((entry) => (
                      <button
                        key={entry.id}
                        title={`Insert "${entry.name}" (${entry.category}) at cursor`}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => insertBibleEntityNameAtCursor(entry)}
                        style={{ borderColor: entry.color }}
                        className="px-2 py-1 rounded bg-zinc-950 hover:bg-zinc-800 border text-[11px] text-zinc-200 flex items-center gap-1 whitespace-nowrap h-7"
                      >
                        <span
                          style={{ backgroundColor: entry.color }}
                          className="w-1.5 h-1.5 rounded-full"
                        />
                        <span className="truncate max-w-[80px]">{entry.name}</span>
                      </button>
                    ))}
                    <span className="text-[10px] font-mono text-zinc-500 ml-0.5">
                      @ / #
                    </span>
                  </div>
                  <div className="w-full text-[9.5px] text-center text-zinc-500 font-medium uppercase tracking-wider select-none">
                    Story Codex
                  </div>
                </div>

                <div className="w-px bg-zinc-800 self-stretch my-1 shrink-0" />

                {/* Group: Symbols & Polish */}
                <div className="flex flex-col justify-between items-center shrink-0 px-1.5 h-full">
                  <div className="flex items-center gap-1.5 my-auto">
                    <button
                      title="Open Literary Symbols & Novel Typography Window"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={(e) => openOrToggleSymbolPalette(e.currentTarget)}
                      className="flex flex-col items-center justify-center px-2 py-1 min-w-[50px] h-[50px] rounded border border-zinc-700 bg-zinc-800 hover:bg-zinc-700 text-zinc-100 transition text-center gap-0.5"
                    >
                      <span className="font-serif text-base text-amber-300 font-bold leading-none">
                        Ω
                      </span>
                      <span className="text-[10px] leading-tight font-medium">
                        Symbols…
                      </span>
                    </button>

                    <button
                      title="Polish Scene Typography (Smart Quotes, Em-Dashes, Ellipsis)"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={handlePolishSceneTypography}
                      className="flex flex-col items-center justify-center px-2 py-1 min-w-[50px] h-[50px] rounded border border-emerald-600/70 bg-emerald-950/70 hover:bg-emerald-900/80 text-emerald-200 transition text-center gap-0.5"
                    >
                      <Sparkles className="w-4 h-4 text-emerald-400" />
                      <span className="text-[10px] leading-tight font-medium">
                        Polish
                      </span>
                    </button>
                  </div>
                  <div className="w-full text-[9.5px] text-center text-zinc-500 font-medium uppercase tracking-wider select-none">
                    Symbols &amp; Polish
                  </div>
                </div>
              </>
            )}

            {/* LAYOUT TAB */}
            {activeRibbonTab === 'layout' && (
              <>
                {/* Group: Page Setup (Views & Size) */}
                <div className="flex flex-col justify-between items-center shrink-0 px-1.5 h-full">
                  <div className="flex items-center gap-1.5 my-auto">
                    <button
                      title="Single Page Print Stack View"
                      onClick={() => {
                        setLayoutMode('page-stack');
                        onUpdateConfig({ ...config, spreadView: false });
                      }}
                      className={`flex flex-col items-center justify-center px-2 py-1 min-w-[48px] h-[50px] rounded border transition text-center gap-0.5 ${
                        layoutMode === 'page-stack'
                          ? 'bg-indigo-600/25 border-indigo-500 text-indigo-200 font-medium'
                          : 'bg-zinc-800 border-zinc-700 text-zinc-300 hover:text-white'
                      }`}
                    >
                      <FileText className="w-4 h-4" />
                      <span className="text-[10px] leading-tight">1-Page</span>
                    </button>

                    <button
                      title="2-Page Book Spread View"
                      onClick={() => {
                        setLayoutMode('spread');
                        onUpdateConfig({ ...config, spreadView: true });
                      }}
                      className={`flex flex-col items-center justify-center px-2 py-1 min-w-[48px] h-[50px] rounded border transition text-center gap-0.5 ${
                        layoutMode === 'spread'
                          ? 'bg-indigo-600/25 border-indigo-500 text-indigo-200 font-medium'
                          : 'bg-zinc-800 border-zinc-700 text-zinc-300 hover:text-white'
                      }`}
                    >
                      <Columns className="w-4 h-4" />
                      <span className="text-[10px] leading-tight">Spread</span>
                    </button>

                    <button
                      title="Continuous Flow Sheet Mode"
                      onClick={() => setLayoutMode('continuous')}
                      className={`flex flex-col items-center justify-center px-2 py-1 min-w-[48px] h-[50px] rounded border transition text-center gap-0.5 ${
                        layoutMode === 'continuous'
                          ? 'bg-indigo-600/25 border-indigo-500 text-indigo-200 font-medium'
                          : 'bg-zinc-800 border-zinc-700 text-zinc-300 hover:text-white'
                      }`}
                    >
                      <BookOpen className="w-4 h-4" />
                      <span className="text-[10px] leading-tight">Flow</span>
                    </button>

                    <div className="flex flex-col gap-1">
                      <select
                        title="Book Trim Size"
                        value={config.trimSize}
                        onChange={(e) =>
                          onUpdateConfig({
                            ...config,
                            trimSize: e.target.value as TrimSizeId,
                          })
                        }
                        className="bg-zinc-800 border border-zinc-700 rounded px-2 py-0.5 text-zinc-200 text-[11px] h-6"
                      >
                        {Object.entries(TRIM_SPECS).map(([id, spec]) => (
                          <option key={id} value={id}>
                            {spec.label}
                          </option>
                        ))}
                      </select>

                      <button
                        title="Toggle Inner Binding Gutter Margin"
                        onClick={() =>
                          onUpdateConfig({
                            ...config,
                            showBindingGutter: !config.showBindingGutter,
                          })
                        }
                        className={`px-2 py-0.5 rounded border text-[11px] h-6 ${
                          config.showBindingGutter
                            ? 'bg-indigo-950/60 border-indigo-500 text-indigo-200 font-medium'
                            : 'bg-zinc-800 border-zinc-700 text-zinc-400'
                        }`}
                      >
                        Binding Gutter
                      </button>
                    </div>
                  </div>
                  <div className="w-full text-[9.5px] text-center text-zinc-500 font-medium uppercase tracking-wider select-none">
                    Page Setup
                  </div>
                </div>

                <div className="w-px bg-zinc-800 self-stretch my-1 shrink-0" />

                {/* Group: Paragraph Formatting */}
                <div className="flex flex-col justify-between items-start shrink-0 px-1.5 h-full">
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() =>
                        onUpdateConfig({
                          ...config,
                          firstLineIndent: !config.firstLineIndent,
                        })
                      }
                      className={`px-2.5 py-0.5 rounded border text-[11px] h-6 ${
                        config.firstLineIndent
                          ? 'bg-indigo-950/60 border-indigo-500 text-indigo-200 font-medium'
                          : 'bg-zinc-800 border-zinc-700 text-zinc-400'
                      }`}
                    >
                      1st-Line Indent
                    </button>

                    <button
                      onClick={() =>
                        onUpdateConfig({
                          ...config,
                          dropCapFirstParagraph: !config.dropCapFirstParagraph,
                        })
                      }
                      className={`px-2.5 py-0.5 rounded border text-[11px] h-6 ${
                        config.dropCapFirstParagraph
                          ? 'bg-indigo-950/60 border-indigo-500 text-indigo-200 font-medium'
                          : 'bg-zinc-800 border-zinc-700 text-zinc-400'
                      }`}
                    >
                      Drop Cap
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <select
                      title="Line Spacing (Adjusts fixed-page line count)"
                      value={String(activeLineHeight)}
                      onChange={(e) =>
                        onUpdateConfig({
                          ...config,
                          lineHeight: parseFloat(e.target.value),
                        })
                      }
                      className="bg-zinc-800 border border-zinc-700 rounded px-2 py-0.5 text-zinc-200 font-mono text-[11px] h-6"
                    >
                      <option value="1.45">1.45× Compact</option>
                      <option value="1.72">1.72× Book Standard</option>
                      <option value="2">2.0× Double Spaced</option>
                    </select>
                  </div>

                  <div className="w-full text-[9.5px] text-center text-zinc-500 font-medium uppercase tracking-wider select-none">
                    Paragraph
                  </div>
                </div>

                <div className="w-px bg-zinc-800 self-stretch my-1 shrink-0" />

                {/* Group: Page Background */}
                <div className="flex flex-col justify-between items-start shrink-0 px-1.5 h-full">
                  <div className="flex items-center gap-1.5 my-auto">
                    <div className="flex items-center gap-1 bg-zinc-800 border border-zinc-700 rounded px-2 py-1 h-7">
                      <Palette className="w-3.5 h-3.5 text-amber-400" />
                      <select
                        title="Paper Surface Theme (Warm Paper, Sepia, E-Ink, Midnight Dark)"
                        value={paperThemeId}
                        onChange={(e) =>
                          onUpdateConfig({
                            ...config,
                            paperTheme: e.target.value as PaperThemeId,
                          })
                        }
                        className="bg-transparent text-zinc-200 focus:outline-none text-[11px]"
                      >
                        {Object.entries(PAPER_THEMES).map(([id, t]) => (
                          <option key={id} value={id} className="bg-zinc-900">
                            {t.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <button
                      onClick={() =>
                        onUpdateConfig({
                          ...config,
                          showRunningHeaders: !config.showRunningHeaders,
                        })
                      }
                      className={`px-2 py-1 rounded border text-[11px] h-7 ${
                        config.showRunningHeaders
                          ? 'bg-indigo-950/60 border-indigo-500 text-indigo-200 font-medium'
                          : 'bg-zinc-800 border-zinc-700 text-zinc-400'
                      }`}
                    >
                      Running Headers
                    </button>
                  </div>
                  <div className="w-full text-[9.5px] text-center text-zinc-500 font-medium uppercase tracking-wider select-none">
                    Page Background
                  </div>
                </div>
              </>
            )}

            {/* REVIEW & VIEW TAB */}
            {activeRibbonTab === 'review' && (
              <>
                {/* Group: Proofing & Polish */}
                <div className="flex flex-col justify-between items-center shrink-0 px-1.5 h-full">
                  <div className="flex items-center gap-1.5 my-auto">
                    <button
                      title="Toggle Smart Book Quotes & Dashes"
                      onClick={() =>
                        onUpdateConfig({
                          ...config,
                          smartTypography: !smartTypographyEnabled,
                        })
                      }
                      className={`flex flex-col items-center justify-center px-2 py-1 min-w-[50px] h-[50px] rounded border transition text-center gap-0.5 ${
                        smartTypographyEnabled
                          ? 'bg-sky-950/60 border-sky-500 text-sky-200 font-medium'
                          : 'bg-zinc-800 border-zinc-700 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <Quote className="w-4 h-4 text-sky-400" />
                      <span className="text-[10px] leading-tight">Smart Quotes</span>
                    </button>

                    <button
                      title="Auto-Tag Paragraphs Starting with Quotes as Dialogue"
                      onClick={() => setAutoDetectDialogue((prev) => !prev)}
                      className={`flex flex-col items-center justify-center px-2 py-1 min-w-[50px] h-[50px] rounded border transition text-center gap-0.5 ${
                        autoDetectDialogue
                          ? 'bg-emerald-950/60 border-emerald-500/70 text-emerald-200 font-medium'
                          : 'bg-zinc-800 border-zinc-700 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <Tag className="w-4 h-4 text-emerald-400" />
                      <span className="text-[10px] leading-tight">Auto-Tag</span>
                    </button>

                    <button
                      title="Toggle Spellcheck"
                      onClick={() =>
                        onUpdateConfig({
                          ...config,
                          spellcheckEnabled: !spellcheckEnabled,
                        })
                      }
                      className={`flex flex-col items-center justify-center px-2 py-1 min-w-[48px] h-[50px] rounded border transition text-center gap-0.5 ${
                        spellcheckEnabled
                          ? 'bg-indigo-950/50 border-indigo-500/60 text-indigo-200 font-medium'
                          : 'bg-zinc-800 border-zinc-700 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <Check className="w-4 h-4 text-indigo-400" />
                      <span className="text-[10px] leading-tight">Spellcheck</span>
                    </button>

                    <button
                      title="Polish Scene Typography"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={handlePolishSceneTypography}
                      className="flex flex-col items-center justify-center px-2 py-1 min-w-[50px] h-[50px] rounded border border-emerald-600/70 bg-emerald-950/70 hover:bg-emerald-900/80 text-emerald-200 transition text-center gap-0.5"
                    >
                      <Sparkles className="w-4 h-4 text-emerald-400" />
                      <span className="text-[10px] leading-tight">Polish</span>
                    </button>
                  </div>
                  <div className="w-full text-[9.5px] text-center text-zinc-500 font-medium uppercase tracking-wider select-none">
                    Proofing
                  </div>
                </div>

                <div className="w-px bg-zinc-800 self-stretch my-1 shrink-0" />

                {/* Group: Focus Modes */}
                <div className="flex flex-col justify-between items-center shrink-0 px-1.5 h-full">
                  <div className="flex items-center gap-1.5 my-auto">
                    <button
                      title="Typewriter Scroll: Keeps active paragraph vertically centered"
                      onClick={() =>
                        onUpdateConfig({
                          ...config,
                          typewriterScrolling: !typewriterScrolling,
                        })
                      }
                      className={`flex flex-col items-center justify-center px-2 py-1 min-w-[50px] h-[50px] rounded border transition text-center gap-0.5 ${
                        typewriterScrolling
                          ? 'bg-emerald-950/60 border-emerald-500 text-emerald-200 font-medium'
                          : 'bg-zinc-800 border-zinc-700 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <AlignCenterVertical className="w-4 h-4 text-emerald-400" />
                      <span className="text-[10px] leading-tight">Typewriter</span>
                    </button>

                    <button
                      title="Focus Spotlight: Dims non-active paragraphs"
                      onClick={() =>
                        onUpdateConfig({
                          ...config,
                          focusSpotlight: !focusSpotlight,
                        })
                      }
                      className={`flex flex-col items-center justify-center px-2 py-1 min-w-[50px] h-[50px] rounded border transition text-center gap-0.5 ${
                        focusSpotlight
                          ? 'bg-amber-950/60 border-amber-500 text-amber-200 font-medium'
                          : 'bg-zinc-800 border-zinc-700 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <Eye className="w-4 h-4 text-amber-400" />
                      <span className="text-[10px] leading-tight">Spotlight</span>
                    </button>
                  </div>
                  <div className="w-full text-[9.5px] text-center text-zinc-500 font-medium uppercase tracking-wider select-none">
                    Focus &amp; View
                  </div>
                </div>

                <div className="w-px bg-zinc-800 self-stretch my-1 shrink-0" />

                {/* Group: Gutter & Filters */}
                <div className="flex flex-col justify-between items-start shrink-0 px-1.5 h-full">
                  <div className="flex items-center gap-1.5 my-auto">
                    <label className="flex items-center gap-1 text-zinc-400 text-[11px]">
                      <span>Gutter:</span>
                      <select
                        value={gutterMode}
                        onChange={(e) =>
                          setGutterMode(
                            e.target.value as 'tag' | 'pov' | 'tension' | 'none'
                          )
                        }
                        className="bg-zinc-800 border border-zinc-700 rounded px-2 py-0.5 text-zinc-200 h-6"
                      >
                        <option value="tag">Tag Color</option>
                        <option value="pov">POV Character</option>
                        <option value="tension">Tension (1-5)</option>
                        <option value="none">Hidden</option>
                      </select>
                    </label>

                    <select
                      value={filterTag}
                      onChange={(e) =>
                        setFilterTag(
                          e.target.value as ParagraphBlockType | 'all'
                        )
                      }
                      className="bg-zinc-800 border border-zinc-700 rounded px-2 py-0.5 text-zinc-200 text-[11px] h-6"
                    >
                      <option value="all">Highlight: All</option>
                      {TAG_DEFINITIONS.map((t) => (
                        <option key={t.type} value={t.type}>
                          Only {t.shortLabel}
                        </option>
                      ))}
                    </select>

                    <select
                      value={filterPov}
                      onChange={(e) => setFilterPov(e.target.value)}
                      className="bg-zinc-800 border border-zinc-700 rounded px-2 py-0.5 text-zinc-200 text-[11px] h-6"
                    >
                      <option value="all">All POVs</option>
                      {characters.map((c) => (
                        <option key={c.id} value={c.id}>
                          POV: {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="w-full text-[9.5px] text-center text-zinc-500 font-medium uppercase tracking-wider select-none">
                    Gutter &amp; Filters
                  </div>
                </div>
              </>
            )}

            {/* CONTEXTUAL PICTURE FORMAT TAB */}
            {activeRibbonTab === 'picture' && (
              <>
                {!selectedAttachment ? (
                  <div className="flex items-center gap-2 py-2 text-zinc-300">
                    <span>Select an attachment on the page or pick one here:</span>
                    <select
                      value=""
                      onChange={(e) =>
                        setSelectedAttachmentId(e.target.value || null)
                      }
                      className="bg-zinc-800 border border-zinc-700 rounded px-2 py-1 text-zinc-100 text-xs"
                    >
                      <option value="">Choose attachment…</option>
                      {sceneAttachments.map((att, idx) => (
                        <option key={att.id} value={att.id}>
                          #{idx + 1} {att.name} (P.{att.pageNumber})
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <>
                    {/* Group: Selected Image Info */}
                    <div className="flex flex-col justify-between shrink-0 gap-1">
                      <div className="flex items-center gap-1.5 my-auto">
                        <span className="font-semibold text-indigo-200 truncate max-w-[130px]">
                          {selectedAttachment.name}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                            selectedAttachment.isTransparentPng
                              ? 'bg-emerald-950/80 border border-emerald-500/60 text-emerald-300'
                              : 'bg-zinc-800 border border-zinc-700 text-zinc-400'
                          }`}
                        >
                          {selectedAttachment.isTransparentPng
                            ? 'PNG Alpha'
                            : 'Rect Image'}
                        </span>
                      </div>
                      <div className="text-[10px] text-center text-zinc-500 tracking-wide">
                        Attachment
                      </div>
                    </div>

                    <div className="w-px bg-zinc-800 self-stretch my-0.5 shrink-0" />

                    {/* Group: Wrap & Z-Order */}
                    <div className="flex flex-col justify-between shrink-0 gap-1">
                      <div className="flex items-center gap-1 my-auto bg-zinc-950 border border-zinc-800 rounded p-0.5">
                        {(
                          [
                            {
                              id: 'wrap' as ImageWrapMode,
                              label: 'Wrap Around',
                              hint: 'Wraps text around image contour or border',
                            },
                            {
                              id: 'top-bottom' as ImageWrapMode,
                              label: 'Top & Bottom',
                              hint: 'Text above and below image',
                            },
                            {
                              id: 'behind-text' as ImageWrapMode,
                              label: 'Behind Text',
                              hint: 'Send text forward over the image',
                            },
                            {
                              id: 'in-front' as ImageWrapMode,
                              label: 'In Front of Text',
                              hint: 'Place image above prose; transparent PNG shows text beneath',
                            },
                          ]
                        ).map((m) => (
                          <button
                            key={m.id}
                            title={m.hint}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() =>
                              updateAttachment(selectedAttachment.id, {
                                wrapMode: m.id,
                              })
                            }
                            className={`px-2 py-1 rounded text-[11px] font-medium transition flex items-center gap-1 whitespace-nowrap ${
                              selectedAttachment.wrapMode === m.id
                                ? 'bg-indigo-600 text-white shadow'
                                : 'text-zinc-300 hover:bg-zinc-800 hover:text-white'
                            }`}
                          >
                            {m.id === 'behind-text' && (
                              <ArrowUpToLine className="w-3 h-3 text-emerald-300" />
                            )}
                            {m.id === 'in-front' && (
                              <ArrowDownToLine className="w-3 h-3 text-amber-300" />
                            )}
                            <span>{m.label}</span>
                          </button>
                        ))}
                      </div>
                      <div className="text-[10px] text-center text-zinc-500 tracking-wide">
                        Text Wrap &amp; Z-Order
                      </div>
                    </div>

                    <div className="w-px bg-zinc-800 self-stretch my-0.5 shrink-0" />

                    {/* Group: Picture-to-Picture Layer Order */}
                    <div className="flex flex-col justify-between shrink-0 gap-1">
                      <div className="flex items-center gap-1 my-auto bg-zinc-950 border border-zinc-800 rounded p-0.5">
                        {(
                          [
                            { id: 'front' as const, label: 'To Front', hint: 'Bring picture in front of all other pictures' },
                            { id: 'forward' as const, label: 'Forward', hint: 'Bring picture one layer forward' },
                            { id: 'backward' as const, label: 'Backward', hint: 'Send picture one layer backward' },
                            { id: 'back' as const, label: 'To Back', hint: 'Send picture behind all other pictures' },
                          ]
                        ).map((act) => (
                          <button
                            key={act.id}
                            title={act.hint}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() =>
                              reorderAttachmentLayer(selectedAttachment.id, act.id)
                            }
                            className="px-2 py-1 rounded text-[11px] font-medium text-zinc-300 hover:bg-zinc-800 hover:text-white transition whitespace-nowrap"
                          >
                            {act.label}
                          </button>
                        ))}
                      </div>
                      <div className="text-[10px] text-center text-zinc-500 tracking-wide">
                        Picture Layers
                      </div>
                    </div>

                    {(selectedAttachment.wrapMode === 'wrap' ||
                      selectedAttachment.wrapMode === 'top-bottom') && (
                      <>
                        <div className="w-px bg-zinc-800 self-stretch my-0.5 shrink-0" />

                        {/* Group: Contour & Padding */}
                        <div className="flex flex-col justify-between shrink-0 gap-1">
                          <div className="flex items-center gap-1.5 my-auto">
                            {selectedAttachment.wrapMode === 'wrap' && (
                              <div className="flex items-center gap-1 bg-zinc-950 border border-zinc-800 rounded p-0.5">
                                <button
                                  onMouseDown={(e) => e.preventDefault()}
                                  onClick={() =>
                                    updateAttachment(selectedAttachment.id, {
                                      contourMode:
                                        'alpha-contour' as ImageContourMode,
                                    })
                                  }
                                  className={`px-2 py-0.5 rounded text-[11px] transition ${
                                    selectedAttachment.contourMode ===
                                    'alpha-contour'
                                      ? 'bg-emerald-600 text-white font-semibold'
                                      : 'text-zinc-300 hover:bg-zinc-800'
                                  }`}
                                >
                                  PNG Contour
                                </button>
                                <button
                                  onMouseDown={(e) => e.preventDefault()}
                                  onClick={() =>
                                    updateAttachment(selectedAttachment.id, {
                                      contourMode: 'square' as ImageContourMode,
                                    })
                                  }
                                  className={`px-2 py-0.5 rounded text-[11px] transition ${
                                    selectedAttachment.contourMode === 'square'
                                      ? 'bg-indigo-600 text-white font-semibold'
                                      : 'text-zinc-300 hover:bg-zinc-800'
                                  }`}
                                >
                                  Straight Border
                                </button>
                              </div>
                            )}

                            <div className="flex items-center gap-1 bg-zinc-950 border border-zinc-800 rounded px-2 py-0.5">
                              <span className="text-[10px] font-mono text-indigo-300">
                                Pad:
                              </span>
                              <input
                                type="range"
                                min={0}
                                max={40}
                                step={1}
                                value={
                                  selectedAttachment.paddingPx ??
                                  DEFAULT_IMAGE_WRAP_PADDING_PX
                                }
                                onChange={(e) =>
                                  updateAttachment(selectedAttachment.id, {
                                    paddingPx: parseInt(e.target.value, 10),
                                  })
                                }
                                className="w-16 accent-indigo-500 cursor-pointer"
                              />
                              <span className="font-mono text-[10px] text-amber-300 w-7 text-right">
                                {selectedAttachment.paddingPx ??
                                  DEFAULT_IMAGE_WRAP_PADDING_PX}
                                px
                              </span>
                              <button
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() =>
                                  updateAttachment(selectedAttachment.id, {
                                    paddingPx: DEFAULT_IMAGE_WRAP_PADDING_PX,
                                  })
                                }
                                className="text-[10px] font-mono text-zinc-400 hover:text-white underline"
                              >
                                Reset
                              </button>
                            </div>
                          </div>
                          <div className="text-[10px] text-center text-zinc-500 tracking-wide">
                            Contour &amp; Padding
                          </div>
                        </div>
                      </>
                    )}

                    <div className="w-px bg-zinc-800 self-stretch my-0.5 shrink-0" />

                    {/* Group: Position & Style */}
                    <div className="flex flex-col justify-between shrink-0 gap-1">
                      <div className="flex items-center gap-1.5 my-auto">
                        <div className="flex items-center gap-0.5 bg-zinc-950 border border-zinc-800 rounded p-0.5">
                          <button
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() =>
                              updateAttachment(selectedAttachment.id, { x: 0 })
                            }
                            className="px-1.5 py-0.5 rounded hover:bg-zinc-800 text-[10px] font-mono text-zinc-300"
                          >
                            Left
                          </button>
                          <button
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() =>
                              updateAttachment(selectedAttachment.id, {
                                x: Math.max(
                                  0,
                                  Math.round(
                                    (pageContentWidthPx -
                                      selectedAttachment.width) /
                                      2
                                  )
                                ),
                              })
                            }
                            className="px-1.5 py-0.5 rounded hover:bg-zinc-800 text-[10px] font-mono text-amber-300 font-semibold"
                          >
                            Center
                          </button>
                          <button
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() =>
                              updateAttachment(selectedAttachment.id, {
                                x: Math.max(
                                  0,
                                  pageContentWidthPx - selectedAttachment.width
                                ),
                              })
                            }
                            className="px-1.5 py-0.5 rounded hover:bg-zinc-800 text-[10px] font-mono text-zinc-300"
                          >
                            Right
                          </button>
                        </div>

                        <select
                          value={selectedAttachment.pageNumber}
                          onChange={(e) =>
                            updateAttachment(selectedAttachment.id, {
                              pageNumber: parseInt(e.target.value, 10) || 1,
                            })
                          }
                          className="bg-zinc-950 border border-zinc-800 rounded px-1.5 py-0.5 text-zinc-200 text-[11px] font-mono"
                        >
                          {pages.map((p) => (
                            <option
                              key={p.pageNumber}
                              value={p.pageNumber}
                              className="bg-zinc-900"
                            >
                              P.{p.pageNumber}
                            </option>
                          ))}
                        </select>

                        <div className="flex items-center gap-1 bg-zinc-950 border border-zinc-800 rounded px-1.5 py-0.5">
                          <span className="text-[10px] font-mono text-zinc-400">
                            α:
                          </span>
                          <input
                            type="range"
                            min={0.15}
                            max={1}
                            step={0.05}
                            value={selectedAttachment.opacity ?? 1}
                            onChange={(e) =>
                              updateAttachment(selectedAttachment.id, {
                                opacity: parseFloat(e.target.value),
                              })
                            }
                            className="w-12 accent-indigo-500 cursor-pointer"
                          />
                        </div>

                        <button
                          title="Delete image attachment"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => deleteAttachment(selectedAttachment.id)}
                          className="px-2 py-0.5 rounded bg-rose-950/80 hover:bg-rose-900 border border-rose-600/60 text-rose-200 text-[11px] flex items-center gap-1"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Remove</span>
                        </button>
                        <button
                          onClick={() => setSelectedAttachmentId(null)}
                          className="px-2 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-[11px]"
                        >
                          Done
                        </button>
                      </div>
                      <div className="text-[10px] text-center text-zinc-500 tracking-wide">
                        Arrange &amp; Style
                      </div>
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        )}

        {/* Inline Phrase Revision Note Composer Strip (only shown when user clicks Note on activeSelection) */}
        {activeSelection && showRevisionNoteInput && (
          <div className="px-4 py-1.5 bg-amber-950/70 border-t border-amber-700/60 flex items-center gap-2 text-xs">
            <MessageSquarePlus className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="text-amber-200">
              Revision note on &ldquo;{activeSelection.selectedText.slice(0, 32)}
              &rdquo;:
            </span>
            <input
              type="text"
              autoFocus
              value={revisionNoteDraft}
              onChange={(e) => setRevisionNoteDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddInlineComment();
                }
              }}
              placeholder="Write revision note for this phrase..."
              className="bg-zinc-950 border border-amber-500 rounded px-2 py-0.5 text-xs text-zinc-100 flex-1 max-w-md focus:outline-none"
            />
            <button
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleAddInlineComment}
              className="px-2.5 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
            >
              Save Note
            </button>
            <button
              onClick={() => setShowRevisionNoteInput(false)}
              className="text-zinc-400 hover:text-white px-1"
            >
              Cancel
            </button>
          </div>
        )}
      </div>
      )}

      {/* HELPER BANNER FOR @CHARACTER / #LOCATION INLINE MENTION AUTOCOMPLETE */}
      {mentionQuery && matchingMentionEntries.length > 0 && (
        <div className="bg-indigo-950/90 border-b border-indigo-500/70 px-4 py-1.5 text-xs text-indigo-100 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono text-[11px] text-indigo-300">
              Insert Story Bible Mention ({mentionQuery.triggerChar}
              {mentionQuery.query}):
            </span>
            {matchingMentionEntries.map((entry) => (
              <button
                key={entry.id}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => insertMentionEntity(entry)}
                style={{ borderColor: entry.color }}
                className="px-2 py-0.5 rounded bg-zinc-900 hover:bg-zinc-800 border text-zinc-100 flex items-center gap-1 font-medium"
              >
                <span
                  style={{ backgroundColor: entry.color }}
                  className="w-2 h-2 rounded-full"
                />
                <span>{entry.name}</span>
                <span className="text-[10px] font-mono text-zinc-400">
                  ({entry.category})
                </span>
              </button>
            ))}
          </div>
          <button
            onClick={() => setMentionQuery(null)}
            className="text-[10px] font-mono text-indigo-300 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* VIEWPORT-CLAMPED FIXED SYMBOL & ORNAMENT POPOVER WINDOW */}
      {showSymbolPalette && (
        <>
          <div
            className="fixed inset-0 z-40"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setShowSymbolPalette(false)}
          />
          <div
            onMouseDown={(e) => e.preventDefault()}
            style={{
              top: `${symbolPopoverCoords.top}px`,
              left: `${symbolPopoverCoords.left}px`,
            }}
            className="fixed z-50 w-96 max-w-[calc(100vw-32px)] max-h-[calc(100vh-80px)] overflow-y-auto toolbar-blue-scrollbar bg-zinc-900 border border-zinc-700 rounded-lg shadow-2xl p-3 space-y-3 text-xs text-zinc-200"
          >
            <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
              <div>
                <div className="font-semibold text-zinc-100 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  Novel Typography &amp; Literary Symbols
                </div>
                <div className="text-[10px] text-zinc-400">
                  Click any glyph to insert at caret (or wrap highlighted words)
                </div>
              </div>
              <button
                onClick={() => setShowSymbolPalette(false)}
                className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-white text-[10px]"
              >
                Close
              </button>
            </div>

            {/* Symbol Grid */}
            <div className="grid grid-cols-3 gap-1.5">
              {LITERARY_SYMBOLS_CATALOG.map((item) => (
                <button
                  key={item.id}
                  title={`${item.label}: ${item.usage} (${item.shortcutHint})`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleInsertLiterarySymbol(item)}
                  className="flex items-center justify-between px-2 py-1.5 rounded bg-zinc-950 hover:bg-indigo-950/60 border border-zinc-800 hover:border-indigo-500/70 transition text-left group"
                >
                  <div>
                    <div className="text-[11px] font-medium text-zinc-200 group-hover:text-indigo-200 truncate">
                      {item.label}
                    </div>
                    <div className="text-[9px] font-mono text-zinc-500">
                      {item.shortcutHint}
                    </div>
                  </div>
                  <span className="text-base font-serif font-semibold text-amber-300 ml-1.5 shrink-0">
                    {item.symbol}
                  </span>
                </button>
              ))}
            </div>

            {/* Scene Break Ornament (Dinkus) Picker */}
            <div className="pt-2 border-t border-zinc-800 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono uppercase text-zinc-400">
                  Scene Break Ornament (Dinkus):
                </span>
                <button
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={handleInsertSceneBreakBlock}
                  className="px-2 py-0.5 rounded bg-indigo-600/30 hover:bg-indigo-600/50 border border-indigo-500/60 text-indigo-200 text-[10px] font-medium"
                >
                  + Insert Break ({activeOrnamentGlyph})
                </button>
              </div>
              <div className="grid grid-cols-3 gap-1">
                {(
                  Object.entries(SCENE_BREAK_ORNAMENTS) as [
                    SceneBreakOrnamentId,
                    { label: string; glyph: string },
                  ][]
                ).map(([id, spec]) => (
                  <button
                    key={id}
                    title={spec.label}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleChangeSceneBreakOrnament(id)}
                    className={`px-2 py-1 rounded border text-center font-serif text-xs transition ${
                      activeOrnamentId === id
                        ? 'bg-indigo-600/25 border-indigo-400 text-indigo-200 font-semibold'
                        : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {spec.glyph}
                  </button>
                ))}
              </div>
            </div>

            {/* Retroactive One-Click Scene Typography Polish */}
            <div className="pt-2 border-t border-zinc-800 flex items-center justify-between gap-2">
              <button
                onMouseDown={(e) => e.preventDefault()}
                onClick={handlePolishSceneTypography}
                className="w-full py-1.5 px-3 rounded bg-emerald-950/80 hover:bg-emerald-900 border border-emerald-600/70 text-emerald-200 font-medium flex items-center justify-center gap-1.5 transition"
              >
                <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                <span>Polish Entire Scene Typography</span>
              </button>
            </div>

            {polishSuccessNotice && (
              <div className="text-center text-[11px] font-mono text-emerald-300 bg-emerald-950/40 border border-emerald-800/60 rounded py-1">
                ✓ {polishSuccessNotice}
              </div>
            )}

            {/* Smart Typing Quick Reference */}
            <div className="text-[10px] text-zinc-400 bg-zinc-950 border border-zinc-800/80 rounded p-2 space-y-0.5 font-mono">
              <div className="text-zinc-300 font-semibold mb-0.5">
                Live Smart-Typing Triggers:
              </div>
              <div>
                • <strong>--</strong> or <strong>Alt+-</strong> → Em-dash (<strong>—</strong>) · <strong>----</strong> → 2-Em (<strong>⸺</strong>)
              </div>
              <div>
                • <strong>1914--1918</strong> or <strong>Alt+Shift+-</strong> → En-dash (<strong>1914–1918</strong>)
              </div>
              <div>
                • <strong>...</strong> or <strong>Alt+.</strong> → Ellipsis (<strong>…</strong>) · <strong>&lt;&lt; &gt;&gt;</strong> → Guillemets (<strong>« »</strong>)
              </div>
              <div>
                • <strong>&apos;tis / &apos;twas / &apos;em / &apos;90s</strong> → Book apostrophe (<strong>’tis / ’90s</strong>)
              </div>
              <div>
                • <strong>&ldquo;Wait—&rdquo;</strong> vs <strong>He froze—&ldquo;Run!&rdquo;</strong> → Smart open/close quotes
              </div>
            </div>
          </div>
        </>
      )}

      {/* FLOATING STORY BIBLE LORE CARD POPOVER */}
      {inspectedBibleEntry && (
        <div className="fixed right-6 top-24 z-50 w-80 max-w-[calc(100vw-24px)] bg-zinc-900 border border-zinc-700 rounded-md shadow-2xl p-3 space-y-1.5 text-xs">
          <div className="flex items-center justify-between border-b border-zinc-800 pb-1">
            <div className="flex items-center gap-1.5">
              <span
                style={{ backgroundColor: inspectedBibleEntry.color }}
                className="w-2.5 h-2.5 rounded-full"
              />
              <span className="font-semibold text-zinc-100">
                {inspectedBibleEntry.name}
              </span>
            </div>
            <button
              onClick={() => setInspectedBibleEntry(null)}
              className="text-[10px] font-mono text-zinc-400 hover:text-white"
            >
              Close ×
            </button>
          </div>
          <div className="text-[10px] font-mono text-indigo-300">
            {inspectedBibleEntry.category} · {inspectedBibleEntry.roleOrTag}
          </div>
          <p className="text-zinc-300 leading-relaxed">
            {inspectedBibleEntry.description}
          </p>
        </div>
      )}

      {/* MAIN SCROLLABLE PAGE WORKSPACE (FIXED PHYSICAL PAGE SIZES, MULTI-PAGE BLOCK SLICING) */}
      <div
        ref={pageScrollRef}
        className="flex-1 min-h-0 min-w-0 overflow-auto pt-8 pb-16 px-6 bg-zinc-950 toolbar-blue-scrollbar"
      >
        <div
          style={{ zoom: pageZoom }}
          className="w-fit min-w-full flex flex-col items-center gap-8"
        >
        {spreads.map((spread, spreadIdx) => (
          <div
            key={spreadIdx}
            className="flex flex-nowrap justify-center items-stretch shadow-2xl shrink-0"
          >
            {spread.map((page) => {
              const isVerso = page.side === 'verso';
              const horizontalPadding =
                layoutMode === 'spread' && config.showBindingGutter
                  ? 'pl-16 pr-14'
                  : 'pl-[72px] pr-[48px]';

              const pageAttachments = sceneAttachments
                .map((a, idx) => ({ a, idx }))
                .filter(({ a }) => a.pageNumber === page.pageNumber)
                .sort(
                  (x, y) =>
                    (x.a.layerOrder ?? x.idx) - (y.a.layerOrder ?? y.idx)
                )
                .map(({ a }) => a);
              const behindTextAttachments = pageAttachments.filter(
                (a) => a.wrapMode === 'behind-text'
              );
              const foregroundAndWrappedAttachments = pageAttachments.filter(
                (a) => a.wrapMode !== 'behind-text'
              );

              return (
                <div
                  key={page.pageNumber}
                  onMouseDown={(e) => {
                    if (
                      selectedAttachmentId &&
                      !(e.target as HTMLElement).closest(
                        '[data-page-attachment="true"]'
                      )
                    ) {
                      setSelectedAttachmentId(null);
                    }
                  }}
                  style={{
                    width:
                      layoutMode === 'continuous'
                        ? '740px'
                        : `${trimSpec.widthPx}px`,
                    // STRICT FIXED HEIGHT IN PAGE MODES SO PAGES NEVER ELONGATE!
                    height:
                      layoutMode === 'continuous'
                        ? undefined
                        : `${trimSpec.heightPx}px`,
                    minHeight:
                      layoutMode === 'continuous' ? '880px' : undefined,
                  }}
                  data-paper-sheet="true"
                  className={`relative flex flex-col justify-between py-10 ${horizontalPadding} transition-colors border overflow-hidden ${themeSpec.sheetClasses}`}
                >
                  {/* Center Book Spine Shadow in 2-Page Spread Mode */}
                  {layoutMode === 'spread' && config.showBindingGutter && (
                    <div
                      className={`pointer-events-none absolute top-0 bottom-0 w-6 ${
                        isVerso
                          ? 'right-0 bg-gradient-to-l from-black/15 to-transparent'
                          : 'left-0 bg-gradient-to-r from-black/15 to-transparent'
                      }`}
                    />
                  )}

                  {/* Top Running Header + Page Body (min-h-0 keeps the page footer pinned and never pushed off-sheet) */}
                  <div className="flex-1 min-h-0 overflow-visible flex flex-col">
                    {config.showRunningHeaders && (
                      <div
                        className={`select-none flex items-center justify-between text-[10px] uppercase tracking-[0.22em] border-b pb-2 mb-5 font-serif shrink-0 ${themeSpec.headerClasses}`}
                      >
                        <span>{isVerso ? page.pageNumber : ''}</span>
                        <span>
                          {isVerso
                            ? `${authorName} · ${bookTitle}`
                            : chapter.title}
                        </span>
                        <span>{!isVerso ? page.pageNumber : ''}</span>
                      </div>
                    )}

                    {/* Coordinate-Synced Relative Prose & Attachment Stage */}
                    <div className="relative flex-1">
                      {/* LAYER 1 (z-0..9): BEHIND-TEXT ATTACHMENTS ("Send Text Forward", ordered by layerOrder) */}
                      {behindTextAttachments.map((att, attIdx) => (
                        <div
                          key={att.id}
                          data-page-attachment="true"
                          style={{
                            left: `${att.x}px`,
                            top: `${att.y}px`,
                            width: `${att.width}px`,
                            height: `${att.height}px`,
                            opacity: att.opacity ?? 1,
                            zIndex: attIdx + 1,
                          }}
                          className="absolute pointer-events-none select-none"
                        >
                          <img
                            src={att.dataUrl}
                            alt={att.name}
                            draggable={false}
                            className="w-full h-full object-contain bg-transparent"
                          />
                        </div>
                      ))}

                      {/* LAYER 2 (z-10): PROSE TEXT LAYER (Chapter Title Opener + Contour-Warped Paragraph Slices) */}
                      <div className="relative z-10">
                        {/* Print-Accurate Chapter Opener on Page 1 of Chapter (Scene titles remain in Manuscript Tree only) */}
                        {page.pageNumber === 1 && isChapterOpenerScene && (
                          <div className="text-center mb-6 pt-2">
                            {config.showActLabels && (
                              <div
                                className={`text-[10px] uppercase tracking-[0.25em] font-mono mb-1 ${
                                  paperDark ? 'text-zinc-500' : 'text-stone-500'
                                }`}
                              >
                                Act {chapter.act}
                              </div>
                            )}
                            {onUpdateChapterTitle ? (
                              <input
                                type="text"
                                value={chapter.title}
                                onChange={(e) =>
                                  onUpdateChapterTitle(e.target.value)
                                }
                                className={`w-full text-center bg-transparent text-lg font-serif font-bold uppercase tracking-wide mt-0.5 focus:outline-none border-b border-transparent focus:border-indigo-500 ${themeSpec.titleClasses}`}
                              />
                            ) : (
                              <h2
                                className={`text-lg font-serif font-bold uppercase tracking-wide mt-0.5 ${themeSpec.titleClasses}`}
                              >
                                {chapter.title}
                              </h2>
                            )}
                            <div
                              className={`w-8 h-px mx-auto mt-2 ${themeSpec.ruleClasses}`}
                            />
                          </div>
                        )}

                        {/* Continuous Flowing Slices on the Fixed Page (Virtualized outside ±4 page window on huge scenes) */}
                        {isLargeSceneVirtualized &&
                        Math.abs(page.pageNumber - centerVirtualPage) > 4 ? (
                          <div
                            onClick={() => {
                              setManualActivePage(page.pageNumber);
                              const firstBlk = page.slices[0]?.block;
                              if (firstBlk) {
                                setFocusedBlockId(firstBlk.id);
                              }
                            }}
                            className="cursor-pointer h-full flex flex-col justify-between py-4 px-3 rounded border border-dashed border-stone-400/40 hover:border-indigo-500/60 transition"
                          >
                            <div className="space-y-2 opacity-65">
                              <div className="text-[10px] font-mono uppercase tracking-wider text-indigo-500">
                                8GB RAM Page Windowing · Click to Focus Page{' '}
                                {page.pageNumber}
                              </div>
                              {page.slices.slice(0, 6).map((s) => (
                                <p
                                  key={s.sliceKey}
                                  className="text-xs line-clamp-2 break-words"
                                >
                                  {s.sliceText}
                                </p>
                              ))}
                            </div>
                            <div className="text-[11px] font-mono text-center py-2 rounded bg-indigo-500/10 text-indigo-500 font-semibold">
                              Click to mount interactive DOM for Page{' '}
                              {page.pageNumber} ({page.slices.length} paragraph
                              slices)
                            </div>
                          </div>
                        ) : (
                          <div className={`${fontClass} space-y-1`}>
                            {page.slices.map((slice, itemIdx) => {
                              const isFirstNarrativeOnPageOne =
                                page.pageNumber === 1 &&
                                slice.isStartOfBlock &&
                                itemIdx ===
                                  page.slices.findIndex(
                                    (s) =>
                                      s.block.type !== 'epigraph' &&
                                      s.block.type !== 'scene-break'
                                  );

                              const isDimmed =
                                (focusSpotlight &&
                                  focusedBlockId !== slice.block.id) ||
                                (filterTag !== 'all' &&
                                  slice.block.type !== filterTag) ||
                                (filterPov !== 'all' &&
                                  slice.block.povCharacterId !== filterPov);

                              const povChar = bible.find(
                                (b) => b.id === slice.block.povCharacterId
                              );

                              return (
                                <EditableSliceView
                                  key={slice.sliceKey}
                                  slice={slice}
                                  isFirstNarrativeOnPageOne={
                                    isFirstNarrativeOnPageOne
                                  }
                                  isFocused={focusedBlockId === slice.block.id}
                                  isDimmed={isDimmed}
                                  paperDark={paperDark}
                                  config={config}
                                  gutterMode={gutterMode}
                                  povChar={povChar}
                                  registerSliceRef={registerSliceRef}
                                  onFocusSlice={(blkId) => {
                                    setManualActivePage(page.pageNumber);
                                    setFocusedBlockId(blkId);
                                  }}
                                  onSelectionChange={setActiveSelection}
                                  onSliceTextChange={handleSliceTextChange}
                                  onEnterSplit={handleEnterSplit}
                                  onBackspaceAtStart={handleBackspaceAtStart}
                                  onDeleteAtEnd={handleDeleteAtEnd}
                                  onArrowNavigate={handleArrowNavigate}
                                  onInlineFormat={(s, marker) =>
                                    handleInlineFormat(marker, s)
                                  }
                                  onToggleResolveComment={
                                    handleToggleResolveComment
                                  }
                                  onDeleteComment={handleDeleteComment}
                                  onContextMenuSlice={openTextContextToolbox}
                                />
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {/* LAYER 3 (z-20+): WRAPPED, TOP-BOTTOM & IN-FRONT ATTACHMENTS (layered by layerOrder) */}
                      {foregroundAndWrappedAttachments.map((att, attIdx) => {
                        const useContourHitClip =
                          att.wrapMode === 'wrap' &&
                          att.contourMode === 'alpha-contour' &&
                          att.contourSlices &&
                          att.contourSlices.length > 0 &&
                          selectedAttachmentId !== att.id;

                        return (
                          <div
                            key={att.id}
                            data-page-attachment="true"
                            style={{
                              left: `${att.x}px`,
                              top: `${att.y}px`,
                              width: `${att.width}px`,
                              height: `${att.height}px`,
                              opacity: att.opacity ?? 1,
                              zIndex: 20 + attIdx,
                              clipPath: useContourHitClip
                                ? buildCssClipPolygon(att)
                                : undefined,
                            }}
                            onContextMenu={(e) => openImageContextToolbox(e, att)}
                            onMouseDown={(e) => {
                              if (e.button !== 0) return;
                              e.stopPropagation();
                              (document.activeElement as HTMLElement | null)?.blur?.();
                              setSelectedAttachmentId(att.id);
                              setDraggingAttachment({
                                id: att.id,
                                startX: e.clientX,
                                startY: e.clientY,
                                origX: att.x,
                                origY: att.y,
                              });
                            }}
                            title={`${att.name} (${att.wrapMode}) — Click to select/drag, Right-click for properties & layers`}
                            className="absolute select-none cursor-move bg-transparent group/att"
                          >
                            <img
                              src={att.dataUrl}
                              alt={att.name}
                              draggable={false}
                              className="w-full h-full object-contain bg-transparent pointer-events-none"
                            />
                          </div>
                        );
                      })}

                      {/* LAYER 4 (z-30): INTERACTIVE SELECTION FRAME, CONTOUR HALO & BEHIND-TEXT SELECT BADGES */}
                      {pageAttachments.map((att) => {
                        const isSelected = selectedAttachmentId === att.id;
                        if (!isSelected) {
                          // Render a tiny subtle corner pill for Behind-Text attachments so user can always click to select them
                          if (att.wrapMode === 'behind-text') {
                            return (
                              <button
                                key={`badge-${att.id}`}
                                data-page-attachment="true"
                                style={{
                                  left: `${Math.max(-24, Math.min(pageContentWidthPx - 90, att.x))}px`,
                                  top: `${Math.max(0, Math.min(trimSpec.heightPx - 160, att.y - 18))}px`,
                                }}
                                onMouseDown={(e) => {
                                  if (e.button !== 0) return;
                                  e.stopPropagation();
                                  (document.activeElement as HTMLElement | null)?.blur?.();
                                  setSelectedAttachmentId(att.id);
                                }}
                                onContextMenu={(e) => openImageContextToolbox(e, att)}
                                title="Click to select or Right-click for properties & layers"
                                className="absolute z-40 px-1.5 py-0.5 rounded bg-indigo-950/80 hover:bg-indigo-800 border border-indigo-500/60 text-[9px] font-mono text-indigo-200 shadow"
                              >
                                🖼 {att.name.slice(0, 14)} (Behind Text)
                              </button>
                            );
                          }
                          return null;
                        }

                        const showAlphaPolygon =
                          att.wrapMode === 'wrap' &&
                          att.contourMode === 'alpha-contour' &&
                          att.contourSlices &&
                          att.contourSlices.length > 0;

                        return (
                          <div
                            key={`sel-${att.id}`}
                            data-page-attachment="true"
                            style={{
                              left: `${att.x}px`,
                              top: `${att.y}px`,
                              width: `${att.width}px`,
                              height: `${att.height}px`,
                            }}
                            onContextMenu={(e) => openImageContextToolbox(e, att)}
                            onMouseDown={(e) => {
                              if (e.button !== 0) return;
                              e.stopPropagation();
                              setDraggingAttachment({
                                id: att.id,
                                startX: e.clientX,
                                startY: e.clientY,
                                origX: att.x,
                                origY: att.y,
                              });
                            }}
                            className={`absolute z-40 select-none cursor-move ${
                              showAlphaPolygon
                                ? 'ring-1 ring-emerald-500/50'
                                : 'ring-2 ring-indigo-500'
                            } rounded-sm`}
                          >
                            {/* Visual Alpha-Contour + Padding Halo Preview SVG */}
                            {showAlphaPolygon && (
                              <svg
                                viewBox={`0 0 ${att.width} ${att.height}`}
                                className="absolute inset-0 w-full h-full pointer-events-none overflow-visible"
                              >
                                <polygon
                                  points={buildContourSvgPolygonPoints(att)}
                                  fill="none"
                                  stroke="#10b981"
                                  strokeWidth="1.5"
                                  strokeDasharray="4 3"
                                />
                              </svg>
                            )}

                            {/* Top Floating Label Badge */}
                            <div className="
                              absolute -top-6 left-0 px-2 py-0.5 rounded bg-indigo-950/95 border border-indigo-500/80 text-[10px] font-mono text-indigo-100 whitespace-nowrap flex items-center gap-1.5 shadow-lg pointer-events-none
                            ">
                              <span>
                                {att.wrapMode === 'wrap'
                                  ? att.contourMode === 'alpha-contour'
                                    ? `PNG Contour Wrap (${att.paddingPx}px pad)`
                                    : `Square Border Wrap (${att.paddingPx}px pad)`
                                  : att.wrapMode === 'top-bottom'
                                  ? `Top & Bottom (${att.paddingPx}px pad)`
                                  : att.wrapMode === 'behind-text'
                                  ? 'Behind Text (Text Forward)'
                                  : 'In Front of Text (Transparent Cut-Through)'}
                              </span>
                            </div>

                            {/* Bottom-Right Proportional Resize Handle */}
                            <div
                              title="Drag to resize image proportionally"
                              onMouseDown={(e) => {
                                e.stopPropagation();
                                setResizingAttachment({
                                  id: att.id,
                                  startX: e.clientX,
                                  startY: e.clientY,
                                  origW: att.width,
                                  origH: att.height,
                                  aspectRatio:
                                    att.aspectRatio ||
                                    att.width / Math.max(1, att.height),
                                });
                              }}
                              className="absolute -bottom-2 -right-2 w-4 h-4 rounded-full bg-indigo-500 hover:bg-amber-400 border-2 border-zinc-950 cursor-nwse-resize shadow-md"
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Fixed Page Footer */}
                  <div
                    className={`select-none pt-3 mt-2 border-t flex items-center justify-between text-[10px] font-mono shrink-0 ${
                      paperDark
                        ? 'border-zinc-800 text-zinc-500'
                        : 'border-stone-200 text-stone-400'
                    }`}
                  >
                    <span>
                      {layoutMode === 'continuous'
                        ? 'Continuous Document Flow'
                        : `Page ${page.pageNumber} (${page.side.toUpperCase()}) · Fixed ${trimSpec.label.split(' ')[0]}`}
                    </span>
                    <span>
                      {layoutMode === 'continuous'
                        ? 'Right-click text or images for quick properties'
                        : `Lines: ${Math.ceil(page.usedLines)}/${page.maxLines}`}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        ))}
        </div>
      </div>

      {/* FLOATING RIGHT-CLICK CONTEXT MINI-TOOLBOX (Text / Hovered Word & Images) */}
      {contextToolbox && contextToolbox.kind === 'text' && (() => {
        const liveBlock =
          scene.blocks.find((b) => b.id === contextToolbox.slice.block.id) ||
          contextToolbox.slice.block;
        return (
          <div
            data-context-toolbox="true"
            style={{ left: `${contextToolbox.x}px`, top: `${contextToolbox.y}px` }}
            onMouseDown={(e) => e.stopPropagation()}
            className="fixed z-50 w-[308px] rounded-xl bg-zinc-900/95 border border-zinc-700 shadow-2xl backdrop-blur p-2.5 space-y-2 text-[11px] text-zinc-200"
          >
            <div className="flex items-center justify-between border-b border-zinc-800 pb-1.5">
              <span className="font-mono text-[10px] text-indigo-300 truncate pr-2">
                Text Properties · &ldquo;{contextToolbox.label}&rdquo;
              </span>
              <button
                type="button"
                onClick={() => setContextToolbox(null)}
                className="text-zinc-500 hover:text-zinc-200 px-1"
              >
                ×
              </button>
            </div>

            {/* Inline Formatting Controls */}
            <div className="flex items-center gap-1">
              {(
                [
                  { marker: '**' as InlineFormatMarker, label: 'B', cls: 'font-bold' },
                  { marker: '*' as InlineFormatMarker, label: 'I', cls: 'italic' },
                  { marker: '__' as InlineFormatMarker, label: 'U', cls: 'underline' },
                  { marker: '~~' as InlineFormatMarker, label: 'S', cls: 'line-through' },
                  { marker: '^^' as InlineFormatMarker, label: 'Ō', cls: 'overline' },
                ]
              ).map((fmt) => (
                <button
                  key={fmt.marker}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleInlineFormat(fmt.marker, contextToolbox.slice)}
                  className={`flex-1 py-1 rounded bg-zinc-950 hover:bg-indigo-600/40 border border-zinc-800 hover:border-indigo-500 text-zinc-100 ${fmt.cls}`}
                >
                  {fmt.label}
                </button>
              ))}
            </div>

            {/* Cut / Copy / Paste Quick Row */}
            <div className="grid grid-cols-3 gap-1">
              <button
                type="button"
                title="Cut selected text (Ctrl+X)"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  void handleTextToolboxCut(liveBlock);
                  setContextToolbox(null);
                }}
                className="py-1 rounded bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-[10px]"
              >
                Cut (Ctrl+X)
              </button>
              <button
                type="button"
                title="Copy selected text (Ctrl+C)"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  void handleTextToolboxCopy(liveBlock);
                  setContextToolbox(null);
                }}
                className="py-1 rounded bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-[10px]"
              >
                Copy (Ctrl+C)
              </button>
              <button
                type="button"
                title="Paste text or copied image (Ctrl+V)"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  void handleTextToolboxPaste(liveBlock);
                  setContextToolbox(null);
                }}
                className="py-1 rounded bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-[10px]"
              >
                Paste (Ctrl+V)
              </button>
            </div>

            {/* Paragraph Role / Micro Tag */}
            <div className="space-y-1">
              <div className="text-[9px] font-mono uppercase tracking-wider text-zinc-500">
                Paragraph Role
              </div>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { id: 'narration' as ParagraphBlockType, label: 'Paragraph' },
                    { id: 'dialogue' as ParagraphBlockType, label: 'Dialogue' },
                    { id: 'monologue' as ParagraphBlockType, label: 'Monologue' },
                    { id: 'action' as ParagraphBlockType, label: 'Action' },
                    { id: 'description' as ParagraphBlockType, label: 'Description' },
                    { id: 'epigraph' as ParagraphBlockType, label: 'Epigraph' },
                  ]
                ).map((role) => (
                  <button
                    key={role.id}
                    type="button"
                    onClick={() => {
                      const nextBlocks = normalizeAndCoalesceBlocks(
                        scene.blocks.map((b) =>
                          b.id === liveBlock.id ? { ...b, type: role.id } : b
                        )
                      );
                      commitBlocks(nextBlocks, undefined, true);
                    }}
                    className={`px-1.5 py-1 rounded text-[10px] border transition ${
                      liveBlock.type === role.id
                        ? 'bg-indigo-600 border-indigo-500 text-white font-semibold'
                        : 'bg-zinc-950 border-zinc-800 text-zinc-300 hover:bg-zinc-800'
                    }`}
                  >
                    {role.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Tension & Quick Comment */}
            <div className="flex items-center justify-between pt-1 border-t border-zinc-800">
              <div className="flex items-center gap-1">
                <span className="text-[10px] font-mono text-zinc-500 mr-1">
                  Tension:
                </span>
                {[1, 2, 3, 4, 5].map((lvl) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => {
                      const nextBlocks = scene.blocks.map((b) =>
                        b.id === liveBlock.id ? { ...b, tension: lvl } : b
                      );
                      commitBlocks(nextBlocks, undefined, true);
                    }}
                    className={`w-5 h-5 rounded text-[10px] font-mono border ${
                      liveBlock.tension === lvl
                        ? 'bg-amber-600 border-amber-500 text-white font-bold'
                        : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:bg-zinc-800'
                    }`}
                  >
                    {lvl}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => {
                  setContextToolbox(null);
                  setShowRevisionNoteInput(true);
                }}
                className="px-2 py-1 rounded bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/40 text-emerald-300 text-[10px] font-medium"
              >
                + Note
              </button>
            </div>
          </div>
        );
      })()}

      {contextToolbox && contextToolbox.kind === 'image' && (() => {
        const liveAtt = sceneAttachments.find(
          (a) => a.id === contextToolbox.attachmentId
        );
        if (!liveAtt) return null;
        const pageImgs = sceneAttachments
          .map((a, idx) => ({ a, idx }))
          .filter(({ a }) => a.pageNumber === liveAtt.pageNumber)
          .sort((x, y) => (x.a.layerOrder ?? x.idx) - (y.a.layerOrder ?? y.idx));
        const rank = pageImgs.findIndex(({ a }) => a.id === liveAtt.id) + 1;

        return (
          <div
            data-context-toolbox="true"
            style={{ left: `${contextToolbox.x}px`, top: `${contextToolbox.y}px` }}
            onMouseDown={(e) => e.stopPropagation()}
            className="fixed z-50 w-[300px] rounded-xl bg-zinc-900/95 border border-zinc-700 shadow-2xl backdrop-blur p-2.5 space-y-2 text-[11px] text-zinc-200"
          >
            <div className="flex items-center justify-between border-b border-zinc-800 pb-1.5">
              <span className="font-mono text-[10px] text-emerald-300 truncate pr-2">
                Image · {liveAtt.name} (Layer {rank}/{pageImgs.length})
              </span>
              <button
                type="button"
                onClick={() => setContextToolbox(null)}
                className="text-zinc-500 hover:text-zinc-200 px-1"
              >
                ×
              </button>
            </div>

            {/* Image Cut / Copy / Paste Row */}
            <div className="grid grid-cols-3 gap-1">
              <button
                type="button"
                title="Cut image (Ctrl+X)"
                onClick={() => {
                  cutAttachmentToClipboard(liveAtt);
                  setContextToolbox(null);
                }}
                className="py-1 rounded bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-[10px]"
              >
                Cut (Ctrl+X)
              </button>
              <button
                type="button"
                title="Copy image (Ctrl+C)"
                onClick={() => {
                  copyAttachmentToClipboard(liveAtt);
                  setContextToolbox(null);
                }}
                className="py-1 rounded bg-zinc-950 hover:bg-zinc-800 border border-zinc-800 text-zinc-200 text-[10px]"
              >
                Copy (Ctrl+C)
              </button>
              <button
                type="button"
                disabled={!copiedAttachment}
                title="Paste copied image onto active page (Ctrl+V)"
                onClick={() => {
                  pasteCopiedAttachment();
                  setContextToolbox(null);
                }}
                className="py-1 rounded bg-zinc-950 hover:bg-zinc-800 disabled:opacity-40 border border-zinc-800 text-zinc-200 text-[10px]"
              >
                Paste (Ctrl+V)
              </button>
            </div>

            {/* Picture-to-Picture Layering */}
            <div className="space-y-1">
              <div className="text-[9px] font-mono uppercase tracking-wider text-zinc-500">
                Picture Layer Order
              </div>
              <div className="grid grid-cols-4 gap-1">
                {(
                  [
                    { id: 'front' as const, label: 'To Front' },
                    { id: 'forward' as const, label: 'Forward' },
                    { id: 'backward' as const, label: 'Backwd' },
                    { id: 'back' as const, label: 'To Back' },
                  ]
                ).map((act) => (
                  <button
                    key={act.id}
                    type="button"
                    onClick={() => reorderAttachmentLayer(liveAtt.id, act.id)}
                    className="px-1.5 py-1 rounded bg-zinc-950 hover:bg-indigo-600/40 border border-zinc-800 hover:border-indigo-500 text-[10px] text-zinc-200"
                  >
                    {act.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Text Wrap & Text Z-Order */}
            <div className="space-y-1">
              <div className="text-[9px] font-mono uppercase tracking-wider text-zinc-500">
                Text Wrap &amp; Text Layer
              </div>
              <div className="grid grid-cols-2 gap-1">
                {(
                  [
                    { id: 'wrap' as ImageWrapMode, label: 'Wrap Contour' },
                    { id: 'top-bottom' as ImageWrapMode, label: 'Top & Bottom' },
                    { id: 'behind-text' as ImageWrapMode, label: 'Behind Text' },
                    { id: 'in-front' as ImageWrapMode, label: 'In Front of Text' },
                  ]
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => updateAttachment(liveAtt.id, { wrapMode: m.id })}
                    className={`px-2 py-1 rounded text-[10px] border ${
                      liveAtt.wrapMode === m.id
                        ? 'bg-indigo-600 border-indigo-500 text-white font-semibold'
                        : 'bg-zinc-950 border-zinc-800 text-zinc-300 hover:bg-zinc-800'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Size, Opacity & Padding Sliders */}
            <div className="space-y-1.5 pt-1 border-t border-zinc-800">
              <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                <span className="text-zinc-400">Size</span>
                <input
                  type="range"
                  min={48}
                  max={Math.max(Math.round(trimSpec.widthPx * 2.2), 1400)}
                  step={4}
                  value={Math.round(liveAtt.width)}
                  onChange={(e) => {
                    const nextW = parseInt(e.target.value, 10);
                    const ratio =
                      liveAtt.aspectRatio ||
                      liveAtt.width / Math.max(1, liveAtt.height);
                    const nextH = Math.max(
                      36,
                      Math.round(nextW / Math.max(0.25, ratio))
                    );
                    updateAttachment(liveAtt.id, {
                      width: nextW,
                      height: nextH,
                    });
                  }}
                  className="flex-1 accent-indigo-500"
                />
                <span className="w-10 text-right text-zinc-200">
                  {Math.round(liveAtt.width)}px
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                <span className="text-zinc-400">Opacity</span>
                <input
                  type="range"
                  min={0.15}
                  max={1}
                  step={0.05}
                  value={liveAtt.opacity ?? 1}
                  onChange={(e) =>
                    updateAttachment(liveAtt.id, {
                      opacity: parseFloat(e.target.value),
                    })
                  }
                  className="flex-1 accent-indigo-500"
                />
                <span className="w-8 text-right text-zinc-200">
                  {Math.round((liveAtt.opacity ?? 1) * 100)}%
                </span>
              </div>

              {(liveAtt.wrapMode === 'wrap' ||
                liveAtt.wrapMode === 'top-bottom') && (
                <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                  <span className="text-zinc-400">Padding</span>
                  <input
                    type="range"
                    min={0}
                    max={40}
                    step={1}
                    value={liveAtt.paddingPx ?? DEFAULT_IMAGE_WRAP_PADDING_PX}
                    onChange={(e) =>
                      updateAttachment(liveAtt.id, {
                        paddingPx: parseInt(e.target.value, 10),
                      })
                    }
                    className="flex-1 accent-indigo-500"
                  />
                  <span className="w-8 text-right text-zinc-200">
                    {liveAtt.paddingPx ?? DEFAULT_IMAGE_WRAP_PADDING_PX}px
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-1.5 pt-1 border-t border-zinc-800">
              <button
                type="button"
                title="Bring image back inside page text bounds"
                onClick={() => {
                  const ratio =
                    liveAtt.aspectRatio ||
                    liveAtt.width / Math.max(1, liveAtt.height);
                  const fitW = Math.min(liveAtt.width, pageContentWidthPx);
                  const fitH = Math.max(
                    36,
                    Math.round(fitW / Math.max(0.25, ratio))
                  );
                  const fitX = Math.max(
                    0,
                    Math.min(pageContentWidthPx - fitW, liveAtt.x)
                  );
                  const fitY = Math.max(
                    8,
                    Math.min(Math.max(8, trimSpec.heightPx - 200 - fitH), liveAtt.y)
                  );
                  updateAttachment(liveAtt.id, {
                    x: Math.round(fitX),
                    y: Math.round(fitY),
                    width: Math.round(fitW),
                    height: Math.round(fitH),
                  });
                }}
                className="px-2 py-1 rounded bg-zinc-950 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 text-[10px]"
              >
                Fit in Page
              </button>
              <button
                type="button"
                onClick={() => deleteAttachment(liveAtt.id)}
                className="px-2.5 py-1 rounded bg-rose-950/60 hover:bg-rose-800/70 border border-rose-700/50 text-rose-200 text-[10px] font-medium"
              >
                Delete (Del)
              </button>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
