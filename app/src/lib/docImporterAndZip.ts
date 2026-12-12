import {
  ChapterNode,
  createDefaultFrontMatter,
  CURRENT_INK_SCHEMA_VERSION,
  FrontBackMatterConfig,
  NovelProject,
  ParagraphBlock,
  resolveSceneBreakGlyph,
  SceneNode,
} from '../types/novel';
import { detectSceneBreakGlyph } from './bookPaginator';

// ============================================================================
// 1. ZERO-DEPENDENCY CRC32 & PKZIP ARCHIVE BUILDER (FOR .EPUB & .DOCX)
// ============================================================================

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export interface ZipEntryInput {
  path: string; // Forward-slash relative path inside archive
  data: string | Uint8Array;
}

/**
 * Builds a valid standard PKZIP archive using STORE (uncompressed method 0).
 * Valid for both EPUB 3.0 (where `mimetype` is the first entry) and OpenXML `.docx`.
 */
export function buildZipArchive(entries: ZipEntryInput[]): Uint8Array {
  const encoder = new TextEncoder();
  const prepared = entries.map((e) => {
    const nameBytes = encoder.encode(e.path.replace(/\\/g, '/'));
    const dataBytes =
      typeof e.data === 'string' ? encoder.encode(e.data) : e.data;
    const crc = computeCrc32(dataBytes);
    return {
      nameBytes,
      dataBytes,
      crc,
      offset: 0,
    };
  });

  let localSize = 0;
  let centralSize = 0;
  for (const item of prepared) {
    item.offset = localSize;
    localSize += 30 + item.nameBytes.length + item.dataBytes.length;
    centralSize += 46 + item.nameBytes.length;
  }

  const totalSize = localSize + centralSize + 22;
  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer);

  let pos = 0;

  // Write Local File Headers + File Data
  for (const item of prepared) {
    view.setUint32(pos, 0x04034b50, true); // Local file header signature
    view.setUint16(pos + 4, 20, true); // Version needed to extract (2.0)
    view.setUint16(pos + 6, 0x0800, true); // General purpose bit flag (UTF-8)
    view.setUint16(pos + 8, 0, true); // Compression method: 0 (STORE)
    view.setUint16(pos + 10, 0, true); // Last mod file time
    view.setUint16(pos + 12, 0x5421, true); // Last mod file date
    view.setUint32(pos + 14, item.crc, true); // CRC-32
    view.setUint32(pos + 18, item.dataBytes.length, true); // Compressed size
    view.setUint32(pos + 22, item.dataBytes.length, true); // Uncompressed size
    view.setUint16(pos + 26, item.nameBytes.length, true); // File name length
    view.setUint16(pos + 28, 0, true); // Extra field length
    pos += 30;

    out.set(item.nameBytes, pos);
    pos += item.nameBytes.length;

    out.set(item.dataBytes, pos);
    pos += item.dataBytes.length;
  }

  const centralDirOffset = pos;

  // Write Central Directory File Headers
  for (const item of prepared) {
    view.setUint32(pos, 0x02014b50, true); // Central file header signature
    view.setUint16(pos + 4, 20, true); // Version made by
    view.setUint16(pos + 6, 20, true); // Version needed to extract
    view.setUint16(pos + 8, 0x0800, true); // General purpose bit flag (UTF-8)
    view.setUint16(pos + 10, 0, true); // Compression method: 0 (STORE)
    view.setUint16(pos + 12, 0, true); // Last mod file time
    view.setUint16(pos + 14, 0x5421, true); // Last mod file date
    view.setUint32(pos + 16, item.crc, true); // CRC-32
    view.setUint32(pos + 20, item.dataBytes.length, true); // Compressed size
    view.setUint32(pos + 24, item.dataBytes.length, true); // Uncompressed size
    view.setUint16(pos + 28, item.nameBytes.length, true); // File name length
    view.setUint16(pos + 30, 0, true); // Extra field length
    view.setUint16(pos + 32, 0, true); // File comment length
    view.setUint16(pos + 34, 0, true); // Disk number start
    view.setUint16(pos + 36, 0, true); // Internal file attributes
    view.setUint32(pos + 38, 0, true); // External file attributes
    view.setUint32(pos + 42, item.offset, true); // Relative offset of local header
    pos += 46;

    out.set(item.nameBytes, pos);
    pos += item.nameBytes.length;
  }

  // Write End of Central Directory Record (EOCD)
  view.setUint32(pos, 0x06054b50, true); // EOCD signature
  view.setUint16(pos + 4, 0, true); // Number of this disk
  view.setUint16(pos + 6, 0, true); // Disk where central directory starts
  view.setUint16(pos + 8, prepared.length, true); // Total entries on this disk
  view.setUint16(pos + 10, prepared.length, true); // Total entries in central directory
  view.setUint32(pos + 12, centralSize, true); // Size of central directory
  view.setUint32(pos + 16, centralDirOffset, true); // Offset of central directory
  view.setUint16(pos + 20, 0, true); // Comment length

  return out;
}

// ============================================================================
// 2. XML ESCAPING & INLINE MARKDOWN RUN PARSER FOR EPUB / DOCX
// ============================================================================

function escapeXml(str: string): string {
  return (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function renderXhtmlFormattedText(text: string): string {
  const escaped = escapeXml(text);
  return escaped
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/__(.+?)__/g, '<u>$1</u>')
    .replace(/~~(.+?)~~/g, '<del>$1</del>')
    .replace(/(^|[^*])\*([^*]+?)\*(?!\*)/g, '$1<em>$2</em>');
}

interface DocxTextRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
}

/**
 * Splits paragraph text containing `**bold**`, `*italic*`, `__underline__`, `~~strike~~`
 * into discrete WordprocessingML `<w:r>` runs.
 */
function parseDocxRuns(raw: string): DocxTextRun[] {
  if (!raw) return [{ text: '' }];
  const tokenRegex = /(\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|\^\^[^^]+\^\^|\*[^*]+\*)/g;
  const parts = raw.split(tokenRegex).filter((p) => p.length > 0);
  const runs: DocxTextRun[] = [];

  for (const part of parts) {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      runs.push({ text: part.slice(2, -2), bold: true });
    } else if (part.startsWith('__') && part.endsWith('__') && part.length > 4) {
      runs.push({ text: part.slice(2, -2), underline: true });
    } else if (part.startsWith('~~') && part.endsWith('~~') && part.length > 4) {
      runs.push({ text: part.slice(2, -2), strike: true });
    } else if (part.startsWith('^^') && part.endsWith('^^') && part.length > 4) {
      runs.push({ text: part.slice(2, -2) });
    } else if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      runs.push({ text: part.slice(1, -1), italic: true });
    } else {
      runs.push({ text: part });
    }
  }
  return runs.length > 0 ? runs : [{ text: raw }];
}

function runsToWordXml(runs: DocxTextRun[], forceItalic = false): string {
  return runs
    .map((r) => {
      const rPrParts: string[] = [];
      if (r.bold) rPrParts.push('<w:b/>');
      if (r.italic || forceItalic) rPrParts.push('<w:i/>');
      if (r.underline) rPrParts.push('<w:u w:val="single"/>');
      if (r.strike) rPrParts.push('<w:strike/>');
      const rPr = rPrParts.length > 0 ? `<w:rPr>${rPrParts.join('')}</w:rPr>` : '';
      return `<w:r>${rPr}<w:t xml:space="preserve">${escapeXml(r.text)}</w:t></w:r>`;
    })
    .join('');
}

// ============================================================================
// 3. REAL BINARY EPUB 3.0 (.epub) GENERATOR
// ============================================================================

export interface ExportBookOptions {
  includeSceneHeadings: boolean;
  includeStoryBibleAppendix: boolean;
  frontMatter: FrontBackMatterConfig;
  /** Whether to embed scene image attachments inline in DOCX exports (default true) */
  includeImages?: boolean;
  /** Match the author's editor trim size, typeface, size, and line spacing (default true) */
  preserveEditorFormatting?: boolean;
}

export function generateEpub3Bytes(
  project: NovelProject,
  options: ExportBookOptions
): Uint8Array {
  const fm = options.frontMatter;
  const bookUuid = `urn:uuid:${project.id.replace(/[^a-zA-Z0-9-]/g, '')}-${Date.now()}`;
  const modifiedIso = new Date().toISOString().replace(/\.\d+Z$/, 'Z');

  const stylesCss = `
body {
  font-family: "Georgia", "EB Garamond", "Palatino Linotype", serif;
  line-height: 1.68;
  color: #18181b;
  margin: 5% 6%;
}
h1.book-title {
  font-size: 2.2em;
  text-align: center;
  margin-top: 22%;
  margin-bottom: 0.25em;
}
p.book-author {
  font-size: 1.1em;
  text-align: center;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: #52525b;
}
p.book-genre {
  font-size: 0.85em;
  text-align: center;
  color: #71717a;
  margin-top: 2em;
}
h1.chapter-title {
  font-size: 1.65em;
  text-align: center;
  margin-top: 14%;
  margin-bottom: 1.5em;
  page-break-before: always;
}
p.act-label {
  font-size: 0.78em;
  text-align: center;
  letter-spacing: 0.22em;
  text-transform: uppercase;
  color: #71717a;
  margin-bottom: 0.3em;
}
h2.scene-title {
  font-size: 1.05em;
  text-align: center;
  font-style: italic;
  color: #52525b;
  margin: 1.8em 0 1em 0;
}
p {
  margin: 0 0 0.25em 0;
  text-align: justify;
  text-indent: ${project.pageConfig.firstLineIndent ? '1.5em' : '0'};
}
p.first-para {
  text-indent: 0;
}
p.epigraph {
  font-style: italic;
  text-indent: 0;
  margin: 1.2em 2em;
  color: #3f3f46;
}
p.monologue {
  font-style: italic;
}
div.scene-break {
  text-align: center;
  letter-spacing: 0.5em;
  margin: 1.5em 0;
  color: #71717a;
}
div.front-matter-box {
  margin-top: 18%;
  text-align: center;
}
div.copyright-page p {
  text-indent: 0;
  font-size: 0.85em;
  text-align: center;
  margin-bottom: 0.7em;
  color: #52525b;
}
`.trim();

  const xhtmlWrap = (title: string, bodyHtml: string) =>
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="en" lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeXml(title)}</title>
  <link rel="stylesheet" type="text/css" href="styles.css" />
</head>
<body>
${bodyHtml}
</body>
</html>`;

  const spineItems: Array<{ id: string; href: string; title: string }> = [];
  const xhtmlFiles: ZipEntryInput[] = [];

  // 1. Title Page
  spineItems.push({
    id: 'titlepage',
    href: 'titlepage.xhtml',
    title: 'Title Page',
  });
  xhtmlFiles.push({
    path: 'OEBPS/titlepage.xhtml',
    data: xhtmlWrap(
      project.title,
      `<h1 class="book-title">${escapeXml(project.title)}</h1>
       <p class="book-author">${escapeXml(project.author)}</p>
       <p class="book-genre">${escapeXml(project.genre)}</p>`
    ),
  });

  // 2. Copyright Page
  if (fm.includeCopyright) {
    spineItems.push({
      id: 'copyright',
      href: 'copyright.xhtml',
      title: 'Copyright',
    });
    xhtmlFiles.push({
      path: 'OEBPS/copyright.xhtml',
      data: xhtmlWrap(
        'Copyright',
        `<div class="copyright-page" style="margin-top: 25%;">
          <p><strong>${escapeXml(project.title)}</strong></p>
          <p>Copyright &#169; ${escapeXml(fm.copyrightYear || String(new Date().getFullYear()))} by ${escapeXml(fm.copyrightHolder || project.author)}</p>
          <p>All rights reserved. No part of this publication may be reproduced, distributed, or transmitted in any form without prior written permission.</p>
          ${fm.publisherName ? `<p>Published by ${escapeXml(fm.publisherName)}</p>` : ''}
          ${fm.isbn ? `<p>ISBN: ${escapeXml(fm.isbn)}</p>` : ''}
          <p>This is a work of fiction. Names, characters, places, and incidents are products of the author's imagination.</p>
        </div>`
      ),
    });
  }

  // 3. Dedication Page
  if (fm.includeDedication && fm.dedicationText.trim()) {
    spineItems.push({
      id: 'dedication',
      href: 'dedication.xhtml',
      title: 'Dedication',
    });
    xhtmlFiles.push({
      path: 'OEBPS/dedication.xhtml',
      data: xhtmlWrap(
        'Dedication',
        `<div class="front-matter-box">
          <p class="epigraph">${renderXhtmlFormattedText(fm.dedicationText.trim())}</p>
        </div>`
      ),
    });
  }

  // 4. Opening Epigraph Page
  if (fm.includeEpigraphPage && fm.epigraphText.trim()) {
    spineItems.push({
      id: 'epigraph-page',
      href: 'epigraph.xhtml',
      title: 'Epigraph',
    });
    xhtmlFiles.push({
      path: 'OEBPS/epigraph.xhtml',
      data: xhtmlWrap(
        'Epigraph',
        `<div class="front-matter-box">
          <p class="epigraph">&#8220;${renderXhtmlFormattedText(fm.epigraphText.trim())}&#8221;</p>
          ${fm.epigraphAttribution
          ? `<p class="first-para" style="text-align:center; font-size:0.9em; color:#52525b;">&#8212; ${escapeXml(
            fm.epigraphAttribution
          )}</p>`
          : ''
        }
        </div>`
      ),
    });
  }

  // Determine user-configured scene break ornament glyph
  const ornamentId = project.pageConfig?.sceneBreakOrnament;
  const breakGlyph = resolveSceneBreakGlyph('', ornamentId);
  const breakGlyphXhtml = escapeXml(breakGlyph);

  // 5. Chapters
  project.chapters.forEach((chapter, cIdx) => {
    const chId = `chapter-${cIdx + 1}`;
    const chHref = `${chId}.xhtml`;
    spineItems.push({
      id: chId,
      href: chHref,
      title: chapter.title,
    });

    const parts: string[] = [];
    parts.push(`<p class="act-label">ACT ${chapter.act}</p>`);
    parts.push(`<h1 class="chapter-title">${escapeXml(chapter.title)}</h1>`);

    chapter.scenes.forEach((scene, sIdx) => {
      if (options.includeSceneHeadings && chapter.scenes.length > 1) {
        parts.push(`<h2 class="scene-title">${escapeXml(scene.title)}</h2>`);
      } else if (sIdx > 0) {
        parts.push(`<div class="scene-break">${breakGlyphXhtml}</div>`);
      }

      scene.blocks.forEach((block, bIdx) => {
        const detectedBreak = detectSceneBreakGlyph(block, ornamentId);
        if (detectedBreak !== null) {
          parts.push(`<div class="scene-break">${escapeXml(detectedBreak)}</div>`);
          return;
        }
        const classes: string[] = [];
        if (bIdx === 0) classes.push('first-para');
        if (block.type === 'epigraph') classes.push('epigraph');
        if (block.type === 'monologue') classes.push('monologue');
        const classAttr =
          classes.length > 0 ? ` class="${classes.join(' ')}"` : '';
        parts.push(
          `<p${classAttr}>${renderXhtmlFormattedText(block.text)}</p>`
        );
      });
    });

    xhtmlFiles.push({
      path: `OEBPS/${chHref}`,
      data: xhtmlWrap(chapter.title, parts.join('\n')),
    });
  });

  // 6. Back Matter: Acknowledgments
  if (fm.includeAcknowledgments && fm.acknowledgmentsText.trim()) {
    spineItems.push({
      id: 'acknowledgments',
      href: 'acknowledgments.xhtml',
      title: 'Acknowledgments',
    });
    const paras = fm.acknowledgmentsText
      .split(/\r?\n\s*\r?\n/)
      .map((p) => p.trim())
      .filter(Boolean)
      .map(
        (p, i) =>
          `<p${i === 0 ? ' class="first-para"' : ''}>${renderXhtmlFormattedText(p)}</p>`
      )
      .join('\n');
    xhtmlFiles.push({
      path: 'OEBPS/acknowledgments.xhtml',
      data: xhtmlWrap(
        'Acknowledgments',
        `<h1 class="chapter-title">Acknowledgments</h1>\n${paras}`
      ),
    });
  }

  // 7. Back Matter: About the Author
  if (fm.includeAboutAuthor && fm.aboutAuthorText.trim()) {
    spineItems.push({
      id: 'about-author',
      href: 'about-author.xhtml',
      title: 'About the Author',
    });
    const paras = fm.aboutAuthorText
      .split(/\r?\n\s*\r?\n/)
      .map((p) => p.trim())
      .filter(Boolean)
      .map(
        (p, i) =>
          `<p${i === 0 ? ' class="first-para"' : ''}>${renderXhtmlFormattedText(p)}</p>`
      )
      .join('\n');
    xhtmlFiles.push({
      path: 'OEBPS/about-author.xhtml',
      data: xhtmlWrap(
        'About the Author',
        `<h1 class="chapter-title">About the Author</h1>\n${paras}`
      ),
    });
  }

  // 8. Optional Story Bible Appendix
  if (options.includeStoryBibleAppendix && project.bible.length > 0) {
    spineItems.push({
      id: 'story-bible',
      href: 'story-bible.xhtml',
      title: 'Story Bible & Dramatis Personae',
    });
    const entriesHtml = project.bible
      .map(
        (b) =>
          `<p class="first-para"><strong>${escapeXml(b.name)}</strong> <em>(${escapeXml(
            b.category
          )} &#8212; ${escapeXml(b.roleOrTag)})</em>: ${escapeXml(b.description)}</p>`
      )
      .join('\n');
    xhtmlFiles.push({
      path: 'OEBPS/story-bible.xhtml',
      data: xhtmlWrap(
        'Story Bible Appendix',
        `<h1 class="chapter-title">Appendix: Story Bible</h1>\n${entriesHtml}`
      ),
    });
  }

  // Navigation Document (toc.xhtml)
  const navLinks = spineItems
    .map(
      (item) =>
        `      <li><a href="${item.href}">${escapeXml(item.title)}</a></li>`
    )
    .join('\n');

  const tocXhtml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="en" lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Table of Contents</title>
  <link rel="stylesheet" type="text/css" href="styles.css" />
</head>
<body>
  <nav epub:type="toc" id="toc">
    <h1 class="chapter-title">Contents</h1>
    <ol>
${navLinks}
    </ol>
  </nav>
</body>
</html>`;

  // Package Document (content.opf)
  const manifestXml = [
    `    <item id="nav" href="toc.xhtml" media-type="application/xhtml+xml" properties="nav"/>`,
    `    <item id="css" href="styles.css" media-type="text/css"/>`,
    ...spineItems.map(
      (item) =>
        `    <item id="${item.id}" href="${item.href}" media-type="application/xhtml+xml"/>`
    ),
  ].join('\n');

  const spineXml = [
    ...spineItems.slice(0, 1).map((item) => `    <itemref idref="${item.id}"/>`),
    `    <itemref idref="nav"/>`,
    ...spineItems.slice(1).map((item) => `    <itemref idref="${item.id}"/>`),
  ].join('\n');

  const contentOpf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="BookId" xml:lang="en">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="BookId">${escapeXml(bookUuid)}</dc:identifier>
    <dc:title>${escapeXml(project.title)}</dc:title>
    <dc:creator>${escapeXml(project.author)}</dc:creator>
    <dc:language>en</dc:language>
    <dc:subject>${escapeXml(project.genre)}</dc:subject>
    <meta property="dcterms:modified">${modifiedIso}</meta>
  </metadata>
  <manifest>
${manifestXml}
  </manifest>
  <spine>
${spineXml}
  </spine>
</package>`;

  const containerXml = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`;

  // EPUB 3 standard requires `mimetype` as the very first entry in the ZIP container
  const zipEntries: ZipEntryInput[] = [
    { path: 'mimetype', data: 'application/epub+zip' },
    { path: 'META-INF/container.xml', data: containerXml },
    { path: 'OEBPS/styles.css', data: stylesCss },
    { path: 'OEBPS/toc.xhtml', data: tocXhtml },
    ...xhtmlFiles,
    { path: 'OEBPS/content.opf', data: contentOpf },
  ];

  return buildZipArchive(zipEntries);
}

// ============================================================================
// 4. REAL BINARY MS WORD OPENXML (.docx) GENERATOR
// ============================================================================

function decodeBase64ToBytes(b64: string): Uint8Array | null {
  try {
    const clean = b64.replace(/\s+/g, '');
    if (typeof atob === 'function') {
      const bin = atob(clean);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    const g = globalThis as unknown as {
      Buffer?: { from(s: string, enc: string): Uint8Array };
    };
    if (g.Buffer) {
      return new Uint8Array(g.Buffer.from(clean, 'base64'));
    }
    return null;
  } catch {
    return null;
  }
}

function parseSafeRasterDataUrlForDocx(dataUrl: string): {
  ext: 'png' | 'jpg' | 'webp';
  contentType: string;
  bytes: Uint8Array;
} | null {
  const m = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\s]+)$/i.exec(
    (dataUrl || '').trim()
  );
  if (!m) return null;
  const rawFmt = m[1].toLowerCase();
  const ext: 'png' | 'jpg' | 'webp' =
    rawFmt === 'jpeg' || rawFmt === 'jpg'
      ? 'jpg'
      : rawFmt === 'webp'
      ? 'webp'
      : 'png';
  const contentType =
    ext === 'jpg'
      ? 'image/jpeg'
      : ext === 'webp'
      ? 'image/webp'
      : 'image/png';
  const bytes = decodeBase64ToBytes(m[2]);
  if (!bytes || bytes.byteLength === 0) return null;
  return { ext, contentType, bytes };
}

export function generateDocxBytes(
  project: NovelProject,
  options: ExportBookOptions
): Uint8Array {
  const fm = options.frontMatter;
  const includeImages = options.includeImages !== false;
  const preserveEditorFormatting = options.preserveEditorFormatting !== false;

  const fontNameByFamily: Record<string, string> = {
    serif: 'Georgia',
    garamond: 'EB Garamond',
    crimson: 'Crimson Pro',
    merriweather: 'Merriweather',
    sans: 'Inter',
    mono: 'Courier New',
  };
  const activeFontName = preserveEditorFormatting
    ? fontNameByFamily[project.pageConfig?.fontFamily || 'serif'] || 'Georgia'
    : 'Courier New';
  const fontSizeHalfPt = preserveEditorFormatting
    ? Math.max(
        18,
        Math.min(40, Math.round((project.pageConfig?.fontSizePx || 16) * 0.75 * 2))
      )
    : 24; // 12pt
  const lineSpacing240 = preserveEditorFormatting
    ? Math.max(
        240,
        Math.min(600, Math.round((project.pageConfig?.lineHeight || 1.68) * 240))
      )
    : 480; // Double-spaced
  const paraAfterTwips = preserveEditorFormatting
    ? project.pageConfig?.firstLineIndent
      ? 80
      : 180
    : 0;

  const trimTwipsBySize: Record<
    string,
    { w: number; h: number; maxImgWidthPx: number }
  > = {
    '6x9': { w: 8640, h: 12960, maxImgWidthPx: 410 },
    '5.5x8.5': { w: 7920, h: 12240, maxImgWidthPx: 375 },
    a5: { w: 8391, h: 11906, maxImgWidthPx: 390 },
    '8.5x11': { w: 12240, h: 15840, maxImgWidthPx: 540 },
  };
  const pageDims = preserveEditorFormatting
    ? trimTwipsBySize[project.pageConfig?.trimSize || '6x9'] ||
      trimTwipsBySize['6x9']
    : trimTwipsBySize['8.5x11'];

  const mediaEntries: {
    rId: string;
    fileName: string;
    ext: 'png' | 'jpg' | 'webp';
    contentType: string;
    bytes: Uint8Array;
  }[] = [];
  const usedImageExts = new Map<string, string>();
  let nextRelId = 2; // rId1 is styles.xml
  let nextDocPrId = 1;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="${escapeXml(activeFontName)}" w:hAnsi="${escapeXml(activeFontName)}" w:cs="${escapeXml(activeFontName)}"/>
        <w:sz w:val="${fontSizeHalfPt}"/>
        <w:szCs w:val="${fontSizeHalfPt}"/>
      </w:rPr>
    </w:rPrDefault>
    <w:pPrDefault>
      <w:pPr>
        <w:spacing w:after="${paraAfterTwips}" w:line="${lineSpacing240}" w:lineRule="auto"/>
      </w:pPr>
    </w:pPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:qFormat/>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Title">
    <w:name w:val="Title"/>
    <w:basedOn w:val="Normal"/>
    <w:qFormat/>
    <w:pPr>
      <w:spacing w:before="2400" w:after="240"/>
      <w:jc w:val="center"/>
    </w:pPr>
    <w:rPr>
      <w:b/>
      <w:sz w:val="52"/>
    </w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Subtitle">
    <w:name w:val="Subtitle"/>
    <w:basedOn w:val="Normal"/>
    <w:qFormat/>
    <w:pPr>
      <w:spacing w:after="480"/>
      <w:jc w:val="center"/>
    </w:pPr>
    <w:rPr>
      <w:color w:val="52525B"/>
      <w:sz w:val="28"/>
    </w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/>
    <w:basedOn w:val="Normal"/>
    <w:qFormat/>
    <w:pPr>
      <w:pageBreakBefore/>
      <w:spacing w:before="720" w:after="360"/>
      <w:jc w:val="center"/>
    </w:pPr>
    <w:rPr>
      <w:b/>
      <w:sz w:val="36"/>
    </w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/>
    <w:basedOn w:val="Normal"/>
    <w:qFormat/>
    <w:pPr>
      <w:spacing w:before="360" w:after="200"/>
      <w:jc w:val="center"/>
    </w:pPr>
    <w:rPr>
      <w:i/>
      <w:color w:val="52525B"/>
      <w:sz w:val="26"/>
    </w:rPr>
  </w:style>
</w:styles>`;

  const pXml = (
    text: string,
    opts?: {
      style?: string;
      align?: 'left' | 'center' | 'both';
      firstLineIndentTwips?: number;
      italic?: boolean;
      pageBreakBefore?: boolean;
    }
  ) => {
    const pPr: string[] = [];
    if (opts?.style) pPr.push(`<w:pStyle w:val="${opts.style}"/>`);
    if (opts?.pageBreakBefore) pPr.push(`<w:pageBreakBefore/>`);
    if (opts?.align) pPr.push(`<w:jc w:val="${opts.align}"/>`);
    if (opts?.firstLineIndentTwips && opts.firstLineIndentTwips > 0) {
      pPr.push(`<w:ind w:firstLine="${opts.firstLineIndentTwips}"/>`);
    }
    const pPrBlock = pPr.length > 0 ? `<w:pPr>${pPr.join('')}</w:pPr>` : '';
    const runs = parseDocxRuns(text);
    return `<w:p>${pPrBlock}${runsToWordXml(runs, opts?.italic)}</w:p>`;
  };

  const bodyNodes: string[] = [];

  // Title Page
  bodyNodes.push(pXml(project.title, { style: 'Title', align: 'center' }));
  bodyNodes.push(
    pXml(`by ${project.author}`, { style: 'Subtitle', align: 'center' })
  );
  bodyNodes.push(pXml(project.genre, { align: 'center', italic: true }));

  // Copyright Page
  if (fm.includeCopyright) {
    bodyNodes.push(
      pXml(
        `Copyright © ${fm.copyrightYear || new Date().getFullYear()} ${fm.copyrightHolder || project.author
        }. All rights reserved.`,
        { align: 'center', pageBreakBefore: true }
      )
    );
    if (fm.publisherName) {
      bodyNodes.push(
        pXml(`Published by ${fm.publisherName}`, { align: 'center' })
      );
    }
    if (fm.isbn) {
      bodyNodes.push(pXml(`ISBN: ${fm.isbn}`, { align: 'center' }));
    }
  }

  // Dedication
  if (fm.includeDedication && fm.dedicationText.trim()) {
    bodyNodes.push(
      pXml(fm.dedicationText.trim(), {
        align: 'center',
        italic: true,
        pageBreakBefore: true,
      })
    );
  }

  // Opening Epigraph
  if (fm.includeEpigraphPage && fm.epigraphText.trim()) {
    bodyNodes.push(
      pXml(`“${fm.epigraphText.trim()}”`, {
        align: 'center',
        italic: true,
        pageBreakBefore: true,
      })
    );
    if (fm.epigraphAttribution) {
      bodyNodes.push(
        pXml(`— ${fm.epigraphAttribution}`, { align: 'center' })
      );
    }
  }

  // Chapters & Scenes
  const defaultIndent = preserveEditorFormatting
    ? project.pageConfig.firstLineIndent
      ? 540
      : 0
    : 720; // 0.5in standard manuscript indent

  const buildImageParagraphXml = (att: {
    name: string;
    dataUrl: string;
    width: number;
    height: number;
  }): string | null => {
    const parsed = parseSafeRasterDataUrlForDocx(att.dataUrl);
    if (!parsed) return null;
    const rId = `rId${nextRelId++}`;
    const docPrId = nextDocPrId++;
    const fileName = `image${docPrId}.${parsed.ext}`;
    mediaEntries.push({
      rId,
      fileName,
      ext: parsed.ext,
      contentType: parsed.contentType,
      bytes: parsed.bytes,
    });
    usedImageExts.set(parsed.ext, parsed.contentType);

    const rawW = Math.max(32, Number.isFinite(att.width) ? att.width : 220);
    const rawH = Math.max(32, Number.isFinite(att.height) ? att.height : 160);
    const scale = rawW > pageDims.maxImgWidthPx ? pageDims.maxImgWidthPx / rawW : 1;
    const cx = Math.round(rawW * scale * 9525);
    const cy = Math.round(rawH * scale * 9525);
    const safeName = escapeXml(att.name || `Image ${docPrId}`);

    return `<w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="120" w:after="120"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${docPrId}" name="${safeName}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${docPrId}" name="${safeName}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
  };

  // Determine user-configured scene break ornament glyph
  const ornamentId = project.pageConfig?.sceneBreakOrnament;
  const breakGlyph = resolveSceneBreakGlyph('', ornamentId);

  project.chapters.forEach((chapter) => {
    bodyNodes.push(pXml(chapter.title, { style: 'Heading1', align: 'center' }));

    chapter.scenes.forEach((scene, sIdx) => {
      if (options.includeSceneHeadings && chapter.scenes.length > 1) {
        bodyNodes.push(
          pXml(scene.title, { style: 'Heading2', align: 'center' })
        );
      } else if (sIdx > 0) {
        bodyNodes.push(pXml(breakGlyph, { align: 'center' }));
      }

      if (includeImages && scene.attachments && scene.attachments.length > 0) {
        const sortedAtts = [...scene.attachments].sort(
          (a, b) => (a.pageNumber || 1) - (b.pageNumber || 1) || (a.y || 0) - (b.y || 0)
        );
        sortedAtts.forEach((att) => {
          const imgXml = buildImageParagraphXml(att);
          if (imgXml) bodyNodes.push(imgXml);
        });
      }

      scene.blocks.forEach((block, bIdx) => {
        const detectedBreak = detectSceneBreakGlyph(block, ornamentId);
        if (detectedBreak !== null) {
          bodyNodes.push(pXml(detectedBreak, { align: 'center' }));
          return;
        }
        const isFirst = bIdx === 0;
        const isEpigraph = block.type === 'epigraph';
        const isMonologue = block.type === 'monologue';
        bodyNodes.push(
          pXml(block.text, {
            align: isEpigraph ? 'center' : 'both',
            firstLineIndentTwips: isFirst || isEpigraph ? 0 : defaultIndent,
            italic: isEpigraph || isMonologue,
          })
        );
      });
    });
  });

  // Back Matter: Acknowledgments
  if (fm.includeAcknowledgments && fm.acknowledgmentsText.trim()) {
    bodyNodes.push(
      pXml('Acknowledgments', { style: 'Heading1', align: 'center' })
    );
    fm.acknowledgmentsText
      .split(/\r?\n\s*\r?\n/)
      .map((p) => p.trim())
      .filter(Boolean)
      .forEach((p, idx) => {
        bodyNodes.push(
          pXml(p, {
            align: 'both',
            firstLineIndentTwips: idx === 0 ? 0 : defaultIndent,
          })
        );
      });
  }

  // Back Matter: About the Author
  if (fm.includeAboutAuthor && fm.aboutAuthorText.trim()) {
    bodyNodes.push(
      pXml('About the Author', { style: 'Heading1', align: 'center' })
    );
    fm.aboutAuthorText
      .split(/\r?\n\s*\r?\n/)
      .map((p) => p.trim())
      .filter(Boolean)
      .forEach((p, idx) => {
        bodyNodes.push(
          pXml(p, {
            align: 'both',
            firstLineIndentTwips: idx === 0 ? 0 : defaultIndent,
          })
        );
      });
  }

  // Optional Story Bible Appendix
  if (options.includeStoryBibleAppendix && project.bible.length > 0) {
    bodyNodes.push(
      pXml('Appendix: Story Bible', { style: 'Heading1', align: 'center' })
    );
    project.bible.forEach((entry) => {
      bodyNodes.push(
        pXml(
          `**${entry.name}** (*${entry.category} — ${entry.roleOrTag}*): ${entry.description}`,
          { align: 'both' }
        )
      );
    });
  }

  const imageContentTypeDefaults = Array.from(usedImageExts.entries())
    .map(
      ([ext, ct]) =>
        `  <Default Extension="${ext}" ContentType="${ct}"/>`
    )
    .join('\n');

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
${imageContentTypeDefaults}
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const imageRels = mediaEntries
    .map(
      (m) =>
        `  <Relationship Id="${m.rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${m.fileName}"/>`
    )
    .join('\n');

  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
${imageRels}
</Relationships>`;

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
  <w:body>
    ${bodyNodes.join('\n    ')}
    <w:sectPr>
      <w:pgSz w:w="${pageDims.w}" w:h="${pageDims.h}"/>
      <w:pgMar w:top="1152" w:right="1152" w:bottom="1152" w:left="1296" w:header="720" w:footer="720" w:gutter="144"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  const zipEntries: ZipEntryInput[] = [
    { path: '[Content_Types].xml', data: contentTypesXml },
    { path: '_rels/.rels', data: rootRelsXml },
    { path: 'word/_rels/document.xml.rels', data: docRelsXml },
    { path: 'word/styles.xml', data: stylesXml },
    { path: 'word/document.xml', data: documentXml },
    ...mediaEntries.map((m) => ({
      path: `word/media/${m.fileName}`,
      data: m.bytes,
    })),
  ];

  return buildZipArchive(zipEntries);
}

// ============================================================================
// 5. RAW .DOC / .DOCX / .TXT / .MD / .RTF MANUSCRIPT IMPORTER
// ============================================================================

/**
 * Extracts `word/document.xml` from a `.docx` ZIP buffer using either `STORE` (0)
 * or `DEFLATE` (8) via `DecompressionStream('deflate-raw')`.
 */
async function extractDocumentXmlFromDocxZip(
  zipBytes: Uint8Array
): Promise<string | null> {
  const view = new DataView(
    zipBytes.buffer,
    zipBytes.byteOffset,
    zipBytes.byteLength
  );
  const decoder = new TextDecoder('utf-8');

  let pos = 0;
  while (pos + 30 <= zipBytes.length) {
    const sig = view.getUint32(pos, true);
    if (sig !== 0x04034b50) {
      break;
    }
    const flags = view.getUint16(pos + 6, true);
    const method = view.getUint16(pos + 8, true);
    let compSize = view.getUint32(pos + 18, true);
    const nameLen = view.getUint16(pos + 26, true);
    const extraLen = view.getUint16(pos + 28, true);

    const nameStart = pos + 30;
    const nameBytes = zipBytes.subarray(nameStart, nameStart + nameLen);
    const entryName = decoder.decode(nameBytes);
    const dataStart = nameStart + nameLen + extraLen;

    // If bit 3 of general purpose flags is set, compressed size might be 0 in local header;
    // look up in Central Directory if needed.
    if (compSize === 0 && (flags & 0x08) !== 0) {
      compSize = findCompressedSizeInCentralDir(zipBytes, entryName) || 0;
    }

    if (entryName === 'word/document.xml') {
      if (compSize === 0 || dataStart + compSize > zipBytes.length) {
        break;
      }
      const slice = zipBytes.subarray(dataStart, dataStart + compSize);
      if (method === 0) {
        if (slice.byteLength > MAX_DOCX_XML_BYTES) break;
        return decoder.decode(slice);
      }
      if (method === 8 && typeof DecompressionStream !== 'undefined') {
        try {
          const ds = new DecompressionStream('deflate-raw');
          const writer = ds.writable.getWriter();
          await writer.write(slice as unknown as BufferSource);
          await writer.close();
          const inflated = await readStreamWithByteLimit(
            ds.readable,
            MAX_DOCX_XML_BYTES
          );
          return decoder.decode(inflated);
        } catch (err) {
          console.warn('DecompressionStream failed on docx:', err);
        }
      }
      break;
    }

    if (compSize === 0) break;
    pos = dataStart + compSize;
  }

  // Fallback: Search Central Directory directly for `word/document.xml`
  const cdEntry = findEntryViaCentralDirectory(zipBytes, 'word/document.xml');
  if (cdEntry) {
    if (cdEntry.method === 0) {
      if (cdEntry.data.byteLength <= MAX_DOCX_XML_BYTES) {
        return decoder.decode(cdEntry.data);
      }
      return null;
    }
    if (cdEntry.method === 8 && typeof DecompressionStream !== 'undefined') {
      try {
        const ds = new DecompressionStream('deflate-raw');
        const writer = ds.writable.getWriter();
        await writer.write(cdEntry.data as unknown as BufferSource);
        await writer.close();
        const inflated = await readStreamWithByteLimit(
          ds.readable,
          MAX_DOCX_XML_BYTES
        );
        return decoder.decode(inflated);
      } catch {
        // ignore
      }
    }
  }

  return null;
}

const MAX_DOCX_XML_BYTES = 25 * 1024 * 1024; // 25 MB cap to neutralize ZIP bomb decompression DoS

async function readStreamWithByteLimit(
  readable: ReadableStream<Uint8Array>,
  maxBytes: number
): Promise<Uint8Array> {
  const reader = readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw new Error('Decompressed document exceeds safety size limit (25 MB)');
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

function findCompressedSizeInCentralDir(
  zipBytes: Uint8Array,
  targetName: string
): number | null {
  const entry = findEntryViaCentralDirectory(zipBytes, targetName);
  return entry ? entry.data.length : null;
}

function findEntryViaCentralDirectory(
  zipBytes: Uint8Array,
  targetName: string
): { method: number; data: Uint8Array } | null {
  const view = new DataView(
    zipBytes.buffer,
    zipBytes.byteOffset,
    zipBytes.byteLength
  );
  const decoder = new TextDecoder('utf-8');

  // Scan backwards for End of Central Directory (0x06054b50)
  let eocdPos = -1;
  const minPos = Math.max(0, zipBytes.length - 65557);
  for (let i = zipBytes.length - 22; i >= minPos; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdPos = i;
      break;
    }
  }
  if (eocdPos < 0) return null;

  const totalEntries = view.getUint16(eocdPos + 10, true);
  let cdPos = view.getUint32(eocdPos + 16, true);

  for (let e = 0; e < totalEntries && cdPos + 46 <= zipBytes.length; e++) {
    if (view.getUint32(cdPos, true) !== 0x02014b50) break;
    const method = view.getUint16(cdPos + 10, true);
    const compSize = view.getUint32(cdPos + 20, true);
    const nameLen = view.getUint16(cdPos + 28, true);
    const extraLen = view.getUint16(cdPos + 30, true);
    const commentLen = view.getUint16(cdPos + 32, true);
    const localHeaderOffset = view.getUint32(cdPos + 42, true);

    const name = decoder.decode(
      zipBytes.subarray(cdPos + 46, cdPos + 46 + nameLen)
    );
    if (name === targetName && localHeaderOffset + 30 <= zipBytes.length) {
      const localNameLen = view.getUint16(localHeaderOffset + 26, true);
      const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      return {
        method,
        data: zipBytes.subarray(dataStart, dataStart + compSize),
      };
    }

    cdPos += 46 + nameLen + extraLen + commentLen;
  }

  return null;
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) =>
      String.fromCharCode(parseInt(hex, 16))
    )
    .replace(/&amp;/g, '&');
}

interface ExtractedDocParagraph {
  text: string;
  isHeading?: boolean;
}

function extractParagraphsFromWordXml(xml: string): ExtractedDocParagraph[] {
  const results: ExtractedDocParagraph[] = [];
  const pRegex = /<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g;
  let pMatch: RegExpExecArray | null;

  while ((pMatch = pRegex.exec(xml)) !== null) {
    const inner = pMatch[1];
    const isHeading =
      /<w:pStyle\s+w:val="(?:Heading1|Heading2|Title|chapter|Chapter)"/i.test(
        inner
      );

    // Replace <w:tab/> and <w:br/> with spaces/newlines
    const normalizedInner = inner
      .replace(/<w:tab\s*\/>/g, ' ')
      .replace(/<w:br(?:\s[^>]*)?\/>/g, '\n');

    const tRegex = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g;
    let tMatch: RegExpExecArray | null;
    const chunks: string[] = [];
    while ((tMatch = tRegex.exec(normalizedInner)) !== null) {
      chunks.push(decodeXmlEntities(tMatch[1]));
    }

    const joined = chunks.join('').replace(/\s+/g, ' ').trim();
    if (joined) {
      results.push({ text: joined, isHeading });
    }
  }

  return results;
}

function extractParagraphsFromHtmlDoc(html: string): ExtractedDocParagraph[] {
  const results: ExtractedDocParagraph[] = [];
  // Remove <style>, <script>, <head>, <xml> blocks that Word HTML exports embed
  const cleaned = html
    .replace(/<head[\s\S]*?<\/head>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<xml[\s\S]*?<\/xml>/gi, '');

  const blockRegex = /<(h1|h2|h3|p|div)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi;
  let match: RegExpExecArray | null;

  while ((match = blockRegex.exec(cleaned)) !== null) {
    const tag = match[1].toLowerCase();
    const rawContent = match[2]
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<[^>]+>/g, '');
    const text = decodeXmlEntities(rawContent).replace(/\s+/g, ' ').trim();
    if (text) {
      results.push({
        text,
        isHeading: tag === 'h1' || tag === 'h2',
      });
    }
  }

  return results;
}

function extractParagraphsFromRtf(rtf: string): ExtractedDocParagraph[] {
  // Convert \par and \line into paragraph breaks, strip RTF groups and control words
  const text = rtf
    .replace(/\\par\b/g, '\n\n')
    .replace(/\\line\b/g, '\n')
    .replace(/\\'([0-9a-fA-F]{2})/g, (_, hex) =>
      String.fromCharCode(parseInt(hex, 16))
    )
    .replace(/\\u(-?\d+)\??/g, (_, code) => {
      const n = Number(code);
      return String.fromCharCode(n < 0 ? n + 65536 : n);
    })
    .replace(/\{\\(?:fonttbl|colortbl|stylesheet|info|pict)[\s\S]*?\}/g, '')
    .replace(/\\[a-zA-Z]+-?\d*\s?/g, '')
    .replace(/[{}]/g, '');

  return extractParagraphsFromPlainText(text);
}

function extractParagraphsFromBinaryOleDoc(
  bytes: Uint8Array
): ExtractedDocParagraph[] {
  // Legacy MS Word 97-2003 (.doc) stores body text either as 8-bit Windows-1252/ASCII runs
  // or 16-bit UTF-16LE runs separated by \r (0x0D).
  const candidateParagraphs: string[] = [];

  // 1. Scan for UTF-16LE readable prose runs (>= 24 characters)
  let currentUtf16 = '';
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const code = bytes[i] | (bytes[i + 1] << 8);
    if (
      code === 0x000d ||
      code === 0x000a ||
      (code >= 0x0020 && code <= 0x007e) ||
      (code >= 0x2010 && code <= 0x2026)
    ) {
      currentUtf16 += String.fromCharCode(code);
    } else {
      if (currentUtf16.trim().length >= 30) {
        candidateParagraphs.push(currentUtf16);
      }
      currentUtf16 = '';
    }
  }
  if (currentUtf16.trim().length >= 30) {
    candidateParagraphs.push(currentUtf16);
  }

  // 2. Scan for 8-bit ASCII/Latin-1 prose runs
  let currentAscii = '';
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b === 0x0d || b === 0x0a || (b >= 0x20 && b <= 0x7e)) {
      currentAscii += String.fromCharCode(b);
    } else {
      if (currentAscii.trim().length >= 40) {
        candidateParagraphs.push(currentAscii);
      }
      currentAscii = '';
    }
  }
  if (currentAscii.trim().length >= 40) {
    candidateParagraphs.push(currentAscii);
  }

  const allLines = candidateParagraphs
    .join('\n')
    .split(/[\r\n]+/)
    .map((l) => l.trim())
    .filter((l) => {
      if (l.length < 3) return false;
      // Filter out OLE stream metadata strings
      if (
        /^(?:Root Entry|WordDocument|CompObj|SummaryInformation|DocumentSummaryInformation|Normal\.dot|Microsoft Word|MSWordDoc)/i.test(
          l
        )
      ) {
        return false;
      }
      // Require mostly letters/spaces
      const alphaCount = (l.match(/[a-zA-Z\s]/g) || []).length;
      return alphaCount / l.length >= 0.7;
    });

  return allLines.map((text) => ({
    text,
    isHeading: /^(?:chapter|part|prologue|epilogue)\b/i.test(text) && text.length < 80,
  }));
}

function extractParagraphsFromPlainText(text: string): ExtractedDocParagraph[] {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) return [];

  // Split by blank lines first; if the file uses single newlines between paragraphs, split by single newline
  let rawChunks = normalized.split(/\n\s*\n+/);
  if (rawChunks.length <= 2 && normalized.split('\n').length > 4) {
    rawChunks = normalized.split(/\n+/);
  }

  return rawChunks
    .map((chunk) => chunk.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .map((line) => {
      const isMarkdownH = /^#{1,2}\s+/.test(line);
      const cleanLine = line.replace(/^#{1,3}\s+/, '').trim();
      const isChapterHeading =
        isMarkdownH ||
        (/^(?:chapter|part|prologue|epilogue)\b/i.test(cleanLine) &&
          cleanLine.length < 80);
      return {
        text: cleanLine,
        isHeading: isChapterHeading,
      };
    });
}

/**
 * Parses an imported `.doc`, `.docx`, `.txt`, `.md`, or `.rtf` file into a raw `NovelProject`.
 *
 * Per user specification:
 * - Recognizes paragraphs and splits them into plain `'narration'` ("Paragraph") blocks.
 * - Does NOT auto-segregate paragraphs into micro-level tags (`dialogue`, `monologue`, `action`, `description`, `epigraph`).
 * - Does NOT populate a Story Bible (`bible: []`), does NOT assign POVs (`povCharacterId: undefined`),
 *   and starts with an empty Macro Canvas (`canvasNodes: []`, `canvasEdges: []`).
 */
export async function parseImportedDocumentToProject(
  filename: string,
  rawBytes: Uint8Array,
  sourcePath?: string,
  extractedParagraphsFromBackend?: string[]
): Promise<NovelProject> {
  const baseTitle =
    filename
      .replace(/\.(docx|doc|txt|md|rtf)$/i, '')
      .replace(/[-_]+/g, ' ')
      .trim() || 'Imported Manuscript';

  let extracted: ExtractedDocParagraph[] = [];

  if (
    extractedParagraphsFromBackend &&
    extractedParagraphsFromBackend.length > 0
  ) {
    extracted = extractedParagraphsFromBackend
      .map((p) => p.trim())
      .filter(Boolean)
      .map((text) => ({
        text,
        isHeading:
          /^(?:chapter|part|prologue|epilogue)\b/i.test(text) &&
          text.length < 80,
      }));
  } else {
    const isZipHeader =
      rawBytes.length >= 4 &&
      rawBytes[0] === 0x50 &&
      rawBytes[1] === 0x4b &&
      rawBytes[2] === 0x03 &&
      rawBytes[3] === 0x04;

    const isOleHeader =
      rawBytes.length >= 4 &&
      rawBytes[0] === 0xd0 &&
      rawBytes[1] === 0xcf &&
      rawBytes[2] === 0x11 &&
      rawBytes[3] === 0xe0;

    if (isZipHeader || filename.toLowerCase().endsWith('.docx')) {
      const docXml = await extractDocumentXmlFromDocxZip(rawBytes);
      if (docXml) {
        extracted = extractParagraphsFromWordXml(docXml);
      }
    }

    if (extracted.length === 0) {
      const decodedText = new TextDecoder('utf-8', { fatal: false }).decode(
        rawBytes
      );

      if (/<w:document|<w:p\b/i.test(decodedText)) {
        extracted = extractParagraphsFromWordXml(decodedText);
      } else if (/<html|<body|<p[\s>]/i.test(decodedText)) {
        extracted = extractParagraphsFromHtmlDoc(decodedText);
      } else if (decodedText.trimStart().startsWith('{\\rtf')) {
        extracted = extractParagraphsFromRtf(decodedText);
      } else if (isOleHeader) {
        extracted = extractParagraphsFromBinaryOleDoc(rawBytes);
      } else {
        extracted = extractParagraphsFromPlainText(decodedText);
      }
    }
  }

  if (extracted.length === 0) {
    extracted = [
      {
        text: 'Imported document contained no readable paragraphs. Begin drafting here...',
        isHeading: false,
      },
    ];
  }

  // Group paragraphs into Chapters & Scenes:
  // - Only explicit headings (`Chapter ...`, `<h1>`/`<h2>`) start a new Chapter.
  // - Explicit scene dividers (`***`, `* * *`, `---`) insert a `scene-break` block.
  // - Every prose paragraph is strictly assigned `type: 'narration'`, `tension: 2`, and NO `povCharacterId`.
  const chapters: ChapterNode[] = [];
  let currentChapterTitle = 'Chapter 1: Imported Manuscript';
  let currentBlocks: ParagraphBlock[] = [];
  let blockCounter = 1;

  const flushChapter = () => {
    if (currentBlocks.length === 0) return;
    const chIndex = chapters.length + 1;
    const wordCount = currentBlocks.reduce(
      (acc, b) => acc + (b.text.trim() ? b.text.trim().split(/\s+/).length : 0),
      0
    );
    const scene: SceneNode = {
      id: `sc-imp-${chIndex}-1`,
      title: `Scene 1 (${currentChapterTitle})`,
      synopsis: 'Raw imported manuscript draft (no micro-segregation or POV metadata assigned).',
      status: 'Drafted',
      povCharacterId: undefined,
      wordCountGoal: Math.max(500, Math.ceil(wordCount / 100) * 100),
      blocks: currentBlocks,
      snapshots: [],
    };
    chapters.push({
      id: `ch-imp-${chIndex}`,
      title: currentChapterTitle,
      act: 1,
      scenes: [scene],
    });
    currentBlocks = [];
  };

  for (const item of extracted) {
    const line = item.text.trim();
    if (!line) continue;

    const isSceneDivider = /^(?:\*\s*\*\s*\*+|---+|___+|#\s*)$/.test(line);
    if (isSceneDivider) {
      currentBlocks.push({
        id: `blk-imp-${blockCounter++}`,
        type: 'scene-break',
        text: '* * *',
        tension: 2,
      });
      continue;
    }

    const looksLikeChapterHeading =
      item.isHeading ||
      (/^(?:chapter|part|prologue|epilogue)\s+[0-9ivxlcdm]+/i.test(line) &&
        line.length < 90);

    if (looksLikeChapterHeading) {
      if (currentBlocks.length > 0) {
        flushChapter();
      }
      currentChapterTitle = line;
      continue;
    }

    // Plain Paragraph ('narration') — no micro-segregation, no POV, no Bible links
    currentBlocks.push({
      id: `blk-imp-${blockCounter++}`,
      type: 'narration',
      text: line,
      paragraphGroupId: `grp-imp-${blockCounter}`,
      povCharacterId: undefined,
      tension: 2,
    });
  }

  flushChapter();

  if (chapters.length === 0) {
    chapters.push({
      id: 'ch-imp-1',
      title: 'Chapter 1: Imported Manuscript',
      act: 1,
      scenes: [
        {
          id: 'sc-imp-1-1',
          title: 'Scene 1: Imported Draft',
          synopsis: 'Raw imported manuscript draft.',
          status: 'Drafted',
          povCharacterId: undefined,
          wordCountGoal: 1000,
          blocks: [
            {
              id: 'blk-imp-1',
              type: 'narration',
              text: extracted[0]?.text || 'Begin drafting here...',
              tension: 2,
            },
          ],
          snapshots: [],
        },
      ],
    });
  }

  const totalWords = chapters.reduce(
    (sum, ch) =>
      sum +
      ch.scenes.reduce(
        (sSum, sc) =>
          sSum +
          sc.blocks.reduce(
            (bSum, b) =>
              bSum + (b.text.trim() ? b.text.trim().split(/\s+/).length : 0),
            0
          ),
        0
      ),
    0
  );

  const nowIso = new Date().toISOString();
  const slug =
    baseTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'imported-doc';

  return {
    schemaVersion: CURRENT_INK_SCHEMA_VERSION,
    id: `proj-import-${Date.now()}`,
    title: baseTitle,
    author: 'Imported Author',
    genre: 'Imported Manuscript (.doc)',
    filePath: sourcePath
      ? sourcePath.replace(/\.(docx|doc|txt|md|rtf)$/i, '.ink')
      : `F:\\novels\\${slug}.ink`,
    targetWordCount: Math.max(50000, Math.ceil(totalWords / 10000) * 10000),
    lastSavedAt: nowIso,
    chapters,
    // Strictly empty Story Bible, POVs, and Macro Canvas as requested by user
    canvasNodes: [],
    canvasEdges: [],
    bible: [],
    importedFromRawDoc: true,
    pageConfig: {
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
      wordsPerPageTarget: 260,
    },
    frontMatter: createDefaultFrontMatter('Imported Author'),
    saveHistory: [
      {
        id: `bak-imp-${Date.now()}`,
        timestamp: nowIso,
        label: `Imported from ${filename}`,
        totalWords,
        chapterCount: chapters.length,
        sceneCount: chapters.reduce((acc, c) => acc + c.scenes.length, 0),
        chaptersSnapshot: JSON.parse(JSON.stringify(chapters)),
      },
    ],
  };
}
