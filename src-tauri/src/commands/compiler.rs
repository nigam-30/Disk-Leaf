use crate::commands::fs_ops::{resolve_safe_path, AuthorizedWorkspaces};
use serde::Serialize;
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command as TokioCommand;
use tokio::sync::oneshot;

use std::sync::atomic::{AtomicU64, Ordering};

static TOOL_PATH_CACHE: OnceLock<Mutex<HashMap<String, PathBuf>>> = OnceLock::new();

fn tool_cache() -> &'static Mutex<HashMap<String, PathBuf>> {
    TOOL_PATH_CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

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

fn app_install_dir() -> Option<PathBuf> {
    std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()))
}

fn dir_is_writable(dir: &Path) -> bool {
    if fs::create_dir_all(dir).is_err() {
        return false;
    }
    let probe = dir.join(".diskleaf-write-probe");
    if fs::write(&probe, b"ok").is_ok() {
        let _ = fs::remove_file(&probe);
        true
    } else {
        false
    }
}

fn cached_bin_dir(app: Option<&AppHandle>) -> Option<PathBuf> {
    app.and_then(|a| a.path().app_local_data_dir().ok())
        .map(|d| d.join("bin"))
}

fn preferred_bin_dir(app: Option<&AppHandle>) -> Option<PathBuf> {
    if let Some(install_dir) = app_install_dir() {
        let local_bin = install_dir.join("bin");
        if dir_is_writable(&local_bin) {
            return Some(local_bin);
        }
    }
    cached_bin_dir(app)
}

fn preferred_tex_dir(app: Option<&AppHandle>) -> Option<PathBuf> {
    if let Some(install_dir) = app_install_dir() {
        let local_tex = install_dir.join("tex");
        if dir_is_writable(&local_tex) {
            return Some(local_tex);
        }
    }
    app.and_then(|a| a.path().app_local_data_dir().ok())
        .map(|d| d.join("tex"))
}

fn clear_tool_cache() {
    if let Ok(mut guard) = tool_cache().lock() {
        guard.clear();
    }
}

pub(crate) fn find_executable(bin: &str, app: Option<&AppHandle>) -> Option<PathBuf> {
    if let Ok(guard) = tool_cache().lock() {
        if let Some(cached) = guard.get(bin) {
            if cached.is_file() {
                return Some(cached.clone());
            }
        }
    }

    let found = find_executable_uncached(bin, app);
    if let Some(ref path) = found {
        if let Ok(mut guard) = tool_cache().lock() {
            guard.insert(bin.to_string(), path.clone());
        }
    }
    found
}

fn find_in_dir(dir: &Path, bin: &str) -> Option<PathBuf> {
    if !dir.is_dir() {
        return None;
    }

    let direct = dir.join(bin);
    if direct.is_file() {
        return Some(direct);
    }

    #[cfg(windows)]
    {
        let extensions: Vec<String> = std::env::var("PATHEXT")
            .unwrap_or_else(|_| ".EXE;.CMD;.BAT;.COM".to_string())
            .split(';')
            .filter(|s| !s.is_empty())
            .map(|s| s.to_lowercase())
            .collect();
        for ext in &extensions {
            let candidate = dir.join(format!("{bin}{ext}"));
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }

    None
}

fn find_executable_uncached(bin: &str, app: Option<&AppHandle>) -> Option<PathBuf> {
    // 1. Prefer binaries bundled inside DiskLeaf's own install directory (<exe_dir>\bin and <exe_dir>\tex)
    if let Some(install_dir) = app_install_dir() {
        if let Some(found) = find_in_dir(&install_dir.join("bin"), bin) {
            return Some(found);
        }
        #[cfg(windows)]
        {
            for sub in ["windows", "win32"] {
                if let Some(found) = find_in_dir(&install_dir.join("tex").join("bin").join(sub), bin)
                {
                    return Some(found);
                }
            }
        }
    }

    // 2. Fallback to app_local_data_dir (used if <exe_dir> was read-only)
    if let Some(bin_dir) = cached_bin_dir(app) {
        if let Some(found) = find_in_dir(&bin_dir, bin) {
            return Some(found);
        }
    }
    if let Some(local_data) = app.and_then(|a| a.path().app_local_data_dir().ok()) {
        #[cfg(windows)]
        for sub in ["windows", "win32"] {
            if let Some(found) = find_in_dir(&local_data.join("tex").join("bin").join(sub), bin) {
                return Some(found);
            }
        }
    }

    // 3. System PATH
    if let Some(path_var) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_var) {
            if let Some(found) = find_in_dir(&dir, bin) {
                return Some(found);
            }
        }
    }

    // 4. Windows standard MiKTeX / TeX Live / TinyTeX fallback locations
    #[cfg(windows)]
    {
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
        if let Some(app_data) = std::env::var_os("APPDATA") {
            fallback_dirs.push(
                PathBuf::from(app_data)
                    .join("TinyTeX")
                    .join("bin")
                    .join("windows"),
            );
        }
        fallback_dirs.push(PathBuf::from(r"C:\Program Files\MiKTeX\miktex\bin\x64"));
        for year in ["2026", "2025", "2024", "2023"] {
            fallback_dirs.push(PathBuf::from(format!(r"C:\texlive\{year}\bin\windows")));
        }
        for dir in fallback_dirs {
            if let Some(found) = find_in_dir(&dir, bin) {
                return Some(found);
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
pub async fn detect_tex_engines(app: AppHandle) -> Vec<EngineInfo> {
    let mut set = tokio::task::JoinSet::new();
    for (idx, spec) in TOOL_SPECS.iter().enumerate() {
        let app_clone = app.clone();
        set.spawn_blocking(move || {
            let found = find_executable(spec.id, Some(&app_clone));
            let info = match found {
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
            };
            (idx, info)
        });
    }

    let mut ordered: Vec<Option<EngineInfo>> = vec![None; TOOL_SPECS.len()];
    while let Some(res) = set.join_next().await {
        if let Ok((idx, info)) = res {
            ordered[idx] = Some(info);
        }
    }
    ordered.into_iter().flatten().collect()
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

    let bin_dir = preferred_bin_dir(Some(&app))
        .ok_or_else(|| "Unable to resolve writable bin directory".to_string())?;
    fs::create_dir_all(&bin_dir)
        .map_err(|e| format!("Failed to create bin directory: {e}"))?;

    #[cfg(target_os = "windows")]
    {
        let url = "https://github.com/tectonic-typesetting/tectonic/releases/download/tectonic%400.15.0/tectonic-0.15.0-x86_64-pc-windows-msvc.zip";
        let zip_path = bin_dir.join("tectonic.zip");
        let dl = TokioCommand::new("curl.exe")
            .args([
                "-fsSL",
                "--proto",
                "=https",
                "--tlsv1.2",
                url,
                "-o",
                &zip_path.to_string_lossy(),
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .await
            .map_err(|e| format!("Failed to run curl.exe: {e}"))?;
        if !dl.status.success() {
            let _ = fs::remove_file(&zip_path);
            let err = String::from_utf8_lossy(&dl.stderr);
            return Err(format!("Failed to download Tectonic: {err}"));
        }

        let extract_res = (|| -> Result<(), String> {
            let file = fs::File::open(&zip_path)
                .map_err(|e| format!("Failed to open downloaded Tectonic archive: {e}"))?;
            let mut archive = zip::ZipArchive::new(file)
                .map_err(|e| format!("Invalid Tectonic ZIP archive: {e}"))?;
            let mut extracted_exe = false;
            for i in 0..archive.len() {
                let mut entry = archive
                    .by_index(i)
                    .map_err(|e| format!("Failed to read Tectonic archive entry: {e}"))?;
                let Some(enclosed) = entry.enclosed_name() else {
                    continue;
                };
                if enclosed.file_name().and_then(|n| n.to_str()) == Some("tectonic.exe")
                    && !entry.is_dir()
                {
                    let out_path = bin_dir.join("tectonic.exe");
                    let mut out = fs::File::create(&out_path)
                        .map_err(|e| format!("Failed to create tectonic.exe: {e}"))?;
                    std::io::copy(&mut entry, &mut out)
                        .map_err(|e| format!("Failed to extract tectonic.exe: {e}"))?;
                    extracted_exe = true;
                    break;
                }
            }
            if !extracted_exe {
                return Err("tectonic.exe not found inside downloaded archive".to_string());
            }
            Ok(())
        })();
        let _ = fs::remove_file(&zip_path);
        extract_res?;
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
            .args([
                "-fsSL",
                "--proto",
                "=https",
                "--tlsv1.2",
                &url,
                "-o",
                &tgz_path.to_string_lossy(),
            ])
            .output()
            .await
            .map_err(|e| format!("Failed to run curl: {e}"))?;
        if !dl.status.success() {
            let _ = fs::remove_file(&tgz_path);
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
                "tectonic",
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

    clear_tool_cache();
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

    // 2. On Windows, ensure self-contained TinyTeX (pdflatex, xelatex, lualatex, tlmgr) is installed inside DiskLeaf's directory.
    #[cfg(target_os = "windows")]
    if find_executable("pdflatex", Some(&app)).is_none() {
        if let Some(tex_dir) = preferred_tex_dir(Some(&app)) {
            let install_dir = tex_dir
                .parent()
                .map(|p| p.to_string_lossy().into_owned())
                .unwrap_or_default();
            if let Some(script) = app_install_dir()
                .map(|d| d.join("scripts").join("install-latex-libs.ps1"))
                .filter(|p| p.is_file())
            {
                let out = TokioCommand::new("powershell.exe")
                    .args([
                        "-NoProfile",
                        "-ExecutionPolicy",
                        "Bypass",
                        "-WindowStyle",
                        "Hidden",
                        "-File",
                        &script.to_string_lossy(),
                        "-InstallDir",
                        &install_dir,
                    ])
                    .creation_flags(CREATE_NO_WINDOW)
                    .output()
                    .await;
                if let Ok(o) = out {
                    if o.status.success() {
                        clear_tool_cache();
                        actions.push(format!("Portable TinyTeX ready in {}", tex_dir.display()));
                    }
                }
            }
        }
    }

    // 3. Sync Overleaf/Prism core packages via tlmgr (bundled TinyTeX or TeX Live) or MiKTeX mpm.
    if let Some(tlmgr) = find_executable("tlmgr", Some(&app)) {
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
                "TeX Live/TinyTeX installed {} Overleaf/Prism core packages",
                OVERLEAF_CORE_PACKAGES.len()
            ));
        } else {
            let err = String::from_utf8_lossy(&out.stderr);
            actions.push(format!("tlmgr finished with warnings: {}", err.trim()));
        }
    } else {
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
        }
    }

    clear_tool_cache();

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
    auth_state: State<'_, AuthorizedWorkspaces>,
) -> Result<CompileResult, String> {
    const MAX_LOG_BYTES: usize = 2 * 1024 * 1024;
    const COMPILE_TIMEOUT: Duration = Duration::from_secs(120);

    let allowed_engines = ["pdflatex", "xelatex", "lualatex", "tectonic"];
    if !allowed_engines.contains(&engine.as_str()) {
        return Err(format!("Unsupported TeX engine: {engine}"));
    }

    let bin_path = match find_executable(&engine, Some(&app)) {
        Some(p) => p,
        None if engine == "tectonic" => {
            let info = install_tectonic(app.clone()).await?;
            info.path
                .map(PathBuf::from)
                .ok_or_else(|| "Tectonic was installed but its path could not be resolved".to_string())?
        }
        None => {
            #[cfg(target_os = "android")]
            return Err(format!(
                "On-device TeX binary '{engine}' is not bundled on Android. Use Offline KaTeX Preview or export .tex/.zip to compile on desktop."
            ));
            #[cfg(not(target_os = "android"))]
            return Err(format!("Engine '{engine}' was not found on PATH"));
        }
    };

    let root_path = auth_state.verify(Path::new(&root))?;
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
    if build_rel.starts_with('-') {
        return Err("Build directory name cannot start with '-'".to_string());
    }
    let build_abs = resolve_safe_path(&root_path, &build_rel)?;
    fs::create_dir_all(&build_abs)
        .map_err(|e| format!("Failed to create build directory {build_rel}: {e}"))?;

    let work_dir = entry_abs.parent().unwrap_or(&root_path);
    let raw_entry_name = entry_abs
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| entry_file.clone());
    if raw_entry_name.starts_with('-') {
        return Err("Entry filename cannot start with '-'".to_string());
    }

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
    let entry_input = format!("./{raw_entry_name}");
    let out_dir_arg = if work_dir == root_path {
        build_rel.clone()
    } else {
        build_abs.to_string_lossy().into_owned()
    };

    let mut cmd = TokioCommand::new(&bin_path);
    cmd.current_dir(work_dir);
    if let Some(bin_parent) = bin_path.parent() {
        let mut paths = vec![bin_parent.to_path_buf()];
        if let Some(existing_path) = std::env::var_os("PATH") {
            paths.extend(std::env::split_paths(&existing_path));
        }
        if let Ok(joined) = std::env::join_paths(paths) {
            cmd.env("PATH", joined);
        }
    }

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
            "-no-shell-escape",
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
        let mut truncated = false;
        let mut last_emit = Instant::now() - Duration::from_millis(50);
        if let Some(out) = stdout {
            let mut reader = BufReader::new(out).lines();
            while let Ok(Some(line)) = reader.next_line().await {
                if collected.len() + line.len() + 1 <= MAX_LOG_BYTES {
                    collected.push_str(&line);
                    collected.push('\n');
                } else if !truncated {
                    truncated = true;
                    collected.push_str("\n[DiskLeaf] Output truncated after 2 MB limit.\n");
                }
                if last_emit.elapsed() >= Duration::from_millis(50) {
                    last_emit = Instant::now();
                    let _ = app_out.emit(
                        "compile:stdout",
                        CompileStdoutEvent {
                            stream: "stdout".to_string(),
                            line,
                        },
                    );
                }
            }
        }
        collected
    });

    let app_err = app.clone();
    let err_task = tokio::spawn(async move {
        let mut collected = String::new();
        let mut truncated = false;
        let mut last_emit = Instant::now() - Duration::from_millis(50);
        if let Some(err) = stderr {
            let mut reader = BufReader::new(err).lines();
            while let Ok(Some(line)) = reader.next_line().await {
                if collected.len() + line.len() + 1 <= MAX_LOG_BYTES {
                    collected.push_str(&line);
                    collected.push('\n');
                } else if !truncated {
                    truncated = true;
                    collected.push_str("\n[DiskLeaf] Stderr truncated after 2 MB limit.\n");
                }
                if last_emit.elapsed() >= Duration::from_millis(50) {
                    last_emit = Instant::now();
                    let _ = app_err.emit(
                        "compile:stdout",
                        CompileStdoutEvent {
                            stream: "stderr".to_string(),
                            line,
                        },
                    );
                }
            }
        }
        collected
    });

    let mut cancelled = false;
    let mut timed_out = false;
    let status = tokio::select! {
        res = child.wait() => res.map_err(|e| format!("Failed waiting for {engine}: {e}"))?,
        _ = &mut cancel_rx => {
            cancelled = true;
            let _ = child.kill().await;
            child.wait().await.map_err(|e| format!("Failed killing {engine}: {e}"))?
        }
        _ = tokio::time::sleep(COMPILE_TIMEOUT) => {
            timed_out = true;
            let _ = child.kill().await;
            child.wait().await.map_err(|e| format!("Timed out killing {engine}: {e}"))?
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

    let pdf_rel_path = if !cancelled && !timed_out && built_pdf.is_file() {
        Some(format!("{build_rel}/{stem}.pdf"))
    } else {
        None
    };

    let built_log = build_abs.join(format!("{stem}.log"));
    let (log_rel_path, mut log_content) = if built_log.is_file() {
        let mut buf = Vec::new();
        let mut truncated_file = false;
        if let Ok(f) = File::open(&built_log) {
            let _ = f.take((MAX_LOG_BYTES + 1) as u64).read_to_end(&mut buf);
            if buf.len() > MAX_LOG_BYTES {
                buf.truncate(MAX_LOG_BYTES);
                truncated_file = true;
            }
        }
        let mut content = String::from_utf8_lossy(&buf).into_owned();
        if truncated_file {
            content.push_str("\n[DiskLeaf] Log file truncated at 2 MB.\n");
        }
        (Some(format!("{build_rel}/{stem}.log")), content)
    } else {
        let combined = format!("{stdout_text}{stderr_text}");
        (None, combined)
    };

    if timed_out {
        log_content.push_str("\n! Compilation timed out after 120 seconds.\n");
    }

    let result = CompileResult {
        success: !cancelled && !timed_out && status.success() && pdf_rel_path.is_some(),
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
