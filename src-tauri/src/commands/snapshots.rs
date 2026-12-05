use crate::commands::fs_ops::{resolve_safe_path, AuthorizedWorkspaces};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::State;
use walkdir::WalkDir;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotInfo {
    pub id: String,
    pub timestamp_ms: u64,
    pub label: String,
    pub file_count: usize,
    #[serde(default)]
    pub fingerprint: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotFileDiff {
    pub rel_path: String,
    pub status: String, // "added" | "modified" | "deleted"
    pub snapshot_content: String,
    pub current_content: String,
}

const SNAPSHOT_EXTENSIONS: &[&str] = &[
    "tex", "bib", "cls", "sty", "bst", "txt", "md", "json", "yaml", "yml",
];

use std::sync::atomic::{AtomicU64, Ordering};

static SNAPSHOT_SEQ: AtomicU64 = AtomicU64::new(0);

fn snapshots_root(root: &Path) -> PathBuf {
    root.join(".diskleaf").join("snapshots")
}

pub(crate) fn validate_snapshot_id(snapshot_id: &str) -> Result<&str, String> {
    let trimmed = snapshot_id.trim();
    if trimmed.is_empty()
        || !trimmed
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err(format!("Invalid snapshot id: {snapshot_id}"));
    }
    Ok(trimmed)
}

fn is_snapshot_source(rel: &str) -> bool {
    if rel.starts_with(".build/")
        || rel == ".build"
        || rel.starts_with(".diskleaf/")
        || rel == ".diskleaf"
        || rel.starts_with(".git/")
        || rel == ".git"
        || rel.starts_with("node_modules/")
        || rel == "node_modules"
    {
        return false;
    }
    let ext = Path::new(rel)
        .extension()
        .and_then(|e| e.to_str())
        .map(str::to_lowercase)
        .unwrap_or_default();
    SNAPSHOT_EXTENSIONS.contains(&ext.as_str())
}

fn collect_workspace_sources(root: &Path) -> BTreeMap<String, PathBuf> {
    let mut map = BTreeMap::new();
    for entry in WalkDir::new(root).into_iter().filter_map(Result::ok) {
        if entry.path_is_symlink() {
            continue;
        }
        let path = entry.path();
        let is_real_file = fs::symlink_metadata(path)
            .map(|m| !m.file_type().is_symlink() && m.is_file())
            .unwrap_or(false);
        if !is_real_file {
            continue;
        }
        let rel = path
            .strip_prefix(root)
            .unwrap_or(path)
            .to_string_lossy()
            .replace('\\', "/");
        if is_snapshot_source(&rel) {
            map.insert(rel, path.to_path_buf());
        }
    }
    map
}

fn compute_sources_fingerprint(sources: &BTreeMap<String, PathBuf>) -> String {
    // Fast FNV-1a 64-bit fingerprint over sorted (rel_path, byte_len, mtime_nanos)
    let mut hash: u64 = 0xcbf29ce484222325;
    let mix = |h: &mut u64, bytes: &[u8]| {
        for &b in bytes {
            *h ^= b as u64;
            *h = h.wrapping_mul(0x100000001b3);
        }
    };
    for (rel, path) in sources {
        mix(&mut hash, rel.as_bytes());
        mix(&mut hash, &[0]);
        if let Ok(meta) = fs::metadata(path) {
            mix(&mut hash, &meta.len().to_le_bytes());
            let mtime_ns = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_nanos() as u64)
                .unwrap_or(0);
            mix(&mut hash, &mtime_ns.to_le_bytes());
        }
    }
    format!("{hash:016x}")
}

fn list_snapshots_inner(root_path: &Path) -> Result<Vec<SnapshotInfo>, String> {
    let snaps_dir = snapshots_root(root_path);
    if !snaps_dir.is_dir() {
        return Ok(Vec::new());
    }

    let mut list = Vec::new();
    let entries = fs::read_dir(&snaps_dir)
        .map_err(|e| format!("Failed to read snapshots directory: {e}"))?;

    for entry in entries.filter_map(Result::ok) {
        let manifest_path = entry.path().join("manifest.json");
        if manifest_path.is_file() {
            if let Ok(raw) = fs::read_to_string(&manifest_path) {
                if let Ok(info) = serde_json::from_str::<SnapshotInfo>(&raw) {
                    list.push(info);
                }
            }
        }
    }

    list.sort_by(|a, b| b.timestamp_ms.cmp(&a.timestamp_ms));
    Ok(list)
}

fn create_snapshot_inner(root_path: &Path, label: Option<String>) -> Result<SnapshotInfo, String> {
    if !root_path.is_dir() {
        return Err(format!(
            "Workspace directory does not exist: {}",
            root_path.display()
        ));
    }

    let sources = collect_workspace_sources(root_path);
    let fingerprint = compute_sources_fingerprint(&sources);
    let resolved_label = label
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Manual Snapshot".to_string());

    // Skip redundant auto-snapshots when no tracked source files changed
    if resolved_label.starts_with("Before ") {
        if let Ok(existing) = list_snapshots_inner(root_path) {
            if let Some(latest) = existing.into_iter().next() {
                if latest.fingerprint.as_deref() == Some(fingerprint.as_str()) {
                    return Ok(latest);
                }
            }
        }
    }

    let now_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let seq = SNAPSHOT_SEQ.fetch_add(1, Ordering::Relaxed);
    let id = format!("snap-{now_ms}-{seq}");
    let snap_dir = snapshots_root(root_path).join(&id);
    let files_dir = snap_dir.join("files");
    fs::create_dir_all(&files_dir)
        .map_err(|e| format!("Failed to create snapshot directory: {e}"))?;

    for (rel, abs_path) in &sources {
        let dest = files_dir.join(rel.replace('/', std::path::MAIN_SEPARATOR_STR));
        if let Some(parent) = dest.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create snapshot subdir: {e}"))?;
        }
        fs::copy(abs_path, &dest)
            .map_err(|e| format!("Failed to copy {rel} to snapshot: {e}"))?;
    }

    let info = SnapshotInfo {
        id,
        timestamp_ms: now_ms,
        label: resolved_label,
        file_count: sources.len(),
        fingerprint: Some(fingerprint),
    };

    let manifest = serde_json::to_string_pretty(&info)
        .map_err(|e| format!("Failed to serialize snapshot manifest: {e}"))?;
    fs::write(snap_dir.join("manifest.json"), manifest)
        .map_err(|e| format!("Failed to write snapshot manifest: {e}"))?;

    // Prune old automatic pre-build snapshots beyond the most recent 25
    const MAX_AUTO_SNAPSHOTS: usize = 25;
    if let Ok(all) = list_snapshots_inner(root_path) {
        let auto_snaps: Vec<_> = all
            .into_iter()
            .filter(|s| s.label.starts_with("Before "))
            .collect();
        for old in auto_snaps.into_iter().skip(MAX_AUTO_SNAPSHOTS) {
            let old_dir = snapshots_root(root_path).join(&old.id);
            let _ = fs::remove_dir_all(old_dir);
        }
    }

    Ok(info)
}

#[tauri::command]
pub async fn create_snapshot(
    root: String,
    label: Option<String>,
    auth_state: State<'_, AuthorizedWorkspaces>,
) -> Result<SnapshotInfo, String> {
    let root_path = auth_state.verify(Path::new(&root))?;
    tokio::task::spawn_blocking(move || create_snapshot_inner(&root_path, label))
        .await
        .map_err(|e| format!("Snapshot task failed: {e}"))?
}

#[tauri::command]
pub async fn list_snapshots(
    root: String,
    auth_state: State<'_, AuthorizedWorkspaces>,
) -> Result<Vec<SnapshotInfo>, String> {
    let root_path = auth_state.verify(Path::new(&root))?;
    tokio::task::spawn_blocking(move || list_snapshots_inner(&root_path))
        .await
        .map_err(|e| format!("List snapshots task failed: {e}"))?
}

#[tauri::command]
pub async fn diff_snapshot(
    root: String,
    snapshot_id: String,
    auth_state: State<'_, AuthorizedWorkspaces>,
) -> Result<Vec<SnapshotFileDiff>, String> {
    let valid_id = validate_snapshot_id(&snapshot_id)?.to_string();
    let root_path = auth_state.verify(Path::new(&root))?;
    tokio::task::spawn_blocking(move || {
        let files_dir = snapshots_root(&root_path).join(&valid_id).join("files");
        if !files_dir.is_dir() {
            return Err(format!("Snapshot not found: {snapshot_id}"));
        }

        let snap_sources = collect_workspace_sources(&files_dir);
        let curr_sources = collect_workspace_sources(&root_path);

        let mut all_paths = BTreeSet::new();
        all_paths.extend(snap_sources.keys().cloned());
        all_paths.extend(curr_sources.keys().cloned());

        let mut diffs = Vec::new();
        let read_bounded = |p: &Path| -> Option<String> {
            let meta = fs::metadata(p).ok()?;
            if meta.len() > 2 * 1024 * 1024 {
                return None;
            }
            fs::read_to_string(p).ok()
        };
        for rel in all_paths {
            let snap_text = snap_sources.get(&rel).and_then(|p| read_bounded(p));
            let curr_text = curr_sources.get(&rel).and_then(|p| read_bounded(p));

            match (snap_text, curr_text) {
                (Some(s), Some(c)) if s != c => {
                    diffs.push(SnapshotFileDiff {
                        rel_path: rel,
                        status: "modified".to_string(),
                        snapshot_content: s,
                        current_content: c,
                    });
                }
                (Some(s), None) => {
                    diffs.push(SnapshotFileDiff {
                        rel_path: rel,
                        status: "deleted".to_string(),
                        snapshot_content: s,
                        current_content: String::new(),
                    });
                }
                (None, Some(c)) => {
                    diffs.push(SnapshotFileDiff {
                        rel_path: rel,
                        status: "added".to_string(),
                        snapshot_content: String::new(),
                        current_content: c,
                    });
                }
                _ => {}
            }
        }

        Ok(diffs)
    })
    .await
    .map_err(|e| format!("Diff snapshot task failed: {e}"))?
}

#[tauri::command]
pub async fn restore_snapshot(
    root: String,
    snapshot_id: String,
    auth_state: State<'_, AuthorizedWorkspaces>,
) -> Result<(), String> {
    let valid_id = validate_snapshot_id(&snapshot_id)?.to_string();
    let root_path = auth_state.verify(Path::new(&root))?;
    tokio::task::spawn_blocking(move || {
        let files_dir = snapshots_root(&root_path).join(&valid_id).join("files");
        if !files_dir.is_dir() {
            return Err(format!("Snapshot not found: {snapshot_id}"));
        }

        // Create safety backup before restoring; abort if backup fails
        create_snapshot_inner(&root_path, Some(format!("Before restore ({valid_id})")))
            .map_err(|e| format!("Aborting restore because safety backup failed: {e}"))?;

        let snap_sources = collect_workspace_sources(&files_dir);
        let curr_sources = collect_workspace_sources(&root_path);

        for (rel, snap_abs) in &snap_sources {
            let dest_abs = resolve_safe_path(&root_path, rel)?;
            if let Some(parent) = dest_abs.parent() {
                fs::create_dir_all(parent)
                    .map_err(|e| format!("Failed to create parent dir for {rel}: {e}"))?;
            }
            fs::copy(snap_abs, &dest_abs)
                .map_err(|e| format!("Failed to restore {rel}: {e}"))?;
        }

        // Remove source files created after the snapshot was taken
        for (rel, curr_abs) in curr_sources {
            if !snap_sources.contains_key(&rel) {
                fs::remove_file(&curr_abs)
                    .map_err(|e| format!("Failed to remove post-snapshot file {rel}: {e}"))?;
            }
        }

        Ok(())
    })
    .await
    .map_err(|e| format!("Restore snapshot task failed: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validate_snapshot_id_allows_only_safe_chars() {
        assert!(validate_snapshot_id("snap-1700000000-1").is_ok());
        assert!(validate_snapshot_id("").is_err());
        assert!(validate_snapshot_id("../evil").is_err());
        assert!(validate_snapshot_id("a/b").is_err());
        assert!(validate_snapshot_id(r"a\b").is_err());
        assert!(validate_snapshot_id("snap;rm").is_err());
    }
}
