//! Bounded per-session aggregates for the Overview screen.
//!
//! Everything here reads from the existing indexed log/network tables; no
//! payload bodies are loaded and both recent lists plus the activity window
//! have fixed small bounds.

use rusqlite::types::Value as SqlValue;
use rusqlite::{params, params_from_iter, Connection};
use serde::{Deserialize, Serialize};

use crate::network::{network_row_from_row, NetworkRow, NETWORK_ROW_COLUMNS};
use crate::{
    get_session_summary, level_counts, now_ms, read_rows, LevelCounts, LogRow, LogSessionSummary,
    StorageError, MAX_PREVIEW_CHARS,
};

pub const OVERVIEW_RECENT_LIMIT: u32 = 8;
pub const OVERVIEW_ACTIVITY_BUCKETS: usize = 30;
pub const OVERVIEW_ACTIVITY_BUCKET_MS: u64 = 60_000;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct HttpStatusCounts {
    pub success: u64,
    pub redirect: u64,
    pub client_error: u64,
    pub server_error: u64,
    pub failed: u64,
    pub pending: u64,
    pub cancelled: u64,
    pub interrupted: u64,
    pub unknown: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivityBucket {
    pub start_ms: u64,
    pub end_ms: u64,
    pub logs: u64,
    pub log_errors: u64,
    pub network: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionOverview {
    pub session: LogSessionSummary,
    pub generated_at_ms: u64,
    pub log_total: u64,
    pub log_levels: LevelCounts,
    pub network_total: u64,
    pub network_failed: u64,
    pub network_pending: u64,
    pub network_cancelled: u64,
    pub network_interrupted: u64,
    pub network_average_duration_ms: Option<u64>,
    pub network_transferred_bytes: u64,
    pub status_counts: HttpStatusCounts,
    pub recent_errors: Vec<LogRow>,
    pub recent_failed_requests: Vec<NetworkRow>,
    pub activity: Vec<ActivityBucket>,
}

pub(crate) fn query_session_overview(
    connection: &Connection,
    session_id: &str,
) -> Result<SessionOverview, StorageError> {
    let session =
        get_session_summary(connection, session_id)?.ok_or(StorageError::SessionNotFound)?;
    let log_levels = level_counts(connection, session_id)?;
    let log_total = log_levels.total();

    let (
        network_total,
        network_failed,
        network_pending,
        network_cancelled,
        network_interrupted,
        network_average_duration_ms,
        network_transferred_bytes,
        status_counts,
    ) = connection
        .query_row(
            "SELECT
                COUNT(*),
                COALESCE(SUM(CASE WHEN state IN ('failed', 'interrupted') OR COALESCE(status_code, 0) >= 400 THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN state = 'pending' THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN state = 'cancelled' THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN state = 'interrupted' THEN 1 ELSE 0 END), 0),
                AVG(CASE WHEN duration_ms IS NOT NULL THEN duration_ms END),
                COALESCE(SUM(COALESCE(response_size_bytes, 0)), 0),
                COALESCE(SUM(CASE WHEN state = 'pending' THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN state = 'cancelled' THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN state = 'interrupted' THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN state NOT IN ('pending','cancelled','interrupted') AND status_code BETWEEN 200 AND 299 THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN state NOT IN ('pending','cancelled','interrupted') AND status_code BETWEEN 300 AND 399 THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN state NOT IN ('pending','cancelled','interrupted') AND status_code BETWEEN 400 AND 499 THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN state NOT IN ('pending','cancelled','interrupted') AND status_code >= 500 THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN state NOT IN ('pending','cancelled','interrupted') AND status_code IS NULL AND state = 'failed' THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN state NOT IN ('pending','cancelled','interrupted') AND status_code IS NULL AND state != 'failed' THEN 1 ELSE 0 END), 0)
             FROM network_requests
             WHERE session_id = ?1 AND COALESCE(transport, '') != 'websocket'",
            params![session_id],
            |row| {
                let average: Option<f64> = row.get(5)?;
                Ok((
                    row.get::<_, i64>(0)?.max(0) as u64,
                    row.get::<_, i64>(1)?.max(0) as u64,
                    row.get::<_, i64>(2)?.max(0) as u64,
                    row.get::<_, i64>(3)?.max(0) as u64,
                    row.get::<_, i64>(4)?.max(0) as u64,
                    average
                        .filter(|value| value.is_finite() && *value >= 0.0)
                        .map(|value| value.round() as u64),
                    row.get::<_, i64>(6)?.max(0) as u64,
                    HttpStatusCounts {
                        pending: row.get::<_, i64>(7)?.max(0) as u64,
                        cancelled: row.get::<_, i64>(8)?.max(0) as u64,
                        interrupted: row.get::<_, i64>(9)?.max(0) as u64,
                        success: row.get::<_, i64>(10)?.max(0) as u64,
                        redirect: row.get::<_, i64>(11)?.max(0) as u64,
                        client_error: row.get::<_, i64>(12)?.max(0) as u64,
                        server_error: row.get::<_, i64>(13)?.max(0) as u64,
                        failed: row.get::<_, i64>(14)?.max(0) as u64,
                        unknown: row.get::<_, i64>(15)?.max(0) as u64,
                    },
                ))
            },
        )
        .map_err(|_| StorageError::ReadFailed)?;

    let recent_errors = query_recent_errors(connection, session_id)?;
    let recent_failed_requests = query_recent_failed_requests(connection, session_id)?;
    let anchor_ms = session
        .last_network_at_ms
        .unwrap_or(0)
        .max(session.last_log_at_ms.unwrap_or(0))
        .max(session.started_at_ms)
        .max(1);
    let activity = query_activity(connection, session_id, anchor_ms)?;

    Ok(SessionOverview {
        session,
        generated_at_ms: now_ms(),
        log_total,
        log_levels,
        network_total,
        network_failed,
        network_pending,
        network_cancelled,
        network_interrupted,
        network_average_duration_ms,
        network_transferred_bytes,
        status_counts,
        recent_errors,
        recent_failed_requests,
        activity,
    })
}

fn query_recent_errors(
    connection: &Connection,
    session_id: &str,
) -> Result<Vec<LogRow>, StorageError> {
    let sql = format!(
        "SELECT e.id, e.event_id, e.session_id, e.timestamp_ms, e.received_at_ms, e.level,
                e.source, substr(e.message, 1, {MAX_PREVIEW_CHARS}),
                CASE WHEN length(e.message) > {MAX_PREVIEW_CHARS} THEN 1 ELSE 0 END,
                e.repeat_key,
                CASE WHEN e.args_json IS NOT NULL AND e.args_json != 'null' THEN 1 ELSE 0 END,
                CASE WHEN e.stack IS NOT NULL AND length(e.stack) > 0 THEN 1 ELSE 0 END,
                e.message_truncated, e.args_truncated, e.stack_truncated
         FROM log_events e
         WHERE e.session_id = ?1 AND e.level = 'error'
         ORDER BY e.id DESC LIMIT ?2"
    );
    let params = [
        SqlValue::Text(session_id.to_string()),
        SqlValue::Integer(i64::from(OVERVIEW_RECENT_LIMIT)),
    ];
    read_rows(connection, &sql, &params)
}

fn query_recent_failed_requests(
    connection: &Connection,
    session_id: &str,
) -> Result<Vec<NetworkRow>, StorageError> {
    let sql = format!(
        "SELECT {NETWORK_ROW_COLUMNS} FROM network_requests n
         WHERE n.session_id = ?1
           AND COALESCE(n.transport, '') != 'websocket'
           AND (n.state IN ('failed', 'interrupted') OR COALESCE(n.status_code, 0) >= 400)
         ORDER BY n.started_at_ms DESC, n.id DESC LIMIT ?2"
    );
    let params = [
        SqlValue::Text(session_id.to_string()),
        SqlValue::Integer(i64::from(OVERVIEW_RECENT_LIMIT)),
    ];
    let mut statement = connection
        .prepare(&sql)
        .map_err(|_| StorageError::ReadFailed)?;
    let rows = statement
        .query_map(params_from_iter(params.iter()), network_row_from_row)
        .map_err(|_| StorageError::ReadFailed)?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|_| StorageError::ReadFailed)
}

fn query_activity(
    connection: &Connection,
    session_id: &str,
    anchor_ms: u64,
) -> Result<Vec<ActivityBucket>, StorageError> {
    let width = OVERVIEW_ACTIVITY_BUCKET_MS;
    let window_end = anchor_ms
        .checked_div(width)
        .unwrap_or(0)
        .saturating_add(1)
        .saturating_mul(width);
    let window_start =
        window_end.saturating_sub((OVERVIEW_ACTIVITY_BUCKETS as u64).saturating_mul(width));
    let mut buckets = Vec::with_capacity(OVERVIEW_ACTIVITY_BUCKETS);
    for index in 0..OVERVIEW_ACTIVITY_BUCKETS {
        let start = window_start.saturating_add((index as u64).saturating_mul(width));
        buckets.push(ActivityBucket {
            start_ms: start,
            end_ms: start.saturating_add(width),
            logs: 0,
            log_errors: 0,
            network: 0,
        });
    }

    {
        let mut statement = connection
            .prepare(
                "SELECT (timestamp_ms - ?2) / ?3 AS bucket, COUNT(*),
                        SUM(CASE WHEN level = 'error' THEN 1 ELSE 0 END)
                 FROM log_events
                 WHERE session_id = ?1 AND timestamp_ms >= ?2 AND timestamp_ms < ?4
                 GROUP BY bucket",
            )
            .map_err(|_| StorageError::ReadFailed)?;
        let rows = statement
            .query_map(
                params![
                    session_id,
                    window_start as i64,
                    width as i64,
                    window_end as i64
                ],
                |row| {
                    Ok((
                        row.get::<_, i64>(0)?,
                        row.get::<_, i64>(1)?,
                        row.get::<_, i64>(2)?,
                    ))
                },
            )
            .map_err(|_| StorageError::ReadFailed)?;
        for row in rows {
            let (index, logs, errors) = row.map_err(|_| StorageError::ReadFailed)?;
            if index >= 0 && (index as usize) < buckets.len() {
                let bucket = &mut buckets[index as usize];
                bucket.logs = logs.max(0) as u64;
                bucket.log_errors = errors.max(0) as u64;
            }
        }
    }

    {
        let mut statement = connection
            .prepare(
                "SELECT (started_at_ms - ?2) / ?3 AS bucket, COUNT(*)
                 FROM network_requests
                 WHERE session_id = ?1 AND COALESCE(transport, '') != 'websocket'
                   AND started_at_ms >= ?2 AND started_at_ms < ?4
                 GROUP BY bucket",
            )
            .map_err(|_| StorageError::ReadFailed)?;
        let rows = statement
            .query_map(
                params![
                    session_id,
                    window_start as i64,
                    width as i64,
                    window_end as i64
                ],
                |row| Ok((row.get::<_, i64>(0)?, row.get::<_, i64>(1)?)),
            )
            .map_err(|_| StorageError::ReadFailed)?;
        for row in rows {
            let (index, count) = row.map_err(|_| StorageError::ReadFailed)?;
            if index >= 0 && (index as usize) < buckets.len() {
                buckets[index as usize].network = count.max(0) as u64;
            }
        }
    }

    Ok(buckets)
}
