use crate::watcher::{watch_workspace, WatcherState};
use serde::Serialize;
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};
use walkdir::WalkDir;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

pub struct AuthorizedWorkspaces {
    roots: Mutex<HashSet<PathBuf>>,
}

impl Default for AuthorizedWorkspaces {
    fn default() -> Self {
        Self {
            roots: Mutex::new(HashSet::new()),
        }
    }
}

impl AuthorizedWorkspaces {
    pub fn authorize(&self, root: &Path) -> Result<PathBuf, String> {
        let canon = fs::canonicalize(root)
            .map_err(|e| format!("Failed to canonicalize workspace root: {e}"))?;
        if canon.parent().is_none() {
            return Err("Refusing to open filesystem root as a workspace".to_string());
        }
        let mut guard = self
            .roots
            .lock()
            .map_err(|e| format!("Workspace auth lock poisoned: {e}"))?;
        guard.insert(canon.clone());
        Ok(canon)
    }

    pub fn verify(&self, root: &Path) -> Result<PathBuf, String> {
        let canon = fs::canonicalize(root)
            .map_err(|e| format!("Workspace directory is invalid or inaccessible: {e}"))?;
        let guard = self
            .roots
            .lock()
            .map_err(|e| format!("Workspace auth lock poisoned: {e}"))?;
        if !guard.contains(&canon) {
            return Err("Workspace path is not authorized. Open the workspace first.".to_string());
        }
        Ok(canon)
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceEntry {
    pub name: String,
    pub rel_path: String,
    pub is_dir: bool,
    pub size: u64,
    pub children: Option<Vec<WorkspaceEntry>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceInfo {
    pub root_path: String,
    pub name: String,
    pub files: Vec<WorkspaceEntry>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformInfo {
    pub os: String,
    pub arch: String,
    pub is_mobile: bool,
    pub is_android: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileWorkspaceSummary {
    pub name: String,
    pub root_path: String,
}

#[tauri::command]
pub fn get_platform_info() -> PlatformInfo {
    PlatformInfo {
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        is_mobile: cfg!(any(target_os = "android", target_os = "ios")),
        is_android: cfg!(target_os = "android"),
    }
}

#[tauri::command]
pub fn get_mobile_workspaces_root(app: AppHandle) -> Result<String, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data directory: {e}"))?;
    let workspaces = base.join("workspaces");
    fs::create_dir_all(&workspaces)
        .map_err(|e| format!("Failed to create workspaces directory: {e}"))?;
    Ok(workspaces.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn list_mobile_workspaces(app: AppHandle) -> Result<Vec<MobileWorkspaceSummary>, String> {
    let root_str = get_mobile_workspaces_root(app)?;
    let root = PathBuf::from(&root_str);
    let mut result = Vec::new();
    let entries = fs::read_dir(&root)
        .map_err(|e| format!("Failed to list mobile workspaces: {e}"))?;
    for entry in entries.filter_map(Result::ok) {
        let path = entry.path();
        if path.is_dir() {
            let name = entry.file_name().to_string_lossy().into_owned();
            result.push(MobileWorkspaceSummary {
                name,
                root_path: path.to_string_lossy().into_owned(),
            });
        }
    }
    result.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    Ok(result)
}

const STARTER_MAIN_TEX: &str = r#"\documentclass[11pt,a4paper]{article}
\usepackage[utf8]{inputenc}
\usepackage[T1]{fontenc}
\usepackage{lmodern}
\usepackage{amsmath,amssymb}
\usepackage{graphicx}

\title{Untitled DiskLeaf Document}
\author{Author}
\date{\today}

\begin{document}
\maketitle

\section{Introduction}
Welcome to \textbf{DiskLeaf} — your local-first LaTeX workspace.

Here is an inline equation $E = mc^2$ and a displayed equation:
\[
  \int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi}
\]

\end{document}
"#;

const IGNORED_DIRS: &[&str] = &[".git", ".diskleaf", "node_modules"];

const BUILD_ARTIFACT_EXTENSIONS: &[&str] = &[
    "aux",
    "log",
    "out",
    "toc",
    "lof",
    "lot",
    "fls",
    "fdb_latexmk",
    "bbl",
    "blg",
    "bcf",
    "nav",
    "snm",
    "vrb",
];

pub fn resolve_safe_path(root: &Path, rel_path: &str) -> Result<PathBuf, String> {
    if rel_path.contains('\0') {
        return Err("Null bytes are not allowed in paths".to_string());
    }
    let normalized = rel_path.replace('\\', "/");
    let rel = Path::new(&normalized);

    if rel.is_absolute() {
        return Err("Absolute paths are not allowed inside workspace".to_string());
    }

    let mut clean = PathBuf::new();
    for comp in rel.components() {
        match comp {
            Component::Normal(part) => clean.push(part),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(format!("Invalid relative path: {rel_path}"));
            }
        }
    }

    let candidate = root.join(&clean);

    // Fail-closed: canonicalize root and nearest existing ancestor to prevent
    // symlink or Windows junction escapes.
    let canon_root = fs::canonicalize(root)
        .map_err(|e| format!("Failed to canonicalize workspace root: {e}"))?;
    let mut check = candidate.as_path();
    loop {
        if check.exists() {
            let canon_check = fs::canonicalize(check)
                .map_err(|e| format!("Failed to canonicalize path {rel_path}: {e}"))?;
            if !canon_check.starts_with(&canon_root) {
                return Err(format!(
                    "Path escapes workspace boundary via symlink/junction: {rel_path}"
                ));
            }
            break;
        }
        match check.parent() {
            Some(p) if p != check => check = p,
            _ => {
                return Err(format!(
                    "Cannot verify workspace boundary for path: {rel_path}"
                ))
            }
        }
    }

    Ok(candidate)
}

fn to_rel_string(root: &Path, path: &Path) -> String {
    path.strip_prefix(root)
        .unwrap_or(path)
        .to_string_lossy()
        .replace('\\', "/")
}

fn build_tree(root: &Path, dir: &Path) -> Result<Vec<WorkspaceEntry>, String> {
    let mut entries = Vec::new();
    let read_dir = fs::read_dir(dir)
        .map_err(|e| format!("Failed to read directory {}: {e}", dir.display()))?;

    for item in read_dir {
        let item = item.map_err(|e| format!("Failed to read entry: {e}"))?;
        let path = item.path();
        let name = item.file_name().to_string_lossy().into_owned();

        if IGNORED_DIRS.contains(&name.as_str()) {
            continue;
        }

        let meta = match fs::symlink_metadata(&path) {
            Ok(m) => m,
            Err(_) => continue,
        };
        if meta.file_type().is_symlink() {
            continue;
        }
        let is_dir = meta.is_dir();
        let children = if is_dir {
            Some(build_tree(root, &path)?)
        } else {
            None
        };

        entries.push(WorkspaceEntry {
            name,
            rel_path: to_rel_string(root, &path),
            is_dir,
            size: if is_dir { 0 } else { meta.len() },
            children,
        });
    }

    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    Ok(entries)
}

fn has_any_tex_file(entries: &[WorkspaceEntry]) -> bool {
    entries.iter().any(|entry| {
        if entry.is_dir {
            entry
                .children
                .as_deref()
                .map(has_any_tex_file)
                .unwrap_or(false)
        } else {
            entry.name.to_lowercase().ends_with(".tex")
        }
    })
}

fn is_build_artifact(rel_path: &str) -> bool {
    let lower = rel_path.to_lowercase();
    if lower == ".build" || lower.starts_with(".build/") || lower.ends_with(".synctex.gz") || lower.ends_with(".run.xml") {
        return true;
    }
    if let Some(ext) = Path::new(&lower).extension().and_then(|e| e.to_str()) {
        return BUILD_ARTIFACT_EXTENSIONS.contains(&ext);
    }
    false
}

#[tauri::command]
pub fn open_workspace(
    root_path: String,
    create_starter_if_empty: Option<bool>,
    app: AppHandle,
    watcher_state: State<WatcherState>,
    auth_state: State<AuthorizedWorkspaces>,
) -> Result<WorkspaceInfo, String> {
    let root = PathBuf::from(&root_path);
    if !root.exists() {
        fs::create_dir_all(&root)
            .map_err(|e| format!("Failed to create workspace directory: {e}"))?;
    }
    if !root.is_dir() {
        return Err(format!("Selected path is not a directory: {root_path}"));
    }

    let canon_root = auth_state.authorize(&root)?;

    let mut files = build_tree(&canon_root, &canon_root)?;
    if create_starter_if_empty.unwrap_or(true) && !has_any_tex_file(&files) {
        let main_tex = canon_root.join("main.tex");
        if !main_tex.exists() {
            fs::write(&main_tex, STARTER_MAIN_TEX)
                .map_err(|e| format!("Failed to create starter main.tex: {e}"))?;
            files = build_tree(&canon_root, &canon_root)?;
        }
    }

    if let Err(err) = watch_workspace(app, &watcher_state, &canon_root) {
        eprintln!("Warning: filesystem watcher failed to start: {err}");
    }

    let name = canon_root
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| root_path.clone());

    Ok(WorkspaceInfo {
        root_path: canon_root.to_string_lossy().into_owned(),
        name,
        files,
    })
}

#[tauri::command]
pub fn list_workspace_files(
    root: String,
    auth_state: State<AuthorizedWorkspaces>,
) -> Result<Vec<WorkspaceEntry>, String> {
    let root_path = auth_state.verify(Path::new(&root))?;
    build_tree(&root_path, &root_path)
}

#[tauri::command]
pub fn read_file_text(
    root: String,
    rel_path: String,
    auth_state: State<AuthorizedWorkspaces>,
) -> Result<String, String> {
    const MAX_EDITOR_FILE_BYTES: u64 = 10 * 1024 * 1024;
    let root_path = auth_state.verify(Path::new(&root))?;
    let path = resolve_safe_path(&root_path, &rel_path)?;
    let meta = fs::metadata(&path)
        .map_err(|e| format!("Failed to stat file {rel_path}: {e}"))?;
    if meta.len() > MAX_EDITOR_FILE_BYTES {
        return Err(format!(
            "File {rel_path} is too large to open in editor ({} MB > 10 MB limit)",
            meta.len() / (1024 * 1024)
        ));
    }
    let bytes = fs::read(&path)
        .map_err(|e| format!("Failed to read file {rel_path}: {e}"))?;
    if bytes.contains(&0) {
        return Err(format!("Cannot open binary file as text: {rel_path}"));
    }
    let text = match String::from_utf8(bytes) {
        Ok(s) => s,
        Err(err) => String::from_utf8_lossy(err.as_bytes()).into_owned(),
    };
    Ok(text.strip_prefix('\u{FEFF}').unwrap_or(&text).to_string())
}

#[tauri::command]
pub fn write_file_text(
    root: String,
    rel_path: String,
    content: String,
    auth_state: State<AuthorizedWorkspaces>,
) -> Result<(), String> {
    let root_path = auth_state.verify(Path::new(&root))?;
    let path = resolve_safe_path(&root_path, &rel_path)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create parent directories: {e}"))?;
    }
    fs::write(&path, content).map_err(|e| format!("Failed to write file {rel_path}: {e}"))
}

#[tauri::command]
pub fn create_entry(
    root: String,
    rel_path: String,
    kind: String,
    auth_state: State<AuthorizedWorkspaces>,
) -> Result<(), String> {
    let root_path = auth_state.verify(Path::new(&root))?;
    let path = resolve_safe_path(&root_path, &rel_path)?;
    if path.exists() {
        return Err(format!("Entry already exists: {rel_path}"));
    }

    match kind.as_str() {
        "dir" => fs::create_dir_all(&path)
            .map_err(|e| format!("Failed to create directory {rel_path}: {e}")),
        "file" => {
            if let Some(parent) = path.parent() {
                fs::create_dir_all(parent)
                    .map_err(|e| format!("Failed to create parent directories: {e}"))?;
            }
            fs::write(&path, "").map_err(|e| format!("Failed to create file {rel_path}: {e}"))
        }
        _ => Err(format!("Unsupported entry kind: {kind}")),
    }
}

#[tauri::command]
pub fn rename_entry(
    root: String,
    old_rel_path: String,
    new_rel_path: String,
    auth_state: State<AuthorizedWorkspaces>,
) -> Result<(), String> {
    let root_path = auth_state.verify(Path::new(&root))?;
    let old_path = resolve_safe_path(&root_path, &old_rel_path)?;
    let new_path = resolve_safe_path(&root_path, &new_rel_path)?;

    if !old_path.exists() {
        return Err(format!("Source does not exist: {old_rel_path}"));
    }
    if new_path.exists() {
        return Err(format!("Target already exists: {new_rel_path}"));
    }
    if let Some(parent) = new_path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create target parent directory: {e}"))?;
    }

    fs::rename(&old_path, &new_path)
        .map_err(|e| format!("Failed to rename {old_rel_path} to {new_rel_path}: {e}"))
}

#[tauri::command]
pub fn delete_entry(
    root: String,
    rel_path: String,
    auth_state: State<AuthorizedWorkspaces>,
) -> Result<(), String> {
    let root_path = auth_state.verify(Path::new(&root))?;
    let path = resolve_safe_path(&root_path, &rel_path)?;
    if !path.exists() {
        return Err(format!("Entry does not exist: {rel_path}"));
    }
    if path.is_dir() {
        fs::remove_dir_all(&path)
            .map_err(|e| format!("Failed to delete directory {rel_path}: {e}"))
    } else {
        fs::remove_file(&path).map_err(|e| format!("Failed to delete file {rel_path}: {e}"))
    }
}

#[tauri::command]
pub fn import_external_file(
    root: String,
    src_path: String,
    dest_rel_path: String,
    auth_state: State<AuthorizedWorkspaces>,
) -> Result<(), String> {
    let root_path = auth_state.verify(Path::new(&root))?;
    let src = PathBuf::from(&src_path);
    if !src.is_file() {
        return Err(format!("Source file does not exist: {src_path}"));
    }
    let dest = resolve_safe_path(&root_path, &dest_rel_path)?;
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create target directory: {e}"))?;
    }
    fs::copy(&src, &dest)
        .map(|_| ())
        .map_err(|e| format!("Failed to import file to {dest_rel_path}: {e}"))
}

#[tauri::command]
pub async fn read_pdf_bytes(
    root: String,
    pdf_rel_path: String,
    auth_state: State<'_, AuthorizedWorkspaces>,
) -> Result<tauri::ipc::Response, String> {
    let root_path = auth_state.verify(Path::new(&root))?;
    let bytes = tokio::task::spawn_blocking(move || {
        let path = resolve_safe_path(&root_path, &pdf_rel_path)?;
        fs::read(&path).map_err(|e| format!("Failed to read PDF {pdf_rel_path}: {e}"))
    })
    .await
    .map_err(|e| format!("PDF read task failed: {e}"))??;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub async fn read_file_bytes(
    root: String,
    rel_path: String,
    auth_state: State<'_, AuthorizedWorkspaces>,
) -> Result<tauri::ipc::Response, String> {
    const MAX_ASSET_BYTES: u64 = 50 * 1024 * 1024;
    let root_path = auth_state.verify(Path::new(&root))?;
    let bytes = tokio::task::spawn_blocking(move || {
        let path = resolve_safe_path(&root_path, &rel_path)?;
        let meta = fs::metadata(&path)
            .map_err(|e| format!("Failed to stat file {rel_path}: {e}"))?;
        if meta.len() > MAX_ASSET_BYTES {
            return Err(format!("File {rel_path} exceeds 50 MB limit"));
        }
        fs::read(&path).map_err(|e| format!("Failed to read file {rel_path}: {e}"))
    })
    .await
    .map_err(|e| format!("File read task failed: {e}"))??;
    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub async fn write_file_bytes(
    root: String,
    rel_path: String,
    bytes: Vec<u8>,
    auth_state: State<'_, AuthorizedWorkspaces>,
) -> Result<(), String> {
    let root_path = auth_state.verify(Path::new(&root))?;
    tokio::task::spawn_blocking(move || {
        let path = resolve_safe_path(&root_path, &rel_path)?;
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create parent directories: {e}"))?;
        }
        fs::write(&path, bytes).map_err(|e| format!("Failed to write file {rel_path}: {e}"))
    })
    .await
    .map_err(|e| format!("File write task failed: {e}"))?
}

#[tauri::command]
pub fn export_pdf(
    root: String,
    pdf_rel_path: String,
    dest_path: String,
    auth_state: State<AuthorizedWorkspaces>,
) -> Result<(), String> {
    let root_path = auth_state.verify(Path::new(&root))?;
    let src = resolve_safe_path(&root_path, &pdf_rel_path)?;
    if !src.is_file() {
        return Err(format!("Compiled PDF not found: {pdf_rel_path}"));
    }
    fs::copy(&src, &dest_path)
        .map(|_| ())
        .map_err(|e| format!("Failed to export PDF: {e}"))
}

#[tauri::command]
pub async fn export_project_zip(
    root: String,
    dest_zip_path: String,
    exclude_build_artifacts: Option<bool>,
    auth_state: State<'_, AuthorizedWorkspaces>,
) -> Result<(), String> {
    let root_path = auth_state.verify(Path::new(&root))?;

    tokio::task::spawn_blocking(move || {
        let exclude_artifacts = exclude_build_artifacts.unwrap_or(true);
        let zip_file = File::create(&dest_zip_path)
            .map_err(|e| format!("Failed to create zip file: {e}"))?;
        let mut zip = ZipWriter::new(zip_file);
        let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

        for entry in WalkDir::new(&root_path).into_iter().filter_map(Result::ok) {
            if entry.path_is_symlink() {
                continue;
            }
            let path = entry.path();
            if path == root_path {
                continue;
            }
            let meta = match fs::symlink_metadata(path) {
                Ok(m) => m,
                Err(_) => continue,
            };
            if meta.file_type().is_symlink() {
                continue;
            }

            let rel = to_rel_string(&root_path, path);
            if IGNORED_DIRS
                .iter()
                .any(|ignored| rel == *ignored || rel.starts_with(&format!("{ignored}/")))
            {
                continue;
            }
            if exclude_artifacts && is_build_artifact(&rel) {
                continue;
            }

            if meta.is_dir() {
                let dir_name = format!("{rel}/");
                zip.add_directory(dir_name, options)
                    .map_err(|e| format!("Failed to add directory to zip: {e}"))?;
            } else if meta.is_file() {
                zip.start_file(&rel, options)
                    .map_err(|e| format!("Failed to add file {rel} to zip: {e}"))?;
                let mut f = File::open(path)
                    .map_err(|e| format!("Failed to read {rel} for zip: {e}"))?;
                std::io::copy(&mut f, &mut zip)
                    .map_err(|e| format!("Failed to write {rel} to zip: {e}"))?;
            }
        }

        zip.finish()
            .map_err(|e| format!("Failed to finalize zip archive: {e}"))?;
        Ok(())
    })
    .await
    .map_err(|e| format!("ZIP export task failed: {e}"))?
}

fn is_sensitive_zip_entry(rel_str: &str) -> bool {
    rel_str.is_empty()
        || rel_str.starts_with("__MACOSX/")
        || rel_str == "__MACOSX"
        || rel_str.ends_with("/.DS_Store")
        || rel_str == ".DS_Store"
        || rel_str == ".git"
        || rel_str.starts_with(".git/")
        || rel_str == ".diskleaf"
        || rel_str.starts_with(".diskleaf/")
}

#[tauri::command]
pub async fn import_project_zip(
    zip_path: String,
    dest_dir: String,
    strip_single_root: Option<bool>,
    auth_state: State<'_, AuthorizedWorkspaces>,
) -> Result<(), String> {
    const MAX_ZIP_ENTRIES: usize = 10_000;
    const MAX_ZIP_EXTRACT_BYTES: u64 = 512 * 1024 * 1024;

    let dest_root = PathBuf::from(&dest_dir);
    if !dest_root.exists() {
        fs::create_dir_all(&dest_root)
            .map_err(|e| format!("Failed to create destination directory: {e}"))?;
    }
    if !dest_root.is_dir() {
        return Err(format!("Destination is not a directory: {dest_dir}"));
    }
    let canon_dest = auth_state.authorize(&dest_root)?;

    tokio::task::spawn_blocking(move || {
        let zip_file = File::open(&zip_path)
            .map_err(|e| format!("Failed to open zip archive {zip_path}: {e}"))?;
        let mut archive = ZipArchive::new(zip_file)
            .map_err(|e| format!("Invalid zip archive: {e}"))?;

        if archive.len() > MAX_ZIP_ENTRIES {
            return Err(format!(
                "ZIP archive has too many entries ({} > {MAX_ZIP_ENTRIES})",
                archive.len()
            ));
        }

        let should_strip = strip_single_root.unwrap_or(true);
        let mut common_root: Option<String> = None;
        let mut can_strip = should_strip;

        if can_strip {
            for i in 0..archive.len() {
                let file = archive
                    .by_index(i)
                    .map_err(|e| format!("Failed to read zip entry: {e}"))?;
                let Some(enclosed) = file.enclosed_name() else {
                    continue;
                };
                let rel_str = enclosed.to_string_lossy().replace('\\', "/");
                if is_sensitive_zip_entry(&rel_str) {
                    continue;
                }
                let first_comp = rel_str.split('/').next().unwrap_or("");
                if first_comp.is_empty() || (!rel_str.contains('/') && !file.is_dir()) {
                    can_strip = false;
                    break;
                }
                match &common_root {
                    None => common_root = Some(first_comp.to_string()),
                    Some(existing) if existing != first_comp => {
                        can_strip = false;
                        break;
                    }
                    _ => {}
                }
            }
        }

        let strip_prefix = if can_strip {
            common_root.map(|r| format!("{r}/"))
        } else {
            None
        };

        let mut total_extracted: u64 = 0;
        let mut created_files: Vec<PathBuf> = Vec::new();
        let mut created_dirs: Vec<PathBuf> = Vec::new();

        for i in 0..archive.len() {
            let mut file = archive
                .by_index(i)
                .map_err(|e| format!("Failed to read zip entry: {e}"))?;
            let Some(enclosed) = file.enclosed_name() else {
                continue;
            };
            let mut rel_str = enclosed.to_string_lossy().replace('\\', "/");

            if let Some(prefix) = &strip_prefix {
                if let Some(stripped) = rel_str.strip_prefix(prefix) {
                    rel_str = stripped.to_string();
                } else if rel_str == prefix.trim_end_matches('/') {
                    continue;
                }
            }

            if is_sensitive_zip_entry(&rel_str) {
                continue;
            }

            let target_path = resolve_safe_path(&canon_dest, &rel_str)?;
            if file.is_dir() {
                if !target_path.exists() {
                    created_dirs.push(target_path.clone());
                }
                fs::create_dir_all(&target_path)
                    .map_err(|e| format!("Failed to create directory {rel_str}: {e}"))?;
            } else {
                if let Some(parent) = target_path.parent() {
                    if !parent.exists() {
                        created_dirs.push(parent.to_path_buf());
                    }
                    fs::create_dir_all(parent)
                        .map_err(|e| format!("Failed to create parent directory for {rel_str}: {e}"))?;
                }
                let mut out = File::create(&target_path)
                    .map_err(|e| format!("Failed to create file {rel_str}: {e}"))?;
                created_files.push(target_path.clone());
                let mut limited = (&mut file).take(MAX_ZIP_EXTRACT_BYTES.saturating_sub(total_extracted) + 1);
                let written = std::io::copy(&mut limited, &mut out)
                    .map_err(|e| format!("Failed to extract file {rel_str}: {e}"))?;
                total_extracted = total_extracted.saturating_add(written);
                if total_extracted > MAX_ZIP_EXTRACT_BYTES {
                    drop(out);
                    for f in &created_files {
                        let _ = fs::remove_file(f);
                    }
                    for d in created_dirs.iter().rev() {
                        let _ = fs::remove_dir(d);
                    }
                    return Err("ZIP extraction aborted: archive exceeds 512 MB uncompressed limit".to_string());
                }
            }
        }

        Ok(())
    })
    .await
    .map_err(|e| format!("ZIP import task failed: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolve_safe_path_rejects_traversal_and_null_bytes() {
        let dir = std::env::temp_dir().join("diskleaf_test_safe_path");
        let _ = fs::create_dir_all(&dir);
        assert!(resolve_safe_path(&dir, "../outside.tex").is_err());
        assert!(resolve_safe_path(&dir, "a/../../outside.tex").is_err());
        assert!(resolve_safe_path(&dir, "main\0.tex").is_err());
        #[cfg(windows)]
        assert!(resolve_safe_path(&dir, r"C:\Windows\System32\cmd.exe").is_err());
        #[cfg(not(windows))]
        assert!(resolve_safe_path(&dir, "/etc/passwd").is_err());
        assert!(resolve_safe_path(&dir, "chapters/intro.tex").is_ok());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn resolve_safe_path_fails_closed_on_missing_root() {
        let missing = PathBuf::from("nonexistent_diskleaf_root_12345");
        assert!(resolve_safe_path(&missing, "main.tex").is_err());
    }

    #[test]
    fn authorized_workspaces_enforces_registration() {
        let dir = std::env::temp_dir().join("diskleaf_test_auth");
        let _ = fs::create_dir_all(&dir);
        let auth = AuthorizedWorkspaces::default();
        assert!(auth.verify(&dir).is_err());
        assert!(auth.authorize(&dir).is_ok());
        assert!(auth.verify(&dir).is_ok());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn sensitive_zip_entries_are_filtered() {
        assert!(is_sensitive_zip_entry(".git/hooks/post-checkout"));
        assert!(is_sensitive_zip_entry(".diskleaf/snapshots/x"));
        assert!(is_sensitive_zip_entry("__MACOSX/._main.tex"));
        assert!(!is_sensitive_zip_entry("chapters/main.tex"));
    }
}
