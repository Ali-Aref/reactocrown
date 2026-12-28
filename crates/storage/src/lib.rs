//! Local SQLite persistence for ReactoCrown captured logs.
//!
//! A dedicated worker thread owns the `rusqlite::Connection`; producers only
//! enqueue bounded commands. Writes are grouped in transactions, queries use
//! keyset cursors over indexed sessions and retention is enforced per session
//! and globally. The database path stays inside the desktop app-data directory
//! and is never exposed to the webview.

use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{SystemTime, UNIX_EPOCH};

use reactocrown_protocol::LogLevel;
use rusqlite::types::Value as SqlValue;
use rusqlite::{params, params_from_iter, Connection, OptionalExtension, Transaction};
use serde::{Deserialize, Serialize};
use serde_json::Value as JsonValue;
use thiserror::Error;
use tokio::sync::{mpsc, oneshot};

mod archive;
mod command;
mod navigation;
mod network;
mod overview;
mod query_inspector;
mod sessions;
mod state;
mod storage_inspector;

pub use archive::{
    parse_session_archive, ArchiveMutation, ArchiveQuery, ImportSessionResult, SessionArchive,
    SESSION_ARCHIVE_FORMAT, SESSION_ARCHIVE_VERSION,
};
use command::{
    apply_command_executions, apply_command_registries, get_command_registry, list_command_history,
};
pub use command::{
    sanitize_captured_command_registry, sanitize_command_execution, CapturedCommandRegistry,
    CommandExecutionRecord, CommandRegistryRecord, DEFAULT_MAX_COMMAND_HISTORY,
    MAX_COMMAND_HISTORY_CEILING,
};
use navigation::{
    apply_navigation_events, get_navigation_integration, get_navigation_state,
    list_navigation_history,
};
pub use navigation::{
    sanitize_captured_navigation_event, CapturedNavigationAction, CapturedNavigationEvent,
    CapturedNavigationIntegration, CapturedNavigationNode, CapturedNavigationState,
    NavigationHistoryEntry, NavigationIntegrationSummary, NavigationNodeRecord,
    NavigationStateRecord, DEFAULT_MAX_NAVIGATION_HISTORY, DEFAULT_MAX_NAVIGATION_PARAM_BYTES,
    DEFAULT_MAX_NAVIGATION_ROUTES, MAX_NAVIGATION_PARAM_BYTES_CEILING,
};
use network::{
    apply_network_events, clear_session_network, export_network_request, export_session_network,
    get_network_detail, interrupt_live_websockets, mark_all_network_interrupted,
    mark_session_network_interrupted, query_network, query_network_rows,
};
pub use network::{
    sanitize_captured_network_cancel, sanitize_captured_network_complete,
    sanitize_captured_network_event, sanitize_captured_network_failure,
    sanitize_captured_network_start, sanitize_captured_network_websocket_start,
    sanitize_websocket_endpoint, CapturedNetworkCancel, CapturedNetworkComplete,
    CapturedNetworkEvent, CapturedNetworkFailure, CapturedNetworkStart,
    CapturedNetworkWebSocketEnd, CapturedNetworkWebSocketOpen, CapturedNetworkWebSocketStart,
    ClearNetworkResult, NetworkDetail, NetworkDirection, NetworkExportDocument, NetworkFacets,
    NetworkPage, NetworkQuery, NetworkRequestExportDocument, NetworkRequestState, NetworkRow,
    NetworkSortField, SortDirection, DEFAULT_MAX_EXPORT_REQUESTS, DEFAULT_MAX_REQUESTS_PER_SESSION,
    DEFAULT_MAX_TOTAL_REQUESTS,
};
use overview::query_session_overview;
pub use overview::{
    ActivityBucket, HttpStatusCounts, SessionOverview, OVERVIEW_ACTIVITY_BUCKETS,
    OVERVIEW_ACTIVITY_BUCKET_MS, OVERVIEW_RECENT_LIMIT,
};
use query_inspector::{
    apply_mutation_detail, apply_query_detail, apply_query_events, get_query_integration,
    get_stored_mutation_detail, get_stored_query_detail, list_mutations, list_queries,
};
pub use query_inspector::{
    sanitize_captured_query_event, CapturedMutationMetadata, CapturedQueryEvent,
    CapturedQueryIntegration, CapturedQueryMetadata, CapturedQueryRemoved, MutationDetailRecord,
    MutationSummary, QueryDetailRecord, QueryIntegrationSummary, QuerySummary,
    DEFAULT_MAX_MUTATIONS_PER_SESSION, DEFAULT_MAX_QUERIES_PER_SESSION,
    DEFAULT_MAX_QUERY_VALUE_BYTES, MAX_QUERY_VALUE_BYTES_CEILING,
};
use sessions::{
    delete_session, enforce_session_limits, list_session_library, recover_sessions_on_open,
    rename_session, search_session_data, session_status_parse, session_storage_usage,
};
pub use sessions::{
    DeletedSession, LogSearchHit, NetworkSearchHit, SessionLibraryEntry, SessionLibraryPage,
    SessionLibraryQuery, SessionSearchResults, SessionStatus, SessionStorageUsage,
    MAX_SESSION_LIBRARY_LIMIT, MAX_SESSION_SEARCH_QUERY_CHARS,
};
use state::{apply_state_events, get_state_store_detail, list_state_stores};
pub use state::{
    sanitize_captured_state_event, sanitize_captured_state_snapshot,
    sanitize_captured_state_update, CapturedStateChange, CapturedStateEvent, CapturedStateSnapshot,
    CapturedStateUpdate, StateChangeRecord, StateStoreDetail, StateStoreSummary,
    DEFAULT_MAX_STATE_CHANGES_PER_STORE, DEFAULT_MAX_STATE_STORES_PER_SESSION,
    MAX_STATE_SNAPSHOT_BYTES, MAX_STATE_STRING_CHARS, MAX_STATE_VALUE_BYTES,
    STATE_RECENT_CHANGES_LIMIT,
};
use storage_inspector::{
    apply_storage_list_page, apply_storage_provider, apply_storage_value_detail,
    clear_storage_provider_keys, delete_storage_key, export_session_storage,
    get_storage_key_detail, list_storage_providers, query_storage_keys,
};
pub use storage_inspector::{
    sanitize_captured_storage_provider, CapturedStorageProvider, StorageExportDocument,
    StorageKeyDetail, StorageKeyPage, StorageKeyQuery, StorageProviderExport,
    StorageProviderSummary, StoredStorageKeyRow, DEFAULT_MAX_STORAGE_EXPORT_KEYS,
    DEFAULT_MAX_STORAGE_KEYS_PER_PROVIDER, DEFAULT_MAX_STORAGE_PROVIDERS_PER_SESSION,
    DEFAULT_MAX_STORAGE_VALUE_BYTES, DEFAULT_STORAGE_KEY_PAGE_LIMIT, MAX_STORAGE_KEY_PAGE_LIMIT,
    MAX_STORAGE_VALUE_BYTES,
};

pub const MAX_MESSAGE_CHARS: usize = 8192;
pub const MAX_STACK_CHARS: usize = 8192;
pub const MAX_SOURCE_CHARS: usize = 128;
pub const MAX_ARGS_JSON_BYTES: usize = 32 * 1024;
pub const MAX_PREVIEW_CHARS: usize = 300;
pub const DEFAULT_MAX_LOGS_PER_SESSION: usize = 100_000;
pub const DEFAULT_MAX_TOTAL_LOGS: usize = 200_000;
pub const DEFAULT_RETENTION_DAYS: u32 = 14;
pub const DEFAULT_MAX_EXPORT_LOGS: usize = 100_000;
pub const DEFAULT_CHANNEL_CAPACITY: usize = 512;
pub const MAX_PAGE_LIMIT: u32 = 500;
pub const MAX_SESSION_LIST_LIMIT: u32 = 50;
pub const DEFAULT_MAX_SESSIONS: usize = 200;
pub const DEFAULT_MAX_TOTAL_SESSION_BYTES: u64 = 512 * 1024 * 1024;
pub const DEFAULT_MAX_IMPORT_BYTES: usize = 64 * 1024 * 1024;
pub const DEFAULT_MAX_EXPORT_BYTES: usize = 128 * 1024 * 1024;

const DAY_MS: u64 = 24 * 60 * 60 * 1000;

#[derive(Debug, Error, Clone, PartialEq, Eq)]
pub enum StorageError {
    #[error("Local log storage is unavailable.")]
    Unavailable,
    #[error("Local log storage could not be opened.")]
    OpenFailed,
    #[error("Local log storage could not read logs.")]
    ReadFailed,
    #[error("Local log storage could not save logs.")]
    WriteFailed,
    #[error("Local log storage queue is full; new logs could not be queued.")]
    QueueFull,
    #[error("Session not found.")]
    SessionNotFound,
    #[error("Invalid log query.")]
    InvalidQuery,
    #[error("Invalid session name.")]
    InvalidSessionName,
    #[error("The import file is too large for the configured limit.")]
    ImportTooLarge,
    #[error("The import file is not a ReactoCrown session archive.")]
    ImportInvalidFormat,
    #[error("The import archive version is not supported by this build.")]
    ImportUnsupportedVersion,
    #[error("The import archive is malformed or exceeds capture limits.")]
    ImportInvalidData,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageConfig {
    pub max_logs_per_session: usize,
    pub max_total_logs: usize,
    pub retention_days: u32,
    pub max_message_chars: usize,
    pub max_args_bytes: usize,
    pub max_export_logs: usize,
    pub max_requests_per_session: usize,
    pub max_total_requests: usize,
    pub max_export_requests: usize,
    pub channel_capacity: usize,
    pub max_state_changes_per_store: usize,
    pub max_state_stores_per_session: usize,
    pub max_state_snapshot_bytes: usize,
    pub max_state_value_bytes: usize,
    pub max_storage_providers_per_session: usize,
    pub max_storage_keys_per_provider: usize,
    pub max_storage_value_bytes: usize,
    pub max_storage_preview_chars: usize,
    pub max_storage_export_keys: usize,
    pub max_queries_per_session: usize,
    pub max_mutations_per_session: usize,
    pub max_query_value_bytes: usize,
    pub max_navigation_routes: usize,
    pub max_navigation_history: usize,
    pub max_navigation_param_bytes: usize,
    pub max_command_history: usize,
    pub max_sessions: usize,
    pub max_total_session_bytes: u64,
    pub max_import_bytes: usize,
    pub max_export_bytes: usize,
}

impl Default for StorageConfig {
    fn default() -> Self {
        Self {
            max_logs_per_session: DEFAULT_MAX_LOGS_PER_SESSION,
            max_total_logs: DEFAULT_MAX_TOTAL_LOGS,
            retention_days: DEFAULT_RETENTION_DAYS,
            max_message_chars: MAX_MESSAGE_CHARS,
            max_args_bytes: MAX_ARGS_JSON_BYTES,
            max_export_logs: DEFAULT_MAX_EXPORT_LOGS,
            max_requests_per_session: DEFAULT_MAX_REQUESTS_PER_SESSION,
            max_total_requests: DEFAULT_MAX_TOTAL_REQUESTS,
            max_export_requests: DEFAULT_MAX_EXPORT_REQUESTS,
            channel_capacity: DEFAULT_CHANNEL_CAPACITY,
            max_state_changes_per_store: DEFAULT_MAX_STATE_CHANGES_PER_STORE,
            max_state_stores_per_session: DEFAULT_MAX_STATE_STORES_PER_SESSION,
            max_state_snapshot_bytes: MAX_STATE_SNAPSHOT_BYTES,
            max_state_value_bytes: MAX_STATE_VALUE_BYTES,
            max_storage_providers_per_session: DEFAULT_MAX_STORAGE_PROVIDERS_PER_SESSION,
            max_storage_keys_per_provider: DEFAULT_MAX_STORAGE_KEYS_PER_PROVIDER,
            max_storage_value_bytes: DEFAULT_MAX_STORAGE_VALUE_BYTES,
            max_storage_preview_chars: 160,
            max_storage_export_keys: DEFAULT_MAX_STORAGE_EXPORT_KEYS,
            max_queries_per_session: DEFAULT_MAX_QUERIES_PER_SESSION,
            max_mutations_per_session: DEFAULT_MAX_MUTATIONS_PER_SESSION,
            max_query_value_bytes: DEFAULT_MAX_QUERY_VALUE_BYTES,
            max_navigation_routes: DEFAULT_MAX_NAVIGATION_ROUTES,
            max_navigation_history: DEFAULT_MAX_NAVIGATION_HISTORY,
            max_navigation_param_bytes: DEFAULT_MAX_NAVIGATION_PARAM_BYTES,
            max_command_history: DEFAULT_MAX_COMMAND_HISTORY,
            max_sessions: DEFAULT_MAX_SESSIONS,
            max_total_session_bytes: DEFAULT_MAX_TOTAL_SESSION_BYTES,
            max_import_bytes: DEFAULT_MAX_IMPORT_BYTES,
            max_export_bytes: DEFAULT_MAX_EXPORT_BYTES,
        }
    }
}

impl StorageConfig {
    fn normalized(mut self) -> Self {
        self.max_logs_per_session = self.max_logs_per_session.max(1);
        self.max_total_logs = self.max_total_logs.max(1);
        self.max_requests_per_session = self.max_requests_per_session.max(1);
        self.max_total_requests = self.max_total_requests.max(1);
        self.max_message_chars = self.max_message_chars.clamp(256, MAX_MESSAGE_CHARS);
        self.max_args_bytes = self.max_args_bytes.clamp(1024, 64 * 1024);
        self.max_export_logs = self.max_export_logs.max(1);
        self.max_export_requests = self.max_export_requests.max(1);
        self.channel_capacity = self.channel_capacity.clamp(16, 4096);
        self.max_state_changes_per_store = self.max_state_changes_per_store.clamp(1, 1000);
        self.max_state_stores_per_session = self.max_state_stores_per_session.clamp(1, 256);
        self.max_state_snapshot_bytes = self
            .max_state_snapshot_bytes
            .clamp(1024, MAX_STATE_SNAPSHOT_BYTES);
        self.max_state_value_bytes = self.max_state_value_bytes.clamp(512, MAX_STATE_VALUE_BYTES);
        self.max_storage_providers_per_session =
            self.max_storage_providers_per_session.clamp(1, 64);
        self.max_storage_keys_per_provider = self.max_storage_keys_per_provider.clamp(1, 20_000);
        self.max_storage_value_bytes = self
            .max_storage_value_bytes
            .clamp(1024, MAX_STORAGE_VALUE_BYTES);
        self.max_storage_preview_chars = self.max_storage_preview_chars.clamp(32, 192);
        self.max_storage_export_keys = self.max_storage_export_keys.clamp(1, 20_000);
        self.max_queries_per_session = self.max_queries_per_session.clamp(1, 1000);
        self.max_mutations_per_session = self.max_mutations_per_session.clamp(1, 500);
        self.max_query_value_bytes = self
            .max_query_value_bytes
            .clamp(1024, MAX_QUERY_VALUE_BYTES_CEILING);
        self.max_navigation_routes = self.max_navigation_routes.clamp(1, 200);
        self.max_navigation_history = self.max_navigation_history.clamp(1, 1000);
        self.max_navigation_param_bytes = self
            .max_navigation_param_bytes
            .clamp(256, MAX_NAVIGATION_PARAM_BYTES_CEILING);
        self.max_command_history = self
            .max_command_history
            .clamp(1, MAX_COMMAND_HISTORY_CEILING);
        self.max_sessions = self.max_sessions.clamp(1, 5000);
        self.max_total_session_bytes = self
            .max_total_session_bytes
            .clamp(1024, 8 * 1024 * 1024 * 1024);
        self.max_import_bytes = self.max_import_bytes.clamp(512, 256 * 1024 * 1024);
        self.max_export_bytes = self.max_export_bytes.clamp(1024, 512 * 1024 * 1024);
        self
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct StorageHealth {
    pub ok: bool,
    pub error: Option<String>,
    pub dropped_writes: u64,
    pub write_batches: u64,
    pub log_events_written: u64,
    pub network_requests_written: u64,
}

impl StorageHealth {
    fn initial() -> Self {
        Self {
            ok: true,
            error: None,
            dropped_writes: 0,
            write_batches: 0,
            log_events_written: 0,
            network_requests_written: 0,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionMetadata {
    pub session_id: String,
    pub client_name: String,
    pub client_version: String,
    pub capabilities: Vec<String>,
    pub app_name: Option<String>,
    pub app_version: Option<String>,
    pub platform: Option<String>,
    pub device_name: Option<String>,
    pub device_id: Option<String>,
    pub os_version: Option<String>,
    pub runtime_version: Option<String>,
    pub started_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapturedLog {
    pub event_id: String,
    pub session_id: String,
    pub timestamp_ms: u64,
    pub received_at_ms: u64,
    pub level: LogLevel,
    pub source: Option<String>,
    pub message: String,
    pub args: Option<Vec<JsonValue>>,
    pub stack: Option<String>,
    #[serde(default)]
    pub message_truncated: bool,
    #[serde(default)]
    pub args_truncated: bool,
    #[serde(default)]
    pub stack_truncated: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PageDirection {
    Latest,
    Older,
    Newer,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LogQuery {
    pub session_id: String,
    pub direction: PageDirection,
    #[serde(default)]
    pub cursor_id: Option<i64>,
    #[serde(default = "default_page_limit")]
    pub limit: u32,
    #[serde(default)]
    pub level: Option<LogLevel>,
    #[serde(default)]
    pub source: Option<String>,
    #[serde(default)]
    pub search: Option<String>,
}

fn default_page_limit() -> u32 {
    250
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct LevelCounts {
    pub trace: u64,
    pub debug: u64,
    pub info: u64,
    pub warning: u64,
    pub error: u64,
}

impl LevelCounts {
    fn add(&mut self, level: LogLevel, count: u64) {
        match level {
            LogLevel::Trace => self.trace = self.trace.saturating_add(count),
            LogLevel::Debug => self.debug = self.debug.saturating_add(count),
            LogLevel::Info => self.info = self.info.saturating_add(count),
            LogLevel::Warning => self.warning = self.warning.saturating_add(count),
            LogLevel::Error => self.error = self.error.saturating_add(count),
        }
    }

    fn total(&self) -> u64 {
        self.trace
            .saturating_add(self.debug)
            .saturating_add(self.info)
            .saturating_add(self.warning)
            .saturating_add(self.error)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LogFacets {
    pub total: u64,
    pub by_level: LevelCounts,
    pub sources: Vec<String>,
    pub dropped_reported: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LogRow {
    pub id: i64,
    pub event_id: String,
    pub session_id: String,
    pub timestamp_ms: u64,
    pub received_at_ms: u64,
    pub level: LogLevel,
    pub source: Option<String>,
    pub message_preview: String,
    pub preview_truncated: bool,
    pub repeat_key: String,
    pub args_present: bool,
    pub stack_present: bool,
    pub message_truncated: bool,
    pub args_truncated: bool,
    pub stack_truncated: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LogPage {
    pub session_id: String,
    pub rows: Vec<LogRow>,
    pub has_older: bool,
    pub has_newer: bool,
    pub matched_count: u64,
    pub facets: LogFacets,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LogDetail {
    pub id: i64,
    pub event_id: String,
    pub session_id: String,
    pub timestamp_ms: u64,
    pub received_at_ms: u64,
    pub level: LogLevel,
    pub source: Option<String>,
    pub message: String,
    pub message_truncated: bool,
    pub args: Option<JsonValue>,
    pub args_truncated: bool,
    pub stack: Option<String>,
    pub stack_truncated: bool,
    pub repeat_key: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LogSessionSummary {
    pub session_id: String,
    pub app_name: Option<String>,
    pub app_version: Option<String>,
    pub device_name: Option<String>,
    pub platform: Option<String>,
    pub os_version: Option<String>,
    pub client_name: String,
    pub client_version: String,
    pub started_at_ms: u64,
    pub ended_at_ms: Option<u64>,
    pub log_count: u64,
    pub network_count: u64,
    #[serde(default)]
    pub websocket_count: u64,
    pub dropped_reported: u64,
    pub last_log_at_ms: Option<u64>,
    pub last_network_at_ms: Option<u64>,
    #[serde(default)]
    pub identity_key: Option<String>,
    #[serde(default)]
    pub device_alias: Option<String>,
    #[serde(default)]
    pub capabilities: Vec<String>,
    #[serde(default)]
    pub device_id: Option<String>,
    #[serde(default)]
    pub runtime_version: Option<String>,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub status: SessionStatus,
    #[serde(default)]
    pub imported: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceAlias {
    pub identity_key: String,
    pub alias: String,
}

pub const MAX_DEVICE_ALIAS_CHARS: usize = 64;
pub const MAX_DEVICE_ALIAS_KEY_CHARS: usize = 256;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClearLogsResult {
    pub session_id: String,
    pub cleared: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LogExportDocument {
    pub format: &'static str,
    pub exported_at_ms: u64,
    pub truncated: bool,
    pub session: LogSessionSummary,
    pub logs: Vec<LogDetail>,
}

#[derive(Debug)]
enum Command {
    UpsertSession(SessionMetadata),
    FindResumableSession {
        token_hash: Vec<u8>,
        reply: oneshot::Sender<Result<Option<String>, StorageError>>,
    },
    SaveResumableSession {
        metadata: SessionMetadata,
        token_hash: Vec<u8>,
        reply: oneshot::Sender<Result<(), StorageError>>,
    },
    EndSession {
        session_id: String,
        ended_at_ms: u64,
    },
    RecordDropped {
        session_id: String,
        dropped: u64,
    },
    InsertLogs(Vec<CapturedLog>),
    InsertNetworkEvents(Vec<CapturedNetworkEvent>),
    InterruptLiveWebSockets {
        ended_at_ms: u64,
    },
    InsertStateEvents(Vec<CapturedStateEvent>),
    InsertStorageProviders(Vec<CapturedStorageProvider>),
    InsertQueryEvents(Vec<CapturedQueryEvent>),
    InsertNavigationEvents(Vec<CapturedNavigationEvent>),
    GetNavigationIntegration {
        session_id: String,
        reply: oneshot::Sender<Result<Option<NavigationIntegrationSummary>, StorageError>>,
    },
    GetNavigationState {
        session_id: String,
        reply: oneshot::Sender<Result<Option<NavigationStateRecord>, StorageError>>,
    },
    ListNavigationHistory {
        session_id: String,
        limit: Option<u32>,
        offset: Option<u32>,
        reply: oneshot::Sender<Result<Vec<NavigationHistoryEntry>, StorageError>>,
    },
    InsertCommandRegistries(Vec<CapturedCommandRegistry>),
    InsertCommandExecutions(Vec<CommandExecutionRecord>),
    GetCommandRegistry {
        session_id: String,
        reply: oneshot::Sender<Result<Option<CommandRegistryRecord>, StorageError>>,
    },
    ListCommandHistory {
        session_id: String,
        limit: Option<u32>,
        offset: Option<u32>,
        reply: oneshot::Sender<Result<Vec<CommandExecutionRecord>, StorageError>>,
    },
    GetQueryIntegration {
        session_id: String,
        reply: oneshot::Sender<Result<Option<QueryIntegrationSummary>, StorageError>>,
    },
    ListQueries {
        session_id: String,
        reply: oneshot::Sender<Result<Vec<QuerySummary>, StorageError>>,
    },
    ListMutations {
        session_id: String,
        reply: oneshot::Sender<Result<Vec<MutationSummary>, StorageError>>,
    },
    ApplyQueryDetail {
        session_id: String,
        detail: Box<reactocrown_protocol::QueryDetailPayload>,
        received_at_ms: u64,
        reply: oneshot::Sender<Result<bool, StorageError>>,
    },
    ApplyMutationDetail {
        session_id: String,
        detail: Box<reactocrown_protocol::MutationDetailPayload>,
        received_at_ms: u64,
        reply: oneshot::Sender<Result<bool, StorageError>>,
    },
    GetStoredQueryDetail {
        session_id: String,
        query_id: String,
        reply: oneshot::Sender<Result<Option<QueryDetailRecord>, StorageError>>,
    },
    GetStoredMutationDetail {
        session_id: String,
        mutation_id: String,
        reply: oneshot::Sender<Result<Option<MutationDetailRecord>, StorageError>>,
    },
    ListStorageProviders {
        session_id: String,
        reply: oneshot::Sender<Result<Vec<StorageProviderSummary>, StorageError>>,
    },
    QueryStorageKeys {
        query: StorageKeyQuery,
        reply: oneshot::Sender<Result<Option<StorageKeyPage>, StorageError>>,
    },
    GetStorageKeyDetail {
        session_id: String,
        provider_id: String,
        key: String,
        reply: oneshot::Sender<Result<Option<StorageKeyDetail>, StorageError>>,
    },
    ApplyStorageListPage {
        session_id: String,
        page: Box<reactocrown_protocol::StorageListPage>,
        received_at_ms: u64,
        reply: oneshot::Sender<Result<bool, StorageError>>,
    },
    ApplyStorageValueDetail {
        session_id: String,
        provider_id: String,
        detail: Box<reactocrown_protocol::StorageValueDetail>,
        received_at_ms: u64,
        reply: oneshot::Sender<Result<bool, StorageError>>,
    },
    DeleteStoredStorageKey {
        session_id: String,
        provider_id: String,
        key: String,
        reply: oneshot::Sender<Result<bool, StorageError>>,
    },
    ClearStoredStorageProvider {
        session_id: String,
        provider_id: String,
        updated_at_ms: u64,
        reply: oneshot::Sender<Result<u64, StorageError>>,
    },
    ExportSessionStorage {
        session_id: String,
        reply: oneshot::Sender<Result<StorageExportDocument, StorageError>>,
    },
    ListStateStores {
        session_id: String,
        reply: oneshot::Sender<Result<Vec<StateStoreSummary>, StorageError>>,
    },
    GetStateStoreDetail {
        session_id: String,
        store_id: String,
        reply: oneshot::Sender<Result<Option<StateStoreDetail>, StorageError>>,
    },
    QueryNetwork {
        query: NetworkQuery,
        reply: oneshot::Sender<Result<NetworkPage, StorageError>>,
    },
    QueryNetworkRows {
        session_id: String,
        request_ids: Vec<String>,
        reply: oneshot::Sender<Result<Vec<NetworkRow>, StorageError>>,
    },
    GetNetworkDetail {
        session_id: String,
        request_id: String,
        reply: oneshot::Sender<Result<Option<NetworkDetail>, StorageError>>,
    },
    ClearSessionNetwork {
        session_id: String,
        reply: oneshot::Sender<Result<ClearNetworkResult, StorageError>>,
    },
    ExportSessionNetwork {
        session_id: String,
        reply: oneshot::Sender<Result<NetworkExportDocument, StorageError>>,
    },
    ExportNetworkRequest {
        session_id: String,
        request_id: String,
        reply: oneshot::Sender<Result<Option<NetworkRequestExportDocument>, StorageError>>,
    },
    QueryLogs {
        query: LogQuery,
        reply: oneshot::Sender<Result<LogPage, StorageError>>,
    },
    GetLogDetail {
        session_id: String,
        event_id: String,
        reply: oneshot::Sender<Result<Option<LogDetail>, StorageError>>,
    },
    ListSessions {
        limit: u32,
        reply: oneshot::Sender<Result<Vec<LogSessionSummary>, StorageError>>,
    },
    ClearSessionLogs {
        session_id: String,
        reply: oneshot::Sender<Result<ClearLogsResult, StorageError>>,
    },
    ExportSession {
        session_id: String,
        reply: oneshot::Sender<Result<LogExportDocument, StorageError>>,
    },
    ListDeviceAliases {
        reply: oneshot::Sender<Result<Vec<DeviceAlias>, StorageError>>,
    },
    SetDeviceAlias {
        identity_key: String,
        alias: Option<String>,
        reply: oneshot::Sender<Result<(), StorageError>>,
    },
    QuerySessionOverview {
        session_id: String,
        reply: oneshot::Sender<Result<SessionOverview, StorageError>>,
    },
    ListSessionLibrary {
        query: SessionLibraryQuery,
        reply: oneshot::Sender<Result<SessionLibraryPage, StorageError>>,
    },
    RenameSession {
        session_id: String,
        name: Option<String>,
        reply: oneshot::Sender<Result<(), StorageError>>,
    },
    DeleteSession {
        session_id: String,
        reply: oneshot::Sender<Result<DeletedSession, StorageError>>,
    },
    GetSessionStorageUsage {
        reply: oneshot::Sender<Result<SessionStorageUsage, StorageError>>,
    },
    SearchSessionData {
        session_id: String,
        query: String,
        limit: Option<u32>,
        reply: oneshot::Sender<Result<SessionSearchResults, StorageError>>,
    },
    ExportSessionArchive {
        session_id: String,
        reply: oneshot::Sender<Result<SessionArchive, StorageError>>,
    },
    ImportSessionArchive {
        archive: Box<SessionArchive>,
        reply: oneshot::Sender<Result<ImportSessionResult, StorageError>>,
    },
    UpdateConfig {
        config: StorageConfig,
        reply: oneshot::Sender<Result<StorageConfig, StorageError>>,
    },
    ClearAllData {
        reply: oneshot::Sender<Result<ClearAllDataResult, StorageError>>,
    },
    Flush {
        reply: oneshot::Sender<()>,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClearAllDataResult {
    pub deleted_sessions: u64,
    pub deleted_logs: u64,
    pub deleted_network_requests: u64,
    pub deleted_device_aliases: u64,
    pub deleted_applications: u64,
    pub deleted_devices: u64,
    pub cleared_at_ms: u64,
}

struct Inner {
    sender: Mutex<Option<mpsc::Sender<Command>>>,
    health: Arc<Mutex<StorageHealth>>,
    worker: Mutex<Option<JoinHandle<()>>>,
    config: Mutex<StorageConfig>,
}

impl Drop for Inner {
    fn drop(&mut self) {
        if let Ok(mut sender) = self.sender.lock() {
            let _ = sender.take();
        }
        if let Ok(mut worker) = self.worker.lock() {
            if let Some(handle) = worker.take() {
                let _ = handle.join();
            }
        }
    }
}

#[derive(Clone)]
pub struct Storage {
    inner: Arc<Inner>,
}

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(1)
        .max(1)
}

fn level_to_str(level: LogLevel) -> &'static str {
    match level {
        LogLevel::Trace => "trace",
        LogLevel::Debug => "debug",
        LogLevel::Info => "info",
        LogLevel::Warning => "warning",
        LogLevel::Error => "error",
    }
}

fn parse_level(value: &str) -> LogLevel {
    match value {
        "trace" => LogLevel::Trace,
        "debug" => LogLevel::Debug,
        "warning" => LogLevel::Warning,
        "error" => LogLevel::Error,
        _ => LogLevel::Info,
    }
}

fn truncate_chars(value: &str, max_chars: usize) -> (String, bool) {
    let count = value.chars().count();
    if count <= max_chars {
        return (value.to_string(), false);
    }
    (value.chars().take(max_chars).collect(), true)
}

fn repeat_key(level: LogLevel, source: Option<&str>, message: &str) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    let mut mix = |bytes: &[u8]| {
        for byte in bytes {
            hash ^= u64::from(*byte);
            hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
        }
        hash ^= 0xff;
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    };
    mix(level_to_str(level).as_bytes());
    mix(source.unwrap_or("").as_bytes());
    mix(message.as_bytes());
    format!("{hash:016x}")
}

/// Applies bounds before a captured log is persisted.
pub fn sanitize_captured_log(log: &mut CapturedLog, config: &StorageConfig) {
    let (message, message_truncated) = truncate_chars(&log.message, config.max_message_chars);
    log.message = message;
    log.message_truncated |= message_truncated;

    if let Some(source) = &log.source {
        let (source, _) = truncate_chars(source, MAX_SOURCE_CHARS);
        log.source = Some(source);
    }
    if let Some(stack) = &log.stack {
        let (stack, stack_truncated) = truncate_chars(stack, MAX_STACK_CHARS);
        log.stack = Some(stack);
        log.stack_truncated |= stack_truncated;
    }
    if let Some(args) = &mut log.args {
        let serialized_len = serde_json::to_vec(args)
            .map(|bytes| bytes.len())
            .unwrap_or(usize::MAX);
        if serialized_len > config.max_args_bytes {
            log.args = Some(vec![JsonValue::String(format!(
                "[Structured data truncated: exceeded {} bytes]",
                config.max_args_bytes
            ))]);
            log.args_truncated = true;
        }
    }
}

fn configure_connection(connection: &Connection, in_memory: bool) -> Result<(), rusqlite::Error> {
    connection.pragma_update(None, "foreign_keys", "ON")?;
    connection.busy_timeout(std::time::Duration::from_secs(5))?;
    if !in_memory {
        let _: String = connection.query_row("PRAGMA journal_mode = WAL", [], |row| row.get(0))?;
        let _ = connection.pragma_update(None, "synchronous", "NORMAL");
    }
    Ok(())
}

fn run_migrations(connection: &mut Connection) -> Result<(), rusqlite::Error> {
    connection.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY,
            applied_at_ms INTEGER NOT NULL
        );",
    )?;
    let current: i64 = connection.query_row(
        "SELECT COALESCE(MAX(version), 0) FROM schema_migrations",
        [],
        |row| row.get(0),
    )?;
    if current < 1 {
        let transaction = connection.transaction()?;
        transaction.execute_batch(
            "CREATE TABLE applications (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                version TEXT NOT NULL DEFAULT '',
                platform TEXT NOT NULL DEFAULT '',
                first_seen_at_ms INTEGER NOT NULL,
                last_seen_at_ms INTEGER NOT NULL,
                UNIQUE(name, version, platform)
            );
            CREATE TABLE devices (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                identity_key TEXT NOT NULL UNIQUE,
                name TEXT NOT NULL,
                platform TEXT NOT NULL DEFAULT '',
                os_version TEXT NOT NULL DEFAULT '',
                first_seen_at_ms INTEGER NOT NULL,
                last_seen_at_ms INTEGER NOT NULL
            );
            CREATE TABLE sessions (
                id TEXT PRIMARY KEY,
                application_ref_id INTEGER REFERENCES applications(id) ON DELETE SET NULL,
                device_ref_id INTEGER REFERENCES devices(id) ON DELETE SET NULL,
                client_name TEXT NOT NULL,
                client_version TEXT NOT NULL,
                capabilities_json TEXT NOT NULL,
                app_name TEXT,
                app_version TEXT,
                platform TEXT,
                device_name TEXT,
                device_id TEXT,
                os_version TEXT,
                runtime_version TEXT,
                started_at_ms INTEGER NOT NULL,
                ended_at_ms INTEGER,
                event_count INTEGER NOT NULL DEFAULT 0,
                dropped_reported INTEGER NOT NULL DEFAULT 0,
                last_log_at_ms INTEGER,
                created_at_ms INTEGER NOT NULL
            );
            CREATE INDEX sessions_activity_idx ON sessions(started_at_ms DESC);
            CREATE TABLE log_events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
                event_id TEXT NOT NULL,
                timestamp_ms INTEGER NOT NULL,
                received_at_ms INTEGER NOT NULL,
                level TEXT NOT NULL,
                source TEXT,
                message TEXT NOT NULL,
                message_truncated INTEGER NOT NULL DEFAULT 0,
                args_json TEXT,
                args_truncated INTEGER NOT NULL DEFAULT 0,
                stack TEXT,
                stack_truncated INTEGER NOT NULL DEFAULT 0,
                repeat_key TEXT NOT NULL,
                payload_bytes INTEGER NOT NULL,
                UNIQUE(session_id, event_id)
            );
            CREATE INDEX log_events_session_idx ON log_events(session_id, id);
            CREATE INDEX log_events_session_level_idx ON log_events(session_id, level, id);
            CREATE INDEX log_events_session_source_idx ON log_events(session_id, source, id);",
        )?;
        transaction.execute(
            "INSERT INTO schema_migrations (version, applied_at_ms) VALUES (?1, ?2)",
            params![1_i64, now_ms() as i64],
        )?;
        transaction.commit()?;
    }
    if current < 2 {
        let transaction = connection.transaction()?;
        transaction.execute_batch(
            "ALTER TABLE sessions ADD COLUMN network_count INTEGER NOT NULL DEFAULT 0;
            ALTER TABLE sessions ADD COLUMN last_network_at_ms INTEGER;
            CREATE TABLE network_requests (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
                request_id TEXT NOT NULL,
                transport TEXT,
                method TEXT,
                url TEXT NOT NULL DEFAULT '',
                state TEXT NOT NULL,
                status_code INTEGER,
                status_text TEXT,
                duration_ms INTEGER,
                started_at_ms INTEGER NOT NULL,
                completed_at_ms INTEGER,
                request_size_bytes INTEGER,
                response_size_bytes INTEGER,
                error_message TEXT,
                has_request_body INTEGER NOT NULL DEFAULT 0,
                has_response_body INTEGER NOT NULL DEFAULT 0,
                request_body_truncated INTEGER NOT NULL DEFAULT 0,
                response_body_truncated INTEGER NOT NULL DEFAULT 0,
                request_body_omitted TEXT,
                response_body_omitted TEXT,
                has_timing INTEGER NOT NULL DEFAULT 0,
                created_at_ms INTEGER NOT NULL,
                updated_at_ms INTEGER NOT NULL,
                UNIQUE(session_id, request_id)
            );
            CREATE INDEX network_requests_session_idx ON network_requests(session_id, id);
            CREATE INDEX network_requests_session_time_idx ON network_requests(session_id, started_at_ms DESC, id DESC);
            CREATE INDEX network_requests_session_state_idx ON network_requests(session_id, state);
            CREATE TABLE network_details (
                session_id TEXT NOT NULL,
                request_id TEXT NOT NULL,
                request_headers_json TEXT,
                request_body_json TEXT,
                response_headers_json TEXT,
                response_body_json TEXT,
                timing_json TEXT,
                updated_at_ms INTEGER NOT NULL,
                PRIMARY KEY (session_id, request_id),
                FOREIGN KEY (session_id, request_id)
                    REFERENCES network_requests(session_id, request_id) ON DELETE CASCADE
            );",
        )?;
        transaction.execute(
            "INSERT INTO schema_migrations (version, applied_at_ms) VALUES (?1, ?2)",
            params![2_i64, now_ms() as i64],
        )?;
        transaction.commit()?;
    }
    if current < 3 {
        let transaction = connection.transaction()?;
        transaction.execute_batch(
            "CREATE TABLE device_aliases (
                identity_key TEXT PRIMARY KEY,
                alias TEXT NOT NULL,
                updated_at_ms INTEGER NOT NULL
            );",
        )?;
        transaction.execute(
            "INSERT INTO schema_migrations (version, applied_at_ms) VALUES (?1, ?2)",
            params![3_i64, now_ms() as i64],
        )?;
        transaction.commit()?;
    }
    if current < 4 {
        let transaction = connection.transaction()?;
        transaction.execute_batch(
            "CREATE TABLE state_stores (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
                store_id TEXT NOT NULL,
                name TEXT NOT NULL,
                revision INTEGER NOT NULL DEFAULT 0,
                snapshot_json TEXT NOT NULL DEFAULT 'null',
                snapshot_bytes INTEGER NOT NULL DEFAULT 0,
                snapshot_truncated INTEGER NOT NULL DEFAULT 0,
                editable INTEGER NOT NULL DEFAULT 0,
                allowed_paths_json TEXT NOT NULL DEFAULT '[]',
                update_count INTEGER NOT NULL DEFAULT 0,
                resync_required INTEGER NOT NULL DEFAULT 0,
                updated_at_ms INTEGER NOT NULL,
                UNIQUE(session_id, store_id)
            );
            CREATE INDEX state_stores_session_idx ON state_stores(session_id, name COLLATE NOCASE);
            CREATE TABLE state_changes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id TEXT NOT NULL,
                store_id TEXT NOT NULL,
                revision INTEGER NOT NULL,
                path TEXT NOT NULL,
                kind TEXT NOT NULL,
                previous_json TEXT,
                current_json TEXT,
                timestamp_ms INTEGER NOT NULL,
                received_at_ms INTEGER NOT NULL,
                FOREIGN KEY (session_id, store_id)
                    REFERENCES state_stores(session_id, store_id) ON DELETE CASCADE
            );
            CREATE INDEX state_changes_store_idx ON state_changes(session_id, store_id, id DESC);",
        )?;
        transaction.execute(
            "INSERT INTO schema_migrations (version, applied_at_ms) VALUES (?1, ?2)",
            params![4_i64, now_ms() as i64],
        )?;
        transaction.commit()?;
    }
    if current < 5 {
        let transaction = connection.transaction()?;
        transaction.execute_batch(
            "CREATE TABLE storage_providers (
                session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
                provider_id TEXT NOT NULL,
                name TEXT NOT NULL,
                adapter TEXT NOT NULL,
                readable_types_json TEXT NOT NULL DEFAULT '[]',
                writable_types_json TEXT NOT NULL DEFAULT '[]',
                mutations_enabled INTEGER NOT NULL DEFAULT 0,
                allowed_keys_json TEXT NOT NULL DEFAULT '[]',
                can_add INTEGER NOT NULL DEFAULT 0,
                can_edit INTEGER NOT NULL DEFAULT 0,
                can_delete INTEGER NOT NULL DEFAULT 0,
                can_clear INTEGER NOT NULL DEFAULT 0,
                total_keys INTEGER NOT NULL DEFAULT 0,
                keys_truncated INTEGER NOT NULL DEFAULT 0,
                refreshed_at_ms INTEGER NOT NULL DEFAULT 0,
                updated_at_ms INTEGER NOT NULL,
                PRIMARY KEY(session_id, provider_id)
            );
            CREATE INDEX storage_providers_session_idx
                ON storage_providers(session_id, name COLLATE NOCASE, provider_id);
            CREATE TABLE storage_keys (
                session_id TEXT NOT NULL,
                provider_id TEXT NOT NULL,
                storage_key TEXT NOT NULL,
                value_type TEXT NOT NULL,
                size_bytes INTEGER NOT NULL DEFAULT 0,
                preview TEXT NOT NULL DEFAULT '',
                truncated INTEGER NOT NULL DEFAULT 0,
                unsupported_reason TEXT,
                value_json TEXT,
                updated_at_ms INTEGER NOT NULL,
                PRIMARY KEY(session_id, provider_id, storage_key),
                FOREIGN KEY(session_id, provider_id)
                    REFERENCES storage_providers(session_id, provider_id) ON DELETE CASCADE
            );
            CREATE INDEX storage_keys_provider_idx
                ON storage_keys(session_id, provider_id, storage_key COLLATE NOCASE);",
        )?;
        transaction.execute(
            "INSERT INTO schema_migrations (version, applied_at_ms) VALUES (?1, ?2)",
            params![5_i64, now_ms() as i64],
        )?;
        transaction.commit()?;
    }
    if current < 6 {
        let transaction = connection.transaction()?;
        transaction.execute_batch(
            "CREATE TABLE query_integrations (
                session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
                actions_json TEXT NOT NULL DEFAULT '[]',
                queries_truncated INTEGER NOT NULL DEFAULT 0,
                mutations_truncated INTEGER NOT NULL DEFAULT 0,
                updated_at_ms INTEGER NOT NULL
            );
            CREATE TABLE query_entries (
                session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
                query_id TEXT NOT NULL,
                query_key_json TEXT NOT NULL DEFAULT 'null',
                status TEXT NOT NULL,
                fetch_status TEXT NOT NULL,
                stale INTEGER NOT NULL DEFAULT 0,
                invalidated INTEGER NOT NULL DEFAULT 0,
                active INTEGER NOT NULL DEFAULT 0,
                observer_count INTEGER NOT NULL DEFAULT 0,
                data_updated_at_ms INTEGER NOT NULL DEFAULT 0,
                error_updated_at_ms INTEGER NOT NULL DEFAULT 0,
                fetch_failure_count INTEGER NOT NULL DEFAULT 0,
                has_data INTEGER NOT NULL DEFAULT 0,
                has_error INTEGER NOT NULL DEFAULT 0,
                updated_at_ms INTEGER NOT NULL,
                detail_json TEXT,
                detail_captured_at_ms INTEGER,
                PRIMARY KEY(session_id, query_id)
            );
            CREATE INDEX query_entries_session_idx
                ON query_entries(session_id, active DESC, updated_at_ms DESC, query_id);
            CREATE TABLE mutation_entries (
                session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
                mutation_id TEXT NOT NULL,
                mutation_key_json TEXT,
                status TEXT NOT NULL,
                paused INTEGER NOT NULL DEFAULT 0,
                submitted_at_ms INTEGER NOT NULL DEFAULT 0,
                failure_count INTEGER NOT NULL DEFAULT 0,
                has_variables INTEGER NOT NULL DEFAULT 0,
                has_data INTEGER NOT NULL DEFAULT 0,
                has_error INTEGER NOT NULL DEFAULT 0,
                updated_at_ms INTEGER NOT NULL,
                detail_json TEXT,
                detail_captured_at_ms INTEGER,
                PRIMARY KEY(session_id, mutation_id)
            );
            CREATE INDEX mutation_entries_session_idx
                ON mutation_entries(session_id, submitted_at_ms DESC, updated_at_ms DESC, mutation_id);",
        )?;
        transaction.execute(
            "INSERT INTO schema_migrations (version, applied_at_ms) VALUES (?1, ?2)",
            params![6_i64, now_ms() as i64],
        )?;
        transaction.commit()?;
    }
    if current < 7 {
        let transaction = connection.transaction()?;
        transaction.execute_batch(
            "CREATE TABLE navigation_integrations (
                session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
                provider TEXT NOT NULL,
                hierarchy INTEGER NOT NULL DEFAULT 0,
                stack INTEGER NOT NULL DEFAULT 0,
                tabs INTEGER NOT NULL DEFAULT 0,
                params INTEGER NOT NULL DEFAULT 0,
                updated_at_ms INTEGER NOT NULL
            );
            CREATE TABLE navigation_states (
                session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
                state_revision INTEGER NOT NULL DEFAULT 1,
                current_route_id TEXT NOT NULL,
                previous_route_id TEXT,
                routes_truncated INTEGER NOT NULL DEFAULT 0,
                captured_at_ms INTEGER NOT NULL DEFAULT 0,
                updated_at_ms INTEGER NOT NULL
            );
            CREATE TABLE navigation_nodes (
                session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
                node_id TEXT NOT NULL,
                parent_id TEXT,
                kind TEXT NOT NULL,
                navigator_type TEXT,
                name TEXT NOT NULL,
                path TEXT,
                depth INTEGER NOT NULL DEFAULT 0,
                active INTEGER NOT NULL DEFAULT 0,
                stack_index INTEGER,
                tab_index INTEGER,
                params_json TEXT NOT NULL DEFAULT 'null',
                params_truncated INTEGER NOT NULL DEFAULT 0,
                ordinal INTEGER NOT NULL DEFAULT 0,
                updated_at_ms INTEGER NOT NULL,
                PRIMARY KEY(session_id, node_id)
            );
            CREATE INDEX navigation_nodes_session_idx
                ON navigation_nodes(session_id, ordinal);
            CREATE TABLE navigation_history (
                session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
                event_id TEXT NOT NULL,
                kind TEXT NOT NULL,
                from_label TEXT,
                from_path TEXT,
                to_label TEXT NOT NULL,
                to_path TEXT,
                to_route_id TEXT NOT NULL,
                stack_depth INTEGER,
                timestamp_ms INTEGER NOT NULL,
                received_at_ms INTEGER NOT NULL,
                PRIMARY KEY(session_id, event_id)
            );
            CREATE INDEX navigation_history_session_idx
                ON navigation_history(session_id, timestamp_ms DESC, received_at_ms DESC);",
        )?;
        transaction.execute(
            "INSERT INTO schema_migrations (version, applied_at_ms) VALUES (?1, ?2)",
            params![7_i64, now_ms() as i64],
        )?;
        transaction.commit()?;
    }
    if current < 8 {
        let transaction = connection.transaction()?;
        transaction.execute_batch(
            "CREATE TABLE command_registries (
                session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
                registry_revision INTEGER NOT NULL DEFAULT 1,
                truncated INTEGER NOT NULL DEFAULT 0,
                captured_at_ms INTEGER NOT NULL DEFAULT 0,
                updated_at_ms INTEGER NOT NULL
            );
            CREATE TABLE command_descriptors (
                session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
                command_id TEXT NOT NULL,
                name TEXT NOT NULL,
                description TEXT NOT NULL,
                parameters_json TEXT NOT NULL DEFAULT '[]',
                destructive INTEGER NOT NULL DEFAULT 0,
                mutating INTEGER NOT NULL DEFAULT 0,
                shortcut TEXT,
                ordinal INTEGER NOT NULL DEFAULT 0,
                updated_at_ms INTEGER NOT NULL,
                PRIMARY KEY(session_id, command_id)
            );
            CREATE INDEX command_descriptors_session_idx
                ON command_descriptors(session_id, ordinal);
            CREATE TABLE command_executions (
                session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
                request_id TEXT NOT NULL,
                command_id TEXT NOT NULL,
                command_name TEXT NOT NULL DEFAULT '',
                params_json TEXT NOT NULL DEFAULT '{}',
                status TEXT NOT NULL,
                result_json TEXT,
                result_truncated INTEGER NOT NULL DEFAULT 0,
                error TEXT,
                duration_ms INTEGER,
                started_at_ms INTEGER NOT NULL,
                executed_at_ms INTEGER NOT NULL,
                PRIMARY KEY(session_id, request_id)
            );
            CREATE INDEX command_executions_session_idx
                ON command_executions(session_id, executed_at_ms DESC, request_id DESC);",
        )?;
        transaction.execute(
            "INSERT INTO schema_migrations (version, applied_at_ms) VALUES (?1, ?2)",
            params![8_i64, now_ms() as i64],
        )?;
        transaction.commit()?;
    }
    if current < 9 {
        let transaction = connection.transaction()?;
        transaction.execute_batch(
            "ALTER TABLE sessions ADD COLUMN name TEXT;
            ALTER TABLE sessions ADD COLUMN status TEXT NOT NULL DEFAULT 'completed';
            ALTER TABLE sessions ADD COLUMN imported INTEGER NOT NULL DEFAULT 0;
            UPDATE sessions SET status = CASE WHEN ended_at_ms IS NULL THEN 'interrupted' ELSE 'completed' END;
            UPDATE sessions SET ended_at_ms = MAX(
                started_at_ms,
                COALESCE(last_network_at_ms, 0),
                COALESCE(last_log_at_ms, 0)
            ) WHERE ended_at_ms IS NULL;
            CREATE INDEX sessions_activity_library_idx
                ON sessions(started_at_ms DESC, id);
            CREATE VIRTUAL TABLE log_events_fts USING fts5(
                message,
                source,
                args_json,
                content='log_events',
                content_rowid='id',
                tokenize='trigram'
            );
            CREATE TRIGGER log_events_fts_insert AFTER INSERT ON log_events BEGIN
                INSERT INTO log_events_fts(rowid, message, source, args_json)
                VALUES (new.id, new.message, COALESCE(new.source, ''), COALESCE(new.args_json, ''));
            END;
            CREATE TRIGGER log_events_fts_delete AFTER DELETE ON log_events BEGIN
                INSERT INTO log_events_fts(log_events_fts, rowid, message, source, args_json)
                VALUES ('delete', old.id, old.message, COALESCE(old.source, ''), COALESCE(old.args_json, ''));
            END;
            CREATE TRIGGER log_events_fts_update AFTER UPDATE OF message, source, args_json ON log_events BEGIN
                INSERT INTO log_events_fts(log_events_fts, rowid, message, source, args_json)
                VALUES ('delete', old.id, old.message, COALESCE(old.source, ''), COALESCE(old.args_json, ''));
                INSERT INTO log_events_fts(rowid, message, source, args_json)
                VALUES (new.id, new.message, COALESCE(new.source, ''), COALESCE(new.args_json, ''));
            END;
            INSERT INTO log_events_fts(log_events_fts) VALUES('rebuild');
            CREATE VIRTUAL TABLE network_requests_fts USING fts5(
                url,
                content='network_requests',
                content_rowid='id',
                tokenize='trigram'
            );
            CREATE TRIGGER network_requests_fts_insert AFTER INSERT ON network_requests BEGIN
                INSERT INTO network_requests_fts(rowid, url) VALUES (new.id, new.url);
            END;
            CREATE TRIGGER network_requests_fts_delete AFTER DELETE ON network_requests BEGIN
                INSERT INTO network_requests_fts(network_requests_fts, rowid, url)
                VALUES ('delete', old.id, old.url);
            END;
            CREATE TRIGGER network_requests_fts_update AFTER UPDATE OF url ON network_requests BEGIN
                INSERT INTO network_requests_fts(network_requests_fts, rowid, url)
                VALUES ('delete', old.id, old.url);
                INSERT INTO network_requests_fts(rowid, url) VALUES (new.id, new.url);
            END;
            INSERT INTO network_requests_fts(network_requests_fts) VALUES('rebuild');",
        )?;
        transaction.execute(
            "INSERT INTO schema_migrations (version, applied_at_ms) VALUES (?1, ?2)",
            params![9_i64, now_ms() as i64],
        )?;
        transaction.commit()?;
    }
    if current < 10 {
        let transaction = connection.transaction()?;
        transaction.execute_batch(
            "ALTER TABLE sessions ADD COLUMN resume_token_hash BLOB;
             CREATE UNIQUE INDEX sessions_resume_token
                 ON sessions(resume_token_hash) WHERE resume_token_hash IS NOT NULL;",
        )?;
        transaction.execute(
            "INSERT INTO schema_migrations (version, applied_at_ms) VALUES (?1, ?2)",
            params![10_i64, now_ms() as i64],
        )?;
        transaction.commit()?;
    }
    if current < 11 {
        let transaction = connection.transaction()?;
        transaction.execute_batch(
            "ALTER TABLE network_requests ADD COLUMN opened_at_ms INTEGER;
             ALTER TABLE network_requests ADD COLUMN close_code INTEGER;",
        )?;
        transaction.execute(
            "INSERT INTO schema_migrations (version, applied_at_ms) VALUES (?1, ?2)",
            params![11_i64, now_ms() as i64],
        )?;
        transaction.commit()?;
    }
    Ok(())
}

fn run_retention_cleanup(
    connection: &Connection,
    config: &StorageConfig,
) -> Result<(), rusqlite::Error> {
    if config.retention_days == 0 {
        return Ok(());
    }
    let cutoff = now_ms().saturating_sub(u64::from(config.retention_days).saturating_mul(DAY_MS));
    let cutoff = i64::try_from(cutoff).unwrap_or(i64::MAX);
    connection.execute(
        "DELETE FROM log_events WHERE session_id IN (
            SELECT id FROM sessions WHERE MAX(
                COALESCE(ended_at_ms, started_at_ms),
                COALESCE(last_log_at_ms, 0),
                COALESCE(last_network_at_ms, 0)
            ) < ?1
        )",
        params![cutoff],
    )?;
    connection.execute(
        "DELETE FROM network_requests WHERE session_id IN (
            SELECT id FROM sessions WHERE MAX(
                COALESCE(ended_at_ms, started_at_ms),
                COALESCE(last_log_at_ms, 0),
                COALESCE(last_network_at_ms, 0)
            ) < ?1
        )",
        params![cutoff],
    )?;
    connection.execute(
        "DELETE FROM sessions WHERE resume_token_hash IS NULL AND MAX(
            COALESCE(ended_at_ms, started_at_ms),
            COALESCE(last_log_at_ms, 0),
            COALESCE(last_network_at_ms, 0)
        ) < ?1",
        params![cutoff],
    )?;
    Ok(())
}

#[cfg(unix)]
fn restrict_file_permissions(path: &Path) {
    use std::os::unix::fs::PermissionsExt;
    if let Ok(metadata) = std::fs::metadata(path) {
        if metadata.is_file() {
            let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600));
        }
    }
    for suffix in ["-wal", "-shm"] {
        let mut sidecar = path.as_os_str().to_os_string();
        sidecar.push(suffix);
        let sidecar = std::path::PathBuf::from(sidecar);
        if let Ok(metadata) = std::fs::metadata(&sidecar) {
            if metadata.is_file() {
                let _ = std::fs::set_permissions(&sidecar, std::fs::Permissions::from_mode(0o600));
            }
        }
    }
}

#[cfg(not(unix))]
fn restrict_file_permissions(_path: &Path) {}

impl Storage {
    pub fn open(path: impl AsRef<Path>, config: StorageConfig) -> Result<Self, StorageError> {
        let config = config.normalized();
        let path = path.as_ref();
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|_| StorageError::OpenFailed)?;
        }
        let mut connection = Connection::open(path).map_err(|_| StorageError::OpenFailed)?;
        configure_connection(&connection, false).map_err(|_| StorageError::OpenFailed)?;
        run_migrations(&mut connection).map_err(|_| StorageError::OpenFailed)?;
        let _ = recover_sessions_on_open(&connection);
        let _ = mark_all_network_interrupted(&connection, now_ms());
        run_retention_cleanup(&connection, &config).map_err(|_| StorageError::OpenFailed)?;
        let _ = enforce_session_limits(&connection, &config, None);
        restrict_file_permissions(path);
        Ok(Self::spawn_worker(
            connection,
            config,
            Some(path.to_path_buf()),
        ))
    }

    pub fn open_in_memory(config: StorageConfig) -> Result<Self, StorageError> {
        let config = config.normalized();
        let mut connection = Connection::open_in_memory().map_err(|_| StorageError::OpenFailed)?;
        configure_connection(&connection, true).map_err(|_| StorageError::OpenFailed)?;
        run_migrations(&mut connection).map_err(|_| StorageError::OpenFailed)?;
        let _ = recover_sessions_on_open(&connection);
        let _ = mark_all_network_interrupted(&connection, now_ms());
        let _ = enforce_session_limits(&connection, &config, None);
        Ok(Self::spawn_worker(connection, config, None))
    }

    pub fn config(&self) -> StorageConfig {
        self.inner
            .config
            .lock()
            .map(|config| config.clone())
            .unwrap_or_default()
    }

    fn spawn_worker(
        connection: Connection,
        config: StorageConfig,
        database_path: Option<std::path::PathBuf>,
    ) -> Self {
        let (sender, receiver) = mpsc::channel(config.channel_capacity);
        let health = Arc::new(Mutex::new(StorageHealth::initial()));
        let worker_health = Arc::clone(&health);
        let inner_config = config.clone();
        let handle = std::thread::Builder::new()
            .name("reactocrown-storage".to_string())
            .spawn(move || worker_loop(connection, receiver, worker_health, config, database_path))
            .expect("spawn storage worker");
        Self {
            inner: Arc::new(Inner {
                sender: Mutex::new(Some(sender)),
                health,
                worker: Mutex::new(Some(handle)),
                config: Mutex::new(inner_config),
            }),
        }
    }

    /// Applies new capture/retention bounds to the worker and immediately
    /// prunes data that exceeds them. Existing captured values are never
    /// restored; new captures use the updated limits.
    pub async fn update_config(
        &self,
        config: StorageConfig,
    ) -> Result<StorageConfig, StorageError> {
        let normalized = config.normalized();
        let updated = self
            .request(|reply| Command::UpdateConfig {
                config: normalized,
                reply,
            })
            .await?;
        if let Ok(mut current) = self.inner.config.lock() {
            *current = updated.clone();
        }
        Ok(updated)
    }

    /// Deletes all captured local data (sessions cascade across every feature
    /// table plus local device aliases). Preferences and pairing credentials
    /// are not stored here.
    pub async fn clear_all_data(&self) -> Result<ClearAllDataResult, StorageError> {
        self.request(|reply| Command::ClearAllData { reply }).await
    }

    pub fn health(&self) -> StorageHealth {
        self.inner
            .health
            .lock()
            .map(|health| health.clone())
            .unwrap_or(StorageHealth {
                ok: false,
                error: Some("Local log storage health could not be read.".to_string()),
                dropped_writes: 0,
                write_batches: 0,
                log_events_written: 0,
                network_requests_written: 0,
            })
    }

    fn enqueue(&self, command: Command, dropped_count: u64) {
        let sent = self
            .inner
            .sender
            .lock()
            .ok()
            .and_then(|sender| {
                sender
                    .as_ref()
                    .map(|sender| sender.try_send(command).is_ok())
            })
            .unwrap_or(false);
        if !sent {
            record_enqueue_failure(&self.inner.health, dropped_count);
        }
    }

    fn sender(&self) -> Result<mpsc::Sender<Command>, StorageError> {
        self.inner
            .sender
            .lock()
            .ok()
            .and_then(|sender| sender.clone())
            .ok_or(StorageError::Unavailable)
    }

    pub fn upsert_session(&self, metadata: SessionMetadata) {
        self.enqueue(Command::UpsertSession(metadata), 0);
    }

    pub async fn find_resumable_session(
        &self,
        token_hash: Vec<u8>,
    ) -> Result<Option<String>, StorageError> {
        self.request(|reply| Command::FindResumableSession { token_hash, reply })
            .await
    }

    pub async fn save_resumable_session(
        &self,
        metadata: SessionMetadata,
        token_hash: Vec<u8>,
    ) -> Result<(), StorageError> {
        self.request(|reply| Command::SaveResumableSession {
            metadata,
            token_hash,
            reply,
        })
        .await
    }

    pub fn end_session(&self, session_id: &str, ended_at_ms: u64) {
        self.enqueue(
            Command::EndSession {
                session_id: session_id.to_string(),
                ended_at_ms,
            },
            0,
        );
    }

    pub fn record_dropped(&self, session_id: &str, dropped: u64) {
        if dropped == 0 {
            return;
        }
        self.enqueue(
            Command::RecordDropped {
                session_id: session_id.to_string(),
                dropped,
            },
            0,
        );
    }

    pub fn insert_logs(&self, logs: Vec<CapturedLog>) {
        if logs.is_empty() {
            return;
        }
        let dropped = logs.len() as u64;
        self.enqueue(Command::InsertLogs(logs), dropped);
    }

    pub fn insert_network_events(&self, events: Vec<CapturedNetworkEvent>) {
        if events.is_empty() {
            return;
        }
        let dropped = events.len() as u64;
        self.enqueue(Command::InsertNetworkEvents(events), dropped);
    }

    pub fn interrupt_live_websockets(&self, ended_at_ms: u64) {
        self.enqueue(Command::InterruptLiveWebSockets { ended_at_ms }, 0);
    }

    pub fn insert_state_events(&self, events: Vec<CapturedStateEvent>) {
        if events.is_empty() {
            return;
        }
        let dropped = events.len() as u64;
        self.enqueue(Command::InsertStateEvents(events), dropped);
    }

    async fn request<T>(
        &self,
        build: impl FnOnce(oneshot::Sender<Result<T, StorageError>>) -> Command,
    ) -> Result<T, StorageError> {
        let (reply, receiver) = oneshot::channel();
        self.sender()?
            .send(build(reply))
            .await
            .map_err(|_| StorageError::Unavailable)?;
        receiver.await.map_err(|_| StorageError::Unavailable)?
    }

    pub async fn query_logs(&self, query: LogQuery) -> Result<LogPage, StorageError> {
        self.request(|reply| Command::QueryLogs { query, reply })
            .await
    }

    pub async fn query_network(&self, query: NetworkQuery) -> Result<NetworkPage, StorageError> {
        self.request(|reply| Command::QueryNetwork { query, reply })
            .await
    }

    pub async fn query_network_rows(
        &self,
        session_id: &str,
        request_ids: Vec<String>,
    ) -> Result<Vec<NetworkRow>, StorageError> {
        let session_id = session_id.to_string();
        self.request(|reply| Command::QueryNetworkRows {
            session_id,
            request_ids,
            reply,
        })
        .await
    }

    pub async fn get_network_detail(
        &self,
        session_id: &str,
        request_id: &str,
    ) -> Result<Option<NetworkDetail>, StorageError> {
        let session_id = session_id.to_string();
        let request_id = request_id.to_string();
        self.request(|reply| Command::GetNetworkDetail {
            session_id,
            request_id,
            reply,
        })
        .await
    }

    pub async fn clear_session_network(
        &self,
        session_id: &str,
    ) -> Result<ClearNetworkResult, StorageError> {
        let session_id = session_id.to_string();
        self.request(|reply| Command::ClearSessionNetwork { session_id, reply })
            .await
    }

    pub async fn export_session_network(
        &self,
        session_id: &str,
    ) -> Result<NetworkExportDocument, StorageError> {
        let session_id = session_id.to_string();
        self.request(|reply| Command::ExportSessionNetwork { session_id, reply })
            .await
    }

    pub async fn export_network_request(
        &self,
        session_id: &str,
        request_id: &str,
    ) -> Result<Option<NetworkRequestExportDocument>, StorageError> {
        let session_id = session_id.to_string();
        let request_id = request_id.to_string();
        self.request(|reply| Command::ExportNetworkRequest {
            session_id,
            request_id,
            reply,
        })
        .await
    }

    pub async fn get_log_detail(
        &self,
        session_id: &str,
        event_id: &str,
    ) -> Result<Option<LogDetail>, StorageError> {
        let session_id = session_id.to_string();
        let event_id = event_id.to_string();
        self.request(|reply| Command::GetLogDetail {
            session_id,
            event_id,
            reply,
        })
        .await
    }

    pub async fn list_sessions(&self, limit: u32) -> Result<Vec<LogSessionSummary>, StorageError> {
        self.request(|reply| Command::ListSessions { limit, reply })
            .await
    }

    pub async fn clear_session_logs(
        &self,
        session_id: &str,
    ) -> Result<ClearLogsResult, StorageError> {
        let session_id = session_id.to_string();
        self.request(|reply| Command::ClearSessionLogs { session_id, reply })
            .await
    }

    pub async fn export_session(
        &self,
        session_id: &str,
    ) -> Result<LogExportDocument, StorageError> {
        let session_id = session_id.to_string();
        self.request(|reply| Command::ExportSession { session_id, reply })
            .await
    }

    pub async fn list_session_library(
        &self,
        query: SessionLibraryQuery,
    ) -> Result<SessionLibraryPage, StorageError> {
        self.request(|reply| Command::ListSessionLibrary { query, reply })
            .await
    }

    pub async fn rename_session(
        &self,
        session_id: &str,
        name: Option<String>,
    ) -> Result<(), StorageError> {
        let session_id = session_id.to_string();
        self.request(|reply| Command::RenameSession {
            session_id,
            name,
            reply,
        })
        .await
    }

    pub async fn delete_session(&self, session_id: &str) -> Result<DeletedSession, StorageError> {
        let session_id = session_id.to_string();
        self.request(|reply| Command::DeleteSession { session_id, reply })
            .await
    }

    pub async fn session_storage_usage(&self) -> Result<SessionStorageUsage, StorageError> {
        self.request(|reply| Command::GetSessionStorageUsage { reply })
            .await
    }

    pub async fn search_session_data(
        &self,
        session_id: &str,
        query: &str,
        limit: Option<u32>,
    ) -> Result<SessionSearchResults, StorageError> {
        let session_id = session_id.to_string();
        let query = query.to_string();
        self.request(|reply| Command::SearchSessionData {
            session_id,
            query,
            limit,
            reply,
        })
        .await
    }

    pub async fn export_session_archive(
        &self,
        session_id: &str,
    ) -> Result<SessionArchive, StorageError> {
        let session_id = session_id.to_string();
        self.request(|reply| Command::ExportSessionArchive { session_id, reply })
            .await
    }

    pub async fn import_session_archive(
        &self,
        archive: SessionArchive,
    ) -> Result<ImportSessionResult, StorageError> {
        self.request(|reply| Command::ImportSessionArchive {
            archive: Box::new(archive),
            reply,
        })
        .await
    }

    pub async fn list_device_aliases(&self) -> Result<Vec<DeviceAlias>, StorageError> {
        self.request(|reply| Command::ListDeviceAliases { reply })
            .await
    }

    pub async fn set_device_alias(
        &self,
        identity_key: &str,
        alias: Option<String>,
    ) -> Result<(), StorageError> {
        let identity_key = identity_key.to_string();
        self.request(|reply| Command::SetDeviceAlias {
            identity_key,
            alias,
            reply,
        })
        .await
    }

    pub async fn list_state_stores(
        &self,
        session_id: &str,
    ) -> Result<Vec<StateStoreSummary>, StorageError> {
        let session_id = session_id.to_string();
        self.request(|reply| Command::ListStateStores { session_id, reply })
            .await
    }

    pub async fn get_state_store_detail(
        &self,
        session_id: &str,
        store_id: &str,
    ) -> Result<Option<StateStoreDetail>, StorageError> {
        let session_id = session_id.to_string();
        let store_id = store_id.to_string();
        self.request(|reply| Command::GetStateStoreDetail {
            session_id,
            store_id,
            reply,
        })
        .await
    }

    pub fn insert_storage_providers(&self, providers: Vec<CapturedStorageProvider>) {
        if providers.is_empty() {
            return;
        }
        let dropped = providers.len() as u64;
        self.enqueue(Command::InsertStorageProviders(providers), dropped);
    }

    pub fn insert_query_events(&self, events: Vec<CapturedQueryEvent>) {
        if events.is_empty() {
            return;
        }
        let dropped = events.len() as u64;
        self.enqueue(Command::InsertQueryEvents(events), dropped);
    }

    pub fn insert_navigation_events(&self, events: Vec<CapturedNavigationEvent>) {
        if events.is_empty() {
            return;
        }
        let dropped = events.len() as u64;
        self.enqueue(Command::InsertNavigationEvents(events), dropped);
    }

    pub async fn get_navigation_integration(
        &self,
        session_id: &str,
    ) -> Result<Option<NavigationIntegrationSummary>, StorageError> {
        let session_id = session_id.to_string();
        self.request(|reply| Command::GetNavigationIntegration { session_id, reply })
            .await
    }

    pub async fn get_navigation_state(
        &self,
        session_id: &str,
    ) -> Result<Option<NavigationStateRecord>, StorageError> {
        let session_id = session_id.to_string();
        self.request(|reply| Command::GetNavigationState { session_id, reply })
            .await
    }

    pub async fn list_navigation_history(
        &self,
        session_id: &str,
        limit: Option<u32>,
        offset: Option<u32>,
    ) -> Result<Vec<NavigationHistoryEntry>, StorageError> {
        let session_id = session_id.to_string();
        self.request(|reply| Command::ListNavigationHistory {
            session_id,
            limit,
            offset,
            reply,
        })
        .await
    }

    pub fn insert_command_registries(&self, registries: Vec<CapturedCommandRegistry>) {
        if registries.is_empty() {
            return;
        }
        let dropped = registries.len() as u64;
        self.enqueue(Command::InsertCommandRegistries(registries), dropped);
    }

    pub fn insert_command_executions(&self, executions: Vec<CommandExecutionRecord>) {
        if executions.is_empty() {
            return;
        }
        let dropped = executions.len() as u64;
        self.enqueue(Command::InsertCommandExecutions(executions), dropped);
    }

    pub async fn get_command_registry(
        &self,
        session_id: &str,
    ) -> Result<Option<CommandRegistryRecord>, StorageError> {
        let session_id = session_id.to_string();
        self.request(|reply| Command::GetCommandRegistry { session_id, reply })
            .await
    }

    pub async fn list_command_history(
        &self,
        session_id: &str,
        limit: Option<u32>,
        offset: Option<u32>,
    ) -> Result<Vec<CommandExecutionRecord>, StorageError> {
        let session_id = session_id.to_string();
        self.request(|reply| Command::ListCommandHistory {
            session_id,
            limit,
            offset,
            reply,
        })
        .await
    }

    pub async fn get_query_integration(
        &self,
        session_id: &str,
    ) -> Result<Option<QueryIntegrationSummary>, StorageError> {
        let session_id = session_id.to_string();
        self.request(|reply| Command::GetQueryIntegration { session_id, reply })
            .await
    }

    pub async fn list_queries(&self, session_id: &str) -> Result<Vec<QuerySummary>, StorageError> {
        let session_id = session_id.to_string();
        self.request(|reply| Command::ListQueries { session_id, reply })
            .await
    }

    pub async fn list_mutations(
        &self,
        session_id: &str,
    ) -> Result<Vec<MutationSummary>, StorageError> {
        let session_id = session_id.to_string();
        self.request(|reply| Command::ListMutations { session_id, reply })
            .await
    }

    pub async fn apply_query_detail(
        &self,
        session_id: &str,
        detail: &reactocrown_protocol::QueryDetailPayload,
        received_at_ms: u64,
    ) -> Result<bool, StorageError> {
        let session_id = session_id.to_string();
        let detail = Box::new(detail.clone());
        self.request(|reply| Command::ApplyQueryDetail {
            session_id,
            detail,
            received_at_ms,
            reply,
        })
        .await
    }

    pub async fn apply_mutation_detail(
        &self,
        session_id: &str,
        detail: &reactocrown_protocol::MutationDetailPayload,
        received_at_ms: u64,
    ) -> Result<bool, StorageError> {
        let session_id = session_id.to_string();
        let detail = Box::new(detail.clone());
        self.request(|reply| Command::ApplyMutationDetail {
            session_id,
            detail,
            received_at_ms,
            reply,
        })
        .await
    }

    pub async fn get_stored_query_detail(
        &self,
        session_id: &str,
        query_id: &str,
    ) -> Result<Option<QueryDetailRecord>, StorageError> {
        let session_id = session_id.to_string();
        let query_id = query_id.to_string();
        self.request(|reply| Command::GetStoredQueryDetail {
            session_id,
            query_id,
            reply,
        })
        .await
    }

    pub async fn get_stored_mutation_detail(
        &self,
        session_id: &str,
        mutation_id: &str,
    ) -> Result<Option<MutationDetailRecord>, StorageError> {
        let session_id = session_id.to_string();
        let mutation_id = mutation_id.to_string();
        self.request(|reply| Command::GetStoredMutationDetail {
            session_id,
            mutation_id,
            reply,
        })
        .await
    }

    pub async fn list_storage_providers(
        &self,
        session_id: &str,
    ) -> Result<Vec<StorageProviderSummary>, StorageError> {
        let session_id = session_id.to_string();
        self.request(|reply| Command::ListStorageProviders { session_id, reply })
            .await
    }

    pub async fn query_storage_keys(
        &self,
        query: StorageKeyQuery,
    ) -> Result<Option<StorageKeyPage>, StorageError> {
        self.request(|reply| Command::QueryStorageKeys { query, reply })
            .await
    }

    pub async fn get_storage_key_detail(
        &self,
        session_id: &str,
        provider_id: &str,
        key: &str,
    ) -> Result<Option<StorageKeyDetail>, StorageError> {
        let session_id = session_id.to_string();
        let provider_id = provider_id.to_string();
        let key = key.to_string();
        self.request(|reply| Command::GetStorageKeyDetail {
            session_id,
            provider_id,
            key,
            reply,
        })
        .await
    }

    pub async fn apply_storage_list_page(
        &self,
        session_id: &str,
        page: &reactocrown_protocol::StorageListPage,
        received_at_ms: u64,
    ) -> Result<bool, StorageError> {
        let session_id = session_id.to_string();
        let page = Box::new(page.clone());
        self.request(|reply| Command::ApplyStorageListPage {
            session_id,
            page,
            received_at_ms,
            reply,
        })
        .await
    }

    pub async fn apply_storage_value_detail(
        &self,
        session_id: &str,
        provider_id: &str,
        detail: &reactocrown_protocol::StorageValueDetail,
        received_at_ms: u64,
    ) -> Result<bool, StorageError> {
        let session_id = session_id.to_string();
        let provider_id = provider_id.to_string();
        let detail = Box::new(detail.clone());
        self.request(|reply| Command::ApplyStorageValueDetail {
            session_id,
            provider_id,
            detail,
            received_at_ms,
            reply,
        })
        .await
    }

    pub async fn delete_stored_storage_key(
        &self,
        session_id: &str,
        provider_id: &str,
        key: &str,
    ) -> Result<bool, StorageError> {
        let session_id = session_id.to_string();
        let provider_id = provider_id.to_string();
        let key = key.to_string();
        self.request(|reply| Command::DeleteStoredStorageKey {
            session_id,
            provider_id,
            key,
            reply,
        })
        .await
    }

    pub async fn clear_stored_storage_provider(
        &self,
        session_id: &str,
        provider_id: &str,
        updated_at_ms: u64,
    ) -> Result<u64, StorageError> {
        let session_id = session_id.to_string();
        let provider_id = provider_id.to_string();
        self.request(|reply| Command::ClearStoredStorageProvider {
            session_id,
            provider_id,
            updated_at_ms,
            reply,
        })
        .await
    }

    pub async fn export_session_storage(
        &self,
        session_id: &str,
    ) -> Result<StorageExportDocument, StorageError> {
        let session_id = session_id.to_string();
        self.request(|reply| Command::ExportSessionStorage { session_id, reply })
            .await
    }

    pub async fn query_session_overview(
        &self,
        session_id: &str,
    ) -> Result<SessionOverview, StorageError> {
        let session_id = session_id.to_string();
        self.request(|reply| Command::QuerySessionOverview { session_id, reply })
            .await
    }

    /// Waits until all previously enqueued writes and commands are processed.
    pub async fn flush(&self) -> Result<(), StorageError> {
        let (reply, receiver) = oneshot::channel();
        self.sender()?
            .send(Command::Flush { reply })
            .await
            .map_err(|_| StorageError::Unavailable)?;
        receiver.await.map_err(|_| StorageError::Unavailable)
    }
}

fn record_enqueue_failure(health: &Arc<Mutex<StorageHealth>>, dropped: u64) {
    if let Ok(mut health) = health.lock() {
        health.ok = false;
        health.error =
            Some("Local log storage queue is full; new logs were not saved.".to_string());
        health.dropped_writes = health.dropped_writes.saturating_add(dropped);
    }
}

fn record_worker_error(health: &Arc<Mutex<StorageHealth>>, message: &str, dropped: u64) {
    if let Ok(mut health) = health.lock() {
        health.ok = false;
        health.error = Some(message.to_string());
        health.dropped_writes = health.dropped_writes.saturating_add(dropped);
    }
}

fn record_worker_success(health: &Arc<Mutex<StorageHealth>>, batches: u64, events: u64) {
    if let Ok(mut health) = health.lock() {
        health.write_batches = health.write_batches.saturating_add(batches);
        health.log_events_written = health.log_events_written.saturating_add(events);
    }
}

fn record_network_success(health: &Arc<Mutex<StorageHealth>>, batches: u64, requests: u64) {
    if let Ok(mut health) = health.lock() {
        health.write_batches = health.write_batches.saturating_add(batches);
        health.network_requests_written = health.network_requests_written.saturating_add(requests);
    }
}

fn worker_loop(
    mut connection: Connection,
    mut receiver: mpsc::Receiver<Command>,
    health: Arc<Mutex<StorageHealth>>,
    mut config: StorageConfig,
    database_path: Option<std::path::PathBuf>,
) {
    let mut session_counts: HashMap<String, i64> = HashMap::new();
    let mut total_count: i64 = connection
        .query_row("SELECT COUNT(*) FROM log_events", [], |row| row.get(0))
        .unwrap_or(0);
    let mut network_session_counts: HashMap<String, i64> = HashMap::new();
    let mut network_total_count: i64 = connection
        .query_row("SELECT COUNT(*) FROM network_requests", [], |row| {
            row.get(0)
        })
        .unwrap_or(0);
    let mut pending: std::collections::VecDeque<Command> = std::collections::VecDeque::new();

    loop {
        let next = match pending.pop_front() {
            Some(command) => command,
            None => match receiver.blocking_recv() {
                Some(command) => command,
                None => break,
            },
        };
        match next {
            Command::UpsertSession(metadata) => {
                if let Err(error) = upsert_session(&mut connection, &metadata, None) {
                    let _ = error;
                    record_worker_error(
                        &health,
                        "Local log storage could not save session metadata.",
                        0,
                    );
                } else {
                    record_worker_success(&health, 1, 0);
                    let _ =
                        enforce_session_limits(&connection, &config, Some(&metadata.session_id));
                }
            }
            Command::FindResumableSession { token_hash, reply } => {
                let result = connection
                    .query_row(
                        "SELECT id FROM sessions WHERE resume_token_hash = ?1",
                        params![token_hash],
                        |row| row.get(0),
                    )
                    .optional()
                    .map_err(|_| StorageError::ReadFailed);
                let _ = reply.send(result);
            }
            Command::SaveResumableSession {
                metadata,
                token_hash,
                reply,
            } => {
                let result = upsert_session(&mut connection, &metadata, Some(&token_hash))
                    .map_err(|_| StorageError::WriteFailed);
                if result.is_ok() {
                    let _ =
                        enforce_session_limits(&connection, &config, Some(&metadata.session_id));
                }
                let _ = reply.send(result);
            }
            Command::EndSession {
                session_id,
                ended_at_ms,
            } => {
                let result = connection.execute(
                    "UPDATE sessions SET ended_at_ms = COALESCE(ended_at_ms, ?2),
                        status = CASE WHEN status = 'live' THEN 'completed' ELSE status END
                     WHERE id = ?1",
                    params![session_id, ended_at_ms as i64],
                );
                if result.is_err() {
                    record_worker_error(
                        &health,
                        "Local log storage could not update a session.",
                        0,
                    );
                }
                if mark_session_network_interrupted(&connection, &session_id, ended_at_ms).is_err()
                {
                    record_worker_error(
                        &health,
                        "Local network storage could not mark unfinished requests.",
                        0,
                    );
                }
                let _ = enforce_session_limits(&connection, &config, None);
            }
            Command::RecordDropped {
                session_id,
                dropped,
            } => {
                let result = connection.execute(
                    "UPDATE sessions SET dropped_reported = dropped_reported + ?2 WHERE id = ?1",
                    params![session_id, dropped as i64],
                );
                if result.is_err() {
                    record_worker_error(
                        &health,
                        "Local log storage could not record dropped events.",
                        0,
                    );
                }
            }
            Command::InsertLogs(mut logs) => {
                let mut extra: Vec<CapturedLog> = Vec::new();
                while logs.len() + extra.len() < 1024 {
                    match receiver.try_recv() {
                        Ok(Command::InsertLogs(more)) => extra.extend(more),
                        Ok(other) => {
                            pending.push_back(other);
                            break;
                        }
                        Err(_) => break,
                    }
                }
                logs.extend(extra);
                let count = logs.len() as u64;
                match insert_logs(
                    &mut connection,
                    &config,
                    logs,
                    &mut session_counts,
                    &mut total_count,
                ) {
                    Ok(inserted) => record_worker_success(&health, 1, inserted),
                    Err(error) => {
                        let _ = error;
                        record_worker_error(
                            &health,
                            "Local log storage could not save a log batch.",
                            count,
                        );
                    }
                }
            }
            Command::InsertNetworkEvents(events) => {
                let mut extra: Vec<CapturedNetworkEvent> = Vec::new();
                while events.len() + extra.len() < 512 {
                    match receiver.try_recv() {
                        Ok(Command::InsertNetworkEvents(more)) => extra.extend(more),
                        Ok(other) => {
                            pending.push_back(other);
                            break;
                        }
                        Err(_) => break,
                    }
                }
                let mut all = events;
                all.extend(extra);
                let event_count = all.len() as u64;
                match apply_network_events(
                    &mut connection,
                    &config,
                    all,
                    &mut network_session_counts,
                    &mut network_total_count,
                ) {
                    Ok(inserted) => {
                        record_network_success(&health, 1, inserted);
                    }
                    Err(error) => {
                        let _ = error;
                        record_worker_error(
                            &health,
                            "Local network storage could not save a captured request.",
                            event_count,
                        );
                    }
                }
            }
            Command::InterruptLiveWebSockets { ended_at_ms } => {
                if interrupt_live_websockets(&connection, ended_at_ms).is_err() {
                    record_worker_error(
                        &health,
                        "Local network storage could not interrupt live WebSocket connections.",
                        0,
                    );
                }
            }
            Command::InsertStateEvents(events) => {
                let mut extra: Vec<CapturedStateEvent> = Vec::new();
                while events.len() + extra.len() < 256 {
                    match receiver.try_recv() {
                        Ok(Command::InsertStateEvents(more)) => extra.extend(more),
                        Ok(other) => {
                            pending.push_back(other);
                            break;
                        }
                        Err(_) => break,
                    }
                }
                let mut all = events;
                all.extend(extra);
                let event_count = all.len() as u64;
                match apply_state_events(&mut connection, &config, all) {
                    Ok(inserted) => {
                        record_worker_success(&health, 1, 0);
                        let _ = inserted;
                    }
                    Err(error) => {
                        let _ = error;
                        record_worker_error(
                            &health,
                            "Local state storage could not save a captured state update.",
                            event_count,
                        );
                    }
                }
            }
            Command::InsertStorageProviders(providers) => {
                let mut applied = 0u64;
                for provider in &providers {
                    let mut clean = provider.clone();
                    sanitize_captured_storage_provider(&mut clean, &config);
                    match apply_storage_provider(&mut connection, &config, &clean) {
                        Ok(true) => applied += 1,
                        Ok(false) => {}
                        Err(_) => {
                            record_worker_error(
                                &health,
                                "Local storage inspector could not save provider metadata.",
                                providers.len() as u64,
                            );
                        }
                    }
                }
                if applied > 0 {
                    record_worker_success(&health, 1, 0);
                }
            }
            Command::InsertQueryEvents(events) => {
                let mut extra: Vec<CapturedQueryEvent> = Vec::new();
                while events.len() + extra.len() < 256 {
                    match receiver.try_recv() {
                        Ok(Command::InsertQueryEvents(more)) => extra.extend(more),
                        Ok(other) => {
                            pending.push_back(other);
                            break;
                        }
                        Err(_) => break,
                    }
                }
                let mut all = events;
                all.extend(extra);
                let event_count = all.len() as u64;
                let sanitized: Vec<CapturedQueryEvent> = all
                    .into_iter()
                    .map(|mut event| {
                        sanitize_captured_query_event(&mut event);
                        event
                    })
                    .collect();
                match apply_query_events(&mut connection, &config, sanitized) {
                    Ok(applied) => {
                        if applied > 0 {
                            record_worker_success(&health, 1, 0);
                        }
                        let _ = applied;
                    }
                    Err(_) => {
                        record_worker_error(
                            &health,
                            "Local query inspector could not save captured metadata.",
                            event_count,
                        );
                    }
                }
            }
            Command::GetQueryIntegration { session_id, reply } => {
                let _ = reply.send(get_query_integration(&connection, &session_id));
            }
            Command::InsertNavigationEvents(events) => {
                let mut extra: Vec<CapturedNavigationEvent> = Vec::new();
                while events.len() + extra.len() < 256 {
                    match receiver.try_recv() {
                        Ok(Command::InsertNavigationEvents(more)) => extra.extend(more),
                        Ok(other) => {
                            pending.push_back(other);
                            break;
                        }
                        Err(_) => break,
                    }
                }
                let mut all = events;
                all.extend(extra);
                let event_count = all.len() as u64;
                let sanitized: Vec<CapturedNavigationEvent> = all
                    .into_iter()
                    .map(|mut event| {
                        sanitize_captured_navigation_event(&mut event, &config);
                        event
                    })
                    .collect();
                match apply_navigation_events(&mut connection, &config, sanitized) {
                    Ok(applied) => {
                        if applied > 0 {
                            record_worker_success(&health, 1, 0);
                        }
                        let _ = applied;
                    }
                    Err(_) => {
                        record_worker_error(
                            &health,
                            "Local navigation inspector could not save captured metadata.",
                            event_count,
                        );
                    }
                }
            }
            Command::GetNavigationIntegration { session_id, reply } => {
                let _ = reply.send(get_navigation_integration(&connection, &session_id));
            }
            Command::GetNavigationState { session_id, reply } => {
                let _ = reply.send(get_navigation_state(&connection, &session_id));
            }
            Command::ListNavigationHistory {
                session_id,
                limit,
                offset,
                reply,
            } => {
                let _ = reply.send(list_navigation_history(
                    &connection,
                    &session_id,
                    limit,
                    offset,
                ));
            }
            Command::InsertCommandRegistries(registries) => {
                let sanitized: Vec<CapturedCommandRegistry> = registries
                    .into_iter()
                    .map(|mut registry| {
                        sanitize_captured_command_registry(&mut registry);
                        registry
                    })
                    .collect();
                match apply_command_registries(&mut connection, &config, sanitized) {
                    Ok(applied) => {
                        if applied > 0 {
                            record_worker_success(&health, 1, 0);
                        }
                    }
                    Err(_) => {
                        record_worker_error(
                            &health,
                            "Local command inspector could not save registered commands.",
                            1,
                        );
                    }
                }
            }
            Command::InsertCommandExecutions(executions) => {
                let sanitized: Vec<CommandExecutionRecord> = executions
                    .into_iter()
                    .map(|mut execution| {
                        sanitize_command_execution(&mut execution);
                        execution
                    })
                    .collect();
                let count = sanitized.len() as u64;
                match apply_command_executions(&mut connection, &config, sanitized) {
                    Ok(applied) => {
                        if applied > 0 {
                            record_worker_success(&health, 1, 0);
                        }
                    }
                    Err(_) => {
                        record_worker_error(
                            &health,
                            "Local command inspector could not save command execution history.",
                            count,
                        );
                    }
                }
            }
            Command::GetCommandRegistry { session_id, reply } => {
                let _ = reply.send(get_command_registry(&connection, &session_id));
            }
            Command::ListCommandHistory {
                session_id,
                limit,
                offset,
                reply,
            } => {
                let _ = reply.send(list_command_history(
                    &connection,
                    &session_id,
                    limit,
                    offset,
                ));
            }
            Command::ListQueries { session_id, reply } => {
                let _ = reply.send(list_queries(&connection, &session_id));
            }
            Command::ListMutations { session_id, reply } => {
                let _ = reply.send(list_mutations(&connection, &session_id));
            }
            Command::ApplyQueryDetail {
                session_id,
                detail,
                received_at_ms,
                reply,
            } => {
                let result = apply_query_detail(
                    &mut connection,
                    &config,
                    &session_id,
                    &detail,
                    received_at_ms,
                );
                if result.is_ok() {
                    record_worker_success(&health, 1, 0);
                } else {
                    record_worker_error(
                        &health,
                        "Local query inspector could not save cached query detail.",
                        0,
                    );
                }
                let _ = reply.send(result);
            }
            Command::ApplyMutationDetail {
                session_id,
                detail,
                received_at_ms,
                reply,
            } => {
                let result = apply_mutation_detail(
                    &mut connection,
                    &config,
                    &session_id,
                    &detail,
                    received_at_ms,
                );
                if result.is_ok() {
                    record_worker_success(&health, 1, 0);
                } else {
                    record_worker_error(
                        &health,
                        "Local query inspector could not save cached mutation detail.",
                        0,
                    );
                }
                let _ = reply.send(result);
            }
            Command::GetStoredQueryDetail {
                session_id,
                query_id,
                reply,
            } => {
                let _ = reply.send(get_stored_query_detail(&connection, &session_id, &query_id));
            }
            Command::GetStoredMutationDetail {
                session_id,
                mutation_id,
                reply,
            } => {
                let _ = reply.send(get_stored_mutation_detail(
                    &connection,
                    &session_id,
                    &mutation_id,
                ));
            }
            Command::ListStorageProviders { session_id, reply } => {
                let _ = reply.send(list_storage_providers(&connection, &session_id));
            }
            Command::QueryStorageKeys { query, reply } => {
                let _ = reply.send(query_storage_keys(&connection, &query));
            }
            Command::GetStorageKeyDetail {
                session_id,
                provider_id,
                key,
                reply,
            } => {
                let _ = reply.send(get_storage_key_detail(
                    &connection,
                    &config,
                    &session_id,
                    &provider_id,
                    &key,
                ));
            }
            Command::ApplyStorageListPage {
                session_id,
                page,
                received_at_ms,
                reply,
            } => {
                let result = apply_storage_list_page(
                    &mut connection,
                    &config,
                    &session_id,
                    &page,
                    received_at_ms,
                );
                if result.is_ok() {
                    record_worker_success(&health, 1, 0);
                } else {
                    record_worker_error(
                        &health,
                        "Local storage inspector could not save a key listing.",
                        0,
                    );
                }
                let _ = reply.send(result);
            }
            Command::ApplyStorageValueDetail {
                session_id,
                provider_id,
                detail,
                received_at_ms,
                reply,
            } => {
                let result = apply_storage_value_detail(
                    &mut connection,
                    &config,
                    &session_id,
                    &provider_id,
                    &detail,
                    received_at_ms,
                );
                if result.is_ok() {
                    record_worker_success(&health, 1, 0);
                } else {
                    record_worker_error(
                        &health,
                        "Local storage inspector could not save a captured value.",
                        0,
                    );
                }
                let _ = reply.send(result);
            }
            Command::DeleteStoredStorageKey {
                session_id,
                provider_id,
                key,
                reply,
            } => {
                let result = delete_storage_key(&connection, &session_id, &provider_id, &key);
                if result.is_ok() {
                    record_worker_success(&health, 1, 0);
                }
                let _ = reply.send(result);
            }
            Command::ClearStoredStorageProvider {
                session_id,
                provider_id,
                updated_at_ms,
                reply,
            } => {
                let result = clear_storage_provider_keys(
                    &connection,
                    &session_id,
                    &provider_id,
                    updated_at_ms,
                );
                if result.is_ok() {
                    record_worker_success(&health, 1, 0);
                }
                let _ = reply.send(result);
            }
            Command::ExportSessionStorage { session_id, reply } => {
                let _ = reply.send(export_session_storage(&connection, &config, &session_id));
            }
            Command::ListStateStores { session_id, reply } => {
                let _ = reply.send(list_state_stores(&connection, &session_id));
            }
            Command::GetStateStoreDetail {
                session_id,
                store_id,
                reply,
            } => {
                let _ = reply.send(get_state_store_detail(&connection, &session_id, &store_id));
            }
            Command::QueryNetwork { query, reply } => {
                let _ = reply.send(query_network(&connection, query));
            }
            Command::QueryNetworkRows {
                session_id,
                request_ids,
                reply,
            } => {
                let _ = reply.send(query_network_rows(&connection, &session_id, &request_ids));
            }
            Command::GetNetworkDetail {
                session_id,
                request_id,
                reply,
            } => {
                let _ = reply.send(get_network_detail(&connection, &session_id, &request_id));
            }
            Command::ClearSessionNetwork { session_id, reply } => {
                let result = clear_session_network(
                    &mut connection,
                    &session_id,
                    &mut network_session_counts,
                    &mut network_total_count,
                );
                if let Err(_error) = &result {
                    record_worker_error(
                        &health,
                        "Local network storage could not clear session requests.",
                        0,
                    );
                }
                let _ = reply.send(result);
            }
            Command::ExportSessionNetwork { session_id, reply } => {
                let _ = reply.send(export_session_network(&connection, &config, &session_id));
            }
            Command::ExportNetworkRequest {
                session_id,
                request_id,
                reply,
            } => {
                let _ = reply.send(export_network_request(
                    &connection,
                    &session_id,
                    &request_id,
                ));
            }
            Command::QueryLogs { query, reply } => {
                let _ = reply.send(query_logs(&connection, &config, query));
            }
            Command::GetLogDetail {
                session_id,
                event_id,
                reply,
            } => {
                let _ = reply.send(get_log_detail(&connection, &session_id, &event_id));
            }
            Command::ListSessions { limit, reply } => {
                let _ = reply.send(list_sessions(&connection, limit));
            }
            Command::ClearSessionLogs { session_id, reply } => {
                let result = clear_session_logs(
                    &mut connection,
                    &session_id,
                    &mut session_counts,
                    &mut total_count,
                );
                if result.is_ok() {
                    if let Ok(ClearLogsResult { cleared, .. }) = &result {
                        if *cleared > 0 {
                            record_worker_success(&health, 1, 0);
                        }
                    }
                } else {
                    record_worker_error(
                        &health,
                        "Local log storage could not clear session logs.",
                        0,
                    );
                }
                let _ = reply.send(result);
            }
            Command::ExportSession { session_id, reply } => {
                let _ = reply.send(export_session(&connection, &config, &session_id));
            }
            Command::ListDeviceAliases { reply } => {
                let _ = reply.send(list_device_aliases(&connection));
            }
            Command::SetDeviceAlias {
                identity_key,
                alias,
                reply,
            } => {
                let result = set_device_alias(&connection, &identity_key, alias.as_deref());
                if result.is_err() {
                    record_worker_error(
                        &health,
                        "Local device alias storage could not be updated.",
                        0,
                    );
                }
                let _ = reply.send(result);
            }
            Command::QuerySessionOverview { session_id, reply } => {
                let _ = reply.send(query_session_overview(&connection, &session_id));
            }
            Command::ListSessionLibrary { query, reply } => {
                let _ = reply.send(list_session_library(&connection, query));
            }
            Command::RenameSession {
                session_id,
                name,
                reply,
            } => {
                let result = rename_session(&connection, &session_id, name.as_deref());
                let _ = reply.send(result);
            }
            Command::DeleteSession { session_id, reply } => {
                let result = delete_session(&connection, &session_id);
                match &result {
                    Ok(deleted) => {
                        session_counts.remove(&session_id);
                        network_session_counts.remove(&session_id);
                        total_count = (total_count - deleted.deleted_logs as i64).max(0);
                        network_total_count =
                            (network_total_count - deleted.deleted_requests as i64).max(0);
                        record_worker_success(&health, 1, 0);
                    }
                    Err(_) => {
                        record_worker_error(
                            &health,
                            "Local storage could not delete the session.",
                            0,
                        );
                    }
                }
                let _ = reply.send(result);
            }
            Command::GetSessionStorageUsage { reply } => {
                let _ = reply.send(session_storage_usage(
                    &connection,
                    &config,
                    database_path.as_deref(),
                ));
            }
            Command::SearchSessionData {
                session_id,
                query,
                limit,
                reply,
            } => {
                let _ = reply.send(search_session_data(&connection, &session_id, &query, limit));
            }
            Command::ExportSessionArchive { session_id, reply } => {
                let _ = reply.send(archive::export_session_archive(
                    &connection,
                    &config,
                    &session_id,
                ));
            }
            Command::ImportSessionArchive { archive, reply } => {
                let result = archive::import_session_archive(
                    &mut connection,
                    &config,
                    &archive,
                    &mut session_counts,
                    &mut total_count,
                    &mut network_session_counts,
                    &mut network_total_count,
                );
                match &result {
                    Ok(imported) => {
                        session_counts
                            .insert(imported.session_id.clone(), imported.log_count as i64);
                        network_session_counts
                            .insert(imported.session_id.clone(), imported.network_count as i64);
                        total_count = connection
                            .query_row("SELECT COUNT(*) FROM log_events", [], |row| row.get(0))
                            .unwrap_or(total_count);
                        network_total_count = connection
                            .query_row("SELECT COUNT(*) FROM network_requests", [], |row| {
                                row.get(0)
                            })
                            .unwrap_or(network_total_count);
                        let _ = enforce_session_limits(
                            &connection,
                            &config,
                            Some(&imported.session_id),
                        );
                        record_worker_success(&health, 1, 0);
                    }
                    Err(_) => {
                        total_count = connection
                            .query_row("SELECT COUNT(*) FROM log_events", [], |row| row.get(0))
                            .unwrap_or(total_count);
                        network_total_count = connection
                            .query_row("SELECT COUNT(*) FROM network_requests", [], |row| {
                                row.get(0)
                            })
                            .unwrap_or(network_total_count);
                        record_worker_error(
                            &health,
                            "Local storage could not import the session archive.",
                            0,
                        );
                    }
                }
                let _ = reply.send(result);
            }
            Command::UpdateConfig {
                config: next_config,
                reply,
            } => {
                let next = next_config.normalized();
                let result = (|| -> Result<StorageConfig, StorageError> {
                    run_retention_cleanup(&connection, &next)
                        .map_err(|_| StorageError::WriteFailed)?;
                    let _ = enforce_session_limits(&connection, &next, None);
                    prune_existing_capture_limits(&connection, &next)
                        .map_err(|_| StorageError::WriteFailed)?;
                    session_counts = query_session_counts(&connection);
                    total_count = connection
                        .query_row("SELECT COUNT(*) FROM log_events", [], |row| row.get(0))
                        .unwrap_or(0);
                    network_session_counts = query_network_session_counts(&connection);
                    network_total_count = connection
                        .query_row("SELECT COUNT(*) FROM network_requests", [], |row| {
                            row.get(0)
                        })
                        .unwrap_or(0);
                    Ok(next.clone())
                })();
                if result.is_ok() {
                    config = next;
                }
                let _ = reply.send(result);
            }
            Command::ClearAllData { reply } => {
                let result = (|| -> Result<ClearAllDataResult, StorageError> {
                    let deleted_sessions: i64 = connection
                        .query_row("SELECT COUNT(*) FROM sessions", [], |row| row.get(0))
                        .unwrap_or(0);
                    let deleted_logs: i64 = connection
                        .query_row("SELECT COUNT(*) FROM log_events", [], |row| row.get(0))
                        .unwrap_or(0);
                    let deleted_network_requests: i64 = connection
                        .query_row("SELECT COUNT(*) FROM network_requests", [], |row| {
                            row.get(0)
                        })
                        .unwrap_or(0);
                    let deleted_device_aliases: i64 = connection
                        .query_row("SELECT COUNT(*) FROM device_aliases", [], |row| row.get(0))
                        .unwrap_or(0);
                    let deleted_applications: i64 = connection
                        .query_row("SELECT COUNT(*) FROM applications", [], |row| row.get(0))
                        .unwrap_or(0);
                    let deleted_devices: i64 = connection
                        .query_row("SELECT COUNT(*) FROM devices", [], |row| row.get(0))
                        .unwrap_or(0);
                    let transaction = connection
                        .transaction()
                        .map_err(|_| StorageError::WriteFailed)?;
                    transaction
                        .execute("DELETE FROM sessions", [])
                        .map_err(|_| StorageError::WriteFailed)?;
                    transaction
                        .execute("DELETE FROM device_aliases", [])
                        .map_err(|_| StorageError::WriteFailed)?;
                    transaction
                        .execute("DELETE FROM applications", [])
                        .map_err(|_| StorageError::WriteFailed)?;
                    transaction
                        .execute("DELETE FROM devices", [])
                        .map_err(|_| StorageError::WriteFailed)?;
                    transaction
                        .commit()
                        .map_err(|_| StorageError::WriteFailed)?;
                    session_counts.clear();
                    total_count = 0;
                    network_session_counts.clear();
                    network_total_count = 0;
                    Ok(ClearAllDataResult {
                        deleted_sessions: deleted_sessions.max(0) as u64,
                        deleted_logs: deleted_logs.max(0) as u64,
                        deleted_network_requests: deleted_network_requests.max(0) as u64,
                        deleted_device_aliases: deleted_device_aliases.max(0) as u64,
                        deleted_applications: deleted_applications.max(0) as u64,
                        deleted_devices: deleted_devices.max(0) as u64,
                        cleared_at_ms: now_ms(),
                    })
                })();
                if result.is_err() {
                    record_worker_error(&health, "Local captured data could not be deleted.", 0);
                } else {
                    record_worker_success(&health, 1, 0);
                }
                let _ = reply.send(result);
            }
            Command::Flush { reply } => {
                let _ = reply.send(());
            }
        }
    }
}

fn query_session_counts(connection: &Connection) -> HashMap<String, i64> {
    let mut counts = HashMap::new();
    if let Ok(mut statement) =
        connection.prepare("SELECT session_id, COUNT(*) FROM log_events GROUP BY session_id")
    {
        if let Ok(rows) = statement.query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
        }) {
            for row in rows.flatten() {
                counts.insert(row.0, row.1);
            }
        }
    }
    counts
}

fn query_network_session_counts(connection: &Connection) -> HashMap<String, i64> {
    let mut counts = HashMap::new();
    if let Ok(mut statement) =
        connection.prepare("SELECT session_id, COUNT(*) FROM network_requests GROUP BY session_id")
    {
        if let Ok(rows) = statement.query_map([], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
        }) {
            for row in rows.flatten() {
                counts.insert(row.0, row.1);
            }
        }
    }
    counts
}

fn prune_existing_capture_limits(
    connection: &Connection,
    config: &StorageConfig,
) -> Result<(), rusqlite::Error> {
    // Per-session log caps.
    let excess_sessions: Vec<(String, i64)> = {
        let mut statement = connection.prepare(
            "SELECT session_id, COUNT(*) FROM log_events GROUP BY session_id HAVING COUNT(*) > ?1",
        )?;
        let rows = statement.query_map(params![config.max_logs_per_session as i64], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
        })?;
        rows.filter_map(Result::ok).collect()
    };
    for (session_id, count) in excess_sessions {
        let overflow = (count - config.max_logs_per_session as i64).max(0);
        connection.execute(
            "DELETE FROM log_events WHERE id IN (
                SELECT id FROM log_events WHERE session_id = ?1 ORDER BY id ASC LIMIT ?2
             )",
            params![session_id, overflow],
        )?;
    }
    let total_logs: i64 = connection
        .query_row("SELECT COUNT(*) FROM log_events", [], |row| row.get(0))
        .unwrap_or(0);
    if total_logs > config.max_total_logs as i64 {
        connection.execute(
            "DELETE FROM log_events WHERE id IN (
                SELECT id FROM log_events ORDER BY id ASC LIMIT ?1
             )",
            params![total_logs - config.max_total_logs as i64],
        )?;
    }
    connection.execute(
        "UPDATE sessions SET event_count = (
            SELECT COUNT(*) FROM log_events WHERE session_id = sessions.id
         )",
        [],
    )?;

    // Per-session and global network request caps.
    let excess_network: Vec<(String, i64)> = {
        let mut statement = connection.prepare(
            "SELECT session_id, COUNT(*) FROM network_requests GROUP BY session_id HAVING COUNT(*) > ?1",
        )?;
        let rows = statement.query_map(params![config.max_requests_per_session as i64], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
        })?;
        rows.filter_map(Result::ok).collect()
    };
    for (session_id, count) in excess_network {
        let overflow = (count - config.max_requests_per_session as i64).max(0);
        connection.execute(
            "DELETE FROM network_requests WHERE id IN (
                SELECT id FROM network_requests WHERE session_id = ?1 ORDER BY id ASC LIMIT ?2
             )",
            params![session_id, overflow],
        )?;
    }
    let total_network: i64 = connection
        .query_row("SELECT COUNT(*) FROM network_requests", [], |row| {
            row.get(0)
        })
        .unwrap_or(0);
    if total_network > config.max_total_requests as i64 {
        connection.execute(
            "DELETE FROM network_requests WHERE id IN (
                SELECT id FROM network_requests ORDER BY id ASC LIMIT ?1
             )",
            params![total_network - config.max_total_requests as i64],
        )?;
    }
    connection.execute(
        "UPDATE sessions SET network_count = (
            SELECT COUNT(*) FROM network_requests
            WHERE session_id = sessions.id AND COALESCE(transport, '') != 'websocket'
         )",
        [],
    )?;
    Ok(())
}

fn upsert_session(
    connection: &mut Connection,
    metadata: &SessionMetadata,
    resume_token_hash: Option<&[u8]>,
) -> Result<(), rusqlite::Error> {
    let transaction = connection.transaction()?;

    let application_id: Option<i64> = if let Some(app_name) = metadata.app_name.as_deref() {
        let (app_name, _) = truncate_chars(app_name, 128);
        let (app_version, _) = truncate_chars(metadata.app_version.as_deref().unwrap_or(""), 64);
        let (platform, _) = truncate_chars(metadata.platform.as_deref().unwrap_or(""), 32);
        transaction.execute(
            "INSERT INTO applications (name, version, platform, first_seen_at_ms, last_seen_at_ms)
             VALUES (?1, ?2, ?3, ?4, ?4)
             ON CONFLICT(name, version, platform) DO UPDATE SET last_seen_at_ms = excluded.last_seen_at_ms",
            params![app_name, app_version, platform, metadata.started_at_ms as i64],
        )?;
        transaction
            .query_row(
                "SELECT id FROM applications WHERE name = ?1 AND version = ?2 AND platform = ?3",
                params![app_name, app_version, platform],
                |row| row.get(0),
            )
            .optional()?
    } else {
        None
    };

    let device_id: Option<i64> = {
        let identity_key = session_identity_key(metadata);
        let (device_name, _) = truncate_chars(
            metadata
                .device_name
                .as_deref()
                .map(str::trim)
                .filter(|value| !value.is_empty())
                .or_else(|| {
                    metadata
                        .device_id
                        .as_deref()
                        .map(str::trim)
                        .filter(|value| !value.is_empty())
                })
                .unwrap_or(metadata.client_name.as_str()),
            128,
        );
        let (platform, _) = truncate_chars(metadata.platform.as_deref().unwrap_or(""), 32);
        let (os_version, _) = truncate_chars(metadata.os_version.as_deref().unwrap_or(""), 64);
        transaction.execute(
            "INSERT INTO devices (identity_key, name, platform, os_version, first_seen_at_ms, last_seen_at_ms)
             VALUES (?1, ?2, ?3, ?4, ?5, ?5)
             ON CONFLICT(identity_key) DO UPDATE SET
                name = excluded.name,
                platform = excluded.platform,
                os_version = excluded.os_version,
                last_seen_at_ms = excluded.last_seen_at_ms",
            params![
                identity_key,
                device_name,
                platform,
                os_version,
                metadata.started_at_ms as i64
            ],
        )?;
        transaction
            .query_row(
                "SELECT id FROM devices WHERE identity_key = ?1",
                params![identity_key],
                |row| row.get(0),
            )
            .optional()?
    };

    let capabilities_json =
        serde_json::to_string(&metadata.capabilities).unwrap_or_else(|_| "[]".to_string());
    transaction.execute(
        "INSERT INTO sessions (
            id, application_ref_id, device_ref_id, client_name, client_version, capabilities_json,
            app_name, app_version, platform, device_name, device_id, os_version, runtime_version,
            started_at_ms, ended_at_ms, event_count, dropped_reported, last_log_at_ms, created_at_ms,
            status, imported, resume_token_hash
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, NULL, 0, 0, NULL, ?15,
            'live', 0, ?16)
         ON CONFLICT(id) DO UPDATE SET
            application_ref_id = COALESCE(excluded.application_ref_id, sessions.application_ref_id),
            device_ref_id = COALESCE(excluded.device_ref_id, sessions.device_ref_id),
            client_name = excluded.client_name,
            client_version = excluded.client_version,
            capabilities_json = excluded.capabilities_json,
            app_name = COALESCE(excluded.app_name, sessions.app_name),
            app_version = COALESCE(excluded.app_version, sessions.app_version),
            platform = COALESCE(excluded.platform, sessions.platform),
            device_name = COALESCE(excluded.device_name, sessions.device_name),
            device_id = COALESCE(excluded.device_id, sessions.device_id),
            os_version = COALESCE(excluded.os_version, sessions.os_version),
            runtime_version = COALESCE(excluded.runtime_version, sessions.runtime_version),
            ended_at_ms = CASE WHEN excluded.resume_token_hash IS NOT NULL THEN NULL ELSE sessions.ended_at_ms END,
            status = CASE WHEN excluded.resume_token_hash IS NOT NULL THEN 'live' ELSE sessions.status END",
        params![
            metadata.session_id,
            application_id,
            device_id,
            metadata.client_name,
            metadata.client_version,
            capabilities_json,
            metadata.app_name,
            metadata.app_version,
            metadata.platform,
            metadata.device_name,
            metadata.device_id,
            metadata.os_version,
            metadata.runtime_version,
            metadata.started_at_ms as i64,
            now_ms() as i64,
            resume_token_hash,
        ],
    )?;
    transaction.commit()
}

fn insert_logs(
    connection: &mut Connection,
    config: &StorageConfig,
    mut logs: Vec<CapturedLog>,
    session_counts: &mut HashMap<String, i64>,
    total_count: &mut i64,
) -> Result<u64, rusqlite::Error> {
    for log in &mut logs {
        sanitize_captured_log(log, config);
        if log.event_id.is_empty() || log.session_id.is_empty() {
            continue;
        }
    }
    logs.retain(|log| !log.event_id.is_empty() && !log.session_id.is_empty());

    let transaction = connection.transaction()?;
    let mut inserted = 0u64;
    let mut touched_sessions: HashMap<String, i64> = HashMap::new();
    let mut max_timestamps: HashMap<String, i64> = HashMap::new();

    {
        let mut statement = transaction.prepare_cached(
            "INSERT OR IGNORE INTO log_events (
                session_id, event_id, timestamp_ms, received_at_ms, level, source,
                message, message_truncated, args_json, args_truncated, stack, stack_truncated,
                repeat_key, payload_bytes
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
        )?;
        for log in &logs {
            let args_json = log
                .args
                .as_ref()
                .map(|args| serde_json::to_string(args).unwrap_or_else(|_| "[]".to_string()));
            let payload_bytes = log.message.len()
                + log.source.as_deref().map(str::len).unwrap_or(0)
                + log.stack.as_deref().map(str::len).unwrap_or(0)
                + args_json.as_deref().map(str::len).unwrap_or(0);
            let changes = statement.execute(params![
                log.session_id,
                log.event_id,
                log.timestamp_ms as i64,
                log.received_at_ms as i64,
                level_to_str(log.level),
                log.source,
                log.message,
                if log.message_truncated { 1 } else { 0 },
                args_json,
                if log.args_truncated { 1 } else { 0 },
                log.stack,
                if log.stack_truncated { 1 } else { 0 },
                repeat_key(log.level, log.source.as_deref(), &log.message),
                payload_bytes as i64,
            ])?;
            if changes > 0 {
                inserted += 1;
                *touched_sessions.entry(log.session_id.clone()).or_insert(0) += 1;
                let timestamp = log.timestamp_ms as i64;
                let entry = max_timestamps
                    .entry(log.session_id.clone())
                    .or_insert(timestamp);
                if timestamp > *entry {
                    *entry = timestamp;
                }
            }
        }
    }

    if inserted == 0 {
        transaction.commit()?;
        return Ok(0);
    }

    let mut removed_by_retention = 0i64;
    for (session_id, added) in &touched_sessions {
        let count = match session_counts.get(session_id).copied() {
            Some(value) => {
                let next = value + added;
                session_counts.insert(session_id.clone(), next);
                next
            }
            None => {
                // The rows for this batch are already inserted in this
                // transaction, so the SQL count includes `added` once.
                let existing: i64 = transaction.query_row(
                    "SELECT COUNT(*) FROM log_events WHERE session_id = ?1",
                    params![session_id],
                    |row| row.get(0),
                )?;
                session_counts.insert(session_id.clone(), existing);
                existing
            }
        };
        session_counts.insert(session_id.clone(), count);
        let overflow = (count - config.max_logs_per_session as i64).max(0);
        let mut remaining = count;
        if overflow > 0 {
            let deleted = transaction.execute(
                "DELETE FROM log_events WHERE id IN (
                    SELECT id FROM log_events WHERE session_id = ?1 ORDER BY id ASC LIMIT ?2
                 )",
                params![session_id, overflow],
            )? as i64;
            removed_by_retention += deleted;
            remaining = (count - deleted).max(0);
            session_counts.insert(session_id.clone(), remaining);
        }
        let max_timestamp = max_timestamps.get(session_id).copied().unwrap_or(0);
        transaction.execute(
            "UPDATE sessions SET
                event_count = ?2,
                last_log_at_ms = CASE
                    WHEN last_log_at_ms IS NULL OR last_log_at_ms < ?3 THEN ?3
                    ELSE last_log_at_ms
                END
             WHERE id = ?1",
            params![session_id, remaining, max_timestamp],
        )?;
    }
    *total_count = (*total_count + inserted as i64 - removed_by_retention).max(0);

    if *total_count > config.max_total_logs as i64 {
        let overflow = *total_count - config.max_total_logs as i64;
        let affected: Vec<String> = {
            let mut statement = transaction
                .prepare("SELECT DISTINCT session_id FROM log_events ORDER BY id ASC LIMIT ?1")?;
            let rows = statement.query_map(params![overflow], |row| row.get(0))?;
            rows.filter_map(Result::ok).collect()
        };
        transaction.execute(
            "DELETE FROM log_events WHERE id IN (
                SELECT id FROM log_events ORDER BY id ASC LIMIT ?1
             )",
            params![overflow],
        )?;
        for session_id in affected {
            let remaining: i64 = transaction.query_row(
                "SELECT COUNT(*) FROM log_events WHERE session_id = ?1",
                params![session_id],
                |row| row.get(0),
            )?;
            session_counts.insert(session_id.clone(), remaining);
            transaction.execute(
                "UPDATE sessions SET event_count = ?2 WHERE id = ?1",
                params![session_id, remaining],
            )?;
        }
        *total_count = config.max_total_logs as i64;
    }

    transaction.commit()?;
    Ok(inserted)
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

fn build_filter(query: &LogQuery, include_cursor: bool) -> (String, Vec<SqlValue>) {
    let mut clause = String::from("e.session_id = ?");
    let mut params: Vec<SqlValue> = vec![SqlValue::Text(query.session_id.clone())];
    if let Some(level) = query.level {
        clause.push_str(" AND e.level = ?");
        params.push(SqlValue::Text(level_to_str(level).to_string()));
    }
    if let Some(source) = query
        .source
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        clause.push_str(" AND e.source = ?");
        params.push(SqlValue::Text(source.to_string()));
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
                " AND e.id IN (SELECT rowid FROM log_events_fts WHERE log_events_fts MATCH ?)",
            );
            params.push(SqlValue::Text(sessions::fts_phrase(&term)));
        } else {
            let pattern = escape_like(&term);
            clause.push_str(
                " AND (e.message LIKE ? ESCAPE '\\' OR COALESCE(e.source, '') LIKE ? ESCAPE '\\' OR COALESCE(e.args_json, '') LIKE ? ESCAPE '\\')",
            );
            for _ in 0..3 {
                params.push(SqlValue::Text(pattern.clone()));
            }
        }
    }
    if include_cursor {
        if let Some(cursor) = query.cursor_id {
            match query.direction {
                PageDirection::Older => {
                    clause.push_str(" AND e.id < ?");
                    params.push(SqlValue::Integer(cursor));
                }
                PageDirection::Newer => {
                    clause.push_str(" AND e.id > ?");
                    params.push(SqlValue::Integer(cursor));
                }
                PageDirection::Latest => {}
            }
        }
    }
    (clause, params)
}

fn query_logs(
    connection: &Connection,
    config: &StorageConfig,
    query: LogQuery,
) -> Result<LogPage, StorageError> {
    let session_exists: Option<u64> = connection
        .query_row(
            "SELECT dropped_reported FROM sessions WHERE id = ?1",
            params![query.session_id],
            |row| row.get::<_, i64>(0),
        )
        .optional()
        .map_err(|_| StorageError::ReadFailed)?
        .map(|value| value.max(0) as u64);
    let dropped_reported = session_exists.ok_or(StorageError::SessionNotFound)?;
    let limit = query.limit.clamp(1, MAX_PAGE_LIMIT) as i64;

    let (base_clause, base_params) = build_filter(&query, false);
    let (cursor_clause, cursor_params) = build_filter(&query, true);

    let matched_count: i64 = {
        let sql = format!("SELECT COUNT(*) FROM log_events e WHERE {base_clause}");
        connection
            .query_row(&sql, params_from_iter(base_params.iter()), |row| row.get(0))
            .map_err(|_| StorageError::ReadFailed)?
    };

    let (rows, has_older, has_newer) = match query.direction {
        PageDirection::Latest => {
            let sql = format!(
                "SELECT e.id, e.event_id, e.session_id, e.timestamp_ms, e.received_at_ms, e.level, e.source,
                        substr(e.message, 1, {MAX_PREVIEW_CHARS}),
                        CASE WHEN length(e.message) > {MAX_PREVIEW_CHARS} THEN 1 ELSE 0 END,
                        e.repeat_key,
                        CASE WHEN e.args_json IS NOT NULL AND e.args_json != 'null' THEN 1 ELSE 0 END,
                        CASE WHEN e.stack IS NOT NULL AND length(e.stack) > 0 THEN 1 ELSE 0 END,
                        e.message_truncated, e.args_truncated, e.stack_truncated
                 FROM log_events e WHERE {base_clause} ORDER BY e.id DESC LIMIT ?"
            );
            let mut params = base_params.clone();
            params.push(SqlValue::Integer(limit));
            let mut rows = read_rows(connection, &sql, &params)?;
            rows.reverse();
            let has_older = match rows.first() {
                Some(first) => {
                    exists_relative(connection, &base_clause, &base_params, "<", first.id)?
                }
                None => false,
            };
            let has_newer = match rows.last() {
                Some(last) => {
                    exists_relative(connection, &base_clause, &base_params, ">", last.id)?
                }
                None => false,
            };
            (rows, has_older, has_newer)
        }
        PageDirection::Older => {
            let cursor = query.cursor_id.ok_or(StorageError::InvalidQuery)?;
            let sql = format!(
                "SELECT e.id, e.event_id, e.session_id, e.timestamp_ms, e.received_at_ms, e.level, e.source,
                        substr(e.message, 1, {MAX_PREVIEW_CHARS}),
                        CASE WHEN length(e.message) > {MAX_PREVIEW_CHARS} THEN 1 ELSE 0 END,
                        e.repeat_key,
                        CASE WHEN e.args_json IS NOT NULL AND e.args_json != 'null' THEN 1 ELSE 0 END,
                        CASE WHEN e.stack IS NOT NULL AND length(e.stack) > 0 THEN 1 ELSE 0 END,
                        e.message_truncated, e.args_truncated, e.stack_truncated
                 FROM log_events e WHERE {cursor_clause} ORDER BY e.id DESC LIMIT ?"
            );
            let mut params = cursor_params;
            params.push(SqlValue::Integer(limit));
            let mut rows = read_rows(connection, &sql, &params)?;
            rows.reverse();
            let has_older = match rows.first() {
                Some(first) => {
                    exists_relative(connection, &base_clause, &base_params, "<", first.id)?
                }
                None => false,
            };
            let has_newer = match rows.last() {
                Some(last) => {
                    exists_relative(connection, &base_clause, &base_params, ">", last.id)?
                }
                None => cursor > 0,
            };
            (rows, has_older, has_newer)
        }
        PageDirection::Newer => {
            let cursor = query.cursor_id.ok_or(StorageError::InvalidQuery)?;
            let sql = format!(
                "SELECT e.id, e.event_id, e.session_id, e.timestamp_ms, e.received_at_ms, e.level, e.source,
                        substr(e.message, 1, {MAX_PREVIEW_CHARS}),
                        CASE WHEN length(e.message) > {MAX_PREVIEW_CHARS} THEN 1 ELSE 0 END,
                        e.repeat_key,
                        CASE WHEN e.args_json IS NOT NULL AND e.args_json != 'null' THEN 1 ELSE 0 END,
                        CASE WHEN e.stack IS NOT NULL AND length(e.stack) > 0 THEN 1 ELSE 0 END,
                        e.message_truncated, e.args_truncated, e.stack_truncated
                 FROM log_events e WHERE {cursor_clause} ORDER BY e.id ASC LIMIT ?"
            );
            let mut params = cursor_params;
            params.push(SqlValue::Integer(limit));
            let rows = read_rows(connection, &sql, &params)?;
            let has_newer = match rows.last() {
                Some(last) => {
                    exists_relative(connection, &base_clause, &base_params, ">", last.id)?
                }
                None => cursor > 0,
            };
            let has_older = match rows.first() {
                Some(first) => {
                    exists_relative(connection, &base_clause, &base_params, "<", first.id)?
                }
                None => false,
            };
            (rows, has_older, has_newer)
        }
    };

    let by_level = level_counts(connection, &query.session_id)?;
    let total = by_level.total();
    let sources = {
        let mut statement = connection
            .prepare(
                "SELECT DISTINCT source FROM log_events
                 WHERE session_id = ?1 AND source IS NOT NULL AND length(source) > 0
                 ORDER BY source ASC LIMIT 200",
            )
            .map_err(|_| StorageError::ReadFailed)?;
        let rows = statement
            .query_map(params![query.session_id], |row| row.get::<_, String>(0))
            .map_err(|_| StorageError::ReadFailed)?;
        rows.filter_map(Result::ok).collect()
    };
    let _ = config;

    Ok(LogPage {
        session_id: query.session_id,
        rows,
        has_older,
        has_newer,
        matched_count: matched_count.max(0) as u64,
        facets: LogFacets {
            total,
            by_level,
            sources,
            dropped_reported,
        },
    })
}

fn exists_relative(
    connection: &Connection,
    base_clause: &str,
    base_params: &[SqlValue],
    operator: &str,
    id: i64,
) -> Result<bool, StorageError> {
    let sql = format!(
        "SELECT EXISTS(SELECT 1 FROM log_events e WHERE {base_clause} AND e.id {operator} ?)"
    );
    let mut params = base_params.to_vec();
    params.push(SqlValue::Integer(id));
    connection
        .query_row(&sql, params_from_iter(params.iter()), |row| {
            row.get::<_, i64>(0)
        })
        .map(|value| value > 0)
        .map_err(|_| StorageError::ReadFailed)
}

fn level_counts(connection: &Connection, session_id: &str) -> Result<LevelCounts, StorageError> {
    let mut statement = connection
        .prepare("SELECT level, COUNT(*) FROM log_events WHERE session_id = ?1 GROUP BY level")
        .map_err(|_| StorageError::ReadFailed)?;
    let rows = statement
        .query_map(params![session_id], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
        })
        .map_err(|_| StorageError::ReadFailed)?;
    let mut counts = LevelCounts::default();
    for row in rows {
        let (level, count) = row.map_err(|_| StorageError::ReadFailed)?;
        if count > 0 {
            counts.add(parse_level(&level), count as u64);
        }
    }
    Ok(counts)
}

fn read_rows(
    connection: &Connection,
    sql: &str,
    params: &[SqlValue],
) -> Result<Vec<LogRow>, StorageError> {
    let mut statement = connection
        .prepare(sql)
        .map_err(|_| StorageError::ReadFailed)?;
    let mapped = statement
        .query_map(params_from_iter(params.iter()), |row| {
            Ok(LogRow {
                id: row.get(0)?,
                event_id: row.get(1)?,
                session_id: row.get(2)?,
                timestamp_ms: row.get::<_, i64>(3)?.max(0) as u64,
                received_at_ms: row.get::<_, i64>(4)?.max(0) as u64,
                level: parse_level(&row.get::<_, String>(5)?),
                source: row.get(6)?,
                message_preview: row.get(7)?,
                preview_truncated: row.get::<_, i64>(8)? != 0,
                repeat_key: row.get(9)?,
                args_present: row.get::<_, i64>(10)? != 0,
                stack_present: row.get::<_, i64>(11)? != 0,
                message_truncated: row.get::<_, i64>(12)? != 0,
                args_truncated: row.get::<_, i64>(13)? != 0,
                stack_truncated: row.get::<_, i64>(14)? != 0,
            })
        })
        .map_err(|_| StorageError::ReadFailed)?;
    mapped
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| StorageError::ReadFailed)
}

fn get_log_detail(
    connection: &Connection,
    session_id: &str,
    event_id: &str,
) -> Result<Option<LogDetail>, StorageError> {
    connection
        .query_row(
            "SELECT id, event_id, session_id, timestamp_ms, received_at_ms, level, source,
                    message, message_truncated, args_json, args_truncated, stack, stack_truncated, repeat_key
             FROM log_events WHERE session_id = ?1 AND event_id = ?2",
            params![session_id, event_id],
            |row| {
                let args_json: Option<String> = row.get(9)?;
                let args = args_json.and_then(|raw| serde_json::from_str::<JsonValue>(&raw).ok());
                Ok(LogDetail {
                    id: row.get(0)?,
                    event_id: row.get(1)?,
                    session_id: row.get(2)?,
                    timestamp_ms: row.get::<_, i64>(3)?.max(0) as u64,
                    received_at_ms: row.get::<_, i64>(4)?.max(0) as u64,
                    level: parse_level(&row.get::<_, String>(5)?),
                    source: row.get(6)?,
                    message: row.get(7)?,
                    message_truncated: row.get::<_, i64>(8)? != 0,
                    args,
                    args_truncated: row.get::<_, i64>(10)? != 0,
                    stack: row.get(11)?,
                    stack_truncated: row.get::<_, i64>(12)? != 0,
                    repeat_key: row.get(13)?,
                })
            },
        )
        .optional()
        .map_err(|_| StorageError::ReadFailed)
}

fn session_summary_from_row(row: &rusqlite::Row<'_>) -> Result<LogSessionSummary, rusqlite::Error> {
    Ok(LogSessionSummary {
        session_id: row.get(0)?,
        app_name: row.get(1)?,
        app_version: row.get(2)?,
        device_name: row.get(3)?,
        platform: row.get(4)?,
        os_version: row.get(5)?,
        client_name: row.get(6)?,
        client_version: row.get(7)?,
        started_at_ms: row.get::<_, i64>(8)?.max(0) as u64,
        ended_at_ms: row
            .get::<_, Option<i64>>(9)?
            .map(|value| value.max(0) as u64),
        log_count: row.get::<_, i64>(10)?.max(0) as u64,
        dropped_reported: row.get::<_, i64>(11)?.max(0) as u64,
        last_log_at_ms: row
            .get::<_, Option<i64>>(12)?
            .map(|value| value.max(0) as u64),
        network_count: row.get::<_, i64>(13)?.max(0) as u64,
        last_network_at_ms: row
            .get::<_, Option<i64>>(14)?
            .map(|value| value.max(0) as u64),
        identity_key: row
            .get::<_, Option<String>>(15)?
            .filter(|value| !value.is_empty()),
        device_alias: row
            .get::<_, Option<String>>(16)?
            .filter(|value| !value.is_empty()),
        capabilities: row
            .get::<_, Option<String>>(17)?
            .and_then(|raw| serde_json::from_str::<Vec<String>>(&raw).ok())
            .unwrap_or_default(),
        device_id: row.get::<_, Option<String>>(18)?,
        runtime_version: row.get::<_, Option<String>>(19)?,
        name: row
            .get::<_, Option<String>>(20)?
            .filter(|value| !value.is_empty()),
        status: session_status_parse(
            row.get::<_, Option<String>>(21)?
                .as_deref()
                .unwrap_or("completed"),
        ),
        imported: row.get::<_, i64>(22)? != 0,
        websocket_count: row.get::<_, i64>(23)?.max(0) as u64,
    })
}

const SESSION_SELECT: &str = "SELECT s.id, s.app_name, s.app_version, s.device_name, s.platform,
    s.os_version, s.client_name, s.client_version, s.started_at_ms, s.ended_at_ms,
    s.event_count, s.dropped_reported, s.last_log_at_ms, s.network_count,
    s.last_network_at_ms, d.identity_key, a.alias, s.capabilities_json,
    s.device_id, s.runtime_version, s.name, s.status, s.imported,
    (SELECT COUNT(*) FROM network_requests n
     WHERE n.session_id = s.id AND n.transport = 'websocket') AS websocket_count
    FROM sessions s
    LEFT JOIN devices d ON d.id = s.device_ref_id
    LEFT JOIN device_aliases a ON a.identity_key = d.identity_key";

fn get_session_summary(
    connection: &Connection,
    session_id: &str,
) -> Result<Option<LogSessionSummary>, StorageError> {
    connection
        .query_row(
            &format!("{SESSION_SELECT} WHERE s.id = ?1"),
            params![session_id],
            session_summary_from_row,
        )
        .optional()
        .map_err(|_| StorageError::ReadFailed)
}

fn list_sessions(
    connection: &Connection,
    limit: u32,
) -> Result<Vec<LogSessionSummary>, StorageError> {
    let limit = limit.clamp(1, MAX_SESSION_LIST_LIMIT) as i64;
    let mut statement = connection
        .prepare(&format!(
            "{SESSION_SELECT} ORDER BY COALESCE(s.last_network_at_ms, s.last_log_at_ms, s.started_at_ms) DESC, s.started_at_ms DESC LIMIT ?1"
        ))
        .map_err(|_| StorageError::ReadFailed)?;
    let rows = statement
        .query_map(params![limit], session_summary_from_row)
        .map_err(|_| StorageError::ReadFailed)?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|_| StorageError::ReadFailed)
}

/// Mirrors `reactocrown_core::device_identity_key` for session metadata.
fn session_identity_key(metadata: &SessionMetadata) -> String {
    let device_id = metadata
        .device_id
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty());
    let device_name = metadata
        .device_name
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty());
    let platform = metadata.platform.as_deref().map(str::trim).unwrap_or("");
    let raw = match (device_id, device_name) {
        (Some(id), _) => id.to_string(),
        (None, Some(name)) => format!("{name}|{platform}"),
        (None, None) => format!("{}|{}", metadata.client_name.trim(), platform),
    };
    truncate_chars(&raw, MAX_DEVICE_ALIAS_KEY_CHARS).0
}

fn list_device_aliases(connection: &Connection) -> Result<Vec<DeviceAlias>, StorageError> {
    let mut statement = connection
        .prepare(
            "SELECT identity_key, alias FROM device_aliases ORDER BY identity_key ASC LIMIT 128",
        )
        .map_err(|_| StorageError::ReadFailed)?;
    let rows = statement
        .query_map([], |row| {
            Ok(DeviceAlias {
                identity_key: row.get(0)?,
                alias: row.get(1)?,
            })
        })
        .map_err(|_| StorageError::ReadFailed)?;
    rows.collect::<Result<Vec<_>, _>>()
        .map_err(|_| StorageError::ReadFailed)
}

fn sanitize_alias(alias: Option<&str>) -> Option<String> {
    let trimmed = alias?.trim();
    if trimmed.is_empty() {
        return None;
    }
    // Local display text only: collapse control characters to spaces and bound.
    let cleaned: String = trimmed
        .chars()
        .map(|ch| if ch.is_control() { ' ' } else { ch })
        .collect();
    let (bounded, _) = truncate_chars(cleaned.trim(), MAX_DEVICE_ALIAS_CHARS);
    let bounded = bounded.trim().to_string();
    if bounded.is_empty() {
        None
    } else {
        Some(bounded)
    }
}

fn set_device_alias(
    connection: &Connection,
    identity_key: &str,
    alias: Option<&str>,
) -> Result<(), StorageError> {
    let (identity_key, _) = truncate_chars(identity_key.trim(), MAX_DEVICE_ALIAS_KEY_CHARS);
    if identity_key.is_empty() {
        return Err(StorageError::InvalidQuery);
    }
    match sanitize_alias(alias) {
        Some(alias) => {
            connection
                .execute(
                    "INSERT INTO device_aliases (identity_key, alias, updated_at_ms)
                     VALUES (?1, ?2, ?3)
                     ON CONFLICT(identity_key) DO UPDATE SET
                        alias = excluded.alias,
                        updated_at_ms = excluded.updated_at_ms",
                    params![identity_key, alias, now_ms() as i64],
                )
                .map_err(|_| StorageError::WriteFailed)?;
        }
        None => {
            connection
                .execute(
                    "DELETE FROM device_aliases WHERE identity_key = ?1",
                    params![identity_key],
                )
                .map_err(|_| StorageError::WriteFailed)?;
        }
    }
    Ok(())
}

fn clear_session_logs(
    connection: &mut Connection,
    session_id: &str,
    session_counts: &mut HashMap<String, i64>,
    total_count: &mut i64,
) -> Result<ClearLogsResult, StorageError> {
    let transaction: Transaction<'_> = connection
        .transaction()
        .map_err(|_| StorageError::WriteFailed)?;
    let exists: Option<i64> = transaction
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
    let cleared = transaction
        .execute(
            "DELETE FROM log_events WHERE session_id = ?1",
            params![session_id],
        )
        .map_err(|_| StorageError::WriteFailed)? as u64;
    transaction
        .execute(
            "UPDATE sessions SET event_count = 0, last_log_at_ms = NULL WHERE id = ?1",
            params![session_id],
        )
        .map_err(|_| StorageError::WriteFailed)?;
    transaction
        .commit()
        .map_err(|_| StorageError::WriteFailed)?;
    session_counts.insert(session_id.to_string(), 0);
    *total_count = total_count.saturating_sub(cleared as i64).max(0);
    Ok(ClearLogsResult {
        session_id: session_id.to_string(),
        cleared,
    })
}

fn export_session(
    connection: &Connection,
    config: &StorageConfig,
    session_id: &str,
) -> Result<LogExportDocument, StorageError> {
    let session =
        get_session_summary(connection, session_id)?.ok_or(StorageError::SessionNotFound)?;
    let max_export = config.max_export_logs.max(1);
    let mut statement = connection
        .prepare(
            "SELECT id, event_id, session_id, timestamp_ms, received_at_ms, level, source,
                    message, message_truncated, args_json, args_truncated, stack, stack_truncated, repeat_key
             FROM log_events WHERE session_id = ?1 ORDER BY id ASC LIMIT ?2",
        )
        .map_err(|_| StorageError::ReadFailed)?;
    let mapped = statement
        .query_map(params![session_id, (max_export + 1) as i64], |row| {
            let args_json: Option<String> = row.get(9)?;
            let args = args_json.and_then(|raw| serde_json::from_str::<JsonValue>(&raw).ok());
            Ok(LogDetail {
                id: row.get(0)?,
                event_id: row.get(1)?,
                session_id: row.get(2)?,
                timestamp_ms: row.get::<_, i64>(3)?.max(0) as u64,
                received_at_ms: row.get::<_, i64>(4)?.max(0) as u64,
                level: parse_level(&row.get::<_, String>(5)?),
                source: row.get(6)?,
                message: row.get(7)?,
                message_truncated: row.get::<_, i64>(8)? != 0,
                args,
                args_truncated: row.get::<_, i64>(10)? != 0,
                stack: row.get(11)?,
                stack_truncated: row.get::<_, i64>(12)? != 0,
                repeat_key: row.get(13)?,
            })
        })
        .map_err(|_| StorageError::ReadFailed)?;
    let mut logs = mapped
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| StorageError::ReadFailed)?;
    let truncated = logs.len() > max_export;
    logs.truncate(max_export);
    Ok(LogExportDocument {
        format: "reactocrown.logs.v1",
        exported_at_ms: now_ms(),
        truncated,
        session,
        logs,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::collections::BTreeMap;

    fn captured(session_id: &str, index: usize, level: LogLevel, message: &str) -> CapturedLog {
        CapturedLog {
            event_id: format!("evt-{index}"),
            session_id: session_id.to_string(),
            timestamp_ms: 1_700_000_000_000 + index as u64,
            received_at_ms: 1_700_000_000_100 + index as u64,
            level,
            source: Some("test/source".to_string()),
            message: message.to_string(),
            args: Some(vec![json!({ "index": index, "password": "secret-value" })]),
            stack: None,
            message_truncated: false,
            args_truncated: false,
            stack_truncated: false,
        }
    }

    fn metadata(session_id: &str) -> SessionMetadata {
        SessionMetadata {
            session_id: session_id.to_string(),
            client_name: "@reactocrown/react-native".to_string(),
            client_version: "0.1.0".to_string(),
            capabilities: vec!["logs".to_string()],
            app_name: Some("Orbit Tasks".to_string()),
            app_version: Some("1.0.0".to_string()),
            platform: Some("android".to_string()),
            device_name: Some("Pixel 8".to_string()),
            device_id: Some("device-1".to_string()),
            os_version: Some("15".to_string()),
            runtime_version: None,
            started_at_ms: now_ms(),
        }
    }

    async fn open_test() -> Storage {
        Storage::open_in_memory(StorageConfig::default()).expect("open in-memory storage")
    }

    #[tokio::test]
    async fn stores_lists_paginates_and_scopes_logs() {
        let storage = open_test().await;
        storage.upsert_session(metadata("sess-a"));
        storage.upsert_session(SessionMetadata {
            session_id: "sess-b".to_string(),
            ..metadata("sess-b")
        });
        let logs_a: Vec<CapturedLog> = (0..12)
            .map(|index| captured("sess-a", index, LogLevel::Info, &format!("message {index}")))
            .collect();
        let logs_b = vec![captured("sess-b", 99, LogLevel::Error, "other session")];
        storage.insert_logs(logs_a);
        storage.insert_logs(logs_b);
        storage.flush().await.expect("flush");

        let sessions = storage.list_sessions(10).await.expect("sessions");
        assert_eq!(sessions.len(), 2);
        let session_a = sessions
            .iter()
            .find(|session| session.session_id == "sess-a")
            .expect("session a");
        assert_eq!(session_a.log_count, 12);
        assert_eq!(session_a.app_name.as_deref(), Some("Orbit Tasks"));

        let latest = storage
            .query_logs(LogQuery {
                session_id: "sess-a".to_string(),
                direction: PageDirection::Latest,
                cursor_id: None,
                limit: 5,
                level: None,
                source: None,
                search: None,
            })
            .await
            .expect("latest page");
        assert_eq!(latest.rows.len(), 5);
        assert_eq!(latest.rows[0].event_id, "evt-7");
        assert_eq!(latest.rows[4].event_id, "evt-11");
        assert!(latest.has_older);
        assert!(!latest.has_newer);
        assert_eq!(latest.matched_count, 12);
        assert_eq!(latest.facets.total, 12);
        assert_eq!(latest.facets.by_level.info, 12);
        assert!(latest.rows[0].args_present);

        let older = storage
            .query_logs(LogQuery {
                session_id: "sess-a".to_string(),
                direction: PageDirection::Older,
                cursor_id: Some(latest.rows[0].id),
                limit: 5,
                level: None,
                source: None,
                search: None,
            })
            .await
            .expect("older page");
        assert_eq!(
            older.rows.first().map(|row| row.event_id.as_str()),
            Some("evt-2")
        );
        assert_eq!(
            older.rows.last().map(|row| row.event_id.as_str()),
            Some("evt-6")
        );
        assert!(older.has_older);

        let older_last = storage
            .query_logs(LogQuery {
                session_id: "sess-a".to_string(),
                direction: PageDirection::Older,
                cursor_id: Some(older.rows[0].id),
                limit: 5,
                level: None,
                source: None,
                search: None,
            })
            .await
            .expect("last older page");
        assert_eq!(older_last.rows.len(), 2);
        assert!(!older_last.has_older);

        let newer = storage
            .query_logs(LogQuery {
                session_id: "sess-a".to_string(),
                direction: PageDirection::Newer,
                cursor_id: Some(latest.rows[0].id),
                limit: 5,
                level: None,
                source: None,
                search: None,
            })
            .await
            .expect("newer page");
        assert_eq!(newer.rows.len(), 4);
        assert_eq!(newer.rows[0].event_id, "evt-8");
        assert!(!newer.rows.iter().any(|row| row.session_id == "sess-b"));

        let filtered = storage
            .query_logs(LogQuery {
                session_id: "sess-a".to_string(),
                direction: PageDirection::Latest,
                cursor_id: None,
                limit: 50,
                level: Some(LogLevel::Info),
                source: None,
                search: Some("message 3".to_string()),
            })
            .await
            .expect("filtered");
        assert_eq!(filtered.rows.len(), 1);
        assert_eq!(filtered.rows[0].event_id, "evt-3");
        assert_eq!(filtered.matched_count, 1);
        assert_eq!(filtered.facets.total, 12);
    }

    #[tokio::test]
    async fn persists_across_reopen_and_enforces_retention_and_clear() {
        let directory = std::env::temp_dir().join(format!(
            "reactocrown-storage-test-{}-{}",
            std::process::id(),
            now_ms()
        ));
        std::fs::create_dir_all(&directory).expect("temp dir");
        let path = directory.join("logs.sqlite3");
        {
            let config = StorageConfig {
                max_logs_per_session: 3,
                max_total_logs: 5,
                ..StorageConfig::default()
            };
            let storage = Storage::open(&path, config.clone()).expect("open file");
            storage.upsert_session(metadata("sess-a"));
            storage.upsert_session(SessionMetadata {
                session_id: "sess-b".to_string(),
                ..metadata("sess-b")
            });
            let logs: Vec<CapturedLog> = (0..5)
                .map(|index| captured("sess-a", index, LogLevel::Warning, &format!("a{index}")))
                .collect();
            storage.insert_logs(logs);
            storage.end_session("sess-a", now_ms());
            storage.flush().await.expect("flush");
            let health = storage.health();
            assert!(health.ok, "storage should be healthy: {health:?}");
        }
        let reopened = Storage::open(&path, StorageConfig::default()).expect("reopen");
        let page = reopened
            .query_logs(LogQuery {
                session_id: "sess-a".to_string(),
                direction: PageDirection::Latest,
                cursor_id: None,
                limit: 50,
                level: None,
                source: None,
                search: None,
            })
            .await
            .expect("page after reopen");
        assert_eq!(page.rows.len(), 3);
        assert_eq!(
            page.rows
                .iter()
                .map(|row| row.event_id.as_str())
                .collect::<Vec<_>>(),
            vec!["evt-2", "evt-3", "evt-4"]
        );
        let detail = reopened
            .get_log_detail("sess-a", "evt-4")
            .await
            .expect("detail")
            .expect("present");
        assert_eq!(detail.message, "a4");
        assert!(serde_json::to_string(&detail.args)
            .unwrap()
            .contains("secret-value"));

        let cleared = reopened.clear_session_logs("sess-a").await.expect("clear");
        assert_eq!(cleared.cleared, 3);
        let after_clear = reopened
            .query_logs(LogQuery {
                session_id: "sess-a".to_string(),
                direction: PageDirection::Latest,
                cursor_id: None,
                limit: 50,
                level: None,
                source: None,
                search: None,
            })
            .await
            .expect("after clear");
        assert!(after_clear.rows.is_empty());
        assert_eq!(after_clear.facets.total, 0);
        let sessions = reopened.list_sessions(10).await.expect("sessions");
        assert!(
            sessions
                .iter()
                .find(|session| session.session_id == "sess-b")
                .expect("other session retained")
                .log_count
                == 0
        );
        let _ = std::fs::remove_dir_all(&directory);
    }

    #[tokio::test]
    async fn bounds_truncates_and_exports_sanitized_logs() {
        let storage = open_test().await;
        storage.upsert_session(metadata("sess-export"));
        let long_message = "y".repeat(MAX_MESSAGE_CHARS + 10);
        let big_args = vec![json!({ "payload": "z".repeat(40 * 1024), "token": "abc" })];
        let mut log = captured("sess-export", 1, LogLevel::Error, &long_message);
        log.args = Some(big_args);
        log.stack = Some("Error: boom\n    at test (x.ts:1:1)".to_string());
        log.message = format!("{long_message} Bearer secret-123");
        storage.insert_logs(vec![log]);
        storage.flush().await.expect("flush");

        let page = storage
            .query_logs(LogQuery {
                session_id: "sess-export".to_string(),
                direction: PageDirection::Latest,
                cursor_id: None,
                limit: 10,
                level: None,
                source: None,
                search: None,
            })
            .await
            .expect("page");
        let row = page.rows.first().expect("row");
        assert!(row.message_truncated);
        assert!(row.args_truncated);
        assert!(row.message_preview.chars().count() <= MAX_PREVIEW_CHARS);
        assert!(row.preview_truncated);

        let detail = storage
            .get_log_detail("sess-export", "evt-1")
            .await
            .expect("detail")
            .expect("present");
        assert!(detail.message.chars().count() <= MAX_MESSAGE_CHARS);
        assert!(!detail.message.contains("secret-123"));
        assert!(detail.args_truncated);
        assert!(detail.stack.is_some());

        let export = storage.export_session("sess-export").await.expect("export");
        assert_eq!(export.format, "reactocrown.logs.v1");
        assert_eq!(export.logs.len(), 1);
        let encoded = serde_json::to_string(&export).expect("serialize export");
        assert!(encoded.contains("reactocrown.logs.v1"));
        assert!(!encoded.contains("secret-123"));
        assert!(!encoded.contains("secret-value"));
    }

    #[tokio::test]
    async fn handles_storage_errors_and_unknown_sessions_visibly() {
        let storage = open_test().await;
        let error = storage
            .query_logs(LogQuery {
                session_id: "missing".to_string(),
                direction: PageDirection::Latest,
                cursor_id: None,
                limit: 10,
                level: None,
                source: None,
                search: None,
            })
            .await
            .expect_err("missing session");
        assert_eq!(error, StorageError::SessionNotFound);
        assert!(storage
            .get_log_detail("missing", "evt")
            .await
            .unwrap()
            .is_none());
        assert_eq!(
            storage.clear_session_logs("missing").await.unwrap_err(),
            StorageError::SessionNotFound
        );
    }

    #[tokio::test]
    async fn handles_ten_thousand_logs_with_bounded_reads() {
        let storage = Storage::open_in_memory(StorageConfig::default()).expect("storage");
        storage.upsert_session(metadata("sess-burst"));
        let started = std::time::Instant::now();
        for batch_index in 0..100u64 {
            let logs: Vec<CapturedLog> = (0..100u64)
                .map(|offset| {
                    let index = batch_index * 100 + offset;
                    let level = match index % 20 {
                        0 => LogLevel::Error,
                        1 => LogLevel::Warning,
                        2 => LogLevel::Debug,
                        3 => LogLevel::Trace,
                        _ => LogLevel::Info,
                    };
                    CapturedLog {
                        event_id: format!("evt-burst-{index}"),
                        session_id: "sess-burst".to_string(),
                        timestamp_ms: 1_700_000_000_000 + index,
                        received_at_ms: 1_700_000_000_500 + index,
                        level,
                        source: Some(format!("burst/{}", index % 5)),
                        message: format!("High volume synthetic log {index}"),
                        args: Some(vec![json!({ "index": index, "synthetic": true })]),
                        stack: None,
                        message_truncated: false,
                        args_truncated: false,
                        stack_truncated: false,
                    }
                })
                .collect();
            storage.insert_logs(logs);
        }
        storage.flush().await.expect("flush burst");
        let insert_elapsed = started.elapsed();

        let latest_started = std::time::Instant::now();
        let latest = storage
            .query_logs(LogQuery {
                session_id: "sess-burst".to_string(),
                direction: PageDirection::Latest,
                cursor_id: None,
                limit: 250,
                level: None,
                source: None,
                search: None,
            })
            .await
            .expect("latest page");
        let latest_elapsed = latest_started.elapsed();
        assert_eq!(latest.rows.len(), 250);
        assert_eq!(latest.matched_count, 10_000);
        assert_eq!(latest.facets.total, 10_000);
        assert!(latest.has_older);

        let older = storage
            .query_logs(LogQuery {
                session_id: "sess-burst".to_string(),
                direction: PageDirection::Older,
                cursor_id: Some(latest.rows[0].id),
                limit: 250,
                level: None,
                source: None,
                search: None,
            })
            .await
            .expect("older page");
        assert_eq!(older.rows.len(), 250);
        assert!(older.has_older);

        let search_started = std::time::Instant::now();
        let searched = storage
            .query_logs(LogQuery {
                session_id: "sess-burst".to_string(),
                direction: PageDirection::Latest,
                cursor_id: None,
                limit: 250,
                level: None,
                source: None,
                search: Some("synthetic log 9999".to_string()),
            })
            .await
            .expect("search page");
        let search_elapsed = search_started.elapsed();
        assert_eq!(searched.matched_count, 1);
        assert_eq!(searched.rows.len(), 1);

        eprintln!(
            "high-volume fixture: insert 10,000 logs={insert_elapsed:?}, latest page={latest_elapsed:?}, search={search_elapsed:?}"
        );
    }

    #[tokio::test]
    async fn applies_age_retention_on_reopen() {
        let directory = std::env::temp_dir().join(format!(
            "reactocrown-retention-test-{}-{}",
            std::process::id(),
            now_ms()
        ));
        std::fs::create_dir_all(&directory).expect("temp dir");
        let path = directory.join("logs.sqlite3");
        let old_started = now_ms().saturating_sub(3 * DAY_MS);
        {
            let storage = Storage::open(
                &path,
                StorageConfig {
                    retention_days: 0,
                    ..StorageConfig::default()
                },
            )
            .expect("open");
            storage.upsert_session(SessionMetadata {
                started_at_ms: old_started,
                ..metadata("sess-old")
            });
            storage.insert_logs(vec![captured("sess-old", 1, LogLevel::Info, "old log")]);
            storage.end_session("sess-old", old_started + 1000);
            storage.flush().await.expect("flush");
        }
        let reopened = Storage::open(
            &path,
            StorageConfig {
                retention_days: 1,
                ..StorageConfig::default()
            },
        )
        .expect("reopen");
        let sessions = reopened.list_sessions(10).await.expect("sessions");
        assert!(sessions.is_empty(), "expired sessions should be pruned");
        let _ = std::fs::remove_dir_all(&directory);
    }

    fn network_start(
        session_id: &str,
        request_id: &str,
        event_id: &str,
        timestamp_ms: u64,
        method: reactocrown_protocol::HttpMethod,
        url: &str,
    ) -> CapturedNetworkEvent {
        CapturedNetworkEvent::Start(CapturedNetworkStart {
            event_id: event_id.to_string(),
            session_id: session_id.to_string(),
            timestamp_ms,
            received_at_ms: timestamp_ms + 10,
            request_id: request_id.to_string(),
            method,
            url: url.to_string(),
            transport: reactocrown_protocol::NetworkTransport::Fetch,
            request_headers: Some(BTreeMap::from([(
                "authorization".to_string(),
                "Bearer secret-token-value".to_string(),
            )])),
            request_body: Some(reactocrown_protocol::NetworkBody {
                value: json!({ "password": "secret-password", "title": "visible" }),
                bytes: Some(48),
                truncated: None,
            }),
            request_body_omitted: None,
            request_size_bytes: Some(48),
        })
    }

    fn network_complete(
        session_id: &str,
        request_id: &str,
        event_id: &str,
        timestamp_ms: u64,
        status: u16,
        duration_ms: u64,
    ) -> CapturedNetworkEvent {
        CapturedNetworkEvent::Complete(CapturedNetworkComplete {
            event_id: event_id.to_string(),
            session_id: session_id.to_string(),
            timestamp_ms,
            received_at_ms: timestamp_ms + 5,
            request_id: request_id.to_string(),
            status,
            status_text: Some("OK".to_string()),
            duration_ms,
            response_headers: Some(BTreeMap::from([(
                "set-cookie".to_string(),
                "session=secret-cookie".to_string(),
            )])),
            response_body: Some(reactocrown_protocol::NetworkBody {
                value: json!({ "token": "secret-response-token", "safe": "visible-response" }),
                bytes: Some(120),
                truncated: Some(false),
            }),
            response_body_omitted: None,
            request_size_bytes: Some(48),
            response_size_bytes: Some(120),
            timing: None,
        })
    }

    #[tokio::test]
    async fn correlates_queries_and_exports_raw_network_requests() {
        use reactocrown_protocol::{HttpMethod, NetworkBodyOmittedReason};

        let storage = open_test().await;
        storage.upsert_session(metadata("sess-net"));
        storage.upsert_session(SessionMetadata {
            session_id: "sess-other".to_string(),
            ..metadata("sess-other")
        });

        let start = network_start(
            "sess-net",
            "req-1",
            "evt-net-1",
            1_700_000_000_100,
            HttpMethod::Post,
            "http://127.0.0.1:7070/v1/tasks?token=secret-query-token",
        );
        let complete = network_complete(
            "sess-net",
            "req-1",
            "evt-net-2",
            1_700_000_000_300,
            200,
            200,
        );
        let duplicate_complete = network_complete(
            "sess-net",
            "req-1",
            "evt-net-2-dup",
            1_700_000_000_400,
            500,
            300,
        );
        let failure = CapturedNetworkEvent::Failure(CapturedNetworkFailure {
            event_id: "evt-net-3".to_string(),
            session_id: "sess-net".to_string(),
            timestamp_ms: 1_700_000_000_500,
            received_at_ms: 1_700_000_000_510,
            request_id: "req-2".to_string(),
            duration_ms: Some(450),
            error_message: "Request failed with password=secret-failure".to_string(),
            timed_out: true,
        });
        let cancel = CapturedNetworkEvent::Cancel(CapturedNetworkCancel {
            event_id: "evt-net-4".to_string(),
            session_id: "sess-net".to_string(),
            timestamp_ms: 1_700_000_000_600,
            received_at_ms: 1_700_000_000_610,
            request_id: "req-3".to_string(),
            duration_ms: Some(30),
            reason: Some("Aborted by synthetic caller".to_string()),
        });
        let early_complete = CapturedNetworkEvent::Complete(CapturedNetworkComplete {
            event_id: "evt-net-5".to_string(),
            session_id: "sess-net".to_string(),
            timestamp_ms: 1_700_000_000_700,
            received_at_ms: 1_700_000_000_710,
            request_id: "req-4".to_string(),
            status: 404,
            status_text: None,
            duration_ms: 90,
            response_headers: None,
            response_body: None,
            response_body_omitted: Some(NetworkBodyOmittedReason::CaptureDisabled),
            request_size_bytes: None,
            response_size_bytes: Some(64),
            timing: None,
        });
        let late_start = CapturedNetworkEvent::Start(CapturedNetworkStart {
            event_id: "evt-net-6".to_string(),
            session_id: "sess-net".to_string(),
            timestamp_ms: 1_700_000_000_610,
            received_at_ms: 1_700_000_000_720,
            request_id: "req-4".to_string(),
            method: HttpMethod::Get,
            url: "http://127.0.0.1:7070/v1/missing".to_string(),
            transport: reactocrown_protocol::NetworkTransport::Xhr,
            request_headers: None,
            request_body: None,
            request_body_omitted: None,
            request_size_bytes: None,
        });
        let other_request = network_start(
            "sess-other",
            "req-other",
            "evt-other-1",
            1_700_000_000_800,
            HttpMethod::Get,
            "http://127.0.0.1:7070/v1/other",
        );

        storage.insert_network_events(vec![
            start,
            complete,
            duplicate_complete,
            failure,
            cancel,
            early_complete,
            late_start,
            other_request,
        ]);
        storage.flush().await.expect("flush");

        let sessions = storage.list_sessions(10).await.expect("sessions");
        let session = sessions
            .iter()
            .find(|item| item.session_id == "sess-net")
            .expect("session summary");
        assert_eq!(session.network_count, 4);
        assert_eq!(session.log_count, 0);
        assert_eq!(session.last_network_at_ms, Some(1_700_000_000_700));

        let page = storage
            .query_network(NetworkQuery {
                direction: Default::default(),
                session_id: "sess-net".to_string(),
                cursor_id: None,
                limit: 250,
                search: None,
                method: None,
                status_group: None,
                transport: None,
                sort_by: None,
                sort_dir: None,
            })
            .await
            .expect("network page");
        assert_eq!(page.rows.len(), 4);
        assert_eq!(page.matched_count, 4);
        assert!(!page.has_more);
        assert_eq!(page.facets.total, 4);
        assert_eq!(page.facets.failed, 2);
        assert_eq!(page.facets.pending, 0);
        assert_eq!(page.facets.cancelled, 1);
        assert_eq!(page.facets.transferred_bytes, 120 + 64);

        let refreshed_rows = storage
            .query_network_rows(
                "sess-net",
                vec![
                    "req-1".to_string(),
                    "req-4".to_string(),
                    "missing".to_string(),
                    "req-1".to_string(),
                ],
            )
            .await
            .expect("refreshed rows");
        assert_eq!(refreshed_rows.len(), 2);
        assert!(refreshed_rows
            .iter()
            .any(|row| row.request_id == "req-1" && row.state == NetworkRequestState::Success));
        assert!(refreshed_rows
            .iter()
            .any(|row| row.request_id == "req-4" && row.status_code == Some(404)));

        let first = page
            .rows
            .iter()
            .find(|row| row.request_id == "req-1")
            .expect("req-1 row");
        assert_eq!(first.state, NetworkRequestState::Success);
        assert_eq!(first.status_code, Some(200));
        assert_eq!(first.duration_ms, Some(200));
        assert_eq!(first.method, Some(HttpMethod::Post));
        assert!(first.url.contains("secret-query-token"));
        assert!(first.has_request_body);
        assert!(first.has_response_body);

        let reordered = page
            .rows
            .iter()
            .find(|row| row.request_id == "req-4")
            .expect("req-4 row");
        assert_eq!(reordered.state, NetworkRequestState::Success);
        assert_eq!(reordered.status_code, Some(404));
        assert_eq!(reordered.method, Some(HttpMethod::Get));
        assert_eq!(reordered.url, "http://127.0.0.1:7070/v1/missing");
        assert_eq!(
            reordered.transport,
            Some(reactocrown_protocol::NetworkTransport::Xhr)
        );
        assert_eq!(reordered.started_at_ms, 1_700_000_000_610);
        assert_eq!(
            reordered.response_body_omitted,
            Some(NetworkBodyOmittedReason::CaptureDisabled)
        );

        let detail = storage
            .get_network_detail("sess-net", "req-1")
            .await
            .expect("detail")
            .expect("stored detail");
        assert_eq!(
            detail
                .request_headers
                .as_ref()
                .unwrap()
                .get("authorization")
                .map(String::as_str),
            Some("Bearer secret-token-value")
        );
        assert_eq!(
            detail
                .response_headers
                .as_ref()
                .unwrap()
                .get("set-cookie")
                .map(String::as_str),
            Some("session=secret-cookie")
        );
        let encoded = serde_json::to_string(&detail).expect("serialize detail");
        assert!(encoded.contains("secret-token-value"));
        assert!(encoded.contains("secret-password"));
        assert!(encoded.contains("secret-cookie"));
        assert!(encoded.contains("secret-response-token"));
        assert!(encoded.contains("secret-query-token"));
        assert!(encoded.contains("visible"));
        assert!(encoded.contains("visible-response"));
        assert_eq!(
            detail.request_body.as_ref().unwrap().value["password"],
            json!("secret-password")
        );

        let filtered = storage
            .query_network(NetworkQuery {
                direction: Default::default(),
                session_id: "sess-net".to_string(),
                cursor_id: None,
                limit: 250,
                search: Some("tasks".to_string()),
                method: Some(HttpMethod::Post),
                status_group: Some("2xx".to_string()),
                transport: None,
                sort_by: None,
                sort_dir: None,
            })
            .await
            .expect("filtered page");
        assert_eq!(filtered.rows.len(), 1);
        assert_eq!(filtered.rows[0].request_id, "req-1");

        let failed_page = storage
            .query_network(NetworkQuery {
                direction: Default::default(),
                session_id: "sess-net".to_string(),
                cursor_id: None,
                limit: 250,
                search: None,
                method: None,
                status_group: Some("failed".to_string()),
                transport: None,
                sort_by: None,
                sort_dir: None,
            })
            .await
            .expect("failed page");
        assert_eq!(failed_page.rows.len(), 2);
        assert!(failed_page.rows.iter().any(|row| row.request_id == "req-2"));
        assert!(failed_page.rows.iter().any(|row| row.request_id == "req-4"));

        let sorted = storage
            .query_network(NetworkQuery {
                direction: Default::default(),
                session_id: "sess-net".to_string(),
                cursor_id: None,
                limit: 2,
                search: None,
                method: None,
                status_group: None,
                transport: None,
                sort_by: Some(NetworkSortField::Duration),
                sort_dir: Some(SortDirection::Asc),
            })
            .await
            .expect("sorted page");
        assert_eq!(sorted.rows[0].request_id, "req-3");
        assert_eq!(sorted.rows[1].request_id, "req-4");
        assert!(sorted.has_more);
        let next = storage
            .query_network(NetworkQuery {
                direction: NetworkDirection::Older,
                session_id: "sess-net".to_string(),
                cursor_id: Some(sorted.rows[1].id),
                limit: 2,
                search: None,
                method: None,
                status_group: None,
                transport: None,
                sort_by: Some(NetworkSortField::Duration),
                sort_dir: Some(SortDirection::Asc),
            })
            .await
            .expect("next sorted page");
        assert_eq!(next.rows[0].request_id, "req-1");
        assert_eq!(next.rows[1].request_id, "req-2");
        assert!(!next.has_more);

        let export = storage
            .export_session_network("sess-net")
            .await
            .expect("export");
        assert_eq!(export.format, "reactocrown.network.v1");
        assert_eq!(export.requests.len(), 4);
        let export_json = serde_json::to_string(&export).expect("serialize export");
        assert!(export_json.contains("secret-"));
        assert_eq!(export.session.network_count, 4);

        let cleared = storage
            .clear_session_network("sess-net")
            .await
            .expect("clear network");
        assert_eq!(cleared.cleared, 4);
        let empty = storage
            .query_network(NetworkQuery {
                direction: Default::default(),
                session_id: "sess-net".to_string(),
                cursor_id: None,
                limit: 10,
                search: None,
                method: None,
                status_group: None,
                transport: None,
                sort_by: None,
                sort_dir: None,
            })
            .await
            .expect("empty page");
        assert!(empty.rows.is_empty());
        let other = storage
            .query_network(NetworkQuery {
                direction: Default::default(),
                session_id: "sess-other".to_string(),
                cursor_id: None,
                limit: 10,
                search: None,
                method: None,
                status_group: None,
                transport: None,
                sort_by: None,
                sort_dir: None,
            })
            .await
            .expect("other session page");
        assert_eq!(other.rows.len(), 1);
    }

    #[tokio::test]
    async fn persists_websocket_lifecycle_filters_and_interruptions() {
        use reactocrown_protocol::{NetworkTransport, NetworkWebSocketOutcome};

        let storage = open_test().await;
        storage.upsert_session(metadata("sess-ws"));
        let ws_start = |request_id: &str, event_id: &str, timestamp_ms: u64, url: &str| {
            CapturedNetworkEvent::WebSocketStart(CapturedNetworkWebSocketStart {
                event_id: event_id.to_string(),
                session_id: "sess-ws".to_string(),
                timestamp_ms,
                received_at_ms: timestamp_ms + 5,
                request_id: request_id.to_string(),
                url: url.to_string(),
            })
        };
        let ws_open = |request_id: &str, event_id: &str, timestamp_ms: u64| {
            CapturedNetworkEvent::WebSocketOpen(CapturedNetworkWebSocketOpen {
                event_id: event_id.to_string(),
                session_id: "sess-ws".to_string(),
                timestamp_ms,
                received_at_ms: timestamp_ms + 5,
                request_id: request_id.to_string(),
            })
        };
        let ws_end = |request_id: &str,
                      event_id: &str,
                      timestamp_ms: u64,
                      outcome: NetworkWebSocketOutcome,
                      close_code: Option<u16>| {
            CapturedNetworkEvent::WebSocketEnd(CapturedNetworkWebSocketEnd {
                event_id: event_id.to_string(),
                session_id: "sess-ws".to_string(),
                timestamp_ms,
                received_at_ms: timestamp_ms + 5,
                request_id: request_id.to_string(),
                outcome,
                close_code,
            })
        };
        storage.insert_network_events(vec![
            ws_start(
                "ws-1",
                "evt-ws-1",
                1_700_000_000_100,
                "wss://user:pass@example.test:8443/socket?token=secret#fragment",
            ),
            ws_open("ws-1", "evt-ws-2", 1_700_000_000_150),
            ws_end(
                "ws-1",
                "evt-ws-3",
                1_700_000_000_400,
                NetworkWebSocketOutcome::Closed,
                Some(1000),
            ),
            // Duplicate/stale terminal transitions are ignored.
            ws_end(
                "ws-1",
                "evt-ws-4",
                1_700_000_000_500,
                NetworkWebSocketOutcome::Failed,
                Some(1006),
            ),
            ws_start(
                "ws-2",
                "evt-ws-5",
                1_700_000_001_000,
                "ws://127.0.0.1:7070/v1/ws",
            ),
            ws_open("ws-2", "evt-ws-6", 1_700_000_001_020),
            // Late transitions for an unknown row must not create rows.
            ws_open("ws-missing", "evt-ws-missing-open", 1_700_000_001_030),
            ws_end(
                "ws-missing",
                "evt-ws-missing-end",
                1_700_000_001_040,
                NetworkWebSocketOutcome::Closed,
                Some(1000),
            ),
        ]);
        storage.flush().await.expect("flush");

        let page = storage
            .query_network(NetworkQuery {
                direction: Default::default(),
                session_id: "sess-ws".to_string(),
                cursor_id: None,
                limit: 10,
                search: None,
                method: None,
                status_group: None,
                transport: Some(NetworkTransport::Websocket),
                sort_by: Some(NetworkSortField::Time),
                sort_dir: Some(SortDirection::Asc),
            })
            .await
            .expect("websocket page");
        assert_eq!(page.rows.len(), 2);
        assert_eq!(page.matched_count, 2);
        assert_eq!(page.facets.total, 2);
        assert_eq!(page.facets.average_duration_ms, None);
        assert_eq!(page.facets.transferred_bytes, 0);
        assert_eq!(page.rows[0].url, "wss://example.test:8443/socket");
        assert_eq!(page.rows[0].state, NetworkRequestState::Success);
        assert_eq!(page.rows[0].opened_at_ms, Some(1_700_000_000_150));
        assert_eq!(page.rows[0].duration_ms, Some(300));
        assert_eq!(page.rows[0].close_code, Some(1000));
        assert_eq!(page.rows[0].method, None);
        assert_eq!(page.rows[1].state, NetworkRequestState::Open);
        assert_eq!(page.rows[1].opened_at_ms, Some(1_700_000_001_020));

        let pending = storage
            .query_network(NetworkQuery {
                direction: Default::default(),
                session_id: "sess-ws".to_string(),
                cursor_id: None,
                limit: 10,
                search: None,
                method: None,
                status_group: Some("pending".to_string()),
                transport: None,
                sort_by: None,
                sort_dir: None,
            })
            .await
            .expect("pending websocket page");
        assert_eq!(pending.rows.len(), 1);
        assert_eq!(pending.rows[0].request_id, "ws-2");

        let sessions = storage.list_sessions(10).await.expect("sessions");
        let summary = sessions
            .iter()
            .find(|item| item.session_id == "sess-ws")
            .expect("session summary");
        assert_eq!(summary.network_count, 0);
        assert_eq!(summary.websocket_count, 2);

        storage.interrupt_live_websockets(1_700_000_002_000);
        storage.flush().await.expect("flush interruption");
        let interrupted = storage
            .get_network_detail("sess-ws", "ws-2")
            .await
            .expect("detail")
            .expect("ws-2 detail");
        assert_eq!(interrupted.request.state, NetworkRequestState::Interrupted);
        assert_eq!(interrupted.request.completed_at_ms, Some(1_700_000_002_000));
        assert!(interrupted
            .request
            .error_message
            .expect("error message")
            .contains("preservation"));
        let closed = storage
            .get_network_detail("sess-ws", "ws-1")
            .await
            .expect("detail")
            .expect("ws-1 detail");
        assert_eq!(closed.request.state, NetworkRequestState::Success);

        // Open rows round-trip through archives as interrupted historical rows.
        let open_storage = open_test().await;
        open_storage.upsert_session(metadata("sess-ws-archive"));
        open_storage.insert_network_events(vec![
            CapturedNetworkEvent::WebSocketStart(CapturedNetworkWebSocketStart {
                event_id: "evt-archive-1".to_string(),
                session_id: "sess-ws-archive".to_string(),
                timestamp_ms: 1_700_000_003_000,
                received_at_ms: 1_700_000_003_005,
                request_id: "ws-archive".to_string(),
                url: "ws://user:pass@127.0.0.1:7070/socket?token=archive-secret".to_string(),
            }),
            CapturedNetworkEvent::WebSocketOpen(CapturedNetworkWebSocketOpen {
                event_id: "evt-archive-2".to_string(),
                session_id: "sess-ws-archive".to_string(),
                timestamp_ms: 1_700_000_003_020,
                received_at_ms: 1_700_000_003_025,
                request_id: "ws-archive".to_string(),
            }),
        ]);
        open_storage.flush().await.expect("flush open archive");
        let archive = open_storage
            .export_session_archive("sess-ws-archive")
            .await
            .expect("export archive");
        assert_eq!(archive.network.len(), 1);
        let archive_json = serde_json::to_string(&archive).expect("serialize archive");
        assert!(!archive_json.contains("archive-secret"));
        assert!(!archive_json.contains("pass@"));
        let imported = open_storage
            .import_session_archive(archive)
            .await
            .expect("import archive");
        let imported_detail = open_storage
            .get_network_detail(&imported.session_id, "ws-archive")
            .await
            .expect("imported detail")
            .expect("imported row");
        assert_eq!(
            imported_detail.request.state,
            NetworkRequestState::Interrupted
        );
        assert_eq!(
            imported_detail.request.opened_at_ms,
            Some(1_700_000_003_020)
        );
        assert_eq!(imported_detail.request.url, "ws://127.0.0.1:7070/socket");
    }

    #[tokio::test]
    async fn marks_unfinished_requests_interrupted_on_disconnect_and_reopen() {
        let directory = std::env::temp_dir().join(format!(
            "reactocrown-network-unfinished-{}-{}",
            std::process::id(),
            now_ms()
        ));
        std::fs::create_dir_all(&directory).expect("temp dir");
        let path = directory.join("network.sqlite3");
        {
            let storage = Storage::open(&path, StorageConfig::default()).expect("open");
            storage.upsert_session(metadata("sess-open"));
            storage.insert_network_events(vec![network_start(
                "sess-open",
                "req-open",
                "evt-open-1",
                1_700_000_000_000,
                reactocrown_protocol::HttpMethod::Get,
                "http://127.0.0.1:7070/v1/slow",
            )]);
            storage.flush().await.expect("flush");
            storage.end_session("sess-open", 1_700_000_001_000);
            storage.flush().await.expect("flush end");
            let page = storage
                .query_network(NetworkQuery {
                    direction: Default::default(),
                    session_id: "sess-open".to_string(),
                    cursor_id: None,
                    limit: 10,
                    search: None,
                    method: None,
                    status_group: None,
                    transport: None,
                    sort_by: None,
                    sort_dir: None,
                })
                .await
                .expect("page");
            assert_eq!(page.rows[0].state, NetworkRequestState::Interrupted);
            assert_eq!(page.rows[0].completed_at_ms, Some(1_700_000_001_000));

            // A request left pending when the process stops becomes interrupted
            // when the database is reopened.
            storage.upsert_session(metadata("sess-crash"));
            storage.insert_network_events(vec![network_start(
                "sess-crash",
                "req-crash",
                "evt-crash-1",
                1_700_000_002_000,
                reactocrown_protocol::HttpMethod::Post,
                "http://127.0.0.1:7070/v1/tasks",
            )]);
            storage.flush().await.expect("flush crash start");
        }
        let reopened = Storage::open(&path, StorageConfig::default()).expect("reopen");
        let page = reopened
            .query_network(NetworkQuery {
                direction: Default::default(),
                session_id: "sess-crash".to_string(),
                cursor_id: None,
                limit: 10,
                search: None,
                method: None,
                status_group: None,
                transport: None,
                sort_by: None,
                sort_dir: None,
            })
            .await
            .expect("reopened page");
        assert_eq!(page.rows[0].state, NetworkRequestState::Interrupted);
        assert!(page.rows[0]
            .error_message
            .as_deref()
            .unwrap_or_default()
            .contains("Session ended"));
        let _ = std::fs::remove_dir_all(&directory);
    }

    #[tokio::test]
    async fn enforces_network_retention_limits() {
        let storage = Storage::open_in_memory(StorageConfig {
            max_requests_per_session: 2,
            max_total_requests: 3,
            ..StorageConfig::default()
        })
        .expect("open");
        storage.upsert_session(metadata("sess-a"));
        storage.upsert_session(metadata("sess-b"));
        storage.insert_network_events(vec![
            network_start(
                "sess-a",
                "req-1",
                "evt-a-1",
                1,
                reactocrown_protocol::HttpMethod::Get,
                "http://127.0.0.1:7070/v1/one",
            ),
            network_start(
                "sess-a",
                "req-2",
                "evt-a-2",
                2,
                reactocrown_protocol::HttpMethod::Get,
                "http://127.0.0.1:7070/v1/two",
            ),
            network_start(
                "sess-a",
                "req-3",
                "evt-a-3",
                3,
                reactocrown_protocol::HttpMethod::Get,
                "http://127.0.0.1:7070/v1/three",
            ),
            network_start(
                "sess-b",
                "req-4",
                "evt-b-4",
                4,
                reactocrown_protocol::HttpMethod::Get,
                "http://127.0.0.1:7070/v1/four",
            ),
            network_start(
                "sess-b",
                "req-5",
                "evt-b-5",
                5,
                reactocrown_protocol::HttpMethod::Get,
                "http://127.0.0.1:7070/v1/five",
            ),
        ]);
        storage.flush().await.expect("flush");
        let page_a = storage
            .query_network(NetworkQuery {
                direction: Default::default(),
                session_id: "sess-a".to_string(),
                cursor_id: None,
                limit: 10,
                search: None,
                method: None,
                status_group: None,
                transport: None,
                sort_by: Some(NetworkSortField::Time),
                sort_dir: Some(SortDirection::Asc),
            })
            .await
            .expect("page a");
        assert_eq!(page_a.rows.len(), 1);
        assert_eq!(page_a.rows[0].request_id, "req-3");
        let page_b = storage
            .query_network(NetworkQuery {
                direction: Default::default(),
                session_id: "sess-b".to_string(),
                cursor_id: None,
                limit: 10,
                search: None,
                method: None,
                status_group: None,
                transport: None,
                sort_by: Some(NetworkSortField::Time),
                sort_dir: Some(SortDirection::Asc),
            })
            .await
            .expect("page b");
        assert_eq!(page_b.rows.len(), 2);
        // Global retention of 3 removed the oldest remaining row (req-2).
        let sessions = storage.list_sessions(10).await.expect("sessions");
        let a = sessions
            .iter()
            .find(|session| session.session_id == "sess-a")
            .expect("session a");
        assert_eq!(a.network_count, 1);
    }

    #[tokio::test]
    async fn pages_chronological_latest_older_and_newer_windows() {
        let storage = open_test().await;
        storage.upsert_session(metadata("sess-time"));
        let events: Vec<CapturedNetworkEvent> = (1..=5)
            .map(|index| {
                network_start(
                    "sess-time",
                    &format!("req-{index}"),
                    &format!("evt-time-{index}"),
                    index,
                    reactocrown_protocol::HttpMethod::Get,
                    &format!("http://127.0.0.1:7070/v1/tasks/{index}"),
                )
            })
            .collect();
        storage.insert_network_events(events);
        storage.flush().await.expect("flush");

        let base = || NetworkQuery {
            direction: NetworkDirection::Latest,
            session_id: "sess-time".to_string(),
            cursor_id: None,
            limit: 2,
            search: None,
            method: None,
            status_group: None,
            transport: None,
            sort_by: Some(NetworkSortField::Time),
            sort_dir: Some(SortDirection::Asc),
        };
        let latest = storage.query_network(base()).await.expect("latest window");
        assert_eq!(
            latest
                .rows
                .iter()
                .map(|row| row.request_id.as_str())
                .collect::<Vec<_>>(),
            vec!["req-4", "req-5"]
        );
        assert!(latest.has_more);

        let mut older_query = base();
        older_query.direction = NetworkDirection::Older;
        older_query.cursor_id = Some(latest.rows[0].id);
        let older = storage
            .query_network(older_query)
            .await
            .expect("older window");
        assert_eq!(
            older
                .rows
                .iter()
                .map(|row| row.request_id.as_str())
                .collect::<Vec<_>>(),
            vec!["req-2", "req-3"]
        );
        assert!(older.has_more);

        let mut oldest_query = base();
        oldest_query.direction = NetworkDirection::Older;
        oldest_query.cursor_id = Some(older.rows[0].id);
        let oldest = storage
            .query_network(oldest_query)
            .await
            .expect("oldest window");
        assert_eq!(
            oldest
                .rows
                .iter()
                .map(|row| row.request_id.as_str())
                .collect::<Vec<_>>(),
            vec!["req-1"]
        );
        assert!(!oldest.has_more);

        let mut newer_query = base();
        newer_query.direction = NetworkDirection::Newer;
        newer_query.cursor_id = Some(older.rows[1].id);
        let newer = storage
            .query_network(newer_query)
            .await
            .expect("newer window");
        assert_eq!(
            newer
                .rows
                .iter()
                .map(|row| row.request_id.as_str())
                .collect::<Vec<_>>(),
            vec!["req-4", "req-5"]
        );
    }

    #[tokio::test]
    async fn migrates_existing_v1_log_database_for_network_capture() {
        let directory = std::env::temp_dir().join(format!(
            "reactocrown-migration-test-{}-{}",
            std::process::id(),
            now_ms()
        ));
        std::fs::create_dir_all(&directory).expect("temp dir");
        let path = directory.join("v1.sqlite3");
        {
            let connection = Connection::open(&path).expect("open v1 db");
            connection
                .execute_batch(
                    "CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, applied_at_ms INTEGER NOT NULL);
                    CREATE TABLE applications (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        name TEXT NOT NULL,
                        version TEXT NOT NULL DEFAULT '',
                        platform TEXT NOT NULL DEFAULT '',
                        first_seen_at_ms INTEGER NOT NULL,
                        last_seen_at_ms INTEGER NOT NULL,
                        UNIQUE(name, version, platform)
                    );
                    CREATE TABLE devices (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        identity_key TEXT NOT NULL UNIQUE,
                        name TEXT NOT NULL,
                        platform TEXT NOT NULL DEFAULT '',
                        os_version TEXT NOT NULL DEFAULT '',
                        first_seen_at_ms INTEGER NOT NULL,
                        last_seen_at_ms INTEGER NOT NULL
                    );
                    CREATE TABLE sessions (
                        id TEXT PRIMARY KEY,
                        application_ref_id INTEGER REFERENCES applications(id) ON DELETE SET NULL,
                        device_ref_id INTEGER REFERENCES devices(id) ON DELETE SET NULL,
                        client_name TEXT NOT NULL,
                        client_version TEXT NOT NULL,
                        capabilities_json TEXT NOT NULL,
                        app_name TEXT,
                        app_version TEXT,
                        platform TEXT,
                        device_name TEXT,
                        device_id TEXT,
                        os_version TEXT,
                        runtime_version TEXT,
                        started_at_ms INTEGER NOT NULL,
                        ended_at_ms INTEGER,
                        event_count INTEGER NOT NULL DEFAULT 0,
                        dropped_reported INTEGER NOT NULL DEFAULT 0,
                        last_log_at_ms INTEGER,
                        created_at_ms INTEGER NOT NULL
                    );
                    CREATE TABLE log_events (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
                        event_id TEXT NOT NULL,
                        timestamp_ms INTEGER NOT NULL,
                        received_at_ms INTEGER NOT NULL,
                        level TEXT NOT NULL,
                        source TEXT,
                        message TEXT NOT NULL,
                        message_truncated INTEGER NOT NULL DEFAULT 0,
                        args_json TEXT,
                        args_truncated INTEGER NOT NULL DEFAULT 0,
                        stack TEXT,
                        stack_truncated INTEGER NOT NULL DEFAULT 0,
                        repeat_key TEXT NOT NULL,
                        payload_bytes INTEGER NOT NULL,
                        UNIQUE(session_id, event_id)
                    );
                    INSERT INTO schema_migrations (version, applied_at_ms) VALUES (1, 4102444800000);
                    INSERT INTO sessions (
                        id, client_name, client_version, capabilities_json, started_at_ms,
                        created_at_ms, event_count
                    ) VALUES ('sess-v1', '@reactocrown/react-native', '0.1.0', '[\"logs\"]',
                        4102444800000, 4102444800000, 1);
                    INSERT INTO log_events (
                        session_id, event_id, timestamp_ms, received_at_ms, level, message,
                        repeat_key, payload_bytes
                    ) VALUES ('sess-v1', 'evt-v1', 4102444800000, 4102444800001, 'info',
                        'Persisted before network support', 'v1', 32);",
                )
                .expect("create v1 schema");
        }
        let storage = Storage::open(&path, StorageConfig::default()).expect("upgrade v1 db");
        let sessions = storage.list_sessions(10).await.expect("sessions");
        assert_eq!(sessions.len(), 1);
        assert_eq!(sessions[0].log_count, 1);
        assert_eq!(sessions[0].network_count, 0);

        let logs = storage
            .query_logs(LogQuery {
                session_id: "sess-v1".to_string(),
                direction: PageDirection::Latest,
                cursor_id: None,
                limit: 10,
                level: None,
                source: None,
                search: None,
            })
            .await
            .expect("existing logs");
        assert_eq!(logs.rows.len(), 1);
        assert_eq!(
            logs.rows[0].message_preview,
            "Persisted before network support"
        );
        let legacy_search = storage
            .query_logs(LogQuery {
                session_id: "sess-v1".to_string(),
                direction: PageDirection::Latest,
                cursor_id: None,
                limit: 10,
                level: None,
                source: None,
                search: Some("before network".to_string()),
            })
            .await
            .expect("legacy migrated log is indexed by FTS");
        assert_eq!(legacy_search.matched_count, 1);

        storage.insert_network_events(vec![network_start(
            "sess-v1",
            "req-after-upgrade",
            "evt-net-upgrade",
            now_ms(),
            reactocrown_protocol::HttpMethod::Get,
            "http://127.0.0.1:7070/v1/tasks",
        )]);
        storage.flush().await.expect("flush");
        let network = storage
            .query_network(NetworkQuery {
                direction: Default::default(),
                session_id: "sess-v1".to_string(),
                cursor_id: None,
                limit: 10,
                search: None,
                method: None,
                status_group: None,
                transport: None,
                sort_by: None,
                sort_dir: None,
            })
            .await
            .expect("network after upgrade");
        assert_eq!(network.rows.len(), 1);
        let _ = std::fs::remove_dir_all(&directory);
    }
    #[tokio::test]
    async fn persists_device_aliases_and_exposes_identity_in_sessions() {
        let storage = open_test().await;
        let mut meta = metadata("sess-alias");
        meta.device_id = Some("stable-device-alias".to_string());
        meta.capabilities = vec!["logs".to_string(), "network".to_string()];
        storage.upsert_session(meta);
        storage.flush().await.expect("flush");
        storage
            .set_device_alias("stable-device-alias", Some("  QA\nPIXEL  ".to_string()))
            .await
            .expect("set alias");
        storage.flush().await.expect("flush alias");
        let aliases = storage.list_device_aliases().await.expect("list aliases");
        assert_eq!(aliases.len(), 1);
        assert_eq!(aliases[0].identity_key, "stable-device-alias");
        assert_eq!(aliases[0].alias, "QA PIXEL");

        let sessions = storage.list_sessions(10).await.expect("sessions");
        assert_eq!(sessions.len(), 1);
        assert_eq!(
            sessions[0].identity_key.as_deref(),
            Some("stable-device-alias")
        );
        assert_eq!(sessions[0].device_alias.as_deref(), Some("QA PIXEL"));
        assert_eq!(sessions[0].capabilities, vec!["logs", "network"]);
        assert_eq!(
            sessions[0].device_id.as_deref(),
            Some("stable-device-alias")
        );

        storage
            .set_device_alias("stable-device-alias", None)
            .await
            .expect("clear alias");
        storage.flush().await.expect("flush clear");
        assert!(storage
            .list_device_aliases()
            .await
            .expect("aliases")
            .is_empty());
        let after = storage.list_sessions(10).await.expect("sessions after");
        assert!(after[0].device_alias.is_none());
        assert!(storage
            .set_device_alias("   ", Some("x".to_string()))
            .await
            .is_err());
    }

    #[tokio::test]
    async fn overview_aggregates_are_derived_from_stored_logs_and_requests() {
        use reactocrown_protocol::HttpMethod;
        let base = 1_700_000_000_000u64;
        let storage = open_test().await;
        let mut meta = metadata("sess-overview");
        meta.device_id = Some("overview-device".to_string());
        meta.capabilities = vec!["logs".to_string(), "network".to_string()];
        meta.started_at_ms = base;
        storage.upsert_session(meta);
        storage.upsert_session(SessionMetadata {
            session_id: "sess-overview-other".to_string(),
            ..metadata("sess-overview-other")
        });

        let logs = vec![
            CapturedLog {
                event_id: "ov-log-1".to_string(),
                session_id: "sess-overview".to_string(),
                timestamp_ms: base + 1_000,
                received_at_ms: base + 1_100,
                level: LogLevel::Info,
                source: Some("overview/test".to_string()),
                message: "info event".to_string(),
                args: None,
                stack: None,
                message_truncated: false,
                args_truncated: false,
                stack_truncated: false,
            },
            CapturedLog {
                event_id: "ov-log-2".to_string(),
                session_id: "sess-overview".to_string(),
                timestamp_ms: base + 2_000,
                received_at_ms: base + 2_100,
                level: LogLevel::Warning,
                source: Some("overview/test".to_string()),
                message: "warning event".to_string(),
                args: None,
                stack: None,
                message_truncated: false,
                args_truncated: false,
                stack_truncated: false,
            },
            CapturedLog {
                event_id: "ov-log-3".to_string(),
                session_id: "sess-overview".to_string(),
                timestamp_ms: base + 65_000,
                received_at_ms: base + 65_100,
                level: LogLevel::Error,
                source: Some("overview/test".to_string()),
                message: "latest synthetic error".to_string(),
                args: None,
                stack: Some("Error: synthetic".to_string()),
                message_truncated: false,
                args_truncated: false,
                stack_truncated: false,
            },
            captured(
                "sess-overview-other",
                9,
                LogLevel::Error,
                "other session error",
            ),
        ];
        storage.insert_logs(logs);
        storage.insert_network_events(vec![
            network_start(
                "sess-overview",
                "ov-req-ok",
                "ov-net-1",
                base + 3_000,
                HttpMethod::Get,
                "http://127.0.0.1:7070/v1/tasks",
            ),
            network_complete(
                "sess-overview",
                "ov-req-ok",
                "ov-net-2",
                base + 3_200,
                200,
                200,
            ),
            network_start(
                "sess-overview",
                "ov-req-fail",
                "ov-net-3",
                base + 70_000,
                HttpMethod::Post,
                "http://127.0.0.1:7070/v1/error",
            ),
            network_complete(
                "sess-overview",
                "ov-req-fail",
                "ov-net-4",
                base + 70_450,
                503,
                450,
            ),
            CapturedNetworkEvent::Failure(CapturedNetworkFailure {
                event_id: "ov-net-5".to_string(),
                session_id: "sess-overview".to_string(),
                timestamp_ms: base + 71_000,
                received_at_ms: base + 71_010,
                request_id: "ov-req-network-failure".to_string(),
                duration_ms: Some(300),
                error_message: "Synthetic transport failure".to_string(),
                timed_out: false,
            }),
            network_start(
                "sess-overview-other",
                "ov-req-other",
                "ov-net-6",
                base + 4_000,
                HttpMethod::Get,
                "http://127.0.0.1:7070/v1/other-session",
            ),
            network_complete(
                "sess-overview-other",
                "ov-req-other",
                "ov-net-7",
                base + 4_100,
                500,
                100,
            ),
        ]);
        storage.flush().await.expect("flush overview");

        let overview = storage
            .query_session_overview("sess-overview")
            .await
            .expect("overview");
        assert_eq!(overview.session.session_id, "sess-overview");
        assert_eq!(overview.log_total, 3);
        assert_eq!(overview.log_levels.error, 1);
        assert_eq!(overview.log_levels.warning, 1);
        assert_eq!(overview.log_levels.info, 1);
        assert_eq!(overview.network_total, 3);
        assert_eq!(overview.network_failed, 2);
        assert_eq!(overview.network_pending, 0);
        assert_eq!(overview.network_average_duration_ms, Some(317));
        assert_eq!(overview.network_transferred_bytes, 240);
        assert_eq!(overview.status_counts.success, 1);
        assert_eq!(overview.status_counts.server_error, 1);
        assert_eq!(overview.status_counts.failed, 1);
        assert_eq!(overview.recent_errors.len(), 1);
        assert_eq!(overview.recent_errors[0].event_id, "ov-log-3");
        assert_eq!(overview.recent_failed_requests.len(), 2);
        assert_eq!(
            overview.recent_failed_requests[0].request_id,
            "ov-req-network-failure"
        );
        assert_eq!(overview.recent_failed_requests[1].request_id, "ov-req-fail");
        assert_eq!(overview.activity.len(), OVERVIEW_ACTIVITY_BUCKETS);
        let total_logs_in_buckets: u64 = overview.activity.iter().map(|b| b.logs).sum();
        let total_network_in_buckets: u64 = overview.activity.iter().map(|b| b.network).sum();
        assert_eq!(total_logs_in_buckets, 3);
        assert_eq!(total_network_in_buckets, 3);
        assert_eq!(
            overview.activity.iter().map(|b| b.log_errors).sum::<u64>(),
            1
        );
        assert!(storage
            .query_session_overview("sess-missing")
            .await
            .is_err());
    }

    fn state_snapshot(
        session_id: &str,
        store_id: &str,
        revision: u64,
        timestamp_ms: u64,
        snapshot: JsonValue,
    ) -> CapturedStateEvent {
        CapturedStateEvent::Snapshot(CapturedStateSnapshot {
            event_id: format!("evt-state-{store_id}-{revision}"),
            session_id: session_id.to_string(),
            timestamp_ms,
            received_at_ms: timestamp_ms + 5,
            store_id: store_id.to_string(),
            name: "Profile Store".to_string(),
            revision,
            snapshot,
            truncated: false,
            editable: true,
            allowed_paths: vec!["profile.displayName".to_string()],
        })
    }

    fn state_change(
        path: &str,
        kind: reactocrown_protocol::StateChangeKind,
        previous: Option<JsonValue>,
        value: Option<JsonValue>,
    ) -> CapturedStateChange {
        CapturedStateChange {
            path: path.to_string(),
            kind,
            previous,
            value,
        }
    }

    fn state_update(
        session_id: &str,
        store_id: &str,
        revision: u64,
        timestamp_ms: u64,
        changes: Vec<CapturedStateChange>,
    ) -> CapturedStateEvent {
        CapturedStateEvent::Update(CapturedStateUpdate {
            event_id: format!("evt-state-update-{store_id}-{revision}"),
            session_id: session_id.to_string(),
            timestamp_ms,
            received_at_ms: timestamp_ms + 5,
            store_id: store_id.to_string(),
            revision,
            changes,
        })
    }

    #[tokio::test]
    async fn sanitizes_and_persists_state_snapshots_diffs_history_and_isolation() {
        let storage = Storage::open_in_memory(StorageConfig::default()).expect("storage");
        storage.upsert_session(metadata("sess-state"));
        storage.upsert_session(metadata("sess-other"));
        let config = StorageConfig::default();

        let mut snapshot = state_snapshot(
            "sess-state",
            "profile-store",
            1,
            1_700_000_000_000,
            json!({
                "profile": {
                    "displayName": "Old",
                    "role": "developer",
                    "password": "raw-password-secret"
                },
                "apiToken": "raw-token-secret",
                "note": "contains hidden-literal here",
                "items": [{ "qty": 1, "coupon": "DEMO" }]
            }),
        );
        sanitize_captured_state_event(&mut snapshot, &config);
        let encoded_snapshot = serde_json::to_string(&snapshot).expect("serialize snapshot");
        assert!(encoded_snapshot.contains("raw-password-secret"));
        assert!(encoded_snapshot.contains("raw-token-secret"));
        assert!(encoded_snapshot.contains("hidden-literal"));

        let mut update = state_update(
            "sess-state",
            "profile-store",
            2,
            1_700_000_001_000,
            vec![
                state_change(
                    "profile.displayName",
                    reactocrown_protocol::StateChangeKind::Set,
                    Some(json!("Old")),
                    Some(json!("New")),
                ),
                state_change(
                    "items.0.qty",
                    reactocrown_protocol::StateChangeKind::Set,
                    Some(json!(1)),
                    Some(json!(2)),
                ),
                state_change(
                    "items.0.coupon",
                    reactocrown_protocol::StateChangeKind::Delete,
                    Some(json!("DEMO")),
                    None,
                ),
                state_change(
                    "password",
                    reactocrown_protocol::StateChangeKind::Set,
                    Some(json!("raw-password-secret")),
                    Some(json!("raw-password-secret-2")),
                ),
            ],
        );
        sanitize_captured_state_event(&mut update, &config);
        let encoded_update = serde_json::to_string(&update).expect("serialize update");
        assert!(encoded_update.contains("raw-password-secret"));
        assert!(encoded_update.contains("raw-password-secret-2"));

        storage.insert_state_events(vec![snapshot, update]);
        storage.flush().await.expect("flush state");

        let stores = storage
            .list_state_stores("sess-state")
            .await
            .expect("list stores");
        assert_eq!(stores.len(), 1);
        assert_eq!(stores[0].store_id, "profile-store");
        assert_eq!(stores[0].name, "Profile Store");
        assert_eq!(stores[0].revision, 2);
        assert!(stores[0].editable);
        assert_eq!(stores[0].allowed_paths, vec!["profile.displayName"]);
        assert_eq!(stores[0].update_count, 2);
        assert!(stores[0].snapshot_bytes > 0);
        assert!(!stores[0].snapshot_truncated);
        assert!(!stores[0].resync_required);
        assert_eq!(stores[0].change_count, 4);

        let detail = storage
            .get_state_store_detail("sess-state", "profile-store")
            .await
            .expect("detail")
            .expect("store present");
        assert_eq!(detail.store.revision, 2);
        assert_eq!(detail.snapshot["profile"]["displayName"], "New");
        assert_eq!(
            detail.snapshot["profile"]["password"],
            "raw-password-secret"
        );
        assert_eq!(detail.snapshot["password"], "raw-password-secret-2");
        assert_eq!(detail.snapshot["apiToken"], "raw-token-secret");
        assert_eq!(detail.snapshot["items"][0]["qty"], 2);
        assert!(detail.snapshot["items"][0].get("coupon").is_none());
        assert!(serde_json::to_string(&detail)
            .expect("serialize detail")
            .contains("hidden-literal"));
        assert_eq!(detail.changes.len(), 4);
        let display_change = detail
            .changes
            .iter()
            .find(|change| change.path == "profile.displayName")
            .expect("display change");
        assert_eq!(display_change.previous, Some(json!("Old")));
        assert_eq!(display_change.current, Some(json!("New")));
        let delete_change = detail
            .changes
            .iter()
            .find(|change| change.path == "items.0.coupon")
            .expect("delete change");
        assert_eq!(
            delete_change.kind,
            reactocrown_protocol::StateChangeKind::Delete
        );
        assert_eq!(delete_change.previous, Some(json!("DEMO")));
        assert_eq!(delete_change.current, None);

        assert!(storage
            .list_state_stores("sess-other")
            .await
            .expect("other stores")
            .is_empty());
        assert!(storage
            .get_state_store_detail("sess-other", "profile-store")
            .await
            .expect("other detail")
            .is_none());
        assert!(storage.list_state_stores("missing").await.is_err());

        // Duplicate/stale revisions are ignored without changing the snapshot.
        let stale = state_update(
            "sess-state",
            "profile-store",
            2,
            1_700_000_001_500,
            vec![state_change(
                "profile.displayName",
                reactocrown_protocol::StateChangeKind::Set,
                Some(json!("New")),
                Some(json!("ShouldNotApply")),
            )],
        );
        storage.insert_state_events(vec![stale]);
        storage.flush().await.expect("flush stale");
        let unchanged = storage
            .get_state_store_detail("sess-state", "profile-store")
            .await
            .expect("detail")
            .expect("present");
        assert_eq!(unchanged.snapshot["profile"]["displayName"], "New");
        assert_eq!(unchanged.store.change_count, 4);
    }

    #[tokio::test]
    async fn state_revision_gap_resync_snapshot_bounds_and_history_pruning() {
        let storage = Storage::open_in_memory(StorageConfig {
            max_state_changes_per_store: 2,
            max_state_snapshot_bytes: 1024,
            ..StorageConfig::default()
        })
        .expect("storage");
        storage.upsert_session(metadata("sess-gap"));
        storage.insert_state_events(vec![state_snapshot(
            "sess-gap",
            "store",
            1,
            1000,
            json!({ "step": "cart", "items": [] }),
        )]);
        for (revision, next) in [(2, "shipping"), (3, "payment"), (4, "review")] {
            storage.insert_state_events(vec![state_update(
                "sess-gap",
                "store",
                revision,
                1000 + revision,
                vec![state_change(
                    "step",
                    reactocrown_protocol::StateChangeKind::Set,
                    Some(json!("previous")),
                    Some(json!(next)),
                )],
            )]);
        }
        storage.flush().await.expect("flush applied");
        let applied = storage
            .get_state_store_detail("sess-gap", "store")
            .await
            .expect("detail")
            .expect("present");
        assert_eq!(applied.store.revision, 4);
        assert_eq!(applied.store.update_count, 4);
        assert_eq!(applied.snapshot["step"], "review");
        assert_eq!(applied.changes.len(), 2);
        assert_eq!(applied.store.change_count, 2);

        // Revision 6 arrives without 5: preserve current snapshot and flag gap.
        storage.insert_state_events(vec![state_update(
            "sess-gap",
            "store",
            6,
            1010,
            vec![state_change(
                "step",
                reactocrown_protocol::StateChangeKind::Set,
                Some(json!("review")),
                Some(json!("skipped")),
            )],
        )]);
        storage.flush().await.expect("flush gap");
        let gap = storage
            .get_state_store_detail("sess-gap", "store")
            .await
            .expect("detail")
            .expect("present");
        assert!(gap.store.resync_required);
        assert_eq!(gap.store.revision, 4);
        assert_eq!(gap.snapshot["step"], "review");

        // A fresh snapshot clears the gap but is bounded to the configured limit.
        let big_text = "x".repeat(4096);
        storage.insert_state_events(vec![state_snapshot(
            "sess-gap",
            "store",
            6,
            1020,
            json!({ "step": "fresh", "big": big_text }),
        )]);
        storage.flush().await.expect("flush resync snapshot");
        let resynced = storage
            .get_state_store_detail("sess-gap", "store")
            .await
            .expect("detail")
            .expect("present");
        assert!(!resynced.store.resync_required);
        assert!(resynced.store.snapshot_truncated);
        assert_eq!(resynced.store.revision, 6);
        assert!(resynced.store.snapshot_bytes <= 1024);
        assert!(resynced
            .snapshot
            .as_str()
            .is_some_and(|text| text.contains("truncated")));

        // A small replacement snapshot restores structured updates and bounds history.
        storage.insert_state_events(vec![state_snapshot(
            "sess-gap",
            "store",
            7,
            1030,
            json!({ "step": "small" }),
        )]);
        for (revision, next) in [(8, "one"), (9, "two"), (10, "three")] {
            storage.insert_state_events(vec![state_update(
                "sess-gap",
                "store",
                revision,
                1000 + revision * 10,
                vec![state_change(
                    "step",
                    reactocrown_protocol::StateChangeKind::Set,
                    Some(json!("small")),
                    Some(json!(next)),
                )],
            )]);
        }
        storage.flush().await.expect("flush final updates");
        let bounded = storage
            .get_state_store_detail("sess-gap", "store")
            .await
            .expect("detail")
            .expect("present");
        assert_eq!(bounded.store.revision, 10);
        assert_eq!(bounded.snapshot["step"], "three");
        assert_eq!(bounded.changes.len(), 2);
        assert_eq!(bounded.store.change_count, 2);
        assert_eq!(bounded.changes[0].current, Some(json!("three")));
        assert_eq!(bounded.changes[1].current, Some(json!("two")));
    }

    #[tokio::test]
    async fn state_persists_across_reopen_and_is_pruned_with_expired_sessions() {
        let directory = std::env::temp_dir().join(format!(
            "reactocrown-state-reopen-{}-{}",
            std::process::id(),
            now_ms()
        ));
        std::fs::create_dir_all(&directory).expect("temp dir");
        let path = directory.join("state.sqlite3");
        let old_started = now_ms().saturating_sub(3 * DAY_MS);
        {
            let storage = Storage::open(
                &path,
                StorageConfig {
                    retention_days: 0,
                    ..StorageConfig::default()
                },
            )
            .expect("open");
            storage.upsert_session(SessionMetadata {
                started_at_ms: old_started,
                ..metadata("sess-old-state")
            });
            storage.insert_state_events(vec![state_snapshot(
                "sess-old-state",
                "persisted",
                1,
                1_700_000_000_000,
                json!({ "value": "still here" }),
            )]);
            storage.flush().await.expect("flush state");
        }
        {
            let reopened = Storage::open(
                &path,
                StorageConfig {
                    retention_days: 0,
                    ..StorageConfig::default()
                },
            )
            .expect("reopen");
            let detail = reopened
                .get_state_store_detail("sess-old-state", "persisted")
                .await
                .expect("detail")
                .expect("persisted store");
            assert_eq!(detail.snapshot["value"], "still here");
        }
        let pruned = Storage::open(
            &path,
            StorageConfig {
                retention_days: 1,
                ..StorageConfig::default()
            },
        )
        .expect("reopen pruned");
        assert!(pruned.list_sessions(10).await.expect("sessions").is_empty());
        assert!(pruned
            .get_state_store_detail("sess-old-state", "persisted")
            .await
            .expect("detail after prune")
            .is_none());
        let _ = std::fs::remove_dir_all(&directory);
    }

    #[test]
    fn migrations_create_storage_query_navigation_and_command_tables_and_preserve_prior_tables() {
        let mut connection = Connection::open_in_memory().expect("open");
        run_migrations(&mut connection).expect("migrations");
        let version: i64 = connection
            .query_row("SELECT MAX(version) FROM schema_migrations", [], |row| {
                row.get(0)
            })
            .expect("version");
        assert_eq!(version, 11);
        for expected in [
            "device_aliases",
            "state_stores",
            "state_changes",
            "storage_providers",
            "storage_keys",
            "query_integrations",
            "query_entries",
            "mutation_entries",
            "navigation_integrations",
            "navigation_states",
            "navigation_nodes",
            "navigation_history",
            "command_registries",
            "command_descriptors",
            "command_executions",
        ] {
            let table: Option<String> = connection
                .query_row(
                    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?1",
                    params![expected],
                    |row| row.get(0),
                )
                .optional()
                .expect("table lookup");
            assert_eq!(table.as_deref(), Some(expected));
        }
    }
    #[tokio::test]
    async fn device_aliases_persist_across_reopen() {
        let directory = std::env::temp_dir().join(format!(
            "reactocrown-alias-test-{}-{}",
            std::process::id(),
            now_ms()
        ));
        std::fs::create_dir_all(&directory).expect("temp dir");
        let path = directory.join("aliases.sqlite3");
        {
            let storage = Storage::open(&path, StorageConfig::default()).expect("open");
            storage
                .set_device_alias("stable-device-reopen", Some("Lab Phone".to_string()))
                .await
                .expect("set alias");
            storage.flush().await.expect("flush");
        }
        let reopened = Storage::open(&path, StorageConfig::default()).expect("reopen");
        let aliases = reopened.list_device_aliases().await.expect("aliases");
        assert_eq!(aliases.len(), 1);
        assert_eq!(aliases[0].identity_key, "stable-device-reopen");
        assert_eq!(aliases[0].alias, "Lab Phone");
        drop(reopened);
        let _ = std::fs::remove_dir_all(&directory);
    }
    fn storage_provider_fixture(session_id: &str) -> CapturedStorageProvider {
        CapturedStorageProvider {
            event_id: "evt-storage-provider".to_string(),
            session_id: session_id.to_string(),
            timestamp_ms: 1_700_000_000_000,
            received_at_ms: 1_700_000_000_010,
            provider_id: "mmkv-primary".to_string(),
            name: "Playground MMKV".to_string(),
            adapter: "mmkv".to_string(),
            readable_types: vec![
                "string".to_string(),
                "number".to_string(),
                "boolean".to_string(),
                "buffer".to_string(),
            ],
            writable_types: vec![
                "string".to_string(),
                "number".to_string(),
                "boolean".to_string(),
            ],
            mutations_enabled: true,
            allowed_keys: vec![
                "playground.note".to_string(),
                "playground.retryCount".to_string(),
            ],
            can_add: true,
            can_edit: true,
            can_delete: true,
            can_clear: true,
        }
    }

    fn storage_list_page(
        provider_id: &str,
        keys: Vec<(&str, &str, u64, &str)>,
    ) -> reactocrown_protocol::StorageListPage {
        use reactocrown_protocol::StorageValueType;
        let rows = keys
            .into_iter()
            .map(|(key, value_type, size_bytes, preview)| {
                let value_type = match value_type {
                    "number" => StorageValueType::Number,
                    "boolean" => StorageValueType::Boolean,
                    "buffer" => StorageValueType::Buffer,
                    "unsupported" => StorageValueType::Unsupported,
                    _ => StorageValueType::String,
                };
                reactocrown_protocol::StorageKeyRow {
                    key: key.to_string(),
                    value_type,
                    size_bytes,
                    preview: preview.to_string(),
                    truncated: false,
                    unsupported_reason: if value_type == StorageValueType::Unsupported {
                        Some(reactocrown_protocol::StorageUnsupportedReason::UnsupportedType)
                    } else {
                        None
                    },
                }
            })
            .collect::<Vec<_>>();
        let total = rows.len() as u64;
        reactocrown_protocol::StorageListPage {
            provider_id: provider_id.to_string(),
            keys: rows,
            total_keys: total,
            matched_keys: total,
            scanned_keys: total,
            has_more: false,
            next_offset: None,
            keys_truncated: false,
            refreshed_at_ms: 1_700_000_000_500,
        }
    }

    #[tokio::test]
    async fn storage_provider_meta_and_listed_keys_are_sanitized_and_paginated() {
        let storage = open_test().await;
        storage.upsert_session(metadata("sess-storage"));
        storage.upsert_session(SessionMetadata {
            session_id: "sess-other".to_string(),
            ..metadata("sess-other")
        });
        let mut provider = storage_provider_fixture("sess-storage");
        provider.name = "Playground pairing rc_pairing_secret".to_string();
        provider
            .allowed_keys
            .push("token rc_pairing_secret".to_string());
        sanitize_captured_storage_provider(&mut provider, &StorageConfig::default());
        assert!(provider.name.contains("rc_pairing_secret"));
        storage.insert_storage_providers(vec![provider]);
        storage.flush().await.expect("flush provider");

        let providers = storage
            .list_storage_providers("sess-storage")
            .await
            .expect("providers");
        assert_eq!(providers.len(), 1);
        assert_eq!(providers[0].provider_id, "mmkv-primary");
        assert_eq!(providers[0].adapter, "mmkv");
        assert_eq!(providers[0].total_keys, 0);
        assert!(storage
            .list_storage_providers("sess-missing")
            .await
            .is_err());

        let mut keys = Vec::new();
        let large_preview = "x".repeat(160);
        keys.push(("playground.apiToken", "string", 20, "synthetic-secret"));
        keys.push(("playground.large", "string", 40_000, large_preview.as_str()));
        keys.push(("playground.weird", "unsupported", 0, "unsupported"));
        for index in 0..27 {
            keys.push((
                Box::leak(format!("key-{index:02}").into_boxed_str()),
                "string",
                5,
                "value",
            ));
        }
        let page = storage_list_page("mmkv-primary", keys);
        let applied = storage
            .apply_storage_list_page("sess-storage", &page, 1_700_000_001_000)
            .await
            .expect("apply list");
        assert!(applied);
        storage.flush().await.expect("flush keys");

        let first = storage
            .query_storage_keys(StorageKeyQuery {
                session_id: "sess-storage".to_string(),
                provider_id: "mmkv-primary".to_string(),
                search: None,
                offset: Some(0),
                limit: Some(10),
            })
            .await
            .expect("query")
            .expect("page");
        assert_eq!(first.keys.len(), 10);
        assert!(first.has_more);
        assert_eq!(first.next_offset, Some(10));
        assert_eq!(first.total_keys, 30);
        assert_eq!(first.captured_keys, 30);
        assert_eq!(first.matched_keys, 30);
        assert_eq!(first.refreshed_at_ms, 1_700_000_000_500);
        let encoded = serde_json::to_string(&first).expect("serialize page");
        assert!(!encoded.contains("synthetic-secret"));

        let second = storage
            .query_storage_keys(StorageKeyQuery {
                session_id: "sess-storage".to_string(),
                provider_id: "mmkv-primary".to_string(),
                search: None,
                offset: Some(10),
                limit: Some(25),
            })
            .await
            .expect("query")
            .expect("page");
        assert_eq!(second.keys.len(), 20);
        assert!(!second.has_more);

        let search = storage
            .query_storage_keys(StorageKeyQuery {
                session_id: "sess-storage".to_string(),
                provider_id: "mmkv-primary".to_string(),
                search: Some("KEY-1".to_string()),
                offset: None,
                limit: None,
            })
            .await
            .expect("query search")
            .expect("page");
        assert_eq!(search.matched_keys, 10);
        assert_eq!(search.keys.len(), 10);

        let all = storage
            .query_storage_keys(StorageKeyQuery {
                session_id: "sess-storage".to_string(),
                provider_id: "mmkv-primary".to_string(),
                search: None,
                offset: Some(0),
                limit: Some(50),
            })
            .await
            .expect("query all")
            .expect("page");
        let all_encoded = serde_json::to_string(&all).expect("serialize all");
        assert!(all_encoded.contains("synthetic-secret"));
        let token_row = all
            .keys
            .iter()
            .find(|row| row.key == "playground.apiToken")
            .expect("token row present");
        assert_eq!(token_row.preview, "synthetic-secret");
        let large_row = all
            .keys
            .iter()
            .find(|row| row.key == "playground.large")
            .expect("large row");
        assert_eq!(large_row.size_bytes, 40_000);
        let weird_row = all
            .keys
            .iter()
            .find(|row| row.key == "playground.weird")
            .expect("unsupported row");
        assert_eq!(weird_row.value_type, "unsupported");
        assert_eq!(
            weird_row.unsupported_reason.as_deref(),
            Some("unsupported_type")
        );

        // Other sessions cannot see or mutate this provider's rows.
        assert!(storage
            .query_storage_keys(StorageKeyQuery {
                session_id: "sess-other".to_string(),
                provider_id: "mmkv-primary".to_string(),
                search: None,
                offset: None,
                limit: None,
            })
            .await
            .expect("isolated query")
            .is_none());
        let foreign_page = storage_list_page("mmkv-primary", vec![("x", "string", 1, "x")]);
        assert!(!storage
            .apply_storage_list_page("sess-other", &foreign_page, 1)
            .await
            .expect("foreign list ignored"));
    }

    #[tokio::test]
    async fn storage_value_details_are_bounded_and_survive_reopen() {
        use reactocrown_protocol::{StorageValueDetail, StorageValueType};
        let directory = std::env::temp_dir().join(format!(
            "reactocrown-storage-reopen-{}-{}",
            std::process::id(),
            now_ms()
        ));
        std::fs::create_dir_all(&directory).expect("temp dir");
        let path = directory.join("storage.sqlite3");
        let config = StorageConfig {
            max_storage_value_bytes: 1024,
            ..StorageConfig::default()
        };
        {
            let storage = Storage::open(&path, config.clone()).expect("open");
            storage.upsert_session(metadata("sess-storage"));
            storage.insert_storage_providers(vec![storage_provider_fixture("sess-storage")]);
            storage.flush().await.expect("flush provider");

            let api_detail = StorageValueDetail {
                key: "playground.apiToken".to_string(),
                value_type: StorageValueType::String,
                size_bytes: 30,
                preview: "raw-token-value".to_string(),
                truncated: false,
                unsupported_reason: None,
                value: json!("raw-token-value"),
            };
            assert!(storage
                .apply_storage_value_detail(
                    "sess-storage",
                    "mmkv-primary",
                    &api_detail,
                    1_700_000_002_000,
                )
                .await
                .expect("apply api detail"));
            storage.flush().await.expect("flush api detail");
            let detail = storage
                .get_storage_key_detail("sess-storage", "mmkv-primary", "playground.apiToken")
                .await
                .expect("detail")
                .expect("stored detail");
            assert_eq!(detail.row.preview, "raw-token-value");
            assert_eq!(detail.value, Some(json!("raw-token-value")));
            let encoded = serde_json::to_string(&detail).expect("serialize detail");
            assert!(encoded.contains("raw-token-value"));

            let config_detail = StorageValueDetail {
                key: "playground.config".to_string(),
                value_type: StorageValueType::String,
                size_bytes: 150,
                preview: "{\"safe\":\"visible\"}".to_string(),
                truncated: false,
                unsupported_reason: None,
                value: json!({
                    "safe": "visible",
                    "password": "nested-password",
                    "note": "pair with rc_literal_secret",
                }),
            };
            assert!(storage
                .apply_storage_value_detail(
                    "sess-storage",
                    "mmkv-primary",
                    &config_detail,
                    1_700_000_003_000,
                )
                .await
                .expect("apply config"));
            let detail = storage
                .get_storage_key_detail("sess-storage", "mmkv-primary", "playground.config")
                .await
                .expect("detail")
                .expect("stored config");
            let encoded = serde_json::to_string(&detail).expect("serialize config");
            assert!(encoded.contains("nested-password"));
            assert!(encoded.contains("rc_literal_secret"));
            assert!(encoded.contains("visible"));

            let large = StorageValueDetail {
                key: "playground.large".to_string(),
                value_type: StorageValueType::String,
                size_bytes: 5000,
                preview: "large".to_string(),
                truncated: false,
                unsupported_reason: None,
                value: json!("z".repeat(5000)),
            };
            assert!(storage
                .apply_storage_value_detail(
                    "sess-storage",
                    "mmkv-primary",
                    &large,
                    1_700_000_004_000,
                )
                .await
                .expect("apply large"));
            let detail = storage
                .get_storage_key_detail("sess-storage", "mmkv-primary", "playground.large")
                .await
                .expect("detail")
                .expect("stored large");
            assert!(detail.row.truncated);
            assert!(detail.value.as_ref().is_some_and(|value| value.is_string()));
        }
        {
            let reopened = Storage::open(&path, config).expect("reopen");
            let detail = reopened
                .get_storage_key_detail("sess-storage", "mmkv-primary", "playground.config")
                .await
                .expect("detail after reopen")
                .expect("stored config");
            assert_eq!(detail.row.key, "playground.config");
            let providers = reopened
                .list_storage_providers("sess-storage")
                .await
                .expect("providers after reopen");
            assert_eq!(providers[0].captured_keys, 3);
        }
        let _ = std::fs::remove_dir_all(&directory);
    }

    #[tokio::test]
    async fn storage_keys_prune_to_config_and_clear_delete_and_export() {
        use reactocrown_protocol::{StorageValueDetail, StorageValueType};
        let config = StorageConfig {
            max_storage_keys_per_provider: 3,
            max_storage_export_keys: 2,
            ..StorageConfig::default()
        };
        let storage = Storage::open_in_memory(config).expect("open");
        storage.upsert_session(metadata("sess-storage"));
        storage.insert_storage_providers(vec![storage_provider_fixture("sess-storage")]);
        storage.flush().await.expect("flush provider");
        let page = storage_list_page(
            "mmkv-primary",
            vec![
                ("key-a", "string", 1, "a"),
                ("key-b", "string", 1, "b"),
                ("key-c", "string", 1, "c"),
                ("key-d", "string", 1, "d"),
                ("key-e", "string", 1, "e"),
            ],
        );
        storage
            .apply_storage_list_page("sess-storage", &page, 1_700_000_000_000)
            .await
            .expect("apply");
        storage.flush().await.expect("flush");
        let all = storage
            .query_storage_keys(StorageKeyQuery {
                session_id: "sess-storage".to_string(),
                provider_id: "mmkv-primary".to_string(),
                search: None,
                offset: None,
                limit: Some(50),
            })
            .await
            .expect("query")
            .expect("page");
        assert_eq!(all.keys.len(), 3);
        assert_eq!(all.captured_keys, 3);

        let detail = StorageValueDetail {
            key: "key-c".to_string(),
            value_type: StorageValueType::String,
            size_bytes: 1,
            preview: "c".to_string(),
            truncated: false,
            unsupported_reason: None,
            value: json!("c"),
        };
        storage
            .apply_storage_value_detail("sess-storage", "mmkv-primary", &detail, 1_700_000_001_000)
            .await
            .expect("apply detail");
        storage.flush().await.expect("flush detail");

        let export = storage
            .export_session_storage("sess-storage")
            .await
            .expect("export");
        assert_eq!(export.format, "reactocrown.storage.v1");
        assert_eq!(export.session.session_id, "sess-storage");
        assert_eq!(export.providers.len(), 1);
        assert!(export.truncated);

        assert!(storage
            .delete_stored_storage_key("sess-storage", "mmkv-primary", "key-c")
            .await
            .expect("delete"));
        storage.flush().await.expect("flush delete");
        assert!(storage
            .get_storage_key_detail("sess-storage", "mmkv-primary", "key-c")
            .await
            .expect("detail")
            .is_none());
        let cleared = storage
            .clear_stored_storage_provider("sess-storage", "mmkv-primary", 1_700_000_005_000)
            .await
            .expect("clear");
        assert_eq!(cleared, 2);
        storage.flush().await.expect("flush clear");
        let empty = storage
            .query_storage_keys(StorageKeyQuery {
                session_id: "sess-storage".to_string(),
                provider_id: "mmkv-primary".to_string(),
                search: None,
                offset: None,
                limit: None,
            })
            .await
            .expect("query")
            .expect("page");
        assert!(empty.keys.is_empty());
        assert_eq!(empty.total_keys, 0);
    }

    fn query_metadata_fixture(
        session_id: &str,
        query_id: &str,
        key: serde_json::Value,
        updated_at_ms: u64,
    ) -> CapturedQueryEvent {
        CapturedQueryEvent::Query(CapturedQueryMetadata {
            event_id: format!("evt-{query_id}"),
            session_id: session_id.to_string(),
            timestamp_ms: updated_at_ms,
            received_at_ms: updated_at_ms,
            query_id: query_id.to_string(),
            query_key: key,
            status: "success".to_string(),
            fetch_status: "idle".to_string(),
            stale: false,
            invalidated: false,
            active: true,
            observer_count: 1,
            data_updated_at: updated_at_ms,
            error_updated_at: 0,
            fetch_failure_count: 0,
            has_data: true,
            has_error: false,
        })
    }

    #[tokio::test]
    async fn query_metadata_detail_bounds_removals_and_isolation() {
        use reactocrown_protocol::{
            QueryConfigSummary, QueryDetailPayload, QueryFetchStatus, QueryStatus,
        };
        let config = StorageConfig {
            max_queries_per_session: 2,
            max_mutations_per_session: 1,
            max_query_value_bytes: 1024,
            ..StorageConfig::default()
        };
        let storage = Storage::open_in_memory(config).expect("open");
        storage.upsert_session(metadata("sess-queries"));
        storage.upsert_session(metadata("sess-other"));
        let token = "rc_query_test_secret_token";

        let integration = CapturedQueryEvent::Integration(CapturedQueryIntegration {
            event_id: "evt-q-int".to_string(),
            session_id: "sess-queries".to_string(),
            timestamp_ms: 1_700_000_000_000,
            received_at_ms: 1_700_000_000_001,
            actions: vec![
                "refetch".to_string(),
                "refetch".to_string(),
                "invalidate".to_string(),
                "bogus".to_string(),
            ],
            queries_truncated: true,
            mutations_truncated: false,
        });
        let query_a = query_metadata_fixture(
            "sess-queries",
            "q_aaa",
            json!(["tasks", { "token": "raw-query-token" }]),
            1_700_000_000_100,
        );
        let query_b = query_metadata_fixture(
            "sess-queries",
            "q_bbb",
            json!(["profile"]),
            1_700_000_000_200,
        );
        let query_c = query_metadata_fixture(
            "sess-queries",
            "q_ccc",
            json!(["latest"]),
            1_700_000_000_300,
        );
        let mutation = CapturedQueryEvent::Mutation(CapturedMutationMetadata {
            event_id: "evt-m-1".to_string(),
            session_id: "sess-queries".to_string(),
            timestamp_ms: 1_700_000_000_310,
            received_at_ms: 1_700_000_000_311,
            mutation_id: "m_111".to_string(),
            mutation_key: Some(json!(["createTask", { "password": "raw-mutation-key-secret" }])),
            status: "success".to_string(),
            paused: false,
            submitted_at: 1_700_000_000_300,
            failure_count: 1,
            has_variables: true,
            has_data: true,
            has_error: false,
        });
        let mutation_old = CapturedQueryEvent::Mutation(CapturedMutationMetadata {
            event_id: "evt-m-0".to_string(),
            session_id: "sess-queries".to_string(),
            timestamp_ms: 1_700_000_000_100,
            received_at_ms: 1_700_000_000_101,
            mutation_id: "m_000".to_string(),
            mutation_key: Some(json!(["olderMutation"])),
            status: "error".to_string(),
            paused: false,
            submitted_at: 1_700_000_000_100,
            failure_count: 2,
            has_variables: true,
            has_data: false,
            has_error: true,
        });

        let mut events = vec![
            integration,
            query_a,
            query_b,
            query_c,
            mutation_old,
            mutation,
        ];
        for event in &mut events {
            sanitize_captured_query_event(event);
        }
        storage.insert_query_events(events);
        storage.flush().await.expect("flush query events");

        let integration_summary = storage
            .get_query_integration("sess-queries")
            .await
            .expect("integration")
            .expect("present");
        assert_eq!(integration_summary.actions, vec!["refetch", "invalidate"]);
        assert!(integration_summary.queries_truncated);
        assert_eq!(integration_summary.captured_queries, 2);
        assert_eq!(integration_summary.captured_mutations, 1);

        let queries = storage.list_queries("sess-queries").await.expect("queries");
        assert_eq!(queries.len(), 2);
        let ids: Vec<&str> = queries
            .iter()
            .map(|query| query.query_id.as_str())
            .collect();
        assert!(ids.contains(&"q_bbb"));
        assert!(ids.contains(&"q_ccc"));
        assert!(!ids.contains(&"q_aaa"));
        assert!(!queries.iter().any(|query| query.has_detail));
        let serialized = serde_json::to_string(&queries).expect("serialize queries");
        assert!(!serialized.contains("raw-query-token"));

        let mutations = storage
            .list_mutations("sess-queries")
            .await
            .expect("mutations");
        assert_eq!(mutations.len(), 1);
        assert_eq!(mutations[0].mutation_id, "m_111");
        assert_eq!(mutations[0].failure_count, 1);
        assert!(mutations[0].has_data);
        assert!(serde_json::to_string(&mutations)
            .expect("serialize mutations")
            .contains("raw-mutation-key-secret"));

        let detail = QueryDetailPayload {
            query_id: "q_ccc".to_string(),
            query_key: json!(["latest", { "password": "raw-key-password" }]),
            status: QueryStatus::Success,
            fetch_status: QueryFetchStatus::Idle,
            stale: true,
            invalidated: true,
            active: false,
            observer_count: 2,
            data_updated_at: 1_700_000_000_320,
            error_updated_at: 0,
            fetch_failure_count: 0,
            has_data: true,
            has_error: false,
            data: json!({
                "visible": "Synthetic title",
                "password": "raw-cached-password",
                "note": format!("paired with {token}"),
            }),
            data_truncated: false,
            data_bytes: 0,
            error: serde_json::Value::Null,
            error_truncated: false,
            config: QueryConfigSummary {
                stale_time_ms: Some(1000),
                gc_time_ms: Some(300000),
                retry: Some(3),
                refetch_on_window_focus: Some(true),
                network_mode: Some(reactocrown_protocol::QueryNetworkMode::Online),
            },
            captured_at_ms: 1_700_000_000_330,
        };
        let applied = storage
            .apply_query_detail("sess-queries", &detail, 1_700_000_000_340)
            .await
            .expect("apply detail");
        assert!(applied);
        storage.flush().await.expect("flush detail");

        let stored = storage
            .get_stored_query_detail("sess-queries", "q_ccc")
            .await
            .expect("detail query")
            .expect("detail present");
        assert_eq!(
            stored.query_key,
            json!(["latest", { "password": "raw-key-password" }])
        );
        assert!(!stored.data_truncated);
        assert!(stored.invalidated);
        assert_eq!(stored.config.retry, Some(3));
        let encoded = serde_json::to_string(&stored).expect("serialize detail");
        assert!(encoded.contains("raw-cached-password"));
        assert!(encoded.contains("raw-key-password"));
        assert!(encoded.contains(token));
        assert!(encoded.contains("Synthetic title"));
        assert!(storage
            .get_stored_query_detail("sess-queries", "q_bbb")
            .await
            .expect("detail missing")
            .is_none());

        let mut large_detail = detail.clone();
        large_detail.query_id = "q_bbb".to_string();
        large_detail.query_key = json!(["profile"]);
        large_detail.data = json!({ "large": "x".repeat(4000) });
        storage
            .apply_query_detail("sess-queries", &large_detail, 1_700_000_000_341)
            .await
            .expect("apply large detail");
        storage.flush().await.expect("flush large detail");
        let truncated = storage
            .get_stored_query_detail("sess-queries", "q_bbb")
            .await
            .expect("detail")
            .expect("present");
        assert!(truncated.data_truncated);
        assert!(truncated.data_bytes <= 1024);
        assert!(!serde_json::to_string(&truncated)
            .expect("serialize")
            .contains(&"x".repeat(500)));

        // Mutation detail sanitizes variables/data/errors and stores lazily.
        let mutation_detail = reactocrown_protocol::MutationDetailPayload {
            mutation_id: "m_111".to_string(),
            mutation_key: Some(json!(["createTask"])),
            status: reactocrown_protocol::QueryMutationStatus::Success,
            paused: false,
            submitted_at: 1_700_000_000_300,
            failure_count: 0,
            has_variables: true,
            has_data: true,
            has_error: true,
            variables: json!({ "title": "Synthetic", "password": "raw-variable-password" }),
            variables_truncated: false,
            variables_bytes: 0,
            data: json!({ "id": "demo", "token": "raw-data-token" }),
            data_truncated: false,
            data_bytes: 0,
            error: json!({ "message": "failed", "password": "raw-error-password" }),
            error_truncated: false,
            captured_at_ms: 1_700_000_000_335,
        };
        storage
            .apply_mutation_detail("sess-queries", &mutation_detail, 1_700_000_000_345)
            .await
            .expect("apply mutation detail");
        storage.flush().await.expect("flush mutation detail");
        let stored_mutation = storage
            .get_stored_mutation_detail("sess-queries", "m_111")
            .await
            .expect("mutation detail")
            .expect("present");
        let encoded_mutation = serde_json::to_string(&stored_mutation).expect("serialize");
        assert!(encoded_mutation.contains("raw-variable-password"));
        assert!(encoded_mutation.contains("raw-data-token"));
        assert!(encoded_mutation.contains("raw-error-password"));
        assert!(encoded_mutation.contains("Synthetic"));

        // Removal tombstones delete only the targeted row.
        storage.insert_query_events(vec![CapturedQueryEvent::Removed(CapturedQueryRemoved {
            event_id: "evt-remove-q".to_string(),
            session_id: "sess-queries".to_string(),
            kind: "query".to_string(),
            target_id: "q_ccc".to_string(),
        })]);
        storage.flush().await.expect("flush removed");
        assert!(storage
            .get_stored_query_detail("sess-queries", "q_ccc")
            .await
            .expect("detail after removal")
            .is_none());
        let remaining = storage.list_queries("sess-queries").await.expect("queries");
        assert_eq!(remaining.len(), 1);
        assert_eq!(remaining[0].query_id, "q_bbb");

        // Other sessions are isolated and unknown sessions fail visibly.
        assert!(storage
            .list_queries("sess-other")
            .await
            .expect("other queries")
            .is_empty());
        assert!(storage
            .get_query_integration("sess-other")
            .await
            .expect("other integration")
            .is_none());
        assert!(storage.list_queries("sess-missing").await.is_err());
        assert!(storage.get_query_integration("sess-missing").await.is_err());
        assert!(storage
            .apply_query_detail("sess-missing", &detail, 1)
            .await
            .is_err());
    }

    #[allow(clippy::too_many_arguments)]
    fn navigation_node(
        node_id: &str,
        parent_id: Option<&str>,
        kind: &str,
        navigator_type: Option<&str>,
        name: &str,
        depth: u32,
        active: bool,
        stack_index: Option<u32>,
        tab_index: Option<u32>,
        params: Option<serde_json::Value>,
    ) -> CapturedNavigationNode {
        CapturedNavigationNode {
            node_id: node_id.to_string(),
            parent_id: parent_id.map(str::to_string),
            kind: kind.to_string(),
            navigator_type: navigator_type.map(str::to_string),
            name: name.to_string(),
            path: None,
            depth,
            active,
            stack_index,
            tab_index,
            params,
            params_truncated: false,
        }
    }

    #[tokio::test]
    async fn navigation_metadata_history_bounds_and_isolation() {
        let config = StorageConfig {
            max_navigation_routes: 3,
            max_navigation_history: 3,
            max_navigation_param_bytes: 512,
            ..StorageConfig::default()
        };
        let directory = std::env::temp_dir().join(format!(
            "reactocrown-navigation-test-{}-{}",
            std::process::id(),
            now_ms()
        ));
        std::fs::create_dir_all(&directory).expect("temp dir");
        let path = directory.join("navigation.sqlite3");
        let storage = Storage::open(&path, config.clone()).expect("open navigation storage");
        storage.upsert_session(metadata("sess-nav"));
        storage.upsert_session(metadata("sess-nav-other"));
        let token = "rc_navigation_test_pairing_secret";

        let mut events = vec![
            CapturedNavigationEvent::Integration(CapturedNavigationIntegration {
                event_id: "evt-nav-int".to_string(),
                session_id: "sess-nav".to_string(),
                timestamp_ms: 1_700_000_000_000,
                received_at_ms: 1_700_000_000_001,
                provider: "expo-router".to_string(),
                hierarchy: true,
                stack: true,
                tabs: true,
                params: true,
            }),
            CapturedNavigationEvent::State(CapturedNavigationState {
                event_id: "evt-nav-state".to_string(),
                session_id: "sess-nav".to_string(),
                timestamp_ms: 1_700_000_000_010,
                received_at_ms: 1_700_000_000_011,
                state_revision: 3,
                current_route_id: "n_detail".to_string(),
                previous_route_id: Some("n_home".to_string()),
                captured_at_ms: 1_700_000_000_010,
                routes_truncated: false,
                nodes: vec![
                    navigation_node(
                        "n_root",
                        None,
                        "navigator",
                        Some("stack"),
                        &format!("Root {token}"),
                        0,
                        true,
                        None,
                        None,
                        None,
                    ),
                    navigation_node(
                        "n_home",
                        Some("n_root"),
                        "screen",
                        None,
                        "Home",
                        1,
                        false,
                        Some(0),
                        None,
                        Some(json!({ "safe": "home" })),
                    ),
                    navigation_node(
                        "n_detail",
                        Some("n_root"),
                        "screen",
                        None,
                        "Task detail",
                        1,
                        true,
                        Some(1),
                        None,
                        Some(json!({
                            "id": "42",
                            "password": "raw-nav-password",
                            "token": "raw-nav-token",
                            "customerEmail": "raw-nav-email",
                            "note": format!("paired with {token}"),
                            "large": "x".repeat(1200)
                        })),
                    ),
                    navigation_node(
                        "n_extra_one",
                        Some("n_root"),
                        "screen",
                        None,
                        "Extra one",
                        1,
                        false,
                        Some(2),
                        None,
                        None,
                    ),
                    navigation_node(
                        "n_extra_two",
                        Some("n_root"),
                        "screen",
                        None,
                        "Extra two",
                        1,
                        false,
                        Some(3),
                        None,
                        None,
                    ),
                ],
            }),
        ];
        let mut action_events: Vec<CapturedNavigationEvent> = Vec::new();
        let kinds = [
            ("evt-a1", "initial", None, "Home"),
            ("evt-a2", "route_change", Some("Home"), "Task detail"),
            ("evt-a3", "back", Some("Task detail"), "Home"),
            ("evt-a4", "route_change", Some("Home"), "Second"),
            ("evt-a5", "back", Some("Second"), "Home"),
            ("evt-a5", "back", Some("Duplicate"), "Duplicate"),
        ];
        for (index, (event_id, kind, from, to)) in kinds.iter().enumerate() {
            action_events.push(CapturedNavigationEvent::Action(CapturedNavigationAction {
                event_id: (*event_id).to_string(),
                session_id: "sess-nav".to_string(),
                timestamp_ms: 1_700_000_000_100 + index as u64,
                received_at_ms: 1_700_000_000_200 + index as u64,
                action_id: format!("action_{index}"),
                kind: (*kind).to_string(),
                from_label: from.map(|label| format!("{label} {token}")),
                from_path: from.map(|_| "/tasks/42?token=raw-path-token".to_string()),
                to_label: format!("{to} {token}"),
                to_path: Some("/tasks/42".to_string()),
                to_route_id: format!("n_to_{index}"),
                stack_depth: Some(2),
                action_timestamp_ms: 1_700_000_000_090 + index as u64,
            }));
        }
        events.extend(action_events);
        for event in &mut events {
            sanitize_captured_navigation_event(event, &config);
        }
        storage.insert_navigation_events(events);
        storage.flush().await.expect("flush navigation events");

        let integration = storage
            .get_navigation_integration("sess-nav")
            .await
            .expect("integration")
            .expect("present");
        assert_eq!(integration.provider, "expo-router");
        assert!(
            integration.hierarchy && integration.stack && integration.tabs && integration.params
        );
        assert_eq!(integration.captured_nodes, 3);
        assert_eq!(integration.captured_history, 3);
        assert!(serde_json::to_string(&integration)
            .expect("serialize")
            .contains("expo-router"));

        let state = storage
            .get_navigation_state("sess-nav")
            .await
            .expect("state")
            .expect("present");
        assert_eq!(state.state_revision, 3);
        assert_eq!(state.current_route_id, "n_detail");
        assert_eq!(state.previous_route_id.as_deref(), Some("n_home"));
        assert!(state.routes_truncated);
        assert_eq!(state.nodes.len(), 3);
        assert!(state.nodes.iter().any(|node| node.node_id == "n_detail"));
        assert!(state.nodes.iter().any(|node| node.node_id == "n_root"));
        let detail = state
            .nodes
            .iter()
            .find(|node| node.node_id == "n_detail")
            .expect("detail node");
        assert!(detail.params_truncated);
        let encoded_state = serde_json::to_string(&state).expect("serialize state");
        assert!(encoded_state.contains(token));
        assert!(encoded_state.contains("Navigation params truncated"));

        // History is newest-first, deduplicated and capped at 3 rows.
        let history = storage
            .list_navigation_history("sess-nav", None, None)
            .await
            .expect("history");
        assert_eq!(history.len(), 3);
        assert_eq!(history[0].event_id, "evt-a5");
        assert_eq!(history[1].event_id, "evt-a4");
        assert_eq!(history[2].event_id, "evt-a3");
        assert_eq!(
            history[0].from_label.as_deref(),
            Some("Second rc_navigation_test_pairing_secret")
        );
        assert_eq!(
            history[0].to_label,
            "Home rc_navigation_test_pairing_secret"
        );
        assert_eq!(history[0].stack_depth, Some(2));
        assert_eq!(history[0].timestamp_ms, 1_700_000_000_094);
        let encoded_history = serde_json::to_string(&history).expect("serialize history");
        assert!(encoded_history.contains(token));
        assert!(encoded_history.contains("raw-path-token"));
        assert!(!encoded_history.contains("Duplicate"));
        assert!(encoded_history.contains("Second rc_navigation_test_pairing_secret"));

        // Pagination limits apply.
        let paged = storage
            .list_navigation_history("sess-nav", Some(1), Some(1))
            .await
            .expect("paged history");
        assert_eq!(paged.len(), 1);
        assert_eq!(paged[0].event_id, "evt-a4");

        // Other sessions stay isolated and unknown sessions fail visibly.
        assert!(storage
            .get_navigation_integration("sess-nav-other")
            .await
            .expect("other integration")
            .is_none());
        assert!(storage
            .get_navigation_state("sess-nav-other")
            .await
            .expect("other state")
            .is_none());
        assert!(storage
            .list_navigation_history("sess-nav-other", None, None)
            .await
            .expect("other history")
            .is_empty());
        assert!(storage
            .get_navigation_integration("sess-missing")
            .await
            .is_err());
        assert!(storage.get_navigation_state("sess-missing").await.is_err());
        assert!(storage
            .list_navigation_history("sess-missing", None, None)
            .await
            .is_err());

        // A newer snapshot replaces the route tree for that session only.
        let mut replacement = CapturedNavigationEvent::State(CapturedNavigationState {
            event_id: "evt-nav-state-2".to_string(),
            session_id: "sess-nav".to_string(),
            timestamp_ms: 1_700_000_000_500,
            received_at_ms: 1_700_000_000_501,
            state_revision: 4,
            current_route_id: "n_single".to_string(),
            previous_route_id: None,
            captured_at_ms: 1_700_000_000_500,
            routes_truncated: false,
            nodes: vec![navigation_node(
                "n_single", None, "screen", None, "Single", 0, true, None, None, None,
            )],
        });
        sanitize_captured_navigation_event(&mut replacement, &config);
        storage.insert_navigation_events(vec![replacement]);
        storage.flush().await.expect("flush replacement");
        let replaced = storage
            .get_navigation_state("sess-nav")
            .await
            .expect("replaced state")
            .expect("present");
        assert_eq!(replaced.state_revision, 4);
        assert_eq!(replaced.nodes.len(), 1);
        assert_eq!(replaced.nodes[0].node_id, "n_single");
        assert!(!replaced.routes_truncated);

        drop(storage);
        let reopened = Storage::open(&path, config).expect("reopen");
        let persisted = reopened
            .get_navigation_state("sess-nav")
            .await
            .expect("reopened state")
            .expect("present");
        assert_eq!(persisted.nodes.len(), 1);
        assert_eq!(persisted.current_route_id, "n_single");
        assert_eq!(
            reopened
                .list_navigation_history("sess-nav", None, None)
                .await
                .expect("reopened history")
                .len(),
            3
        );
        let _ = std::fs::remove_dir_all(&directory);
    }

    #[tokio::test]
    async fn session_library_renames_searches_paginates_and_deletes() {
        let storage = open_test().await;
        let mut meta_a = metadata("sess-a");
        meta_a.app_name = Some("Orbit Tasks".to_string());
        meta_a.device_name = Some("Pixel 8".to_string());
        let mut meta_b = metadata("sess-b");
        meta_b.app_name = Some("Ledger Lantern".to_string());
        meta_b.device_name = Some("iPhone 15".to_string());
        let mut meta_c = metadata("sess-c");
        meta_c.app_name = Some("Orbit Tasks".to_string());
        meta_c.device_name = Some("Pixel Fold".to_string());
        storage.upsert_session(meta_a);
        storage.upsert_session(meta_b);
        storage.upsert_session(meta_c);
        storage.insert_logs(vec![
            captured("sess-a", 1, LogLevel::Info, "lowercase Needle in message"),
            captured("sess-b", 2, LogLevel::Error, "Different session needle"),
        ]);
        storage.insert_network_events(vec![network_start(
            "sess-a",
            "req-a",
            "evt-net-a",
            1_700_000_000_000,
            reactocrown_protocol::HttpMethod::Get,
            "http://127.0.0.1:7070/api/Needle-Endpoint",
        )]);
        storage.flush().await.expect("flush");

        storage
            .rename_session("sess-a", Some("  QA   Pixel run  ".to_string()))
            .await
            .expect("rename");
        let renamed = storage
            .list_sessions(10)
            .await
            .expect("summary")
            .into_iter()
            .find(|session| session.session_id == "sess-a")
            .expect("renamed session");
        assert_eq!(renamed.name.as_deref(), Some("QA Pixel run"));
        assert!(storage
            .rename_session("missing", Some("x".to_string()))
            .await
            .is_err());

        let search = storage
            .list_session_library(SessionLibraryQuery {
                search: Some("qa pixel".to_string()),
                status: None,
                offset: None,
                limit: None,
            })
            .await
            .expect("search");
        assert_eq!(search.total, 1);
        assert_eq!(search.entries[0].session.session_id, "sess-a");
        assert!(search.entries[0].disk_bytes > 0);

        let page = storage
            .list_session_library(SessionLibraryQuery {
                search: None,
                status: Some("all".to_string()),
                offset: Some(0),
                limit: Some(2),
            })
            .await
            .expect("first page");
        assert_eq!(page.total, 3);
        assert_eq!(page.entries.len(), 2);
        assert!(page.has_more);
        let second = storage
            .list_session_library(SessionLibraryQuery {
                search: None,
                status: None,
                offset: Some(2),
                limit: Some(2),
            })
            .await
            .expect("second page");
        assert_eq!(second.entries.len(), 1);
        assert!(!second.has_more);
        assert!(storage
            .list_session_library(SessionLibraryQuery {
                search: None,
                status: Some("bogus".to_string()),
                offset: None,
                limit: None,
            })
            .await
            .is_err());

        // FTS trigram search is lowercase substring search for indexed
        // long terms and falls back to LIKE for short terms.
        let logs = storage
            .query_logs(LogQuery {
                session_id: "sess-a".to_string(),
                direction: PageDirection::Latest,
                cursor_id: None,
                limit: 10,
                level: None,
                source: None,
                search: Some("needle".to_string()),
            })
            .await
            .expect("fts logs");
        assert_eq!(logs.matched_count, 1);
        assert_eq!(logs.rows[0].session_id, "sess-a");
        let short_logs = storage
            .query_logs(LogQuery {
                session_id: "sess-a".to_string(),
                direction: PageDirection::Latest,
                cursor_id: None,
                limit: 10,
                level: None,
                source: None,
                search: Some("lo".to_string()),
            })
            .await
            .expect("short logs");
        assert_eq!(short_logs.matched_count, 1);
        let network = storage
            .query_network(NetworkQuery {
                session_id: "sess-a".to_string(),
                direction: Default::default(),
                cursor_id: None,
                limit: 10,
                search: Some("needle-endpoint".to_string()),
                method: None,
                status_group: None,
                transport: None,
                sort_by: None,
                sort_dir: None,
            })
            .await
            .expect("fts network");
        assert_eq!(network.matched_count, 1);

        let palette_search = storage
            .search_session_data("sess-a", "needle", Some(5))
            .await
            .expect("palette search");
        assert_eq!(palette_search.logs.len(), 1);
        assert_eq!(palette_search.network.len(), 1);
        assert!(palette_search.logs[0].message_preview.contains("Needle"));

        let deleted = storage.delete_session("sess-b").await.expect("delete");
        assert_eq!(deleted.deleted_logs, 1);
        let remaining = storage
            .list_session_library(SessionLibraryQuery::default())
            .await
            .expect("after delete");
        assert_eq!(remaining.total, 2);
        assert!(remaining
            .entries
            .iter()
            .all(|entry| entry.session.session_id != "sess-b"));
        assert!(storage.delete_session("sess-b").await.is_err());
    }

    #[tokio::test]
    async fn stores_full_network_bearer_headers_and_large_bodies_without_truncation() {
        use reactocrown_protocol::{HttpMethod, NetworkBody};

        let storage = Storage::open_in_memory(StorageConfig {
            ..StorageConfig::default()
        })
        .expect("open in-memory storage");
        storage.upsert_session(metadata("sess-full"));

        let bearer = format!("Bearer {}", "t".repeat(5000));
        let request_token = "q".repeat(5000);
        let response_token = "s".repeat(5000);
        let large_text = "x".repeat(17 * 1024 * 1024);
        let request_body = json!({
            "token": request_token,
            "values": (0..120).collect::<Vec<u32>>(),
        });
        let response_body = json!({
            "token": response_token,
            "values": (0..120).collect::<Vec<u32>>(),
            "bigText": large_text,
        });

        let start = CapturedNetworkEvent::Start(CapturedNetworkStart {
            event_id: "evt-full-1".to_string(),
            session_id: "sess-full".to_string(),
            timestamp_ms: 1_700_000_100_000,
            received_at_ms: 1_700_000_100_010,
            request_id: "req-full".to_string(),
            method: HttpMethod::Post,
            url: format!("http://127.0.0.1:7070/v1/tasks?q={}", "u".repeat(3000)),
            transport: reactocrown_protocol::NetworkTransport::Fetch,
            request_headers: Some(BTreeMap::from([(
                "Authorization".to_string(),
                bearer.clone(),
            )])),
            request_body: Some(NetworkBody {
                value: request_body.clone(),
                bytes: None,
                truncated: None,
            }),
            request_body_omitted: None,
            request_size_bytes: None,
        });
        let complete = CapturedNetworkEvent::Complete(CapturedNetworkComplete {
            event_id: "evt-full-2".to_string(),
            session_id: "sess-full".to_string(),
            timestamp_ms: 1_700_000_100_200,
            received_at_ms: 1_700_000_100_210,
            request_id: "req-full".to_string(),
            status: 200,
            status_text: Some("OK".to_string()),
            duration_ms: 200,
            response_headers: Some(BTreeMap::from([(
                "content-type".to_string(),
                "application/json".to_string(),
            )])),
            response_body: Some(NetworkBody {
                value: response_body.clone(),
                bytes: None,
                truncated: Some(false),
            }),
            response_body_omitted: None,
            request_size_bytes: None,
            response_size_bytes: None,
            timing: None,
        });
        storage.insert_network_events(vec![start, complete]);
        storage.flush().await.expect("flush");

        let detail = storage
            .get_network_detail("sess-full", "req-full")
            .await
            .expect("detail")
            .expect("stored detail");
        assert_eq!(
            detail
                .request_headers
                .as_ref()
                .and_then(|headers| headers.get("Authorization"))
                .map(String::as_str),
            Some(bearer.as_str())
        );
        assert_eq!(
            detail.request_body.as_ref().map(|body| &body.value),
            Some(&request_body)
        );
        assert_eq!(
            detail.response_body.as_ref().map(|body| &body.value),
            Some(&response_body)
        );
        assert!(!detail.request.request_body_truncated);
        assert!(!detail.request.response_body_truncated);
    }

    #[tokio::test]
    async fn recovers_interrupted_sessions_and_enforces_retention_quota() {
        let directory = std::env::temp_dir().join(format!(
            "reactocrown-session-recover-{}-{}",
            std::process::id(),
            now_ms()
        ));
        std::fs::create_dir_all(&directory).expect("temp dir");
        let path = directory.join("sessions.sqlite3");
        {
            let storage = Storage::open(&path, StorageConfig::default()).expect("open");
            storage.upsert_session(metadata("sess-crash"));
            storage.insert_logs(vec![captured(
                "sess-crash",
                1,
                LogLevel::Info,
                "before crash",
            )]);
            storage.flush().await.expect("flush");
        }
        let reopened = Storage::open(&path, StorageConfig::default()).expect("reopen");
        let page = reopened
            .list_session_library(SessionLibraryQuery::default())
            .await
            .expect("library");
        assert_eq!(page.entries.len(), 1);
        let recovered = &page.entries[0].session;
        assert_eq!(recovered.status, SessionStatus::Interrupted);
        assert!(recovered.ended_at_ms.is_some());
        let usage = reopened.session_storage_usage().await.expect("usage");
        assert!(usage.database_bytes > 0);
        assert_eq!(usage.session_count, 1);
        assert_eq!(usage.log_count, 1);
        drop(reopened);
        let _ = std::fs::remove_dir_all(&directory);

        let limited = Storage::open_in_memory(StorageConfig {
            max_sessions: 2,
            retention_days: 0,
            ..StorageConfig::default()
        })
        .expect("open limited");
        limited.upsert_session(metadata("sess-1"));
        limited.end_session("sess-1", 1_700_000_000_100);
        limited.upsert_session(metadata("sess-2"));
        limited.end_session("sess-2", 1_700_000_000_200);
        limited.upsert_session(metadata("sess-3"));
        limited.end_session("sess-3", 1_700_000_000_300);
        limited.flush().await.expect("flush");
        let kept = limited
            .list_session_library(SessionLibraryQuery::default())
            .await
            .expect("limited library");
        assert_eq!(kept.total, 2);
        assert!(kept
            .entries
            .iter()
            .all(|entry| entry.session.session_id != "sess-1"));

        let byte_limited = Storage::open_in_memory(StorageConfig {
            max_total_session_bytes: 1024,
            retention_days: 0,
            max_sessions: 50,
            ..StorageConfig::default()
        })
        .expect("open byte limited");
        byte_limited.upsert_session(metadata("sess-big"));
        let big = captured("sess-big", 1, LogLevel::Info, &"x".repeat(4000));
        byte_limited.insert_logs(vec![big]);
        byte_limited.end_session("sess-big", 1_700_000_000_100);
        byte_limited.flush().await.expect("flush big");
        byte_limited.upsert_session(metadata("sess-small"));
        byte_limited.insert_logs(vec![captured("sess-small", 2, LogLevel::Info, "small")]);
        byte_limited.end_session("sess-small", 1_700_000_000_200);
        byte_limited.flush().await.expect("flush small");
        let after_budget = byte_limited
            .list_session_library(SessionLibraryQuery::default())
            .await
            .expect("budget library");
        assert!(after_budget
            .entries
            .iter()
            .all(|entry| entry.session.session_id != "sess-big"));
        assert_eq!(after_budget.total, 1);
    }

    #[tokio::test]
    async fn exports_and_imports_versioned_session_archives_safely() {
        use reactocrown_protocol::{
            QueryDetailPayload, QueryFetchStatus, QueryStatus, StorageValueDetail, StorageValueType,
        };
        let source = open_test().await;
        source.upsert_session(SessionMetadata {
            session_id: "sess-export".to_string(),
            ..metadata("sess-export")
        });
        source
            .rename_session("sess-export", Some("QA export".to_string()))
            .await
            .expect("rename");
        source.insert_logs(vec![captured(
            "sess-export",
            1,
            LogLevel::Error,
            "exported log rc_pairing_secret",
        )]);
        source.insert_network_events(vec![
            network_start(
                "sess-export",
                "req-export",
                "evt-net-export-start",
                1_700_000_000_000,
                reactocrown_protocol::HttpMethod::Get,
                "http://127.0.0.1:7070/v1/export",
            ),
            network_complete(
                "sess-export",
                "req-export",
                "evt-net-export-complete",
                1_700_000_001_000,
                200,
                1000,
            ),
        ]);
        source.insert_state_events(vec![state_snapshot(
            "sess-export",
            "profile",
            1,
            1_700_000_000_500,
            json!({ "name": "Synthetic", "token": "secret-token" }),
        )]);
        source.insert_storage_providers(vec![storage_provider_fixture("sess-export")]);
        let storage_page = storage_list_page(
            "mmkv-primary",
            vec![("playground.note", "string", 7, "synthetic")],
        );
        source
            .apply_storage_list_page("sess-export", &storage_page, 1_700_000_000_700)
            .await
            .expect("apply storage page");
        source
            .apply_storage_value_detail(
                "sess-export",
                "mmkv-primary",
                &StorageValueDetail {
                    key: "playground.note".to_string(),
                    value_type: StorageValueType::String,
                    size_bytes: 7,
                    preview: "synthetic".to_string(),
                    truncated: false,
                    unsupported_reason: None,
                    value: json!("synthetic"),
                },
                1_700_000_000_800,
            )
            .await
            .expect("apply storage value");
        source.insert_query_events(vec![
            CapturedQueryEvent::Integration(CapturedQueryIntegration {
                event_id: "evt-query-int".to_string(),
                session_id: "sess-export".to_string(),
                timestamp_ms: 1_700_000_000_400,
                received_at_ms: 1_700_000_000_400,
                actions: vec!["refetch".to_string()],
                queries_truncated: false,
                mutations_truncated: false,
            }),
            query_metadata_fixture(
                "sess-export",
                "q-export",
                json!(["tasks", { "filter": "all" }]),
                1_700_000_000_600,
            ),
        ]);
        source
            .apply_query_detail(
                "sess-export",
                &QueryDetailPayload {
                    query_id: "q-export".to_string(),
                    query_key: json!(["tasks", { "filter": "all" }]),
                    status: QueryStatus::Success,
                    fetch_status: QueryFetchStatus::Idle,
                    stale: false,
                    invalidated: false,
                    active: true,
                    observer_count: 1,
                    data_updated_at: 1_700_000_000_600,
                    error_updated_at: 0,
                    fetch_failure_count: 0,
                    has_data: true,
                    has_error: false,
                    data: json!({ "items": [1, 2], "token": "secret-query-token" }),
                    data_truncated: false,
                    data_bytes: 30,
                    error: json!(null),
                    error_truncated: false,
                    config: Default::default(),
                    captured_at_ms: 1_700_000_000_600,
                },
                1_700_000_000_600,
            )
            .await
            .expect("apply query detail");
        source.insert_navigation_events(vec![
            CapturedNavigationEvent::Integration(CapturedNavigationIntegration {
                event_id: "evt-nav-int".to_string(),
                session_id: "sess-export".to_string(),
                timestamp_ms: 1_700_000_000_100,
                received_at_ms: 1_700_000_000_100,
                provider: "expo-router".to_string(),
                hierarchy: true,
                stack: true,
                tabs: true,
                params: true,
            }),
            CapturedNavigationEvent::State(CapturedNavigationState {
                event_id: "evt-nav-state".to_string(),
                session_id: "sess-export".to_string(),
                timestamp_ms: 1_700_000_000_200,
                received_at_ms: 1_700_000_000_200,
                state_revision: 1,
                current_route_id: "root".to_string(),
                previous_route_id: None,
                captured_at_ms: 1_700_000_000_200,
                routes_truncated: false,
                nodes: vec![navigation_node(
                    "root",
                    None,
                    "navigator",
                    Some("root"),
                    "Root",
                    0,
                    true,
                    None,
                    None,
                    None,
                )],
            }),
        ]);
        source.insert_command_registries(vec![CapturedCommandRegistry {
            event_id: "evt-cmd-reg".to_string(),
            session_id: "sess-export".to_string(),
            timestamp_ms: 1_700_000_000_300,
            received_at_ms: 1_700_000_000_300,
            registry_revision: 1,
            captured_at_ms: 1_700_000_000_300,
            truncated: false,
            commands: vec![reactocrown_protocol::CommandDescriptorPayload {
                id: "playground.ping".to_string(),
                name: "Ping".to_string(),
                description: "Synthetic command".to_string(),
                parameters: vec![],
                destructive: false,
                mutating: false,
                shortcut: None,
            }],
        }]);
        source.insert_command_executions(vec![CommandExecutionRecord {
            session_id: "sess-export".to_string(),
            request_id: "cmd-req-1".to_string(),
            command_id: "playground.ping".to_string(),
            command_name: "Ping".to_string(),
            params: json!({}),
            status: "success".to_string(),
            result: Some(json!({ "ok": true })),
            result_truncated: false,
            error: None,
            duration_ms: Some(5),
            started_at_ms: 1_700_000_000_350,
            executed_at_ms: 1_700_000_000_355,
        }]);
        source.flush().await.expect("flush source");

        let archive = source
            .export_session_archive("sess-export")
            .await
            .expect("export archive");
        assert_eq!(archive.format, SESSION_ARCHIVE_FORMAT);
        assert_eq!(archive.schema_version, SESSION_ARCHIVE_VERSION);
        assert_eq!(archive.logs.len(), 1);
        assert_eq!(archive.network.len(), 1);
        assert_eq!(archive.state_stores.len(), 1);
        assert_eq!(archive.storage_providers.len(), 1);
        assert_eq!(archive.queries.len(), 1);
        assert_eq!(archive.navigation_history.len(), 0);
        let encoded = serde_json::to_vec(&archive).expect("serialize");
        let text = String::from_utf8_lossy(&encoded);
        assert!(text.contains("secret-token"));
        assert!(text.contains("secret-query-token"));
        assert!(text.contains("rc_pairing_secret"));

        let parsed = parse_session_archive(&encoded, &StorageConfig::default()).expect("parse");
        assert_eq!(parsed.logs.len(), 1);
        let imported = source
            .import_session_archive(parsed.clone())
            .await
            .expect("import");
        assert!(imported.duplicate);
        assert_ne!(imported.session_id, "sess-export");
        assert_eq!(imported.original_session_id, "sess-export");
        assert_eq!(imported.session.status, SessionStatus::Imported);
        assert!(imported.session.imported);
        assert_eq!(imported.log_count, 1);
        assert_eq!(imported.network_count, 1);
        source.flush().await.expect("flush import");

        let imported_id = imported.session_id.clone();
        let logs = source
            .query_logs(LogQuery {
                session_id: imported_id.clone(),
                direction: PageDirection::Latest,
                cursor_id: None,
                limit: 10,
                level: None,
                source: None,
                search: Some("exported".to_string()),
            })
            .await
            .expect("imported logs");
        assert_eq!(logs.rows.len(), 1);
        let detail = source
            .get_log_detail(&imported_id, &logs.rows[0].event_id)
            .await
            .expect("detail")
            .expect("log detail");
        assert!(detail.message.contains("rc_pairing_secret"));
        let network = source
            .query_network(NetworkQuery {
                session_id: imported_id.clone(),
                direction: Default::default(),
                cursor_id: None,
                limit: 10,
                search: Some("export".to_string()),
                method: None,
                status_group: None,
                transport: None,
                sort_by: None,
                sort_dir: None,
            })
            .await
            .expect("imported network");
        assert_eq!(network.rows.len(), 1);
        let net_detail = source
            .get_network_detail(&imported_id, "req-export")
            .await
            .expect("net detail")
            .expect("detail exists");
        assert_eq!(net_detail.request.state, NetworkRequestState::Success);
        let net_json = serde_json::to_string(&net_detail).expect("net json");
        assert!(net_json.contains("secret-token-value"));
        assert!(net_json.contains("secret-cookie"));
        assert!(net_json.contains("secret-password"));

        let stores = source
            .list_state_stores(&imported_id)
            .await
            .expect("state stores");
        assert_eq!(stores.len(), 1);
        let store_detail = source
            .get_state_store_detail(&imported_id, "profile")
            .await
            .expect("state detail")
            .expect("state exists");
        assert_eq!(store_detail.snapshot["name"], "Synthetic");
        assert_eq!(store_detail.snapshot["token"], "secret-token");
        let providers = source
            .list_storage_providers(&imported_id)
            .await
            .expect("providers");
        assert_eq!(providers.len(), 1);
        let storage_keys = source
            .query_storage_keys(StorageKeyQuery {
                session_id: imported_id.clone(),
                provider_id: "mmkv-primary".to_string(),
                search: None,
                offset: None,
                limit: None,
            })
            .await
            .expect("keys")
            .expect("keys page");
        assert_eq!(storage_keys.captured_keys, 1);
        let queries = source.list_queries(&imported_id).await.expect("queries");
        assert_eq!(queries.len(), 1);
        assert!(queries[0].has_detail);
        let stored_query = source
            .get_stored_query_detail(&imported_id, "q-export")
            .await
            .expect("query detail")
            .expect("exists");
        assert_eq!(stored_query.data["items"], json!([1, 2]));
        assert_eq!(stored_query.data["token"], "secret-query-token");
        let nav = source
            .get_navigation_state(&imported_id)
            .await
            .expect("nav")
            .expect("nav exists");
        assert_eq!(nav.current_route_id, "root");
        let commands = source
            .get_command_registry(&imported_id)
            .await
            .expect("registry")
            .expect("exists");
        assert_eq!(commands.commands.len(), 1);
        let history = source
            .list_command_history(&imported_id, None, None)
            .await
            .expect("command history");
        assert_eq!(history.len(), 1);

        // Original session is untouched and other sessions remain isolated.
        let original = source.list_sessions(10).await.expect("sessions");
        assert!(original
            .iter()
            .any(|session| session.session_id == "sess-export"
                && session.status == SessionStatus::Live));
        assert!(source.delete_session(&imported_id).await.is_ok());

        // Invalid, oversized and unsupported-version imports fail visibly.
        let config = StorageConfig {
            max_logs_per_session: 1,
            ..StorageConfig::default()
        };
        assert_eq!(
            parse_session_archive(b"not json", &config).unwrap_err(),
            StorageError::ImportInvalidFormat
        );
        assert_eq!(
            parse_session_archive(
                br#"{"format":"reactocrown.logs.v1","schemaVersion":1}"#,
                &config
            )
            .unwrap_err(),
            StorageError::ImportInvalidFormat
        );
        let mut future = archive.clone();
        future.schema_version = 2;
        let future_bytes = serde_json::to_vec(&future).expect("serialize future");
        assert_eq!(
            parse_session_archive(&future_bytes, &config).unwrap_err(),
            StorageError::ImportUnsupportedVersion
        );
        let tiny_import_config = StorageConfig {
            max_import_bytes: 512,
            ..StorageConfig::default()
        };
        assert_eq!(
            parse_session_archive(&vec![b' '; 1024], &tiny_import_config).unwrap_err(),
            StorageError::ImportTooLarge
        );
        let mut too_many = archive.clone();
        let duplicate_log = too_many.logs[0].clone();
        too_many.logs.push(duplicate_log);
        let too_many_bytes = serde_json::to_vec(&too_many).expect("serialize");
        assert_eq!(
            parse_session_archive(&too_many_bytes, &config).unwrap_err(),
            StorageError::ImportInvalidData
        );
        let mut extra_field = serde_json::to_value(&too_many).expect("to value");
        extra_field
            .as_object_mut()
            .expect("object")
            .insert("unexpected".to_string(), json!(true));
        let extra_bytes = serde_json::to_vec(&extra_field).expect("serialize extra");
        assert_eq!(
            parse_session_archive(&extra_bytes, &StorageConfig::default()).unwrap_err(),
            StorageError::ImportInvalidData
        );
    }

    #[tokio::test]
    async fn storage_rows_and_values_persist_and_export_raw() {
        use reactocrown_protocol::{StorageValueDetail, StorageValueType};
        let config = StorageConfig {
            ..StorageConfig::default()
        };
        let storage = Storage::open_in_memory(config).expect("open");
        storage.upsert_session(metadata("sess-raw-storage"));
        storage.insert_storage_providers(vec![storage_provider_fixture("sess-raw-storage")]);
        storage.flush().await.expect("flush provider");
        let page = storage_list_page(
            "mmkv-primary",
            vec![("apiToken", "string", 22, "raw-secret-preview")],
        );
        storage
            .apply_storage_list_page("sess-raw-storage", &page, 1_700_000_000_000)
            .await
            .expect("apply list");
        let detail = StorageValueDetail {
            key: "apiToken".to_string(),
            value_type: StorageValueType::String,
            size_bytes: 16,
            preview: "raw-secret-preview".to_string(),
            truncated: false,
            unsupported_reason: None,
            value: json!("raw-secret-value"),
        };
        storage
            .apply_storage_value_detail(
                "sess-raw-storage",
                "mmkv-primary",
                &detail,
                1_700_000_001_000,
            )
            .await
            .expect("apply detail");
        storage.flush().await.expect("flush");

        let fetched = storage
            .get_storage_key_detail("sess-raw-storage", "mmkv-primary", "apiToken")
            .await
            .expect("detail")
            .expect("present");
        assert_eq!(fetched.row.preview, "raw-secret-preview");
        assert_eq!(fetched.value, Some(json!("raw-secret-value")));

        let export = storage
            .export_session_storage("sess-raw-storage")
            .await
            .expect("export");
        let encoded = serde_json::to_string(&export).expect("serialize export");
        assert!(encoded.contains("raw-secret-preview"));
        assert!(encoded.contains("raw-secret-value"));
    }

    #[test]
    fn sanitizers_preserve_raw_values_across_state_storage_query_navigation_and_commands() {
        let config = StorageConfig {
            max_navigation_param_bytes: 512,
            ..StorageConfig::default()
        };
        let secret = "hidden-literal";

        let mut state = state_snapshot(
            "sess-raw",
            "profile-store",
            1,
            1_700_000_000_000,
            json!({
                "password": "raw-state-password",
                "apiToken": "raw-state-token",
                "note": format!("paired with {secret}"),
                "safe": "visible"
            }),
        );
        sanitize_captured_state_event(&mut state, &config);
        let state_json = serde_json::to_string(&state).expect("state json");
        assert!(state_json.contains("raw-state-password"));
        assert!(state_json.contains("raw-state-token"));
        assert!(state_json.contains("visible"));
        assert!(state_json.contains(secret));

        let mut provider = storage_provider_fixture("sess-raw");
        provider.name = format!("Bearer raw-provider-token {secret}");
        sanitize_captured_storage_provider(&mut provider, &config);
        assert!(provider.name.contains("raw-provider-token"));
        assert!(provider.name.contains(secret));

        let mut query_event = query_metadata_fixture(
            "sess-raw",
            "query-raw",
            json!(["tasks", { "token": "raw-query-token" }]),
            1_700_000_000_000,
        );
        sanitize_captured_query_event(&mut query_event);
        let query_json = serde_json::to_string(&query_event).expect("query json");
        assert!(query_json.contains("raw-query-token"));

        let mut navigation = CapturedNavigationEvent::State(CapturedNavigationState {
            event_id: "evt-raw-nav".to_string(),
            session_id: "sess-raw".to_string(),
            timestamp_ms: 1_700_000_000_000,
            received_at_ms: 1_700_000_000_001,
            state_revision: 1,
            current_route_id: "n_detail".to_string(),
            previous_route_id: None,
            captured_at_ms: 1_700_000_000_000,
            routes_truncated: false,
            nodes: vec![navigation_node(
                "n_detail",
                None,
                "screen",
                None,
                "Detail",
                0,
                true,
                None,
                None,
                Some(json!({
                    "password": "raw-navigation-password",
                    "token": "raw-navigation-token",
                    "note": format!("paired with {secret}")
                })),
            )],
        });
        sanitize_captured_navigation_event(&mut navigation, &config);
        let navigation_json = serde_json::to_string(&navigation).expect("navigation json");
        assert!(navigation_json.contains("raw-navigation-password"));
        assert!(navigation_json.contains("raw-navigation-token"));
        assert!(navigation_json.contains(secret));

        let mut execution = CommandExecutionRecord {
            session_id: "sess-raw".to_string(),
            request_id: "cmd-raw".to_string(),
            command_id: "demo.raw".to_string(),
            command_name: "Raw".to_string(),
            params: json!({ "password": "raw-command-param", "note": secret }),
            status: "success".to_string(),
            result: Some(json!({ "token": "raw-command-result", "safe": "visible" })),
            result_truncated: false,
            error: None,
            duration_ms: Some(5),
            started_at_ms: 1_700_000_000_000,
            executed_at_ms: 1_700_000_000_005,
        };
        sanitize_command_execution(&mut execution);
        let execution_json = serde_json::to_string(&execution).expect("execution json");
        assert!(execution_json.contains("raw-command-param"));
        assert!(execution_json.contains("raw-command-result"));
        assert!(execution_json.contains(secret));
    }
}
