import { useEffect, useState } from "react";
import { documentDir } from "@tauri-apps/api/path";
import { FolderOpen, FolderPlus, X } from "lucide-react";
import {
  getMobileWorkspacesRoot,
  pickFolderDialog,
} from "../../services/tauriApi";
import { useWorkspaceStore } from "../../store/workspaceStore";
import { STEM_TEMPLATES } from "../../templates/stemTemplates";

interface NewProjectModalProps {
  open: boolean;
  onClose: () => void;
}

const INVALID_FOLDER_CHARS = /[<>:"/\\|?*]/;

export function NewProjectModal({ open, onClose }: NewProjectModalProps) {
  const { openFolderPath, applyTemplate, platformInfo } = useWorkspaceStore();
  const isMobile = platformInfo?.isMobile ?? false;

  const [folderName, setFolderName] = useState("MyLatexProject");
  const [parentDir, setParentDir] = useState("");
  const [templateId, setTemplateId] = useState<string>("default");
  const [creating, setCreating] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setLocalError(null);
    if (!parentDir) {
      const resolveDefaultDir = isMobile
        ? getMobileWorkspacesRoot()
        : documentDir();
      void resolveDefaultDir
        .then((dir) => setParentDir(dir))
        .catch(() => {});
    }
  }, [open, parentDir, isMobile]);

  if (!open) return null;

  const trimmedName = folderName.trim();
  const trimmedParent = parentDir.trim().replace(/[\\/]+$/, "");
  const isWindows = platformInfo?.os === "windows";
  const sep = isWindows || trimmedParent.includes("\\") ? "\\" : "/";
  const fullPath =
    trimmedParent && trimmedName ? `${trimmedParent}${sep}${trimmedName}` : "";

  const handleBrowseParent = async () => {
    const picked = await pickFolderDialog("Select Parent Directory for New Project");
    if (picked) {
      setParentDir(picked);
      setLocalError(null);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trimmedName) {
      setLocalError("Please enter a project folder name.");
      return;
    }
    if (INVALID_FOLDER_CHARS.test(trimmedName) || trimmedName === "." || trimmedName === "..") {
      setLocalError("Folder name contains invalid characters.");
      return;
    }
    if (!trimmedParent) {
      setLocalError("Please choose or enter a parent directory.");
      return;
    }

    setCreating(true);
    setLocalError(null);
    try {
      await openFolderPath(fullPath);
      if (templateId !== "default") {
        const tpl = STEM_TEMPLATES.find((t) => t.id === templateId);
        if (tpl) {
          await applyTemplate(tpl);
        }
      }
      onClose();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Create New Project Folder"
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title">
            <FolderPlus size={16} />
            <span>Create New Project Folder</span>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        <form className="modal-body" onSubmit={(e) => void handleCreate(e)}>
          <div className="form-group">
            <label className="form-label" htmlFor="new-project-name">
              Project Folder Name
            </label>
            <input
              id="new-project-name"
              className="form-input"
              value={folderName}
              onChange={(e) => setFolderName(e.target.value)}
              placeholder="e.g. QuantumLabReport"
              autoFocus={!isMobile}
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="new-project-parent">
              Parent Location
            </label>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <input
                id="new-project-parent"
                className="form-input"
                style={{ flex: 1, minWidth: "160px" }}
                value={parentDir}
                onChange={(e) => setParentDir(e.target.value)}
                placeholder="e.g. D:\Papers"
              />
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => void handleBrowseParent()}
                title="Open File Manager to choose a folder"
              >
                <FolderOpen size={14} />
                Browse
              </button>
              {isMobile && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    void getMobileWorkspacesRoot()
                      .then((dir) => {
                        setParentDir(dir);
                        setLocalError(null);
                      })
                      .catch(() => {});
                  }}
                  title="Use private app storage"
                >
                  App Storage
                </button>
              )}
            </div>
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="new-project-template">
              Starter Template
            </label>
            <select
              id="new-project-template"
              className="form-input"
              value={templateId}
              onChange={(e) => setTemplateId(e.target.value)}
            >
              <option value="default">Default Article (main.tex)</option>
              {STEM_TEMPLATES.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.name} ({tpl.fileName})
                </option>
              ))}
            </select>
          </div>

          {fullPath && (
            <div className="form-group">
              <span className="form-label">Will create folder at</span>
              <code
                style={{
                  fontSize: "12px",
                  color: "#79c0ff",
                  background: "#0d1117",
                  padding: "6px 8px",
                  borderRadius: "6px",
                  border: "1px solid #30363d",
                  wordBreak: "break-all",
                }}
              >
                {fullPath}
              </code>
            </div>
          )}

          {localError && <div className="text-error" style={{ fontSize: "12.5px" }}>{localError}</div>}

          <button
            type="submit"
            className="btn btn-primary modal-submit"
            disabled={creating}
          >
            <FolderPlus size={14} />
            {creating ? "Creating..." : "Create & Open Project"}
          </button>
        </form>
      </div>
    </div>
  );
}
