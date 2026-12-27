//! Local desktop preferences stored as a small, validated JSON document in the
//! Tauri app-data directory. Preferences never contain captured runtime data.

use std::fs;
use std::io::Write;
use std::path::Path;

use serde::{Deserialize, Serialize};
use tauri::Manager;

pub const PREFERENCES_SCHEMA_VERSION: u32 = 4;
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
pub const DEFAULT_PAIRING_TTL_MINUTES: u32 = 480;
pub const MIN_PAIRING_TTL_MINUTES: u32 = 5;
pub const MAX_PAIRING_TTL_MINUTES: u32 = 1440;
pub const DEFAULT_MAX_LOGS_PER_SESSION: usize = 100_000;
pub const DEFAULT_MAX_REQUESTS_PER_SESSION: usize = 50_000;
pub const DEFAULT_RETENTION_DAYS: u32 = 14;
pub const DEFAULT_MAX_SESSIONS: usize = 200;
pub const DEFAULT_MAX_TOTAL_SESSION_MB: u64 = 512;
pub const DEFAULT_MAX_MESSAGE_CHARS: usize = 8192;
pub const DEFAULT_MAX_PAYLOAD_KB: usize = 32;
pub const DEFAULT_MAX_IMPORT_MB: usize = 64;
pub const DEFAULT_SDK_MAX_QUEUE_EVENTS: usize = 20_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum DensityPreference {
    Compact,
    #[default]
    Comfortable,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum FontSizePreference {
    Small,
    #[default]
    Medium,
    Large,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum AccentPreference {
    #[default]
    Teal,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum StartupWorkspacePreference {
    #[default]
    Previous,
    Welcome,
    Demo,
}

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
    pub density: DensityPreference,
    pub font_size: FontSizePreference,
    pub accent: AccentPreference,
    pub sidebar_collapsed: bool,
    pub inspector_position: InspectorPosition,
    pub inspector_width: u32,
    pub inspector_height: u32,
    pub port: u16,
    pub workspace: WorkspacePreference,
    pub preserve_network_requests: bool,
    pub startup_workspace: StartupWorkspacePreference,
    pub auto_start_server: bool,
    pub reopen_previous_session: bool,
    pub remembered_session_id: Option<String>,
    pub pairing_ttl_minutes: u32,
    pub max_logs_per_session: usize,
    pub max_requests_per_session: usize,
    pub retention_days: u32,
    pub auto_cleanup: bool,
    pub max_sessions: usize,
    pub max_total_session_mb: u64,
    pub max_message_chars: usize,
    pub max_payload_kb: usize,
    pub max_import_mb: usize,
    pub sdk_max_queue_events: usize,
    pub allow_network_body_capture: bool,
    pub reveal_sensitive_values: bool,
    pub redaction_fields: Vec<String>,
    pub redaction_headers: Vec<String>,
    pub redaction_query_params: Vec<String>,
    pub excluded_endpoints: Vec<String>,
    pub shortcuts_enabled: bool,
    pub shortcut_palette: String,
    pub shortcut_sidebar: String,
    pub shortcut_search: String,
}

impl Default for AppPreferences {
    fn default() -> Self {
        Self {
            schema_version: PREFERENCES_SCHEMA_VERSION,
            theme: ThemePreference::Dark,
            density: DensityPreference::Comfortable,
            font_size: FontSizePreference::Medium,
            accent: AccentPreference::Teal,
            sidebar_collapsed: false,
            inspector_position: InspectorPosition::Right,
            inspector_width: DEFAULT_INSPECTOR_WIDTH,
            inspector_height: DEFAULT_INSPECTOR_HEIGHT,
            port: DEFAULT_PORT,
            workspace: WorkspacePreference::Welcome,
            preserve_network_requests: true,
            startup_workspace: StartupWorkspacePreference::Previous,
            auto_start_server: true,
            reopen_previous_session: false,
            remembered_session_id: None,
            pairing_ttl_minutes: DEFAULT_PAIRING_TTL_MINUTES,
            max_logs_per_session: DEFAULT_MAX_LOGS_PER_SESSION,
            max_requests_per_session: DEFAULT_MAX_REQUESTS_PER_SESSION,
            retention_days: DEFAULT_RETENTION_DAYS,
            auto_cleanup: true,
            max_sessions: DEFAULT_MAX_SESSIONS,
            max_total_session_mb: DEFAULT_MAX_TOTAL_SESSION_MB,
            max_message_chars: DEFAULT_MAX_MESSAGE_CHARS,
            max_payload_kb: DEFAULT_MAX_PAYLOAD_KB,
            max_import_mb: DEFAULT_MAX_IMPORT_MB,
            sdk_max_queue_events: DEFAULT_SDK_MAX_QUEUE_EVENTS,
            allow_network_body_capture: true,
            reveal_sensitive_values: true,
            redaction_fields: Vec::new(),
            redaction_headers: Vec::new(),
            redaction_query_params: Vec::new(),
            excluded_endpoints: Vec::new(),
            shortcuts_enabled: true,
            shortcut_palette: "k".to_string(),
            shortcut_sidebar: "b".to_string(),
            shortcut_search: "f".to_string(),
        }
    }
}

fn normalize_rule_list(values: Vec<String>, max_chars: usize) -> Vec<String> {
    let mut result: Vec<String> = Vec::new();
    for raw in values {
        let cleaned = raw.trim().to_string();
        if cleaned.is_empty()
            || cleaned.chars().count() > max_chars
            || cleaned.chars().any(|ch| ch.is_control())
        {
            continue;
        }
        if !result.iter().any(|item| item == &cleaned) {
            result.push(cleaned);
        }
        if result.len() >= 32 {
            break;
        }
    }
    result
}

fn normalize_shortcut(value: String, allowed: &[&str], fallback: &str) -> String {
    let lowered = value.trim().to_ascii_lowercase();
    if allowed.iter().any(|item| *item == lowered) {
        lowered
    } else {
        fallback.to_string()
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
        self.pairing_ttl_minutes = self
            .pairing_ttl_minutes
            .clamp(MIN_PAIRING_TTL_MINUTES, MAX_PAIRING_TTL_MINUTES);
        self.max_logs_per_session = self.max_logs_per_session.clamp(100, 1_000_000);
        self.max_requests_per_session = self.max_requests_per_session.clamp(100, 500_000);
        self.retention_days = self.retention_days.clamp(1, 365);
        self.max_sessions = self.max_sessions.clamp(1, 5000);
        self.max_total_session_mb = self.max_total_session_mb.clamp(16, 8192);
        self.max_message_chars = self.max_message_chars.clamp(256, DEFAULT_MAX_MESSAGE_CHARS);
        self.max_payload_kb = self.max_payload_kb.clamp(1, 64);
        self.max_import_mb = self.max_import_mb.clamp(1, 256);
        self.sdk_max_queue_events = self.sdk_max_queue_events.clamp(10, 20_000);
        self.remembered_session_id = self
            .remembered_session_id
            .as_deref()
            .map(str::trim)
            .filter(|value| {
                (1..=64).contains(&value.chars().count())
                    && value
                        .chars()
                        .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '.' | '_' | ':' | '-'))
            })
            .map(str::to_string);
        self.redaction_fields = normalize_rule_list(self.redaction_fields, 64);
        self.redaction_headers = normalize_rule_list(self.redaction_headers, 64);
        self.redaction_query_params = normalize_rule_list(self.redaction_query_params, 64);
        self.excluded_endpoints = normalize_rule_list(self.excluded_endpoints, 256);
        self.shortcut_palette = normalize_shortcut(self.shortcut_palette, &["k", "p"], "k");
        self.shortcut_sidebar = normalize_shortcut(self.shortcut_sidebar, &["b", "s"], "b");
        self.shortcut_search = normalize_shortcut(self.shortcut_search, &["f", "g"], "f");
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

    if parsed.schema_version < 4 && parsed.pairing_ttl_minutes == 30 {
        parsed.pairing_ttl_minutes = DEFAULT_PAIRING_TTL_MINUTES;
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
pub async fn save_preferences(
    app: tauri::AppHandle,
    preferences: AppPreferences,
    manager: tauri::State<'_, std::sync::Arc<crate::server_manager::ServerManager>>,
) -> Result<AppPreferences, String> {
    let normalized = preferences.normalized();
    let path = preferences_path(&app).map_err(|error| error.user_message().to_string())?;
    manager.apply_preferences(&normalized).await?;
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
        assert_eq!(preferences.schema_version, 4);
        assert_eq!(preferences.theme, ThemePreference::Dark);
        assert!(!preferences.sidebar_collapsed);
        assert_eq!(preferences.inspector_position, InspectorPosition::Right);
        assert_eq!(preferences.inspector_width, 380);
        assert_eq!(preferences.inspector_height, 300);
        assert_eq!(preferences.port, 9090);
        assert_eq!(preferences.workspace, WorkspacePreference::Welcome);
        assert!(preferences.preserve_network_requests);
        assert_eq!(preferences.density, DensityPreference::Comfortable);
        assert_eq!(preferences.font_size, FontSizePreference::Medium);
        assert_eq!(preferences.accent, AccentPreference::Teal);
        assert_eq!(
            preferences.startup_workspace,
            StartupWorkspacePreference::Previous
        );
        assert!(preferences.auto_start_server);
        assert_eq!(preferences.pairing_ttl_minutes, 480);
        assert_eq!(preferences.max_logs_per_session, 100_000);
        assert_eq!(preferences.retention_days, 14);
        assert_eq!(preferences.max_payload_kb, 32);
        assert!(preferences.shortcuts_enabled);
        assert_eq!(preferences.shortcut_palette, "k");
        assert!(preferences.reveal_sensitive_values);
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
            theme: ThemePreference::Light,
            density: DensityPreference::Compact,
            font_size: FontSizePreference::Large,
            sidebar_collapsed: true,
            inspector_position: InspectorPosition::Bottom,
            inspector_width: 520,
            inspector_height: 360,
            port: 9123,
            workspace: WorkspacePreference::Demo,
            preserve_network_requests: false,
            pairing_ttl_minutes: 60,
            max_payload_kb: 12,
            allow_network_body_capture: false,
            redaction_fields: vec!["customerEmail".to_string()],
            excluded_endpoints: vec!["/v1/health".to_string()],
            shortcut_palette: "p".to_string(),
            ..AppPreferences::default()
        };

        save_to_path(&path, &preferences).expect("save preferences");
        let loaded = load_from_path(&path).expect("load preferences");
        assert_eq!(loaded, preferences.normalized());
        let raw = fs::read_to_string(&path).expect("read saved file");
        assert!(raw.contains("\"schemaVersion\": 4"));
        assert!(raw.contains("\"workspace\": \"demo\""));
        assert!(raw.contains("\"density\": \"compact\""));
        let _ = fs::remove_dir_all(path.parent().unwrap());
    }

    #[test]
    fn migrates_v1_preferences_with_defaults_for_new_fields() {
        let parsed = parse_preferences(
            r#"{
              "schemaVersion": 1,
              "theme": "light",
              "sidebarCollapsed": true,
              "port": 9150
            }"#,
        )
        .expect("migrate v1 preferences");
        assert_eq!(parsed.schema_version, 4);
        assert_eq!(parsed.theme, ThemePreference::Light);
        assert!(parsed.sidebar_collapsed);
        assert_eq!(parsed.port, 9150);
        assert!(parsed.auto_start_server);
        assert_eq!(parsed.max_sessions, DEFAULT_MAX_SESSIONS);
        assert!(parsed.reveal_sensitive_values);
        assert_eq!(parsed.pairing_ttl_minutes, 480);
    }

    #[test]
    fn migrates_v2_preferences_to_reveal_and_preserves_explicit_false() {
        let defaulted = parse_preferences(r#"{"schemaVersion": 2, "theme": "light"}"#)
            .expect("migrate v2 preferences");
        assert_eq!(defaulted.schema_version, 4);
        assert_eq!(defaulted.theme, ThemePreference::Light);
        assert!(defaulted.reveal_sensitive_values);

        let explicit = parse_preferences(r#"{"schemaVersion": 4, "revealSensitiveValues": false}"#)
            .expect("explicit false");
        assert!(!explicit.reveal_sensitive_values);
    }

    #[test]
    fn normalizes_security_and_capture_settings() {
        let parsed = parse_preferences(
            r#"{
              "schemaVersion": 2,
              "pairingTtlMinutes": 1,
              "maxLogsPerSession": 1,
              "retentionDays": 999,
              "maxTotalSessionMb": 999999,
              "maxMessageChars": 10,
              "maxPayloadKb": 999,
              "sdkMaxQueueEvents": 999999,
              "redactionFields": [" customerEmail ", "customerEmail", "", "bad\nfield"],
              "redactionHeaders": ["Authorization"],
              "excludedEndpoints": ["/v1/health", "/v1/health"],
              "shortcutPalette": "p",
              "shortcutSidebar": "z",
              "rememberedSessionId": "sess_abc-123"
            }"#,
        )
        .expect("normalize");
        assert_eq!(parsed.pairing_ttl_minutes, MIN_PAIRING_TTL_MINUTES);
        assert_eq!(parsed.max_logs_per_session, 100);
        assert_eq!(parsed.retention_days, 365);
        assert_eq!(parsed.max_total_session_mb, 8192);
        assert_eq!(parsed.max_message_chars, 256);
        assert_eq!(parsed.max_payload_kb, 64);
        assert_eq!(parsed.sdk_max_queue_events, 20_000);
        assert_eq!(parsed.redaction_fields, vec!["customerEmail".to_string()]);
        assert_eq!(parsed.shortcut_palette, "p");
        assert_eq!(parsed.shortcut_sidebar, "b");
        assert_eq!(parsed.excluded_endpoints, vec!["/v1/health".to_string()]);
        assert_eq!(
            parsed.remembered_session_id.as_deref(),
            Some("sess_abc-123")
        );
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
    fn migrates_legacy_30_minute_pairing_default_to_8_hours() {
        let migrated = parse_preferences(r#"{"schemaVersion": 3, "pairingTtlMinutes": 30}"#)
            .expect("migrate pairing ttl");
        assert_eq!(migrated.pairing_ttl_minutes, 480);

        let explicit = parse_preferences(r#"{"schemaVersion": 4, "pairingTtlMinutes": 30}"#)
            .expect("keep v4 pairing ttl");
        assert_eq!(explicit.pairing_ttl_minutes, 30);

        let capped = parse_preferences(r#"{"schemaVersion": 4, "pairingTtlMinutes": 99999}"#)
            .expect("cap pairing ttl");
        assert_eq!(capped.pairing_ttl_minutes, MAX_PAIRING_TTL_MINUTES);
    }

    #[test]
    fn rejects_unknown_schema_version() {
        let error = parse_preferences(r#"{"schemaVersion": 5}"#).unwrap_err();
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
