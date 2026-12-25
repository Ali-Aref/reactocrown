//! Captured Zustand-style state stores: current snapshot, controlled change
//! history and revision-gap detection.
//!
//! The SDK redacts and bounds state before transmission; this module applies a
//! second-pass redaction, enforces storage limits and keeps only the current
//! snapshot plus a bounded recent change history per store.

use reactocrown_protocol::{StateChangeKind, MAX_STATE_ALLOWED_PATHS, MAX_STATE_PATH_CHARS};
use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde::{Deserialize, Serialize};
use serde_json::Value as JsonValue;

use crate::redaction::{is_sensitive_key, redact_json_value, redact_text_for_mode, REDACTED};
use crate::{truncate_chars, StorageConfig, StorageError};

pub const MAX_STATE_SNAPSHOT_BYTES: usize = 48 * 1024;
pub const MAX_STATE_VALUE_BYTES: usize = 8 * 1024;
pub const MAX_STATE_NAME_CHARS: usize = 64;
pub const MAX_STATE_STRING_CHARS: usize = 4096;
pub const DEFAULT_MAX_STATE_CHANGES_PER_STORE: usize = 200;
pub const DEFAULT_MAX_STATE_STORES_PER_SESSION: usize = 64;
pub const STATE_RECENT_CHANGES_LIMIT: u32 = 100;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapturedStateSnapshot {
    pub event_id: String,
    pub session_id: String,
    pub timestamp_ms: u64,
    pub received_at_ms: u64,
    pub store_id: String,
    pub name: String,
    pub revision: u64,
    pub snapshot: JsonValue,
    #[serde(default)]
    pub truncated: bool,
    #[serde(default)]
    pub editable: bool,
    #[serde(default)]
    pub allowed_paths: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapturedStateChange {
    pub path: String,
    pub kind: StateChangeKind,
    #[serde(default)]
    pub previous: Option<JsonValue>,
    #[serde(default)]
    pub value: Option<JsonValue>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapturedStateUpdate {
    pub event_id: String,
    pub session_id: String,
    pub timestamp_ms: u64,
    pub received_at_ms: u64,
    pub store_id: String,
    pub revision: u64,
    pub changes: Vec<CapturedStateChange>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum CapturedStateEvent {
    Snapshot(CapturedStateSnapshot),
    Update(CapturedStateUpdate),
}

impl CapturedStateEvent {
    pub fn session_id(&self) -> &str {
        match self {
            Self::Snapshot(event) => &event.session_id,
            Self::Update(event) => &event.session_id,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StateStoreSummary {
    pub session_id: String,
    pub store_id: String,
    pub name: String,
    pub revision: u64,
    pub editable: bool,
    pub allowed_paths: Vec<String>,
    pub update_count: u64,
    pub snapshot_bytes: u64,
    pub snapshot_truncated: bool,
    pub resync_required: bool,
    pub updated_at_ms: u64,
    pub change_count: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StateChangeRecord {
    pub revision: u64,
    pub path: String,
    pub kind: StateChangeKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub previous: Option<JsonValue>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub current: Option<JsonValue>,
    pub timestamp_ms: u64,
    pub received_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StateStoreDetail {
    #[serde(flatten)]
    pub store: StateStoreSummary,
    pub snapshot: JsonValue,
    pub changes: Vec<StateChangeRecord>,
}

fn redact_state_strings(value: &mut JsonValue, secrets: &[&str], reveal_sensitive_values: bool) {
    match value {
        JsonValue::String(text) => {
            let cleaned = redact_text_for_mode(text, secrets, &[], reveal_sensitive_values);
            let (bounded, _) = truncate_chars(&cleaned, MAX_STATE_STRING_CHARS);
            *text = bounded;
        }
        JsonValue::Array(items) => {
            for item in items {
                redact_state_strings(item, secrets, reveal_sensitive_values);
            }
        }
        JsonValue::Object(map) => {
            for item in map.values_mut() {
                redact_state_strings(item, secrets, reveal_sensitive_values);
            }
        }
        _ => {}
    }
}

fn sanitize_state_value(
    value: &mut JsonValue,
    secrets: &[&str],
    max_bytes: usize,
    reveal_sensitive_values: bool,
) -> bool {
    if !reveal_sensitive_values {
        redact_json_value(value);
    }
    if reveal_sensitive_values {
        crate::redaction::redact_json_value_literals(value, secrets);
    }
    redact_state_strings(value, secrets, reveal_sensitive_values);
    let size = serde_json::to_vec(value)
        .map(|bytes| bytes.len())
        .unwrap_or(usize::MAX);
    if size > max_bytes {
        *value = JsonValue::String(format!(
            "[State value truncated: exceeded {max_bytes} bytes]"
        ));
        true
    } else {
        false
    }
}

fn sanitize_state_path(path: &str, secrets: &[&str], reveal_sensitive_values: bool) -> String {
    let cleaned = redact_text_for_mode(path, secrets, &[], reveal_sensitive_values);
    let (bounded, _) = truncate_chars(&cleaned, MAX_STATE_PATH_CHARS);
    bounded
}

pub fn sanitize_captured_state_snapshot(
    snapshot: &mut CapturedStateSnapshot,
    config: &StorageConfig,
    secrets: &[&str],
) {
    let reveal = config.reveal_sensitive_values;
    let (name, _) = truncate_chars(
        &redact_text_for_mode(&snapshot.name, secrets, &[], reveal),
        MAX_STATE_NAME_CHARS,
    );
    snapshot.name = if name.is_empty() {
        "State store".to_string()
    } else {
        name
    };
    if sanitize_state_value(
        &mut snapshot.snapshot,
        secrets,
        config.max_state_snapshot_bytes,
        reveal,
    ) {
        snapshot.truncated = true;
    }
    snapshot.allowed_paths = snapshot
        .allowed_paths
        .iter()
        .take(MAX_STATE_ALLOWED_PATHS)
        .map(|path| sanitize_state_path(path, secrets, reveal))
        .filter(|path| !path.is_empty())
        .collect();
}

pub fn sanitize_captured_state_update(
    update: &mut CapturedStateUpdate,
    config: &StorageConfig,
    secrets: &[&str],
) {
    let reveal = config.reveal_sensitive_values;
    update.changes.truncate(50);
    for change in &mut update.changes {
        change.path = sanitize_state_path(&change.path, secrets, reveal);
        let sensitive_path = !reveal
            && parse_state_path(&change.path)
                .map(|segments| segments.iter().any(|segment| is_sensitive_key(segment)))
                .unwrap_or(false);
        if sensitive_path {
            if change.previous.is_some() {
                change.previous = Some(JsonValue::String(REDACTED.to_string()));
            }
            if change.value.is_some() {
                change.value = Some(JsonValue::String(REDACTED.to_string()));
            }
            continue;
        }
        if let Some(previous) = &mut change.previous {
            if sanitize_state_value(previous, secrets, config.max_state_value_bytes, reveal) {
                change.previous = Some(JsonValue::String("[State value truncated]".to_string()));
            }
        }
        if let Some(value) = &mut change.value {
            if sanitize_state_value(value, secrets, config.max_state_value_bytes, reveal) {
                *value = JsonValue::String("[State value truncated]".to_string());
            }
        }
    }
}

pub fn sanitize_captured_state_event(
    event: &mut CapturedStateEvent,
    config: &StorageConfig,
    secrets: &[&str],
) {
    match event {
        CapturedStateEvent::Snapshot(snapshot) => {
            sanitize_captured_state_snapshot(snapshot, config, secrets)
        }
        CapturedStateEvent::Update(update) => {
            sanitize_captured_state_update(update, config, secrets)
        }
    }
}

/// Parses the escaped dot-path syntax shared with the SDK/UI (`\.` `\\` `\*`).
pub fn parse_state_path(path: &str) -> Option<Vec<String>> {
    if path.is_empty() || path.chars().count() > MAX_STATE_PATH_CHARS {
        return None;
    }
    let mut segments = Vec::new();
    let mut current = String::new();
    let mut has_content = false;
    let mut chars = path.chars();
    while let Some(ch) = chars.next() {
        match ch {
            '\\' => {
                let escaped = chars.next()?;
                current.push(escaped);
                has_content = true;
            }
            '.' => {
                if !has_content {
                    return None;
                }
                segments.push(std::mem::take(&mut current));
                has_content = false;
            }
            control if control.is_control() => return None,
            other => {
                current.push(other);
                has_content = true;
            }
        }
    }
    if !has_content {
        return None;
    }
    segments.push(current);
    Some(segments)
}

fn apply_state_change(root: &mut JsonValue, change: &CapturedStateChange) -> bool {
    let Some(segments) = parse_state_path(&change.path) else {
        return false;
    };
    let Some((last, parents)) = segments.split_last() else {
        return false;
    };
    let mut current = root;
    for segment in parents {
        current = match current {
            JsonValue::Object(map) => match map.get_mut(segment) {
                Some(value) => value,
                None => return false,
            },
            JsonValue::Array(items) => {
                match segment.parse::<usize>().ok().and_then(|i| items.get_mut(i)) {
                    Some(value) => value,
                    None => return false,
                }
            }
            _ => return false,
        };
    }
    match change.kind {
        StateChangeKind::Set => {
            let Some(new_value) = &change.value else {
                return false;
            };
            match current {
                JsonValue::Object(map) => {
                    map.insert(last.clone(), new_value.clone());
                }
                JsonValue::Array(items) => {
                    let Ok(index) = last.parse::<usize>() else {
                        return false;
                    };
                    let Some(slot) = items.get_mut(index) else {
                        return false;
                    };
                    *slot = new_value.clone();
                }
                _ => return false,
            }
            true
        }
        StateChangeKind::Delete => match current {
            JsonValue::Object(map) => map.remove(last).is_some(),
            JsonValue::Array(items) => {
                let Ok(index) = last.parse::<usize>() else {
                    return false;
                };
                if index < items.len() {
                    items.remove(index);
                    true
                } else {
                    false
                }
            }
            _ => false,
        },
    }
}

pub(crate) fn apply_state_events(
    connection: &mut Connection,
    config: &StorageConfig,
    events: Vec<CapturedStateEvent>,
) -> Result<u64, rusqlite::Error> {
    let mut processed = 0u64;
    for event in events {
        if apply_state_event(connection, config, event)? {
            processed += 1;
        }
    }
    Ok(processed)
}

fn apply_state_event(
    connection: &mut Connection,
    config: &StorageConfig,
    event: CapturedStateEvent,
) -> Result<bool, rusqlite::Error> {
    let transaction = connection.transaction()?;
    let applied = match event {
        CapturedStateEvent::Snapshot(snapshot) => apply_snapshot(&transaction, config, snapshot)?,
        CapturedStateEvent::Update(update) => apply_update(&transaction, config, update)?,
    };
    transaction.commit()?;
    Ok(applied)
}

fn apply_snapshot(
    tx: &Transaction<'_>,
    config: &StorageConfig,
    snapshot: CapturedStateSnapshot,
) -> Result<bool, rusqlite::Error> {
    let existing: Option<i64> = tx
        .query_row(
            "SELECT 1 FROM state_stores WHERE session_id = ?1 AND store_id = ?2",
            params![snapshot.session_id, snapshot.store_id],
            |row| row.get(0),
        )
        .optional()?;
    if existing.is_none() {
        let count: i64 = tx.query_row(
            "SELECT COUNT(*) FROM state_stores WHERE session_id = ?1",
            params![snapshot.session_id],
            |row| row.get(0),
        )?;
        if count.max(0) as usize >= config.max_state_stores_per_session {
            return Ok(false);
        }
    }
    let raw_snapshot_json =
        serde_json::to_string(&snapshot.snapshot).unwrap_or_else(|_| "null".to_string());
    let over_limit = raw_snapshot_json.len() > config.max_state_snapshot_bytes;
    let (snapshot_json, snapshot_bytes, truncated) = if over_limit {
        let marker = serde_json::to_string(&JsonValue::String(format!(
            "[State snapshot truncated: exceeded {} bytes]",
            config.max_state_snapshot_bytes
        )))
        .unwrap_or_else(|_| "null".to_string());
        let bytes = marker.len() as i64;
        (marker, bytes, true)
    } else {
        let bytes = raw_snapshot_json.len() as i64;
        (raw_snapshot_json, bytes, snapshot.truncated)
    };
    let allowed_paths_json =
        serde_json::to_string(&snapshot.allowed_paths).unwrap_or_else(|_| "[]".to_string());
    let updated_at_ms = snapshot.timestamp_ms.max(1) as i64;
    tx.execute(
        "INSERT INTO state_stores (
            session_id, store_id, name, revision, snapshot_json, snapshot_bytes,
            snapshot_truncated, editable, allowed_paths_json, update_count,
            resync_required, updated_at_ms
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 1, 0, ?10)
         ON CONFLICT(session_id, store_id) DO UPDATE SET
            name = excluded.name,
            revision = excluded.revision,
            snapshot_json = excluded.snapshot_json,
            snapshot_bytes = excluded.snapshot_bytes,
            snapshot_truncated = excluded.snapshot_truncated,
            editable = excluded.editable,
            allowed_paths_json = excluded.allowed_paths_json,
            update_count = state_stores.update_count + 1,
            resync_required = 0,
            updated_at_ms = excluded.updated_at_ms",
        params![
            snapshot.session_id,
            snapshot.store_id,
            snapshot.name,
            snapshot.revision as i64,
            snapshot_json,
            snapshot_bytes,
            i64::from(truncated),
            i64::from(snapshot.editable),
            allowed_paths_json,
            updated_at_ms,
        ],
    )?;
    Ok(true)
}

struct ExistingStore {
    revision: u64,
    snapshot_json: String,
    snapshot_truncated: bool,
}

fn apply_update(
    tx: &Transaction<'_>,
    config: &StorageConfig,
    update: CapturedStateUpdate,
) -> Result<bool, rusqlite::Error> {
    let existing = tx
        .query_row(
            "SELECT revision, snapshot_json, snapshot_truncated FROM state_stores
             WHERE session_id = ?1 AND store_id = ?2",
            params![update.session_id, update.store_id],
            |row| {
                Ok(ExistingStore {
                    revision: row.get::<_, i64>(0)?.max(0) as u64,
                    snapshot_json: row.get(1)?,
                    snapshot_truncated: row.get::<_, i64>(2)? != 0,
                })
            },
        )
        .optional()?;
    let Some(existing) = existing else {
        return Ok(false);
    };
    if update.revision <= existing.revision {
        return Ok(false);
    }
    let updated_at_ms = update.timestamp_ms.max(1) as i64;
    if update.revision > existing.revision.saturating_add(1) {
        tx.execute(
            "UPDATE state_stores SET resync_required = 1, updated_at_ms = ?3
             WHERE session_id = ?1 AND store_id = ?2",
            params![update.session_id, update.store_id, updated_at_ms],
        )?;
        return Ok(true);
    }

    let mut snapshot: JsonValue =
        serde_json::from_str(&existing.snapshot_json).unwrap_or(JsonValue::Null);
    let mut all_applied = true;
    for change in &update.changes {
        if !apply_state_change(&mut snapshot, change) {
            all_applied = false;
            break;
        }
    }
    if !all_applied {
        tx.execute(
            "UPDATE state_stores SET resync_required = 1, updated_at_ms = ?3
             WHERE session_id = ?1 AND store_id = ?2",
            params![update.session_id, update.store_id, updated_at_ms],
        )?;
        return Ok(true);
    }

    let snapshot_json = serde_json::to_string(&snapshot).unwrap_or_else(|_| "null".to_string());
    let snapshot_bytes = snapshot_json.len() as i64;
    let mut snapshot_truncated = existing.snapshot_truncated;
    if snapshot_bytes as usize > config.max_state_snapshot_bytes {
        let marker = serde_json::to_string(&JsonValue::String(format!(
            "[State snapshot truncated: exceeded {} bytes]",
            config.max_state_snapshot_bytes
        )))
        .unwrap_or_else(|_| "null".to_string());
        snapshot_truncated = true;
        tx.execute(
            "UPDATE state_stores SET
                revision = ?3,
                snapshot_json = ?4,
                snapshot_bytes = ?5,
                snapshot_truncated = 1,
                update_count = update_count + 1,
                resync_required = 1,
                updated_at_ms = ?6
             WHERE session_id = ?1 AND store_id = ?2",
            params![
                update.session_id,
                update.store_id,
                update.revision as i64,
                marker,
                marker.len() as i64,
                updated_at_ms
            ],
        )?;
    } else {
        tx.execute(
            "UPDATE state_stores SET
                revision = ?3,
                snapshot_json = ?4,
                snapshot_bytes = ?5,
                snapshot_truncated = ?6,
                update_count = update_count + 1,
                resync_required = 0,
                updated_at_ms = ?7
             WHERE session_id = ?1 AND store_id = ?2",
            params![
                update.session_id,
                update.store_id,
                update.revision as i64,
                snapshot_json,
                snapshot_bytes,
                i64::from(snapshot_truncated),
                updated_at_ms
            ],
        )?;
    }

    for change in &update.changes {
        let previous_json = change
            .previous
            .as_ref()
            .and_then(|value| serde_json::to_string(value).ok());
        let current_json = change
            .value
            .as_ref()
            .and_then(|value| serde_json::to_string(value).ok());
        tx.execute(
            "INSERT INTO state_changes (
                session_id, store_id, revision, path, kind, previous_json,
                current_json, timestamp_ms, received_at_ms
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                update.session_id,
                update.store_id,
                update.revision as i64,
                change.path,
                change.kind.as_str(),
                previous_json,
                current_json,
                update.timestamp_ms.min(i64::MAX as u64) as i64,
                update.received_at_ms.min(i64::MAX as u64) as i64,
            ],
        )?;
    }

    let keep = config.max_state_changes_per_store as i64;
    tx.execute(
        "DELETE FROM state_changes
         WHERE session_id = ?1 AND store_id = ?2 AND id NOT IN (
            SELECT id FROM state_changes
            WHERE session_id = ?1 AND store_id = ?2
            ORDER BY id DESC LIMIT ?3
         )",
        params![update.session_id, update.store_id, keep],
    )?;
    let _ = snapshot_truncated;
    Ok(true)
}

const STORE_SUMMARY_SELECT: &str =
    "SELECT s.session_id, s.store_id, s.name, s.revision, s.editable,
            s.allowed_paths_json, s.update_count, s.snapshot_bytes,
            s.snapshot_truncated, s.resync_required, s.updated_at_ms,
            (SELECT COUNT(*) FROM state_changes c
             WHERE c.session_id = s.session_id AND c.store_id = s.store_id)
     FROM state_stores s";

fn parse_allowed_paths(raw: &str) -> Vec<String> {
    serde_json::from_str::<Vec<String>>(raw)
        .unwrap_or_default()
        .into_iter()
        .take(MAX_STATE_ALLOWED_PATHS)
        .map(|path| truncate_chars(&path, MAX_STATE_PATH_CHARS).0)
        .collect()
}

fn summary_from_row(row: &rusqlite::Row<'_>) -> Result<StateStoreSummary, rusqlite::Error> {
    let allowed_paths_json: String = row.get(5)?;
    Ok(StateStoreSummary {
        session_id: row.get(0)?,
        store_id: row.get(1)?,
        name: row.get(2)?,
        revision: row.get::<_, i64>(3)?.max(0) as u64,
        editable: row.get::<_, i64>(4)? != 0,
        allowed_paths: parse_allowed_paths(&allowed_paths_json),
        update_count: row.get::<_, i64>(6)?.max(0) as u64,
        snapshot_bytes: row.get::<_, i64>(7)?.max(0) as u64,
        snapshot_truncated: row.get::<_, i64>(8)? != 0,
        resync_required: row.get::<_, i64>(9)? != 0,
        updated_at_ms: row.get::<_, i64>(10)?.max(0) as u64,
        change_count: row.get::<_, i64>(11)?.max(0) as u64,
    })
}

pub(crate) fn list_state_stores(
    connection: &Connection,
    session_id: &str,
) -> Result<Vec<StateStoreSummary>, StorageError> {
    let exists: Option<i64> = connection
        .query_row(
            "SELECT 1 FROM sessions WHERE id = ?1",
            params![session_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|_| StorageError::ReadFailed)?;
    if exists.is_none() {
        return Err(StorageError::SessionNotFound);
    }
    let sql = format!(
        "{STORE_SUMMARY_SELECT} WHERE s.session_id = ?1
         ORDER BY s.name COLLATE NOCASE ASC, s.store_id ASC"
    );
    let mut statement = connection
        .prepare(&sql)
        .map_err(|_| StorageError::ReadFailed)?;
    let rows = statement
        .query_map(params![session_id], summary_from_row)
        .map_err(|_| StorageError::ReadFailed)?;
    let mut stores = Vec::new();
    for row in rows {
        stores.push(row.map_err(|_| StorageError::ReadFailed)?);
    }
    Ok(stores)
}

pub(crate) fn get_state_store_detail(
    connection: &Connection,
    session_id: &str,
    store_id: &str,
) -> Result<Option<StateStoreDetail>, StorageError> {
    let sql = "SELECT s.session_id, s.store_id, s.name, s.revision, s.editable,
                s.allowed_paths_json, s.update_count, s.snapshot_bytes,
                s.snapshot_truncated, s.resync_required, s.updated_at_ms,
                (SELECT COUNT(*) FROM state_changes c
                 WHERE c.session_id = s.session_id AND c.store_id = s.store_id),
                s.snapshot_json
         FROM state_stores s
         WHERE s.session_id = ?1 AND s.store_id = ?2";
    let row = connection
        .query_row(sql, params![session_id, store_id], |row| {
            let store = StateStoreSummary {
                session_id: row.get(0)?,
                store_id: row.get(1)?,
                name: row.get(2)?,
                revision: row.get::<_, i64>(3)?.max(0) as u64,
                editable: row.get::<_, i64>(4)? != 0,
                allowed_paths: parse_allowed_paths(&row.get::<_, String>(5)?),
                update_count: row.get::<_, i64>(6)?.max(0) as u64,
                snapshot_bytes: row.get::<_, i64>(7)?.max(0) as u64,
                snapshot_truncated: row.get::<_, i64>(8)? != 0,
                resync_required: row.get::<_, i64>(9)? != 0,
                updated_at_ms: row.get::<_, i64>(10)?.max(0) as u64,
                change_count: row.get::<_, i64>(11)?.max(0) as u64,
            };
            let snapshot_json: String = row.get(12)?;
            Ok((store, snapshot_json))
        })
        .optional()
        .map_err(|_| StorageError::ReadFailed)?;
    let Some((store, snapshot_json)) = row else {
        return Ok(None);
    };
    let snapshot: JsonValue = serde_json::from_str(&snapshot_json).unwrap_or(JsonValue::Null);
    let mut statement = connection
        .prepare(
            "SELECT revision, path, kind, previous_json, current_json, timestamp_ms, received_at_ms
             FROM state_changes
             WHERE session_id = ?1 AND store_id = ?2
             ORDER BY id DESC LIMIT ?3",
        )
        .map_err(|_| StorageError::ReadFailed)?;
    let rows = statement
        .query_map(
            params![session_id, store_id, STATE_RECENT_CHANGES_LIMIT as i64],
            |row| {
                let kind_raw: String = row.get(2)?;
                let previous_json: Option<String> = row.get(3)?;
                let current_json: Option<String> = row.get(4)?;
                Ok(StateChangeRecord {
                    revision: row.get::<_, i64>(0)?.max(0) as u64,
                    path: row.get(1)?,
                    kind: StateChangeKind::parse(&kind_raw).unwrap_or(StateChangeKind::Set),
                    previous: previous_json
                        .and_then(|raw| serde_json::from_str::<JsonValue>(&raw).ok()),
                    current: current_json
                        .and_then(|raw| serde_json::from_str::<JsonValue>(&raw).ok()),
                    timestamp_ms: row.get::<_, i64>(5)?.max(0) as u64,
                    received_at_ms: row.get::<_, i64>(6)?.max(0) as u64,
                })
            },
        )
        .map_err(|_| StorageError::ReadFailed)?;
    let mut changes = Vec::new();
    for row in rows {
        changes.push(row.map_err(|_| StorageError::ReadFailed)?);
    }
    Ok(Some(StateStoreDetail {
        store,
        snapshot,
        changes,
    }))
}

/// Imports one archived state store snapshot and its recent changes into a
/// freshly created session, re-applying redaction and bounds.
pub(crate) fn import_state_store_detail(
    connection: &mut Connection,
    config: &StorageConfig,
    session_id: &str,
    detail: &StateStoreDetail,
    secrets: &[&str],
) -> Result<bool, StorageError> {
    let store = &detail.store;
    let mut snapshot = CapturedStateEvent::Snapshot(CapturedStateSnapshot {
        event_id: format!("import-state-{}", store.store_id),
        session_id: session_id.to_string(),
        timestamp_ms: store.updated_at_ms.max(1),
        received_at_ms: store.updated_at_ms.max(1),
        store_id: store.store_id.clone(),
        name: store.name.clone(),
        revision: store.revision.max(1),
        snapshot: detail.snapshot.clone(),
        truncated: store.snapshot_truncated,
        editable: store.editable,
        allowed_paths: store.allowed_paths.clone(),
    });
    sanitize_captured_state_event(&mut snapshot, config, secrets);
    let applied = apply_state_events(connection, config, vec![snapshot])
        .map_err(|_| StorageError::WriteFailed)?;
    if applied == 0 {
        return Ok(false);
    }
    let keep = config.max_state_changes_per_store.max(1);
    let tx = connection
        .transaction()
        .map_err(|_| StorageError::WriteFailed)?;
    let mut changes: Vec<StateChangeRecord> = detail.changes.clone();
    if changes.len() > keep {
        changes = changes.split_off(changes.len() - keep);
    }
    for change in &changes {
        let mut update = CapturedStateUpdate {
            event_id: format!("import-state-change-{}", change.revision),
            session_id: session_id.to_string(),
            timestamp_ms: change.timestamp_ms.max(1),
            received_at_ms: change.received_at_ms.max(1),
            store_id: store.store_id.clone(),
            revision: change.revision.max(1),
            changes: vec![CapturedStateChange {
                path: change.path.clone(),
                kind: change.kind,
                previous: change.previous.clone(),
                value: change.current.clone(),
            }],
        };
        sanitize_captured_state_update(&mut update, config, secrets);
        let Some(sanitized) = update.changes.first() else {
            continue;
        };
        let previous_json = sanitized
            .previous
            .as_ref()
            .and_then(|value| serde_json::to_string(value).ok());
        let current_json = sanitized
            .value
            .as_ref()
            .and_then(|value| serde_json::to_string(value).ok());
        tx.execute(
            "INSERT INTO state_changes (
                session_id, store_id, revision, path, kind, previous_json,
                current_json, timestamp_ms, received_at_ms
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                session_id,
                store.store_id,
                change.revision.min(i64::MAX as u64) as i64,
                sanitized.path,
                sanitized.kind.as_str(),
                previous_json,
                current_json,
                change.timestamp_ms.min(i64::MAX as u64) as i64,
                change.received_at_ms.min(i64::MAX as u64) as i64,
            ],
        )
        .map_err(|_| StorageError::WriteFailed)?;
    }
    tx.execute(
        "DELETE FROM state_changes
         WHERE session_id = ?1 AND store_id = ?2 AND id NOT IN (
            SELECT id FROM state_changes
            WHERE session_id = ?1 AND store_id = ?2
            ORDER BY id DESC LIMIT ?3
         )",
        params![session_id, store.store_id, keep as i64],
    )
    .map_err(|_| StorageError::WriteFailed)?;
    tx.execute(
        "UPDATE state_stores SET update_count = ?3, resync_required = 0
         WHERE session_id = ?1 AND store_id = ?2",
        params![
            session_id,
            store.store_id,
            store.update_count.max(1).min(i64::MAX as u64) as i64,
        ],
    )
    .map_err(|_| StorageError::WriteFailed)?;
    tx.commit().map_err(|_| StorageError::WriteFailed)?;
    Ok(true)
}
