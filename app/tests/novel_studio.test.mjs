import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Load TypeScript modules by stripping TS type annotations with a lightweight transform or testing the compiled bundle/functions
// Better yet: Node.js v22+ supports --experimental-strip-types or we can compile src/types/novel.ts & src/lib/docImporterAndZip.ts on the fly via TypeScript compiler API!
import ts from 'typescript';

function importTsModule(tsFilePath, stubImports = {}) {
  const code = fs.readFileSync(tsFilePath, 'utf8');
  const transpiled = ts.transpileModule(code, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;

  const exportsObj = {};
  const moduleObj = { exports: exportsObj };
  const customRequire = (id) => {
    if (stubImports[id]) return stubImports[id];
    throw new Error(`Unexpected import in test: ${id}`);
  };
  const fn = new Function('exports', 'module', 'require', transpiled);
  fn(exportsObj, moduleObj, customRequire);
  return moduleObj.exports;
}

const novelMod = importTsModule(path.resolve('src/types/novel.ts'));
const contourMod = importTsModule(
  path.resolve('src/lib/imageContourEngine.ts'),
  {
    '../types/novel': novelMod,
  }
);
const bookPaginatorMod = importTsModule(
  path.resolve('src/lib/bookPaginator.ts'),
  {
    '../types/novel': novelMod,
    './imageContourEngine': contourMod,
  }
);
const docZipMod = importTsModule(path.resolve('src/lib/docImporterAndZip.ts'), {
  '../types/novel': novelMod,
  './bookPaginator': bookPaginatorMod,
});

test('1. Smart Typography converts quotes, em-dashes, en-dashes, 2-em dashes, ellipses, and literary elisions accurately', () => {
  const { applySmartTypography, polishManuscriptTypography } = novelMod;
  const raw = `"Wait--" she whispered... 'Don't look back.'`;
  const formatted = applySmartTypography(raw, true);
  assert.equal(formatted, `“Wait—” she whispered… ‘Don’t look back.’`);
  assert.equal(applySmartTypography(raw, false), raw);

  // Dialogue opening AFTER an em-dash or ellipsis vs closing after an em-dash or ellipsis
  assert.equal(
    applySmartTypography(`He froze--"Run!" she cried... "Now!"`, true),
    `He froze—“Run!” she cried… “Now!”`
  );
  assert.equal(
    applySmartTypography(`"I don't know..."--he turned--"Maybe tomorrow."`, true),
    `“I don’t know…”—he turned—“Maybe tomorrow.”`
  );

  // Leading literary elisions ('Tis, 'twas, 'em, 'til, '90s) and live-typed ‘Tis -> right-curled apostrophe ’
  assert.equal(
    applySmartTypography(`'Tis the '90s, tell 'em to wait 'til dawn, rock 'n' roll.`, true),
    `’Tis the ’90s, tell ’em to wait ’til dawn, rock ’n’ roll.`
  );
  assert.equal(
    applySmartTypography(`‘Tis ‘90s`, true),
    `’Tis ’90s`
  );

  // En-dash for numeric ranges (1914--1918), 2-Em omission dash (---- -> ⸺), live 3rd hyphen (—- -> —), Guillemets (<< >>)
  assert.equal(
    applySmartTypography(`Years 1914--1918 in Lady ----'s diary: <<Wait—->>`, true),
    `Years 1914–1918 in Lady ⸺’s diary: «Wait—»`
  );

  // Retroactive polishManuscriptTypography on raw imported prose
  assert.equal(
    polishManuscriptTypography(`"Stop" - he said in 1920 - 1925 . . .  'Tis true.`),
    `“Stop”—he said in 1920–1925… ’Tis true.`
  );
});

test('2. Inline Span Formatting wraps, expands words, unwraps inside spans, and renders WYSIWYG HTML + DOM tags', () => {
  const {
    toggleInlineFormattingWrapper,
    renderInlineFormattedHtml,
    renderSliceDomWithFormatTags,
  } = novelMod;
  const text = 'The glass lantern shattered.';
  const wrappedBold = toggleInlineFormattingWrapper(text, 4, 17, '**');
  assert.equal(wrappedBold.nextText, 'The **glass lantern** shattered.');

  const unwrappedBold = toggleInlineFormattingWrapper(
    wrappedBold.nextText,
    wrappedBold.nextSelStart,
    wrappedBold.nextSelEnd,
    '**'
  );
  assert.equal(unwrappedBold.nextText, text);

  // Word-level expansion when caret is collapsed inside a word (no text highlighted)
  const caretWordBold = toggleInlineFormattingWrapper(text, 6, 6, '**');
  assert.equal(caretWordBold.nextText, 'The **glass** lantern shattered.');
  assert.equal(caretWordBold.nextSelStart, 6);
  assert.equal(caretWordBold.nextSelEnd, 11);

  // Pressing toggle again with collapsed caret inside an existing formatted span unwraps it cleanly
  const unwrappedInside = toggleInlineFormattingWrapper(
    caretWordBold.nextText,
    8,
    8,
    '**'
  );
  assert.equal(unwrappedInside.nextText, text);
  assert.equal(unwrappedInside.nextSelStart, 6);

  // Overline marker wraps and unwraps cleanly
  const wrappedOverline = toggleInlineFormattingWrapper(text, 10, 17, '^^');
  assert.equal(wrappedOverline.nextText, 'The glass ^^lantern^^ shattered.');
  const unwrappedOverline = toggleInlineFormattingWrapper(
    wrappedOverline.nextText,
    wrappedOverline.nextSelStart,
    wrappedOverline.nextSelEnd,
    '^^'
  );
  assert.equal(unwrappedOverline.nextText, text);

  // Adding italic on already bold selection stacks safely into ***...*** and renders nested tags
  const boldAndItalic = toggleInlineFormattingWrapper(
    'The **glass** lantern shattered.',
    6,
    11,
    '*'
  );
  assert.equal(boldAndItalic.nextText, 'The ***glass*** lantern shattered.');

  const html = renderInlineFormattedHtml(
    'A **bold**, *italic*, __underlined__, ~~struck~~, ^^overlined^^, and ***both*** line'
  );
  assert.equal(
    html,
    'A <strong>bold</strong>, <em>italic</em>, <u>underlined</u>, <del>struck</del>, <span style="text-decoration: overline;">overlined</span>, and <strong><em>both</em></strong> line'
  );

  const domHtml = renderSliceDomWithFormatTags(
    'Hello **world** and ^^sky^^ ***star***'
  );
  assert.equal(
    domHtml,
    'Hello <span data-fmt-open="**" data-fmt-close="**"><strong>world</strong></span> and <span data-fmt-open="^^" data-fmt-close="^^"><span style="text-decoration: overline;">sky</span></span> <span data-fmt-open="**" data-fmt-close="**"><strong><span data-fmt-open="*" data-fmt-close="*"><em>star</em></span></strong></span>'
  );
});

test('3. Paragraph Block Coalescing merges carved-out segments back into parent paragraph', () => {
  const { normalizeAndCoalesceBlocks } = novelMod;
  const splitBlocks = [
    {
      id: 'b1',
      type: 'narration',
      text: 'The rain began at dusk.',
      paragraphGroupId: 'grp-1',
      tension: 2,
    },
    {
      id: 'b2',
      type: 'narration',
      text: 'No one opened the gate.',
      paragraphGroupId: 'grp-1',
      tension: 4,
    },
  ];
  const merged = normalizeAndCoalesceBlocks(splitBlocks);
  assert.equal(merged.length, 1);
  assert.equal(
    merged[0].text,
    'The rain began at dusk. No one opened the gate.'
  );
  assert.equal(merged[0].tension, 4);
});

test('4. Schema v2 Migration validates projects and populates Front Matter & Page Config defaults', () => {
  const { migrateAndValidateProject, CURRENT_INK_SCHEMA_VERSION } = novelMod;
  assert.equal(migrateAndValidateProject(null), null);
  assert.equal(migrateAndValidateProject({ title: 'Empty', chapters: [] }), null);

  const migrated = migrateAndValidateProject({
    title: 'Legacy Novel',
    author: 'E. Vance',
    chapters: [{ id: 'ch-1', title: 'Chapter 1', act: 1, scenes: [] }],
  });
  assert.ok(migrated);
  assert.equal(migrated.schemaVersion, CURRENT_INK_SCHEMA_VERSION);
  assert.equal(migrated.pageConfig.smartTypography, true);
  assert.equal(migrated.pageConfig.spellcheckEnabled, true);
  assert.equal(migrated.frontMatter.copyrightHolder, 'E. Vance');
});

test('5. Binary EPUB 3.0 & DOCX ZIP Generators produce standards-compliant PKZIP containers', () => {
  const { generateEpub3Bytes, generateDocxBytes } = docZipMod;
  const { migrateAndValidateProject, createDefaultFrontMatter } = novelMod;

  const sampleProject = migrateAndValidateProject({
    id: 'proj-test-1',
    title: 'The Clockwork Harbor',
    author: 'A. Writer',
    genre: 'Steampunk Mystery',
    chapters: [
      {
        id: 'ch-1',
        title: 'Chapter 1: Fog on the Pier',
        act: 1,
        scenes: [
          {
            id: 'sc-1',
            title: 'Scene 1',
            synopsis: 'Opening dockside scene.',
            status: 'Drafted',
            wordCountGoal: 500,
            blocks: [
              {
                id: 'b-1',
                type: 'narration',
                text: 'Steam hissed from the **iron** cranes along Pier Seven.',
                tension: 3,
              },
              {
                id: 'b-2',
                type: 'dialogue',
                text: '“Keep your lantern low,” whispered *Corin*.',
                tension: 4,
              },
            ],
            snapshots: [],
          },
        ],
      },
    ],
  });

  const fm = createDefaultFrontMatter('A. Writer', '2026');
  const epubBytes = generateEpub3Bytes(sampleProject, {
    includeSceneHeadings: true,
    includeStoryBibleAppendix: false,
    frontMatter: fm,
  });

  // Verify PKZIP header & uncompressed `mimetype` first entry at byte 30
  assert.equal(epubBytes[0], 0x50);
  assert.equal(epubBytes[1], 0x4b);
  const mimeCheck = new TextDecoder().decode(epubBytes.subarray(30, 58));
  assert.equal(mimeCheck, 'mimetypeapplication/epub+zip');

  const docxBytes = generateDocxBytes(sampleProject, {
    includeSceneHeadings: true,
    includeStoryBibleAppendix: false,
    frontMatter: fm,
  });
  assert.equal(docxBytes[0], 0x50);
  assert.equal(docxBytes[1], 0x4b);
  assert.ok(docxBytes.byteLength > 1000);

  // Write sample files into sample_imports/ so the user can test importing them directly
  const sampleDir = path.resolve('sample_imports');
  fs.mkdirSync(sampleDir, { recursive: true });
  fs.writeFileSync(
    path.join(sampleDir, 'sample_raw_manuscript.docx'),
    docxBytes
  );
  fs.writeFileSync(
    path.join(sampleDir, 'sample_exported_ebook.epub'),
    epubBytes
  );
  fs.writeFileSync(
    path.join(sampleDir, 'sample_raw_manuscript.doc'),
    `<html><body>
      <h1>Chapter 1: The Old Observatory</h1>
      <p>The brass telescope had not moved since the winter of eighty-four.</p>
      <p>"Who left the dome unlocked?" asked Clara, brushing frost from her coat.</p>
      <p>She stepped across the threshold and listened to the wind echo through the rafters.</p>
      <h1>Chapter 2: Beneath the Meridian</h1>
      <p>Down in the vault, three ledgers lay open beside a cold lantern.</p>
      <p>"We are not the first ones here," she murmured.</p>
    </body></html>`,
    'utf8'
  );
});

test('6. Raw .doc / .docx Importer recognizes paragraphs ONLY as narration without micro-segregation, Bible, or POVs', async () => {
  const { parseImportedDocumentToProject } = docZipMod;
  const sampleDir = path.resolve('sample_imports');

  // Test 6A: Import .docx binary file
  const docxBuf = new Uint8Array(
    fs.readFileSync(path.join(sampleDir, 'sample_raw_manuscript.docx'))
  );
  const importedDocx = await parseImportedDocumentToProject(
    'sample_raw_manuscript.docx',
    docxBuf
  );

  assert.equal(importedDocx.importedFromRawDoc, true);
  assert.equal(importedDocx.bible.length, 0, 'Must NOT create Story Bible entries');
  assert.equal(importedDocx.canvasNodes.length, 0, 'Must NOT populate Macro Canvas');

  const allDocxBlocks = importedDocx.chapters.flatMap((c) =>
    c.scenes.flatMap((s) => s.blocks)
  );
  assert.ok(allDocxBlocks.length >= 2);
  for (const blk of allDocxBlocks) {
    if (blk.type !== 'scene-break') {
      assert.equal(
        blk.type,
        'narration',
        'Every imported paragraph must be plain narration (no micro-level dialogue/monologue/action segregation)'
      );
      assert.equal(blk.povCharacterId, undefined, 'Must NOT assign POV character IDs');
    }
  }

  // Test 6B: Import .doc file containing dialogue quotes
  const docBuf = new Uint8Array(
    fs.readFileSync(path.join(sampleDir, 'sample_raw_manuscript.doc'))
  );
  const importedDoc = await parseImportedDocumentToProject(
    'sample_raw_manuscript.doc',
    docBuf
  );

  assert.equal(importedDoc.chapters.length, 2, 'Recognizes Chapter 1 and Chapter 2');
  assert.equal(importedDoc.bible.length, 0);
  const allDocBlocks = importedDoc.chapters.flatMap((c) =>
    c.scenes.flatMap((s) => s.blocks)
  );
  assert.equal(allDocBlocks.length, 5);
  // Even though paragraphs 2 and 5 contain quoted speech ("Who left the dome unlocked?"),
  // the raw .doc importer must keep them as 'narration' ("Paragraph") without micro-segregating into 'dialogue'
  assert.ok(allDocBlocks.every((b) => b.type === 'narration'));
  assert.ok(allDocBlocks.every((b) => b.povCharacterId === undefined));
});

test('7. Image Attachments & PNG Alpha-Contour Word-Warping Engine (wrap, top-bottom, behind-text, in-front)', () => {
  const {
    computeAlphaContourFromRgba,
    computeLineWrapGeometry,
    layoutSliceLinesWithContourWrap,
    DEFAULT_IMAGE_WRAP_PADDING_PX,
  } = contourMod;

  assert.equal(DEFAULT_IMAGE_WRAP_PADDING_PX, 14);

  // Create a synthetic 100x48 RGBA image representing a car silhouette:
  // Top third (car roof): opaque from x=35..65
  // Middle/Bottom (car body/fenders): opaque from x=10..90
  // Internal cutout (car window at y=16..24, x=42..58): transparent!
  const width = 100;
  const height = 48;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let opaque = false;
      if (y >= 4 && y < 24) {
        opaque = x >= 35 && x <= 65;
      } else if (y >= 24 && y < 44) {
        opaque = x >= 10 && x <= 90;
      }
      // Car window internal cutout (transparent inside the car roof/cabin)
      if (y >= 8 && y <= 15 && x >= 42 && x <= 58) {
        opaque = false;
      }
      if (opaque) {
        const idx = (y * width + x) * 4;
        rgba[idx] = 250;
        rgba[idx + 1] = 200;
        rgba[idx + 2] = 20;
        rgba[idx + 3] = 255;
      }
    }
  }

  const { hasTransparency, contourSlices } = computeAlphaContourFromRgba(
    rgba,
    width,
    height,
    48
  );
  assert.equal(hasTransparency, true, 'Detects transparent PNG pixels');
  assert.equal(contourSlices.length, 48);

  // Top roof slice (around band 10) should be narrower than lower fender slice (around band 30)
  const roofBand = contourSlices[10];
  const fenderBand = contourSlices[30];
  assert.ok(
    roofBand.leftRatio > fenderBand.leftRatio,
    'Car roof has more left room for text than wide lower fender'
  );
  assert.ok(
    roofBand.rightRatio < fenderBand.rightRatio,
    'Car roof has more right room for text than wide lower fender'
  );

  // Build a centered PNG attachment on Page 1
  const carAttachment = {
    id: 'att-car-1',
    name: 'yellow-car.png',
    dataUrl: 'data:image/png;base64,stub',
    mimeType: 'image/png',
    isTransparentPng: true,
    pageNumber: 1,
    x: 100,
    y: 100,
    width: 200,
    height: 120,
    aspectRatio: 200 / 120,
    wrapMode: 'wrap',
    contourMode: 'alpha-contour',
    paddingPx: 14,
    contourSlices,
  };

  // Line intersecting the narrower car roof (y = 115..135) vs wider lower fender (y = 175..195)
  const roofLineGeom = computeLineWrapGeometry(115, 135, 400, [carAttachment]);
  const fenderLineGeom = computeLineWrapGeometry(175, 195, 400, [carAttachment]);

  assert.ok(roofLineGeom.gapPx > 0, 'Roof line has a contour gap');
  assert.ok(fenderLineGeom.gapPx > roofLineGeom.gapPx, 'Fender line has a wider gap than roof line');
  assert.ok(roofLineGeom.leftWidthPx > fenderLineGeom.leftWidthPx, 'More words fit on the left of the roof than the fender');
  assert.ok(roofLineGeom.rightWidthPx > fenderLineGeom.rightWidthPx, 'More words fit on the right of the roof than the fender');

  // Test layoutSliceLinesWithContourWrap splits prose across BOTH left and right of the centered car PNG
  const sampleParagraph =
    'When you work on a novel page, click where you want to attach an illustration and watch the words flow smoothly around both sides of the curved yellow car silhouette without touching its paint.';
  const warpedLines = layoutSliceLinesWithContourWrap(
    sampleParagraph,
    110,
    24,
    400,
    60,
    [carAttachment],
    0
  );
  assert.ok(warpedLines.length >= 3);
  const dualSideLine = warpedLines.find(
    (l) => l.gapPx > 0 && l.leftText.trim().length > 0 && l.rightText.trim().length > 0
  );
  assert.ok(
    dualSideLine,
    'Splits a single horizontal line into leftText + contour gap + rightText around the car silhouette'
  );

  // Verify Top & Bottom mode blocks the full line width where the image sits
  const topBottomAtt = { ...carAttachment, wrapMode: 'top-bottom' };
  const tbGeom = computeLineWrapGeometry(130, 154, 400, [topBottomAtt]);
  assert.equal(tbGeom.kind, 'blocked-full');
  assert.equal(tbGeom.leftWidthPx, 0);
  assert.equal(tbGeom.rightWidthPx, 0);

  // Verify Behind-Text (Send Text Forward) and In-Front (Send Text Backward) do not warp text lines
  const behindAtt = { ...carAttachment, wrapMode: 'behind-text' };
  const inFrontAtt = { ...carAttachment, wrapMode: 'in-front' };
  const noWarpGeom = computeLineWrapGeometry(130, 154, 400, [behindAtt, inFrontAtt]);
  assert.equal(noWarpGeom.gapPx, 0);
  assert.equal(noWarpGeom.leftWidthPx, 400);

  // Verify out-of-bounds / full-bleed attachments (negative x, or x + width > contentWidth) clip cleanly without negative widths
  const leftBleedAtt = { ...carAttachment, x: -120, width: 240 };
  const leftBleedGeom = computeLineWrapGeometry(175, 195, 400, [leftBleedAtt]);
  assert.equal(leftBleedGeom.leftWidthPx, 0, 'Left-bleed image leaves no negative left column');
  assert.ok(leftBleedGeom.rightWidthPx > 100, 'Left-bleed image still leaves clean right column for text');
  assert.equal(
    leftBleedGeom.leftWidthPx + leftBleedGeom.gapPx + leftBleedGeom.rightWidthPx,
    400,
    'Left-bleed geometry sums exactly to contentWidth'
  );

  const rightBleedAtt = { ...carAttachment, x: 280, width: 320 };
  const rightBleedGeom = computeLineWrapGeometry(175, 195, 400, [rightBleedAtt]);
  assert.ok(rightBleedGeom.leftWidthPx > 100, 'Right-bleed image still leaves clean left column for text');
  assert.equal(rightBleedGeom.rightWidthPx, 0, 'Right-bleed image leaves no negative right column');
  assert.equal(
    rightBleedGeom.leftWidthPx + rightBleedGeom.gapPx + rightBleedGeom.rightWidthPx,
    400,
    'Right-bleed geometry sums exactly to contentWidth'
  );
});

test('8. 1-page export pagination divides multi-page chapters, ignores spreadView, detects break symbols, and preserves inline formatting across page breaks', () => {
  const {
    paginateBookChaptersIntoPages,
    paginateItemsByUnitBudget,
    detectSceneBreakGlyph,
    isBreakFormattedText,
    renderExportSliceHtml,
  } = bookPaginatorMod;

  // A long paragraph containing inline **bold** and *italic* spanning a page split
  const longInlinePara =
    'Opening sentence before the split. ' +
    'This passage contains **a deliberately bold phrase running smoothly across a page break boundary** ' +
    'followed by ' +
    Array.from(
      { length: 22 },
      (_, idx) => `clause number ${idx + 1} with *italic emphasis* marching down the typeset page`
    ).join(', ') +
    '.';

  const fillerBlocks = Array.from({ length: 14 }, (_, i) => ({
    id: `blk-fill-${i}`,
    type: 'narration',
    text: `Paragraph ${i + 1}: The rain tapped against the dormer window while Clara copied the ledger entries before midnight struck.`,
    tension: 2,
  }));

  const chapters = [
    {
      id: 'ch-paginated-1',
      title: 'The Glass Archive',
      act: 1,
      scenes: [
        {
          id: 'sc-1',
          title: 'Scene One',
          synopsis: '',
          status: 'Drafted',
          blocks: [
            ...fillerBlocks,
            {
              id: 'blk-manual-break',
              type: 'narration', // User typed break glyphs inside a normal block
              text: '~~~',
              tension: 1,
            },
            {
              id: 'blk-explicit-break',
              type: 'scene-break',
              text: '❦',
              tension: 1,
            },
            {
              id: 'blk-star-placeholder',
              type: 'scene-break',
              text: '*   *   *',
              tension: 1,
            },
            {
              id: 'blk-long-inline',
              type: 'narration',
              text: longInlinePara,
              tension: 3,
            },
          ],
        },
        {
          id: 'sc-2',
          title: 'Scene Two',
          synopsis: '',
          status: 'Drafted',
          blocks: [
            {
              id: 'blk-sc2-1',
              type: 'narration',
              text: 'In the second scene, a lantern swung over the stone stairwell.',
              tension: 2,
            },
          ],
        },
      ],
    },
    {
      id: 'ch-paginated-2',
      title: 'Ashes at Dawn',
      act: 2,
      scenes: [
        {
          id: 'sc-3',
          title: 'Scene Three',
          synopsis: '',
          status: 'Drafted',
          blocks: [
            {
              id: 'blk-sc3-1',
              type: 'narration',
              text: 'Dawn broke pale and quiet over the harbor.',
              tension: 1,
            },
          ],
        },
      ],
    },
  ];

  // Configure two-page spreadView = true in writer; export MUST STILL divide strictly by 1-page format!
  const spreadConfig = {
    trimSize: '6x9',
    spreadView: true,
    showBindingGutter: true,
    showRunningHeaders: true,
    showBlockDomBorders: false,
    firstLineIndent: true,
    dropCapFirstParagraph: true,
    fontFamily: 'garamond',
    fontSizePx: 16,
    lineHeight: 1.72,
    sceneBreakOrnament: 'asterism',
    wordsPerPageTarget: 260,
  };

  const result = paginateBookChaptersIntoPages(chapters, spreadConfig);

  // Chapter 1 must occupy MULTIPLE discrete pages (never 1 giant page per chapter)
  const ch1Pages = result.pages.filter((p) => p.chapterId === 'ch-paginated-1');
  const ch2Pages = result.pages.filter((p) => p.chapterId === 'ch-paginated-2');
  assert.ok(
    ch1Pages.length >= 3,
    `Expected Chapter 1 to divide across >= 3 discrete 1-page sheets, got ${ch1Pages.length}`
  );
  assert.equal(ch1Pages[0].isChapterOpener, true);
  assert.equal(ch1Pages[1].isChapterOpener, false);
  assert.equal(ch2Pages.length, 1);
  assert.equal(ch2Pages[0].isChapterOpener, true);

  // Continuous sequential page numbers and exact chapter start page lookup for TOC
  assert.equal(result.chapterStartPages['ch-paginated-1'], 1);
  assert.equal(
    result.chapterStartPages['ch-paginated-2'],
    ch1Pages.length + 1
  );
  result.pages.forEach((pg, idx) => {
    assert.equal(pg.pageNumber, idx + 1);
  });

  // Verify break glyph recognition across ornament presets, manual narration break formats, and symbols
  assert.equal(isBreakFormattedText('⁂'), true);
  assert.equal(isBreakFormattedText('❦'), true);
  assert.equal(isBreakFormattedText('§'), true);
  assert.equal(isBreakFormattedText('— ✦ —'), true);
  assert.equal(isBreakFormattedText('❖ ❖ ❖'), true);
  assert.equal(isBreakFormattedText('~~~'), true);
  assert.equal(isBreakFormattedText('# # #'), true);
  assert.equal(isBreakFormattedText('*   *   *'), true);
  assert.equal(isBreakFormattedText('Wait...'), false);
  assert.equal(isBreakFormattedText('She paused . . .'), false);

  const allSlices = result.pages.flatMap((p) => p.slices);
  const manualBreakSlice = allSlices.find((s) => s.block.id === 'blk-manual-break');
  const customBreakSlice = allSlices.find((s) => s.block.id === 'blk-explicit-break');
  const starPlaceholderSlice = allSlices.find(
    (s) => s.block.id === 'blk-star-placeholder'
  );
  assert.equal(manualBreakSlice?.detectedBreakGlyph, '~~~');
  assert.equal(customBreakSlice?.detectedBreakGlyph, '❦');
  assert.equal(
    starPlaceholderSlice?.detectedBreakGlyph,
    '⁂',
    'Upgrades generic *   *   * placeholder to configured asterism ornament (⁂)'
  );
  assert.equal(
    detectSceneBreakGlyph(
      { id: 'x', type: 'narration', text: 'He opened the door.', tension: 1 },
      'fleuron'
    ),
    null
  );

  // Verify inline-formatted long paragraph split across pages produces closed tags without orphaned ** delimiters
  const longSlices = allSlices.filter((s) => s.block.id === 'blk-long-inline');
  assert.ok(
    longSlices.length >= 2,
    'Long inline paragraph must split across multiple pages'
  );
  longSlices.forEach((slice) => {
    const html = renderExportSliceHtml(slice);
    assert.equal(
      html.includes('**'),
      false,
      `Rendered HTML slice must not leak raw markdown delimiters: ${html}`
    );
    const strongOpens = (html.match(/<strong>/g) || []).length;
    const strongCloses = (html.match(/<\/strong>/g) || []).length;
    assert.equal(strongOpens, strongCloses, 'Balanced <strong> tags per page slice');
    const emOpens = (html.match(/<em>/g) || []).length;
    const emCloses = (html.match(/<\/em>/g) || []).length;
    assert.equal(emOpens, emCloses, 'Balanced <em> tags per page slice');
  });

  // Verify TOC / Appendix pagination helper splits 30 items across multiple sheets
  const tocChunks = paginateItemsByUnitBudget(
    Array.from({ length: 30 }, (_, i) => i + 1),
    16,
    () => 1
  );
  assert.equal(tocChunks.length, 2);
  assert.equal(tocChunks[0].length, 16);
  assert.equal(tocChunks[1].length, 14);
});

test('9. Security sanitization blocks SVG/JS image XSS payloads in untrusted .ink files while preserving safe raster images', () => {
  const { sanitizeImageDataUrl, migrateAndValidateProject } = novelMod;

  const validPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  assert.equal(sanitizeImageDataUrl(validPng), validPng);
  assert.equal(sanitizeImageDataUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeImageDataUrl('data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+'), '');
  assert.equal(sanitizeImageDataUrl('" onerror="alert(1)'), '');
  assert.equal(sanitizeImageDataUrl('https://evil.example.com/tracker.png'), '');

  const untrustedProject = {
    title: 'External Draft',
    chapters: [
      {
        id: 'ch-1',
        title: 'Ch 1',
        act: 1,
        scenes: [
          {
            id: 'sc-1',
            title: 'Sc 1',
            synopsis: '',
            status: 'Drafted',
            wordCountGoal: 300,
            blocks: [{ id: 'b1', type: 'narration', text: 'Safe text', tension: 1 }],
            snapshots: [],
            attachments: [
              { id: 'bad', name: 'xss.svg', dataUrl: 'data:image/svg+xml;base64,PHN2Zz4=', pageNumber: 1, x: 0, y: 0, width: 100, height: 100, aspectRatio: 1, wrapMode: 'wrap', contourMode: 'square', paddingPx: 14, isTransparentPng: false, mimeType: 'image/svg+xml', contourSlices: [] },
              { id: 'good', name: 'ok.png', dataUrl: validPng, pageNumber: 1, x: 0, y: 0, width: 100, height: 100, aspectRatio: 1, wrapMode: 'wrap', contourMode: 'square', paddingPx: 14, isTransparentPng: true, mimeType: 'image/png', contourSlices: [] },
            ],
          },
        ],
      },
    ],
    canvasNodes: [
      { id: 'n1', title: 'Evil Card', category: 'note', summary: '', x: 0, y: 0, imageUrl: 'javascript:alert(1)' },
    ],
  };

  const migrated = migrateAndValidateProject(untrustedProject);
  assert.ok(migrated);
  assert.equal(migrated.chapters[0].scenes[0].attachments.length, 1);
  assert.equal(migrated.chapters[0].scenes[0].attachments[0].id, 'good');
  assert.equal(migrated.canvasNodes[0].imageUrl, undefined);
});

test('10. Auto-backup pruning keeps last 5 per project while preserving manual saves, and drag renumbering updates Chapter/Scene numbers cleanly', () => {
  const { pruneProjectSaveHistory, renumberChaptersAndScenes } = novelMod;

  const entries = [
    { id: 'a7', timestamp: '2026-11-28T17:00:00Z', label: 'Auto-Backup (15m)', totalWords: 700, chapterCount: 1, sceneCount: 1, chaptersSnapshot: [] },
    { id: 'm1', timestamp: '2026-11-28T16:30:00Z', label: 'Saved Checkpoint (Ctrl+S)', totalWords: 650, chapterCount: 1, sceneCount: 1, chaptersSnapshot: [] },
    { id: 'a6', timestamp: '2026-11-28T16:00:00Z', label: 'Auto-Backup (15m)', totalWords: 600, chapterCount: 1, sceneCount: 1, chaptersSnapshot: [] },
    { id: 'a5', timestamp: '2026-11-28T15:00:00Z', label: 'Auto-Backup (15m)', totalWords: 500, chapterCount: 1, sceneCount: 1, chaptersSnapshot: [] },
    { id: 'a4', timestamp: '2026-11-28T14:00:00Z', label: 'Auto-Backup (15m)', totalWords: 400, chapterCount: 1, sceneCount: 1, chaptersSnapshot: [] },
    { id: 'm2', timestamp: '2026-11-28T13:30:00Z', label: 'Act 1 Draft Complete', totalWords: 350, chapterCount: 1, sceneCount: 1, chaptersSnapshot: [] },
    { id: 'a3', timestamp: '2026-11-28T13:00:00Z', label: 'Auto-Backup (15m)', totalWords: 300, chapterCount: 1, sceneCount: 1, chaptersSnapshot: [] },
    { id: 'a2', timestamp: '2026-11-28T12:00:00Z', label: 'Auto-Backup (15m)', totalWords: 200, chapterCount: 1, sceneCount: 1, chaptersSnapshot: [] },
    { id: 'a1', timestamp: '2026-11-28T11:00:00Z', label: 'Auto-Backup (15m)', totalWords: 100, chapterCount: 1, sceneCount: 1, chaptersSnapshot: [] },
  ];

  const pruned = pruneProjectSaveHistory(entries, 5);
  const keptAuto = pruned.filter((e) => e.label.startsWith('Auto-Backup'));
  const keptManual = pruned.filter((e) => !e.label.startsWith('Auto-Backup'));
  assert.equal(keptAuto.length, 5, 'Should keep exactly 5 newest auto-backups');
  assert.deepEqual(keptAuto.map((e) => e.id), ['a7', 'a6', 'a5', 'a4', 'a3']);
  assert.equal(keptManual.length, 2, 'Must preserve every manual save');

  // Simulate dragging Chapter 1 below Chapter 2 and Scene 1 below Scene 2 inside Chapter 1
  const reordered = renumberChaptersAndScenes([
    {
      id: 'ch-2',
      title: 'Chapter 2: The Harbor',
      act: 1,
      scenes: [
        { id: 'sc-2', title: 'Scene 2: Foghorn', synopsis: '', status: 'Drafted', wordCountGoal: 300, blocks: [], snapshots: [] },
        { id: 'sc-1', title: 'Scene 1: Dockside', synopsis: '', status: 'Drafted', wordCountGoal: 300, blocks: [], snapshots: [] },
      ],
    },
    {
      id: 'ch-1',
      title: 'Chapter 1: Opening',
      act: 1,
      scenes: [
        { id: 'sc-3', title: 'Scene 1: Prologue Beat', synopsis: '', status: 'Drafted', wordCountGoal: 300, blocks: [], snapshots: [] },
      ],
    },
  ]);

  assert.equal(reordered[0].title, 'Chapter 1: The Harbor');
  assert.equal(reordered[1].title, 'Chapter 2: Opening');
  assert.equal(reordered[0].scenes[0].title, 'Scene 1: Foghorn');
  assert.equal(reordered[0].scenes[1].title, 'Scene 2: Dockside');
});

test('11. WYSIWYG export pagination preserves layered attachments & contour wrap, paper themes include editor/white, and DOCX respects includeImages & trim size', () => {
  const { paginateBookChaptersIntoPages, PAPER_EXPORT_THEMES } = bookPaginatorMod;
  const { generateDocxBytes } = docZipMod;
  const { createDefaultFrontMatter } = novelMod;

  assert.ok(PAPER_EXPORT_THEMES.white && PAPER_EXPORT_THEMES.paper && PAPER_EXPORT_THEMES.sepia && PAPER_EXPORT_THEMES.dark);

  const validPng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

  const sampleChapter = {
    id: 'ch-wysiwyg',
    title: 'Chapter 1: Visual Layout',
    act: 1,
    scenes: [
      {
        id: 'sc-wysiwyg',
        title: 'Scene 1: Illustration Wrap',
        synopsis: '',
        status: 'Drafted',
        wordCountGoal: 500,
        snapshots: [],
        attachments: [
          {
            id: 'att-front',
            name: 'front-art.png',
            dataUrl: validPng,
            mimeType: 'image/png',
            isTransparentPng: false,
            pageNumber: 1,
            x: 100,
            y: 40,
            width: 140,
            height: 110,
            aspectRatio: 140 / 110,
            wrapMode: 'wrap',
            contourMode: 'square',
            paddingPx: 14,
            layerOrder: 5,
            contourSlices: [],
          },
          {
            id: 'att-bg',
            name: 'bg-watermark.png',
            dataUrl: validPng,
            mimeType: 'image/png',
            isTransparentPng: true,
            pageNumber: 1,
            x: -40,
            y: -20,
            width: 300,
            height: 220,
            aspectRatio: 300 / 220,
            wrapMode: 'behind-text',
            contourMode: 'square',
            paddingPx: 14,
            layerOrder: 1,
            contourSlices: [],
          },
        ],
        blocks: [
          {
            id: 'blk-w1',
            type: 'narration',
            text: 'The lantern glowed across the harbor stones while words wrapped gracefully around the placed illustration without shifting its coordinates or losing bold **emphasis** anywhere on the sheet.',
            tension: 3,
          },
        ],
      },
    ],
  };

  const pageConfig = {
    trimSize: 'a5',
    paperTheme: 'sepia',
    fontFamily: 'serif',
    fontSizePx: 16,
    lineHeight: 1.72,
    firstLineIndent: true,
    dropCapFirstParagraph: true,
    showRunningHeaders: true,
    showBindingGutter: true,
    showBlockDomBorders: false,
    spreadView: false,
    continuousView: false,
    sceneBreakOrnament: 'asterism',
    showActLabels: false,
  };

  const paginated = paginateBookChaptersIntoPages([sampleChapter], pageConfig, {
    startPageNumber: 1,
    firstChapterPageReservedLines: 2,
  });

  assert.ok(paginated.pages.length >= 1);
  const firstPage = paginated.pages[0];
  assert.equal(firstPage.attachments.length, 2, 'Export page includes all page attachments');
  assert.deepEqual(
    firstPage.attachments.map((a) => a.id),
    ['att-bg', 'att-front'],
    'Export page attachments are sorted by layerOrder'
  );
  const hasWarpedSlice = firstPage.slices.some(
    (s) => Array.isArray(s.warpedLines) && s.warpedLines.length > 0
  );
  assert.ok(hasWarpedSlice, 'Export page computes contour-warped lines around wrap attachments');

  const sampleProj = {
    id: 'proj-docx-test',
    title: 'Visual Novel',
    author: 'Author Name',
    genre: 'Fiction',
    pageConfig,
    frontMatter: createDefaultFrontMatter('Author Name'),
    chapters: [sampleChapter],
    bible: [],
    canvasNodes: [],
    canvasConnections: [],
    snapshots: [],
    lastSavedAt: new Date().toISOString(),
  };

  const docxWithImages = generateDocxBytes(sampleProj, {
    includeSceneHeadings: false,
    includeStoryBibleAppendix: false,
    frontMatter: sampleProj.frontMatter,
    includeImages: true,
    preserveEditorFormatting: true,
  });
  const withImgText = Buffer.from(docxWithImages).toString('latin1');
  assert.ok(withImgText.includes('word/media/image1.png'), 'DOCX embeds image when includeImages=true');
  assert.ok(withImgText.includes('<w:drawing>'), 'DOCX inserts OpenXML drawing tag when includeImages=true');
  assert.ok(withImgText.includes('w:w="8391" w:h="11906"'), 'DOCX applies editor A5 trim size');

  const docxNoImages = generateDocxBytes(sampleProj, {
    includeSceneHeadings: false,
    includeStoryBibleAppendix: false,
    frontMatter: sampleProj.frontMatter,
    includeImages: false,
    preserveEditorFormatting: false,
  });
  const noImgText = Buffer.from(docxNoImages).toString('latin1');
  assert.ok(!noImgText.includes('word/media/image1.png'), 'DOCX omits media when includeImages=false');
  assert.ok(noImgText.includes('w:w="12240" w:h="15840"'), 'DOCX uses 8.5x11 Letter when preserveEditorFormatting=false');
});
