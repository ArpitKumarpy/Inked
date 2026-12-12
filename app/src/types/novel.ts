export const CURRENT_INK_SCHEMA_VERSION = 2;

export type ParagraphBlockType =
  | 'narration'
  | 'dialogue'
  | 'monologue'
  | 'action'
  | 'description'
  | 'epigraph'
  | 'scene-break';

export interface InlineComment {
  id: string;
  quotedText: string;
  note: string;
  createdAt: string;
  resolved?: boolean;
}

export interface ParagraphBlock {
  id: string;
  type: ParagraphBlockType;
  text: string;
  /**
   * Tracks which original paragraph this block belongs to when a line/selection
   * inside a paragraph is carved out into another tag (e.g. epigraph, dialogue, monologue).
   * If the carved-out segment is changed back to 'narration' (Paragraph), adjacent
   * 'narration' blocks sharing the same paragraphGroupId automatically merge back together.
   */
  paragraphGroupId?: string;
  povCharacterId?: string;
  tension: number; // 1 to 5
  note?: string;
  inlineComments?: InlineComment[];
}

export type SceneStatus = 'Planned' | 'Drafted' | 'Revised' | 'Final';

export type ImageWrapMode =
  | 'wrap'        // Default: Warps text around image (Alpha silhouette contour for PNG, straight rectangular border for opaque images)
  | 'top-bottom'  // Top & Bottom: Text stops above image + padding and resumes below image + padding
  | 'behind-text' // Send Text Forward (Image sits behind text)
  | 'in-front';   // Send Text Backward (Image sits in front of text; transparent PNG cutouts reveal text/page below)

export type ImageContourMode =
  | 'alpha-contour' // Wraps tightly around non-transparent PNG alpha silhouette
  | 'square';       // Wraps around straight rectangular bounding box

export interface ContourSlice {
  /** Normalized [0..1] leftmost non-transparent pixel in this horizontal band */
  leftRatio: number;
  /** Normalized [0..1] rightmost non-transparent pixel in this horizontal band */
  rightRatio: number;
  /** True if the entire horizontal band is 100% transparent */
  isEmpty: boolean;
}

export interface SceneAttachment {
  id: string;
  name: string;
  dataUrl: string;
  mimeType: string;
  isTransparentPng: boolean;
  /** 1-indexed page number within the current scene where the attachment sits */
  pageNumber: number;
  /** Horizontal offset (px) inside the page content area */
  x: number;
  /** Vertical offset (px) inside the page content area */
  y: number;
  /** Rendered width (px) */
  width: number;
  /** Rendered height (px) */
  height: number;
  /** Aspect ratio (width / height) */
  aspectRatio: number;
  /** Text wrapping & Z-order mode (defaults to 'wrap') */
  wrapMode: ImageWrapMode;
  /** Contour shape mode (defaults to 'alpha-contour' for transparent PNGs, 'square' for normal images) */
  contourMode: ImageContourMode;
  /** Padding distance (px) between image contour/border and wrapped text (defaults to 14px) */
  paddingPx: number;
  /** Precomputed horizontal scanline alpha contour (48 vertical bands from top to bottom) */
  contourSlices: ContourSlice[];
  /** Optional opacity (0.15 - 1.0), useful when placed behind text */
  opacity?: number;
  /** Stacking order relative to other images on the same page (higher = further in front) */
  layerOrder?: number;
}

export interface SceneSnapshot {
  id: string;
  timestamp: string;
  label: string;
  blocks: ParagraphBlock[];
}

export interface SceneNode {
  id: string;
  title: string;
  synopsis: string;
  status: SceneStatus;
  povCharacterId?: string;
  swimlaneId?: string;
  wordCountGoal: number;
  blocks: ParagraphBlock[];
  snapshots: SceneSnapshot[];
  attachments?: SceneAttachment[];
}

export interface ChapterNode {
  id: string;
  title: string;
  act: 1 | 2 | 3;
  scenes: SceneNode[];
}

export type CanvasNodeCategory =
  | 'character'
  | 'location'
  | 'plot'
  | 'item'
  | 'lore'
  | 'timeline'
  | 'note'
  | 'scene'
  | 'clue'
  | 'theme';

export interface CanvasNode {
  id: string;
  title: string;
  category: CanvasNodeCategory;
  summary: string;
  notes?: string;
  imageUrl?: string;
  imageCaption?: string;
  color?: string;
  roleOrTag?: string;
  aliases?: string[];
  x: number;
  y: number;
  width?: number;
  height?: number;
  linkedSceneId?: string;
  act?: 1 | 2 | 3;
}

export type CanvasRelationType =
  | 'causes'
  | 'conflict'
  | 'foreshadows'
  | 'bond'
  | 'timeline'
  | 'custom';

export interface CanvasEdge {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  label: string;
  relationType?: CanvasRelationType;
  lineStyle?: 'solid' | 'dashed' | 'dotted';
}

export type BibleCategory = 'Character' | 'Location' | 'Lore';

export interface BibleEntry {
  id: string;
  name: string;
  category: BibleCategory;
  roleOrTag: string;
  color: string;
  description: string;
}

/**
 * Synchronizes Book Canvas cards and Story Bible entities so they share one single source of truth.
 * Any Bible entry not yet on the Canvas is imported, and the Bible is kept dynamically synchronized.
 */
export function syncCanvasNodesWithBible(
  canvasNodes: CanvasNode[],
  existingBible: BibleEntry[] = []
): { canvasNodes: CanvasNode[]; bible: BibleEntry[] } {
  const mergedNodes = [...canvasNodes];
  const nodeIds = new Set(canvasNodes.map((n) => n.id));
  const nodeTitles = new Set(
    canvasNodes.map((n) => n.title.toLowerCase().trim())
  );

  let autoX = 120;
  let autoY = 120;
  existingBible.forEach((entry, idx) => {
    if (
      !nodeIds.has(entry.id) &&
      !nodeTitles.has(entry.name.toLowerCase().trim())
    ) {
      const cat: CanvasNodeCategory =
        entry.category === 'Character'
          ? 'character'
          : entry.category === 'Location'
            ? 'location'
            : 'lore';

      mergedNodes.push({
        id: entry.id,
        title: entry.name,
        category: cat,
        summary: entry.roleOrTag || '',
        notes: entry.description || '',
        color: entry.color,
        roleOrTag: entry.roleOrTag,
        x: autoX + (idx % 4) * 340,
        y: autoY + Math.floor(idx / 4) * 260,
      });
      nodeIds.add(entry.id);
      nodeTitles.add(entry.name.toLowerCase().trim());
    }
  });

  const syncedBible: BibleEntry[] = mergedNodes.map((node) => {
    const defaultColor =
      node.category === 'character'
        ? '#6366f1'
        : node.category === 'location'
          ? '#10b981'
          : node.category === 'plot'
            ? '#f59e0b'
            : node.category === 'item'
              ? '#ec4899'
              : '#8b5cf6';

    const bibleCat: BibleCategory =
      node.category === 'character'
        ? 'Character'
        : node.category === 'location'
          ? 'Location'
          : 'Lore';

    return {
      id: node.id,
      name: node.title,
      category: bibleCat,
      roleOrTag: node.roleOrTag || node.summary || node.category,
      color: node.color || defaultColor,
      description: node.notes || node.summary || '',
    };
  });

  return { canvasNodes: mergedNodes, bible: syncedBible };
}

export type TrimSizeId = '6x9' | '5.5x8.5' | 'a5' | '8.5x11';

export type PaperThemeId = 'paper' | 'sepia' | 'e-ink' | 'dark';

export type BookFontFamilyId =
  | 'serif'
  | 'garamond'
  | 'crimson'
  | 'merriweather'
  | 'sans'
  | 'mono';

export type SceneBreakOrnamentId =
  | 'stars'
  | 'asterism'
  | 'fleuron'
  | 'diamond-rule'
  | 'diamonds'
  | 'section';

export const SCENE_BREAK_ORNAMENTS: Record<
  SceneBreakOrnamentId,
  { label: string; glyph: string }
> = {
  stars: { label: 'Classic Stars (* * *)', glyph: '* * *' },
  asterism: { label: 'Asterism (⁂)', glyph: '⁂' },
  fleuron: { label: 'Fleuron / Aldus Leaf (❦)', glyph: '❦' },
  'diamond-rule': { label: 'Diamond Rule (— ✦ —)', glyph: '— ✦ —' },
  diamonds: { label: 'Three Diamonds (❖ ❖ ❖)', glyph: '❖ ❖ ❖' },
  section: { label: 'Section Silcrow (§)', glyph: '§' },
};

/**
 * Resolves the display/export glyph for a scene break block or inter-scene divider.
 * Respects custom text if the user typed or inserted a specific symbol, while correctly
 * applying the project's selected ornament (e.g. ⁂, ❦, — ✦ —, ❖ ❖ ❖, §) when default or blank.
 */
export function resolveSceneBreakGlyph(
  blockText?: string,
  configuredOrnament?: SceneBreakOrnamentId
): string {
  const configuredGlyph =
    (configuredOrnament && SCENE_BREAK_ORNAMENTS[configuredOrnament]?.glyph) || '* * *';
  if (!blockText || !blockText.trim()) return configuredGlyph;
  const trimmed = blockText.trim();
  const normalizedStars = trimmed.replace(/\s+/g, ' ');
  // If blockText was just a generic placeholder ('* * *', '*   *   *', '***', '#') and user configured a specific ornament, use the chosen ornament!
  if (
    (normalizedStars === '* * *' || trimmed === '***' || trimmed === '#') &&
    configuredOrnament &&
    configuredOrnament !== 'stars'
  ) {
    return configuredGlyph;
  }
  return trimmed;
}

export interface PageLayoutConfig {
  trimSize: TrimSizeId;
  spreadView: boolean;
  showBindingGutter: boolean;
  showRunningHeaders: boolean;
  showBlockDomBorders: boolean;
  firstLineIndent: boolean;
  dropCapFirstParagraph: boolean;
  fontFamily: BookFontFamilyId;
  fontSizePx: number;
  lineHeight?: number;
  paperTheme?: PaperThemeId;
  typewriterScrolling?: boolean;
  focusSpotlight?: boolean;
  smartTypography?: boolean;
  spellcheckEnabled?: boolean;
  sceneBreakOrnament?: SceneBreakOrnamentId;
  /** Optional Three-Act Structure badges (Act 1: Setup, Act 2: Confrontation, Act 3: Resolution) */
  showActLabels?: boolean;
  wordsPerPageTarget: number;
}

export interface FrontBackMatterConfig {
  includeCopyright: boolean;
  copyrightYear: string;
  copyrightHolder: string;
  isbn?: string;
  publisherName?: string;
  includeDedication: boolean;
  dedicationText: string;
  includeEpigraphPage: boolean;
  epigraphText: string;
  epigraphAttribution?: string;
  includeAcknowledgments: boolean;
  acknowledgmentsText: string;
  includeAboutAuthor: boolean;
  aboutAuthorText: string;
}

export interface ProjectBackupEntry {
  id: string;
  timestamp: string; // ISO date-time string
  label: string;
  totalWords: number;
  chapterCount: number;
  sceneCount: number;
  diskPath?: string;
  chaptersSnapshot: ChapterNode[];
}

export interface NovelProject {
  schemaVersion?: number;
  id: string;
  title: string;
  author: string;
  genre: string;
  filePath?: string;
  targetWordCount?: number;
  lastSavedAt: string;
  chapters: ChapterNode[];
  canvasNodes: CanvasNode[];
  canvasEdges: CanvasEdge[];
  bible: BibleEntry[];
  pageConfig: PageLayoutConfig;
  frontMatter?: FrontBackMatterConfig;
  saveHistory?: ProjectBackupEntry[];
  importedFromRawDoc?: boolean;
}

/**
 * Coalesces adjacent blocks that share the same `paragraphGroupId` and have the same
 * `type === 'narration'` (or identical type when carved from the same parent paragraph).
 * This ensures that when a user selects a line inside a paragraph, turns it into an
 * Epigraph (or Dialogue/Monologue/etc.), and later switches it back to Paragraph ('narration'),
 * it seamlessly merges back into the surrounding paragraph text.
 */
export function normalizeAndCoalesceBlocks(blocks: ParagraphBlock[]): ParagraphBlock[] {
  if (blocks.length <= 1) return blocks;

  const result: ParagraphBlock[] = [];

  for (const block of blocks) {
    const prev = result[result.length - 1];
    if (
      prev &&
      prev.paragraphGroupId &&
      block.paragraphGroupId &&
      prev.paragraphGroupId === block.paragraphGroupId &&
      prev.type === block.type &&
      prev.type !== 'scene-break'
    ) {
      const prevTrimmed = prev.text.trimEnd();
      const currTrimmed = block.text.trimStart();
      const joiner =
        prevTrimmed.length > 0 && currTrimmed.length > 0 ? ' ' : '';
      const mergedComments = [
        ...(prev.inlineComments || []),
        ...(block.inlineComments || []),
      ];
      result[result.length - 1] = {
        ...prev,
        text: `${prevTrimmed}${joiner}${currTrimmed}`,
        tension: Math.max(prev.tension, block.tension),
        note: prev.note || block.note,
        inlineComments: mergedComments.length > 0 ? mergedComments : undefined,
      };
    } else {
      result.push(block);
    }
  }

  return result;
}

export interface LiterarySymbolItem {
  id: string;
  symbol: string;
  wrapPair?: [string, string];
  label: string;
  shortcutHint: string;
  usage: string;
  category: 'punctuation' | 'dialogue' | 'editorial';
}

export const LITERARY_SYMBOLS_CATALOG: LiterarySymbolItem[] = [
  {
    id: 'em-dash',
    symbol: '—',
    label: 'Em-Dash',
    shortcutHint: '-- or Alt+-',
    usage: 'Interrupted speech or parenthetical break',
    category: 'punctuation',
  },
  {
    id: 'en-dash',
    symbol: '–',
    label: 'En-Dash',
    shortcutHint: '1920--1925 or Alt+Shift+-',
    usage: 'Date, number, or page ranges (1914–1918)',
    category: 'punctuation',
  },
  {
    id: 'two-em-dash',
    symbol: '⸺',
    label: '2-Em Omission Dash',
    shortcutHint: '----',
    usage: 'Redacted names or dates (Lady ⸺, 18⸺)',
    category: 'punctuation',
  },
  {
    id: 'ellipsis',
    symbol: '…',
    label: 'Ellipsis',
    shortcutHint: '... or Alt+.',
    usage: 'Trailing off or hesitation in dialogue',
    category: 'punctuation',
  },
  {
    id: 'curly-double',
    symbol: '“”',
    wrapPair: ['“', '”'],
    label: 'Curly Double Quotes',
    shortcutHint: '"..."',
    usage: 'Standard novel dialogue quotation marks',
    category: 'dialogue',
  },
  {
    id: 'curly-single',
    symbol: '‘’',
    wrapPair: ['‘', '’'],
    label: 'Curly Single Quotes',
    shortcutHint: "'...'",
    usage: 'Quote within dialogue or UK dialogue',
    category: 'dialogue',
  },
  {
    id: 'guillemets',
    symbol: '«»',
    wrapPair: ['«', '»'],
    label: 'Guillemets',
    shortcutHint: '<< >>',
    usage: 'Continental dialogue or epistolary quotes',
    category: 'dialogue',
  },
  {
    id: 'apostrophe',
    symbol: '’',
    label: 'Book Apostrophe',
    shortcutHint: "'tis / '90s",
    usage: 'Right-curled apostrophe for elisions (’tis, ’90s)',
    category: 'dialogue',
  },
  {
    id: 'asterism',
    symbol: '⁂',
    label: 'Asterism (Dinkus)',
    shortcutHint: 'Ornament',
    usage: 'Classic literary scene break ornament',
    category: 'editorial',
  },
  {
    id: 'fleuron',
    symbol: '❦',
    label: 'Fleuron (Aldus Leaf)',
    shortcutHint: 'Ornament',
    usage: 'Traditional book chapter/scene ornament',
    category: 'editorial',
  },
  {
    id: 'silcrow',
    symbol: '§',
    label: 'Section Mark (Silcrow)',
    shortcutHint: 'Section',
    usage: 'Legal, archival, or epistolary section marker',
    category: 'editorial',
  },
  {
    id: 'pilcrow',
    symbol: '¶',
    label: 'Pilcrow',
    shortcutHint: 'Paragraph',
    usage: 'Editorial paragraph mark',
    category: 'editorial',
  },
  {
    id: 'dagger',
    symbol: '†',
    label: 'Dagger',
    shortcutHint: 'Footnote',
    usage: 'Literary footnote or epistolary reference',
    category: 'editorial',
  },
  {
    id: 'double-dagger',
    symbol: '‡',
    label: 'Double Dagger',
    shortcutHint: 'Footnote 2',
    usage: 'Secondary footnote marker',
    category: 'editorial',
  },
  {
    id: 'numero',
    symbol: '№',
    label: 'Numero Sign',
    shortcutHint: 'No.',
    usage: 'Archival numbering (File № 42)',
    category: 'editorial',
  },
];

/**
 * Applies book-grade smart typography as the author types:
 * - Numeric ranges `1914--1918` -> `1914–1918` (en-dash)
 * - Four hyphens `----` or `——` -> `⸺` (2-em omission/redaction dash, e.g., "Mr. ⸺" or "18⸺")
 * - `--`, `---`, or live-typed `—-` -> `—` (em-dash)
 * - `...` or `. . .` -> `…` (ellipsis)
 * - `<<` / `>>` -> `«` / `»` (guillemets), `(c)` -> `©`, `(tm)` -> `™`
 * - Leading literary elisions (`'tis`, `'twas`, `'til`, `'em`, `'cause`, `'90s`) -> right-curled apostrophe `’`
 * - Parity-aware & context-aware curly double quotes (`“` / `”`) and single quotes (`‘` / `’`),
 *   accurately distinguishing dialogue interrupted by an em-dash (`“Wait—”`) from dialogue
 *   opening right after an em-dash (`He froze—“Run!”`).
 */
export function applySmartTypography(
  text: string,
  enabled = true
): string {
  if (!enabled || !text) return text;

  let out = text
    // 1. Numeric / date ranges with double hyphen -> En-dash (–)
    .replace(/(\d)--(\d)/g, '$1–$2')
    // 2. Four hyphens or two em-dashes -> 2-Em Omission/Redaction Dash (⸺)
    .replace(/----/g, '⸺')
    .replace(/——/g, '⸺')
    .replace(/—--/g, '⸺')
    // 3. Standard Em-dash (—) including absorbing a 3rd hyphen typed after a live-converted em-dash
    .replace(/---/g, '—')
    .replace(/--/g, '—')
    .replace(/—-/g, '—')
    // 4. Ellipsis (…) from three dots or spaced dots
    .replace(/\. \. \./g, '…')
    .replace(/\.\.\./g, '…')
    // 5. Guillemets & editorial symbols
    .replace(/<</g, '«')
    .replace(/>>/g, '»')
    .replace(/\(c\)/gi, '©')
    .replace(/\(r\)/gi, '®')
    .replace(/\(tm\)/gi, '™');

  // 6. Leading literary elisions & decade abbreviations (must use right-curled apostrophe ’, even if first keystroke turned ' into ‘)
  out = out
    .replace(/(^|[\s([“‘])['‘](\d\ds\b)/g, '$1’$2')
    .replace(
      /(^|[\s([“‘])['‘](tis|twas|twere|twill|twould|til|em|cause|bout|round|gainst|neath|twixt|scuse|fraid|sblood|struth)\b/gi,
      '$1’$2'
    )
    .replace(/(^|[\s([“‘])['‘](n)['‘’](?=\s|$)/gi, '$1’$2’');

  // 7. Mid-word contractions & possessives (e.g. don't, Elena's, o'clock, and redacted possessives like Lady ⸺'s)
  out = out
    .replace(/([A-Za-z0-9⸺])['‘]([A-Za-z])/g, '$1’$2');

  // 8. Parity-aware pass for straight double quotes (") and straight single quotes (')
  let doubleOpen = false;
  let singleOpen = false;
  const chars = Array.from(out);

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const prev = i > 0 ? chars[i - 1] : '';
    const next = i + 1 < chars.length ? chars[i + 1] : '';

    if (ch === '“') {
      doubleOpen = true;
    } else if (ch === '”') {
      doubleOpen = false;
    } else if (ch === '‘') {
      singleOpen = true;
    } else if (ch === '’') {
      const isMidWord = /[A-Za-z0-9]/.test(prev) && /[A-Za-z0-9]/.test(next);
      if (!isMidWord && singleOpen) {
        singleOpen = false;
      }
    } else if (ch === '"') {
      const isAfterOpenContext =
        prev === '' || /[\s([‘«{]/.test(prev);
      const isAfterDashOrEllipsis =
        prev === '—' || prev === '–' || prev === '⸺' || prev === '…';

      if (isAfterOpenContext) {
        chars[i] = '“';
        doubleOpen = true;
      } else if (isAfterDashOrEllipsis) {
        if (doubleOpen) {
          chars[i] = '”';
          doubleOpen = false;
        } else {
          chars[i] = '“';
          doubleOpen = true;
        }
      } else {
        chars[i] = '”';
        doubleOpen = false;
      }
    } else if (ch === "'") {
      const isMidWord = /[A-Za-z0-9]/.test(prev) && /[A-Za-z0-9]/.test(next);
      const isAfterOpenContext =
        prev === '' || /[\s([“«{]/.test(prev);
      const isAfterDashOrEllipsis =
        prev === '—' || prev === '–' || prev === '⸺' || prev === '…';

      if (isMidWord) {
        chars[i] = '’';
      } else if (isAfterOpenContext) {
        chars[i] = '‘';
        singleOpen = true;
      } else if (isAfterDashOrEllipsis) {
        if (singleOpen) {
          chars[i] = '’';
          singleOpen = false;
        } else {
          chars[i] = '‘';
          singleOpen = true;
        }
      } else {
        chars[i] = '’';
        singleOpen = false;
      }
    }
  }

  return chars.join('');
}

/**
 * Retroactively polishes an entire paragraph or imported manuscript block to book-grade novel typography:
 * - Converts spaced hyphens (`word - word` or `word -- word`) to unspaced Chicago-style em-dashes (`word—word`)
 * - Converts numeric ranges (`1914 - 1918` or `1914-1918` between 4-digit years/numbers) to en-dashes (`1914–1918`)
 * - Normalizes existing curly quotes that were mis-curled after em-dashes or leading elisions
 * - Collapses accidental double spaces while preserving intentional line breaks
 */
export function polishManuscriptTypography(text: string): string {
  if (!text) return text;
  let cleaned = text
    // Normalize existing curly quotes back to straight temporarily so parity-aware curly quoting fixes any mis-curled quotes from Word/docs
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    // Convert numeric ranges with hyphen/spaces to en-dash FIRST (before general spaced-hyphen to em-dash)
    .replace(/\b(\d{1,4})\s*[-–]\s*(\d{1,4})\b/g, '$1–$2')
    // Convert spaced hyphens in prose to em-dash
    .replace(/\s+--\s+/g, '—')
    .replace(/\s+-\s+/g, '—')
    // Convert spaced ellipses (. . .) and remove extra space before trailing ellipsis
    .replace(/[ \t]*\. \. \./g, '…')
    // Normalize spaces around em-dashes to Chicago book style (unspaced —)
    .replace(/[ \t]*—[ \t]*/g, '—')
    // Collapse multiple horizontal spaces
    .replace(/[ \t]{2,}/g, ' ');

  return applySmartTypography(cleaned, true);
}

export type InlineFormatMarker = '**' | '*' | '__' | '~~' | '^^';

export interface InlineFormatSpan {
  marker: InlineFormatMarker;
  openStart: number;
  innerStart: number;
  innerEnd: number;
  closeEnd: number;
}

function countConsecutiveCharLeft(str: string, idx: number, ch: string): number {
  let c = 0;
  while (idx - c - 1 >= 0 && str[idx - c - 1] === ch) c++;
  return c;
}

function countConsecutiveCharRight(str: string, idx: number, ch: string): number {
  let c = 0;
  while (idx + c < str.length && str[idx + c] === ch) c++;
  return c;
}

function escapePlainHtmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function markerToHtmlWrapper(marker: InlineFormatMarker): {
  openTag: string;
  closeTag: string;
} {
  switch (marker) {
    case '**':
      return { openTag: '<strong>', closeTag: '</strong>' };
    case '*':
      return { openTag: '<em>', closeTag: '</em>' };
    case '__':
      return { openTag: '<u>', closeTag: '</u>' };
    case '~~':
      return { openTag: '<del>', closeTag: '</del>' };
    case '^^':
      return {
        openTag: '<span style="text-decoration: overline;">',
        closeTag: '</span>',
      };
  }
}

/**
 * Finds all non-empty balanced inline formatting spans on each line of `text`.
 * Supports `**bold**`, `*italic*`, `__underline__`, `~~strikethrough~~`, and `^^overline^^`,
 * including nested/combined `***bold italic***` or `**bold *italic***`.
 */
export function findInlineFormatSpans(text: string): InlineFormatSpan[] {
  if (!text) return [];
  const spans: InlineFormatSpan[] = [];
  const lines = text.split('\n');
  let lineOffset = 0;

  for (const line of lines) {
    const openDouble: Record<'__' | '~~' | '^^', number | null> = {
      __: null,
      '~~': null,
      '^^': null,
    };
    const starStack: Array<{ marker: '**' | '*'; pos: number }> = [];

    let i = 0;
    while (i < line.length) {
      let matchedDouble = false;
      for (const m of ['__', '~~', '^^'] as const) {
        if (line.startsWith(m, i)) {
          const prevPos = openDouble[m];
          if (prevPos === null) {
            openDouble[m] = i;
          } else if (i > prevPos + 2) {
            spans.push({
              marker: m,
              openStart: lineOffset + prevPos,
              innerStart: lineOffset + prevPos + 2,
              innerEnd: lineOffset + i,
              closeEnd: lineOffset + i + 2,
            });
            openDouble[m] = null;
          } else {
            openDouble[m] = null;
          }
          i += 2;
          matchedDouble = true;
          break;
        }
      }
      if (matchedDouble) continue;

      if (line[i] === '*') {
        let k = 0;
        while (line[i + k] === '*') k++;
        let cur = i;
        let rem = k;
        while (rem > 0) {
          if (rem === 1) {
            const idx = [...starStack].reverse().findIndex((s) => s.marker === '*');
            const foundIdx = idx === -1 ? -1 : starStack.length - 1 - idx;
            if (foundIdx !== -1 && cur > starStack[foundIdx].pos + 1) {
              const open = starStack.splice(foundIdx, 1)[0];
              spans.push({
                marker: '*',
                openStart: lineOffset + open.pos,
                innerStart: lineOffset + open.pos + 1,
                innerEnd: lineOffset + cur,
                closeEnd: lineOffset + cur + 1,
              });
            } else if (foundIdx !== -1) {
              starStack.splice(foundIdx, 1);
            } else {
              starStack.push({ marker: '*', pos: cur });
            }
            cur += 1;
            rem -= 1;
          } else if (rem === 2) {
            const idx = [...starStack].reverse().findIndex((s) => s.marker === '**');
            const foundIdx = idx === -1 ? -1 : starStack.length - 1 - idx;
            if (foundIdx !== -1 && cur > starStack[foundIdx].pos + 2) {
              const open = starStack.splice(foundIdx, 1)[0];
              spans.push({
                marker: '**',
                openStart: lineOffset + open.pos,
                innerStart: lineOffset + open.pos + 2,
                innerEnd: lineOffset + cur,
                closeEnd: lineOffset + cur + 2,
              });
            } else if (foundIdx !== -1) {
              starStack.splice(foundIdx, 1);
            } else {
              starStack.push({ marker: '**', pos: cur });
            }
            cur += 2;
            rem -= 2;
          } else {
            // 3+ stars: close active bold/italic in LIFO order before opening new ones
            const top = starStack[starStack.length - 1];
            const hasBold = starStack.some((s) => s.marker === '**');
            const hasItalic = starStack.some((s) => s.marker === '*');

            if (top?.marker === '*' && hasBold) {
              const open = starStack.pop()!;
              if (cur > open.pos + 1) {
                spans.push({
                  marker: '*',
                  openStart: lineOffset + open.pos,
                  innerStart: lineOffset + open.pos + 1,
                  innerEnd: lineOffset + cur,
                  closeEnd: lineOffset + cur + 1,
                });
              }
              cur += 1;
              rem -= 1;
            } else if (top?.marker === '**' && hasItalic) {
              const open = starStack.pop()!;
              if (cur > open.pos + 2) {
                spans.push({
                  marker: '**',
                  openStart: lineOffset + open.pos,
                  innerStart: lineOffset + open.pos + 2,
                  innerEnd: lineOffset + cur,
                  closeEnd: lineOffset + cur + 2,
                });
              }
              cur += 2;
              rem -= 2;
            } else if (hasBold) {
              const bIdx = [...starStack]
                .reverse()
                .findIndex((s) => s.marker === '**');
              const open = starStack.splice(starStack.length - 1 - bIdx, 1)[0];
              if (cur > open.pos + 2) {
                spans.push({
                  marker: '**',
                  openStart: lineOffset + open.pos,
                  innerStart: lineOffset + open.pos + 2,
                  innerEnd: lineOffset + cur,
                  closeEnd: lineOffset + cur + 2,
                });
              }
              cur += 2;
              rem -= 2;
            } else if (hasItalic) {
              const iIdx = [...starStack]
                .reverse()
                .findIndex((s) => s.marker === '*');
              const open = starStack.splice(starStack.length - 1 - iIdx, 1)[0];
              if (cur > open.pos + 1) {
                spans.push({
                  marker: '*',
                  openStart: lineOffset + open.pos,
                  innerStart: lineOffset + open.pos + 1,
                  innerEnd: lineOffset + cur,
                  closeEnd: lineOffset + cur + 1,
                });
              }
              cur += 1;
              rem -= 1;
            } else {
              starStack.push({ marker: '**', pos: cur });
              cur += 2;
              rem -= 2;
            }
          }
        }
        i += k;
        continue;
      }

      i += 1;
    }

    lineOffset += line.length + 1;
  }

  return spans.sort((a, b) => a.openStart - b.openStart);
}

function selectionIncludesMarker(
  selected: string,
  marker: InlineFormatMarker
): boolean {
  const mLen = marker.length;
  if (selected.length <= mLen * 2) return false;
  if (marker === '*') {
    const lead = countConsecutiveCharRight(selected, 0, '*');
    const trail = countConsecutiveCharLeft(selected, selected.length, '*');
    return (
      lead >= 1 &&
      trail >= 1 &&
      lead + trail < selected.length &&
      lead % 2 === 1 &&
      trail % 2 === 1
    );
  }
  if (marker === '**') {
    const lead = countConsecutiveCharRight(selected, 0, '*');
    const trail = countConsecutiveCharLeft(selected, selected.length, '*');
    return lead >= 2 && trail >= 2 && lead + trail < selected.length;
  }
  return selected.startsWith(marker) && selected.endsWith(marker);
}

function boundariesHaveMarker(
  fullText: string,
  start: number,
  end: number,
  marker: InlineFormatMarker
): boolean {
  const mLen = marker.length;
  if (start < mLen || end + mLen > fullText.length) return false;
  if (marker === '*') {
    const left = countConsecutiveCharLeft(fullText, start, '*');
    const right = countConsecutiveCharRight(fullText, end, '*');
    return left >= 1 && right >= 1 && left % 2 === 1 && right % 2 === 1;
  }
  if (marker === '**') {
    const left = countConsecutiveCharLeft(fullText, start, '*');
    const right = countConsecutiveCharRight(fullText, end, '*');
    return left >= 2 && right >= 2;
  }
  return (
    fullText.slice(start - mLen, start) === marker &&
    fullText.slice(end, end + mLen) === marker
  );
}

/**
 * Toggles inline Markdown-style span formatting (`**bold**`, `*italic*`, `__underline__`, `~~strikethrough~~`, `^^overline^^`)
 * around the selected text range `[selStart, selEnd]`, or expands a collapsed caret to its enclosing word/span.
 */
export function toggleInlineFormattingWrapper(
  fullText: string,
  selStart: number,
  selEnd: number,
  marker: InlineFormatMarker
): { nextText: string; nextSelStart: number; nextSelEnd: number } {
  const start = Math.max(0, Math.min(selStart, selEnd));
  const end = Math.min(fullText.length, Math.max(selStart, selEnd));
  const selected = fullText.slice(start, end);
  const mLen = marker.length;

  // Case 1: The selection itself already starts and ends with the marker
  if (end > start && selectionIncludesMarker(selected, marker)) {
    const unwrapped = selected.slice(mLen, selected.length - mLen);
    const nextText =
      fullText.slice(0, start) + unwrapped + fullText.slice(end);
    return {
      nextText,
      nextSelStart: start,
      nextSelEnd: start + unwrapped.length,
    };
  }

  // Case 2: The characters immediately outside `[start, end]` are the marker
  if (end > start && boundariesHaveMarker(fullText, start, end, marker)) {
    const nextText =
      fullText.slice(0, start - mLen) +
      selected +
      fullText.slice(end + mLen);
    return {
      nextText,
      nextSelStart: start - mLen,
      nextSelEnd: end - mLen,
    };
  }

  // Case 2B: Caret (or partial selection) sits inside an existing `marker...marker` span on the same line -> unwrap it
  const spans = findInlineFormatSpans(fullText);
  const enclosingSpan = spans.find(
    (sp) =>
      sp.marker === marker &&
      start >= sp.openStart &&
      end <= sp.closeEnd
  );
  if (enclosingSpan && (start === end || (start >= enclosingSpan.innerStart && end <= enclosingSpan.innerEnd))) {
    const innerContent = fullText.slice(
      enclosingSpan.innerStart,
      enclosingSpan.innerEnd
    );
    const nextText =
      fullText.slice(0, enclosingSpan.openStart) +
      innerContent +
      fullText.slice(enclosingSpan.closeEnd);
    const openDelta = enclosingSpan.innerStart - enclosingSpan.openStart;
    if (start === end) {
      const nextCaret = Math.max(
        enclosingSpan.openStart,
        Math.min(
          enclosingSpan.openStart + innerContent.length,
          start - openDelta
        )
      );
      return {
        nextText,
        nextSelStart: nextCaret,
        nextSelEnd: nextCaret,
      };
    }
    return {
      nextText,
      nextSelStart: start - openDelta,
      nextSelEnd: end - openDelta,
    };
  }

  // Case 3: When caret is collapsed (start === end), expand to the current word first if inside one
  let wrapStart = start;
  let wrapEnd = end;
  if (wrapStart === wrapEnd) {
    const wordCharRe = /[A-Za-z0-9’'-]/;
    let wStart = wrapStart;
    let wEnd = wrapEnd;
    while (wStart > 0 && wordCharRe.test(fullText[wStart - 1])) wStart--;
    while (wEnd < fullText.length && wordCharRe.test(fullText[wEnd])) wEnd++;
    if (wEnd > wStart) {
      wrapStart = wStart;
      wrapEnd = wEnd;
      if (boundariesHaveMarker(fullText, wrapStart, wrapEnd, marker)) {
        const inner = fullText.slice(wrapStart, wrapEnd);
        const nextText =
          fullText.slice(0, wrapStart - mLen) +
          inner +
          fullText.slice(wrapEnd + mLen);
        return {
          nextText,
          nextSelStart: wrapStart - mLen,
          nextSelEnd: wrapEnd - mLen,
        };
      }
    }
  }

  // Wrap selection (or expanded word, or placeholder `'text'` when cursor is on whitespace/empty block)
  const targetInner =
    wrapEnd > wrapStart ? fullText.slice(wrapStart, wrapEnd) : 'text';
  const wrapped = `${marker}${targetInner}${marker}`;
  const nextText =
    fullText.slice(0, wrapStart) + wrapped + fullText.slice(wrapEnd);
  return {
    nextText,
    nextSelStart: wrapStart + mLen,
    nextSelEnd: wrapStart + mLen + targetInner.length,
  };
}

/**
 * Renders formatted text within a slice range `[rangeStart, rangeEnd)` (using full-slice spans)
 * into clean nested HTML tokens, optionally emitting `data-fmt-open`/`data-fmt-close` wrappers
 * so `contentEditable` preserves 1-to-1 character offsets with `block.text`.
 */
export function renderFormattedRangeHtml(
  fullText: string,
  rangeStart: number,
  rangeEnd: number,
  options: {
    alreadyEscaped?: boolean;
    includeDataFmtAttrs?: boolean;
    convertNewlines?: boolean;
  } = {}
): string {
  const {
    alreadyEscaped = false,
    includeDataFmtAttrs = false,
    convertNewlines = false,
  } = options;

  const formatPlainChunk = (chunk: string): string => {
    const base = alreadyEscaped ? chunk : escapePlainHtmlText(chunk);
    return convertNewlines ? base.replace(/\n/g, '<br>') : base;
  };

  if (rangeEnd <= rangeStart) return '';

  const allSpans = findInlineFormatSpans(fullText);
  if (allSpans.length === 0) {
    return formatPlainChunk(fullText.slice(rangeStart, rangeEnd));
  }

  // Collect character-interval events over [rangeStart, rangeEnd)
  type OpenPiece = {
    span: InlineFormatSpan;
    openStr: string;
    closeStr: string;
    children: Array<OpenPiece | { type: 'text'; text: string }>;
  };

  const root: { children: Array<OpenPiece | { type: 'text'; text: string }> } = {
    children: [],
  };
  const activeStack: OpenPiece[] = [];

  const appendNode = (node: OpenPiece | { type: 'text'; text: string }) => {
    const parent =
      activeStack.length > 0 ? activeStack[activeStack.length - 1] : root;
    parent.children.push(node);
  };

  // Initialize spans that are already active (innerStart <= rangeStart < innerEnd) at rangeStart
  for (const sp of allSpans) {
    if (sp.innerStart <= rangeStart && rangeStart < sp.innerEnd) {
      // Check if opening delimiter lies partially inside [rangeStart, innerStart)?
      const openSliceStart = Math.max(rangeStart, sp.openStart);
      const openSliceEnd = Math.max(openSliceStart, sp.innerStart);
      const openStr =
        openSliceEnd > openSliceStart && sp.openStart >= rangeStart
          ? fullText.slice(openSliceStart, openSliceEnd)
          : '';
      const piece: OpenPiece = {
        span: sp,
        openStr,
        closeStr: '',
        children: [],
      };
      appendNode(piece);
      activeStack.push(piece);
    }
  }

  const upcomingSpans = allSpans.filter(
    (sp) => sp.openStart >= rangeStart && sp.openStart < rangeEnd
  );
  let nextSpanIdx = 0;
  let pos = rangeStart;

  while (pos < rangeEnd) {
    // 1. Check if any active span closes at `pos` (innerEnd === pos)
    const closingIdx = activeStack.findIndex((p) => p.span.innerEnd === pos);
    if (closingIdx !== -1) {
      const closingPiece = activeStack[closingIdx];
      const splitAbove: InlineFormatSpan[] = [];
      while (activeStack.length - 1 > closingIdx) {
        const popped = activeStack.pop()!;
        popped.closeStr = '';
        splitAbove.push(popped.span);
      }
      activeStack.pop();
      const closeSliceEnd = Math.min(rangeEnd, closingPiece.span.closeEnd);
      closingPiece.closeStr = fullText.slice(pos, closeSliceEnd);

      // Advance pos past closing delimiter inside [rangeStart, rangeEnd)
      pos = closeSliceEnd;

      // Reopen any temporarily split spans in outer-to-inner order
      for (let s = splitAbove.length - 1; s >= 0; s--) {
        const reopenPiece: OpenPiece = {
          span: splitAbove[s],
          openStr: '',
          closeStr: '',
          children: [],
        };
        appendNode(reopenPiece);
        activeStack.push(reopenPiece);
      }
      continue;
    }

    // 2. Check if an upcoming span opens at `pos`
    if (
      nextSpanIdx < upcomingSpans.length &&
      upcomingSpans[nextSpanIdx].openStart === pos
    ) {
      const sp = upcomingSpans[nextSpanIdx++];
      const innerEntry = Math.min(rangeEnd, sp.innerStart);
      const piece: OpenPiece = {
        span: sp,
        openStr: fullText.slice(sp.openStart, innerEntry),
        closeStr: '',
        children: [],
      };
      appendNode(piece);
      activeStack.push(piece);
      pos = innerEntry;
      continue;
    }

    // 3. Emit plain text up to the next boundary (openStart, active innerEnd, or rangeEnd)
    let nextBoundary = rangeEnd;
    if (nextSpanIdx < upcomingSpans.length) {
      nextBoundary = Math.min(
        nextBoundary,
        upcomingSpans[nextSpanIdx].openStart
      );
    }
    for (const p of activeStack) {
      if (p.span.innerEnd > pos) {
        nextBoundary = Math.min(nextBoundary, p.span.innerEnd);
      }
    }

    if (nextBoundary > pos) {
      // Note: skip if pos sits inside an unclosed opening delimiter we couldn't emit
      appendNode({ type: 'text', text: fullText.slice(pos, nextBoundary) });
      pos = nextBoundary;
    } else {
      // Safety progress guard
      appendNode({ type: 'text', text: fullText.slice(pos, pos + 1) });
      pos += 1;
    }
  }

  const serializeNodes = (
    nodes: Array<OpenPiece | { type: 'text'; text: string }>
  ): string => {
    let out = '';
    for (const node of nodes) {
      if ('type' in node && node.type === 'text') {
        out += formatPlainChunk(node.text);
      } else {
        const piece = node as OpenPiece;
        const innerHtml = serializeNodes(piece.children);
        const { openTag, closeTag } = markerToHtmlWrapper(piece.span.marker);
        const contentHtml = `${openTag}${innerHtml}${closeTag}`;
        if (includeDataFmtAttrs) {
          out += `<span data-fmt-open="${piece.openStr}" data-fmt-close="${piece.closeStr}">${contentHtml}</span>`;
        } else {
          out += contentHtml;
        }
      }
    }
    return out;
  };

  return serializeNodes(root.children);
}

/**
 * Renders slice text for live WYSIWYG editing inside `EditableSliceView`, preserving
 * 1-to-1 marked character offsets via `data-fmt-open`/`data-fmt-close` wrapper spans.
 */
export function renderSliceDomWithFormatTags(
  rawSliceText: string,
  fullBlockText?: string,
  sliceStart = 0,
  sliceEnd = rawSliceText.length
): string {
  if (fullBlockText !== undefined) {
    return renderFormattedRangeHtml(fullBlockText, sliceStart, sliceEnd, {
      alreadyEscaped: false,
      includeDataFmtAttrs: true,
      convertNewlines: true,
    });
  }
  return renderFormattedRangeHtml(rawSliceText, 0, rawSliceText.length, {
    alreadyEscaped: false,
    includeDataFmtAttrs: true,
    convertNewlines: true,
  });
}

/**
 * Converts inline span markers (`**bold**`, `*italic*`, `__underline__`, `~~strikethrough~~`, `^^overline^^`)
 * inside already HTML-escaped text into semantic HTML tags (`<strong>`, `<em>`, `<u>`, `<del>`, overline `<span>`).
 */
export function renderInlineFormattedHtml(escapedHtml: string): string {
  if (!escapedHtml) return '';
  return renderFormattedRangeHtml(escapedHtml, 0, escapedHtml.length, {
    alreadyEscaped: true,
    includeDataFmtAttrs: false,
    convertNewlines: false,
  });
}

export function createDefaultFrontMatter(
  author = 'Author',
  year = String(new Date().getFullYear())
): FrontBackMatterConfig {
  return {
    includeCopyright: true,
    copyrightYear: year,
    copyrightHolder: author,
    isbn: '',
    publisherName: 'Inked Independent Press',
    includeDedication: false,
    dedicationText: 'For those who read between the lines.',
    includeEpigraphPage: false,
    epigraphText: '',
    epigraphAttribution: '',
    includeAcknowledgments: false,
    acknowledgmentsText: '',
    includeAboutAuthor: false,
    aboutAuthorText: '',
  };
}

/**
 * Strictly validates an embedded image data URL so untrusted `.ink` files cannot inject
 * `javascript:`, `data:image/svg+xml`, quotes, or remote tracking URLs into exported HTML or previews.
 */
export function sanitizeImageDataUrl(raw?: string): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (
    /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(
      trimmed
    )
  ) {
    return trimmed;
  }
  return '';
}

/**
 * Validates and migrates any loaded `.ink` JSON object to the latest schema version (`CURRENT_INK_SCHEMA_VERSION`).
 */
export function migrateAndValidateProject(raw: unknown): NovelProject | null {
  if (!raw || typeof raw !== 'object') return null;
  const candidate = raw as Partial<NovelProject>;
  if (!Array.isArray(candidate.chapters) || candidate.chapters.length === 0) {
    return null;
  }

  const defaultConfig: PageLayoutConfig = {
    trimSize: '6x9',
    spreadView: false,
    showBindingGutter: true,
    showRunningHeaders: true,
    showBlockDomBorders: false,
    firstLineIndent: true,
    dropCapFirstParagraph: true,
    fontFamily: 'serif',
    fontSizePx: 16,
    lineHeight: 1.72,
    paperTheme: 'paper',
    typewriterScrolling: false,
    focusSpotlight: false,
    smartTypography: true,
    spellcheckEnabled: true,
    showActLabels: false,
    wordsPerPageTarget: 260,
  };

  const resolvedAuthor = candidate.author || 'Author';

  return {
    schemaVersion: CURRENT_INK_SCHEMA_VERSION,
    id: candidate.id || `proj-${Date.now()}`,
    title: candidate.title || 'Untitled Manuscript',
    author: resolvedAuthor,
    genre: candidate.genre || 'Novel',
    filePath: candidate.filePath,
    targetWordCount: candidate.targetWordCount || 50000,
    lastSavedAt: candidate.lastSavedAt || new Date().toISOString(),
    chapters: candidate.chapters.map((ch, cIdx) => ({
      id: ch.id || `ch-${cIdx + 1}`,
      title: ch.title || `Chapter ${cIdx + 1}`,
      act: ch.act === 1 || ch.act === 2 || ch.act === 3 ? ch.act : 1,
      scenes: Array.isArray(ch.scenes)
        ? ch.scenes.map((sc, sIdx) => ({
          id: sc.id || `sc-${cIdx + 1}-${sIdx + 1}`,
          title: sc.title || `Scene ${sIdx + 1}`,
          synopsis: sc.synopsis || '',
          status: sc.status || 'Drafted',
          povCharacterId: sc.povCharacterId,
          swimlaneId: sc.swimlaneId,
          wordCountGoal: sc.wordCountGoal || 300,
          blocks: Array.isArray(sc.blocks) ? sc.blocks : [],
          snapshots: Array.isArray(sc.snapshots) ? sc.snapshots : [],
          attachments: Array.isArray(sc.attachments)
            ? sc.attachments
                .map((att) => ({
                  ...att,
                  dataUrl: sanitizeImageDataUrl(att.dataUrl),
                }))
                .filter((att) => Boolean(att.dataUrl))
            : [],
        }))
        : [],
    })),
    canvasNodes: Array.isArray(candidate.canvasNodes)
      ? candidate.canvasNodes.map((node) => ({
          ...node,
          imageUrl: sanitizeImageDataUrl(node.imageUrl) || undefined,
        }))
      : [],
    canvasEdges: Array.isArray(candidate.canvasEdges) ? candidate.canvasEdges : [],
    bible: Array.isArray(candidate.bible) ? candidate.bible : [],
    pageConfig: {
      ...defaultConfig,
      ...(candidate.pageConfig || {}),
      smartTypography:
        candidate.pageConfig?.smartTypography !== undefined
          ? candidate.pageConfig.smartTypography
          : true,
      spellcheckEnabled:
        candidate.pageConfig?.spellcheckEnabled !== undefined
          ? candidate.pageConfig.spellcheckEnabled
          : true,
    },
    frontMatter: {
      ...createDefaultFrontMatter(resolvedAuthor),
      ...(candidate.frontMatter || {}),
    },
    saveHistory: Array.isArray(candidate.saveHistory) ? candidate.saveHistory : [],
    importedFromRawDoc: Boolean(candidate.importedFromRawDoc),
  };
}

/**
 * Returns true if a backup entry was created automatically (15-minute auto-backup)
 * rather than saved manually by the author.
 */
export function isAutoBackupLabel(label: string): boolean {
  return (label || '').trim().toLowerCase().startsWith('auto-backup');
}

/**
 * Keeps at most `maxAutoBackups` (default 5) newest auto-backup entries for a project
 * while preserving ALL manual user checkpoints intact.
 */
export function pruneProjectSaveHistory(
  entries: ProjectBackupEntry[],
  maxAutoBackups = 5
): ProjectBackupEntry[] {
  let autoCount = 0;
  const kept: ProjectBackupEntry[] = [];
  for (const entry of entries) {
    if (isAutoBackupLabel(entry.label)) {
      if (autoCount < maxAutoBackups) {
        kept.push(entry);
        autoCount++;
      }
    } else {
      kept.push(entry);
    }
  }
  return kept;
}

/**
 * Updates leading sequential `Chapter N` and `Scene N` numbers cleanly after dragging,
 * reordering, or deleting chapters/scenes while preserving custom subtitles & separators.
 */
export function renumberChaptersAndScenes(chapters: ChapterNode[]): ChapterNode[] {
  return chapters.map((ch, chIdx) => {
    const nextChNum = chIdx + 1;
    const updatedChTitle = ch.title.replace(
      /^(\s*chapter\s+)\d+\b/i,
      `$1${nextChNum}`
    );
    const updatedScenes = ch.scenes.map((sc, scIdx) => {
      const nextScNum = scIdx + 1;
      const updatedScTitle = sc.title.replace(
        /^(\s*scene\s+)\d+\b/i,
        `$1${nextScNum}`
      );
      return updatedScTitle === sc.title ? sc : { ...sc, title: updatedScTitle };
    });
    return {
      ...ch,
      title: updatedChTitle,
      scenes: updatedScenes,
    };
  });
}
