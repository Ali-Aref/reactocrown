//! Captured TanStack Query integration metadata, lazy query/mutation details
//! and bounded SQLite persistence.
//!
//! The SDK redacts and bounds keys, cached values, errors and mutation
//! variables before transmission; this module applies a second redaction pass,
//! enforces storage caps and keeps every lookup scoped to one session.

use reactocrown_protocol::{
    MutationDetailPayload, QueryAction, QueryConfigSummary, QueryDetailPayload, QueryFetchStatus,
    QueryMutationStatus, QueryStatus, MAX_QUERY_FAILURE_COUNT, MAX_QUERY_KEY_ITEMS,
    MAX_QUERY_KEY_STRING_CHARS, MAX_QUERY_OBSERVERS, MAX_QUERY_VALUE_ITEMS,
    MAX_QUERY_VALUE_STRING_CHARS,
};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value as JsonValue;

use crate::redaction::{is_sensitive_key, redact_json_value, redact_text_for_mode, REDACTED};
use crate::{truncate_chars, StorageConfig, StorageError};

pub const MAX_QUERY_VALUE_BYTES_CEILING: usize = 48 * 1024;
pub const DEFAULT_MAX_QUERY_VALUE_BYTES: usize = 32 * 1024;
pub const DEFAULT_MAX_QUERIES_PER_SESSION: usize = 200;
pub const DEFAULT_MAX_MUTATIONS_PER_SESSION: usize = 100;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapturedQueryIntegration {
    pub event_id: String,
    pub session_id: String,
    pub timestamp_ms: u64,
    pub received_at_ms: u64,
    pub actions: Vec<String>,
    pub queries_truncated: bool,
    pub mutations_truncated: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapturedQueryMetadata {
    pub event_id: String,
    pub session_id: String,
    pub timestamp_ms: u64,
    pub received_at_ms: u64,
    pub query_id: String,
    pub query_key: JsonValue,
    pub status: String,
    pub fetch_status: String,
    pub stale: bool,
    pub invalidated: bool,
    pub active: bool,
    pub observer_count: u64,
    pub data_updated_at: u64,
    pub error_updated_at: u64,
    pub fetch_failure_count: u64,
    pub has_data: bool,
    pub has_error: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapturedMutationMetadata {
    pub event_id: String,
    pub session_id: String,
    pub timestamp_ms: u64,
    pub received_at_ms: u64,
    pub mutation_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mutation_key: Option<JsonValue>,
    pub status: String,
    pub paused: bool,
    pub submitted_at: u64,
    pub failure_count: u64,
    pub has_variables: bool,
    pub has_data: bool,
    pub has_error: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapturedQueryRemoved {
    pub event_id: String,
    pub session_id: String,
    pub kind: String,
    pub target_id: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum CapturedQueryEvent {
    Integration(CapturedQueryIntegration),
    Query(CapturedQueryMetadata),
    Mutation(CapturedMutationMetadata),
    Removed(CapturedQueryRemoved),
}

impl CapturedQueryEvent {
    pub fn session_id(&self) -> &str {
        match self {
            Self::Integration(event) => &event.session_id,
            Self::Query(event) => &event.session_id,
            Self::Mutation(event) => &event.session_id,
            Self::Removed(event) => &event.session_id,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QueryIntegrationSummary {
    pub session_id: String,
    pub actions: Vec<String>,
    pub queries_truncated: bool,
    pub mutations_truncated: bool,
    pub captured_queries: u64,
    pub captured_mutations: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuerySummary {
    pub session_id: String,
    pub query_id: String,
    pub query_key: JsonValue,
    pub status: String,
    pub fetch_status: String,
    pub stale: bool,
    pub invalidated: bool,
    pub active: bool,
    pub observer_count: u64,
    pub data_updated_at: u64,
    pub error_updated_at: u64,
    pub fetch_failure_count: u64,
    pub has_data: bool,
    pub has_error: bool,
    pub updated_at_ms: u64,
    pub has_detail: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail_captured_at_ms: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MutationSummary {
    pub session_id: String,
    pub mutation_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mutation_key: Option<JsonValue>,
    pub status: String,
    pub paused: bool,
    pub submitted_at: u64,
    pub failure_count: u64,
    pub has_variables: bool,
    pub has_data: bool,
    pub has_error: bool,
    pub updated_at_ms: u64,
    pub has_detail: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail_captured_at_ms: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QueryDetailRecord {
    pub session_id: String,
    pub query_id: String,
    pub query_key: JsonValue,
    pub status: String,
    pub fetch_status: String,
    pub stale: bool,
    pub invalidated: bool,
    pub active: bool,
    pub observer_count: u64,
    pub data_updated_at: u64,
    pub error_updated_at: u64,
    pub fetch_failure_count: u64,
    pub has_data: bool,
    pub has_error: bool,
    pub data: JsonValue,
    pub data_truncated: bool,
    pub data_bytes: u64,
    pub error: JsonValue,
    pub error_truncated: bool,
    pub config: QueryConfigSummary,
    pub captured_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MutationDetailRecord {
    pub session_id: String,
    pub mutation_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mutation_key: Option<JsonValue>,
    pub status: String,
    pub paused: bool,
    pub submitted_at: u64,
    pub failure_count: u64,
    pub has_variables: bool,
    pub has_data: bool,
    pub has_error: bool,
    pub variables: JsonValue,
    pub variables_truncated: bool,
    pub variables_bytes: u64,
    pub data: JsonValue,
    pub data_truncated: bool,
    pub data_bytes: u64,
    pub error: JsonValue,
    pub error_truncated: bool,
    pub captured_at_ms: u64,
    pub updated_at_ms: u64,
}

fn is_valid_query_id(value: &str) -> bool {
    let count = value.chars().count();
    (1..=64).contains(&count)
        && value
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '.' | '_' | ':' | '-'))
}

fn redact_query_strings(
    value: &mut JsonValue,
    secrets: &[&str],
    max_chars: usize,
    reveal_sensitive_values: bool,
) {
    match value {
        JsonValue::String(text) => {
            let cleaned = redact_text_for_mode(text, secrets, &[], reveal_sensitive_values);
            let (bounded, _) = truncate_chars(&cleaned, max_chars);
            *text = bounded;
        }
        JsonValue::Array(items) => {
            for item in items {
                redact_query_strings(item, secrets, max_chars, reveal_sensitive_values);
            }
        }
        JsonValue::Object(map) => {
            let keys: Vec<String> = map.keys().cloned().collect();
            for key in keys {
                let safe_key = truncate_chars(
                    &redact_text_for_mode(&key, secrets, &[], reveal_sensitive_values),
                    128,
                )
                .0;
                if !reveal_sensitive_values && is_sensitive_key(&key) {
                    if safe_key != key {
                        map.remove(&key);
                    }
                    map.insert(safe_key, JsonValue::String(REDACTED.to_string()));
                    continue;
                }
                let Some(mut entry) = map.remove(&key) else {
                    continue;
                };
                redact_query_strings(&mut entry, secrets, max_chars, reveal_sensitive_values);
                map.entry(safe_key).or_insert(entry);
            }
        }
        _ => {}
    }
}

fn trim_container(value: &mut JsonValue, max_items: usize) -> bool {
    match value {
        JsonValue::Array(items) => {
            let mut truncated = false;
            if items.len() > max_items {
                let original = items.len();
                items.truncate(max_items.saturating_sub(1));
                items.push(JsonValue::String(format!(
                    "[+{} items]",
                    original.saturating_sub(items.len().saturating_sub(1))
                )));
                truncated = true;
            }
            for item in items.iter_mut() {
                truncated |= trim_container(item, max_items);
            }
            truncated
        }
        JsonValue::Object(map) => {
            let mut truncated = false;
            if map.len() > max_items {
                let keys: Vec<String> = map
                    .keys()
                    .skip(max_items.saturating_sub(1))
                    .cloned()
                    .collect();
                for key in keys {
                    map.remove(&key);
                }
                map.insert(
                    "…".to_string(),
                    JsonValue::String("[truncated]".to_string()),
                );
                truncated = true;
            }
            for item in map.values_mut() {
                truncated |= trim_container(item, max_items);
            }
            truncated
        }
        _ => false,
    }
}

fn sanitize_query_key(key: &mut JsonValue, secrets: &[&str], reveal_sensitive_values: bool) {
    if !reveal_sensitive_values {
        redact_json_value(key);
    }
    redact_query_strings(
        key,
        secrets,
        MAX_QUERY_KEY_STRING_CHARS,
        reveal_sensitive_values,
    );
    trim_container(key, MAX_QUERY_KEY_ITEMS);
}

fn sanitize_query_value(
    value: &mut JsonValue,
    secrets: &[&str],
    max_string_chars: usize,
    max_items: usize,
    max_bytes: usize,
    reveal_sensitive_values: bool,
) -> bool {
    if !reveal_sensitive_values {
        redact_json_value(value);
    }
    redact_query_strings(value, secrets, max_string_chars, reveal_sensitive_values);
    let mut truncated = trim_container(value, max_items);
    let oversized_strings = contains_oversized_strings(value, max_string_chars);
    truncated |= oversized_strings;
    let size = serde_json::to_vec(value)
        .map(|bytes| bytes.len())
        .unwrap_or(usize::MAX);
    if size > max_bytes {
        *value = JsonValue::String(format!(
            "[Query value truncated: exceeded {max_bytes} bytes]"
        ));
        true
    } else {
        truncated
    }
}

fn contains_oversized_strings(value: &JsonValue, max_chars: usize) -> bool {
    match value {
        JsonValue::String(text) => text.chars().count() >= max_chars,
        JsonValue::Array(items) => items
            .iter()
            .any(|item| contains_oversized_strings(item, max_chars)),
        JsonValue::Object(map) => map
            .values()
            .any(|item| contains_oversized_strings(item, max_chars)),
        _ => false,
    }
}

fn sanitize_action_list(actions: &[String]) -> Vec<String> {
    let mut result: Vec<String> = Vec::new();
    for action in actions {
        if let Some(parsed) = QueryAction::parse(action) {
            let canonical = parsed.as_str().to_string();
            if !result.contains(&canonical) && result.len() < 4 {
                result.push(canonical);
            }
        }
    }
    result
}

fn sanitize_status(value: &str) -> Option<String> {
    QueryStatus::parse(value).map(|status| status.as_str().to_string())
}

fn sanitize_fetch_status(value: &str) -> Option<String> {
    QueryFetchStatus::parse(value).map(|status| status.as_str().to_string())
}

fn sanitize_mutation_status(value: &str) -> Option<String> {
    QueryMutationStatus::parse(value).map(|status| status.as_str().to_string())
}

/// Applies a second redaction and bounds pass to a captured event before it is
/// persisted. Invalid identifiers reject the event safely.
pub fn sanitize_captured_query_event(
    event: &mut CapturedQueryEvent,
    config: &StorageConfig,
    secrets: &[&str],
) {
    let reveal = config.reveal_sensitive_values;
    match event {
        CapturedQueryEvent::Integration(integration) => {
            integration.actions = sanitize_action_list(&integration.actions);
            let _ = reveal;
        }
        CapturedQueryEvent::Query(query) => {
            sanitize_query_key(&mut query.query_key, secrets, reveal);
        }
        CapturedQueryEvent::Mutation(mutation) => {
            if let Some(key) = &mut mutation.mutation_key {
                sanitize_query_key(key, secrets, reveal);
            }
        }
        CapturedQueryEvent::Removed(removed) => {
            if removed.kind != "query" && removed.kind != "mutation" {
                removed.kind = "query".to_string();
            }
        }
    }
}

fn sanitize_query_detail(
    detail: &mut QueryDetailPayload,
    config: &StorageConfig,
    secrets: &[&str],
) {
    let reveal = config.reveal_sensitive_values;
    sanitize_query_key(&mut detail.query_key, secrets, reveal);
    if !detail.has_data {
        detail.data = JsonValue::Null;
        detail.data_truncated = false;
        detail.data_bytes = 0;
    } else {
        let truncated = sanitize_query_value(
            &mut detail.data,
            secrets,
            MAX_QUERY_VALUE_STRING_CHARS,
            MAX_QUERY_VALUE_ITEMS,
            config.max_query_value_bytes,
            reveal,
        );
        detail.data_truncated |= truncated;
        detail.data_bytes = serde_json::to_vec(&detail.data)
            .map(|bytes| bytes.len() as u64)
            .unwrap_or(0);
    }
    if !detail.has_error {
        detail.error = JsonValue::Null;
        detail.error_truncated = false;
    } else {
        let truncated = sanitize_query_value(
            &mut detail.error,
            secrets,
            MAX_QUERY_VALUE_STRING_CHARS,
            MAX_QUERY_VALUE_ITEMS,
            4096,
            reveal,
        );
        detail.error_truncated |= truncated;
    }
    detail.captured_at_ms = detail.captured_at_ms.max(1);
    detail.observer_count = detail.observer_count.min(MAX_QUERY_OBSERVERS as u32);
    detail.fetch_failure_count = detail.fetch_failure_count.min(MAX_QUERY_FAILURE_COUNT);
}

fn sanitize_mutation_detail(
    detail: &mut MutationDetailPayload,
    config: &StorageConfig,
    secrets: &[&str],
) {
    let reveal = config.reveal_sensitive_values;
    if let Some(key) = &mut detail.mutation_key {
        sanitize_query_key(key, secrets, reveal);
    }
    if !detail.has_variables {
        detail.variables = JsonValue::Null;
        detail.variables_truncated = false;
        detail.variables_bytes = 0;
    } else {
        let truncated = sanitize_query_value(
            &mut detail.variables,
            secrets,
            MAX_QUERY_VALUE_STRING_CHARS,
            MAX_QUERY_VALUE_ITEMS,
            config.max_query_value_bytes,
            reveal,
        );
        detail.variables_truncated |= truncated;
        detail.variables_bytes = serde_json::to_vec(&detail.variables)
            .map(|bytes| bytes.len() as u64)
            .unwrap_or(0);
    }
    if !detail.has_data {
        detail.data = JsonValue::Null;
        detail.data_truncated = false;
        detail.data_bytes = 0;
    } else {
        let truncated = sanitize_query_value(
            &mut detail.data,
            secrets,
            MAX_QUERY_VALUE_STRING_CHARS,
            MAX_QUERY_VALUE_ITEMS,
            config.max_query_value_bytes,
            reveal,
        );
        detail.data_truncated |= truncated;
        detail.data_bytes = serde_json::to_vec(&detail.data)
            .map(|bytes| bytes.len() as u64)
            .unwrap_or(0);
    }
    if !detail.has_error {
        detail.error = JsonValue::Null;
        detail.error_truncated = false;
    } else {
        let truncated = sanitize_query_value(
            &mut detail.error,
            secrets,
            MAX_QUERY_VALUE_STRING_CHARS,
            MAX_QUERY_VALUE_ITEMS,
            4096,
            reveal,
        );
        detail.error_truncated |= truncated;
    }
    detail.captured_at_ms = detail.captured_at_ms.max(1);
    detail.failure_count = detail.failure_count.min(MAX_QUERY_FAILURE_COUNT);
}

fn session_exists(connection: &Connection, session_id: &str) -> Result<bool, StorageError> {
    connection
        .query_row(
            "SELECT 1 FROM sessions WHERE id = ?1",
            params![session_id],
            |row| row.get::<_, i64>(0),
        )
        .optional()
        .map(|row| row.is_some())
        .map_err(|_| StorageError::ReadFailed)
}

fn prune_entries(
    tx: &rusqlite::Transaction<'_>,
    table: &str,
    session_id: &str,
    max_rows: usize,
) -> Result<(), rusqlite::Error> {
    let count: i64 = tx.query_row(
        &format!("SELECT COUNT(*) FROM {table} WHERE session_id = ?1"),
        params![session_id],
        |row| row.get(0),
    )?;
    let excess = (count.max(0) as usize).saturating_sub(max_rows);
    if excess == 0 {
        return Ok(());
    }
    let sql = format!(
        "DELETE FROM {table} WHERE rowid IN (
            SELECT rowid FROM {table}
            WHERE session_id = ?1
            ORDER BY updated_at_ms ASC, rowid ASC
            LIMIT ?2
        )"
    );
    tx.execute(&sql, params![session_id, excess as i64])?;
    Ok(())
}

fn apply_integration(
    tx: &rusqlite::Transaction<'_>,
    integration: &CapturedQueryIntegration,
) -> Result<(), rusqlite::Error> {
    let actions_json =
        serde_json::to_string(&integration.actions).unwrap_or_else(|_| "[]".to_string());
    tx.execute(
        "INSERT INTO query_integrations (
            session_id, actions_json, queries_truncated, mutations_truncated, updated_at_ms
         ) VALUES (?1, ?2, ?3, ?4, ?5)
         ON CONFLICT(session_id) DO UPDATE SET
            actions_json = excluded.actions_json,
            queries_truncated = excluded.queries_truncated,
            mutations_truncated = excluded.mutations_truncated,
            updated_at_ms = excluded.updated_at_ms",
        params![
            integration.session_id,
            actions_json,
            i64::from(integration.queries_truncated),
            i64::from(integration.mutations_truncated),
            integration.received_at_ms.max(1) as i64,
        ],
    )?;
    Ok(())
}

fn apply_query_metadata(
    tx: &rusqlite::Transaction<'_>,
    config: &StorageConfig,
    query: &CapturedQueryMetadata,
) -> Result<(), rusqlite::Error> {
    let existing: Option<i64> = tx
        .query_row(
            "SELECT 1 FROM query_entries WHERE session_id = ?1 AND query_id = ?2",
            params![query.session_id, query.query_id],
            |row| row.get(0),
        )
        .optional()?;
    if existing.is_none() {
        prune_entries(
            tx,
            "query_entries",
            &query.session_id,
            config.max_queries_per_session.saturating_sub(1),
        )?;
    }
    let key_json = serde_json::to_string(&query.query_key).unwrap_or_else(|_| "null".to_string());
    let status = sanitize_status(&query.status).unwrap_or_else(|| "pending".to_string());
    let fetch_status =
        sanitize_fetch_status(&query.fetch_status).unwrap_or_else(|| "idle".to_string());
    tx.execute(
        "INSERT INTO query_entries (
            session_id, query_id, query_key_json, status, fetch_status, stale,
            invalidated, active, observer_count, data_updated_at_ms, error_updated_at_ms,
            fetch_failure_count, has_data, has_error, updated_at_ms
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)
         ON CONFLICT(session_id, query_id) DO UPDATE SET
            query_key_json = excluded.query_key_json,
            status = excluded.status,
            fetch_status = excluded.fetch_status,
            stale = excluded.stale,
            invalidated = excluded.invalidated,
            active = excluded.active,
            observer_count = excluded.observer_count,
            data_updated_at_ms = excluded.data_updated_at_ms,
            error_updated_at_ms = excluded.error_updated_at_ms,
            fetch_failure_count = excluded.fetch_failure_count,
            has_data = excluded.has_data,
            has_error = excluded.has_error,
            updated_at_ms = excluded.updated_at_ms",
        params![
            query.session_id,
            query.query_id,
            key_json,
            status,
            fetch_status,
            i64::from(query.stale),
            i64::from(query.invalidated),
            i64::from(query.active),
            query.observer_count.min(MAX_QUERY_OBSERVERS) as i64,
            query.data_updated_at.min(i64::MAX as u64) as i64,
            query.error_updated_at.min(i64::MAX as u64) as i64,
            query.fetch_failure_count.min(MAX_QUERY_FAILURE_COUNT) as i64,
            i64::from(query.has_data),
            i64::from(query.has_error),
            query.received_at_ms.max(1) as i64,
        ],
    )?;
    Ok(())
}

fn apply_mutation_metadata(
    tx: &rusqlite::Transaction<'_>,
    config: &StorageConfig,
    mutation: &CapturedMutationMetadata,
) -> Result<(), rusqlite::Error> {
    let existing: Option<i64> = tx
        .query_row(
            "SELECT 1 FROM mutation_entries WHERE session_id = ?1 AND mutation_id = ?2",
            params![mutation.session_id, mutation.mutation_id],
            |row| row.get(0),
        )
        .optional()?;
    if existing.is_none() {
        prune_entries(
            tx,
            "mutation_entries",
            &mutation.session_id,
            config.max_mutations_per_session.saturating_sub(1),
        )?;
    }
    let key_json = mutation
        .mutation_key
        .as_ref()
        .and_then(|key| serde_json::to_string(key).ok());
    let status = sanitize_mutation_status(&mutation.status).unwrap_or_else(|| "idle".to_string());
    tx.execute(
        "INSERT INTO mutation_entries (
            session_id, mutation_id, mutation_key_json, status, paused, submitted_at_ms,
            failure_count, has_variables, has_data, has_error, updated_at_ms
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
         ON CONFLICT(session_id, mutation_id) DO UPDATE SET
            mutation_key_json = excluded.mutation_key_json,
            status = excluded.status,
            paused = excluded.paused,
            submitted_at_ms = excluded.submitted_at_ms,
            failure_count = excluded.failure_count,
            has_variables = excluded.has_variables,
            has_data = excluded.has_data,
            has_error = excluded.has_error,
            updated_at_ms = excluded.updated_at_ms",
        params![
            mutation.session_id,
            mutation.mutation_id,
            key_json,
            status,
            i64::from(mutation.paused),
            mutation.submitted_at.min(i64::MAX as u64) as i64,
            mutation.failure_count.min(MAX_QUERY_FAILURE_COUNT) as i64,
            i64::from(mutation.has_variables),
            i64::from(mutation.has_data),
            i64::from(mutation.has_error),
            mutation.received_at_ms.max(1) as i64,
        ],
    )?;
    Ok(())
}

fn apply_removed(
    tx: &rusqlite::Transaction<'_>,
    removed: &CapturedQueryRemoved,
) -> Result<(), rusqlite::Error> {
    if removed.kind == "mutation" {
        tx.execute(
            "DELETE FROM mutation_entries WHERE session_id = ?1 AND mutation_id = ?2",
            params![removed.session_id, removed.target_id],
        )?;
    } else {
        tx.execute(
            "DELETE FROM query_entries WHERE session_id = ?1 AND query_id = ?2",
            params![removed.session_id, removed.target_id],
        )?;
    }
    Ok(())
}

fn event_is_valid(event: &CapturedQueryEvent) -> bool {
    match event {
        CapturedQueryEvent::Integration(integration) => {
            !integration.session_id.is_empty() && integration.session_id.len() <= 64
        }
        CapturedQueryEvent::Query(query) => {
            is_valid_query_id(&query.query_id) && !query.session_id.is_empty()
        }
        CapturedQueryEvent::Mutation(mutation) => {
            is_valid_query_id(&mutation.mutation_id) && !mutation.session_id.is_empty()
        }
        CapturedQueryEvent::Removed(removed) => {
            is_valid_query_id(&removed.target_id) && !removed.session_id.is_empty()
        }
    }
}

pub(crate) fn apply_query_events(
    connection: &mut Connection,
    config: &StorageConfig,
    events: Vec<CapturedQueryEvent>,
) -> Result<u64, rusqlite::Error> {
    let mut applied = 0u64;
    for event in events {
        if !event_is_valid(&event) {
            continue;
        }
        let transaction = connection.transaction()?;
        let result = match &event {
            CapturedQueryEvent::Integration(integration) => {
                apply_integration(&transaction, integration)
            }
            CapturedQueryEvent::Query(query) => apply_query_metadata(&transaction, config, query),
            CapturedQueryEvent::Mutation(mutation) => {
                apply_mutation_metadata(&transaction, config, mutation)
            }
            CapturedQueryEvent::Removed(removed) => apply_removed(&transaction, removed),
        };
        if result.is_ok() {
            transaction.commit()?;
            applied += 1;
        }
    }
    Ok(applied)
}

pub(crate) fn get_query_integration(
    connection: &Connection,
    session_id: &str,
) -> Result<Option<QueryIntegrationSummary>, StorageError> {
    if !session_exists(connection, session_id)? {
        return Err(StorageError::SessionNotFound);
    }
    connection
        .query_row(
            "SELECT i.session_id, i.actions_json, i.queries_truncated, i.mutations_truncated,
                    (SELECT COUNT(*) FROM query_entries q WHERE q.session_id = i.session_id),
                    (SELECT COUNT(*) FROM mutation_entries m WHERE m.session_id = i.session_id),
                    i.updated_at_ms
             FROM query_integrations i
             WHERE i.session_id = ?1",
            params![session_id],
            |row| {
                let actions_json: String = row.get(1)?;
                Ok(QueryIntegrationSummary {
                    session_id: row.get(0)?,
                    actions: serde_json::from_str(&actions_json).unwrap_or_default(),
                    queries_truncated: row.get::<_, i64>(2)? != 0,
                    mutations_truncated: row.get::<_, i64>(3)? != 0,
                    captured_queries: row.get::<_, i64>(4)?.max(0) as u64,
                    captured_mutations: row.get::<_, i64>(5)?.max(0) as u64,
                    updated_at_ms: row.get::<_, i64>(6)?.max(0) as u64,
                })
            },
        )
        .optional()
        .map_err(|_| StorageError::ReadFailed)
}

fn query_summary_from_row(row: &rusqlite::Row<'_>) -> Result<QuerySummary, rusqlite::Error> {
    let key_json: String = row.get(2)?;
    let detail_captured: Option<i64> = row.get(16)?;
    Ok(QuerySummary {
        session_id: row.get(0)?,
        query_id: row.get(1)?,
        query_key: serde_json::from_str(&key_json).unwrap_or(JsonValue::Null),
        status: row.get(3)?,
        fetch_status: row.get(4)?,
        stale: row.get::<_, i64>(5)? != 0,
        invalidated: row.get::<_, i64>(6)? != 0,
        active: row.get::<_, i64>(7)? != 0,
        observer_count: row.get::<_, i64>(8)?.max(0) as u64,
        data_updated_at: row.get::<_, i64>(9)?.max(0) as u64,
        error_updated_at: row.get::<_, i64>(10)?.max(0) as u64,
        fetch_failure_count: row.get::<_, i64>(11)?.max(0) as u64,
        has_data: row.get::<_, i64>(12)? != 0,
        has_error: row.get::<_, i64>(13)? != 0,
        updated_at_ms: row.get::<_, i64>(14)?.max(0) as u64,
        has_detail: row.get::<_, Option<String>>(15)?.is_some(),
        detail_captured_at_ms: detail_captured.map(|value| value.max(0) as u64),
    })
}

pub(crate) fn list_queries(
    connection: &Connection,
    session_id: &str,
) -> Result<Vec<QuerySummary>, StorageError> {
    if !session_exists(connection, session_id)? {
        return Err(StorageError::SessionNotFound);
    }
    let mut statement = connection
        .prepare(
            "SELECT session_id, query_id, query_key_json, status, fetch_status, stale,
                    invalidated, active, observer_count, data_updated_at_ms, error_updated_at_ms,
                    fetch_failure_count, has_data, has_error, updated_at_ms,
                    detail_json, detail_captured_at_ms
             FROM query_entries
             WHERE session_id = ?1
             ORDER BY active DESC, updated_at_ms DESC, query_id ASC",
        )
        .map_err(|_| StorageError::ReadFailed)?;
    let rows = statement
        .query_map(params![session_id], query_summary_from_row)
        .map_err(|_| StorageError::ReadFailed)?;
    let mut result = Vec::new();
    for row in rows {
        result.push(row.map_err(|_| StorageError::ReadFailed)?);
    }
    Ok(result)
}

fn mutation_summary_from_row(row: &rusqlite::Row<'_>) -> Result<MutationSummary, rusqlite::Error> {
    let key_json: Option<String> = row.get(2)?;
    let detail_captured: Option<i64> = row.get(12)?;
    Ok(MutationSummary {
        session_id: row.get(0)?,
        mutation_id: row.get(1)?,
        mutation_key: key_json.and_then(|raw| serde_json::from_str(&raw).ok()),
        status: row.get(3)?,
        paused: row.get::<_, i64>(4)? != 0,
        submitted_at: row.get::<_, i64>(5)?.max(0) as u64,
        failure_count: row.get::<_, i64>(6)?.max(0) as u64,
        has_variables: row.get::<_, i64>(7)? != 0,
        has_data: row.get::<_, i64>(8)? != 0,
        has_error: row.get::<_, i64>(9)? != 0,
        updated_at_ms: row.get::<_, i64>(10)?.max(0) as u64,
        has_detail: row.get::<_, Option<String>>(11)?.is_some(),
        detail_captured_at_ms: detail_captured.map(|value| value.max(0) as u64),
    })
}

pub(crate) fn list_mutations(
    connection: &Connection,
    session_id: &str,
) -> Result<Vec<MutationSummary>, StorageError> {
    if !session_exists(connection, session_id)? {
        return Err(StorageError::SessionNotFound);
    }
    let mut statement = connection
        .prepare(
            "SELECT session_id, mutation_id, mutation_key_json, status, paused, submitted_at_ms,
                    failure_count, has_variables, has_data, has_error, updated_at_ms,
                    detail_json, detail_captured_at_ms
             FROM mutation_entries
             WHERE session_id = ?1
             ORDER BY submitted_at_ms DESC, updated_at_ms DESC, mutation_id DESC",
        )
        .map_err(|_| StorageError::ReadFailed)?;
    let rows = statement
        .query_map(params![session_id], mutation_summary_from_row)
        .map_err(|_| StorageError::ReadFailed)?;
    let mut result = Vec::new();
    for row in rows {
        result.push(row.map_err(|_| StorageError::ReadFailed)?);
    }
    Ok(result)
}

pub(crate) fn apply_query_detail(
    connection: &mut Connection,
    config: &StorageConfig,
    session_id: &str,
    detail: &QueryDetailPayload,
    received_at_ms: u64,
    secrets: &[&str],
) -> Result<bool, StorageError> {
    if !session_exists(connection, session_id)? {
        return Err(StorageError::SessionNotFound);
    }
    if detail.query_id.len() > 64 || !is_valid_query_id(&detail.query_id) {
        return Err(StorageError::InvalidQuery);
    }
    let mut clean = detail.clone();
    sanitize_query_detail(&mut clean, config, secrets);
    let detail_json = serde_json::to_string(&clean).map_err(|_| StorageError::WriteFailed)?;
    let key_json = serde_json::to_string(&clean.query_key).unwrap_or_else(|_| "null".to_string());
    let transaction = connection
        .transaction()
        .map_err(|_| StorageError::WriteFailed)?;
    let existing: Option<i64> = transaction
        .query_row(
            "SELECT 1 FROM query_entries WHERE session_id = ?1 AND query_id = ?2",
            params![session_id, clean.query_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|_| StorageError::WriteFailed)?;
    if existing.is_none() {
        prune_entries(
            &transaction,
            "query_entries",
            session_id,
            config.max_queries_per_session.saturating_sub(1),
        )
        .map_err(|_| StorageError::WriteFailed)?;
        transaction
            .execute(
                "INSERT INTO query_entries (
                    session_id, query_id, query_key_json, status, fetch_status, stale,
                    invalidated, active, observer_count, data_updated_at_ms, error_updated_at_ms,
                    fetch_failure_count, has_data, has_error, updated_at_ms,
                    detail_json, detail_captured_at_ms
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)",
                params![
                    session_id,
                    clean.query_id,
                    key_json,
                    clean.status.as_str(),
                    clean.fetch_status.as_str(),
                    i64::from(clean.stale),
                    i64::from(clean.invalidated),
                    i64::from(clean.active),
                    clean.observer_count.min(MAX_QUERY_OBSERVERS as u32) as i64,
                    clean.data_updated_at.min(i64::MAX as u64) as i64,
                    clean.error_updated_at.min(i64::MAX as u64) as i64,
                    clean.fetch_failure_count.min(MAX_QUERY_FAILURE_COUNT) as i64,
                    i64::from(clean.has_data),
                    i64::from(clean.has_error),
                    received_at_ms.max(1) as i64,
                    detail_json,
                    clean.captured_at_ms.min(i64::MAX as u64) as i64,
                ],
            )
            .map_err(|_| StorageError::WriteFailed)?;
    } else {
        transaction
            .execute(
                "UPDATE query_entries SET
                    query_key_json = ?3,
                    status = ?4,
                    fetch_status = ?5,
                    stale = ?6,
                    invalidated = ?7,
                    active = ?8,
                    observer_count = ?9,
                    data_updated_at_ms = ?10,
                    error_updated_at_ms = ?11,
                    fetch_failure_count = ?12,
                    has_data = ?13,
                    has_error = ?14,
                    updated_at_ms = ?15,
                    detail_json = ?16,
                    detail_captured_at_ms = ?17
                 WHERE session_id = ?1 AND query_id = ?2",
                params![
                    session_id,
                    clean.query_id,
                    key_json,
                    clean.status.as_str(),
                    clean.fetch_status.as_str(),
                    i64::from(clean.stale),
                    i64::from(clean.invalidated),
                    i64::from(clean.active),
                    clean.observer_count.min(MAX_QUERY_OBSERVERS as u32) as i64,
                    clean.data_updated_at.min(i64::MAX as u64) as i64,
                    clean.error_updated_at.min(i64::MAX as u64) as i64,
                    clean.fetch_failure_count.min(MAX_QUERY_FAILURE_COUNT) as i64,
                    i64::from(clean.has_data),
                    i64::from(clean.has_error),
                    received_at_ms.max(1) as i64,
                    detail_json,
                    clean.captured_at_ms.min(i64::MAX as u64) as i64,
                ],
            )
            .map_err(|_| StorageError::WriteFailed)?;
    }
    transaction
        .commit()
        .map_err(|_| StorageError::WriteFailed)?;
    Ok(true)
}

pub(crate) fn apply_mutation_detail(
    connection: &mut Connection,
    config: &StorageConfig,
    session_id: &str,
    detail: &MutationDetailPayload,
    received_at_ms: u64,
    secrets: &[&str],
) -> Result<bool, StorageError> {
    if !session_exists(connection, session_id)? {
        return Err(StorageError::SessionNotFound);
    }
    if !is_valid_query_id(&detail.mutation_id) {
        return Err(StorageError::InvalidQuery);
    }
    let mut clean = detail.clone();
    sanitize_mutation_detail(&mut clean, config, secrets);
    let detail_json = serde_json::to_string(&clean).map_err(|_| StorageError::WriteFailed)?;
    let key_json = clean
        .mutation_key
        .as_ref()
        .and_then(|key| serde_json::to_string(key).ok());
    let transaction = connection
        .transaction()
        .map_err(|_| StorageError::WriteFailed)?;
    let existing: Option<i64> = transaction
        .query_row(
            "SELECT 1 FROM mutation_entries WHERE session_id = ?1 AND mutation_id = ?2",
            params![session_id, clean.mutation_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|_| StorageError::WriteFailed)?;
    if existing.is_none() {
        prune_entries(
            &transaction,
            "mutation_entries",
            session_id,
            config.max_mutations_per_session.saturating_sub(1),
        )
        .map_err(|_| StorageError::WriteFailed)?;
        transaction
            .execute(
                "INSERT INTO mutation_entries (
                    session_id, mutation_id, mutation_key_json, status, paused, submitted_at_ms,
                    failure_count, has_variables, has_data, has_error, updated_at_ms,
                    detail_json, detail_captured_at_ms
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)",
                params![
                    session_id,
                    clean.mutation_id,
                    key_json,
                    clean.status.as_str(),
                    i64::from(clean.paused),
                    clean.submitted_at.min(i64::MAX as u64) as i64,
                    clean.failure_count.min(MAX_QUERY_FAILURE_COUNT) as i64,
                    i64::from(clean.has_variables),
                    i64::from(clean.has_data),
                    i64::from(clean.has_error),
                    received_at_ms.max(1) as i64,
                    detail_json,
                    clean.captured_at_ms.min(i64::MAX as u64) as i64,
                ],
            )
            .map_err(|_| StorageError::WriteFailed)?;
    } else {
        transaction
            .execute(
                "UPDATE mutation_entries SET
                    mutation_key_json = ?3,
                    status = ?4,
                    paused = ?5,
                    submitted_at_ms = ?6,
                    failure_count = ?7,
                    has_variables = ?8,
                    has_data = ?9,
                    has_error = ?10,
                    updated_at_ms = ?11,
                    detail_json = ?12,
                    detail_captured_at_ms = ?13
                 WHERE session_id = ?1 AND mutation_id = ?2",
                params![
                    session_id,
                    clean.mutation_id,
                    key_json,
                    clean.status.as_str(),
                    i64::from(clean.paused),
                    clean.submitted_at.min(i64::MAX as u64) as i64,
                    clean.failure_count.min(MAX_QUERY_FAILURE_COUNT) as i64,
                    i64::from(clean.has_variables),
                    i64::from(clean.has_data),
                    i64::from(clean.has_error),
                    received_at_ms.max(1) as i64,
                    detail_json,
                    clean.captured_at_ms.min(i64::MAX as u64) as i64,
                ],
            )
            .map_err(|_| StorageError::WriteFailed)?;
    }
    transaction
        .commit()
        .map_err(|_| StorageError::WriteFailed)?;
    Ok(true)
}

pub(crate) fn get_stored_query_detail(
    connection: &Connection,
    session_id: &str,
    query_id: &str,
) -> Result<Option<QueryDetailRecord>, StorageError> {
    if !session_exists(connection, session_id)? {
        return Err(StorageError::SessionNotFound);
    }
    let row = connection
        .query_row(
            "SELECT detail_json, updated_at_ms FROM query_entries
             WHERE session_id = ?1 AND query_id = ?2 AND detail_json IS NOT NULL",
            params![session_id, query_id],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, i64>(1)?.max(0) as u64,
                ))
            },
        )
        .optional()
        .map_err(|_| StorageError::ReadFailed)?;
    let Some((detail_json, updated_at_ms)) = row else {
        return Ok(None);
    };
    let detail: QueryDetailPayload =
        serde_json::from_str(&detail_json).map_err(|_| StorageError::ReadFailed)?;
    Ok(Some(QueryDetailRecord {
        session_id: session_id.to_string(),
        query_id: detail.query_id,
        query_key: detail.query_key,
        status: detail.status.as_str().to_string(),
        fetch_status: detail.fetch_status.as_str().to_string(),
        stale: detail.stale,
        invalidated: detail.invalidated,
        active: detail.active,
        observer_count: detail.observer_count as u64,
        data_updated_at: detail.data_updated_at,
        error_updated_at: detail.error_updated_at,
        fetch_failure_count: detail.fetch_failure_count,
        has_data: detail.has_data,
        has_error: detail.has_error,
        data: detail.data,
        data_truncated: detail.data_truncated,
        data_bytes: detail.data_bytes,
        error: detail.error,
        error_truncated: detail.error_truncated,
        config: detail.config,
        captured_at_ms: detail.captured_at_ms,
        updated_at_ms,
    }))
}

pub(crate) fn get_stored_mutation_detail(
    connection: &Connection,
    session_id: &str,
    mutation_id: &str,
) -> Result<Option<MutationDetailRecord>, StorageError> {
    if !session_exists(connection, session_id)? {
        return Err(StorageError::SessionNotFound);
    }
    let row = connection
        .query_row(
            "SELECT detail_json, updated_at_ms FROM mutation_entries
             WHERE session_id = ?1 AND mutation_id = ?2 AND detail_json IS NOT NULL",
            params![session_id, mutation_id],
            |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, i64>(1)?.max(0) as u64,
                ))
            },
        )
        .optional()
        .map_err(|_| StorageError::ReadFailed)?;
    let Some((detail_json, updated_at_ms)) = row else {
        return Ok(None);
    };
    let detail: MutationDetailPayload =
        serde_json::from_str(&detail_json).map_err(|_| StorageError::ReadFailed)?;
    Ok(Some(MutationDetailRecord {
        session_id: session_id.to_string(),
        mutation_id: detail.mutation_id,
        mutation_key: detail.mutation_key,
        status: detail.status.as_str().to_string(),
        paused: detail.paused,
        submitted_at: detail.submitted_at,
        failure_count: detail.failure_count,
        has_variables: detail.has_variables,
        has_data: detail.has_data,
        has_error: detail.has_error,
        variables: detail.variables,
        variables_truncated: detail.variables_truncated,
        variables_bytes: detail.variables_bytes,
        data: detail.data,
        data_truncated: detail.data_truncated,
        data_bytes: detail.data_bytes,
        error: detail.error,
        error_truncated: detail.error_truncated,
        captured_at_ms: detail.captured_at_ms,
        updated_at_ms,
    }))
}
