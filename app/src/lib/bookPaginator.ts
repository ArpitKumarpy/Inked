import {
  BookFontFamilyId,
  ChapterNode,
  PageLayoutConfig,
  PaperThemeId,
  ParagraphBlock,
  renderFormattedRangeHtml,
  resolveSceneBreakGlyph,
  SCENE_BREAK_ORNAMENTS,
  SceneAttachment,
  SceneBreakOrnamentId,
  TrimSizeId,
} from '../types/novel';
import {
  layoutSliceLinesWithContourWrap,
  measureTextWidthInFont,
  WarpedLineSegment,
} from './imageContourEngine';

export interface TrimSpecDefinition {
  label: string;
  printLabel: string;
  widthPx: number;
  heightPx: number;
  widthIn: string;
  heightIn: string;
  marginIn: string;
  maxLinesPerPage: number;
  charsPerLine: number;
}

export const TRIM_SPECS: Record<TrimSizeId, TrimSpecDefinition> = {
  '6x9': {
    label: '6" × 9" (US Trade Novel)',
    printLabel: '6" × 9" US Trade Paperback',
    widthPx: 540,
    heightPx: 760,
    widthIn: '6in',
    heightIn: '9in',
    marginIn: '0.75in 0.65in 0.8in 0.85in',
    maxLinesPerPage: 20,
    charsPerLine: 54,
  },
  '5.5x8.5': {
    label: '5.5" × 8.5" (Fiction Digest)',
    printLabel: '5.5" × 8.5" Fiction Digest',
    widthPx: 500,
    heightPx: 710,
    widthIn: '5.5in',
    heightIn: '8.5in',
    marginIn: '0.7in 0.6in 0.75in 0.75in',
    maxLinesPerPage: 18,
    charsPerLine: 49,
  },
  a5: {
    label: 'A5 (148 × 210 mm)',
    printLabel: 'A5 (148 × 210 mm)',
    widthPx: 510,
    heightPx: 720,
    widthIn: '148mm',
    heightIn: '210mm',
    marginIn: '18mm 15mm 20mm 20mm',
    maxLinesPerPage: 19,
    charsPerLine: 50,
  },
  '8.5x11': {
    label: '8.5" × 11" (MS Word / Manuscript)',
    printLabel: '8.5" × 11" US Letter Hardcover/MS',
    widthPx: 680,
    heightPx: 860,
    widthIn: '8.5in',
    heightIn: '11in',
    marginIn: '1in 1in 1in 1in',
    maxLinesPerPage: 24,
    charsPerLine: 72,
  },
};

export const BOOK_FONT_STACKS: Record<
  BookFontFamilyId,
  { label: string; cssStack: string }
> = {
  serif: {
    label: 'Book Serif (Georgia / Palatino)',
    cssStack: "'Georgia', 'Palatino Linotype', 'Book Antiqua', serif",
  },
  garamond: {
    label: 'EB Garamond (Classic Literary)',
    cssStack: "'EB Garamond', 'Garamond', 'Baskerville', 'Georgia', serif",
  },
  crimson: {
    label: 'Crimson Pro (Old-Style Book)',
    cssStack: "'Crimson Pro', 'Crimson Text', 'Constantia', 'Georgia', serif",
  },
  merriweather: {
    label: 'Merriweather (High-Legibility Serif)',
    cssStack: "'Merriweather', 'Cambria', 'Charter', 'Georgia', serif",
  },
  sans: {
    label: 'Modern Sans (Inter / Segoe UI)',
    cssStack: "'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif",
  },
  mono: {
    label: 'Manuscript Mono (Courier 12pt)',
    cssStack: "'JetBrains Mono', 'Courier New', Courier, monospace",
  },
};

export interface PaperExportThemeSpec {
  label: string;
  pageBg: string;
  outerBg: string;
  text: string;
  muted: string;
  border: string;
  headerBorder: string;
  title: string;
  rule: string;
  isDark: boolean;
}

export const PAPER_EXPORT_THEMES: Record<
  PaperThemeId | 'white',
  PaperExportThemeSpec
> = {
  white: {
    label: 'Default White Paper (Print-Friendly)',
    pageBg: '#ffffff',
    outerBg: '#e5e7eb',
    text: '#18181b',
    muted: '#71717a',
    border: '#d4d4d8',
    headerBorder: '#e4e4e7',
    title: '#09090b',
    rule: '#a1a1aa',
    isDark: false,
  },
  paper: {
    label: 'Warm Print Paper',
    pageBg: '#fbf9f3',
    outerBg: '#e2dfd7',
    text: '#1c1917',
    muted: '#78716c',
    border: '#d6d3d1',
    headerBorder: '#e7e5e4',
    title: '#1c1917',
    rule: '#a8a29e',
    isDark: false,
  },
  sepia: {
    label: 'Aged Sepia Parchment',
    pageBg: '#f3ead6',
    outerBg: '#dfd3ba',
    text: '#2c2013',
    muted: '#846e4b',
    border: '#d6c49e',
    headerBorder: '#dfd0ae',
    title: '#24190e',
    rule: '#c9b489',
    isDark: false,
  },
  'e-ink': {
    label: 'Crisp E-Ink Reader',
    pageBg: '#e8e8e5',
    outerBg: '#d4d4d0',
    text: '#111111',
    muted: '#52525b',
    border: '#a1a1aa',
    headerBorder: '#d4d4d8',
    title: '#09090b',
    rule: '#a1a1aa',
    isDark: false,
  },
  dark: {
    label: 'Midnight Slate Dark',
    pageBg: '#18181b',
    outerBg: '#09090b',
    text: '#f4f4f5',
    muted: '#a1a1aa',
    border: '#27272a',
    headerBorder: '#27272a',
    title: '#fafafa',
    rule: '#52525b',
    isDark: true,
  },
};

export interface PageBlockSlice {
  sliceKey: string; // `${block.id}::${sliceIndex}`
  block: ParagraphBlock;
  globalBlockIndex: number;
  sliceIndex: number;
  startChar: number;
  endChar: number;
  sliceText: string;
  isStartOfBlock: boolean;
  isEndOfBlock: boolean;
  visualLineCount: number;
  /** Optional contour-warped line segments when a page has 'wrap' or 'top-bottom' image attachments */
  warpedLines?: WarpedLineSegment[];
}

export interface VirtualPage {
  pageNumber: number;
  side: 'verso' | 'recto';
  slices: PageBlockSlice[];
  usedLines: number;
  maxLines: number;
}

export interface ScaledPaginationParams {
  trimSpec: TrimSpecDefinition;
  activeLineHeight: number;
  fontSizePx: number;
  fontScale: number;
  lineSpacingScale: number;
  scaledMaxLinesPerPage: number;
  scaledCharsPerLine: number;
  activeLineHeightPx: number;
  fontStack: string;
  activeFontCss: string;
  pageContentWidthPx: number;
}

/**
 * Computes consistent scaled 1-page line & character budgets from `PageLayoutConfig`.
 * When `forceSinglePageFormat` is true (always used for book exports), two-page spread
 * and continuous sheet modes are ignored so output strictly follows 1-page trim pagination.
 */
export function computeScaledPaginationParams(
  config: PageLayoutConfig,
  options: {
    forceSinglePageFormat?: boolean;
    continuousMode?: boolean;
    spreadMode?: boolean;
  } = {}
): ScaledPaginationParams {
  const trimSpec = TRIM_SPECS[config.trimSize] || TRIM_SPECS['6x9'];
  const activeLineHeight = Math.max(
    1.3,
    Math.min(2.2, config.lineHeight || 1.72)
  );
  const fontSizePx = Math.max(12, Math.min(24, config.fontSizePx || 16));
  const fontScale = 16 / fontSizePx;
  const lineSpacingScale = 1.72 / activeLineHeight;

  const isContinuous =
    !options.forceSinglePageFormat && Boolean(options.continuousMode);

  const scaledMaxLinesPerPage = isContinuous
    ? 9999
    : Math.max(
        8,
        Math.floor(trimSpec.maxLinesPerPage * fontScale * lineSpacingScale)
      );
  const scaledCharsPerLine = Math.max(
    28,
    Math.floor(trimSpec.charsPerLine * fontScale)
  );

  const pageOuterWidthPx = isContinuous ? 740 : trimSpec.widthPx;
  // Unified 120px horizontal padding across 1-page, 2-page spread, preview, and print/HTML export
  // so text wrapping and image coordinates stay 1:1 across every view and trim size.
  const pageHorizontalPadPx = 120;
  const pageContentWidthPx = Math.max(
    240,
    pageOuterWidthPx - pageHorizontalPadPx
  );
  const activeLineHeightPx = Math.round(fontSizePx * activeLineHeight * 10) / 10;
  const fontStack = (
    BOOK_FONT_STACKS[config.fontFamily] || BOOK_FONT_STACKS.serif
  ).cssStack;
  const activeFontCss = `${fontSizePx}px ${fontStack}`;

  return {
    trimSpec,
    activeLineHeight,
    fontSizePx,
    fontScale,
    lineSpacingScale,
    scaledMaxLinesPerPage,
    scaledCharsPerLine,
    activeLineHeightPx,
    fontStack,
    activeFontCss,
    pageContentWidthPx,
  };
}

const KNOWN_ORNAMENT_GLYPHS = new Set(
  Object.values(SCENE_BREAK_ORNAMENTS).map((o) => o.glyph.trim())
);

/**
 * Recognizes whether a standalone line of text represents a scene/page break ornament
 * or symbol sequence (including symbols from the Literary Symbols drawer like ⁂, ❦, §,
 * ❖ ❖ ❖, — ✦ —, or standard break formats like ***, * * *, *   *   *, ~~~, ---, # # #, #).
 * Never matches plain words, sentences, or ellipses (`...` / `. . .`).
 */
export function isBreakFormattedText(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 48) return false;
  if (KNOWN_ORNAMENT_GLYPHS.has(trimmed)) return true;
  // Never confuse alphanumeric prose/numbers or ellipses with break dividers
  if (/[A-Za-z0-9]/.test(trimmed)) return false;
  if (/^\.{2,}$/.test(trimmed) || /^(\.\s+){2,}\.$/.test(trimmed)) return false;

  // Classic single manuscript hash `#`
  if (trimmed === '#') return true;

  // Standalone editorial ornament glyphs (1-7 repeated symbols separated by spaces/dashes)
  // Covers ⁂, ❦, §, ¶, †, ‡, ✦, ❖, ✧, ◊, •, and flanked combinations like `— ✦ —`
  if (
    /^(?:[—–-]\s*)?(?:[⁂❦§¶†‡✦❖✧◊•](?:\s*[—–-]?\s*[⁂❦§¶†‡✦❖✧◊•]){0,6})(?:\s*[—–-])?$/.test(
      trimmed
    )
  ) {
    return true;
  }

  // Repeated punctuation / typographic break runs (3+ markers, e.g. `***`, `* * *`, `*   *   *`, `---`, `~~~`, `===`, `###`, `# # #`)
  if (/^(?:[*~_=+#-]\s*){3,}$/.test(trimmed)) {
    return true;
  }

  return false;
}

/**
 * Resolves the break glyph for an explicit `scene-break` block OR a standalone break-formatted block.
 * Returns `null` if the block is ordinary prose/epigraph content.
 */
export function detectSceneBreakGlyph(
  blockOrText: ParagraphBlock | string | undefined,
  configuredOrnament?: SceneBreakOrnamentId
): string | null {
  if (!blockOrText) return null;
  if (typeof blockOrText === 'string') {
    if (!isBreakFormattedText(blockOrText)) return null;
    return resolveSceneBreakGlyph(blockOrText, configuredOrnament);
  }
  if (blockOrText.type === 'scene-break') {
    return resolveSceneBreakGlyph(blockOrText.text, configuredOrnament);
  }
  if (isBreakFormattedText(blockOrText.text)) {
    return resolveSceneBreakGlyph(blockOrText.text, configuredOrnament);
  }
  return null;
}

/**
 * Breaks a block's text into wrapped visual lines with exact character offsets `[start, end]`.
 * Handles both normal word wrapping AND unbroken long strings.
 */
export function computeVisualLines(
  text: string,
  charsPerLine: number,
  maxWidthPx?: number,
  fontCss?: string,
  firstLineIndentPx = 0
): { start: number; end: number }[] {
  if (text.length === 0) {
    return [{ start: 0, end: 0 }];
  }

  // Browser pixel-accurate wrapping using Canvas text metrics so proportional fonts
  // and first-line indents wrap identically to the rendered page!
  if (
    typeof document !== 'undefined' &&
    fontCss &&
    maxWidthPx &&
    maxWidthPx > 60
  ) {
    const lines: { start: number; end: number }[] = [];
    const fallbackPxPerChar = maxWidthPx / Math.max(20, charsPerLine);
    let lineStart = 0;
    let lineIdx = 0;

    while (lineStart < text.length) {
      const targetW = Math.max(
        60,
        maxWidthPx - (lineIdx === 0 ? firstLineIndentPx : 0) - 4
      );
      let i = lineStart;
      let lastSpaceAfter = -1;
      let hitBreak = false;

      while (i < text.length) {
        if (text[i] === '\n') {
          lines.push({ start: lineStart, end: i + 1 });
          lineStart = i + 1;
          lineIdx++;
          hitBreak = true;
          break;
        }
        if (text[i] === ' ' || text[i] === '\t') {
          lastSpaceAfter = i + 1;
        }
        const candidate = text
          .slice(lineStart, i + 1)
          .replace(/(\*\*|__|~~|\^\^|\*)/g, '');
        const w = measureTextWidthInFont(candidate, fontCss, fallbackPxPerChar);
        if (w > targetW && i > lineStart) {
          const wrapAt =
            lastSpaceAfter > lineStart ? lastSpaceAfter : i;
          lines.push({ start: lineStart, end: wrapAt });
          lineStart = wrapAt;
          lineIdx++;
          hitBreak = true;
          break;
        }
        i++;
      }

      if (!hitBreak) {
        lines.push({ start: lineStart, end: text.length });
        break;
      }
    }

    return lines.length > 0 ? lines : [{ start: 0, end: text.length }];
  }

  const lines: { start: number; end: number }[] = [];
  let lineStart = 0;
  let i = 0;

  while (i < text.length) {
    if (text[i] === '\n') {
      lines.push({ start: lineStart, end: i + 1 });
      i += 1;
      lineStart = i;
      continue;
    }

    if (i - lineStart >= charsPerLine) {
      // Try to find the last space within this line to wrap at word boundary
      let wrapAt = -1;
      for (let k = i; k > lineStart + Math.floor(charsPerLine * 0.45); k--) {
        if (text[k] === ' ' || text[k] === '\t') {
          wrapAt = k + 1; // include trailing space on current line
          break;
        }
      }
      if (wrapAt === -1) {
        // Unbroken long word — force wrap right at charsPerLine
        wrapAt = i;
      }
      lines.push({ start: lineStart, end: wrapAt });
      lineStart = wrapAt;
      i = wrapAt;
      continue;
    }

    i++;
  }

  if (lineStart < text.length) {
    lines.push({ start: lineStart, end: text.length });
  }

  return lines.length > 0 ? lines : [{ start: 0, end: text.length }];
}

/**
 * Paginates `blocks` into fixed-height pages of `maxLinesPerPage` lines.
 * If a single micro-level `ParagraphBlock` is longer than the remaining space on a page,
 * it slices that block across Page N, Page N+1, etc. so the page size NEVER elongates.
 * Also accounts for `'wrap'` (alpha-contour & square) and `'top-bottom'` image attachments on each page.
 */
export function paginateBlocksIntoFixedPages(
  blocks: ParagraphBlock[],
  maxLinesPerPage: number,
  charsPerLine: number,
  attachments: SceneAttachment[] = [],
  lineHeightPx = 27.5,
  contentWidthPx = 400,
  firstLineIndentEnabled = true,
  fontCss?: string,
  firstPageReservedLines = 3
): VirtualPage[] {
  const pages: VirtualPage[] = [];
  // Page 1 reserves space for the Chapter/Scene title header
  let currentMaxLines =
    maxLinesPerPage >= 9000
      ? maxLinesPerPage
      : Math.max(6, maxLinesPerPage - firstPageReservedLines);
  let currentSlices: PageBlockSlice[] = [];
  let usedLines = 0;

  const pushPage = () => {
    const pageNumber = pages.length + 1;
    pages.push({
      pageNumber,
      side: pageNumber % 2 === 1 ? 'verso' : 'recto',
      slices: currentSlices,
      usedLines: Math.round(usedLines * 10) / 10,
      maxLines: currentMaxLines,
    });
    currentSlices = [];
    usedLines = 0;
    currentMaxLines = maxLinesPerPage;
  };

  blocks.forEach((block, globalBlockIndex) => {
    const effectiveCharsPerLine =
      block.type === 'epigraph'
        ? Math.max(24, charsPerLine - 10)
        : charsPerLine;

    let charCursor = 0;
    let sliceIndex = 0;
    let safetyPageHops = 0;

    while (
      (charCursor < block.text.length ||
        (block.text.length === 0 && sliceIndex === 0)) &&
      safetyPageHops < 500
    ) {
      const remainingLinesOnPage = Math.floor(currentMaxLines - usedLines + 0.15);
      if (remainingLinesOnPage <= 0) {
        pushPage();
        safetyPageHops++;
        continue;
      }

      const activePageNumber = pages.length + 1;
      const pageWrapAtts = attachments.filter(
        (a) =>
          a.pageNumber === activePageNumber &&
          (a.wrapMode === 'wrap' || a.wrapMode === 'top-bottom')
      );

      const isStartOfBlock = charCursor === 0;

      if (
        pageWrapAtts.length > 0 &&
        block.type !== 'scene-break' &&
        block.text.length > 0
      ) {
        const headerOffsetPx = activePageNumber === 1 ? 82 : 6;
        const sliceStartY = headerOffsetPx + usedLines * lineHeightPx;
        const indentPx =
          isStartOfBlock &&
          firstLineIndentEnabled &&
          block.type !== 'epigraph' &&
          !(activePageNumber === 1 && currentSlices.length === 0)
            ? 24
            : 0;

        const remainingText = block.text.slice(charCursor);
        const allWarped = layoutSliceLinesWithContourWrap(
          remainingText,
          sliceStartY,
          lineHeightPx,
          contentWidthPx,
          effectiveCharsPerLine,
          pageWrapAtts,
          indentPx,
          fontCss
        );

        const takenWarped = allWarped.slice(0, remainingLinesOnPage);
        if (takenWarped.length === 0) {
          pushPage();
          safetyPageHops++;
          continue;
        }

        const charsConsumed = takenWarped[takenWarped.length - 1].end;
        if (charsConsumed === 0 && takenWarped.every((w) => w.isBlockedLine)) {
          if (takenWarped.length >= remainingLinesOnPage) {
            pushPage();
            safetyPageHops++;
            continue;
          }
        }

        const startChar = charCursor;
        const endChar = charCursor + charsConsumed;
        const isEndOfBlock = endChar >= block.text.length;

        currentSlices.push({
          sliceKey: `${block.id}::${sliceIndex}`,
          block,
          globalBlockIndex,
          sliceIndex,
          startChar,
          endChar,
          sliceText: block.text.slice(startChar, endChar),
          isStartOfBlock,
          isEndOfBlock,
          visualLineCount: takenWarped.length,
          warpedLines: takenWarped,
        });

        const blockGap =
          isEndOfBlock && block.type === 'epigraph'
            ? 0.75
            : isEndOfBlock
            ? 0.15
            : 0;

        usedLines += takenWarped.length + blockGap;
        charCursor = endChar;
        sliceIndex += 1;

        if (!isEndOfBlock) {
          pushPage();
          safetyPageHops++;
        }
        continue;
      }

      // Fast path when no 'wrap' or 'top-bottom' attachments are on `activePageNumber`
      const remainingText = block.text.slice(charCursor);
      const lineIndentPx =
        isStartOfBlock &&
        firstLineIndentEnabled &&
        block.type !== 'epigraph' &&
        block.type !== 'scene-break' &&
        !(activePageNumber === 1 && currentSlices.length === 0)
          ? 28
          : 0;
      const effectiveWidthPx =
        block.type === 'epigraph'
          ? Math.max(160, contentWidthPx - 48)
          : contentWidthPx;
      const blockFontCss =
        fontCss && (block.type === 'monologue' || block.type === 'epigraph')
          ? `italic ${fontCss}`
          : fontCss;
      const visualLines = computeVisualLines(
        remainingText,
        effectiveCharsPerLine,
        effectiveWidthPx,
        blockFontCss,
        lineIndentPx
      );
      const linesToTake = Math.min(remainingLinesOnPage, visualLines.length);
      const relEnd = visualLines[linesToTake - 1].end;
      const startChar = charCursor;
      const endChar = charCursor + relEnd;
      const isEndOfBlock = endChar >= block.text.length;

      currentSlices.push({
        sliceKey: `${block.id}::${sliceIndex}`,
        block,
        globalBlockIndex,
        sliceIndex,
        startChar,
        endChar,
        sliceText: block.text.slice(startChar, endChar),
        isStartOfBlock,
        isEndOfBlock,
        visualLineCount: linesToTake,
      });

      const noteLines =
        isEndOfBlock && block.note && block.note.trim().length > 0 ? 0.85 : 0;
      const commentLines =
        isEndOfBlock && block.inlineComments && block.inlineComments.length > 0
          ? block.inlineComments.length * 0.75
          : 0;
      const blockGap =
        isEndOfBlock && (block.type === 'epigraph' || block.type === 'scene-break')
          ? 0.9
          : isEndOfBlock
          ? 0.22 + noteLines + commentLines
          : 0;

      usedLines += linesToTake + blockGap;
      charCursor = endChar;
      sliceIndex += 1;

      if (block.text.length === 0) {
        break;
      }
      if (!isEndOfBlock) {
        pushPage();
        safetyPageHops++;
      }
    }
  });

  if (currentSlices.length > 0 || pages.length === 0) {
    pushPage();
  }

  return pages;
}

export interface ExportSliceEntry extends PageBlockSlice {
  sceneIndex: number;
  sceneId: string;
  sceneTitle: string;
  sceneSynopsis?: string;
  isSynopsisBlock?: boolean;
  isDropCapCandidate: boolean;
  isFirstAfterBreakOrOpener: boolean;
  detectedBreakGlyph: string | null;
}

export interface ExportBookPage {
  pageNumber: number;
  chapterId: string;
  chapterIndex: number;
  chapterAct: number;
  chapterTitle: string;
  chapterLocalPageNumber: number;
  isChapterOpener: boolean;
  side: 'verso' | 'recto';
  slices: ExportSliceEntry[];
  attachments: SceneAttachment[];
  usedLines: number;
  maxLines: number;
}

export interface PaginatedBookResult {
  pages: ExportBookPage[];
  chapterStartPages: Record<string, number>;
  totalChapterPages: number;
  params: ScaledPaginationParams;
}

interface ExportBlockMeta {
  sceneIndex: number;
  sceneId: string;
  sceneTitle: string;
  sceneSynopsis?: string;
  isSynopsisBlock?: boolean;
  isDropCapCandidate: boolean;
  isFirstAfterBreakOrOpener: boolean;
  detectedBreakGlyph: string | null;
}

/**
 * Paginates an array of chapters into discrete 1-page-at-a-time sheets according to `config`,
 * always using single-page trim dimensions (ignoring two-page spread and continuous scroll modes).
 * Preserves all user-specified scene-break glyphs and tracks exact chapter start page numbers.
 */
export function paginateBookChaptersIntoPages(
  chapters: ChapterNode[],
  config: PageLayoutConfig,
  options: {
    includeSceneSynopses?: boolean;
    startPageNumber?: number;
    firstChapterPageReservedLines?: number;
  } = {}
): PaginatedBookResult {
  const params = computeScaledPaginationParams(config, {
    forceSinglePageFormat: true,
  });
  const pages: ExportBookPage[] = [];
  const chapterStartPages: Record<string, number> = {};
  let runningPageNumber = options.startPageNumber ?? 1;
  const reservedFirstLines = options.firstChapterPageReservedLines ?? 3;

  chapters.forEach((ch, chIdx) => {
    const chapterBlocks: ParagraphBlock[] = [];
    const blockMetaMap = new Map<string, ExportBlockMeta>();
    let firstNarrativeAssigned = false;
    let justSawBreakOrOpener = true;
    let lastPushedWasBreak = false;

    ch.scenes.forEach((sc, scIdx) => {
      const firstBlockBreak =
        sc.blocks.length > 0
          ? detectSceneBreakGlyph(sc.blocks[0], config.sceneBreakOrnament)
          : null;

      if (scIdx > 0 && !lastPushedWasBreak && !firstBlockBreak) {
        const interBreakGlyph = resolveSceneBreakGlyph(
          '',
          config.sceneBreakOrnament
        );
        const synBreakId = `__inter_scene_break_${ch.id}_${scIdx}`;
        chapterBlocks.push({
          id: synBreakId,
          type: 'scene-break',
          text: interBreakGlyph,
          tension: 1,
        });
        blockMetaMap.set(synBreakId, {
          sceneIndex: scIdx,
          sceneId: sc.id,
          sceneTitle: sc.title,
          isDropCapCandidate: false,
          isFirstAfterBreakOrOpener: false,
          detectedBreakGlyph: interBreakGlyph,
        });
        justSawBreakOrOpener = true;
        lastPushedWasBreak = true;
      }

      if (options.includeSceneSynopses && sc.synopsis?.trim()) {
        const synId = `__scene_synopsis_${ch.id}_${sc.id}`;
        const synText = `[Scene ${scIdx + 1}: ${sc.title}] ${sc.synopsis.trim()}`;
        chapterBlocks.push({
          id: synId,
          type: 'epigraph',
          text: synText,
          tension: 1,
        });
        blockMetaMap.set(synId, {
          sceneIndex: scIdx,
          sceneId: sc.id,
          sceneTitle: sc.title,
          sceneSynopsis: sc.synopsis.trim(),
          isSynopsisBlock: true,
          isDropCapCandidate: false,
          isFirstAfterBreakOrOpener: false,
          detectedBreakGlyph: null,
        });
        lastPushedWasBreak = false;
      }

      sc.blocks.forEach((rawBlock) => {
        const breakGlyph = detectSceneBreakGlyph(
          rawBlock,
          config.sceneBreakOrnament
        );
        if (breakGlyph !== null) {
          const normalizedBreak: ParagraphBlock = {
            ...rawBlock,
            type: 'scene-break',
            text: breakGlyph,
          };
          chapterBlocks.push(normalizedBreak);
          blockMetaMap.set(normalizedBreak.id, {
            sceneIndex: scIdx,
            sceneId: sc.id,
            sceneTitle: sc.title,
            isDropCapCandidate: false,
            isFirstAfterBreakOrOpener: false,
            detectedBreakGlyph: breakGlyph,
          });
          justSawBreakOrOpener = true;
          lastPushedWasBreak = true;
          return;
        }

        const isNarrativeLike = rawBlock.type !== 'epigraph';
        const hasText = rawBlock.text.trim().length > 0;
        const isDropCapCandidate =
          isNarrativeLike && hasText && !firstNarrativeAssigned;
        if (isDropCapCandidate) {
          firstNarrativeAssigned = true;
        }
        const isFirstAfterBreakOrOpener =
          isNarrativeLike && hasText && justSawBreakOrOpener;
        if (isNarrativeLike && hasText) {
          justSawBreakOrOpener = false;
        }
        lastPushedWasBreak = false;

        chapterBlocks.push(rawBlock);
        blockMetaMap.set(rawBlock.id, {
          sceneIndex: scIdx,
          sceneId: sc.id,
          sceneTitle: sc.title,
          isDropCapCandidate,
          isFirstAfterBreakOrOpener,
          detectedBreakGlyph: null,
        });
      });
    });

    const hasMultiSceneAttachments =
      ch.scenes.length > 1 &&
      ch.scenes.some(
        (sc, idx) => idx > 0 && (sc.attachments?.length ?? 0) > 0
      );

    let chapterAttachments: SceneAttachment[] = [];
    if (hasMultiSceneAttachments) {
      // First pass without attachments to discover which chapter-local page each scene begins on
      const basePass = paginateBlocksIntoFixedPages(
        chapterBlocks,
        params.scaledMaxLinesPerPage,
        params.scaledCharsPerLine,
        [],
        params.activeLineHeightPx,
        params.pageContentWidthPx,
        config.firstLineIndent,
        params.activeFontCss,
        reservedFirstLines
      );
      const sceneStartLocalPage = new Map<string, number>();
      basePass.forEach((vp, pIdx) => {
        vp.slices.forEach((sl) => {
          const sid = blockMetaMap.get(sl.block.id)?.sceneId;
          if (sid && !sceneStartLocalPage.has(sid)) {
            sceneStartLocalPage.set(sid, pIdx + 1);
          }
        });
      });
      ch.scenes.forEach((sc, idx) => {
        if (!sc.attachments || sc.attachments.length === 0) return;
        const offset = idx === 0 ? 0 : Math.max(0, (sceneStartLocalPage.get(sc.id) ?? 1) - 1);
        sc.attachments.forEach((att) => {
          chapterAttachments.push({
            ...att,
            pageNumber: Math.max(1, (att.pageNumber || 1) + offset),
          });
        });
      });
    } else {
      chapterAttachments = (ch.scenes[0]?.attachments || []).map((att) => ({
        ...att,
      }));
    }

    const virtualPages = paginateBlocksIntoFixedPages(
      chapterBlocks,
      params.scaledMaxLinesPerPage,
      params.scaledCharsPerLine,
      chapterAttachments,
      params.activeLineHeightPx,
      params.pageContentWidthPx,
      config.firstLineIndent,
      params.activeFontCss,
      reservedFirstLines
    );

    chapterStartPages[ch.id] = runningPageNumber;

    virtualPages.forEach((vPage, localIdx) => {
      const assignedPageNumber = runningPageNumber++;
      const localPageNum = localIdx + 1;
      const enrichedSlices: ExportSliceEntry[] = vPage.slices.map((slice) => {
        const meta = blockMetaMap.get(slice.block.id);
        return {
          ...slice,
          sceneIndex: meta?.sceneIndex ?? 0,
          sceneId: meta?.sceneId ?? '',
          sceneTitle: meta?.sceneTitle ?? '',
          sceneSynopsis: meta?.sceneSynopsis,
          isSynopsisBlock: meta?.isSynopsisBlock,
          isDropCapCandidate:
            Boolean(meta?.isDropCapCandidate) && slice.isStartOfBlock,
          isFirstAfterBreakOrOpener:
            Boolean(meta?.isFirstAfterBreakOrOpener) && slice.isStartOfBlock,
          detectedBreakGlyph: meta?.detectedBreakGlyph ?? null,
        };
      });

      const pageAttachments = chapterAttachments
        .map((a, idx) => ({ a, idx }))
        .filter(({ a }) => (a.pageNumber || 1) === localPageNum)
        .sort((x, y) => (x.a.layerOrder ?? x.idx) - (y.a.layerOrder ?? y.idx))
        .map(({ a }) => a);

      pages.push({
        pageNumber: assignedPageNumber,
        chapterId: ch.id,
        chapterIndex: chIdx,
        chapterAct: ch.act,
        chapterTitle: ch.title,
        chapterLocalPageNumber: localPageNum,
        isChapterOpener: localIdx === 0,
        side: assignedPageNumber % 2 === 1 ? 'recto' : 'verso',
        slices: enrichedSlices,
        attachments: pageAttachments,
        usedLines: vPage.usedLines,
        maxLines: vPage.maxLines,
      });
    });
  });

  return {
    pages,
    chapterStartPages,
    totalChapterPages: pages.length,
    params,
  };
}

/**
 * Splits variable-height items (such as TOC entries or Story Bible cards) into page chunks
 * so appendices and indexes also paginate across discrete 1-page sheets without overflow.
 */
export function paginateItemsByUnitBudget<T>(
  items: T[],
  maxUnitsPerPage: number,
  getItemUnits: (item: T) => number
): T[][] {
  if (items.length === 0) return [];
  const pages: T[][] = [];
  let current: T[] = [];
  let used = 0;

  for (const item of items) {
    const cost = Math.max(1, getItemUnits(item));
    if (current.length > 0 && used + cost > maxUnitsPerPage) {
      pages.push(current);
      current = [];
      used = 0;
    }
    current.push(item);
    used += cost;
  }

  if (current.length > 0) {
    pages.push(current);
  }
  return pages;
}

/**
 * Renders an exported `PageBlockSlice` safely to HTML while preserving inline formatting
 * (`**bold**`, `*italic*`, `__underline__`, `~~strike~~`, `^^overline^^`) cleanly even when
 * a formatted run spans across a page break.
 */
export function renderExportSliceHtml(slice: PageBlockSlice): string {
  return renderFormattedRangeHtml(
    slice.block.text,
    slice.startChar,
    slice.endChar,
    {
      alreadyEscaped: false,
      includeDataFmtAttrs: false,
      convertNewlines: true,
    }
  );
}

/**
 * Renders a single contour-warped text segment safely to HTML while preserving inline formatting.
 */
export function renderExportInlineSegmentHtml(text: string): string {
  if (!text) return '';
  return renderFormattedRangeHtml(text, 0, text.length, {
    alreadyEscaped: false,
    includeDataFmtAttrs: false,
    convertNewlines: false,
  });
}
