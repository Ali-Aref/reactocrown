mod preferences;
mod privacy;
mod server_manager;

use std::sync::Arc;

use reactocrown_storage::{Storage, StorageConfig};
use tauri::Manager;

use server_manager::{
    clear_all_local_data, clear_session_logs, clear_session_network, delete_session,
    disconnect_device, edit_state, execute_command, export_network_request, export_session_archive,
    export_session_logs, export_session_network, export_session_storage, fetch_mutation_detail,
    fetch_query_detail, fetch_storage_value, get_command_registry, get_log_detail,
    get_mutation_detail, get_navigation_integration, get_navigation_state,
    get_network_request_detail, get_query_detail, get_query_integration, get_server_status,
    get_session_overview, get_session_storage_usage, get_state_store_detail, get_storage_health,
    get_storage_key_detail, import_session_archive, list_command_history, list_log_sessions,
    list_mutations, list_navigation_history, list_queries, list_session_library, list_state_stores,
    list_storage_providers, mutate_storage, perform_query_action, query_logs, query_network,
    query_network_rows, query_storage_keys, refresh_storage_keys, rename_device, rename_session,
    request_query_resync, request_state_resync, restore_device_identity, revoke_device_identity,
    rotate_pairing_token, search_session_data, set_network_preservation, start_server, stop_server,
    subscribe_live, ServerManager,
};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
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
            let loaded_preferences = preferences::load_preferences(app.handle().clone())
                .unwrap_or_else(|_| preferences::AppPreferences::default());
            let startup_port = loaded_preferences.port;
            let auto_start_server = loaded_preferences.auto_start_server;
            let startup_manager = Arc::clone(&manager);
            app.manage(manager);
            tauri::async_runtime::spawn(async move {
                let _ = startup_manager
                    .apply_preferences(&loaded_preferences)
                    .await;
                if auto_start_server {
                    let _ = startup_manager.start(startup_port).await;
                }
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
            rename_device,
            revoke_device_identity,
            restore_device_identity,
            clear_all_local_data,
            get_session_overview,
            list_state_stores,
            get_state_store_detail,
            request_state_resync,
            edit_state,
            list_storage_providers,
            query_storage_keys,
            refresh_storage_keys,
            get_storage_key_detail,
            fetch_storage_value,
            mutate_storage,
            export_session_storage,
            get_query_integration,
            list_queries,
            list_mutations,
            get_query_detail,
            get_mutation_detail,
            fetch_query_detail,
            fetch_mutation_detail,
            request_query_resync,
            perform_query_action,
            get_navigation_integration,
            get_navigation_state,
            list_navigation_history,
            get_command_registry,
            list_command_history,
            execute_command,
            subscribe_live,
            get_storage_health,
            list_log_sessions,
            list_session_library,
            rename_session,
            delete_session,
            get_session_storage_usage,
            search_session_data,
            export_session_archive,
            import_session_archive,
            query_logs,
            get_log_detail,
            clear_session_logs,
            export_session_logs,
            query_network,
            query_network_rows,
            get_network_request_detail,
            clear_session_network,
            export_session_network,
            export_network_request,
            set_network_preservation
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
