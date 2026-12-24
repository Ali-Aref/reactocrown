mod preferences;
mod server_manager;

use std::sync::Arc;

use tauri::Manager;

use server_manager::{
    disconnect_device, get_server_status, rotate_pairing_token, start_server, stop_server,
    subscribe_live, ServerManager,
};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .setup(|app| {
            let manager = Arc::new(ServerManager::new());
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
            subscribe_live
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
