import { useMemo, useState } from "react";
import {
  Atom,
  Camera,
  FileCode2,
  FolderTree,
  GitCompare,
  History,
  LayoutTemplate,
  ListTree,
  RotateCcw,
} from "lucide-react";
import { FileTree } from "./FileTree";
import { STEM_SNIPPETS, type StemDomain } from "../../services/stemSnippets";
import { STEM_TEMPLATES } from "../../templates/stemTemplates";
import { useWorkspaceStore } from "../../store/workspaceStore";

type SidebarTab = "files" | "outline" | "stem" | "templates" | "snapshots";

interface OutlineItem {
  level: number;
  title: string;
  line: number;
}

function parseOutline(texContent: string): OutlineItem[] {
  const items: OutlineItem[] = [];
  const lines = texContent.split(/\r?\n/);
  const re = /\\(part|chapter|section|subsection|subsubsection)\*?\{([^}]+)\}/;
  const levelMap: Record<string, number> = {
    part: 0,
    chapter: 0,
    section: 1,
    subsection: 2,
    subsubsection: 3,
  };

  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(re);
    if (match) {
      items.push({
        level: levelMap[match[1]] ?? 1,
        title: match[2].trim(),
        line: i + 1,
      });
    }
  }
  return items;
}

interface SidebarPanelProps {
  collapsed: boolean;
  width: number;
  onToggleCollapse: () => void;
}

export function SidebarPanel({
  collapsed,
  width,
  onToggleCollapse,
}: SidebarPanelProps) {
  const [activeTab, setActiveTab] = useState<SidebarTab>("files");
  const [stemDomain, setStemDomain] = useState<StemDomain>("math");

  const {
    tabs,
    activeTabPath,
    snapshots,
    snapshotsLoading,
    rootPath,
    insertSnippet,
    applyTemplate,
    jumpToDiagnostic,
    takeSnapshot,
    openSnapshotDiff,
    restoreFromSnapshot,
  } = useWorkspaceStore();

  const currentTab = tabs.find((t) => t.relPath === activeTabPath) ?? null;

  const outline = useMemo(
    () =>
      !collapsed && activeTab === "outline" && currentTab
        ? parseOutline(currentTab.content)
        : [],
    [collapsed, activeTab, currentTab?.content]
  );

  const filteredSnippets = useMemo(
    () => STEM_SNIPPETS.filter((s) => s.domain === stemDomain),
    [stemDomain]
  );

  const handleRailClick = (tab: SidebarTab) => {
    if (activeTab === tab || collapsed) {
      if (activeTab === tab) {
        onToggleCollapse();
      } else {
        setActiveTab(tab);
        onToggleCollapse();
      }
    } else {
      setActiveTab(tab);
    }
  };

  return (
    <div
      className="sidebar-shell"
      style={{ width: collapsed ? "40px" : `${width}px`, flexShrink: 0 }}
    >
      <div className="sidebar-rail">
        <button
          type="button"
          className={`rail-btn ${!collapsed && activeTab === "files" ? "rail-btn-active" : ""}`}
          title="Files (click active tab or Ctrl+B to collapse)"
          onClick={() => handleRailClick("files")}
        >
          <FolderTree size={16} />
        </button>
        <button
          type="button"
          className={`rail-btn ${!collapsed && activeTab === "outline" ? "rail-btn-active" : ""}`}
          title="Document Outline"
          onClick={() => handleRailClick("outline")}
        >
          <ListTree size={16} />
        </button>
        <button
          type="button"
          className={`rail-btn ${!collapsed && activeTab === "stem" ? "rail-btn-active" : ""}`}
          title="STEM Equation Palette"
          onClick={() => handleRailClick("stem")}
        >
          <Atom size={16} />
        </button>
        <button
          type="button"
          className={`rail-btn ${!collapsed && activeTab === "templates" ? "rail-btn-active" : ""}`}
          title="STEM Starter Templates"
          onClick={() => handleRailClick("templates")}
        >
          <LayoutTemplate size={16} />
        </button>
        <button
          type="button"
          className={`rail-btn ${!collapsed && activeTab === "snapshots" ? "rail-btn-active" : ""}`}
          title="Local Snapshot Timeline"
          onClick={() => handleRailClick("snapshots")}
        >
          <History size={16} />
        </button>
      </div>

      {!collapsed && activeTab === "files" && <FileTree />}

      {!collapsed && activeTab === "outline" && (
        <aside className="sidebar">
          <div className="sidebar-header">
            <span className="sidebar-title">OUTLINE</span>
          </div>
          <div className="tree-scroll">
            {outline.length === 0 ? (
              <div className="sidebar-empty">
                No <code>\section</code> headings found in active file.
              </div>
            ) : (
              outline.map((item, idx) => (
                <button
                  key={`${item.line}-${idx}`}
                  type="button"
                  className="outline-item"
                  style={{ paddingLeft: `${10 + item.level * 12}px` }}
                  onClick={() => {
                    if (currentTab) {
                      void jumpToDiagnostic({
                        id: `outline-${idx}`,
                        file: currentTab.relPath,
                        line: item.line,
                        severity: "warning",
                        message: item.title,
                      });
                    }
                  }}
                >
                  <span className="outline-title">{item.title}</span>
                  <span className="outline-line">:{item.line}</span>
                </button>
              ))
            )}
          </div>
        </aside>
      )}

      {!collapsed && activeTab === "stem" && (
        <aside className="sidebar">
          <div className="sidebar-header">
            <span className="sidebar-title">STEM PALETTE</span>
          </div>
          <div className="stem-tabs">
            {(["math", "physics", "chemistry"] as StemDomain[]).map((d) => (
              <button
                key={d}
                type="button"
                className={`stem-tab ${stemDomain === d ? "stem-tab-active" : ""}`}
                onClick={() => setStemDomain(d)}
              >
                {d[0].toUpperCase() + d.slice(1)}
              </button>
            ))}
          </div>
          <div className="tree-scroll snippet-list">
            {filteredSnippets.map((item) => (
              <button
                key={item.id}
                type="button"
                className="snippet-card"
                onClick={() => insertSnippet(item.snippet)}
                title={`Insert ${item.label}`}
              >
                <div className="snippet-label">{item.label}</div>
                <code className="snippet-code">{item.preview}</code>
              </button>
            ))}
          </div>
        </aside>
      )}

      {!collapsed && activeTab === "templates" && (
        <aside className="sidebar">
          <div className="sidebar-header">
            <span className="sidebar-title">STEM TEMPLATES</span>
          </div>
          <div className="tree-scroll snippet-list">
            {STEM_TEMPLATES.map((tpl) => (
              <div key={tpl.id} className="template-card">
                <div className="template-top">
                  <FileCode2 size={14} className="icon-tex" />
                  <strong>{tpl.name}</strong>
                </div>
                <p className="template-desc">{tpl.description}</p>
                <button
                  type="button"
                  className="btn btn-secondary template-btn"
                  onClick={() => void applyTemplate(tpl)}
                >
                  Create {tpl.fileName}
                </button>
              </div>
            ))}
          </div>
        </aside>
      )}

      {!collapsed && activeTab === "snapshots" && (
        <aside className="sidebar">
          <div className="sidebar-header">
            <span className="sidebar-title">SNAPSHOTS</span>
            {rootPath && (
              <button
                type="button"
                className="icon-btn"
                title="Create Snapshot Now"
                onClick={() => void takeSnapshot("Manual Snapshot")}
              >
                <Camera size={14} />
              </button>
            )}
          </div>
          <div className="tree-scroll snippet-list">
            {!rootPath ? (
              <div className="sidebar-empty">
                Open a local folder to enable `.diskleaf/snapshots/` history.
              </div>
            ) : snapshotsLoading ? (
              <div className="sidebar-empty">Loading snapshots...</div>
            ) : snapshots.length === 0 ? (
              <div className="sidebar-empty">
                No snapshots yet. Snapshots are saved automatically before each build.
              </div>
            ) : (
              snapshots.map((snap) => (
                <div key={snap.id} className="template-card">
                  <div className="snapshot-top">
                    <strong>{snap.label}</strong>
                    <span className="snapshot-count">{snap.fileCount} files</span>
                  </div>
                  <div className="snapshot-time">
                    {new Date(snap.timestampMs).toLocaleString()}
                  </div>
                  <div className="snapshot-actions">
                    <button
                      type="button"
                      className="btn btn-secondary snapshot-btn"
                      onClick={() => void openSnapshotDiff(snap)}
                    >
                      <GitCompare size={12} />
                      Diff
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary snapshot-btn"
                      onClick={() => void restoreFromSnapshot(snap.id)}
                    >
                      <RotateCcw size={12} />
                      Restore
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
