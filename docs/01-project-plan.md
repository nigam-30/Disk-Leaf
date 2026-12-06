# DiskLeaf — Project Plan

> **Project**: DiskLeaf (Local-First, Server-Independent LaTeX Writer & Compiler)  
> **Stack**: Tauri v2 (Rust) + React + TypeScript + Vite + CodeMirror 6 + PDF.js + KaTeX  
> **Primary Targets**: Windows (MiKTeX / Tectonic), Android (BusyTeX WASM), macOS, Linux

---

## 1. Objectives & Success Criteria
1. **Zero Server Dependency**: Users can create, open, edit, and compile LaTeX projects in any folder on any local or external drive (`C:\`, `D:\`, USB, Git repos) completely offline.
2. **Full STEM Equation Support**: Native compilation and instant inline preview for **Mathematics** (`amsmath`, `mathtools`), **Physics** (`physics`, `braket`, `siunitx`, `tikz`), and **Chemistry** (`mhchem`, `chemfig`).
3. **Flexible Project Import & Export**: Open existing `.tex` files directly, import `.zip` project archives (e.g. Overleaf exports), and export clean `.pdf` or `.zip` archives on demand without cluttering the project root.
4. **Fast Feedback Loop**: Instant KaTeX math/chemistry preview (<10 ms) while typing + local PDF compilation with clickable error logs, high-DPI PDF.js preview, and bidirectional SyncTeX navigation.

---

## 2. Phased Delivery Roadmap

### Phase 0 — Toolchain & Workspace Scaffold
- Initialize Tauri v2 + React + TypeScript + Vite project in `Disk_Leaf`.
- Configure Tauri capabilities/plugins (`dialog`, `fs`, `shell`/process, `opener`).
- Verify local toolchain detection (`pdflatex`, `xelatex`, `lualatex`, `tectonic`, `synctex`).
- **Exit Criteria**: App launches as a native desktop window and detects installed LaTeX compilers.

### Phase 1 — Local Disk Workspace & Core Compiler
- Native **Open Folder / Create Project Folder** dialog (any disk/directory).
- File tree explorer with CRUD operations (create `.tex`, `.bib`, folders, rename, delete, drag-and-drop images).
- CodeMirror 6 editor with LaTeX syntax highlighting, line numbers, and multi-tab support.
- Rust compiler runner: executes `pdflatex` / `xelatex` / `tectonic` in the project directory, streams stdout/stderr, and parses `.log` errors/warnings into clickable diagnostics.
- Side-by-side **PDF.js** viewer with zoom, page navigation, and auto-reload on successful compile.
- **Export to PDF & ZIP**: Save compiled `.pdf` to any chosen path, or export clean project source (`.tex`, `.bib`, `.cls`, images; excluding `.build/` temp files) as a `.zip` archive.
- **Exit Criteria**: User can create a folder on `D:\`, write `main.tex`, compile to `main.pdf`, export to `.pdf`/`.zip`, and click log errors to jump to the exact line.

### Phase 2 — STEM Equations & Productivity UX
- **Instant Inline Preview**: Integrate KaTeX + `katex/contrib/mhchem` for live rendering of `$ ... $`, `\[ ... \]`, `\ce{...}`, and physics macros (`\bra`, `\ket`, `\dv`, `\pdv`).
- **STEM Symbol & Equation Palette**: Tabbed quick-insert toolbar for Math, Physics, and Chemistry snippets.
- **Smart Preamble Helper**: Detect `\ce{}`, `\qty{}`, `\bra{}` and offer one-click insertion of `\usepackage[version=4]{mhchem}`, `siunitx`, `braket`, `amsmath`.
- **STEM Starter Templates**: Math/Theorem Notes, Physics Lab Report, Chemistry Paper, IEEE/Article templates.
- **Bidirectional SyncTeX**: Click PDF → jump to `.tex` line; `Ctrl+Click` code → highlight PDF location.
- **Exit Criteria**: Math, physics, and chemistry documents preview live and compile cleanly with bidirectional SyncTeX.

### Phase 3 — Archive Import & Clean Build Artifacts
- **Import ZIP Projects**: Extract `.zip` archives into a chosen folder or active workspace with zip-slip protection and single-root folder stripping.
- **Direct `.tex` Opening & Drag-and-Drop**: Open any existing `.tex` file directly (without creating a dummy `main.tex`), with Latin-1/Windows-1252 fallback and BOM stripping.
- **Clean `.build/` Isolation**: Keep intermediate files and compiled `.pdf` inside `.build/` until the user explicitly clicks **Export PDF**.
- **Exit Criteria**: Users can import Overleaf/GitHub ZIPs, open standalone `.tex` files, and preview crisp high-DPI PDFs without root directory clutter.

### Phase 4 — Local Snapshots, Preflight & Packaging
- **Local Snapshot Timeline**: Lightweight automatic snapshots in `.diskleaf/snapshots/` before builds, with diff & restore.
- **Preflight Check**: Report unresolved `\ref`/`\cite`, missing image paths, and overfull `\hbox` warnings.
- **Zero-Config Tectonic Support**: Optional one-click Tectonic binary download/cache for users without MiKTeX/TeX Live.
- **Installer Build**: Package Windows `.msi` / `.exe` (and macOS/Linux targets).

### Phase 5 — Android Shell & Offline WASM Compilation
- **Platform-Split Shells**: Separate `WindowsShell` and `AndroidShell` with responsive routing and a first-run `LegalModal`.
- **On-Device BusyTeX WASM**: Integrate `texlyre-busytex` (`public/core/busytex/`) with `read_file_bytes` / `write_file_bytes` IPC for offline `pdfLaTeX`, `XeLaTeX`, and `LuaLaTeX` PDF builds on Android.
- **Android Packaging**: Generate Tauri v2 Android Gradle project (`src-tauri/gen/android/`) and mobile-first `OfflineLatexPreview`.

---

## 3. Key Risks & Mitigations
| Risk | Impact | Mitigation |
| :--- | :--- | :--- |
| User has no TeX distribution installed | Cannot compile PDFs | Detect MiKTeX/TeX Live on startup (including standard Windows paths); offer one-click Tectonic download |
| Large multi-file PDF builds feel slow | Sluggish UX | Manual/shortcut `Ctrl+S` builds, cancel support, and instant KaTeX preview for equations |
| Unbounded `.log` / temp files clutter user folder | Messy project directory | Output all build artifacts (`.aux`, `.log`, `.synctex.gz`, `.pdf`) into `.build/` and export PDF only on demand |
