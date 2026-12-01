import { useEffect, useMemo, useRef } from "react";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { redo, undo } from "@codemirror/commands";
import { basicSetup } from "codemirror";
import { StreamLanguage } from "@codemirror/language";
import { stex } from "@codemirror/legacy-modes/mode/stex";
import { oneDark } from "@codemirror/theme-one-dark";
import { Redo2, Sparkles, Undo2, X } from "lucide-react";
import { detectMissingPackages } from "../../services/latexDiagnostics";
import { useWorkspaceStore } from "../../store/workspaceStore";
import { useResponsiveLayout } from "../../hooks/useResponsiveLayout";
import { KatexPreview } from "./KatexPreview";

const LATEX_QUICK_SYMBOLS = ["\\", "{", "}", "$", "[", "]", "^", "_", "&", "%"];

export function CodeEditor() {
  const { isMobileLayout, isTouchDevice } = useResponsiveLayout();
  const {
    tabs,
    activeTabPath,
    jumpTarget,
    cursorOffset,
    pendingSnippet,
    setActiveTab,
    closeTab,
    setCursorOffset,
    addPreamblePackage,
    compileActiveProject,
  } = useWorkspaceStore();

  const activeTab = tabs.find((t) => t.relPath === activeTabPath) ?? null;

  const missingPackages = useMemo(
    () =>
      activeTab && activeTab.relPath.toLowerCase().endsWith(".tex")
        ? detectMissingPackages(activeTab.content)
        : [],
    [activeTab?.relPath, activeTab?.content]
  );

  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const stateCacheRef = useRef<Map<string, EditorState>>(new Map());
  const activePathRef = useRef<string | null>(activeTabPath);
  const suppressUpdateRef = useRef(false);

  activePathRef.current = activeTabPath;

  // Prune cached EditorStates for closed tabs and cap cache size to save RAM
  useEffect(() => {
    const openPaths = new Set(tabs.map((t) => t.relPath));
    for (const key of stateCacheRef.current.keys()) {
      if (!openPaths.has(key)) {
        stateCacheRef.current.delete(key);
      }
    }
    while (stateCacheRef.current.size > 8) {
      const oldestKey = stateCacheRef.current.keys().next().value;
      if (oldestKey === undefined) break;
      stateCacheRef.current.delete(oldestKey);
    }
  }, [tabs]);

  useEffect(() => {
    if (!containerRef.current || !activeTabPath) return;

    const saveAndCompileKeymap = keymap.of([
      {
        key: "Mod-s",
        run: () => {
          void useWorkspaceStore.getState().compileActiveProject();
          return true;
        },
      },
    ]);

    const ctrlClickHandler = EditorView.domEventHandlers({
      mousedown: (event, view) => {
        if (event.ctrlKey || event.metaKey) {
          const pos = view.posAtCoords({
            x: event.clientX,
            y: event.clientY,
          });
          if (pos !== null) {
            const line = view.state.doc.lineAt(pos);
            const col = pos - line.from + 1;
            void useWorkspaceStore
              .getState()
              .forwardSyncAtCursor(line.number, col);
          }
        }
        return false;
      },
    });

    const updateListener = EditorView.updateListener.of((update) => {
      if (update.docChanged && !suppressUpdateRef.current) {
        const path = activePathRef.current;
        if (path) {
          useWorkspaceStore
            .getState()
            .updateTabContent(path, update.state.doc.toString());
        }
      }
      if (update.selectionSet || update.docChanged) {
        useWorkspaceStore
          .getState()
          .setCursorOffset(update.state.selection.main.head);
      }
    });

    const extensions: Extension[] = [
      saveAndCompileKeymap,
      ctrlClickHandler,
      basicSetup,
      StreamLanguage.define(stex),
      oneDark,
      EditorView.lineWrapping,
      updateListener,
      EditorView.theme({
        "&": { height: "100%", fontSize: "13.5px" },
        ".cm-scroller": {
          overflow: "auto",
          fontFamily:
            "'JetBrains Mono', 'Cascadia Code', Consolas, monospace",
        },
      }),
    ];

    const cachedState = stateCacheRef.current.get(activeTabPath);
    const state =
      cachedState && cachedState.doc.toString() === (activeTab?.content ?? "")
        ? cachedState
        : EditorState.create({
            doc: activeTab?.content ?? "",
            extensions,
          });

    const view = new EditorView({
      state,
      parent: containerRef.current,
    });
    viewRef.current = view;
    setCursorOffset(view.state.selection.main.head);

    return () => {
      stateCacheRef.current.set(activeTabPath, view.state);
      view.destroy();
      viewRef.current = null;
    };
  }, [activeTabPath]);

  // Keep doc synced if external state changes activeTab.content (e.g. preamble helper)
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !activeTab) return;
    const currentDoc = view.state.doc.toString();
    if (currentDoc !== activeTab.content) {
      suppressUpdateRef.current = true;
      view.dispatch({
        changes: { from: 0, to: currentDoc.length, insert: activeTab.content },
      });
      suppressUpdateRef.current = false;
    }
  }, [activeTab?.relPath, activeTab?.content]);

  // Insert snippet from STEM Palette at cursor
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !pendingSnippet || !activeTab) return;
    const sel = view.state.selection.main;
    view.dispatch({
      changes: { from: sel.from, to: sel.to, insert: pendingSnippet.text },
      selection: { anchor: sel.from + pendingSnippet.text.length },
    });
    view.focus();
  }, [pendingSnippet]);

  // Jump to line when clicking a diagnostic or inverse SyncTeX
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !jumpTarget || jumpTarget.relPath !== activeTabPath) return;

    const clampedLine = Math.min(
      Math.max(1, jumpTarget.line),
      view.state.doc.lines
    );
    const lineInfo = view.state.doc.line(clampedLine);
    view.dispatch({
      selection: { anchor: lineInfo.from },
      effects: EditorView.scrollIntoView(lineInfo.from, { y: "center" }),
    });
    view.focus();
  }, [jumpTarget, activeTabPath]);

  return (
    <section className="editor-pane">
      <div className="tab-bar">
        {tabs.map((tab) => {
          const isActive = tab.relPath === activeTabPath;
          return (
            <div
              key={tab.relPath}
              className={`editor-tab ${isActive ? "editor-tab-active" : ""}`}
              onClick={() => setActiveTab(tab.relPath)}
              title={tab.relPath}
            >
              <span className="tab-name">{tab.name}</span>
              {tab.dirty && (
                <span className="tab-dirty" title="Unsaved changes" />
              )}
              <button
                type="button"
                className="tab-close"
                title="Close Tab"
                onClick={(e) => {
                  e.stopPropagation();
                  closeTab(tab.relPath);
                }}
              >
                <X size={12} />
              </button>
            </div>
          );
        })}
        {activeTab && (
          <button
            type="button"
            className="tab-compile-hint"
            onClick={() => void compileActiveProject()}
            title="Save & Compile (Ctrl+S) | Ctrl+Click code for SyncTeX"
          >
            Ctrl+S Compile · Ctrl+Click SyncTeX
          </button>
        )}
      </div>

      {missingPackages.length > 0 && (
        <div className="preamble-bar">
          <Sparkles size={13} className="preamble-icon" />
          <span className="preamble-label">Smart Preamble:</span>
          <div className="preamble-chips">
            {missingPackages.map((pkg) => (
              <button
                key={pkg.packageName}
                type="button"
                className="preamble-chip"
                title={pkg.reason}
                onClick={() => addPreamblePackage(pkg.usePackageLine)}
              >
                + {pkg.usePackageLine}
              </button>
            ))}
          </div>
        </div>
      )}

      {activeTab ? (
        <>
          <div className="cm-host" ref={containerRef} />
          <KatexPreview content={activeTab.content} cursorOffset={cursorOffset} />
          {(isMobileLayout || isTouchDevice) && (
            <div className="latex-symbol-bar" role="toolbar" aria-label="LaTeX Symbols">
              <button
                type="button"
                className="symbol-btn"
                title="Undo"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  const view = viewRef.current;
                  if (view) {
                    undo(view);
                    view.focus();
                  }
                }}
              >
                <Undo2 size={14} />
              </button>
              <button
                type="button"
                className="symbol-btn"
                title="Redo"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  const view = viewRef.current;
                  if (view) {
                    redo(view);
                    view.focus();
                  }
                }}
              >
                <Redo2 size={14} />
              </button>
              <span className="toolbar-sep" />
              {LATEX_QUICK_SYMBOLS.map((sym) => (
                <button
                  key={sym}
                  type="button"
                  className="symbol-btn"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    const view = viewRef.current;
                    if (!view) return;
                    const sel = view.state.selection.main;
                    const insert = sym === "{" ? "{}" : sym;
                    const cursor = sym === "{" ? sel.from + 1 : sel.from + insert.length;
                    view.dispatch({
                      changes: { from: sel.from, to: sel.to, insert },
                      selection: { anchor: cursor },
                    });
                    view.focus();
                  }}
                >
                  {sym}
                </button>
              ))}
            </div>
          )}
        </>
      ) : (
        <div className="empty-pane">
          <p>Select a `.tex` or `.bib` file from the left sidebar to edit.</p>
        </div>
      )}
    </section>
  );
}
