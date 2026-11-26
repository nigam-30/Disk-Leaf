import { useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { useWorkspaceStore } from "../../store/workspaceStore";

export function DiagnosticsDrawer() {
  const {
    diagnostics,
    preflightIssues,
    rawLog,
    stdoutLines,
    compiling,
    jumpToDiagnostic,
    runPreflight,
  } = useWorkspaceStore();

  const [collapsed, setCollapsed] = useState(false);
  const [tab, setTab] = useState<"problems" | "preflight" | "log">("problems");

  const errorCount = diagnostics.filter((d) => d.severity === "error").length;
  const warningCount = diagnostics.filter((d) => d.severity === "warning").length;

  return (
    <section className={`drawer ${collapsed ? "drawer-collapsed" : ""}`}>
      <div className="drawer-header">
        <div className="drawer-tabs">
          <button
            type="button"
            className={`drawer-tab ${tab === "problems" ? "drawer-tab-active" : ""}`}
            onClick={() => {
              setTab("problems");
              setCollapsed(false);
            }}
          >
            Problems
            {errorCount > 0 && <span className="count-err">{errorCount}</span>}
            {warningCount > 0 && <span className="count-warn">{warningCount}</span>}
          </button>
          <button
            type="button"
            className={`drawer-tab ${tab === "preflight" ? "drawer-tab-active" : ""}`}
            onClick={() => {
              setTab("preflight");
              setCollapsed(false);
              void runPreflight();
            }}
          >
            <ShieldCheck size={13} />
            Preflight
            {preflightIssues.length > 0 && (
              <span className="count-warn">{preflightIssues.length}</span>
            )}
          </button>
          <button
            type="button"
            className={`drawer-tab ${tab === "log" ? "drawer-tab-active" : ""}`}
            onClick={() => {
              setTab("log");
              setCollapsed(false);
            }}
          >
            <Terminal size={13} />
            TeX Log
          </button>
        </div>

        <div className="drawer-header-actions">
          {tab === "preflight" && (
            <button
              type="button"
              className="icon-btn"
              title="Re-run Preflight Check"
              onClick={() => void runPreflight()}
            >
              <RefreshCw size={13} />
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            title={collapsed ? "Expand Drawer" : "Collapse Drawer"}
            onClick={() => setCollapsed((c) => !c)}
          >
            {collapsed ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="drawer-body">
          {tab === "problems" ? (
            diagnostics.length === 0 ? (
              <div className="drawer-empty">
                {compiling ? "Compiling..." : "No errors or warnings."}
              </div>
            ) : (
              <ul className="diag-list">
                {diagnostics.map((diag) => (
                  <li key={diag.id}>
                    <button
                      type="button"
                      className="diag-item"
                      onClick={() => void jumpToDiagnostic(diag)}
                    >
                      {diag.severity === "error" ? (
                        <AlertCircle size={14} className="diag-icon-err" />
                      ) : (
                        <AlertTriangle size={14} className="diag-icon-warn" />
                      )}
                      <span className="diag-loc">
                        {diag.file}:{diag.line}
                      </span>
                      <span className="diag-msg">{diag.message}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : tab === "preflight" ? (
            preflightIssues.length === 0 ? (
              <div className="drawer-empty">
                Preflight passed: no unresolved \ref/\cite, missing images, or overfull \hbox warnings.
              </div>
            ) : (
              <ul className="diag-list">
                {preflightIssues.map((issue) => (
                  <li key={issue.id}>
                    <button
                      type="button"
                      className="diag-item"
                      onClick={() =>
                        void jumpToDiagnostic({
                          id: issue.id,
                          file: issue.file,
                          line: issue.line,
                          severity: "warning",
                          message: issue.message,
                        })
                      }
                    >
                      <AlertTriangle size={14} className="diag-icon-warn" />
                      <span className="diag-loc">
                        {issue.file}:{issue.line}
                      </span>
                      <span className="diag-msg">{issue.message}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : (
            <pre className="raw-log">
              {compiling && stdoutLines.length > 0
                ? stdoutLines.join("\n")
                : rawLog || stdoutLines.join("\n") || "No compiler output yet."}
            </pre>
          )}
        </div>
      )}
    </section>
  );
}
