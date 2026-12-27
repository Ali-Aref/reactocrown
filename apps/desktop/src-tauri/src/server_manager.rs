//! Desktop adapter around the independent ReactoCrown core and server.
//!
//! Owns the embedded server lifecycle (start/restart/stop), pairing credential
//! rotation, device disconnect actions and the bounded live-preview channel
//! bridge. All values are exposed through explicit Tauri commands; the webview
//! never receives filesystem, SQL or shell access.

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex as StdMutex};
use std::time::Duration;

use reactocrown_core::{
    now_ms, ConnectingClient, Core, DeviceSnapshot, HandshakeFailure, LogPreview, RedactionPolicy,
};
use reactocrown_protocol::{
    Capability, CapturePolicyPayload, CommandDescriptorPayload, CommandParameterType, QueryAction,
    QueryOperation, QueryRequestPayload, StateEditResultPayload, StorageOperation,
    StorageRequestPayload, MAX_COMMAND_PARAM_VALUE_CHARS, MAX_STATE_EDIT_TEXT_CHARS,
    MAX_STORAGE_KEY_CHARS, MAX_STORAGE_SEARCH_CHARS, MAX_STORAGE_WRITE_STRING_CHARS,
    PROTOCOL_VERSION,
};
use reactocrown_server::{
    start_server as start_loopback_server, ServerActionError, ServerConfig, ServerControl,
    ServerHandle, ServerStartError,
};
use reactocrown_storage::{
    parse_session_archive, ClearAllDataResult, ClearLogsResult, ClearNetworkResult,
    CommandExecutionRecord, CommandRegistryRecord, DeletedSession, ImportSessionResult, LogDetail,
    LogExportDocument, LogPage, LogQuery, LogSessionSummary, MutationDetailRecord, MutationSummary,
    NavigationHistoryEntry, NavigationIntegrationSummary, NavigationStateRecord, NetworkDetail,
    NetworkExportDocument, NetworkPage, NetworkQuery, NetworkRequestExportDocument, NetworkRow,
    QueryDetailRecord, QueryIntegrationSummary, QuerySummary, SessionArchive, SessionLibraryPage,
    SessionLibraryQuery, SessionOverview, SessionSearchResults, SessionStorageUsage,
    StateStoreDetail, StateStoreSummary, Storage, StorageConfig, StorageExportDocument,
    StorageHealth, StorageKeyDetail, StorageKeyPage, StorageKeyQuery, StorageProviderSummary,
};
use serde::Serialize;
use tauri::ipc::Channel;
use tokio::sync::{broadcast, Mutex};

use crate::preferences::AppPreferences;
use crate::privacy::{Presentable, RedactionContext};

const PAIRING_TTL_MS: u64 = 8 * 60 * 60 * 1000;
const DEFAULT_SERVER_PORT: u16 = 9090;
const LIVE_FLUSH_INTERVAL_MS: u64 = 50;
const LIVE_LOG_BATCH_LIMIT: usize = 100;
const LIVE_BUFFER_LIMIT: usize = 400;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ServerState {
    Running,
    Stopped,
    PortInUse,
    Error,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PairingStatus {
    pub token: String,
    pub expires_at_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceView {
    #[serde(flatten)]
    pub device: DeviceSnapshot,
    pub local_alias: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerStatus {
    pub state: ServerState,
    pub port: u16,
    pub address: String,
    pub protocol_version: u32,
    pub server_version: String,
    pub started_at_ms: Option<u64>,
    pub error: Option<String>,
    pub suggested_port: Option<u16>,
    pub pairing: PairingStatus,
    pub devices: Vec<DeviceView>,
    pub connected_devices: usize,
    pub total_events: u64,
    pub total_dropped: u64,
    pub handshake_attempts: u64,
    pub handshake_failures: u64,
    pub last_failure: Option<HandshakeFailure>,
    pub connecting: Option<ConnectingClient>,
    pub last_event_at_ms: Option<u64>,
    pub storage: Option<StorageHealth>,
    pub revoked_identities: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportLogsResult {
    pub session_id: String,
    pub path: String,
    pub log_count: usize,
    pub bytes: usize,
    pub truncated: bool,
    pub exported_at_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportNetworkResult {
    pub session_id: String,
    pub path: String,
    pub request_count: usize,
    pub bytes: usize,
    pub truncated: bool,
    pub exported_at_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportSessionArchiveResult {
    pub session_id: String,
    pub path: String,
    pub bytes: usize,
    pub log_count: usize,
    pub network_count: usize,
    pub truncated: bool,
    pub exported_at_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportStorageResult {
    pub session_id: String,
    pub path: String,
    pub provider_count: usize,
    pub key_count: usize,
    pub bytes: usize,
    pub truncated: bool,
    pub exported_at_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageMutationResult {
    pub provider_id: String,
    pub operation: String,
    pub changed: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QueryActionResult {
    pub query_id: String,
    pub action: String,
    pub changed: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandExecutionResult {
    pub request_id: Option<String>,
    pub command_id: String,
    pub command_name: String,
    pub status: String,
    pub ok: bool,
    pub result: Option<serde_json::Value>,
    pub result_truncated: bool,
    pub error: Option<String>,
    pub duration_ms: Option<u64>,
    pub executed_at_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum LiveUpdate {
    Snapshot {
        status: ServerStatus,
        events: Vec<LogPreview>,
    },
    Status {
        status: ServerStatus,
    },
    Logs {
        events: Vec<LogPreview>,
        dropped: u64,
    },
    Network {
        events: u64,
    },
    State {
        events: u64,
    },
    Storage {
        events: u64,
    },
    Queries {
        events: u64,
    },
    Navigation {
        events: u64,
    },
    Commands {
        events: u64,
    },
}

struct RunningServer {
    handle: ServerHandle,
    control: ServerControl,
}

struct Runtime {
    running: Option<RunningServer>,
    state: ServerState,
    port: u16,
    address: String,
    started_at_ms: Option<u64>,
    error: Option<String>,
    suggested_port: Option<u16>,
}

pub struct ServerManager {
    core: Arc<Core>,
    storage: Option<Storage>,
    storage_error: Option<String>,
    runtime: Mutex<Runtime>,
    status_tx: broadcast::Sender<()>,
    server_version: String,
    aliases: StdMutex<HashMap<String, String>>,
    aliases_loaded: AtomicBool,
}

fn address_for(port: u16) -> String {
    format!("ws://127.0.0.1:{port}")
}

fn validate_port(port: u16) -> Result<(), String> {
    if !(1024..=65535).contains(&port) {
        return Err("Port must be a whole number between 1024 and 65535.".to_string());
    }
    Ok(())
}

async fn find_suggested_port(current: u16) -> Option<u16> {
    let start = current.checked_add(1)?;
    for candidate in start..=start.saturating_add(20) {
        if let Ok(listener) = tokio::net::TcpListener::bind(("127.0.0.1", candidate)).await {
            drop(listener);
            return Some(candidate);
        }
    }
    None
}

fn validate_identifier(value: &str, context: &str) -> Result<(), String> {
    if !(1..=64).contains(&value.chars().count())
        || !value
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '.' | '_' | ':' | '-'))
    {
        return Err(format!("Invalid {context} identifier."));
    }
    Ok(())
}

fn validate_session_id(session_id: &str) -> Result<(), String> {
    validate_identifier(session_id, "session")
}

fn validate_state_store_id(store_id: &str) -> Result<(), String> {
    validate_identifier(store_id, "state store")
}

fn validate_state_path(path: &str) -> Result<(), String> {
    let count = path.chars().count();
    if !(1..=256).contains(&count) || path.chars().any(char::is_control) {
        return Err("State path is invalid.".to_string());
    }
    Ok(())
}

fn validate_state_edit_value(value: &serde_json::Value) -> Result<(), String> {
    let valid = match value {
        serde_json::Value::Null | serde_json::Value::Bool(_) => true,
        serde_json::Value::Number(number) => number.as_f64().is_some_and(f64::is_finite),
        serde_json::Value::String(text) => text.chars().count() <= MAX_STATE_EDIT_TEXT_CHARS,
        _ => false,
    };
    if valid {
        Ok(())
    } else {
        Err("State edit value must be a bounded JSON primitive.".to_string())
    }
}

fn require_state_capability(core: &Core, session_id: &str) -> Result<(), String> {
    if !core.is_session_connected(session_id) {
        return Err("The selected device is not connected.".to_string());
    }
    if !core.session_has_capability(session_id, Capability::State) {
        return Err(
            "The connected application did not report state inspection capability.".to_string(),
        );
    }
    Ok(())
}

fn validate_storage_provider_id(provider_id: &str) -> Result<(), String> {
    validate_identifier(provider_id, "storage provider")
}

fn validate_storage_key(key: &str) -> Result<(), String> {
    let count = key.chars().count();
    if !(1..=MAX_STORAGE_KEY_CHARS).contains(&count) || key.chars().any(char::is_control) {
        return Err("Storage key is invalid.".to_string());
    }
    Ok(())
}

fn validate_storage_search(search: Option<&str>) -> Result<Option<String>, String> {
    let Some(raw) = search.map(str::trim).filter(|value| !value.is_empty()) else {
        return Ok(None);
    };
    if raw.chars().count() > MAX_STORAGE_SEARCH_CHARS || raw.chars().any(char::is_control) {
        return Err("Storage search term is invalid.".to_string());
    }
    Ok(Some(raw.to_string()))
}

fn require_storage_capability(core: &Core, session_id: &str) -> Result<(), String> {
    if !core.is_session_connected(session_id) {
        return Err("The selected device is not connected.".to_string());
    }
    if !core.session_has_capability(session_id, Capability::Storage) {
        return Err(
            "The connected application did not report storage inspection capability.".to_string(),
        );
    }
    Ok(())
}

fn validate_query_id(query_id: &str) -> Result<(), String> {
    validate_identifier(query_id, "query")
}

fn require_commands_capability(core: &Core, session_id: &str) -> Result<(), String> {
    if core.session_has_capability(session_id, Capability::Commands) {
        Ok(())
    } else {
        Err("Command execution requires a connected commands-capable application.".to_string())
    }
}

fn validate_command_params(
    descriptor: &CommandDescriptorPayload,
    params: &serde_json::Value,
) -> Result<serde_json::Value, String> {
    let object = params
        .as_object()
        .ok_or_else(|| "Command parameters must be an object.".to_string())?;
    if object.len() > descriptor.parameters.len() {
        return Err("Unknown command parameter.".to_string());
    }
    for key in object.keys() {
        if !descriptor.parameters.iter().any(|item| &item.name == key) {
            return Err(format!("Unknown command parameter \"{key}\"."));
        }
    }
    let mut accepted = serde_json::Map::new();
    for parameter in &descriptor.parameters {
        let Some(value) = object.get(&parameter.name) else {
            if parameter.required {
                return Err(format!("Parameter \"{}\" is required.", parameter.label));
            }
            continue;
        };
        match parameter.parameter_type {
            CommandParameterType::String => {
                let text = value
                    .as_str()
                    .ok_or_else(|| format!("Parameter \"{}\" must be text.", parameter.label))?;
                if text.chars().count() > MAX_COMMAND_PARAM_VALUE_CHARS {
                    return Err(format!("Parameter \"{}\" is too long.", parameter.label));
                }
                if parameter.required && text.trim().is_empty() {
                    return Err(format!("Parameter \"{}\" is required.", parameter.label));
                }
            }
            CommandParameterType::Number => {
                if !value.as_f64().is_some_and(|number| number.is_finite()) {
                    return Err(format!(
                        "Parameter \"{}\" must be a finite number.",
                        parameter.label
                    ));
                }
            }
            CommandParameterType::Boolean => {
                if !value.is_boolean() {
                    return Err(format!(
                        "Parameter \"{}\" must be true or false.",
                        parameter.label
                    ));
                }
            }
            CommandParameterType::Select => {
                let text = value.as_str().ok_or_else(|| {
                    format!("Parameter \"{}\" must be an option.", parameter.label)
                })?;
                let allowed = parameter.options.as_deref().unwrap_or(&[]);
                if !allowed.iter().any(|option| option == text) {
                    return Err(format!(
                        "Parameter \"{}\" is not an available option.",
                        parameter.label
                    ));
                }
            }
        }
        accepted.insert(parameter.name.clone(), value.clone());
    }
    Ok(serde_json::Value::Object(accepted))
}

fn require_queries_capability(core: &Core, session_id: &str) -> Result<(), String> {
    if !core.is_session_connected(session_id) {
        return Err("The selected device is not connected.".to_string());
    }
    if !core.session_has_capability(session_id, Capability::Queries) {
        return Err(
            "The connected application did not report TanStack Query inspection capability."
                .to_string(),
        );
    }
    Ok(())
}

fn validate_storage_write(
    value_type: Option<&String>,
    value: Option<&serde_json::Value>,
) -> Result<(reactocrown_protocol::StorageWritableType, serde_json::Value), String> {
    let raw_type = value_type.ok_or_else(|| "Storage value type is required.".to_string())?;
    let parsed = match raw_type.as_str() {
        "string" => reactocrown_protocol::StorageWritableType::String,
        "number" => reactocrown_protocol::StorageWritableType::Number,
        "boolean" => reactocrown_protocol::StorageWritableType::Boolean,
        _ => return Err("Storage value type is invalid.".to_string()),
    };
    let raw_value = value
        .cloned()
        .ok_or_else(|| "Storage value is required.".to_string())?;
    let valid = match parsed {
        reactocrown_protocol::StorageWritableType::String => match &raw_value {
            serde_json::Value::String(text) => {
                text.chars().count() <= MAX_STORAGE_WRITE_STRING_CHARS
                    && serde_json::to_vec(text)
                        .map(|bytes| bytes.len())
                        .unwrap_or(usize::MAX)
                        <= 16 * 1024
            }
            _ => false,
        },
        reactocrown_protocol::StorageWritableType::Number => match &raw_value {
            serde_json::Value::Number(number) => number.as_f64().is_some_and(f64::is_finite),
            _ => false,
        },
        reactocrown_protocol::StorageWritableType::Boolean => raw_value.is_boolean(),
    };
    if !valid {
        return Err("Storage value does not match the declared value type.".to_string());
    }
    Ok((parsed, raw_value))
}

fn sanitize_device_alias(alias: Option<String>) -> Option<String> {
    let trimmed = alias?.trim().to_string();
    let cleaned: String = trimmed
        .chars()
        .map(|ch| if ch.is_control() { ' ' } else { ch })
        .collect();
    let bounded: String = cleaned.trim().chars().take(64).collect();
    let bounded = bounded.trim().to_string();
    if bounded.is_empty() {
        None
    } else {
        Some(bounded)
    }
}

impl ServerManager {
    pub fn new() -> Self {
        Self::with_storage(None, None)
    }

    pub fn with_storage(storage: Option<Storage>, storage_error: Option<String>) -> Self {
        let core = Arc::new(match storage.clone() {
            Some(storage) => {
                Core::with_storage_and_ttl(Some(storage), Duration::from_millis(PAIRING_TTL_MS))
            }
            None => Core::with_pairing_ttl(Duration::from_millis(PAIRING_TTL_MS)),
        });
        let (status_tx, _) = broadcast::channel(16);
        Self {
            core,
            storage,
            storage_error,
            runtime: Mutex::new(Runtime {
                running: None,
                state: ServerState::Stopped,
                port: DEFAULT_SERVER_PORT,
                address: address_for(DEFAULT_SERVER_PORT),
                started_at_ms: None,
                error: None,
                suggested_port: None,
            }),
            status_tx,
            server_version: env!("CARGO_PKG_VERSION").to_string(),
            aliases: StdMutex::new(HashMap::new()),
            aliases_loaded: AtomicBool::new(false),
        }
    }

    async fn ensure_aliases_loaded(&self) {
        if self.aliases_loaded.load(Ordering::SeqCst) {
            return;
        }
        if let Some(storage) = &self.storage {
            if let Ok(aliases) = storage.list_device_aliases().await {
                if let Ok(mut map) = self.aliases.lock() {
                    for entry in aliases {
                        map.insert(entry.identity_key, entry.alias);
                    }
                }
                self.aliases_loaded.store(true, Ordering::SeqCst);
            }
        } else {
            self.aliases_loaded.store(true, Ordering::SeqCst);
        }
    }

    fn notify_status(&self) {
        let _ = self.status_tx.send(());
    }

    fn build_status(&self, runtime: &Runtime) -> ServerStatus {
        let snapshot = self.core.snapshot();
        let pairing = self.core.pairing_info();
        let aliases = self
            .aliases
            .lock()
            .map(|map| map.clone())
            .unwrap_or_default();
        let devices = snapshot
            .devices
            .into_iter()
            .map(|device| DeviceView {
                local_alias: aliases.get(&device.identity_key).cloned(),
                device,
            })
            .collect();
        ServerStatus {
            state: runtime.state,
            port: runtime.port,
            address: runtime.address.clone(),
            protocol_version: PROTOCOL_VERSION,
            server_version: self.server_version.clone(),
            started_at_ms: runtime.started_at_ms,
            error: runtime.error.clone(),
            suggested_port: runtime.suggested_port,
            pairing: PairingStatus {
                token: pairing.token,
                expires_at_ms: pairing.expires_at_ms,
            },
            devices,
            connected_devices: snapshot.connected_devices,
            total_events: snapshot.total_events,
            total_dropped: snapshot.total_dropped,
            handshake_attempts: snapshot.handshake_attempts,
            handshake_failures: snapshot.handshake_failures,
            last_failure: snapshot.last_failure,
            connecting: snapshot.connecting,
            last_event_at_ms: snapshot.last_event_at_ms,
            storage: self.storage_status(),
            revoked_identities: self.core.revoked_identities(),
        }
    }

    fn storage_status(&self) -> Option<StorageHealth> {
        if let Some(storage) = &self.storage {
            Some(storage.health())
        } else {
            self.storage_error.as_ref().map(|error| StorageHealth {
                ok: false,
                error: Some(error.clone()),
                dropped_writes: 0,
                write_batches: 0,
                log_events_written: 0,
                network_requests_written: 0,
            })
        }
    }

    fn require_storage(&self) -> Result<Storage, String> {
        if let Some(storage) = &self.storage {
            Ok(storage.clone())
        } else if let Some(error) = &self.storage_error {
            Err(error.clone())
        } else {
            Err("Local log storage is unavailable.".to_string())
        }
    }

    fn present<T: Presentable>(&self, mut value: T) -> T {
        if !self.core.capture_policy().reveal_sensitive_values {
            let policy = self.core.redaction_policy();
            let token = self.core.pairing_info().token;
            let context = RedactionContext::new(&policy, &token);
            value.redact(&context);
        }
        value
    }

    pub fn storage_health_snapshot(&self) -> Option<StorageHealth> {
        self.storage_status()
    }

    pub async fn list_log_sessions(&self, limit: u32) -> Result<Vec<LogSessionSummary>, String> {
        let storage = self.require_storage()?;
        let sessions = storage
            .list_sessions(limit)
            .await
            .map_err(|error| error.to_string())?;
        Ok(self.present(sessions))
    }

    pub async fn query_logs(&self, query: LogQuery) -> Result<LogPage, String> {
        let storage = self.require_storage()?;
        let page = storage
            .query_logs(query)
            .await
            .map_err(|error| error.to_string())?;
        Ok(self.present(page))
    }

    pub async fn get_log_detail(
        &self,
        session_id: &str,
        event_id: &str,
    ) -> Result<Option<LogDetail>, String> {
        let storage = self.require_storage()?;
        let detail = storage
            .get_log_detail(session_id, event_id)
            .await
            .map_err(|error| error.to_string())?;
        Ok(self.present(detail))
    }

    pub async fn clear_session_logs(&self, session_id: &str) -> Result<ClearLogsResult, String> {
        let storage = self.require_storage()?;
        storage
            .clear_session_logs(session_id)
            .await
            .map_err(|error| error.to_string())
    }

    pub async fn export_session_logs(&self, session_id: &str) -> Result<LogExportDocument, String> {
        let storage = self.require_storage()?;
        storage
            .export_session(session_id)
            .await
            .map_err(|error| error.to_string())
    }

    pub async fn query_network(&self, query: NetworkQuery) -> Result<NetworkPage, String> {
        let storage = self.require_storage()?;
        let page = storage
            .query_network(query)
            .await
            .map_err(|error| error.to_string())?;
        Ok(self.present(page))
    }

    pub async fn query_network_rows(
        &self,
        session_id: &str,
        request_ids: Vec<String>,
    ) -> Result<Vec<NetworkRow>, String> {
        let storage = self.require_storage()?;
        let rows = storage
            .query_network_rows(session_id, request_ids)
            .await
            .map_err(|error| error.to_string())?;
        Ok(self.present(rows))
    }

    pub async fn get_network_detail(
        &self,
        session_id: &str,
        request_id: &str,
    ) -> Result<Option<NetworkDetail>, String> {
        let storage = self.require_storage()?;
        let detail = storage
            .get_network_detail(session_id, request_id)
            .await
            .map_err(|error| error.to_string())?;
        Ok(self.present(detail))
    }

    pub async fn clear_session_network(
        &self,
        session_id: &str,
    ) -> Result<ClearNetworkResult, String> {
        let storage = self.require_storage()?;
        storage
            .clear_session_network(session_id)
            .await
            .map_err(|error| error.to_string())
    }

    pub async fn export_session_network(
        &self,
        session_id: &str,
    ) -> Result<NetworkExportDocument, String> {
        let storage = self.require_storage()?;
        storage
            .export_session_network(session_id)
            .await
            .map_err(|error| error.to_string())
    }

    pub async fn list_session_library(
        &self,
        query: SessionLibraryQuery,
    ) -> Result<SessionLibraryPage, String> {
        let storage = self.require_storage()?;
        let page = storage
            .list_session_library(query)
            .await
            .map_err(|error| error.to_string())?;
        Ok(self.present(page))
    }

    pub async fn rename_session(
        &self,
        session_id: &str,
        name: Option<String>,
    ) -> Result<(), String> {
        validate_session_id(session_id)?;
        if let Some(raw) = &name {
            if raw.chars().count() > 256 {
                return Err("Session name is too long.".to_string());
            }
        }
        let storage = self.require_storage()?;
        storage
            .rename_session(session_id, name)
            .await
            .map_err(|error| error.to_string())?;
        self.notify_status();
        Ok(())
    }

    pub async fn delete_session(&self, session_id: &str) -> Result<DeletedSession, String> {
        validate_session_id(session_id)?;
        if self.core.is_session_connected(session_id) {
            return Err(
                "Disconnect the live device before deleting its active session.".to_string(),
            );
        }
        let storage = self.require_storage()?;
        let deleted = storage
            .delete_session(session_id)
            .await
            .map_err(|error| error.to_string())?;
        self.notify_status();
        Ok(deleted)
    }

    pub async fn session_storage_usage(&self) -> Result<SessionStorageUsage, String> {
        let storage = self.require_storage()?;
        storage
            .session_storage_usage()
            .await
            .map_err(|error| error.to_string())
    }

    pub async fn search_session_data(
        &self,
        session_id: &str,
        query: &str,
        limit: Option<u32>,
    ) -> Result<SessionSearchResults, String> {
        validate_session_id(session_id)?;
        if query.chars().count() > 128 || query.chars().any(char::is_control) {
            return Err("Session search query is invalid.".to_string());
        }
        let storage = self.require_storage()?;
        let results = storage
            .search_session_data(session_id, query, limit)
            .await
            .map_err(|error| error.to_string())?;
        Ok(self.present(results))
    }

    pub async fn export_session_archive(&self, session_id: &str) -> Result<SessionArchive, String> {
        validate_session_id(session_id)?;
        let storage = self.require_storage()?;
        let token = self.core.pairing_info().token;
        storage
            .export_session_archive(session_id, &[token.as_str()])
            .await
            .map_err(|error| error.to_string())
    }

    pub async fn import_session_archive_bytes(
        &self,
        bytes: &[u8],
    ) -> Result<ImportSessionResult, String> {
        let storage = self.require_storage()?;
        let config = storage.config();
        if bytes.len() > config.max_import_bytes {
            return Err("Import file exceeds the local import size limit.".to_string());
        }
        let archive = parse_session_archive(bytes, &config).map_err(|error| error.to_string())?;
        let token = self.core.pairing_info().token;
        let result = storage
            .import_session_archive(archive, &[token.as_str()])
            .await
            .map_err(|error| error.to_string())?;
        self.notify_status();
        Ok(result)
    }

    pub async fn export_network_request(
        &self,
        session_id: &str,
        request_id: &str,
    ) -> Result<Option<NetworkRequestExportDocument>, String> {
        let storage = self.require_storage()?;
        storage
            .export_network_request(session_id, request_id)
            .await
            .map_err(|error| error.to_string())
    }

    pub fn set_network_preservation(&self, enabled: bool) {
        self.core.set_network_preservation(enabled);
        self.notify_status();
    }

    /// Applies persisted settings to the live engine: storage capture/retention
    /// bounds, engine redaction/exclusion policy, SDK capture policy, pairing
    /// lifetime and network preservation. Client-side limits always win over
    /// remote policy (the policy message only narrows or adds redaction).
    pub async fn apply_preferences(&self, preferences: &AppPreferences) -> Result<(), String> {
        let normalized = preferences.clone().normalized();
        let config = StorageConfig {
            max_logs_per_session: normalized.max_logs_per_session,
            max_total_logs: normalized
                .max_logs_per_session
                .saturating_mul(2)
                .max(normalized.max_logs_per_session),
            max_requests_per_session: normalized.max_requests_per_session,
            max_total_requests: normalized
                .max_requests_per_session
                .saturating_mul(2)
                .max(normalized.max_requests_per_session),
            retention_days: if normalized.auto_cleanup {
                normalized.retention_days
            } else {
                0
            },
            max_sessions: normalized.max_sessions,
            max_total_session_bytes: normalized.max_total_session_mb.saturating_mul(1024 * 1024),
            max_message_chars: normalized.max_message_chars,
            max_args_bytes: normalized.max_payload_kb.saturating_mul(1024),
            max_import_bytes: normalized.max_import_mb.saturating_mul(1024 * 1024),
            reveal_sensitive_values: normalized.reveal_sensitive_values,
            ..StorageConfig::default()
        };
        // Apply the fallible storage update first so a failure leaves the rest
        // of the runtime policy untouched instead of partially applying rules.
        let updated = if let Some(storage) = &self.storage {
            storage
                .update_config(config)
                .await
                .map_err(|error| error.to_string())?
        } else {
            config
        };
        let capture_policy = CapturePolicyPayload {
            max_message_chars: normalized.max_message_chars as u64,
            max_queue_events: normalized.sdk_max_queue_events as u64,
            max_payload_bytes: (normalized.max_payload_kb as u64) * 1024,
            redaction_fields: normalized.redaction_fields.clone(),
            redaction_headers: normalized.redaction_headers.clone(),
            redaction_query_params: normalized.redaction_query_params.clone(),
            excluded_endpoints: normalized.excluded_endpoints.clone(),
            allow_network_bodies: normalized.allow_network_body_capture,
            reveal_sensitive_values: normalized.reveal_sensitive_values,
        };
        self.core.set_storage_config(updated);
        self.core.set_pairing_ttl(Duration::from_secs(
            u64::from(normalized.pairing_ttl_minutes) * 60,
        ));
        self.core.set_redaction_policy(RedactionPolicy {
            fields: normalized.redaction_fields.clone(),
            headers: normalized.redaction_headers.clone(),
            query_params: normalized.redaction_query_params.clone(),
            excluded_endpoints: normalized.excluded_endpoints.clone(),
            reveal_sensitive_values: normalized.reveal_sensitive_values,
        });
        self.core.set_capture_policy(capture_policy.clone());
        let runtime = self.runtime.lock().await;
        if let Some(running) = &runtime.running {
            running.control.broadcast_capture_policy(capture_policy);
        }
        drop(runtime);
        self.core
            .set_network_preservation(normalized.preserve_network_requests);
        self.notify_status();
        Ok(())
    }

    pub async fn revoke_device_identity(&self, identity_key: &str) -> Result<ServerStatus, String> {
        let key = identity_key.trim();
        if key.is_empty() || key.chars().count() > 256 || key.chars().any(char::is_control) {
            return Err("Invalid device identity.".to_string());
        }
        let sessions = self
            .core
            .revoke_identity(key)
            .map_err(|error| error.to_string())?;
        let runtime = self.runtime.lock().await;
        if let Some(running) = &runtime.running {
            for session_id in &sessions {
                running.control.disconnect_device(session_id);
            }
        }
        drop(runtime);
        for session_id in sessions {
            self.core.disconnect_session(&session_id);
        }
        self.notify_status();
        Ok(self.status().await)
    }

    pub async fn restore_device_identity(
        &self,
        identity_key: &str,
    ) -> Result<ServerStatus, String> {
        let key = identity_key.trim();
        if key.is_empty() || key.chars().count() > 256 || key.chars().any(char::is_control) {
            return Err("Invalid device identity.".to_string());
        }
        self.core.restore_identity(key);
        self.notify_status();
        Ok(self.status().await)
    }

    pub async fn clear_all_local_data(&self) -> Result<ClearAllDataResult, String> {
        if self.core.snapshot().connected_devices > 0 {
            return Err(
                "Disconnect live devices before deleting all local captured data.".to_string(),
            );
        }
        let storage = self.require_storage()?;
        let result = storage
            .clear_all_data()
            .await
            .map_err(|error| error.to_string())?;
        self.aliases_loaded.store(false, Ordering::SeqCst);
        if let Ok(mut aliases) = self.aliases.lock() {
            aliases.clear();
        }
        self.core.clear_disconnected_devices();
        self.notify_status();
        Ok(result)
    }

    pub async fn list_state_stores(
        &self,
        session_id: &str,
    ) -> Result<Vec<StateStoreSummary>, String> {
        let storage = self.require_storage()?;
        let stores = storage
            .list_state_stores(session_id)
            .await
            .map_err(|error| error.to_string())?;
        Ok(self.present(stores))
    }

    pub async fn get_state_store_detail(
        &self,
        session_id: &str,
        store_id: &str,
    ) -> Result<Option<StateStoreDetail>, String> {
        validate_state_store_id(store_id)?;
        let storage = self.require_storage()?;
        let detail = storage
            .get_state_store_detail(session_id, store_id)
            .await
            .map_err(|error| error.to_string())?;
        Ok(self.present(detail))
    }

    pub async fn request_state_resync(
        &self,
        session_id: &str,
        store_id: Option<String>,
    ) -> Result<(), String> {
        validate_session_id(session_id)?;
        if let Some(store_id) = &store_id {
            validate_state_store_id(store_id)?;
        }
        require_state_capability(&self.core, session_id)?;
        let runtime = self.runtime.lock().await;
        let control = runtime
            .running
            .as_ref()
            .map(|running| running.control.clone())
            .ok_or_else(|| "The local server is not running.".to_string())?;
        drop(runtime);
        control
            .request_state_resync(session_id, store_id)
            .map_err(|error| error.to_string())
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn edit_state(
        &self,
        session_id: &str,
        store_id: &str,
        path: &str,
        value: serde_json::Value,
        expected_revision: Option<u64>,
    ) -> Result<StateEditResultPayload, String> {
        validate_session_id(session_id)?;
        validate_state_store_id(store_id)?;
        validate_state_path(path)?;
        validate_state_edit_value(&value)?;
        if let Some(revision) = expected_revision {
            if !(1..=reactocrown_protocol::MAX_SAFE_INTEGER).contains(&revision) {
                return Err("State revision is invalid.".to_string());
            }
        }
        require_state_capability(&self.core, session_id)?;
        let runtime = self.runtime.lock().await;
        let control = runtime
            .running
            .as_ref()
            .map(|running| running.control.clone())
            .ok_or_else(|| "The local server is not running.".to_string())?;
        drop(runtime);
        let result = control
            .request_state_edit(
                session_id,
                store_id.to_string(),
                path.to_string(),
                value,
                expected_revision,
                Duration::from_secs(5),
            )
            .await
            .map_err(|error| error.to_string())?;
        if result.ok {
            if let Some(storage) = &self.storage {
                let _ = storage.flush().await;
            }
        }
        Ok(result)
    }

    pub async fn list_storage_providers(
        &self,
        session_id: &str,
    ) -> Result<Vec<StorageProviderSummary>, String> {
        validate_session_id(session_id)?;
        let storage = self.require_storage()?;
        let providers = storage
            .list_storage_providers(session_id)
            .await
            .map_err(|error| error.to_string())?;
        Ok(self.present(providers))
    }

    pub async fn query_storage_keys(
        &self,
        query: StorageKeyQuery,
    ) -> Result<Option<StorageKeyPage>, String> {
        validate_session_id(&query.session_id)?;
        validate_storage_provider_id(&query.provider_id)?;
        if let Some(search) = &query.search {
            if search.chars().count() > MAX_STORAGE_SEARCH_CHARS
                || search.chars().any(char::is_control)
            {
                return Err("Storage search term is invalid.".to_string());
            }
        }
        let storage = self.require_storage()?;
        let page = storage
            .query_storage_keys(query)
            .await
            .map_err(|error| error.to_string())?;
        Ok(self.present(page))
    }

    async fn active_storage_control(&self) -> Result<ServerControl, String> {
        let runtime = self.runtime.lock().await;
        runtime
            .running
            .as_ref()
            .map(|running| running.control.clone())
            .ok_or_else(|| "The local server is not running.".to_string())
    }

    pub async fn refresh_storage_keys(
        &self,
        session_id: &str,
        provider_id: &str,
        search: Option<String>,
        offset: Option<u32>,
        limit: Option<u32>,
    ) -> Result<StorageKeyPage, String> {
        validate_session_id(session_id)?;
        validate_storage_provider_id(provider_id)?;
        let cleaned_search = validate_storage_search(search.as_deref())?;
        if offset.is_some_and(|value| value > 1_000_000) {
            return Err("Storage page offset is invalid.".to_string());
        }
        if limit.is_some_and(|value| !(1..=50).contains(&value)) {
            return Err("Storage page limit is invalid.".to_string());
        }
        require_storage_capability(&self.core, session_id)?;
        let control = self.active_storage_control().await?;
        let response = control
            .request_storage(
                session_id,
                StorageRequestPayload {
                    request_id: String::new(),
                    provider_id: provider_id.to_string(),
                    operation: StorageOperation::List,
                    search: cleaned_search.clone(),
                    offset: offset.map(u64::from),
                    limit,
                    key: None,
                    value_type: None,
                    value: None,
                },
                Duration::from_secs(5),
            )
            .await
            .map_err(|error| error.to_string())?;
        if !response.ok {
            return Err(response
                .error
                .unwrap_or_else(|| "Storage keys could not be listed.".to_string()));
        }
        let page = response
            .list
            .ok_or_else(|| "The storage listing response was invalid.".to_string())?;
        if page.provider_id != provider_id {
            return Err("The storage listing response did not match the provider.".to_string());
        }
        let token = self.core.pairing_info().token;
        let storage = self.require_storage()?;
        storage
            .apply_storage_list_page(session_id, &page, now_ms(), &[token.as_str()])
            .await
            .map_err(|error| error.to_string())?;
        storage.flush().await.map_err(|error| error.to_string())?;
        let page = storage
            .query_storage_keys(StorageKeyQuery {
                session_id: session_id.to_string(),
                provider_id: provider_id.to_string(),
                search: cleaned_search,
                offset,
                limit,
            })
            .await
            .map_err(|error| error.to_string())?
            .ok_or_else(|| "Storage provider was not found for this session.".to_string())?;
        Ok(self.present(page))
    }

    pub async fn get_storage_key_detail(
        &self,
        session_id: &str,
        provider_id: &str,
        key: &str,
    ) -> Result<Option<StorageKeyDetail>, String> {
        validate_session_id(session_id)?;
        validate_storage_provider_id(provider_id)?;
        validate_storage_key(key)?;
        let storage = self.require_storage()?;
        let detail = storage
            .get_storage_key_detail(session_id, provider_id, key)
            .await
            .map_err(|error| error.to_string())?;
        Ok(self.present(detail))
    }

    pub async fn fetch_storage_value(
        &self,
        session_id: &str,
        provider_id: &str,
        key: &str,
    ) -> Result<StorageKeyDetail, String> {
        validate_session_id(session_id)?;
        validate_storage_provider_id(provider_id)?;
        validate_storage_key(key)?;
        require_storage_capability(&self.core, session_id)?;
        let control = self.active_storage_control().await?;
        let response = control
            .request_storage(
                session_id,
                StorageRequestPayload {
                    request_id: String::new(),
                    provider_id: provider_id.to_string(),
                    operation: StorageOperation::Get,
                    search: None,
                    offset: None,
                    limit: None,
                    key: Some(key.to_string()),
                    value_type: None,
                    value: None,
                },
                Duration::from_secs(5),
            )
            .await
            .map_err(|error| error.to_string())?;
        if !response.ok {
            return Err(response
                .error
                .unwrap_or_else(|| "Storage value could not be read.".to_string()));
        }
        let item = response
            .item
            .ok_or_else(|| "The storage value response was invalid.".to_string())?;
        let token = self.core.pairing_info().token;
        let storage = self.require_storage()?;
        storage
            .apply_storage_value_detail(session_id, provider_id, &item, now_ms(), &[token.as_str()])
            .await
            .map_err(|error| error.to_string())?;
        storage.flush().await.map_err(|error| error.to_string())?;
        let detail = storage
            .get_storage_key_detail(session_id, provider_id, key)
            .await
            .map_err(|error| error.to_string())?
            .ok_or_else(|| "Storage key was not found for this session.".to_string())?;
        Ok(self.present(detail))
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn mutate_storage(
        &self,
        session_id: &str,
        provider_id: &str,
        operation: &str,
        key: Option<&str>,
        value_type: Option<&String>,
        value: Option<&serde_json::Value>,
    ) -> Result<StorageMutationResult, String> {
        validate_session_id(session_id)?;
        validate_storage_provider_id(provider_id)?;
        let parsed_operation = StorageOperation::parse(operation)
            .filter(|operation| {
                matches!(
                    operation,
                    StorageOperation::Add
                        | StorageOperation::Edit
                        | StorageOperation::Delete
                        | StorageOperation::Clear
                )
            })
            .ok_or_else(|| "Unsupported storage mutation operation.".to_string())?;
        let key = match parsed_operation {
            StorageOperation::Clear => None,
            _ => {
                let key = key.ok_or_else(|| "Storage key is required.".to_string())?;
                validate_storage_key(key)?;
                Some(key.to_string())
            }
        };
        let write = match parsed_operation {
            StorageOperation::Add | StorageOperation::Edit => {
                let (parsed_type, parsed_value) = validate_storage_write(value_type, value)?;
                Some((parsed_type, parsed_value))
            }
            _ => None,
        };
        require_storage_capability(&self.core, session_id)?;
        let control = self.active_storage_control().await?;
        let response = control
            .request_storage(
                session_id,
                StorageRequestPayload {
                    request_id: String::new(),
                    provider_id: provider_id.to_string(),
                    operation: parsed_operation,
                    search: None,
                    offset: None,
                    limit: None,
                    key: key.clone(),
                    value_type: write.as_ref().map(|(value_type, _)| *value_type),
                    value: write.as_ref().map(|(_, value)| value.clone()),
                },
                Duration::from_secs(5),
            )
            .await
            .map_err(|error| error.to_string())?;
        if !response.ok {
            return Err(response
                .error
                .unwrap_or_else(|| "The storage mutation was rejected.".to_string()));
        }
        let changed = response.changed.unwrap_or(false);
        if changed {
            let storage = self.require_storage()?;
            match parsed_operation {
                StorageOperation::Delete => {
                    if let Some(key) = &key {
                        storage
                            .delete_stored_storage_key(session_id, provider_id, key)
                            .await
                            .map_err(|error| error.to_string())?;
                    }
                }
                StorageOperation::Clear => {
                    storage
                        .clear_stored_storage_provider(session_id, provider_id, now_ms())
                        .await
                        .map_err(|error| error.to_string())?;
                }
                _ => {}
            }
            storage.flush().await.map_err(|error| error.to_string())?;
        }
        Ok(StorageMutationResult {
            provider_id: provider_id.to_string(),
            operation: parsed_operation.as_str().to_string(),
            changed,
        })
    }

    pub async fn export_session_storage(
        &self,
        session_id: &str,
    ) -> Result<StorageExportDocument, String> {
        validate_session_id(session_id)?;
        let storage = self.require_storage()?;
        storage
            .export_session_storage(session_id)
            .await
            .map_err(|error| error.to_string())
    }

    pub async fn get_query_integration(
        &self,
        session_id: &str,
    ) -> Result<Option<QueryIntegrationSummary>, String> {
        validate_session_id(session_id)?;
        let storage = self.require_storage()?;
        let integration = storage
            .get_query_integration(session_id)
            .await
            .map_err(|error| error.to_string())?;
        Ok(self.present(integration))
    }

    pub async fn list_queries(&self, session_id: &str) -> Result<Vec<QuerySummary>, String> {
        validate_session_id(session_id)?;
        let storage = self.require_storage()?;
        let queries = storage
            .list_queries(session_id)
            .await
            .map_err(|error| error.to_string())?;
        Ok(self.present(queries))
    }

    pub async fn list_mutations(&self, session_id: &str) -> Result<Vec<MutationSummary>, String> {
        validate_session_id(session_id)?;
        let storage = self.require_storage()?;
        let mutations = storage
            .list_mutations(session_id)
            .await
            .map_err(|error| error.to_string())?;
        Ok(self.present(mutations))
    }

    pub async fn get_stored_query_detail(
        &self,
        session_id: &str,
        query_id: &str,
    ) -> Result<Option<QueryDetailRecord>, String> {
        validate_session_id(session_id)?;
        validate_query_id(query_id)?;
        let storage = self.require_storage()?;
        let detail = storage
            .get_stored_query_detail(session_id, query_id)
            .await
            .map_err(|error| error.to_string())?;
        Ok(self.present(detail))
    }

    pub async fn get_stored_mutation_detail(
        &self,
        session_id: &str,
        mutation_id: &str,
    ) -> Result<Option<MutationDetailRecord>, String> {
        validate_session_id(session_id)?;
        validate_query_id(mutation_id)?;
        let storage = self.require_storage()?;
        let detail = storage
            .get_stored_mutation_detail(session_id, mutation_id)
            .await
            .map_err(|error| error.to_string())?;
        Ok(self.present(detail))
    }

    async fn active_query_control(&self) -> Result<ServerControl, String> {
        let runtime = self.runtime.lock().await;
        runtime
            .running
            .as_ref()
            .map(|running| running.control.clone())
            .ok_or_else(|| "The local server is not running.".to_string())
    }

    pub async fn fetch_query_detail(
        &self,
        session_id: &str,
        query_id: &str,
    ) -> Result<QueryDetailRecord, String> {
        validate_session_id(session_id)?;
        validate_query_id(query_id)?;
        require_queries_capability(&self.core, session_id)?;
        let control = self.active_query_control().await?;
        let response = control
            .request_query(
                session_id,
                QueryRequestPayload {
                    request_id: String::new(),
                    operation: QueryOperation::GetQuery,
                    query_id: Some(query_id.to_string()),
                    mutation_id: None,
                    action: None,
                },
                Duration::from_secs(5),
            )
            .await
            .map_err(|error| error.to_string())?;
        if !response.ok {
            return Err(response
                .error
                .unwrap_or_else(|| "Query detail could not be read.".to_string()));
        }
        let detail = response
            .query
            .ok_or_else(|| "The query detail response was invalid.".to_string())?;
        if detail.query_id != query_id {
            return Err("The query detail response did not match the selected query.".to_string());
        }
        let token = self.core.pairing_info().token;
        let storage = self.require_storage()?;
        storage
            .apply_query_detail(session_id, &detail, now_ms(), &[token.as_str()])
            .await
            .map_err(|error| error.to_string())?;
        storage.flush().await.map_err(|error| error.to_string())?;
        let detail = storage
            .get_stored_query_detail(session_id, query_id)
            .await
            .map_err(|error| error.to_string())?
            .ok_or_else(|| "Query detail was not captured.".to_string())?;
        Ok(self.present(detail))
    }

    pub async fn fetch_mutation_detail(
        &self,
        session_id: &str,
        mutation_id: &str,
    ) -> Result<MutationDetailRecord, String> {
        validate_session_id(session_id)?;
        validate_query_id(mutation_id)?;
        require_queries_capability(&self.core, session_id)?;
        let control = self.active_query_control().await?;
        let response = control
            .request_query(
                session_id,
                QueryRequestPayload {
                    request_id: String::new(),
                    operation: QueryOperation::GetMutation,
                    query_id: None,
                    mutation_id: Some(mutation_id.to_string()),
                    action: None,
                },
                Duration::from_secs(5),
            )
            .await
            .map_err(|error| error.to_string())?;
        if !response.ok {
            return Err(response
                .error
                .unwrap_or_else(|| "Mutation detail could not be read.".to_string()));
        }
        let detail = response
            .mutation
            .ok_or_else(|| "The mutation detail response was invalid.".to_string())?;
        if detail.mutation_id != mutation_id {
            return Err(
                "The mutation detail response did not match the selected mutation.".to_string(),
            );
        }
        let token = self.core.pairing_info().token;
        let storage = self.require_storage()?;
        storage
            .apply_mutation_detail(session_id, &detail, now_ms(), &[token.as_str()])
            .await
            .map_err(|error| error.to_string())?;
        storage.flush().await.map_err(|error| error.to_string())?;
        let detail = storage
            .get_stored_mutation_detail(session_id, mutation_id)
            .await
            .map_err(|error| error.to_string())?
            .ok_or_else(|| "Mutation detail was not captured.".to_string())?;
        Ok(self.present(detail))
    }

    pub async fn request_query_resync(&self, session_id: &str) -> Result<(), String> {
        validate_session_id(session_id)?;
        require_queries_capability(&self.core, session_id)?;
        let control = self.active_query_control().await?;
        let response = control
            .request_query(
                session_id,
                QueryRequestPayload {
                    request_id: String::new(),
                    operation: QueryOperation::Resync,
                    query_id: None,
                    mutation_id: None,
                    action: None,
                },
                Duration::from_secs(5),
            )
            .await
            .map_err(|error| error.to_string())?;
        if !response.ok {
            return Err(response
                .error
                .unwrap_or_else(|| "Query metadata resync failed.".to_string()));
        }
        if let Some(storage) = &self.storage {
            storage.flush().await.map_err(|error| error.to_string())?;
        }
        Ok(())
    }

    pub async fn perform_query_action(
        &self,
        session_id: &str,
        query_id: &str,
        action: &str,
    ) -> Result<QueryActionResult, String> {
        validate_session_id(session_id)?;
        validate_query_id(query_id)?;
        let parsed_action = QueryAction::parse(action)
            .ok_or_else(|| "Unsupported query cache action.".to_string())?;
        require_queries_capability(&self.core, session_id)?;
        let storage = self.require_storage()?;
        let integration = storage
            .get_query_integration(session_id)
            .await
            .map_err(|error| error.to_string())?
            .ok_or_else(|| {
                "Query inspection integration metadata is unavailable for this session.".to_string()
            })?;
        if !integration
            .actions
            .iter()
            .any(|allowed| allowed == parsed_action.as_str())
        {
            return Err(
                "This query cache action is not enabled by the connected application.".to_string(),
            );
        }
        let control = self.active_query_control().await?;
        let response = control
            .request_query(
                session_id,
                QueryRequestPayload {
                    request_id: String::new(),
                    operation: QueryOperation::Action,
                    query_id: Some(query_id.to_string()),
                    mutation_id: None,
                    action: Some(parsed_action),
                },
                Duration::from_secs(5),
            )
            .await
            .map_err(|error| error.to_string())?;
        if !response.ok {
            return Err(response
                .error
                .unwrap_or_else(|| "The query cache action was rejected.".to_string()));
        }
        let changed = response.changed.unwrap_or(false);
        storage.flush().await.map_err(|error| error.to_string())?;
        Ok(QueryActionResult {
            query_id: query_id.to_string(),
            action: parsed_action.as_str().to_string(),
            changed,
        })
    }

    pub async fn get_navigation_integration(
        &self,
        session_id: &str,
    ) -> Result<Option<NavigationIntegrationSummary>, String> {
        validate_session_id(session_id)?;
        let storage = self.require_storage()?;
        let integration = storage
            .get_navigation_integration(session_id)
            .await
            .map_err(|error| error.to_string())?;
        Ok(self.present(integration))
    }

    pub async fn get_navigation_state(
        &self,
        session_id: &str,
    ) -> Result<Option<NavigationStateRecord>, String> {
        validate_session_id(session_id)?;
        let storage = self.require_storage()?;
        let state = storage
            .get_navigation_state(session_id)
            .await
            .map_err(|error| error.to_string())?;
        Ok(self.present(state))
    }

    pub async fn list_navigation_history(
        &self,
        session_id: &str,
        limit: Option<u32>,
        offset: Option<u32>,
    ) -> Result<Vec<NavigationHistoryEntry>, String> {
        validate_session_id(session_id)?;
        let storage = self.require_storage()?;
        let history = storage
            .list_navigation_history(session_id, limit, offset)
            .await
            .map_err(|error| error.to_string())?;
        Ok(self.present(history))
    }

    pub async fn get_command_registry(
        &self,
        session_id: &str,
    ) -> Result<Option<CommandRegistryRecord>, String> {
        validate_session_id(session_id)?;
        let storage = self.require_storage()?;
        let registry = storage
            .get_command_registry(session_id)
            .await
            .map_err(|error| error.to_string())?;
        Ok(self.present(registry))
    }

    pub async fn list_command_history(
        &self,
        session_id: &str,
        limit: Option<u32>,
        offset: Option<u32>,
    ) -> Result<Vec<CommandExecutionRecord>, String> {
        validate_session_id(session_id)?;
        let storage = self.require_storage()?;
        let history = storage
            .list_command_history(session_id, limit, offset)
            .await
            .map_err(|error| error.to_string())?;
        Ok(self.present(history))
    }

    pub async fn execute_command(
        &self,
        session_id: &str,
        command_id: &str,
        params: serde_json::Value,
        timeout_ms: Option<u64>,
    ) -> Result<CommandExecutionResult, String> {
        validate_session_id(session_id)?;
        validate_identifier(command_id, "command")?;
        require_commands_capability(&self.core, session_id)?;
        let storage = self.require_storage()?;
        let registry = storage
            .get_command_registry(session_id)
            .await
            .map_err(|error| error.to_string())?
            .ok_or_else(|| "No commands are registered for this session.".to_string())?;
        let descriptor = registry
            .commands
            .iter()
            .find(|command| command.id == command_id)
            .ok_or_else(|| {
                "The command is not registered by the connected application.".to_string()
            })?;
        let accepted = validate_command_params(descriptor, &params)?;
        let control = self.active_query_control().await?;
        let timeout = Duration::from_millis(timeout_ms.unwrap_or(10_000).clamp(250, 30_000));
        let started_at_ms = now_ms();
        match control
            .request_command(session_id, command_id, &descriptor.name, accepted, timeout)
            .await
        {
            Ok(response) => {
                let executed_at_ms = now_ms();
                storage.flush().await.map_err(|error| error.to_string())?;
                Ok(self.present(CommandExecutionResult {
                    request_id: Some(response.request_id),
                    command_id: command_id.to_string(),
                    command_name: descriptor.name.clone(),
                    status: if response.ok { "success" } else { "error" }.to_string(),
                    ok: response.ok,
                    result: response.result,
                    result_truncated: response.result_truncated.unwrap_or(false),
                    error: response.error,
                    duration_ms: response
                        .duration_ms
                        .or(Some(executed_at_ms.saturating_sub(started_at_ms))),
                    executed_at_ms,
                }))
            }
            Err(ServerActionError::Timeout) => {
                let executed_at_ms = now_ms();
                storage.flush().await.map_err(|error| error.to_string())?;
                Ok(CommandExecutionResult {
                    request_id: None,
                    command_id: command_id.to_string(),
                    command_name: descriptor.name.clone(),
                    status: "timeout".to_string(),
                    ok: false,
                    result: None,
                    result_truncated: false,
                    error: Some(
                        "Command timed out. Outcome unknown: the application may or may not have executed it."
                            .to_string(),
                    ),
                    duration_ms: Some(executed_at_ms.saturating_sub(started_at_ms)),
                    executed_at_ms,
                })
            }
            Err(ServerActionError::ResponseLost) => {
                let executed_at_ms = now_ms();
                storage.flush().await.map_err(|error| error.to_string())?;
                Ok(CommandExecutionResult {
                    request_id: None,
                    command_id: command_id.to_string(),
                    command_name: descriptor.name.clone(),
                    status: "unknown".to_string(),
                    ok: false,
                    result: None,
                    result_truncated: false,
                    error: Some(
                        "Connection was lost before a result arrived. Outcome unknown: the application may or may not have executed it."
                            .to_string(),
                    ),
                    duration_ms: Some(executed_at_ms.saturating_sub(started_at_ms)),
                    executed_at_ms,
                })
            }
            Err(error) => Err(error.to_string()),
        }
    }

    pub async fn get_session_overview(&self, session_id: &str) -> Result<SessionOverview, String> {
        let storage = self.require_storage()?;
        let overview = storage
            .query_session_overview(session_id)
            .await
            .map_err(|error| error.to_string())?;
        Ok(self.present(overview))
    }

    pub async fn set_device_alias(
        &self,
        identity_key: &str,
        alias: Option<String>,
    ) -> Result<ServerStatus, String> {
        let identity_key = identity_key.trim();
        if identity_key.is_empty() || identity_key.chars().count() > 256 {
            return Err("Invalid device identity.".to_string());
        }
        let normalized = sanitize_device_alias(alias);
        self.ensure_aliases_loaded().await;
        if let Some(storage) = &self.storage {
            storage
                .set_device_alias(identity_key, normalized.clone())
                .await
                .map_err(|error| error.to_string())?;
        }
        {
            let mut map = self
                .aliases
                .lock()
                .map_err(|_| "Local device aliases are unavailable.".to_string())?;
            match normalized {
                Some(value) => {
                    map.insert(identity_key.to_string(), value);
                }
                None => {
                    map.remove(identity_key);
                }
            }
        }
        self.notify_status();
        Ok(self.status().await)
    }

    pub async fn status(&self) -> ServerStatus {
        self.ensure_aliases_loaded().await;
        let runtime = self.runtime.lock().await;
        self.build_status(&runtime)
    }

    pub async fn start(&self, port: u16) -> Result<ServerStatus, String> {
        validate_port(port)?;
        let mut runtime = self.runtime.lock().await;

        if let Some(existing) = runtime.running.take() {
            existing.handle.shutdown().await;
            self.core.disconnect_all();
            self.core.clear_connecting();
        }

        runtime.port = port;
        runtime.address = address_for(port);
        runtime.error = None;
        runtime.suggested_port = None;
        runtime.started_at_ms = None;

        let config = ServerConfig {
            port,
            server_version: self.server_version.clone(),
            ..ServerConfig::default()
        };
        match start_loopback_server(config, self.core.clone()).await {
            Ok(handle) => {
                let actual_port = handle.port;
                let control = handle.control();
                runtime.running = Some(RunningServer { handle, control });
                runtime.state = ServerState::Running;
                runtime.port = actual_port;
                runtime.address = address_for(actual_port);
                runtime.started_at_ms = Some(now_ms());
                let status = self.build_status(&runtime);
                drop(runtime);
                self.notify_status();
                Ok(status)
            }
            Err(error) => {
                runtime.state = match &error {
                    ServerStartError::PortInUse { .. } => ServerState::PortInUse,
                    ServerStartError::BindFailed { .. } => ServerState::Error,
                };
                runtime.error = Some(match &error {
                    ServerStartError::PortInUse { .. } => {
                        "Another process is listening on this port.".to_string()
                    }
                    ServerStartError::BindFailed { .. } => {
                        format!("The local server could not bind to 127.0.0.1:{port}.")
                    }
                });
                runtime.suggested_port = if error.is_port_in_use() {
                    find_suggested_port(port).await
                } else {
                    None
                };
                runtime.started_at_ms = None;
                let status = self.build_status(&runtime);
                drop(runtime);
                self.notify_status();
                // A port conflict is an expected, representable state rather than
                // a command error; the status object carries the structured state.
                Ok(status)
            }
        }
    }

    pub async fn stop(&self) -> ServerStatus {
        let mut runtime = self.runtime.lock().await;
        if let Some(existing) = runtime.running.take() {
            existing.handle.shutdown().await;
        }
        self.core.disconnect_all();
        self.core.clear_connecting();
        runtime.state = ServerState::Stopped;
        runtime.error = None;
        runtime.suggested_port = None;
        runtime.started_at_ms = None;
        let status = self.build_status(&runtime);
        drop(runtime);
        self.notify_status();
        status
    }

    pub async fn rotate_pairing_token(&self) -> ServerStatus {
        self.core.rotate_pairing_token(None);
        let status = self.status().await;
        self.notify_status();
        status
    }

    pub async fn disconnect_device(&self, session_id: &str) -> Result<ServerStatus, String> {
        let runtime = self.runtime.lock().await;
        let control = runtime
            .running
            .as_ref()
            .map(|running| running.control.clone())
            .ok_or_else(|| "The local server is not running.".to_string())?;
        control.disconnect_device(session_id);
        drop(runtime);
        self.core.disconnect_session(session_id);
        self.notify_status();
        Ok(self.status().await)
    }

    pub fn subscribe_status(&self) -> broadcast::Receiver<()> {
        self.status_tx.subscribe()
    }

    /// Spawns the bounded Tauri channel bridge for live preview updates.
    pub fn spawn_live_bridge(self: &Arc<Self>, channel: Channel<LiveUpdate>) {
        let manager = Arc::clone(self);
        let mut core_events = self.core.subscribe();
        let mut status_events = self.subscribe_status();

        tauri::async_runtime::spawn(async move {
            let initial_status = manager.status().await;
            let initial_events = manager.present(manager.core.snapshot().recent_logs);
            if channel
                .send(LiveUpdate::Snapshot {
                    status: initial_status,
                    events: initial_events,
                })
                .is_err()
            {
                return;
            }

            let mut pending_logs: Vec<LogPreview> = Vec::new();
            let mut lost_logs: u64 = 0;
            let mut pending_network_events: u64 = 0;
            let mut pending_state_events: u64 = 0;
            let mut pending_storage_events: u64 = 0;
            let mut pending_query_events: u64 = 0;
            let mut pending_navigation_events: u64 = 0;
            let mut pending_command_events: u64 = 0;
            let mut status_dirty = false;
            let mut last_storage_health = manager.storage_health_snapshot();
            let mut interval = tokio::time::interval(Duration::from_millis(LIVE_FLUSH_INTERVAL_MS));
            interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);

            loop {
                tokio::select! {
                    event = core_events.recv() => {
                        match event {
                            Ok(reactocrown_core::CoreEvent::Log(log)) => {
                                if pending_logs.len() >= LIVE_BUFFER_LIMIT {
                                    pending_logs.remove(0);
                                    lost_logs = lost_logs.saturating_add(1);
                                }
                                pending_logs.push(log);
                                status_dirty = true;
                            }
                            Ok(reactocrown_core::CoreEvent::Network) => {
                                pending_network_events =
                                    pending_network_events.saturating_add(1).min(1_000_000);
                                status_dirty = true;
                            }
                            Ok(reactocrown_core::CoreEvent::State) => {
                                pending_state_events =
                                    pending_state_events.saturating_add(1).min(1_000_000);
                                status_dirty = true;
                            }
                            Ok(reactocrown_core::CoreEvent::Storage) => {
                                pending_storage_events =
                                    pending_storage_events.saturating_add(1).min(1_000_000);
                                status_dirty = true;
                            }
                            Ok(reactocrown_core::CoreEvent::Query) => {
                                pending_query_events =
                                    pending_query_events.saturating_add(1).min(1_000_000);
                                status_dirty = true;
                            }
                            Ok(reactocrown_core::CoreEvent::Navigation) => {
                                pending_navigation_events =
                                    pending_navigation_events.saturating_add(1).min(1_000_000);
                                status_dirty = true;
                            }
                            Ok(reactocrown_core::CoreEvent::Commands) => {
                                pending_command_events =
                                    pending_command_events.saturating_add(1).min(1_000_000);
                                status_dirty = true;
                            }
                            Ok(reactocrown_core::CoreEvent::DeviceUpdated(_)) => {
                                status_dirty = true;
                            }
                            Ok(reactocrown_core::CoreEvent::StatusChanged) => {
                                status_dirty = true;
                            }
                            Err(broadcast::error::RecvError::Lagged(skipped)) => {
                                lost_logs = lost_logs.saturating_add(skipped);
                                status_dirty = true;
                            }
                            Err(broadcast::error::RecvError::Closed) => break,
                        }
                    }
                    notification = status_events.recv() => {
                        match notification {
                            Ok(()) => status_dirty = true,
                            Err(broadcast::error::RecvError::Lagged(_)) => status_dirty = true,
                            Err(broadcast::error::RecvError::Closed) => break,
                        }
                    }
                    _ = interval.tick() => {
                        let storage_health = manager.storage_health_snapshot();
                        if storage_health != last_storage_health {
                            last_storage_health = storage_health;
                            status_dirty = true;
                        }
                        if status_dirty {
                            status_dirty = false;
                            let status = manager.status().await;
                            if channel.send(LiveUpdate::Status { status }).is_err() {
                                break;
                            }
                        }
                        if pending_network_events > 0 {
                            let events = pending_network_events;
                            pending_network_events = 0;
                            if channel.send(LiveUpdate::Network { events }).is_err() {
                                break;
                            }
                        }
                        if pending_state_events > 0 {
                            let events = pending_state_events;
                            pending_state_events = 0;
                            if channel.send(LiveUpdate::State { events }).is_err() {
                                break;
                            }
                        }
                        if pending_storage_events > 0 {
                            let events = pending_storage_events;
                            pending_storage_events = 0;
                            if channel.send(LiveUpdate::Storage { events }).is_err() {
                                break;
                            }
                        }
                        if pending_query_events > 0 {
                            let events = pending_query_events;
                            pending_query_events = 0;
                            if channel.send(LiveUpdate::Queries { events }).is_err() {
                                break;
                            }
                        }
                        if pending_navigation_events > 0 {
                            let events = pending_navigation_events;
                            pending_navigation_events = 0;
                            if channel.send(LiveUpdate::Navigation { events }).is_err() {
                                break;
                            }
                        }
                        if pending_command_events > 0 {
                            let events = pending_command_events;
                            pending_command_events = 0;
                            if channel.send(LiveUpdate::Commands { events }).is_err() {
                                break;
                            }
                        }
                        if !pending_logs.is_empty() || lost_logs > 0 {
                            let take = pending_logs.len().min(LIVE_LOG_BATCH_LIMIT);
                            let events: Vec<LogPreview> = pending_logs.drain(..take).collect();
                            let events = manager.present(events);
                            let dropped = if pending_logs.is_empty() {
                                let value = lost_logs;
                                lost_logs = 0;
                                value
                            } else {
                                0
                            };
                            if channel
                                .send(LiveUpdate::Logs { events, dropped })
                                .is_err()
                            {
                                break;
                            }
                        }
                    }
                }
            }
        });
    }
}

impl Default for ServerManager {
    fn default() -> Self {
        Self::new()
    }
}

#[tauri::command]
pub async fn get_server_status(
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<ServerStatus, String> {
    Ok(manager.status().await)
}

#[tauri::command]
pub async fn start_server(
    port: u16,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<ServerStatus, String> {
    manager.start(port).await
}

#[tauri::command]
pub async fn stop_server(
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<ServerStatus, String> {
    Ok(manager.stop().await)
}

#[tauri::command]
pub async fn rotate_pairing_token(
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<ServerStatus, String> {
    Ok(manager.rotate_pairing_token().await)
}

#[tauri::command]
pub async fn disconnect_device(
    session_id: String,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<ServerStatus, String> {
    manager.disconnect_device(&session_id).await
}

#[tauri::command]
pub async fn rename_device(
    identity_key: String,
    alias: Option<String>,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<ServerStatus, String> {
    manager.set_device_alias(&identity_key, alias).await
}

#[tauri::command]
pub async fn revoke_device_identity(
    identity_key: String,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<ServerStatus, String> {
    manager.revoke_device_identity(&identity_key).await
}

#[tauri::command]
pub async fn restore_device_identity(
    identity_key: String,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<ServerStatus, String> {
    manager.restore_device_identity(&identity_key).await
}

#[tauri::command]
pub async fn clear_all_local_data(
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<ClearAllDataResult, String> {
    manager.clear_all_local_data().await
}

#[tauri::command]
pub async fn list_state_stores(
    session_id: String,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<Vec<StateStoreSummary>, String> {
    manager.list_state_stores(&session_id).await
}

#[tauri::command]
pub async fn get_state_store_detail(
    session_id: String,
    store_id: String,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<Option<StateStoreDetail>, String> {
    manager.get_state_store_detail(&session_id, &store_id).await
}

#[tauri::command]
pub async fn request_state_resync(
    session_id: String,
    store_id: Option<String>,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<(), String> {
    manager.request_state_resync(&session_id, store_id).await
}

#[tauri::command]
pub async fn edit_state(
    session_id: String,
    store_id: String,
    path: String,
    value: serde_json::Value,
    expected_revision: Option<u64>,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<StateEditResultPayload, String> {
    manager
        .edit_state(&session_id, &store_id, &path, value, expected_revision)
        .await
}

#[tauri::command]
pub async fn list_storage_providers(
    session_id: String,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<Vec<StorageProviderSummary>, String> {
    manager.list_storage_providers(&session_id).await
}

#[tauri::command]
pub async fn query_storage_keys(
    query: StorageKeyQuery,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<Option<StorageKeyPage>, String> {
    manager.query_storage_keys(query).await
}

#[tauri::command]
pub async fn refresh_storage_keys(
    session_id: String,
    provider_id: String,
    search: Option<String>,
    offset: Option<u32>,
    limit: Option<u32>,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<StorageKeyPage, String> {
    manager
        .refresh_storage_keys(&session_id, &provider_id, search, offset, limit)
        .await
}

#[tauri::command]
pub async fn get_storage_key_detail(
    session_id: String,
    provider_id: String,
    key: String,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<Option<StorageKeyDetail>, String> {
    manager
        .get_storage_key_detail(&session_id, &provider_id, &key)
        .await
}

#[tauri::command]
pub async fn fetch_storage_value(
    session_id: String,
    provider_id: String,
    key: String,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<StorageKeyDetail, String> {
    manager
        .fetch_storage_value(&session_id, &provider_id, &key)
        .await
}

#[tauri::command]
pub async fn mutate_storage(
    session_id: String,
    provider_id: String,
    operation: String,
    key: Option<String>,
    value_type: Option<String>,
    value: Option<serde_json::Value>,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<StorageMutationResult, String> {
    manager
        .mutate_storage(
            &session_id,
            &provider_id,
            &operation,
            key.as_deref(),
            value_type.as_ref(),
            value.as_ref(),
        )
        .await
}

#[tauri::command]
pub async fn export_session_storage(
    app: tauri::AppHandle,
    session_id: String,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<ExportStorageResult, String> {
    use tauri::Manager;
    let file_part = safe_session_file_part(&session_id)
        .ok_or_else(|| "Invalid session identifier.".to_string())?;
    let document = manager.export_session_storage(&session_id).await?;
    let export_dir = app
        .path()
        .app_data_dir()
        .map_err(|_| "Could not resolve the app data directory.".to_string())?
        .join("exports");
    std::fs::create_dir_all(&export_dir)
        .map_err(|_| "Could not create the exports directory.".to_string())?;
    let file_name = format!(
        "reactocrown-storage-{file_part}-{}.json",
        document.exported_at_ms
    );
    let target_path = export_dir.join(file_name);
    let temporary_path = export_dir.join(format!(
        "reactocrown-storage-export-{}.tmp",
        document.exported_at_ms
    ));
    let bytes = serde_json::to_vec_pretty(&document)
        .map_err(|_| "Could not serialize the sanitized storage export.".to_string())?;
    std::fs::write(&temporary_path, &bytes)
        .map_err(|_| "Could not write the sanitized storage export.".to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&temporary_path, std::fs::Permissions::from_mode(0o600));
    }
    std::fs::rename(&temporary_path, &target_path)
        .map_err(|_| "Could not finalize the sanitized storage export.".to_string())?;
    let key_count = document
        .providers
        .iter()
        .map(|provider| provider.keys.len())
        .sum::<usize>();
    Ok(ExportStorageResult {
        session_id,
        path: target_path.to_string_lossy().to_string(),
        provider_count: document.providers.len(),
        key_count,
        bytes: bytes.len(),
        truncated: document.truncated,
        exported_at_ms: document.exported_at_ms,
    })
}

#[tauri::command]
pub async fn get_query_integration(
    session_id: String,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<Option<QueryIntegrationSummary>, String> {
    manager.get_query_integration(&session_id).await
}

#[tauri::command]
pub async fn list_queries(
    session_id: String,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<Vec<QuerySummary>, String> {
    manager.list_queries(&session_id).await
}

#[tauri::command]
pub async fn list_mutations(
    session_id: String,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<Vec<MutationSummary>, String> {
    manager.list_mutations(&session_id).await
}

#[tauri::command]
pub async fn get_query_detail(
    session_id: String,
    query_id: String,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<Option<QueryDetailRecord>, String> {
    manager
        .get_stored_query_detail(&session_id, &query_id)
        .await
}

#[tauri::command]
pub async fn get_mutation_detail(
    session_id: String,
    mutation_id: String,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<Option<MutationDetailRecord>, String> {
    manager
        .get_stored_mutation_detail(&session_id, &mutation_id)
        .await
}

#[tauri::command]
pub async fn fetch_query_detail(
    session_id: String,
    query_id: String,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<QueryDetailRecord, String> {
    manager.fetch_query_detail(&session_id, &query_id).await
}

#[tauri::command]
pub async fn fetch_mutation_detail(
    session_id: String,
    mutation_id: String,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<MutationDetailRecord, String> {
    manager
        .fetch_mutation_detail(&session_id, &mutation_id)
        .await
}

#[tauri::command]
pub async fn request_query_resync(
    session_id: String,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<(), String> {
    manager.request_query_resync(&session_id).await
}

#[tauri::command]
pub async fn perform_query_action(
    session_id: String,
    query_id: String,
    action: String,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<QueryActionResult, String> {
    manager
        .perform_query_action(&session_id, &query_id, &action)
        .await
}

#[tauri::command]
pub async fn get_navigation_integration(
    session_id: String,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<Option<NavigationIntegrationSummary>, String> {
    manager.get_navigation_integration(&session_id).await
}

#[tauri::command]
pub async fn get_navigation_state(
    session_id: String,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<Option<NavigationStateRecord>, String> {
    manager.get_navigation_state(&session_id).await
}

#[tauri::command]
pub async fn list_navigation_history(
    session_id: String,
    limit: Option<u32>,
    offset: Option<u32>,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<Vec<NavigationHistoryEntry>, String> {
    manager
        .list_navigation_history(&session_id, limit, offset)
        .await
}

#[tauri::command]
pub async fn get_command_registry(
    session_id: String,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<Option<CommandRegistryRecord>, String> {
    manager.get_command_registry(&session_id).await
}

#[tauri::command]
pub async fn list_command_history(
    session_id: String,
    limit: Option<u32>,
    offset: Option<u32>,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<Vec<CommandExecutionRecord>, String> {
    manager
        .list_command_history(&session_id, limit, offset)
        .await
}

#[tauri::command]
pub async fn execute_command(
    session_id: String,
    command_id: String,
    params: serde_json::Value,
    timeout_ms: Option<u64>,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<CommandExecutionResult, String> {
    manager
        .execute_command(&session_id, &command_id, params, timeout_ms)
        .await
}

#[tauri::command]
pub async fn get_session_overview(
    session_id: String,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<SessionOverview, String> {
    manager.get_session_overview(&session_id).await
}

#[tauri::command]
pub async fn get_storage_health(
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<Option<StorageHealth>, String> {
    Ok(manager.storage_health_snapshot())
}

#[tauri::command]
pub async fn list_log_sessions(
    limit: Option<u32>,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<Vec<LogSessionSummary>, String> {
    manager.list_log_sessions(limit.unwrap_or(20)).await
}

#[tauri::command]
pub async fn query_logs(
    query: LogQuery,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<LogPage, String> {
    manager.query_logs(query).await
}

#[tauri::command]
pub async fn get_log_detail(
    session_id: String,
    event_id: String,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<Option<LogDetail>, String> {
    manager.get_log_detail(&session_id, &event_id).await
}

#[tauri::command]
pub async fn query_network(
    query: NetworkQuery,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<NetworkPage, String> {
    manager.query_network(query).await
}

#[tauri::command]
pub async fn query_network_rows(
    session_id: String,
    request_ids: Vec<String>,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<Vec<NetworkRow>, String> {
    manager.query_network_rows(&session_id, request_ids).await
}

#[tauri::command]
pub async fn get_network_request_detail(
    session_id: String,
    request_id: String,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<Option<NetworkDetail>, String> {
    manager.get_network_detail(&session_id, &request_id).await
}

#[tauri::command]
pub async fn clear_session_network(
    session_id: String,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<ClearNetworkResult, String> {
    manager.clear_session_network(&session_id).await
}

#[tauri::command]
pub async fn set_network_preservation(
    enabled: bool,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<bool, String> {
    manager.set_network_preservation(enabled);
    Ok(enabled)
}

#[tauri::command]
pub async fn clear_session_logs(
    session_id: String,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<ClearLogsResult, String> {
    manager.clear_session_logs(&session_id).await
}

fn safe_session_file_part(session_id: &str) -> Option<String> {
    if session_id.is_empty() || session_id.len() > 64 {
        return None;
    }
    if session_id
        .chars()
        .all(|ch| ch.is_ascii_alphanumeric() || ch == '_' || ch == '-')
    {
        Some(session_id.to_string())
    } else {
        None
    }
}

#[tauri::command]
pub async fn export_session_logs(
    app: tauri::AppHandle,
    session_id: String,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<ExportLogsResult, String> {
    use tauri::Manager;
    let file_part = safe_session_file_part(&session_id)
        .ok_or_else(|| "Invalid session identifier.".to_string())?;
    let document = manager.export_session_logs(&session_id).await?;
    let export_dir = app
        .path()
        .app_data_dir()
        .map_err(|_| "Could not resolve the app data directory.".to_string())?
        .join("exports");
    std::fs::create_dir_all(&export_dir)
        .map_err(|_| "Could not create the exports directory.".to_string())?;
    let file_name = format!(
        "reactocrown-logs-{file_part}-{}.json",
        document.exported_at_ms
    );
    let target_path = export_dir.join(file_name);
    let temporary_path = export_dir.join(format!(
        "reactocrown-export-{}.tmp",
        document.exported_at_ms
    ));
    let bytes = serde_json::to_vec_pretty(&document)
        .map_err(|_| "Could not serialize the sanitized log export.".to_string())?;
    std::fs::write(&temporary_path, &bytes)
        .map_err(|_| "Could not write the sanitized log export.".to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&temporary_path, std::fs::Permissions::from_mode(0o600));
    }
    std::fs::rename(&temporary_path, &target_path)
        .map_err(|_| "Could not finalize the sanitized log export.".to_string())?;
    Ok(ExportLogsResult {
        session_id,
        path: target_path.to_string_lossy().to_string(),
        log_count: document.logs.len(),
        bytes: bytes.len(),
        truncated: document.truncated,
        exported_at_ms: document.exported_at_ms,
    })
}

#[tauri::command]
pub async fn export_session_network(
    app: tauri::AppHandle,
    session_id: String,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<ExportNetworkResult, String> {
    use tauri::Manager;
    let file_part = safe_session_file_part(&session_id)
        .ok_or_else(|| "Invalid session identifier.".to_string())?;
    let document = manager.export_session_network(&session_id).await?;
    let export_dir = app
        .path()
        .app_data_dir()
        .map_err(|_| "Could not resolve the app data directory.".to_string())?
        .join("exports");
    std::fs::create_dir_all(&export_dir)
        .map_err(|_| "Could not create the exports directory.".to_string())?;
    let file_name = format!(
        "reactocrown-network-{file_part}-{}.json",
        document.exported_at_ms
    );
    let target_path = export_dir.join(file_name);
    let temporary_path = export_dir.join(format!(
        "reactocrown-network-export-{}.tmp",
        document.exported_at_ms
    ));
    let bytes = serde_json::to_vec_pretty(&document)
        .map_err(|_| "Could not serialize the sanitized network export.".to_string())?;
    std::fs::write(&temporary_path, &bytes)
        .map_err(|_| "Could not write the sanitized network export.".to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&temporary_path, std::fs::Permissions::from_mode(0o600));
    }
    std::fs::rename(&temporary_path, &target_path)
        .map_err(|_| "Could not finalize the sanitized network export.".to_string())?;
    Ok(ExportNetworkResult {
        session_id,
        path: target_path.to_string_lossy().to_string(),
        request_count: document.requests.len(),
        bytes: bytes.len(),
        truncated: document.truncated,
        exported_at_ms: document.exported_at_ms,
    })
}

#[tauri::command]
pub async fn export_network_request(
    app: tauri::AppHandle,
    session_id: String,
    request_id: String,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<ExportNetworkResult, String> {
    use tauri::Manager;
    let session_part = safe_session_file_part(&session_id)
        .ok_or_else(|| "Invalid session identifier.".to_string())?;
    let request_part = safe_session_file_part(&request_id)
        .ok_or_else(|| "Invalid request identifier.".to_string())?;
    let document = manager
        .export_network_request(&session_id, &request_id)
        .await?
        .ok_or_else(|| "Request not found in this session.".to_string())?;
    let export_dir = app
        .path()
        .app_data_dir()
        .map_err(|_| "Could not resolve the app data directory.".to_string())?
        .join("exports");
    std::fs::create_dir_all(&export_dir)
        .map_err(|_| "Could not create the exports directory.".to_string())?;
    let file_name = format!(
        "reactocrown-network-request-{session_part}-{request_part}-{}.json",
        document.exported_at_ms
    );
    let target_path = export_dir.join(file_name);
    let temporary_path = export_dir.join(format!(
        "reactocrown-network-request-export-{}.tmp",
        document.exported_at_ms
    ));
    let bytes = serde_json::to_vec_pretty(&document)
        .map_err(|_| "Could not serialize the sanitized network request export.".to_string())?;
    std::fs::write(&temporary_path, &bytes)
        .map_err(|_| "Could not write the sanitized network request export.".to_string())?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&temporary_path, std::fs::Permissions::from_mode(0o600));
    }
    std::fs::rename(&temporary_path, &target_path)
        .map_err(|_| "Could not finalize the sanitized network request export.".to_string())?;
    Ok(ExportNetworkResult {
        session_id,
        path: target_path.to_string_lossy().to_string(),
        request_count: 1,
        bytes: bytes.len(),
        truncated: false,
        exported_at_ms: document.exported_at_ms,
    })
}

struct LimitedArchiveWriter<W: std::io::Write> {
    inner: W,
    written: usize,
    limit: usize,
}

impl<W: std::io::Write> LimitedArchiveWriter<W> {
    fn new(inner: W, limit: usize) -> Self {
        Self {
            inner,
            written: 0,
            limit,
        }
    }
}

impl<W: std::io::Write> std::io::Write for LimitedArchiveWriter<W> {
    fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
        if self.written.saturating_add(buf.len()) > self.limit {
            return Err(std::io::Error::other(
                "session archive export limit exceeded",
            ));
        }
        let written = self.inner.write(buf)?;
        self.written = self.written.saturating_add(written);
        Ok(written)
    }

    fn flush(&mut self) -> std::io::Result<()> {
        self.inner.flush()
    }
}

fn write_archive_atomic(
    target: &std::path::Path,
    archive: &SessionArchive,
    limit: usize,
) -> Result<(std::path::PathBuf, usize), String> {
    let target = if target.extension().is_none() {
        target.with_extension("json")
    } else {
        target.to_path_buf()
    };
    let extension_ok = target
        .extension()
        .and_then(|value| value.to_str())
        .is_some_and(|value| value.eq_ignore_ascii_case("json"));
    if !extension_ok {
        return Err("Session archives must use the .json file extension.".to_string());
    }
    if target.as_os_str().is_empty() || target.file_name().is_none() {
        return Err("The selected export path is invalid.".to_string());
    }
    if target.exists() && !target.is_file() {
        return Err("The selected export path is not a file.".to_string());
    }
    let parent = target
        .parent()
        .filter(|path| !path.as_os_str().is_empty())
        .unwrap_or_else(|| std::path::Path::new("."));
    if !parent.is_dir() {
        return Err("The export directory does not exist.".to_string());
    }
    let temporary = parent.join(format!(
        ".reactocrown-session-export-{}-{}.tmp",
        std::process::id(),
        now_ms()
    ));
    let file = std::fs::OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&temporary)
        .map_err(|_| "Could not create the temporary export file.".to_string())?;
    let mut writer = LimitedArchiveWriter::new(std::io::BufWriter::new(file), limit);
    let serialize_result = serde_json::to_writer(&mut writer, archive)
        .and_then(|_| std::io::Write::flush(&mut writer).map_err(serde_json::Error::io));
    if let Err(error) = serialize_result {
        let _ = std::fs::remove_file(&temporary);
        if error.to_string().contains("export limit") {
            return Err(
                "The session archive exceeds the configured export size limit.".to_string(),
            );
        }
        return Err("Could not write the sanitized session archive.".to_string());
    }
    let bytes = writer.written;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&temporary, std::fs::Permissions::from_mode(0o600));
    }
    if std::fs::rename(&temporary, &target).is_err() {
        let _ = std::fs::remove_file(&temporary);
        return Err("Could not finalize the session archive on disk.".to_string());
    }
    Ok((target, bytes))
}

fn read_archive_file(path: &std::path::Path, limit: usize) -> Result<Vec<u8>, String> {
    let extension_ok = path
        .extension()
        .and_then(|value| value.to_str())
        .is_some_and(|value| value.eq_ignore_ascii_case("json"));
    if !extension_ok {
        return Err("Unsupported import file type. Choose a .json session archive.".to_string());
    }
    let metadata = std::fs::metadata(path)
        .map_err(|_| "The selected import file could not be read.".to_string())?;
    if !metadata.is_file() {
        return Err("The selected import path is not a regular file.".to_string());
    }
    if metadata.len() > limit as u64 {
        return Err("Import file exceeds the local import size limit.".to_string());
    }
    let file = std::fs::File::open(path)
        .map_err(|_| "The selected import file could not be opened.".to_string())?;
    use std::io::Read;
    let mut bytes = Vec::new();
    file.take(limit as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| "The selected import file could not be read.".to_string())?;
    if bytes.len() > limit {
        return Err("Import file exceeds the local import size limit.".to_string());
    }
    Ok(bytes)
}

#[tauri::command]
pub async fn list_session_library(
    query: SessionLibraryQuery,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<SessionLibraryPage, String> {
    manager.list_session_library(query).await
}

#[tauri::command]
pub async fn rename_session(
    session_id: String,
    name: Option<String>,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<(), String> {
    manager.rename_session(&session_id, name).await
}

#[tauri::command]
pub async fn delete_session(
    session_id: String,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<DeletedSession, String> {
    manager.delete_session(&session_id).await
}

#[tauri::command]
pub async fn get_session_storage_usage(
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<SessionStorageUsage, String> {
    manager.session_storage_usage().await
}

#[tauri::command]
pub async fn search_session_data(
    session_id: String,
    query: String,
    limit: Option<u32>,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<SessionSearchResults, String> {
    manager
        .search_session_data(&session_id, &query, limit)
        .await
}

#[tauri::command]
pub async fn export_session_archive(
    app: tauri::AppHandle,
    session_id: String,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<Option<ExportSessionArchiveResult>, String> {
    use tauri_plugin_dialog::DialogExt;
    validate_session_id(&session_id)?;
    let config = manager.require_storage()?.config();
    let file_part = safe_session_file_part(&session_id).unwrap_or_else(|| "session".to_string());
    let selected = app
        .dialog()
        .file()
        .add_filter("ReactoCrown session archive", &["json"])
        .set_file_name(format!("reactocrown-session-{file_part}.json"))
        .blocking_save_file();
    let Some(selected) = selected else {
        return Ok(None);
    };
    let target = selected
        .into_path()
        .map_err(|_| "The selected export path is not a local file path.".to_string())?;
    let archive = manager.export_session_archive(&session_id).await?;
    let (written_path, bytes) = write_archive_atomic(&target, &archive, config.max_export_bytes)?;
    Ok(Some(ExportSessionArchiveResult {
        session_id,
        path: written_path.to_string_lossy().to_string(),
        bytes,
        log_count: archive.logs.len(),
        network_count: archive.network.len(),
        truncated: archive.truncated,
        exported_at_ms: archive.exported_at_ms,
    }))
}

#[tauri::command]
pub async fn import_session_archive(
    app: tauri::AppHandle,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<Option<ImportSessionResult>, String> {
    use tauri_plugin_dialog::DialogExt;
    let config = manager.require_storage()?.config();
    let selected = app
        .dialog()
        .file()
        .add_filter("ReactoCrown session archive", &["json"])
        .set_title("Import ReactoCrown session archive")
        .blocking_pick_file();
    let Some(selected) = selected else {
        return Ok(None);
    };
    let path = selected
        .into_path()
        .map_err(|_| "The selected import path is not a local file path.".to_string())?;
    let bytes = read_archive_file(&path, config.max_import_bytes)?;
    manager.import_session_archive_bytes(&bytes).await.map(Some)
}

#[tauri::command]
pub async fn subscribe_live(
    channel: Channel<LiveUpdate>,
    manager: tauri::State<'_, Arc<ServerManager>>,
) -> Result<(), String> {
    let manager = Arc::clone(manager.inner());
    manager.spawn_live_bridge(channel);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn free_port() -> u16 {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
            .await
            .expect("ephemeral bind");
        listener.local_addr().expect("local addr").port()
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn starts_reports_rotates_and_stops_the_embedded_server() {
        let manager = ServerManager::new();
        let initial = manager.status().await;
        assert_eq!(initial.state, ServerState::Stopped);
        assert_eq!(initial.protocol_version, 1);
        assert!(initial.pairing.token.starts_with("rc_"));

        let port = free_port().await;
        let running = manager.start(port).await.expect("start server");
        assert_eq!(running.state, ServerState::Running);
        assert_eq!(running.port, port);
        assert_eq!(running.address, format!("ws://127.0.0.1:{port}"));
        assert!(running.started_at_ms.is_some());
        assert_eq!(running.connected_devices, 0);
        assert!(running.error.is_none());

        let probe = tokio::net::TcpStream::connect(("127.0.0.1", port))
            .await
            .expect("server accepts loopback connections");
        drop(probe);

        let old_token = running.pairing.token.clone();
        let rotated = manager.rotate_pairing_token().await;
        assert_ne!(rotated.pairing.token, old_token);
        assert!(rotated.pairing.token.starts_with("rc_"));
        assert!(rotated.pairing.expires_at_ms > now_ms());

        let stopped = manager.stop().await;
        assert_eq!(stopped.state, ServerState::Stopped);
        assert!(stopped.started_at_ms.is_none());
        assert!(stopped.error.is_none());

        let rebound = tokio::net::TcpListener::bind(("127.0.0.1", port))
            .await
            .expect("port released after stop");
        drop(rebound);

        let serialized = serde_json::to_value(&stopped).expect("serialize status");
        assert_eq!(serialized["state"], "stopped");
        assert_eq!(serialized["protocolVersion"], 1);
        assert!(serialized["pairing"]["token"].is_string());
        assert!(serialized["devices"].is_array());
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn reports_port_in_use_as_a_structured_state_with_a_free_suggestion() {
        let occupied = tokio::net::TcpListener::bind("127.0.0.1:0")
            .await
            .expect("occupy ephemeral port");
        let port = occupied.local_addr().expect("local addr").port();
        let manager = ServerManager::new();

        let conflict = manager
            .start(port)
            .await
            .expect("port conflict is a status");
        assert_eq!(conflict.state, ServerState::PortInUse);
        assert_eq!(conflict.port, port);
        assert!(conflict
            .error
            .as_deref()
            .unwrap_or_default()
            .contains("Another process"));
        assert!(conflict.started_at_ms.is_none());
        let suggestion = conflict
            .suggested_port
            .expect("a free replacement port is suggested");
        assert_ne!(suggestion, port);
        assert!(suggestion >= 1024);

        drop(occupied);
        let recovered = manager.start(port).await.expect("start after release");
        assert_eq!(recovered.state, ServerState::Running);
        assert!(recovered.suggested_port.is_none());
        assert!(recovered.error.is_none());
        manager.stop().await;
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn rejects_invalid_ports_and_unknown_device_disconnects() {
        let manager = ServerManager::new();
        assert!(manager.start(80).await.is_err());
        assert!(manager.start(1023).await.is_err());
        assert!(manager.disconnect_device("sess_missing").await.is_err());

        let initial = manager.status().await;
        assert_eq!(initial.state, ServerState::Stopped);
        assert_eq!(initial.port, DEFAULT_SERVER_PORT);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn exposes_storage_health_and_log_commands_from_the_manager() {
        use reactocrown_protocol::{
            Capability, ClientMetadata, Event, EventBatchPayload, LogEntryPayload, LogLevel,
        };
        use reactocrown_storage::{LogQuery, PageDirection, StorageConfig};

        let storage = match Storage::open_in_memory(StorageConfig::default()) {
            Ok(storage) => storage,
            Err(error) => panic!("storage should open: {error:?}"),
        };
        let manager = ServerManager::with_storage(Some(storage.clone()), None);
        let status = manager.status().await;
        let health = status.storage.expect("storage health in status");
        assert!(health.ok);
        assert!(health.error.is_none());

        let (session_id, _, _) = manager
            .core
            .register_session(
                ClientMetadata {
                    name: "@reactocrown/react-native".to_string(),
                    version: "0.1.0".to_string(),
                    platform: Some("android".to_string()),
                    device_name: Some("Pixel 8".to_string()),
                    device_id: Some("device-1".to_string()),
                    app_name: Some("Orbit Tasks".to_string()),
                    app_version: Some("1.0.0".to_string()),
                    os_version: Some("15".to_string()),
                    runtime_version: None,
                },
                vec![Capability::Logs],
            )
            .expect("register session");
        manager
            .core
            .handle_batch(
                &session_id,
                EventBatchPayload {
                    seq: 1,
                    dropped: 0,
                    events: vec![Event::LogEntry {
                        id: "evt-manager-1".to_string(),
                        timestamp: now_ms(),
                        payload: LogEntryPayload {
                            level: LogLevel::Info,
                            message: "Persisted through the manager".to_string(),
                            source: Some("test/manager".to_string()),
                            args: Some(vec![serde_json::json!({ "ok": true })]),
                            stack: None,
                        },
                    }],
                },
            )
            .expect("ingest batch");
        storage.flush().await.expect("flush");

        let sessions = manager.list_log_sessions(10).await.expect("sessions");
        assert_eq!(sessions.len(), 1);
        assert_eq!(sessions[0].session_id, session_id);
        assert_eq!(sessions[0].log_count, 1);

        let page = manager
            .query_logs(LogQuery {
                session_id: session_id.clone(),
                direction: PageDirection::Latest,
                cursor_id: None,
                limit: 10,
                level: None,
                source: None,
                search: Some("manager".to_string()),
            })
            .await
            .expect("log page");
        assert_eq!(page.rows.len(), 1);
        let detail = manager
            .get_log_detail(&session_id, "evt-manager-1")
            .await
            .expect("detail")
            .expect("stored detail");
        assert_eq!(detail.message, "Persisted through the manager");

        let exported = manager
            .export_session_logs(&session_id)
            .await
            .expect("export");
        assert_eq!(exported.logs.len(), 1);
        assert_eq!(exported.format, "reactocrown.logs.v1");

        let cleared = manager
            .clear_session_logs(&session_id)
            .await
            .expect("clear");
        assert_eq!(cleared.cleared, 1);
        let empty = manager
            .query_logs(LogQuery {
                session_id,
                direction: PageDirection::Latest,
                cursor_id: None,
                limit: 10,
                level: None,
                source: None,
                search: None,
            })
            .await
            .expect("empty page");
        assert!(empty.rows.is_empty());
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn applies_reveal_preferences_and_masks_historical_reads_when_off() {
        use reactocrown_protocol::{
            Capability, ClientMetadata, Event, EventBatchPayload, HttpMethod, LogEntryPayload,
            LogLevel, NetworkBody, NetworkCompletePayload, NetworkStartPayload, NetworkTransport,
        };
        use reactocrown_storage::{LogQuery, NetworkQuery, PageDirection, StorageConfig};

        let storage = Storage::open_in_memory(StorageConfig::default()).expect("storage");
        let manager = ServerManager::with_storage(Some(storage.clone()), None);
        let mut preferences = AppPreferences {
            reveal_sensitive_values: true,
            ..AppPreferences::default()
        };
        manager
            .apply_preferences(&preferences)
            .await
            .expect("apply reveal preferences");
        assert!(manager.core.capture_policy().reveal_sensitive_values);
        assert!(manager.core.redaction_policy().reveal_sensitive_values);

        let (session_id, _, _) = manager
            .core
            .register_session(
                ClientMetadata {
                    name: "@reactocrown/react-native".to_string(),
                    version: "0.1.0".to_string(),
                    platform: Some("android".to_string()),
                    device_name: Some("Pixel 8".to_string()),
                    device_id: Some("device-reveal".to_string()),
                    app_name: Some("Reveal Test".to_string()),
                    app_version: Some("1.0.0".to_string()),
                    os_version: Some("15".to_string()),
                    runtime_version: None,
                },
                vec![Capability::Logs, Capability::Network],
            )
            .expect("register");
        manager
            .core
            .handle_batch(
                &session_id,
                EventBatchPayload {
                    seq: 1,
                    dropped: 0,
                    events: vec![
                        Event::LogEntry {
                            id: "evt-reveal-manager".to_string(),
                            timestamp: now_ms(),
                            payload: LogEntryPayload {
                                level: LogLevel::Info,
                                message: "password=raw-manager-password".to_string(),
                                source: None,
                                args: Some(vec![serde_json::json!({
                                    "password": "raw-manager-arg",
                                    "safe": "visible"
                                })]),
                                stack: None,
                            },
                        },
                        Event::NetworkStart {
                            id: "evt-reveal-net".to_string(),
                            timestamp: now_ms(),
                            payload: NetworkStartPayload {
                                request_id: "req-reveal-manager".to_string(),
                                method: HttpMethod::Get,
                                url: "http://127.0.0.1:7070/v1/tasks?token=raw-query".to_string(),
                                transport: NetworkTransport::Fetch,
                                request_headers: None,
                                request_body: Some(NetworkBody {
                                    value: serde_json::json!({ "password": "raw-body" }),
                                    bytes: Some(20),
                                    truncated: None,
                                }),
                                request_body_omitted: None,
                                request_size_bytes: Some(20),
                            },
                        },
                        Event::NetworkComplete {
                            id: "evt-reveal-net-complete".to_string(),
                            timestamp: now_ms() + 5,
                            payload: NetworkCompletePayload {
                                request_id: "req-reveal-manager".to_string(),
                                status: 200,
                                status_text: Some("OK".to_string()),
                                duration_ms: 5,
                                response_headers: None,
                                response_body: None,
                                response_body_omitted: None,
                                request_size_bytes: Some(20),
                                response_size_bytes: None,
                                timing: None,
                            },
                        },
                    ],
                },
            )
            .expect("ingest reveal batch");
        storage.flush().await.expect("flush");

        let revealed_log = manager
            .get_log_detail(&session_id, "evt-reveal-manager")
            .await
            .expect("log detail")
            .expect("stored");
        assert!(revealed_log.message.contains("raw-manager-password"));
        assert!(serde_json::to_string(&revealed_log)
            .expect("serialize")
            .contains("raw-manager-arg"));
        let revealed_network = manager
            .get_network_detail(&session_id, "req-reveal-manager")
            .await
            .expect("network detail")
            .expect("stored");
        let revealed_network_json =
            serde_json::to_string(&revealed_network).expect("serialize network");
        assert!(revealed_network_json.contains("raw-query"));
        assert!(revealed_network_json.contains("raw-body"));

        preferences.reveal_sensitive_values = false;
        manager
            .apply_preferences(&preferences)
            .await
            .expect("apply redacted preferences");
        assert!(!manager.core.capture_policy().reveal_sensitive_values);
        let masked_log = manager
            .get_log_detail(&session_id, "evt-reveal-manager")
            .await
            .expect("log detail")
            .expect("stored");
        let masked_log_json = serde_json::to_string(&masked_log).expect("serialize");
        assert!(!masked_log_json.contains("raw-manager-password"));
        assert!(!masked_log_json.contains("raw-manager-arg"));
        assert!(masked_log_json.contains("visible"));
        let masked_page = manager
            .query_logs(LogQuery {
                session_id: session_id.clone(),
                direction: PageDirection::Latest,
                cursor_id: None,
                limit: 10,
                level: None,
                source: None,
                search: None,
            })
            .await
            .expect("log page");
        assert!(!serde_json::to_string(&masked_page)
            .expect("serialize page")
            .contains("raw-manager-password"));
        let masked_network = manager
            .get_network_detail(&session_id, "req-reveal-manager")
            .await
            .expect("network detail")
            .expect("stored");
        let masked_network_json =
            serde_json::to_string(&masked_network).expect("serialize network");
        assert!(!masked_network_json.contains("raw-query"));
        assert!(!masked_network_json.contains("raw-body"));
        let masked_page = manager
            .query_network(NetworkQuery {
                direction: Default::default(),
                session_id: session_id.clone(),
                cursor_id: None,
                limit: 10,
                search: None,
                method: None,
                status_group: None,
                transport: None,
                sort_by: None,
                sort_dir: None,
            })
            .await
            .expect("network page");
        assert!(!serde_json::to_string(&masked_page)
            .expect("serialize network page")
            .contains("raw-query"));
        let masked_rows = manager
            .query_network_rows(&session_id, vec!["req-reveal-manager".to_string()])
            .await
            .expect("network rows");
        assert_eq!(masked_rows.len(), 1);
        assert!(!serde_json::to_string(&masked_rows)
            .expect("serialize network rows")
            .contains("raw-query"));
        let export = manager
            .export_session_logs(&session_id)
            .await
            .expect("export");
        assert!(!serde_json::to_string(&export)
            .expect("serialize export")
            .contains("raw-manager-password"));

        // Turning reveal back on restores stored raw data for display.
        preferences.reveal_sensitive_values = true;
        manager
            .apply_preferences(&preferences)
            .await
            .expect("apply reveal preferences again");
        let revealed_again = manager
            .get_log_detail(&session_id, "evt-reveal-manager")
            .await
            .expect("log detail")
            .expect("stored");
        assert!(revealed_again.message.contains("raw-manager-password"));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn surfaces_storage_initialization_errors_in_status() {
        let manager = ServerManager::with_storage(
            None,
            Some("Local log storage could not be opened in the app data directory.".to_string()),
        );
        let status = manager.status().await;
        let health = status.storage.expect("storage error health");
        assert!(!health.ok);
        assert!(health
            .error
            .as_deref()
            .unwrap_or_default()
            .contains("could not be opened"));
        assert!(manager.list_log_sessions(10).await.is_err());
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn exposes_network_commands_and_preservation_from_the_manager() {
        use reactocrown_protocol::{
            Capability, ClientMetadata, Event, EventBatchPayload, HttpMethod, NetworkBody,
            NetworkCompletePayload, NetworkStartPayload, NetworkTransport,
        };
        use reactocrown_storage::{NetworkQuery, NetworkRequestState, StorageConfig};

        let storage = Storage::open_in_memory(StorageConfig::default()).expect("storage");
        let manager = ServerManager::with_storage(Some(storage.clone()), None);
        let (session_id, _, _) = manager
            .core
            .register_session(
                ClientMetadata {
                    name: "@reactocrown/react-native".to_string(),
                    version: "0.1.0".to_string(),
                    platform: Some("android".to_string()),
                    device_name: Some("Pixel 8".to_string()),
                    device_id: Some("device-net".to_string()),
                    app_name: Some("ReactoCrown Playground".to_string()),
                    app_version: Some("0.1.0".to_string()),
                    os_version: Some("15".to_string()),
                    runtime_version: None,
                },
                vec![Capability::Logs, Capability::Network],
            )
            .expect("register");
        manager
            .core
            .handle_batch(
                &session_id,
                EventBatchPayload {
                    seq: 1,
                    dropped: 0,
                    events: vec![
                        Event::NetworkStart {
                            id: "evt-manager-net-1".to_string(),
                            timestamp: now_ms(),
                            payload: NetworkStartPayload {
                                request_id: "req-manager-1".to_string(),
                                method: HttpMethod::Get,
                                url: "http://127.0.0.1:7070/v1/tasks?token=manager-secret"
                                    .to_string(),
                                transport: NetworkTransport::Fetch,
                                request_headers: None,
                                request_body: None,
                                request_body_omitted: None,
                                request_size_bytes: None,
                            },
                        },
                        Event::NetworkComplete {
                            id: "evt-manager-net-2".to_string(),
                            timestamp: now_ms() + 20,
                            payload: NetworkCompletePayload {
                                request_id: "req-manager-1".to_string(),
                                status: 200,
                                status_text: Some("OK".to_string()),
                                duration_ms: 20,
                                response_headers: None,
                                response_body: Some(NetworkBody {
                                    value: serde_json::json!({ "ok": true, "token": "secret" }),
                                    bytes: Some(20),
                                    truncated: None,
                                }),
                                response_body_omitted: None,
                                request_size_bytes: None,
                                response_size_bytes: Some(20),
                                timing: None,
                            },
                        },
                    ],
                },
            )
            .expect("ingest network batch");
        storage.flush().await.expect("flush");

        let page = manager
            .query_network(NetworkQuery {
                direction: Default::default(),
                session_id: session_id.clone(),
                cursor_id: None,
                limit: 10,
                search: None,
                method: None,
                status_group: None,
                transport: None,
                sort_by: None,
                sort_dir: None,
            })
            .await
            .expect("network page");
        assert_eq!(page.rows.len(), 1);
        assert_eq!(page.rows[0].state, NetworkRequestState::Success);
        assert!(!page.rows[0].url.contains("manager-secret"));
        let detail = manager
            .get_network_detail(&session_id, "req-manager-1")
            .await
            .expect("network detail")
            .expect("stored detail");
        assert!(!serde_json::to_string(&detail)
            .expect("serialize detail")
            .contains("secret"));
        let exported = manager
            .export_session_network(&session_id)
            .await
            .expect("network export");
        assert_eq!(exported.format, "reactocrown.network.v1");
        assert_eq!(exported.requests.len(), 1);
        let health = manager.status().await.storage.expect("storage health");
        assert_eq!(health.network_requests_written, 1);

        assert!(manager.core.network_preservation_enabled());
        manager.set_network_preservation(false);
        assert!(!manager.core.network_preservation_enabled());
        let outcome = manager
            .core
            .handle_batch(
                &session_id,
                EventBatchPayload {
                    seq: 2,
                    dropped: 0,
                    events: vec![Event::NetworkStart {
                        id: "evt-manager-net-3".to_string(),
                        timestamp: now_ms() + 50,
                        payload: NetworkStartPayload {
                            request_id: "req-manager-2".to_string(),
                            method: HttpMethod::Post,
                            url: "http://127.0.0.1:7070/v1/tasks".to_string(),
                            transport: NetworkTransport::Xhr,
                            request_headers: None,
                            request_body: None,
                            request_body_omitted: None,
                            request_size_bytes: None,
                        },
                    }],
                },
            )
            .expect("skipped network batch");
        assert_eq!(outcome.rejected, 1);
        storage.flush().await.expect("flush skipped");
        let still = manager
            .query_network(NetworkQuery {
                direction: Default::default(),
                session_id: session_id.clone(),
                cursor_id: None,
                limit: 10,
                search: None,
                method: None,
                status_group: None,
                transport: None,
                sort_by: None,
                sort_dir: None,
            })
            .await
            .expect("still page");
        assert_eq!(still.rows.len(), 1);

        let cleared = manager
            .clear_session_network(&session_id)
            .await
            .expect("clear network");
        assert_eq!(cleared.cleared, 1);
    }
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn aliases_and_overview_are_exposed_through_the_manager() {
        use reactocrown_protocol::{
            Capability, ClientMetadata, Event, EventBatchPayload, LogEntryPayload, LogLevel,
        };
        use reactocrown_storage::StorageConfig;

        let storage = Storage::open_in_memory(StorageConfig::default()).expect("storage");
        let manager = ServerManager::with_storage(Some(storage.clone()), None);
        let (session_id, device, _) = manager
            .core
            .register_session(
                ClientMetadata {
                    name: "@reactocrown/react-native".to_string(),
                    version: "0.1.0".to_string(),
                    platform: Some("android".to_string()),
                    device_name: Some("Pixel 8".to_string()),
                    device_id: Some("manager-identity".to_string()),
                    app_name: Some("ReactoCrown Playground".to_string()),
                    app_version: Some("0.1.0".to_string()),
                    os_version: Some("15".to_string()),
                    runtime_version: None,
                },
                vec![Capability::Logs, Capability::Network],
            )
            .expect("register");
        assert_eq!(device.identity_key, "manager-identity");
        manager
            .core
            .handle_batch(
                &session_id,
                EventBatchPayload {
                    seq: 1,
                    dropped: 0,
                    events: vec![Event::LogEntry {
                        id: "evt-manager-overview".to_string(),
                        timestamp: now_ms(),
                        payload: LogEntryPayload {
                            level: LogLevel::Error,
                            message: "Manager overview error".to_string(),
                            source: Some("manager/test".to_string()),
                            args: None,
                            stack: None,
                        },
                    }],
                },
            )
            .expect("ingest overview log");
        storage.flush().await.expect("flush");

        let before = manager.status().await;
        let listed = before
            .devices
            .iter()
            .find(|device| device.device.session_id == session_id)
            .expect("device listed");
        assert!(listed.local_alias.is_none());

        let renamed = manager
            .set_device_alias("manager-identity", Some("Lab Phone".to_string()))
            .await
            .expect("rename");
        let alias = renamed
            .devices
            .iter()
            .find(|device| device.device.session_id == session_id)
            .and_then(|device| device.local_alias.clone());
        assert_eq!(alias.as_deref(), Some("Lab Phone"));
        storage.flush().await.expect("flush alias");

        let overview = manager
            .get_session_overview(&session_id)
            .await
            .expect("overview");
        assert_eq!(overview.log_total, 1);
        assert_eq!(overview.log_levels.error, 1);
        assert_eq!(overview.network_total, 0);
        assert_eq!(overview.recent_errors.len(), 1);
        assert_eq!(
            overview.recent_errors[0].message_preview,
            "Manager overview error"
        );
        assert_eq!(overview.session.device_alias.as_deref(), Some("Lab Phone"));

        manager
            .set_device_alias("manager-identity", Some("  ".to_string()))
            .await
            .expect("clear alias");
        let cleared = manager.status().await;
        assert!(cleared
            .devices
            .iter()
            .find(|device| device.device.session_id == session_id)
            .and_then(|device| device.local_alias.as_ref())
            .is_none());
        assert!(manager
            .set_device_alias("", Some("Invalid".to_string()))
            .await
            .is_err());
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn exposes_state_commands_and_rejects_edits_for_non_live_sessions() {
        use reactocrown_protocol::{
            ClientMetadata, Event, EventBatchPayload, StateSnapshotPayload,
        };
        use reactocrown_storage::StorageConfig;

        let storage = Storage::open_in_memory(StorageConfig::default()).expect("storage");
        let manager = ServerManager::with_storage(Some(storage.clone()), None);
        let (session_id, _, _) = manager
            .core
            .register_session(
                ClientMetadata {
                    name: "@reactocrown/react-native".to_string(),
                    version: "0.1.0".to_string(),
                    platform: Some("android".to_string()),
                    device_name: Some("State Pixel".to_string()),
                    device_id: Some("state-device".to_string()),
                    app_name: Some("State Playground".to_string()),
                    app_version: Some("0.1.0".to_string()),
                    os_version: Some("15".to_string()),
                    runtime_version: None,
                },
                vec![Capability::Logs, Capability::State],
            )
            .expect("register state session");
        manager
            .core
            .handle_batch(
                &session_id,
                EventBatchPayload {
                    seq: 1,
                    dropped: 0,
                    events: vec![Event::StateSnapshot {
                        id: "evt-manager-state-1".to_string(),
                        timestamp: now_ms(),
                        payload: StateSnapshotPayload {
                            store_id: "manager-store".to_string(),
                            name: "Manager Store".to_string(),
                            revision: 1,
                            snapshot: serde_json::json!({
                                "profile": { "displayName": "Manager", "password": "secret" }
                            }),
                            editable: true,
                            allowed_paths: Some(vec!["profile.displayName".to_string()]),
                            truncated: None,
                        },
                    }],
                },
            )
            .expect("ingest state snapshot");
        storage.flush().await.expect("flush state");

        let stores = manager
            .list_state_stores(&session_id)
            .await
            .expect("list state stores");
        assert_eq!(stores.len(), 1);
        assert_eq!(stores[0].store_id, "manager-store");
        let detail = manager
            .get_state_store_detail(&session_id, "manager-store")
            .await
            .expect("detail")
            .expect("stored state");
        assert_eq!(detail.snapshot["profile"]["password"], "[redacted]");

        // Validation failures are safe errors, never raw SQL/file access.
        assert!(manager
            .edit_state(
                &session_id,
                "manager-store",
                "profile.displayName",
                serde_json::json!({ "bad": true }),
                Some(1)
            )
            .await
            .is_err());
        assert!(manager
            .edit_state(
                &session_id,
                "manager-store",
                "bad
path",
                serde_json::json!("x"),
                Some(1)
            )
            .await
            .is_err());
        // No embedded server is running here, so live-only actions fail visibly.
        assert!(manager
            .request_state_resync(&session_id, Some("manager-store".to_string()))
            .await
            .is_err());
        assert!(manager
            .edit_state(
                &session_id,
                "manager-store",
                "profile.displayName",
                serde_json::json!("New"),
                Some(1)
            )
            .await
            .is_err());

        let (logs_only, _, _) = manager
            .core
            .register_session(
                ClientMetadata {
                    name: "@reactocrown/react-native".to_string(),
                    version: "0.1.0".to_string(),
                    platform: Some("android".to_string()),
                    device_name: Some("Logs Pixel".to_string()),
                    device_id: Some("state-device-logs-only".to_string()),
                    app_name: Some("Logs Playground".to_string()),
                    app_version: Some("0.1.0".to_string()),
                    os_version: Some("15".to_string()),
                    runtime_version: None,
                },
                vec![Capability::Logs],
            )
            .expect("register logs-only session");
        let error = manager
            .request_state_resync(&logs_only, None)
            .await
            .expect_err("capability check");
        assert!(error.contains("state inspection capability"));
    }
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn exposes_storage_inspector_commands_and_rejects_unsafe_operations() {
        use reactocrown_protocol::{
            ClientMetadata, Event, EventBatchPayload, StorageAdapter, StorageProviderPayload,
            StorageValueType, StorageWritableType,
        };
        use reactocrown_storage::StorageConfig;

        let storage = Storage::open_in_memory(StorageConfig::default()).expect("storage");
        let manager = ServerManager::with_storage(Some(storage.clone()), None);
        let (session_id, _, _) = manager
            .core
            .register_session(
                ClientMetadata {
                    name: "@reactocrown/react-native".to_string(),
                    version: "0.1.0".to_string(),
                    platform: Some("android".to_string()),
                    device_name: Some("Storage Pixel".to_string()),
                    device_id: Some("storage-device".to_string()),
                    app_name: Some("Storage Playground".to_string()),
                    app_version: Some("0.1.0".to_string()),
                    os_version: Some("15".to_string()),
                    runtime_version: None,
                },
                vec![Capability::Logs, Capability::Storage],
            )
            .expect("register storage session");
        manager
            .core
            .handle_batch(
                &session_id,
                EventBatchPayload {
                    seq: 1,
                    dropped: 0,
                    events: vec![Event::StorageProvider {
                        id: "evt-manager-storage-1".to_string(),
                        timestamp: now_ms(),
                        payload: StorageProviderPayload {
                            provider_id: "playground-mmkv".to_string(),
                            name: "Playground MMKV".to_string(),
                            adapter: StorageAdapter::Mmkv,
                            readable_types: vec![
                                StorageValueType::String,
                                StorageValueType::Number,
                            ],
                            writable_types: vec![StorageWritableType::String],
                            mutations_enabled: true,
                            allowed_keys: vec!["playground.note".to_string()],
                            can_add: false,
                            can_edit: true,
                            can_delete: false,
                            can_clear: false,
                        },
                    }],
                },
            )
            .expect("ingest storage provider");
        storage.flush().await.expect("flush storage provider");

        let providers = manager
            .list_storage_providers(&session_id)
            .await
            .expect("list providers");
        assert_eq!(providers.len(), 1);
        assert_eq!(providers[0].provider_id, "playground-mmkv");
        assert!(providers[0].mutations_enabled);
        assert!(!providers[0].can_add);

        let page = manager
            .query_storage_keys(reactocrown_storage::StorageKeyQuery {
                session_id: session_id.clone(),
                provider_id: "playground-mmkv".to_string(),
                search: None,
                offset: Some(0),
                limit: Some(25),
            })
            .await
            .expect("query keys")
            .expect("persisted page");
        assert_eq!(page.keys.len(), 0);
        assert_eq!(page.total_keys, 0);

        let exported = manager
            .export_session_storage(&session_id)
            .await
            .expect("export storage");
        assert_eq!(exported.format, "reactocrown.storage.v1");
        assert_eq!(exported.providers.len(), 1);

        // No embedded server is running here, so live-only storage actions fail visibly.
        assert!(manager
            .refresh_storage_keys(&session_id, "playground-mmkv", None, None, None)
            .await
            .is_err());
        assert!(manager
            .fetch_storage_value(&session_id, "playground-mmkv", "playground.note")
            .await
            .is_err());
        let error = manager
            .mutate_storage(
                &session_id,
                "playground-mmkv",
                "edit",
                Some("playground.note"),
                Some(&"string".to_string()),
                Some(&serde_json::json!("Updated")),
            )
            .await
            .expect_err("no server running");
        assert!(error.contains("not running"));

        // Mutations reject invalid identifiers, operations and type/value mismatches.
        assert!(manager
            .mutate_storage(
                &session_id,
                "../bad",
                "edit",
                Some("playground.note"),
                Some(&"string".to_string()),
                Some(&serde_json::json!("Updated")),
            )
            .await
            .is_err());
        assert!(manager
            .mutate_storage(&session_id, "playground-mmkv", "list", None, None, None,)
            .await
            .is_err());
        assert!(manager
            .mutate_storage(
                &session_id,
                "playground-mmkv",
                "edit",
                Some("playground.note"),
                Some(&"number".to_string()),
                Some(&serde_json::json!("not-a-number")),
            )
            .await
            .is_err());
        assert!(manager
            .mutate_storage(
                &session_id,
                "playground-mmkv",
                "edit",
                Some("bad\nkey"),
                Some(&"string".to_string()),
                Some(&serde_json::json!("Updated")),
            )
            .await
            .is_err());
        assert!(manager
            .query_storage_keys(reactocrown_storage::StorageKeyQuery {
                session_id: session_id.clone(),
                provider_id: "bad provider id!".to_string(),
                search: None,
                offset: None,
                limit: None,
            })
            .await
            .is_err());

        // Sessions without the storage capability are gated before any request.
        let (logs_only, _, _) = manager
            .core
            .register_session(
                ClientMetadata {
                    name: "@reactocrown/react-native".to_string(),
                    version: "0.1.0".to_string(),
                    platform: Some("android".to_string()),
                    device_name: Some("Logs Pixel".to_string()),
                    device_id: Some("storage-logs-only".to_string()),
                    app_name: Some("Logs Playground".to_string()),
                    app_version: Some("0.1.0".to_string()),
                    os_version: Some("15".to_string()),
                    runtime_version: None,
                },
                vec![Capability::Logs],
            )
            .expect("register logs-only session");
        let error = manager
            .refresh_storage_keys(&logs_only, "playground-mmkv", None, None, None)
            .await
            .expect_err("storage capability check");
        assert!(error.contains("storage inspection capability"));
    }
}
