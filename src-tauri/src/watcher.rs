use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
use std::path::Path;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter};

pub struct WatcherState {
    watcher: Mutex<Option<RecommendedWatcher>>,
}

impl Default for WatcherState {
    fn default() -> Self {
        Self {
            watcher: Mutex::new(None),
        }
    }
}

pub fn watch_workspace(
    app: AppHandle,
    state: &WatcherState,
    root: &Path,
) -> Result<(), String> {
    let mut guard = state
        .watcher
        .lock()
        .map_err(|e| format!("Watcher lock poisoned: {e}"))?;

    // Drop previous watcher before creating a new one
    *guard = None;

    let app_handle = app.clone();
    let last_emit = std::sync::Arc::new(Mutex::new(
        std::time::Instant::now() - std::time::Duration::from_secs(1),
    ));
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<Event>| {
        if let Ok(event) = res {
            let only_ignored = event.paths.iter().all(|p| {
                let s = p.to_string_lossy();
                s.contains("\\.git\\")
                    || s.contains("/.git/")
                    || s.contains("\\.build\\")
                    || s.contains("/.build/")
                    || s.contains("\\.diskleaf\\")
                    || s.contains("/.diskleaf/")
            });
            if !only_ignored {
                if let Ok(mut last) = last_emit.lock() {
                    if last.elapsed() >= std::time::Duration::from_millis(150) {
                        *last = std::time::Instant::now();
                        let _ = app_handle.emit("fs:changed", ());
                    }
                }
            }
        }
    })
    .map_err(|e| format!("Failed to create filesystem watcher: {e}"))?;

    watcher
        .watch(root, RecursiveMode::Recursive)
        .map_err(|e| format!("Failed to watch directory: {e}"))?;

    *guard = Some(watcher);
    Ok(())
}
