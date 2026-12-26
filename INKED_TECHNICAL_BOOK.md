# Inked v1.5.0 — The Complete Engineering & Architecture Book

**A Comprehensive Technical Guide to the Problem Statements, Foundational Concepts, Engineering "Whys", Workflows, and Implementation Methods Behind Inked Novel Studio**

*Version 1.5.0 · Local-First Desktop Novel Production Studio (Tauri v2 · Rust · React 19 · TypeScript · Vite)*

---

## Preface: How to Read This Book

This book is both an **architectural reference** and a **conceptual explainer** for **Inked v1.5.0**. Rather than listing features in isolation, every chapter answers three questions:

1. **What problem were we solving?** — the concrete failure mode in existing tools or earlier prototypes.
2. **What underlying concept did we apply, and *why* did we choose it over alternatives?** — the systems-engineering, UI, and data-modeling trade-offs behind every technology and algorithm.
3. **How is it implemented and verified in the codebase?** — the exact modules, functions, data flows, and automated tests.

---

## Table of Contents

1. [Chapter 1: Problem Statements & Product Philosophy](#chapter-1-problem-statements--product-philosophy)
2. [Chapter 2: System Architecture & Why We Chose Each Technology](#chapter-2-system-architecture--why-we-chose-each-technology)
3. [Chapter 3: The Document Object Model & Why Structured Data Matters](#chapter-3-the-document-object-model--why-structured-data-matters)
4. [Chapter 4: The Meso Page Writer, Fixed-Height Pagination & Inline Formatting](#chapter-4-the-meso-page-writer-fixed-height-pagination--inline-formatting)
5. [Chapter 5: Micro DOM Editing, Manuscript Tree & Live Telemetry](#chapter-5-micro-dom-editing-manuscript-tree--live-telemetry)
6. [Chapter 6: PNG Alpha-Contour Word-Warping Engine](#chapter-6-png-alpha-contour-word-warping-engine)
7. [Chapter 7: Unified Story Canvas, Codex Directory & Macro Planning](#chapter-7-unified-story-canvas-codex-directory--macro-planning)
8. [Chapter 8: Multi-Format Publishing Pipeline & Raw Document Importer](#chapter-8-multi-format-publishing-pipeline--raw-document-importer)
9. [Chapter 9: Desktop Local Storage, Atomic Writes, History & Activity Logs](#chapter-9-desktop-local-storage-atomic-writes-history--activity-logs)
10. [Chapter 10: Windows Installer Engineering, Packaging & Verification](#chapter-10-windows-installer-engineering-packaging--verification)
11. [Chapter 11: Desktop UX Stabilization, Visual Identity & Production Hardening](#chapter-11-desktop-ux-stabilization-visual-identity--production-hardening)
12. [Appendix: Engineering Challenges & Decision Ledger](#appendix-engineering-challenges--decision-ledger)

---

## Chapter 1: Problem Statements & Product Philosophy

### 1.1 Why General-Purpose Word Processors Fail Novelists

Most authors begin writing a book in **Microsoft Word** or **Google Docs**. Those tools were engineered for business memos, reports, and short letters—not 80,000-word creative manuscripts with dozens of characters, subplots, revision histories, and print trim requirements.

When writing a full-length novel in a traditional word processor, seven concrete problems emerge:

| # | Problem Statement | What Breaks in Traditional Tools | How Inked Solves It |
|---|---|---|---|
| **P1** | **Prose vs. Structural Metadata Collision** | A Word document is a flat stream of styled paragraphs. Tracking scene POV, narrative tension, dialogue ratio, or semantic block roles requires separate spreadsheets. | Inked models every manuscript as a **3-tier Document Object Model** (`Chapter` → `Scene` → `ParagraphBlock`) with both a fluid **Page Writer** and a structural **Micro DOM Inspector**. |
| **P2** | **Disconnected Planning & Worldbuilding** | Story outlines live on corkboards or note apps; character sheets live in separate documents; none of them link directly to scenes or autocomplete while typing. | Inked unifies a **2D Spatial Whiteboard Canvas** and a **Structured Codex Directory** over a single data source (`syncCanvasNodesWithBible`), with live `@Character` / `#Location` mentions and one-click scene jumping. |
| **P3** | **Layout Distortion & Export Mismatch** | Editing in continuous scroll or two-page spread often produces broken HTML/PDF exports (such as cramming an entire chapter into one giant page or losing custom scene break symbols). | Inked shares a single **1-Page Pagination Engine** (`src/lib/bookPaginator.ts`) between the editor and exporter, strictly dividing exported HTML/PDF into individual trim-sized pages while preserving all user break glyphs and inline formatting across page splits. |
| **P4** | **Data Loss & Cloud Lock-In** | Cloud tools require accounts and internet access; browser apps hit the 5 MB `localStorage` ceiling; abrupt crashes corrupt partially written files. | Inked is **100% local-first**. On desktop it performs atomic writes (`.tmp` → `sync_all` → `rename`) into `<InstallDir>\InkedData\`, runs 15-minute physical backups, auto-flushes on window close, and falls back cleanly to IndexedDB in browser mode. |
| **P5** | **Heavy Runtime Overhead on Modest Hardware** | Electron apps ship an entire Chromium copy and can consume 500 MB–1 GB+ RAM on large manuscripts. | Inked targets **8 GB RAM / GTX 1650-class laptops** using **Tauri v2 (Rust + native OS WebView2)**, a bounded 15-step undo stack, and `±4` page DOM virtualization. |
| **P6** | **Broken Publishing & Import Pipelines** | Exporting real `.epub` or `.docx` files usually requires external converters (Calibre, Pandoc) or paid software; importing `.docx` often pollutes prose with guessed metadata. | Inked ships **zero-dependency native CRC32 + PKZIP generators** in TypeScript for `.epub` 3.0 and `.docx`, plus a clean **Raw Document Importer** that imports `.docx`/`.doc`/`.txt`/`.md`/`.rtf` strictly as plain narration paragraphs. |
| **P7** | **Localhost Prototype vs. Real Installable Software** | Web apps running on `localhost` lack real OS filesystem folders for saves/logs/history and cannot be installed cleanly with file associations and custom save paths. | Inked ships as a native Windows desktop app (`Inked.exe`) and standalone GUI installer (`Inked-v1.5.0-Setup.exe`) that initializes `<InstallDir>\InkedData\{saves, history, logs, exports}`, registers `.ink` files, and lets users choose custom save/storage locations anywhere. |

---

## Chapter 2: System Architecture & Why We Chose Each Technology

### 2.1 Core Architectural Concepts & The "Whys"

Every piece of Inked's stack was chosen for a specific engineering reason rather than trend-following:

#### 1. Why **Tauri v2 (Rust + OS WebView2)** instead of Electron or a Pure Web App?
- **The Concept — Thin Native Shell + Shared OS WebView:** Electron bundles an entire Chromium browser and Node.js runtime inside every app, pushing installers past 100–200 MB and consuming heavy RAM even at idle. Tauri instead compiles a native **Rust** binary (`Inked.exe`, ~11.6 MB) that uses Windows' built-in **Edge WebView2** engine for UI rendering while delegating filesystem I/O, dialogs, and CPU work to Rust over typed IPC (`invoke`).
- **Why not a Pure Web App?** Browsers intentionally sandbox websites away from the user's hard drive—a pure web app cannot automatically create `<InstallDir>\InkedData\logs\`, perform atomic rename writes, register `.ink` double-click file associations, or open Windows Explorer folders. Tauri gives us web-grade UI velocity *and* full native desktop capabilities.

#### 2. Why **Rust** for the Desktop Backend instead of Node.js or Python?
- **The Concept — Ahead-of-Time Native Compilation with Zero GC Pauses:** Rust compiles directly to a single self-contained native Windows binary with no runtime interpreter to install, no garbage-collection stalls, and compile-time memory safety. For Inked, Rust handles atomic file writes, NTFS writability probing, Windows file/folder dialogs, and `analyze_novel_dom` analytics reliably and instantaneously.

#### 3. Why **React 19 + TypeScript 5.6 + Vite 6 + Tailwind CSS 3**?
- **The Concept — Unidirectional State & Compile-Time Contracts:** A novel studio has many views of the *same* manuscript (Manuscript Tree, Page Writer, Micro DOM, Whiteboard Canvas, Codex Directory, Export Preview, Live Word Sprint). React's unidirectional state flow ensures editing a paragraph in one view immediately updates word counts, scene analytics, and previews everywhere else.
- **Why Strict TypeScript (`--noUnusedLocals --noUnusedParameters`)?** Document schemas evolve over time. TypeScript catches missing fields, mismatched types, and dead code at compile time before a broken build can ever reach disk.
- **Why Vite + Tailwind CSS?** Vite provides near-instant dev server HMR (`npm run dev` on `localhost:1420`) and lean production bundling. Tailwind's utility classes paired with CSS custom properties in `src/index.css` make switching between **Dark Studio** and **Warm Editorial Light Mode** clean and deterministic.

#### 4. Why **Offline Bundled Fonts (`@fontsource/*`)** instead of CDN Fonts?
- **The Concept — Local-First Determinism:** Loading *EB Garamond*, *Crimson Pro*, *Merriweather*, and *JetBrains Mono* from Google Fonts fails offline and causes layout shift when fonts load late. Bundling `.woff2`/`.woff` assets via `@fontsource/*` guarantees identical book typography offline on every machine.

#### 5. Why **Zero-Dependency Custom Engines** (`bookPaginator.ts`, `docImporterAndZip.ts`, `imageContourEngine.ts`)?
- **The Concept — Owning the Core Domain Logic:** Third-party libraries like `docx`, `epub-gen`, or `prosemirror` often assume Node-only APIs, break in browser/WebView sandboxes, or hide pagination internals we need to control down to the exact character offset. Writing our core pagination, alpha-contour, and PKZIP/EPUB/DOCX engines in pure TypeScript keeps the app fast, auditable, and directly unit-testable in Node.js with zero transitive dependency bloat.

### 2.2 High-Level Architecture Diagram

```mermaid
flowchart TD
    UI["React 19 Workspaces (App.tsx)"]
    UI --> Home["HomeLauncherScreen.tsx (Multi-Project Hub)"]
    UI --> PageW["MesoPageWriter.tsx (1-Page / 2-Page / Flow Writer)"]
    UI --> Micro["ParagraphDomEditor.tsx (Micro DOM Inspector)"]
    UI --> Canvas["BookVisualMapper.tsx (Whiteboard Canvas + Codex Directory)"]
    UI --> Macro["SwimlanesAndPacingDashboard.tsx (Corkboard / Swimlanes / Pacing)"]
    UI --> Modals["Modals: BookExportModal, CheckpointsModal, GlobalSearchModal"]

    PageW --> Paginator["src/lib/bookPaginator.ts (Shared 1-Page Paginator)"]
    PageW --> Contour["src/lib/imageContourEngine.ts (PNG Alpha-Contour Engine)"]
    Modals --> Paginator
    Modals --> Zip["src/lib/docImporterAndZip.ts (EPUB 3 / DOCX / Raw Importer)"]

    UI --> Bridge["src/lib/tauriBridge.ts (Dual Desktop / Browser Bridge)"]
    Bridge -->|"Tauri IPC (invoke)"| Rust["src-tauri/src/lib.rs (Rust Native Core)"]
    Bridge -->|"Browser Fallback"| IDB["IndexedDB + localStorage"]

    Rust --> Disk["<InstallDir>/InkedData/ (saves, history, logs, exports, config.json)"]
    Rust --> WinDlg["Native Windows File & Folder Dialogs"]
```

### 2.3 Complete Codebase Module Map

| File Path | Role & Key Responsibilities |
|---|---|
| `src/types/novel.ts` | Canonical TypeScript interfaces (`NovelProject`, `ChapterNode`, `SceneNode`, `ParagraphBlock`, `CanvasNode`, `BibleEntry`, `SceneAttachment`, `PageLayoutConfig`, `FrontBackMatterConfig`), schema v2 migration (`migrateAndValidateProject`), smart typography (`applySmartTypography`, `polishManuscriptTypography`), inline formatting (`toggleInlineFormattingWrapper`, `findInlineFormatSpans`, `renderFormattedRangeHtml`, `renderSliceDomWithFormatTags`, `renderInlineFormattedHtml`), block coalescing (`normalizeAndCoalesceBlocks`), ornament resolution (`resolveSceneBreakGlyph`), and Canvas↔Bible sync (`syncCanvasNodesWithBible`). |
| `src/lib/bookPaginator.ts` | Shared single-source pagination engine (`TRIM_SPECS`, `BOOK_FONT_STACKS`, `computeScaledPaginationParams`, `computeVisualLines`, `paginateBlocksIntoFixedPages`, `paginateBookChaptersIntoPages`, `paginateItemsByUnitBudget`, `isBreakFormattedText`, `detectSceneBreakGlyph`, `renderExportSliceHtml`). |
| `src/lib/imageContourEngine.ts` | Pure RGBA alpha scanline analyzer (`computeAlphaContourFromRgba`), horizontal wrap geometry solver (`computeLineWrapGeometry`), contour-aware line layout (`layoutSliceLinesWithContourWrap`), SVG/CSS clip helpers, and image ingestion (`processImageFileToAttachment`). |
| `src/lib/docImporterAndZip.ts` | Zero-dependency `CRC32` + `PKZIP` builder, binary EPUB 3.0 generator (`generateEpub3Bytes`), binary OpenXML `.docx` generator (`generateDocxBytes`), and raw `.docx`/`.doc`/`.txt`/`.md`/`.rtf` importer (`parseImportedDocumentToProject`). |
| `src/lib/tauriBridge.ts` | Runtime abstraction bridging React to Tauri Rust commands (desktop disk saves, library index, desktop settings, activity logs, native folder/file dialogs, window-close flush) with transparent IndexedDB fallback on `localhost`. |
| `src/App.tsx` | Top-level application state, multi-project library management, 15-step undo/redo stack, debounced 300ms autosave, 15-minute physical backup scheduler, File menu, Zen mode HUD, synchronous Session Word Goal & wall-clock Word Sprint tracker, and global shortcuts. |
| `src/components/HomeLauncherScreen.tsx` | Launch hub with project library cards, word progress indicators, New Project modal with native save-folder `Browse…` picker, Project History drawer, Raw Document Importer, Typeset & EPUB Publisher selector, and Desktop Storage settings. |
| `src/components/MesoPageWriter.tsx` | Primary drafting studio with Ribbon toolbar, fixed-height paginated sheets (1-Page, 2-Page Spread, Continuous Flow), WYSIWYG inline formatting, `@`/`#` codex mentions, margin comments, literary symbols drawer, and interactive draggable/resizable contour-wrapped illustrations. |
| `src/components/ParagraphDomEditor.tsx` | Micro-level structural editor exposing semantic paragraph types, POV selectors, tension ratings (`1–5`), margin notes, and live JSON AST inspection. |
| `src/components/BookVisualMapper.tsx` | Unified Story Canvas (2D pan/zoom whiteboard with expandable cards and SVG relationship arrows) and Codex Directory view switcher, plus Macro view integration. |
| `src/components/SwimlanesAndPacingDashboard.tsx` | Scene Corkboard grid, Character × Chapter chronological swimlanes, and POV/pacing analytics dashboard. |
| `src/components/ManuscriptTreeSidebar.tsx` | Hierarchical Act/Chapter/Scene tree with drag-and-drop reordering across chapters, inline renaming, and scene metadata controls. |
| `src/components/BookExportModal.tsx` | 7-format publishing studio with project & chapter scope pickers, Front/Back matter templates, discrete 1-page Live Preview, Print/PDF dialog, and custom export folder / Save As controls. |
| `src/components/CheckpointsModal.tsx` | 4-tab safety center: Project Checkpoints, Physical Disk History (`InkedData/history/*.ink`), block-by-block Scene Diff Viewer, and Desktop Storage & Activity Logs viewer. |
| `src/components/GlobalSearchModal.tsx` | Deduplicated Omni-Search (`Ctrl+P`/`Ctrl+K`) and undoable Find & Replace (`Ctrl+F`) across scenes, paragraphs, canvas cards, and codex entries. |
| `src-tauri/src/lib.rs` | Rust desktop backend: `<InstallDir>\InkedData\` path resolver, real NTFS write probe, atomic file I/O, desktop library & settings JSON storage, daily log writer/reader, physical backup manager, Windows file/folder dialogs, and `analyze_novel_dom`. |
| `installer/inked_setup.rs` & `installer/installer.rc` | Native Windows GUI Setup executable (`Inked-v1.5.0-Setup.exe`) with icon/version resources, folder picker, `InkedData` initializer, `.ink` Registry association, shortcuts, and safe uninstaller. |
| `tests/novel_studio.test.mjs` | Automated Node.js test suite (8 test suites) compiling TypeScript modules on the fly via `ts.transpileModule`. |

---

## Chapter 3: The Document Object Model & Why Structured Data Matters

### 3.1 Core Concept: Separating Content & Semantics from Presentation

Traditional editors store formatted HTML or binary `.doc` blobs where visual styling (`font-style: italic`) is indistinguishable from narrative meaning (is this an *internal monologue*, an *epigraph*, or an *emphasized word*?).

Inked uses a **Structured Document Object Model (DOM)** stored as a self-contained JSON `.ink` archive:

```mermaid
graph TD
    Proj["NovelProject (schemaVersion: 2)"]
    Proj --> Ch["ChapterNode[] (id, title, act: 1|2|3)"]
    Ch --> Sc["SceneNode[] (id, title, synopsis, status, povCharacterId, wordCountGoal)"]
    Sc --> Blk["ParagraphBlock[] (id, type, text, paragraphGroupId, tension, inlineComments)"]
    Sc --> Att["SceneAttachment[] (PNG alpha contourSlices, wrapMode, x, y, width, height)"]
    Sc --> Snap["SceneSnapshot[] (Historical block snapshots for Scene Diff Viewer)"]
    Proj --> Canvas["CanvasNode[] & CanvasEdge[] (Unified Whiteboard + Codex Entities)"]
    Proj --> Bible["BibleEntry[] (Synchronized Codex Projection)"]
    Proj --> Cfg["PageLayoutConfig & FrontBackMatterConfig"]
    Proj --> Hist["ProjectBackupEntry[] (Timestamped Project Checkpoints)"]
```

### 3.2 Why Single-File JSON (`.ink`) instead of SQLite?
- **Portability & Longevity:** A `.ink` file is plain UTF-8 JSON. An author can copy it to a USB drive, email it to an editor, store it in Git/Dropbox, or even read it in Notepad 20 years from now—zero proprietary binary lock-in.
- **Simple Snapshotting:** Creating a full point-in-time checkpoint in `InkedData/history/` is a single atomic file write rather than managing SQLite WAL checkpoints or multi-table dumps.

### 3.3 Why Schema Versioning (`schemaVersion: 2`) & Migration?
- **The Concept — Forward-Compatible Deserialization:** As software grows, new fields are added (`frontMatter`, `sceneBreakOrnament`, `lineHeight`). Without a migration layer, opening an older `.ink` file would throw `undefined` runtime errors.
- **How We Handle It:** `migrateAndValidateProject(raw)` in `src/types/novel.ts` validates structural invariants (`chapters.length > 0`) and backfills missing `PageLayoutConfig` and `FrontBackMatterConfig` defaults every time a file is loaded from disk or IndexedDB.

### 3.4 Why `paragraphGroupId` Coalescing?
- **The Concept — Reversible Structural Transformations:** Suppose an author highlights one sentence in the middle of a narration paragraph and tags it as an `epigraph` or `dialogue`. To give it its own semantic metadata, Inked splits the paragraph into blocks sharing a `paragraphGroupId`. If the author later reverts that carved segment back to `narration`, `normalizeAndCoalesceBlocks(blocks)` automatically merges adjacent `narration` blocks with the same `paragraphGroupId` back together—preventing irreversible prose fragmentation.

---

## Chapter 4: The Meso Page Writer, Fixed-Height Pagination & Inline Formatting

### 4.1 Core Concepts & Why We Built Fixed-Height Block Slicing

#### Why Not Just Use CSS `column-count` or Auto-Growing `<div>`s?
- **Auto-growing `<div>`s** stretch infinitely downward—they never show real book page boundaries.
- **CSS multi-column layout (`column-count`)** breaks text selection, caret arrow navigation across pages, per-page headers/footers, and print-to-PDF pagination.
- **Our Solution — Deterministic Offset Slicing (`PageBlockSlice`):** Instead of fighting CSS layout hacks, `src/lib/bookPaginator.ts` calculates exact `[startChar, endChar)` character slices for every `ParagraphBlock` against a scaled line budget. Because every slice knows its exact source block (`block.id`, `startChar`, `endChar`), a single long paragraph can smoothly span Page 1 and Page 2 while staying editable as one logical `ParagraphBlock`.

#### Why Share One Paginator (`bookPaginator.ts`) Between Editor and Exporter?
- **The Concept — Single Source of Truth:** Earlier, `MesoPageWriter.tsx` paginated scenes one way while `BookExportModal.tsx` dumped whole chapters into one `.book-page`. Extracting `TRIM_SPECS`, `BOOK_FONT_STACKS`, `computeScaledPaginationParams`, `computeVisualLines`, and `paginateBlocksIntoFixedPages` into `src/lib/bookPaginator.ts` guarantees that the 1-page trim math in the editor and the 1-page HTML/PDF export match 1-to-1.

### 4.2 How Dynamic Trim Scaling Works

Each trim size in `TRIM_SPECS` defines base physical dimensions and capacities (`6x9`: `540×760 px`, `19` lines, `52` chars/line; `5.5x8.5`: `17` lines, `46` chars; `a5`: `18` lines, `48` chars; `8.5x11`: `23` lines, `68` chars). When the author changes `fontSizePx` (12–24px) or `lineHeight` (1.3–2.2), `computeScaledPaginationParams` scales capacities proportionally so text never overflows a fixed page:

$$\text{scaledMaxLinesPerPage} = \max\left(8,\ \left\lfloor \text{baseLines} \times \frac{16}{\text{fontSizePx}} \times \frac{1.72}{\text{lineHeight}} \right\rfloor\right)$$
$$\text{scaledCharsPerLine} = \max\left(28,\ \left\lfloor \text{baseChars} \times \frac{16}{\text{fontSizePx}} \right\rfloor\right)$$

`computeVisualLines` then wraps text at word boundaries (` ` / `\t`) while force-wrapping unbroken long strings so margins never break.

### 4.3 Why Span-Interval Parsing for Inline Formatting?

- **The Problem:** Browser `document.execCommand` produces messy, inconsistent nested `<span>`/`<b>`/`<div>` trees that corrupt character offsets and break whenever a formatted run (e.g., `**bold text crossing a page break**`) is split across two pages.
- **The Concept — Whole-Block Interval Parsing + Slice Projection:** In `src/types/novel.ts`, `findInlineFormatSpans(fullText)` parses all formatting delimiters (`**bold**`, `*italic*`, `__underline__`, `~~strikethrough~~`, `^^overline^^`) over the **entire** `block.text` first. Then `renderFormattedRangeHtml(fullText, rangeStart, rangeEnd, opts)` projects only the slice `[rangeStart, rangeEnd)`:
  - Any span still open at `rangeEnd` is cleanly closed (`</strong>`) at the bottom of Page N.
  - Any span already active at `rangeStart` (`innerStart <= rangeStart < innerEnd`) is automatically reopened (`<strong>`) at the top of Page N+1.
  - Live editing (`renderSliceDomWithFormatTags`) attaches `data-fmt-open`/`data-fmt-close` markers so DOM caret positions map 1-to-1 back to raw text indices; exports (`renderExportSliceHtml`) emit clean semantic HTML with zero editor attributes.

### 4.4 Why Live Smart Typography & Universal Break Detection?
- **Smart Typography (`applySmartTypography` & `polishManuscriptTypography`):** Novelists type straight quotes (`"`), double hyphens (`--`), and three dots (`...`), but published books require curly quotes (`“ ”`, `‘ ’`), em-dashes (`—`), en-dashes (`–`), 2-em omission dashes (`⸺`), ellipses (`…`), and literary elisions (`’tis`, `’90s`). Context-aware parity rules handle dialogue interrupted by em-dashes (`“Wait—”`) vs. dialogue opening after an em-dash (`He froze—“Run!”`).
- **Break Symbol Detection (`isBreakFormattedText`, `detectSceneBreakGlyph`, `resolveSceneBreakGlyph`):** Authors frequently type `***`, `* * *`, `~~~`, `# # #`, or insert symbols (`⁂`, `❦`, `§`, `— ✦ —`, `❖ ❖ ❖`) directly into normal paragraphs. Detecting both explicit `scene-break` blocks and standalone symbol lines (while ignoring prose and ellipses `...`) ensures every export format honors the author's chosen ornament instead of resetting to `*   *   *`.

### 4.5 Why Page Virtualization, Bounded Undo & Debounced Autosave?
- **Concept — Designing for 8 GB RAM Realities:**
  - **Windowed Virtualization (`±4` pages):** Rendering 300 rich editable pages simultaneously in the DOM creates tens of thousands of nodes and causes sluggish typing. Keeping only `±4` pages around `centerVirtualPage` live in the DOM keeps frame times fast on modest laptops.
  - **Bounded Undo (`MAX_UNDO_STEPS = 15`, 650ms debounce):** Storing full chapter deep-clones for every single keystroke would consume hundreds of megabytes of RAM; coalescing typing snapshots every 650ms and capping history at 15 moves bounds memory usage predictably while physical disk checkpoints cover long-term history.
  - **300ms Debounced Autosave:** Coalesces bursts of typing into a single atomic disk write, preventing SSD/HDD I/O thrashing without risking meaningful data loss.

---

## Chapter 5: Micro DOM Editing, Manuscript Tree & Live Telemetry

### 5.1 Why Separate Meso (Page) and Micro (DOM) Views?
- **The Concept — Cognitive Mode Separation:** Drafting requires minimal visual clutter (looking at a realistic book page), whereas developmental editing requires analytical visibility (seeing which paragraphs are dialogue vs. narration, checking tension pacing `1–5`, verifying POV consistency, or inspecting raw JSON AST structure). Keeping `MesoPageWriter.tsx` and `ParagraphDomEditor.tsx` as two projections over the same `activeScene.blocks` array gives authors both worlds without compromising either.

### 5.2 Manuscript Tree (`ManuscriptTreeSidebar.tsx`)
Provides drag-and-drop reordering of scenes within and across chapters, Act grouping (`1`, `2`, `3`), inline renaming, status tags (`Planned`, `Drafted`, `Revised`, `Final`), and per-scene word goals.

### 5.3 Why Wall-Clock Sprint Timers & Synchronous Word Goals?
- **The Problem with Naive `setInterval` Timers:** A naive countdown (`setSeconds(s => s - 1)` every 1000ms) drifts badly whenever Windows throttles background tabs or minimized windows.
- **Our Solution (`App.tsx`):**
  - **Wall-Clock Anchoring (`sprintEndsAtMsRef`):** When a sprint starts, Inked computes `endsAt = Date.now() + secondsLeft * 1000` and polls `Math.ceil((endsAt - Date.now()) / 1000)` every `250ms`. Even if the laptop sleeps or the window minimizes, the remaining time stays exact.
  - **Synchronous `computeDraftWords()` + Per-Project Baselines (`sessionBaselinesByProject`):** Waiting for an async Rust IPC round-trip to update the session progress bar causes visible flicker; computing live words synchronously gives zero-latency progress updates while per-project baselines ensure switching books never corrupts another project's session count.
  - **Rust Telemetry (`analyze_novel_dom` in `src-tauri/src/lib.rs`):** Runs richer analytics (dialogue ratio %, average tension, sentence count, reading time, block-type distribution) natively in Rust with an identical JS fallback in `tauriBridge.ts`.

---

## Chapter 6: PNG Alpha-Contour Word-Warping Engine

### 6.1 Why Alpha Scanline Banding Instead of CSS `shape-outside`?

- **Why CSS `shape-outside` Was Not Enough:**
  1. CSS `shape-outside` only works on single-side floated elements (`float: left` **or** `float: right`). It **cannot** wrap prose simultaneously around **both** the left and right contours of a centered transparent PNG.
  2. CSS float layout does not report back how many vertical lines were displaced, making it impossible to keep fixed-height book pages synchronized with pagination breaks.
- **The Concept — Horizontal Scanline Discretization (`src/lib/imageContourEngine.ts`):**

```mermaid
flowchart LR
    PNG["Uploaded PNG / Image"] --> Canvas["Offscreen RGBA Pixel Extraction"]
    Canvas --> Bands["computeAlphaContourFromRgba (48 Horizontal Scanline Bands)"]
    Bands --> Slices["ContourSlice[] (leftRatio, rightRatio, isEmpty)"]
    Slices --> Geom["computeLineWrapGeometry (yTop..yBottom -> leftWidthPx, gapPx, rightWidthPx)"]
    Geom --> Layout["layoutSliceLinesWithContourWrap (Splits Prose Left + Right of Silhouette)"]
```

1. **Alpha Silhouette Extraction (`computeAlphaContourFromRgba`):** Slices the image vertically into `48` bands and scans RGBA alpha bytes (`alpha >= 24`) to record `[leftRatio, rightRatio]` in `[0..1]`, marking transparent bands `isEmpty: true`. Precomputing 48 small numbers once on image upload makes live typing reflow O(1) fast.
2. **Line Geometry Solver (`computeLineWrapGeometry`):** For each line's vertical span `[yTop, yBottom]`, intersects overlapping attachments, adds `paddingPx` (default `14px`), and yields `leftWidthPx`, `gapPx`, and `rightWidthPx`.
3. **Dual-Side Line Layout (`layoutSliceLinesWithContourWrap`):** Splits each line cleanly into `leftText` + contour gap + `rightText`, feeding the exact consumed character count back into `paginateBlocksIntoFixedPages` so fixed-height pages never elongate.
4. **Four Wrap Modes:** `wrap` (`alpha-contour` or `square`), `top-bottom`, `behind-text`, and `in-front`.

---

## Chapter 7: Unified Story Canvas, Codex Directory & Macro Planning

### 7.1 Why We Unified Whiteboard Canvas and Story Bible

- **The Problem:** Early builds had two disconnected planning stores (`canvasNodes` on a whiteboard and `bible` entries in a separate Story Bible). Authors had to duplicate character notes in both places, and Global Search returned duplicate results.
- **The Concept — Single Source of Truth with Dual Views:** Different authors think differently—some plan spatially on a visual corkboard, while others prefer a clean searchable directory list. Rather than forcing one mental model or maintaining two conflicting databases, `BookVisualMapper.tsx` and `syncCanvasNodesWithBible` (`src/types/novel.ts`) back **both** views with one synchronized entity model:
  - **Whiteboard Canvas View:** Pan & wheel-zoom (`30%–200%`), draggable cards, compressed local images, **click-to-expand long notes** (which collapse cleanly when clicking outside so cards stay tidy when zoomed out), and typed SVG relationship edges (`Causes`, `Conflict`, `Foreshadows`, `Bond`, `Timeline`, `Custom`).
  - **Codex Directory View:** Instant toggle into a searchable, category-filtered card list with scene occurrence tracking and one-click **"Locate on Whiteboard"**.

### 7.2 Macro Planning & Deduplicated Global Search
- **Macro Dashboards (`SwimlanesAndPacingDashboard.tsx`):** Scene Corkboard grid, Character × Chapter chronological swimlanes, and POV/pacing analytics.
- **Global Omni-Search & Find/Replace (`GlobalSearchModal.tsx`):** Deduplicates hits across `canvasNodes` and `bible`, jumps straight to any paragraph block or whiteboard card (`externalFocusRequest`), and performs undoable scene-wide or book-wide Find & Replace (`Ctrl+F`).

---

## Chapter 8: Multi-Format Publishing Pipeline & Raw Document Importer

### 8.1 Why Zero-Dependency PKZIP for `.epub` and `.docx`?

- **The Concept — Understanding Modern Document Formats:** Both **EPUB 3.0** (`.epub`) and **Microsoft Word OpenXML** (`.docx`) are simply **PKZIP archives** containing structured XML/XHTML manifests:
  - **EPUB 3.0** strictly requires an *uncompressed* (`STORE`, method `0`) `mimetype` entry (`application/epub+zip`) as the very first file in the ZIP archive, followed by `META-INF/container.xml`, `OEBPS/content.opf`, `OEBPS/nav.xhtml`, and chapter XHTML files.
  - **DOCX** packages `[Content_Types].xml`, `_rels/.rels`, `word/document.xml`, and `word/styles.xml`.
- **Why Build CRC32 + PKZIP Natively (`docImporterAndZip.ts`)?** External Node-based converters fail inside browser/WebView runtimes and require heavy binaries (Pandoc/Calibre). Implementing a clean ~120-line CRC32 + PKZIP builder in TypeScript produces standards-compliant `.epub` and `.docx` files directly in memory, testable in Node and runnable offline on Windows with zero external tools.

### 8.2 Why Force Single-Page Format on HTML / PDF Export?

- **The Concept — Authoring Ergonomics vs. Output Contract:** An author may enjoy drafting in a **2-page book spread** on a widescreen monitor or in **continuous flow** mode. However, an exported HTML book or Print-to-PDF manuscript must always be a clean sequence of **individual 1-page sheets** matching the trim size (`6"×9"`, `5.5"×8.5"`, `A5`, `8.5"×11"`).
- **How We Implemented It (`BookExportModal.tsx` + `bookPaginator.ts`):**
  - `buildPrintBookTypesetHtml()` calls `paginateBookChaptersIntoPages(targetChapters, project.pageConfig, { forceSinglePageFormat: true })`, completely ignoring `spreadView` and continuous mode.
  - Multi-page chapters divide into separate `<section class="book-page">` sheets numbered `— 1 —`, `— 2 —`, ...
  - Front Matter (Title, Copyright, Dedication, Epigraph), paginated Table of Contents (with **real computed chapter start page numbers**), and Back Matter (Acknowledgments, About Author, paginated Codex Appendix) each occupy clean separate `.book-page` sheets.
  - `@page { size: <w> <h>; margin: 0; }` prevents double-margin bugs in Chrome/Edge/WebView2 Print-to-PDF.
  - **Multi-Project & Scope Selection:** Authors can choose any project in their library (from the Home screen's **Typeset & EPUB Publisher** or inside `BookExportModal`) and export either the Full Book or a Single Chapter across all 7 formats (`.epub`, `.docx`, `.doc`, Print `.html`/PDF, eBook `.html`, `.md`, `.ink`).

### 8.3 Why Raw Document Import Uses Narration-Only Blocks (`parseImportedDocumentToProject`)

- **The Concept — Non-Destructive Import (Principle of Least Surprise):** Automatically guessing which imported paragraphs are "dialogue", "action", or "Story Bible characters" introduces noisy false positives that force authors to undo the importer's work.
- **How We Handle It:** `.docx` entries are decompressed natively via `DecompressionStream('deflate-raw')` (casting chunks to `BufferSource` for TypeScript 5.6 `Uint8Array<ArrayBufferLike>` strictness), inline Word formatting runs (`<w:b/>`, `<w:i/>`, `<w:u/>`, `<w:strike/>`) are preserved, and every paragraph imports cleanly as a plain `narration` block (`importedFromRawDoc: true`) ready for intentional revision.

---

## Chapter 9: Desktop Local Storage, Atomic Writes, History & Activity Logs

### 9.1 Why `<InstallDir>\InkedData\` Instead of Hidden OS Folders?

- **The Concept — Predictable, Self-Contained Local-First Storage:** Many apps hide user data deep inside opaque `AppData\Roaming\...` hash folders or browser caches, making it hard for authors to find, copy, or back up their books. Inked initializes a clean, self-describing **`InkedData\`** directory right inside its installed folder on launch (`src-tauri/src/lib.rs`):

```text
<InstalledFolder>\
├── Inked.exe
├── icon.ico
├── README.md
├── Uninstall-Inked.ps1
├── Uninstall Inked.cmd
└── InkedData\
    ├── config.json                     # Persisted desktop settings (theme, session goal, default export dir)
    ├── saves\
    │   ├── project_data.ink            # Active crash-recovery pointer
    │   ├── projects_library.json       # Full multi-project desktop library index
    │   └── <manuscript-slug>.ink       # Individual saved manuscript files
    ├── history\
    │   ├── <slug>_YYYY-MM-DD_HH-MM-SS_<label>.ink   # Checkpoints & 15m auto-backups
    │   └── history_events.jsonl        # Append-only checkpoint audit trail
    ├── logs\
    │   ├── inked_YYYY-MM-DD.log        # Daily timestamped startup, save, backup, export & error logs
    │   └── installer.log               # Installation audit log
    └── exports\
        └── <published-books>           # Default destination for .epub, .docx, .doc, .html, .md exports
```

### 9.2 Core Reliability Concepts Used in the Storage Engine

1. **Why Real NTFS Write Probing (`probe_dir_writable`)?**
   Checking only whether a path string contains `"Program Files"` is unreliable (custom read-only folders, corporate policies, or USB write locks can also deny writes). Creating and removing a tiny `.inked_probe_<pid>` file proves genuine write access—falling back to `%LOCALAPPDATA%\Inked\InkedData` *only* if `<InstallDir>` is read-only.
2. **Why Atomic Writes (`.tmp` → `sync_all` → `rename`) Instead of `fs::write`?**
   - **The Concept — Preventing Torn Writes:** Overwriting `project_data.ink` directly truncates the file to 0 bytes before writing new data. A power loss or crash mid-write destroys the entire novel.
   - Writing to `project_data.ink.tmp`, flushing OS buffers with `file.sync_all()`, and atomically renaming `.tmp` onto `project_data.ink` ensures the file on disk is always either the complete previous save or the complete new save—never half-written.
3. **Why Automatic Corruption Recovery?**
   If `project_data.ink` is ever missing or fails `is_valid_ink_json`, `load_project_from_disk` automatically scans `InkedData/history/` (and legacy `backups/`) newest-first and restores the latest valid `.ink` snapshot.
4. **Why Daily Append-Only Logs (`inked_YYYY-MM-DD.log`) & `history_events.jsonl`?**
   Because Inked has zero cloud telemetry, local timestamped logs give authors and developers complete visibility into startup paths, saves, backups, exports, and errors right inside the **Storage & Logs** tab of `CheckpointsModal.tsx`.
5. **Why a Dual-Mode Abstraction (`src/lib/tauriBridge.ts`)?**
   - **The Concept — Environment Abstraction & Graceful Degradation:** Checking `isTauriEnvironment()` lets the exact same React codebase run against native Rust disk storage in `Inked.exe` *and* seamlessly fall back to **IndexedDB (`inked_studio_idb_v1`)** on `localhost` during web development—where IndexedDB eliminates the browser's 5 MB `localStorage` limit for manuscripts with embedded whiteboard images.
6. **Why User-Selectable Save Locations Everywhere?**
   Authors organize books differently (e.g., syncing one novel in a OneDrive/Git folder while keeping drafts in `InkedData`). Inked lets users choose custom locations in four places: **New Project → Browse…**, **File → Save .ink As (Choose Folder)…**, **Export Folder / Save Export As…**, and **Change Default Data Folder…** (relocating `InkedData` with non-destructive file migration and a 1-click **Reset to Installed Folder** option).

---

## Chapter 10: Windows Installer Engineering, Packaging & Verification

### 10.1 Why a Per-User Native GUI Installer (`Inked-v1.5.0-Setup.exe`)?

- **Why Per-User (`%LOCALAPPDATA%\Inked`) Instead of `C:\Program Files\Inked`?**
  On Windows, `C:\Program Files` is write-protected by User Account Control (UAC). Installing into `Program Files` would either require Admin prompts or prevent Inked from keeping its default `InkedData\` folder inside the installed directory. Installing per-user into `%LOCALAPPDATA%\Inked` (or any user-chosen writable folder) requires **zero Admin privileges** and allows `<InstallDir>\InkedData\` to work out of the box—the exact same pattern used by VS Code and Discord.
- **Why Build `installer/inked_setup.rs` in Pure Rust?**
  - **Self-Contained & Offline:** Embeds `Inked.exe`, `icon.ico`, and `README.md` via `include_bytes!`, links icon & version metadata via Windows SDK `rc.exe` (`installer/installer.rc`), and compiles with `#![windows_subsystem = "windows"]` so double-clicking `Inked-v1.5.0-Setup.exe` never flashes a console window.
  - **Safe PowerShell Execution (`-File` temp `.ps1`):** Running the WinForms Setup Wizard via a short-lived temp `.ps1` file avoids Windows command-line quote-escaping bugs.
  - **Data-Safe Uninstallation:** Registers Inked in **Windows Settings → Installed Apps** (`HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\Inked`), registers `.ink` file associations (`HKCU\Software\Classes`), creates Desktop + Start Menu shortcuts, and generates `Uninstall-Inked.ps1` which removes binaries/shortcuts/registry keys while **preserving `<InstallDir>\InkedData\`** so an uninstall or upgrade never deletes an author's writing.
  - **Silent CLI Support (`--silent --dir <path> --no-launch`):** Enables automated end-to-end installation verification during every build.

### 10.2 Why Our Four-Gate Testing & Verification Architecture?

Instead of relying on manual clicking alone, Inked validates every release across four fast, deterministic gates:

1. **Strict TypeScript Gate:** `npx tsc --noEmit --noUnusedLocals --noUnusedParameters` — catches type mismatches, schema drift, and dead code statically.
2. **Node.js Core Engine Suite (`npm test` → `app/tests/novel_studio.test.mjs`, 11/11 passing):**
   - **Why on-the-fly `ts.transpileModule` with Node's built-in `node:test`?** Zero Jest/Vitest/Babel configuration overhead; directly tests pure TypeScript engines (`novel.ts`, `bookPaginator.ts`, `imageContourEngine.ts`, `docImporterAndZip.ts`) in under 1 second:
     1. Smart Typography & `polishManuscriptTypography`.
     2. Inline span formatting & WYSIWYG DOM tag preservation.
     3. `normalizeAndCoalesceBlocks` paragraph coalescing.
     4. Schema v2 migration & defaults.
     5. Binary EPUB 3.0 & DOCX PKZIP container validation.
     6. Raw `.doc`/`.docx` narration-only importer.
     7. PNG alpha-contour extraction, dual-side line warping, and all 4 wrap modes.
     8. 1-page export pagination (`spreadView: true` invariance, break symbol detection/upgrade, balanced inline HTML across page splits, and `paginateItemsByUnitBudget`).
     9. Untrusted `.ink` image XSS sanitization (blocking SVG/JS payloads while preserving safe raster images).
     10. Auto-backup pruning (retaining the latest 5 auto-backups per project while preserving manual checkpoints) and drag-and-drop chapter/scene renumbering.
     11. WYSIWYG export pagination with layered image attachments, contour wrapping, editor/white paper theme choice, and DOCX `includeImages` + trim size support.
3. **Rust Native Backend Suite (`cargo test --manifest-path app/src-tauri/Cargo.toml`, 9/9 passing):**
   - Verifies `sanitize_slug`, `is_valid_ink_json`, `analyze_novel_dom`, `atomic_write_file`, `atomic_write_bytes`, `test_desktop_data_dirs_and_logs`, `test_safe_export_extension_allowlist`, `test_backup_path_traversal_blocked`, and `test_auto_backup_pruning_keeps_last_5_and_preserves_manual`.
4. **Build, Binary Privacy Audit & ZIP Integrity Gate:**
   - `npx tauri build --no-bundle` with `[profile.release]` (`strip = true`, `lto = "thin"`, `codegen-units = 1`) and `RUSTFLAGS="--remap-path-prefix=..."` so compiled binaries contain zero developer usernames or local workspace paths (0 username or local workspace path matches).
   - `rc.exe` + `rustc -O -C strip=symbols -C lto=thin --remap-path-prefix=...` compilation of `release/Inked-v1.5.0-Setup.exe` (with `.pdb` debug symbols discarded).
   - Python `zipfile.ZipFile.testzip() == None` verification on `release/Inked-v1.5.0-win64-portable.zip`.

---

## Chapter 11: Desktop UX Stabilization, Visual Identity & Production Hardening

### 11.1 Editorial Visual Redesign & Non-Neon HUD Architecture
- **The Problem:** Early studio builds suffered from two classic developer-UI pitfalls: overly busy top-bar chrome (redundant `Home`, `File`, `Sprint`, and `Zen` buttons competing for space) and bright neon-cyan/emerald/orange telemetry cards (`SCENE DOM TELEMETRY (RUST)`) that made the workspace feel like a technical dashboard rather than a calm writing studio.
- **The Solution:**
  - **True-Centered 3-Column Header (`app/src/App.tsx`):** Switched `<header>` to `grid grid-cols-[1fr_auto_1fr]` with a unified `inked | <Book Title>` pill on the left, dead-center `[ Editor | Micro DOM | Story Canvas ]` switcher, and a streamlined right group (`Saved HH:MM` status pill, `Export`, `Light/Dark`, and the Right Studio Inspector toggle).
  - **Sleek Editorial Studio Inspector:** Narrowed the right drawer to `w-64`, replaced shouty monospace telemetry jargon with calm `tabular-nums` cards (**Session & Sprint**, **Scene Metrics**, **Book Totals**, **Recent Backups**), and preserved all Tailwind surface tokens so **Warm Editorial Light Mode** (`#ede6d6` / `#f4efe4` off-white surfaces with creamish-brown `#c4b281` / `#62471e` controls in `app/src/index.css`) stays consistent across both themes.
  - **Anchored Ribbon Popovers & Editable Font Size:** Clicking `File` in the Ribbon anchors the menu directly beneath the tab (`getBoundingClientRect()`) with an outside-click dismiss backdrop, and clicking the font size number (`16`) turns it into a direct numeric input (`12–24px`) paired with a preset dropdown.

### 11.2 Desktop Viewport Containment, Independent Scrolling & Adjustable Page Zoom
- **The Problem (Real User Feedback `UX-02` / `UX-03`):** On `1280×720` and `1366×768` desktop screens—especially in `8.5" × 11"` trim or **2-Page Book Spread** mode—`overflow-y-auto` clipped wide spreads horizontally, missing `min-h-0 min-w-0` on flex ancestors allowed wide canvases to squeeze or clip the bottom of the workspace, and `flex-wrap` broke 2-page spreads onto separate rows.
- **The Solution & Why:**
  - **Flex Containment Chain:** Added `min-h-0 min-w-0` across the 3-pane flex row, `<main>`, workspace wrappers, `MesoPageWriter`, `ParagraphDomEditor`, `BookVisualMapper`, and `BookExportModal` so every workspace stays strictly bounded inside the desktop viewport with `pb-16` bottom breathing room.
  - **Centered-When-Fits, Scrollable-When-Wide (`w-fit min-w-full`):** Wrapped `flex-nowrap` page spreads inside `overflow-auto toolbar-blue-scrollbar` with an inner `w-fit min-w-full flex flex-col items-center`. Unlike naive `items-center` on a scroll container (which pushes left overflow into unreachable negative coordinates), `w-fit min-w-full` centers pages cleanly with **zero unnecessary horizontal scrollbar** when they fit, and provides a full left-to-right bottom scrollbar whenever a wide trim or 2-page spread overflows.
  - **Adjustable Page Zoom (`50%–150%` + `Fit Width`):** Added `[ − | 100% | + ]` controls (plus `Ctrl+=` / `Ctrl+-` / `Ctrl+0`) in `MesoPageWriter.tsx` and Live Export Preview zoom (`50%–125%`) in `BookExportModal.tsx`. Scaling via CSS `zoom` updates layout scrollbars automatically without altering trim specs or pagination breaks, and image drag/resize deltas divide by `pageZoom` so pointer tracking stays 1:1.

### 11.3 Live Autosave Indicator, True Zen Mode & Keyboard Shortcuts
- **Live Save Confidence:** Tracked `autosaveState` (`saving` / `saved` / `error`) and `lastSavedTimeLabel` across the 300ms debounced autosave cycle, surfacing a quiet top-bar status pill (`Saving…` → `Saved HH:MM`).
- **True Distraction-Free Zen Mode (`Alt+Z`):** Entering Zen Mode now hides the Ribbon toolbar in addition to the header, sidebars, and footer, leaving only the physical paper sheet and an auto-dimming (`opacity-45 hover:opacity-100`) bottom-right Zen pill with live save state, sprint timer, goal progress, and `Exit Zen (Esc)`.
- **Desktop Power-User Shortcuts:** Added `Ctrl+\` (toggle Left Manuscript Sidebar), `Ctrl+Shift+\` (toggle Right Studio Inspector), and `Ctrl+/` (2-column Keyboard Shortcuts quick reference modal).

### 11.4 Production Repository Layout & Security Hardening
- **Clean Two-Folder Repository Layout:** Separated source code (`app/`), standalone Windows deliverables (`release/Inked-v1.5.0-Setup.exe` and `release/Inked-v1.5.0-win64-portable.zip`), and documentation (`INKED_TECHNICAL_BOOK.md`, `README.md`, `SECURITY.md`, `LICENSE`) at the repository root.
- **Zero-AI, Local-First Security Posture:** Strict CSP, atomic disk writes, path-confined backup reads (`test_backup_path_traversal_blocked`), export extension allowlists, SVG/JS image XSS sanitization, ZIP bomb decompression limits, and stripped/path-remapped release binaries containing zero local machine paths.

---

## Appendix: Engineering Challenges & Decision Ledger

| Challenge Encountered | Root Cause | Solution Implemented & Why |
|---|---|---|
| **HTML export produced 1 giant page per chapter** | `buildPrintBookTypesetHtml` pushed all chapter scenes into one `.book-page` element. | Extracted shared `src/lib/bookPaginator.ts` and refactored HTML export + Live Preview to use `paginateBookChaptersIntoPages(..., { forceSinglePageFormat: true })` so editor and export share one pagination truth. |
| **Scene breaks defaulted to `*   *   *` on export** | EPUB/DOCX/HTML exporters checked raw `block.text` without resolving configured ornaments or detecting standalone symbol blocks. | Created `isBreakFormattedText` + `detectSceneBreakGlyph` + normalized `resolveSceneBreakGlyph`, wired across HTML, EPUB, DOCX, `.doc`, and Markdown. |
| **Double margins in Print-to-PDF** | `@page` set trim margins AND `@media print .book-page` re-applied `padding: trimSpec.marginIn`. | Set `@page { margin: 0; }` and kept trim padding once on `.book-page` with `break-inside: avoid; break-after: page;`. |
| **TypeScript `Uint8Array<ArrayBufferLike>` error in `DecompressionStream`** | TypeScript 5.6 strict DOM lib rejects `ArrayBufferLike` (which includes `SharedArrayBuffer`) for `BufferSource`. | Cast decompression write chunks cleanly to `unknown as BufferSource` and awaited `writer.write`/`writer.close`. |
| **Session Goal / Sprint timer drift & project bleed** | Shared baseline across projects and interval-only countdown drifted when tab/window paused. | Introduced synchronous `computeDraftWords()`, per-project `sessionBaselinesByProject`, persisted custom goals, and wall-clock `sprintEndsAtMsRef`. |
| **Story Bible vs. Whiteboard Canvas duplication** | Two parallel editors mutated separate arrays with overlapping character/location metadata. | Unified both views inside `BookVisualMapper.tsx` via `syncCanvasNodesWithBible` with instant Canvas/Directory switching and expandable long-note cards. |
| **First-launch library race on desktop** | `useState` initializer called `saveProjectsLibraryToIDB(seeded)` before async `load_desktop_library` finished. | Removed side-effect write from synchronous initializer so `load_desktop_library` hydrates first on desktop startup without being overwritten. |
| **Writable `InkedData` inside installed folder on Windows** | Installing into `C:\Program Files` blocks non-admin writes; hardcoded `F:\novels` broke on other PCs. | Built per-user `Inked-v1.5.0-Setup.exe` defaulting to `%LOCALAPPDATA%\Inked`, added real NTFS write probing (`probe_dir_writable`), eliminated hardcoded `F:\` paths, and added native Browse/Storage Relocation dialogs. |
| **Writing workspace clipping on narrower desktop screens** | `overflow-y-auto` hid horizontal overflow, flex ancestors lacked `min-h-0 min-w-0`, and `flex-wrap` broke 2-page spreads. | Enforced `min-h-0 min-w-0` across all layout containers, switched to `overflow-auto` with `w-fit min-w-full` + `flex-nowrap` spreads, and added `50%–150%` + `Fit Width` page zoom with zoom-scaled image dragging. |
| **Build-machine path leakage in release `.exe` binaries** | Default Cargo/rustc panic strings and debug info embed local workspace and user profile paths. | Enabled `[profile.release]` symbol stripping + thin LTO and `--remap-path-prefix` for both `Inked.exe` and `Inked-v1.5.0-Setup.exe`, verified with an automated binary PII scan (0 username or local workspace path matches). |
