import { useMemo } from "react";
import { History, RotateCcw, X } from "lucide-react";
import { useWorkspaceStore } from "../../store/workspaceStore";

function computeLineDiff(oldText: string, newText: string) {
  const oldLines = oldText.split(/\r?\n/);
  const newLines = newText.split(/\r?\n/);
  const maxLen = Math.max(oldLines.length, newLines.length);
  const rows: Array<{
    type: "same" | "removed" | "added";
    lineNum: number;
    text: string;
  }> = [];

  for (let i = 0; i < maxLen; i++) {
    const o = oldLines[i];
    const n = newLines[i];
    if (o === n && o !== undefined) {
      rows.push({ type: "same", lineNum: i + 1, text: o });
    } else {
      if (o !== undefined) {
        rows.push({ type: "removed", lineNum: i + 1, text: o });
      }
      if (n !== undefined) {
        rows.push({ type: "added", lineNum: i + 1, text: n });
      }
    }
  }
  return rows;
}

export function SnapshotDiffModal() {
  const { snapshotDiffModal, closeSnapshotDiff, restoreFromSnapshot } =
    useWorkspaceStore();

  const renderedDiffs = useMemo(() => {
    if (!snapshotDiffModal) return [];
    return snapshotDiffModal.diffs.map((d) => ({
      ...d,
      rows: computeLineDiff(d.snapshotContent, d.currentContent),
    }));
  }, [snapshotDiffModal]);

  if (!snapshotDiffModal) return null;

  const { snapshot } = snapshotDiffModal;

  return (
    <div
      className="modal-backdrop"
      onClick={closeSnapshotDiff}
      role="dialog"
      aria-modal="true"
      aria-label="Snapshot Diff"
    >
      <div
        className="modal-card modal-card-wide"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-title">
            <History size={16} />
            <span>
              Diff: {snapshot.label} (
              {new Date(snapshot.timestampMs).toLocaleString()})
            </span>
          </div>
          <div className="modal-header-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void restoreFromSnapshot(snapshot.id)}
            >
              <RotateCcw size={13} />
              Restore Snapshot
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={closeSnapshotDiff}
              aria-label="Close"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="modal-body diff-modal-body">
          {renderedDiffs.length === 0 ? (
            <p className="muted">
              No differences between this snapshot and your current workspace.
            </p>
          ) : (
            renderedDiffs.map((file) => (
              <div key={file.relPath} className="diff-file-block">
                <div className="diff-file-header">
                  <code>{file.relPath}</code>
                  <span className={`badge diff-badge-${file.status}`}>
                    {file.status}
                  </span>
                </div>
                <pre className="diff-pre">
                  {file.rows.map((r, idx) => (
                    <div key={idx} className={`diff-line diff-${r.type}`}>
                      <span className="diff-gutter">
                        {r.type === "added"
                          ? "+"
                          : r.type === "removed"
                          ? "-"
                          : " "}
                      </span>
                      <span>{r.text}</span>
                    </div>
                  ))}
                </pre>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
