import { create } from "zustand";
import {
  cancelWasmCompile,
  compileWithWasm,
} from "../services/wasmLatexCompiler";
import {
  compileProject,
  createEntry,
  createSnapshot,
  deleteEntry,
  detectTexEngines,
  diffSnapshot,
  exportPdf,
  exportProjectZip,
  getMobileWorkspacesRoot,
  getPlatformInfo,
  importExternalFile,
  importProjectZip,
  installTectonic,
  installLatexLibraries,
  listMobileWorkspaces,
  listSnapshots,
  listWorkspaceFiles,
  openWorkspace,
  pickFolderDialog,
  pickOpenTexDialog,
  pickOpenZipDialog,
  pickSavePdfDialog,
  pickSaveZipDialog,
  readFileText,
  readPdfBytes,
  renameEntry,
  restoreSnapshot,
  stopCompile,
  synctexForward,
  synctexInverse,
  writeFileText,
  type EngineInfo,
  type ForwardSyncLocation,
  type MobileWorkspaceSummary,
  type PlatformInfo,
  type SnapshotFileDiff,
  type SnapshotInfo,
  type WorkspaceEntry,
} from "../services/tauriApi";
import {
  insertPackageInPreamble,
  parseLatexLog,
  runPreflightCheck,
  type LatexDiagnostic,
  type PreflightIssue,
} from "../services/latexDiagnostics";
import type { StemTemplate } from "../templates/stemTemplates";

export interface EditorTab {
  relPath: string;
  name: string;
  content: string;
  savedContent: string;
  dirty: boolean;
}

export interface JumpTarget {
  relPath: string;
  line: number;
  nonce: number;
}

const TEXT_EXTENSIONS = new Set([
  "tex",
  "bib",
  "sty",
  "cls",
  "bst",
  "txt",
  "md",
  "json",
  "yaml",
  "yml",
]);

export function isTextEditableFile(relPath: string): boolean {
  const ext = relPath.split(".").pop()?.toLowerCase() ?? "";
  return TEXT_EXTENSIONS.has(ext);
}

function flattenAllFiles(entries: WorkspaceEntry[]): string[] {
  const result: string[] = [];
  for (const entry of entries) {
    if (entry.isDir && entry.children) {
      result.push(...flattenAllFiles(entry.children));
    } else if (!entry.isDir) {
      result.push(entry.relPath);
    }
  }
  return result;
}

function flattenEditableFiles(entries: WorkspaceEntry[]): Array<{ relPath: string; size: number }> {
  const result: Array<{ relPath: string; size: number }> = [];
  for (const entry of entries) {
    if (entry.isDir && entry.children) {
      result.push(...flattenEditableFiles(entry.children));
    } else if (!entry.isDir && isTextEditableFile(entry.relPath)) {
      result.push({ relPath: entry.relPath, size: entry.size });
    }
  }
  return result;
}

function findFirstTexFile(entries: WorkspaceEntry[]): string | null {
  for (const e of entries) {
    if (!e.isDir && e.name.toLowerCase() === "main.tex") return e.relPath;
  }
  for (const e of entries) {
    if (!e.isDir && e.name.toLowerCase().endsWith(".tex")) return e.relPath;
  }
  for (const e of entries) {
    if (e.isDir && e.children) {
      const nested = findFirstTexFile(e.children);
      if (nested) return nested;
    }
  }
  return null;
}

interface WorkspaceState {
  platformInfo: PlatformInfo | null;
  mobileWorkspaces: MobileWorkspaceSummary[];

  engines: EngineInfo[];
  enginesLoading: boolean;
  selectedEngine: string;

  rootPath: string | null;
  workspaceName: string | null;
  files: WorkspaceEntry[];
  entryFile: string | null;

  tabs: EditorTab[];
  activeTabPath: string | null;
  jumpTarget: JumpTarget | null;
  cursorOffset: number;
  pendingSnippet: { text: string; nonce: number } | null;

  compiling: boolean;
  compileDurationMs: number | null;
  compileSuccess: boolean | null;
  stdoutLines: string[];
  rawLog: string;
  diagnostics: LatexDiagnostic[];

  pdfBytes: Uint8Array | null;
  pdfRelPath: string | null;
  pdfRevision: number;
  pdfSyncHighlight: (ForwardSyncLocation & { nonce: number }) | null;

  statusMessage: string | null;
  errorMessage: string | null;

  snapshots: SnapshotInfo[];
  snapshotsLoading: boolean;
  snapshotDiffModal: {
    snapshot: SnapshotInfo;
    diffs: SnapshotFileDiff[];
  } | null;
  preflightIssues: PreflightIssue[];
  installingTectonic: boolean;
  installingLatexLibs: boolean;

  initPlatform: () => Promise<void>;
  loadMobileWorkspaces: () => Promise<void>;
  closeWorkspace: () => void;
  scanEngines: () => Promise<void>;
  setSelectedEngine: (engine: string) => void;
  setEntryFile: (relPath: string) => void;
  openFolderPicker: () => Promise<void>;
  openFolderPath: (rootPath: string) => Promise<void>;
  openTexFilePicker: () => Promise<void>;
  openTexFilePath: (filePath: string) => Promise<void>;
  importZipPicker: () => Promise<void>;
  importZipPath: (zipPath: string) => Promise<void>;
  refreshFileTree: () => Promise<void>;

  openFile: (relPath: string) => Promise<void>;
  updateTabContent: (relPath: string, content: string) => void;
  closeTab: (relPath: string) => void;
  setActiveTab: (relPath: string) => void;
  saveTab: (relPath: string) => Promise<void>;
  saveAllDirtyTabs: () => Promise<void>;

  createItem: (relPath: string, kind: "file" | "dir") => Promise<void>;
  renameItem: (oldRelPath: string, newRelPath: string) => Promise<void>;
  deleteItem: (relPath: string) => Promise<void>;
  importFile: (srcPath: string, destDirRel?: string) => Promise<void>;

  appendStdoutLine: (line: string) => void;
  compileActiveProject: () => Promise<void>;
  cancelCompile: () => Promise<void>;
  jumpToDiagnostic: (diag: LatexDiagnostic) => Promise<void>;

  setCursorOffset: (offset: number) => void;
  insertSnippet: (text: string) => void;
  addPreamblePackage: (usePackageLine: string) => void;
  applyTemplate: (template: StemTemplate) => Promise<void>;
  forwardSyncAtCursor: (line: number, col: number) => Promise<void>;
  inverseSyncAtPdf: (page: number, x: number, y: number) => Promise<void>;

  exportCompiledPdf: () => Promise<void>;
  exportSourceZip: () => Promise<void>;
  clearMessages: () => void;

  loadSnapshots: () => Promise<void>;
  takeSnapshot: (label?: string) => Promise<void>;
  openSnapshotDiff: (snapshot: SnapshotInfo) => Promise<void>;
  closeSnapshotDiff: () => void;
  restoreFromSnapshot: (snapshotId: string) => Promise<void>;
  runPreflight: () => Promise<void>;
  installZeroConfigTectonic: () => Promise<void>;
  installOverleafLatexLibraries: () => Promise<void>;
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  platformInfo: null,
  mobileWorkspaces: [],

  engines: [],
  enginesLoading: false,
  selectedEngine: "pdflatex",

  rootPath: null,
  workspaceName: null,
  files: [],
  entryFile: null,

  tabs: [],
  activeTabPath: null,
  jumpTarget: null,
  cursorOffset: 0,
  pendingSnippet: null,

  compiling: false,
  compileDurationMs: null,
  compileSuccess: null,
  stdoutLines: [],
  rawLog: "",
  diagnostics: [],

  pdfBytes: null,
  pdfRelPath: null,
  pdfRevision: 0,
  pdfSyncHighlight: null,

  statusMessage: null,
  errorMessage: null,

  snapshots: [],
  snapshotsLoading: false,
  snapshotDiffModal: null,
  preflightIssues: [],
  installingTectonic: false,
  installingLatexLibs: false,

  initPlatform: async () => {
    try {
      const info = await getPlatformInfo();
      set({ platformInfo: info });
      if (info.isMobile) {
        await get().loadMobileWorkspaces();
      }
    } catch {
      // Non-fatal fallback to browser heuristics
    }
  },

  loadMobileWorkspaces: async () => {
    try {
      const list = await listMobileWorkspaces();
      set({ mobileWorkspaces: list });
    } catch {
      // Ignore if unavailable
    }
  },

  closeWorkspace: () => {
    set({
      rootPath: null,
      workspaceName: null,
      files: [],
      entryFile: null,
      tabs: [],
      activeTabPath: null,
      pdfBytes: null,
      pdfRelPath: null,
      rawLog: "",
      stdoutLines: [],
      diagnostics: [],
      preflightIssues: [],
      snapshots: [],
      snapshotDiffModal: null,
      compileSuccess: null,
      compileDurationMs: null,
      statusMessage: null,
      errorMessage: null,
    });
    if (get().platformInfo?.isMobile) {
      void get().loadMobileWorkspaces();
    }
  },

  scanEngines: async () => {
    set({ enginesLoading: true });
    try {
      const engines = await detectTexEngines();
      const firstAvailable = engines.find(
        (e) => e.category === "engine" && e.available
      );
      set((state) => ({
        engines,
        enginesLoading: false,
        selectedEngine:
          engines.some((e) => e.id === state.selectedEngine && e.available)
            ? state.selectedEngine
            : firstAvailable?.id ?? state.selectedEngine,
      }));
    } catch (err) {
      set({
        enginesLoading: false,
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    }
  },

  setSelectedEngine: (engine) => set({ selectedEngine: engine }),
  setEntryFile: (relPath) => set({ entryFile: relPath }),

  openFolderPicker: async () => {
    try {
      const picked = await pickFolderDialog();
      if (picked) {
        await get().openFolderPath(picked);
      }
    } catch (err) {
      set({
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    }
  },

  openFolderPath: async (rootPath) => {
    set({ errorMessage: null, statusMessage: "Opening workspace..." });
    try {
      const info = await openWorkspace(rootPath, true);
      const entry = findFirstTexFile(info.files);
      set({
        rootPath: info.rootPath,
        workspaceName: info.name,
        files: info.files,
        entryFile: entry,
        tabs: [],
        activeTabPath: null,
        pdfBytes: null,
        pdfRelPath: null,
        rawLog: "",
        stdoutLines: [],
        diagnostics: [],
        compileSuccess: null,
        compileDurationMs: null,
        statusMessage: `Opened ${info.name}`,
      });

      if (entry) {
        await get().openFile(entry);
        // Load existing PDF if already compiled in .build/
        const stem = entry.split("/").pop()?.replace(/\.tex$/i, "") ?? "main";
        const existingPdf = `.build/${stem}.pdf`;
        try {
          const bytes = await readPdfBytes(info.rootPath, existingPdf);
          set((s) => ({
            pdfBytes: bytes,
            pdfRelPath: existingPdf,
            pdfRevision: s.pdfRevision + 1,
          }));
        } catch {
          // No pre-existing PDF yet
        }
      }
      void get().loadSnapshots();
      void get().runPreflight();
    } catch (err) {
      set({
        errorMessage: err instanceof Error ? err.message : String(err),
        statusMessage: null,
      });
    }
  },

  openTexFilePicker: async () => {
    const picked = await pickOpenTexDialog();
    if (picked) {
      await get().openTexFilePath(picked);
    }
  },

  openTexFilePath: async (filePath) => {
    const normalized = filePath.replace(/\\/g, "/");
    const lastSlash = normalized.lastIndexOf("/");
    if (lastSlash < 0) return;
    // Preserve trailing slash for Windows drive roots like "C:/"
    const isDriveRoot = lastSlash === 2 && normalized[1] === ":";
    const parentDir = isDriveRoot
      ? filePath.slice(0, lastSlash + 1)
      : filePath.slice(0, lastSlash);
    const fileName = normalized.slice(lastSlash + 1);
    if (!parentDir || !fileName) return;

    set({ errorMessage: null, statusMessage: `Opening ${fileName}...` });
    try {
      const info = await openWorkspace(parentDir, false);
      set({
        rootPath: info.rootPath,
        workspaceName: info.name,
        files: info.files,
        entryFile: fileName,
        tabs: [],
        activeTabPath: null,
        pdfBytes: null,
        pdfRelPath: null,
        rawLog: "",
        stdoutLines: [],
        diagnostics: [],
        compileSuccess: null,
        compileDurationMs: null,
        statusMessage: `Opened ${fileName}`,
      });

      await get().openFile(fileName);
      const stem = fileName.replace(/\.tex$/i, "");
      const existingPdf = `.build/${stem}.pdf`;
      try {
        const bytes = await readPdfBytes(info.rootPath, existingPdf);
        set((s) => ({
          pdfBytes: bytes,
          pdfRelPath: existingPdf,
          pdfRevision: s.pdfRevision + 1,
        }));
      } catch {
        // No pre-existing PDF yet
      }

      void get().loadSnapshots();
      void get().runPreflight();
    } catch (err) {
      set({
        errorMessage: err instanceof Error ? err.message : String(err),
        statusMessage: null,
      });
    }
  },

  importZipPicker: async () => {
    const zipPath = await pickOpenZipDialog();
    if (!zipPath) return;
    await get().importZipPath(zipPath);
  },

  importZipPath: async (zipPath) => {
    const currentRoot = get().rootPath;
    let destDir = currentRoot;
    if (!destDir) {
      if (get().platformInfo?.isMobile) {
        const baseRoot = await getMobileWorkspacesRoot();
        const zipBase =
          zipPath
            .split(/[/\\]/)
            .pop()
            ?.replace(/\.zip$/i, "") || `project-${Date.now()}`;
        destDir = `${baseRoot}/${zipBase}`;
      } else {
        destDir = await pickFolderDialog("Select Destination Folder to Extract ZIP");
      }
    }
    if (!destDir) return;

    set({ errorMessage: null, statusMessage: "Importing ZIP archive..." });
    try {
      await importProjectZip(zipPath, destDir, true);
      if (currentRoot) {
        await get().refreshFileTree();
        const files = get().files;
        if (!get().entryFile) {
          const firstTex = findFirstTexFile(files);
          if (firstTex) {
            set({ entryFile: firstTex });
            await get().openFile(firstTex);
          }
        } else if (!get().activeTabPath) {
          const firstTex = findFirstTexFile(files);
          if (firstTex) await get().openFile(firstTex);
        }
        void get().runPreflight();
        set({ statusMessage: "Imported ZIP into workspace" });
      } else {
        await get().openFolderPath(destDir);
        set({ statusMessage: "Imported ZIP project" });
      }
    } catch (err) {
      set({
        errorMessage: err instanceof Error ? err.message : String(err),
        statusMessage: null,
      });
    }
  },

  refreshFileTree: async () => {
    const { rootPath, entryFile, activeTabPath } = get();
    if (!rootPath) return;
    try {
      const files = await listWorkspaceFiles(rootPath);
      const allFiles = new Set(flattenAllFiles(files));
      let nextEntry = entryFile;
      if (!nextEntry || !allFiles.has(nextEntry)) {
        nextEntry =
          activeTabPath &&
          activeTabPath.toLowerCase().endsWith(".tex") &&
          allFiles.has(activeTabPath)
            ? activeTabPath
            : findFirstTexFile(files);
      }
      set({ files, entryFile: nextEntry });
    } catch {
      // Ignore transient refresh errors
    }
  },

  openFile: async (relPath) => {
    const { rootPath, tabs } = get();
    if (!rootPath) return;

    if (relPath.toLowerCase().endsWith(".pdf")) {
      try {
        const bytes = await readPdfBytes(rootPath, relPath);
        set((s) => ({
          pdfBytes: bytes,
          pdfRelPath: relPath,
          pdfRevision: s.pdfRevision + 1,
        }));
      } catch (err) {
        set({ errorMessage: err instanceof Error ? err.message : String(err) });
      }
      return;
    }

    if (!isTextEditableFile(relPath)) {
      set({ statusMessage: `Preview/editing not supported for ${relPath}` });
      return;
    }

    const existing = tabs.find((t) => t.relPath === relPath);
    if (existing) {
      set({ activeTabPath: relPath });
      return;
    }

    try {
      const content = await readFileText(rootPath, relPath);
      const name = relPath.split("/").pop() ?? relPath;
      set((state) => {
        if (state.tabs.some((t) => t.relPath === relPath)) {
          return { activeTabPath: relPath };
        }
        return {
          tabs: [
            ...state.tabs,
            {
              relPath,
              name,
              content,
              savedContent: content,
              dirty: false,
            },
          ],
          activeTabPath: relPath,
          entryFile:
            state.entryFile ?? (relPath.toLowerCase().endsWith(".tex") ? relPath : null),
        };
      });
    } catch (err) {
      set({ errorMessage: err instanceof Error ? err.message : String(err) });
    }
  },

  updateTabContent: (relPath, content) => {
    set((state) => ({
      tabs: state.tabs.map((tab) =>
        tab.relPath === relPath
          ? { ...tab, content, dirty: content !== tab.savedContent }
          : tab
      ),
    }));
  },

  closeTab: (relPath) => {
    set((state) => {
      const idx = state.tabs.findIndex((t) => t.relPath === relPath);
      const nextTabs = state.tabs.filter((t) => t.relPath !== relPath);
      let nextActive = state.activeTabPath;
      if (state.activeTabPath === relPath) {
        nextActive =
          nextTabs[Math.min(idx, nextTabs.length - 1)]?.relPath ?? null;
      }
      return { tabs: nextTabs, activeTabPath: nextActive };
    });
  },

  setActiveTab: (relPath) => {
    set({ activeTabPath: relPath });
  },

  saveTab: async (relPath) => {
    const { rootPath, tabs } = get();
    if (!rootPath) return;
    const tab = tabs.find((t) => t.relPath === relPath);
    if (!tab) return;
    const writtenContent = tab.content;
    await writeFileText(rootPath, relPath, writtenContent);
    set((state) => ({
      tabs: state.tabs.map((t) =>
        t.relPath === relPath
          ? {
              ...t,
              savedContent: writtenContent,
              dirty: t.content !== writtenContent,
            }
          : t
      ),
    }));
  },

  saveAllDirtyTabs: async () => {
    const { rootPath, tabs } = get();
    if (!rootPath) return;
    const dirtyTabs = tabs.filter((t) => t.dirty);
    if (dirtyTabs.length === 0) return;

    const writtenByPath = new Map<string, string>();
    for (const tab of dirtyTabs) {
      const writtenContent = tab.content;
      await writeFileText(rootPath, tab.relPath, writtenContent);
      writtenByPath.set(tab.relPath, writtenContent);
    }

    set((state) => ({
      tabs: state.tabs.map((t) => {
        const writtenContent = writtenByPath.get(t.relPath);
        if (writtenContent === undefined) return t;
        return {
          ...t,
          savedContent: writtenContent,
          dirty: t.content !== writtenContent,
        };
      }),
    }));
  },

  createItem: async (relPath, kind) => {
    const { rootPath } = get();
    if (!rootPath) return;
    try {
      await createEntry(rootPath, relPath, kind);
      await get().refreshFileTree();
      if (kind === "file" && isTextEditableFile(relPath)) {
        await get().openFile(relPath);
      }
    } catch (err) {
      set({ errorMessage: err instanceof Error ? err.message : String(err) });
    }
  },

  renameItem: async (oldRelPath, newRelPath) => {
    const { rootPath } = get();
    if (!rootPath) return;
    try {
      await renameEntry(rootPath, oldRelPath, newRelPath);
      const oldPrefix = `${oldRelPath}/`;
      const remapPath = (p: string) =>
        p === oldRelPath
          ? newRelPath
          : p.startsWith(oldPrefix)
          ? `${newRelPath}/${p.slice(oldPrefix.length)}`
          : p;

      set((state) => ({
        tabs: state.tabs.map((t) => {
          const updatedRel = remapPath(t.relPath);
          return updatedRel !== t.relPath
            ? {
                ...t,
                relPath: updatedRel,
                name: updatedRel.split("/").pop() ?? updatedRel,
              }
            : t;
        }),
        activeTabPath: state.activeTabPath
          ? remapPath(state.activeTabPath)
          : null,
        entryFile: state.entryFile ? remapPath(state.entryFile) : null,
      }));
      void get().refreshFileTree();
      void get().runPreflight();
    } catch (err) {
      set({ errorMessage: err instanceof Error ? err.message : String(err) });
    }
  },

  deleteItem: async (relPath) => {
    const { rootPath } = get();
    if (!rootPath) return;
    try {
      await deleteEntry(rootPath, relPath);
      const prefix = `${relPath}/`;
      set((state) => {
        const nextTabs = state.tabs.filter(
          (t) => t.relPath !== relPath && !t.relPath.startsWith(prefix)
        );
        const activeRemoved =
          state.activeTabPath !== null &&
          (state.activeTabPath === relPath ||
            state.activeTabPath.startsWith(prefix));
        return {
          tabs: nextTabs,
          activeTabPath: activeRemoved ? (nextTabs[0]?.relPath ?? null) : state.activeTabPath,
        };
      });
      void get().refreshFileTree();
      void get().runPreflight();
    } catch (err) {
      set({ errorMessage: err instanceof Error ? err.message : String(err) });
    }
  },

  importFile: async (srcPath, destDirRel = "") => {
    if (srcPath.toLowerCase().endsWith(".zip")) {
      await get().importZipPath(srcPath);
      return;
    }

    const { rootPath } = get();
    if (!rootPath) {
      if (srcPath.toLowerCase().endsWith(".tex")) {
        await get().openTexFilePath(srcPath);
      }
      return;
    }

    const fileName = srcPath.split(/[/\\]/).pop();
    if (!fileName) return;
    const destRel = destDirRel ? `${destDirRel}/${fileName}` : fileName;
    try {
      await importExternalFile(rootPath, srcPath, destRel);
      await get().refreshFileTree();
      if (fileName.toLowerCase().endsWith(".tex")) {
        await get().openFile(destRel);
      }
      set({ statusMessage: `Imported ${fileName}` });
    } catch (err) {
      set({ errorMessage: err instanceof Error ? err.message : String(err) });
    }
  },

  appendStdoutLine: (line) => {
    set((state) => ({
      stdoutLines:
        state.stdoutLines.length >= 250
          ? [...state.stdoutLines.slice(-249), line]
          : [...state.stdoutLines, line],
    }));
  },

  compileActiveProject: async () => {
    const { rootPath, entryFile, activeTabPath, files, selectedEngine, compiling } =
      get();
    if (!rootPath || compiling) return;

    const allFiles = new Set(flattenAllFiles(files));
    let targetEntry =
      entryFile && allFiles.has(entryFile) ? entryFile : null;
    if (!targetEntry) {
      targetEntry =
        activeTabPath &&
        activeTabPath.toLowerCase().endsWith(".tex") &&
        allFiles.has(activeTabPath)
          ? activeTabPath
          : findFirstTexFile(files);
      if (targetEntry) {
        set({ entryFile: targetEntry });
      }
    }
    if (!targetEntry) {
      set({ errorMessage: "No .tex entry file selected to compile." });
      return;
    }

    set({
      compiling: true,
      errorMessage: null,
      stdoutLines: [],
      statusMessage: `Compiling ${targetEntry} with ${selectedEngine}...`,
    });

    try {
      await get().saveAllDirtyTabs();
      // Run pre-build snapshot in background so compilation starts immediately
      void createSnapshot(rootPath, `Before ${selectedEngine} build`)
        .then(() => get().loadSnapshots())
        .catch(() => {
          // Non-fatal if snapshot fails
        });

      const { platformInfo, engines } = get();
      const hasNativeEngine = engines.some(
        (e) => e.id === selectedEngine && e.available
      );
      const useWasm = Boolean(platformInfo?.isMobile && !hasNativeEngine);

      const result = useWasm
        ? await compileWithWasm({
            rootPath,
            entryFile: targetEntry,
            engine: selectedEngine,
            files,
            buildDir: ".build",
            onStatus: (msg) => set({ statusMessage: msg }),
          })
        : await compileProject(
            rootPath,
            targetEntry,
            selectedEngine,
            ".build"
          );
      const diagnostics = parseLatexLog(
        result.logContent,
        rootPath,
        targetEntry
      );

      let pdfBytes = get().pdfBytes;
      let pdfRelPath = get().pdfRelPath;
      let pdfRevision = get().pdfRevision;

      if (result.pdfRelPath) {
        try {
          pdfBytes = await readPdfBytes(rootPath, result.pdfRelPath);
          pdfRelPath = result.pdfRelPath;
          pdfRevision += 1;
        } catch {
          // Keep existing PDF if unreadable
        }
      }

      set({
        compiling: false,
        compileDurationMs: result.durationMs,
        compileSuccess: result.success,
        rawLog: result.logContent,
        diagnostics,
        pdfBytes,
        pdfRelPath,
        pdfRevision,
        statusMessage: result.cancelled
          ? "Compilation cancelled"
          : result.success
          ? `Compiled in ${(result.durationMs / 1000).toFixed(2)}s`
          : `Compile failed (${diagnostics.filter((d) => d.severity === "error").length} errors)`,
      });

      void get().refreshFileTree();
      void get().runPreflight();
    } catch (err) {
      set({
        compiling: false,
        compileSuccess: false,
        errorMessage: err instanceof Error ? err.message : String(err),
        statusMessage: "Compile failed",
      });
    }
  },

  cancelCompile: async () => {
    const { platformInfo } = get();
    if (platformInfo?.isMobile) {
      cancelWasmCompile();
      set({
        compiling: false,
        compileSuccess: false,
        statusMessage: "Compilation cancelled",
      });
      return;
    }
    try {
      await stopCompile();
    } catch {
      // Ignore if not running
    }
  },

  jumpToDiagnostic: async (diag) => {
    await get().openFile(diag.file);
    set({
      jumpTarget: {
        relPath: diag.file,
        line: diag.line,
        nonce: Date.now(),
      },
    });
  },

  setCursorOffset: (offset) => set({ cursorOffset: offset }),

  insertSnippet: (text) =>
    set({
      pendingSnippet: { text, nonce: Date.now() },
    }),

  addPreamblePackage: (usePackageLine) => {
    const { activeTabPath, tabs } = get();
    if (!activeTabPath) return;
    const tab = tabs.find((t) => t.relPath === activeTabPath);
    if (!tab) return;
    const updated = insertPackageInPreamble(tab.content, usePackageLine);
    if (updated !== tab.content) {
      get().updateTabContent(activeTabPath, updated);
      set({ statusMessage: `Added ${usePackageLine} to preamble` });
    }
  },

  applyTemplate: async (template) => {
    const { rootPath } = get();
    if (!rootPath) return;
    try {
      await writeFileText(rootPath, template.fileName, template.content);
      await get().refreshFileTree();
      set({ entryFile: template.fileName });
      await get().openFile(template.fileName);
      set({ statusMessage: `Created ${template.fileName} from ${template.name}` });
    } catch (err) {
      set({ errorMessage: err instanceof Error ? err.message : String(err) });
    }
  },

  forwardSyncAtCursor: async (line, col) => {
    const { rootPath, pdfRelPath, activeTabPath } = get();
    if (!rootPath || !pdfRelPath || !activeTabPath) return;
    try {
      const loc = await synctexForward(
        rootPath,
        pdfRelPath,
        activeTabPath,
        line,
        col
      );
      if (loc) {
        set({ pdfSyncHighlight: { ...loc, nonce: Date.now() } });
      } else {
        set({ statusMessage: "No SyncTeX match for this line (compile first)." });
      }
    } catch (err) {
      set({ errorMessage: err instanceof Error ? err.message : String(err) });
    }
  },

  inverseSyncAtPdf: async (page, x, y) => {
    const { rootPath, pdfRelPath } = get();
    if (!rootPath || !pdfRelPath) return;
    try {
      const loc = await synctexInverse(rootPath, pdfRelPath, page, x, y);
      if (loc) {
        await get().openFile(loc.texFile);
        set({
          jumpTarget: {
            relPath: loc.texFile,
            line: loc.line,
            nonce: Date.now(),
          },
        });
      }
    } catch (err) {
      set({ errorMessage: err instanceof Error ? err.message : String(err) });
    }
  },

  exportCompiledPdf: async () => {
    const { rootPath, pdfRelPath, workspaceName } = get();
    if (!rootPath || !pdfRelPath) {
      set({ errorMessage: "Compile a PDF first before exporting." });
      return;
    }
    const defaultName = pdfRelPath.split("/").pop() ?? `${workspaceName ?? "document"}.pdf`;
    const dest = await pickSavePdfDialog(defaultName);
    if (!dest) return;
    try {
      await exportPdf(rootPath, pdfRelPath, dest);
      set({ statusMessage: `Exported PDF to ${dest}` });
    } catch (err) {
      set({ errorMessage: err instanceof Error ? err.message : String(err) });
    }
  },

  exportSourceZip: async () => {
    const { rootPath, workspaceName } = get();
    if (!rootPath) return;
    const dest = await pickSaveZipDialog(`${workspaceName ?? "diskleaf-project"}.zip`);
    if (!dest) return;
    try {
      await exportProjectZip(rootPath, dest, true);
      set({ statusMessage: `Exported clean ZIP to ${dest}` });
    } catch (err) {
      set({ errorMessage: err instanceof Error ? err.message : String(err) });
    }
  },

  clearMessages: () => set({ errorMessage: null, statusMessage: null }),

  loadSnapshots: async () => {
    const { rootPath } = get();
    if (!rootPath) return;
    set({ snapshotsLoading: true });
    try {
      const snapshots = await listSnapshots(rootPath);
      if (get().rootPath !== rootPath) return;
      set({ snapshots, snapshotsLoading: false });
    } catch {
      if (get().rootPath === rootPath) {
        set({ snapshotsLoading: false });
      }
    }
  },

  takeSnapshot: async (label) => {
    const { rootPath } = get();
    if (!rootPath) return;
    try {
      await get().saveAllDirtyTabs();
      await createSnapshot(rootPath, label);
      await get().loadSnapshots();
      set({ statusMessage: "Snapshot saved" });
    } catch (err) {
      set({ errorMessage: err instanceof Error ? err.message : String(err) });
    }
  },

  openSnapshotDiff: async (snapshot) => {
    const { rootPath } = get();
    if (!rootPath) return;
    try {
      const diffs = await diffSnapshot(rootPath, snapshot.id);
      set({ snapshotDiffModal: { snapshot, diffs } });
    } catch (err) {
      set({ errorMessage: err instanceof Error ? err.message : String(err) });
    }
  },

  closeSnapshotDiff: () => set({ snapshotDiffModal: null }),

  restoreFromSnapshot: async (snapshotId) => {
    const { rootPath, tabs } = get();
    if (!rootPath) return;
    try {
      await restoreSnapshot(rootPath, snapshotId);
      await get().refreshFileTree();
      await get().loadSnapshots();
      // Reload open tabs from restored disk files; drop tabs whose files were removed
      const reloadedResults = await Promise.all(
        tabs.map(async (tab) => {
          try {
            const content = await readFileText(rootPath, tab.relPath);
            return { ...tab, content, savedContent: content, dirty: false };
          } catch {
            return null;
          }
        })
      );
      const reloadedTabs = reloadedResults.filter(
        (t): t is EditorTab => t !== null
      );
      const currentActive = get().activeTabPath;
      const nextActive =
        currentActive && reloadedTabs.some((t) => t.relPath === currentActive)
          ? currentActive
          : reloadedTabs[0]?.relPath ?? null;
      set({
        tabs: reloadedTabs,
        activeTabPath: nextActive,
        snapshotDiffModal: null,
        statusMessage: `Restored snapshot ${snapshotId}`,
      });
      void get().runPreflight();
    } catch (err) {
      set({ errorMessage: err instanceof Error ? err.message : String(err) });
    }
  },

  runPreflight: async () => {
    const { rootPath, files, tabs, rawLog, entryFile } = get();
    if (!rootPath) return;
    const allPaths = flattenAllFiles(files);
    const editablePaths = flattenEditableFiles(files).filter(
      (f) =>
        (f.relPath.toLowerCase().endsWith(".tex") ||
          f.relPath.toLowerCase().endsWith(".bib")) &&
        f.size <= 512 * 1024
    );
    const textFiles: Record<string, string> = {};
    const openTabMap = new Map(tabs.map((t) => [t.relPath, t.content]));
    const diskPaths: string[] = [];

    for (const { relPath } of editablePaths) {
      const openContent = openTabMap.get(relPath);
      if (openContent !== undefined) {
        textFiles[relPath] = openContent;
      } else {
        diskPaths.push(relPath);
      }
    }

    await Promise.all(
      diskPaths.map(async (relPath) => {
        try {
          textFiles[relPath] = await readFileText(rootPath, relPath);
        } catch {
          // Skip unreadable files
        }
      })
    );

    const issues = runPreflightCheck(
      textFiles,
      allPaths,
      rawLog,
      entryFile ?? "main.tex"
    );
    if (get().rootPath !== rootPath) return;
    set({ preflightIssues: issues });
  },

  installZeroConfigTectonic: async () => {
    set({ installingTectonic: true, errorMessage: null });
    try {
      const info = await installTectonic();
      await get().scanEngines();
      set({
        installingTectonic: false,
        selectedEngine: info.id,
        statusMessage: `Tectonic installed (${info.version ?? "ready"})`,
      });
    } catch (err) {
      set({
        installingTectonic: false,
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    }
  },

  installOverleafLatexLibraries: async () => {
    set({ installingLatexLibs: true, errorMessage: null });
    try {
      const summary = await installLatexLibraries();
      await get().scanEngines();
      set({
        installingLatexLibs: false,
        statusMessage: summary,
      });
    } catch (err) {
      set({
        installingLatexLibs: false,
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    }
  },
}));
