<p align="center">
  <img src="docs/banners/github-banner-split-showcase.svg" alt="DiskLeaf — Local-First LaTeX Studio" width="100%" />
</p>

# DiskLeaf🥬

**First-Local, Server-Independent LaTeX Writer & Compiler**

DiskLeaf is a lightweight native desktop LaTeX studio built with **Tauri v2 (Rust)**, **React**, **TypeScript**, **CodeMirror 6**, **WebView2 Native PDF / PDF.js**, and **KaTeX**.

---

## Features
- **Local Disk Workspaces**: Create a new project folder directly inside DiskLeaf (with starter template selection), open any existing folder on any drive (`C:\`, `D:\`, USB, Git repos), open existing `.tex` files directly, or import `.zip` project archives (with automatic single-root folder stripping).
- **Local TeX Compilation**: Auto-detects `pdflatex`, `xelatex`, `lualatex`, `tectonic`, `biber`, and `synctex`, with optional one-click zero-config **Tectonic** installation.
- **Clean Project Folders**: Build artifacts and compiled PDFs stay inside `.build/` so your project root stays clean; export your compiled `.pdf` or clean `.zip` source archive only when you choose.
- **Crisp Vector PDF Preview & SyncTeX**: Renders with WebView2's native vector PDF viewer at any zoom level (`10%`–`500%`), with a one-click toggle to PDF.js SyncTeX click-to-jump mode and `Ctrl+Click` forward sync.
- **IDE-Style Resizable Layout**: Collapsible project sidebar (`Ctrl+B`), draggable split-pane resizers, and a collapsible diagnostics/preflight/log drawer.
- **STEM Support**: Instant KaTeX + `mhchem` inline math/chemistry preview, STEM equation palette, smart preamble package detector, and starter templates.
- **Diagnostics, Preflight & Snapshots**: Clickable TeX log errors/warnings, preflight checks for unresolved `\ref`/`\cite` or missing images, and local `.diskleaf/snapshots/` history with diff and restore.

### What's New in v0.1.4
- **Self-Contained LaTeX Toolchain & Libraries (`$INSTDIR`)**:
  - The Windows NSIS installer now installs **Tectonic** (`$INSTDIR\bin`) and portable **TinyTeX** (`pdflatex`, `xelatex`, `lualatex`, `tlmgr` in `$INSTDIR\tex`) along with Overleaf/Prism core CTAN packages directly inside DiskLeaf's own install directory, so compiling continues to work even if MiKTeX or system TeX Live is absent or removed.
- **Compiler Discovery & UI Availability**:
  - Backend binary lookup (`compiler.rs`) prioritizes DiskLeaf's bundled `bin/` and `tex/` directories before checking `PATH` or external MiKTeX/TeX Live installations, and prepends the active compiler's `bin` folder to `PATH` during builds.
  - Frontend runs `scanEngines()` on startup and marks any missing compilers as `(not installed)` in the toolbar dropdown.

### What's New in v0.1.3
- **Faster PDF Compilation & Non-Blocking I/O**:
  - Pre-compile auto-snapshots now run non-blocking in the background and skip redundant file copies via an FNV-1a `(rel_path, size, mtime)` fingerprint when no tracked sources changed.
  - Discovered TeX binary paths are cached in `TOOL_PATH_CACHE`, `detect_tex_engines` probes all 6 tools in parallel (`tokio::task::JoinSet`), and heavy ZIP/PDF/snapshot/SyncTeX operations run on `tokio::task::spawn_blocking`.
  - Bounded `.log` reads (`File::take` up to 2 MB) and 50 ms throttled `compile:stdout` streaming.
- **Smoother PDF Viewer & Editor Responsiveness**:
  - `PdfViewer` caches the parsed `PDFDocumentProxy` across zoom changes (eliminating full PDF re-parsing on zoom), caps canvas DPR at `2`, and bounds offscreen page canvases.
  - Bounded `extractMathAtCursor` to a `±4000`-character window around the cursor, gated `parseOutline` to when the Outline tab is visible, fixed `\\%` comment stripping and log file paths with spaces, and synced closed/deleted tabs on snapshot restore.
- **Security & Safety Hardening**:
  - Symlink filtering in `export_project_zip` and `collect_workspace_sources`, `10 MB` + binary NUL-byte guards in `read_file_text`, directory cleanup on aborted ZIP imports, `--proto =https --tlsv1.2` + single-binary extraction for non-Windows Tectonic downloads, leading-`-` filename guards in SyncTeX, and a confirmation prompt before permanent file/folder deletion.

### What's New in v0.1.2
- **Zero-Wait Startup & Automatic Tectonic Setup**: Removed redundant startup toolchain/library scanning; **Tectonic** is the default engine (installed automatically by the setup installer, or on-demand on first compile), while `pdfLaTeX`, `XeLaTeX`, and `LuaLaTeX` remain selectable in the toolbar.
- **Security Hardening**:
  - Backend-enforced `AuthorizedWorkspaces` guard across all filesystem, compiler, snapshot, and SyncTeX IPC commands.
  - Fail-closed `resolve_safe_path` canonicalization, symlink/junction guards in file tree traversal, and strict Content Security Policy (`tauri.conf.json`) with `trust: false` in KaTeX.
  - `-no-shell-escape` enforced for `pdflatex`/`xelatex`/`lualatex`, CLI flag injection guards, 120s compile timeout, and 2 MB log/output caps.
  - Hardened ZIP imports (10,000-entry limit, 512 MB uncompressed cap, `.git`/`.diskleaf` exclusion, and cleanup on abort) and verified pre-restore safety snapshots.
- **RAM & Performance Optimizations**:
  - Automatic offscreen PDF `<canvas>` eviction in `PdfViewer` to bound WebView2 GPU/RAM usage on large documents.
  - 8-tab LRU cap for the CodeMirror `EditorState` cache, 250-line stdout buffer cap, and size-bounded preflight/snapshot diffing.
  - Race-free dirty-state tracking in `saveTab` / `saveAllDirtyTabs`.

---

## Download & Install (For Users)

1. Go to the **Releases** section on GitHub (right sidebar → **Releases**).
2. Download the latest Windows installer:
   - `DiskLeaf_<version>_x64-setup.exe` (NSIS Setup Installer)
3. Run the installer and launch **DiskLeaf**.
4. **TeX Engine**: The installer sets up **Tectonic** and portable **TinyTeX** (`pdflatex`, `xelatex`, `lualatex` + core packages) directly inside DiskLeaf's install directory, and DiskLeaf also detects **MiKTeX** or **TeX Live** if present on your system.

> **Tip for MiKTeX Users:** If your `.tex` files use `\usepackage[T1]{fontenc}`, ensure the `cm-super` package is installed in MiKTeX Console (and run `initexmf --mkmaps`) or add `\usepackage{lmodern}` so PDFs embed scalable Type 1 vector fonts.

---

## Architecture & Blueprint

### System Architecture Flow
<p align="center">
  <img src="docs/diagrams/architecture-flow.svg" alt="DiskLeaf Architecture Flow Diagram" width="100%" />
</p>

### Application & Module Blueprint
<p align="center">
  <img src="docs/diagrams/blueprint-diagram.svg" alt="DiskLeaf Application & Module Blueprint" width="100%" />
</p>

### Documentation Index
- [Project Plan](docs/01-project-plan.md)
- [What We Are Building & Why](docs/02-what-and-why.md)
- [System Architecture](docs/03-architecture.md)
- [Project Blueprint & IPC Contracts](docs/04-blueprint.md)

---

## Developer Guide

### Repository Structure
```text
Disk_Leaf/
├── docs/
│   ├── 01-project-plan.md
│   ├── 02-what-and-why.md
│   ├── 03-architecture.md
│   ├── 04-blueprint.md
│   ├── banners/
│   │   └── github-banner-split-showcase.svg
│   └── diagrams/
│       ├── architecture-flow.svg
│       └── blueprint-diagram.svg
├── public/
│   └── diskleaf-logo.svg
├── src/                          # React + TypeScript Frontend
│   ├── components/
│   │   ├── Diagnostics/          # Log, Problems & Preflight drawer
│   │   ├── Editor/               # CodeMirror 6 + KaTeX inline preview
│   │   ├── Preview/              # Native Vector PDF + SyncTeX viewer
│   │   ├── Sidebar/              # FileTree, Outline, STEM, Templates, Snapshots
│   │   └── Workspace/            # NewProjectModal
│   ├── services/                 # Tauri IPC wrappers, diagnostics, STEM snippets
│   ├── store/                    # Zustand workspace state
│   ├── templates/                # STEM starter .tex templates
│   ├── App.tsx
│   └── App.css
├── src-tauri/                    # Rust Backend (Tauri v2)
│   ├── Cargo.toml
│   ├── tauri.conf.json
│   └── src/
│       ├── main.rs
│       ├── lib.rs
│       ├── watcher.rs            # Filesystem watcher (notify)
│       └── commands/
│           ├── compiler.rs       # Engine detection, Tectonic install, TeX runner
│           ├── fs_ops.rs         # Workspace CRUD, import/export ZIP & PDF
│           ├── snapshots.rs      # Local snapshot history, diff & restore
│           └── synctex.rs        # Forward & inverse SyncTeX
└── package.json
```

### Prerequisites
- **Node.js** (v18+ / v20+) & **npm**
- **Rust** (`rustup` stable toolchain)
  - On Windows: Visual Studio Build Tools (C++ workload) **or** `x86_64-pc-windows-gnu` (note: if a 32-bit `C:\MinGW\bin` is on `PATH`, exclude it so `rustc` uses its 64-bit self-contained linker).

### Setup & Commands (For Developers)
Run all commands from the repository root (`Disk_Leaf/`):

```powershell
# 1. Install frontend dependencies
npm install

# 2. Run in development mode (launches Vite + Tauri desktop window)
npm run tauri dev

# 3. Type-check and build only the frontend bundle (outputs to dist/)
npm run build

# 4. Build the production desktop binary and installer (.exe)
npm run tauri build
```

Production outputs are generated at:
- `src-tauri/target/release/diskleaf.exe`
- `src-tauri/target/release/bundle/nsis/DiskLeaf_0.1.4_x64-setup.exe`
