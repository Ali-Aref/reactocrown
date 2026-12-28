//! Session library metadata, naming, deletion, disk usage, retention limits and
//! bounded indexed search over captured logs and network metadata.
//!
//! The session library never loads payload bodies; it reads only summary
//! columns plus computed byte estimates. Logs/Network search uses the FTS5
//! trigram indexes created in migration 9 for terms of three or more
//! characters and falls back to escaped `LIKE` for shorter terms.

use std::path::Path;

use rusqlite::types::Value as SqlValue;
use rusqlite::{params, params_from_iter, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

use crate::{
    escape_like, now_ms, parse_level, truncate_chars, LogSessionSummary, StorageConfig,
    StorageError, SESSION_SELECT,
};

pub const MAX_SESSION_NAME_CHARS: usize = 80;
pub const MAX_SESSION_SEARCH_CHARS: usize = 128;
pub const MAX_SESSION_LIBRARY_LIMIT: u32 = 100;
pub const DEFAULT_SESSION_LIBRARY_LIMIT: u32 = 20;
pub const MAX_SESSION_SEARCH_QUERY_CHARS: usize = 128;
pub const MAX_SESSION_SEARCH_LIMIT: u32 = 20;
const DEFAULT_SESSION_SEARCH_LIMIT: u32 = 8;
const PREVIEW_CHARS: usize = 160;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum SessionStatus {
    Live,
    #[default]
    Completed,
    Interrupted,
    Imported,
}

impl SessionStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Live => "live",
            Self::Completed => "completed",
            Self::Interrupted => "interrupted",
            Self::Imported => "imported",
        }
    }
}

pub(crate) fn session_status_parse(value: &str) -> SessionStatus {
    match value {
        "live" => SessionStatus::Live,
        "interrupted" => SessionStatus::Interrupted,
        "imported" => SessionStatus::Imported,
        _ => SessionStatus::Completed,
    }
}

fn session_status_exact(value: &str) -> Option<SessionStatus> {
    match value {
        "live" => Some(SessionStatus::Live),
        "completed" => Some(SessionStatus::Completed),
        "interrupted" => Some(SessionStatus::Interrupted),
        "imported" => Some(SessionStatus::Imported),
        _ => None,
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct SessionLibraryQuery {
    #[serde(default)]
    pub search: Option<String>,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub offset: Option<u32>,
    #[serde(default)]
    pub limit: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionLibraryEntry {
    #[serde(flatten)]
    pub session: LogSessionSummary,
    pub disk_bytes: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionLibraryPage {
    pub entries: Vec<SessionLibraryEntry>,
    pub total: u64,
    pub offset: u32,
    pub limit: u32,
    pub has_more: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionStorageUsage {
    pub database_bytes: u64,
    pub session_count: u64,
    pub log_count: u64,
    pub network_count: u64,
    pub retention_days: u32,
    pub max_sessions: u64,
    pub max_total_session_bytes: u64,
    pub max_logs_per_session: u64,
    pub max_requests_per_session: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeletedSession {
    pub session_id: String,
    pub deleted_logs: u64,
    pub deleted_requests: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LogSearchHit {
    pub event_id: String,
    pub timestamp_ms: u64,
    pub level: reactocrown_protocol::LogLevel,
    pub source: Option<String>,
    pub message_preview: String,
    pub preview_truncated: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkSearchHit {
    pub request_id: String,
    pub method: Option<String>,
    pub url: String,
    pub state: String,
    pub status_code: Option<u16>,
    pub started_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSearchResults {
    pub session_id: String,
    pub query: String,
    pub logs: Vec<LogSearchHit>,
    pub network: Vec<NetworkSearchHit>,
    pub logs_truncated: bool,
    pub network_truncated: bool,
}

/// Quotes a free-form term for an FTS5 trigram phrase query. Double quotes are
/// escaped by doubling, so punctuation cannot inject FTS operators.
pub(crate) fn fts_phrase(term: &str) -> String {
    let escaped = term.replace('"', "\"\"");
    format!("\"{escaped}\"")
}

pub(crate) fn recover_sessions_on_open(connection: &Connection) -> Result<(), rusqlite::Error> {
    connection.execute(
        "UPDATE sessions SET
            status = CASE WHEN ended_at_ms IS NULL THEN 'interrupted' ELSE 'completed' END,
            ended_at_ms = COALESCE(
                ended_at_ms,
                MAX(started_at_ms, COALESCE(last_network_at_ms, 0), COALESCE(last_log_at_ms, 0))
            )
         WHERE status = 'live'",
        [],
    )?;
    connection.execute(
        "UPDATE sessions SET status = 'completed'
         WHERE status = 'live' AND ended_at_ms IS NOT NULL",
        [],
    )?;
    Ok(())
}

pub fn sanitize_session_name(name: Option<&str>) -> Option<String> {
    let raw = name?.trim();
    if raw.is_empty() {
        return None;
    }
    let cleaned: String = raw
        .chars()
        .map(|ch| if ch.is_control() { ' ' } else { ch })
        .collect();
    let collapsed = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    let (bounded, _) = truncate_chars(&collapsed, MAX_SESSION_NAME_CHARS);
    let bounded = bounded.trim().to_string();
    if bounded.is_empty() {
        None
    } else {
        Some(bounded)
    }
}

pub(crate) fn rename_session(
    connection: &Connection,
    session_id: &str,
    name: Option<&str>,
) -> Result<(), StorageError> {
    let session_id = session_id.trim();
    if session_id.is_empty() || session_id.chars().count() > 64 {
        return Err(StorageError::InvalidQuery);
    }
    let sanitized = match name {
        None => None,
        Some(value) => sanitize_session_name(Some(value)),
    };
    if name.is_some_and(|raw| !raw.trim().is_empty()) && sanitized.is_none() {
        return Err(StorageError::InvalidSessionName);
    }
    let updated = connection
        .execute(
            "UPDATE sessions SET name = ?2 WHERE id = ?1",
            params![session_id, sanitized],
        )
        .map_err(|_| StorageError::WriteFailed)?;
    if updated == 0 {
        return Err(StorageError::SessionNotFound);
    }
    Ok(())
}

fn delete_session_rows(connection: &Connection, session_id: &str) -> Result<(), rusqlite::Error> {
    connection.execute(
        "DELETE FROM log_events WHERE session_id = ?1",
        params![session_id],
    )?;
    connection.execute(
        "DELETE FROM network_requests WHERE session_id = ?1",
        params![session_id],
    )?;
    connection.execute("DELETE FROM sessions WHERE id = ?1", params![session_id])?;
    Ok(())
}

pub(crate) fn delete_session(
    connection: &Connection,
    session_id: &str,
) -> Result<DeletedSession, StorageError> {
    let counts: Option<(i64, i64)> = connection
        .query_row(
            "SELECT
                (SELECT COUNT(*) FROM log_events WHERE session_id = ?1),
                (SELECT COUNT(*) FROM network_requests WHERE session_id = ?1)
             FROM sessions WHERE id = ?1",
            params![session_id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )
        .optional()
        .map_err(|_| StorageError::ReadFailed)?;
    let Some((logs, requests)) = counts else {
        return Err(StorageError::SessionNotFound);
    };
    let transaction = connection
        .unchecked_transaction()
        .map_err(|_| StorageError::WriteFailed)?;
    delete_session_rows(&transaction, session_id).map_err(|_| StorageError::WriteFailed)?;
    transaction
        .commit()
        .map_err(|_| StorageError::WriteFailed)?;
    Ok(DeletedSession {
        session_id: session_id.to_string(),
        deleted_logs: logs.max(0) as u64,
        deleted_requests: requests.max(0) as u64,
    })
}

const DISK_COLUMNS: &[(&str, &[&str], &str)] = &[
    (
        "sessions",
        &[
            "client_name",
            "client_version",
            "capabilities_json",
            "app_name",
            "app_version",
            "platform",
            "device_name",
            "device_id",
            "os_version",
            "runtime_version",
            "name",
        ],
        "id",
    ),
    (
        "log_events",
        &[
            "event_id",
            "level",
            "source",
            "message",
            "args_json",
            "stack",
            "repeat_key",
        ],
        "session_id",
    ),
    (
        "network_requests",
        &[
            "request_id",
            "transport",
            "method",
            "url",
            "state",
            "status_text",
            "error_message",
            "request_body_omitted",
            "response_body_omitted",
        ],
        "session_id",
    ),
    (
        "network_details",
        &[
            "request_headers_json",
            "request_body_json",
            "response_headers_json",
            "response_body_json",
            "timing_json",
        ],
        "session_id",
    ),
    (
        "state_stores",
        &["store_id", "name", "snapshot_json", "allowed_paths_json"],
        "session_id",
    ),
    (
        "state_changes",
        &["store_id", "path", "kind", "previous_json", "current_json"],
        "session_id",
    ),
    (
        "storage_providers",
        &[
            "provider_id",
            "name",
            "adapter",
            "readable_types_json",
            "writable_types_json",
            "allowed_keys_json",
        ],
        "session_id",
    ),
    (
        "storage_keys",
        &[
            "provider_id",
            "storage_key",
            "value_type",
            "preview",
            "unsupported_reason",
            "value_json",
        ],
        "session_id",
    ),
    ("query_integrations", &["actions_json"], "session_id"),
    (
        "query_entries",
        &[
            "query_id",
            "query_key_json",
            "status",
            "fetch_status",
            "detail_json",
        ],
        "session_id",
    ),
    (
        "mutation_entries",
        &["mutation_id", "mutation_key_json", "status", "detail_json"],
        "session_id",
    ),
    ("navigation_integrations", &["provider"], "session_id"),
    (
        "navigation_states",
        &["current_route_id", "previous_route_id"],
        "session_id",
    ),
    (
        "navigation_nodes",
        &[
            "node_id",
            "parent_id",
            "kind",
            "navigator_type",
            "name",
            "path",
            "params_json",
        ],
        "session_id",
    ),
    (
        "navigation_history",
        &[
            "event_id",
            "kind",
            "from_label",
            "from_path",
            "to_label",
            "to_path",
            "to_route_id",
        ],
        "session_id",
    ),
    (
        "command_descriptors",
        &[
            "command_id",
            "name",
            "description",
            "parameters_json",
            "shortcut",
        ],
        "session_id",
    ),
    (
        "command_executions",
        &[
            "request_id",
            "command_id",
            "command_name",
            "params_json",
            "status",
            "result_json",
            "error",
        ],
        "session_id",
    ),
];

fn stored_bytes_expression(columns: &[&str]) -> String {
    columns
        .iter()
        .map(|column| format!("COALESCE(length(CAST(COALESCE({column}, '') AS BLOB)), 0)"))
        .collect::<Vec<_>>()
        .join(" + ")
}

fn total_stored_bytes(connection: &Connection) -> Result<u64, rusqlite::Error> {
    let mut total = 0u64;
    for (table, columns, _) in DISK_COLUMNS {
        let expression = stored_bytes_expression(columns);
        let sql = format!("SELECT COALESCE(SUM({expression}), 0) FROM {table}");
        let value: i64 = connection.query_row(&sql, [], |row| row.get(0))?;
        total = total.saturating_add(value.max(0) as u64);
    }
    Ok(total)
}

pub(crate) fn session_disk_bytes(
    connection: &Connection,
    session_id: &str,
) -> Result<u64, StorageError> {
    let mut total = 0u64;
    for (table, columns, session_column) in DISK_COLUMNS {
        let expression = stored_bytes_expression(columns);
        let sql = format!(
            "SELECT COALESCE(SUM({expression}), 0) FROM {table} WHERE {session_column} = ?1"
        );
        let value: i64 = connection
            .query_row(&sql, params![session_id], |row| row.get(0))
            .map_err(|_| StorageError::ReadFailed)?;
        total = total.saturating_add(value.max(0) as u64);
    }
    Ok(total)
}

/// Deletes the oldest non-live sessions until both the session count and the
/// estimated stored-bytes budget fit the configured retention limits.
pub(crate) fn enforce_session_limits(
    connection: &Connection,
    config: &StorageConfig,
    preserve_session_id: Option<&str>,
) -> Result<usize, rusqlite::Error> {
    let mut deleted = 0usize;
    let mut count: i64 =
        connection.query_row("SELECT COUNT(*) FROM sessions", [], |row| row.get(0))?;
    while count as usize > config.max_sessions {
        let Some(candidate) = oldest_deletable_session(connection, preserve_session_id)? else {
            break;
        };
        delete_session_rows(connection, &candidate)?;
        deleted += 1;
        count = count.saturating_sub(1);
    }

    let mut bytes = total_stored_bytes(connection)?;
    while bytes > config.max_total_session_bytes {
        let Some(candidate) = oldest_deletable_session(connection, preserve_session_id)? else {
            break;
        };
        let freed = session_disk_bytes(connection, &candidate).unwrap_or(0);
        delete_session_rows(connection, &candidate)?;
        deleted += 1;
        bytes = bytes.saturating_sub(freed);
    }
    Ok(deleted)
}

fn oldest_deletable_session(
    connection: &Connection,
    preserve_session_id: Option<&str>,
) -> Result<Option<String>, rusqlite::Error> {
    let mut statement = connection.prepare(
        "SELECT id FROM sessions
         WHERE status != 'live' AND resume_token_hash IS NULL AND (?1 IS NULL OR id != ?1)
         ORDER BY COALESCE(ended_at_ms, last_network_at_ms, last_log_at_ms, started_at_ms) ASC,
                  started_at_ms ASC, id ASC
         LIMIT 1",
    )?;
    statement
        .query_row(params![preserve_session_id], |row| row.get(0))
        .optional()
}

fn build_library_filter(
    query: &SessionLibraryQuery,
) -> Result<(String, Vec<SqlValue>), StorageError> {
    let mut clause = String::from("1 = 1");
    let mut params: Vec<SqlValue> = Vec::new();
    if let Some(status_raw) = query
        .status
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty() && *value != "all")
    {
        let status = session_status_exact(status_raw).ok_or(StorageError::InvalidQuery)?;
        clause.push_str(" AND s.status = ?");
        params.push(SqlValue::Text(status.as_str().to_string()));
    }
    if let Some(search) = query
        .search
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        let term: String = search.chars().take(MAX_SESSION_SEARCH_CHARS).collect();
        let pattern = escape_like(&term);
        clause.push_str(
            " AND (COALESCE(s.name, '') || ' ' || COALESCE(s.app_name, '') || ' ' ||
                  COALESCE(s.device_name, '') || ' ' || COALESCE(s.platform, '') || ' ' ||
                  COALESCE(s.device_id, '') || ' ' || s.id) LIKE ? ESCAPE '\\'",
        );
        params.push(SqlValue::Text(pattern));
    }
    Ok((clause, params))
}

pub(crate) fn list_session_library(
    connection: &Connection,
    query: SessionLibraryQuery,
) -> Result<SessionLibraryPage, StorageError> {
    let (clause, params) = build_library_filter(&query)?;
    let total: i64 = connection
        .query_row(
            &format!("SELECT COUNT(*) FROM sessions s WHERE {clause}"),
            params_from_iter(params.iter()),
            |row| row.get(0),
        )
        .map_err(|_| StorageError::ReadFailed)?;
    let total = total.max(0) as u64;
    let offset = query.offset.unwrap_or(0).min(100_000);
    let limit = query
        .limit
        .unwrap_or(DEFAULT_SESSION_LIBRARY_LIMIT)
        .clamp(1, MAX_SESSION_LIBRARY_LIMIT);
    let sql = format!(
        "{SESSION_SELECT} WHERE {clause}
         ORDER BY COALESCE(s.last_network_at_ms, s.last_log_at_ms, s.started_at_ms) DESC,
                  s.started_at_ms DESC, s.id DESC
         LIMIT ? OFFSET ?"
    );
    let mut ordered_params = params;
    ordered_params.push(SqlValue::Integer(i64::from(limit)));
    ordered_params.push(SqlValue::Integer(i64::from(offset)));
    let mut statement = connection
        .prepare(&sql)
        .map_err(|_| StorageError::ReadFailed)?;
    let mapped = statement
        .query_map(
            params_from_iter(ordered_params.iter()),
            crate::session_summary_from_row,
        )
        .map_err(|_| StorageError::ReadFailed)?;
    let mut entries = Vec::new();
    for row in mapped {
        let session = row.map_err(|_| StorageError::ReadFailed)?;
        let disk_bytes = session_disk_bytes(connection, &session.session_id)?;
        entries.push(SessionLibraryEntry {
            session,
            disk_bytes,
        });
    }
    let has_more = u64::from(offset) + (entries.len() as u64) < total;
    Ok(SessionLibraryPage {
        entries,
        total,
        offset,
        limit,
        has_more,
    })
}

pub(crate) fn session_storage_usage(
    connection: &Connection,
    config: &StorageConfig,
    database_path: Option<&Path>,
) -> Result<SessionStorageUsage, StorageError> {
    let database_bytes = if let Some(path) = database_path {
        let mut total = 0u64;
        for suffix in ["", "-wal", "-shm"] {
            let mut candidate = path.as_os_str().to_os_string();
            candidate.push(suffix);
            if let Ok(metadata) = std::fs::metadata(std::path::PathBuf::from(candidate)) {
                if metadata.is_file() {
                    total = total.saturating_add(metadata.len());
                }
            }
        }
        if total > 0 {
            total
        } else {
            page_bytes(connection)
        }
    } else {
        page_bytes(connection)
    };
    let session_count: i64 = connection
        .query_row("SELECT COUNT(*) FROM sessions", [], |row| row.get(0))
        .unwrap_or(0);
    let log_count: i64 = connection
        .query_row("SELECT COUNT(*) FROM log_events", [], |row| row.get(0))
        .unwrap_or(0);
    let network_count: i64 = connection
        .query_row(
            "SELECT COUNT(*) FROM network_requests WHERE COALESCE(transport, '') != 'websocket'",
            [],
            |row| row.get(0),
        )
        .unwrap_or(0);
    Ok(SessionStorageUsage {
        database_bytes,
        session_count: session_count.max(0) as u64,
        log_count: log_count.max(0) as u64,
        network_count: network_count.max(0) as u64,
        retention_days: config.retention_days,
        max_sessions: config.max_sessions as u64,
        max_total_session_bytes: config.max_total_session_bytes,
        max_logs_per_session: config.max_logs_per_session as u64,
        max_requests_per_session: config.max_requests_per_session as u64,
    })
}

fn page_bytes(connection: &Connection) -> u64 {
    let page_count: i64 = connection
        .query_row("PRAGMA page_count", [], |row| row.get(0))
        .unwrap_or(0);
    let page_size: i64 = connection
        .query_row("PRAGMA page_size", [], |row| row.get(0))
        .unwrap_or(0);
    (page_count.max(0) as u64).saturating_mul(page_size.max(0) as u64)
}

fn session_exists(connection: &Connection, session_id: &str) -> Result<bool, StorageError> {
    let found: Option<i64> = connection
        .query_row(
            "SELECT 1 FROM sessions WHERE id = ?1",
            params![session_id],
            |row| row.get(0),
        )
        .optional()
        .map_err(|_| StorageError::ReadFailed)?;
    Ok(found.is_some())
}

pub(crate) fn search_session_data(
    connection: &Connection,
    session_id: &str,
    query: &str,
    limit: Option<u32>,
) -> Result<SessionSearchResults, StorageError> {
    if !session_exists(connection, session_id)? {
        return Err(StorageError::SessionNotFound);
    }
    let term: String = query
        .trim()
        .chars()
        .filter(|ch| !ch.is_control())
        .take(MAX_SESSION_SEARCH_QUERY_CHARS)
        .collect();
    let limit = limit
        .unwrap_or(DEFAULT_SESSION_SEARCH_LIMIT)
        .clamp(1, MAX_SESSION_SEARCH_LIMIT) as i64;
    if term.is_empty() {
        return Ok(SessionSearchResults {
            session_id: session_id.to_string(),
            query: term,
            logs: Vec::new(),
            network: Vec::new(),
            logs_truncated: false,
            network_truncated: false,
        });
    }
    let use_fts = term.chars().count() >= 3;
    let like_pattern = escape_like(&term);

    let (logs, logs_truncated) = {
        let filter = if use_fts {
            "e.id IN (SELECT rowid FROM log_events_fts WHERE log_events_fts MATCH ?)"
        } else {
            "(e.message LIKE ? ESCAPE '\\' OR COALESCE(e.source, '') LIKE ? ESCAPE '\\' OR COALESCE(e.args_json, '') LIKE ? ESCAPE '\\')"
        };
        let sql = format!(
            "SELECT e.event_id, e.timestamp_ms, e.level, e.source,
                    substr(e.message, 1, {PREVIEW_CHARS}),
                    CASE WHEN length(e.message) > {PREVIEW_CHARS} THEN 1 ELSE 0 END
             FROM log_events e
             WHERE e.session_id = ? AND {filter}
             ORDER BY e.id DESC LIMIT ?"
        );
        let mut params: Vec<SqlValue> = vec![SqlValue::Text(session_id.to_string())];
        if use_fts {
            params.push(SqlValue::Text(fts_phrase(&term)));
        } else {
            for _ in 0..3 {
                params.push(SqlValue::Text(like_pattern.clone()));
            }
        }
        params.push(SqlValue::Integer(limit + 1));
        let mut statement = connection
            .prepare(&sql)
            .map_err(|_| StorageError::ReadFailed)?;
        let mapped = statement
            .query_map(params_from_iter(params.iter()), |row| {
                Ok(LogSearchHit {
                    event_id: row.get(0)?,
                    timestamp_ms: row.get::<_, i64>(1)?.max(0) as u64,
                    level: parse_level(&row.get::<_, String>(2)?),
                    source: row.get(3)?,
                    message_preview: row.get(4)?,
                    preview_truncated: row.get::<_, i64>(5)? != 0,
                })
            })
            .map_err(|_| StorageError::ReadFailed)?;
        let mut hits = Vec::new();
        for row in mapped {
            hits.push(row.map_err(|_| StorageError::ReadFailed)?);
        }
        let truncated = hits.len() as i64 > limit;
        hits.truncate(limit as usize);
        (hits, truncated)
    };

    let (network, network_truncated) = {
        let filter = if use_fts {
            "n.id IN (SELECT rowid FROM network_requests_fts WHERE network_requests_fts MATCH ?)"
        } else {
            "n.url LIKE ? ESCAPE '\\'"
        };
        let sql = format!(
            "SELECT n.request_id, n.method, substr(n.url, 1, 512), n.state, n.status_code,
                    n.started_at_ms
             FROM network_requests n
             WHERE n.session_id = ? AND {filter}
             ORDER BY n.started_at_ms DESC, n.id DESC LIMIT ?"
        );
        let mut params: Vec<SqlValue> = vec![SqlValue::Text(session_id.to_string())];
        params.push(SqlValue::Text(if use_fts {
            fts_phrase(&term)
        } else {
            like_pattern.clone()
        }));
        params.push(SqlValue::Integer(limit + 1));
        let mut statement = connection
            .prepare(&sql)
            .map_err(|_| StorageError::ReadFailed)?;
        let mapped = statement
            .query_map(params_from_iter(params.iter()), |row| {
                Ok(NetworkSearchHit {
                    request_id: row.get(0)?,
                    method: row.get(1)?,
                    url: row.get(2)?,
                    state: row.get(3)?,
                    status_code: row
                        .get::<_, Option<i64>>(4)?
                        .map(|value| value.clamp(0, 599) as u16),
                    started_at_ms: row.get::<_, i64>(5)?.max(0) as u64,
                })
            })
            .map_err(|_| StorageError::ReadFailed)?;
        let mut hits = Vec::new();
        for row in mapped {
            hits.push(row.map_err(|_| StorageError::ReadFailed)?);
        }
        let truncated = hits.len() as i64 > limit;
        hits.truncate(limit as usize);
        (hits, truncated)
    };

    Ok(SessionSearchResults {
        session_id: session_id.to_string(),
        query: term,
        logs,
        network,
        logs_truncated,
        network_truncated,
    })
}

pub(crate) fn clean_import_text(value: &str, max_chars: usize) -> String {
    let cleaned: String = value
        .chars()
        .map(|ch| if ch.is_control() { ' ' } else { ch })
        .collect();
    let (bounded, _) = truncate_chars(cleaned.trim(), max_chars);
    bounded
}

/// Generates a unique session id for duplicate imports without overwriting an
/// existing session. The original id is reused when it does not exist.
pub(crate) fn resolve_import_session_id(
    connection: &Connection,
    base: &str,
) -> Result<(String, bool), StorageError> {
    if !session_exists(connection, base)? {
        return Ok((base.to_string(), false));
    }
    let (stem, _) = truncate_chars(base, 48);
    for index in 1..=5000u32 {
        let candidate = format!("{stem}-copy{index}");
        if candidate.chars().count() <= 64 && !session_exists(connection, &candidate)? {
            return Ok((candidate, true));
        }
    }
    let fallback = format!("sess-import-{}", now_ms());
    Ok((fallback, true))
}
