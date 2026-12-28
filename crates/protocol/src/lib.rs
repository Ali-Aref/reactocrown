//! Canonical v1 wire types and strict validators for the ReactoCrown protocol.
//!
//! The JSON Schema files under `schemas/v1/` and the cross-language fixtures
//! under `schemas/fixtures/` are the contract shared with `@reactocrown/protocol`.
//! Validation is intentionally manual and order-stable so both languages reject
//! the same malformed or out-of-bounds documents with the same error codes.

use std::collections::HashMap;
use std::fmt;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use thiserror::Error;

pub const PROTOCOL_VERSION: u32 = 1;

/// Maximum serialized text frame accepted in either direction (bytes).
pub const MAX_FRAME_BYTES: usize = 48 * 1024 * 1024;
/// Maximum serialized bytes of all events in a single batch.
pub const MAX_BATCH_BYTES: usize = 40 * 1024 * 1024;
/// Maximum serialized bytes of one event.
pub const MAX_EVENT_BYTES: usize = 32 * 1024 * 1024;
/// Maximum events in a single batch.
pub const MAX_EVENTS_PER_BATCH: usize = 100;
/// Maximum characters for a log message or stack trace.
pub const MAX_TEXT_CHARS: usize = 8192;
/// Maximum arguments attached to one log event.
pub const MAX_ARGS: usize = 20;
/// Maximum JSON container nesting depth in structured arguments.
pub const MAX_JSON_DEPTH: usize = 8;
/// Maximum characters for any identifier.
pub const MAX_ID_CHARS: usize = 64;
/// Maximum characters for a pairing credential.
pub const MAX_PAIRING_TOKEN_CHARS: usize = 128;
/// Maximum characters for a source field.
pub const MAX_SOURCE_CHARS: usize = 128;
/// Maximum characters for a rejection message.
pub const MAX_REJECTION_MESSAGE_CHARS: usize = 512;
/// Maximum advertised frame size in control.welcome. Kept at the legacy v1
/// ceiling so older strict v1 clients can still parse the welcome message.
pub const MAX_WELCOME_FRAME_BYTES: usize = 1_048_576;
/// Maximum serialized payload bytes accepted in control.capture_policy. Kept
/// at the legacy v1 ceiling so older strict v1 clients can parse the policy.
pub const MAX_CAPTURE_POLICY_PAYLOAD_BYTES: u64 = 65_536;
/// Maximum characters for a captured network request URL.
pub const MAX_NETWORK_URL_CHARS: usize = 65_536;
/// Maximum headers captured per request/response.
pub const MAX_NETWORK_HEADERS: usize = 512;
/// Maximum header name characters.
pub const MAX_NETWORK_HEADER_KEY_CHARS: usize = 256;
/// Maximum header value characters.
pub const MAX_NETWORK_HEADER_VALUE_CHARS: usize = 65_536;
/// Maximum characters in a captured request/response body string.
pub const MAX_NETWORK_BODY_STRING_CHARS: usize = MAX_EVENT_BYTES;
/// Maximum items/properties in a captured body.
pub const MAX_NETWORK_BODY_ITEMS: usize = 1_000_000;
/// Maximum duration or timing phase accepted in milliseconds (1 hour).
pub const MAX_NETWORK_TIMING_MS: u64 = 3_600_000;
/// Server heartbeat configuration defaults.
pub const DEFAULT_HEARTBEAT_INTERVAL_MS: u64 = 15_000;
pub const DEFAULT_HEARTBEAT_TIMEOUT_MS: u64 = 45_000;
/// Server-side outbound queue recommendation sent to clients.
pub const DEFAULT_MAX_QUEUE_EVENTS: usize = 500;
/// Maximum concurrent WebSocket connections accepted by one server.
pub const MAX_CONNECTIONS: usize = 16;
/// Maximum characters for a state store display name.
pub const MAX_STATE_NAME_CHARS: usize = 64;
/// Maximum characters for an escaped state path or path pattern.
pub const MAX_STATE_PATH_CHARS: usize = 256;
/// Maximum state changes attached to one `state.update` event.
pub const MAX_STATE_CHANGES: usize = 50;
/// Maximum editable path allowlist entries advertised for one store.
pub const MAX_STATE_ALLOWED_PATHS: usize = 16;
/// Maximum characters for strings inside captured state values.
pub const MAX_STATE_STRING_CHARS: usize = 4096;
/// Maximum items or properties in captured state containers.
pub const MAX_STATE_ITEMS: usize = 50;
/// Maximum characters for a state edit rejection message.
pub const MAX_STATE_EDIT_ERROR_CHARS: usize = 256;
/// Maximum characters for a single scalar edit value.
pub const MAX_STATE_EDIT_TEXT_CHARS: usize = 1024;
/// Largest integer revision that stays exact in both Rust and JavaScript.
pub const MAX_SAFE_INTEGER: u64 = 9_007_199_254_740_991;

/// Maximum characters for a storage provider display name.
pub const MAX_STORAGE_PROVIDER_NAME_CHARS: usize = 64;
/// Maximum characters for a storage key.
pub const MAX_STORAGE_KEY_CHARS: usize = 256;
/// Maximum allowed mutation keys advertised by one storage provider.
pub const MAX_STORAGE_ALLOWED_KEYS: usize = 64;
/// Maximum rows in one paginated storage key listing.
pub const MAX_STORAGE_PAGE_LIMIT: usize = 50;
/// Maximum characters in a storage Inline preview.
pub const MAX_STORAGE_PREVIEW_CHARS: usize = 192;
/// Maximum characters in a storage search term.
pub const MAX_STORAGE_SEARCH_CHARS: usize = 128;
/// Maximum characters in a storage error message.
pub const MAX_STORAGE_ERROR_CHARS: usize = 256;
/// Maximum string characters in a captured storage value.
pub const MAX_STORAGE_VALUE_STRING_CHARS: usize = 32768;
/// Maximum string characters in a storage write value.
pub const MAX_STORAGE_WRITE_STRING_CHARS: usize = 4096;
/// Maximum items or properties in a captured storage value.
pub const MAX_STORAGE_VALUE_ITEMS: usize = 50;
/// Maximum paginated storage key offset accepted on the wire.
pub const MAX_STORAGE_KEY_OFFSET: u64 = 1_000_000;

/// Maximum characters for strings inside a query or mutation key.
pub const MAX_QUERY_KEY_STRING_CHARS: usize = 1024;
/// Maximum items or properties inside a query or mutation key.
pub const MAX_QUERY_KEY_ITEMS: usize = 32;
/// Maximum characters for strings inside captured cached query/mutation values.
pub const MAX_QUERY_VALUE_STRING_CHARS: usize = 32768;
/// Maximum items or properties inside captured cached query/mutation values.
pub const MAX_QUERY_VALUE_ITEMS: usize = 50;
/// Maximum characters for query action rejection messages.
pub const MAX_QUERY_ERROR_CHARS: usize = 256;
/// Maximum observers reported for one query.
pub const MAX_QUERY_OBSERVERS: u64 = 64;
/// Maximum retry/failure counter accepted on the wire.
pub const MAX_QUERY_FAILURE_COUNT: u64 = 1_000_000;

/// Maximum nodes in one navigation state snapshot.
pub const MAX_NAVIGATION_NODES: usize = 200;
/// Maximum depth of the normalized route hierarchy.
pub const MAX_NAVIGATION_DEPTH: u32 = 16;
/// Maximum characters for a route or navigator name.
pub const MAX_NAVIGATION_NAME_CHARS: usize = 128;
/// Maximum characters for a route path.
pub const MAX_NAVIGATION_PATH_CHARS: usize = 512;
/// Maximum characters for a navigation history label.
pub const MAX_NAVIGATION_LABEL_CHARS: usize = 256;
/// Maximum characters for strings inside route params.
pub const MAX_NAVIGATION_PARAM_STRING_CHARS: usize = 1024;
/// Maximum items or properties inside route params.
pub const MAX_NAVIGATION_PARAM_ITEMS: usize = 32;
/// Maximum stack depth reported in a navigation history action.
pub const MAX_NAVIGATION_STACK_DEPTH: u32 = 64;

/// Maximum commands accepted in one command registry snapshot.
pub const MAX_COMMAND_REGISTRY_COMMANDS: usize = 50;
/// Maximum parameters declared by one registered command.
pub const MAX_COMMAND_PARAMETERS: usize = 16;
/// Maximum characters for a command identifier.
pub const MAX_COMMAND_ID_CHARS: usize = 64;
/// Maximum characters for a command display name.
pub const MAX_COMMAND_NAME_CHARS: usize = 64;
/// Maximum characters for a command description.
pub const MAX_COMMAND_DESCRIPTION_CHARS: usize = 256;
/// Maximum characters for a command parameter name.
pub const MAX_COMMAND_PARAM_NAME_CHARS: usize = 32;
/// Maximum characters for a command parameter label.
pub const MAX_COMMAND_PARAM_LABEL_CHARS: usize = 64;
/// Maximum select options for one command parameter.
pub const MAX_COMMAND_PARAM_OPTIONS: usize = 32;
/// Maximum characters for a select option.
pub const MAX_COMMAND_PARAM_OPTION_CHARS: usize = 64;
/// Maximum characters for an optional shortcut label.
pub const MAX_COMMAND_SHORTCUT_CHARS: usize = 32;
/// Maximum characters for a command string parameter value.
pub const MAX_COMMAND_PARAM_VALUE_CHARS: usize = 1024;
/// Maximum characters for strings inside a command result.
pub const MAX_COMMAND_RESULT_STRING_CHARS: usize = 4096;
/// Maximum items or properties inside a command result.
pub const MAX_COMMAND_RESULT_ITEMS: usize = 50;
/// Maximum serialized bytes for one command result.
pub const MAX_COMMAND_RESULT_BYTES: usize = 16 * 1024;
/// Maximum characters for a command error message.
pub const MAX_COMMAND_ERROR_CHARS: usize = 256;
/// Maximum duration accepted for a command result.
pub const MAX_COMMAND_DURATION_MS: u64 = 3_600_000;

#[derive(Debug, Error, Clone, PartialEq, Eq)]
pub enum ProtocolError {
    #[error("Frame exceeds the maximum size of {MAX_FRAME_BYTES} bytes.")]
    FrameTooLarge,
    #[error("Message is not valid JSON.")]
    InvalidJson,
    #[error("Message envelope does not match protocol v1.")]
    InvalidEnvelope,
    #[error("Unsupported protocol version {0}. Server supports version {PROTOCOL_VERSION}.")]
    UnsupportedProtocol(u32),
    #[error("Unknown message type.")]
    UnknownMessageType,
    #[error("Message payload is invalid: {0}")]
    InvalidPayload(&'static str),
    #[error("Batch exceeds {MAX_EVENTS_PER_BATCH} events.")]
    TooManyEvents,
    #[error("An event exceeds the maximum serialized size.")]
    EventTooLarge,
    #[error("Batch exceeds the maximum serialized size.")]
    BatchTooLarge,
    #[error("Text exceeds the maximum allowed length.")]
    TextTooLong,
    #[error("Structured JSON exceeds the maximum nesting depth.")]
    NestedTooDeep,
}

impl ProtocolError {
    /// Wire rejection code for this validation failure.
    pub fn rejection_code(&self) -> &'static str {
        match self {
            Self::FrameTooLarge => "frame_too_large",
            Self::UnsupportedProtocol(_) => "unsupported_protocol",
            Self::InvalidJson
            | Self::InvalidEnvelope
            | Self::UnknownMessageType
            | Self::InvalidPayload(_)
            | Self::TooManyEvents
            | Self::EventTooLarge
            | Self::BatchTooLarge
            | Self::TextTooLong
            | Self::NestedTooDeep => "malformed",
        }
    }

    /// Safe, bounded message suitable for a `control.rejected` frame.
    pub fn rejection_message(&self) -> String {
        let message = self.to_string();
        if message.chars().count() > MAX_REJECTION_MESSAGE_CHARS {
            let truncated: String = message.chars().take(MAX_REJECTION_MESSAGE_CHARS).collect();
            truncated
        } else {
            message
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Capability {
    Logs,
    Network,
    State,
    Storage,
    Queries,
    Navigation,
    Commands,
}

impl Capability {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Logs => "logs",
            Self::Network => "network",
            Self::State => "state",
            Self::Storage => "storage",
            Self::Queries => "queries",
            Self::Navigation => "navigation",
            Self::Commands => "commands",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum HttpMethod {
    Get,
    Post,
    Put,
    Patch,
    Delete,
    Head,
    Options,
}

impl HttpMethod {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Get => "GET",
            Self::Post => "POST",
            Self::Put => "PUT",
            Self::Patch => "PATCH",
            Self::Delete => "DELETE",
            Self::Head => "HEAD",
            Self::Options => "OPTIONS",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "GET" => Some(Self::Get),
            "POST" => Some(Self::Post),
            "PUT" => Some(Self::Put),
            "PATCH" => Some(Self::Patch),
            "DELETE" => Some(Self::Delete),
            "HEAD" => Some(Self::Head),
            "OPTIONS" => Some(Self::Options),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NetworkTransport {
    Fetch,
    Xhr,
    Websocket,
}

impl NetworkTransport {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Fetch => "fetch",
            Self::Xhr => "xhr",
            Self::Websocket => "websocket",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "fetch" => Some(Self::Fetch),
            "xhr" => Some(Self::Xhr),
            "websocket" => Some(Self::Websocket),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NetworkWebSocketOutcome {
    Closed,
    Failed,
}

impl NetworkWebSocketOutcome {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Closed => "closed",
            Self::Failed => "failed",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NetworkBodyOmittedReason {
    CaptureDisabled,
    Empty,
    TooLarge,
    Streaming,
    Unsupported,
    ReadError,
}

impl NetworkBodyOmittedReason {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::CaptureDisabled => "capture_disabled",
            Self::Empty => "empty",
            Self::TooLarge => "too_large",
            Self::Streaming => "streaming",
            Self::Unsupported => "unsupported",
            Self::ReadError => "read_error",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "capture_disabled" => Some(Self::CaptureDisabled),
            "empty" => Some(Self::Empty),
            "too_large" => Some(Self::TooLarge),
            "streaming" => Some(Self::Streaming),
            "unsupported" => Some(Self::Unsupported),
            "read_error" => Some(Self::ReadError),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LogLevel {
    Trace,
    Debug,
    Info,
    Warning,
    Error,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ClientMetadata {
    pub name: String,
    pub version: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub platform: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub device_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub device_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub app_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub app_version: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub os_version: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub runtime_version: Option<String>,
}

#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HelloPayload {
    pub protocol_version: u32,
    pub client: ClientMetadata,
    pub capabilities: Vec<Capability>,
    pub pairing_token: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resume_token: Option<String>,
}

impl fmt::Debug for HelloPayload {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("HelloPayload")
            .field("protocol_version", &self.protocol_version)
            .field("client", &self.client)
            .field("capabilities", &self.capabilities)
            .finish()
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct LogEntryPayload {
    pub level: LogLevel,
    pub message: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub args: Option<Vec<Value>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stack: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DeviceInfoPayload {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub app_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub app_version: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub platform: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub device_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub os_version: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub runtime_version: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NetworkBody {
    pub value: Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bytes: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub truncated: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NetworkTiming {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dns_ms: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub connect_ms: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tls_ms: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub waiting_ms: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub download_ms: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NetworkStartPayload {
    pub request_id: String,
    pub method: HttpMethod,
    pub url: String,
    pub transport: NetworkTransport,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub request_headers: Option<std::collections::BTreeMap<String, String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub request_body: Option<NetworkBody>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub request_body_omitted: Option<NetworkBodyOmittedReason>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub request_size_bytes: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NetworkCompletePayload {
    pub request_id: String,
    pub status: u16,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub status_text: Option<String>,
    pub duration_ms: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub response_headers: Option<std::collections::BTreeMap<String, String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub response_body: Option<NetworkBody>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub response_body_omitted: Option<NetworkBodyOmittedReason>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub request_size_bytes: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub response_size_bytes: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub timing: Option<NetworkTiming>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NetworkFailurePayload {
    pub request_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration_ms: Option<u64>,
    pub error_message: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub timed_out: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NetworkCancelPayload {
    pub request_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration_ms: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NetworkWebSocketStartPayload {
    pub request_id: String,
    pub url: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NetworkWebSocketOpenPayload {
    pub request_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NetworkWebSocketEndPayload {
    pub request_id: String,
    pub outcome: NetworkWebSocketOutcome,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub close_code: Option<u16>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum StateChangeKind {
    Set,
    Delete,
}

impl StateChangeKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Set => "set",
            Self::Delete => "delete",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "set" => Some(Self::Set),
            "delete" => Some(Self::Delete),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StateSnapshotPayload {
    pub store_id: String,
    pub name: String,
    pub revision: u64,
    pub snapshot: Value,
    #[serde(default)]
    pub editable: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub allowed_paths: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub truncated: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StateChange {
    pub path: String,
    pub kind: StateChangeKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub previous: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub value: Option<Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StateUpdatePayload {
    pub store_id: String,
    pub revision: u64,
    pub changes: Vec<StateChange>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StateEditPayload {
    pub request_id: String,
    pub store_id: String,
    pub path: String,
    pub value: Value,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expected_revision: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StateResyncPayload {
    pub request_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub store_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StateEditResultPayload {
    pub request_id: String,
    pub store_id: String,
    pub path: String,
    pub ok: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub revision: Option<u64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum StorageAdapter {
    Mmkv,
    AsyncStorage,
}

impl StorageAdapter {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Mmkv => "mmkv",
            Self::AsyncStorage => "async-storage",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "mmkv" => Some(Self::Mmkv),
            "async-storage" => Some(Self::AsyncStorage),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum StorageValueType {
    String,
    Number,
    Boolean,
    Buffer,
    Unsupported,
}

impl StorageValueType {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::String => "string",
            Self::Number => "number",
            Self::Boolean => "boolean",
            Self::Buffer => "buffer",
            Self::Unsupported => "unsupported",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "string" => Some(Self::String),
            "number" => Some(Self::Number),
            "boolean" => Some(Self::Boolean),
            "buffer" => Some(Self::Buffer),
            "unsupported" => Some(Self::Unsupported),
            _ => None,
        }
    }

    pub fn is_supported_read(self) -> bool {
        !matches!(self, Self::Unsupported)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum StorageWritableType {
    String,
    Number,
    Boolean,
}

impl StorageWritableType {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::String => "string",
            Self::Number => "number",
            Self::Boolean => "boolean",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "string" => Some(Self::String),
            "number" => Some(Self::Number),
            "boolean" => Some(Self::Boolean),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum StorageOperation {
    List,
    Get,
    Add,
    Edit,
    Delete,
    Clear,
}

impl StorageOperation {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::List => "list",
            Self::Get => "get",
            Self::Add => "add",
            Self::Edit => "edit",
            Self::Delete => "delete",
            Self::Clear => "clear",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "list" => Some(Self::List),
            "get" => Some(Self::Get),
            "add" => Some(Self::Add),
            "edit" => Some(Self::Edit),
            "delete" => Some(Self::Delete),
            "clear" => Some(Self::Clear),
            _ => None,
        }
    }

    pub fn is_mutation(self) -> bool {
        matches!(self, Self::Add | Self::Edit | Self::Delete | Self::Clear)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StorageUnsupportedReason {
    Unreadable,
    UnsupportedType,
    ReadError,
}

impl StorageUnsupportedReason {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Unreadable => "unreadable",
            Self::UnsupportedType => "unsupported_type",
            Self::ReadError => "read_error",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "unreadable" => Some(Self::Unreadable),
            "unsupported_type" => Some(Self::UnsupportedType),
            "read_error" => Some(Self::ReadError),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StorageProviderPayload {
    pub provider_id: String,
    pub name: String,
    pub adapter: StorageAdapter,
    pub readable_types: Vec<StorageValueType>,
    pub writable_types: Vec<StorageWritableType>,
    pub mutations_enabled: bool,
    pub allowed_keys: Vec<String>,
    pub can_add: bool,
    pub can_edit: bool,
    pub can_delete: bool,
    pub can_clear: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StorageKeyRow {
    pub key: String,
    #[serde(rename = "type")]
    pub value_type: StorageValueType,
    pub size_bytes: u64,
    pub preview: String,
    pub truncated: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unsupported_reason: Option<StorageUnsupportedReason>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StorageValueDetail {
    pub key: String,
    #[serde(rename = "type")]
    pub value_type: StorageValueType,
    pub size_bytes: u64,
    pub preview: String,
    pub truncated: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unsupported_reason: Option<StorageUnsupportedReason>,
    pub value: Value,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StorageListPage {
    pub provider_id: String,
    pub keys: Vec<StorageKeyRow>,
    pub total_keys: u64,
    pub matched_keys: u64,
    pub scanned_keys: u64,
    pub has_more: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub next_offset: Option<u64>,
    pub keys_truncated: bool,
    pub refreshed_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StorageRequestPayload {
    pub request_id: String,
    pub provider_id: String,
    pub operation: StorageOperation,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub search: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub offset: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub limit: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub key: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub value_type: Option<StorageWritableType>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub value: Option<Value>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StorageResponsePayload {
    pub request_id: String,
    pub provider_id: String,
    pub operation: StorageOperation,
    pub ok: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub list: Option<StorageListPage>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub item: Option<StorageValueDetail>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub changed: Option<bool>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum QueryStatus {
    Pending,
    Error,
    Success,
}

impl QueryStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Pending => "pending",
            Self::Error => "error",
            Self::Success => "success",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "pending" => Some(Self::Pending),
            "error" => Some(Self::Error),
            "success" => Some(Self::Success),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum QueryFetchStatus {
    Fetching,
    Paused,
    Idle,
}

impl QueryFetchStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Fetching => "fetching",
            Self::Paused => "paused",
            Self::Idle => "idle",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "fetching" => Some(Self::Fetching),
            "paused" => Some(Self::Paused),
            "idle" => Some(Self::Idle),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum QueryMutationStatus {
    Idle,
    Pending,
    Success,
    Error,
}

impl QueryMutationStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Idle => "idle",
            Self::Pending => "pending",
            Self::Success => "success",
            Self::Error => "error",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "idle" => Some(Self::Idle),
            "pending" => Some(Self::Pending),
            "success" => Some(Self::Success),
            "error" => Some(Self::Error),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum QueryAction {
    Refetch,
    Invalidate,
    Reset,
    Remove,
}

impl QueryAction {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Refetch => "refetch",
            Self::Invalidate => "invalidate",
            Self::Reset => "reset",
            Self::Remove => "remove",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "refetch" => Some(Self::Refetch),
            "invalidate" => Some(Self::Invalidate),
            "reset" => Some(Self::Reset),
            "remove" => Some(Self::Remove),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum QueryOperation {
    Resync,
    GetQuery,
    GetMutation,
    Action,
}

impl QueryOperation {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Resync => "resync",
            Self::GetQuery => "get_query",
            Self::GetMutation => "get_mutation",
            Self::Action => "action",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum QueryRemovedKind {
    Query,
    Mutation,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum QueryNetworkMode {
    Online,
    Always,
    OfflineFirst,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct QueryIntegrationPayload {
    pub actions: Vec<QueryAction>,
    pub queries_truncated: bool,
    pub mutations_truncated: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct QueryMetadataPayload {
    pub query_id: String,
    pub query_key: Value,
    pub status: QueryStatus,
    pub fetch_status: QueryFetchStatus,
    pub stale: bool,
    pub invalidated: bool,
    pub active: bool,
    pub observer_count: u32,
    pub data_updated_at: u64,
    pub error_updated_at: u64,
    pub fetch_failure_count: u64,
    pub has_data: bool,
    pub has_error: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MutationMetadataPayload {
    pub mutation_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mutation_key: Option<Value>,
    pub status: QueryMutationStatus,
    pub paused: bool,
    pub submitted_at: u64,
    pub failure_count: u64,
    pub has_variables: bool,
    pub has_data: bool,
    pub has_error: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct QueryRemovedPayload {
    pub kind: QueryRemovedKind,
    pub target_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct QueryConfigSummary {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stale_time_ms: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gc_time_ms: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub retry: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub refetch_on_window_focus: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub network_mode: Option<QueryNetworkMode>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct QueryDetailPayload {
    pub query_id: String,
    pub query_key: Value,
    pub status: QueryStatus,
    pub fetch_status: QueryFetchStatus,
    pub stale: bool,
    pub invalidated: bool,
    pub active: bool,
    pub observer_count: u32,
    pub data_updated_at: u64,
    pub error_updated_at: u64,
    pub fetch_failure_count: u64,
    pub has_data: bool,
    pub has_error: bool,
    pub data: Value,
    pub data_truncated: bool,
    pub data_bytes: u64,
    pub error: Value,
    pub error_truncated: bool,
    pub config: QueryConfigSummary,
    pub captured_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MutationDetailPayload {
    pub mutation_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mutation_key: Option<Value>,
    pub status: QueryMutationStatus,
    pub paused: bool,
    pub submitted_at: u64,
    pub failure_count: u64,
    pub has_variables: bool,
    pub has_data: bool,
    pub has_error: bool,
    pub variables: Value,
    pub variables_truncated: bool,
    pub variables_bytes: u64,
    pub data: Value,
    pub data_truncated: bool,
    pub data_bytes: u64,
    pub error: Value,
    pub error_truncated: bool,
    pub captured_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct QueryRequestPayload {
    pub request_id: String,
    pub operation: QueryOperation,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub query_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mutation_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub action: Option<QueryAction>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct QueryResponsePayload {
    pub request_id: String,
    pub operation: QueryOperation,
    pub ok: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub query_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mutation_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub action: Option<QueryAction>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub query: Option<QueryDetailPayload>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mutation: Option<MutationDetailPayload>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub changed: Option<bool>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum NavigationProvider {
    ExpoRouter,
    ReactNavigation,
}

impl NavigationProvider {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::ExpoRouter => "expo-router",
            Self::ReactNavigation => "react-navigation",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NavigationNodeKind {
    Navigator,
    Screen,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NavigationNavigatorType {
    Root,
    Stack,
    Tabs,
    Drawer,
    Other,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum NavigationActionKind {
    Initial,
    RouteChange,
    Back,
}

impl NavigationActionKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Initial => "initial",
            Self::RouteChange => "route_change",
            Self::Back => "back",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NavigationIntegrationPayload {
    pub provider: NavigationProvider,
    pub hierarchy: bool,
    pub stack: bool,
    pub tabs: bool,
    pub params: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NavigationNodePayload {
    pub node_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent_id: Option<String>,
    pub kind: NavigationNodeKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub navigator_type: Option<NavigationNavigatorType>,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    pub depth: u32,
    pub active: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stack_index: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tab_index: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub params: Option<Value>,
    pub params_truncated: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NavigationStatePayload {
    pub state_revision: u64,
    pub current_route_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub previous_route_id: Option<String>,
    pub captured_at_ms: u64,
    pub routes_truncated: bool,
    pub nodes: Vec<NavigationNodePayload>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct NavigationActionPayload {
    pub action_id: String,
    pub kind: NavigationActionKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub from_label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub from_path: Option<String>,
    pub to_label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub to_path: Option<String>,
    pub to_route_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stack_depth: Option<u32>,
    pub timestamp_ms: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CommandParameterType {
    String,
    Number,
    Boolean,
    Select,
}

impl CommandParameterType {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::String => "string",
            Self::Number => "number",
            Self::Boolean => "boolean",
            Self::Select => "select",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CommandParameterPayload {
    pub name: String,
    pub label: String,
    #[serde(rename = "type")]
    pub parameter_type: CommandParameterType,
    pub required: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub options: Option<Vec<String>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CommandDescriptorPayload {
    pub id: String,
    pub name: String,
    pub description: String,
    pub parameters: Vec<CommandParameterPayload>,
    pub destructive: bool,
    pub mutating: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shortcut: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CommandRegistryPayload {
    pub registry_revision: u64,
    pub captured_at_ms: u64,
    pub truncated: bool,
    pub commands: Vec<CommandDescriptorPayload>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CommandRequestPayload {
    pub request_id: String,
    pub command_id: String,
    pub params: Value,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CommandResponsePayload {
    pub request_id: String,
    pub command_id: String,
    pub ok: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub result: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub result_truncated: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration_ms: Option<u64>,
}

/// Server-to-client capture policy broadcast after welcome and when the desktop
/// capture settings change. Clients may only narrow their own limits; this
/// message can never widen client capture.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CapturePolicyPayload {
    pub max_message_chars: u64,
    pub max_queue_events: u64,
    pub max_payload_bytes: u64,
    pub excluded_endpoints: Vec<String>,
    pub allow_network_bodies: bool,
}

impl Default for CapturePolicyPayload {
    fn default() -> Self {
        Self {
            max_message_chars: MAX_TEXT_CHARS as u64,
            max_queue_events: DEFAULT_MAX_QUEUE_EVENTS as u64,
            max_payload_bytes: MAX_CAPTURE_POLICY_PAYLOAD_BYTES,
            excluded_endpoints: Vec::new(),
            allow_network_bodies: true,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type")]
pub enum Event {
    #[serde(rename = "log.entry")]
    LogEntry {
        id: String,
        timestamp: u64,
        payload: LogEntryPayload,
    },
    #[serde(rename = "device.info")]
    DeviceInfo {
        id: String,
        timestamp: u64,
        payload: DeviceInfoPayload,
    },
    #[serde(rename = "network.start")]
    NetworkStart {
        id: String,
        timestamp: u64,
        payload: NetworkStartPayload,
    },
    #[serde(rename = "network.complete")]
    NetworkComplete {
        id: String,
        timestamp: u64,
        payload: NetworkCompletePayload,
    },
    #[serde(rename = "network.failure")]
    NetworkFailure {
        id: String,
        timestamp: u64,
        payload: NetworkFailurePayload,
    },
    #[serde(rename = "network.cancel")]
    NetworkCancel {
        id: String,
        timestamp: u64,
        payload: NetworkCancelPayload,
    },
    #[serde(rename = "network.websocket.start")]
    NetworkWebSocketStart {
        id: String,
        timestamp: u64,
        payload: NetworkWebSocketStartPayload,
    },
    #[serde(rename = "network.websocket.open")]
    NetworkWebSocketOpen {
        id: String,
        timestamp: u64,
        payload: NetworkWebSocketOpenPayload,
    },
    #[serde(rename = "network.websocket.end")]
    NetworkWebSocketEnd {
        id: String,
        timestamp: u64,
        payload: NetworkWebSocketEndPayload,
    },
    #[serde(rename = "state.snapshot")]
    StateSnapshot {
        id: String,
        timestamp: u64,
        payload: StateSnapshotPayload,
    },
    #[serde(rename = "state.update")]
    StateUpdate {
        id: String,
        timestamp: u64,
        payload: StateUpdatePayload,
    },
    #[serde(rename = "storage.provider")]
    StorageProvider {
        id: String,
        timestamp: u64,
        payload: StorageProviderPayload,
    },
    #[serde(rename = "query.integration")]
    QueryIntegration {
        id: String,
        timestamp: u64,
        payload: QueryIntegrationPayload,
    },
    #[serde(rename = "query.query")]
    QueryMetadata {
        id: String,
        timestamp: u64,
        payload: QueryMetadataPayload,
    },
    #[serde(rename = "query.mutation")]
    MutationMetadata {
        id: String,
        timestamp: u64,
        payload: MutationMetadataPayload,
    },
    #[serde(rename = "query.removed")]
    QueryRemoved {
        id: String,
        timestamp: u64,
        payload: QueryRemovedPayload,
    },
    #[serde(rename = "navigation.integration")]
    NavigationIntegration {
        id: String,
        timestamp: u64,
        payload: NavigationIntegrationPayload,
    },
    #[serde(rename = "navigation.state")]
    NavigationState {
        id: String,
        timestamp: u64,
        payload: NavigationStatePayload,
    },
    #[serde(rename = "navigation.action")]
    NavigationAction {
        id: String,
        timestamp: u64,
        payload: NavigationActionPayload,
    },
    #[serde(rename = "command.registry")]
    CommandRegistry {
        id: String,
        timestamp: u64,
        payload: CommandRegistryPayload,
    },
}

impl Event {
    pub fn id(&self) -> &str {
        match self {
            Self::LogEntry { id, .. }
            | Self::DeviceInfo { id, .. }
            | Self::NetworkStart { id, .. }
            | Self::NetworkComplete { id, .. }
            | Self::NetworkFailure { id, .. }
            | Self::NetworkCancel { id, .. }
            | Self::NetworkWebSocketStart { id, .. }
            | Self::NetworkWebSocketOpen { id, .. }
            | Self::NetworkWebSocketEnd { id, .. }
            | Self::StateSnapshot { id, .. }
            | Self::StateUpdate { id, .. }
            | Self::StorageProvider { id, .. }
            | Self::QueryIntegration { id, .. }
            | Self::QueryMetadata { id, .. }
            | Self::MutationMetadata { id, .. }
            | Self::QueryRemoved { id, .. }
            | Self::NavigationIntegration { id, .. }
            | Self::NavigationState { id, .. }
            | Self::NavigationAction { id, .. }
            | Self::CommandRegistry { id, .. } => id,
        }
    }

    pub fn timestamp(&self) -> u64 {
        match self {
            Self::LogEntry { timestamp, .. }
            | Self::DeviceInfo { timestamp, .. }
            | Self::NetworkStart { timestamp, .. }
            | Self::NetworkComplete { timestamp, .. }
            | Self::NetworkFailure { timestamp, .. }
            | Self::NetworkCancel { timestamp, .. }
            | Self::NetworkWebSocketStart { timestamp, .. }
            | Self::NetworkWebSocketOpen { timestamp, .. }
            | Self::NetworkWebSocketEnd { timestamp, .. }
            | Self::StateSnapshot { timestamp, .. }
            | Self::StateUpdate { timestamp, .. }
            | Self::StorageProvider { timestamp, .. }
            | Self::QueryIntegration { timestamp, .. }
            | Self::QueryMetadata { timestamp, .. }
            | Self::MutationMetadata { timestamp, .. }
            | Self::QueryRemoved { timestamp, .. }
            | Self::NavigationIntegration { timestamp, .. }
            | Self::NavigationState { timestamp, .. }
            | Self::NavigationAction { timestamp, .. }
            | Self::CommandRegistry { timestamp, .. } => *timestamp,
        }
    }

    pub fn kind(&self) -> &'static str {
        match self {
            Self::LogEntry { .. } => "log.entry",
            Self::DeviceInfo { .. } => "device.info",
            Self::NetworkStart { .. } => "network.start",
            Self::NetworkComplete { .. } => "network.complete",
            Self::NetworkFailure { .. } => "network.failure",
            Self::NetworkCancel { .. } => "network.cancel",
            Self::NetworkWebSocketStart { .. } => "network.websocket.start",
            Self::NetworkWebSocketOpen { .. } => "network.websocket.open",
            Self::NetworkWebSocketEnd { .. } => "network.websocket.end",
            Self::StateSnapshot { .. } => "state.snapshot",
            Self::StateUpdate { .. } => "state.update",
            Self::StorageProvider { .. } => "storage.provider",
            Self::QueryIntegration { .. } => "query.integration",
            Self::QueryMetadata { .. } => "query.query",
            Self::MutationMetadata { .. } => "query.mutation",
            Self::QueryRemoved { .. } => "query.removed",
            Self::NavigationIntegration { .. } => "navigation.integration",
            Self::NavigationState { .. } => "navigation.state",
            Self::NavigationAction { .. } => "navigation.action",
            Self::CommandRegistry { .. } => "command.registry",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EventBatchPayload {
    pub seq: u64,
    #[serde(default)]
    pub dropped: u64,
    pub events: Vec<Event>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(deny_unknown_fields)]
pub struct PingPayload {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub nonce: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "type")]
pub enum ClientMessage {
    #[serde(rename = "control.hello")]
    Hello {
        v: u32,
        id: String,
        timestamp: u64,
        payload: Box<HelloPayload>,
    },
    #[serde(rename = "event.batch")]
    EventBatch {
        v: u32,
        id: String,
        timestamp: u64,
        payload: EventBatchPayload,
    },
    #[serde(rename = "control.ping")]
    Ping {
        v: u32,
        id: String,
        timestamp: u64,
        payload: PingPayload,
    },
    #[serde(rename = "control.state_edit_result")]
    StateEditResult {
        v: u32,
        id: String,
        timestamp: u64,
        payload: StateEditResultPayload,
    },
    #[serde(rename = "control.storage_response")]
    StorageResponse {
        v: u32,
        id: String,
        timestamp: u64,
        payload: StorageResponsePayload,
    },
    #[serde(rename = "control.query_response")]
    QueryResponse {
        v: u32,
        id: String,
        timestamp: u64,
        payload: Box<QueryResponsePayload>,
    },
    #[serde(rename = "control.command_response")]
    CommandResponse {
        v: u32,
        id: String,
        timestamp: u64,
        payload: Box<CommandResponsePayload>,
    },
}

impl ClientMessage {
    pub fn id(&self) -> &str {
        match self {
            Self::Hello { id, .. }
            | Self::EventBatch { id, .. }
            | Self::Ping { id, .. }
            | Self::StateEditResult { id, .. }
            | Self::StorageResponse { id, .. }
            | Self::QueryResponse { id, .. }
            | Self::CommandResponse { id, .. } => id,
        }
    }

    pub fn kind(&self) -> &'static str {
        match self {
            Self::Hello { .. } => "control.hello",
            Self::EventBatch { .. } => "event.batch",
            Self::Ping { .. } => "control.ping",
            Self::StateEditResult { .. } => "control.state_edit_result",
            Self::StorageResponse { .. } => "control.storage_response",
            Self::QueryResponse { .. } => "control.query_response",
            Self::CommandResponse { .. } => "control.command_response",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ServerInfo {
    pub name: String,
    pub version: String,
}

#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WelcomePayload {
    pub session_id: String,
    pub protocol_version: u32,
    pub server: ServerInfo,
    pub heartbeat_interval_ms: u64,
    pub heartbeat_timeout_ms: u64,
    pub max_frame_bytes: u64,
    pub max_batch_events: u64,
    pub max_queue_events: u64,
    pub resume: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resume_token: Option<String>,
    pub capabilities: Vec<Capability>,
}

impl fmt::Debug for WelcomePayload {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("WelcomePayload")
            .field("session_id", &self.session_id)
            .field("resume", &self.resume)
            .finish_non_exhaustive()
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AckPayload {
    #[serde(rename = "ref")]
    pub reference: String,
    pub seq: u64,
    pub accepted: u64,
    pub rejected: u64,
    pub duplicates: u64,
    pub dropped: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PongPayload {
    #[serde(rename = "ref")]
    pub reference: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub nonce: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RejectionCode {
    Unauthorized,
    UnsupportedProtocol,
    InvalidHandshake,
    Malformed,
    RateLimited,
    FrameTooLarge,
    ServerBusy,
    QueueOverflow,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RejectedPayload {
    pub code: RejectionCode,
    pub message: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub retry_after_ms: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "type")]
pub enum ServerMessage {
    #[serde(rename = "control.welcome")]
    Welcome {
        v: u32,
        id: String,
        timestamp: u64,
        payload: WelcomePayload,
    },
    #[serde(rename = "control.ack")]
    Ack {
        v: u32,
        id: String,
        timestamp: u64,
        payload: AckPayload,
    },
    #[serde(rename = "control.pong")]
    Pong {
        v: u32,
        id: String,
        timestamp: u64,
        payload: PongPayload,
    },
    #[serde(rename = "control.rejected")]
    Rejected {
        v: u32,
        id: String,
        timestamp: u64,
        payload: RejectedPayload,
    },
    #[serde(rename = "control.state_edit")]
    StateEdit {
        v: u32,
        id: String,
        timestamp: u64,
        payload: StateEditPayload,
    },
    #[serde(rename = "control.state_resync")]
    StateResync {
        v: u32,
        id: String,
        timestamp: u64,
        payload: StateResyncPayload,
    },
    #[serde(rename = "control.storage_request")]
    StorageRequest {
        v: u32,
        id: String,
        timestamp: u64,
        payload: StorageRequestPayload,
    },
    #[serde(rename = "control.query_request")]
    QueryRequest {
        v: u32,
        id: String,
        timestamp: u64,
        payload: QueryRequestPayload,
    },
    #[serde(rename = "control.command_request")]
    CommandRequest {
        v: u32,
        id: String,
        timestamp: u64,
        payload: CommandRequestPayload,
    },
    #[serde(rename = "control.capture_policy")]
    CapturePolicy {
        v: u32,
        id: String,
        timestamp: u64,
        payload: CapturePolicyPayload,
    },
}

impl ServerMessage {
    pub fn welcome(id: impl Into<String>, timestamp: u64, payload: WelcomePayload) -> Self {
        Self::Welcome {
            v: PROTOCOL_VERSION,
            id: id.into(),
            timestamp,
            payload,
        }
    }

    pub fn ack(id: impl Into<String>, timestamp: u64, payload: AckPayload) -> Self {
        Self::Ack {
            v: PROTOCOL_VERSION,
            id: id.into(),
            timestamp,
            payload,
        }
    }

    pub fn pong(
        id: impl Into<String>,
        timestamp: u64,
        reference: impl Into<String>,
        nonce: Option<String>,
    ) -> Self {
        Self::Pong {
            v: PROTOCOL_VERSION,
            id: id.into(),
            timestamp,
            payload: PongPayload {
                reference: reference.into(),
                nonce,
            },
        }
    }

    pub fn rejected(
        id: impl Into<String>,
        timestamp: u64,
        code: RejectionCode,
        message: impl Into<String>,
        retry_after_ms: Option<u64>,
    ) -> Self {
        Self::Rejected {
            v: PROTOCOL_VERSION,
            id: id.into(),
            timestamp,
            payload: RejectedPayload {
                code,
                message: message.into(),
                retry_after_ms,
            },
        }
    }

    pub fn state_edit(id: impl Into<String>, timestamp: u64, payload: StateEditPayload) -> Self {
        Self::StateEdit {
            v: PROTOCOL_VERSION,
            id: id.into(),
            timestamp,
            payload,
        }
    }

    pub fn state_resync(
        id: impl Into<String>,
        timestamp: u64,
        payload: StateResyncPayload,
    ) -> Self {
        Self::StateResync {
            v: PROTOCOL_VERSION,
            id: id.into(),
            timestamp,
            payload,
        }
    }

    pub fn storage_request(
        id: impl Into<String>,
        timestamp: u64,
        payload: StorageRequestPayload,
    ) -> Self {
        Self::StorageRequest {
            v: PROTOCOL_VERSION,
            id: id.into(),
            timestamp,
            payload,
        }
    }

    pub fn query_request(
        id: impl Into<String>,
        timestamp: u64,
        payload: QueryRequestPayload,
    ) -> Self {
        Self::QueryRequest {
            v: PROTOCOL_VERSION,
            id: id.into(),
            timestamp,
            payload,
        }
    }

    pub fn command_request(
        id: impl Into<String>,
        timestamp: u64,
        payload: CommandRequestPayload,
    ) -> Self {
        Self::CommandRequest {
            v: PROTOCOL_VERSION,
            id: id.into(),
            timestamp,
            payload,
        }
    }

    pub fn capture_policy(
        id: impl Into<String>,
        timestamp: u64,
        payload: CapturePolicyPayload,
    ) -> Self {
        Self::CapturePolicy {
            v: PROTOCOL_VERSION,
            id: id.into(),
            timestamp,
            payload,
        }
    }

    pub fn id(&self) -> &str {
        match self {
            Self::Welcome { id, .. }
            | Self::Ack { id, .. }
            | Self::Pong { id, .. }
            | Self::Rejected { id, .. }
            | Self::StateEdit { id, .. }
            | Self::StateResync { id, .. }
            | Self::StorageRequest { id, .. }
            | Self::QueryRequest { id, .. }
            | Self::CommandRequest { id, .. }
            | Self::CapturePolicy { id, .. } => id,
        }
    }
}

impl ClientMessage {
    pub fn to_json_string(&self) -> Result<String, ProtocolError> {
        serde_json::to_string(self).map_err(|_| ProtocolError::InvalidPayload("serialize"))
    }
}

impl ServerMessage {
    pub fn to_json_string(&self) -> Result<String, ProtocolError> {
        serde_json::to_string(self).map_err(|_| ProtocolError::InvalidPayload("serialize"))
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RawEnvelope {
    #[serde(rename = "type")]
    kind: String,
    v: u32,
    id: String,
    timestamp: u64,
    payload: Value,
}

fn is_valid_id(value: &str) -> bool {
    let count = value.chars().count();
    (1..=MAX_ID_CHARS).contains(&count)
        && value
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '.' | '_' | ':' | '-'))
}

fn is_valid_timestamp(value: u64) -> bool {
    value > 0
}

fn check_chars(value: &str, min: usize, max: usize) -> bool {
    let count = value.chars().count();
    count >= min && count <= max
}

fn check_metadata(metadata: &ClientMetadata) -> Result<(), ProtocolError> {
    if !check_chars(&metadata.name, 1, 64) || !check_chars(&metadata.version, 1, 32) {
        return Err(ProtocolError::InvalidPayload("client metadata"));
    }
    let optional_fields = [
        (metadata.platform.as_deref(), 32),
        (metadata.device_name.as_deref(), 128),
        (metadata.device_id.as_deref(), 128),
        (metadata.app_name.as_deref(), 128),
        (metadata.app_version.as_deref(), 64),
        (metadata.os_version.as_deref(), 64),
        (metadata.runtime_version.as_deref(), 64),
    ];
    for (value, max) in optional_fields {
        if let Some(text) = value {
            if !check_chars(text, 1, max) {
                return Err(ProtocolError::InvalidPayload("client metadata"));
            }
        }
    }
    Ok(())
}

fn json_depth(value: &Value) -> usize {
    match value {
        Value::Array(items) => 1 + items.iter().map(json_depth).max().unwrap_or(0),
        Value::Object(map) => 1 + map.values().map(json_depth).max().unwrap_or(0),
        _ => 0,
    }
}

fn is_single_line(value: &str) -> bool {
    !value.contains(['\r', '\n'])
}

fn validate_optional_single_line(
    value: Option<&String>,
    max_chars: usize,
    context: &'static str,
) -> Result<(), ProtocolError> {
    if let Some(text) = value {
        if !check_chars(text, 1, max_chars) || !is_single_line(text) {
            return Err(ProtocolError::InvalidPayload(context));
        }
    }
    Ok(())
}

fn validate_optional_millis(
    value: Option<u64>,
    context: &'static str,
) -> Result<(), ProtocolError> {
    if let Some(millis) = value {
        if millis > MAX_NETWORK_TIMING_MS {
            return Err(ProtocolError::InvalidPayload(context));
        }
    }
    Ok(())
}

fn validate_optional_bytes(value: Option<u64>, context: &'static str) -> Result<(), ProtocolError> {
    if let Some(bytes) = value {
        if bytes > 1_000_000_000 {
            return Err(ProtocolError::InvalidPayload(context));
        }
    }
    Ok(())
}

fn validate_header_map(
    headers: Option<&std::collections::BTreeMap<String, String>>,
    context: &'static str,
) -> Result<(), ProtocolError> {
    let Some(headers) = headers else {
        return Ok(());
    };
    if headers.len() > MAX_NETWORK_HEADERS {
        return Err(ProtocolError::InvalidPayload(context));
    }
    for (key, value) in headers {
        if !check_chars(key, 1, MAX_NETWORK_HEADER_KEY_CHARS)
            || !is_single_line(key)
            || value.chars().count() > MAX_NETWORK_HEADER_VALUE_CHARS
            || !is_single_line(value)
        {
            return Err(ProtocolError::InvalidPayload(context));
        }
    }
    Ok(())
}

fn validate_network_body(
    body: Option<&NetworkBody>,
    context: &'static str,
) -> Result<(), ProtocolError> {
    let Some(body) = body else {
        return Ok(());
    };
    if let Some(bytes) = body.bytes {
        if bytes > 1_000_000_000 {
            return Err(ProtocolError::InvalidPayload(context));
        }
    }
    match &body.value {
        Value::String(text) if text.len() > MAX_NETWORK_BODY_STRING_CHARS => {
            return Err(ProtocolError::InvalidPayload(context));
        }
        Value::Array(items) if items.len() > MAX_NETWORK_BODY_ITEMS => {
            return Err(ProtocolError::InvalidPayload(context));
        }
        Value::Object(map) if map.len() > MAX_NETWORK_BODY_ITEMS => {
            return Err(ProtocolError::InvalidPayload(context));
        }
        _ => {}
    }
    if json_depth(&body.value) > MAX_JSON_DEPTH {
        return Err(ProtocolError::NestedTooDeep);
    }
    Ok(())
}

fn validate_timing(
    timing: Option<&NetworkTiming>,
    context: &'static str,
) -> Result<(), ProtocolError> {
    let Some(timing) = timing else {
        return Ok(());
    };
    for value in [
        timing.dns_ms,
        timing.connect_ms,
        timing.tls_ms,
        timing.waiting_ms,
        timing.download_ms,
    ]
    .into_iter()
    .flatten()
    {
        if value > MAX_NETWORK_TIMING_MS {
            return Err(ProtocolError::InvalidPayload(context));
        }
    }
    Ok(())
}

fn validate_state_path(path: &str) -> bool {
    check_chars(path, 1, MAX_STATE_PATH_CHARS) && !path.chars().any(char::is_control)
}

fn validate_state_json_value(value: &Value) -> Result<(), ProtocolError> {
    if json_depth(value) > MAX_JSON_DEPTH {
        return Err(ProtocolError::NestedTooDeep);
    }
    match value {
        Value::String(text) => {
            if text.chars().count() > MAX_STATE_STRING_CHARS {
                return Err(ProtocolError::InvalidPayload("state string"));
            }
        }
        Value::Array(items) => {
            if items.len() > MAX_STATE_ITEMS {
                return Err(ProtocolError::InvalidPayload("state array"));
            }
            for item in items {
                validate_state_json_value(item)?;
            }
        }
        Value::Object(map) => {
            if map.len() > MAX_STATE_ITEMS {
                return Err(ProtocolError::InvalidPayload("state object"));
            }
            for item in map.values() {
                validate_state_json_value(item)?;
            }
        }
        _ => {}
    }
    Ok(())
}

fn validate_state_edit_value(value: &Value) -> Result<(), ProtocolError> {
    match value {
        Value::Null | Value::Bool(_) => Ok(()),
        Value::Number(number) => {
            if number.as_f64().is_some_and(|value| value.is_finite()) {
                Ok(())
            } else {
                Err(ProtocolError::InvalidPayload("state edit value"))
            }
        }
        Value::String(text) => {
            if text.chars().count() <= MAX_STATE_EDIT_TEXT_CHARS {
                Ok(())
            } else {
                Err(ProtocolError::InvalidPayload("state edit value"))
            }
        }
        _ => Err(ProtocolError::InvalidPayload("state edit value")),
    }
}

fn validate_state_snapshot(payload: &StateSnapshotPayload) -> Result<(), ProtocolError> {
    if !is_valid_id(&payload.store_id)
        || !check_chars(&payload.name, 1, MAX_STATE_NAME_CHARS)
        || !is_single_line(&payload.name)
        || payload.name.chars().any(char::is_control)
        || !(1..=MAX_SAFE_INTEGER).contains(&payload.revision)
    {
        return Err(ProtocolError::InvalidPayload("state.snapshot"));
    }
    validate_state_json_value(&payload.snapshot)?;
    if let Some(paths) = &payload.allowed_paths {
        if paths.len() > MAX_STATE_ALLOWED_PATHS
            || paths.iter().any(|path| !validate_state_path(path))
        {
            return Err(ProtocolError::InvalidPayload("state.snapshot"));
        }
    }
    Ok(())
}

fn validate_state_update(payload: &StateUpdatePayload) -> Result<(), ProtocolError> {
    if !is_valid_id(&payload.store_id)
        || !(1..=MAX_SAFE_INTEGER).contains(&payload.revision)
        || payload.changes.is_empty()
        || payload.changes.len() > MAX_STATE_CHANGES
    {
        return Err(ProtocolError::InvalidPayload("state.update"));
    }
    for change in &payload.changes {
        if !validate_state_path(&change.path) {
            return Err(ProtocolError::InvalidPayload("state.update"));
        }
        match change.kind {
            StateChangeKind::Set => {
                let Some(value) = &change.value else {
                    return Err(ProtocolError::InvalidPayload("state.update"));
                };
                validate_state_json_value(value)?;
            }
            StateChangeKind::Delete => {
                if change.value.is_some() {
                    return Err(ProtocolError::InvalidPayload("state.update"));
                }
            }
        }
        if let Some(previous) = &change.previous {
            validate_state_json_value(previous)?;
        }
    }
    Ok(())
}

fn validate_state_edit(payload: &StateEditPayload) -> Result<(), ProtocolError> {
    if !is_valid_id(&payload.request_id)
        || !is_valid_id(&payload.store_id)
        || !validate_state_path(&payload.path)
    {
        return Err(ProtocolError::InvalidPayload("control.state_edit"));
    }
    validate_state_edit_value(&payload.value)?;
    if let Some(revision) = payload.expected_revision {
        if !(1..=MAX_SAFE_INTEGER).contains(&revision) {
            return Err(ProtocolError::InvalidPayload("control.state_edit"));
        }
    }
    Ok(())
}

fn validate_state_resync(payload: &StateResyncPayload) -> Result<(), ProtocolError> {
    if !is_valid_id(&payload.request_id) {
        return Err(ProtocolError::InvalidPayload("control.state_resync"));
    }
    if let Some(store_id) = &payload.store_id {
        if !is_valid_id(store_id) {
            return Err(ProtocolError::InvalidPayload("control.state_resync"));
        }
    }
    Ok(())
}

fn validate_state_edit_result(payload: &StateEditResultPayload) -> Result<(), ProtocolError> {
    if !is_valid_id(&payload.request_id)
        || !is_valid_id(&payload.store_id)
        || !validate_state_path(&payload.path)
    {
        return Err(ProtocolError::InvalidPayload("control.state_edit_result"));
    }
    if payload.ok {
        if payload.error.is_some() {
            return Err(ProtocolError::InvalidPayload("control.state_edit_result"));
        }
    } else {
        let error = payload
            .error
            .as_deref()
            .ok_or(ProtocolError::InvalidPayload("control.state_edit_result"))?;
        if !check_chars(error, 1, MAX_STATE_EDIT_ERROR_CHARS) || !is_single_line(error) {
            return Err(ProtocolError::InvalidPayload("control.state_edit_result"));
        }
    }
    if let Some(revision) = payload.revision {
        if !(1..=MAX_SAFE_INTEGER).contains(&revision) {
            return Err(ProtocolError::InvalidPayload("control.state_edit_result"));
        }
    }
    Ok(())
}

fn validate_storage_key(value: &str) -> bool {
    check_chars(value, 1, MAX_STORAGE_KEY_CHARS) && !value.chars().any(char::is_control)
}

fn validate_storage_json_value(
    value: &Value,
    max_string_chars: usize,
) -> Result<(), ProtocolError> {
    if json_depth(value) > MAX_JSON_DEPTH {
        return Err(ProtocolError::NestedTooDeep);
    }
    match value {
        Value::String(text) => {
            if text.chars().count() > max_string_chars {
                return Err(ProtocolError::InvalidPayload("storage value"));
            }
        }
        Value::Array(items) => {
            if items.len() > MAX_STORAGE_VALUE_ITEMS {
                return Err(ProtocolError::InvalidPayload("storage array"));
            }
            for item in items {
                validate_storage_json_value(item, max_string_chars)?;
            }
        }
        Value::Object(map) => {
            if map.len() > MAX_STORAGE_VALUE_ITEMS {
                return Err(ProtocolError::InvalidPayload("storage object"));
            }
            for item in map.values() {
                validate_storage_json_value(item, max_string_chars)?;
            }
        }
        Value::Number(number) if !number.as_f64().is_some_and(f64::is_finite) => {
            return Err(ProtocolError::InvalidPayload("storage number"));
        }
        _ => {}
    }
    Ok(())
}

fn validate_storage_provider(payload: &StorageProviderPayload) -> Result<(), ProtocolError> {
    if !is_valid_id(&payload.provider_id)
        || !check_chars(&payload.name, 1, MAX_STORAGE_PROVIDER_NAME_CHARS)
        || !is_single_line(&payload.name)
        || payload.name.chars().any(char::is_control)
        || payload.readable_types.is_empty()
        || payload.readable_types.len() > 4
        || payload.writable_types.len() > 3
        || payload.allowed_keys.len() > MAX_STORAGE_ALLOWED_KEYS
    {
        return Err(ProtocolError::InvalidPayload("storage.provider"));
    }
    for (index, item) in payload.readable_types.iter().enumerate() {
        if !item.is_supported_read() || payload.readable_types[..index].contains(item) {
            return Err(ProtocolError::InvalidPayload("storage.provider"));
        }
    }
    for (index, item) in payload.writable_types.iter().enumerate() {
        if payload.writable_types[..index].contains(item) {
            return Err(ProtocolError::InvalidPayload("storage.provider"));
        }
    }
    for (index, key) in payload.allowed_keys.iter().enumerate() {
        if !validate_storage_key(key) || payload.allowed_keys[..index].contains(key) {
            return Err(ProtocolError::InvalidPayload("storage.provider"));
        }
    }
    let key_mutations = payload.can_add || payload.can_edit || payload.can_delete;
    let any_mutation = key_mutations || payload.can_clear;
    if payload.mutations_enabled != any_mutation
        || (key_mutations && payload.allowed_keys.is_empty())
        || ((payload.can_add || payload.can_edit) && payload.writable_types.is_empty())
    {
        return Err(ProtocolError::InvalidPayload("storage.provider"));
    }
    Ok(())
}

fn validate_storage_key_row(row: &StorageKeyRow) -> Result<(), ProtocolError> {
    if !validate_storage_key(&row.key)
        || row.size_bytes > 1_000_000_000
        || !check_chars(&row.preview, 0, MAX_STORAGE_PREVIEW_CHARS)
        || row.preview.chars().any(char::is_control)
    {
        return Err(ProtocolError::InvalidPayload("storage key row"));
    }
    match (row.value_type, row.unsupported_reason) {
        (StorageValueType::Unsupported, None) => {
            return Err(ProtocolError::InvalidPayload("storage key row"));
        }
        (StorageValueType::Unsupported, Some(_)) => {}
        (_, Some(_)) => return Err(ProtocolError::InvalidPayload("storage key row")),
        (_, None) => {}
    }
    Ok(())
}

fn validate_storage_value_detail(detail: &StorageValueDetail) -> Result<(), ProtocolError> {
    let row = StorageKeyRow {
        key: detail.key.clone(),
        value_type: detail.value_type,
        size_bytes: detail.size_bytes,
        preview: detail.preview.clone(),
        truncated: detail.truncated,
        unsupported_reason: detail.unsupported_reason,
    };
    validate_storage_key_row(&row)?;
    validate_storage_json_value(&detail.value, MAX_STORAGE_VALUE_STRING_CHARS)
}

fn validate_storage_list_page(page: &StorageListPage) -> Result<(), ProtocolError> {
    if !is_valid_id(&page.provider_id)
        || page.keys.len() > MAX_STORAGE_PAGE_LIMIT
        || page.total_keys > 1_000_000_000
        || page.matched_keys > 1_000_000_000
        || page.scanned_keys > 1_000_000_000
        || !is_valid_timestamp(page.refreshed_at_ms)
    {
        return Err(ProtocolError::InvalidPayload("storage list page"));
    }
    for row in &page.keys {
        validate_storage_key_row(row)?;
    }
    match (page.has_more, page.next_offset) {
        (true, Some(offset)) if offset <= MAX_STORAGE_KEY_OFFSET => {}
        (false, None) => {}
        (true, _) | (false, Some(_)) => {
            return Err(ProtocolError::InvalidPayload("storage list page"));
        }
    }
    Ok(())
}

fn validate_storage_request(payload: &StorageRequestPayload) -> Result<(), ProtocolError> {
    if !is_valid_id(&payload.request_id) || !is_valid_id(&payload.provider_id) {
        return Err(ProtocolError::InvalidPayload("control.storage_request"));
    }
    match payload.operation {
        StorageOperation::List => {
            if payload.key.is_some() || payload.value_type.is_some() || payload.value.is_some() {
                return Err(ProtocolError::InvalidPayload("control.storage_request"));
            }
            if let Some(search) = &payload.search {
                if !check_chars(search, 1, MAX_STORAGE_SEARCH_CHARS)
                    || search.chars().any(char::is_control)
                {
                    return Err(ProtocolError::InvalidPayload("control.storage_request"));
                }
            }
            if let Some(offset) = payload.offset {
                if offset > MAX_STORAGE_KEY_OFFSET {
                    return Err(ProtocolError::InvalidPayload("control.storage_request"));
                }
            }
            if let Some(limit) = payload.limit {
                if !(1..=MAX_STORAGE_PAGE_LIMIT as u32).contains(&limit) {
                    return Err(ProtocolError::InvalidPayload("control.storage_request"));
                }
            }
        }
        StorageOperation::Get | StorageOperation::Delete => {
            if payload.search.is_some()
                || payload.offset.is_some()
                || payload.limit.is_some()
                || payload.value_type.is_some()
                || payload.value.is_some()
            {
                return Err(ProtocolError::InvalidPayload("control.storage_request"));
            }
            let key = payload
                .key
                .as_deref()
                .ok_or(ProtocolError::InvalidPayload("control.storage_request"))?;
            if !validate_storage_key(key) {
                return Err(ProtocolError::InvalidPayload("control.storage_request"));
            }
        }
        StorageOperation::Add | StorageOperation::Edit => {
            if payload.search.is_some() || payload.offset.is_some() || payload.limit.is_some() {
                return Err(ProtocolError::InvalidPayload("control.storage_request"));
            }
            let key = payload
                .key
                .as_deref()
                .ok_or(ProtocolError::InvalidPayload("control.storage_request"))?;
            if !validate_storage_key(key) {
                return Err(ProtocolError::InvalidPayload("control.storage_request"));
            }
            let value_type = payload
                .value_type
                .ok_or(ProtocolError::InvalidPayload("control.storage_request"))?;
            let value = payload
                .value
                .as_ref()
                .ok_or(ProtocolError::InvalidPayload("control.storage_request"))?;
            validate_storage_json_value(value, MAX_STORAGE_WRITE_STRING_CHARS)?;
            let type_matches = match value_type {
                StorageWritableType::String => matches!(value, Value::String(_)),
                StorageWritableType::Number => matches!(value, Value::Number(_)),
                StorageWritableType::Boolean => matches!(value, Value::Bool(_)),
            };
            if !type_matches {
                return Err(ProtocolError::InvalidPayload("control.storage_request"));
            }
        }
        StorageOperation::Clear => {
            if payload.search.is_some()
                || payload.offset.is_some()
                || payload.limit.is_some()
                || payload.key.is_some()
                || payload.value_type.is_some()
                || payload.value.is_some()
            {
                return Err(ProtocolError::InvalidPayload("control.storage_request"));
            }
        }
    }
    Ok(())
}

fn validate_storage_response(payload: &StorageResponsePayload) -> Result<(), ProtocolError> {
    if !is_valid_id(&payload.request_id) || !is_valid_id(&payload.provider_id) {
        return Err(ProtocolError::InvalidPayload("control.storage_response"));
    }
    if !payload.ok {
        let error = payload
            .error
            .as_deref()
            .ok_or(ProtocolError::InvalidPayload("control.storage_response"))?;
        if !check_chars(error, 1, MAX_STORAGE_ERROR_CHARS)
            || !is_single_line(error)
            || payload.list.is_some()
            || payload.item.is_some()
            || payload.changed.is_some()
        {
            return Err(ProtocolError::InvalidPayload("control.storage_response"));
        }
        return Ok(());
    }
    if payload.error.is_some() {
        return Err(ProtocolError::InvalidPayload("control.storage_response"));
    }
    match payload.operation {
        StorageOperation::List => {
            let list = payload
                .list
                .as_ref()
                .ok_or(ProtocolError::InvalidPayload("control.storage_response"))?;
            if payload.item.is_some()
                || payload.changed.is_some()
                || list.provider_id != payload.provider_id
            {
                return Err(ProtocolError::InvalidPayload("control.storage_response"));
            }
            validate_storage_list_page(list)?;
        }
        StorageOperation::Get => {
            let item = payload
                .item
                .as_ref()
                .ok_or(ProtocolError::InvalidPayload("control.storage_response"))?;
            if payload.list.is_some() || payload.changed.is_some() {
                return Err(ProtocolError::InvalidPayload("control.storage_response"));
            }
            validate_storage_value_detail(item)?;
        }
        StorageOperation::Add
        | StorageOperation::Edit
        | StorageOperation::Delete
        | StorageOperation::Clear => {
            if payload.changed.is_none() || payload.list.is_some() || payload.item.is_some() {
                return Err(ProtocolError::InvalidPayload("control.storage_response"));
            }
        }
    }
    Ok(())
}

/// Validates one event after deserialization, including bounds not expressible
/// in JSON Schema (nesting depth and serialized event size).
fn validate_query_json_value(
    value: &Value,
    max_string_chars: usize,
    max_items: usize,
    context: &'static str,
) -> Result<(), ProtocolError> {
    if json_depth(value) > MAX_JSON_DEPTH {
        return Err(ProtocolError::NestedTooDeep);
    }
    match value {
        Value::String(text) if text.chars().count() > max_string_chars => {
            return Err(ProtocolError::InvalidPayload(context));
        }
        Value::Array(items) => {
            if items.len() > max_items {
                return Err(ProtocolError::InvalidPayload(context));
            }
            for item in items {
                validate_query_json_value(item, max_string_chars, max_items, context)?;
            }
        }
        Value::Object(map) => {
            if map.len() > max_items {
                return Err(ProtocolError::InvalidPayload(context));
            }
            for item in map.values() {
                validate_query_json_value(item, max_string_chars, max_items, context)?;
            }
        }
        Value::Number(number) if !number.as_f64().is_some_and(f64::is_finite) => {
            return Err(ProtocolError::InvalidPayload(context));
        }
        _ => {}
    }
    Ok(())
}

fn validate_query_key(value: &Value) -> Result<(), ProtocolError> {
    validate_query_json_value(
        value,
        MAX_QUERY_KEY_STRING_CHARS,
        MAX_QUERY_KEY_ITEMS,
        "query key",
    )
}

fn validate_query_metadata_fields(payload: &QueryMetadataPayload) -> Result<(), ProtocolError> {
    if !is_valid_id(&payload.query_id)
        || payload.observer_count as u64 > MAX_QUERY_OBSERVERS
        || payload.data_updated_at > MAX_SAFE_INTEGER
        || payload.error_updated_at > MAX_SAFE_INTEGER
        || payload.fetch_failure_count > MAX_QUERY_FAILURE_COUNT
    {
        return Err(ProtocolError::InvalidPayload("query metadata"));
    }
    validate_query_key(&payload.query_key)
}

fn validate_mutation_metadata_fields(
    payload: &MutationMetadataPayload,
) -> Result<(), ProtocolError> {
    if !is_valid_id(&payload.mutation_id)
        || payload.submitted_at > MAX_SAFE_INTEGER
        || payload.failure_count > MAX_QUERY_FAILURE_COUNT
    {
        return Err(ProtocolError::InvalidPayload("query mutation metadata"));
    }
    if let Some(key) = &payload.mutation_key {
        validate_query_key(key)?;
    }
    Ok(())
}

fn validate_query_config(config: &QueryConfigSummary) -> Result<(), ProtocolError> {
    if config
        .stale_time_ms
        .is_some_and(|value| value > MAX_SAFE_INTEGER)
        || config
            .gc_time_ms
            .is_some_and(|value| value > MAX_SAFE_INTEGER)
        || config.retry.is_some_and(|value| value > 100)
    {
        return Err(ProtocolError::InvalidPayload("query config"));
    }
    Ok(())
}

fn validate_query_integration(payload: &QueryIntegrationPayload) -> Result<(), ProtocolError> {
    if payload.actions.len() > 4 {
        return Err(ProtocolError::InvalidPayload("query.integration"));
    }
    for (index, action) in payload.actions.iter().enumerate() {
        if payload.actions[..index].contains(action) {
            return Err(ProtocolError::InvalidPayload("query.integration"));
        }
    }
    Ok(())
}

fn validate_query_removed(payload: &QueryRemovedPayload) -> Result<(), ProtocolError> {
    if !is_valid_id(&payload.target_id) {
        return Err(ProtocolError::InvalidPayload("query.removed"));
    }
    Ok(())
}

fn validate_query_detail_payload(payload: &QueryDetailPayload) -> Result<(), ProtocolError> {
    validate_query_metadata_fields(&QueryMetadataPayload {
        query_id: payload.query_id.clone(),
        query_key: payload.query_key.clone(),
        status: payload.status,
        fetch_status: payload.fetch_status,
        stale: payload.stale,
        invalidated: payload.invalidated,
        active: payload.active,
        observer_count: payload.observer_count,
        data_updated_at: payload.data_updated_at,
        error_updated_at: payload.error_updated_at,
        fetch_failure_count: payload.fetch_failure_count,
        has_data: payload.has_data,
        has_error: payload.has_error,
    })?;
    validate_query_json_value(
        &payload.data,
        MAX_QUERY_VALUE_STRING_CHARS,
        MAX_QUERY_VALUE_ITEMS,
        "query detail data",
    )?;
    validate_query_json_value(
        &payload.error,
        MAX_QUERY_VALUE_STRING_CHARS,
        MAX_QUERY_VALUE_ITEMS,
        "query detail error",
    )?;
    if payload.data_bytes > 1_000_000_000 || !is_valid_timestamp(payload.captured_at_ms) {
        return Err(ProtocolError::InvalidPayload("query detail"));
    }
    validate_query_config(&payload.config)
}

fn validate_mutation_detail_payload(payload: &MutationDetailPayload) -> Result<(), ProtocolError> {
    validate_mutation_metadata_fields(&MutationMetadataPayload {
        mutation_id: payload.mutation_id.clone(),
        mutation_key: payload.mutation_key.clone(),
        status: payload.status,
        paused: payload.paused,
        submitted_at: payload.submitted_at,
        failure_count: payload.failure_count,
        has_variables: payload.has_variables,
        has_data: payload.has_data,
        has_error: payload.has_error,
    })?;
    for value in [&payload.variables, &payload.data, &payload.error] {
        validate_query_json_value(
            value,
            MAX_QUERY_VALUE_STRING_CHARS,
            MAX_QUERY_VALUE_ITEMS,
            "mutation detail value",
        )?;
    }
    if payload.variables_bytes > 1_000_000_000
        || payload.data_bytes > 1_000_000_000
        || !is_valid_timestamp(payload.captured_at_ms)
    {
        return Err(ProtocolError::InvalidPayload("mutation detail"));
    }
    Ok(())
}

fn validate_query_request(payload: &QueryRequestPayload) -> Result<(), ProtocolError> {
    if !is_valid_id(&payload.request_id) {
        return Err(ProtocolError::InvalidPayload("control.query_request"));
    }
    match payload.operation {
        QueryOperation::Resync => {
            if payload.query_id.is_some()
                || payload.mutation_id.is_some()
                || payload.action.is_some()
            {
                return Err(ProtocolError::InvalidPayload("control.query_request"));
            }
        }
        QueryOperation::GetQuery => {
            if payload.mutation_id.is_some()
                || payload.action.is_some()
                || !payload.query_id.as_deref().is_some_and(is_valid_id)
            {
                return Err(ProtocolError::InvalidPayload("control.query_request"));
            }
        }
        QueryOperation::GetMutation => {
            if payload.query_id.is_some()
                || payload.action.is_some()
                || !payload.mutation_id.as_deref().is_some_and(is_valid_id)
            {
                return Err(ProtocolError::InvalidPayload("control.query_request"));
            }
        }
        QueryOperation::Action => {
            if payload.mutation_id.is_some()
                || !payload.query_id.as_deref().is_some_and(is_valid_id)
                || payload.action.is_none()
            {
                return Err(ProtocolError::InvalidPayload("control.query_request"));
            }
        }
    }
    Ok(())
}

fn validate_query_response_error(payload: &QueryResponsePayload) -> Result<(), ProtocolError> {
    if payload.ok {
        if payload.error.is_some() {
            return Err(ProtocolError::InvalidPayload("control.query_response"));
        }
        return Ok(());
    }
    let error = payload
        .error
        .as_deref()
        .ok_or(ProtocolError::InvalidPayload("control.query_response"))?;
    if !check_chars(error, 1, MAX_QUERY_ERROR_CHARS) || !is_single_line(error) {
        return Err(ProtocolError::InvalidPayload("control.query_response"));
    }
    if payload.query.is_some() || payload.mutation.is_some() || payload.changed.is_some() {
        return Err(ProtocolError::InvalidPayload("control.query_response"));
    }
    Ok(())
}

fn validate_query_response(payload: &QueryResponsePayload) -> Result<(), ProtocolError> {
    if !is_valid_id(&payload.request_id) {
        return Err(ProtocolError::InvalidPayload("control.query_response"));
    }
    match payload.operation {
        QueryOperation::Resync => {
            if payload.query_id.is_some()
                || payload.mutation_id.is_some()
                || payload.action.is_some()
                || payload.query.is_some()
                || payload.mutation.is_some()
                || payload.changed.is_some()
            {
                return Err(ProtocolError::InvalidPayload("control.query_response"));
            }
            validate_query_response_error(payload)?;
        }
        QueryOperation::GetQuery => {
            let query_id = payload
                .query_id
                .as_deref()
                .ok_or(ProtocolError::InvalidPayload("control.query_response"))?;
            if !is_valid_id(query_id)
                || payload.mutation_id.is_some()
                || payload.action.is_some()
                || payload.mutation.is_some()
                || payload.changed.is_some()
            {
                return Err(ProtocolError::InvalidPayload("control.query_response"));
            }
            validate_query_response_error(payload)?;
            if payload.ok {
                let query = payload
                    .query
                    .as_ref()
                    .ok_or(ProtocolError::InvalidPayload("control.query_response"))?;
                if query.query_id != query_id {
                    return Err(ProtocolError::InvalidPayload("control.query_response"));
                }
                validate_query_detail_payload(query)?;
            } else if payload.query.is_some() {
                return Err(ProtocolError::InvalidPayload("control.query_response"));
            }
        }
        QueryOperation::GetMutation => {
            let mutation_id = payload
                .mutation_id
                .as_deref()
                .ok_or(ProtocolError::InvalidPayload("control.query_response"))?;
            if !is_valid_id(mutation_id)
                || payload.query_id.is_some()
                || payload.action.is_some()
                || payload.query.is_some()
                || payload.changed.is_some()
            {
                return Err(ProtocolError::InvalidPayload("control.query_response"));
            }
            validate_query_response_error(payload)?;
            if payload.ok {
                let mutation = payload
                    .mutation
                    .as_ref()
                    .ok_or(ProtocolError::InvalidPayload("control.query_response"))?;
                if mutation.mutation_id != mutation_id {
                    return Err(ProtocolError::InvalidPayload("control.query_response"));
                }
                validate_mutation_detail_payload(mutation)?;
            } else if payload.mutation.is_some() {
                return Err(ProtocolError::InvalidPayload("control.query_response"));
            }
        }
        QueryOperation::Action => {
            if !payload.query_id.as_deref().is_some_and(is_valid_id)
                || payload.action.is_none()
                || payload.mutation_id.is_some()
                || payload.mutation.is_some()
                || payload.query.is_some()
            {
                return Err(ProtocolError::InvalidPayload("control.query_response"));
            }
            validate_query_response_error(payload)?;
            if payload.ok != payload.changed.is_some() {
                return Err(ProtocolError::InvalidPayload("control.query_response"));
            }
        }
    }
    Ok(())
}

fn validate_navigation_text(value: &str, max_chars: usize) -> bool {
    check_chars(value, 1, max_chars) && !value.chars().any(|ch| ch <= '\u{1f}' || ch == '\u{7f}')
}

fn validate_navigation_integration(
    _payload: &NavigationIntegrationPayload,
) -> Result<(), ProtocolError> {
    Ok(())
}

fn validate_navigation_state(payload: &NavigationStatePayload) -> Result<(), ProtocolError> {
    if payload.state_revision == 0
        || payload.state_revision > MAX_SAFE_INTEGER
        || !is_valid_id(&payload.current_route_id)
        || !is_valid_timestamp(payload.captured_at_ms)
        || payload.nodes.is_empty()
        || payload.nodes.len() > MAX_NAVIGATION_NODES
    {
        return Err(ProtocolError::InvalidPayload("navigation.state"));
    }
    let mut by_id: HashMap<&str, &NavigationNodePayload> = HashMap::new();
    for node in &payload.nodes {
        if !is_valid_id(&node.node_id) {
            return Err(ProtocolError::InvalidPayload("navigation.state"));
        }
        if let Some(parent_id) = &node.parent_id {
            if !is_valid_id(parent_id) {
                return Err(ProtocolError::InvalidPayload("navigation.state"));
            }
        }
        if let Some(navigator_type) = node.navigator_type {
            match node.kind {
                NavigationNodeKind::Navigator => {
                    let _ = navigator_type;
                }
                NavigationNodeKind::Screen => {
                    return Err(ProtocolError::InvalidPayload("navigation.state"));
                }
            }
        } else if matches!(node.kind, NavigationNodeKind::Navigator) {
            return Err(ProtocolError::InvalidPayload("navigation.state"));
        }
        if !validate_navigation_text(&node.name, MAX_NAVIGATION_NAME_CHARS) {
            return Err(ProtocolError::InvalidPayload("navigation.state"));
        }
        if let Some(path) = &node.path {
            if !validate_navigation_text(path, MAX_NAVIGATION_PATH_CHARS) {
                return Err(ProtocolError::InvalidPayload("navigation.state"));
            }
        }
        if node.depth > MAX_NAVIGATION_DEPTH
            || node.stack_index.is_some_and(|index| index > 1000)
            || node.tab_index.is_some_and(|index| index > 1000)
        {
            return Err(ProtocolError::InvalidPayload("navigation.state"));
        }
        if let Some(params) = &node.params {
            validate_query_json_value(
                params,
                MAX_NAVIGATION_PARAM_STRING_CHARS,
                MAX_NAVIGATION_PARAM_ITEMS,
                "navigation params",
            )?;
        }
        if by_id.insert(node.node_id.as_str(), node).is_some() {
            return Err(ProtocolError::InvalidPayload("navigation.state"));
        }
    }
    for node in &payload.nodes {
        match &node.parent_id {
            None => {
                if node.depth != 0 {
                    return Err(ProtocolError::InvalidPayload("navigation.state"));
                }
            }
            Some(parent_id) => {
                if parent_id == &node.node_id {
                    return Err(ProtocolError::InvalidPayload("navigation.state"));
                }
                let parent = by_id
                    .get(parent_id.as_str())
                    .ok_or(ProtocolError::InvalidPayload("navigation.state"))?;
                if node.depth != parent.depth.saturating_add(1) {
                    return Err(ProtocolError::InvalidPayload("navigation.state"));
                }
            }
        }
    }
    let current = by_id
        .get(payload.current_route_id.as_str())
        .ok_or(ProtocolError::InvalidPayload("navigation.state"))?;
    if !matches!(current.kind, NavigationNodeKind::Screen) || !current.active {
        return Err(ProtocolError::InvalidPayload("navigation.state"));
    }
    if let Some(previous_id) = &payload.previous_route_id {
        if previous_id == &payload.current_route_id || !by_id.contains_key(previous_id.as_str()) {
            return Err(ProtocolError::InvalidPayload("navigation.state"));
        }
    }
    Ok(())
}

fn validate_navigation_action(payload: &NavigationActionPayload) -> Result<(), ProtocolError> {
    if !is_valid_id(&payload.action_id)
        || !validate_navigation_text(&payload.to_label, MAX_NAVIGATION_LABEL_CHARS)
        || !is_valid_id(&payload.to_route_id)
        || !is_valid_timestamp(payload.timestamp_ms)
    {
        return Err(ProtocolError::InvalidPayload("navigation.action"));
    }
    if let Some(from_label) = &payload.from_label {
        if !validate_navigation_text(from_label, MAX_NAVIGATION_LABEL_CHARS) {
            return Err(ProtocolError::InvalidPayload("navigation.action"));
        }
    }
    if let Some(to_path) = &payload.to_path {
        if !validate_navigation_text(to_path, MAX_NAVIGATION_PATH_CHARS) {
            return Err(ProtocolError::InvalidPayload("navigation.action"));
        }
    }
    if let Some(from_path) = &payload.from_path {
        if !validate_navigation_text(from_path, MAX_NAVIGATION_PATH_CHARS) {
            return Err(ProtocolError::InvalidPayload("navigation.action"));
        }
    }
    if payload
        .stack_depth
        .is_some_and(|depth| depth > MAX_NAVIGATION_STACK_DEPTH)
    {
        return Err(ProtocolError::InvalidPayload("navigation.action"));
    }
    match payload.kind {
        NavigationActionKind::Initial => {
            if payload.from_label.is_some() || payload.from_path.is_some() {
                return Err(ProtocolError::InvalidPayload("navigation.action"));
            }
        }
        NavigationActionKind::RouteChange | NavigationActionKind::Back => {
            if payload.from_label.is_none() {
                return Err(ProtocolError::InvalidPayload("navigation.action"));
            }
        }
    }
    Ok(())
}

fn validate_command_text(value: &str, max_chars: usize) -> bool {
    check_chars(value, 1, max_chars)
        && is_single_line(value)
        && !value.chars().any(char::is_control)
}

fn validate_command_parameter_name(value: &str) -> bool {
    check_chars(value, 1, MAX_COMMAND_PARAM_NAME_CHARS)
        && value
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '.' | '_' | '-'))
}

fn validate_command_descriptor(descriptor: &CommandDescriptorPayload) -> Result<(), ProtocolError> {
    if !is_valid_id(&descriptor.id)
        || descriptor.id.chars().count() > MAX_COMMAND_ID_CHARS
        || !validate_command_text(&descriptor.name, MAX_COMMAND_NAME_CHARS)
        || !validate_command_text(&descriptor.description, MAX_COMMAND_DESCRIPTION_CHARS)
    {
        return Err(ProtocolError::InvalidPayload("command.registry"));
    }
    if let Some(shortcut) = &descriptor.shortcut {
        if !validate_command_text(shortcut, MAX_COMMAND_SHORTCUT_CHARS) {
            return Err(ProtocolError::InvalidPayload("command.registry"));
        }
    }
    if descriptor.parameters.len() > MAX_COMMAND_PARAMETERS {
        return Err(ProtocolError::InvalidPayload("command.registry"));
    }
    let mut names = std::collections::HashSet::new();
    for parameter in &descriptor.parameters {
        if !validate_command_parameter_name(&parameter.name)
            || !names.insert(parameter.name.as_str())
            || !validate_command_text(&parameter.label, MAX_COMMAND_PARAM_LABEL_CHARS)
        {
            return Err(ProtocolError::InvalidPayload("command.registry"));
        }
        if let Some(description) = &parameter.description {
            if !validate_command_text(description, MAX_COMMAND_DESCRIPTION_CHARS) {
                return Err(ProtocolError::InvalidPayload("command.registry"));
            }
        }
        match parameter.parameter_type {
            CommandParameterType::Select => {
                let options = parameter
                    .options
                    .as_ref()
                    .ok_or(ProtocolError::InvalidPayload("command.registry"))?;
                if options.is_empty() || options.len() > MAX_COMMAND_PARAM_OPTIONS {
                    return Err(ProtocolError::InvalidPayload("command.registry"));
                }
                let mut seen = std::collections::HashSet::new();
                for option in options {
                    if !validate_command_text(option, MAX_COMMAND_PARAM_OPTION_CHARS)
                        || !seen.insert(option.as_str())
                    {
                        return Err(ProtocolError::InvalidPayload("command.registry"));
                    }
                }
            }
            _ => {
                if parameter.options.is_some() {
                    return Err(ProtocolError::InvalidPayload("command.registry"));
                }
            }
        }
    }
    Ok(())
}

fn validate_command_registry(payload: &CommandRegistryPayload) -> Result<(), ProtocolError> {
    if payload.registry_revision == 0
        || payload.registry_revision > MAX_SAFE_INTEGER
        || !is_valid_timestamp(payload.captured_at_ms)
        || payload.commands.len() > MAX_COMMAND_REGISTRY_COMMANDS
    {
        return Err(ProtocolError::InvalidPayload("command.registry"));
    }
    let mut ids = std::collections::HashSet::new();
    for descriptor in &payload.commands {
        validate_command_descriptor(descriptor)?;
        if !ids.insert(descriptor.id.as_str()) {
            return Err(ProtocolError::InvalidPayload("command.registry"));
        }
    }
    Ok(())
}

fn validate_command_param_value(value: &Value) -> Result<(), ProtocolError> {
    match value {
        Value::Bool(_) => Ok(()),
        Value::Number(number) if number.as_f64().is_some_and(f64::is_finite) => Ok(()),
        Value::String(text) if text.chars().count() <= MAX_COMMAND_PARAM_VALUE_CHARS => Ok(()),
        _ => Err(ProtocolError::InvalidPayload("control.command_request")),
    }
}

fn validate_command_request(payload: &CommandRequestPayload) -> Result<(), ProtocolError> {
    if !is_valid_id(&payload.request_id)
        || !is_valid_id(&payload.command_id)
        || payload.command_id.chars().count() > MAX_COMMAND_ID_CHARS
    {
        return Err(ProtocolError::InvalidPayload("control.command_request"));
    }
    let params = payload
        .params
        .as_object()
        .ok_or(ProtocolError::InvalidPayload("control.command_request"))?;
    if params.len() > MAX_COMMAND_PARAMETERS {
        return Err(ProtocolError::InvalidPayload("control.command_request"));
    }
    for (name, value) in params {
        if !validate_command_parameter_name(name) {
            return Err(ProtocolError::InvalidPayload("control.command_request"));
        }
        validate_command_param_value(value)?;
    }
    Ok(())
}

fn validate_capture_policy_list(values: &[String], max_chars: usize) -> Result<(), ProtocolError> {
    if values.len() > 32 {
        return Err(ProtocolError::InvalidPayload("control.capture_policy"));
    }
    let mut seen = std::collections::HashSet::new();
    for value in values {
        if !check_chars(value, 1, max_chars) || !is_single_line(value) || !seen.insert(value) {
            return Err(ProtocolError::InvalidPayload("control.capture_policy"));
        }
    }
    Ok(())
}

fn validate_capture_policy(payload: &CapturePolicyPayload) -> Result<(), ProtocolError> {
    if !(256..=MAX_TEXT_CHARS as u64).contains(&payload.max_message_chars)
        || !(1..=20_000).contains(&payload.max_queue_events)
        || !(1024..=MAX_CAPTURE_POLICY_PAYLOAD_BYTES).contains(&payload.max_payload_bytes)
    {
        return Err(ProtocolError::InvalidPayload("control.capture_policy"));
    }
    validate_capture_policy_list(&payload.excluded_endpoints, 256)?;
    Ok(())
}

fn validate_command_result_value(value: &Value) -> Result<(), ProtocolError> {
    validate_query_json_value(
        value,
        MAX_COMMAND_RESULT_STRING_CHARS,
        MAX_COMMAND_RESULT_ITEMS,
        "control.command_response",
    )?;
    let encoded = serde_json::to_vec(value)
        .map_err(|_| ProtocolError::InvalidPayload("control.command_response"))?;
    if encoded.len() > MAX_COMMAND_RESULT_BYTES {
        return Err(ProtocolError::InvalidPayload("control.command_response"));
    }
    Ok(())
}

fn validate_command_response(payload: &CommandResponsePayload) -> Result<(), ProtocolError> {
    if !is_valid_id(&payload.request_id)
        || !is_valid_id(&payload.command_id)
        || payload.command_id.chars().count() > MAX_COMMAND_ID_CHARS
        || payload
            .duration_ms
            .is_some_and(|duration| duration > MAX_COMMAND_DURATION_MS)
    {
        return Err(ProtocolError::InvalidPayload("control.command_response"));
    }
    if payload.ok {
        if payload.error.is_some() || payload.result_truncated.is_none() {
            return Err(ProtocolError::InvalidPayload("control.command_response"));
        }
        let result = payload
            .result
            .as_ref()
            .ok_or(ProtocolError::InvalidPayload("control.command_response"))?;
        validate_command_result_value(result)?;
    } else {
        if payload.result.is_some() || payload.result_truncated.is_some() {
            return Err(ProtocolError::InvalidPayload("control.command_response"));
        }
        let error = payload
            .error
            .as_deref()
            .ok_or(ProtocolError::InvalidPayload("control.command_response"))?;
        if !validate_command_text(error, MAX_COMMAND_ERROR_CHARS) {
            return Err(ProtocolError::InvalidPayload("control.command_response"));
        }
    }
    Ok(())
}

fn validate_event(event: &Event) -> Result<(), ProtocolError> {
    if !is_valid_id(event.id()) || !is_valid_timestamp(event.timestamp()) {
        return Err(ProtocolError::InvalidPayload("event identity"));
    }
    match event {
        Event::LogEntry { payload, .. } => {
            if !check_chars(&payload.message, 1, MAX_TEXT_CHARS) {
                return Err(ProtocolError::TextTooLong);
            }
            if let Some(source) = &payload.source {
                if !check_chars(source, 1, MAX_SOURCE_CHARS) {
                    return Err(ProtocolError::TextTooLong);
                }
            }
            if let Some(stack) = &payload.stack {
                if !check_chars(stack, 1, MAX_TEXT_CHARS) {
                    return Err(ProtocolError::TextTooLong);
                }
            }
            if let Some(args) = &payload.args {
                if args.len() > MAX_ARGS {
                    return Err(ProtocolError::InvalidPayload("too many log arguments"));
                }
                if args.iter().any(|arg| json_depth(arg) > MAX_JSON_DEPTH) {
                    return Err(ProtocolError::NestedTooDeep);
                }
            }
        }
        Event::DeviceInfo { payload, .. } => {
            let fields = [
                (payload.app_name.as_deref(), 128),
                (payload.app_version.as_deref(), 64),
                (payload.platform.as_deref(), 32),
                (payload.device_name.as_deref(), 128),
                (payload.os_version.as_deref(), 64),
                (payload.runtime_version.as_deref(), 64),
            ];
            for (value, max) in fields {
                if let Some(text) = value {
                    if !check_chars(text, 1, max) {
                        return Err(ProtocolError::TextTooLong);
                    }
                }
            }
        }
        Event::NetworkStart { payload, .. } => {
            if !is_valid_id(&payload.request_id) {
                return Err(ProtocolError::InvalidPayload("network.start"));
            }
            if !check_chars(&payload.url, 1, MAX_NETWORK_URL_CHARS) || !is_single_line(&payload.url)
            {
                return Err(ProtocolError::InvalidPayload("network.start"));
            }
            validate_header_map(payload.request_headers.as_ref(), "network.start")?;
            validate_network_body(payload.request_body.as_ref(), "network.start")?;
            validate_optional_bytes(payload.request_size_bytes, "network.start")?;
        }
        Event::NetworkComplete { payload, .. } => {
            if !is_valid_id(&payload.request_id)
                || !(100..=599).contains(&payload.status)
                || payload.duration_ms > MAX_NETWORK_TIMING_MS
            {
                return Err(ProtocolError::InvalidPayload("network.complete"));
            }
            validate_optional_single_line(payload.status_text.as_ref(), 128, "network.complete")?;
            validate_header_map(payload.response_headers.as_ref(), "network.complete")?;
            validate_network_body(payload.response_body.as_ref(), "network.complete")?;
            validate_optional_bytes(payload.request_size_bytes, "network.complete")?;
            validate_optional_bytes(payload.response_size_bytes, "network.complete")?;
            validate_timing(payload.timing.as_ref(), "network.complete")?;
        }
        Event::NetworkFailure { payload, .. } => {
            if !is_valid_id(&payload.request_id)
                || !check_chars(&payload.error_message, 1, 512)
                || !is_single_line(&payload.error_message)
            {
                return Err(ProtocolError::InvalidPayload("network.failure"));
            }
            validate_optional_millis(payload.duration_ms, "network.failure")?;
        }
        Event::NetworkCancel { payload, .. } => {
            if !is_valid_id(&payload.request_id) {
                return Err(ProtocolError::InvalidPayload("network.cancel"));
            }
            validate_optional_millis(payload.duration_ms, "network.cancel")?;
            validate_optional_single_line(payload.reason.as_ref(), 256, "network.cancel")?;
        }
        Event::NetworkWebSocketStart { payload, .. } => {
            if !is_valid_id(&payload.request_id)
                || !check_chars(&payload.url, 1, MAX_NETWORK_URL_CHARS)
                || !is_single_line(&payload.url)
            {
                return Err(ProtocolError::InvalidPayload("network.websocket.start"));
            }
        }
        Event::NetworkWebSocketOpen { payload, .. } => {
            if !is_valid_id(&payload.request_id) {
                return Err(ProtocolError::InvalidPayload("network.websocket.open"));
            }
        }
        Event::NetworkWebSocketEnd { payload, .. } => {
            if !is_valid_id(&payload.request_id) {
                return Err(ProtocolError::InvalidPayload("network.websocket.end"));
            }
        }
        Event::StateSnapshot { payload, .. } => validate_state_snapshot(payload)?,
        Event::StateUpdate { payload, .. } => validate_state_update(payload)?,
        Event::StorageProvider { payload, .. } => validate_storage_provider(payload)?,
        Event::QueryIntegration { payload, .. } => validate_query_integration(payload)?,
        Event::QueryMetadata { payload, .. } => validate_query_metadata_fields(payload)?,
        Event::MutationMetadata { payload, .. } => validate_mutation_metadata_fields(payload)?,
        Event::QueryRemoved { payload, .. } => validate_query_removed(payload)?,
        Event::NavigationIntegration { payload, .. } => validate_navigation_integration(payload)?,
        Event::NavigationState { payload, .. } => validate_navigation_state(payload)?,
        Event::NavigationAction { payload, .. } => validate_navigation_action(payload)?,
        Event::CommandRegistry { payload, .. } => validate_command_registry(payload)?,
    }
    let encoded = serde_json::to_vec(event).map_err(|_| ProtocolError::InvalidPayload("event"))?;
    if encoded.len() > MAX_EVENT_BYTES {
        return Err(ProtocolError::EventTooLarge);
    }
    Ok(())
}

fn validate_hello(payload: &HelloPayload) -> Result<(), ProtocolError> {
    if payload.protocol_version != PROTOCOL_VERSION {
        return Err(ProtocolError::UnsupportedProtocol(payload.protocol_version));
    }
    check_metadata(&payload.client)?;
    if payload.capabilities.len() > 8 {
        return Err(ProtocolError::InvalidPayload("too many capabilities"));
    }
    for (index, capability) in payload.capabilities.iter().enumerate() {
        if payload.capabilities[..index].contains(capability) {
            return Err(ProtocolError::InvalidPayload("duplicate capability"));
        }
    }
    if !check_chars(&payload.pairing_token, 1, MAX_PAIRING_TOKEN_CHARS) {
        return Err(ProtocolError::InvalidPayload("pairing credential"));
    }
    if payload
        .resume_token
        .as_deref()
        .is_some_and(|token| token != "new" && !is_resume_token(token))
    {
        return Err(ProtocolError::InvalidPayload("control.hello"));
    }
    Ok(())
}

fn validate_batch(payload: &EventBatchPayload) -> Result<(), ProtocolError> {
    if payload.seq == 0 {
        return Err(ProtocolError::InvalidPayload("batch sequence"));
    }
    if payload.dropped > 1_000_000 {
        return Err(ProtocolError::InvalidPayload("dropped count"));
    }
    if payload.events.len() > MAX_EVENTS_PER_BATCH {
        return Err(ProtocolError::TooManyEvents);
    }
    let mut total_bytes = 0usize;
    for event in &payload.events {
        validate_event(event)?;
        total_bytes += serde_json::to_vec(event)
            .map_err(|_| ProtocolError::InvalidPayload("event"))?
            .len();
        if total_bytes > MAX_BATCH_BYTES {
            return Err(ProtocolError::BatchTooLarge);
        }
    }
    Ok(())
}

fn validate_client_envelope(raw: &RawEnvelope) -> Result<(), ProtocolError> {
    if raw.v != PROTOCOL_VERSION {
        return Err(ProtocolError::UnsupportedProtocol(raw.v));
    }
    if !is_valid_id(&raw.id) || !is_valid_timestamp(raw.timestamp) {
        return Err(ProtocolError::InvalidEnvelope);
    }
    Ok(())
}

fn parse_envelope(raw: &str) -> Result<RawEnvelope, ProtocolError> {
    if raw.len() > MAX_FRAME_BYTES {
        return Err(ProtocolError::FrameTooLarge);
    }
    serde_json::from_str::<RawEnvelope>(raw).map_err(|error| {
        // Distinguish a known-type payload shape error from a broken envelope.
        if error.to_string().contains("missing field")
            || error.to_string().contains("unknown field")
            || error.to_string().contains("invalid type")
        {
            ProtocolError::InvalidEnvelope
        } else {
            ProtocolError::InvalidJson
        }
    })
}

/// Parses and validates a client-to-server message, enforcing every v1 bound.
pub fn parse_client_message(raw: &str) -> Result<ClientMessage, ProtocolError> {
    let envelope = parse_envelope(raw)?;
    validate_client_envelope(&envelope)?;
    match envelope.kind.as_str() {
        "control.hello" => {
            let payload: HelloPayload = serde_json::from_value(envelope.payload)
                .map_err(|_| ProtocolError::InvalidPayload("control.hello"))?;
            validate_hello(&payload)?;
            Ok(ClientMessage::Hello {
                v: PROTOCOL_VERSION,
                id: envelope.id,
                timestamp: envelope.timestamp,
                payload: Box::new(payload),
            })
        }
        "event.batch" => {
            let payload: EventBatchPayload = serde_json::from_value(envelope.payload)
                .map_err(|_| ProtocolError::InvalidPayload("event.batch"))?;
            validate_batch(&payload)?;
            Ok(ClientMessage::EventBatch {
                v: PROTOCOL_VERSION,
                id: envelope.id,
                timestamp: envelope.timestamp,
                payload,
            })
        }
        "control.ping" => {
            let payload: PingPayload = serde_json::from_value(envelope.payload)
                .map_err(|_| ProtocolError::InvalidPayload("control.ping"))?;
            if let Some(nonce) = &payload.nonce {
                if !check_chars(nonce, 1, 64) {
                    return Err(ProtocolError::InvalidPayload("ping nonce"));
                }
            }
            Ok(ClientMessage::Ping {
                v: PROTOCOL_VERSION,
                id: envelope.id,
                timestamp: envelope.timestamp,
                payload,
            })
        }
        "control.state_edit_result" => {
            let payload: StateEditResultPayload = serde_json::from_value(envelope.payload)
                .map_err(|_| ProtocolError::InvalidPayload("control.state_edit_result"))?;
            validate_state_edit_result(&payload)?;
            Ok(ClientMessage::StateEditResult {
                v: PROTOCOL_VERSION,
                id: envelope.id,
                timestamp: envelope.timestamp,
                payload,
            })
        }
        "control.storage_response" => {
            let payload: StorageResponsePayload = serde_json::from_value(envelope.payload)
                .map_err(|_| ProtocolError::InvalidPayload("control.storage_response"))?;
            validate_storage_response(&payload)?;
            Ok(ClientMessage::StorageResponse {
                v: PROTOCOL_VERSION,
                id: envelope.id,
                timestamp: envelope.timestamp,
                payload,
            })
        }
        "control.query_response" => {
            let payload: QueryResponsePayload = serde_json::from_value(envelope.payload)
                .map_err(|_| ProtocolError::InvalidPayload("control.query_response"))?;
            validate_query_response(&payload)?;
            Ok(ClientMessage::QueryResponse {
                v: PROTOCOL_VERSION,
                id: envelope.id,
                timestamp: envelope.timestamp,
                payload: Box::new(payload),
            })
        }
        "control.command_response" => {
            let payload: CommandResponsePayload = serde_json::from_value(envelope.payload)
                .map_err(|_| ProtocolError::InvalidPayload("control.command_response"))?;
            validate_command_response(&payload)?;
            Ok(ClientMessage::CommandResponse {
                v: PROTOCOL_VERSION,
                id: envelope.id,
                timestamp: envelope.timestamp,
                payload: Box::new(payload),
            })
        }
        _ => Err(ProtocolError::UnknownMessageType),
    }
}

fn is_resume_token(value: &str) -> bool {
    value.strip_prefix("rs_").is_some_and(|suffix| {
        suffix.len() == 32
            && suffix
                .bytes()
                .all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
    })
}

fn validate_welcome(payload: &WelcomePayload) -> Result<(), ProtocolError> {
    if payload.protocol_version != PROTOCOL_VERSION {
        return Err(ProtocolError::UnsupportedProtocol(payload.protocol_version));
    }
    if !check_chars(&payload.session_id, 1, MAX_ID_CHARS)
        || payload.resume && payload.resume_token.is_none()
        || payload
            .resume_token
            .as_deref()
            .is_some_and(|token| !is_resume_token(token))
    {
        return Err(ProtocolError::InvalidPayload("control.welcome"));
    }
    if !check_chars(&payload.server.name, 1, 64)
        || !check_chars(&payload.server.version, 1, 32)
        || !(1000..=120_000).contains(&payload.heartbeat_interval_ms)
        || !(2000..=300_000).contains(&payload.heartbeat_timeout_ms)
        || !(1024..=MAX_WELCOME_FRAME_BYTES as u64).contains(&payload.max_frame_bytes)
        || !(1..=200).contains(&payload.max_batch_events)
        || !(1..=10_000).contains(&payload.max_queue_events)
        || payload.capabilities.len() > 8
    {
        return Err(ProtocolError::InvalidPayload("control.welcome"));
    }
    Ok(())
}

fn validate_ack(payload: &AckPayload) -> Result<(), ProtocolError> {
    if !is_valid_id(&payload.reference)
        || payload.seq == 0
        || payload.accepted > MAX_EVENTS_PER_BATCH as u64
        || payload.rejected > MAX_EVENTS_PER_BATCH as u64
        || payload.duplicates > MAX_EVENTS_PER_BATCH as u64
        || payload.dropped > 1_000_000
    {
        return Err(ProtocolError::InvalidPayload("control.ack"));
    }
    Ok(())
}

fn validate_rejected(payload: &RejectedPayload) -> Result<(), ProtocolError> {
    if !check_chars(&payload.message, 1, MAX_REJECTION_MESSAGE_CHARS) {
        return Err(ProtocolError::InvalidPayload("control.rejected"));
    }
    if let Some(retry_after) = payload.retry_after_ms {
        if retry_after > 3_600_000 {
            return Err(ProtocolError::InvalidPayload("control.rejected"));
        }
    }
    Ok(())
}

/// Parses and validates a server-to-client message. Used by contract tests.
pub fn parse_server_message(raw: &str) -> Result<ServerMessage, ProtocolError> {
    let envelope = parse_envelope(raw)?;
    validate_client_envelope(&envelope)?;
    match envelope.kind.as_str() {
        "control.welcome" => {
            let payload: WelcomePayload = serde_json::from_value(envelope.payload)
                .map_err(|_| ProtocolError::InvalidPayload("control.welcome"))?;
            validate_welcome(&payload)?;
            Ok(ServerMessage::Welcome {
                v: PROTOCOL_VERSION,
                id: envelope.id,
                timestamp: envelope.timestamp,
                payload,
            })
        }
        "control.ack" => {
            let payload: AckPayload = serde_json::from_value(envelope.payload)
                .map_err(|_| ProtocolError::InvalidPayload("control.ack"))?;
            validate_ack(&payload)?;
            Ok(ServerMessage::Ack {
                v: PROTOCOL_VERSION,
                id: envelope.id,
                timestamp: envelope.timestamp,
                payload,
            })
        }
        "control.pong" => {
            let payload: PongPayload = serde_json::from_value(envelope.payload)
                .map_err(|_| ProtocolError::InvalidPayload("control.pong"))?;
            if !is_valid_id(&payload.reference) {
                return Err(ProtocolError::InvalidPayload("control.pong"));
            }
            if let Some(nonce) = &payload.nonce {
                if !check_chars(nonce, 1, 64) {
                    return Err(ProtocolError::InvalidPayload("control.pong"));
                }
            }
            Ok(ServerMessage::Pong {
                v: PROTOCOL_VERSION,
                id: envelope.id,
                timestamp: envelope.timestamp,
                payload,
            })
        }
        "control.rejected" => {
            let payload: RejectedPayload = serde_json::from_value(envelope.payload)
                .map_err(|_| ProtocolError::InvalidPayload("control.rejected"))?;
            validate_rejected(&payload)?;
            Ok(ServerMessage::Rejected {
                v: PROTOCOL_VERSION,
                id: envelope.id,
                timestamp: envelope.timestamp,
                payload,
            })
        }
        "control.state_edit" => {
            let payload: StateEditPayload = serde_json::from_value(envelope.payload)
                .map_err(|_| ProtocolError::InvalidPayload("control.state_edit"))?;
            validate_state_edit(&payload)?;
            Ok(ServerMessage::StateEdit {
                v: PROTOCOL_VERSION,
                id: envelope.id,
                timestamp: envelope.timestamp,
                payload,
            })
        }
        "control.state_resync" => {
            let payload: StateResyncPayload = serde_json::from_value(envelope.payload)
                .map_err(|_| ProtocolError::InvalidPayload("control.state_resync"))?;
            validate_state_resync(&payload)?;
            Ok(ServerMessage::StateResync {
                v: PROTOCOL_VERSION,
                id: envelope.id,
                timestamp: envelope.timestamp,
                payload,
            })
        }
        "control.storage_request" => {
            let payload: StorageRequestPayload = serde_json::from_value(envelope.payload)
                .map_err(|_| ProtocolError::InvalidPayload("control.storage_request"))?;
            validate_storage_request(&payload)?;
            Ok(ServerMessage::StorageRequest {
                v: PROTOCOL_VERSION,
                id: envelope.id,
                timestamp: envelope.timestamp,
                payload,
            })
        }
        "control.query_request" => {
            let payload: QueryRequestPayload = serde_json::from_value(envelope.payload)
                .map_err(|_| ProtocolError::InvalidPayload("control.query_request"))?;
            validate_query_request(&payload)?;
            Ok(ServerMessage::QueryRequest {
                v: PROTOCOL_VERSION,
                id: envelope.id,
                timestamp: envelope.timestamp,
                payload,
            })
        }
        "control.command_request" => {
            let payload: CommandRequestPayload = serde_json::from_value(envelope.payload)
                .map_err(|_| ProtocolError::InvalidPayload("control.command_request"))?;
            validate_command_request(&payload)?;
            Ok(ServerMessage::CommandRequest {
                v: PROTOCOL_VERSION,
                id: envelope.id,
                timestamp: envelope.timestamp,
                payload,
            })
        }
        "control.capture_policy" => {
            let payload: CapturePolicyPayload = serde_json::from_value(envelope.payload)
                .map_err(|_| ProtocolError::InvalidPayload("control.capture_policy"))?;
            validate_capture_policy(&payload)?;
            Ok(ServerMessage::CapturePolicy {
                v: PROTOCOL_VERSION,
                id: envelope.id,
                timestamp: envelope.timestamp,
                payload,
            })
        }
        _ => Err(ProtocolError::UnknownMessageType),
    }
}

/// Runtime JSON depth check exposed for schema-bound tests.
pub fn value_depth(value: &Value) -> usize {
    json_depth(value)
}
