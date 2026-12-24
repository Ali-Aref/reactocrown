//! Canonical v1 wire types and strict validators for the ReactoCrown protocol.
//!
//! The JSON Schema files under `schemas/v1/` and the cross-language fixtures
//! under `schemas/fixtures/` are the contract shared with `@reactocrown/protocol`.
//! Validation is intentionally manual and order-stable so both languages reject
//! the same malformed or out-of-bounds documents with the same error codes.

use std::fmt;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use thiserror::Error;

pub const PROTOCOL_VERSION: u32 = 1;

/// Maximum serialized text frame accepted in either direction (bytes).
pub const MAX_FRAME_BYTES: usize = 256 * 1024;
/// Maximum serialized bytes of all events in a single batch.
pub const MAX_BATCH_BYTES: usize = 192 * 1024;
/// Maximum serialized bytes of one event.
pub const MAX_EVENT_BYTES: usize = 64 * 1024;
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
/// Maximum characters for a network request URL after redaction.
pub const MAX_NETWORK_URL_CHARS: usize = 2048;
/// Maximum headers captured per request/response.
pub const MAX_NETWORK_HEADERS: usize = 64;
/// Maximum header name characters.
pub const MAX_NETWORK_HEADER_KEY_CHARS: usize = 128;
/// Maximum header value characters.
pub const MAX_NETWORK_HEADER_VALUE_CHARS: usize = 2048;
/// Maximum characters in a captured request/response body string.
pub const MAX_NETWORK_BODY_STRING_CHARS: usize = 32768;
/// Maximum items/properties in a captured body.
pub const MAX_NETWORK_BODY_ITEMS: usize = 50;
/// Maximum duration or timing phase accepted in milliseconds (1 hour).
pub const MAX_NETWORK_TIMING_MS: u64 = 3_600_000;
/// Server heartbeat configuration defaults.
pub const DEFAULT_HEARTBEAT_INTERVAL_MS: u64 = 15_000;
pub const DEFAULT_HEARTBEAT_TIMEOUT_MS: u64 = 45_000;
/// Server-side outbound queue recommendation sent to clients.
pub const DEFAULT_MAX_QUEUE_EVENTS: usize = 500;
/// Maximum concurrent WebSocket connections accepted by one server.
pub const MAX_CONNECTIONS: usize = 16;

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
}

impl NetworkTransport {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Fetch => "fetch",
            Self::Xhr => "xhr",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "fetch" => Some(Self::Fetch),
            "xhr" => Some(Self::Xhr),
            _ => None,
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
}

impl fmt::Debug for HelloPayload {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        formatter
            .debug_struct("HelloPayload")
            .field("protocol_version", &self.protocol_version)
            .field("client", &self.client)
            .field("capabilities", &self.capabilities)
            .field("pairing_token", &"[redacted]")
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
}

impl Event {
    pub fn id(&self) -> &str {
        match self {
            Self::LogEntry { id, .. }
            | Self::DeviceInfo { id, .. }
            | Self::NetworkStart { id, .. }
            | Self::NetworkComplete { id, .. }
            | Self::NetworkFailure { id, .. }
            | Self::NetworkCancel { id, .. } => id,
        }
    }

    pub fn timestamp(&self) -> u64 {
        match self {
            Self::LogEntry { timestamp, .. }
            | Self::DeviceInfo { timestamp, .. }
            | Self::NetworkStart { timestamp, .. }
            | Self::NetworkComplete { timestamp, .. }
            | Self::NetworkFailure { timestamp, .. }
            | Self::NetworkCancel { timestamp, .. } => *timestamp,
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
}

impl ClientMessage {
    pub fn id(&self) -> &str {
        match self {
            Self::Hello { id, .. } | Self::EventBatch { id, .. } | Self::Ping { id, .. } => id,
        }
    }

    pub fn kind(&self) -> &'static str {
        match self {
            Self::Hello { .. } => "control.hello",
            Self::EventBatch { .. } => "event.batch",
            Self::Ping { .. } => "control.ping",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ServerInfo {
    pub name: String,
    pub version: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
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
    pub capabilities: Vec<Capability>,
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

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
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

    pub fn id(&self) -> &str {
        match self {
            Self::Welcome { id, .. }
            | Self::Ack { id, .. }
            | Self::Pong { id, .. }
            | Self::Rejected { id, .. } => id,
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
        Value::String(text) if text.chars().count() > MAX_NETWORK_BODY_STRING_CHARS => {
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

/// Validates one event after deserialization, including bounds not expressible
/// in JSON Schema (nesting depth and serialized event size).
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
        _ => Err(ProtocolError::UnknownMessageType),
    }
}

fn validate_welcome(payload: &WelcomePayload) -> Result<(), ProtocolError> {
    if payload.protocol_version != PROTOCOL_VERSION {
        return Err(ProtocolError::UnsupportedProtocol(payload.protocol_version));
    }
    if !check_chars(&payload.session_id, 1, MAX_ID_CHARS) || payload.resume {
        return Err(ProtocolError::InvalidPayload("control.welcome"));
    }
    if !check_chars(&payload.server.name, 1, 64)
        || !check_chars(&payload.server.version, 1, 32)
        || !(1000..=120_000).contains(&payload.heartbeat_interval_ms)
        || !(2000..=300_000).contains(&payload.heartbeat_timeout_ms)
        || !(1024..=1_048_576).contains(&payload.max_frame_bytes)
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
        _ => Err(ProtocolError::UnknownMessageType),
    }
}

/// Runtime JSON depth check exposed for schema-bound tests.
pub fn value_depth(value: &Value) -> usize {
    json_depth(value)
}
