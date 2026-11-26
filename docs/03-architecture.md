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
2. Frontend flushes dirty tabs to disk via Tauri `write_file_text` IPC and takes an automatic snapshot in `.diskleaf/snapshots/`.
3. Frontend invokes `compile_project({ root, entryFile, engine, buildDir })`.
4. Rust spawns the selected TeX binary, streams `compile:stdout` events, parses errors, and returns `{ success, pdfRelPath, logContent, durationMs }` pointing to `.build/<stem>.pdf`.
5. PDF.js reloads the updated PDF and SyncTeX index is refreshed.
