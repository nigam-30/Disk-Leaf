# DiskLeaf — Project Blueprint

## 1. Repository & Directory Structure
```text
Disk_Leaf/
├── design-system/
│   └── diskleaf-android/         # MASTER.md, tokens.json, preview.html
├── docs/
│   ├── 01-project-plan.md
│   ├── 02-what-and-why.md
│   ├── 03-architecture.md
│   ├── 04-blueprint.md
│   └── diagrams/
│       ├── architecture-flow.svg
│       └── blueprint-diagram.svg
├── public/
│   ├── core/busytex/             # BusyTeX WASM + TeX Live data bundle
│   └── diskleaf-logo.svg
├── src/                          # React + TypeScript Frontend
│   ├── main.tsx
│   ├── App.tsx                   # Platform router (WindowsShell / AndroidShell) + LegalModal
│   ├── store/                    # Zustand / App State (workspace, tabs, compile, snapshots)
│   ├── platforms/
│   │   ├── android/              # AndroidShell, OfflineLatexPreview, android.css
│   │   └── windows/              # WindowsShell, windows.css
│   ├── components/
│   │   ├── Sidebar/              # FileTree, Outline, Templates, Snapshots
│   │   ├── Workspace/            # NewProjectModal (create folder + pick template)
│   │   ├── Legal/                # LegalModal (Privacy Policy & User Agreement)
│   │   ├── Editor/               # CodeMirror6 wrapper, KaTeX inline preview, STEM palette
│   │   ├── Preview/              # PDF.js viewer, zoom/page controls, SyncTeX overlay
│   │   └── Diagnostics/          # Log drawer, clickable error/warning list, preflight
│   ├── services/
│   │   ├── tauriApi.ts           # Typed wrappers around Tauri invoke() & events
│   │   ├── wasmLatexCompiler.ts  # BusyTeX WASM on-device compiler (Android/mobile)
│   │   ├── latexDiagnostics.ts   # Log parser, preflight check & preamble package detector
│   │   └── stemSnippets.ts       # Math, Physics, Chemistry snippet definitions
│   └── templates/                # Math, Physics, Chemistry, Article starter .tex files
├── src-tauri/                    # Rust Backend (Tauri v2)
│   ├── Cargo.toml
│   ├── tauri.conf.json
│   ├── gen/android/              # Generated Tauri Android Gradle project
│   └── src/
│       ├── main.rs
│       ├── lib.rs
│       ├── commands/
│       │   ├── fs_ops.rs         # open_workspace, read/write text & bytes, import/export ZIP & PDF
│       │   ├── compiler.rs       # detect_engines, install_tectonic, compile_project, stop_compile
│       │   ├── snapshots.rs      # create/list/diff/restore local snapshots
│       │   └── synctex.rs        # synctex_forward, synctex_inverse
│       └── watcher.rs            # File system watcher emitting fs:changed
└── package.json
```

---

## 2. Core Tauri IPC Contracts

### Filesystem & Workspace
- `open_workspace(rootPath, createStarterIfEmpty?) -> WorkspaceInfo { rootPath, name, files[] }`
- `list_workspace_files(root) -> WorkspaceEntry[]`
- `read_file_text(root, relPath) -> string` *(10 MB size cap, NUL-byte binary guard, BOM strip)*
- `write_file_text(root, relPath, content) -> void`
- `create_entry(root, relPath, kind: "file" | "dir") -> void`
- `rename_entry(root, oldRelPath, newRelPath) -> void`
- `delete_entry(root, relPath) -> void` *(UI confirms before permanent deletion)*
- `import_external_file(root, srcPath, destRelPath) -> void`
- `read_pdf_bytes(root, pdfRelPath) -> Uint8Array` *(async `spawn_blocking`)*
- `read_file_bytes(root, relPath) -> Uint8Array` *(binary asset read for BusyTeX WASM)*
- `write_file_bytes(root, relPath, bytes) -> void` *(binary output write for BusyTeX `.build/*.pdf`)*
- `export_pdf(root, pdfRelPath, destPath) -> void`
- `export_project_zip(root, destZipPath, excludeBuildArtifacts?: boolean) -> void` *(async `spawn_blocking`, symlink-safe)*
- `import_project_zip(zipPath, destDir, stripSingleRoot?: boolean) -> void` *(async `spawn_blocking`, 10k entries / 512 MB cap)*
- `get_platform_info() -> PlatformInfo`, `get_mobile_workspaces_root() -> string`, `list_mobile_workspaces() -> MobileWorkspaceSummary[]`

### Compiler & Diagnostics
- `detect_tex_engines() -> EngineInfo[]` *(parallel `JoinSet` probe for `pdflatex`, `xelatex`, `lualatex`, `tectonic`, `biber`, `synctex`)*
- `install_tectonic() -> EngineInfo` & `install_latex_libraries() -> string`
- `compile_project(root, entryFile, engine, buildDir?) -> CompileResult` *(cached tool paths, `-no-shell-escape`, 120s timeout, bounded 2 MB log)*
- `stop_compile() -> void`
- Events: `compile:stdout` *(50 ms throttled)*, `fs:changed`

### SyncTeX & Snapshots
- `synctex_forward(root, pdfPath, texFile, line, col) -> { page, x, y } | null`
- `synctex_inverse(root, pdfPath, page, x, y) -> { texFile, line } | null`
- `create_snapshot(root, label?) -> SnapshotInfo`
- `list_snapshots(root) -> SnapshotInfo[]`
- `diff_snapshot(root, snapshotId) -> SnapshotFileDiff[]`
- `restore_snapshot(root, snapshotId) -> void`

---

## 3. UI Layout Blueprint
- **Desktop (`WindowsShell`)**:
  - **Top Bar**: **New Folder** | **Open / Switch Folder** | **Open .tex** | Project Name & Disk Path | Engine Selector (`pdflatex` / `xelatex` / `lualatex` / `tectonic`) | **Compile** (`Ctrl+S`) | **Export PDF** | **Import ZIP** | **Export ZIP** | **Legal**.
  - **Left Sidebar (Collapsible)**: **Files**, **Outline**, **STEM Palette**, **Templates**, **Snapshots**.
  - **Center Pane**: Multi-tab **CodeMirror 6** editor + floating/inline **KaTeX + mhchem** equation preview card.
  - **Right Pane**: Native Vector / **PDF.js** live viewer with toolbar (Zoom, Page X/Y, Dark Invert, SyncTeX toggle).
  - **Bottom Drawer (Collapsible)**: **Problems**, **Preflight**, & **Raw TeX Log**.
- **Android / Mobile (`AndroidShell`)**:
  - **Compact Header**: Project switcher, engine picker (`pdfLaTeX` / `XeLaTeX` / `LuaLaTeX` via BusyTeX WASM), **Compile**, and overflow/build sheet.
  - **4-Tab Bottom Navigation**: **Files** | **Editor** (with touch symbol bar) | **PDF** (toggles between `OfflineLatexPreview` KaTeX mode and compiled `PdfViewer`) | **Problems**.
  - **First-Run Gate (`LegalModal`)**: Privacy Policy & User Agreement modal required on initial launch.

---

## 4. STEM Package Matrix
| Domain | Core Packages | Live KaTeX Preview |
| :--- | :--- | :--- |
| **Mathematics** | `amsmath`, `amssymb`, `amsthm`, `mathtools`, `bm` | Native KaTeX |
| **Physics** | `physics`, `braket`, `siunitx`, `tensor`, `tikz`, `pgfplots` | KaTeX + custom `\bra`/`\ket`/`\dv` macros; `tikz` via PDF |
| **Chemistry** | `mhchem`, `chemfig`, `chemmacros` | `katex/contrib/mhchem` for `\ce{}`; `chemfig` via PDF |
