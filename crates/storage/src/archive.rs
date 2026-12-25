//! Versioned portable session archive (`reactocrown.session.v1`) with bounded
//! export/import across every captured inspector plus careful re-sanitization.
//!
//! Archives contain sanitized session metadata and captured details only.
//! Pairing credentials, device aliases and cross-session secrets are never
//! exported. Imports are validated, size-limited, re-redacted and always land
//! in a fresh read-only historical session; duplicate imports receive a copy
//! session id instead of overwriting existing data.

use std::collections::HashMap;

use reactocrown_protocol::{
    MutationDetailPayload, QueryDetailPayload, QueryFetchStatus, QueryMutationStatus, QueryStatus,
    StorageKeyRow, StorageListPage, StorageUnsupportedReason, StorageValueDetail, StorageValueType,
};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

use crate::command::{
    apply_command_executions, apply_command_registries, get_command_registry, list_command_history,
    sanitize_captured_command_registry, sanitize_command_execution, CapturedCommandRegistry,
    CommandExecutionRecord, CommandRegistryRecord,
};
use crate::navigation::{
    apply_navigation_events, get_navigation_integration, get_navigation_state,
    list_navigation_history, sanitize_captured_navigation_event, CapturedNavigationAction,
    CapturedNavigationEvent, CapturedNavigationIntegration, CapturedNavigationNode,
    CapturedNavigationState, NavigationHistoryEntry, NavigationIntegrationSummary,
    NavigationStateRecord,
};
use crate::network::{
    export_session_network, import_network_details, redact_detail, NetworkDetail,
    NetworkExportDocument,
};
use crate::query_inspector::{
    apply_mutation_detail, apply_query_detail, apply_query_events, get_query_integration,
    get_stored_mutation_detail, get_stored_query_detail, list_mutations, list_queries,
    CapturedMutationMetadata, CapturedQueryEvent, CapturedQueryIntegration, CapturedQueryMetadata,
    MutationDetailRecord, MutationSummary, QueryDetailRecord, QueryIntegrationSummary,
    QuerySummary,
};
use crate::redaction::{redact_json_value, redact_text};
use crate::sessions::{clean_import_text, delete_session, resolve_import_session_id};
use crate::state::{
    get_state_store_detail, import_state_store_detail, list_state_stores, StateStoreDetail,
};
use crate::storage_inspector::{
    apply_storage_list_page, apply_storage_provider, apply_storage_value_detail,
    export_session_storage, sanitize_captured_storage_provider, CapturedStorageProvider,
    StorageExportDocument, StorageProviderExport,
};
use crate::{
    get_session_summary, insert_logs, now_ms, sanitize_captured_log, CapturedLog, LogDetail,
    LogSessionSummary, StorageConfig, StorageError,
};

pub const SESSION_ARCHIVE_FORMAT: &str = "reactocrown.session.v1";
pub const SESSION_ARCHIVE_VERSION: u32 = 1;
pub const MAX_IMPORT_RECORDS: usize = 300_000;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SessionArchive {
    pub format: String,
    pub schema_version: u32,
    pub exported_at_ms: u64,
    pub truncated: bool,
    pub session: LogSessionSummary,
    #[serde(default)]
    pub logs: Vec<LogDetail>,
    #[serde(default)]
    pub network: Vec<NetworkDetail>,
    #[serde(default)]
    pub state_stores: Vec<StateStoreDetail>,
    #[serde(default)]
    pub storage_providers: Vec<StorageProviderExport>,
    #[serde(default)]
    pub query_integration: Option<QueryIntegrationSummary>,
    #[serde(default)]
    pub queries: Vec<ArchiveQuery>,
    #[serde(default)]
    pub mutations: Vec<ArchiveMutation>,
    #[serde(default)]
    pub navigation_integration: Option<NavigationIntegrationSummary>,
    #[serde(default)]
    pub navigation_state: Option<NavigationStateRecord>,
    #[serde(default)]
    pub navigation_history: Vec<NavigationHistoryEntry>,
    #[serde(default)]
    pub command_registry: Option<CommandRegistryRecord>,
    #[serde(default)]
    pub command_executions: Vec<CommandExecutionRecord>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveQuery {
    pub summary: QuerySummary,
    #[serde(default)]
    pub detail: Option<QueryDetailRecord>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveMutation {
    pub summary: MutationSummary,
    #[serde(default)]
    pub detail: Option<MutationDetailRecord>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportSessionResult {
    pub session_id: String,
    pub original_session_id: String,
    pub duplicate: bool,
    pub session: LogSessionSummary,
    pub log_count: u64,
    pub network_count: u64,
    pub truncated: bool,
    pub imported_at_ms: u64,
}

fn is_valid_session_id(value: &str) -> bool {
    let count = value.chars().count();
    (1..=64).contains(&count)
        && value
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '.' | '_' | ':' | '-'))
}

fn is_valid_id(value: &str) -> bool {
    let count = value.chars().count();
    (1..=64).contains(&count)
        && value
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '.' | '_' | ':' | '-'))
}

fn validate_archive(archive: &SessionArchive, config: &StorageConfig) -> Result<(), StorageError> {
    if archive.format != SESSION_ARCHIVE_FORMAT {
        return Err(StorageError::ImportInvalidFormat);
    }
    if archive.schema_version != SESSION_ARCHIVE_VERSION {
        return Err(StorageError::ImportUnsupportedVersion);
    }
    if !is_valid_session_id(&archive.session.session_id) || archive.session.started_at_ms == 0 {
        return Err(StorageError::ImportInvalidData);
    }
    if archive.logs.len() > config.max_logs_per_session
        || archive.network.len() > config.max_requests_per_session
        || archive.state_stores.len() > config.max_state_stores_per_session
        || archive.storage_providers.len() > config.max_storage_providers_per_session
        || archive.queries.len() > config.max_queries_per_session
        || archive.mutations.len() > config.max_mutations_per_session
        || archive
            .navigation_state
            .as_ref()
            .is_some_and(|state| state.nodes.len() > config.max_navigation_routes)
        || archive.navigation_history.len() > config.max_navigation_history
        || archive.command_executions.len() > config.max_command_history
    {
        return Err(StorageError::ImportInvalidData);
    }
    let total_records = archive.logs.len()
        + archive.network.len()
        + archive.state_stores.len()
        + archive
            .storage_providers
            .iter()
            .map(|item| item.keys.len())
            .sum::<usize>()
        + archive.queries.len()
        + archive.mutations.len()
        + archive.navigation_history.len()
        + archive.command_executions.len();
    if total_records > MAX_IMPORT_RECORDS {
        return Err(StorageError::ImportInvalidData);
    }
    if archive
        .logs
        .iter()
        .any(|log| log.event_id.is_empty() || log.event_id.chars().count() > 128)
    {
        return Err(StorageError::ImportInvalidData);
    }
    if archive
        .network
        .iter()
        .any(|item| !is_valid_id(&item.request.request_id))
    {
        return Err(StorageError::ImportInvalidData);
    }
    if archive
        .state_stores
        .iter()
        .any(|store| !is_valid_id(&store.store.store_id))
    {
        return Err(StorageError::ImportInvalidData);
    }
    if archive
        .storage_providers
        .iter()
        .any(|provider| !is_valid_id(&provider.provider.provider_id))
    {
        return Err(StorageError::ImportInvalidData);
    }
    if archive
        .queries
        .iter()
        .any(|query| !is_valid_id(&query.summary.query_id))
        || archive
            .mutations
            .iter()
            .any(|mutation| !is_valid_id(&mutation.summary.mutation_id))
    {
        return Err(StorageError::ImportInvalidData);
    }
    if archive.command_registry.as_ref().is_some_and(|registry| {
        registry
            .commands
            .iter()
            .any(|command| !is_valid_id(&command.id))
    }) || archive
        .command_executions
        .iter()
        .any(|execution| !is_valid_id(&execution.request_id) || !is_valid_id(&execution.command_id))
    {
        return Err(StorageError::ImportInvalidData);
    }
    Ok(())
}

/// Parses and validates a bounded session archive without mutating storage.
pub fn parse_session_archive(
    bytes: &[u8],
    config: &StorageConfig,
) -> Result<SessionArchive, StorageError> {
    if bytes.len() > config.max_import_bytes {
        return Err(StorageError::ImportTooLarge);
    }
    let value: serde_json::Value =
        serde_json::from_slice(bytes).map_err(|_| StorageError::ImportInvalidFormat)?;
    let format = value
        .get("format")
        .and_then(serde_json::Value::as_str)
        .ok_or(StorageError::ImportInvalidFormat)?;
    if format != SESSION_ARCHIVE_FORMAT {
        return Err(StorageError::ImportInvalidFormat);
    }
    let version = value
        .get("schemaVersion")
        .and_then(serde_json::Value::as_u64)
        .ok_or(StorageError::ImportInvalidFormat)?;
    if version != u64::from(SESSION_ARCHIVE_VERSION) {
        return Err(StorageError::ImportUnsupportedVersion);
    }
    let archive: SessionArchive =
        serde_json::from_value(value).map_err(|_| StorageError::ImportInvalidData)?;
    validate_archive(&archive, config)?;
    Ok(archive)
}

fn redact_json_strings(value: &mut serde_json::Value, secrets: &[&str]) {
    match value {
        serde_json::Value::String(text) => {
            *text = redact_text(text, secrets);
        }
        serde_json::Value::Array(items) => {
            for item in items {
                redact_json_strings(item, secrets);
            }
        }
        serde_json::Value::Object(map) => {
            let keys: Vec<String> = map.keys().cloned().collect();
            for key in keys {
                let Some(mut entry) = map.remove(&key) else {
                    continue;
                };
                redact_json_value(&mut entry);
                redact_json_strings(&mut entry, secrets);
                let safe_key = redact_text(&key, secrets);
                map.insert(safe_key, entry);
            }
        }
        _ => {}
    }
}

fn redact_json_with_secrets(value: &mut serde_json::Value, secrets: &[&str]) {
    redact_json_value(value);
    redact_json_strings(value, secrets);
}

fn sanitize_state_export(detail: &mut StateStoreDetail, secrets: &[&str]) {
    redact_json_with_secrets(&mut detail.snapshot, secrets);
    detail.store.name = redact_text(&detail.store.name, secrets);
    detail.store.allowed_paths = detail
        .store
        .allowed_paths
        .iter()
        .map(|path| redact_text(path, secrets))
        .collect();
    for change in &mut detail.changes {
        change.path = redact_text(&change.path, secrets);
        if let Some(previous) = &mut change.previous {
            redact_json_with_secrets(previous, secrets);
        }
        if let Some(current) = &mut change.current {
            redact_json_with_secrets(current, secrets);
        }
    }
}

/// Builds a sanitized portable archive for one session. Every section is
/// bounded by the configured export caps and exported `truncated` is true if
/// any section reached its cap.
pub(crate) fn export_session_archive(
    connection: &Connection,
    config: &StorageConfig,
    session_id: &str,
    secrets: &[&str],
) -> Result<SessionArchive, StorageError> {
    let mut session =
        get_session_summary(connection, session_id)?.ok_or(StorageError::SessionNotFound)?;
    session.client_name = redact_text(&session.client_name, secrets);
    session.client_version = redact_text(&session.client_version, secrets);
    session.capabilities = session
        .capabilities
        .iter()
        .map(|item| redact_text(item, secrets))
        .collect();
    if let Some(name) = &mut session.name {
        *name = redact_text(name, secrets);
    }
    for text in [
        &mut session.app_name,
        &mut session.app_version,
        &mut session.platform,
        &mut session.device_name,
        &mut session.device_id,
        &mut session.os_version,
        &mut session.runtime_version,
        &mut session.identity_key,
        &mut session.device_alias,
    ]
    .into_iter()
    .flatten()
    {
        *text = redact_text(text, secrets);
    }
    let mut truncated = false;

    let log_document = crate::export_session(connection, config, session_id)?;
    truncated |= log_document.truncated;
    let mut logs = log_document.logs;
    for log in &mut logs {
        log.message = redact_text(&log.message, secrets);
        if let Some(source) = &mut log.source {
            *source = redact_text(source, secrets);
        }
        if let Some(stack) = &mut log.stack {
            *stack = redact_text(stack, secrets);
        }
        if let Some(args) = &mut log.args {
            redact_json_with_secrets(args, secrets);
        }
    }

    let NetworkExportDocument {
        truncated: network_truncated,
        mut requests,
        ..
    } = export_session_network(connection, config, session_id)?;
    truncated |= network_truncated;
    for request in &mut requests {
        redact_detail(request, secrets);
    }
    let network = requests;

    let mut state_stores = Vec::new();
    for summary in list_state_stores(connection, session_id)? {
        if let Some(mut detail) = get_state_store_detail(connection, session_id, &summary.store_id)?
        {
            if detail.store.change_count > detail.changes.len() as u64 {
                truncated = true;
            }
            sanitize_state_export(&mut detail, secrets);
            state_stores.push(detail);
        }
    }

    let StorageExportDocument {
        truncated: storage_truncated,
        mut providers,
        ..
    } = export_session_storage(connection, config, session_id)?;
    truncated |= storage_truncated;
    for provider in &mut providers {
        provider.provider.name = redact_text(&provider.provider.name, secrets);
        provider.provider.allowed_keys = provider
            .provider
            .allowed_keys
            .iter()
            .map(|key| redact_text(key, secrets))
            .collect();
        for key in &mut provider.keys {
            key.row.key = redact_text(&key.row.key, secrets);
            key.row.preview = redact_text(&key.row.preview, secrets);
            if let Some(value) = &mut key.value {
                redact_json_with_secrets(value, secrets);
            }
        }
    }
    let storage_providers = providers;

    let query_integration = get_query_integration(connection, session_id)?;
    let mut queries = Vec::new();
    for summary in list_queries(connection, session_id)? {
        let detail = if summary.has_detail {
            let mut detail = get_stored_query_detail(connection, session_id, &summary.query_id)?;
            if let Some(detail) = &mut detail {
                redact_json_with_secrets(&mut detail.query_key, secrets);
                redact_json_with_secrets(&mut detail.data, secrets);
                redact_json_with_secrets(&mut detail.error, secrets);
            }
            detail
        } else {
            None
        };
        if summary.has_detail && detail.is_none() {
            truncated = true;
        }
        queries.push(ArchiveQuery { summary, detail });
    }
    let mut mutations = Vec::new();
    for summary in list_mutations(connection, session_id)? {
        let detail = if summary.has_detail {
            let mut detail =
                get_stored_mutation_detail(connection, session_id, &summary.mutation_id)?;
            if let Some(detail) = &mut detail {
                if let Some(key) = &mut detail.mutation_key {
                    redact_json_with_secrets(key, secrets);
                }
                redact_json_with_secrets(&mut detail.variables, secrets);
                redact_json_with_secrets(&mut detail.data, secrets);
                redact_json_with_secrets(&mut detail.error, secrets);
            }
            detail
        } else {
            None
        };
        if summary.has_detail && detail.is_none() {
            truncated = true;
        }
        mutations.push(ArchiveMutation { summary, detail });
    }

    let navigation_integration = get_navigation_integration(connection, session_id)?;
    let navigation_state = get_navigation_state(connection, session_id)?;
    let navigation_history = list_navigation_history(
        connection,
        session_id,
        Some(config.max_navigation_history.min(200) as u32),
        Some(0),
    )?;
    if navigation_integration
        .as_ref()
        .is_some_and(|item| item.captured_history > navigation_history.len() as u64)
        || navigation_state.as_ref().is_some_and(|state| {
            navigation_integration
                .as_ref()
                .is_some_and(|item| item.captured_nodes > state.nodes.len() as u64)
        })
    {
        truncated = true;
    }

    let command_registry = get_command_registry(connection, session_id)?;
    let command_executions = list_command_history(
        connection,
        session_id,
        Some(config.max_command_history.min(200) as u32),
        Some(0),
    )?;

    Ok(SessionArchive {
        format: SESSION_ARCHIVE_FORMAT.to_string(),
        schema_version: SESSION_ARCHIVE_VERSION,
        exported_at_ms: now_ms(),
        truncated,
        session,
        logs,
        network,
        state_stores,
        storage_providers,
        query_integration,
        queries,
        mutations,
        navigation_integration,
        navigation_state,
        navigation_history,
        command_registry,
        command_executions,
    })
}

fn clean_optional(value: Option<&str>, max_chars: usize, secrets: &[&str]) -> Option<String> {
    let cleaned = clean_import_text(value.unwrap_or(""), max_chars, secrets);
    if cleaned.is_empty() {
        None
    } else {
        Some(cleaned)
    }
}

fn insert_imported_session(
    connection: &Connection,
    archive: &SessionArchive,
    session_id: &str,
    secrets: &[&str],
) -> Result<(), StorageError> {
    let source = &archive.session;
    let capabilities: Vec<String> = source
        .capabilities
        .iter()
        .take(32)
        .map(|item| clean_import_text(item, 32, secrets))
        .filter(|item| !item.is_empty())
        .collect();
    let capabilities_json =
        serde_json::to_string(&capabilities).unwrap_or_else(|_| "[]".to_string());
    let started_at_ms = source.started_at_ms.max(1).min(i64::MAX as u64) as i64;
    let ended_at_ms = source
        .ended_at_ms
        .or_else(|| {
            source
                .last_log_at_ms
                .or(source.last_network_at_ms)
                .or(Some(source.started_at_ms))
        })
        .unwrap_or(source.started_at_ms)
        .max(source.started_at_ms)
        .min(i64::MAX as u64) as i64;
    let name = source
        .name
        .as_deref()
        .and_then(|value| clean_optional(Some(value), 80, secrets));
    connection
        .execute(
            "INSERT INTO sessions (
                id, application_ref_id, device_ref_id, client_name, client_version,
                capabilities_json, app_name, app_version, platform, device_name, device_id,
                os_version, runtime_version, started_at_ms, ended_at_ms, event_count,
                dropped_reported, last_log_at_ms, network_count, last_network_at_ms,
                created_at_ms, name, status, imported
             ) VALUES (?1, NULL, NULL, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13,
                0, ?14, NULL, 0, NULL, ?15, ?16, 'imported', 1)",
            params![
                session_id,
                clean_import_text(&source.client_name, 64, secrets),
                clean_import_text(&source.client_version, 32, secrets),
                capabilities_json,
                clean_optional(source.app_name.as_deref(), 128, secrets),
                clean_optional(source.app_version.as_deref(), 64, secrets),
                clean_optional(source.platform.as_deref(), 32, secrets),
                clean_optional(source.device_name.as_deref(), 128, secrets),
                clean_optional(source.device_id.as_deref(), 128, secrets),
                clean_optional(source.os_version.as_deref(), 64, secrets),
                clean_optional(source.runtime_version.as_deref(), 64, secrets),
                started_at_ms,
                ended_at_ms,
                source.dropped_reported.min(1_000_000_000) as i64,
                now_ms() as i64,
                name,
            ],
        )
        .map_err(|_| StorageError::WriteFailed)?;
    Ok(())
}

fn log_detail_to_captured(
    detail: &LogDetail,
    session_id: &str,
    config: &StorageConfig,
    secrets: &[&str],
) -> CapturedLog {
    let args = match &detail.args {
        None | Some(serde_json::Value::Null) => None,
        Some(serde_json::Value::Array(items)) => Some(items.clone()),
        Some(other) => Some(vec![other.clone()]),
    };
    let mut log = CapturedLog {
        event_id: detail.event_id.clone(),
        session_id: session_id.to_string(),
        timestamp_ms: detail.timestamp_ms,
        received_at_ms: detail.received_at_ms.max(1),
        level: detail.level,
        source: detail.source.clone(),
        message: detail.message.clone(),
        args,
        stack: detail.stack.clone(),
        message_truncated: detail.message_truncated,
        args_truncated: detail.args_truncated,
        stack_truncated: detail.stack_truncated,
    };
    sanitize_captured_log(&mut log, config, secrets);
    log
}

fn import_storage_section(
    connection: &mut Connection,
    config: &StorageConfig,
    session_id: &str,
    providers: &[StorageProviderExport],
    secrets: &[&str],
) -> Result<bool, StorageError> {
    let mut truncated = false;
    for provider in providers {
        let summary = &provider.provider;
        let mut captured = CapturedStorageProvider {
            event_id: format!("import-storage-{}", summary.provider_id),
            session_id: session_id.to_string(),
            timestamp_ms: summary.updated_at_ms.max(1),
            received_at_ms: summary.updated_at_ms.max(1),
            provider_id: summary.provider_id.clone(),
            name: summary.name.clone(),
            adapter: summary.adapter.clone(),
            readable_types: summary.readable_types.clone(),
            writable_types: summary.writable_types.clone(),
            mutations_enabled: summary.mutations_enabled,
            allowed_keys: summary.allowed_keys.clone(),
            can_add: summary.can_add,
            can_edit: summary.can_edit,
            can_delete: summary.can_delete,
            can_clear: summary.can_clear,
        };
        sanitize_captured_storage_provider(&mut captured, config, secrets);
        let applied = apply_storage_provider(connection, config, &captured)
            .map_err(|_| StorageError::WriteFailed)?;
        if !applied {
            truncated = true;
            continue;
        }
        let mut rows = Vec::new();
        for key in &provider.keys {
            let Some(value_type) = StorageValueType::parse(&key.row.value_type) else {
                truncated = true;
                continue;
            };
            rows.push(StorageKeyRow {
                key: key.row.key.clone(),
                value_type,
                size_bytes: key.row.size_bytes,
                preview: key.row.preview.clone(),
                masked: key.row.masked,
                truncated: key.row.truncated,
                unsupported_reason: key
                    .row
                    .unsupported_reason
                    .as_deref()
                    .and_then(StorageUnsupportedReason::parse),
            });
        }
        let refreshed_at_ms = summary.refreshed_at_ms.max(1);
        let page = StorageListPage {
            provider_id: summary.provider_id.clone(),
            keys: rows.clone(),
            total_keys: summary.total_keys.max(rows.len() as u64),
            matched_keys: rows.len() as u64,
            scanned_keys: rows.len() as u64,
            has_more: false,
            next_offset: None,
            keys_truncated: provider.provider.keys_truncated,
            refreshed_at_ms,
        };
        if !apply_storage_list_page(
            connection,
            config,
            session_id,
            &page,
            refreshed_at_ms,
            secrets,
        )? {
            truncated = true;
            continue;
        }
        for key in &provider.keys {
            let Some(value) = &key.value else {
                continue;
            };
            let Some(row) = rows.iter().find(|row| row.key == key.row.key) else {
                continue;
            };
            let detail = StorageValueDetail {
                key: key.row.key.clone(),
                value_type: row.value_type,
                size_bytes: key.row.size_bytes,
                preview: key.row.preview.clone(),
                masked: key.row.masked,
                truncated: key.row.truncated,
                unsupported_reason: row.unsupported_reason,
                value: value.clone(),
            };
            let updated_at = key.updated_at_ms.max(1);
            if !apply_storage_value_detail(
                connection,
                config,
                session_id,
                &summary.provider_id,
                &detail,
                updated_at,
                secrets,
            )? {
                truncated = true;
            }
        }
    }
    Ok(truncated)
}

fn import_queries_section(
    connection: &mut Connection,
    config: &StorageConfig,
    session_id: &str,
    archive: &SessionArchive,
    secrets: &[&str],
) -> Result<bool, StorageError> {
    let mut truncated = false;
    let mut events = Vec::new();
    if let Some(integration) = &archive.query_integration {
        events.push(CapturedQueryEvent::Integration(CapturedQueryIntegration {
            event_id: "import-query-integration".to_string(),
            session_id: session_id.to_string(),
            timestamp_ms: integration.updated_at_ms.max(1),
            received_at_ms: integration.updated_at_ms.max(1),
            actions: integration.actions.clone(),
            queries_truncated: integration.queries_truncated,
            mutations_truncated: integration.mutations_truncated,
        }));
    }
    for query in &archive.queries {
        let summary = &query.summary;
        events.push(CapturedQueryEvent::Query(CapturedQueryMetadata {
            event_id: format!("import-query-{}", summary.query_id),
            session_id: session_id.to_string(),
            timestamp_ms: summary.updated_at_ms.max(1),
            received_at_ms: summary.updated_at_ms.max(1),
            query_id: summary.query_id.clone(),
            query_key: summary.query_key.clone(),
            status: summary.status.clone(),
            fetch_status: summary.fetch_status.clone(),
            stale: summary.stale,
            invalidated: summary.invalidated,
            active: summary.active,
            observer_count: summary.observer_count,
            data_updated_at: summary.data_updated_at,
            error_updated_at: summary.error_updated_at,
            fetch_failure_count: summary.fetch_failure_count,
            has_data: summary.has_data,
            has_error: summary.has_error,
        }));
    }
    for mutation in &archive.mutations {
        let summary = &mutation.summary;
        events.push(CapturedQueryEvent::Mutation(CapturedMutationMetadata {
            event_id: format!("import-mutation-{}", summary.mutation_id),
            session_id: session_id.to_string(),
            timestamp_ms: summary.updated_at_ms.max(1),
            received_at_ms: summary.updated_at_ms.max(1),
            mutation_id: summary.mutation_id.clone(),
            mutation_key: summary.mutation_key.clone(),
            status: summary.status.clone(),
            paused: summary.paused,
            submitted_at: summary.submitted_at,
            failure_count: summary.failure_count,
            has_variables: summary.has_variables,
            has_data: summary.has_data,
            has_error: summary.has_error,
        }));
    }
    apply_query_events(connection, config, events).map_err(|_| StorageError::WriteFailed)?;

    for query in &archive.queries {
        let Some(detail) = &query.detail else {
            if query.summary.has_detail {
                truncated = true;
            }
            continue;
        };
        let Some(status) = QueryStatus::parse(&detail.status) else {
            truncated = true;
            continue;
        };
        let Some(fetch_status) = QueryFetchStatus::parse(&detail.fetch_status) else {
            truncated = true;
            continue;
        };
        let payload = QueryDetailPayload {
            query_id: detail.query_id.clone(),
            query_key: detail.query_key.clone(),
            status,
            fetch_status,
            stale: detail.stale,
            invalidated: detail.invalidated,
            active: detail.active,
            observer_count: detail.observer_count.min(u32::MAX as u64) as u32,
            data_updated_at: detail.data_updated_at,
            error_updated_at: detail.error_updated_at,
            fetch_failure_count: detail.fetch_failure_count,
            has_data: detail.has_data,
            has_error: detail.has_error,
            data: detail.data.clone(),
            data_truncated: detail.data_truncated,
            data_bytes: detail.data_bytes,
            error: detail.error.clone(),
            error_truncated: detail.error_truncated,
            config: detail.config.clone(),
            captured_at_ms: detail.captured_at_ms.max(1),
        };
        let applied = apply_query_detail(
            connection,
            config,
            session_id,
            &payload,
            detail.updated_at_ms.max(1),
            secrets,
        )?;
        if !applied {
            truncated = true;
        }
    }
    for mutation in &archive.mutations {
        let Some(detail) = &mutation.detail else {
            if mutation.summary.has_detail {
                truncated = true;
            }
            continue;
        };
        let Some(status) = QueryMutationStatus::parse(&detail.status) else {
            truncated = true;
            continue;
        };
        let payload = MutationDetailPayload {
            mutation_id: detail.mutation_id.clone(),
            mutation_key: detail.mutation_key.clone(),
            status,
            paused: detail.paused,
            submitted_at: detail.submitted_at,
            failure_count: detail.failure_count,
            has_variables: detail.has_variables,
            has_data: detail.has_data,
            has_error: detail.has_error,
            variables: detail.variables.clone(),
            variables_truncated: detail.variables_truncated,
            variables_bytes: detail.variables_bytes,
            data: detail.data.clone(),
            data_truncated: detail.data_truncated,
            data_bytes: detail.data_bytes,
            error: detail.error.clone(),
            error_truncated: detail.error_truncated,
            captured_at_ms: detail.captured_at_ms.max(1),
        };
        let applied = apply_mutation_detail(
            connection,
            config,
            session_id,
            &payload,
            detail.updated_at_ms.max(1),
            secrets,
        )?;
        if !applied {
            truncated = true;
        }
    }
    Ok(truncated)
}

fn import_navigation_section(
    connection: &mut Connection,
    config: &StorageConfig,
    session_id: &str,
    archive: &SessionArchive,
    secrets: &[&str],
) -> Result<bool, StorageError> {
    let mut events = Vec::new();
    if let Some(integration) = &archive.navigation_integration {
        events.push(CapturedNavigationEvent::Integration(
            CapturedNavigationIntegration {
                event_id: "import-navigation-integration".to_string(),
                session_id: session_id.to_string(),
                timestamp_ms: integration.updated_at_ms.max(1),
                received_at_ms: integration.updated_at_ms.max(1),
                provider: integration.provider.clone(),
                hierarchy: integration.hierarchy,
                stack: integration.stack,
                tabs: integration.tabs,
                params: integration.params,
            },
        ));
    }
    if let Some(state) = &archive.navigation_state {
        events.push(CapturedNavigationEvent::State(CapturedNavigationState {
            event_id: "import-navigation-state".to_string(),
            session_id: session_id.to_string(),
            timestamp_ms: state.updated_at_ms.max(1),
            received_at_ms: state.updated_at_ms.max(1),
            state_revision: state.state_revision.max(1),
            current_route_id: state.current_route_id.clone(),
            previous_route_id: state.previous_route_id.clone(),
            captured_at_ms: state.captured_at_ms.max(1),
            routes_truncated: state.routes_truncated,
            nodes: state
                .nodes
                .iter()
                .map(|node| CapturedNavigationNode {
                    node_id: node.node_id.clone(),
                    parent_id: node.parent_id.clone(),
                    kind: node.kind.clone(),
                    navigator_type: node.navigator_type.clone(),
                    name: node.name.clone(),
                    path: node.path.clone(),
                    depth: node.depth,
                    active: node.active,
                    stack_index: node.stack_index,
                    tab_index: node.tab_index,
                    params: Some(node.params.clone()),
                    params_truncated: node.params_truncated,
                })
                .collect(),
        }));
    }
    for entry in &archive.navigation_history {
        events.push(CapturedNavigationEvent::Action(CapturedNavigationAction {
            event_id: entry.event_id.clone(),
            session_id: session_id.to_string(),
            timestamp_ms: entry.timestamp_ms.max(1),
            received_at_ms: entry.received_at_ms.max(1),
            action_id: entry.event_id.clone(),
            kind: entry.kind.clone(),
            from_label: entry.from_label.clone(),
            from_path: entry.from_path.clone(),
            to_label: entry.to_label.clone(),
            to_path: entry.to_path.clone(),
            to_route_id: entry.to_route_id.clone(),
            stack_depth: entry.stack_depth,
            action_timestamp_ms: entry.timestamp_ms.max(1),
        }));
    }
    for event in &mut events {
        sanitize_captured_navigation_event(event, config, secrets);
    }
    let expected = events.len() as u64;
    let applied = apply_navigation_events(connection, config, events)
        .map_err(|_| StorageError::WriteFailed)?;
    Ok(applied < expected)
}

fn import_commands_section(
    connection: &mut Connection,
    config: &StorageConfig,
    session_id: &str,
    archive: &SessionArchive,
    secrets: &[&str],
) -> Result<bool, StorageError> {
    let mut truncated = false;
    if let Some(registry) = &archive.command_registry {
        let mut captured = CapturedCommandRegistry {
            event_id: "import-command-registry".to_string(),
            session_id: session_id.to_string(),
            timestamp_ms: registry.updated_at_ms.max(1),
            received_at_ms: registry.updated_at_ms.max(1),
            registry_revision: registry.registry_revision.max(1),
            captured_at_ms: registry.captured_at_ms.max(1),
            truncated: registry.truncated,
            commands: registry.commands.clone(),
        };
        sanitize_captured_command_registry(&mut captured, config, secrets);
        truncated |= captured.truncated;
        apply_command_registries(connection, config, vec![captured])
            .map_err(|_| StorageError::WriteFailed)?;
    }
    let mut executions: Vec<CommandExecutionRecord> = archive
        .command_executions
        .iter()
        .cloned()
        .map(|mut execution| {
            execution.session_id = session_id.to_string();
            sanitize_command_execution(&mut execution, config, secrets);
            execution
        })
        .collect();
    if executions.len() > config.max_command_history {
        executions.truncate(config.max_command_history);
        truncated = true;
    }
    if !executions.is_empty() {
        apply_command_executions(connection, config, executions)
            .map_err(|_| StorageError::WriteFailed)?;
    }
    Ok(truncated)
}

/// Imports a validated archive into a brand new historical session. Existing
/// sessions are never modified; duplicate original ids receive a copy id.
#[allow(clippy::too_many_arguments)]
pub(crate) fn import_session_archive(
    connection: &mut Connection,
    config: &StorageConfig,
    archive: &SessionArchive,
    secrets: &[&str],
    session_counts: &mut HashMap<String, i64>,
    total_count: &mut i64,
    network_session_counts: &mut HashMap<String, i64>,
    network_total_count: &mut i64,
) -> Result<ImportSessionResult, StorageError> {
    let import_config = StorageConfig {
        reveal_sensitive_values: false,
        ..config.clone()
    };
    let config = &import_config;
    validate_archive(archive, config)?;
    let (new_session_id, duplicate) =
        resolve_import_session_id(connection, &archive.session.session_id)?;
    let _ = total_count;
    let _ = network_total_count;
    let result = (|| -> Result<ImportSessionResult, StorageError> {
        insert_imported_session(connection, archive, &new_session_id, secrets)?;
        let mut truncated = archive.truncated;

        let mut logs: Vec<CapturedLog> = archive
            .logs
            .iter()
            .map(|log| log_detail_to_captured(log, &new_session_id, config, secrets))
            .collect();
        if logs.len() > config.max_logs_per_session {
            logs.truncate(config.max_logs_per_session);
            truncated = true;
        }
        if !logs.is_empty() {
            insert_logs(connection, config, logs, session_counts, total_count)
                .map_err(|_| StorageError::WriteFailed)?;
        }
        if archive.network.len() > config.max_requests_per_session {
            truncated = true;
        }
        let network_slice = if archive.network.len() > config.max_requests_per_session {
            &archive.network[..config.max_requests_per_session]
        } else {
            &archive.network[..]
        };
        import_network_details(connection, config, &new_session_id, network_slice, secrets)?;

        for store in &archive.state_stores {
            if !import_state_store_detail(connection, config, &new_session_id, store, secrets)? {
                truncated = true;
            }
        }
        truncated |= import_storage_section(
            connection,
            config,
            &new_session_id,
            &archive.storage_providers,
            secrets,
        )?;
        truncated |= import_queries_section(connection, config, &new_session_id, archive, secrets)?;
        truncated |=
            import_navigation_section(connection, config, &new_session_id, archive, secrets)?;
        truncated |=
            import_commands_section(connection, config, &new_session_id, archive, secrets)?;

        connection
            .execute(
                "UPDATE sessions SET
                    event_count = (SELECT COUNT(*) FROM log_events WHERE session_id = ?1),
                    network_count = (SELECT COUNT(*) FROM network_requests WHERE session_id = ?1),
                    last_log_at_ms = (SELECT MAX(timestamp_ms) FROM log_events WHERE session_id = ?1),
                    last_network_at_ms = (SELECT MAX(started_at_ms) FROM network_requests WHERE session_id = ?1)
                 WHERE id = ?1",
                params![new_session_id],
            )
            .map_err(|_| StorageError::WriteFailed)?;
        let log_count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM log_events WHERE session_id = ?1",
                params![new_session_id],
                |row| row.get(0),
            )
            .unwrap_or(0);
        let network_count: i64 = connection
            .query_row(
                "SELECT COUNT(*) FROM network_requests WHERE session_id = ?1",
                params![new_session_id],
                |row| row.get(0),
            )
            .unwrap_or(0);
        session_counts.insert(new_session_id.clone(), log_count);
        network_session_counts.insert(new_session_id.clone(), network_count);
        let session =
            get_session_summary(connection, &new_session_id)?.ok_or(StorageError::WriteFailed)?;
        Ok(ImportSessionResult {
            session_id: new_session_id.clone(),
            original_session_id: archive.session.session_id.clone(),
            duplicate,
            session,
            log_count: log_count.max(0) as u64,
            network_count: network_count.max(0) as u64,
            truncated,
            imported_at_ms: now_ms(),
        })
    })();
    if result.is_err() {
        let _ = delete_session(connection, &new_session_id);
        session_counts.remove(&new_session_id);
        network_session_counts.remove(&new_session_id);
    }
    result
}
