use crate::commands::fs_ops::resolve_safe_path;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Mutex;
use std::time::Instant;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command as TokioCommand;
use tokio::sync::oneshot;

use std::sync::atomic::{AtomicU64, Ordering};

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

static NEXT_COMPILE_ID: AtomicU64 = AtomicU64::new(1);

pub struct CompilerState {
    cancel_tx: Mutex<Option<(u64, oneshot::Sender<()>)>>,
}

impl Default for CompilerState {
    fn default() -> Self {
        Self {
            cancel_tx: Mutex::new(None),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineInfo {
    pub id: String,
    pub name: String,
    pub category: String,
    pub available: bool,
    pub path: Option<String>,
    pub version: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompileStdoutEvent {
    pub stream: String,
    pub line: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CompileResult {
    pub success: bool,
    pub cancelled: bool,
    pub engine: String,
    pub entry_file: String,
    pub pdf_rel_path: Option<String>,
    pub log_rel_path: Option<String>,
    pub log_content: String,
    pub exit_code: Option<i32>,
    pub duration_ms: u64,
}

struct ToolSpec {
    id: &'static str,
    name: &'static str,
    category: &'static str,
    version_arg: &'static str,
}

const TOOL_SPECS: &[ToolSpec] = &[
    ToolSpec {
        id: "pdflatex",
        name: "pdfLaTeX",
        category: "engine",
        version_arg: "--version",
    },
    ToolSpec {
        id: "xelatex",
        name: "XeLaTeX",
        category: "engine",
        version_arg: "--version",
    },
    ToolSpec {
        id: "lualatex",
        name: "LuaLaTeX",
        category: "engine",
        version_arg: "--version",
    },
    ToolSpec {
        id: "tectonic",
        name: "Tectonic",
        category: "engine",
        version_arg: "--version",
    },
    ToolSpec {
        id: "biber",
        name: "Biber",
        category: "bibliography",
        version_arg: "--version",
    },
    ToolSpec {
        id: "synctex",
        name: "SyncTeX",
        category: "synctex",
        version_arg: "help",
    },
];

fn cached_bin_dir(app: Option<&AppHandle>) -> Option<PathBuf> {
    app.and_then(|a| a.path().app_local_data_dir().ok())
        .map(|d| d.join("bin"))
}

fn find_executable(bin: &str, app: Option<&AppHandle>) -> Option<PathBuf> {
    if let Some(bin_dir) = cached_bin_dir(app) {
        #[cfg(windows)]
        let cached = bin_dir.join(format!("{bin}.exe"));
        #[cfg(not(windows))]
        let cached = bin_dir.join(bin);
        if cached.is_file() {
            return Some(cached);
        }
    }

    if let Some(path_var) = std::env::var_os("PATH") {
        #[cfg(windows)]
        let extensions: Vec<String> = std::env::var("PATHEXT")
            .unwrap_or_else(|_| ".EXE;.CMD;.BAT;.COM".to_string())
            .split(';')
            .filter(|s| !s.is_empty())
            .map(|s| s.to_lowercase())
            .collect();

        for dir in std::env::split_paths(&path_var) {
            if !dir.is_dir() {
                continue;
            }

            let direct = dir.join(bin);
            if direct.is_file() {
                return Some(direct);
            }

            #[cfg(windows)]
            {
                for ext in &extensions {
                    let candidate = dir.join(format!("{bin}{ext}"));
                    if candidate.is_file() {
                        return Some(candidate);
                    }
                }
            }
        }
    }

    #[cfg(windows)]
    {
        let extensions: Vec<String> = std::env::var("PATHEXT")
            .unwrap_or_else(|_| ".EXE;.CMD;.BAT;.COM".to_string())
            .split(';')
            .filter(|s| !s.is_empty())
            .map(|s| s.to_lowercase())
            .collect();
        let mut fallback_dirs: Vec<PathBuf> = Vec::new();
        if let Some(local_app_data) = std::env::var_os("LOCALAPPDATA") {
            fallback_dirs.push(
                PathBuf::from(local_app_data)
                    .join("Programs")
                    .join("MiKTeX")
                    .join("miktex")
                    .join("bin")
                    .join("x64"),
            );
        }
        fallback_dirs.push(PathBuf::from(r"C:\Program Files\MiKTeX\miktex\bin\x64"));
        for year in ["2026", "2025", "2024", "2023"] {
            fallback_dirs.push(PathBuf::from(format!(r"C:\texlive\{year}\bin\windows")));
        }
        for dir in fallback_dirs {
            if !dir.is_dir() {
                continue;
            }
            for ext in &extensions {
                let candidate = dir.join(format!("{bin}{ext}"));
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }

    None
}

fn read_tool_version(path: &Path, arg: &str) -> Option<String> {
    let mut cmd = Command::new(path);
    cmd.arg(arg);

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let output = cmd.output().ok()?;
    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);

    let first_line = stdout
        .lines()
        .chain(stderr.lines())
        .map(str::trim)
        .find(|line| !line.is_empty())?;

    Some(first_line.to_string())
}

#[tauri::command]
pub fn detect_tex_engines(app: AppHandle) -> Vec<EngineInfo> {
    TOOL_SPECS
        .iter()
        .map(|spec| {
            let found = find_executable(spec.id, Some(&app));
            match found {
                Some(path) => {
                    let version = read_tool_version(&path, spec.version_arg);
                    EngineInfo {
                        id: spec.id.to_string(),
                        name: spec.name.to_string(),
                        category: spec.category.to_string(),
                        available: true,
                        path: Some(path.to_string_lossy().into_owned()),
                        version,
                    }
                }
                None => EngineInfo {
                    id: spec.id.to_string(),
                    name: spec.name.to_string(),
                    category: spec.category.to_string(),
                    available: false,
                    path: None,
                    version: None,
                },
            }
        })
        .collect()
}

#[tauri::command]
pub async fn install_tectonic(app: AppHandle) -> Result<EngineInfo, String> {
    if let Some(existing) = find_executable("tectonic", Some(&app)) {
        let version = read_tool_version(&existing, "--version");
        return Ok(EngineInfo {
            id: "tectonic".to_string(),
            name: "Tectonic".to_string(),
            category: "engine".to_string(),
            available: true,
            path: Some(existing.to_string_lossy().into_owned()),
            version,
        });
    }

    let bin_dir = cached_bin_dir(Some(&app))
        .ok_or_else(|| "Unable to resolve local app data directory".to_string())?;
    fs::create_dir_all(&bin_dir)
        .map_err(|e| format!("Failed to create bin directory: {e}"))?;

    #[cfg(target_os = "windows")]
    {
        let url = "https://github.com/tectonic-typesetting/tectonic/releases/download/tectonic%400.15.0/tectonic-0.15.0-x86_64-pc-windows-msvc.zip";
        let zip_path = bin_dir.join("tectonic.zip");
        let esc = |p: &Path| p.to_string_lossy().replace('\'', "''");
        let script = format!(
            "$ProgressPreference='SilentlyContinue'; Invoke-WebRequest -Uri '{}' -OutFile '{}'; Expand-Archive -Path '{}' -DestinationPath '{}' -Force; Remove-Item '{}' -Force",
            url,
            esc(&zip_path),
            esc(&zip_path),
            esc(&bin_dir),
            esc(&zip_path)
        );
        let mut cmd = TokioCommand::new("powershell");
        cmd.args(["-NoProfile", "-NonInteractive", "-Command", &script]);
        cmd.creation_flags(CREATE_NO_WINDOW);
        let output = cmd
            .output()
            .await
            .map_err(|e| format!("Failed to launch PowerShell installer: {e}"))?;
        if !output.status.success() {
            let err = String::from_utf8_lossy(&output.stderr);
            return Err(format!("Failed to download Tectonic: {err}"));
        }
    }

    #[cfg(target_os = "android")]
    {
        let _ = &bin_dir;
        return Err(
            "Desktop Tectonic binaries are not compatible with Android. Bundle an aarch64-linux-android TeX engine in jniLibs or use a WASM/remote backend."
                .to_string(),
        );
    }

    #[cfg(not(any(target_os = "windows", target_os = "android")))]
    {
        let target = if cfg!(target_os = "macos") {
            if cfg!(target_arch = "aarch64") {
                "aarch64-apple-darwin"
            } else {
                "x86_64-apple-darwin"
            }
        } else {
            "x86_64-unknown-linux-gnu"
        };
        let url = format!(
            "https://github.com/tectonic-typesetting/tectonic/releases/download/tectonic%400.15.0/tectonic-0.15.0-{target}.tar.gz"
        );
        let tgz_path = bin_dir.join("tectonic.tar.gz");
        let dl = TokioCommand::new("curl")
            .args(["-fsSL", &url, "-o", &tgz_path.to_string_lossy()])
            .output()
            .await
            .map_err(|e| format!("Failed to run curl: {e}"))?;
        if !dl.status.success() {
            return Err(format!(
                "Failed to download Tectonic: {}",
                String::from_utf8_lossy(&dl.stderr)
            ));
        }
        let untar = TokioCommand::new("tar")
            .args([
                "-xzf",
                &tgz_path.to_string_lossy(),
                "-C",
                &bin_dir.to_string_lossy(),
            ])
            .output()
            .await
            .map_err(|e| format!("Failed to extract Tectonic: {e}"))?;
        let _ = fs::remove_file(&tgz_path);
        if !untar.status.success() {
            return Err(format!(
                "Failed to extract Tectonic: {}",
                String::from_utf8_lossy(&untar.stderr)
            ));
        }
    }

    let installed = find_executable("tectonic", Some(&app))
        .ok_or_else(|| "Tectonic archive extracted but binary was not found".to_string())?;
    let version = read_tool_version(&installed, "--version");
    Ok(EngineInfo {
        id: "tectonic".to_string(),
        name: "Tectonic".to_string(),
        category: "engine".to_string(),
        available: true,
        path: Some(installed.to_string_lossy().into_owned()),
        version,
    })
}

/// Curated Overleaf & Prism standard CTAN packages.
const OVERLEAF_CORE_PACKAGES: &[&str] = &[
    "amsmath", "amsfonts", "amssymb", "mathtools", "amsthm", "thmtools",
    "geometry", "graphicx", "xcolor", "hyperref", "cleveref", "url", "xurl",
    "booktabs", "tabularx", "multirow", "longtable", "array", "colortbl",
    "enumitem", "fancyhdr", "titlesec", "microtype", "lmodern", "cm-super",
    "babel", "csquotes", "caption", "subcaption", "float", "wrapfig",
    "setspace", "parskip", "listings", "tcolorbox", "pgf", "pgfplots",
    "siunitx", "mhchem", "chemfig", "algorithm2e", "algorithms", "algorithmicx",
    "biblatex", "biber", "natbib", "ulem", "cancel", "physics", "braket",
    "todonotes", "pdfpages", "epstopdf-pkg", "etoolbox", "environ",
    "adjustbox", "rotating", "pdflscape", "appendix", "tocbibind",
    "glossaries", "imakeidx", "beamer", "ieeetran", "acmart", "revtex", "minted",
];

#[tauri::command]
pub async fn install_latex_libraries(app: AppHandle) -> Result<String, String> {
    let mut actions: Vec<String> = Vec::new();

    // 1. Ensure Tectonic (zero-config, auto-fetches any CTAN package on demand) is available.
    let tectonic_info = install_tectonic(app.clone()).await?;
    actions.push(format!(
        "Tectonic ready ({})",
        tectonic_info.version.unwrap_or_else(|| "installed".to_string())
    ));

    // 2. If MiKTeX is installed, enable on-the-fly auto-install and install Overleaf/Prism core packages.
    if let Some(initexmf) = find_executable("initexmf", Some(&app)) {
        let mut cmd = TokioCommand::new(&initexmf);
        cmd.arg("--set-config-value=[MPM]AutoInstall=1");
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);
        let _ = cmd.output().await;
        actions.push("MiKTeX auto-install enabled".to_string());
    }

    if let Some(mpm) = find_executable("mpm", Some(&app)) {
        let mut update_cmd = TokioCommand::new(&mpm);
        update_cmd.arg("--update-db");
        #[cfg(windows)]
        update_cmd.creation_flags(CREATE_NO_WINDOW);
        let _ = update_cmd.output().await;

        let mut installed_count = 0usize;
        for pkg in OVERLEAF_CORE_PACKAGES {
            let mut pkg_cmd = TokioCommand::new(&mpm);
            pkg_cmd.arg(format!("--install={pkg}"));
            #[cfg(windows)]
            pkg_cmd.creation_flags(CREATE_NO_WINDOW);
            if let Ok(out) = pkg_cmd.output().await {
                if out.status.success() {
                    installed_count += 1;
                }
            }
        }
        actions.push(format!(
            "MiKTeX synced {installed_count}/{} Overleaf/Prism core packages",
            OVERLEAF_CORE_PACKAGES.len()
        ));
    } else if let Some(tlmgr) = find_executable("tlmgr", Some(&app)) {
        let mut cmd = TokioCommand::new(&tlmgr);
        cmd.arg("install");
        cmd.args(OVERLEAF_CORE_PACKAGES);
        #[cfg(windows)]
        cmd.creation_flags(CREATE_NO_WINDOW);
        let out = cmd
            .output()
            .await
            .map_err(|e| format!("Failed to run tlmgr: {e}"))?;
        if out.status.success() {
            actions.push(format!(
                "TeX Live installed {} Overleaf/Prism core packages",
                OVERLEAF_CORE_PACKAGES.len()
            ));
        } else {
            let err = String::from_utf8_lossy(&out.stderr);
            actions.push(format!("TeX Live tlmgr finished with warnings: {}", err.trim()));
        }
    }

    Ok(actions.join(" • "))
}

#[tauri::command]
pub fn stop_compile(state: State<CompilerState>) -> Result<(), String> {
    let mut guard = state
        .cancel_tx
        .lock()
        .map_err(|e| format!("Compiler state lock poisoned: {e}"))?;
    if let Some((_, tx)) = guard.take() {
        let _ = tx.send(());
    }
    Ok(())
}

#[tauri::command]
pub async fn compile_project(
    root: String,
    entry_file: String,
    engine: String,
    build_dir: Option<String>,
    app: AppHandle,
    state: State<'_, CompilerState>,
) -> Result<CompileResult, String> {
    let allowed_engines = ["pdflatex", "xelatex", "lualatex", "tectonic"];
    if !allowed_engines.contains(&engine.as_str()) {
        return Err(format!("Unsupported TeX engine: {engine}"));
    }

    let bin_path = find_executable(&engine, Some(&app))
        .ok_or_else(|| format!("Engine '{engine}' was not found on PATH"))?;

    let root_path = PathBuf::from(&root);
    if !root_path.is_dir() {
        return Err(format!("Project directory does not exist: {root}"));
    }

    let entry_abs = resolve_safe_path(&root_path, &entry_file)?;
    if !entry_abs.is_file() {
        return Err(format!("Entry file does not exist: {entry_file}"));
    }

    let build_rel = build_dir
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| ".build".to_string());
    let build_abs = resolve_safe_path(&root_path, &build_rel)?;
    fs::create_dir_all(&build_abs)
        .map_err(|e| format!("Failed to create build directory {build_rel}: {e}"))?;

    let compile_id = NEXT_COMPILE_ID.fetch_add(1, Ordering::Relaxed);
    let (cancel_tx, mut cancel_rx) = oneshot::channel::<()>();
    {
        let mut guard = state
            .cancel_tx
            .lock()
            .map_err(|e| format!("Compiler state lock poisoned: {e}"))?;
        if let Some((_, prev)) = guard.take() {
            let _ = prev.send(());
        }
        *guard = Some((compile_id, cancel_tx));
    }

    let started = Instant::now();
    let work_dir = entry_abs.parent().unwrap_or(&root_path);
    let entry_input = entry_abs
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| entry_file.clone());
    let out_dir_arg = if work_dir == root_path {
        build_rel.clone()
    } else {
        build_abs.to_string_lossy().into_owned()
    };

    let mut cmd = TokioCommand::new(&bin_path);
    cmd.current_dir(work_dir);

    if engine == "tectonic" {
        cmd.args([
            "-X",
            "compile",
            &entry_input,
            "--outdir",
            &out_dir_arg,
            "--synctex",
            "--keep-logs",
        ]);
    } else {
        cmd.args([
            "-interaction=nonstopmode",
            "-file-line-error",
            "-synctex=1",
            &format!("-output-directory={out_dir_arg}"),
            &entry_input,
        ]);
    }

    cmd.stdout(Stdio::piped());
    cmd.stderr(Stdio::piped());

    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to spawn {engine}: {e}"))?;

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();

    let app_out = app.clone();
    let out_task = tokio::spawn(async move {
        let mut collected = String::new();
        if let Some(out) = stdout {
            let mut reader = BufReader::new(out).lines();
            while let Ok(Some(line)) = reader.next_line().await {
                collected.push_str(&line);
                collected.push('\n');
                let _ = app_out.emit(
                    "compile:stdout",
                    CompileStdoutEvent {
                        stream: "stdout".to_string(),
                        line,
                    },
                );
            }
        }
        collected
    });

    let app_err = app.clone();
    let err_task = tokio::spawn(async move {
        let mut collected = String::new();
        if let Some(err) = stderr {
            let mut reader = BufReader::new(err).lines();
            while let Ok(Some(line)) = reader.next_line().await {
                collected.push_str(&line);
                collected.push('\n');
                let _ = app_err.emit(
                    "compile:stdout",
                    CompileStdoutEvent {
                        stream: "stderr".to_string(),
                        line,
                    },
                );
            }
        }
        collected
    });

    let mut cancelled = false;
    let status = tokio::select! {
        res = child.wait() => res.map_err(|e| format!("Failed waiting for {engine}: {e}"))?,
        _ = &mut cancel_rx => {
            cancelled = true;
            let _ = child.kill().await;
            child.wait().await.map_err(|e| format!("Failed killing {engine}: {e}"))?
        }
    };

    if let Ok(mut guard) = state.cancel_tx.lock() {
        if guard.as_ref().is_some_and(|(id, _)| *id == compile_id) {
            *guard = None;
        }
    }

    let stdout_text = out_task.await.unwrap_or_default();
    let stderr_text = err_task.await.unwrap_or_default();

    let stem = Path::new(&entry_file)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("main");

    let built_pdf = build_abs.join(format!("{stem}.pdf"));

    let pdf_rel_path = if !cancelled && built_pdf.is_file() {
        Some(format!("{build_rel}/{stem}.pdf"))
    } else {
        None
    };

    let built_log = build_abs.join(format!("{stem}.log"));
    let (log_rel_path, log_content) = if built_log.is_file() {
        let content = fs::read_to_string(&built_log).unwrap_or_default();
        (Some(format!("{build_rel}/{stem}.log")), content)
    } else {
        let combined = format!("{stdout_text}{stderr_text}");
        (None, combined)
    };

    let result = CompileResult {
        success: !cancelled && status.success() && pdf_rel_path.is_some(),
        cancelled,
        engine,
        entry_file,
        pdf_rel_path,
        log_rel_path,
        log_content,
        exit_code: status.code(),
        duration_ms: started.elapsed().as_millis() as u64,
    };

    let _ = app.emit("compile:finished", &result);
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tool_specs_contain_expected_tools() {
        let ids: Vec<&str> = TOOL_SPECS.iter().map(|s| s.id).collect();
        assert_eq!(
            ids,
            vec!["pdflatex", "xelatex", "lualatex", "tectonic", "biber", "synctex"]
        );
    }
}
