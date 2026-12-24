mod preferences;
mod server_manager;

use std::sync::Arc;

use reactocrown_storage::{Storage, StorageConfig};
use tauri::Manager;

use server_manager::{
    clear_session_logs, disconnect_device, export_session_logs, get_log_detail, get_server_status,
    get_storage_health, list_log_sessions, query_logs, rotate_pairing_token, start_server,
    stop_server, subscribe_live, ServerManager,
};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .setup(|app| {
            let storage_path = app
                .path()
                .app_data_dir()
                .ok()
                .map(|directory| directory.join("reactocrown.sqlite3"));
            let storage = storage_path
                .as_deref()
                .and_then(|path| Storage::open(path, StorageConfig::default()).ok());
            let storage_error = if storage.is_none() {
                Some(
                    "Local log storage could not be opened in the app data directory. Captured logs cannot be saved."
                        .to_string(),
                )
            } else {
                None
            };
            let manager = Arc::new(ServerManager::with_storage(storage, storage_error));
            let startup_port = preferences::load_preferences(app.handle().clone())
                .map(|loaded| loaded.port)
                .unwrap_or(preferences::DEFAULT_PORT);
            let startup_manager = Arc::clone(&manager);
            app.manage(manager);
            tauri::async_runtime::spawn(async move {
                let _ = startup_manager.start(startup_port).await;
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            preferences::load_preferences,
            preferences::save_preferences,
            get_server_status,
            start_server,
            stop_server,
            rotate_pairing_token,
            disconnect_device,
            subscribe_live,
            get_storage_health,
            list_log_sessions,
            query_logs,
            get_log_detail,
            clear_session_logs,
            export_session_logs
        ])
        .build(tauri::generate_context!())
        .expect("error while building ReactoCrown");

    app.run(|app_handle, event| {
        if let tauri::RunEvent::Exit = event {
            if let Some(manager) = app_handle.try_state::<Arc<ServerManager>>() {
                let manager = Arc::clone(manager.inner());
                let _ = tauri::async_runtime::block_on(manager.stop());
            }
        }
    });
}
