//! Local desktop preferences stored as a small, validated JSON document in the
//! Tauri app-data directory. Preferences never contain captured runtime data.

use std::fs;
use std::io::Write;
use std::path::Path;

use serde::{Deserialize, Serialize};
use tauri::Manager;

pub const PREFERENCES_SCHEMA_VERSION: u32 = 1;
pub const PREFERENCES_FILE_NAME: &str = "preferences.json";
pub const MAX_PREFERENCES_BYTES: u64 = 64 * 1024;
pub const DEFAULT_PORT: u16 = 9090;
pub const MIN_PORT: u16 = 1024;
pub const MIN_INSPECTOR_WIDTH: u32 = 320;
pub const MAX_INSPECTOR_WIDTH: u32 = 760;
pub const DEFAULT_INSPECTOR_WIDTH: u32 = 380;
pub const MIN_INSPECTOR_HEIGHT: u32 = 200;
pub const MAX_INSPECTOR_HEIGHT: u32 = 560;
pub const DEFAULT_INSPECTOR_HEIGHT: u32 = 300;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum ThemePreference {
    #[default]
    Dark,
    Light,
    System,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum InspectorPosition {
    #[default]
    Right,
    Bottom,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum WorkspacePreference {
    #[default]
    Welcome,
    Demo,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AppPreferences {
    pub schema_version: u32,
    pub theme: ThemePreference,
    pub sidebar_collapsed: bool,
    pub inspector_position: InspectorPosition,
    pub inspector_width: u32,
    pub inspector_height: u32,
    pub port: u16,
    pub workspace: WorkspacePreference,
    pub preserve_network_requests: bool,
}

impl Default for AppPreferences {
    fn default() -> Self {
        Self {
            schema_version: PREFERENCES_SCHEMA_VERSION,
            theme: ThemePreference::Dark,
            sidebar_collapsed: false,
            inspector_position: InspectorPosition::Right,
            inspector_width: DEFAULT_INSPECTOR_WIDTH,
            inspector_height: DEFAULT_INSPECTOR_HEIGHT,
            port: DEFAULT_PORT,
            workspace: WorkspacePreference::Welcome,
            preserve_network_requests: true,
        }
    }
}

impl AppPreferences {
    /// Normalizes untrusted or hand-edited values into the supported range.
    pub fn normalized(mut self) -> Self {
        self.schema_version = PREFERENCES_SCHEMA_VERSION;
        self.inspector_width = self
            .inspector_width
            .clamp(MIN_INSPECTOR_WIDTH, MAX_INSPECTOR_WIDTH);
        self.inspector_height = self
            .inspector_height
            .clamp(MIN_INSPECTOR_HEIGHT, MAX_INSPECTOR_HEIGHT);
        if self.port < MIN_PORT {
            self.port = DEFAULT_PORT;
        }
        self
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PreferencesError {
    MissingAppDataDir,
    InvalidFormat,
    TooLarge,
    UnsupportedVersion,
    Io,
}

impl PreferencesError {
    pub fn user_message(&self) -> &'static str {
        match self {
            Self::MissingAppDataDir => "Could not resolve the ReactoCrown data directory.",
            Self::InvalidFormat => {
                "Saved preferences could not be read and were replaced with defaults."
            }
            Self::TooLarge => "Saved preferences exceeded the allowed size.",
            Self::UnsupportedVersion => "Saved preferences use an unsupported version.",
            Self::Io => "Preferences could not be saved to local storage.",
        }
    }
}

impl std::fmt::Display for PreferencesError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        formatter.write_str(self.user_message())
    }
}

impl std::error::Error for PreferencesError {}

fn parse_preferences(raw: &str) -> Result<AppPreferences, PreferencesError> {
    if u64::try_from(raw.len()).unwrap_or(u64::MAX) > MAX_PREFERENCES_BYTES {
        return Err(PreferencesError::TooLarge);
    }

    let mut parsed: AppPreferences =
        serde_json::from_str(raw).map_err(|_| PreferencesError::InvalidFormat)?;

    if parsed.schema_version > PREFERENCES_SCHEMA_VERSION {
        return Err(PreferencesError::UnsupportedVersion);
    }

    parsed.schema_version = PREFERENCES_SCHEMA_VERSION;
    Ok(parsed.normalized())
}

pub fn load_from_path(path: &Path) -> Result<AppPreferences, PreferencesError> {
    let metadata = match fs::metadata(path) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Ok(AppPreferences::default());
        }
        Err(_) => return Err(PreferencesError::Io),
    };

    if !metadata.is_file() || metadata.len() > MAX_PREFERENCES_BYTES {
        return Err(PreferencesError::TooLarge);
    }

    let raw = fs::read_to_string(path).map_err(|_| PreferencesError::Io)?;
    parse_preferences(&raw)
}

fn serialize_preferences(preferences: &AppPreferences) -> Result<Vec<u8>, PreferencesError> {
    let normalized = preferences.clone().normalized();
    let bytes =
        serde_json::to_vec_pretty(&normalized).map_err(|_| PreferencesError::InvalidFormat)?;
    if u64::try_from(bytes.len()).unwrap_or(u64::MAX) > MAX_PREFERENCES_BYTES {
        return Err(PreferencesError::TooLarge);
    }
    Ok(bytes)
}

pub fn save_to_path(path: &Path, preferences: &AppPreferences) -> Result<(), PreferencesError> {
    let bytes = serialize_preferences(preferences)?;
    let parent = path.parent().ok_or(PreferencesError::Io)?;
    fs::create_dir_all(parent).map_err(|_| PreferencesError::Io)?;

    let temporary_path = parent.join(format!("{PREFERENCES_FILE_NAME}.tmp"));
    let write_result = (|| -> std::io::Result<()> {
        let mut file = fs::File::create(&temporary_path)?;
        file.write_all(&bytes)?;
        file.write_all(b"\n")?;
        file.sync_all()?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(&temporary_path, fs::Permissions::from_mode(0o600))?;
        }
        fs::rename(&temporary_path, path)
    })();

    if write_result.is_err() {
        let _ = fs::remove_file(&temporary_path);
        return Err(PreferencesError::Io);
    }

    Ok(())
}

fn preferences_path(app: &tauri::AppHandle) -> Result<std::path::PathBuf, PreferencesError> {
    let directory = app
        .path()
        .app_data_dir()
        .map_err(|_| PreferencesError::MissingAppDataDir)?;
    Ok(directory.join(PREFERENCES_FILE_NAME))
}

#[tauri::command]
pub fn load_preferences(app: tauri::AppHandle) -> Result<AppPreferences, String> {
    let path = preferences_path(&app).map_err(|error| error.user_message().to_string())?;
    load_from_path(&path).map_err(|error| error.user_message().to_string())
}

#[tauri::command]
pub fn save_preferences(
    app: tauri::AppHandle,
    preferences: AppPreferences,
) -> Result<AppPreferences, String> {
    let normalized = preferences.normalized();
    let path = preferences_path(&app).map_err(|error| error.user_message().to_string())?;
    save_to_path(&path, &normalized).map_err(|error| error.user_message().to_string())?;
    Ok(normalized)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU64, Ordering};

    static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

    fn temp_preferences_path(name: &str) -> PathBuf {
        let counter = TEMP_COUNTER.fetch_add(1, Ordering::Relaxed);
        let directory = std::env::temp_dir().join(format!(
            "reactocrown-preferences-test-{}-{}-{}",
            std::process::id(),
            counter,
            name
        ));
        fs::create_dir_all(&directory).expect("create test directory");
        directory.join(PREFERENCES_FILE_NAME)
    }

    #[test]
    fn defaults_are_stable() {
        let preferences = AppPreferences::default();
        assert_eq!(preferences.schema_version, 1);
        assert_eq!(preferences.theme, ThemePreference::Dark);
        assert!(!preferences.sidebar_collapsed);
        assert_eq!(preferences.inspector_position, InspectorPosition::Right);
        assert_eq!(preferences.inspector_width, 380);
        assert_eq!(preferences.inspector_height, 300);
        assert_eq!(preferences.port, 9090);
        assert_eq!(preferences.workspace, WorkspacePreference::Welcome);
        assert!(preferences.preserve_network_requests);
    }

    #[test]
    fn missing_file_returns_defaults() {
        let path = temp_preferences_path("missing");
        let loaded = load_from_path(&path).expect("load defaults");
        assert_eq!(loaded, AppPreferences::default());
        let _ = fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn save_and_load_round_trip() {
        let path = temp_preferences_path("roundtrip");
        let preferences = AppPreferences {
            schema_version: 1,
            theme: ThemePreference::Light,
            sidebar_collapsed: true,
            inspector_position: InspectorPosition::Bottom,
            inspector_width: 520,
            inspector_height: 360,
            port: 9123,
            workspace: WorkspacePreference::Demo,
            preserve_network_requests: false,
        };

        save_to_path(&path, &preferences).expect("save preferences");
        let loaded = load_from_path(&path).expect("load preferences");
        assert_eq!(loaded, preferences);
        let raw = fs::read_to_string(&path).expect("read saved file");
        assert!(raw.contains("\"schemaVersion\": 1"));
        assert!(raw.contains("\"workspace\": \"demo\""));
        let _ = fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn normalizes_out_of_range_values_on_load() {
        let parsed = parse_preferences(
            r#"{
              "schemaVersion": 1,
              "theme": "system",
              "inspectorWidth": 99999,
              "inspectorHeight": 5,
              "port": 80
            }"#,
        )
        .expect("normalize preferences");

        assert_eq!(parsed.theme, ThemePreference::System);
        assert_eq!(parsed.inspector_width, MAX_INSPECTOR_WIDTH);
        assert_eq!(parsed.inspector_height, MIN_INSPECTOR_HEIGHT);
        assert_eq!(parsed.port, DEFAULT_PORT);
        assert!(!parsed.sidebar_collapsed);
        assert!(parsed.preserve_network_requests);
    }

    #[test]
    fn missing_fields_use_defaults() {
        let parsed = parse_preferences(r#"{"theme":"light"}"#).expect("parse partial");
        assert_eq!(parsed.theme, ThemePreference::Light);
        assert_eq!(parsed.port, DEFAULT_PORT);
        assert_eq!(parsed.inspector_position, InspectorPosition::Right);
        assert_eq!(parsed.schema_version, PREFERENCES_SCHEMA_VERSION);
    }

    #[test]
    fn rejects_invalid_json() {
        assert_eq!(
            parse_preferences("{not json").unwrap_err(),
            PreferencesError::InvalidFormat
        );
    }

    #[test]
    fn rejects_unknown_schema_version() {
        let error = parse_preferences(r#"{"schemaVersion": 2}"#).unwrap_err();
        assert_eq!(error, PreferencesError::UnsupportedVersion);
    }

    #[test]
    fn rejects_oversized_document() {
        let oversized = "x".repeat((MAX_PREFERENCES_BYTES as usize) + 1);
        let error = parse_preferences(&oversized).unwrap_err();
        assert_eq!(error, PreferencesError::TooLarge);
    }

    #[test]
    fn load_rejects_corrupt_file() {
        let path = temp_preferences_path("corrupt");
        fs::write(&path, b"not-json").expect("write corrupt preferences");
        assert_eq!(
            load_from_path(&path).unwrap_err(),
            PreferencesError::InvalidFormat
        );
        let _ = fs::remove_dir_all(path.parent().unwrap());
    }

    #[cfg(unix)]
    #[test]
    fn saved_file_is_private_to_the_user() {
        use std::os::unix::fs::PermissionsExt;
        let path = temp_preferences_path("permissions");
        save_to_path(&path, &AppPreferences::default()).expect("save preferences");
        let mode = fs::metadata(&path).expect("metadata").permissions().mode() & 0o777;
        assert_eq!(mode, 0o600);
        let _ = fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn save_clamps_and_returns_clean_file() {
        let path = temp_preferences_path("clamp");
        let preferences = AppPreferences {
            inspector_width: 10,
            inspector_height: 9999,
            ..AppPreferences::default()
        };
        save_to_path(&path, &preferences).expect("save preferences");
        let loaded = load_from_path(&path).expect("load preferences");
        assert_eq!(loaded.inspector_width, MIN_INSPECTOR_WIDTH);
        assert_eq!(loaded.inspector_height, MAX_INSPECTOR_HEIGHT);
        let _ = fs::remove_dir_all(path.parent().unwrap());
    }
}
