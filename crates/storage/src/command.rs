//! Captured custom command registry metadata and bounded execution history.
//!
//! Commands are explicitly registered by the connected SDK. Registry snapshots
//! replace the previous session registry; execution history appends bounded
//! sanitized records and is read back in newest-first order.

use reactocrown_protocol::{
    CommandDescriptorPayload, CommandParameterPayload, MAX_COMMAND_DESCRIPTION_CHARS,
    MAX_COMMAND_ERROR_CHARS, MAX_COMMAND_NAME_CHARS, MAX_COMMAND_PARAMETERS,
    MAX_COMMAND_PARAM_LABEL_CHARS, MAX_COMMAND_PARAM_OPTIONS, MAX_COMMAND_PARAM_OPTION_CHARS,
    MAX_COMMAND_PARAM_VALUE_CHARS, MAX_COMMAND_REGISTRY_COMMANDS, MAX_COMMAND_RESULT_BYTES,
    MAX_COMMAND_RESULT_ITEMS, MAX_COMMAND_RESULT_STRING_CHARS, MAX_COMMAND_SHORTCUT_CHARS,
};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value as JsonValue;

use crate::redaction::{is_sensitive_key, redact_json_value, redact_text_for_mode, REDACTED};
use crate::{truncate_chars, StorageConfig, StorageError};

pub const DEFAULT_MAX_COMMAND_HISTORY: usize = 200;
pub const MAX_COMMAND_HISTORY_CEILING: usize = 1000;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapturedCommandRegistry {
    pub event_id: String,
    pub session_id: String,
    pub timestamp_ms: u64,
    pub received_at_ms: u64,
    pub registry_revision: u64,
    pub captured_at_ms: u64,
    pub truncated: bool,
    pub commands: Vec<CommandDescriptorPayload>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandExecutionRecord {
    pub session_id: String,
    pub request_id: String,
    pub command_id: String,
    pub command_name: String,
    pub params: JsonValue,
    pub status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub result: Option<JsonValue>,
    pub result_truncated: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub duration_ms: Option<u64>,
    pub started_at_ms: u64,
    pub executed_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommandRegistryRecord {
    pub session_id: String,
    pub registry_revision: u64,
    pub truncated: bool,
    pub captured_at_ms: u64,
    pub updated_at_ms: u64,
    pub commands: Vec<CommandDescriptorPayload>,
}

fn clean_text(
    value: &str,
    secrets: &[&str],
    max_chars: usize,
    reveal_sensitive_values: bool,
) -> String {
    let redacted = redact_text_for_mode(value, secrets, &[], reveal_sensitive_values);
    let cleaned: String = redacted
        .chars()
        .map(|ch| {
            let code = ch as u32;
            if code <= 0x1f || code == 0x7f {
                ' '
            } else {
                ch
            }
        })
        .collect();
    let collapsed = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    truncate_chars(&collapsed, max_chars).0
}

fn sanitize_parameter(
    parameter: &CommandParameterPayload,
    secrets: &[&str],
    reveal: bool,
) -> Option<CommandParameterPayload> {
    let name = truncate_chars(&clean_text(&parameter.name, secrets, 32, reveal), 32).0;
    if name.is_empty() {
        return None;
    }
    let label = clean_text(
        &parameter.label,
        secrets,
        MAX_COMMAND_PARAM_LABEL_CHARS,
        reveal,
    );
    if label.is_empty() {
        return None;
    }
    let options = parameter.options.as_ref().map(|items| {
        let mut cleaned: Vec<String> = Vec::new();
        for item in items.iter().take(MAX_COMMAND_PARAM_OPTIONS) {
            let option = clean_text(item, secrets, MAX_COMMAND_PARAM_OPTION_CHARS, reveal);
            if !option.is_empty() && !cleaned.contains(&option) {
                cleaned.push(option);
            }
        }
        cleaned
    });
    let options = if matches!(
        parameter.parameter_type,
        reactocrown_protocol::CommandParameterType::Select
    ) {
        let items = options.unwrap_or_default();
        if items.is_empty() {
            return None;
        }
        Some(items)
    } else {
        None
    };
    Some(CommandParameterPayload {
        name,
        label,
        parameter_type: parameter.parameter_type,
        required: parameter.required,
        description: parameter
            .description
            .as_deref()
            .map(|text| clean_text(text, secrets, MAX_COMMAND_DESCRIPTION_CHARS, reveal))
            .filter(|text| !text.is_empty()),
        options,
    })
}

fn sanitize_descriptor(
    descriptor: &CommandDescriptorPayload,
    secrets: &[&str],
    reveal: bool,
) -> Option<CommandDescriptorPayload> {
    let id = clean_text(&descriptor.id, secrets, 64, reveal);
    if id.is_empty() || id.chars().count() > 64 {
        return None;
    }
    let name = clean_text(&descriptor.name, secrets, MAX_COMMAND_NAME_CHARS, reveal);
    let description = clean_text(
        &descriptor.description,
        secrets,
        MAX_COMMAND_DESCRIPTION_CHARS,
        reveal,
    );
    if name.is_empty() || description.is_empty() {
        return None;
    }
    let mut parameters: Vec<CommandParameterPayload> = Vec::new();
    for parameter in descriptor.parameters.iter().take(MAX_COMMAND_PARAMETERS) {
        if let Some(clean) = sanitize_parameter(parameter, secrets, reveal) {
            if !parameters.iter().any(|item| item.name == clean.name) {
                parameters.push(clean);
            }
        }
    }
    let shortcut = descriptor
        .shortcut
        .as_deref()
        .map(|text| clean_text(text, secrets, MAX_COMMAND_SHORTCUT_CHARS, reveal))
        .filter(|text| !text.is_empty());
    Some(CommandDescriptorPayload {
        id,
        name,
        description,
        parameters,
        destructive: descriptor.destructive,
        mutating: descriptor.mutating,
        shortcut,
    })
}

/// Applies a second redaction and bounds pass to a captured command registry.
pub fn sanitize_captured_command_registry(
    registry: &mut CapturedCommandRegistry,
    config: &StorageConfig,
    secrets: &[&str],
) {
    let reveal = config.reveal_sensitive_values;
    let mut commands: Vec<CommandDescriptorPayload> = Vec::new();
    for descriptor in registry.commands.iter().take(MAX_COMMAND_REGISTRY_COMMANDS) {
        if let Some(clean) = sanitize_descriptor(descriptor, secrets, reveal) {
            if !commands.iter().any(|item| item.id == clean.id) {
                commands.push(clean);
            }
        }
    }
    if commands.len() < registry.commands.len() {
        registry.truncated = true;
    }
    registry.commands = commands;
}

fn sanitize_result_value(
    value: &mut JsonValue,
    secrets: &[&str],
    depth: usize,
    reveal: bool,
) -> bool {
    let mut truncated = false;
    match value {
        JsonValue::String(text) => {
            let cleaned = redact_text_for_mode(text, secrets, &[], reveal);
            let (bounded, was_truncated) =
                truncate_chars(&cleaned, MAX_COMMAND_RESULT_STRING_CHARS);
            if was_truncated {
                truncated = true;
            }
            *text = bounded;
        }
        JsonValue::Array(items) => {
            if items.len() > MAX_COMMAND_RESULT_ITEMS {
                items.truncate(MAX_COMMAND_RESULT_ITEMS.saturating_sub(1));
                items.push(JsonValue::String("[truncated]".to_string()));
                truncated = true;
            }
            if depth >= 7 {
                for item in items.iter_mut() {
                    if !matches!(
                        item,
                        JsonValue::Null
                            | JsonValue::Bool(_)
                            | JsonValue::Number(_)
                            | JsonValue::String(_)
                    ) {
                        *item = JsonValue::String("[truncated]".to_string());
                        truncated = true;
                    } else if let JsonValue::String(text) = item {
                        let (bounded, was_truncated) =
                            truncate_chars(&redact_text_for_mode(text, secrets, &[], reveal), 256);
                        truncated |= was_truncated;
                        *text = bounded;
                    }
                }
                return truncated;
            }
            for item in items.iter_mut() {
                truncated |= sanitize_result_value(item, secrets, depth + 1, reveal);
            }
        }
        JsonValue::Object(map) => {
            if map.len() > MAX_COMMAND_RESULT_ITEMS {
                let extra: Vec<String> = map
                    .keys()
                    .skip(MAX_COMMAND_RESULT_ITEMS.saturating_sub(1))
                    .cloned()
                    .collect();
                for key in extra {
                    map.remove(&key);
                }
                map.insert(
                    "…".to_string(),
                    JsonValue::String("[truncated]".to_string()),
                );
                truncated = true;
            }
            let keys: Vec<String> = map.keys().cloned().collect();
            for key in keys {
                let safe_key =
                    truncate_chars(&redact_text_for_mode(&key, secrets, &[], reveal), 128).0;
                if !reveal && is_sensitive_key(&key) {
                    if safe_key != key {
                        map.remove(&key);
                    }
                    map.insert(safe_key, JsonValue::String(REDACTED.to_string()));
                    continue;
                }
                let Some(mut entry) = map.remove(&key) else {
                    continue;
                };
                if depth >= 7 {
                    if matches!(
                        &entry,
                        JsonValue::Null
                            | JsonValue::Bool(_)
                            | JsonValue::Number(_)
                            | JsonValue::String(_)
                    ) {
                        if let JsonValue::String(text) = &mut entry {
                            let (bounded, was_truncated) = truncate_chars(
                                &redact_text_for_mode(text, secrets, &[], reveal),
                                256,
                            );
                            truncated |= was_truncated;
                            *text = bounded;
                        }
                    } else {
                        entry = JsonValue::String("[truncated]".to_string());
                        truncated = true;
                    }
                } else {
                    truncated |= sanitize_result_value(&mut entry, secrets, depth + 1, reveal);
                }
                map.entry(safe_key).or_insert(entry);
            }
        }
        _ => {}
    }
    truncated
}

fn sanitize_params_value(value: &mut JsonValue, secrets: &[&str], reveal: bool) {
    match value {
        JsonValue::String(text) => {
            let cleaned = redact_text_for_mode(text, secrets, &[], reveal);
            *text = truncate_chars(&cleaned, MAX_COMMAND_PARAM_VALUE_CHARS).0;
        }
        JsonValue::Array(items) => {
            items.truncate(MAX_COMMAND_PARAMETERS);
            for item in items {
                sanitize_params_value(item, secrets, reveal);
            }
        }
        JsonValue::Object(map) => {
            let keys: Vec<String> = map.keys().cloned().collect();
            for key in keys {
                let safe_key =
                    truncate_chars(&redact_text_for_mode(&key, secrets, &[], reveal), 32).0;
                if !reveal && is_sensitive_key(&key) {
                    if safe_key != key {
                        map.remove(&key);
                    }
                    map.insert(safe_key, JsonValue::String(REDACTED.to_string()));
                    continue;
                }
                let Some(mut entry) = map.remove(&key) else {
                    continue;
                };
                sanitize_params_value(&mut entry, secrets, reveal);
                map.entry(safe_key).or_insert(entry);
            }
        }
        _ => {}
    }
}

/// Applies a second redaction and bounds pass to one command execution record.
pub fn sanitize_command_execution(
    record: &mut CommandExecutionRecord,
    config: &StorageConfig,
    secrets: &[&str],
) {
    let reveal = config.reveal_sensitive_values;
    record.command_name = clean_text(
        &record.command_name,
        secrets,
        MAX_COMMAND_NAME_CHARS,
        reveal,
    );
    if record.command_name.is_empty() {
        record.command_name = record.command_id.clone();
    }
    sanitize_params_value(&mut record.params, secrets, reveal);
    if !matches!(
        record.status.as_str(),
        "success" | "error" | "timeout" | "unknown"
    ) {
        record.status = "unknown".to_string();
    }
    if let Some(result) = &mut record.result {
        let mut truncated = sanitize_result_value(result, secrets, 0, reveal);
        if let Ok(encoded) = serde_json::to_vec(result) {
            if encoded.len() > MAX_COMMAND_RESULT_BYTES {
                *result = JsonValue::String(format!(
                    "[Command result truncated: exceeded {MAX_COMMAND_RESULT_BYTES} bytes]"
                ));
                truncated = true;
            }
        }
        record.result_truncated |= truncated;
        if !reveal {
            redact_json_value(result);
        }
    }
    if let Some(error) = &record.error {
        let cleaned = clean_text(error, secrets, MAX_COMMAND_ERROR_CHARS, reveal);
        record.error = if cleaned.is_empty() {
            Some("Command failed.".to_string())
        } else {
            Some(cleaned)
        };
    } else if record.status == "error" {
        record.error = Some("Command failed.".to_string());
    }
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

pub(crate) fn apply_command_registries(
    connection: &mut Connection,
    config: &StorageConfig,
    registries: Vec<CapturedCommandRegistry>,
) -> Result<u64, rusqlite::Error> {
    let mut applied = 0u64;
    for registry in registries {
        if registry.session_id.is_empty() || registry.session_id.len() > 64 {
            continue;
        }
        let transaction = connection.transaction()?;
        let updated_at_ms = registry.received_at_ms.max(1) as i64;
        transaction.execute(
            "INSERT INTO command_registries (
                session_id, registry_revision, truncated, captured_at_ms, updated_at_ms
             ) VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(session_id) DO UPDATE SET
                registry_revision = excluded.registry_revision,
                truncated = excluded.truncated,
                captured_at_ms = excluded.captured_at_ms,
                updated_at_ms = excluded.updated_at_ms",
            params![
                registry.session_id,
                registry.registry_revision.min(i64::MAX as u64) as i64,
                i64::from(registry.truncated),
                registry.captured_at_ms.max(1).min(i64::MAX as u64) as i64,
                updated_at_ms,
            ],
        )?;
        transaction.execute(
            "DELETE FROM command_descriptors WHERE session_id = ?1",
            params![registry.session_id],
        )?;
        let limit = config.max_command_registry_commands();
        for (ordinal, descriptor) in registry.commands.iter().take(limit).enumerate() {
            let parameters_json =
                serde_json::to_string(&descriptor.parameters).unwrap_or_else(|_| "[]".to_string());
            transaction.execute(
                "INSERT INTO command_descriptors (
                    session_id, command_id, name, description, parameters_json,
                    destructive, mutating, shortcut, ordinal, updated_at_ms
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                params![
                    registry.session_id,
                    descriptor.id,
                    descriptor.name,
                    descriptor.description,
                    parameters_json,
                    i64::from(descriptor.destructive),
                    i64::from(descriptor.mutating),
                    descriptor.shortcut,
                    ordinal as i64,
                    updated_at_ms,
                ],
            )?;
        }
        transaction.commit()?;
        applied += 1;
    }
    Ok(applied)
}

fn prune_command_history(
    tx: &rusqlite::Transaction<'_>,
    session_id: &str,
    max_history: usize,
) -> Result<(), rusqlite::Error> {
    let count: i64 = tx.query_row(
        "SELECT COUNT(*) FROM command_executions WHERE session_id = ?1",
        params![session_id],
        |row| row.get(0),
    )?;
    let excess = (count.max(0) as usize).saturating_sub(max_history);
    if excess == 0 {
        return Ok(());
    }
    tx.execute(
        "DELETE FROM command_executions WHERE rowid IN (
            SELECT rowid FROM command_executions
            WHERE session_id = ?1
            ORDER BY executed_at_ms ASC, rowid ASC
            LIMIT ?2
        )",
        params![session_id, excess as i64],
    )?;
    Ok(())
}

pub(crate) fn apply_command_executions(
    connection: &mut Connection,
    config: &StorageConfig,
    executions: Vec<CommandExecutionRecord>,
) -> Result<u64, rusqlite::Error> {
    let mut applied = 0u64;
    for execution in executions {
        if execution.session_id.is_empty()
            || execution.session_id.len() > 64
            || execution.request_id.is_empty()
            || execution.request_id.len() > 64
            || execution.command_id.is_empty()
            || execution.command_id.len() > 64
        {
            continue;
        }
        let tx = connection.transaction()?;
        let params_json =
            serde_json::to_string(&execution.params).unwrap_or_else(|_| "{}".to_string());
        let result_json = execution
            .result
            .as_ref()
            .map(|value| serde_json::to_string(value).unwrap_or_else(|_| "null".to_string()));
        tx.execute(
            "INSERT INTO command_executions (
                session_id, request_id, command_id, command_name, params_json, status,
                result_json, result_truncated, error, duration_ms, started_at_ms, executed_at_ms
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
             ON CONFLICT(session_id, request_id) DO NOTHING",
            params![
                execution.session_id,
                execution.request_id,
                execution.command_id,
                execution.command_name,
                params_json,
                execution.status,
                result_json,
                i64::from(execution.result_truncated),
                execution.error,
                execution
                    .duration_ms
                    .map(|value| value.min(i64::MAX as u64) as i64),
                execution.started_at_ms.max(1).min(i64::MAX as u64) as i64,
                execution.executed_at_ms.max(1).min(i64::MAX as u64) as i64,
            ],
        )?;
        prune_command_history(
            &tx,
            &execution.session_id,
            config.max_command_history.max(1),
        )?;
        tx.commit()?;
        applied += 1;
    }
    Ok(applied)
}

pub(crate) fn get_command_registry(
    connection: &Connection,
    session_id: &str,
) -> Result<Option<CommandRegistryRecord>, StorageError> {
    if !session_exists(connection, session_id)? {
        return Err(StorageError::SessionNotFound);
    }
    let meta = connection
        .query_row(
            "SELECT registry_revision, truncated, captured_at_ms, updated_at_ms
             FROM command_registries WHERE session_id = ?1",
            params![session_id],
            |row| {
                Ok((
                    row.get::<_, i64>(0)?.max(0) as u64,
                    row.get::<_, i64>(1)? != 0,
                    row.get::<_, i64>(2)?.max(0) as u64,
                    row.get::<_, i64>(3)?.max(0) as u64,
                ))
            },
        )
        .optional()
        .map_err(|_| StorageError::ReadFailed)?;
    let Some((registry_revision, truncated, captured_at_ms, updated_at_ms)) = meta else {
        return Ok(None);
    };
    let mut statement = connection
        .prepare(
            "SELECT command_id, name, description, parameters_json, destructive, mutating, shortcut
             FROM command_descriptors
             WHERE session_id = ?1
             ORDER BY ordinal ASC",
        )
        .map_err(|_| StorageError::ReadFailed)?;
    let rows = statement
        .query_map(params![session_id], |row| {
            let parameters_json: String = row.get(3)?;
            Ok(CommandDescriptorPayload {
                id: row.get(0)?,
                name: row.get(1)?,
                description: row.get(2)?,
                parameters: serde_json::from_str(&parameters_json).unwrap_or_default(),
                destructive: row.get::<_, i64>(4)? != 0,
                mutating: row.get::<_, i64>(5)? != 0,
                shortcut: row.get(6)?,
            })
        })
        .map_err(|_| StorageError::ReadFailed)?;
    let mut commands = Vec::new();
    for row in rows {
        commands.push(row.map_err(|_| StorageError::ReadFailed)?);
    }
    Ok(Some(CommandRegistryRecord {
        session_id: session_id.to_string(),
        registry_revision,
        truncated,
        captured_at_ms,
        updated_at_ms,
        commands,
    }))
}

pub(crate) fn list_command_history(
    connection: &Connection,
    session_id: &str,
    limit: Option<u32>,
    offset: Option<u32>,
) -> Result<Vec<CommandExecutionRecord>, StorageError> {
    if !session_exists(connection, session_id)? {
        return Err(StorageError::SessionNotFound);
    }
    let limit = limit.unwrap_or(100).clamp(1, 200) as i64;
    let offset = offset.unwrap_or(0).min(10_000) as i64;
    let mut statement = connection
        .prepare(
            "SELECT request_id, command_id, command_name, params_json, status, result_json,
                    result_truncated, error, duration_ms, started_at_ms, executed_at_ms
             FROM command_executions
             WHERE session_id = ?1
             ORDER BY executed_at_ms DESC, rowid DESC
             LIMIT ?2 OFFSET ?3",
        )
        .map_err(|_| StorageError::ReadFailed)?;
    let rows = statement
        .query_map(params![session_id, limit, offset], |row| {
            let params_json: String = row.get(3)?;
            let result_json: Option<String> = row.get(5)?;
            Ok(CommandExecutionRecord {
                session_id: session_id.to_string(),
                request_id: row.get(0)?,
                command_id: row.get(1)?,
                command_name: row.get(2)?,
                params: serde_json::from_str(&params_json).unwrap_or(JsonValue::Null),
                status: row.get(4)?,
                result: result_json
                    .as_deref()
                    .and_then(|text| serde_json::from_str(text).ok()),
                result_truncated: row.get::<_, i64>(6)? != 0,
                error: row.get(7)?,
                duration_ms: row
                    .get::<_, Option<i64>>(8)?
                    .map(|value| value.max(0) as u64),
                started_at_ms: row.get::<_, i64>(9)?.max(0) as u64,
                executed_at_ms: row.get::<_, i64>(10)?.max(0) as u64,
            })
        })
        .map_err(|_| StorageError::ReadFailed)?;
    let mut result = Vec::new();
    for row in rows {
        result.push(row.map_err(|_| StorageError::ReadFailed)?);
    }
    Ok(result)
}

impl StorageConfig {
    fn max_command_registry_commands(&self) -> usize {
        MAX_COMMAND_REGISTRY_COMMANDS
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{SessionMetadata, Storage};
    use reactocrown_protocol::CommandParameterType;
    use serde_json::json;

    fn metadata(session_id: &str) -> SessionMetadata {
        SessionMetadata {
            session_id: session_id.to_string(),
            client_name: "@reactocrown/react-native".to_string(),
            client_version: "0.1.0".to_string(),
            capabilities: vec!["commands".to_string()],
            app_name: Some("ReactoCrown Playground".to_string()),
            app_version: Some("0.1.0".to_string()),
            platform: Some("android".to_string()),
            device_name: Some("Pixel 8".to_string()),
            device_id: Some("device-command".to_string()),
            os_version: Some("15".to_string()),
            runtime_version: Some("0.81.0".to_string()),
            started_at_ms: 1_000,
        }
    }

    fn descriptor(id: &str, name: &str) -> CommandDescriptorPayload {
        CommandDescriptorPayload {
            id: id.to_string(),
            name: name.to_string(),
            description: "Synthetic command".to_string(),
            parameters: vec![CommandParameterPayload {
                name: "scope".to_string(),
                label: "Scope".to_string(),
                parameter_type: CommandParameterType::Select,
                required: true,
                description: None,
                options: Some(vec!["a".to_string(), "b".to_string()]),
            }],
            destructive: false,
            mutating: true,
            shortcut: Some("Ctrl+E".to_string()),
        }
    }

    fn execution(request_id: &str, at_ms: u64) -> CommandExecutionRecord {
        CommandExecutionRecord {
            session_id: "sess-cmd".to_string(),
            request_id: request_id.to_string(),
            command_id: "demo.echo".to_string(),
            command_name: "Echo".to_string(),
            params: json!({
                "scope": "a",
                "password": "raw-param-password",
                "note": "sent Bearer raw-param-token"
            }),
            status: "success".to_string(),
            result: Some(json!({
                "visible": "Synthetic result",
                "password": "raw-result-password",
                "message": "paired with rc_command_secret"
            })),
            result_truncated: false,
            error: None,
            duration_ms: Some(12),
            started_at_ms: at_ms.saturating_sub(10),
            executed_at_ms: at_ms,
        }
    }

    #[test]
    fn sanitizes_execution_results_and_literal_secrets() {
        let mut record = execution("req-1", 100);
        sanitize_command_execution(
            &mut record,
            &StorageConfig::default(),
            &["rc_command_secret"],
        );
        let encoded = serde_json::to_string(&record).expect("serialize");
        assert!(!encoded.contains("raw-param-password"));
        assert!(!encoded.contains("raw-param-token"));
        assert!(!encoded.contains("raw-result-password"));
        assert!(!encoded.contains("rc_command_secret"));
        assert!(encoded.contains("Synthetic result"));
        assert!(encoded.contains("[redacted]"));
    }

    #[tokio::test]
    async fn stores_registry_history_caps_and_isolates_sessions() {
        let storage = Storage::open_in_memory(StorageConfig {
            max_command_history: 2,
            ..StorageConfig::default()
        })
        .expect("storage");
        storage.upsert_session(metadata("sess-cmd"));
        storage.upsert_session(metadata("sess-cmd-other"));
        storage.insert_command_registries(vec![CapturedCommandRegistry {
            event_id: "evt-cmd-reg-1".to_string(),
            session_id: "sess-cmd".to_string(),
            timestamp_ms: 1_000,
            received_at_ms: 1_001,
            registry_revision: 1,
            captured_at_ms: 1_000,
            truncated: false,
            commands: vec![
                descriptor("demo.echo", "Echo"),
                descriptor("demo.reset", "Reset"),
            ],
        }]);
        storage.insert_command_executions(vec![
            execution("req-1", 100),
            execution("req-2", 200),
            execution("req-3", 300),
            // Duplicate request id is ignored rather than overwriting history.
            execution("req-3", 999),
        ]);
        storage.flush().await.expect("flush commands");

        let registry = storage
            .get_command_registry("sess-cmd")
            .await
            .expect("registry")
            .expect("present");
        assert_eq!(registry.commands.len(), 2);
        assert_eq!(registry.commands[0].id, "demo.echo");
        assert_eq!(registry.commands[0].shortcut.as_deref(), Some("Ctrl+E"));
        assert_eq!(
            registry.commands[0].parameters[0].parameter_type,
            CommandParameterType::Select
        );

        let history = storage
            .list_command_history("sess-cmd", None, None)
            .await
            .expect("history");
        assert_eq!(history.len(), 2);
        assert_eq!(history[0].request_id, "req-3");
        assert_eq!(history[0].executed_at_ms, 300);
        assert_eq!(history[1].request_id, "req-2");
        assert!(!serde_json::to_string(&history)
            .expect("serialize history")
            .contains("raw-"));

        let page = storage
            .list_command_history("sess-cmd", Some(1), Some(1))
            .await
            .expect("paged history");
        assert_eq!(page.len(), 1);
        assert_eq!(page[0].request_id, "req-2");

        assert!(storage
            .get_command_registry("sess-cmd-other")
            .await
            .expect("other registry")
            .is_none());
        assert!(storage
            .list_command_history("sess-cmd-other", None, None)
            .await
            .expect("other history")
            .is_empty());
        assert!(storage.get_command_registry("sess-missing").await.is_err());

        storage.insert_command_registries(vec![CapturedCommandRegistry {
            event_id: "evt-cmd-reg-2".to_string(),
            session_id: "sess-cmd".to_string(),
            timestamp_ms: 2_000,
            received_at_ms: 2_001,
            registry_revision: 2,
            captured_at_ms: 2_000,
            truncated: false,
            commands: vec![descriptor("demo.reset", "Reset")],
        }]);
        storage.flush().await.expect("flush replacement");
        let replaced = storage
            .get_command_registry("sess-cmd")
            .await
            .expect("replaced")
            .expect("present");
        assert_eq!(replaced.registry_revision, 2);
        assert_eq!(replaced.commands.len(), 1);
        assert_eq!(replaced.commands[0].id, "demo.reset");
    }
}
