import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  BookOpen,
  Check,
  ChevronDown,
  FileDown,
  FileEdit,
  FolderOpen,
  FolderPlus,
  FolderTree,
  FolderUp,
  Play,
  SlidersHorizontal,
  Square,
  X,
} from "lucide-react";
import { SidebarPanel } from "../../components/Sidebar/SidebarPanel";
import { CodeEditor } from "../../components/Editor/CodeEditor";
import { PdfViewer } from "../../components/Preview/PdfViewer";
import { DiagnosticsDrawer } from "../../components/Diagnostics/DiagnosticsDrawer";
import { OfflineLatexPreview } from "./components/OfflineLatexPreview";
import diskleafLogo from "../../assets/diskleaf-logo.svg";
import { useWorkspaceStore } from "../../store/workspaceStore";
import "./android.css";

type MobilePane = "files" | "editor" | "pdf" | "problems";

interface AndroidShellProps {
  onOpenNewProject: () => void;
  onOpenLegal: () => void;
}

const ANDROID_ENGINES = [
  { id: "pdflatex", name: "pdfLaTeX", tag: "On-Device" },
  { id: "xelatex", name: "XeLaTeX", tag: "Unicode" },
  { id: "lualatex", name: "LuaLaTeX", tag: "Lua" },
];

export function AndroidShell({ onOpenNewProject, onOpenLegal }: AndroidShellProps) {
  const [mobilePane, setMobilePane] = useState<MobilePane>("editor");
  const [previewMode, setPreviewMode] = useState<"katex" | "pdf">("katex");
  const [buildSheetOpen, setBuildSheetOpen] = useState(false);

  const {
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
    setSelectedEngine,
    openFolderPicker,
    openFolderPath,
    importZipPicker,
    closeWorkspace,
    compileActiveProject,
    cancelCompile,
    exportCompiledPdf,
    exportSourceZip,
    clearMessages,
  } = useWorkspaceStore();

  const prevCompilingRef = useRef(false);

  // Auto-switch mobile pane when opening a file, inserting a snippet, jumping to error, or finishing a build
  useEffect(() => {
    if (jumpTarget) {
      setMobilePane("editor");
    }
  }, [jumpTarget]);

  useEffect(() => {
    if (pendingSnippet) {
      setMobilePane("editor");
    }
  }, [pendingSnippet]);

  useEffect(() => {
    if (activeTabPath && mobilePane === "files") {
      setMobilePane("editor");
    }
  }, [activeTabPath, mobilePane]);

  useEffect(() => {
    const finishedSuccess =
      prevCompilingRef.current && !compiling && compileSuccess === true;
    prevCompilingRef.current = compiling;
    if (finishedSuccess) {
      setPreviewMode(pdfRelPath ? "pdf" : "katex");
      setMobilePane("pdf");
    }
  }, [compiling, compileSuccess, pdfRelPath]);

  const errorCount = diagnostics.filter((d) => d.severity === "error").length;

  return (
    <div className="app-shell app-shell-mobile shell-android zen-theme">
      <header className="topbar zen-topbar">
        <div className="topbar-left">
          {rootPath && (
            <button
              type="button"
              className="icon-btn zen-touch-target"
              onClick={closeWorkspace}
              title="Back to Projects"
              aria-label="Back to Projects"
            >
              <ArrowLeft size={18} />
            </button>
          )}
          <img src={diskleafLogo} className="brand-logo" alt="DiskLeaf" />
          <span className="brand-name">
            {rootPath ? workspaceName ?? "DiskLeaf" : "DiskLeaf"}
          </span>
        </div>

        <div className="topbar-right">
          {rootPath && (
            <div className="zen-compile-group">
              {compiling ? (
                <button
                  type="button"
                  className="btn btn-danger zen-compile-btn"
                  onClick={() => void cancelCompile()}
                >
                  <Square size={13} />
                  <span>Stop</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary zen-compile-btn"
                  onClick={() => void compileActiveProject()}
                  title={`Compile with ${selectedEngine}`}
                >
                  <Play size={13} />
                  <span>Compile</span>
                </button>
              )}

              <button
                type="button"
                className="btn btn-secondary zen-options-btn"
                onClick={() => setBuildSheetOpen(true)}
                title="Compiler & Export Options"
                aria-label="Compiler and Export Options"
              >
                <ChevronDown size={15} />
              </button>
            </div>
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
          <div className="welcome-card zen-card">
            <h1>Local-First LaTeX Studio</h1>
            <p className="muted">
              Create or import a LaTeX project into local app storage to edit,
              compile real PDFs offline on-device, and export clean ZIP
              archives.
            </p>
            <div className="welcome-actions">
              <button
                type="button"
                className="btn btn-primary btn-lg zen-cta"
                onClick={onOpenNewProject}
              >
                <FolderPlus size={16} />
                Create New Project
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-lg zen-cta"
                onClick={() => void openFolderPicker()}
              >
                <FolderOpen size={16} />
                Open Folder (File Manager)
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-lg zen-cta"
                onClick={() => void importZipPicker()}
              >
                <FolderUp size={16} />
                Import ZIP Project
              </button>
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

            <div style={{ marginTop: "12px", textAlign: "center" }}>
              <button
                type="button"
                className="banner-close"
                style={{ fontSize: "12px", color: "#94a3b8", textDecoration: "underline", minHeight: "40px" }}
                onClick={onOpenLegal}
              >
                Privacy Policy &amp; User Agreement
              </button>
            </div>
          </div>
        </main>
      ) : (
        <div className="workspace-body workspace-body-mobile">
          <div className="mobile-pane-host">
            <div
              className={`mobile-pane-slot ${
                mobilePane === "files" ? "" : "mobile-pane-hidden"
              }`}
            >
              <SidebarPanel
                collapsed={false}
                width={320}
                onToggleCollapse={() => setMobilePane("editor")}
              />
            </div>
            <div
              className={`mobile-pane-slot ${
                mobilePane === "editor" ? "" : "mobile-pane-hidden"
              }`}
            >
              <CodeEditor />
            </div>
            <div
              className={`mobile-pane-slot ${
                mobilePane === "pdf" ? "" : "mobile-pane-hidden"
              }`}
            >
              <div className="zen-preview-toggle" role="tablist" aria-label="Preview Mode">
                <button
                  type="button"
                  role="tab"
                  aria-selected={previewMode === "katex"}
                  className={`zen-preview-tab ${
                    previewMode === "katex" ? "zen-preview-tab-active" : ""
                  }`}
                  onClick={() => setPreviewMode("katex")}
                >
                  KaTeX Live (Offline)
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={previewMode === "pdf"}
                  className={`zen-preview-tab ${
                    previewMode === "pdf" ? "zen-preview-tab-active" : ""
                  }`}
                  onClick={() => setPreviewMode("pdf")}
                >
                  PDF Output
                </button>
              </div>
              {previewMode === "katex" ? <OfflineLatexPreview /> : <PdfViewer />}
            </div>
            <div
              className={`mobile-pane-slot ${
                mobilePane === "problems" ? "" : "mobile-pane-hidden"
              }`}
            >
              <DiagnosticsDrawer />
            </div>
          </div>

          <nav className="mobile-bottom-nav" aria-label="Workspace Navigation">
            <button
              type="button"
              className={`mobile-nav-btn ${
                mobilePane === "files" ? "mobile-nav-btn-active" : ""
              }`}
              onClick={() => setMobilePane("files")}
            >
              <FolderTree size={16} />
              <span>Files</span>
            </button>
            <button
              type="button"
              className={`mobile-nav-btn ${
                mobilePane === "editor" ? "mobile-nav-btn-active" : ""
              }`}
              onClick={() => setMobilePane("editor")}
            >
              <FileEdit size={16} />
              <span>Editor</span>
            </button>
            <button
              type="button"
              className={`mobile-nav-btn ${
                mobilePane === "pdf" ? "mobile-nav-btn-active" : ""
              }`}
              onClick={() => setMobilePane("pdf")}
            >
              <BookOpen size={16} />
              <span>Preview</span>
            </button>
            <button
              type="button"
              className={`mobile-nav-btn ${
                mobilePane === "problems" ? "mobile-nav-btn-active" : ""
              }`}
              onClick={() => setMobilePane("problems")}
            >
              <AlertTriangle size={16} />
              <span>
                Problems{errorCount > 0 ? ` (${errorCount})` : ""}
              </span>
            </button>
          </nav>
        </div>
      )}

      {buildSheetOpen && (
        <div
          className="zen-sheet-backdrop"
          onClick={() => setBuildSheetOpen(false)}
          role="presentation"
        >
          <div
            className="zen-bottom-sheet"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-label="Compiler and Export Options"
          >
            <div className="zen-sheet-header">
              <div className="zen-sheet-title">
                <SlidersHorizontal size={16} />
                <span>Compiler &amp; Export</span>
              </div>
              <button
                type="button"
                className="icon-btn zen-touch-target"
                onClick={() => setBuildSheetOpen(false)}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            <div className="zen-sheet-section">
              <div className="zen-sheet-label">TeX Compiler Engine</div>
              <div className="zen-engine-list">
                {ANDROID_ENGINES.map((eng) => {
                  const active = selectedEngine === eng.id;
                  return (
                    <button
                      key={eng.id}
                      type="button"
                      className={`zen-engine-row ${
                        active ? "zen-engine-row-active" : ""
                      }`}
                      onClick={() => {
                        setSelectedEngine(eng.id);
                        setBuildSheetOpen(false);
                      }}
                    >
                      <div className="zen-engine-info">
                        <span className="zen-engine-name">{eng.name}</span>
                        <span className="zen-engine-tag">{eng.tag}</span>
                      </div>
                      {active && <Check size={16} className="zen-check" />}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="zen-sheet-section">
              <div className="zen-sheet-label">Project Export</div>
              <div className="zen-export-actions">
                <button
                  type="button"
                  className="btn btn-secondary zen-sheet-btn"
                  disabled={!pdfRelPath}
                  onClick={() => {
                    setBuildSheetOpen(false);
                    void exportCompiledPdf();
                  }}
                >
                  <FileDown size={16} />
                  <span>Export Compiled PDF</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary zen-sheet-btn"
                  onClick={() => {
                    setBuildSheetOpen(false);
                    void exportSourceZip();
                  }}
                >
                  <Archive size={16} />
                  <span>Export Clean ZIP</span>
                </button>
              </div>
            </div>

            <button
              type="button"
              className="banner-close"
              style={{ fontSize: "12px", color: "#94a3b8", textDecoration: "underline", minHeight: "40px", alignSelf: "center" }}
              onClick={() => {
                setBuildSheetOpen(false);
                onOpenLegal();
              }}
            >
              Privacy Policy &amp; User Agreement
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
