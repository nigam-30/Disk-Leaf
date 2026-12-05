use crate::commands::compiler::find_executable;
use crate::commands::fs_ops::{resolve_safe_path, AuthorizedWorkspaces};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{AppHandle, State};

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ForwardSyncLocation {
    pub page: u32,
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InverseSyncLocation {
    pub tex_file: String,
    pub line: u32,
}

fn has_leading_dash(path: &Path) -> bool {
    path.file_name()
        .and_then(|n| n.to_str())
        .is_some_and(|s| s.starts_with('-'))
}

fn resolve_synctex_pdf_target(root: &Path, pdf_rel_path: &str) -> Result<PathBuf, String> {
    let pdf_abs = resolve_safe_path(root, pdf_rel_path)?;
    let stem = pdf_abs
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("main");

    let direct_gz = pdf_abs.with_extension("synctex.gz");
    if direct_gz.is_file() {
        return Ok(pdf_abs);
    }

    let build_pdf = root.join(".build").join(format!("{stem}.pdf"));
    let build_gz = root.join(".build").join(format!("{stem}.synctex.gz"));
    if build_gz.is_file() {
        return Ok(build_pdf);
    }

    Ok(pdf_abs)
}

fn normalize_tex_rel(root: &Path, raw_input: &str) -> String {
    let clean = raw_input.trim().replace('\\', "/");
    let root_norm = root.to_string_lossy().replace('\\', "/");
    let root_trimmed = root_norm.trim_end_matches('/');

    let stripped = if clean
        .to_lowercase()
        .starts_with(&(root_trimmed.to_lowercase() + "/"))
    {
        &clean[root_trimmed.len() + 1..]
    } else {
        clean.as_str()
    };

    stripped.trim_start_matches("./").to_string()
}

#[tauri::command]
pub async fn synctex_forward(
    root: String,
    pdf_path: String,
    tex_file: String,
    line: u32,
    col: u32,
    app: AppHandle,
    auth_state: State<'_, AuthorizedWorkspaces>,
) -> Result<Option<ForwardSyncLocation>, String> {
    let Some(synctex_bin) = find_executable("synctex", Some(&app)) else {
        return Ok(None);
    };

    let root_path = auth_state.verify(Path::new(&root))?;
    let pdf_target = resolve_synctex_pdf_target(&root_path, &pdf_path)?;
    let tex_abs = resolve_safe_path(&root_path, &tex_file)?;
    if has_leading_dash(&tex_abs) || has_leading_dash(&pdf_target) {
        return Err("Invalid filename starting with '-'".to_string());
    }

    tokio::task::spawn_blocking(move || {
        let mut cmd = Command::new(synctex_bin);
        cmd.current_dir(&root_path).args([
            "view",
            "-i",
            &format!("{line}:{col}:{}", tex_abs.to_string_lossy()),
            "-o",
            &pdf_target.to_string_lossy(),
        ]);

        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let output = cmd
            .output()
            .map_err(|e| format!("Failed to run synctex view: {e}"))?;
        let stdout = String::from_utf8_lossy(&output.stdout);

        let mut page: Option<u32> = None;
        let mut x: Option<f64> = None;
        let mut y: Option<f64> = None;

        for raw in stdout.lines() {
            let trimmed = raw.trim();
            if let Some(val) = trimmed.strip_prefix("Page:") {
                if page.is_none() {
                    page = val.trim().parse::<u32>().ok();
                }
            } else if let Some(val) = trimmed.strip_prefix("x:") {
                if x.is_none() {
                    x = val.trim().parse::<f64>().ok();
                }
            } else if let Some(val) = trimmed.strip_prefix("y:") {
                if y.is_none() {
                    y = val.trim().parse::<f64>().ok();
                }
            }
            if page.is_some() && x.is_some() && y.is_some() {
                break;
            }
        }

        if let (Some(p), Some(px), Some(py)) = (page, x, y) {
            Ok(Some(ForwardSyncLocation {
                page: p,
                x: px,
                y: py,
            }))
        } else {
            Ok(None)
        }
    })
    .await
    .map_err(|e| format!("SyncTeX forward task failed: {e}"))?
}

#[tauri::command]
pub async fn synctex_inverse(
    root: String,
    pdf_path: String,
    page: u32,
    x: f64,
    y: f64,
    app: AppHandle,
    auth_state: State<'_, AuthorizedWorkspaces>,
) -> Result<Option<InverseSyncLocation>, String> {
    let Some(synctex_bin) = find_executable("synctex", Some(&app)) else {
        return Ok(None);
    };

    let root_path = auth_state.verify(Path::new(&root))?;
    let pdf_target = resolve_synctex_pdf_target(&root_path, &pdf_path)?;
    if has_leading_dash(&pdf_target) {
        return Err("Invalid PDF filename starting with '-'".to_string());
    }

    tokio::task::spawn_blocking(move || {
        let mut cmd = Command::new(synctex_bin);
        cmd.current_dir(&root_path).args([
            "edit",
            "-o",
            &format!("{page}:{x:.2}:{y:.2}:{}", pdf_target.to_string_lossy()),
        ]);

        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let output = cmd
            .output()
            .map_err(|e| format!("Failed to run synctex edit: {e}"))?;
        let stdout = String::from_utf8_lossy(&output.stdout);

        let mut tex_file: Option<String> = None;
        let mut line: Option<u32> = None;

        for raw in stdout.lines() {
            let trimmed = raw.trim();
            if let Some(val) = trimmed.strip_prefix("Input:") {
                if tex_file.is_none() {
                    tex_file = Some(normalize_tex_rel(&root_path, val));
                }
            } else if let Some(val) = trimmed.strip_prefix("Line:") {
                if line.is_none() {
                    line = val.trim().parse::<u32>().ok();
                }
            }
            if tex_file.is_some() && line.is_some() {
                break;
            }
        }

        if let (Some(tf), Some(ln)) = (tex_file, line) {
            if resolve_safe_path(&root_path, &tf).is_err() {
                return Ok(None);
            }
            Ok(Some(InverseSyncLocation {
                tex_file: tf,
                line: ln.max(1),
            }))
        } else {
            Ok(None)
        }
    })
    .await
    .map_err(|e| format!("SyncTeX inverse task failed: {e}"))?
}
