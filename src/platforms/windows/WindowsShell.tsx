import { useEffect, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  Archive,
  FileCode2,
  FileDown,
  FolderOpen,
  FolderPlus,
  FolderUp,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  Square,
} from "lucide-react";
import { SidebarPanel } from "../../components/Sidebar/SidebarPanel";
import { CodeEditor } from "../../components/Editor/CodeEditor";
import { PdfViewer } from "../../components/Preview/PdfViewer";
import { DiagnosticsDrawer } from "../../components/Diagnostics/DiagnosticsDrawer";
import diskleafLogo from "../../assets/diskleaf-logo.svg";
import { useWorkspaceStore } from "../../store/workspaceStore";
import "./windows.css";

interface WindowsShellProps {
  onOpenNewProject: () => void;
  onOpenLegal: () => void;
}

const COMPILER_ENGINES = [
  { id: "tectonic", name: "Tectonic" },
  { id: "pdflatex", name: "pdfLaTeX" },
  { id: "xelatex", name: "XeLaTeX" },
  { id: "lualatex", name: "LuaLaTeX" },
];

export function WindowsShell({ onOpenNewProject, onOpenLegal }: WindowsShellProps) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(265);
  const [editorRatio, setEditorRatio] = useState(50);
  const [draggingPane, setDraggingPane] = useState<"sidebar" | "split" | null>(
    null
  );
  const splitMainRef = useRef<HTMLDivElement | null>(null);

  const {
    engines,
    selectedEngine,
    rootPath,
    workspaceName,
    compiling,
    pdfRelPath,
    statusMessage,
    errorMessage,
    setSelectedEngine,
    openFolderPicker,
    openTexFilePicker,
    importZipPicker,
    compileActiveProject,
    cancelCompile,
    exportCompiledPdf,
    exportSourceZip,
    importFile,
    clearMessages,
  } = useWorkspaceStore();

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
    let unlistenDrop: (() => void) | undefined;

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
      unlistenDrop?.();
    };
  }, [importFile]);

  return (
    <div className="app-shell shell-windows">
      <header className="topbar">
        <div className="topbar-left">
          <img src={diskleafLogo} className="brand-logo" alt="DiskLeaf" />
          <span className="brand-name">DiskLeaf</span>

          {rootPath && (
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

          <button
            type="button"
            className="btn btn-secondary"
            onClick={onOpenNewProject}
            title="Create a new project folder on disk"
          >
            <FolderPlus size={14} />
            New Folder
          </button>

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

          {rootPath && (
            <span className="workspace-path" title={rootPath}>
              {workspaceName} — {rootPath}
            </span>
          )}
        </div>

        <div className="topbar-right">
          <select
            className="engine-select"
            value={selectedEngine}
            onChange={(e) => setSelectedEngine(e.target.value)}
            aria-label="TeX Engine"
          >
            {COMPILER_ENGINES.map((eng) => {
              const info = engines.find((e) => e.id === eng.id);
              const available = info ? info.available : true;
              return (
                <option key={eng.id} value={eng.id} disabled={!available}>
                  {available ? eng.name : `${eng.name} (not installed)`}
                </option>
              );
            })}
          </select>

          {rootPath && (
            <>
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
                Export PDF
              </button>

              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void importZipPicker()}
                title="Import Project or Files from .zip"
              >
                <FolderUp size={14} />
                Import ZIP
              </button>

              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void exportSourceZip()}
                title="Export Clean Project Source (.zip)"
              >
                <Archive size={14} />
                Export ZIP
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
              Open or create any folder on your disk (C:\, D:\, USB, or Git
              repo) to start writing and compiling LaTeX offline.
            </p>
            <div className="welcome-actions">
              <button
                type="button"
                className="btn btn-primary btn-lg"
                onClick={onOpenNewProject}
              >
                <FolderPlus size={16} />
                Create New Project
              </button>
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
              <button
                type="button"
                className="btn btn-secondary btn-lg"
                onClick={() => void importZipPicker()}
              >
                <FolderUp size={16} />
                Import ZIP Project
              </button>
            </div>
            <div style={{ marginTop: "14px", textAlign: "center" }}>
              <button
                type="button"
                className="banner-close"
                style={{ fontSize: "12px", color: "#8b949e", textDecoration: "underline" }}
                onClick={onOpenLegal}
              >
                Privacy Policy &amp; User Agreement
              </button>
            </div>
          </div>
        </main>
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
    </div>
  );
}
