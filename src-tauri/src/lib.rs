mod commands;
mod watcher;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(watcher::WatcherState::default())
        .manage(commands::compiler::CompilerState::default())
        .manage(commands::fs_ops::AuthorizedWorkspaces::default())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_shell::init())
        .invoke_handler(tauri::generate_handler![
            commands::compiler::detect_tex_engines,
            commands::compiler::install_tectonic,
            commands::compiler::install_latex_libraries,
            commands::compiler::compile_project,
            commands::compiler::stop_compile,
            commands::fs_ops::get_platform_info,
            commands::fs_ops::get_mobile_workspaces_root,
            commands::fs_ops::list_mobile_workspaces,
            commands::fs_ops::open_workspace,
            commands::fs_ops::list_workspace_files,
            commands::fs_ops::read_file_text,
            commands::fs_ops::write_file_text,
            commands::fs_ops::create_entry,
            commands::fs_ops::rename_entry,
            commands::fs_ops::delete_entry,
            commands::fs_ops::import_external_file,
            commands::fs_ops::read_pdf_bytes,
            commands::fs_ops::read_file_bytes,
            commands::fs_ops::write_file_bytes,
            commands::fs_ops::export_pdf,
            commands::fs_ops::export_project_zip,
            commands::fs_ops::import_project_zip,
            commands::synctex::synctex_forward,
            commands::synctex::synctex_inverse,
            commands::snapshots::create_snapshot,
            commands::snapshots::list_snapshots,
            commands::snapshots::diff_snapshot,
            commands::snapshots::restore_snapshot,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
