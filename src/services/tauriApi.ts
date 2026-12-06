import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open, save } from "@tauri-apps/plugin-dialog";

export interface EngineInfo {
  id: string;
  name: string;
  category: "engine" | "bibliography" | "synctex" | string;
  available: boolean;
  path: string | null;
  version: string | null;
}

export interface WorkspaceEntry {
  name: string;
  relPath: string;
  isDir: boolean;
  size: number;
  children: WorkspaceEntry[] | null;
}

export interface WorkspaceInfo {
  rootPath: string;
  name: string;
  files: WorkspaceEntry[];
}

export interface CompileStdoutEvent {
  stream: "stdout" | "stderr" | string;
  line: string;
}

export interface CompileResult {
  success: boolean;
  cancelled: boolean;
  engine: string;
  entryFile: string;
  pdfRelPath: string | null;
  logRelPath: string | null;
  logContent: string;
  exitCode: number | null;
  durationMs: number;
}

export interface PlatformInfo {
  os: string;
  arch: string;
  isMobile: boolean;
  isAndroid: boolean;
}

export interface MobileWorkspaceSummary {
  name: string;
  rootPath: string;
}

export async function getPlatformInfo(): Promise<PlatformInfo> {
  return invoke<PlatformInfo>("get_platform_info");
}

export async function getMobileWorkspacesRoot(): Promise<string> {
  return invoke<string>("get_mobile_workspaces_root");
}

export async function listMobileWorkspaces(): Promise<MobileWorkspaceSummary[]> {
  return invoke<MobileWorkspaceSummary[]>("list_mobile_workspaces");
}

export async function detectTexEngines(): Promise<EngineInfo[]> {
  return invoke<EngineInfo[]>("detect_tex_engines");
}

export async function installTectonic(): Promise<EngineInfo> {
  return invoke<EngineInfo>("install_tectonic");
}

export async function installLatexLibraries(): Promise<string> {
  return invoke<string>("install_latex_libraries");
}

declare global {
  interface Window {
    DiskLeafAndroid?: {
      pickFolder?: () => void;
    };
    __onDiskleafFolderPicked?: (path: string | null) => void;
  }
}

export async function pickFolderDialog(title = "Open or Create LaTeX Project Folder"): Promise<string | null> {
  if (typeof window !== "undefined" && window.DiskLeafAndroid?.pickFolder) {
    return new Promise<string | null>((resolve) => {
      window.__onDiskleafFolderPicked = (path: string | null) => {
        delete window.__onDiskleafFolderPicked;
        resolve(path || null);
      };
      window.DiskLeafAndroid!.pickFolder!();
    });
  }
  const selected = await open({
    directory: true,
    multiple: false,
    title,
  });
  return typeof selected === "string" ? selected : null;
}

export async function pickOpenTexDialog(title = "Open Existing .tex File"): Promise<string | null> {
  const selected = await open({
    directory: false,
    multiple: false,
    title,
    filters: [{ name: "LaTeX Document", extensions: ["tex"] }],
  });
  return typeof selected === "string" ? selected : null;
}

export async function pickOpenZipDialog(title = "Import LaTeX Project ZIP"): Promise<string | null> {
  const selected = await open({
    directory: false,
    multiple: false,
    title,
    filters: [{ name: "ZIP Archive", extensions: ["zip"] }],
  });
  return typeof selected === "string" ? selected : null;
}

export async function pickSavePdfDialog(defaultName = "main.pdf"): Promise<string | null> {
  return save({
    title: "Export Compiled PDF",
    defaultPath: defaultName,
    filters: [{ name: "PDF Document", extensions: ["pdf"] }],
  });
}

export async function pickSaveZipDialog(defaultName = "project.zip"): Promise<string | null> {
  return save({
    title: "Export Project Source as ZIP",
    defaultPath: defaultName,
    filters: [{ name: "ZIP Archive", extensions: ["zip"] }],
  });
}

export async function openWorkspace(
  rootPath: string,
  createStarterIfEmpty = true
): Promise<WorkspaceInfo> {
  return invoke<WorkspaceInfo>("open_workspace", {
    rootPath,
    createStarterIfEmpty,
  });
}

export async function listWorkspaceFiles(root: string): Promise<WorkspaceEntry[]> {
  return invoke<WorkspaceEntry[]>("list_workspace_files", { root });
}

export async function readFileText(root: string, relPath: string): Promise<string> {
  return invoke<string>("read_file_text", { root, relPath });
}

export async function writeFileText(
  root: string,
  relPath: string,
  content: string
): Promise<void> {
  return invoke("write_file_text", { root, relPath, content });
}

export async function createEntry(
  root: string,
  relPath: string,
  kind: "file" | "dir"
): Promise<void> {
  return invoke("create_entry", { root, relPath, kind });
}

export async function renameEntry(
  root: string,
  oldRelPath: string,
  newRelPath: string
): Promise<void> {
  return invoke("rename_entry", { root, oldRelPath, newRelPath });
}

export async function deleteEntry(root: string, relPath: string): Promise<void> {
  return invoke("delete_entry", { root, relPath });
}

export async function importExternalFile(
  root: string,
  srcPath: string,
  destRelPath: string
): Promise<void> {
  return invoke("import_external_file", { root, srcPath, destRelPath });
}

export async function readPdfBytes(root: string, pdfRelPath: string): Promise<Uint8Array> {
  const buf = await invoke<ArrayBuffer>("read_pdf_bytes", { root, pdfRelPath });
  return new Uint8Array(buf);
}

export async function readFileBytes(root: string, relPath: string): Promise<Uint8Array> {
  const buf = await invoke<ArrayBuffer>("read_file_bytes", { root, relPath });
  return new Uint8Array(buf);
}

export async function writeFileBytes(
  root: string,
  relPath: string,
  bytes: Uint8Array
): Promise<void> {
  return invoke("write_file_bytes", { root, relPath, bytes: Array.from(bytes) });
}

export async function exportPdf(
  root: string,
  pdfRelPath: string,
  destPath: string
): Promise<void> {
  return invoke("export_pdf", { root, pdfRelPath, destPath });
}

export async function exportProjectZip(
  root: string,
  destZipPath: string,
  excludeBuildArtifacts = true
): Promise<void> {
  return invoke("export_project_zip", {
    root,
    destZipPath,
    excludeBuildArtifacts,
  });
}

export async function importProjectZip(
  zipPath: string,
  destDir: string,
  stripSingleRoot = true
): Promise<void> {
  return invoke("import_project_zip", {
    zipPath,
    destDir,
    stripSingleRoot,
  });
}

export async function compileProject(
  root: string,
  entryFile: string,
  engine: string,
  buildDir = ".build"
): Promise<CompileResult> {
  return invoke<CompileResult>("compile_project", {
    root,
    entryFile,
    engine,
    buildDir,
  });
}

export async function stopCompile(): Promise<void> {
  return invoke("stop_compile");
}

export interface ForwardSyncLocation {
  page: number;
  x: number;
  y: number;
}

export interface InverseSyncLocation {
  texFile: string;
  line: number;
}

export async function synctexForward(
  root: string,
  pdfPath: string,
  texFile: string,
  line: number,
  col: number
): Promise<ForwardSyncLocation | null> {
  return invoke<ForwardSyncLocation | null>("synctex_forward", {
    root,
    pdfPath,
    texFile,
    line,
    col,
  });
}

export async function synctexInverse(
  root: string,
  pdfPath: string,
  page: number,
  x: number,
  y: number
): Promise<InverseSyncLocation | null> {
  return invoke<InverseSyncLocation | null>("synctex_inverse", {
    root,
    pdfPath,
    page,
    x,
    y,
  });
}

export interface SnapshotInfo {
  id: string;
  timestampMs: number;
  label: string;
  fileCount: number;
}

export interface SnapshotFileDiff {
  relPath: string;
  status: "added" | "modified" | "deleted" | string;
  snapshotContent: string;
  currentContent: string;
}

export async function createSnapshot(
  root: string,
  label?: string
): Promise<SnapshotInfo> {
  return invoke<SnapshotInfo>("create_snapshot", { root, label });
}

export async function listSnapshots(root: string): Promise<SnapshotInfo[]> {
  return invoke<SnapshotInfo[]>("list_snapshots", { root });
}

export async function diffSnapshot(
  root: string,
  snapshotId: string
): Promise<SnapshotFileDiff[]> {
  return invoke<SnapshotFileDiff[]>("diff_snapshot", { root, snapshotId });
}

export async function restoreSnapshot(
  root: string,
  snapshotId: string
): Promise<void> {
  return invoke("restore_snapshot", { root, snapshotId });
}

export function onCompileStdout(
  handler: (event: CompileStdoutEvent) => void
): Promise<UnlistenFn> {
  return listen<CompileStdoutEvent>("compile:stdout", (e) => handler(e.payload));
}

export function onFsChanged(handler: () => void): Promise<UnlistenFn> {
  return listen("fs:changed", () => handler());
}
