import { useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  FileCode2,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderUp,
  Image as ImageIcon,
  Pencil,
  RefreshCw,
  Star,
  Trash2,
} from "lucide-react";
import type { WorkspaceEntry } from "../../services/tauriApi";
import { useWorkspaceStore } from "../../store/workspaceStore";

function getFileIcon(name: string) {
  const lower = name.toLowerCase();
  if (lower.endsWith(".tex") || lower.endsWith(".bib") || lower.endsWith(".cls") || lower.endsWith(".sty")) {
    return <FileCode2 size={14} className="tree-icon icon-tex" />;
  }
  if (/\.(png|jpe?g|gif|svg|webp|eps)$/.test(lower)) {
    return <ImageIcon size={14} className="tree-icon icon-img" />;
  }
  return <FileText size={14} className="tree-icon" />;
}

interface TreeNodeProps {
  entry: WorkspaceEntry;
  depth: number;
  activeTabPath: string | null;
  entryFile: string | null;
  onOpen: (relPath: string) => void;
  onSetEntry: (relPath: string) => void;
  onStartCreate: (parentRel: string, kind: "file" | "dir") => void;
  onRename: (oldRel: string, newRel: string) => Promise<void>;
  onDelete: (relPath: string) => Promise<void>;
}

function TreeNode({
  entry,
  depth,
  activeTabPath,
  entryFile,
  onOpen,
  onSetEntry,
  onStartCreate,
  onRename,
  onDelete,
}: TreeNodeProps) {
  const [expanded, setExpanded] = useState(entry.name !== ".build");
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState(entry.name);

  const isActive = activeTabPath === entry.relPath;
  const isEntryTex = entryFile === entry.relPath;

  const commitRename = async () => {
    const trimmed = renameValue.trim();
    setRenaming(false);
    if (!trimmed || trimmed === entry.name) return;
    const parent = entry.relPath.includes("/")
      ? entry.relPath.slice(0, entry.relPath.lastIndexOf("/"))
      : "";
    const newRel = parent ? `${parent}/${trimmed}` : trimmed;
    await onRename(entry.relPath, newRel);
  };

  return (
    <div>
      <div
        className={`tree-row ${isActive ? "tree-row-active" : ""}`}
        style={{ paddingLeft: `${8 + depth * 14}px` }}
        onClick={() => {
          if (renaming) return;
          if (entry.isDir) {
            setExpanded((e) => !e);
          } else {
            onOpen(entry.relPath);
          }
        }}
      >
        <span className="tree-chevron">
          {entry.isDir ? (
            expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />
          ) : (
            <span style={{ width: 13, display: "inline-block" }} />
          )}
        </span>

        {entry.isDir ? (
          expanded ? (
            <FolderOpen size={14} className="tree-icon icon-folder" />
          ) : (
            <Folder size={14} className="tree-icon icon-folder" />
          )
        ) : (
          getFileIcon(entry.name)
        )}

        {renaming ? (
          <input
            className="tree-inline-input"
            value={renameValue}
            autoFocus
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => setRenameValue(e.target.value)}
            onBlur={() => void commitRename()}
            onKeyDown={(e) => {
              if (e.key === "Enter") void commitRename();
              if (e.key === "Escape") {
                setRenameValue(entry.name);
                setRenaming(false);
              }
            }}
          />
        ) : (
          <span className="tree-label" title={entry.relPath}>
            {entry.name}
          </span>
        )}

        {isEntryTex && (
          <span className="entry-badge" title="Main Entry File">
            main
          </span>
        )}

        <div className="tree-actions" onClick={(e) => e.stopPropagation()}>
          {entry.isDir && (
            <button
              type="button"
              className="icon-btn"
              title="New File Inside"
              onClick={() => {
                setExpanded(true);
                onStartCreate(entry.relPath, "file");
              }}
            >
              <FilePlus size={12} />
            </button>
          )}
          {!entry.isDir && entry.name.toLowerCase().endsWith(".tex") && !isEntryTex && (
            <button
              type="button"
              className="icon-btn"
              title="Set as Main Entry File"
              onClick={() => onSetEntry(entry.relPath)}
            >
              <Star size={12} />
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            title="Rename"
            onClick={() => {
              setRenameValue(entry.name);
              setRenaming(true);
            }}
          >
            <Pencil size={12} />
          </button>
          <button
            type="button"
            className="icon-btn icon-btn-danger"
            title="Delete"
            onClick={() => {
              const label = entry.isDir
                ? `folder "${entry.relPath}" and all its contents`
                : `file "${entry.relPath}"`;
              if (window.confirm(`Permanently delete ${label}?`)) {
                void onDelete(entry.relPath);
              }
            }}
          >
            <Trash2 size={12} />
          </button>
        </div>
      </div>

      {entry.isDir && expanded && entry.children && (
        <div>
          {entry.children.map((child) => (
            <TreeNode
              key={child.relPath}
              entry={child}
              depth={depth + 1}
              activeTabPath={activeTabPath}
              entryFile={entryFile}
              onOpen={onOpen}
              onSetEntry={onSetEntry}
              onStartCreate={onStartCreate}
              onRename={onRename}
              onDelete={onDelete}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function FileTree() {
  const {
    workspaceName,
    files,
    activeTabPath,
    entryFile,
    openFile,
    setEntryFile,
    createItem,
    renameItem,
    deleteItem,
    refreshFileTree,
    importZipPicker,
  } = useWorkspaceStore();

  const [creating, setCreating] = useState<{
    parentRel: string;
    kind: "file" | "dir";
  } | null>(null);
  const [newName, setNewName] = useState("");

  const commitCreate = async () => {
    if (!creating) return;
    const trimmed = newName.trim();
    const target = creating;
    setCreating(null);
    setNewName("");
    if (!trimmed) return;
    const relPath = target.parentRel ? `${target.parentRel}/${trimmed}` : trimmed;
    await createItem(relPath, target.kind);
  };

  return (
    <aside className="sidebar">
      <div className="sidebar-header">
        <span className="sidebar-title" title={workspaceName ?? "Files"}>
          {workspaceName ?? "FILES"}
        </span>
        <div className="sidebar-toolbar">
          <button
            type="button"
            className="icon-btn"
            title="New File"
            onClick={() => {
              setCreating({ parentRel: "", kind: "file" });
              setNewName("");
            }}
          >
            <FilePlus size={14} />
          </button>
          <button
            type="button"
            className="icon-btn"
            title="New Folder"
            onClick={() => {
              setCreating({ parentRel: "", kind: "dir" });
              setNewName("");
            }}
          >
            <FolderPlus size={14} />
          </button>
          <button
            type="button"
            className="icon-btn"
            title="Import ZIP Archive"
            onClick={() => void importZipPicker()}
          >
            <FolderUp size={14} />
          </button>
          <button
            type="button"
            className="icon-btn"
            title="Refresh Files"
            onClick={() => void refreshFileTree()}
          >
            <RefreshCw size={14} />
          </button>
        </div>
      </div>

      {creating && (
        <div className="create-bar">
          <input
            className="tree-inline-input"
            placeholder={
              creating.kind === "dir"
                ? "folder-name"
                : creating.parentRel
                ? `${creating.parentRel}/file.tex`
                : "chapter1.tex"
            }
            value={newName}
            autoFocus
            onChange={(e) => setNewName(e.target.value)}
            onBlur={() => void commitCreate()}
            onKeyDown={(e) => {
              if (e.key === "Enter") void commitCreate();
              if (e.key === "Escape") {
                setCreating(null);
                setNewName("");
              }
            }}
          />
        </div>
      )}

      <div className="tree-scroll">
        {files.map((entry) => (
          <TreeNode
            key={entry.relPath}
            entry={entry}
            depth={0}
            activeTabPath={activeTabPath}
            entryFile={entryFile}
            onOpen={(rel) => void openFile(rel)}
            onSetEntry={setEntryFile}
            onStartCreate={(parentRel, kind) => {
              setCreating({ parentRel, kind });
              setNewName("");
            }}
            onRename={renameItem}
            onDelete={deleteItem}
          />
        ))}
      </div>

      <div className="sidebar-footer">
        Tip: Drop images or files anywhere in the window to copy them into your project.
      </div>
    </aside>
  );
}
