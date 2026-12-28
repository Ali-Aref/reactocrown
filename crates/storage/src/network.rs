//! Network request metadata, sanitized detail storage and queries.
//!
//! Metadata lives in `network_requests` (indexed by session and request) while
//! headers, captured payloads and timing live in `network_details`, so list
//! pages stay metadata-only and details load lazily when a row is selected.

use std::collections::{BTreeMap, HashMap, HashSet};

use reactocrown_protocol::{
    HttpMethod, NetworkBody, NetworkBodyOmittedReason, NetworkTiming, NetworkTransport,
    NetworkWebSocketOutcome,
};
use rusqlite::types::Value as SqlValue;
use rusqlite::{params, params_from_iter, Connection, OptionalExtension, Transaction};
use serde::{Deserialize, Serialize};

use crate::sessions::fts_phrase;
use crate::{escape_like, truncate_chars, StorageConfig, StorageError};

pub const MAX_NETWORK_URL_CHARS: usize = 65_536;
pub const MAX_NETWORK_HEADER_COUNT: usize = 512;
pub const MAX_NETWORK_HEADER_KEY_CHARS: usize = 256;
pub const MAX_NETWORK_HEADER_VALUE_CHARS: usize = 65_536;
pub const MAX_NETWORK_BODY_JSON_BYTES: usize = 64 * 1024 * 1024;
pub const MAX_NETWORK_ERROR_CHARS: usize = 512;
pub const MAX_NETWORK_STATUS_TEXT_CHARS: usize = 128;
pub const MAX_NETWORK_REASON_CHARS: usize = 256;
pub const MAX_NETWORK_TIMING_MS: u64 = 3_600_000;
pub const DEFAULT_MAX_REQUESTS_PER_SESSION: usize = 50_000;
pub const DEFAULT_MAX_TOTAL_REQUESTS: usize = 100_000;
pub const DEFAULT_MAX_EXPORT_REQUESTS: usize = 20_000;
pub const MAX_NETWORK_PAGE_LIMIT: u32 = 500;
pub const MAX_NETWORK_REFRESH_IDS: usize = 256;
pub const DEFAULT_NETWORK_PAGE_LIMIT: u32 = 250;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum NetworkRequestState {
    #[default]
    Pending,
    Open,
    Success,
    Failed,
    Cancelled,
    Interrupted,
}

impl NetworkRequestState {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Pending => "pending",
            Self::Open => "open",
            Self::Success => "success",
            Self::Failed => "failed",
            Self::Cancelled => "cancelled",
            Self::Interrupted => "interrupted",
        }
    }

    pub fn parse(value: &str) -> Self {
        match value {
            "open" => Self::Open,
            "success" => Self::Success,
            "failed" => Self::Failed,
            "cancelled" => Self::Cancelled,
            "interrupted" => Self::Interrupted,
            _ => Self::Pending,
        }
    }

    fn is_terminal(self) -> bool {
        !matches!(self, Self::Pending | Self::Open)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum NetworkSortField {
    #[default]
    Time,
    Method,
    Endpoint,
    Status,
    Transport,
    Duration,
    Size,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum SortDirection {
    Asc,
    #[default]
    Desc,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum NetworkDirection {
    #[default]
    Latest,
    Older,
    Newer,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkQuery {
    pub session_id: String,
    #[serde(default)]
    pub direction: NetworkDirection,
    #[serde(default)]
    pub cursor_id: Option<i64>,
    #[serde(default = "default_network_page_limit")]
    pub limit: u32,
    #[serde(default)]
    pub search: Option<String>,
    #[serde(default)]
    pub method: Option<HttpMethod>,
    #[serde(default)]
    pub status_group: Option<String>,
    #[serde(default)]
    pub transport: Option<NetworkTransport>,
    #[serde(default)]
    pub sort_by: Option<NetworkSortField>,
    #[serde(default)]
    pub sort_dir: Option<SortDirection>,
}

fn default_network_page_limit() -> u32 {
    DEFAULT_NETWORK_PAGE_LIMIT
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkRow {
    pub id: i64,
    pub session_id: String,
    pub request_id: String,
    pub transport: Option<NetworkTransport>,
    pub method: Option<HttpMethod>,
    pub url: String,
    pub state: NetworkRequestState,
    pub status_code: Option<u16>,
    pub status_text: Option<String>,
    pub duration_ms: Option<u64>,
    pub started_at_ms: u64,
    pub completed_at_ms: Option<u64>,
    pub request_size_bytes: Option<u64>,
    pub response_size_bytes: Option<u64>,
    pub error_message: Option<String>,
    pub has_request_body: bool,
    pub has_response_body: bool,
    pub request_body_truncated: bool,
    pub response_body_truncated: bool,
    pub request_body_omitted: Option<NetworkBodyOmittedReason>,
    pub response_body_omitted: Option<NetworkBodyOmittedReason>,
    pub has_timing: bool,
    #[serde(default)]
    pub opened_at_ms: Option<u64>,
    #[serde(default)]
    pub close_code: Option<u16>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkDetail {
    #[serde(flatten)]
    pub request: NetworkRow,
    pub request_headers: Option<BTreeMap<String, String>>,
    pub response_headers: Option<BTreeMap<String, String>>,
    pub request_body: Option<NetworkBody>,
    pub response_body: Option<NetworkBody>,
    pub timing: Option<NetworkTiming>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct NetworkFacets {
    pub total: u64,
    pub failed: u64,
    pub pending: u64,
    pub cancelled: u64,
    pub average_duration_ms: Option<u64>,
    pub transferred_bytes: u64,
    pub dropped_reported: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkPage {
    pub session_id: String,
    pub rows: Vec<NetworkRow>,
    pub has_more: bool,
    pub matched_count: u64,
    pub facets: NetworkFacets,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClearNetworkResult {
    pub session_id: String,
    pub cleared: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkRequestExportDocument {
    pub format: &'static str,
    pub exported_at_ms: u64,
    pub request: NetworkDetail,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkExportDocument {
    pub format: &'static str,
    pub exported_at_ms: u64,
    pub truncated: bool,
    pub session: crate::LogSessionSummary,
    pub requests: Vec<NetworkDetail>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapturedNetworkStart {
    pub event_id: String,
    pub session_id: String,
    pub timestamp_ms: u64,
    pub received_at_ms: u64,
    pub request_id: String,
    pub method: HttpMethod,
    pub url: String,
    pub transport: NetworkTransport,
    pub request_headers: Option<BTreeMap<String, String>>,
    pub request_body: Option<NetworkBody>,
    pub request_body_omitted: Option<NetworkBodyOmittedReason>,
    pub request_size_bytes: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapturedNetworkComplete {
    pub event_id: String,
    pub session_id: String,
    pub timestamp_ms: u64,
    pub received_at_ms: u64,
    pub request_id: String,
    pub status: u16,
    pub status_text: Option<String>,
    pub duration_ms: u64,
    pub response_headers: Option<BTreeMap<String, String>>,
    pub response_body: Option<NetworkBody>,
    pub response_body_omitted: Option<NetworkBodyOmittedReason>,
    pub request_size_bytes: Option<u64>,
    pub response_size_bytes: Option<u64>,
    pub timing: Option<NetworkTiming>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapturedNetworkFailure {
    pub event_id: String,
    pub session_id: String,
    pub timestamp_ms: u64,
    pub received_at_ms: u64,
    pub request_id: String,
    pub duration_ms: Option<u64>,
    pub error_message: String,
    pub timed_out: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapturedNetworkCancel {
    pub event_id: String,
    pub session_id: String,
    pub timestamp_ms: u64,
    pub received_at_ms: u64,
    pub request_id: String,
    pub duration_ms: Option<u64>,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapturedNetworkWebSocketStart {
    pub event_id: String,
    pub session_id: String,
    pub timestamp_ms: u64,
    pub received_at_ms: u64,
    pub request_id: String,
    pub url: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapturedNetworkWebSocketOpen {
    pub event_id: String,
    pub session_id: String,
    pub timestamp_ms: u64,
    pub received_at_ms: u64,
    pub request_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapturedNetworkWebSocketEnd {
    pub event_id: String,
    pub session_id: String,
    pub timestamp_ms: u64,
    pub received_at_ms: u64,
    pub request_id: String,
    pub outcome: NetworkWebSocketOutcome,
    pub close_code: Option<u16>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum CapturedNetworkEvent {
    Start(CapturedNetworkStart),
    Complete(CapturedNetworkComplete),
    Failure(CapturedNetworkFailure),
    Cancel(CapturedNetworkCancel),
    WebSocketStart(CapturedNetworkWebSocketStart),
    WebSocketOpen(CapturedNetworkWebSocketOpen),
    WebSocketEnd(CapturedNetworkWebSocketEnd),
}

impl CapturedNetworkEvent {
    fn session_id(&self) -> &str {
        match self {
            Self::Start(event) => &event.session_id,
            Self::Complete(event) => &event.session_id,
            Self::Failure(event) => &event.session_id,
            Self::Cancel(event) => &event.session_id,
            Self::WebSocketStart(event) => &event.session_id,
            Self::WebSocketOpen(event) => &event.session_id,
            Self::WebSocketEnd(event) => &event.session_id,
        }
    }

    fn timestamp_ms(&self) -> u64 {
        match self {
            Self::Start(event) => event.timestamp_ms,
            Self::Complete(event) => event.timestamp_ms,
            Self::Failure(event) => event.timestamp_ms,
            Self::Cancel(event) => event.timestamp_ms,
            Self::WebSocketStart(event) => event.timestamp_ms,
            Self::WebSocketOpen(event) => event.timestamp_ms,
            Self::WebSocketEnd(event) => event.timestamp_ms,
        }
    }
}

fn sanitize_headers(headers: Option<BTreeMap<String, String>>) -> Option<BTreeMap<String, String>> {
    let headers = headers?;
    let mut sanitized = BTreeMap::new();
    for (key, value) in headers.into_iter().take(MAX_NETWORK_HEADER_COUNT) {
        let (safe_key, _) = truncate_chars(&key, MAX_NETWORK_HEADER_KEY_CHARS);
        let (safe_value, _) = truncate_chars(&value, MAX_NETWORK_HEADER_VALUE_CHARS);
        sanitized.insert(safe_key, safe_value);
    }
    Some(sanitized)
}

fn sanitize_body(
    body: Option<NetworkBody>,
    omitted: &mut Option<NetworkBodyOmittedReason>,
) -> Option<NetworkBody> {
    let body = body?;
    let encoded_len = serde_json::to_vec(&body.value)
        .map(|bytes| bytes.len())
        .unwrap_or(usize::MAX);
    if encoded_len > MAX_NETWORK_BODY_JSON_BYTES {
        *omitted = Some(NetworkBodyOmittedReason::TooLarge);
        return None;
    }
    Some(body)
}

fn bounded_timing(duration_ms: u64) -> u64 {
    duration_ms.min(MAX_NETWORK_TIMING_MS)
}

pub fn sanitize_captured_network_start(start: &mut CapturedNetworkStart) {
    let (url, _) = truncate_chars(&start.url, MAX_NETWORK_URL_CHARS);
    start.url = url;
    start.request_headers = sanitize_headers(start.request_headers.take());
    start.request_body = sanitize_body(start.request_body.take(), &mut start.request_body_omitted);
    if let Some(size) = start.request_size_bytes.as_mut() {
        *size = (*size).min(1_000_000_000);
    }
}

pub fn sanitize_captured_network_complete(complete: &mut CapturedNetworkComplete) {
    if let Some(status_text) = &complete.status_text {
        let (safe, _) = truncate_chars(status_text, MAX_NETWORK_STATUS_TEXT_CHARS);
        complete.status_text = Some(safe);
    }
    complete.duration_ms = bounded_timing(complete.duration_ms);
    complete.response_headers = sanitize_headers(complete.response_headers.take());
    complete.response_body = sanitize_body(
        complete.response_body.take(),
        &mut complete.response_body_omitted,
    );
    if let Some(size) = complete.request_size_bytes.as_mut() {
        *size = (*size).min(1_000_000_000);
    }
    if let Some(size) = complete.response_size_bytes.as_mut() {
        *size = (*size).min(1_000_000_000);
    }
}

pub fn sanitize_captured_network_failure(failure: &mut CapturedNetworkFailure) {
    let (message, _) = truncate_chars(&failure.error_message, MAX_NETWORK_ERROR_CHARS);
    failure.error_message = message;
    if let Some(duration) = failure.duration_ms.as_mut() {
        *duration = bounded_timing(*duration);
    }
}

pub fn sanitize_captured_network_cancel(cancel: &mut CapturedNetworkCancel) {
    if let Some(reason) = &cancel.reason {
        let (safe, _) = truncate_chars(reason, MAX_NETWORK_REASON_CHARS);
        cancel.reason = Some(safe);
    }
    if let Some(duration) = cancel.duration_ms.as_mut() {
        *duration = bounded_timing(*duration);
    }
}

/// Keeps scheme, host, port and path while dropping user info, query and
/// fragment so WebSocket endpoints cannot leak credentials in captured URLs.
pub fn sanitize_websocket_endpoint(raw_url: &str, max_chars: usize) -> String {
    let cleaned: String = raw_url
        .chars()
        .map(|ch| if ch == '\r' || ch == '\n' { ' ' } else { ch })
        .collect();
    let before_query = cleaned
        .split(['?', '#'])
        .next()
        .unwrap_or("")
        .trim()
        .to_string();
    let without_userinfo = if let Some(scheme_end) = before_query.find("://") {
        let authority_start = scheme_end + 3;
        let authority_end = before_query[authority_start..]
            .find('/')
            .map(|index| authority_start + index)
            .unwrap_or(before_query.len());
        let authority = &before_query[authority_start..authority_end];
        if let Some(at) = authority.rfind('@') {
            format!(
                "{}{}",
                &before_query[..authority_start],
                &before_query[authority_start + at + 1..]
            )
        } else {
            before_query
        }
    } else {
        before_query
    };
    let (bounded, _) = truncate_chars(without_userinfo.trim(), max_chars);
    if bounded.is_empty() {
        "(invalid URL)".to_string()
    } else {
        bounded
    }
}

pub fn sanitize_captured_network_websocket_start(start: &mut CapturedNetworkWebSocketStart) {
    start.url = sanitize_websocket_endpoint(&start.url, MAX_NETWORK_URL_CHARS);
}

pub fn sanitize_captured_network_event(event: &mut CapturedNetworkEvent) {
    match event {
        CapturedNetworkEvent::Start(start) => sanitize_captured_network_start(start),
        CapturedNetworkEvent::Complete(complete) => sanitize_captured_network_complete(complete),
        CapturedNetworkEvent::Failure(failure) => sanitize_captured_network_failure(failure),
        CapturedNetworkEvent::Cancel(cancel) => sanitize_captured_network_cancel(cancel),
        CapturedNetworkEvent::WebSocketStart(start) => {
            sanitize_captured_network_websocket_start(start)
        }
        CapturedNetworkEvent::WebSocketOpen(_) => {}
        CapturedNetworkEvent::WebSocketEnd(_) => {}
    }
}

pub(crate) const NETWORK_ROW_COLUMNS: &str =
    "n.id, n.session_id, n.request_id, n.transport, n.method, n.url,
    n.state, n.status_code, n.status_text, n.duration_ms, n.started_at_ms, n.completed_at_ms,
    n.request_size_bytes, n.response_size_bytes, n.error_message, n.has_request_body,
    n.has_response_body, n.request_body_truncated, n.response_body_truncated,
    n.request_body_omitted, n.response_body_omitted, n.has_timing, n.opened_at_ms, n.close_code";

fn parse_method(value: Option<String>) -> Option<HttpMethod> {
    value.as_deref().and_then(HttpMethod::parse)
}

fn parse_transport(value: Option<String>) -> Option<NetworkTransport> {
    value.as_deref().and_then(NetworkTransport::parse)
}

fn parse_omitted(value: Option<String>) -> Option<NetworkBodyOmittedReason> {
    value.as_deref().and_then(NetworkBodyOmittedReason::parse)
}

pub(crate) fn network_row_from_row(row: &rusqlite::Row<'_>) -> Result<NetworkRow, rusqlite::Error> {
    Ok(NetworkRow {
        id: row.get(0)?,
        session_id: row.get(1)?,
        request_id: row.get(2)?,
        transport: parse_transport(row.get(3)?),
        method: parse_method(row.get(4)?),
        url: row.get(5)?,
        state: NetworkRequestState::parse(&row.get::<_, String>(6)?),
        status_code: row
            .get::<_, Option<i64>>(7)?
            .map(|value| value.clamp(0, 599) as u16),
        status_text: row.get(8)?,
        duration_ms: row
            .get::<_, Option<i64>>(9)?
            .map(|value| value.max(0) as u64),
        started_at_ms: row.get::<_, i64>(10)?.max(0) as u64,
        completed_at_ms: row
            .get::<_, Option<i64>>(11)?
            .map(|value| value.max(0) as u64),
        request_size_bytes: row
            .get::<_, Option<i64>>(12)?
            .map(|value| value.max(0) as u64),
        response_size_bytes: row
            .get::<_, Option<i64>>(13)?
            .map(|value| value.max(0) as u64),
        error_message: row.get(14)?,
        has_request_body: row.get::<_, i64>(15)? != 0,
        has_response_body: row.get::<_, i64>(16)? != 0,
        request_body_truncated: row.get::<_, i64>(17)? != 0,
        response_body_truncated: row.get::<_, i64>(18)? != 0,
        request_body_omitted: parse_omitted(row.get(19)?),
        response_body_omitted: parse_omitted(row.get(20)?),
        has_timing: row.get::<_, i64>(21)? != 0,
        opened_at_ms: row
            .get::<_, Option<i64>>(22)?
            .map(|value| value.max(0) as u64),
        close_code: row
            .get::<_, Option<i64>>(23)?
            .map(|value| value.clamp(0, 65_535) as u16),
    })
}

fn detail_from_row(row: &rusqlite::Row<'_>) -> Result<NetworkDetail, rusqlite::Error> {
    let request = network_row_from_row(row)?;
    let request_headers: Option<String> = row.get(24)?;
    let response_headers: Option<String> = row.get(25)?;
    let request_body: Option<String> = row.get(26)?;
    let response_body: Option<String> = row.get(27)?;
    let timing: Option<String> = row.get(28)?;
    Ok(NetworkDetail {
        request,
        request_headers: request_headers.and_then(|raw| serde_json::from_str(&raw).ok()),
        response_headers: response_headers.and_then(|raw| serde_json::from_str(&raw).ok()),
        request_body: request_body.and_then(|raw| serde_json::from_str(&raw).ok()),
        response_body: response_body.and_then(|raw| serde_json::from_str(&raw).ok()),
        timing: timing.and_then(|raw| serde_json::from_str(&raw).ok()),
    })
}

#[allow(clippy::too_many_arguments)]
fn upsert_details(
    tx: &Transaction<'_>,
    session_id: &str,
    request_id: &str,
    now_ms: i64,
    request_headers_json: Option<String>,
    request_body_json: Option<String>,
    response_headers_json: Option<String>,
    response_body_json: Option<String>,
    timing_json: Option<String>,
) -> Result<(), rusqlite::Error> {
    if request_headers_json.is_none()
        && request_body_json.is_none()
        && response_headers_json.is_none()
        && response_body_json.is_none()
        && timing_json.is_none()
    {
        return Ok(());
    }
    tx.execute(
        "INSERT INTO network_details (
            session_id, request_id, request_headers_json, request_body_json,
            response_headers_json, response_body_json, timing_json, updated_at_ms
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
         ON CONFLICT(session_id, request_id) DO UPDATE SET
            request_headers_json = COALESCE(excluded.request_headers_json, network_details.request_headers_json),
            request_body_json = COALESCE(excluded.request_body_json, network_details.request_body_json),
            response_headers_json = COALESCE(excluded.response_headers_json, network_details.response_headers_json),
            response_body_json = COALESCE(excluded.response_body_json, network_details.response_body_json),
            timing_json = COALESCE(excluded.timing_json, network_details.timing_json),
            updated_at_ms = excluded.updated_at_ms",
        params![
            session_id,
            request_id,
            request_headers_json,
            request_body_json,
            response_headers_json,
            response_body_json,
            timing_json,
            now_ms,
        ],
    )?;
    Ok(())
}

fn headers_json(headers: Option<&BTreeMap<String, String>>) -> Option<String> {
    headers.map(|headers| serde_json::to_string(headers).unwrap_or_else(|_| "{}".to_string()))
}

fn body_json(body: Option<&NetworkBody>) -> Option<String> {
    body.and_then(|body| serde_json::to_string(body).ok())
}

struct ExistingRow {
    id: i64,
    state: NetworkRequestState,
    started_at_ms: i64,
}

fn find_existing(
    tx: &Transaction<'_>,
    session_id: &str,
    request_id: &str,
) -> Result<Option<ExistingRow>, rusqlite::Error> {
    tx.query_row(
        "SELECT id, state, started_at_ms FROM network_requests WHERE session_id = ?1 AND request_id = ?2",
        params![session_id, request_id],
        |row| {
            Ok(ExistingRow {
                id: row.get(0)?,
                state: NetworkRequestState::parse(&row.get::<_, String>(1)?),
                started_at_ms: row.get(2)?,
            })
        },
    )
    .optional()
}

fn sync_session_count(
    tx: &Transaction<'_>,
    session_id: &str,
    session_counts: &mut HashMap<String, i64>,
) -> Result<i64, rusqlite::Error> {
    let count: i64 = tx.query_row(
        "SELECT COUNT(*) FROM network_requests WHERE session_id = ?1",
        params![session_id],
        |row| row.get(0),
    )?;
    session_counts.insert(session_id.to_string(), count);
    Ok(count)
}

fn sync_http_session_count(tx: &Transaction<'_>, session_id: &str) -> Result<i64, rusqlite::Error> {
    tx.query_row(
        "SELECT COUNT(*) FROM network_requests
         WHERE session_id = ?1 AND COALESCE(transport, '') != 'websocket'",
        params![session_id],
        |row| row.get(0),
    )
}

pub(crate) fn apply_network_events(
    connection: &mut Connection,
    config: &StorageConfig,
    mut events: Vec<CapturedNetworkEvent>,
    session_counts: &mut HashMap<String, i64>,
    total_count: &mut i64,
) -> Result<u64, rusqlite::Error> {
    for event in &mut events {
        sanitize_captured_network_event(event);
    }

    let tx = connection.transaction()?;
    let mut inserted_requests = 0u64;
    let mut touched_sessions: HashSet<String> = HashSet::new();
    let mut activity: HashMap<String, i64> = HashMap::new();

    for event in &events {
        let session_id = event.session_id().to_string();
        let timestamp = event.timestamp_ms().min(i64::MAX as u64) as i64;
        touched_sessions.insert(session_id.clone());
        let activity_entry = activity.entry(session_id.clone()).or_insert(timestamp);
        if timestamp > *activity_entry {
            *activity_entry = timestamp;
        }

        match event {
            CapturedNetworkEvent::Start(start) => {
                let request_headers = headers_json(start.request_headers.as_ref());
                let request_body = body_json(start.request_body.as_ref());
                let existing = find_existing(&tx, &start.session_id, &start.request_id)?;
                let request_size = start.request_size_bytes.map(|value| value as i64);
                let has_body = if start.request_body.is_some() {
                    1i64
                } else {
                    0
                };
                let truncated = if start
                    .request_body
                    .as_ref()
                    .and_then(|body| body.truncated)
                    .unwrap_or(false)
                {
                    1i64
                } else {
                    0
                };
                let omitted = start
                    .request_body_omitted
                    .map(|reason| reason.as_str().to_string());
                match existing {
                    Some(row) => {
                        tx.execute(
                            "UPDATE network_requests SET
                                method = COALESCE(method, ?2),
                                url = CASE WHEN url = '' THEN ?3 ELSE url END,
                                transport = COALESCE(transport, ?4),
                                started_at_ms = ?5,
                                request_size_bytes = COALESCE(?6, request_size_bytes),
                                has_request_body = MAX(has_request_body, ?7),
                                request_body_truncated = MAX(request_body_truncated, ?8),
                                request_body_omitted = COALESCE(?9, request_body_omitted),
                                updated_at_ms = ?10
                             WHERE id = ?1",
                            params![
                                row.id,
                                start.method.as_str(),
                                start.url,
                                start.transport.as_str(),
                                start.timestamp_ms as i64,
                                request_size,
                                has_body,
                                truncated,
                                omitted,
                                start.received_at_ms as i64,
                            ],
                        )?;
                    }
                    None => {
                        tx.execute(
                            "INSERT INTO network_requests (
                                session_id, request_id, transport, method, url, state,
                                status_code, status_text, duration_ms, started_at_ms, completed_at_ms,
                                request_size_bytes, response_size_bytes, error_message,
                                has_request_body, has_response_body, request_body_truncated,
                                response_body_truncated, request_body_omitted, response_body_omitted,
                                has_timing, created_at_ms, updated_at_ms
                             ) VALUES (?1, ?2, ?3, ?4, ?5, 'pending', NULL, NULL, NULL, ?6, NULL,
                                ?7, NULL, NULL, ?8, 0, ?9, 0, ?10, NULL, 0, ?11, ?12)",
                            params![
                                start.session_id,
                                start.request_id,
                                start.transport.as_str(),
                                start.method.as_str(),
                                start.url,
                                start.timestamp_ms as i64,
                                request_size,
                                has_body,
                                truncated,
                                omitted,
                                start.received_at_ms as i64,
                                start.received_at_ms as i64,
                            ],
                        )?;
                        sync_session_count(&tx, &start.session_id, session_counts)?;
                        *total_count = total_count.saturating_add(1);
                        inserted_requests += 1;
                    }
                }
                upsert_details(
                    &tx,
                    &start.session_id,
                    &start.request_id,
                    start.received_at_ms as i64,
                    request_headers,
                    request_body,
                    None,
                    None,
                    None,
                )?;
            }
            CapturedNetworkEvent::Complete(complete) => {
                let response_headers = headers_json(complete.response_headers.as_ref());
                let response_body = body_json(complete.response_body.as_ref());
                let timing = complete.timing.as_ref().map(|timing| {
                    serde_json::to_string(timing).unwrap_or_else(|_| "{}".to_string())
                });
                let request_size = complete.request_size_bytes.map(|value| value as i64);
                let response_size = complete.response_size_bytes.map(|value| value as i64);
                let has_body = if complete.response_body.is_some() {
                    1i64
                } else {
                    0
                };
                let truncated = if complete
                    .response_body
                    .as_ref()
                    .and_then(|body| body.truncated)
                    .unwrap_or(false)
                {
                    1i64
                } else {
                    0
                };
                let omitted = complete
                    .response_body_omitted
                    .map(|reason| reason.as_str().to_string());
                let has_timing = if complete.timing.is_some() { 1i64 } else { 0 };
                let existing = find_existing(&tx, &complete.session_id, &complete.request_id)?;
                match existing {
                    Some(row) => {
                        if !row.state.is_terminal() {
                            tx.execute(
                                "UPDATE network_requests SET
                                    state = 'success',
                                    status_code = ?2,
                                    status_text = ?3,
                                    duration_ms = ?4,
                                    completed_at_ms = ?5,
                                    request_size_bytes = COALESCE(?6, request_size_bytes),
                                    response_size_bytes = COALESCE(?7, response_size_bytes),
                                    has_response_body = MAX(has_response_body, ?8),
                                    response_body_truncated = MAX(response_body_truncated, ?9),
                                    response_body_omitted = COALESCE(?10, response_body_omitted),
                                    has_timing = MAX(has_timing, ?11),
                                    updated_at_ms = ?12
                                 WHERE id = ?1",
                                params![
                                    row.id,
                                    i64::from(complete.status),
                                    complete.status_text,
                                    complete.duration_ms as i64,
                                    complete.timestamp_ms as i64,
                                    request_size,
                                    response_size,
                                    has_body,
                                    truncated,
                                    omitted,
                                    has_timing,
                                    complete.received_at_ms as i64,
                                ],
                            )?;
                        }
                    }
                    None => {
                        let duration = complete.duration_ms as i64;
                        let started = (complete.timestamp_ms as i64)
                            .saturating_sub(duration)
                            .max(0);
                        tx.execute(
                            "INSERT INTO network_requests (
                                session_id, request_id, transport, method, url, state,
                                status_code, status_text, duration_ms, started_at_ms, completed_at_ms,
                                request_size_bytes, response_size_bytes, error_message,
                                has_request_body, has_response_body, request_body_truncated,
                                response_body_truncated, request_body_omitted, response_body_omitted,
                                has_timing, created_at_ms, updated_at_ms
                             ) VALUES (?1, ?2, NULL, NULL, '', 'success', ?3, ?4, ?5, ?6, ?7,
                                ?8, ?9, NULL, 0, ?10, 0, ?11, NULL, ?12, ?13, ?14, ?15)",
                            params![
                                complete.session_id,
                                complete.request_id,
                                i64::from(complete.status),
                                complete.status_text,
                                duration,
                                started,
                                complete.timestamp_ms as i64,
                                request_size,
                                response_size,
                                has_body,
                                truncated,
                                omitted,
                                has_timing,
                                complete.received_at_ms as i64,
                                complete.received_at_ms as i64,
                            ],
                        )?;
                        sync_session_count(&tx, &complete.session_id, session_counts)?;
                        *total_count = total_count.saturating_add(1);
                        inserted_requests += 1;
                    }
                }
                upsert_details(
                    &tx,
                    &complete.session_id,
                    &complete.request_id,
                    complete.received_at_ms as i64,
                    None,
                    None,
                    response_headers,
                    response_body,
                    timing,
                )?;
            }
            CapturedNetworkEvent::Failure(failure) => {
                apply_terminal_outcome(
                    &tx,
                    &failure.session_id,
                    &failure.request_id,
                    NetworkRequestState::Failed,
                    failure.timestamp_ms,
                    failure.received_at_ms,
                    failure.duration_ms,
                    Some(failure.error_message.clone()),
                    session_counts,
                    total_count,
                    &mut inserted_requests,
                )?;
            }
            CapturedNetworkEvent::Cancel(cancel) => {
                apply_terminal_outcome(
                    &tx,
                    &cancel.session_id,
                    &cancel.request_id,
                    NetworkRequestState::Cancelled,
                    cancel.timestamp_ms,
                    cancel.received_at_ms,
                    cancel.duration_ms,
                    cancel.reason.clone(),
                    session_counts,
                    total_count,
                    &mut inserted_requests,
                )?;
            }
            CapturedNetworkEvent::WebSocketStart(start) => {
                let inserted = tx.execute(
                    "INSERT OR IGNORE INTO network_requests (
                        session_id, request_id, transport, method, url, state,
                        status_code, status_text, duration_ms, started_at_ms, completed_at_ms,
                        request_size_bytes, response_size_bytes, error_message,
                        has_request_body, has_response_body, request_body_truncated,
                        response_body_truncated, request_body_omitted, response_body_omitted,
                        has_timing, opened_at_ms, close_code, created_at_ms, updated_at_ms
                     ) VALUES (?1, ?2, 'websocket', NULL, ?3, 'pending',
                        NULL, NULL, NULL, ?4, NULL, NULL, NULL, NULL,
                        0, 0, 0, 0, NULL, NULL, 0, NULL, NULL, ?5, ?6)",
                    params![
                        start.session_id,
                        start.request_id,
                        start.url,
                        start.timestamp_ms as i64,
                        start.received_at_ms as i64,
                        start.received_at_ms as i64,
                    ],
                )?;
                if inserted > 0 {
                    sync_session_count(&tx, &start.session_id, session_counts)?;
                    *total_count = total_count.saturating_add(1);
                    inserted_requests += 1;
                }
            }
            CapturedNetworkEvent::WebSocketOpen(open) => {
                tx.execute(
                    "UPDATE network_requests SET
                        state = 'open',
                        opened_at_ms = COALESCE(opened_at_ms, ?3),
                        updated_at_ms = ?4
                     WHERE session_id = ?1 AND request_id = ?2
                       AND transport = 'websocket' AND state = 'pending'",
                    params![
                        open.session_id,
                        open.request_id,
                        open.timestamp_ms as i64,
                        open.received_at_ms as i64,
                    ],
                )?;
            }
            CapturedNetworkEvent::WebSocketEnd(end) => {
                let existing = find_existing(&tx, &end.session_id, &end.request_id)?;
                if let Some(row) = existing {
                    let is_websocket = tx
                        .query_row(
                            "SELECT transport FROM network_requests WHERE id = ?1",
                            params![row.id],
                            |row| row.get::<_, Option<String>>(0),
                        )
                        .optional()?
                        .flatten()
                        .is_some_and(|transport| transport == "websocket");
                    if is_websocket
                        && !row.state.is_terminal()
                        && matches!(
                            row.state,
                            NetworkRequestState::Pending | NetworkRequestState::Open
                        )
                    {
                        let state = match end.outcome {
                            NetworkWebSocketOutcome::Closed => NetworkRequestState::Success,
                            NetworkWebSocketOutcome::Failed => NetworkRequestState::Failed,
                        };
                        let duration = (end.timestamp_ms as i64 - row.started_at_ms)
                            .max(0)
                            .min(MAX_NETWORK_TIMING_MS as i64);
                        let message = if state == NetworkRequestState::Failed {
                            Some(
                                end.close_code
                                    .map(|code| format!("WebSocket closed with code {code}."))
                                    .unwrap_or_else(|| "WebSocket connection failed.".to_string()),
                            )
                        } else {
                            None
                        };
                        tx.execute(
                            "UPDATE network_requests SET
                                state = ?2,
                                duration_ms = ?3,
                                completed_at_ms = ?4,
                                close_code = ?5,
                                error_message = COALESCE(?6, error_message),
                                updated_at_ms = ?7
                             WHERE id = ?1",
                            params![
                                row.id,
                                state.as_str(),
                                duration,
                                end.timestamp_ms as i64,
                                end.close_code.map(i64::from),
                                message,
                                end.received_at_ms as i64,
                            ],
                        )?;
                    }
                }
            }
        }
    }

    // Per-session request retention.
    let mut removed_total = 0i64;
    for session_id in &touched_sessions {
        let count = *session_counts.entry(session_id.clone()).or_insert(0);
        let overflow = (count - config.max_requests_per_session as i64).max(0);
        if overflow > 0 {
            let deleted = tx.execute(
                "DELETE FROM network_requests WHERE id IN (
                    SELECT id FROM network_requests WHERE session_id = ?1 ORDER BY id ASC LIMIT ?2
                 )",
                params![session_id, overflow],
            )? as i64;
            removed_total += deleted;
            sync_session_count(&tx, session_id, session_counts)?;
        }
        let http_count = sync_http_session_count(&tx, session_id)?;
        let max_activity = activity.get(session_id).copied().unwrap_or(0);
        tx.execute(
            "UPDATE sessions SET
                network_count = ?2,
                last_network_at_ms = CASE
                    WHEN last_network_at_ms IS NULL OR last_network_at_ms < ?3 THEN ?3
                    ELSE last_network_at_ms
                END
             WHERE id = ?1",
            params![session_id, http_count, max_activity],
        )?;
    }
    *total_count = (*total_count - removed_total).max(0);

    if *total_count > config.max_total_requests as i64 {
        let overflow = *total_count - config.max_total_requests as i64;
        let affected: Vec<String> = {
            let mut statement = tx.prepare(
                "SELECT DISTINCT session_id FROM network_requests ORDER BY id ASC LIMIT ?1",
            )?;
            let rows = statement.query_map(params![overflow], |row| row.get(0))?;
            rows.filter_map(Result::ok).collect()
        };
        tx.execute(
            "DELETE FROM network_requests WHERE id IN (
                SELECT id FROM network_requests ORDER BY id ASC LIMIT ?1
             )",
            params![overflow],
        )?;
        for session_id in affected {
            let _ = sync_session_count(&tx, &session_id, session_counts)?;
            let remaining = sync_http_session_count(&tx, &session_id)?;
            tx.execute(
                "UPDATE sessions SET network_count = ?2 WHERE id = ?1",
                params![session_id, remaining],
            )?;
        }
        *total_count = config.max_total_requests as i64;
    }

    tx.commit()?;
    Ok(inserted_requests)
}

#[allow(clippy::too_many_arguments)]
fn apply_terminal_outcome(
    tx: &Transaction<'_>,
    session_id: &str,
    request_id: &str,
    state: NetworkRequestState,
    timestamp_ms: u64,
    received_at_ms: u64,
    duration_ms: Option<u64>,
    message: Option<String>,
    session_counts: &mut HashMap<String, i64>,
    total_count: &mut i64,
    inserted_requests: &mut u64,
) -> Result<(), rusqlite::Error> {
    let existing = find_existing(tx, session_id, request_id)?;
    match existing {
        Some(row) => {
            if !row.state.is_terminal() {
                let duration = duration_ms
                    .map(|value| value as i64)
                    .unwrap_or_else(|| (timestamp_ms as i64 - row.started_at_ms).max(0));
                tx.execute(
                    "UPDATE network_requests SET
                        state = ?2,
                        duration_ms = COALESCE(duration_ms, ?3),
                        completed_at_ms = ?4,
                        error_message = ?5,
                        updated_at_ms = ?6
                     WHERE id = ?1",
                    params![
                        row.id,
                        state.as_str(),
                        duration,
                        timestamp_ms as i64,
                        message,
                        received_at_ms as i64,
                    ],
                )?;
            }
        }
        None => {
            let duration = duration_ms.map(|value| value as i64);
            let started = (timestamp_ms as i64)
                .saturating_sub(duration.unwrap_or(0))
                .max(0);
            tx.execute(
                "INSERT INTO network_requests (
                    session_id, request_id, transport, method, url, state,
                    status_code, status_text, duration_ms, started_at_ms, completed_at_ms,
                    request_size_bytes, response_size_bytes, error_message,
                    has_request_body, has_response_body, request_body_truncated,
                    response_body_truncated, request_body_omitted, response_body_omitted,
                    has_timing, created_at_ms, updated_at_ms
                 ) VALUES (?1, ?2, NULL, NULL, '', ?3, NULL, NULL, ?4, ?5, ?6,
                    NULL, NULL, ?7, 0, 0, 0, 0, NULL, NULL, 0, ?8, ?8)",
                params![
                    session_id,
                    request_id,
                    state.as_str(),
                    duration,
                    started,
                    timestamp_ms as i64,
                    message,
                    received_at_ms as i64,
                ],
            )?;
            sync_session_count(tx, session_id, session_counts)?;
            *total_count = total_count.saturating_add(1);
            *inserted_requests += 1;
        }
    }
    Ok(())
}

pub(crate) fn mark_session_network_interrupted(
    connection: &Connection,
    session_id: &str,
    ended_at_ms: u64,
) -> Result<usize, rusqlite::Error> {
    let now = ended_at_ms.min(i64::MAX as u64) as i64;
    connection.execute(
        "UPDATE network_requests SET
            state = 'interrupted',
            completed_at_ms = COALESCE(completed_at_ms, ?2),
            error_message = COALESCE(error_message,
                CASE WHEN transport = 'websocket'
                    THEN 'Session disconnected before the WebSocket connection ended.'
                    ELSE 'Session disconnected before the request completed.' END),
            updated_at_ms = ?2
         WHERE session_id = ?1 AND state IN ('pending', 'open')",
        params![session_id, now],
    )
}

pub(crate) fn mark_all_network_interrupted(
    connection: &Connection,
    now_ms: u64,
) -> Result<usize, rusqlite::Error> {
    let now = now_ms.min(i64::MAX as u64) as i64;
    connection.execute(
        "UPDATE network_requests SET
            state = 'interrupted',
            completed_at_ms = COALESCE(completed_at_ms, started_at_ms),
            error_message = COALESCE(error_message,
                CASE WHEN transport = 'websocket'
                    THEN 'Session ended before the WebSocket connection ended.'
                    ELSE 'Session ended before the request completed.' END),
            updated_at_ms = ?1
         WHERE state IN ('pending', 'open')",
        params![now],
    )
}

/// Marks live WebSocket rows interrupted when preservation is turned off so
/// they do not remain open after later transition events are rejected.
pub(crate) fn interrupt_live_websockets(
    connection: &Connection,
    now_ms: u64,
) -> Result<usize, rusqlite::Error> {
    let now = now_ms.min(i64::MAX as u64) as i64;
    connection.execute(
        "UPDATE network_requests SET
            state = 'interrupted',
            completed_at_ms = COALESCE(completed_at_ms, ?1),
            error_message = COALESCE(error_message, 'Network preservation was turned off before the WebSocket connection ended.'),
            updated_at_ms = ?1
         WHERE transport = 'websocket' AND state IN ('pending', 'open')",
        params![now],
    )
}

pub(crate) fn query_network_rows(
    connection: &Connection,
    session_id: &str,
    request_ids: &[String],
) -> Result<Vec<NetworkRow>, StorageError> {
    let mut ids: Vec<&str> = Vec::new();
    for request_id in request_ids {
        if ids.len() >= MAX_NETWORK_REFRESH_IDS {
            break;
        }
        let chars = request_id.chars().count();
        if !(1..=64).contains(&chars) || ids.contains(&request_id.as_str()) {
            continue;
        }
        ids.push(request_id.as_str());
    }
    if ids.is_empty() {
        return Ok(Vec::new());
    }
    let placeholders = std::iter::repeat_n("?", ids.len())
        .collect::<Vec<_>>()
        .join(",");
    let sql = format!(
        "SELECT {NETWORK_ROW_COLUMNS} FROM network_requests n
         WHERE n.session_id = ?1 AND n.request_id IN ({placeholders})"
    );
    let mut sql_params: Vec<SqlValue> = Vec::with_capacity(ids.len() + 1);
    sql_params.push(SqlValue::Text(session_id.to_string()));
    for request_id in ids {
        sql_params.push(SqlValue::Text(request_id.to_string()));
    }
    let mut statement = connection
        .prepare(&sql)
        .map_err(|_| StorageError::ReadFailed)?;
    let rows = statement
        .query_map(params_from_iter(sql_params.iter()), network_row_from_row)
        .map_err(|_| StorageError::ReadFailed)?;
    let mut result = Vec::new();
    for row in rows {
        result.push(row.map_err(|_| StorageError::ReadFailed)?);
    }
    Ok(result)
}

fn validate_status_group(value: Option<&str>) -> Result<Option<&'static str>, StorageError> {
    match value.map(str::trim).filter(|value| !value.is_empty()) {
        None => Ok(None),
        Some("2xx") => Ok(Some("2xx")),
        Some("3xx") => Ok(Some("3xx")),
        Some("4xx") => Ok(Some("4xx")),
        Some("5xx") => Ok(Some("5xx")),
        Some("pending") => Ok(Some("pending")),
        Some("failed") => Ok(Some("failed")),
        Some("cancelled") => Ok(Some("cancelled")),
        Some(_) => Err(StorageError::InvalidQuery),
    }
}

fn build_network_filter(query: &NetworkQuery) -> Result<(String, Vec<SqlValue>), StorageError> {
    let mut clause = String::from("n.session_id = ?");
    let mut params: Vec<SqlValue> = vec![SqlValue::Text(query.session_id.clone())];
    if let Some(method) = query.method {
        clause.push_str(" AND n.method = ?");
        params.push(SqlValue::Text(method.as_str().to_string()));
    }
    if let Some(transport) = query.transport {
        clause.push_str(" AND n.transport = ?");
        params.push(SqlValue::Text(transport.as_str().to_string()));
    }
    if let Some(group) = validate_status_group(query.status_group.as_deref())? {
        let condition = match group {
            "2xx" => "n.status_code BETWEEN 200 AND 299",
            "3xx" => "n.status_code BETWEEN 300 AND 399",
            "4xx" => "n.status_code BETWEEN 400 AND 499",
            "5xx" => "n.status_code >= 500",
            "pending" => "n.state IN ('pending', 'open')",
            "failed" => "(n.state IN ('failed', 'interrupted') OR n.status_code >= 400)",
            "cancelled" => "n.state = 'cancelled'",
            _ => "1 = 0",
        };
        clause.push_str(" AND ");
        clause.push_str(condition);
    }
    if let Some(search) = query
        .search
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        let term: String = search.chars().take(128).collect();
        if term.chars().count() >= 3 {
            clause.push_str(
                " AND n.id IN (SELECT rowid FROM network_requests_fts WHERE network_requests_fts MATCH ?)",
            );
            params.push(SqlValue::Text(fts_phrase(&term)));
        } else {
            let pattern = escape_like(&term);
            clause.push_str(" AND n.url LIKE ? ESCAPE '\\'");
            params.push(SqlValue::Text(pattern));
        }
    }
    Ok((clause, params))
}

fn sort_expression(field: NetworkSortField) -> &'static str {
    match field {
        NetworkSortField::Time => "n.started_at_ms",
        NetworkSortField::Method => "COALESCE(n.method, '')",
        NetworkSortField::Endpoint => "n.url",
        NetworkSortField::Status => {
            "CASE WHEN n.status_code IS NOT NULL THEN n.status_code WHEN n.state = 'open' THEN -1 WHEN n.state = 'failed' THEN -2 WHEN n.state = 'interrupted' THEN -3 WHEN n.state = 'cancelled' THEN -4 WHEN n.state = 'pending' THEN -5 ELSE -6 END"
        }
        NetworkSortField::Transport => "COALESCE(n.transport, '')",
        NetworkSortField::Duration => "COALESCE(n.duration_ms, -1)",
        NetworkSortField::Size => "COALESCE(n.response_size_bytes, -1)",
    }
}

fn is_text_sort(field: NetworkSortField) -> bool {
    matches!(
        field,
        NetworkSortField::Method | NetworkSortField::Endpoint | NetworkSortField::Transport
    )
}

fn cursor_value_for(
    connection: &Connection,
    session_id: &str,
    cursor_id: i64,
    sort_by: NetworkSortField,
) -> Result<SqlValue, StorageError> {
    let expr = sort_expression(sort_by);
    let sql =
        format!("SELECT {expr} FROM network_requests n WHERE n.id = ?1 AND n.session_id = ?2");
    let value = connection
        .query_row(&sql, params![cursor_id, session_id], |row| {
            if is_text_sort(sort_by) {
                row.get::<_, Option<String>>(0)
                    .map(|value| SqlValue::Text(value.unwrap_or_default()))
            } else {
                row.get::<_, Option<i64>>(0)
                    .map(|value| value.map(SqlValue::Integer).unwrap_or(SqlValue::Null))
            }
        })
        .optional()
        .map_err(|_| StorageError::ReadFailed)?;
    value.ok_or(StorageError::InvalidQuery)
}

pub(crate) fn query_network(
    connection: &Connection,
    query: NetworkQuery,
) -> Result<NetworkPage, StorageError> {
    let dropped_reported: Option<i64> = connection
        .query_row(
            "SELECT dropped_reported FROM sessions WHERE id = ?1",
            params![query.session_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|_| StorageError::ReadFailed)?;
    let dropped_reported = dropped_reported
        .ok_or(StorageError::SessionNotFound)?
        .max(0) as u64;
    validate_status_group(query.status_group.as_deref())?;
    let limit = query.limit.clamp(1, MAX_NETWORK_PAGE_LIMIT) as i64;
    let sort_by = query.sort_by.unwrap_or_default();
    let sort_dir = query.sort_dir.unwrap_or_default();
    let direction = query.direction;
    let expr = sort_expression(sort_by);
    let direction_sql = match sort_dir {
        SortDirection::Asc => "ASC",
        SortDirection::Desc => "DESC",
    };

    let (base_clause, base_params) = build_network_filter(&query)?;
    let matched_count: i64 = {
        let sql = format!("SELECT COUNT(*) FROM network_requests n WHERE {base_clause}");
        connection
            .query_row(&sql, params_from_iter(base_params.iter()), |row| row.get(0))
            .map_err(|_| StorageError::ReadFailed)?
    };

    // Default chronological view (time ascending) reads the newest window as an
    // ascending page so live views open on recent traffic and load older rows
    // backwards with keyset cursors. Other sort orders paginate forwards.
    let chronological_window = sort_by == NetworkSortField::Time && sort_dir == SortDirection::Asc;

    let mut page_clause = base_clause.clone();
    let mut page_params = base_params.clone();
    let mut reverse_rows = false;
    let mut order_sql = format!("{expr} {direction_sql}, n.id {direction_sql}");

    if chronological_window {
        match direction {
            NetworkDirection::Latest => {
                order_sql = format!("{expr} DESC, n.id DESC");
                reverse_rows = true;
            }
            NetworkDirection::Older => {
                let cursor_id = query.cursor_id.ok_or(StorageError::InvalidQuery)?;
                let cursor_value =
                    cursor_value_for(connection, &query.session_id, cursor_id, sort_by)?;
                page_clause.push_str(&format!(" AND ({expr} < ? OR ({expr} = ? AND n.id < ?))"));
                page_params.push(cursor_value.clone());
                page_params.push(cursor_value);
                page_params.push(SqlValue::Integer(cursor_id));
                order_sql = format!("{expr} DESC, n.id DESC");
                reverse_rows = true;
            }
            NetworkDirection::Newer => {
                let cursor_id = query.cursor_id.ok_or(StorageError::InvalidQuery)?;
                let cursor_value =
                    cursor_value_for(connection, &query.session_id, cursor_id, sort_by)?;
                page_clause.push_str(&format!(" AND ({expr} > ? OR ({expr} = ? AND n.id > ?))"));
                page_params.push(cursor_value.clone());
                page_params.push(cursor_value);
                page_params.push(SqlValue::Integer(cursor_id));
                order_sql = format!("{expr} ASC, n.id ASC");
            }
        }
    } else if matches!(direction, NetworkDirection::Older | NetworkDirection::Newer) {
        let cursor_id = query.cursor_id.ok_or(StorageError::InvalidQuery)?;
        let cursor_value = cursor_value_for(connection, &query.session_id, cursor_id, sort_by)?;
        let operator = match (direction, sort_dir) {
            (NetworkDirection::Older, SortDirection::Asc) => ">",
            (NetworkDirection::Older, SortDirection::Desc) => "<",
            (NetworkDirection::Newer, SortDirection::Asc) => "<",
            (NetworkDirection::Newer, SortDirection::Desc) => ">",
            _ => ">",
        };
        page_clause.push_str(&format!(
            " AND ({expr} {operator} ? OR ({expr} = ? AND n.id {operator} ?))"
        ));
        page_params.push(cursor_value.clone());
        page_params.push(cursor_value);
        page_params.push(SqlValue::Integer(cursor_id));
    }

    let sql = format!(
        "SELECT {NETWORK_ROW_COLUMNS} FROM network_requests n
         WHERE {page_clause}
         ORDER BY {order_sql}
         LIMIT ?"
    );
    page_params.push(SqlValue::Integer(limit + 1));
    let mut statement = connection
        .prepare(&sql)
        .map_err(|_| StorageError::ReadFailed)?;
    let mapped = statement
        .query_map(params_from_iter(page_params.iter()), network_row_from_row)
        .map_err(|_| StorageError::ReadFailed)?;
    let mut rows = mapped
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| StorageError::ReadFailed)?;
    let has_more = rows.len() as i64 > limit;
    rows.truncate(limit as usize);
    if reverse_rows {
        rows.reverse();
    }

    let facets = network_facets(connection, &query.session_id, dropped_reported)?;
    Ok(NetworkPage {
        session_id: query.session_id,
        rows,
        has_more,
        matched_count: matched_count.max(0) as u64,
        facets,
    })
}

fn network_facets(
    connection: &Connection,
    session_id: &str,
    dropped_reported: u64,
) -> Result<NetworkFacets, StorageError> {
    connection
        .query_row(
            "SELECT
                COUNT(*),
                COALESCE(SUM(CASE WHEN state IN ('failed', 'interrupted') OR COALESCE(status_code, 0) >= 400 THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN state IN ('pending', 'open') THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN state = 'cancelled' THEN 1 ELSE 0 END), 0),
                AVG(CASE WHEN duration_ms IS NOT NULL AND COALESCE(transport, '') != 'websocket' THEN duration_ms END),
                COALESCE(SUM(CASE WHEN COALESCE(transport, '') != 'websocket' THEN COALESCE(response_size_bytes, 0) ELSE 0 END), 0)
             FROM network_requests WHERE session_id = ?1",
            params![session_id],
            |row| {
                let average: Option<f64> = row.get(4)?;
                Ok(NetworkFacets {
                    total: row.get::<_, i64>(0)?.max(0) as u64,
                    failed: row.get::<_, i64>(1)?.max(0) as u64,
                    pending: row.get::<_, i64>(2)?.max(0) as u64,
                    cancelled: row.get::<_, i64>(3)?.max(0) as u64,
                    average_duration_ms: average
                        .filter(|value| value.is_finite() && *value >= 0.0)
                        .map(|value| value.round() as u64),
                    transferred_bytes: row.get::<_, i64>(5)?.max(0) as u64,
                    dropped_reported,
                })
            },
        )
        .map_err(|_| StorageError::ReadFailed)
}

const DETAIL_SELECT: &str = "SELECT n.id, n.session_id, n.request_id, n.transport, n.method, n.url,
    n.state, n.status_code, n.status_text, n.duration_ms, n.started_at_ms, n.completed_at_ms,
    n.request_size_bytes, n.response_size_bytes, n.error_message, n.has_request_body,
    n.has_response_body, n.request_body_truncated, n.response_body_truncated,
    n.request_body_omitted, n.response_body_omitted, n.has_timing, n.opened_at_ms, n.close_code,
    d.request_headers_json, d.response_headers_json, d.request_body_json,
    d.response_body_json, d.timing_json
    FROM network_requests n
    LEFT JOIN network_details d
        ON d.session_id = n.session_id AND d.request_id = n.request_id";

pub(crate) fn get_network_detail(
    connection: &Connection,
    session_id: &str,
    request_id: &str,
) -> Result<Option<NetworkDetail>, StorageError> {
    let sql = format!("{DETAIL_SELECT} WHERE n.session_id = ?1 AND n.request_id = ?2");
    connection
        .query_row(&sql, params![session_id, request_id], detail_from_row)
        .optional()
        .map_err(|_| StorageError::ReadFailed)
}

pub(crate) fn clear_session_network(
    connection: &mut Connection,
    session_id: &str,
    session_counts: &mut HashMap<String, i64>,
    total_count: &mut i64,
) -> Result<ClearNetworkResult, StorageError> {
    let tx = connection
        .transaction()
        .map_err(|_| StorageError::WriteFailed)?;
    let exists: Option<i64> = tx
        .query_row(
            "SELECT 1 FROM sessions WHERE id = ?1",
            params![session_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|_| StorageError::WriteFailed)?;
    if exists.is_none() {
        return Err(StorageError::SessionNotFound);
    }
    let cleared = tx
        .execute(
            "DELETE FROM network_requests WHERE session_id = ?1",
            params![session_id],
        )
        .map_err(|_| StorageError::WriteFailed)? as u64;
    tx.execute(
        "UPDATE sessions SET network_count = 0, last_network_at_ms = NULL WHERE id = ?1",
        params![session_id],
    )
    .map_err(|_| StorageError::WriteFailed)?;
    tx.commit().map_err(|_| StorageError::WriteFailed)?;
    session_counts.insert(session_id.to_string(), 0);
    *total_count = total_count.saturating_sub(cleared as i64).max(0);
    Ok(ClearNetworkResult {
        session_id: session_id.to_string(),
        cleared,
    })
}

/// Imports already-validated network details into a freshly created session.
/// Applies the same bounds as live ingestion and marks any still-pending
/// request as interrupted because imported sessions are historical and
/// read-only.
pub(crate) fn import_network_details(
    connection: &mut Connection,
    session_id: &str,
    details: &[NetworkDetail],
) -> Result<u64, StorageError> {
    let tx = connection
        .transaction()
        .map_err(|_| StorageError::WriteFailed)?;
    let mut inserted = 0u64;
    let mut latest_activity: i64 = 0;
    for detail in details {
        let mut detail = detail.clone();
        detail.request.session_id = session_id.to_string();
        if detail.request.request_id.is_empty() || detail.request.request_id.chars().count() > 64 {
            continue;
        }
        sanitize_network_detail(&mut detail);
        let (state, completed_at, error_message) = if detail.request.state
            == NetworkRequestState::Pending
            || detail.request.state == NetworkRequestState::Open
        {
            (
                NetworkRequestState::Interrupted,
                detail
                    .request
                    .completed_at_ms
                    .or(Some(detail.request.started_at_ms)),
                Some(detail.request.error_message.clone().unwrap_or_else(|| {
                    if detail.request.transport == Some(NetworkTransport::Websocket) {
                        "Imported while the WebSocket connection was still active.".to_string()
                    } else {
                        "Imported while the request was still pending.".to_string()
                    }
                })),
            )
        } else {
            (
                detail.request.state,
                detail.request.completed_at_ms,
                detail.request.error_message.clone(),
            )
        };
        let started = detail.request.started_at_ms.min(i64::MAX as u64) as i64;
        let completed = completed_at.map(|value| value.min(i64::MAX as u64) as i64);
        latest_activity = latest_activity.max(started).max(completed.unwrap_or(0));
        let duration = detail
            .request
            .duration_ms
            .map(|value| value.min(MAX_NETWORK_TIMING_MS) as i64);
        let status_code = detail
            .request
            .status_code
            .map(|value| value.min(599) as i64);
        let updated_at = completed.unwrap_or(started).max(1);
        let inserted_row = tx
            .execute(
                "INSERT OR IGNORE INTO network_requests (
                    session_id, request_id, transport, method, url, state,
                    status_code, status_text, duration_ms, started_at_ms, completed_at_ms,
                    request_size_bytes, response_size_bytes, error_message,
                    has_request_body, has_response_body, request_body_truncated,
                    response_body_truncated, request_body_omitted, response_body_omitted,
                    has_timing, opened_at_ms, close_code, created_at_ms, updated_at_ms
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14,
                    ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25)",
                params![
                    session_id,
                    detail.request.request_id,
                    detail
                        .request
                        .transport
                        .map(|value| value.as_str().to_string()),
                    detail
                        .request
                        .method
                        .map(|value| value.as_str().to_string()),
                    detail.request.url,
                    state.as_str(),
                    status_code,
                    detail.request.status_text,
                    duration,
                    started,
                    completed,
                    detail
                        .request
                        .request_size_bytes
                        .map(|value| value.min(1_000_000_000) as i64),
                    detail
                        .request
                        .response_size_bytes
                        .map(|value| value.min(1_000_000_000) as i64),
                    error_message,
                    i64::from(detail.request.has_request_body),
                    i64::from(detail.request.has_response_body),
                    i64::from(detail.request.request_body_truncated),
                    i64::from(detail.request.response_body_truncated),
                    detail
                        .request
                        .request_body_omitted
                        .map(|value| value.as_str()),
                    detail
                        .request
                        .response_body_omitted
                        .map(|value| value.as_str()),
                    i64::from(detail.request.has_timing),
                    detail
                        .request
                        .opened_at_ms
                        .map(|value| value.min(i64::MAX as u64) as i64),
                    detail.request.close_code.map(i64::from),
                    started,
                    updated_at,
                ],
            )
            .map_err(|_| StorageError::WriteFailed)?;
        if inserted_row == 0 {
            continue;
        }
        let request_headers = headers_json(detail.request_headers.as_ref());
        let request_body = body_json(detail.request_body.as_ref());
        let response_headers = headers_json(detail.response_headers.as_ref());
        let response_body = body_json(detail.response_body.as_ref());
        let timing = detail
            .timing
            .as_ref()
            .map(|value| serde_json::to_string(value).unwrap_or_else(|_| "{}".to_string()));
        upsert_details(
            &tx,
            session_id,
            &detail.request.request_id,
            updated_at,
            request_headers,
            request_body,
            response_headers,
            response_body,
            timing,
        )
        .map_err(|_| StorageError::WriteFailed)?;
        inserted += 1;
    }
    let count: i64 = tx
        .query_row(
            "SELECT COUNT(*) FROM network_requests
             WHERE session_id = ?1 AND COALESCE(transport, '') != 'websocket'",
            params![session_id],
            |row| row.get(0),
        )
        .map_err(|_| StorageError::WriteFailed)?;
    tx.execute(
        "UPDATE sessions SET network_count = ?2,
            last_network_at_ms = CASE
                WHEN last_network_at_ms IS NULL OR last_network_at_ms < ?3 THEN ?3
                ELSE last_network_at_ms
            END
         WHERE id = ?1",
        params![session_id, count, latest_activity],
    )
    .map_err(|_| StorageError::WriteFailed)?;
    tx.commit().map_err(|_| StorageError::WriteFailed)?;
    Ok(inserted)
}

fn sanitize_network_detail(detail: &mut NetworkDetail) {
    let raw_url = if detail.request.transport == Some(NetworkTransport::Websocket) {
        sanitize_websocket_endpoint(&detail.request.url, MAX_NETWORK_URL_CHARS)
    } else {
        let (url, _) = truncate_chars(&detail.request.url, MAX_NETWORK_URL_CHARS);
        url
    };
    detail.request.url = raw_url;
    if let Some(status_text) = &detail.request.status_text {
        let (safe, _) = truncate_chars(status_text, MAX_NETWORK_STATUS_TEXT_CHARS);
        detail.request.status_text = Some(safe);
    }
    if let Some(message) = &detail.request.error_message {
        let (safe, _) = truncate_chars(message, MAX_NETWORK_ERROR_CHARS);
        detail.request.error_message = Some(safe);
    }
    detail.request_headers = sanitize_headers(detail.request_headers.take());
    detail.response_headers = sanitize_headers(detail.response_headers.take());
    detail.request_body = sanitize_body(
        detail.request_body.take(),
        &mut detail.request.request_body_omitted,
    );
    detail.response_body = sanitize_body(
        detail.response_body.take(),
        &mut detail.request.response_body_omitted,
    );
    detail.request.has_request_body = detail.request_body.is_some();
    detail.request.has_response_body = detail.response_body.is_some();
}

pub(crate) fn export_network_request(
    connection: &Connection,
    session_id: &str,
    request_id: &str,
) -> Result<Option<NetworkRequestExportDocument>, StorageError> {
    let Some(detail) = get_network_detail(connection, session_id, request_id)? else {
        return Ok(None);
    };
    Ok(Some(NetworkRequestExportDocument {
        format: "reactocrown.network-request.v1",
        exported_at_ms: crate::now_ms(),
        request: detail,
    }))
}

pub(crate) fn export_session_network(
    connection: &Connection,
    config: &StorageConfig,
    session_id: &str,
) -> Result<NetworkExportDocument, StorageError> {
    let session =
        crate::get_session_summary(connection, session_id)?.ok_or(StorageError::SessionNotFound)?;
    let max_export = config.max_export_requests.max(1);
    let sql = format!("{DETAIL_SELECT} WHERE n.session_id = ?1 ORDER BY n.id ASC LIMIT ?2");
    let mut statement = connection
        .prepare(&sql)
        .map_err(|_| StorageError::ReadFailed)?;
    let mapped = statement
        .query_map(
            params![session_id, (max_export + 1) as i64],
            detail_from_row,
        )
        .map_err(|_| StorageError::ReadFailed)?;
    let mut requests = mapped
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| StorageError::ReadFailed)?;
    let truncated = requests.len() > max_export;
    requests.truncate(max_export);
    Ok(NetworkExportDocument {
        format: "reactocrown.network.v1",
        exported_at_ms: crate::now_ms(),
        truncated,
        session,
        requests,
    })
}
