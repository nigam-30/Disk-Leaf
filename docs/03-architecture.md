# DiskLeaf — System Architecture

## 1. Architectural Principles
1. **Local-First Ownership**: The user's selected disk directory is the single source of truth. No central backend or database is required to create, edit, or compile projects.
2. **Process Isolation**: Heavy compilation (`pdflatex`, `xelatex`, `tectonic`) and filesystem watching run in the **Rust (Tauri v2)** backend, keeping the React UI responsive at 60 fps.
3. **Dual-Speed Feedback**:
   - *Instant (<10 ms)*: In-editor **KaTeX + mhchem** equation preview.
   - *Publication-Grade*: Native TeX engine -> high-DPI **PDF.js** + **SyncTeX** coordinate mapping.

---

## 2. High-Level Layers

### A. Presentation & Editor Layer (React + TypeScript + Vite)
- **Workspace Shell**: Split-pane layout (File Tree | CodeMirror 6 Editor | PDF.js Viewer + Diagnostics Drawer).
- **CodeMirror 6 Engine**:
  - LaTeX syntax highlighting, bracket/environment matching, and STEM snippet completions.
  - Inline/hover **KaTeX** widget for `$...$`, `$$...$$`, `\[...\]`, and `\ce{...}` chemistry blocks.
- **PDF.js Viewer**:
  - Renders compiled `.pdf` bytes from `.build/` at 2.5x+ oversampled resolution.
  - Captures click coordinates for reverse SyncTeX (`PDF -> .tex` line jump).

### B. Native Core Layer (Tauri v2 / Rust)
- **Disk & Project Manager**:
  - Native OS folder, `.tex` file, and `.zip` archive pickers (`tauri-plugin-dialog`).
  - Safe path-scoped read/write/create/rename/delete operations within the opened project root, with lossy UTF-8 fallback and BOM stripping for legacy `.tex` files.
  - `notify` filesystem watcher to reflect external edits (e.g., Git pulls or image drops).
- **Compiler Runner**:
  - Auto-discovers `pdflatex`, `xelatex`, `lualatex`, `biber`, `bibtex`, and `tectonic` (including standard Windows MiKTeX/TeX Live paths).
  - Spawns compiler subprocesses in the entry `.tex` file's directory with output isolated to `.build/`, streams live stdout/stderr events to the UI, and parses `.log` files into structured `{ file, line, severity, message }` diagnostics.
- **SyncTeX Bridge**:
  - Runs `synctex view` (code -> PDF) and `synctex edit` (PDF -> code) against `.synctex.gz`.
- **Import / Export Service**:
  - Extracts `.zip` archives with zip-slip protection and single-root folder stripping (`import_project_zip`).
  - Exports `.build/<stem>.pdf` to a user-selected destination via native save dialog, or packages clean project source files (excluding `.build/` and `.diskleaf/` caches) into a `.zip` archive using Rust's `zip` crate.

---

## 3. Data & Execution Flows

### Compile Flow
1. User presses `Ctrl+S` or clicks **Compile**.
2. Frontend flushes dirty tabs to disk via `write_file_text` IPC and triggers a non-blocking auto-snapshot in `.diskleaf/snapshots/` (skipped automatically if the FNV-1a `(rel_path, size, mtime)` fingerprint matches the latest snapshot).
3. Frontend invokes `compile_project({ root, entryFile, engine, buildDir })`.
4. Rust resolves the cached TeX binary path (`TOOL_PATH_CACHE`), spawns the selected engine with `-no-shell-escape` (for `pdflatex`/`xelatex`/`lualatex`) and a 120s timeout, streams throttled `compile:stdout` events, reads `.log` bounded to 2 MB, and returns `{ success, pdfRelPath, logContent, durationMs }` pointing to `.build/<stem>.pdf`.
5. `PdfViewer` loads the updated PDF into a cached `PDFDocumentProxy` (reused across zoom changes) and refreshes SyncTeX coordinates.

---

## 4. Platform & Mobile Notes (Android / iOS)
- **Desktop (Windows, macOS, Linux)**: Native WebView vector PDF preview (with one-click toggle to PDF.js SyncTeX canvas mode) and local TeX engine execution.
- **Mobile (Android / iOS)**: Tauri v2 mobile entry point, `app_data_dir/workspaces` storage, responsive bottom-nav UI, touch symbol bar, and automatic PDF.js canvas rendering (since Android System WebView cannot render `application/pdf` in `<iframe>`). Full on-device PDF compilation on mobile requires an `aarch64-linux-android` binary in `jniLibs`, an embedded/WASM TeX engine, or an optional remote compile backend.
