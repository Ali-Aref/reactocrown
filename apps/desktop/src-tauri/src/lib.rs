mod preferences;

use preferences::{load_preferences, save_preferences};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![load_preferences, save_preferences])
        .run(tauri::generate_context!())
        .expect("error while running ReactoCrown");
}
