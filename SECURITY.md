# Security Policy

## Local-First Security Model

Inked is an offline, local-first desktop application designed with zero cloud telemetry and strict isolation boundaries:

- **Content Security Policy (CSP):** `src-tauri/tauri.conf.json` enforces a strict offline CSP blocking remote scripts, remote frames, `<object>` embeds, and unauthorized outbound connections.
- **Safe Native IPC & Dialogs:** All Windows file/folder dialog helpers execute static PowerShell scripts passing parameters exclusively through environment variables (zero string interpolation).
- **Path Confinement & Extension Allowlists:** Physical backup restoration (`load_physical_backup`) canonicalizes paths and confines reads strictly to `.ink`/`.json` files inside the active `InkedData/history/` (or legacy `backups/`) folder. Exports enforce a manuscript-only extension allowlist (`.epub`, `.docx`, `.doc`, `.html`, `.md`, `.ink`, `.json`, `.txt`).
- **Untrusted Manuscript Sanitization:** Loaded `.ink` archives and HTML exports sanitize embedded image data URLs (`sanitizeImageDataUrl`) to allow only safe raster base64 images (`png`, `jpeg`, `webp`, `gif`), rejecting `svg+xml`, `javascript:`, and remote URLs.
- **ZIP Bomb Protection:** `.docx` imports enforce a 25 MB decompressed XML byte cap during streaming `DecompressionStream` inflation.
- **Atomic Disk Persistence:** Saves write to a temporary file, flush via `sync_all()`, and atomically rename onto the target file to prevent torn writes.

## Reporting a Vulnerability

If you discover a security vulnerability in Inked:

1. **Do not** open a public GitHub issue with exploit details.
2. Use GitHub's **Private Vulnerability Reporting** ("Report a vulnerability" under the repository's **Security** tab) or contact the repository maintainer privately.
3. Include clear reproduction steps, affected file(s), and impact.

We will acknowledge reports promptly and release a patched build as quickly as possible.
