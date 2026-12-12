

https://github.com/user-attachments/assets/df608762-094e-498c-bb1c-3a70477f1b42



# Inked v1.0.0 — Novel Writing & Manuscript Studio

**Inked** is a fast, local-first desktop novel writing, structural DOM editing, visual plotting, and book publishing studio built with **Tauri v2 (Rust)**, **React 19**, **TypeScript**, and **Tailwind CSS**.

For a deep dive into every algorithm, problem statement, and architectural decision behind Inked, see **[INKED_TECHNICAL_BOOK.md](INKED_TECHNICAL_BOOK.md)**.

---

## Core Workspaces

1. **Page Writer**
   - Physical page-accurate writing in **1-Page Print Stack**, **2-Page Book Spread**, and **Continuous Flow** views across standard trim sizes (`6"×9"`, `5.5"×8.5"`, `A5`, `8.5"×11"`).
   - Compact Ribbon toolbar with **Home**, **Insert**, **Layout**, **Review & View**, and contextual **Picture Format** tabs.
   - Inline rich formatting (`**bold**`, `*italic*`, `__underline__`, `~~strike~~`, `^^overline^^`), live **Smart Typography** (`“…”`, `—`, `–`, `…`, `⸺`), symbol & ornament palette, phrase-anchored margin comments, and PNG alpha-contour text wrapping for illustrations.
   - Inline `@Character` and `#Location` mentions synced directly with the Codex.
   - **Typewriter Scroll**, **Focus Spotlight**, **Zen Fullscreen (`Alt+Z`)**, **Warm Light Mode** / **Dark Studio**, and live **Session Goal & Word Sprint Timer**.

2. **Micro DOM**
   - Paragraph-level structural inspector with semantic tags (`Narration`, `Dialogue`, `Monologue`, `Action`, `Description`, `Epigraph`, `Scene Break`), POV assignment, tension ratings (`1–5`), margin notes, and live JSON AST inspection.

3. **Story Canvas & Codex**
   - **Whiteboard Canvas:** Pan & zoom spatial corkboard with draggable, expandable cards (`Character`, `Location`, `Plot Beat`, `Key Item`, `World Lore`, `Clue`, `Timeline Event`, `Visual Note`), compressed local images, and typed relationship arrows (`Causes`, `Conflict`, `Foreshadows`, `Bond`, `Timeline`, `Custom`).
   - **Codex Directory:** Instant switch to a searchable, category-filtered card directory for all story entities with scene occurrence detection and one-click **Locate on Whiteboard**.
   - **Macro Views:** Scene Corkboard, Chronological Swimlanes, and POV & Pacing Balance Dashboard.

---

## Desktop Local Storage, Backups & Publishing

- **Default `<InstallDir>\InkedData\` Storage:** Keeps all saves (`saves/`), version checkpoints & 15-minute backups (`history/`), daily activity logs (`logs/`), default exports (`exports/`), and settings (`config.json`) inside the installed folder—with full user-selectable folder pickers (`New Project → Browse…`, `Save As…`, `Export Folder`, and `Change Default Data Folder…`).
- **Checkpoints, Scene Diffs, History & Logs (`Ctrl+Shift+B`):**
  - Timestamped project checkpoints, physical disk backups, block-by-block **Scene Diff Viewer**, and live desktop log inspector.
- **Book Export & Publishing (`Ctrl+E`):**
  - Choose any project and export Full Book or Single Chapter to **EPUB 3.0** (`.epub`), **Word OpenXML** (`.docx`), **Shunn Standard Manuscript** (`.doc`), **1-Page Typeset Print Book** (`.html` / PDF), **Single-Page eBook** (`.html`), **Markdown** (`.md`), or **`.ink` Archive**.
- **Raw Manuscript Importer:** Import `.docx`, `.doc`, `.txt`, `.md`, or `.rtf` files cleanly as plain narration paragraphs.
- **Security & Privacy:** 100% offline with strict Content Security Policy, atomic disk writes, path-confined backup reads, image data-URL sanitization, and ZIP bomb protection (see [SECURITY.md](SECURITY.md)).

---

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl+S` / `Ctrl+Shift+S` | Save `.ink` & Checkpoint / Save As (Choose Folder) |
| `Ctrl+O` | Open `.ink` Manuscript |
| `Ctrl+Z` / `Ctrl+Y` | Undo / Redo (15-step in-memory buffer) |
| `Ctrl+P` / `Ctrl+K` | Global Omni-Search |
| `Ctrl+F` | Find & Replace |
| `Ctrl+B` / `Ctrl+I` / `Ctrl+U` | Bold / Italic / Underline |
| `Ctrl+E` | Open Export / Publishing Modal |
| `Ctrl+Shift+B` | Checkpoints, Scene Diffs, History & Storage Logs |
| `Alt+Z` | Toggle Fullscreen Zen Writing Mode |

---

## Repository Structure

```text
Inked/
├── app/                       # Application source code (React, TypeScript, Tailwind, Tauri v2 Rust)
├── release/                   # Standalone Windows installer & portable release packages
│   ├── Inked-v1.0.0-Setup.exe
│   └── Inked-v1.0.0-win64-portable.zip
├── INKED_TECHNICAL_BOOK.md    # Complete technical book covering architecture & workflows
├── README.md
├── SECURITY.md
└── LICENSE
```

---

## Building From Source

### Prerequisites
- Node.js 20+ & npm
- Rust toolchain (`rustup` / `cargo`) + MSVC Build Tools on Windows

```bash
cd app

# Install dependencies
npm install

# Run strict TypeScript check
npx tsc --noEmit --noUnusedLocals --noUnusedParameters

# Run Node.js unit & security tests
npm test

# Run Rust backend unit & security tests
cargo test --manifest-path src-tauri/Cargo.toml

# Run in local browser dev mode
npm run dev

# Build standalone Windows desktop binary (Tauri v2)
npx tauri build --no-bundle
```

## Windows Installation

- **Installer (Recommended):** Download [`release/Inked-v1.0.0-Setup.exe`](release/Inked-v1.0.0-Setup.exe) (or from GitHub Releases) and double-click to install per-user (default `%LOCALAPPDATA%\Inked`) with `InkedData\`, Desktop/Start Menu shortcuts, `.ink` file association, and a data-safe uninstaller.
- **Portable:** Extract [`release/Inked-v1.0.0-win64-portable.zip`](release/Inked-v1.0.0-win64-portable.zip) and run `Inked.exe` directly (optionally run `install_inked_windows.ps1` to register shortcuts and `.ink` associations).

## License

MIT — see [LICENSE](LICENSE).
