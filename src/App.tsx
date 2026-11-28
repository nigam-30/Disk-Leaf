import { useEffect, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  BookOpen,
  Download,
  FileCode2,
  FileDown,
  FileEdit,
  FolderOpen,
  FolderPlus,
  FolderTree,
  FolderUp,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  RefreshCw,
  Square,
} from "lucide-react";
import { SidebarPanel } from "./components/Sidebar/SidebarPanel";
import { CodeEditor } from "./components/Editor/CodeEditor";
import { PdfViewer } from "./components/Preview/PdfViewer";
import { DiagnosticsDrawer } from "./components/Diagnostics/DiagnosticsDrawer";
import { SnapshotDiffModal } from "./components/Sidebar/SnapshotDiffModal";
import { NewProjectModal } from "./components/Workspace/NewProjectModal";
import diskleafLogo from "./assets/diskleaf-logo.svg";
import { onCompileStdout, onFsChanged } from "./services/tauriApi";
import { useWorkspaceStore } from "./store/workspaceStore";
import { useResponsiveLayout } from "./hooks/useResponsiveLayout";
import "./App.css";

type MobilePane = "files" | "editor" | "pdf" | "problems";

function App() {
  const [newProjectOpen, setNewProjectOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(265);
  const [editorRatio, setEditorRatio] = useState(50);
  const [draggingPane, setDraggingPane] = useState<"sidebar" | "split" | null>(null);
  const [mobilePane, setMobilePane] = useState<MobilePane>("editor");
  const splitMainRef = useRef<HTMLDivElement | null>(null);

  const { isMobileLayout, isAndroid } = useResponsiveLayout();

  const {
    engines,
    enginesLoading,
    selectedEngine,
    rootPath,
    workspaceName,
    activeTabPath,
    jumpTarget,
    pendingSnippet,
    compileSuccess,
    diagnostics,
    mobileWorkspaces,
    compiling,
    pdfRelPath,
    statusMessage,
    errorMessage,
    initPlatform,
    scanEngines,
    setSelectedEngine,
    openFolderPicker,
    openFolderPath,
    openTexFilePicker,
    importZipPicker,
    closeWorkspace,
    compileActiveProject,
    cancelCompile,
    exportCompiledPdf,
    exportSourceZip,
    appendStdoutLine,
    refreshFileTree,
    importFile,
    clearMessages,
    installingTectonic,
    installZeroConfigTectonic,
    installingLatexLibs,
    installOverleafLatexLibraries,
  } = useWorkspaceStore();

  const prevCompilingRef = useRef(false);

  useEffect(() => {
    void initPlatform();
    void scanEngines();
  }, [initPlatform, scanEngines]);

  // Auto-switch mobile pane when opening a file, inserting a snippet, jumping to error, or finishing a build
  useEffect(() => {
    if (isMobileLayout && jumpTarget) {
      setMobilePane("editor");
    }
  }, [isMobileLayout, jumpTarget]);

  useEffect(() => {
    if (isMobileLayout && pendingSnippet) {
      setMobilePane("editor");
    }
  }, [isMobileLayout, pendingSnippet]);

  useEffect(() => {
    if (isMobileLayout && activeTabPath && mobilePane === "files") {
      setMobilePane("editor");
    }
  }, [isMobileLayout, activeTabPath]);

  useEffect(() => {
    const finishedSuccess =
      prevCompilingRef.current && !compiling && compileSuccess === true;
    prevCompilingRef.current = compiling;
    if (isMobileLayout && finishedSuccess) {
      setMobilePane("pdf");
    }
  }, [isMobileLayout, compiling, compileSuccess]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        setSidebarCollapsed((c) => !c);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!draggingPane) return;
    const onPointerMove = (e: PointerEvent) => {
      const container = splitMainRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (draggingPane === "sidebar") {
        const nextWidth = Math.min(480, Math.max(180, e.clientX - rect.left));
        setSidebarWidth(nextWidth);
      } else if (draggingPane === "split") {
        const sidebarActual = sidebarCollapsed ? 40 : sidebarWidth + 5;
        const remainingWidth = Math.max(360, rect.width - sidebarActual - 5);
        const relX = e.clientX - rect.left - sidebarActual;
        const pct = Math.min(80, Math.max(20, (relX / remainingWidth) * 100));
        setEditorRatio(pct);
      }
    };
    const onPointerUp = () => setDraggingPane(null);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
    };
  }, [draggingPane, sidebarCollapsed, sidebarWidth]);

  useEffect(() => {
    let unlistenStdout: (() => void) | undefined;
    let unlistenFs: (() => void) | undefined;
    let unlistenDrop: (() => void) | undefined;
    let fsDebounceTimer: number | undefined;

    void onCompileStdout((ev) => {
      appendStdoutLine(ev.line);
    }).then((fn) => {
      unlistenStdout = fn;
    });

    void onFsChanged(() => {
      if (fsDebounceTimer !== undefined) {
        window.clearTimeout(fsDebounceTimer);
      }
      fsDebounceTimer = window.setTimeout(() => {
        fsDebounceTimer = undefined;
        void refreshFileTree();
      }, 250);
    }).then((fn) => {
      unlistenFs = fn;
    });

    void getCurrentWebview()
      .onDragDropEvent((event) => {
        if (event.payload.type === "drop") {
          for (const path of event.payload.paths) {
            void importFile(path);
          }
        }
      })
      .then((fn) => {
        unlistenDrop = fn;
      });

    return () => {
      if (fsDebounceTimer !== undefined) {
        window.clearTimeout(fsDebounceTimer);
      }
      unlistenStdout?.();
      unlistenFs?.();
      unlistenDrop?.();
    };
  }, [appendStdoutLine, refreshFileTree, importFile]);

  const compilerEngines = engines.filter((e) => e.category === "engine");
  const hasAnyCompiler = compilerEngines.some((e) => e.available);
  const tectonicAvailable = engines.some(
    (e) => e.id === "tectonic" && e.available
  );
  const errorCount = diagnostics.filter((d) => d.severity === "error").length;

  return (
    <div className={`app-shell ${isMobileLayout ? "app-shell-mobile" : ""}`}>
      <header className="topbar">
        <div className="topbar-left">
          {rootPath && isMobileLayout ? (
            <button
              type="button"
              className="icon-btn"
              onClick={closeWorkspace}
              title="Back to Projects"
            >
              <ArrowLeft size={16} />
            </button>
          ) : (
            <img src={diskleafLogo} className="brand-logo" alt="DiskLeaf" />
          )}
          <span className="brand-name">
            {rootPath && isMobileLayout ? workspaceName ?? "DiskLeaf" : "DiskLeaf"}
          </span>

          {rootPath && !isMobileLayout && (
            <button
              type="button"
              className="icon-btn"
              onClick={() => setSidebarCollapsed((c) => !c)}
              title={
                sidebarCollapsed
                  ? "Show Project Sidebar (Ctrl+B)"
                  : "Hide Project Sidebar (Ctrl+B)"
              }
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen size={15} />
              ) : (
                <PanelLeftClose size={15} />
              )}
            </button>
          )}

          {!isMobileLayout && (
            <>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setNewProjectOpen(true)}
                title="Create a new project folder on disk"
              >
                <FolderPlus size={14} />
                New Folder
              </button>

              {!isAndroid && (
                <>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => void openFolderPicker()}
                  >
                    <FolderOpen size={14} />
                    {rootPath ? "Switch Folder" : "Open Folder"}
                  </button>

                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => void openTexFilePicker()}
                    title="Open an existing .tex file"
                  >
                    <FileCode2 size={14} />
                    Open .tex
                  </button>
                </>
              )}
            </>
          )}

          {rootPath && !isMobileLayout && (
            <span className="workspace-path" title={rootPath}>
              {workspaceName} — {rootPath}
            </span>
          )}
        </div>

        <div className="topbar-right">
          {!isMobileLayout && (
            <select
              className="engine-select"
              value={selectedEngine}
              onChange={(e) => setSelectedEngine(e.target.value)}
              aria-label="TeX Engine"
            >
              {compilerEngines.map((eng) => (
                <option key={eng.id} value={eng.id} disabled={!eng.available}>
                  {eng.name}
                  {eng.available ? "" : " (not installed)"}
                </option>
              ))}
            </select>
          )}

          {rootPath && (
            <>
              {!isAndroid && !hasAnyCompiler && !tectonicAvailable && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={installingTectonic}
                  onClick={() => void installZeroConfigTectonic()}
                  title="Install zero-config Tectonic LaTeX engine"
                >
                  <Download size={14} />
                  {installingTectonic ? "Installing..." : "Install Tectonic"}
                </button>
              )}

              {compiling ? (
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => void cancelCompile()}
                >
                  <Square size={13} />
                  Stop
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!hasAnyCompiler}
                  onClick={() => void compileActiveProject()}
                  title="Save & Compile (Ctrl+S)"
                >
                  <Play size={13} />
                  Compile
                </button>
              )}

              <button
                type="button"
                className="btn btn-secondary"
                disabled={!pdfRelPath}
                onClick={() => void exportCompiledPdf()}
                title="Export Compiled PDF"
              >
                <FileDown size={14} />
                {!isMobileLayout && "Export PDF"}
              </button>

              {!isMobileLayout && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => void importZipPicker()}
                  title="Import Project or Files from .zip"
                >
                  <FolderUp size={14} />
                  Import ZIP
                </button>
              )}

              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void exportSourceZip()}
                title="Export Clean Project Source (.zip)"
              >
                <Archive size={14} />
                {!isMobileLayout && "Export ZIP"}
              </button>
            </>
          )}
        </div>
      </header>

      {(errorMessage || statusMessage) && (
        <div
          className={`status-banner ${
            errorMessage ? "status-banner-error" : "status-banner-info"
          }`}
        >
          <span>{errorMessage ?? statusMessage}</span>
          <button
            type="button"
            className="banner-close"
            onClick={clearMessages}
            aria-label="Dismiss"
          >
            ×
          </button>
        </div>
      )}

      {!rootPath ? (
        <main className="welcome-wrap">
          <div className="welcome-card">
            <h1>Local-First LaTeX Studio</h1>
            <p className="muted">
              {isAndroid
                ? "Create or import a LaTeX project into local app storage to edit, preview math with KaTeX, and export clean ZIP archives offline."
                : "Open or create any folder on your disk (C:\\, D:\\, USB, or Git repo) to start writing and compiling LaTeX offline."}
            </p>
            <div className="welcome-actions">
              <button
                type="button"
                className="btn btn-primary btn-lg"
                onClick={() => setNewProjectOpen(true)}
              >
                <FolderPlus size={16} />
                Create New Project
              </button>
              {!isAndroid && (
                <>
                  <button
                    type="button"
                    className="btn btn-secondary btn-lg"
                    onClick={() => void openFolderPicker()}
                  >
                    <FolderOpen size={16} />
                    Open Existing Folder
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-lg"
                    onClick={() => void openTexFilePicker()}
                  >
                    <FileCode2 size={16} />
                    Open Existing .tex File
                  </button>
                </>
              )}
              <button
                type="button"
                className="btn btn-secondary btn-lg"
                onClick={() => void importZipPicker()}
              >
                <FolderUp size={16} />
                Import ZIP Project
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-lg"
                disabled={enginesLoading}
                onClick={() => void scanEngines()}
              >
                <RefreshCw size={15} />
                {enginesLoading ? "Scanning..." : "Re-scan Toolchain"}
              </button>
              {!isAndroid && !tectonicAvailable && (
                <button
                  type="button"
                  className="btn btn-secondary btn-lg"
                  disabled={installingTectonic}
                  onClick={() => void installZeroConfigTectonic()}
                >
                  <Download size={15} />
                  {installingTectonic
                    ? "Installing Tectonic..."
                    : "Install Tectonic (Zero-Config)"}
                </button>
              )}
              {!isAndroid && (
                <button
                  type="button"
                  className="btn btn-secondary btn-lg"
                  disabled={installingLatexLibs || installingTectonic}
                  onClick={() => void installOverleafLatexLibraries()}
                  title="Install Overleaf/Prism standard LaTeX packages & enable auto-install"
                >
                  <Download size={15} />
                  {installingLatexLibs
                    ? "Installing LaTeX Libraries..."
                    : "Install Overleaf/Prism Libraries"}
                </button>
              )}
            </div>

            {mobileWorkspaces.length > 0 && (
              <div className="mobile-projects-section">
                <h2 className="mobile-projects-heading">Local App Projects</h2>
                <div className="mobile-projects-list">
                  {mobileWorkspaces.map((ws) => (
                    <button
                      key={ws.rootPath}
                      type="button"
                      className="mobile-project-card"
                      onClick={() => void openFolderPath(ws.rootPath)}
                    >
                      <FolderOpen size={16} className="icon-folder" />
                      <span>{ws.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="engine-grid">
              {engines.map((engine) => (
                <div
                  key={engine.id}
                  className={`engine-card ${
                    engine.available ? "engine-ok" : "engine-missing"
                  }`}
                >
                  <div className="engine-top">
                    <strong>{engine.name}</strong>
                    <span
                      className={`badge ${
                        engine.available ? "badge-ok" : "badge-missing"
                      }`}
                    >
                      {engine.available ? "Available" : "Not Found"}
                    </span>
                  </div>
                  <p className="engine-meta">
                    {engine.version ?? "Not installed on PATH"}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </main>
      ) : isMobileLayout ? (
        <div className="workspace-body workspace-body-mobile">
          <div className="mobile-pane-host">
            <div className={`mobile-pane-slot ${mobilePane === "files" ? "" : "mobile-pane-hidden"}`}>
              <SidebarPanel
                collapsed={false}
                width={320}
                onToggleCollapse={() => setMobilePane("editor")}
              />
            </div>
            <div className={`mobile-pane-slot ${mobilePane === "editor" ? "" : "mobile-pane-hidden"}`}>
              <CodeEditor />
            </div>
            <div className={`mobile-pane-slot ${mobilePane === "pdf" ? "" : "mobile-pane-hidden"}`}>
              <PdfViewer />
            </div>
            <div className={`mobile-pane-slot ${mobilePane === "problems" ? "" : "mobile-pane-hidden"}`}>
              <DiagnosticsDrawer />
            </div>
          </div>

          <nav className="mobile-bottom-nav" aria-label="Workspace Navigation">
            <button
              type="button"
              className={`mobile-nav-btn ${mobilePane === "files" ? "mobile-nav-btn-active" : ""}`}
              onClick={() => setMobilePane("files")}
            >
              <FolderTree size={16} />
              <span>Files</span>
            </button>
            <button
              type="button"
              className={`mobile-nav-btn ${mobilePane === "editor" ? "mobile-nav-btn-active" : ""}`}
              onClick={() => setMobilePane("editor")}
            >
              <FileEdit size={16} />
              <span>Editor</span>
            </button>
            <button
              type="button"
              className={`mobile-nav-btn ${mobilePane === "pdf" ? "mobile-nav-btn-active" : ""}`}
              onClick={() => setMobilePane("pdf")}
            >
              <BookOpen size={16} />
              <span>PDF</span>
            </button>
            <button
              type="button"
              className={`mobile-nav-btn ${mobilePane === "problems" ? "mobile-nav-btn-active" : ""}`}
              onClick={() => setMobilePane("problems")}
            >
              <AlertTriangle size={16} />
              <span>
                Problems{errorCount > 0 ? ` (${errorCount})` : ""}
              </span>
            </button>
          </nav>
        </div>
      ) : (
        <div className="workspace-body">
          <div className="split-main" ref={splitMainRef}>
            <SidebarPanel
              collapsed={sidebarCollapsed}
              width={sidebarWidth}
              onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
            />
            {!sidebarCollapsed && (
              <div
                className={`pane-resizer ${
                  draggingPane === "sidebar" ? "pane-resizer-active" : ""
                }`}
                onPointerDown={() => setDraggingPane("sidebar")}
                onDoubleClick={() => setSidebarWidth(265)}
                title="Drag to resize sidebar (double-click to reset)"
              />
            )}
            <div
              className="split-pane-editor"
              style={{ flex: `0 0 calc(${editorRatio}% - 2.5px)` }}
            >
              <CodeEditor />
            </div>
            <div
              className={`pane-resizer ${
                draggingPane === "split" ? "pane-resizer-active" : ""
              }`}
              onPointerDown={() => setDraggingPane("split")}
              onDoubleClick={() => setEditorRatio(50)}
              title="Drag to resize Editor / PDF Preview (double-click to reset 50/50)"
            />
            <div
              className="split-pane-preview"
              style={{ flex: `1 1 calc(${100 - editorRatio}% - 2.5px)` }}
            >
              <PdfViewer />
            </div>
          </div>
          <DiagnosticsDrawer />
        </div>
      )}

      <SnapshotDiffModal />
      <NewProjectModal
        open={newProjectOpen}
        onClose={() => setNewProjectOpen(false)}
      />
    </div>
  );
}

export default App;
