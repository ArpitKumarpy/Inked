import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChapterNode,
  createDefaultFrontMatter,
  FrontBackMatterConfig,
  NovelProject,
  renderInlineFormattedHtml,
  resolveSceneBreakGlyph,
  sanitizeImageDataUrl,
} from '../types/novel';
import {
  detectSceneBreakGlyph,
  paginateBookChaptersIntoPages,
  paginateItemsByUnitBudget,
  PAPER_EXPORT_THEMES,
  renderExportInlineSegmentHtml,
  renderExportSliceHtml,
  TRIM_SPECS,
} from '../lib/bookPaginator';
import {
  exportBinaryManuscriptFile,
  exportManuscriptFile,
  getDefaultExportDirectory,
  getDefaultExportsDirectorySync,
  importDocumentFileNativeOrWeb,
  pickExportDirectory,
  saveDesktopSettings,
} from '../lib/tauriBridge';
import {
  generateDocxBytes,
  generateEpub3Bytes,
} from '../lib/docImporterAndZip';
import {
  BookOpen,
  Check,
  Download,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  FolderUp,
  Printer,
  Sparkles,
  X,
} from 'lucide-react';

export type ExportFormatId =
  | 'epub3-binary'
  | 'docx-binary'
  | 'ms-word-doc'
  | 'print-pdf-book'
  | 'ebook-html'
  | 'markdown'
  | 'ink-bundle';

interface BookExportModalProps {
  isOpen: boolean;
  project: NovelProject;
  availableProjects?: NovelProject[];
  initialProjectId?: string;
  initialFormat?: ExportFormatId;
  activeChapterId: string;
  onClose: () => void;
  onImportProjectFile: (imported: NovelProject) => void;
  onExportComplete: (statusMessage: string) => void;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function toRomanNumeral(num: number): string {
  const table: Array<[number, string]> = [
    [1000, 'm'],
    [900, 'cm'],
    [500, 'd'],
    [400, 'cd'],
    [100, 'c'],
    [90, 'xc'],
    [50, 'l'],
    [40, 'xl'],
    [10, 'x'],
    [9, 'ix'],
    [5, 'v'],
    [4, 'iv'],
    [1, 'i'],
  ];
  let n = Math.max(1, Math.floor(num));
  let res = '';
  for (const [val, sym] of table) {
    while (n >= val) {
      res += sym;
      n -= val;
    }
  }
  return res;
}

function countChapterWords(chapters: ChapterNode[]): number {
  let total = 0;
  chapters.forEach((ch) =>
    ch.scenes.forEach((sc) =>
      sc.blocks.forEach((b) => {
        total += b.text.trim() ? b.text.trim().split(/\s+/).length : 0;
      })
    )
  );
  return total;
}

export const BookExportModal: React.FC<BookExportModalProps> = ({
  isOpen,
  project: fallbackProject,
  availableProjects,
  initialProjectId,
  initialFormat,
  activeChapterId,
  onClose,
  onImportProjectFile,
  onExportComplete,
}) => {
  const projectList =
    availableProjects && availableProjects.length > 0
      ? availableProjects
      : [fallbackProject];

  const [selectedProjectId, setSelectedProjectId] = useState<string>(
    initialProjectId || fallbackProject.id
  );
  const project =
    projectList.find((p) => p.id === selectedProjectId) || fallbackProject;

  const [selectedFormat, setSelectedFormat] =
    useState<ExportFormatId>(initialFormat || 'ms-word-doc');
  const [exportScope, setExportScope] = useState<'book' | 'chapter'>('book');
  const [selectedChapterId, setSelectedChapterId] =
    useState<string>(activeChapterId);

  // Configurable Export Options
  const [exportPaperMode, setExportPaperMode] = useState<'editor' | 'white'>(
    'editor'
  );
  const [includeImagesInDocs, setIncludeImagesInDocs] = useState<boolean>(true);
  const [preserveEditorFormattingInDocs, setPreserveEditorFormattingInDocs] =
    useState<boolean>(true);
  const [manuscriptFont, setManuscriptFont] = useState<
    'Courier New' | 'Times New Roman'
  >('Courier New');
  const [includeTitlePage, setIncludeTitlePage] = useState<boolean>(true);
  const [includeTableOfContents, setIncludeTableOfContents] =
    useState<boolean>(true);
  const [includeBibleAppendix, setIncludeBibleAppendix] =
    useState<boolean>(false);
  const [includeSceneSynopses, setIncludeSceneSynopses] =
    useState<boolean>(false);
  const [authorEmailOrContact, setAuthorEmailOrContact] = useState<string>(
    'author@inked-studio.local'
  );
  const [frontMatter, setFrontMatter] = useState<FrontBackMatterConfig>(() =>
    project.frontMatter || createDefaultFrontMatter(project.author)
  );
  const [showFrontMatterEditor, setShowFrontMatterEditor] =
    useState<boolean>(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [defaultExportDir, setDefaultExportDir] = useState<string>(() =>
    getDefaultExportsDirectorySync()
  );
  const [exportDir, setExportDir] = useState<string>(() =>
    getDefaultExportsDirectorySync()
  );

  useEffect(() => {
    getDefaultExportDirectory().then((dir) => {
      if (dir) {
        setDefaultExportDir(dir);
        setExportDir(dir);
      }
    });
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const nextProjId = initialProjectId || fallbackProject.id;
    setSelectedProjectId(nextProjId);
    if (initialFormat) {
      setSelectedFormat(initialFormat);
    }
    const targetProj =
      projectList.find((p) => p.id === nextProjId) || fallbackProject;
    setFrontMatter(
      targetProj.frontMatter || createDefaultFrontMatter(targetProj.author)
    );
    const hasActiveCh = targetProj.chapters.some(
      (c) => c.id === activeChapterId
    );
    setSelectedChapterId(
      hasActiveCh ? activeChapterId : targetProj.chapters[0]?.id || ''
    );
    if (!hasActiveCh) {
      setExportScope('book');
    }
    setExportNotice(null);
  }, [isOpen, initialProjectId, initialFormat, fallbackProject.id, activeChapterId]);

  const handleSelectTargetProject = (nextProjId: string) => {
    setSelectedProjectId(nextProjId);
    const targetProj =
      projectList.find((p) => p.id === nextProjId) || fallbackProject;
    setFrontMatter(
      targetProj.frontMatter || createDefaultFrontMatter(targetProj.author)
    );
    setSelectedChapterId(targetProj.chapters[0]?.id || '');
    setExportScope('book');
    setExportNotice(null);
  };

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const effectiveChapterId = project.chapters.some(
    (c) => c.id === selectedChapterId
  )
    ? selectedChapterId
    : project.chapters[0]?.id || '';

  const targetChapters: ChapterNode[] = useMemo(
    () =>
      exportScope === 'book'
        ? project.chapters
        : project.chapters.filter((c) => c.id === effectiveChapterId),
    [exportScope, project.chapters, effectiveChapterId]
  );

  const paginatedBook = useMemo(
    () =>
      paginateBookChaptersIntoPages(targetChapters, project.pageConfig, {
        includeSceneSynopses,
        startPageNumber: 1,
        firstChapterPageReservedLines: 5,
      }),
    [targetChapters, project.pageConfig, includeSceneSynopses]
  );

  const [showAllPreviewPages, setShowAllPreviewPages] = useState<boolean>(false);
  const [previewZoom, setPreviewZoom] = useState<number>(1);

  if (!isOpen) return null;

  const totalWords = countChapterWords(targetChapters);
  const roundedSubmissionWords = Math.max(100, Math.round(totalWords / 100) * 100);
  const totalScenes = targetChapters.reduce(
    (sum, c) => sum + c.scenes.length,
    0
  );
  const trimSpec =
    TRIM_SPECS[project.pageConfig.trimSize] || paginatedBook.params.trimSpec;
  const activePaperTheme =
    exportPaperMode === 'white'
      ? PAPER_EXPORT_THEMES.white
      : PAPER_EXPORT_THEMES[project.pageConfig.paperTheme || 'paper'] ||
        PAPER_EXPORT_THEMES.paper;
  const actualSinglePages = paginatedBook.totalChapterPages;

  const safeSlug =
    project.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '') || 'novel';

  /**
   * 1. Generates Standard Manuscript Format (.doc compatible with MS Word & LibreOffice)
   * Follows Shunn Standard Manuscript Format: 12pt Courier/Times, double-spaced, 1" margins,
   * page 1 contact/word-count header, centered title, 0.5" first-line indents, and '#' scene breaks.
   */
  const buildStandardManuscriptDocHtml = (): string => {
    const surname =
      project.author.trim().split(/\s+/).slice(-1)[0] || 'Author';
    const shortTitle = project.title
      .toUpperCase()
      .split(/\s+/)
      .slice(0, 3)
      .join(' ');

    const bodyParts: string[] = [];

    if (includeTitlePage) {
      bodyParts.push(`
        <div class="ms-header-table">
          <table width="100%" style="border-collapse:collapse;font-family:'${manuscriptFont}',monospace;font-size:12pt;">
            <tr>
              <td align="left" valign="top">
                ${escapeHtml(project.author)}<br/>
                ${escapeHtml(authorEmailOrContact)}<br/>
                Genre: ${escapeHtml(project.genre)}
              </td>
              <td align="right" valign="top">
                Approx. ${roundedSubmissionWords.toLocaleString()} words
              </td>
            </tr>
          </table>
        </div>
        <div style="margin-top:140pt;margin-bottom:48pt;text-align:center;">
          <div style="font-size:14pt;font-weight:bold;text-transform:uppercase;letter-spacing:1px;">
            ${escapeHtml(project.title)}
          </div>
          <div style="margin-top:12pt;font-size:12pt;">
            by ${escapeHtml(project.author)}
          </div>
        </div>
      `);
    }

    targetChapters.forEach((ch, chIdx) => {
      const pageBreakStyle =
        chIdx > 0 || includeTitlePage ? 'page-break-before:always;' : '';
      bodyParts.push(`
        <div style="${pageBreakStyle}padding-top:72pt;margin-bottom:24pt;text-align:center;">
          ${project.pageConfig.showActLabels ? `<div style="font-size:11pt;text-transform:uppercase;letter-spacing:1.5px;">Act ${ch.act}</div>` : ''}
          <h2 style="font-size:12pt;font-weight:bold;text-transform:uppercase;margin:6pt 0 24pt 0;">
            ${escapeHtml(ch.title)}
          </h2>
        </div>
      `);

      ch.scenes.forEach((sc, scIdx) => {
        if (scIdx > 0) {
          bodyParts.push(
            `<p style="text-align:center;text-indent:0;margin:18pt 0;">#</p>`
          );
        }
        if (includeSceneSynopses && sc.synopsis) {
          bodyParts.push(
            `<p style="text-indent:0;font-style:italic;color:#555;margin-bottom:12pt;">[Scene Note: ${escapeHtml(
              sc.synopsis
            )}]</p>`
          );
        }

        if (includeImagesInDocs && sc.attachments && sc.attachments.length > 0) {
          const sortedAtts = [...sc.attachments].sort(
            (a, b) => (a.pageNumber || 1) - (b.pageNumber || 1) || (a.y || 0) - (b.y || 0)
          );
          sortedAtts.forEach((att) => {
            const safeSrc = sanitizeImageDataUrl(att.dataUrl);
            if (!safeSrc) return;
            const safeW = Math.max(32, Math.min(540, Math.round(att.width || 220)));
            const safeH = Math.max(32, Math.min(720, Math.round(att.height || 160)));
            bodyParts.push(
              `<p style="text-align:center;text-indent:0;margin:10pt 0;"><img src="${safeSrc}" alt="${escapeHtml(
                att.name
              )}" width="${safeW}" height="${safeH}" style="max-width:100%;height:auto;" /></p>`
            );
          });
        }

        sc.blocks.forEach((b) => {
          const detectedBreak = detectSceneBreakGlyph(
            b,
            project.pageConfig?.sceneBreakOrnament
          );
          if (detectedBreak !== null) {
            bodyParts.push(
              `<p style="text-align:center;text-indent:0;margin:18pt 0;">#</p>`
            );
            return;
          }
          const formattedBody = renderInlineFormattedHtml(escapeHtml(b.text));
          if (b.type === 'epigraph') {
            bodyParts.push(
              `<p style="margin:12pt 36pt;text-indent:0;font-style:italic;">${formattedBody}</p>`
            );
          } else if (b.type === 'monologue') {
            bodyParts.push(
              `<p style="text-indent:0.5in;margin:0;line-height:200%;"><i>${formattedBody}</i></p>`
            );
          } else {
            bodyParts.push(
              `<p style="text-indent:0.5in;margin:0;line-height:200%;">${formattedBody}</p>`
            );
          }
        });
      });
    });

    bodyParts.push(
      `<p style="text-align:center;text-indent:0;margin-top:36pt;font-weight:bold;">THE END</p>`
    );

    const docPageW = preserveEditorFormattingInDocs ? trimSpec.widthIn : '8.5in';
    const docPageH = preserveEditorFormattingInDocs ? trimSpec.heightIn : '11.0in';
    const docMargin = preserveEditorFormattingInDocs
      ? trimSpec.marginIn
      : '1.0in 1.0in 1.0in 1.0in';
    const docFont = preserveEditorFormattingInDocs
      ? paginatedBook.params.fontStack
      : `'${manuscriptFont}', monospace, serif`;
    const docFontSize = preserveEditorFormattingInDocs
      ? `${paginatedBook.params.fontSizePx}px`
      : '12pt';
    const docLineHeight = preserveEditorFormattingInDocs
      ? `${paginatedBook.params.activeLineHeight}`
      : '200%';

    return `<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(project.title)} — Word Document</title>
  <!--[if gte mso 9]>
  <xml>
    <w:WordDocument>
      <w:View>Print</w:View>
      <w:Zoom>100</w:Zoom>
      <w:DoNotOptimizeForBrowser/>
    </w:WordDocument>
  </xml>
  <![endif]-->
  <style>
    @page Section1 {
      size: ${docPageW} ${docPageH};
      margin: ${docMargin};
      mso-header-margin: 0.5in;
      mso-footer-margin: 0.5in;
    }
    div.Section1 { page: Section1; }
    body {
      font-family: ${docFont};
      font-size: ${docFontSize};
      line-height: ${docLineHeight};
      color: #000000;
      background: #ffffff;
      overflow-wrap: anywhere;
      word-break: break-word;
    }
    p {
      margin: 0;
      line-height: ${docLineHeight};
      font-family: ${docFont};
      font-size: ${docFontSize};
      overflow-wrap: anywhere;
      word-break: break-word;
    }
    .running-slug {
      text-align: right;
      font-size: 10pt;
      color: #444;
      margin-bottom: 12pt;
    }
  </style>
</head>
<body>
  <div class="Section1">
    <div class="running-slug">${escapeHtml(surname)} / ${escapeHtml(
      shortTitle
    )}</div>
    ${bodyParts.join('\n')}
  </div>
</body>
</html>`;
  };

  /**
   * 2. Generates Single-Page Typeset Book HTML (for Print Book / PDF Print & Clean HTML eBook Export)
   * Strictly paginates Front Matter, TOC, Chapters, and Back Matter into discrete fixed 1-page `.book-page` sheets
   * matching the selected Trim Size (6x9, 5.5x8.5, A5, 8.5x11) regardless of whether the author writes in
   * 2-page spread or continuous scroll view, preserving all break ornaments & inline formatting across splits.
   */
  const buildPrintBookTypesetHtml = (): string => {
    const { params, pages: chapterPages, chapterStartPages } = paginatedBook;
    const activeTrim = params.trimSpec;
    const fontStack = params.fontStack;
    const pagesHtml: string[] = [];
    let romanCounter = 0;

    // 1. Front Matter: Title Page
    if (includeTitlePage) {
      pagesHtml.push(`
        <section class="book-page title-page" data-page-label="Title">
          <div class="title-page-inner">
            <div class="genre-badge">${escapeHtml(project.genre)}</div>
            <h1 class="book-title">${escapeHtml(project.title)}</h1>
            <div class="title-rule"></div>
            <div class="book-author">${escapeHtml(project.author)}</div>
          </div>
          <div class="colophon">
            Typeset in Inked Novel Studio · ${escapeHtml(activeTrim.printLabel)}<br/>
            ${new Date(project.lastSavedAt).getFullYear()} Edition · ${totalWords.toLocaleString()} Words · ${chapterPages.length} Story Pages
          </div>
        </section>
      `);
    }

    // 2. Front Matter: Copyright, Dedication, Book Epigraph
    if (frontMatter.includeCopyright) {
      romanCounter++;
      const copyrightYear =
        frontMatter.copyrightYear || String(new Date().getFullYear());
      const copyrightHolder = frontMatter.copyrightHolder || project.author;
      pagesHtml.push(`
        <section class="book-page front-matter-page" data-page-label="${toRomanNumeral(romanCounter)}">
          <div class="page-top-content copyright-block">
            <div class="copyright-title">${escapeHtml(project.title)}</div>
            <p class="first-para-no-indent">Copyright &copy; ${escapeHtml(copyrightYear)} by ${escapeHtml(copyrightHolder)}</p>
            <p class="first-para-no-indent">All rights reserved. No part of this publication may be reproduced, distributed, or transmitted without prior written permission.</p>
            ${frontMatter.publisherName ? `<p class="first-para-no-indent">${escapeHtml(frontMatter.publisherName)}</p>` : ''}
            ${frontMatter.isbn ? `<p class="first-para-no-indent">ISBN: ${escapeHtml(frontMatter.isbn)}</p>` : ''}
            <p class="first-para-no-indent">Typeset Edition: ${escapeHtml(activeTrim.printLabel)} (1-Page Format)</p>
          </div>
          <div class="page-footer">— ${toRomanNumeral(romanCounter)} —</div>
        </section>
      `);
    }

    if (frontMatter.includeDedication && frontMatter.dedicationText.trim()) {
      romanCounter++;
      pagesHtml.push(`
        <section class="book-page front-matter-page dedication-page" data-page-label="${toRomanNumeral(romanCounter)}">
          <div class="page-top-content dedication-inner">
            <p class="first-para-no-indent dedication-text">${renderInlineFormattedHtml(escapeHtml(frontMatter.dedicationText.trim())).replace(/\n/g, '<br/>')}</p>
          </div>
          <div class="page-footer">— ${toRomanNumeral(romanCounter)} —</div>
        </section>
      `);
    }

    if (frontMatter.includeEpigraphPage && frontMatter.epigraphText.trim()) {
      romanCounter++;
      pagesHtml.push(`
        <section class="book-page front-matter-page front-epigraph-page" data-page-label="${toRomanNumeral(romanCounter)}">
          <div class="page-top-content front-epigraph-inner">
            <blockquote class="front-epigraph-quote">${renderInlineFormattedHtml(escapeHtml(frontMatter.epigraphText.trim())).replace(/\n/g, '<br/>')}</blockquote>
            ${frontMatter.epigraphAttribution?.trim() ? `<div class="front-epigraph-attr">&mdash; ${escapeHtml(frontMatter.epigraphAttribution.trim())}</div>` : ''}
          </div>
          <div class="page-footer">— ${toRomanNumeral(romanCounter)} —</div>
        </section>
      `);
    }

    // 3. Paginated Table of Contents with real chapter start page numbers
    if (includeTableOfContents && targetChapters.length > 0) {
      const tocChapterIndexMap = new Map<string, number>(
        targetChapters.map((ch, idx) => [ch.id, idx + 1])
      );
      const tocChunks = paginateItemsByUnitBudget(targetChapters, 16, () => 1);
      tocChunks.forEach((chunk, chunkIdx) => {
        romanCounter++;
        const tocRows = chunk
          .map((ch) => {
            const chNum = tocChapterIndexMap.get(ch.id) || 1;
            const startPg = chapterStartPages[ch.id] ?? 1;
            return `
              <li class="toc-item">
                <a href="#ch-${escapeHtml(ch.id)}">
                  <span class="toc-ch-num">Ch. ${chNum}${project.pageConfig.showActLabels ? ` · Act ${ch.act}` : ''}</span>
                  <span class="toc-ch-title">${escapeHtml(ch.title)}</span>
                  <span class="toc-ch-page">${startPg}</span>
                </a>
              </li>`;
          })
          .join('\n');

        pagesHtml.push(`
          <section class="book-page toc-page" data-page-label="${toRomanNumeral(romanCounter)}">
            <div class="page-top-content">
              <div class="running-header">${escapeHtml(project.title)} &nbsp;&middot;&nbsp; Contents</div>
              <h2 class="section-heading">${chunkIdx === 0 ? 'Contents' : 'Contents (Cont.)'}</h2>
              <ul class="toc-list">
                ${tocRows}
              </ul>
            </div>
            <div class="page-footer">— ${toRomanNumeral(romanCounter)} —</div>
          </section>
        `);
      });
    }

    // 4. Paginated Chapter Story Pages (1:1 WYSIWYG — exact trim stage, image coordinates, layering, full-bleed clipping & contour wrapping)
    chapterPages.forEach((page) => {
      const pageAtts = page.attachments || [];
      const behindAtts = pageAtts.filter((a) => a.wrapMode === 'behind-text');
      const frontAndWrapAtts = pageAtts.filter((a) => a.wrapMode !== 'behind-text');

      const renderAttachmentImg = (att: typeof pageAtts[number], zIndex: number): string => {
        const safeSrc = sanitizeImageDataUrl(att.dataUrl);
        if (!safeSrc) return '';
        const safeW = Math.max(16, Math.min(2000, Number.isFinite(att.width) ? Math.round(att.width) : 180));
        const safeH = Math.max(16, Math.min(2000, Number.isFinite(att.height) ? Math.round(att.height) : 120));
        const safeX = Number.isFinite(att.x) ? Math.round(att.x) : 0;
        const safeY = Number.isFinite(att.y) ? Math.round(att.y) : 0;
        const safeOpacity = Math.max(0.1, Math.min(1, Number.isFinite(att.opacity ?? 1) ? (att.opacity ?? 1) : 1));
        return `<div class="page-att" style="left:${safeX}px;top:${safeY}px;width:${safeW}px;height:${safeH}px;opacity:${safeOpacity};z-index:${zIndex};"><img src="${safeSrc}" alt="${escapeHtml(att.name)}" /></div>`;
      };

      const behindLayerHtml = behindAtts
        .map((att, idx) => renderAttachmentImg(att, idx + 1))
        .filter(Boolean)
        .join('\n');

      const frontLayerHtml = frontAndWrapAtts
        .map((att, idx) => renderAttachmentImg(att, 20 + idx))
        .filter(Boolean)
        .join('\n');

      const sliceHtmlParts = page.slices.map((slice) => {
        if (slice.detectedBreakGlyph !== null) {
          return `<div class="scene-ornament">${escapeHtml(slice.detectedBreakGlyph)}</div>`;
        }
        if (slice.isSynopsisBlock) {
          return `<div class="scene-synopsis">${renderExportSliceHtml(slice)}</div>`;
        }
        if (slice.block.type === 'epigraph') {
          return `<blockquote class="epigraph">${renderExportSliceHtml(slice)}</blockquote>`;
        }

        const classes: string[] = [];
        if (!slice.isStartOfBlock) {
          classes.push('continuation-para');
        } else if (
          slice.isDropCapCandidate &&
          project.pageConfig.dropCapFirstParagraph &&
          !(slice.warpedLines && slice.warpedLines.length > 0)
        ) {
          classes.push('drop-cap-para');
        } else if (slice.isFirstAfterBreakOrOpener) {
          classes.push('first-para-no-indent');
        } else if (project.pageConfig.firstLineIndent) {
          classes.push('indented-para');
        } else {
          classes.push('spaced-para');
        }
        if (!slice.isEndOfBlock) {
          classes.push('slice-split-bottom');
        }
        if (slice.block.type === 'monologue') {
          classes.push('monologue-para');
        }

        if (slice.warpedLines && slice.warpedLines.length > 0) {
          const linePx = Math.round(params.activeLineHeightPx);
          const rowsHtml = slice.warpedLines
            .map((seg, segIdx) => {
              const shouldIndentRow =
                segIdx === 0 &&
                slice.isStartOfBlock &&
                project.pageConfig.firstLineIndent &&
                !slice.isFirstAfterBreakOrOpener &&
                seg.leftWidthPx > 0;
              if (seg.isBlockedLine) {
                return `<div class="warped-line" style="height:${linePx}px;line-height:${linePx}px;">&nbsp;</div>`;
              }
              const leftHtml = seg.leftText
                ? renderExportInlineSegmentHtml(seg.leftText)
                : '';
              const rightHtml = seg.rightText
                ? renderExportInlineSegmentHtml(seg.rightText)
                : '';
              return `<div class="warped-line" style="height:${linePx}px;line-height:${linePx}px;">${
                seg.leftWidthPx > 0
                  ? `<span class="warped-col" style="width:${seg.leftWidthPx}px;${
                      shouldIndentRow ? 'text-indent:1.6em;' : ''
                    }">${leftHtml}</span>`
                  : ''
              }${
                seg.gapPx > 0
                  ? `<span class="warped-gap" style="width:${seg.gapPx}px;"></span>`
                  : ''
              }${
                seg.rightWidthPx > 0
                  ? `<span class="warped-col" style="width:${seg.rightWidthPx}px;">${rightHtml}</span>`
                  : ''
              }</div>`;
            })
            .join('');
          return `<div class="warped-para ${classes.join(' ')}">${rowsHtml}</div>`;
        }

        const formattedBody = renderExportSliceHtml(slice);
        const bodyMarkup =
          slice.block.type === 'monologue'
            ? `<em>${formattedBody}</em>`
            : formattedBody;
        return `<p class="${classes.join(' ')}">${bodyMarkup}</p>`;
      });

      const headerTitle = page.isChapterOpener
        ? `${escapeHtml(project.author)} &nbsp;&middot;&nbsp; ${escapeHtml(project.title)}`
        : `${escapeHtml(project.title)} &nbsp;&middot;&nbsp; ${escapeHtml(page.chapterTitle)}`;

      pagesHtml.push(`
        <section id="${page.isChapterOpener ? `ch-${escapeHtml(page.chapterId)}` : `page-${page.pageNumber}`}" class="book-page ${page.isChapterOpener ? 'chapter-page' : 'chapter-cont-page'}" data-page-number="${page.pageNumber}">
          <div class="page-top-content">
            ${project.pageConfig.showRunningHeaders !== false ? `<div class="running-header">${headerTitle}</div>` : ''}
            <div class="page-stage">
              ${behindLayerHtml}
              <div class="prose-layer">
                ${page.isChapterOpener ? `
                <div class="chapter-opener">
                  ${project.pageConfig.showActLabels ? `<div class="act-kicker">Act ${page.chapterAct}</div>` : ''}
                  <h2 class="chapter-title">${escapeHtml(page.chapterTitle)}</h2>
                  <div class="chapter-rule"></div>
                </div>` : ''}
                <div class="chapter-body">
                  ${sliceHtmlParts.join('\n')}
                </div>
              </div>
              ${frontLayerHtml}
            </div>
          </div>
          <div class="page-footer">— ${page.pageNumber} —</div>
        </section>
      `);
    });

    // 5. Back Matter Pages (Acknowledgments, About Author, Codex Appendix — each paginated!)
    let backPageCounter = chapterPages.length + 1;

    const appendBackProseSection = (heading: string, kicker: string, rawText: string) => {
      const paras = rawText
        .split(/\r?\n\s*\r?\n/)
        .map((p) => p.trim())
        .filter(Boolean);
      if (paras.length === 0) return;

      const backPages = paginateBookChaptersIntoPages(
        [
          {
            id: `back-${heading.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
            title: heading,
            act: 3,
            scenes: [
              {
                id: `back-scene-${heading}`,
                title: heading,
                synopsis: '',
                status: 'Final',
                wordCountGoal: 500,
                snapshots: [],
                blocks: paras.map((text, idx) => ({
                  id: `back-blk-${heading}-${idx}`,
                  type: 'narration',
                  text,
                  tension: 1,
                })),
              },
            ],
          },
        ],
        project.pageConfig,
        { startPageNumber: backPageCounter, firstChapterPageReservedLines: 5 }
      );

      backPages.pages.forEach((bp) => {
        backPageCounter++;
        const slicesMarkup = bp.slices
          .map((slice) => {
            const cls = !slice.isStartOfBlock
              ? 'continuation-para'
              : slice.isFirstAfterBreakOrOpener
                ? 'first-para-no-indent'
                : project.pageConfig.firstLineIndent
                  ? 'indented-para'
                  : 'spaced-para';
            return `<p class="${cls}${!slice.isEndOfBlock ? ' slice-split-bottom' : ''}">${renderExportSliceHtml(slice)}</p>`;
          })
          .join('\n');

        pagesHtml.push(`
          <section class="book-page back-matter-page" data-page-number="${bp.pageNumber}">
            <div class="page-top-content">
              <div class="running-header">${escapeHtml(project.title)} &nbsp;&middot;&nbsp; ${escapeHtml(heading)}</div>
              ${bp.isChapterOpener ? `
              <div class="chapter-opener">
                <div class="act-kicker">${escapeHtml(kicker)}</div>
                <h2 class="chapter-title">${escapeHtml(heading)}</h2>
                <div class="chapter-rule"></div>
              </div>` : ''}
              <div class="chapter-body">
                ${slicesMarkup}
              </div>
            </div>
            <div class="page-footer">— ${bp.pageNumber} —</div>
          </section>
        `);
      });
    };

    if (frontMatter.includeAcknowledgments && frontMatter.acknowledgmentsText.trim()) {
      appendBackProseSection('Acknowledgments', 'Back Matter', frontMatter.acknowledgmentsText);
    }

    if (frontMatter.includeAboutAuthor && frontMatter.aboutAuthorText.trim()) {
      appendBackProseSection('About the Author', 'Biography', frontMatter.aboutAuthorText);
    }

    if (includeBibleAppendix && project.bible.length > 0) {
      const bibleBudget = Math.max(8, params.scaledMaxLinesPerPage - 4);
      const bibleChunks = paginateItemsByUnitBudget(
        project.bible,
        bibleBudget,
        (entry) =>
          2.5 +
          Math.max(
            1,
            Math.ceil((entry.description?.length || 0) / params.scaledCharsPerLine)
          )
      );

      bibleChunks.forEach((chunk, chunkIdx) => {
        const appendixPageNum = backPageCounter++;
        const bibleCards = chunk
          .map(
            (entry) => `
            <div class="bible-entry">
              <div class="bible-entry-title">${escapeHtml(entry.name)} <span class="bible-cat">(${escapeHtml(
              entry.category
            )} &middot; ${escapeHtml(entry.roleOrTag)})</span></div>
              <p class="bible-desc">${escapeHtml(entry.description)}</p>
            </div>`
          )
          .join('\n');

        pagesHtml.push(`
          <section class="book-page appendix-section" data-page-number="${appendixPageNum}">
            <div class="page-top-content">
              <div class="running-header">${escapeHtml(project.title)} &nbsp;&middot;&nbsp; Appendix</div>
              ${chunkIdx === 0 ? `
              <div class="chapter-opener">
                <div class="act-kicker">Appendix</div>
                <h2 class="chapter-title">Dramatis Personae &amp; World Codex</h2>
                <div class="chapter-rule"></div>
              </div>` : ''}
              <div class="chapter-body">
                ${bibleCards}
              </div>
            </div>
            <div class="page-footer">— ${appendixPageNum} —</div>
          </section>
        `);
      });
    }

    const printPageWidthIn = `${(activeTrim.widthPx / 96).toFixed(4)}in`;
    const printPageHeightIn = `${(activeTrim.heightPx / 96).toFixed(4)}in`;

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(project.title)} — Typeset 1-Page Edition</title>
  <style>
    @page {
      size: ${printPageWidthIn} ${printPageHeightIn};
      margin: 0;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      font-family: ${fontStack};
      font-size: ${params.fontSizePx}px;
      line-height: ${params.activeLineHeight};
      color: ${activePaperTheme.text};
      background: ${activePaperTheme.outerBg};
      margin: 0;
      padding: 24px 16px 48px 16px;
      overflow-wrap: anywhere;
      word-break: break-word;
    }
    .no-print-bar {
      max-width: ${activeTrim.widthPx}px;
      margin: 0 auto 18px auto;
      padding: 10px 14px;
      background: #1c1917;
      color: #f5f5f4;
      border-radius: 6px;
      font-family: 'Inter', 'Segoe UI', sans-serif;
      font-size: 12px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.18);
    }
    .no-print-bar button {
      background: #4f46e5;
      color: #ffffff;
      border: none;
      border-radius: 4px;
      padding: 6px 12px;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
    }
    .book-pages-stack {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 28px;
      padding: 8px 0;
    }
    .book-page {
      width: ${activeTrim.widthPx}px;
      height: ${activeTrim.heightPx}px;
      max-height: ${activeTrim.heightPx}px;
      background: ${activePaperTheme.pageBg};
      color: ${activePaperTheme.text};
      padding: 40px 48px 40px 72px;
      box-shadow: 0 12px 32px rgba(0,0,0,0.18), 0 2px 6px rgba(0,0,0,0.08);
      border: 1px solid ${activePaperTheme.border};
      border-radius: 2px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      overflow: hidden;
      overflow-wrap: anywhere;
      word-break: break-word;
      break-inside: avoid;
      break-after: page;
      page-break-inside: avoid;
      page-break-after: always;
      position: relative;
    }
    .book-page:last-child {
      break-after: auto;
      page-break-after: auto;
    }
    .page-top-content {
      width: 100%;
      flex: 1;
      min-height: 0;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .page-stage {
      position: relative;
      flex: 1;
      min-height: 0;
      overflow: visible;
    }
    .prose-layer {
      position: relative;
      z-index: 10;
    }
    .page-att {
      position: absolute;
      pointer-events: none;
      user-select: none;
    }
    .page-att img {
      width: 100%;
      height: 100%;
      object-fit: contain;
      background: transparent;
      display: block;
    }
    .warped-para {
      margin: 0;
      padding: 2px 0;
      text-indent: 0 !important;
    }
    .warped-para.spaced-para {
      margin-bottom: 4px;
    }
    .warped-para.monologue-para {
      font-style: italic;
    }
    .warped-line {
      display: flex;
      align-items: baseline;
      width: 100%;
      white-space: pre;
      overflow: hidden;
    }
    .warped-col {
      display: inline-block;
      flex-shrink: 0;
      overflow: hidden;
    }
    .warped-gap {
      display: inline-block;
      flex-shrink: 0;
    }
    .page-footer {
      position: relative;
      z-index: 15;
      margin-top: 12px;
      padding-top: 8px;
      border-top: 1px solid ${activePaperTheme.headerBorder};
      text-align: center;
      font-size: 8.5pt;
      color: ${activePaperTheme.muted};
      letter-spacing: 0.15em;
      flex-shrink: 0;
    }
    @media print {
      body { background: ${activePaperTheme.pageBg}; padding: 0; margin: 0; }
      .book-pages-stack { display: block; padding: 0; gap: 0; }
      .book-page {
        width: ${activeTrim.widthPx}px !important;
        height: ${activeTrim.heightPx}px !important;
        max-height: ${activeTrim.heightPx}px !important;
        margin: 0 !important;
        box-shadow: none !important;
        border: none !important;
        border-radius: 0 !important;
        padding: 40px 48px 40px 72px !important;
        background: ${activePaperTheme.pageBg} !important;
        color: ${activePaperTheme.text} !important;
        overflow: hidden !important;
        break-inside: avoid !important;
        break-after: page !important;
        page-break-inside: avoid !important;
        page-break-after: always !important;
      }
      .page-top-content {
        min-height: 0 !important;
        overflow: hidden !important;
      }
      .book-page:last-child {
        break-after: auto !important;
        page-break-after: auto !important;
      }
      .no-print-bar { display: none !important; }
    }
    .title-page {
      text-align: center;
      padding-top: 1.5in;
      padding-bottom: 0.8in;
    }
    .genre-badge {
      font-size: 9pt;
      letter-spacing: 0.25em;
      text-transform: uppercase;
      color: #78716c;
      margin-bottom: 14pt;
    }
    .book-title {
      font-size: 24pt;
      font-weight: bold;
      margin: 0 0 12pt 0;
      letter-spacing: 0.03em;
      overflow-wrap: anywhere;
      word-break: break-word;
    }
    .title-rule {
      width: 48px;
      height: 1px;
      background: #a8a29e;
      margin: 14pt auto;
    }
    .book-author {
      font-size: 13pt;
      font-style: italic;
      color: #44403c;
    }
    .colophon {
      font-size: 8.5pt;
      color: #78716c;
      line-height: 1.6;
    }
    .copyright-block {
      margin-top: 1.2in;
      font-size: 9.5pt;
      color: #57534e;
      line-height: 1.65;
    }
    .copyright-title {
      font-weight: bold;
      color: #1c1917;
      margin-bottom: 10pt;
      font-size: 11pt;
    }
    .dedication-inner, .front-epigraph-inner {
      margin-top: 1.8in;
      text-align: center;
    }
    .dedication-text, .front-epigraph-quote {
      font-style: italic;
      font-size: 11.5pt;
      color: #292524;
      margin: 0;
    }
    .front-epigraph-attr {
      margin-top: 12pt;
      font-size: 9.5pt;
      color: #78716c;
    }
    .section-heading {
      text-align: center;
      font-size: 14pt;
      letter-spacing: 0.15em;
      text-transform: uppercase;
      margin-bottom: 18pt;
    }
    .toc-list {
      list-style: none;
      padding: 0;
      margin: 0;
    }
    .toc-item a {
      display: flex;
      align-items: baseline;
      gap: 10px;
      text-decoration: none;
      color: #292524;
      padding: 5.5pt 0;
      border-bottom: 1px dotted #d6d3d1;
      font-size: 10.5pt;
    }
    .toc-ch-num {
      color: #78716c;
      font-size: 8.5pt;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      white-space: nowrap;
    }
    .toc-ch-title {
      flex: 1;
      min-width: 0;
    }
    .toc-ch-page {
      margin-left: auto;
      color: #57534e;
      font-size: 9.5pt;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .running-header {
      text-align: center;
      font-size: 10px;
      letter-spacing: 0.22em;
      text-transform: uppercase;
      color: #78716c;
      border-bottom: 1px solid #e7e5e4;
      padding-bottom: 8px;
      margin-bottom: 20px;
      flex-shrink: 0;
    }
    .chapter-opener {
      text-align: center;
      padding-top: 8px;
      margin-bottom: 24px;
    }
    .act-kicker {
      font-size: 10px;
      letter-spacing: 0.25em;
      text-transform: uppercase;
      color: #78716c;
      margin-bottom: 4px;
    }
    .chapter-title {
      font-size: 18px;
      font-weight: bold;
      text-transform: uppercase;
      letter-spacing: 0.025em;
      margin: 2px 0 0 0;
      overflow-wrap: anywhere;
      word-break: break-word;
    }
    .chapter-rule {
      width: 32px;
      height: 1px;
      background: #a8a29e;
      margin: 8px auto 0 auto;
    }
    .chapter-body {
      width: 100%;
      overflow-wrap: anywhere;
      word-break: break-word;
    }
    p {
      margin: 0;
      padding: 2px 0;
      text-align: left;
      white-space: pre-wrap;
      overflow-wrap: anywhere;
      word-break: break-word;
      hyphens: none;
    }
    .indented-para {
      text-indent: 28px;
    }
    .first-para-no-indent,
    .continuation-para {
      text-indent: 0;
    }
    .slice-split-bottom {
      margin-bottom: 0 !important;
      padding-bottom: 0 !important;
    }
    .spaced-para {
      text-indent: 0;
      margin-bottom: 4px;
    }
    .drop-cap-para {
      text-indent: 0;
    }
    .drop-cap-para::first-letter {
      float: left;
      font-size: 2.85em;
      line-height: 0.84;
      padding-right: 0.08em;
      padding-top: 0.04em;
      font-weight: bold;
      color: #1c1917;
    }
    .epigraph {
      margin: 12pt 24pt;
      font-style: italic;
      font-size: 0.92em;
      color: #44403c;
      border-left: 2px solid #d6d3d1;
      padding-left: 10pt;
      overflow-wrap: anywhere;
      word-break: break-word;
    }
    .scene-ornament {
      text-align: center;
      margin: 14pt 0;
      color: #78716c;
      letter-spacing: 0.2em;
      clear: both;
    }
    .scene-synopsis {
      font-size: 9pt;
      font-style: italic;
      color: #78716c;
      margin-bottom: 8pt;
      overflow-wrap: anywhere;
      word-break: break-word;
    }
    .bible-entry {
      margin-bottom: 12pt;
    }
    .bible-entry-title {
      font-weight: bold;
      font-size: 11pt;
    }
    .bible-cat {
      font-weight: normal;
      font-size: 9pt;
      color: #78716c;
    }
    .bible-desc {
      text-indent: 0;
      font-size: 10pt;
      margin-top: 2pt;
      overflow-wrap: anywhere;
      word-break: break-word;
    }
  </style>
</head>
<body>
  <div class="no-print-bar">
    <span><strong>${escapeHtml(project.title)}</strong> &middot; ${escapeHtml(activeTrim.printLabel)} &middot; ${pagesHtml.length} Separate 1-Page Sheets (${chapterPages.length} Story Pages)</span>
    <button type="button" onclick="window.print()">Print / Save as PDF</button>
  </div>
  <div class="book-pages-stack">
    ${pagesHtml.join('\n')}
  </div>
</body>
</html>`;
  };

  /**
   * 3. Generates Markdown (.md) Manuscript
   */
  const buildMarkdownManuscript = (): string => {
    const defaultBreakGlyph = resolveSceneBreakGlyph(
      '',
      project.pageConfig?.sceneBreakOrnament
    );

    const lines: string[] = [];
    if (includeTitlePage) {
      lines.push(`# ${project.title}`);
      lines.push(`**By ${project.author}** · *Genre: ${project.genre}*`);
      lines.push(`*Total Words: ${totalWords.toLocaleString()}*`);
      lines.push('');
      lines.push('---');
      lines.push('');
    }

    if (includeTableOfContents) {
      lines.push('## Table of Contents');
      targetChapters.forEach((ch, idx) => {
        lines.push(`${idx + 1}. **${ch.title}** (Act ${ch.act})`);
      });
      lines.push('');
      lines.push('---');
      lines.push('');
    }

    targetChapters.forEach((ch) => {
      lines.push(`## ${ch.title} (Act ${ch.act})`);
      lines.push('');
      ch.scenes.forEach((sc, scIdx) => {
        if (scIdx > 0) {
          lines.push(defaultBreakGlyph);
          lines.push('');
        }
        lines.push(`### ${sc.title}`);
        if (includeSceneSynopses && sc.synopsis) {
          lines.push(`> *Synopsis: ${sc.synopsis}*`);
        }
        lines.push('');
        sc.blocks.forEach((b) => {
          const detectedBreak = detectSceneBreakGlyph(
            b,
            project.pageConfig?.sceneBreakOrnament
          );
          if (detectedBreak !== null) {
            lines.push(detectedBreak);
          } else if (b.type === 'epigraph') {
            lines.push(`> *${b.text}*`);
          } else if (b.type === 'monologue') {
            lines.push(`*${b.text}*`);
          } else {
            lines.push(b.text);
          }
          lines.push('');
        });
      });
    });

    if (includeBibleAppendix && project.bible.length > 0) {
      lines.push('---');
      lines.push('');
      lines.push('## Appendix: Story Bible & World Codex');
      lines.push('');
      project.bible.forEach((b) => {
        lines.push(`### ${b.name} (${b.category} — ${b.roleOrTag})`);
        lines.push(b.description);
        lines.push('');
      });
    }

    return lines.join('\n');
  };

  const handlePrimaryExport = async (askSaveAs = false) => {
    setExportNotice(null);
    const saveOpts = {
      customDir: exportDir || defaultExportDir,
      askSaveAs,
    };

    if (selectedFormat === 'epub3-binary') {
      const scopedProject: NovelProject = {
        ...project,
        chapters: targetChapters,
        frontMatter,
      };
      const epubBytes = generateEpub3Bytes(scopedProject, {
        includeSceneHeadings: includeSceneSynopses,
        includeStoryBibleAppendix: includeBibleAppendix,
        frontMatter,
      });
      const filename = `${safeSlug}.epub`;
      const path = await exportBinaryManuscriptFile(
        filename,
        epubBytes,
        saveOpts
      );
      if (!path) return;
      const msg = `Exported Native EPUB 3.0 eBook (${(epubBytes.byteLength / 1024).toFixed(1)} KB) → ${path}`;
      setExportNotice(msg);
      onExportComplete(msg);
      return;
    }

    if (selectedFormat === 'docx-binary') {
      const scopedProject: NovelProject = {
        ...project,
        chapters: targetChapters,
        frontMatter,
      };
      const docxBytes = generateDocxBytes(scopedProject, {
        includeSceneHeadings: includeSceneSynopses,
        includeStoryBibleAppendix: includeBibleAppendix,
        frontMatter,
        includeImages: includeImagesInDocs,
        preserveEditorFormatting: preserveEditorFormattingInDocs,
      });
      const filename = `${safeSlug}.docx`;
      const path = await exportBinaryManuscriptFile(
        filename,
        docxBytes,
        saveOpts
      );
      if (!path) return;
      const msg = `Exported Native Word OpenXML (.docx, ${(docxBytes.byteLength / 1024).toFixed(1)} KB) → ${path}`;
      setExportNotice(msg);
      onExportComplete(msg);
      return;
    }

    if (selectedFormat === 'ms-word-doc') {
      const content = buildStandardManuscriptDocHtml();
      const filename = `${safeSlug}_standard_manuscript.doc`;
      const path = await exportManuscriptFile(filename, content, saveOpts);
      if (!path) return;
      const msg = `Exported MS Word Standard Manuscript (.doc) → ${path}`;
      setExportNotice(msg);
      onExportComplete(msg);
      return;
    }

    if (selectedFormat === 'print-pdf-book') {
      const content = buildPrintBookTypesetHtml();
      const filename = `${safeSlug}_print_${project.pageConfig.trimSize}.html`;
      const path = await exportManuscriptFile(filename, content, saveOpts);
      if (!path) return;
      const msg = `Exported Print-Ready Typeset Book (${project.pageConfig.trimSize}) → ${path}`;
      setExportNotice(msg);
      onExportComplete(msg);
      return;
    }

    if (selectedFormat === 'ebook-html') {
      const content = buildPrintBookTypesetHtml();
      const filename = `${safeSlug}_ebook.html`;
      const path = await exportManuscriptFile(filename, content, saveOpts);
      if (!path) return;
      const msg = `Exported Clean eBook HTML5 → ${path}`;
      setExportNotice(msg);
      onExportComplete(msg);
      return;
    }

    if (selectedFormat === 'markdown') {
      const content = buildMarkdownManuscript();
      const filename = `${safeSlug}_manuscript.md`;
      const path = await exportManuscriptFile(filename, content, saveOpts);
      if (!path) return;
      const msg = `Exported Markdown Manuscript (.md) → ${path}`;
      setExportNotice(msg);
      onExportComplete(msg);
      return;
    }

    if (selectedFormat === 'ink-bundle') {
      const content = JSON.stringify(project, null, 2);
      const filename = `${safeSlug}_project_bundle.ink`;
      const path = await exportManuscriptFile(filename, content, saveOpts);
      if (!path) return;
      const msg = `Exported Full .ink Project Bundle → ${path}`;
      setExportNotice(msg);
      onExportComplete(msg);
    }
  };

  const handleOpenPrintPdfDialog = () => {
    const htmlContent =
      selectedFormat === 'ms-word-doc'
        ? buildStandardManuscriptDocHtml()
        : buildPrintBookTypesetHtml();

    // Use a hidden iframe first so Tauri v2 Desktop WebView2 opens the native Windows Print / Save-to-PDF dialog without popup blocking
    try {
      const existingFrame = document.getElementById(
        'inked-hidden-print-iframe'
      ) as HTMLIFrameElement | null;
      if (existingFrame) {
        existingFrame.remove();
      }
      const iframe = document.createElement('iframe');
      iframe.id = 'inked-hidden-print-iframe';
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      document.body.appendChild(iframe);

      const doc = iframe.contentWindow?.document;
      if (doc && iframe.contentWindow) {
        doc.open();
        doc.write(htmlContent);
        doc.close();
        setTimeout(() => {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        }, 250);
        setExportNotice('Opened native Print / Save as PDF dialog');
        onExportComplete('Opened Print / Save as PDF dialog');
        return;
      }
    } catch {
      // Fallback to window.open below
    }

    const printWin = window.open('', '_blank', 'width=920,height=780');
    if (!printWin) {
      setExportNotice(
        'Popup blocked — click "Download Print Edition" to open and print to PDF.'
      );
      return;
    }
    printWin.document.open();
    printWin.document.write(htmlContent);
    printWin.document.close();
    setTimeout(() => {
      printWin.focus();
      printWin.print();
    }, 250);
    onExportComplete('Opened Print / Save as PDF dialog');
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as NovelProject;
        if (parsed && Array.isArray(parsed.chapters)) {
          onImportProjectFile(parsed);
          setExportNotice(`Imported project "${parsed.title}" from ${file.name}`);
          onClose();
        }
      } catch {
        setExportNotice('Invalid .ink or .json project file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl h-[82vh] bg-zinc-900 border border-zinc-700 rounded-xl shadow-2xl flex flex-col overflow-hidden text-xs"
      >
        {/* Top Modal Header */}
        <div className="flex items-center justify-between px-4 py-3 bg-zinc-950 border-b border-zinc-800">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-indigo-400" />
            <span className="font-semibold text-sm text-zinc-100">
              Multi-Format Book Export &amp; Publishing
            </span>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-zinc-800 border border-zinc-700 text-zinc-200 truncate max-w-[180px]">
              {project.title}
            </span>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-indigo-950/80 border border-indigo-700/50 text-indigo-300">
              {totalWords.toLocaleString()} words · {actualSinglePages} 1-page sheets ({trimSpec.label.split(' ')[0]})
            </span>
          </div>

          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".ink,.json"
              onChange={handleFileUpload}
              className="hidden"
            />
            <button
              onClick={async () => {
                const imported = await importDocumentFileNativeOrWeb();
                if (imported) {
                  onImportProjectFile(imported);
                  setExportNotice(
                    `Imported raw manuscript "${imported.title}" (Paragraphs only · No Micro/Bible/POVs)`
                  );
                  onClose();
                }
              }}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-amber-950/60 hover:bg-amber-900/70 border border-amber-600/50 text-amber-200"
              title="Import a .doc, .docx, .txt, or .md file as raw Paragraph blocks (without micro-level segregation, POVs, or Story Bible)"
            >
              <FileText className="w-3.5 h-3.5 text-amber-400" />
              Import .doc / .docx (Raw)
            </button>
            <button
              onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200"
            >
              <FolderUp className="w-3.5 h-3.5 text-amber-400" />
              Import .ink Project File
            </button>
            <button
              onClick={onClose}
              className="p-1 rounded hover:bg-zinc-800 text-zinc-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Main Split Body: Left Format & Options, Right Live Preview */}
        <div className="flex flex-1 min-h-0 min-w-0 overflow-hidden">
          {/* Left Column: Export Formats & Configuration */}
          <div className="w-80 bg-zinc-950/60 border-r border-zinc-800 p-4 overflow-y-auto toolbar-blue-scrollbar space-y-4 shrink-0">
            {/* Project / Manuscript Picker */}
            <div className="space-y-1.5 pb-3 border-b border-zinc-800">
              <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-400">
                0. Target Manuscript to Publish
              </div>
              <select
                title="Choose which manuscript project to publish or export"
                value={project.id}
                onChange={(e) => handleSelectTargetProject(e.target.value)}
                className="w-full bg-zinc-900 border border-zinc-700 focus:border-indigo-500 rounded-md px-2.5 py-1.5 text-xs font-semibold text-zinc-100 focus:outline-none"
              >
                {projectList.map((proj) => {
                  const wc = countChapterWords(proj.chapters);
                  return (
                    <option key={proj.id} value={proj.id}>
                      {proj.title} — {proj.author} ({wc.toLocaleString()}w)
                    </option>
                  );
                })}
              </select>
            </div>

            {/* Format Cards */}
            <div className="space-y-1.5">
              <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-400">
                1. Choose Target Format
              </div>

              <button
                onClick={() => setSelectedFormat('epub3-binary')}
                className={`w-full text-left p-2.5 rounded-lg border transition ${selectedFormat === 'epub3-binary'
                  ? 'bg-indigo-950/40 border-indigo-500 text-zinc-100'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                  }`}
              >
                <div className="flex items-center justify-between font-semibold text-zinc-100">
                  <span className="flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5 text-fuchsia-400" />
                    EPUB 3.0 eBook Archive (.epub)
                  </span>
                  <span className="text-[10px] font-mono text-fuchsia-300">.EPUB</span>
                </div>
                <p className="text-[11px] text-zinc-400 mt-1">
                  Native ZIP-packaged EPUB 3 container (`content.opf`, `toc.xhtml`, Front/Back Matter) for KDP, Apple Books &amp; Kobo.
                </p>
              </button>

              <button
                onClick={() => setSelectedFormat('docx-binary')}
                className={`w-full text-left p-2.5 rounded-lg border transition ${selectedFormat === 'docx-binary'
                  ? 'bg-indigo-950/40 border-indigo-500 text-zinc-100'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                  }`}
              >
                <div className="flex items-center justify-between font-semibold text-zinc-100">
                  <span className="flex items-center gap-1.5">
                    <FileSpreadsheet className="w-3.5 h-3.5 text-sky-400" />
                    MS Word OpenXML Archive (.docx)
                  </span>
                  <span className="text-[10px] font-mono text-sky-300">.DOCX</span>
                </div>
                <p className="text-[11px] text-zinc-400 mt-1">
                  Binary OpenXML `.docx` ZIP package with native Word styles, inline runs, and Front/Back Matter.
                </p>
              </button>

              <button
                onClick={() => setSelectedFormat('ms-word-doc')}
                className={`w-full text-left p-2.5 rounded-lg border transition ${selectedFormat === 'ms-word-doc'
                  ? 'bg-indigo-950/40 border-indigo-500 text-zinc-100'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                  }`}
              >
                <div className="flex items-center justify-between font-semibold text-zinc-100">
                  <span className="flex items-center gap-1.5">
                    <FileSpreadsheet className="w-3.5 h-3.5 text-blue-400" />
                    MS Word Standard Manuscript (.doc)
                  </span>
                  <span className="text-[10px] font-mono text-blue-300">.DOC</span>
                </div>
                <p className="text-[11px] text-zinc-400 mt-1">
                  Shunn Literary Submission format: 12pt Courier/Times, 200% double-spaced, 1&Prime; margins, # scene breaks.
                </p>
              </button>

              <button
                onClick={() => setSelectedFormat('print-pdf-book')}
                className={`w-full text-left p-2.5 rounded-lg border transition ${selectedFormat === 'print-pdf-book'
                  ? 'bg-indigo-950/40 border-indigo-500 text-zinc-100'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                  }`}
              >
                <div className="flex items-center justify-between font-semibold text-zinc-100">
                  <span className="flex items-center gap-1.5">
                    <Printer className="w-3.5 h-3.5 text-emerald-400" />
                    Print-Ready Book Layout (PDF / Typeset)
                  </span>
                  <span className="text-[10px] font-mono text-emerald-300">
                    {project.pageConfig.trimSize}
                  </span>
                </div>
                <p className="text-[11px] text-zinc-400 mt-1">
                  Paginated book interior with Title Page, TOC, Running Headers, and Chapter Drop Caps.
                </p>
              </button>

              <button
                onClick={() => setSelectedFormat('ebook-html')}
                className={`w-full text-left p-2.5 rounded-lg border transition ${selectedFormat === 'ebook-html'
                  ? 'bg-indigo-950/40 border-indigo-500 text-zinc-100'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                  }`}
              >
                <div className="flex items-center justify-between font-semibold text-zinc-100">
                  <span className="flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5 text-purple-400" />
                    Clean eBook Edition (.html)
                  </span>
                  <span className="text-[10px] font-mono text-purple-300">eBook</span>
                </div>
                <p className="text-[11px] text-zinc-400 mt-1">
                  Reflowable semantic HTML5 with hyperlinked Table of Contents for Kindle / Kobo / Calibre.
                </p>
              </button>

              <button
                onClick={() => setSelectedFormat('markdown')}
                className={`w-full text-left p-2.5 rounded-lg border transition ${selectedFormat === 'markdown'
                  ? 'bg-indigo-950/40 border-indigo-500 text-zinc-100'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                  }`}
              >
                <div className="flex items-center justify-between font-semibold text-zinc-100">
                  <span className="flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-amber-400" />
                    Clean Markdown Manuscript (.md)
                  </span>
                  <span className="text-[10px] font-mono text-amber-300">.MD</span>
                </div>
                <p className="text-[11px] text-zinc-400 mt-1">
                  Plain-text Markdown with chapter headings, epigraph blockquotes, and optional Codex.
                </p>
              </button>

              <button
                onClick={() => setSelectedFormat('ink-bundle')}
                className={`w-full text-left p-2.5 rounded-lg border transition ${selectedFormat === 'ink-bundle'
                  ? 'bg-indigo-950/40 border-indigo-500 text-zinc-100'
                  : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                  }`}
              >
                <div className="flex items-center justify-between font-semibold text-zinc-100">
                  <span className="flex items-center gap-1.5">
                    <FileCode2 className="w-3.5 h-3.5 text-cyan-400" />
                    Full Inked Project Archive (.ink)
                  </span>
                  <span className="text-[10px] font-mono text-cyan-300">.INK</span>
                </div>
                <p className="text-[11px] text-zinc-400 mt-1">
                  Complete Novel DOM, Macro Whiteboard Canvas, Story Bible, and Save History bundle.
                </p>
              </button>
            </div>

            {/* Export Scope & Formatting Options */}
            <div className="pt-3 border-t border-zinc-800 space-y-2.5">
              <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-400">
                2. Export Scope &amp; Layout Options
              </div>

              <div className="flex items-center gap-1 bg-zinc-900 p-1 rounded border border-zinc-800">
                <button
                  onClick={() => setExportScope('book')}
                  className={`flex-1 py-1 rounded text-center ${exportScope === 'book'
                    ? 'bg-indigo-600 text-white font-medium'
                    : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                >
                  Entire Book ({project.chapters.length} ch)
                </button>
                <button
                  onClick={() => setExportScope('chapter')}
                  className={`flex-1 py-1 rounded text-center ${exportScope === 'chapter'
                    ? 'bg-indigo-600 text-white font-medium'
                    : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                >
                  Single Chapter
                </button>
              </div>

              {exportScope === 'chapter' && project.chapters.length > 0 && (
                <select
                  title="Choose chapter to export"
                  value={effectiveChapterId}
                  onChange={(e) => setSelectedChapterId(e.target.value)}
                  className="w-full bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-zinc-200 text-[11px]"
                >
                  {project.chapters.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      {ch.title}
                    </option>
                  ))}
                </select>
              )}

              {(selectedFormat === 'print-pdf-book' ||
                selectedFormat === 'ebook-html') && (
                <div className="space-y-1.5 bg-zinc-900/90 p-2.5 rounded border border-zinc-800">
                  <div className="text-[10px] font-mono uppercase text-zinc-400">
                    Paper Color (HTML / PDF):
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => setExportPaperMode('editor')}
                      className={`px-2 py-1.5 rounded border text-[10px] text-center transition ${
                        exportPaperMode === 'editor'
                          ? 'bg-indigo-600/30 border-indigo-500 text-indigo-100 font-semibold'
                          : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Match Editor Theme
                    </button>
                    <button
                      type="button"
                      onClick={() => setExportPaperMode('white')}
                      className={`px-2 py-1.5 rounded border text-[10px] text-center transition ${
                        exportPaperMode === 'white'
                          ? 'bg-indigo-600/30 border-indigo-500 text-indigo-100 font-semibold'
                          : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Default White Paper
                    </button>
                  </div>
                  <div className="text-[10px] text-zinc-500">
                    Exports 1:1 with your {trimSpec.label.split(' ')[0]} page size, image positions, layering, full-bleed edge crops, and contour text wrap.
                  </div>
                </div>
              )}

              {(selectedFormat === 'docx-binary' ||
                selectedFormat === 'ms-word-doc') && (
                <div className="space-y-2 bg-zinc-900/90 p-2.5 rounded border border-zinc-800">
                  <div className="text-[10px] font-mono uppercase text-zinc-400">
                    Word Document Options:
                  </div>
                  <label className="flex items-center gap-2 text-zinc-200 cursor-pointer text-[11px]">
                    <input
                      type="checkbox"
                      checked={includeImagesInDocs}
                      onChange={(e) => setIncludeImagesInDocs(e.target.checked)}
                    />
                    <span>Include Images in Word Export</span>
                  </label>
                  <label className="flex items-center gap-2 text-zinc-200 cursor-pointer text-[11px]">
                    <input
                      type="checkbox"
                      checked={preserveEditorFormattingInDocs}
                      onChange={(e) =>
                        setPreserveEditorFormattingInDocs(e.target.checked)
                      }
                    />
                    <span>Match Editor Page Size &amp; Font</span>
                  </label>
                  {selectedFormat === 'ms-word-doc' &&
                    !preserveEditorFormattingInDocs && (
                      <div className="space-y-2 pt-1.5 border-t border-zinc-800">
                        <div>
                          <label className="block text-[10px] font-mono text-zinc-400 mb-1">
                            Submission Typeface (12pt):
                          </label>
                          <select
                            value={manuscriptFont}
                            onChange={(e) =>
                              setManuscriptFont(
                                e.target.value as
                                  | 'Courier New'
                                  | 'Times New Roman'
                              )
                            }
                            className="w-full bg-zinc-950 border border-zinc-700 rounded px-2 py-1 text-zinc-200"
                          >
                            <option value="Courier New">
                              Courier New (Classic Courier 12pt)
                            </option>
                            <option value="Times New Roman">
                              Times New Roman (Modern Agent 12pt)
                            </option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] font-mono text-zinc-400 mb-1">
                            Page 1 Contact Line:
                          </label>
                          <input
                            type="text"
                            value={authorEmailOrContact}
                            onChange={(e) =>
                              setAuthorEmailOrContact(e.target.value)
                            }
                            className="w-full bg-zinc-950 border border-zinc-700 rounded px-2 py-1 text-zinc-200"
                          />
                        </div>
                      </div>
                    )}
                </div>
              )}

              <label className="flex items-center gap-2 text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeTitlePage}
                  onChange={(e) => setIncludeTitlePage(e.target.checked)}
                />
                <span>Include Title Page &amp; Word Count Header</span>
              </label>

              <label className="flex items-center gap-2 text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeTableOfContents}
                  onChange={(e) => setIncludeTableOfContents(e.target.checked)}
                />
                <span>Include Table of Contents</span>
              </label>

              <label className="flex items-center gap-2 text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeBibleAppendix}
                  onChange={(e) => setIncludeBibleAppendix(e.target.checked)}
                />
                <span>Append Story Bible / World Codex</span>
              </label>

              <label className="flex items-center gap-2 text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeSceneSynopses}
                  onChange={(e) => setIncludeSceneSynopses(e.target.checked)}
                />
                <span>Include Scene Synopses Notes</span>
              </label>

              {/* Front Matter & Back Matter Templates Configurator */}
              <div className="pt-2.5 border-t border-zinc-800 space-y-2">
                <button
                  type="button"
                  onClick={() => setShowFrontMatterEditor((p) => !p)}
                  className="w-full flex items-center justify-between px-2.5 py-1.5 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 font-medium"
                >
                  <span>3. Front &amp; Back Matter Templates</span>
                  <span className="text-[10px] font-mono text-indigo-300">
                    {showFrontMatterEditor ? 'Hide' : 'Configure'}
                  </span>
                </button>

                {showFrontMatterEditor && (
                  <div className="space-y-2.5 p-2.5 rounded bg-zinc-900/90 border border-zinc-800 text-[11px]">
                    <label className="flex items-center gap-2 text-zinc-200 font-medium">
                      <input
                        type="checkbox"
                        checked={frontMatter.includeCopyright}
                        onChange={(e) =>
                          setFrontMatter({
                            ...frontMatter,
                            includeCopyright: e.target.checked,
                          })
                        }
                      />
                      <span>Copyright Page</span>
                    </label>
                    {frontMatter.includeCopyright && (
                      <div className="grid grid-cols-2 gap-1.5 pl-4">
                        <input
                          type="text"
                          placeholder="Year (e.g. 2026)"
                          value={frontMatter.copyrightYear}
                          onChange={(e) =>
                            setFrontMatter({
                              ...frontMatter,
                              copyrightYear: e.target.value,
                            })
                          }
                          className="bg-zinc-950 border border-zinc-700 rounded px-2 py-1 text-zinc-200"
                        />
                        <input
                          type="text"
                          placeholder="ISBN (Optional)"
                          value={frontMatter.isbn || ''}
                          onChange={(e) =>
                            setFrontMatter({
                              ...frontMatter,
                              isbn: e.target.value,
                            })
                          }
                          className="bg-zinc-950 border border-zinc-700 rounded px-2 py-1 text-zinc-200"
                        />
                      </div>
                    )}

                    <label className="flex items-center gap-2 text-zinc-200 font-medium">
                      <input
                        type="checkbox"
                        checked={frontMatter.includeDedication}
                        onChange={(e) =>
                          setFrontMatter({
                            ...frontMatter,
                            includeDedication: e.target.checked,
                          })
                        }
                      />
                      <span>Dedication Page</span>
                    </label>
                    {frontMatter.includeDedication && (
                      <textarea
                        rows={2}
                        placeholder="For..."
                        value={frontMatter.dedicationText}
                        onChange={(e) =>
                          setFrontMatter({
                            ...frontMatter,
                            dedicationText: e.target.value,
                          })
                        }
                        className="w-full bg-zinc-950 border border-zinc-700 rounded px-2 py-1 text-zinc-200"
                      />
                    )}

                    <label className="flex items-center gap-2 text-zinc-200 font-medium">
                      <input
                        type="checkbox"
                        checked={frontMatter.includeEpigraphPage}
                        onChange={(e) =>
                          setFrontMatter({
                            ...frontMatter,
                            includeEpigraphPage: e.target.checked,
                          })
                        }
                      />
                      <span>Book Opening Epigraph Page</span>
                    </label>
                    {frontMatter.includeEpigraphPage && (
                      <div className="space-y-1">
                        <textarea
                          rows={2}
                          placeholder="Opening quote..."
                          value={frontMatter.epigraphText}
                          onChange={(e) =>
                            setFrontMatter({
                              ...frontMatter,
                              epigraphText: e.target.value,
                            })
                          }
                          className="w-full bg-zinc-950 border border-zinc-700 rounded px-2 py-1 text-zinc-200"
                        />
                        <input
                          type="text"
                          placeholder="Attribution (e.g. — Seneca)"
                          value={frontMatter.epigraphAttribution || ''}
                          onChange={(e) =>
                            setFrontMatter({
                              ...frontMatter,
                              epigraphAttribution: e.target.value,
                            })
                          }
                          className="w-full bg-zinc-950 border border-zinc-700 rounded px-2 py-1 text-zinc-200"
                        />
                      </div>
                    )}

                    <label className="flex items-center gap-2 text-zinc-200 font-medium">
                      <input
                        type="checkbox"
                        checked={frontMatter.includeAcknowledgments}
                        onChange={(e) =>
                          setFrontMatter({
                            ...frontMatter,
                            includeAcknowledgments: e.target.checked,
                          })
                        }
                      />
                      <span>Back Matter: Acknowledgments</span>
                    </label>
                    {frontMatter.includeAcknowledgments && (
                      <textarea
                        rows={2}
                        placeholder="Acknowledgments text..."
                        value={frontMatter.acknowledgmentsText}
                        onChange={(e) =>
                          setFrontMatter({
                            ...frontMatter,
                            acknowledgmentsText: e.target.value,
                          })
                        }
                        className="w-full bg-zinc-950 border border-zinc-700 rounded px-2 py-1 text-zinc-200"
                      />
                    )}

                    <label className="flex items-center gap-2 text-zinc-200 font-medium">
                      <input
                        type="checkbox"
                        checked={frontMatter.includeAboutAuthor}
                        onChange={(e) =>
                          setFrontMatter({
                            ...frontMatter,
                            includeAboutAuthor: e.target.checked,
                          })
                        }
                      />
                      <span>Back Matter: About the Author</span>
                    </label>
                    {frontMatter.includeAboutAuthor && (
                      <textarea
                        rows={2}
                        placeholder="Author biography..."
                        value={frontMatter.aboutAuthorText}
                        onChange={(e) =>
                          setFrontMatter({
                            ...frontMatter,
                            aboutAuthorText: e.target.value,
                          })
                        }
                        className="w-full bg-zinc-950 border border-zinc-700 rounded px-2 py-1 text-zinc-200"
                      />
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Right Column: Live Format Preview + Primary Export Actions */}
          <div className="flex-1 min-h-0 min-w-0 flex flex-col bg-zinc-900 overflow-hidden">
            {/* Preview Subheader */}
            <div className="px-4 py-2 bg-zinc-950/80 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 text-zinc-400 font-mono text-[11px]">
                <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
                <span>
                  Live Preview:{' '}
                  <strong className="text-zinc-200">
                    {selectedFormat === 'ms-word-doc'
                      ? `MS Word Standard Manuscript (${manuscriptFont} 12pt, Double-Spaced)`
                      : selectedFormat === 'print-pdf-book'
                        ? `Print Book Typeset (${trimSpec.label} · 1-Page Sheets)`
                        : selectedFormat === 'ebook-html'
                          ? `Single-Page eBook HTML5 (${trimSpec.label})`
                          : selectedFormat === 'markdown'
                            ? 'Markdown Source (.md)'
                            : 'Inked Project Bundle (.ink JSON)'}
                  </strong>
                </span>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-[11px] font-mono text-zinc-500">
                  {targetChapters.length} chapters · {totalScenes} scenes ·{' '}
                  {actualSinglePages} single pages · {totalWords.toLocaleString()} words
                </span>
                <div className="flex items-center bg-zinc-900 border border-zinc-700 rounded overflow-hidden text-[11px] font-mono">
                  <button
                    type="button"
                    title="Zoom Out Preview"
                    onClick={() =>
                      setPreviewZoom((z) =>
                        Math.max(0.5, Math.round((z - 0.1) * 100) / 100)
                      )
                    }
                    className="px-1.5 py-0.5 hover:bg-zinc-800 text-zinc-300 leading-none"
                  >
                    −
                  </button>
                  <button
                    type="button"
                    title="Reset Preview Zoom to 100%"
                    onClick={() => setPreviewZoom(1)}
                    className="px-1.5 py-0.5 hover:bg-zinc-800 text-zinc-200 tabular-nums leading-none"
                  >
                    {Math.round(previewZoom * 100)}%
                  </button>
                  <button
                    type="button"
                    title="Zoom In Preview"
                    onClick={() =>
                      setPreviewZoom((z) =>
                        Math.min(1.25, Math.round((z + 0.1) * 100) / 100)
                      )
                    }
                    className="px-1.5 py-0.5 hover:bg-zinc-800 text-zinc-300 leading-none"
                  >
                    +
                  </button>
                </div>
              </div>
            </div>

            {/* Scrollable Preview Viewport */}
            <div className="flex-1 min-h-0 min-w-0 overflow-auto p-6 pb-12 bg-zinc-950 toolbar-blue-scrollbar">
              {(selectedFormat === 'print-pdf-book' ||
                selectedFormat === 'ebook-html') && (
                <div
                  style={{ zoom: previewZoom }}
                  className="w-fit min-w-full flex flex-col items-center gap-6"
                >
                  {includeTitlePage && (
                    <div
                      data-paper-sheet="true"
                      className="bg-[#fbf9f3] text-stone-900 border border-stone-300 shadow-2xl px-12 py-14 flex flex-col justify-between text-center break-words"
                      style={{
                        width: `min(100%, ${trimSpec.widthPx}px)`,
                        minHeight: `${trimSpec.heightPx}px`,
                        fontFamily: paginatedBook.params.fontStack,
                      }}
                    >
                      <div className="my-auto space-y-3">
                        <div className="text-[10px] uppercase tracking-[0.25em] text-stone-500">
                          {project.genre}
                        </div>
                        <h1 className="text-2xl font-bold">{project.title}</h1>
                        <div className="w-12 h-px bg-stone-400 mx-auto" />
                        <div className="italic text-stone-700">{project.author}</div>
                      </div>
                      <div className="text-[10px] text-stone-500 font-mono">
                        {trimSpec.printLabel} · {actualSinglePages} Story Pages · 1-Page Export Layout
                      </div>
                    </div>
                  )}

                  {includeTableOfContents && targetChapters.length > 0 && (
                    <div
                      data-paper-sheet="true"
                      className="bg-[#fbf9f3] text-stone-900 border border-stone-300 shadow-2xl px-12 py-10 flex flex-col justify-between break-words"
                      style={{
                        width: `min(100%, ${trimSpec.widthPx}px)`,
                        minHeight: `${trimSpec.heightPx}px`,
                        fontFamily: paginatedBook.params.fontStack,
                      }}
                    >
                      <div>
                        <div className="text-center text-[9px] uppercase tracking-[0.2em] text-stone-500 border-b border-stone-200 pb-2 mb-6">
                          {project.title} · Contents
                        </div>
                        <h2 className="text-center text-sm font-bold uppercase tracking-[0.15em] mb-4">
                          Contents
                        </h2>
                        <ul className="space-y-1.5 text-xs">
                          {targetChapters.map((ch, idx) => (
                            <li
                              key={ch.id}
                              className="flex items-baseline gap-2 border-b border-dotted border-stone-300 pb-1"
                            >
                              <span className="text-[10px] uppercase tracking-wider text-stone-500">
                                Ch. {idx + 1} · Act {ch.act}
                              </span>
                              <span className="flex-1 truncate font-medium">
                                {ch.title}
                              </span>
                              <span className="text-[11px] font-mono text-stone-600">
                                {paginatedBook.chapterStartPages[ch.id] ?? 1}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                      <div className="text-center text-[10px] text-stone-500 border-t border-stone-200 pt-2 mt-6">
                        — i —
                      </div>
                    </div>
                  )}

                  {(showAllPreviewPages
                    ? paginatedBook.pages
                    : paginatedBook.pages.slice(0, 40)
                  ).map((page) => {
                    const pageAtts = page.attachments || [];
                    const behindAtts = pageAtts.filter(
                      (a) => a.wrapMode === 'behind-text'
                    );
                    const frontAndWrapAtts = pageAtts.filter(
                      (a) => a.wrapMode !== 'behind-text'
                    );
                    return (
                      <div
                        key={`${page.chapterId}-${page.pageNumber}`}
                        data-paper-sheet="true"
                        className="relative shadow-2xl py-10 pl-[72px] pr-[48px] flex flex-col justify-between overflow-hidden break-words border"
                        style={{
                          width: `${trimSpec.widthPx}px`,
                          height: `${trimSpec.heightPx}px`,
                          backgroundColor: activePaperTheme.pageBg,
                          color: activePaperTheme.text,
                          borderColor: activePaperTheme.border,
                          fontFamily: paginatedBook.params.fontStack,
                          fontSize: `${paginatedBook.params.fontSizePx}px`,
                          lineHeight: paginatedBook.params.activeLineHeight,
                          overflowWrap: 'anywhere',
                          wordBreak: 'break-word',
                        }}
                      >
                        <div className="flex-1 flex flex-col overflow-visible">
                          {project.pageConfig.showRunningHeaders !== false && (
                            <div
                              className="text-center text-[9px] uppercase tracking-[0.2em] border-b pb-2 mb-5 shrink-0"
                              style={{
                                color: activePaperTheme.muted,
                                borderColor: activePaperTheme.headerBorder,
                              }}
                            >
                              {page.isChapterOpener
                                ? `${project.author} · ${project.title}`
                                : `${project.title} · ${page.chapterTitle}`}
                            </div>
                          )}
                          <div className="relative flex-1 overflow-visible">
                            {/* Layer 1: Behind-Text Attachments */}
                            {behindAtts.map((att, idx) => (
                              <div
                                key={att.id}
                                style={{
                                  left: `${att.x}px`,
                                  top: `${att.y}px`,
                                  width: `${att.width}px`,
                                  height: `${att.height}px`,
                                  opacity: att.opacity ?? 1,
                                  zIndex: idx + 1,
                                }}
                                className="absolute pointer-events-none select-none"
                              >
                                <img
                                  src={att.dataUrl}
                                  alt={att.name}
                                  className="w-full h-full object-contain bg-transparent"
                                />
                              </div>
                            ))}

                            {/* Layer 2: Prose */}
                            <div className="relative z-10">
                              {page.isChapterOpener && (
                                <div className="text-center mb-5">
                                  {project.pageConfig.showActLabels && (
                                    <div
                                      className="text-[10px] uppercase tracking-[0.2em]"
                                      style={{ color: activePaperTheme.muted }}
                                    >
                                      Act {page.chapterAct}
                                    </div>
                                  )}
                                  <h2
                                    className="text-lg font-bold uppercase mt-1"
                                    style={{ color: activePaperTheme.title }}
                                  >
                                    {page.chapterTitle}
                                  </h2>
                                  <div
                                    className="w-8 h-px mx-auto mt-2"
                                    style={{
                                      backgroundColor: activePaperTheme.rule,
                                    }}
                                  />
                                </div>
                              )}
                              <div className="space-y-1">
                                {page.slices.map((slice) => {
                                  if (slice.detectedBreakGlyph !== null) {
                                    return (
                                      <div
                                        key={slice.sliceKey}
                                        className="text-center py-3 tracking-[0.2em]"
                                        style={{ color: activePaperTheme.muted }}
                                      >
                                        {slice.detectedBreakGlyph}
                                      </div>
                                    );
                                  }
                                  if (slice.isSynopsisBlock) {
                                    return (
                                      <div
                                        key={slice.sliceKey}
                                        className="text-[11px] italic pb-2"
                                        style={{ color: activePaperTheme.muted }}
                                        dangerouslySetInnerHTML={{
                                          __html: renderExportSliceHtml(slice),
                                        }}
                                      />
                                    );
                                  }
                                  if (slice.block.type === 'epigraph') {
                                    return (
                                      <blockquote
                                        key={slice.sliceKey}
                                        className="italic px-6 py-2 border-l-2 my-2"
                                        style={{
                                          color: activePaperTheme.muted,
                                          borderColor: activePaperTheme.rule,
                                        }}
                                        dangerouslySetInnerHTML={{
                                          __html: renderExportSliceHtml(slice),
                                        }}
                                      />
                                    );
                                  }
                                  if (
                                    slice.warpedLines &&
                                    slice.warpedLines.length > 0
                                  ) {
                                    const linePx = Math.round(
                                      paginatedBook.params.activeLineHeightPx
                                    );
                                    return (
                                      <div
                                        key={slice.sliceKey}
                                        className={
                                          slice.block.type === 'monologue'
                                            ? 'italic'
                                            : undefined
                                        }
                                      >
                                        {slice.warpedLines.map((seg, segIdx) => {
                                          const indentRow =
                                            segIdx === 0 &&
                                            slice.isStartOfBlock &&
                                            project.pageConfig.firstLineIndent &&
                                            !slice.isFirstAfterBreakOrOpener &&
                                            seg.leftWidthPx > 0;
                                          if (seg.isBlockedLine) {
                                            return (
                                              <div
                                                key={segIdx}
                                                style={{
                                                  height: `${linePx}px`,
                                                  lineHeight: `${linePx}px`,
                                                }}
                                              >
                                                &nbsp;
                                              </div>
                                            );
                                          }
                                          return (
                                            <div
                                              key={segIdx}
                                              className="flex items-baseline w-full whitespace-pre overflow-hidden"
                                              style={{
                                                height: `${linePx}px`,
                                                lineHeight: `${linePx}px`,
                                              }}
                                            >
                                              {seg.leftWidthPx > 0 && (
                                                <span
                                                  className="inline-block shrink-0 overflow-hidden"
                                                  style={{
                                                    width: `${seg.leftWidthPx}px`,
                                                    textIndent: indentRow
                                                      ? '1.6em'
                                                      : undefined,
                                                  }}
                                                  dangerouslySetInnerHTML={{
                                                    __html:
                                                      renderExportInlineSegmentHtml(
                                                        seg.leftText
                                                      ),
                                                  }}
                                                />
                                              )}
                                              {seg.gapPx > 0 && (
                                                <span
                                                  className="inline-block shrink-0"
                                                  style={{
                                                    width: `${seg.gapPx}px`,
                                                  }}
                                                />
                                              )}
                                              {seg.rightWidthPx > 0 && (
                                                <span
                                                  className="inline-block shrink-0 overflow-hidden"
                                                  style={{
                                                    width: `${seg.rightWidthPx}px`,
                                                  }}
                                                  dangerouslySetInnerHTML={{
                                                    __html:
                                                      renderExportInlineSegmentHtml(
                                                        seg.rightText
                                                      ),
                                                  }}
                                                />
                                              )}
                                            </div>
                                          );
                                        })}
                                      </div>
                                    );
                                  }
                                  const shouldIndent =
                                    slice.isStartOfBlock &&
                                    project.pageConfig.firstLineIndent &&
                                    !slice.isFirstAfterBreakOrOpener &&
                                    !(
                                      slice.isDropCapCandidate &&
                                      project.pageConfig.dropCapFirstParagraph
                                    );
                                  return (
                                    <p
                                      key={slice.sliceKey}
                                      style={{
                                        textIndent: shouldIndent ? '1.6em' : '0',
                                        marginBottom: slice.isEndOfBlock
                                          ? project.pageConfig.firstLineIndent
                                            ? '0.28em'
                                            : '0.75em'
                                          : '0',
                                        overflowWrap: 'anywhere',
                                        wordBreak: 'break-word',
                                      }}
                                      className={
                                        slice.block.type === 'monologue'
                                          ? 'italic'
                                          : undefined
                                      }
                                      dangerouslySetInnerHTML={{
                                        __html: renderExportSliceHtml(slice),
                                      }}
                                    />
                                  );
                                })}
                              </div>
                            </div>

                            {/* Layer 3: Wrapped, Top-Bottom & In-Front Attachments */}
                            {frontAndWrapAtts.map((att, idx) => (
                              <div
                                key={att.id}
                                style={{
                                  left: `${att.x}px`,
                                  top: `${att.y}px`,
                                  width: `${att.width}px`,
                                  height: `${att.height}px`,
                                  opacity: att.opacity ?? 1,
                                  zIndex: 20 + idx,
                                }}
                                className="absolute pointer-events-none select-none"
                              >
                                <img
                                  src={att.dataUrl}
                                  alt={att.name}
                                  className="w-full h-full object-contain bg-transparent"
                                />
                              </div>
                            ))}
                          </div>
                        </div>
                        <div
                          className="relative z-15 text-center text-[10px] border-t pt-2 mt-3 tracking-[0.15em] shrink-0"
                          style={{
                            color: activePaperTheme.muted,
                            borderColor: activePaperTheme.headerBorder,
                          }}
                        >
                          — {page.pageNumber} —
                        </div>
                      </div>
                    );
                  })}

                  {!showAllPreviewPages && paginatedBook.pages.length > 40 && (
                    <div className="px-4 py-2 rounded-lg bg-zinc-900 border border-zinc-700 text-zinc-300 text-[11px] flex items-center gap-3">
                      <span>
                        Showing first 40 of {paginatedBook.pages.length} single-page
                        sheets in Live Preview (full book is exported).
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowAllPreviewPages(true)}
                        className="px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-semibold"
                      >
                        Render All {paginatedBook.pages.length} Pages
                      </button>
                    </div>
                  )}
                </div>
              )}

              {(selectedFormat === 'epub3-binary' ||
                selectedFormat === 'docx-binary' ||
                selectedFormat === 'ms-word-doc') && (
                  <div
                    data-paper-sheet="true"
                    className="mx-auto max-w-2xl bg-[#fbf9f3] text-stone-900 border border-stone-300 shadow-2xl p-10 space-y-6 overflow-hidden break-words"
                    style={{
                      fontFamily:
                        selectedFormat === 'ms-word-doc'
                          ? `'${manuscriptFont}', monospace`
                          : paginatedBook.params.fontStack,
                      lineHeight:
                        selectedFormat === 'ms-word-doc'
                          ? 2.0
                          : paginatedBook.params.activeLineHeight,
                      overflowWrap: 'anywhere',
                      wordBreak: 'break-word',
                    }}
                  >
                    {selectedFormat === 'ms-word-doc' && includeTitlePage && (
                      <div className="border-b border-stone-300 pb-6 mb-6 text-xs">
                        <div className="flex justify-between">
                          <div>
                            <div>{project.author}</div>
                            <div>{authorEmailOrContact}</div>
                            <div>Genre: {project.genre}</div>
                          </div>
                          <div>
                            Approx. {roundedSubmissionWords.toLocaleString()} words
                          </div>
                        </div>
                        <div className="text-center mt-12">
                          <div className="font-bold uppercase tracking-wider text-sm">
                            {project.title}
                          </div>
                          <div className="mt-1">by {project.author}</div>
                        </div>
                      </div>
                    )}

                    {selectedFormat !== 'ms-word-doc' && includeTitlePage && (
                      <div className="text-center border-b border-stone-300 pb-8 mb-6">
                        <div className="text-[10px] uppercase tracking-[0.25em] text-stone-500">
                          {project.genre}
                        </div>
                        <h1 className="text-2xl font-bold mt-2">{project.title}</h1>
                        <div className="w-12 h-px bg-stone-400 mx-auto my-3" />
                        <div className="italic text-stone-700">
                          {project.author}
                        </div>
                        <div className="text-[10px] text-stone-500 mt-6 font-mono">
                          Trim: {trimSpec.label} · {actualSinglePages} Pages
                        </div>
                      </div>
                    )}

                    {targetChapters.map((ch) => (
                      <div key={ch.id} className="space-y-3">
                        <div className="text-center py-3">
                          <div className="text-[10px] uppercase tracking-[0.2em] text-stone-500">
                            Act {ch.act}
                          </div>
                          <h2 className="text-base font-bold uppercase mt-0.5">
                            {ch.title}
                          </h2>
                        </div>
                        {ch.scenes.map((sc, scIdx) => (
                          <div key={sc.id} className="space-y-1">
                            {scIdx > 0 && (
                              <div className="text-center py-2 text-stone-500">
                                {selectedFormat === 'ms-word-doc'
                                  ? '#'
                                  : resolveSceneBreakGlyph(
                                      '',
                                      project.pageConfig?.sceneBreakOrnament
                                    )}
                              </div>
                            )}
                            {sc.blocks.map((b, bIdx) => {
                              const detectedBreak = detectSceneBreakGlyph(
                                b,
                                project.pageConfig?.sceneBreakOrnament
                              );
                              if (detectedBreak !== null) {
                                return (
                                  <div
                                    key={b.id}
                                    className="text-center py-2 text-stone-500 tracking-[0.2em]"
                                  >
                                    {selectedFormat === 'ms-word-doc'
                                      ? '#'
                                      : detectedBreak}
                                  </div>
                                );
                              }
                              return (
                                <p
                                  key={b.id}
                                  style={{
                                    textIndent:
                                      b.type === 'epigraph' ||
                                      (selectedFormat !== 'ms-word-doc' &&
                                        bIdx === 0)
                                        ? '0'
                                        : '2em',
                                    overflowWrap: 'anywhere',
                                    wordBreak: 'break-word',
                                  }}
                                  className={`break-words ${b.type === 'epigraph'
                                    ? 'italic px-6 py-2 text-stone-700'
                                    : b.type === 'monologue'
                                      ? 'italic'
                                      : ''
                                    }`}
                                  dangerouslySetInnerHTML={{
                                    __html: renderInlineFormattedHtml(
                                      escapeHtml(b.text)
                                    ),
                                  }}
                                />
                              );
                            })}
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                )}

              {(selectedFormat === 'markdown' ||
                selectedFormat === 'ink-bundle') && (
                  <pre className="p-4 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-200 font-mono text-[11px] whitespace-pre-wrap leading-relaxed overflow-x-auto">
                    {selectedFormat === 'markdown'
                      ? buildMarkdownManuscript()
                      : JSON.stringify(project, null, 2).slice(0, 4000) +
                      '\n... [Full .ink Project Archive Ready for Export]'}
                  </pre>
                )}
            </div>

            {/* Bottom Action Footer */}
            <div className="px-4 py-3 bg-zinc-950 border-t border-zinc-800 flex flex-col gap-2">
              {/* Target Export Directory Selector (Defaults to Default Workspace Directory) */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-zinc-800/80 text-[11px]">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <FolderOpen className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span className="font-mono text-zinc-400 shrink-0">
                    Export Folder:
                  </span>
                  <input
                    type="text"
                    value={exportDir}
                    onChange={(e) => setExportDir(e.target.value)}
                    className="flex-1 min-w-[200px] bg-zinc-900 border border-zinc-700 rounded px-2 py-1 font-mono text-zinc-200 focus:outline-none focus:border-indigo-500"
                    title="Target folder where exports are saved by default (you can also click Browse Folder or Save Export As...)"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const chosen = await pickExportDirectory(exportDir);
                      if (chosen) {
                        setExportDir(chosen);
                        void saveDesktopSettings({ defaultExportDir: chosen });
                      }
                    }}
                    className="px-2.5 py-1 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 font-medium shrink-0"
                  >
                    Browse Folder...
                  </button>
                  {exportDir !== defaultExportDir && (
                    <button
                      type="button"
                      onClick={() => {
                        setExportDir(defaultExportDir);
                        void saveDesktopSettings({ defaultExportDir: '' });
                      }}
                      className="px-2 py-1 rounded bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-400 hover:text-zinc-200 font-mono text-[10px] shrink-0"
                      title={`Reset to default folder (${defaultExportDir})`}
                    >
                      Reset Default
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-emerald-400 flex items-center gap-1.5">
                  {exportNotice && (
                    <>
                      <Check className="w-4 h-4 shrink-0" />
                      <span className="truncate max-w-md">{exportNotice}</span>
                    </>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {(selectedFormat === 'print-pdf-book' ||
                    selectedFormat === 'ms-word-doc') && (
                      <button
                        onClick={handleOpenPrintPdfDialog}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        Print / Save as PDF ({project.pageConfig.trimSize})
                      </button>
                    )}

                  <button
                    onClick={() => handlePrimaryExport(true)}
                    title="Open Windows Save As dialog (starts in the Default Folder so you can pick any custom folder or filename)"
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-indigo-500/60 text-indigo-200 font-medium"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-indigo-400" />
                    Save Export As...
                  </button>

                  <button
                    onClick={() => handlePrimaryExport(false)}
                    title={`Save directly into ${exportDir}`}
                    className="flex items-center gap-1.5 px-4 py-1.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-semibold shadow"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {selectedFormat === 'epub3-binary'
                      ? 'Export EPUB 3.0 (.epub)'
                      : selectedFormat === 'docx-binary'
                        ? 'Export MS Word (.docx)'
                        : selectedFormat === 'ms-word-doc'
                          ? 'Export MS Word (.doc)'
                          : selectedFormat === 'print-pdf-book'
                            ? 'Export Typeset Book (.html)'
                            : selectedFormat === 'ebook-html'
                              ? 'Export eBook (.html)'
                              : selectedFormat === 'markdown'
                                ? 'Export Markdown (.md)'
                                : 'Export Full Project (.ink)'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

