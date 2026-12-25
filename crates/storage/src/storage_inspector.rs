//! Captured storage provider metadata and lazily fetched key/value inspection.
//!
//! SDK adapters redact and bound values before transmission; this module
//! applies a second redaction pass, bounds captured rows, persists provider
//! metadata plus listed/fetched keys, and scopes every query by session and
//! provider. SecureStore and unrelated storage instances are never touched.

use reactocrown_protocol::{
    StorageKeyRow, StorageListPage, StorageProviderPayload, StorageUnsupportedReason,
    StorageValueDetail, StorageValueType, MAX_STORAGE_ALLOWED_KEYS, MAX_STORAGE_KEY_CHARS,
    MAX_STORAGE_PAGE_LIMIT, MAX_STORAGE_PREVIEW_CHARS, MAX_STORAGE_PROVIDER_NAME_CHARS,
    MAX_STORAGE_SEARCH_CHARS, MAX_STORAGE_VALUE_ITEMS, MAX_STORAGE_VALUE_STRING_CHARS,
};
use rusqlite::{params, params_from_iter, types::Value as SqlValue, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value as JsonValue;

use crate::redaction::{is_sensitive_key, redact_json_value, redact_text_for_mode, REDACTED};
use crate::{
    get_session_summary, now_ms, truncate_chars, LogSessionSummary, StorageConfig, StorageError,
};

pub const MAX_STORAGE_VALUE_BYTES: usize = 48 * 1024;
pub const DEFAULT_MAX_STORAGE_VALUE_BYTES: usize = 32 * 1024;
pub const DEFAULT_MAX_STORAGE_KEYS_PER_PROVIDER: usize = 5000;
pub const DEFAULT_MAX_STORAGE_PROVIDERS_PER_SESSION: usize = 16;
pub const DEFAULT_MAX_STORAGE_EXPORT_KEYS: usize = 2000;
pub const DEFAULT_STORAGE_KEY_PAGE_LIMIT: u32 = 25;
pub const MAX_STORAGE_KEY_PAGE_LIMIT: u32 = MAX_STORAGE_PAGE_LIMIT as u32;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapturedStorageProvider {
    pub event_id: String,
    pub session_id: String,
    pub timestamp_ms: u64,
    pub received_at_ms: u64,
    pub provider_id: String,
    pub name: String,
    pub adapter: String,
    pub readable_types: Vec<String>,
    pub writable_types: Vec<String>,
    pub mutations_enabled: bool,
    pub allowed_keys: Vec<String>,
    pub can_add: bool,
    pub can_edit: bool,
    pub can_delete: bool,
    pub can_clear: bool,
}

impl CapturedStorageProvider {
    pub fn from_payload(
        event_id: String,
        session_id: String,
        timestamp_ms: u64,
        received_at_ms: u64,
        payload: &StorageProviderPayload,
    ) -> Self {
        Self {
            event_id,
            session_id,
            timestamp_ms,
            received_at_ms,
            provider_id: payload.provider_id.clone(),
            name: payload.name.clone(),
            adapter: payload.adapter.as_str().to_string(),
            readable_types: payload
                .readable_types
                .iter()
                .map(|item| item.as_str().to_string())
                .collect(),
            writable_types: payload
                .writable_types
                .iter()
                .map(|item| item.as_str().to_string())
                .collect(),
            mutations_enabled: payload.mutations_enabled,
            allowed_keys: payload.allowed_keys.clone(),
            can_add: payload.can_add,
            can_edit: payload.can_edit,
            can_delete: payload.can_delete,
            can_clear: payload.can_clear,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageProviderSummary {
    pub session_id: String,
    pub provider_id: String,
    pub name: String,
    pub adapter: String,
    pub readable_types: Vec<String>,
    pub writable_types: Vec<String>,
    pub mutations_enabled: bool,
    pub allowed_keys: Vec<String>,
    pub can_add: bool,
    pub can_edit: bool,
    pub can_delete: bool,
    pub can_clear: bool,
    pub total_keys: u64,
    pub captured_keys: u64,
    pub keys_truncated: bool,
    pub refreshed_at_ms: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageKeyQuery {
    pub session_id: String,
    pub provider_id: String,
    #[serde(default)]
    pub search: Option<String>,
    #[serde(default)]
    pub offset: Option<u32>,
    #[serde(default)]
    pub limit: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredStorageKeyRow {
    pub key: String,
    #[serde(rename = "type")]
    pub value_type: String,
    pub size_bytes: u64,
    pub preview: String,
    pub masked: bool,
    pub truncated: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unsupported_reason: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageKeyPage {
    pub session_id: String,
    pub provider_id: String,
    pub keys: Vec<StoredStorageKeyRow>,
    pub total_keys: u64,
    pub captured_keys: u64,
    pub matched_keys: u64,
    pub has_more: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub next_offset: Option<u32>,
    pub keys_truncated: bool,
    pub refreshed_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageKeyDetail {
    #[serde(flatten)]
    pub row: StoredStorageKeyRow,
    pub value: Option<JsonValue>,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageProviderExport {
    #[serde(flatten)]
    pub provider: StorageProviderSummary,
    pub keys: Vec<StorageKeyDetail>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageExportDocument {
    pub format: &'static str,
    pub exported_at_ms: u64,
    pub truncated: bool,
    pub session: LogSessionSummary,
    pub providers: Vec<StorageProviderExport>,
}

pub fn sanitize_captured_storage_provider(
    provider: &mut CapturedStorageProvider,
    config: &StorageConfig,
    secrets: &[&str],
) {
    let reveal = config.reveal_sensitive_values;
    let (name, _) = truncate_chars(
        &redact_text_for_mode(&provider.name, secrets, &[], reveal),
        MAX_STORAGE_PROVIDER_NAME_CHARS,
    );
    provider.name = if name.trim().is_empty() {
        "Storage provider".to_string()
    } else {
        name
    };
    provider.readable_types = sanitize_type_list(&provider.readable_types, true);
    provider.writable_types = sanitize_type_list(&provider.writable_types, false);
    if !provider.mutations_enabled {
        provider.allowed_keys.clear();
        provider.can_add = false;
        provider.can_edit = false;
        provider.can_delete = false;
        provider.can_clear = false;
    }
    provider.allowed_keys = provider
        .allowed_keys
        .iter()
        .take(MAX_STORAGE_ALLOWED_KEYS)
        .filter_map(|key| sanitize_key(key, secrets, reveal))
        .collect();
    if (provider.can_add || provider.can_edit || provider.can_delete)
        && provider.allowed_keys.is_empty()
    {
        provider.can_add = false;
        provider.can_edit = false;
        provider.can_delete = false;
    }
    if (provider.can_add || provider.can_edit) && provider.writable_types.is_empty() {
        provider.can_add = false;
        provider.can_edit = false;
    }
    provider.mutations_enabled =
        provider.can_add || provider.can_edit || provider.can_delete || provider.can_clear;
}

fn sanitize_type_list(values: &[String], readable: bool) -> Vec<String> {
    let mut result = Vec::new();
    for value in values {
        let parsed = StorageValueType::parse(value);
        let valid = match parsed {
            Some(StorageValueType::Unsupported) | None => false,
            Some(_) if readable => true,
            Some(StorageValueType::Buffer) if !readable => false,
            Some(_) => true,
        };
        if valid && !result.contains(value) && result.len() < 4 {
            result.push(value.clone());
        }
    }
    result
}

fn has_control(value: &str) -> bool {
    value.chars().any(char::is_control)
}

fn sanitize_key(key: &str, secrets: &[&str], reveal_sensitive_values: bool) -> Option<String> {
    let cleaned = redact_text_for_mode(key, secrets, &[], reveal_sensitive_values);
    let (bounded, _) = truncate_chars(&cleaned, MAX_STORAGE_KEY_CHARS);
    if bounded.is_empty() || has_control(&bounded) {
        None
    } else {
        Some(bounded)
    }
}

/// Sensitive key detection uses exact normalized names plus camel/snake segments.
pub fn storage_key_is_sensitive(key: &str) -> bool {
    if is_sensitive_key(key) {
        return true;
    }
    let mut segments: Vec<String> = Vec::new();
    let mut current = String::new();
    for ch in key.chars() {
        if ch.is_ascii_alphanumeric() {
            if ch.is_ascii_uppercase() && !current.is_empty() {
                segments.push(std::mem::take(&mut current));
            }
            current.push(ch);
        } else if !current.is_empty() {
            segments.push(std::mem::take(&mut current));
        }
    }
    if !current.is_empty() {
        segments.push(current);
    }
    segments.iter().any(|segment| is_sensitive_key(segment))
}

fn sanitize_storage_row(
    row: &StorageKeyRow,
    secrets: &[&str],
    max_preview_chars: usize,
    reveal_sensitive_values: bool,
) -> Option<StorageKeyRow> {
    let key = sanitize_key(&row.key, secrets, reveal_sensitive_values)?;
    let sensitive = row.masked || (!reveal_sensitive_values && storage_key_is_sensitive(&key));
    let mut value_type = row.value_type.as_str().to_string();
    let mut unsupported_reason = row
        .unsupported_reason
        .map(|reason| reason.as_str().to_string());
    if value_type == "unsupported" {
        if unsupported_reason.is_none() {
            unsupported_reason = Some("unsupported_type".to_string());
        }
    } else {
        unsupported_reason = None;
    }
    if value_type == "buffer" {
        value_type = "buffer".to_string();
    }
    let preview_limit = max_preview_chars.clamp(1, MAX_STORAGE_PREVIEW_CHARS);
    let raw_preview = row.preview.clone();
    let preview = if sensitive {
        REDACTED.to_string()
    } else {
        let single_line: String = raw_preview
            .chars()
            .map(|ch| if ch.is_control() { ' ' } else { ch })
            .collect();
        let (bounded, _) = truncate_chars(&single_line, preview_limit);
        redact_text_for_mode(&bounded, secrets, &[], reveal_sensitive_values)
    };
    Some(StorageKeyRow {
        key,
        value_type: match value_type.as_str() {
            "string" => StorageValueType::String,
            "number" => StorageValueType::Number,
            "boolean" => StorageValueType::Boolean,
            "buffer" => StorageValueType::Buffer,
            _ => StorageValueType::Unsupported,
        },
        size_bytes: row.size_bytes.min(1_000_000_000),
        preview,
        masked: sensitive,
        truncated: row.truncated,
        unsupported_reason: unsupported_reason
            .and_then(|value| StorageUnsupportedReason::parse(&value)),
    })
}

fn redact_value_strings(value: &mut JsonValue, secrets: &[&str], reveal_sensitive_values: bool) {
    match value {
        JsonValue::String(text) => {
            let cleaned = redact_text_for_mode(text, secrets, &[], reveal_sensitive_values);
            let (bounded, _) = truncate_chars(&cleaned, MAX_STORAGE_VALUE_STRING_CHARS);
            *text = bounded;
        }
        JsonValue::Array(items) => {
            items.truncate(MAX_STORAGE_VALUE_ITEMS);
            for item in items {
                redact_value_strings(item, secrets, reveal_sensitive_values);
            }
        }
        JsonValue::Object(map) => {
            let keys: Vec<String> = map.keys().take(MAX_STORAGE_VALUE_ITEMS).cloned().collect();
            for key in keys {
                if !reveal_sensitive_values && is_sensitive_key(&key) {
                    map.insert(key, JsonValue::String(REDACTED.to_string()));
                    continue;
                }
                let Some(mut item) = map.remove(&key) else {
                    continue;
                };
                redact_value_strings(&mut item, secrets, reveal_sensitive_values);
                let safe_key = crate::redaction::redact_text_for_mode(
                    &key,
                    secrets,
                    &[],
                    reveal_sensitive_values,
                );
                map.entry(safe_key).or_insert(item);
            }
        }
        _ => {}
    }
}

fn sanitize_storage_value(
    mut value: JsonValue,
    secrets: &[&str],
    max_bytes: usize,
    reveal_sensitive_values: bool,
) -> (JsonValue, bool) {
    if !reveal_sensitive_values {
        redact_json_value(&mut value);
    }
    redact_value_strings(&mut value, secrets, reveal_sensitive_values);
    let size = serde_json::to_vec(&value)
        .map(|bytes| bytes.len())
        .unwrap_or(usize::MAX);
    if size > max_bytes {
        (
            JsonValue::String(format!(
                "[Storage value truncated: exceeded {max_bytes} bytes]"
            )),
            true,
        )
    } else {
        (value, false)
    }
}

fn row_from_protocol(
    row: &StorageKeyRow,
    secrets: &[&str],
    config: &StorageConfig,
) -> Option<StorageKeyRow> {
    sanitize_storage_row(
        row,
        secrets,
        config.max_storage_preview_chars,
        config.reveal_sensitive_values,
    )
}

fn escape_like(search: &str) -> String {
    let mut pattern = String::with_capacity(search.len() + 2);
    pattern.push('%');
    for ch in search.chars() {
        match ch {
            '%' | '_' | '\\' => {
                pattern.push('\\');
                pattern.push(ch);
            }
            _ => pattern.push(ch),
        }
    }
    pattern.push('%');
    pattern
}

pub(crate) fn list_storage_providers(
    connection: &Connection,
    session_id: &str,
) -> Result<Vec<StorageProviderSummary>, StorageError> {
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
    let mut statement = connection
        .prepare(
            "SELECT p.session_id, p.provider_id, p.name, p.adapter,
                    p.readable_types_json, p.writable_types_json, p.mutations_enabled,
                    p.allowed_keys_json, p.can_add, p.can_edit, p.can_delete, p.can_clear,
                    p.total_keys, p.keys_truncated, p.refreshed_at_ms, p.updated_at_ms,
                    (SELECT COUNT(*) FROM storage_keys k
                     WHERE k.session_id = p.session_id AND k.provider_id = p.provider_id)
             FROM storage_providers p
             WHERE p.session_id = ?1
             ORDER BY p.name COLLATE NOCASE ASC, p.provider_id ASC",
        )
        .map_err(|_| StorageError::ReadFailed)?;
    let rows = statement
        .query_map(params![session_id], |row| {
            let readable_json: String = row.get(4)?;
            let writable_json: String = row.get(5)?;
            let allowed_json: String = row.get(7)?;
            Ok(StorageProviderSummary {
                session_id: row.get(0)?,
                provider_id: row.get(1)?,
                name: row.get(2)?,
                adapter: row.get(3)?,
                readable_types: serde_json::from_str(&readable_json).unwrap_or_default(),
                writable_types: serde_json::from_str(&writable_json).unwrap_or_default(),
                mutations_enabled: row.get::<_, i64>(6)? != 0,
                allowed_keys: serde_json::from_str(&allowed_json).unwrap_or_default(),
                can_add: row.get::<_, i64>(8)? != 0,
                can_edit: row.get::<_, i64>(9)? != 0,
                can_delete: row.get::<_, i64>(10)? != 0,
                can_clear: row.get::<_, i64>(11)? != 0,
                total_keys: row.get::<_, i64>(12)?.max(0) as u64,
                keys_truncated: row.get::<_, i64>(13)? != 0,
                refreshed_at_ms: row.get::<_, i64>(14)?.max(0) as u64,
                updated_at_ms: row.get::<_, i64>(15)?.max(0) as u64,
                captured_keys: row.get::<_, i64>(16)?.max(0) as u64,
            })
        })
        .map_err(|_| StorageError::ReadFailed)?;
    let mut providers = Vec::new();
    for row in rows {
        providers.push(row.map_err(|_| StorageError::ReadFailed)?);
    }
    Ok(providers)
}

pub(crate) fn apply_storage_provider(
    connection: &mut Connection,
    config: &StorageConfig,
    provider: &CapturedStorageProvider,
) -> Result<bool, rusqlite::Error> {
    let transaction = connection.transaction()?;
    let existing: Option<i64> = transaction
        .query_row(
            "SELECT 1 FROM storage_providers WHERE session_id = ?1 AND provider_id = ?2",
            params![provider.session_id, provider.provider_id],
            |row| row.get(0),
        )
        .optional()?;
    if existing.is_none() {
        let count: i64 = transaction.query_row(
            "SELECT COUNT(*) FROM storage_providers WHERE session_id = ?1",
            params![provider.session_id],
            |row| row.get(0),
        )?;
        if count.max(0) as usize >= config.max_storage_providers_per_session {
            return Ok(false);
        }
    }
    let readable_json =
        serde_json::to_string(&provider.readable_types).unwrap_or_else(|_| "[]".to_string());
    let writable_json =
        serde_json::to_string(&provider.writable_types).unwrap_or_else(|_| "[]".to_string());
    let allowed_json =
        serde_json::to_string(&provider.allowed_keys).unwrap_or_else(|_| "[]".to_string());
    let updated_at_ms = provider.received_at_ms.max(1) as i64;
    transaction.execute(
        "INSERT INTO storage_providers (
            session_id, provider_id, name, adapter, readable_types_json, writable_types_json,
            mutations_enabled, allowed_keys_json, can_add, can_edit, can_delete, can_clear,
            total_keys, keys_truncated, refreshed_at_ms, updated_at_ms
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 0, 0, 0, ?13)
         ON CONFLICT(session_id, provider_id) DO UPDATE SET
            name = excluded.name,
            adapter = excluded.adapter,
            readable_types_json = excluded.readable_types_json,
            writable_types_json = excluded.writable_types_json,
            mutations_enabled = excluded.mutations_enabled,
            allowed_keys_json = excluded.allowed_keys_json,
            can_add = excluded.can_add,
            can_edit = excluded.can_edit,
            can_delete = excluded.can_delete,
            can_clear = excluded.can_clear,
            updated_at_ms = excluded.updated_at_ms",
        params![
            provider.session_id,
            provider.provider_id,
            provider.name,
            provider.adapter,
            readable_json,
            writable_json,
            i64::from(provider.mutations_enabled),
            allowed_json,
            i64::from(provider.can_add),
            i64::from(provider.can_edit),
            i64::from(provider.can_delete),
            i64::from(provider.can_clear),
            updated_at_ms,
        ],
    )?;
    transaction.commit()?;
    Ok(true)
}

pub(crate) fn apply_storage_list_page(
    connection: &mut Connection,
    config: &StorageConfig,
    session_id: &str,
    page: &StorageListPage,
    received_at_ms: u64,
    secrets: &[&str],
) -> Result<bool, StorageError> {
    let mut sanitized_rows: Vec<(StorageKeyRow, Option<JsonValue>)> = Vec::new();
    for row in &page.keys {
        if let Some(clean) = row_from_protocol(row, secrets, config) {
            sanitized_rows.push((clean, None));
        }
    }
    let transaction = connection
        .transaction()
        .map_err(|_| StorageError::WriteFailed)?;
    let provider_exists: Option<i64> = transaction
        .query_row(
            "SELECT 1 FROM storage_providers WHERE session_id = ?1 AND provider_id = ?2",
            params![session_id, page.provider_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|_| StorageError::ReadFailed)?;
    if provider_exists.is_none() {
        return Ok(false);
    }
    let received_at = received_at_ms.max(1) as i64;
    for (row, _) in &sanitized_rows {
        transaction
            .execute(
                "INSERT INTO storage_keys (
                    session_id, provider_id, storage_key, value_type, size_bytes, preview,
                    masked, truncated, unsupported_reason, value_json, updated_at_ms
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, NULL, ?10)
                 ON CONFLICT(session_id, provider_id, storage_key) DO UPDATE SET
                    value_type = excluded.value_type,
                    size_bytes = excluded.size_bytes,
                    preview = excluded.preview,
                    masked = excluded.masked,
                    truncated = excluded.truncated,
                    unsupported_reason = excluded.unsupported_reason,
                    value_json = CASE
                        WHEN storage_keys.value_type = excluded.value_type
                         AND storage_keys.size_bytes = excluded.size_bytes
                         AND storage_keys.masked = excluded.masked
                        THEN storage_keys.value_json
                        ELSE NULL
                    END,
                    updated_at_ms = excluded.updated_at_ms",
                params![
                    session_id,
                    page.provider_id,
                    row.key,
                    row.value_type.as_str(),
                    row.size_bytes.min(1_000_000_000) as i64,
                    row.preview,
                    i64::from(row.masked),
                    i64::from(row.truncated),
                    row.unsupported_reason.map(|reason| reason.as_str()),
                    received_at,
                ],
            )
            .map_err(|_| StorageError::WriteFailed)?;
    }
    transaction
        .execute(
            "UPDATE storage_providers SET
                total_keys = ?3,
                keys_truncated = ?4,
                refreshed_at_ms = ?5,
                updated_at_ms = ?6
             WHERE session_id = ?1 AND provider_id = ?2",
            params![
                session_id,
                page.provider_id,
                page.total_keys.min(1_000_000_000) as i64,
                i64::from(page.keys_truncated),
                page.refreshed_at_ms.min(i64::MAX as u64) as i64,
                received_at,
            ],
        )
        .map_err(|_| StorageError::WriteFailed)?;
    prune_storage_keys(&transaction, config, session_id, &page.provider_id)
        .map_err(|_| StorageError::WriteFailed)?;
    transaction
        .commit()
        .map_err(|_| StorageError::WriteFailed)?;
    Ok(true)
}

fn prune_storage_keys(
    transaction: &rusqlite::Transaction<'_>,
    config: &StorageConfig,
    session_id: &str,
    provider_id: &str,
) -> Result<(), rusqlite::Error> {
    let count: i64 = transaction.query_row(
        "SELECT COUNT(*) FROM storage_keys WHERE session_id = ?1 AND provider_id = ?2",
        params![session_id, provider_id],
        |row| row.get(0),
    )?;
    let overflow = count - config.max_storage_keys_per_provider as i64;
    if overflow > 0 {
        transaction.execute(
            "DELETE FROM storage_keys WHERE rowid IN (
                SELECT rowid FROM storage_keys
                WHERE session_id = ?1 AND provider_id = ?2
                ORDER BY updated_at_ms ASC, storage_key ASC
                LIMIT ?3
             )",
            params![session_id, provider_id, overflow],
        )?;
    }
    Ok(())
}

pub(crate) fn apply_storage_value_detail(
    connection: &mut Connection,
    config: &StorageConfig,
    session_id: &str,
    provider_id: &str,
    detail: &StorageValueDetail,
    received_at_ms: u64,
    secrets: &[&str],
) -> Result<bool, StorageError> {
    let raw_row = StorageKeyRow {
        key: detail.key.clone(),
        value_type: detail.value_type,
        size_bytes: detail.size_bytes,
        preview: detail.preview.clone(),
        masked: detail.masked,
        truncated: detail.truncated,
        unsupported_reason: detail.unsupported_reason,
    };
    let Some(mut row) = row_from_protocol(&raw_row, secrets, config) else {
        return Err(StorageError::InvalidQuery);
    };
    let value = if row.masked {
        JsonValue::String(REDACTED.to_string())
    } else {
        let (sanitized, truncated) = sanitize_storage_value(
            detail.value.clone(),
            secrets,
            config.max_storage_value_bytes,
            config.reveal_sensitive_values,
        );
        if truncated {
            row.truncated = true;
        }
        sanitized
    };
    let value_json = serde_json::to_string(&value).map_err(|_| StorageError::WriteFailed)?;
    let transaction = connection
        .transaction()
        .map_err(|_| StorageError::WriteFailed)?;
    let provider_exists: Option<i64> = transaction
        .query_row(
            "SELECT 1 FROM storage_providers WHERE session_id = ?1 AND provider_id = ?2",
            params![session_id, provider_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|_| StorageError::ReadFailed)?;
    if provider_exists.is_none() {
        return Ok(false);
    }
    let updated_at = received_at_ms.max(1) as i64;
    transaction
        .execute(
            "INSERT INTO storage_keys (
                session_id, provider_id, storage_key, value_type, size_bytes, preview,
                masked, truncated, unsupported_reason, value_json, updated_at_ms
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
             ON CONFLICT(session_id, provider_id, storage_key) DO UPDATE SET
                value_type = excluded.value_type,
                size_bytes = excluded.size_bytes,
                preview = excluded.preview,
                masked = excluded.masked,
                truncated = excluded.truncated,
                unsupported_reason = excluded.unsupported_reason,
                value_json = excluded.value_json,
                updated_at_ms = excluded.updated_at_ms",
            params![
                session_id,
                provider_id,
                row.key,
                row.value_type.as_str(),
                row.size_bytes.min(1_000_000_000) as i64,
                row.preview,
                i64::from(row.masked),
                i64::from(row.truncated),
                row.unsupported_reason.map(|reason| reason.as_str()),
                value_json,
                updated_at,
            ],
        )
        .map_err(|_| StorageError::WriteFailed)?;
    prune_storage_keys(&transaction, config, session_id, provider_id)
        .map_err(|_| StorageError::WriteFailed)?;
    transaction
        .commit()
        .map_err(|_| StorageError::WriteFailed)?;
    Ok(true)
}

pub(crate) fn delete_storage_key(
    connection: &Connection,
    session_id: &str,
    provider_id: &str,
    key: &str,
) -> Result<bool, StorageError> {
    let deleted = connection
        .execute(
            "DELETE FROM storage_keys
             WHERE session_id = ?1 AND provider_id = ?2 AND storage_key = ?3",
            params![session_id, provider_id, key],
        )
        .map_err(|_| StorageError::WriteFailed)?;
    Ok(deleted > 0)
}

pub(crate) fn clear_storage_provider_keys(
    connection: &Connection,
    session_id: &str,
    provider_id: &str,
    updated_at_ms: u64,
) -> Result<u64, StorageError> {
    let transaction = connection
        .unchecked_transaction()
        .map_err(|_| StorageError::WriteFailed)?;
    let cleared = transaction
        .execute(
            "DELETE FROM storage_keys WHERE session_id = ?1 AND provider_id = ?2",
            params![session_id, provider_id],
        )
        .map_err(|_| StorageError::WriteFailed)? as u64;
    transaction
        .execute(
            "UPDATE storage_providers SET
                total_keys = 0,
                keys_truncated = 0,
                refreshed_at_ms = ?3,
                updated_at_ms = ?3
             WHERE session_id = ?1 AND provider_id = ?2",
            params![
                session_id,
                provider_id,
                updated_at_ms.max(1).min(i64::MAX as u64) as i64
            ],
        )
        .map_err(|_| StorageError::WriteFailed)?;
    transaction
        .commit()
        .map_err(|_| StorageError::WriteFailed)?;
    Ok(cleared)
}

const STORED_ROW_SELECT: &str = "storage_key, value_type, size_bytes, preview, masked, truncated,
    unsupported_reason";

fn stored_row_from_db(
    row: &rusqlite::Row<'_>,
    offset: usize,
) -> Result<StoredStorageKeyRow, rusqlite::Error> {
    Ok(StoredStorageKeyRow {
        key: row.get(offset)?,
        value_type: row.get(offset + 1)?,
        size_bytes: row.get::<_, i64>(offset + 2)?.max(0) as u64,
        preview: row.get(offset + 3)?,
        masked: row.get::<_, i64>(offset + 4)? != 0,
        truncated: row.get::<_, i64>(offset + 5)? != 0,
        unsupported_reason: row.get(offset + 6)?,
    })
}

struct ProviderListState {
    total_keys: u64,
    keys_truncated: bool,
    refreshed_at_ms: u64,
}

fn provider_list_state(
    connection: &Connection,
    session_id: &str,
    provider_id: &str,
) -> Result<Option<ProviderListState>, StorageError> {
    connection
        .query_row(
            "SELECT total_keys, keys_truncated, refreshed_at_ms FROM storage_providers
             WHERE session_id = ?1 AND provider_id = ?2",
            params![session_id, provider_id],
            |row| {
                Ok(ProviderListState {
                    total_keys: row.get::<_, i64>(0)?.max(0) as u64,
                    keys_truncated: row.get::<_, i64>(1)? != 0,
                    refreshed_at_ms: row.get::<_, i64>(2)?.max(0) as u64,
                })
            },
        )
        .optional()
        .map_err(|_| StorageError::ReadFailed)
}

pub(crate) fn query_storage_keys(
    connection: &Connection,
    query: &StorageKeyQuery,
) -> Result<Option<StorageKeyPage>, StorageError> {
    let Some(state) = provider_list_state(connection, &query.session_id, &query.provider_id)?
    else {
        return Ok(None);
    };
    let search = query
        .search
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(|value| truncate_chars(value, MAX_STORAGE_SEARCH_CHARS).0);
    let limit = query
        .limit
        .unwrap_or(DEFAULT_STORAGE_KEY_PAGE_LIMIT)
        .clamp(1, MAX_STORAGE_KEY_PAGE_LIMIT) as i64;
    let offset = i64::from(query.offset.unwrap_or(0).min(1_000_000));
    let mut base_clause = String::from("session_id = ?1 AND provider_id = ?2");
    let mut base_params: Vec<SqlValue> = vec![
        SqlValue::Text(query.session_id.clone()),
        SqlValue::Text(query.provider_id.clone()),
    ];
    if let Some(search) = search {
        let pattern = escape_like(&search);
        base_clause.push_str(" AND storage_key LIKE ?3 ESCAPE '\\'");
        base_params.push(SqlValue::Text(pattern));
    }
    let matched_keys: u64 = {
        let sql = format!("SELECT COUNT(*) FROM storage_keys WHERE {base_clause}");
        connection
            .query_row(&sql, params_from_iter(base_params.iter()), |row| {
                row.get::<_, i64>(0)
            })
            .map_err(|_| StorageError::ReadFailed)?
            .max(0) as u64
    };
    let captured_keys: u64 = {
        let sql = "SELECT COUNT(*) FROM storage_keys WHERE session_id = ?1 AND provider_id = ?2";
        connection
            .query_row(sql, params![query.session_id, query.provider_id], |row| {
                row.get::<_, i64>(0)
            })
            .map_err(|_| StorageError::ReadFailed)?
            .max(0) as u64
    };
    let sql = format!(
        "SELECT {STORED_ROW_SELECT}
         FROM storage_keys WHERE {base_clause}
         ORDER BY storage_key COLLATE NOCASE ASC, storage_key ASC
         LIMIT ?{} OFFSET ?{}",
        base_params.len() + 1,
        base_params.len() + 2
    );
    let mut params_with_page = base_params.clone();
    params_with_page.push(SqlValue::Integer(limit + 1));
    params_with_page.push(SqlValue::Integer(offset));
    let mut statement = connection
        .prepare(&sql)
        .map_err(|_| StorageError::ReadFailed)?;
    let rows = statement
        .query_map(params_from_iter(params_with_page.iter()), |row| {
            stored_row_from_db(row, 0)
        })
        .map_err(|_| StorageError::ReadFailed)?;
    let mut keys = Vec::new();
    for row in rows {
        keys.push(row.map_err(|_| StorageError::ReadFailed)?);
    }
    let has_more = keys.len() as i64 > limit;
    if has_more {
        keys.truncate(limit as usize);
    }
    let next_offset = if has_more {
        Some((offset as usize + keys.len()) as u32)
    } else {
        None
    };
    Ok(Some(StorageKeyPage {
        session_id: query.session_id.clone(),
        provider_id: query.provider_id.clone(),
        keys,
        total_keys: state.total_keys,
        captured_keys,
        matched_keys,
        has_more,
        next_offset,
        keys_truncated: state.keys_truncated,
        refreshed_at_ms: state.refreshed_at_ms,
    }))
}

pub(crate) fn get_storage_key_detail(
    connection: &Connection,
    config: &StorageConfig,
    session_id: &str,
    provider_id: &str,
    key: &str,
) -> Result<Option<StorageKeyDetail>, StorageError> {
    let row = connection
        .query_row(
            "SELECT storage_key, value_type, size_bytes, preview, masked, truncated,
                    unsupported_reason, value_json, updated_at_ms
             FROM storage_keys
             WHERE session_id = ?1 AND provider_id = ?2 AND storage_key = ?3",
            params![session_id, provider_id, key],
            |row| {
                let mut stored = stored_row_from_db(row, 0)?;
                let value_json: Option<String> = row.get(7)?;
                let updated_at_ms = row.get::<_, i64>(8)?.max(0) as u64;
                let masked = stored.masked;
                let value = if masked {
                    Some(JsonValue::String(REDACTED.to_string()))
                } else {
                    value_json
                        .as_deref()
                        .and_then(|raw| serde_json::from_str::<JsonValue>(raw).ok())
                };
                if let Some(parsed) = &value {
                    if !masked {
                        let (sanitized, truncated) = sanitize_storage_value(
                            parsed.clone(),
                            &[],
                            config.max_storage_value_bytes,
                            config.reveal_sensitive_values,
                        );
                        if truncated {
                            stored.truncated = true;
                        }
                        return Ok(Some(StorageKeyDetail {
                            row: stored,
                            value: Some(sanitized),
                            updated_at_ms,
                        }));
                    }
                }
                Ok(Some(StorageKeyDetail {
                    row: stored,
                    value,
                    updated_at_ms,
                }))
            },
        )
        .optional()
        .map_err(|_| StorageError::ReadFailed)?
        .flatten();
    Ok(row)
}

pub(crate) fn export_session_storage(
    connection: &Connection,
    config: &StorageConfig,
    session_id: &str,
) -> Result<StorageExportDocument, StorageError> {
    let session =
        get_session_summary(connection, session_id)?.ok_or(StorageError::SessionNotFound)?;
    let providers = list_storage_providers(connection, session_id)?;
    let mut remaining = config.max_storage_export_keys;
    let mut truncated = false;
    let mut exported_providers = Vec::new();
    for provider in providers {
        let keys = if remaining == 0 {
            if provider.captured_keys > 0 {
                truncated = true;
            }
            Vec::new()
        } else {
            let query_limit = remaining.min(500) as i64;
            let mut statement = connection
                .prepare(
                    "SELECT storage_key, value_type, size_bytes, preview, masked, truncated,
                            unsupported_reason, value_json, updated_at_ms
                     FROM storage_keys
                     WHERE session_id = ?1 AND provider_id = ?2
                     ORDER BY storage_key COLLATE NOCASE ASC, storage_key ASC
                     LIMIT ?3",
                )
                .map_err(|_| StorageError::ReadFailed)?;
            let rows = statement
                .query_map(
                    params![session_id, provider.provider_id, query_limit + 1],
                    |row| {
                        let stored = stored_row_from_db(row, 0)?;
                        let value_json: Option<String> = row.get(7)?;
                        let updated_at_ms = row.get::<_, i64>(8)?.max(0) as u64;
                        Ok((stored, value_json, updated_at_ms))
                    },
                )
                .map_err(|_| StorageError::ReadFailed)?;
            let mut collected = Vec::new();
            for row in rows {
                collected.push(row.map_err(|_| StorageError::ReadFailed)?);
            }
            let has_more = collected.len() as i64 > query_limit;
            if has_more {
                collected.truncate(query_limit as usize);
                truncated = true;
            }
            let mut details = Vec::new();
            for (stored, value_json, updated_at_ms) in collected {
                let value = if stored.masked {
                    Some(JsonValue::String(REDACTED.to_string()))
                } else {
                    value_json
                        .as_deref()
                        .and_then(|raw| serde_json::from_str::<JsonValue>(raw).ok())
                };
                remaining = remaining.saturating_sub(1);
                details.push(StorageKeyDetail {
                    row: stored,
                    value,
                    updated_at_ms,
                });
            }
            for detail in &mut details {
                let row = &mut detail.row;
                row.key = crate::redaction::redact_text(&row.key, &[]);
                let sensitive = row.masked || storage_key_is_sensitive(&row.key);
                if sensitive {
                    row.masked = true;
                    row.preview = REDACTED.to_string();
                    detail.value = Some(JsonValue::String(REDACTED.to_string()));
                } else {
                    row.preview = crate::redaction::redact_text(&row.preview, &[]);
                    if let Some(value) = &mut detail.value {
                        redact_json_value(value);
                        redact_value_strings(value, &[], false);
                    }
                }
            }
            details
        };
        exported_providers.push(StorageProviderExport { provider, keys });
    }
    for exported in &mut exported_providers {
        exported.provider.name = crate::redaction::redact_text(&exported.provider.name, &[]);
        for key in &mut exported.provider.allowed_keys {
            *key = crate::redaction::redact_text(key, &[]);
        }
    }
    Ok(StorageExportDocument {
        format: "reactocrown.storage.v1",
        exported_at_ms: now_ms(),
        truncated,
        session,
        providers: exported_providers,
    })
}
