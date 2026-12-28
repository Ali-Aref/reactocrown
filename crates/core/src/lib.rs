//! Framework-independent ReactoCrown core.
//!
//! Owns the pairing credential, connected/disconnected device records, bounded
//! live log preview and event de-duplication. The server crate handles sockets
//! and validation; the Tauri crate adapts this core to desktop IPC. Keeping the
//! core free of Tauri makes it testable without a desktop window.

use std::collections::{HashMap, HashSet, VecDeque};
use std::fmt;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use reactocrown_protocol::{
    Capability, CapturePolicyPayload, ClientMetadata, Event, EventBatchPayload, LogEntryPayload,
    LogLevel, NavigationNavigatorType, NavigationNodeKind, RejectionCode, StateChangeKind,
    MAX_CONNECTIONS,
};
use reactocrown_storage::{
    sanitize_captured_command_registry, sanitize_captured_log, sanitize_captured_navigation_event,
    sanitize_captured_network_cancel, sanitize_captured_network_complete,
    sanitize_captured_network_failure, sanitize_captured_network_start,
    sanitize_captured_network_websocket_start, sanitize_captured_query_event,
    sanitize_captured_state_event, sanitize_captured_storage_provider, sanitize_command_execution,
    CapturedCommandRegistry, CapturedLog, CapturedMutationMetadata, CapturedNavigationAction,
    CapturedNavigationEvent, CapturedNavigationIntegration, CapturedNavigationNode,
    CapturedNavigationState, CapturedNetworkCancel, CapturedNetworkComplete, CapturedNetworkEvent,
    CapturedNetworkFailure, CapturedNetworkStart, CapturedNetworkWebSocketEnd,
    CapturedNetworkWebSocketOpen, CapturedNetworkWebSocketStart, CapturedQueryEvent,
    CapturedQueryIntegration, CapturedQueryMetadata, CapturedQueryRemoved, CapturedStateChange,
    CapturedStateEvent, CapturedStateSnapshot, CapturedStateUpdate, CapturedStorageProvider,
    CommandExecutionRecord, SessionMetadata, Storage, StorageConfig, StorageHealth,
};
use serde::{Deserialize, Serialize};
use thiserror::Error;
use tokio::sync::broadcast;

/// Bounded live preview kept in memory. Full persistence arrives in Sprint 03.
pub const PREVIEW_CAPACITY: usize = 200;
/// Maximum characters kept per preview log message.
pub const PREVIEW_MESSAGE_CHARS: usize = 2048;
/// Maximum retained device records (connected plus disconnected history).
pub const MAX_DEVICE_RECORDS: usize = 32;
/// Maximum revoked device identities retained for the current desktop run.
pub const MAX_REVOKED_IDENTITIES: usize = 128;
/// Maximum remembered event IDs per session for duplicate detection.
pub const MAX_SEEN_EVENT_IDS: usize = 2048;
/// Default pairing credential lifetime.
pub const DEFAULT_PAIRING_TTL_MS: u64 = 8 * 60 * 60 * 1000;
/// Broadcast channel capacity for live updates.
pub const EVENT_CHANNEL_CAPACITY: usize = 256;

#[derive(Debug, Error, Clone, PartialEq, Eq)]
pub enum CoreError {
    #[error("Session is not connected.")]
    UnknownSession,
    #[error("Server has reached the maximum number of connected devices.")]
    TooManyConnections,
    #[error("Device revocation limit reached for this desktop run.")]
    RevocationLimitReached,
    #[error("The saved session is still connected. Retry after it disconnects.")]
    SessionAlreadyConnected,
    #[error("Local storage could not open the saved session.")]
    SessionStorageUnavailable,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DeviceStatus {
    Connected,
    Disconnected,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairingInfo {
    pub token: String,
    pub expires_at_ms: u64,
}

impl fmt::Display for PairingInfo {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            formatter,
            "PairingInfo {{ expires_at_ms: {} }}",
            self.expires_at_ms
        )
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceSnapshot {
    pub session_id: String,
    /// Stable identity derived from client metadata (`deviceId`, else
    /// `deviceName|platform`, else `client.name|platform`). Reconnects keep the
    /// identity key while each connection gets a fresh session ID.
    pub identity_key: String,
    pub name: String,
    pub client_name: String,
    pub client_version: String,
    pub platform: Option<String>,
    pub device_name: Option<String>,
    pub device_id: Option<String>,
    pub app_name: Option<String>,
    pub app_version: Option<String>,
    pub os_version: Option<String>,
    pub runtime_version: Option<String>,
    pub capabilities: Vec<Capability>,
    pub status: DeviceStatus,
    pub connected_at_ms: u64,
    pub disconnected_at_ms: Option<u64>,
    pub last_activity_at_ms: u64,
    pub events_received: u64,
    pub dropped_reported: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LogPreview {
    pub id: String,
    pub session_id: String,
    pub device_name: String,
    pub app_name: Option<String>,
    pub timestamp: u64,
    pub received_at: u64,
    pub level: LogLevel,
    pub message: String,
    pub source: Option<String>,
    pub truncated: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HandshakeFailure {
    pub code: RejectionCode,
    pub message: String,
    pub at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectingClient {
    pub client_name: String,
    pub started_at_ms: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub identity_key: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CoreSnapshot {
    pub devices: Vec<DeviceSnapshot>,
    pub recent_logs: Vec<LogPreview>,
    pub connected_devices: usize,
    pub total_events: u64,
    pub total_dropped: u64,
    pub handshake_attempts: u64,
    pub handshake_failures: u64,
    pub last_failure: Option<HandshakeFailure>,
    pub connecting: Option<ConnectingClient>,
    pub last_event_at_ms: Option<u64>,
    pub storage_health: Option<StorageHealth>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum CoreEvent {
    Log(LogPreview),
    Network,
    State,
    Storage,
    Query,
    Navigation,
    Commands,
    DeviceUpdated(DeviceSnapshot),
    StatusChanged,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BatchOutcome {
    pub seq: u64,
    pub accepted: usize,
    pub rejected: usize,
    pub duplicates: usize,
    pub dropped: u64,
}

#[derive(Debug, Clone)]
pub struct PairingRejection {
    pub code: RejectionCode,
    pub message: String,
}

struct PairingState {
    token: String,
    expires_at_ms: u64,
}

struct SessionState {
    seen_ids: VecDeque<String>,
    seen_set: HashSet<String>,
    excluded_requests: VecDeque<String>,
    excluded_request_set: HashSet<String>,
}

#[derive(Debug, Clone)]
pub struct CommandExecutionInput {
    pub session_id: String,
    pub request_id: String,
    pub command_id: String,
    pub command_name: String,
    pub params: serde_json::Value,
    pub status: String,
    pub result: Option<serde_json::Value>,
    pub result_truncated: bool,
    pub error: Option<String>,
    pub duration_ms: Option<u64>,
    pub started_at_ms: u64,
    pub executed_at_ms: u64,
}

struct State {
    pairing: PairingState,
    pairing_ttl_ms: u64,
    devices: Vec<DeviceSnapshot>,
    sessions: HashMap<String, SessionState>,
    session_commands: HashMap<String, HashSet<String>>,
    recent_logs: VecDeque<LogPreview>,
    started_at_ms: u64,
    total_events: u64,
    total_dropped: u64,
    handshake_attempts: u64,
    handshake_failures: u64,
    last_failure: Option<HandshakeFailure>,
    connecting: Option<ConnectingClient>,
    last_event_at_ms: Option<u64>,
    revoked_identities: HashSet<String>,
}

fn normalize_endpoint_list(values: Vec<String>, max_chars: usize) -> Vec<String> {
    let mut result: Vec<String> = Vec::new();
    for raw in values {
        let cleaned = raw.trim();
        if cleaned.is_empty()
            || cleaned.chars().count() > max_chars
            || cleaned.chars().any(char::is_control)
        {
            continue;
        }
        if !result.iter().any(|item| item == cleaned) {
            result.push(cleaned.to_string());
        }
        if result.len() >= 32 {
            break;
        }
    }
    result
}

pub struct Core {
    inner: Mutex<State>,
    session_lifecycle: tokio::sync::Mutex<()>,
    events: broadcast::Sender<CoreEvent>,
    storage: Option<Storage>,
    network_preservation: AtomicBool,
    excluded_endpoints: Mutex<Vec<String>>,
    capture_policy: Mutex<CapturePolicyPayload>,
    storage_config: Mutex<StorageConfig>,
}

impl fmt::Debug for Core {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("Core")
            .field("storage_attached", &self.storage.is_some())
            .finish()
    }
}

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(1)
        .max(1)
}

fn new_pairing_token() -> String {
    format!("rc_{}", uuid::Uuid::new_v4().simple())
}

fn new_session_id() -> String {
    format!("sess_{}", uuid::Uuid::new_v4().simple())
}

fn truncate_chars(value: &str, max: usize) -> (String, bool) {
    let count = value.chars().count();
    if count <= max {
        return (value.to_string(), false);
    }
    (value.chars().take(max).collect(), true)
}

/// Stable local device identity shared with `crates/storage` session metadata.
/// Values are bounded and derived only from bounded handshake metadata.
pub fn device_identity_key(metadata: &ClientMetadata) -> String {
    let device_id = metadata
        .device_id
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty());
    let device_name = metadata
        .device_name
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty());
    let platform = metadata.platform.as_deref().map(str::trim).unwrap_or("");
    let raw = match (device_id, device_name) {
        (Some(id), _) => id.to_string(),
        (None, Some(name)) => format!("{name}|{platform}"),
        (None, None) => format!("{}|{}", metadata.name.trim(), platform),
    };
    truncate_chars(&raw, 256).0
}

impl Core {
    pub fn new() -> Self {
        Self::with_storage_and_ttl(None, Duration::from_millis(DEFAULT_PAIRING_TTL_MS))
    }

    pub fn with_pairing_ttl(ttl: Duration) -> Self {
        Self::with_storage_and_ttl(None, ttl)
    }

    pub fn with_storage(storage: Storage) -> Self {
        Self::with_storage_and_ttl(Some(storage), Duration::from_millis(DEFAULT_PAIRING_TTL_MS))
    }

    pub fn with_storage_and_ttl(storage: Option<Storage>, ttl: Duration) -> Self {
        let now = now_ms();
        let ttl_ms = u64::try_from(ttl.as_millis())
            .unwrap_or(DEFAULT_PAIRING_TTL_MS)
            .max(1);
        let (events, _) = broadcast::channel(EVENT_CHANNEL_CAPACITY);
        Self {
            inner: Mutex::new(State {
                pairing: PairingState {
                    token: new_pairing_token(),
                    expires_at_ms: now.saturating_add(ttl_ms),
                },
                pairing_ttl_ms: ttl_ms,
                devices: Vec::new(),
                sessions: HashMap::new(),
                session_commands: HashMap::new(),
                recent_logs: VecDeque::with_capacity(PREVIEW_CAPACITY),
                started_at_ms: now,
                total_events: 0,
                total_dropped: 0,
                handshake_attempts: 0,
                handshake_failures: 0,
                last_failure: None,
                connecting: None,
                last_event_at_ms: None,
                revoked_identities: HashSet::new(),
            }),
            session_lifecycle: tokio::sync::Mutex::new(()),
            events,
            storage,
            network_preservation: AtomicBool::new(true),
            excluded_endpoints: Mutex::new(Vec::new()),
            capture_policy: Mutex::new(CapturePolicyPayload::default()),
            storage_config: Mutex::new(StorageConfig::default()),
        }
    }

    pub fn set_storage_config(&self, config: StorageConfig) {
        if let Ok(mut current) = self.storage_config.lock() {
            *current = config;
        }
    }

    pub fn storage_config(&self) -> StorageConfig {
        self.storage_config
            .lock()
            .map(|config| config.clone())
            .unwrap_or_default()
    }

    pub fn set_excluded_endpoints(&self, endpoints: Vec<String>) {
        let normalized = normalize_endpoint_list(endpoints, 256);
        if let Ok(mut current) = self.excluded_endpoints.lock() {
            *current = normalized;
        }
    }

    pub fn excluded_endpoints(&self) -> Vec<String> {
        self.excluded_endpoints
            .lock()
            .map(|endpoints| endpoints.clone())
            .unwrap_or_default()
    }

    pub fn set_capture_policy(&self, policy: CapturePolicyPayload) {
        if let Ok(mut current) = self.capture_policy.lock() {
            *current = policy;
        }
        let _ = self.events.send(CoreEvent::StatusChanged);
    }

    pub fn capture_policy(&self) -> CapturePolicyPayload {
        self.capture_policy
            .lock()
            .map(|policy| policy.clone())
            .unwrap_or_default()
    }

    pub fn set_pairing_ttl(&self, ttl: Duration) {
        let ttl_ms = u64::try_from(ttl.as_millis())
            .unwrap_or(DEFAULT_PAIRING_TTL_MS)
            .clamp(60_000, 24 * 60 * 60 * 1000);
        let mut state = self.inner.lock().expect("core state lock");
        state.pairing_ttl_ms = ttl_ms;
        let now = now_ms();
        let max_expiry = now.saturating_add(ttl_ms);
        if state.pairing.expires_at_ms > max_expiry {
            state.pairing.expires_at_ms = max_expiry;
        }
    }

    /// Revokes a device identity and returns any live session IDs that must be
    /// disconnected. Revoked identities are rejected on future handshakes until
    /// explicitly restored/re-authorized in the desktop app.
    pub fn revoke_identity(&self, identity_key: &str) -> Result<Vec<String>, CoreError> {
        let revoked = identity_key.trim();
        if revoked.is_empty()
            || revoked.chars().count() > 256
            || revoked.chars().any(char::is_control)
        {
            return Ok(Vec::new());
        }
        let mut state = self.inner.lock().expect("core state lock");
        if !state.revoked_identities.contains(revoked) {
            if state.revoked_identities.len() >= MAX_REVOKED_IDENTITIES {
                return Err(CoreError::RevocationLimitReached);
            }
            state.revoked_identities.insert(revoked.to_string());
        }
        let sessions: Vec<String> = state
            .devices
            .iter()
            .filter(|device| {
                device.identity_key == revoked && device.status == DeviceStatus::Connected
            })
            .map(|device| device.session_id.clone())
            .collect();
        drop(state);
        let _ = self.events.send(CoreEvent::StatusChanged);
        Ok(sessions)
    }

    pub fn restore_identity(&self, identity_key: &str) {
        let revoked = identity_key.trim();
        if let Ok(mut state) = self.inner.lock() {
            if state.revoked_identities.remove(revoked) {
                drop(state);
                let _ = self.events.send(CoreEvent::StatusChanged);
            }
        }
    }

    pub fn is_identity_revoked(&self, identity_key: &str) -> bool {
        self.inner
            .lock()
            .map(|state| state.revoked_identities.contains(identity_key.trim()))
            .unwrap_or(false)
    }

    pub fn revoked_identities(&self) -> Vec<String> {
        let mut values: Vec<String> = self
            .inner
            .lock()
            .map(|state| state.revoked_identities.iter().cloned().collect())
            .unwrap_or_default();
        values.sort();
        values
    }

    pub fn connected_sessions_for_identity(&self, identity_key: &str) -> Vec<String> {
        self.inner
            .lock()
            .map(|state| {
                state
                    .devices
                    .iter()
                    .filter(|device| {
                        device.identity_key == identity_key
                            && device.status == DeviceStatus::Connected
                    })
                    .map(|device| device.session_id.clone())
                    .collect()
            })
            .unwrap_or_default()
    }

    /// Controls whether newly received network events are persisted. Existing
    /// captured requests are not deleted when preservation is turned off;
    /// active WebSocket rows are marked interrupted because their transitions
    /// are no longer accepted.
    pub fn set_network_preservation(&self, enabled: bool) {
        let was_enabled = self.network_preservation.swap(enabled, Ordering::SeqCst);
        if was_enabled && !enabled {
            if let Some(storage) = &self.storage {
                storage.interrupt_live_websockets(now_ms());
                let _ = self.events.send(CoreEvent::Network);
            }
        }
    }

    pub fn network_preservation_enabled(&self) -> bool {
        self.network_preservation.load(Ordering::SeqCst)
    }

    /// Test-harness constructor that uses a fixed pairing credential. The
    /// desktop app always uses the randomly generated per-run credential.
    pub fn with_pairing_token(token: impl Into<String>, ttl: Duration) -> Self {
        let core = Self::with_storage_and_ttl(None, ttl);
        {
            let mut state = core.inner.lock().expect("core state lock");
            state.pairing.token = token.into();
        }
        core
    }

    pub fn storage_health(&self) -> Option<StorageHealth> {
        self.storage.as_ref().map(Storage::health)
    }

    pub fn subscribe(&self) -> broadcast::Receiver<CoreEvent> {
        self.events.subscribe()
    }

    pub fn started_at_ms(&self) -> u64 {
        self.inner.lock().expect("core state lock").started_at_ms
    }

    pub fn pairing_info(&self) -> PairingInfo {
        let state = self.inner.lock().expect("core state lock");
        PairingInfo {
            token: state.pairing.token.clone(),
            expires_at_ms: state.pairing.expires_at_ms,
        }
    }

    pub fn rotate_pairing_token(&self, ttl: Option<Duration>) -> PairingInfo {
        let mut state = self.inner.lock().expect("core state lock");
        let now = now_ms();
        let ttl_ms = ttl
            .and_then(|duration| u64::try_from(duration.as_millis()).ok())
            .unwrap_or(state.pairing_ttl_ms)
            .max(1);
        state.pairing_ttl_ms = ttl_ms;
        state.pairing = PairingState {
            token: new_pairing_token(),
            expires_at_ms: now.saturating_add(ttl_ms),
        };
        drop(state);
        let _ = self.events.send(CoreEvent::StatusChanged);
        self.pairing_info()
    }

    fn constant_time_eq(left: &str, right: &str) -> bool {
        let left_bytes = left.as_bytes();
        let right_bytes = right.as_bytes();
        let mut diff = left_bytes.len() ^ right_bytes.len();
        let max_len = left_bytes.len().max(right_bytes.len());
        for index in 0..max_len {
            let a = left_bytes.get(index).copied().unwrap_or(0);
            let b = right_bytes.get(index).copied().unwrap_or(0);
            diff |= usize::from(a ^ b);
        }
        diff == 0
    }

    /// Checks the pairing credential. The token is compared in constant time
    /// and never included in the returned error.
    pub fn authorize_pairing(&self, candidate: &str) -> Result<(), PairingRejection> {
        let state = self.inner.lock().expect("core state lock");
        let now = now_ms();
        if now >= state.pairing.expires_at_ms {
            return Err(PairingRejection {
                code: RejectionCode::Unauthorized,
                message:
                    "Pairing credential has expired. Generate a new credential in ReactoCrown."
                        .to_string(),
            });
        }
        if candidate.is_empty() || !Self::constant_time_eq(candidate, &state.pairing.token) {
            return Err(PairingRejection {
                code: RejectionCode::Unauthorized,
                message: "Pairing credential was rejected.".to_string(),
            });
        }
        Ok(())
    }

    /// Counts a handshake attempt as soon as a WebSocket upgrade reaches the
    /// handshake stage.
    pub fn begin_handshake(&self) {
        let mut state = self.inner.lock().expect("core state lock");
        state.handshake_attempts = state.handshake_attempts.saturating_add(1);
        drop(state);
        let _ = self.events.send(CoreEvent::StatusChanged);
    }

    /// Marks a validated hello as connecting while authorization is checked.
    pub fn set_connecting_client(&self, client_name: String) {
        let mut state = self.inner.lock().expect("core state lock");
        state.connecting = Some(ConnectingClient {
            client_name: truncate_chars(&client_name, 64).0,
            started_at_ms: now_ms(),
            identity_key: None,
        });
        drop(state);
        let _ = self.events.send(CoreEvent::StatusChanged);
    }

    /// Marks a validated hello as connecting while preserving the device
    /// identity so the desktop can show a truthful "reconnecting" indicator.
    pub fn set_connecting_metadata(&self, metadata: &ClientMetadata) {
        let mut state = self.inner.lock().expect("core state lock");
        state.connecting = Some(ConnectingClient {
            client_name: truncate_chars(&metadata.name, 64).0,
            started_at_ms: now_ms(),
            identity_key: Some(device_identity_key(metadata)),
        });
        drop(state);
        let _ = self.events.send(CoreEvent::StatusChanged);
    }

    pub fn reject_handshake(&self, code: RejectionCode, message: &str) {
        let mut state = self.inner.lock().expect("core state lock");
        let (safe_message, _) = truncate_chars(message, 512);
        state.handshake_failures = state.handshake_failures.saturating_add(1);
        state.last_failure = Some(HandshakeFailure {
            code,
            message: safe_message,
            at_ms: now_ms(),
        });
        state.connecting = None;
        drop(state);
        let _ = self.events.send(CoreEvent::StatusChanged);
    }

    pub fn clear_connecting(&self) {
        let mut state = self.inner.lock().expect("core state lock");
        if state.connecting.take().is_some() {
            drop(state);
            let _ = self.events.send(CoreEvent::StatusChanged);
        }
    }

    pub async fn lock_session_lifecycle(&self) -> tokio::sync::MutexGuard<'_, ()> {
        self.session_lifecycle.lock().await
    }

    pub async fn register_connection(
        &self,
        metadata: ClientMetadata,
        capabilities: Vec<Capability>,
        resume_token: Option<String>,
    ) -> Result<(String, bool, Option<String>), CoreError> {
        use sha2::{Digest, Sha256};

        let Some(token) = resume_token else {
            let (id, _, _) = self.register_session(metadata, capabilities)?;
            return Ok((id, false, None));
        };
        let storage = self
            .storage
            .as_ref()
            .ok_or(CoreError::SessionStorageUnavailable)?;
        let token_hash = Sha256::digest(token.as_bytes()).to_vec();
        let saved_id = if token == "new" {
            None
        } else {
            storage
                .find_resumable_session(token_hash.clone())
                .await
                .map_err(|_| CoreError::SessionStorageUnavailable)?
        };
        let resumed = saved_id.is_some();
        let (session_id, token, token_hash) = match saved_id {
            Some(id) => (id, token, token_hash),
            None => {
                let token = format!("rs_{}", uuid::Uuid::new_v4().simple());
                let hash = Sha256::digest(token.as_bytes()).to_vec();
                (new_session_id(), token, hash)
            }
        };
        let (device, _) = self.register_device(session_id.clone(), metadata, capabilities)?;
        if storage
            .save_resumable_session(device_session_metadata(&device), token_hash)
            .await
            .is_err()
        {
            self.disconnect_session(&session_id);
            return Err(CoreError::SessionStorageUnavailable);
        }
        self.notify_registered(&device);
        Ok((session_id, resumed, Some(token)))
    }

    pub fn register_session(
        &self,
        metadata: ClientMetadata,
        capabilities: Vec<Capability>,
    ) -> Result<(String, DeviceSnapshot, u64), CoreError> {
        let session_id = new_session_id();
        let (device, started_at_ms) =
            self.register_device(session_id.clone(), metadata, capabilities)?;
        if let Some(storage) = &self.storage {
            storage.upsert_session(device_session_metadata(&device));
        }
        self.notify_registered(&device);
        Ok((session_id, device, started_at_ms))
    }

    fn register_device(
        &self,
        session_id: String,
        metadata: ClientMetadata,
        capabilities: Vec<Capability>,
    ) -> Result<(DeviceSnapshot, u64), CoreError> {
        let mut state = self.inner.lock().expect("core state lock");
        let connected = state
            .devices
            .iter()
            .filter(|device| device.status == DeviceStatus::Connected)
            .count();
        if connected >= MAX_CONNECTIONS {
            return Err(CoreError::TooManyConnections);
        }
        if let Some(index) = state
            .devices
            .iter()
            .position(|device| device.session_id == session_id)
        {
            if state.devices[index].status == DeviceStatus::Connected {
                return Err(CoreError::SessionAlreadyConnected);
            }
            state.devices.remove(index);
        }
        let now = now_ms();
        let identity_key = device_identity_key(&metadata);
        let display_name = metadata
            .device_name
            .clone()
            .filter(|name| !name.trim().is_empty())
            .unwrap_or_else(|| metadata.client_app_label());
        let device = DeviceSnapshot {
            session_id: session_id.clone(),
            identity_key,
            name: display_name,
            client_name: metadata.name,
            client_version: metadata.version,
            platform: metadata.platform,
            device_name: metadata.device_name,
            device_id: metadata.device_id,
            app_name: metadata.app_name,
            app_version: metadata.app_version,
            os_version: metadata.os_version,
            runtime_version: metadata.runtime_version,
            capabilities,
            status: DeviceStatus::Connected,
            connected_at_ms: now,
            disconnected_at_ms: None,
            last_activity_at_ms: now,
            events_received: 0,
            dropped_reported: 0,
        };
        // Bound retained device history: drop oldest disconnected records first.
        while state.devices.len() >= MAX_DEVICE_RECORDS {
            if let Some(index) = state
                .devices
                .iter()
                .position(|item| item.status == DeviceStatus::Disconnected)
            {
                state.devices.remove(index);
            } else {
                break;
            }
        }
        state.devices.push(device.clone());
        state.sessions.insert(
            session_id.clone(),
            SessionState {
                seen_ids: VecDeque::new(),
                seen_set: HashSet::new(),
                excluded_requests: VecDeque::new(),
                excluded_request_set: HashSet::new(),
            },
        );
        state.connecting = None;
        state.last_failure = None;
        Ok((device, state.started_at_ms))
    }

    fn notify_registered(&self, device: &DeviceSnapshot) {
        let _ = self.events.send(CoreEvent::DeviceUpdated(device.clone()));
        let _ = self.events.send(CoreEvent::StatusChanged);
    }

    pub fn is_session_connected(&self, session_id: &str) -> bool {
        let state = self.inner.lock().expect("core state lock");
        state.devices.iter().any(|device| {
            device.session_id == session_id && device.status == DeviceStatus::Connected
        })
    }

    pub fn session_has_capability(&self, session_id: &str, capability: Capability) -> bool {
        let state = self.inner.lock().expect("core state lock");
        state.devices.iter().any(|device| {
            device.session_id == session_id
                && device.status == DeviceStatus::Connected
                && device.capabilities.contains(&capability)
        })
    }

    pub fn touch_session(&self, session_id: &str) {
        let mut state = self.inner.lock().expect("core state lock");
        if let Some(device) = state
            .devices
            .iter_mut()
            .find(|device| device.session_id == session_id)
        {
            device.last_activity_at_ms = now_ms();
        }
    }

    pub fn disconnect_session(&self, session_id: &str) -> Option<DeviceSnapshot> {
        let mut state = self.inner.lock().expect("core state lock");
        state.sessions.remove(session_id);
        state.session_commands.remove(session_id);
        let disconnected_at_ms = now_ms();
        let updated = if let Some(device) = state
            .devices
            .iter_mut()
            .find(|device| device.session_id == session_id)
        {
            if device.status == DeviceStatus::Disconnected {
                None
            } else {
                device.status = DeviceStatus::Disconnected;
                device.disconnected_at_ms = Some(disconnected_at_ms);
                Some(device.clone())
            }
        } else {
            None
        };
        if updated.is_some() {
            if let Some(storage) = &self.storage {
                storage.end_session(session_id, disconnected_at_ms);
            }
        }
        drop(state);
        if let Some(device) = updated {
            let _ = self.events.send(CoreEvent::DeviceUpdated(device.clone()));
            let _ = self.events.send(CoreEvent::StatusChanged);
            Some(device)
        } else {
            None
        }
    }

    pub fn disconnect_all(&self) {
        let sessions: Vec<String> = {
            let state = self.inner.lock().expect("core state lock");
            state
                .devices
                .iter()
                .filter(|device| device.status == DeviceStatus::Connected)
                .map(|device| device.session_id.clone())
                .collect()
        };
        for session_id in sessions {
            self.disconnect_session(&session_id);
        }
    }

    pub fn forget_disconnected_session(&self, session_id: &str) {
        let mut state = self.inner.lock().expect("core state lock");
        state.devices.retain(|device| {
            device.session_id != session_id || device.status == DeviceStatus::Connected
        });
        state.recent_logs.retain(|log| log.session_id != session_id);
    }

    /// Removes disconnected device history while preserving any live sessions.
    /// Used after explicit local-data deletion to avoid stale device metadata.
    pub fn clear_disconnected_devices(&self) {
        let mut state = self.inner.lock().expect("core state lock");
        let before = state.devices.len();
        state
            .devices
            .retain(|device| device.status == DeviceStatus::Connected);
        let changed = state.devices.len() != before;
        drop(state);
        if changed {
            let _ = self.events.send(CoreEvent::StatusChanged);
        }
    }

    pub fn is_command_registered(&self, session_id: &str, command_id: &str) -> bool {
        let state = self.inner.lock().expect("core state lock");
        let connected = state.devices.iter().any(|device| {
            device.session_id == session_id
                && device.status == DeviceStatus::Connected
                && device.capabilities.contains(&Capability::Commands)
        });
        connected
            && state
                .session_commands
                .get(session_id)
                .is_some_and(|commands| commands.contains(command_id))
    }

    pub fn record_command_execution(&self, input: CommandExecutionInput) {
        {
            let state = self.inner.lock().expect("core state lock");
            if !state
                .devices
                .iter()
                .any(|device| device.session_id == input.session_id)
            {
                return;
            }
        }
        let mut record = CommandExecutionRecord {
            session_id: input.session_id,
            request_id: input.request_id,
            command_id: input.command_id,
            command_name: input.command_name,
            params: input.params,
            status: input.status,
            result: input.result,
            result_truncated: input.result_truncated,
            error: input.error,
            duration_ms: input.duration_ms,
            started_at_ms: input.started_at_ms,
            executed_at_ms: input.executed_at_ms,
        };
        sanitize_command_execution(&mut record);
        if let Some(storage) = &self.storage {
            storage.insert_command_executions(vec![record]);
        }
        let _ = self.events.send(CoreEvent::Commands);
    }

    fn remember_event_id(session: &mut SessionState, event_id: &str) -> bool {
        if session.seen_set.contains(event_id) {
            return false;
        }
        session.seen_set.insert(event_id.to_string());
        session.seen_ids.push_back(event_id.to_string());
        while session.seen_ids.len() > MAX_SEEN_EVENT_IDS {
            if let Some(oldest) = session.seen_ids.pop_front() {
                session.seen_set.remove(&oldest);
            }
        }
        true
    }

    /// Normalizes and stores one batch. Event IDs are de-duplicated per
    /// session with a bounded window; there is no exactly-once guarantee across
    /// reconnects because a reconnect creates a new session.
    pub fn handle_batch(
        &self,
        session_id: &str,
        payload: EventBatchPayload,
    ) -> Result<BatchOutcome, CoreError> {
        let now = now_ms();
        let preserve_network = self.network_preservation_enabled();
        let excluded_endpoints = self.excluded_endpoints();
        let storage_config = self.storage_config();
        let mut state = self.inner.lock().expect("core state lock");
        let device_index = state
            .devices
            .iter()
            .position(|device| {
                device.session_id == session_id && device.status == DeviceStatus::Connected
            })
            .ok_or(CoreError::UnknownSession)?;
        let pairing_token = state.pairing.token.clone();

        let mut accepted = 0usize;
        let mut rejected = 0usize;
        let mut duplicates = 0usize;
        let mut previews: Vec<LogPreview> = Vec::new();
        let mut captured_logs: Vec<CapturedLog> = Vec::new();
        let mut captured_network: Vec<CapturedNetworkEvent> = Vec::new();
        let mut captured_state: Vec<CapturedStateEvent> = Vec::new();
        let mut captured_storage: Vec<CapturedStorageProvider> = Vec::new();
        let mut captured_query: Vec<CapturedQueryEvent> = Vec::new();
        let mut captured_navigation: Vec<CapturedNavigationEvent> = Vec::new();
        let mut captured_commands: Vec<CapturedCommandRegistry> = Vec::new();
        let mut device_updated = false;

        for event in payload.events {
            let is_new = {
                let session = state
                    .sessions
                    .get_mut(session_id)
                    .ok_or(CoreError::UnknownSession)?;
                Self::remember_event_id(session, event.id())
            };
            if !is_new {
                duplicates += 1;
                continue;
            }
            match event {
                Event::LogEntry {
                    id,
                    timestamp,
                    payload,
                } => {
                    accepted += 1;
                    let device = &mut state.devices[device_index];
                    device.events_received = device.events_received.saturating_add(1);
                    device.last_activity_at_ms = now;
                    let preview =
                        build_preview(&id, session_id, device, timestamp, now, payload.clone());
                    let captured = build_captured_log(
                        &id,
                        session_id,
                        timestamp,
                        now,
                        payload,
                        &storage_config,
                    );
                    captured_logs.push(captured);
                    previews.push(preview);
                }
                Event::DeviceInfo { payload, .. } => {
                    accepted += 1;
                    let device = &mut state.devices[device_index];
                    device.events_received = device.events_received.saturating_add(1);
                    device.last_activity_at_ms = now;
                    if let Some(app_name) = payload.app_name {
                        device.app_name = Some(app_name);
                    }
                    if let Some(app_version) = payload.app_version {
                        device.app_version = Some(app_version);
                    }
                    if let Some(platform) = payload.platform {
                        device.platform = Some(platform);
                    }
                    if let Some(device_name) = payload.device_name {
                        device.name = device_name.clone();
                        device.device_name = Some(device_name);
                    }
                    if let Some(os_version) = payload.os_version {
                        device.os_version = Some(os_version);
                    }
                    if let Some(runtime_version) = payload.runtime_version {
                        device.runtime_version = Some(runtime_version);
                    }
                    device_updated = true;
                }
                Event::NetworkStart {
                    id,
                    timestamp,
                    payload,
                } => {
                    if !preserve_network {
                        rejected += 1;
                        continue;
                    }
                    if matches_excluded_endpoint(&payload.url, &excluded_endpoints) {
                        mark_excluded_request(
                            state
                                .sessions
                                .get_mut(session_id)
                                .ok_or(CoreError::UnknownSession)?,
                            &payload.request_id,
                        );
                        rejected += 1;
                        continue;
                    }
                    accepted += 1;
                    let device = &mut state.devices[device_index];
                    device.events_received = device.events_received.saturating_add(1);
                    device.last_activity_at_ms = now;
                    let mut captured = CapturedNetworkStart {
                        event_id: id,
                        session_id: session_id.to_string(),
                        timestamp_ms: timestamp,
                        received_at_ms: now,
                        request_id: payload.request_id,
                        method: payload.method,
                        url: payload.url,
                        transport: payload.transport,
                        request_headers: payload.request_headers,
                        request_body: payload.request_body,
                        request_body_omitted: payload.request_body_omitted,
                        request_size_bytes: payload.request_size_bytes,
                    };
                    sanitize_captured_network_start(&mut captured);
                    captured_network.push(CapturedNetworkEvent::Start(captured));
                }
                Event::NetworkComplete {
                    id,
                    timestamp,
                    payload,
                } => {
                    if !preserve_network
                        || take_excluded_request(
                            state
                                .sessions
                                .get_mut(session_id)
                                .ok_or(CoreError::UnknownSession)?,
                            &payload.request_id,
                        )
                    {
                        rejected += 1;
                        continue;
                    }
                    accepted += 1;
                    let device = &mut state.devices[device_index];
                    device.events_received = device.events_received.saturating_add(1);
                    device.last_activity_at_ms = now;
                    let mut captured = CapturedNetworkComplete {
                        event_id: id,
                        session_id: session_id.to_string(),
                        timestamp_ms: timestamp,
                        received_at_ms: now,
                        request_id: payload.request_id,
                        status: payload.status,
                        status_text: payload.status_text,
                        duration_ms: payload.duration_ms,
                        response_headers: payload.response_headers,
                        response_body: payload.response_body,
                        response_body_omitted: payload.response_body_omitted,
                        request_size_bytes: payload.request_size_bytes,
                        response_size_bytes: payload.response_size_bytes,
                        timing: payload.timing,
                    };
                    sanitize_captured_network_complete(&mut captured);
                    captured_network.push(CapturedNetworkEvent::Complete(captured));
                }
                Event::NetworkFailure {
                    id,
                    timestamp,
                    payload,
                } => {
                    if !preserve_network
                        || take_excluded_request(
                            state
                                .sessions
                                .get_mut(session_id)
                                .ok_or(CoreError::UnknownSession)?,
                            &payload.request_id,
                        )
                    {
                        rejected += 1;
                        continue;
                    }
                    accepted += 1;
                    let device = &mut state.devices[device_index];
                    device.events_received = device.events_received.saturating_add(1);
                    device.last_activity_at_ms = now;
                    let mut captured = CapturedNetworkFailure {
                        event_id: id,
                        session_id: session_id.to_string(),
                        timestamp_ms: timestamp,
                        received_at_ms: now,
                        request_id: payload.request_id,
                        duration_ms: payload.duration_ms,
                        error_message: payload.error_message,
                        timed_out: payload.timed_out.unwrap_or(false),
                    };
                    sanitize_captured_network_failure(&mut captured);
                    captured_network.push(CapturedNetworkEvent::Failure(captured));
                }
                Event::NetworkCancel {
                    id,
                    timestamp,
                    payload,
                } => {
                    if !preserve_network
                        || take_excluded_request(
                            state
                                .sessions
                                .get_mut(session_id)
                                .ok_or(CoreError::UnknownSession)?,
                            &payload.request_id,
                        )
                    {
                        rejected += 1;
                        continue;
                    }
                    accepted += 1;
                    let device = &mut state.devices[device_index];
                    device.events_received = device.events_received.saturating_add(1);
                    device.last_activity_at_ms = now;
                    let mut captured = CapturedNetworkCancel {
                        event_id: id,
                        session_id: session_id.to_string(),
                        timestamp_ms: timestamp,
                        received_at_ms: now,
                        request_id: payload.request_id,
                        duration_ms: payload.duration_ms,
                        reason: payload.reason,
                    };
                    sanitize_captured_network_cancel(&mut captured);
                    captured_network.push(CapturedNetworkEvent::Cancel(captured));
                }
                Event::NetworkWebSocketStart {
                    id,
                    timestamp,
                    payload,
                } => {
                    if !preserve_network {
                        rejected += 1;
                        continue;
                    }
                    if matches_excluded_endpoint(&payload.url, &excluded_endpoints) {
                        mark_excluded_request(
                            state
                                .sessions
                                .get_mut(session_id)
                                .ok_or(CoreError::UnknownSession)?,
                            &payload.request_id,
                        );
                        rejected += 1;
                        continue;
                    }
                    accepted += 1;
                    let device = &mut state.devices[device_index];
                    device.events_received = device.events_received.saturating_add(1);
                    device.last_activity_at_ms = now;
                    let mut captured = CapturedNetworkWebSocketStart {
                        event_id: id,
                        session_id: session_id.to_string(),
                        timestamp_ms: timestamp,
                        received_at_ms: now,
                        request_id: payload.request_id,
                        url: payload.url,
                    };
                    sanitize_captured_network_websocket_start(&mut captured);
                    if !pairing_token.is_empty() {
                        captured.url = captured.url.replace(&pairing_token, "[redacted]");
                    }
                    captured_network.push(CapturedNetworkEvent::WebSocketStart(captured));
                }
                Event::NetworkWebSocketOpen {
                    id,
                    timestamp,
                    payload,
                } => {
                    if !preserve_network
                        || state.sessions.get(session_id).is_some_and(|session| {
                            session.excluded_request_set.contains(&payload.request_id)
                        })
                    {
                        rejected += 1;
                        continue;
                    }
                    accepted += 1;
                    let device = &mut state.devices[device_index];
                    device.events_received = device.events_received.saturating_add(1);
                    device.last_activity_at_ms = now;
                    let captured = CapturedNetworkWebSocketOpen {
                        event_id: id,
                        session_id: session_id.to_string(),
                        timestamp_ms: timestamp,
                        received_at_ms: now,
                        request_id: payload.request_id,
                    };
                    captured_network.push(CapturedNetworkEvent::WebSocketOpen(captured));
                }
                Event::NetworkWebSocketEnd {
                    id,
                    timestamp,
                    payload,
                } => {
                    if !preserve_network
                        || take_excluded_request(
                            state
                                .sessions
                                .get_mut(session_id)
                                .ok_or(CoreError::UnknownSession)?,
                            &payload.request_id,
                        )
                    {
                        rejected += 1;
                        continue;
                    }
                    accepted += 1;
                    let device = &mut state.devices[device_index];
                    device.events_received = device.events_received.saturating_add(1);
                    device.last_activity_at_ms = now;
                    let captured = CapturedNetworkWebSocketEnd {
                        event_id: id,
                        session_id: session_id.to_string(),
                        timestamp_ms: timestamp,
                        received_at_ms: now,
                        request_id: payload.request_id,
                        outcome: payload.outcome,
                        close_code: payload.close_code,
                    };
                    captured_network.push(CapturedNetworkEvent::WebSocketEnd(captured));
                }
                Event::StateSnapshot {
                    id,
                    timestamp,
                    payload,
                } => {
                    if !state.devices[device_index]
                        .capabilities
                        .contains(&Capability::State)
                    {
                        rejected += 1;
                        continue;
                    }
                    accepted += 1;
                    let device = &mut state.devices[device_index];
                    device.events_received = device.events_received.saturating_add(1);
                    device.last_activity_at_ms = now;
                    let captured = CapturedStateSnapshot {
                        event_id: id,
                        session_id: session_id.to_string(),
                        timestamp_ms: timestamp,
                        received_at_ms: now,
                        store_id: payload.store_id,
                        name: payload.name,
                        revision: payload.revision,
                        snapshot: payload.snapshot,
                        truncated: payload.truncated.unwrap_or(false),
                        editable: payload.editable,
                        allowed_paths: payload.allowed_paths.unwrap_or_default(),
                    };
                    let config = &storage_config;
                    let mut event = CapturedStateEvent::Snapshot(captured);
                    sanitize_captured_state_event(&mut event, config);
                    captured_state.push(event);
                }
                Event::StateUpdate {
                    id,
                    timestamp,
                    payload,
                } => {
                    if !state.devices[device_index]
                        .capabilities
                        .contains(&Capability::State)
                    {
                        rejected += 1;
                        continue;
                    }
                    accepted += 1;
                    let device = &mut state.devices[device_index];
                    device.events_received = device.events_received.saturating_add(1);
                    device.last_activity_at_ms = now;
                    let changes: Vec<CapturedStateChange> = payload
                        .changes
                        .into_iter()
                        .map(|change| CapturedStateChange {
                            path: change.path,
                            kind: match change.kind {
                                StateChangeKind::Set => StateChangeKind::Set,
                                StateChangeKind::Delete => StateChangeKind::Delete,
                            },
                            previous: change.previous,
                            value: change.value,
                        })
                        .collect();
                    let captured = CapturedStateUpdate {
                        event_id: id,
                        session_id: session_id.to_string(),
                        timestamp_ms: timestamp,
                        received_at_ms: now,
                        store_id: payload.store_id,
                        revision: payload.revision,
                        changes,
                    };
                    let config = &storage_config;
                    let mut event = CapturedStateEvent::Update(captured);
                    sanitize_captured_state_event(&mut event, config);
                    captured_state.push(event);
                }
                Event::StorageProvider {
                    id,
                    timestamp,
                    payload,
                } => {
                    if !state.devices[device_index]
                        .capabilities
                        .contains(&Capability::Storage)
                    {
                        rejected += 1;
                        continue;
                    }
                    accepted += 1;
                    let device = &mut state.devices[device_index];
                    device.events_received = device.events_received.saturating_add(1);
                    device.last_activity_at_ms = now;
                    let mut captured = CapturedStorageProvider::from_payload(
                        id,
                        session_id.to_string(),
                        timestamp,
                        now,
                        &payload,
                    );
                    let config = &storage_config;
                    sanitize_captured_storage_provider(&mut captured, config);
                    captured_storage.push(captured);
                }
                Event::QueryIntegration {
                    id,
                    timestamp,
                    payload,
                } => {
                    if !state.devices[device_index]
                        .capabilities
                        .contains(&Capability::Queries)
                    {
                        rejected += 1;
                        continue;
                    }
                    accepted += 1;
                    let device = &mut state.devices[device_index];
                    device.events_received = device.events_received.saturating_add(1);
                    device.last_activity_at_ms = now;
                    let mut event = CapturedQueryEvent::Integration(CapturedQueryIntegration {
                        event_id: id,
                        session_id: session_id.to_string(),
                        timestamp_ms: timestamp,
                        received_at_ms: now,
                        actions: payload
                            .actions
                            .iter()
                            .map(|action| action.as_str().to_string())
                            .collect(),
                        queries_truncated: payload.queries_truncated,
                        mutations_truncated: payload.mutations_truncated,
                    });
                    sanitize_captured_query_event(&mut event);
                    captured_query.push(event);
                }
                Event::QueryMetadata {
                    id,
                    timestamp,
                    payload,
                } => {
                    if !state.devices[device_index]
                        .capabilities
                        .contains(&Capability::Queries)
                    {
                        rejected += 1;
                        continue;
                    }
                    accepted += 1;
                    let device = &mut state.devices[device_index];
                    device.events_received = device.events_received.saturating_add(1);
                    device.last_activity_at_ms = now;
                    let mut event = CapturedQueryEvent::Query(CapturedQueryMetadata {
                        event_id: id,
                        session_id: session_id.to_string(),
                        timestamp_ms: timestamp,
                        received_at_ms: now,
                        query_id: payload.query_id,
                        query_key: payload.query_key,
                        status: payload.status.as_str().to_string(),
                        fetch_status: payload.fetch_status.as_str().to_string(),
                        stale: payload.stale,
                        invalidated: payload.invalidated,
                        active: payload.active,
                        observer_count: u64::from(payload.observer_count),
                        data_updated_at: payload.data_updated_at,
                        error_updated_at: payload.error_updated_at,
                        fetch_failure_count: payload.fetch_failure_count,
                        has_data: payload.has_data,
                        has_error: payload.has_error,
                    });
                    sanitize_captured_query_event(&mut event);
                    captured_query.push(event);
                }
                Event::MutationMetadata {
                    id,
                    timestamp,
                    payload,
                } => {
                    if !state.devices[device_index]
                        .capabilities
                        .contains(&Capability::Queries)
                    {
                        rejected += 1;
                        continue;
                    }
                    accepted += 1;
                    let device = &mut state.devices[device_index];
                    device.events_received = device.events_received.saturating_add(1);
                    device.last_activity_at_ms = now;
                    let mut event = CapturedQueryEvent::Mutation(CapturedMutationMetadata {
                        event_id: id,
                        session_id: session_id.to_string(),
                        timestamp_ms: timestamp,
                        received_at_ms: now,
                        mutation_id: payload.mutation_id,
                        mutation_key: payload.mutation_key,
                        status: payload.status.as_str().to_string(),
                        paused: payload.paused,
                        submitted_at: payload.submitted_at,
                        failure_count: payload.failure_count,
                        has_variables: payload.has_variables,
                        has_data: payload.has_data,
                        has_error: payload.has_error,
                    });
                    sanitize_captured_query_event(&mut event);
                    captured_query.push(event);
                }
                Event::QueryRemoved {
                    id,
                    timestamp: _,
                    payload,
                } => {
                    if !state.devices[device_index]
                        .capabilities
                        .contains(&Capability::Queries)
                    {
                        rejected += 1;
                        continue;
                    }
                    accepted += 1;
                    let device = &mut state.devices[device_index];
                    device.events_received = device.events_received.saturating_add(1);
                    device.last_activity_at_ms = now;
                    let mut event = CapturedQueryEvent::Removed(CapturedQueryRemoved {
                        event_id: id,
                        session_id: session_id.to_string(),
                        kind: match payload.kind {
                            reactocrown_protocol::QueryRemovedKind::Query => "query".to_string(),
                            reactocrown_protocol::QueryRemovedKind::Mutation => {
                                "mutation".to_string()
                            }
                        },
                        target_id: payload.target_id,
                    });
                    sanitize_captured_query_event(&mut event);
                    captured_query.push(event);
                }
                Event::NavigationIntegration {
                    id,
                    timestamp,
                    payload,
                } => {
                    if !state.devices[device_index]
                        .capabilities
                        .contains(&Capability::Navigation)
                    {
                        rejected += 1;
                        continue;
                    }
                    accepted += 1;
                    let device = &mut state.devices[device_index];
                    device.events_received = device.events_received.saturating_add(1);
                    device.last_activity_at_ms = now;
                    let mut event =
                        CapturedNavigationEvent::Integration(CapturedNavigationIntegration {
                            event_id: id,
                            session_id: session_id.to_string(),
                            timestamp_ms: timestamp,
                            received_at_ms: now,
                            provider: payload.provider.as_str().to_string(),
                            hierarchy: payload.hierarchy,
                            stack: payload.stack,
                            tabs: payload.tabs,
                            params: payload.params,
                        });
                    let config = &storage_config;
                    sanitize_captured_navigation_event(&mut event, config);
                    captured_navigation.push(event);
                }
                Event::NavigationState {
                    id,
                    timestamp,
                    payload,
                } => {
                    if !state.devices[device_index]
                        .capabilities
                        .contains(&Capability::Navigation)
                    {
                        rejected += 1;
                        continue;
                    }
                    accepted += 1;
                    let device = &mut state.devices[device_index];
                    device.events_received = device.events_received.saturating_add(1);
                    device.last_activity_at_ms = now;
                    let nodes = payload
                        .nodes
                        .into_iter()
                        .map(|node| CapturedNavigationNode {
                            node_id: node.node_id,
                            parent_id: node.parent_id,
                            kind: match node.kind {
                                NavigationNodeKind::Navigator => "navigator".to_string(),
                                NavigationNodeKind::Screen => "screen".to_string(),
                            },
                            navigator_type: node.navigator_type.map(|value| {
                                match value {
                                    NavigationNavigatorType::Root => "root",
                                    NavigationNavigatorType::Stack => "stack",
                                    NavigationNavigatorType::Tabs => "tabs",
                                    NavigationNavigatorType::Drawer => "drawer",
                                    NavigationNavigatorType::Other => "other",
                                }
                                .to_string()
                            }),
                            name: node.name,
                            path: node.path,
                            depth: node.depth,
                            active: node.active,
                            stack_index: node.stack_index,
                            tab_index: node.tab_index,
                            params: node.params,
                            params_truncated: node.params_truncated,
                        })
                        .collect();
                    let mut event = CapturedNavigationEvent::State(CapturedNavigationState {
                        event_id: id,
                        session_id: session_id.to_string(),
                        timestamp_ms: timestamp,
                        received_at_ms: now,
                        state_revision: payload.state_revision,
                        current_route_id: payload.current_route_id,
                        previous_route_id: payload.previous_route_id,
                        captured_at_ms: payload.captured_at_ms,
                        routes_truncated: payload.routes_truncated,
                        nodes,
                    });
                    let config = &storage_config;
                    sanitize_captured_navigation_event(&mut event, config);
                    captured_navigation.push(event);
                }
                Event::NavigationAction {
                    id,
                    timestamp,
                    payload,
                } => {
                    if !state.devices[device_index]
                        .capabilities
                        .contains(&Capability::Navigation)
                    {
                        rejected += 1;
                        continue;
                    }
                    accepted += 1;
                    let device = &mut state.devices[device_index];
                    device.events_received = device.events_received.saturating_add(1);
                    device.last_activity_at_ms = now;
                    let mut event = CapturedNavigationEvent::Action(CapturedNavigationAction {
                        event_id: id,
                        session_id: session_id.to_string(),
                        timestamp_ms: timestamp,
                        received_at_ms: now,
                        action_id: payload.action_id,
                        kind: payload.kind.as_str().to_string(),
                        from_label: payload.from_label,
                        from_path: payload.from_path,
                        to_label: payload.to_label,
                        to_path: payload.to_path,
                        to_route_id: payload.to_route_id,
                        stack_depth: payload.stack_depth,
                        action_timestamp_ms: payload.timestamp_ms,
                    });
                    let config = &storage_config;
                    sanitize_captured_navigation_event(&mut event, config);
                    captured_navigation.push(event);
                }
                Event::CommandRegistry {
                    id,
                    timestamp,
                    payload,
                } => {
                    if !state.devices[device_index]
                        .capabilities
                        .contains(&Capability::Commands)
                    {
                        rejected += 1;
                        continue;
                    }
                    accepted += 1;
                    let device = &mut state.devices[device_index];
                    device.events_received = device.events_received.saturating_add(1);
                    device.last_activity_at_ms = now;
                    let ids: HashSet<String> = payload
                        .commands
                        .iter()
                        .map(|item| item.id.clone())
                        .collect();
                    state.session_commands.insert(session_id.to_string(), ids);
                    let mut registry = CapturedCommandRegistry {
                        event_id: id,
                        session_id: session_id.to_string(),
                        timestamp_ms: timestamp,
                        received_at_ms: now,
                        registry_revision: payload.registry_revision,
                        captured_at_ms: payload.captured_at_ms,
                        truncated: payload.truncated,
                        commands: payload.commands,
                    };
                    sanitize_captured_command_registry(&mut registry);
                    captured_commands.push(registry);
                }
            }
        }

        let seq = payload.seq;
        let dropped = payload.dropped;
        if dropped > 0 {
            state.devices[device_index].dropped_reported = state.devices[device_index]
                .dropped_reported
                .saturating_add(dropped);
            state.total_dropped = state.total_dropped.saturating_add(dropped);
        }
        state.devices[device_index].last_activity_at_ms = now;
        state.total_events = state.total_events.saturating_add(accepted as u64);
        for preview in &previews {
            if state.recent_logs.len() >= PREVIEW_CAPACITY {
                state.recent_logs.pop_front();
            }
            state.recent_logs.push_back(preview.clone());
        }
        let has_network = !captured_network.is_empty();
        let has_state = !captured_state.is_empty();
        let has_storage = !captured_storage.is_empty();
        let has_query = !captured_query.is_empty();
        let has_navigation = !captured_navigation.is_empty();
        let has_commands = !captured_commands.is_empty();
        if !previews.is_empty()
            || has_network
            || has_state
            || has_storage
            || has_query
            || has_navigation
            || has_commands
        {
            state.last_event_at_ms = Some(now);
        }
        let updated_device = if device_updated {
            Some(state.devices[device_index].clone())
        } else {
            None
        };
        drop(state);

        if let Some(storage) = &self.storage {
            if let Some(device) = &updated_device {
                storage.upsert_session(device_session_metadata(device));
            }
            if !captured_logs.is_empty() {
                storage.insert_logs(captured_logs);
            }
            if has_network {
                storage.insert_network_events(captured_network);
            }
            if has_state {
                storage.insert_state_events(captured_state);
            }
            if has_storage {
                storage.insert_storage_providers(captured_storage);
            }
            if has_query {
                storage.insert_query_events(captured_query);
            }
            if has_navigation {
                storage.insert_navigation_events(captured_navigation);
            }
            if has_commands {
                storage.insert_command_registries(captured_commands);
            }
            if dropped > 0 {
                storage.record_dropped(session_id, dropped);
            }
        }

        for preview in previews {
            let _ = self.events.send(CoreEvent::Log(preview));
        }
        if has_network {
            let _ = self.events.send(CoreEvent::Network);
        }
        if has_state {
            let _ = self.events.send(CoreEvent::State);
        }
        if has_storage {
            let _ = self.events.send(CoreEvent::Storage);
        }
        if has_query {
            let _ = self.events.send(CoreEvent::Query);
        }
        if has_navigation {
            let _ = self.events.send(CoreEvent::Navigation);
        }
        if has_commands {
            let _ = self.events.send(CoreEvent::Commands);
        }
        if let Some(device) = updated_device {
            let _ = self.events.send(CoreEvent::DeviceUpdated(device));
        }
        if dropped > 0 {
            let _ = self.events.send(CoreEvent::StatusChanged);
        }

        Ok(BatchOutcome {
            seq,
            accepted,
            rejected,
            duplicates,
            dropped,
        })
    }

    pub fn snapshot(&self) -> CoreSnapshot {
        let state = self.inner.lock().expect("core state lock");
        CoreSnapshot {
            devices: state.devices.clone(),
            recent_logs: state.recent_logs.iter().cloned().collect(),
            connected_devices: state
                .devices
                .iter()
                .filter(|device| device.status == DeviceStatus::Connected)
                .count(),
            total_events: state.total_events,
            total_dropped: state.total_dropped,
            handshake_attempts: state.handshake_attempts,
            handshake_failures: state.handshake_failures,
            last_failure: state.last_failure.clone(),
            connecting: state.connecting.clone(),
            last_event_at_ms: state.last_event_at_ms,
            storage_health: self.storage_health(),
        }
    }
}

impl Default for Core {
    fn default() -> Self {
        Self::new()
    }
}

fn build_preview(
    event_id: &str,
    session_id: &str,
    device: &DeviceSnapshot,
    timestamp: u64,
    received_at: u64,
    payload: LogEntryPayload,
) -> LogPreview {
    let (message, truncated) = truncate_chars(&payload.message, PREVIEW_MESSAGE_CHARS);
    LogPreview {
        id: event_id.to_string(),
        session_id: session_id.to_string(),
        device_name: device.name.clone(),
        app_name: device.app_name.clone(),
        timestamp,
        received_at,
        level: payload.level,
        message,
        source: payload.source,
        truncated,
    }
}

fn mark_excluded_request(session: &mut SessionState, request_id: &str) {
    if session.excluded_request_set.insert(request_id.to_string()) {
        session.excluded_requests.push_back(request_id.to_string());
        while session.excluded_requests.len() > MAX_SEEN_EVENT_IDS {
            if let Some(oldest) = session.excluded_requests.pop_front() {
                session.excluded_request_set.remove(&oldest);
            }
        }
    }
}

fn take_excluded_request(session: &mut SessionState, request_id: &str) -> bool {
    if session.excluded_request_set.remove(request_id) {
        session.excluded_requests.retain(|item| item != request_id);
        true
    } else {
        false
    }
}

fn matches_excluded_endpoint(url: &str, excluded: &[String]) -> bool {
    let lowered = url.to_ascii_lowercase();
    excluded.iter().any(|endpoint| {
        let needle = endpoint.trim().to_ascii_lowercase();
        !needle.is_empty() && lowered.contains(&needle)
    })
}

fn device_session_metadata(device: &DeviceSnapshot) -> SessionMetadata {
    SessionMetadata {
        session_id: device.session_id.clone(),
        client_name: device.client_name.clone(),
        client_version: device.client_version.clone(),
        capabilities: device
            .capabilities
            .iter()
            .map(|capability| capability.as_str().to_string())
            .collect(),
        app_name: device.app_name.clone(),
        app_version: device.app_version.clone(),
        platform: device.platform.clone(),
        device_name: device
            .device_name
            .clone()
            .or_else(|| Some(device.name.clone())),
        device_id: device.device_id.clone(),
        os_version: device.os_version.clone(),
        runtime_version: device.runtime_version.clone(),
        started_at_ms: device.connected_at_ms,
    }
}

fn build_captured_log(
    event_id: &str,
    session_id: &str,
    timestamp: u64,
    received_at_ms: u64,
    payload: LogEntryPayload,
    config: &StorageConfig,
) -> CapturedLog {
    let mut log = CapturedLog {
        event_id: event_id.to_string(),
        session_id: session_id.to_string(),
        timestamp_ms: timestamp,
        received_at_ms,
        level: payload.level,
        source: payload.source,
        message: payload.message,
        args: payload.args,
        stack: payload.stack,
        message_truncated: false,
        args_truncated: false,
        stack_truncated: false,
    };
    sanitize_captured_log(&mut log, config);
    log
}

trait ClientMetadataLabel {
    fn client_app_label(&self) -> String;
}

impl ClientMetadataLabel for ClientMetadata {
    fn client_app_label(&self) -> String {
        self.app_name
            .clone()
            .or_else(|| self.device_name.clone())
            .unwrap_or_else(|| self.name.clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use reactocrown_protocol::{
        DeviceInfoPayload, LogLevel, StateChange, StateChangeKind, StateSnapshotPayload,
        StateUpdatePayload,
    };

    fn metadata() -> ClientMetadata {
        ClientMetadata {
            name: "@reactocrown/react-native".to_string(),
            version: "0.1.0".to_string(),
            platform: Some("android".to_string()),
            device_name: Some("Pixel 8".to_string()),
            device_id: Some("emulator-5554".to_string()),
            app_name: Some("ReactoCrown Playground".to_string()),
            app_version: Some("0.1.0".to_string()),
            os_version: Some("15".to_string()),
            runtime_version: Some("0.81.0".to_string()),
        }
    }

    fn log_event(id: &str, message: &str) -> Event {
        Event::LogEntry {
            id: id.to_string(),
            timestamp: now_ms(),
            payload: LogEntryPayload {
                level: LogLevel::Info,
                message: message.to_string(),
                source: Some("test".to_string()),
                args: None,
                stack: None,
            },
        }
    }

    fn batch(seq: u64, events: Vec<Event>) -> EventBatchPayload {
        EventBatchPayload {
            seq,
            dropped: 0,
            events,
        }
    }

    #[test]
    fn pairing_requires_the_generated_token() {
        let core = Core::new();
        let token = core.pairing_info().token;
        assert!(token.starts_with("rc_"));
        assert!(core.authorize_pairing(&token).is_ok());
        let error = core.authorize_pairing("wrong-token").expect_err("rejected");
        assert_eq!(error.code, RejectionCode::Unauthorized);
        assert!(!error.message.contains(&token));
    }

    #[test]
    fn expired_pairing_tokens_are_rejected() {
        let core = Core::with_pairing_ttl(Duration::from_millis(5));
        let token = core.pairing_info().token;
        std::thread::sleep(Duration::from_millis(15));
        let error = core.authorize_pairing(&token).expect_err("expired");
        assert!(
            error.message.contains("expired"),
            "unexpected message: {}",
            error.message
        );
    }

    #[test]
    fn rotating_the_token_invalidates_the_old_one() {
        let core = Core::new();
        let old = core.pairing_info().token;
        let new = core
            .rotate_pairing_token(Some(Duration::from_secs(60)))
            .token;
        assert_ne!(old, new);
        assert!(core.authorize_pairing(&old).is_err());
        assert!(core.authorize_pairing(&new).is_ok());
        assert!(core.pairing_info().token.len() < 128);
    }

    #[test]
    fn session_ids_are_server_authoritative_and_unique() {
        let core = Core::new();
        let (first_id, first, _) = core
            .register_session(metadata(), vec![Capability::Logs])
            .unwrap();
        let (second_id, second, _) = core
            .register_session(metadata(), vec![Capability::Logs])
            .unwrap();
        assert!(first_id.starts_with("sess_"));
        assert_ne!(first_id, second_id);
        assert_eq!(first.status, DeviceStatus::Connected);
        assert_eq!(second.status, DeviceStatus::Connected);
        assert_eq!(core.snapshot().connected_devices, 2);
    }

    #[test]
    fn batch_updates_preview_and_deduplicates_event_ids() {
        let core = Core::new();
        let (session_id, _, _) = core
            .register_session(metadata(), vec![Capability::Logs])
            .unwrap();
        let payload = batch(
            1,
            vec![log_event("evt-1", "first"), log_event("evt-2", "second")],
        );
        let outcome = core.handle_batch(&session_id, payload).unwrap();
        assert_eq!(outcome.accepted, 2);
        assert_eq!(outcome.duplicates, 0);

        let duplicate = core
            .handle_batch(&session_id, batch(2, vec![log_event("evt-1", "first")]))
            .unwrap();
        assert_eq!(duplicate.accepted, 0);
        assert_eq!(duplicate.duplicates, 1);
        let snapshot = core.snapshot();
        assert_eq!(snapshot.total_events, 2);
        assert_eq!(snapshot.recent_logs.len(), 2);
        assert_eq!(snapshot.recent_logs[0].message, "first");
        assert_eq!(snapshot.recent_logs[1].device_name, "Pixel 8");
    }

    #[test]
    fn preview_is_bounded_fifo_and_truncates_long_messages() {
        let core = Core::new();
        let (session_id, _, _) = core
            .register_session(metadata(), vec![Capability::Logs])
            .unwrap();
        let long_message = "x".repeat(5000);
        for index in 0..(PREVIEW_CAPACITY + 25) {
            let event = if index == 0 {
                log_event("evt-0", &long_message)
            } else {
                log_event(&format!("evt-{index}"), &format!("message {index}"))
            };
            core.handle_batch(&session_id, batch(index as u64 + 1, vec![event]))
                .unwrap();
        }
        let snapshot = core.snapshot();
        assert_eq!(snapshot.recent_logs.len(), PREVIEW_CAPACITY);
        assert!(!snapshot.recent_logs.iter().any(|log| log.id == "evt-0"));
        assert_eq!(snapshot.total_events, (PREVIEW_CAPACITY + 25) as u64);
        let snapshot = core.snapshot();
        let long_preview = snapshot.recent_logs.iter().find(|log| log.id == "evt-0");
        assert!(long_preview.is_none());
        // Verify truncation directly with a single oversized event.
        core.handle_batch(
            &session_id,
            batch(9999, vec![log_event("evt-long", &long_message)]),
        )
        .unwrap();
        let latest = core
            .snapshot()
            .recent_logs
            .iter()
            .find(|l| l.id == "evt-long")
            .cloned()
            .unwrap();
        assert!(latest.truncated);
        assert_eq!(latest.message.chars().count(), PREVIEW_MESSAGE_CHARS);
    }

    #[test]
    fn dropped_events_are_accounted_for_and_reported() {
        let core = Core::new();
        let (session_id, _, _) = core
            .register_session(metadata(), vec![Capability::Logs])
            .unwrap();
        let payload = EventBatchPayload {
            seq: 1,
            dropped: 12,
            events: vec![log_event("evt-1", "after loss")],
        };
        let outcome = core.handle_batch(&session_id, payload).unwrap();
        assert_eq!(outcome.dropped, 12);
        let snapshot = core.snapshot();
        assert_eq!(snapshot.total_dropped, 12);
        assert_eq!(snapshot.devices[0].dropped_reported, 12);
    }

    #[test]
    fn device_info_updates_metadata() {
        let core = Core::new();
        let (session_id, _, _) = core
            .register_session(metadata(), vec![Capability::Logs])
            .unwrap();
        let info = Event::DeviceInfo {
            id: "evt-info".to_string(),
            timestamp: now_ms(),
            payload: DeviceInfoPayload {
                app_name: Some("Updated App".to_string()),
                ..DeviceInfoPayload::default()
            },
        };
        core.handle_batch(&session_id, batch(1, vec![info]))
            .unwrap();
        assert_eq!(
            core.snapshot().devices[0].app_name.as_deref(),
            Some("Updated App")
        );
    }

    #[test]
    fn disconnect_marks_device_and_rejects_late_batches() {
        let core = Core::new();
        let (session_id, _, _) = core
            .register_session(metadata(), vec![Capability::Logs])
            .unwrap();
        let disconnected = core.disconnect_session(&session_id).expect("disconnected");
        assert_eq!(disconnected.status, DeviceStatus::Disconnected);
        assert!(disconnected.disconnected_at_ms.is_some());
        assert_eq!(core.snapshot().connected_devices, 0);
        assert_eq!(
            core.handle_batch(&session_id, batch(1, vec![log_event("evt-1", "late")])),
            Err(CoreError::UnknownSession)
        );
        assert!(core.disconnect_session(&session_id).is_none());
    }

    #[test]
    fn handshake_counters_and_failure_state_are_tracked() {
        let core = Core::new();
        core.begin_handshake();
        core.set_connecting_client("Pixel 8".to_string());
        let snapshot = core.snapshot();
        assert_eq!(snapshot.handshake_attempts, 1);
        assert_eq!(
            snapshot.connecting.as_ref().map(|c| c.client_name.as_str()),
            Some("Pixel 8")
        );
        core.reject_handshake(
            RejectionCode::Unauthorized,
            "Pairing credential was rejected.",
        );
        let snapshot = core.snapshot();
        assert_eq!(snapshot.handshake_failures, 1);
        assert_eq!(
            snapshot.last_failure.as_ref().unwrap().code,
            RejectionCode::Unauthorized
        );
        assert!(snapshot.connecting.is_none());
        core.register_session(metadata(), vec![Capability::Logs])
            .unwrap();
        assert!(core.snapshot().last_failure.is_none());
    }

    #[tokio::test]
    async fn persists_bounded_logs_through_attached_storage() {
        use reactocrown_protocol::{LogLevel, MAX_TEXT_CHARS};
        use reactocrown_storage::{LogQuery, PageDirection, StorageConfig};

        let storage = Storage::open_in_memory(StorageConfig::default()).expect("storage");
        let core = Core::with_storage_and_ttl(Some(storage.clone()), Duration::from_secs(60));
        let (session_id, _device, _) = core
            .register_session(metadata(), vec![Capability::Logs])
            .unwrap();
        let token = core.pairing_info().token;
        let event = Event::LogEntry {
            id: "evt-persist-1".to_string(),
            timestamp: now_ms(),
            payload: LogEntryPayload {
                level: LogLevel::Error,
                message: format!("failed password=hunter2 Bearer abc.def and credential {token}"),
                source: Some("test/persist".to_string()),
                args: Some(vec![serde_json::json!({
                    "password": "hunter2",
                    "token": "abc.def",
                    "safe": "visible",
                    "nested": { "cookie": "session-secret" }
                })]),
                stack: Some("Error: synthetic stack".to_string()),
            },
        };
        core.handle_batch(&session_id, batch(1, vec![event]))
            .unwrap();
        storage.flush().await.expect("flush storage");

        let sessions = storage.list_sessions(10).await.expect("sessions");
        assert_eq!(sessions.len(), 1);
        assert_eq!(sessions[0].session_id, session_id);
        assert_eq!(sessions[0].log_count, 1);

        let page = storage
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
            .expect("logs page");
        assert_eq!(page.rows.len(), 1);
        assert_eq!(page.rows[0].event_id, "evt-persist-1");

        let detail = storage
            .get_log_detail(&session_id, "evt-persist-1")
            .await
            .expect("detail")
            .expect("stored detail");
        assert!(detail.message.chars().count() <= MAX_TEXT_CHARS);
        assert!(detail.message.contains("hunter2"));
        assert!(detail.message.contains(&token));
        let encoded = serde_json::to_string(&detail.args).unwrap();
        assert!(encoded.contains("hunter2"));
        assert!(encoded.contains("abc.def"));
        assert!(encoded.contains("session-secret"));
        assert!(encoded.contains("visible"));
        assert_eq!(detail.stack.as_deref(), Some("Error: synthetic stack"));

        core.disconnect_session(&session_id).expect("disconnected");
        storage.flush().await.expect("flush end session");
        let after = storage
            .list_sessions(10)
            .await
            .expect("sessions after disconnect");
        assert!(after[0].ended_at_ms.is_some());
        let health = core.storage_health().expect("storage health");
        assert!(health.ok, "unexpected storage health: {health:?}");
    }

    #[tokio::test]
    async fn records_dropped_events_on_the_session_and_ignores_duplicate_ids() {
        use reactocrown_storage::{LogQuery, PageDirection, StorageConfig};

        let storage = Storage::open_in_memory(StorageConfig::default()).expect("storage");
        let core = Core::with_storage_and_ttl(Some(storage.clone()), Duration::from_secs(60));
        let (session_id, _device, _) = core
            .register_session(metadata(), vec![Capability::Logs])
            .unwrap();
        let event = Event::LogEntry {
            id: "evt-dup-1".to_string(),
            timestamp: now_ms(),
            payload: LogEntryPayload {
                level: LogLevel::Info,
                message: "duplicate test".to_string(),
                source: None,
                args: None,
                stack: None,
            },
        };
        core.handle_batch(&session_id, batch(1, vec![event.clone()]))
            .unwrap();
        let second = core
            .handle_batch(&session_id, batch(2, vec![event]))
            .unwrap();
        assert_eq!(second.duplicates, 1);
        let dropped = EventBatchPayload {
            seq: 3,
            dropped: 4,
            events: vec![],
        };
        let outcome = core.handle_batch(&session_id, dropped).unwrap();
        assert_eq!(outcome.dropped, 4);
        storage.flush().await.expect("flush");

        let page = storage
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
            .expect("page");
        assert_eq!(page.rows.len(), 1);
        assert_eq!(page.facets.dropped_reported, 4);
    }

    #[tokio::test]
    async fn persists_bounded_network_events_and_honors_preservation() {
        use reactocrown_protocol::{
            HttpMethod, NetworkBody, NetworkCancelPayload, NetworkCompletePayload,
            NetworkStartPayload, NetworkTransport,
        };
        use reactocrown_storage::{
            NetworkQuery, NetworkRequestState, NetworkSortField, StorageConfig,
        };

        let storage = Storage::open_in_memory(StorageConfig::default()).expect("storage");
        let core = Core::with_storage_and_ttl(Some(storage.clone()), Duration::from_secs(60));
        let (session_id, _device, _) = core
            .register_session(metadata(), vec![Capability::Logs, Capability::Network])
            .unwrap();
        let token = core.pairing_info().token;
        let start = Event::NetworkStart {
            id: "evt-net-start".to_string(),
            timestamp: 1_700_000_000_100,
            payload: NetworkStartPayload {
                request_id: "req-core-1".to_string(),
                method: HttpMethod::Post,
                url: format!("http://127.0.0.1:7070/v1/tasks?token=secret-query&pairing={token}"),
                transport: NetworkTransport::Fetch,
                request_headers: Some(std::collections::BTreeMap::from([(
                    "authorization".to_string(),
                    "Bearer secret-core-token".to_string(),
                )])),
                request_body: Some(NetworkBody {
                    value: serde_json::json!({ "password": "secret-body", "safe": "visible" }),
                    bytes: Some(64),
                    truncated: None,
                }),
                request_body_omitted: None,
                request_size_bytes: Some(64),
            },
        };
        let complete = Event::NetworkComplete {
            id: "evt-net-complete".to_string(),
            timestamp: 1_700_000_000_300,
            payload: NetworkCompletePayload {
                request_id: "req-core-1".to_string(),
                status: 200,
                status_text: Some("OK".to_string()),
                duration_ms: 200,
                response_headers: Some(std::collections::BTreeMap::from([(
                    "set-cookie".to_string(),
                    "session=secret-cookie".to_string(),
                )])),
                response_body: Some(NetworkBody {
                    value: serde_json::json!({ "token": "secret-response", "ok": true }),
                    bytes: Some(80),
                    truncated: None,
                }),
                response_body_omitted: None,
                request_size_bytes: Some(64),
                response_size_bytes: Some(80),
                timing: None,
            },
        };
        let cancel = Event::NetworkCancel {
            id: "evt-net-cancel".to_string(),
            timestamp: 1_700_000_000_400,
            payload: NetworkCancelPayload {
                request_id: "req-core-2".to_string(),
                duration_ms: Some(12),
                reason: Some(format!("aborted with {token}")),
            },
        };

        let outcome = core
            .handle_batch(
                &session_id,
                EventBatchPayload {
                    seq: 1,
                    dropped: 0,
                    events: vec![start, complete, cancel],
                },
            )
            .unwrap();
        assert_eq!(outcome.accepted, 3);
        assert_eq!(outcome.rejected, 0);
        storage.flush().await.expect("flush");

        let page = storage
            .query_network(NetworkQuery {
                direction: Default::default(),
                session_id: session_id.clone(),
                cursor_id: None,
                limit: 10,
                search: None,
                method: None,
                status_group: None,
                transport: None,
                sort_by: Some(NetworkSortField::Time),
                sort_dir: None,
            })
            .await
            .expect("network page");
        assert_eq!(page.rows.len(), 2);
        assert_eq!(page.facets.total, 2);
        let detail = storage
            .get_network_detail(&session_id, "req-core-1")
            .await
            .expect("detail")
            .expect("stored detail");
        assert_eq!(detail.request.state, NetworkRequestState::Success);
        let encoded = serde_json::to_string(&detail).expect("serialize detail");
        assert!(encoded.contains("secret-query"));
        assert!(encoded.contains("secret-core-token"));
        assert!(encoded.contains("secret-body"));
        assert!(encoded.contains("secret-cookie"));
        assert!(encoded.contains("secret-response"));
        assert!(encoded.contains(&token));
        assert!(encoded.contains("visible"));

        // Turning preservation off skips new network events without deleting
        // requests that were already stored.
        core.set_network_preservation(false);
        let skipped = core
            .handle_batch(
                &session_id,
                EventBatchPayload {
                    seq: 2,
                    dropped: 0,
                    events: vec![Event::NetworkCancel {
                        id: "evt-net-skipped".to_string(),
                        timestamp: 1_700_000_000_500,
                        payload: NetworkCancelPayload {
                            request_id: "req-core-3".to_string(),
                            duration_ms: Some(5),
                            reason: Some("should not persist".to_string()),
                        },
                    }],
                },
            )
            .unwrap();
        assert_eq!(skipped.accepted, 0);
        assert_eq!(skipped.rejected, 1);
        storage.flush().await.expect("flush");
        let still = storage
            .query_network(NetworkQuery {
                direction: Default::default(),
                session_id,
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
        assert_eq!(still.rows.len(), 2);
    }
    #[tokio::test]
    async fn persists_websocket_lifecycle_redacts_credentials_and_honors_exclusions() {
        use reactocrown_protocol::{
            Event, NetworkWebSocketEndPayload, NetworkWebSocketOpenPayload,
            NetworkWebSocketOutcome, NetworkWebSocketStartPayload,
        };
        use reactocrown_storage::{NetworkQuery, NetworkRequestState, StorageConfig};

        let storage = Storage::open_in_memory(StorageConfig::default()).expect("storage");
        let core = Core::with_storage_and_ttl(Some(storage.clone()), Duration::from_secs(60));
        core.set_excluded_endpoints(vec!["excluded.invalid".to_string()]);
        let (session_id, _, _) = core
            .register_session(metadata(), vec![Capability::Logs, Capability::Network])
            .unwrap();
        let token = core.pairing_info().token;

        let outcome = core
            .handle_batch(
                &session_id,
                EventBatchPayload {
                    seq: 1,
                    dropped: 0,
                    events: vec![
                        Event::NetworkWebSocketStart {
                            id: "evt-ws-start-1".to_string(),
                            timestamp: 1_700_000_000_100,
                            payload: NetworkWebSocketStartPayload {
                                request_id: "ws-core-1".to_string(),
                                url: format!(
                                    "wss://user:pass@example.test/socket/{token}?token=secret-query#frag"
                                ),
                            },
                        },
                        Event::NetworkWebSocketOpen {
                            id: "evt-ws-open-1".to_string(),
                            timestamp: 1_700_000_000_140,
                            payload: NetworkWebSocketOpenPayload {
                                request_id: "ws-core-1".to_string(),
                            },
                        },
                        Event::NetworkWebSocketEnd {
                            id: "evt-ws-end-1".to_string(),
                            timestamp: 1_700_000_000_400,
                            payload: NetworkWebSocketEndPayload {
                                request_id: "ws-core-1".to_string(),
                                outcome: NetworkWebSocketOutcome::Closed,
                                close_code: Some(1000),
                            },
                        },
                        Event::NetworkWebSocketStart {
                            id: "evt-ws-start-excluded".to_string(),
                            timestamp: 1_700_000_000_500,
                            payload: NetworkWebSocketStartPayload {
                                request_id: "ws-excluded".to_string(),
                                url: "wss://excluded.invalid/socket?token=hidden".to_string(),
                            },
                        },
                        Event::NetworkWebSocketEnd {
                            id: "evt-ws-end-excluded".to_string(),
                            timestamp: 1_700_000_000_520,
                            payload: NetworkWebSocketEndPayload {
                                request_id: "ws-excluded".to_string(),
                                outcome: NetworkWebSocketOutcome::Failed,
                                close_code: None,
                            },
                        },
                        Event::NetworkWebSocketStart {
                            id: "evt-ws-start-2".to_string(),
                            timestamp: 1_700_000_000_600,
                            payload: NetworkWebSocketStartPayload {
                                request_id: "ws-core-2".to_string(),
                                url: "ws://127.0.0.1:7070/v1/ws".to_string(),
                            },
                        },
                        Event::NetworkWebSocketOpen {
                            id: "evt-ws-open-2".to_string(),
                            timestamp: 1_700_000_000_620,
                            payload: NetworkWebSocketOpenPayload {
                                request_id: "ws-core-2".to_string(),
                            },
                        },
                    ],
                },
            )
            .unwrap();
        assert_eq!(outcome.accepted, 5);
        assert_eq!(outcome.rejected, 2);
        storage.flush().await.expect("flush");

        let page = storage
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
            .expect("websocket page");
        assert_eq!(page.rows.len(), 2);
        let first = page
            .rows
            .iter()
            .find(|row| row.request_id == "ws-core-1")
            .expect("first websocket row");
        assert_eq!(first.state, NetworkRequestState::Success);
        assert_eq!(first.close_code, Some(1000));
        let encoded = serde_json::to_string(&page).expect("serialize page");
        assert!(!encoded.contains(&token));
        assert!(!encoded.contains("secret-query"));
        assert!(!encoded.contains("user:pass"));
        assert!(encoded.contains("[redacted]"));
        assert!(!page.rows.iter().any(|row| row.request_id == "ws-excluded"));

        core.set_network_preservation(false);
        storage.flush().await.expect("flush preservation");
        let second = storage
            .get_network_detail(&session_id, "ws-core-2")
            .await
            .expect("detail")
            .expect("second websocket row");
        assert_eq!(second.request.state, NetworkRequestState::Interrupted);
        let skipped = core
            .handle_batch(
                &session_id,
                EventBatchPayload {
                    seq: 2,
                    dropped: 0,
                    events: vec![Event::NetworkWebSocketStart {
                        id: "evt-ws-skipped".to_string(),
                        timestamp: 1_700_000_000_700,
                        payload: NetworkWebSocketStartPayload {
                            request_id: "ws-skipped".to_string(),
                            url: "ws://127.0.0.1:7070/v1/ws".to_string(),
                        },
                    }],
                },
            )
            .unwrap();
        assert_eq!(skipped.accepted, 0);
        assert_eq!(skipped.rejected, 1);
    }

    #[test]
    fn reconnect_keeps_identity_but_creates_a_new_session_scope() {
        let core = Core::new();
        let mut meta = metadata();
        meta.device_id = Some("stable-device-1".to_string());
        let (first_id, first, _) = core
            .register_session(meta.clone(), vec![Capability::Logs])
            .expect("first session");
        assert_eq!(first.identity_key, "stable-device-1");
        core.handle_batch(&first_id, batch(1, vec![log_event("evt-a", "first run")]))
            .expect("first batch");
        core.disconnect_session(&first_id)
            .expect("disconnect first");

        let (second_id, second, _) = core
            .register_session(meta, vec![Capability::Logs, Capability::Network])
            .expect("reconnect session");
        assert_ne!(first_id, second_id);
        assert_eq!(second.identity_key, first.identity_key);
        assert_eq!(second.status, DeviceStatus::Connected);
        let snapshot = core.snapshot();
        assert_eq!(snapshot.connected_devices, 1);
        let old = snapshot
            .devices
            .iter()
            .find(|device| device.session_id == first_id)
            .expect("old session kept for history");
        assert_eq!(old.status, DeviceStatus::Disconnected);
        assert!(old.disconnected_at_ms.is_some());
        // Event IDs are scoped per session, so a new session may replay IDs.
        let outcome = core
            .handle_batch(&second_id, batch(1, vec![log_event("evt-a", "new run")]))
            .expect("new session batch");
        assert_eq!(outcome.accepted, 1);
        assert!(core
            .handle_batch(&first_id, batch(2, vec![log_event("evt-b", "late")]))
            .is_err());
    }

    #[test]
    fn ten_concurrent_clients_keep_isolated_scopes_and_counters() {
        let core = Core::new();
        let mut sessions = Vec::new();
        for index in 0..10 {
            let meta = ClientMetadata {
                device_id: Some(format!("synthetic-device-{index}")),
                device_name: Some(format!("Synthetic Pixel {index}")),
                app_name: Some(format!("Synthetic App {index}")),
                ..metadata()
            };
            let (session_id, device, _) = core
                .register_session(meta, vec![Capability::Logs, Capability::Network])
                .expect("register client");
            assert_eq!(device.identity_key, format!("synthetic-device-{index}"));
            sessions.push(session_id);
        }
        assert_eq!(core.snapshot().connected_devices, 10);
        assert_eq!(
            sessions.iter().collect::<HashSet<_>>().len(),
            10,
            "session IDs are unique"
        );
        for (index, session_id) in sessions.iter().enumerate() {
            let outcome = core
                .handle_batch(
                    session_id,
                    batch(
                        1,
                        vec![log_event("evt-shared-id", &format!("from {index}"))],
                    ),
                )
                .expect("batch accepted");
            assert_eq!(outcome.accepted, 1);
        }
        let snapshot = core.snapshot();
        assert_eq!(snapshot.total_events, 10);
        assert_eq!(snapshot.recent_logs.len(), 10);
        for (index, session_id) in sessions.iter().enumerate() {
            let device = snapshot
                .devices
                .iter()
                .find(|device| &device.session_id == session_id)
                .expect("device present");
            assert_eq!(device.events_received, 1);
            assert_eq!(device.dropped_reported, 0);
            let preview = snapshot
                .recent_logs
                .iter()
                .find(|log| &log.session_id == session_id)
                .expect("preview per session");
            assert_eq!(preview.message, format!("from {index}"));
            assert_eq!(preview.device_name, format!("Synthetic Pixel {index}"));
        }
        core.disconnect_session(&sessions[0])
            .expect("disconnect first");
        let snapshot = core.snapshot();
        assert_eq!(snapshot.connected_devices, 9);
        // Other sessions continue accepting events.
        let outcome = core
            .handle_batch(
                &sessions[1],
                batch(2, vec![log_event("evt-other", "still alive")]),
            )
            .expect("other session works");
        assert_eq!(outcome.accepted, 1);
        assert!(core
            .handle_batch(&sessions[0], batch(2, vec![log_event("evt-x", "rejected")]))
            .is_err());
    }

    #[test]
    fn connecting_metadata_exposes_identity_for_reconnect_indicator() {
        let core = Core::new();
        let meta = metadata();
        core.set_connecting_metadata(&meta);
        let connecting = core.snapshot().connecting.expect("connecting state");
        assert_eq!(connecting.client_name, "@reactocrown/react-native");
        assert_eq!(connecting.identity_key.as_deref(), Some("emulator-5554"));
    }

    #[tokio::test]
    async fn persists_state_events_with_capability_check() {
        let storage = Storage::open_in_memory(StorageConfig::default()).expect("storage");
        let core = Core::with_storage(storage.clone());
        let token = core.pairing_info().token;
        let (session_id, _, _) = core
            .register_session(metadata(), vec![Capability::Logs, Capability::State])
            .expect("register state session");
        assert!(core.is_session_connected(&session_id));
        assert!(core.session_has_capability(&session_id, Capability::State));

        let mut core_events = core.subscribe();
        let snapshot_event = Event::StateSnapshot {
            id: "evt-state-snap".to_string(),
            timestamp: now_ms(),
            payload: StateSnapshotPayload {
                store_id: "profile-store".to_string(),
                name: "Profile Store".to_string(),
                revision: 1,
                snapshot: serde_json::json!({
                    "profile": {
                        "displayName": "Old",
                        "password": "raw-password-secret"
                    },
                    "note": format!("paired with {token}")
                }),
                editable: true,
                allowed_paths: Some(vec!["profile.displayName".to_string()]),
                truncated: None,
            },
        };
        let update_event = Event::StateUpdate {
            id: "evt-state-update".to_string(),
            timestamp: now_ms(),
            payload: StateUpdatePayload {
                store_id: "profile-store".to_string(),
                revision: 2,
                changes: vec![
                    StateChange {
                        path: "profile.displayName".to_string(),
                        kind: StateChangeKind::Set,
                        previous: Some(serde_json::json!("Old")),
                        value: Some(serde_json::json!("New")),
                    },
                    StateChange {
                        path: "profile.password".to_string(),
                        kind: StateChangeKind::Set,
                        previous: Some(serde_json::json!("raw-password-secret")),
                        value: Some(serde_json::json!("raw-password-secret-2")),
                    },
                ],
            },
        };
        let outcome = core
            .handle_batch(
                &session_id,
                EventBatchPayload {
                    seq: 1,
                    dropped: 0,
                    events: vec![snapshot_event, update_event],
                },
            )
            .expect("state batch accepted");
        assert_eq!(outcome.accepted, 2);
        assert_eq!(outcome.rejected, 0);
        assert_eq!(
            core_events.try_recv().expect("state event"),
            CoreEvent::State
        );
        storage.flush().await.expect("flush state");

        let detail = storage
            .get_state_store_detail(&session_id, "profile-store")
            .await
            .expect("detail")
            .expect("stored store");
        assert_eq!(detail.store.revision, 2);
        assert!(detail.store.editable);
        assert_eq!(detail.snapshot["profile"]["displayName"], "New");
        assert_eq!(
            detail.snapshot["profile"]["password"],
            "raw-password-secret-2"
        );
        let encoded = serde_json::to_string(&detail).expect("serialize detail");
        assert!(encoded.contains("raw-password-secret-2"));
        assert!(encoded.contains(&token));
        assert!(encoded.contains("New"));

        // State events from a session that did not declare the capability are rejected.
        let (logs_only_session, _, _) = core
            .register_session(
                ClientMetadata {
                    device_id: Some("logs-only-device".to_string()),
                    ..metadata()
                },
                vec![Capability::Logs],
            )
            .expect("register logs-only session");
        assert!(!core.session_has_capability(&logs_only_session, Capability::State));
        let rejected = core
            .handle_batch(
                &logs_only_session,
                EventBatchPayload {
                    seq: 1,
                    dropped: 0,
                    events: vec![Event::StateSnapshot {
                        id: "evt-state-rejected".to_string(),
                        timestamp: now_ms(),
                        payload: StateSnapshotPayload {
                            store_id: "denied-store".to_string(),
                            name: "Denied".to_string(),
                            revision: 1,
                            snapshot: serde_json::json!({ "value": 1 }),
                            editable: false,
                            allowed_paths: None,
                            truncated: None,
                        },
                    }],
                },
            )
            .expect("batch handled");
        assert_eq!(rejected.accepted, 0);
        assert_eq!(rejected.rejected, 1);
        storage.flush().await.expect("flush rejected");
        assert!(storage
            .list_state_stores(&logs_only_session)
            .await
            .expect("stores")
            .is_empty());

        core.disconnect_session(&session_id).expect("disconnect");
        assert!(!core.is_session_connected(&session_id));
        assert!(!core.session_has_capability(&session_id, Capability::State));
    }
    #[tokio::test]
    async fn persists_storage_provider_metadata_with_capability() {
        use reactocrown_protocol::{
            StorageAdapter, StorageProviderPayload, StorageValueType, StorageWritableType,
        };
        let storage = Storage::open_in_memory(StorageConfig::default()).expect("storage");
        let core = Core::with_storage(storage.clone());
        let token = core.pairing_info().token;
        let (session_id, _, _) = core
            .register_session(metadata(), vec![Capability::Logs, Capability::Storage])
            .expect("register storage session");
        assert!(core.is_session_connected(&session_id));
        assert!(core.session_has_capability(&session_id, Capability::Storage));
        let mut core_events = core.subscribe();
        let provider_event = Event::StorageProvider {
            id: "evt-storage-provider".to_string(),
            timestamp: now_ms(),
            payload: StorageProviderPayload {
                provider_id: "playground-mmkv".to_string(),
                name: format!("Playground MMKV {token}"),
                adapter: StorageAdapter::Mmkv,
                readable_types: vec![
                    StorageValueType::String,
                    StorageValueType::Number,
                    StorageValueType::Boolean,
                    StorageValueType::Buffer,
                ],
                writable_types: vec![
                    StorageWritableType::String,
                    StorageWritableType::Number,
                    StorageWritableType::Boolean,
                ],
                mutations_enabled: true,
                allowed_keys: vec!["playground.note".to_string(), format!("token-{token}")],
                can_add: true,
                can_edit: true,
                can_delete: true,
                can_clear: false,
            },
        };
        let outcome = core
            .handle_batch(
                &session_id,
                EventBatchPayload {
                    seq: 1,
                    dropped: 0,
                    events: vec![provider_event],
                },
            )
            .expect("storage batch accepted");
        assert_eq!(outcome.accepted, 1);
        assert_eq!(outcome.rejected, 0);
        assert_eq!(
            core_events.try_recv().expect("storage event"),
            CoreEvent::Storage
        );
        storage.flush().await.expect("flush provider");
        let providers = storage
            .list_storage_providers(&session_id)
            .await
            .expect("providers");
        assert_eq!(providers.len(), 1);
        assert_eq!(providers[0].provider_id, "playground-mmkv");
        assert!(providers[0].mutations_enabled);
        let encoded = serde_json::to_string(&providers).expect("serialize providers");
        assert!(encoded.contains(&token));
        assert!(encoded.contains("playground.note"));

        // A session that did not declare storage cannot persist provider events.
        let (logs_only_session, _, _) = core
            .register_session(
                ClientMetadata {
                    device_id: Some("storage-logs-only".to_string()),
                    ..metadata()
                },
                vec![Capability::Logs],
            )
            .expect("register logs-only session");
        let rejected = core
            .handle_batch(
                &logs_only_session,
                EventBatchPayload {
                    seq: 1,
                    dropped: 0,
                    events: vec![Event::StorageProvider {
                        id: "evt-storage-denied".to_string(),
                        timestamp: now_ms(),
                        payload: StorageProviderPayload {
                            provider_id: "denied".to_string(),
                            name: "Denied".to_string(),
                            adapter: StorageAdapter::AsyncStorage,
                            readable_types: vec![StorageValueType::String],
                            writable_types: vec![StorageWritableType::String],
                            mutations_enabled: false,
                            allowed_keys: vec![],
                            can_add: false,
                            can_edit: false,
                            can_delete: false,
                            can_clear: false,
                        },
                    }],
                },
            )
            .expect("batch handled");
        assert_eq!(rejected.accepted, 0);
        assert_eq!(rejected.rejected, 1);
        storage.flush().await.expect("flush rejected");
        assert!(storage
            .list_storage_providers(&logs_only_session)
            .await
            .expect("providers")
            .is_empty());
        core.disconnect_session(&session_id).expect("disconnect");
        assert!(!core.session_has_capability(&session_id, Capability::Storage));
    }

    #[tokio::test]
    async fn persists_query_metadata_with_capability_and_events() {
        use reactocrown_protocol::{
            MutationMetadataPayload, QueryAction, QueryFetchStatus, QueryIntegrationPayload,
            QueryMetadataPayload, QueryMutationStatus, QueryStatus,
        };
        let storage = Storage::open_in_memory(StorageConfig::default()).expect("storage");
        let core = Core::with_storage(storage.clone());
        let token = core.pairing_info().token;
        let (session_id, _, _) = core
            .register_session(metadata(), vec![Capability::Logs, Capability::Queries])
            .expect("register queries session");
        assert!(core.session_has_capability(&session_id, Capability::Queries));
        let mut events = core.subscribe();

        let outcome = core
            .handle_batch(
                &session_id,
                EventBatchPayload {
                    seq: 1,
                    dropped: 0,
                    events: vec![
                        Event::QueryIntegration {
                            id: "evt-query-int".to_string(),
                            timestamp: now_ms(),
                            payload: QueryIntegrationPayload {
                                actions: vec![QueryAction::Refetch, QueryAction::Invalidate],
                                queries_truncated: false,
                                mutations_truncated: false,
                            },
                        },
                        Event::QueryMetadata {
                            id: "evt-query-meta".to_string(),
                            timestamp: now_ms(),
                            payload: QueryMetadataPayload {
                                query_id: "q_core_query".to_string(),
                                query_key: serde_json::json!([
                                    "tasks",
                                    {
                                        "password": "raw-query-password",
                                        "note": format!("paired with {token}")
                                    }
                                ]),
                                status: QueryStatus::Success,
                                fetch_status: QueryFetchStatus::Idle,
                                stale: false,
                                invalidated: false,
                                active: true,
                                observer_count: 2,
                                data_updated_at: 1_700_000_000_000,
                                error_updated_at: 0,
                                fetch_failure_count: 0,
                                has_data: true,
                                has_error: false,
                            },
                        },
                        Event::MutationMetadata {
                            id: "evt-mutation-meta".to_string(),
                            timestamp: now_ms(),
                            payload: MutationMetadataPayload {
                                mutation_id: "m_core_mutation".to_string(),
                                mutation_key: Some(serde_json::json!([
                                    "createTask",
                                    { "token": "raw-mutation-token" }
                                ])),
                                status: QueryMutationStatus::Success,
                                paused: false,
                                submitted_at: 1_700_000_000_000,
                                failure_count: 0,
                                has_variables: true,
                                has_data: true,
                                has_error: false,
                            },
                        },
                    ],
                },
            )
            .expect("query batch accepted");
        assert_eq!(outcome.accepted, 3);
        assert_eq!(outcome.rejected, 0);
        assert_eq!(events.try_recv().expect("query event"), CoreEvent::Query);
        storage.flush().await.expect("flush queries");

        let integration = storage
            .get_query_integration(&session_id)
            .await
            .expect("integration")
            .expect("present");
        assert_eq!(integration.actions, vec!["refetch", "invalidate"]);
        assert_eq!(integration.captured_queries, 1);
        assert_eq!(integration.captured_mutations, 1);
        let queries = storage.list_queries(&session_id).await.expect("queries");
        assert_eq!(queries.len(), 1);
        assert_eq!(queries[0].query_id, "q_core_query");
        let serialized_queries = serde_json::to_string(&queries).expect("serialize");
        assert!(serialized_queries.contains("raw-query-password"));
        assert!(serialized_queries.contains(&token));
        let mutations = storage
            .list_mutations(&session_id)
            .await
            .expect("mutations");
        assert_eq!(mutations.len(), 1);
        let serialized_mutations = serde_json::to_string(&mutations).expect("serialize");
        assert!(serialized_mutations.contains("raw-mutation-token"));

        // Sessions without the queries capability are rejected and not stored.
        let (logs_only, _, _) = core
            .register_session(
                ClientMetadata {
                    device_id: Some("logs-only-query-device".to_string()),
                    ..metadata()
                },
                vec![Capability::Logs],
            )
            .expect("register logs-only");
        let rejected = core
            .handle_batch(
                &logs_only,
                EventBatchPayload {
                    seq: 1,
                    dropped: 0,
                    events: vec![Event::QueryMetadata {
                        id: "evt-denied-query".to_string(),
                        timestamp: now_ms(),
                        payload: QueryMetadataPayload {
                            query_id: "q_denied".to_string(),
                            query_key: serde_json::json!(["denied"]),
                            status: QueryStatus::Pending,
                            fetch_status: QueryFetchStatus::Idle,
                            stale: true,
                            invalidated: false,
                            active: false,
                            observer_count: 0,
                            data_updated_at: 0,
                            error_updated_at: 0,
                            fetch_failure_count: 0,
                            has_data: false,
                            has_error: false,
                        },
                    }],
                },
            )
            .expect("batch handled");
        assert_eq!(rejected.accepted, 0);
        assert_eq!(rejected.rejected, 1);
        storage.flush().await.expect("flush rejected");
        assert!(storage
            .list_queries(&logs_only)
            .await
            .expect("logs-only queries")
            .is_empty());
    }

    #[tokio::test]
    async fn persists_navigation_metadata_with_capability_and_events() {
        use reactocrown_protocol::{
            NavigationActionKind, NavigationActionPayload, NavigationIntegrationPayload,
            NavigationNavigatorType, NavigationNodeKind, NavigationNodePayload, NavigationProvider,
            NavigationStatePayload,
        };
        let storage = Storage::open_in_memory(StorageConfig::default()).expect("storage");
        let core = Core::with_storage(storage.clone());
        let token = core.pairing_info().token;
        let (session_id, _, _) = core
            .register_session(metadata(), vec![Capability::Logs, Capability::Navigation])
            .expect("register navigation session");
        let mut core_events = core.subscribe();
        let events = vec![
            Event::NavigationIntegration {
                id: "evt-nav-int".to_string(),
                timestamp: now_ms(),
                payload: NavigationIntegrationPayload {
                    provider: NavigationProvider::ExpoRouter,
                    hierarchy: true,
                    stack: true,
                    tabs: true,
                    params: true,
                },
            },
            Event::NavigationState {
                id: "evt-nav-state".to_string(),
                timestamp: now_ms(),
                payload: NavigationStatePayload {
                    state_revision: 1,
                    current_route_id: "n_detail".to_string(),
                    previous_route_id: None,
                    captured_at_ms: now_ms(),
                    routes_truncated: false,
                    nodes: vec![
                        NavigationNodePayload {
                            node_id: "n_root".to_string(),
                            parent_id: None,
                            kind: NavigationNodeKind::Navigator,
                            navigator_type: Some(NavigationNavigatorType::Stack),
                            name: "Root".to_string(),
                            path: None,
                            depth: 0,
                            active: true,
                            stack_index: None,
                            tab_index: None,
                            params: None,
                            params_truncated: false,
                        },
                        NavigationNodePayload {
                            node_id: "n_detail".to_string(),
                            parent_id: Some("n_root".to_string()),
                            kind: NavigationNodeKind::Screen,
                            navigator_type: None,
                            name: "Task detail".to_string(),
                            path: Some("/tasks/42".to_string()),
                            depth: 1,
                            active: true,
                            stack_index: Some(0),
                            tab_index: None,
                            params: Some(serde_json::json!({
                                "id": "42",
                                "password": "raw-navigation-password",
                                "note": format!("paired with {token}")
                            })),
                            params_truncated: false,
                        },
                    ],
                },
            },
            Event::NavigationAction {
                id: "evt-nav-action".to_string(),
                timestamp: now_ms(),
                payload: NavigationActionPayload {
                    action_id: "action_initial".to_string(),
                    kind: NavigationActionKind::Initial,
                    from_label: None,
                    from_path: None,
                    to_label: "Task detail".to_string(),
                    to_path: Some("/tasks/42".to_string()),
                    to_route_id: "n_detail".to_string(),
                    stack_depth: Some(1),
                    timestamp_ms: now_ms(),
                },
            },
        ];
        let outcome = core
            .handle_batch(
                &session_id,
                EventBatchPayload {
                    seq: 1,
                    dropped: 0,
                    events,
                },
            )
            .expect("navigation batch accepted");
        assert_eq!(outcome.accepted, 3);
        assert_eq!(outcome.rejected, 0);
        assert_eq!(
            core_events.try_recv().expect("navigation event"),
            CoreEvent::Navigation
        );
        storage.flush().await.expect("flush navigation");
        let integration = storage
            .get_navigation_integration(&session_id)
            .await
            .expect("integration")
            .expect("present");
        assert_eq!(integration.provider, "expo-router");
        assert_eq!(integration.captured_nodes, 2);
        assert_eq!(integration.captured_history, 1);
        let state = storage
            .get_navigation_state(&session_id)
            .await
            .expect("state")
            .expect("present");
        assert_eq!(state.current_route_id, "n_detail");
        let history = storage
            .list_navigation_history(&session_id, None, None)
            .await
            .expect("history");
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].kind, "initial");
        let encoded_state = serde_json::to_string(&state).expect("serialize state");
        assert!(encoded_state.contains("raw-navigation-password"));
        assert!(encoded_state.contains(&token));
        let encoded_history = serde_json::to_string(&history).expect("serialize history");
        assert!(encoded_history.contains("Task detail"));

        // Sessions without the navigation capability are rejected.
        let (logs_only, _, _) = core
            .register_session(
                ClientMetadata {
                    device_id: Some("navigation-logs-only".to_string()),
                    ..metadata()
                },
                vec![Capability::Logs],
            )
            .expect("register logs-only session");
        let rejected = core
            .handle_batch(
                &logs_only,
                EventBatchPayload {
                    seq: 1,
                    dropped: 0,
                    events: vec![Event::NavigationIntegration {
                        id: "evt-nav-denied".to_string(),
                        timestamp: now_ms(),
                        payload: NavigationIntegrationPayload {
                            provider: NavigationProvider::ReactNavigation,
                            hierarchy: true,
                            stack: false,
                            tabs: false,
                            params: true,
                        },
                    }],
                },
            )
            .expect("batch handled");
        assert_eq!(rejected.accepted, 0);
        assert_eq!(rejected.rejected, 1);
        storage.flush().await.expect("flush rejected");
        assert!(storage
            .get_navigation_integration(&logs_only)
            .await
            .expect("logs-only navigation")
            .is_none());
    }

    #[tokio::test]
    async fn persists_command_registry_history_and_capability_enforcement() {
        use reactocrown_protocol::{
            CommandDescriptorPayload, CommandParameterPayload, CommandParameterType,
            CommandRegistryPayload,
        };

        let storage = Storage::open_in_memory(StorageConfig::default()).expect("storage");
        let core = Core::with_storage_and_ttl(Some(storage.clone()), Duration::from_secs(60));
        let (session_id, _, _) = core
            .register_session(metadata(), vec![Capability::Logs, Capability::Commands])
            .unwrap();
        let token = core.pairing_info().token;
        let registry_event = Event::CommandRegistry {
            id: "evt-cmd-reg-1".to_string(),
            timestamp: now_ms(),
            payload: CommandRegistryPayload {
                registry_revision: 1,
                captured_at_ms: now_ms(),
                truncated: false,
                commands: vec![CommandDescriptorPayload {
                    id: "demo.echo".to_string(),
                    name: "Echo".to_string(),
                    description: "Echo a synthetic value".to_string(),
                    parameters: vec![CommandParameterPayload {
                        name: "scope".to_string(),
                        label: "Scope".to_string(),
                        parameter_type: CommandParameterType::String,
                        required: true,
                        description: None,
                        options: None,
                    }],
                    destructive: false,
                    mutating: true,
                    shortcut: None,
                }],
            },
        };
        let outcome = core
            .handle_batch(&session_id, batch(1, vec![registry_event]))
            .unwrap();
        assert_eq!(outcome.accepted, 1);
        assert!(core.is_command_registered(&session_id, "demo.echo"));
        assert!(!core.is_command_registered(&session_id, "demo.missing"));

        core.record_command_execution(CommandExecutionInput {
            session_id: session_id.clone(),
            request_id: "cmd-req-1".to_string(),
            command_id: "demo.echo".to_string(),
            command_name: "Echo".to_string(),
            params: serde_json::json!({ "scope": "synthetic", "password": "raw-password" }),
            status: "success".to_string(),
            result: Some(serde_json::json!({
                "visible": "Synthetic result",
                "apiToken": "raw-api-token",
                "token": token,
            })),
            result_truncated: false,
            error: None,
            duration_ms: Some(5),
            started_at_ms: now_ms().saturating_sub(5),
            executed_at_ms: now_ms(),
        });
        storage.flush().await.expect("flush commands");
        let registry = storage
            .get_command_registry(&session_id)
            .await
            .expect("registry")
            .expect("present");
        assert_eq!(registry.commands.len(), 1);
        let history = storage
            .list_command_history(&session_id, None, None)
            .await
            .expect("history");
        assert_eq!(history.len(), 1);
        let encoded = serde_json::to_string(&history).expect("serialize history");
        assert!(encoded.contains("raw-password"));
        assert!(encoded.contains("raw-api-token"));
        assert!(encoded.contains(&token));
        assert!(encoded.contains("Synthetic result"));

        // Sessions without the commands capability reject registry events.
        let (logs_only, _, _) = core
            .register_session(
                ClientMetadata {
                    device_id: Some("commands-logs-only".to_string()),
                    ..metadata()
                },
                vec![Capability::Logs],
            )
            .expect("register logs-only session");
        let rejected = core
            .handle_batch(
                &logs_only,
                EventBatchPayload {
                    seq: 1,
                    dropped: 0,
                    events: vec![Event::CommandRegistry {
                        id: "evt-cmd-denied".to_string(),
                        timestamp: now_ms(),
                        payload: CommandRegistryPayload {
                            registry_revision: 1,
                            captured_at_ms: now_ms(),
                            truncated: false,
                            commands: vec![],
                        },
                    }],
                },
            )
            .expect("batch handled");
        assert_eq!(rejected.accepted, 0);
        assert_eq!(rejected.rejected, 1);

        core.disconnect_session(&session_id).expect("disconnect");
        assert!(!core.is_command_registered(&session_id, "demo.echo"));
    }
}
