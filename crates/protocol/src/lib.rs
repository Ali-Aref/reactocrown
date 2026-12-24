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
}

impl Event {
    pub fn id(&self) -> &str {
        match self {
            Self::LogEntry { id, .. } | Self::DeviceInfo { id, .. } => id,
        }
    }

    pub fn timestamp(&self) -> u64 {
        match self {
            Self::LogEntry { timestamp, .. } | Self::DeviceInfo { timestamp, .. } => *timestamp,
        }
    }

    pub fn kind(&self) -> &'static str {
        match self {
            Self::LogEntry { .. } => "log.entry",
            Self::DeviceInfo { .. } => "device.info",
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
