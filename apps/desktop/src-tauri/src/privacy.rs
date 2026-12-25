//! Presentation-time masking for captured data returned to the webview when
//! "Show sensitive values" is off. Stored data is never rewritten here.

use std::collections::BTreeMap;

use reactocrown_core::{LogPreview, RedactionPolicy};
use reactocrown_protocol::{CommandDescriptorPayload, CommandParameterPayload};
use reactocrown_storage::{
    is_sensitive_key_with, redact_text_with_keys, storage_key_is_sensitive, CommandExecutionRecord,
    CommandRegistryRecord, LogDetail, LogPage, LogRow, LogSearchHit, LogSessionSummary,
    MutationDetailRecord, MutationSummary, NavigationHistoryEntry, NavigationIntegrationSummary,
    NavigationNodeRecord, NavigationStateRecord, NetworkDetail, NetworkPage, NetworkRow,
    NetworkSearchHit, QueryDetailRecord, QueryIntegrationSummary, QuerySummary, SessionLibraryPage,
    SessionOverview, SessionSearchResults, StateChangeRecord, StateStoreDetail, StateStoreSummary,
    StorageKeyDetail, StorageKeyPage, StorageProviderSummary, StoredStorageKeyRow, REDACTED,
};
use serde_json::Value as JsonValue;

use crate::server_manager::CommandExecutionResult;

pub struct RedactionContext<'a> {
    keys: Vec<String>,
    token: &'a str,
}

impl<'a> RedactionContext<'a> {
    pub fn new(policy: &RedactionPolicy, token: &'a str) -> Self {
        let mut keys = Vec::new();
        for value in policy
            .fields
            .iter()
            .chain(policy.headers.iter())
            .chain(policy.query_params.iter())
        {
            if !keys.contains(value) {
                keys.push(value.clone());
            }
        }
        Self { keys, token }
    }

    fn text(&self, value: &mut String) {
        let secrets = [self.token];
        *value = redact_text_with_keys(value, &secrets, &self.keys);
    }

    fn opt_text(&self, value: &mut Option<String>) {
        if let Some(text) = value {
            self.text(text);
        }
    }

    fn key_is_sensitive(&self, key: &str) -> bool {
        is_sensitive_key_with(key, &self.keys)
    }

    fn json(&self, value: &mut JsonValue) {
        match value {
            JsonValue::String(text) => self.text(text),
            JsonValue::Array(items) => {
                for item in items {
                    self.json(item);
                }
            }
            JsonValue::Object(map) => {
                let keys: Vec<String> = map.keys().cloned().collect();
                for key in keys {
                    if self.key_is_sensitive(&key) {
                        map.insert(key, JsonValue::String(REDACTED.to_string()));
                    } else if let Some(item) = map.get_mut(&key) {
                        self.json(item);
                    }
                }
            }
            _ => {}
        }
    }

    fn headers(&self, headers: &mut Option<BTreeMap<String, String>>) {
        let Some(map) = headers else {
            return;
        };
        for (key, value) in map.iter_mut() {
            if self.key_is_sensitive(key) {
                *value = REDACTED.to_string();
            } else {
                self.text(value);
            }
        }
    }

    fn storage_key_is_sensitive(&self, key: &str) -> bool {
        if storage_key_is_sensitive(key) || self.key_is_sensitive(key) {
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
        segments
            .iter()
            .any(|segment| self.key_is_sensitive(segment))
    }

    fn storage_row(&self, row: &mut StoredStorageKeyRow) {
        self.text(&mut row.key);
        let sensitive = row.masked || self.storage_key_is_sensitive(&row.key);
        if sensitive {
            row.masked = true;
            row.preview = REDACTED.to_string();
        } else {
            self.text(&mut row.preview);
        }
    }

    fn storage_detail(&self, detail: &mut StorageKeyDetail) {
        self.storage_row(&mut detail.row);
        if detail.row.masked {
            detail.value = Some(JsonValue::String(REDACTED.to_string()));
        } else if let Some(value) = &mut detail.value {
            self.json(value);
        }
    }

    fn log_row(&self, row: &mut LogRow) {
        self.opt_text(&mut row.source);
        self.text(&mut row.message_preview);
    }

    fn log_detail(&self, detail: &mut LogDetail) {
        self.opt_text(&mut detail.source);
        self.text(&mut detail.message);
        self.opt_text(&mut detail.stack);
        if let Some(args) = &mut detail.args {
            self.json(args);
        }
    }

    fn log_session(&self, session: &mut LogSessionSummary) {
        self.opt_text(&mut session.app_name);
        self.opt_text(&mut session.app_version);
        self.opt_text(&mut session.device_name);
        self.opt_text(&mut session.platform);
        self.opt_text(&mut session.os_version);
        self.text(&mut session.client_name);
        self.text(&mut session.client_version);
        self.opt_text(&mut session.identity_key);
        self.opt_text(&mut session.device_alias);
        self.opt_text(&mut session.device_id);
        self.opt_text(&mut session.runtime_version);
        self.opt_text(&mut session.name);
        for capability in &mut session.capabilities {
            self.text(capability);
        }
    }

    fn network_row(&self, row: &mut NetworkRow) {
        self.text(&mut row.url);
        self.opt_text(&mut row.status_text);
        self.opt_text(&mut row.error_message);
    }

    fn network_detail(&self, detail: &mut NetworkDetail) {
        self.network_row(&mut detail.request);
        self.headers(&mut detail.request_headers);
        self.headers(&mut detail.response_headers);
        if let Some(body) = &mut detail.request_body {
            self.json(&mut body.value);
        }
        if let Some(body) = &mut detail.response_body {
            self.json(&mut body.value);
        }
    }

    fn state_summary(&self, summary: &mut StateStoreSummary) {
        self.text(&mut summary.name);
        for path in &mut summary.allowed_paths {
            self.text(path);
        }
    }

    fn path_is_sensitive(&self, path: &str) -> bool {
        if self.key_is_sensitive(path) {
            return true;
        }
        path.split(|ch: char| !ch.is_ascii_alphanumeric())
            .filter(|segment| !segment.is_empty())
            .any(|segment| self.key_is_sensitive(segment))
    }

    fn state_change(&self, change: &mut StateChangeRecord) {
        self.text(&mut change.path);
        if self.path_is_sensitive(&change.path) {
            if change.previous.is_some() {
                change.previous = Some(JsonValue::String(REDACTED.to_string()));
            }
            if change.current.is_some() {
                change.current = Some(JsonValue::String(REDACTED.to_string()));
            }
            return;
        }
        if let Some(previous) = &mut change.previous {
            self.json(previous);
        }
        if let Some(current) = &mut change.current {
            self.json(current);
        }
    }

    fn state_detail(&self, detail: &mut StateStoreDetail) {
        self.state_summary(&mut detail.store);
        self.json(&mut detail.snapshot);
        for change in &mut detail.changes {
            self.state_change(change);
        }
    }

    fn storage_provider(&self, provider: &mut StorageProviderSummary) {
        self.text(&mut provider.name);
        for key in &mut provider.allowed_keys {
            self.text(key);
        }
    }

    fn query_summary(&self, summary: &mut QuerySummary) {
        self.json(&mut summary.query_key);
    }

    fn mutation_summary(&self, summary: &mut MutationSummary) {
        if let Some(key) = &mut summary.mutation_key {
            self.json(key);
        }
    }

    fn query_detail(&self, detail: &mut QueryDetailRecord) {
        self.json(&mut detail.query_key);
        self.json(&mut detail.data);
        self.json(&mut detail.error);
    }

    fn mutation_detail(&self, detail: &mut MutationDetailRecord) {
        if let Some(key) = &mut detail.mutation_key {
            self.json(key);
        }
        self.json(&mut detail.variables);
        self.json(&mut detail.data);
        self.json(&mut detail.error);
    }

    fn navigation_node(&self, node: &mut NavigationNodeRecord) {
        self.text(&mut node.name);
        self.opt_text(&mut node.path);
        self.json(&mut node.params);
    }

    fn command_parameter(&self, parameter: &mut CommandParameterPayload) {
        self.text(&mut parameter.name);
        self.text(&mut parameter.label);
        self.opt_text(&mut parameter.description);
        if let Some(options) = &mut parameter.options {
            for option in options {
                self.text(option);
            }
        }
    }

    fn command_descriptor(&self, descriptor: &mut CommandDescriptorPayload) {
        self.text(&mut descriptor.id);
        self.text(&mut descriptor.name);
        self.text(&mut descriptor.description);
        self.opt_text(&mut descriptor.shortcut);
        for parameter in &mut descriptor.parameters {
            self.command_parameter(parameter);
        }
    }
}

pub trait Presentable {
    fn redact(&mut self, ctx: &RedactionContext<'_>);
}

impl<T: Presentable> Presentable for Vec<T> {
    fn redact(&mut self, ctx: &RedactionContext<'_>) {
        for item in self {
            item.redact(ctx);
        }
    }
}

impl<T: Presentable> Presentable for Option<T> {
    fn redact(&mut self, ctx: &RedactionContext<'_>) {
        if let Some(item) = self {
            item.redact(ctx);
        }
    }
}

impl Presentable for LogPreview {
    fn redact(&mut self, ctx: &RedactionContext<'_>) {
        ctx.text(&mut self.message);
        ctx.opt_text(&mut self.source);
    }
}

impl Presentable for LogRow {
    fn redact(&mut self, ctx: &RedactionContext<'_>) {
        ctx.log_row(self);
    }
}

impl Presentable for LogPage {
    fn redact(&mut self, ctx: &RedactionContext<'_>) {
        for row in &mut self.rows {
            row.redact(ctx);
        }
    }
}

impl Presentable for LogDetail {
    fn redact(&mut self, ctx: &RedactionContext<'_>) {
        ctx.log_detail(self);
    }
}

impl Presentable for LogSessionSummary {
    fn redact(&mut self, ctx: &RedactionContext<'_>) {
        ctx.log_session(self);
    }
}

impl Presentable for SessionLibraryPage {
    fn redact(&mut self, ctx: &RedactionContext<'_>) {
        for entry in &mut self.entries {
            ctx.log_session(&mut entry.session);
        }
    }
}

impl Presentable for LogSearchHit {
    fn redact(&mut self, ctx: &RedactionContext<'_>) {
        ctx.opt_text(&mut self.source);
        ctx.text(&mut self.message_preview);
    }
}

impl Presentable for NetworkSearchHit {
    fn redact(&mut self, ctx: &RedactionContext<'_>) {
        ctx.text(&mut self.url);
    }
}

impl Presentable for SessionSearchResults {
    fn redact(&mut self, ctx: &RedactionContext<'_>) {
        ctx.text(&mut self.query);
        for hit in &mut self.logs {
            hit.redact(ctx);
        }
        for hit in &mut self.network {
            hit.redact(ctx);
        }
    }
}

impl Presentable for NetworkRow {
    fn redact(&mut self, ctx: &RedactionContext<'_>) {
        ctx.network_row(self);
    }
}

impl Presentable for NetworkPage {
    fn redact(&mut self, ctx: &RedactionContext<'_>) {
        for row in &mut self.rows {
            row.redact(ctx);
        }
    }
}

impl Presentable for NetworkDetail {
    fn redact(&mut self, ctx: &RedactionContext<'_>) {
        ctx.network_detail(self);
    }
}

impl Presentable for StateStoreSummary {
    fn redact(&mut self, ctx: &RedactionContext<'_>) {
        ctx.state_summary(self);
    }
}

impl Presentable for StateStoreDetail {
    fn redact(&mut self, ctx: &RedactionContext<'_>) {
        ctx.state_detail(self);
    }
}

impl Presentable for StorageProviderSummary {
    fn redact(&mut self, ctx: &RedactionContext<'_>) {
        ctx.storage_provider(self);
    }
}

impl Presentable for StoredStorageKeyRow {
    fn redact(&mut self, ctx: &RedactionContext<'_>) {
        ctx.storage_row(self);
    }
}

impl Presentable for StorageKeyPage {
    fn redact(&mut self, ctx: &RedactionContext<'_>) {
        for row in &mut self.keys {
            row.redact(ctx);
        }
    }
}

impl Presentable for StorageKeyDetail {
    fn redact(&mut self, ctx: &RedactionContext<'_>) {
        ctx.storage_detail(self);
    }
}

impl Presentable for QuerySummary {
    fn redact(&mut self, ctx: &RedactionContext<'_>) {
        ctx.query_summary(self);
    }
}

impl Presentable for MutationSummary {
    fn redact(&mut self, ctx: &RedactionContext<'_>) {
        ctx.mutation_summary(self);
    }
}

impl Presentable for QueryDetailRecord {
    fn redact(&mut self, ctx: &RedactionContext<'_>) {
        ctx.query_detail(self);
    }
}

impl Presentable for MutationDetailRecord {
    fn redact(&mut self, ctx: &RedactionContext<'_>) {
        ctx.mutation_detail(self);
    }
}

impl Presentable for QueryIntegrationSummary {
    fn redact(&mut self, _ctx: &RedactionContext<'_>) {}
}

impl Presentable for NavigationIntegrationSummary {
    fn redact(&mut self, _ctx: &RedactionContext<'_>) {}
}

impl Presentable for NavigationNodeRecord {
    fn redact(&mut self, ctx: &RedactionContext<'_>) {
        ctx.navigation_node(self);
    }
}

impl Presentable for NavigationStateRecord {
    fn redact(&mut self, ctx: &RedactionContext<'_>) {
        for node in &mut self.nodes {
            node.redact(ctx);
        }
    }
}

impl Presentable for NavigationHistoryEntry {
    fn redact(&mut self, ctx: &RedactionContext<'_>) {
        ctx.opt_text(&mut self.from_label);
        ctx.opt_text(&mut self.from_path);
        ctx.text(&mut self.to_label);
        ctx.opt_text(&mut self.to_path);
    }
}

impl Presentable for CommandDescriptorPayload {
    fn redact(&mut self, ctx: &RedactionContext<'_>) {
        ctx.command_descriptor(self);
    }
}

impl Presentable for CommandRegistryRecord {
    fn redact(&mut self, ctx: &RedactionContext<'_>) {
        for command in &mut self.commands {
            command.redact(ctx);
        }
    }
}

impl Presentable for CommandExecutionRecord {
    fn redact(&mut self, ctx: &RedactionContext<'_>) {
        ctx.text(&mut self.command_name);
        ctx.json(&mut self.params);
        if let Some(result) = &mut self.result {
            ctx.json(result);
        }
        ctx.opt_text(&mut self.error);
    }
}

impl Presentable for SessionOverview {
    fn redact(&mut self, ctx: &RedactionContext<'_>) {
        ctx.log_session(&mut self.session);
        for row in &mut self.recent_errors {
            row.redact(ctx);
        }
        for row in &mut self.recent_failed_requests {
            row.redact(ctx);
        }
    }
}

impl Presentable for JsonValue {
    fn redact(&mut self, ctx: &RedactionContext<'_>) {
        ctx.json(self);
    }
}

impl Presentable for CommandExecutionResult {
    fn redact(&mut self, ctx: &RedactionContext<'_>) {
        ctx.text(&mut self.command_name);
        if let Some(result) = &mut self.result {
            ctx.json(result);
        }
        ctx.opt_text(&mut self.error);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use reactocrown_protocol::LogLevel;
    use reactocrown_storage::{StateChangeRecord, StoredStorageKeyRow};
    use serde_json::json;

    fn context<'a>(token: &'a str) -> RedactionContext<'a> {
        let policy = RedactionPolicy {
            fields: vec!["customerEmail".to_string()],
            headers: vec!["x-tenant-secret".to_string()],
            query_params: vec!["shareToken".to_string()],
            excluded_endpoints: Vec::new(),
            reveal_sensitive_values: false,
        };
        RedactionContext::new(&policy, token)
    }

    #[test]
    fn redacts_logs_without_touching_session_metadata_ids() {
        let ctx = context("rc_pair_secret");
        let mut detail = LogDetail {
            id: 1,
            event_id: "evt-1".to_string(),
            session_id: "sess_preserved".to_string(),
            timestamp_ms: 1,
            received_at_ms: 2,
            level: LogLevel::Info,
            source: Some("Bearer raw-bearer-token".to_string()),
            message: "password=raw-password token=rc_pair_secret shareToken=raw-share customerEmail=raw@example.test"
                .to_string(),
            message_truncated: false,
            args: Some(json!({
                "password": "raw-arg-password",
                "customerEmail": "raw-arg-email",
                "safe": "visible"
            })),
            args_truncated: false,
            stack: None,
            stack_truncated: false,
            repeat_key: "repeat".to_string(),
        };
        detail.redact(&ctx);
        assert_eq!(detail.session_id, "sess_preserved");
        assert_eq!(detail.event_id, "evt-1");
        let encoded = serde_json::to_string(&detail).expect("serialize");
        assert!(!encoded.contains("raw-password"));
        assert!(!encoded.contains("raw-bearer-token"));
        assert!(!encoded.contains("raw-share"));
        assert!(!encoded.contains("raw@example.test"));
        assert!(!encoded.contains("raw-arg-password"));
        assert!(!encoded.contains("raw-arg-email"));
        assert!(!encoded.contains("rc_pair_secret"));
        assert!(encoded.contains("visible"));
        assert!(encoded.contains("[redacted]"));
    }

    #[test]
    fn redacts_state_storage_and_network_payloads() {
        let ctx = context("rc_pair_secret");
        let mut state = StateStoreDetail {
            store: StateStoreSummary {
                session_id: "sess_state".to_string(),
                store_id: "profile".to_string(),
                name: "Profile".to_string(),
                revision: 1,
                editable: false,
                allowed_paths: vec!["customerEmail".to_string()],
                update_count: 1,
                snapshot_bytes: 10,
                snapshot_truncated: false,
                resync_required: false,
                updated_at_ms: 1,
                change_count: 1,
            },
            snapshot: json!({
                "password": "raw-state-password",
                "customerEmail": "raw-state-email",
                "safe": "visible"
            }),
            changes: vec![StateChangeRecord {
                revision: 1,
                path: "password".to_string(),
                kind: reactocrown_protocol::StateChangeKind::Set,
                previous: None,
                current: Some(json!("raw-change-password")),
                timestamp_ms: 1,
                received_at_ms: 2,
            }],
        };
        state.redact(&ctx);
        assert_eq!(state.store.session_id, "sess_state");
        let state_json = serde_json::to_string(&state).expect("serialize");
        assert!(!state_json.contains("raw-state-password"));
        assert!(!state_json.contains("raw-state-email"));
        assert!(!state_json.contains("raw-change-password"));
        assert!(state_json.contains("visible"));

        let mut storage = StorageKeyDetail {
            row: StoredStorageKeyRow {
                key: "apiToken".to_string(),
                value_type: "string".to_string(),
                size_bytes: 12,
                preview: "raw-preview".to_string(),
                masked: false,
                truncated: false,
                unsupported_reason: None,
            },
            value: Some(json!({ "token": "raw-token", "safe": "visible" })),
            updated_at_ms: 1,
        };
        storage.redact(&ctx);
        assert!(storage.row.masked);
        assert_eq!(storage.row.preview, "[redacted]");
        assert_eq!(storage.value, Some(json!("[redacted]")));

        let mut detail = NetworkDetail {
            request: NetworkRow {
                id: 1,
                session_id: "sess_network".to_string(),
                request_id: "req-1".to_string(),
                transport: None,
                method: None,
                url: "https://demo.invalid/v1/tasks?token=raw-query&shareToken=raw-share&pair=rc_pair_secret".to_string(),
                state: reactocrown_storage::NetworkRequestState::Success,
                status_code: Some(200),
                status_text: None,
                duration_ms: Some(5),
                started_at_ms: 1,
                completed_at_ms: Some(6),
                request_size_bytes: None,
                response_size_bytes: None,
                error_message: None,
                has_request_body: true,
                has_response_body: true,
                request_body_truncated: false,
                response_body_truncated: false,
                request_body_omitted: None,
                response_body_omitted: None,
                has_timing: false,
            },
            request_headers: Some(BTreeMap::from([
                ("authorization".to_string(), "Bearer raw-auth".to_string()),
                ("x-tenant-secret".to_string(), "raw-custom-header".to_string()),
            ])),
            response_headers: None,
            request_body: None,
            response_body: None,
            timing: None,
        };
        detail.redact(&ctx);
        assert_eq!(detail.request.session_id, "sess_network");
        let network_json = serde_json::to_string(&detail).expect("serialize");
        assert!(!network_json.contains("raw-query"));
        assert!(!network_json.contains("raw-share"));
        assert!(!network_json.contains("rc_pair_secret"));
        assert!(!network_json.contains("raw-auth"));
        assert!(!network_json.contains("raw-custom-header"));
        assert!(network_json.contains("authorization"));
        assert!(network_json.contains("x-tenant-secret"));
        assert!(network_json.contains("[redacted]"));
    }
}
