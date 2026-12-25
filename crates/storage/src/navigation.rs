//! Captured navigation integration metadata, bounded route snapshots and
//! navigation-specific history.
//!
//! The SDK redacts and bounds route names, paths and params before
//! transmission; this module applies a second redaction pass, enforces storage
//! caps and keeps every lookup scoped to one session.

use reactocrown_protocol::{
    MAX_NAVIGATION_DEPTH, MAX_NAVIGATION_LABEL_CHARS, MAX_NAVIGATION_NAME_CHARS,
    MAX_NAVIGATION_NODES, MAX_NAVIGATION_PARAM_ITEMS, MAX_NAVIGATION_PARAM_STRING_CHARS,
    MAX_NAVIGATION_PATH_CHARS, MAX_NAVIGATION_STACK_DEPTH,
};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value as JsonValue;

use crate::redaction::{is_sensitive_key, redact_json_value, redact_text_for_mode, REDACTED};
use crate::{truncate_chars, StorageConfig, StorageError};

pub const DEFAULT_MAX_NAVIGATION_ROUTES: usize = 200;
pub const DEFAULT_MAX_NAVIGATION_HISTORY: usize = 200;
pub const DEFAULT_MAX_NAVIGATION_PARAM_BYTES: usize = 4096;
pub const MAX_NAVIGATION_PARAM_BYTES_CEILING: usize = 16 * 1024;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapturedNavigationIntegration {
    pub event_id: String,
    pub session_id: String,
    pub timestamp_ms: u64,
    pub received_at_ms: u64,
    pub provider: String,
    pub hierarchy: bool,
    pub stack: bool,
    pub tabs: bool,
    pub params: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapturedNavigationNode {
    pub node_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent_id: Option<String>,
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub navigator_type: Option<String>,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    pub depth: u32,
    pub active: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stack_index: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tab_index: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub params: Option<JsonValue>,
    pub params_truncated: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapturedNavigationState {
    pub event_id: String,
    pub session_id: String,
    pub timestamp_ms: u64,
    pub received_at_ms: u64,
    pub state_revision: u64,
    pub current_route_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub previous_route_id: Option<String>,
    pub captured_at_ms: u64,
    pub routes_truncated: bool,
    pub nodes: Vec<CapturedNavigationNode>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapturedNavigationAction {
    pub event_id: String,
    pub session_id: String,
    pub timestamp_ms: u64,
    pub received_at_ms: u64,
    pub action_id: String,
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub from_label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub from_path: Option<String>,
    pub to_label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub to_path: Option<String>,
    pub to_route_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stack_depth: Option<u32>,
    pub action_timestamp_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum CapturedNavigationEvent {
    Integration(CapturedNavigationIntegration),
    State(CapturedNavigationState),
    Action(CapturedNavigationAction),
}

impl CapturedNavigationEvent {
    pub fn session_id(&self) -> &str {
        match self {
            Self::Integration(event) => &event.session_id,
            Self::State(event) => &event.session_id,
            Self::Action(event) => &event.session_id,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NavigationIntegrationSummary {
    pub session_id: String,
    pub provider: String,
    pub hierarchy: bool,
    pub stack: bool,
    pub tabs: bool,
    pub params: bool,
    pub captured_nodes: u64,
    pub captured_history: u64,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NavigationNodeRecord {
    pub session_id: String,
    pub node_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent_id: Option<String>,
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub navigator_type: Option<String>,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    pub depth: u32,
    pub active: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stack_index: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tab_index: Option<u32>,
    pub params: JsonValue,
    pub params_truncated: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NavigationStateRecord {
    pub session_id: String,
    pub state_revision: u64,
    pub current_route_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub previous_route_id: Option<String>,
    pub routes_truncated: bool,
    pub captured_at_ms: u64,
    pub updated_at_ms: u64,
    pub nodes: Vec<NavigationNodeRecord>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NavigationHistoryEntry {
    pub session_id: String,
    pub event_id: String,
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub from_label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub from_path: Option<String>,
    pub to_label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub to_path: Option<String>,
    pub to_route_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stack_depth: Option<u32>,
    pub timestamp_ms: u64,
    pub received_at_ms: u64,
}

fn is_valid_id(value: &str) -> bool {
    let count = value.chars().count();
    (1..=64).contains(&count)
        && value
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '.' | '_' | ':' | '-'))
}

fn is_valid_provider(value: &str) -> bool {
    matches!(value, "expo-router" | "react-navigation")
}

fn is_valid_node_kind(value: &str) -> bool {
    matches!(value, "navigator" | "screen")
}

fn is_valid_navigator_type(value: &str) -> bool {
    matches!(value, "root" | "stack" | "tabs" | "drawer" | "other")
}

fn is_valid_action_kind(value: &str) -> bool {
    matches!(value, "initial" | "route_change" | "back")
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
                    original - items.len()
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

fn sanitize_params(
    value: &mut JsonValue,
    secrets: &[&str],
    max_bytes: usize,
    reveal_sensitive_values: bool,
) -> bool {
    if !reveal_sensitive_values {
        redact_json_value(value);
    }
    redact_query_strings(
        value,
        secrets,
        MAX_NAVIGATION_PARAM_STRING_CHARS,
        reveal_sensitive_values,
    );
    let mut truncated = trim_container(value, MAX_NAVIGATION_PARAM_ITEMS);
    truncated |= contains_oversized_strings(value, MAX_NAVIGATION_PARAM_STRING_CHARS);
    let size = serde_json::to_vec(value)
        .map(|bytes| bytes.len())
        .unwrap_or(usize::MAX);
    if size > max_bytes {
        *value = JsonValue::String(format!(
            "[Navigation params truncated: exceeded {max_bytes} bytes]"
        ));
        true
    } else {
        truncated
    }
}

/// Applies a second redaction and bounds pass to a captured navigation event
/// before persistence.
pub fn sanitize_captured_navigation_event(
    event: &mut CapturedNavigationEvent,
    config: &StorageConfig,
    secrets: &[&str],
) {
    let reveal = config.reveal_sensitive_values;
    match event {
        CapturedNavigationEvent::Integration(integration) => {
            if !is_valid_provider(&integration.provider) {
                integration.provider = "react-navigation".to_string();
            }
        }
        CapturedNavigationEvent::State(state) => {
            state.state_revision = state.state_revision.max(1);
            state.captured_at_ms = state.captured_at_ms.max(1);
            for node in &mut state.nodes {
                if !is_valid_node_kind(&node.kind) {
                    node.kind = "screen".to_string();
                }
                let name = clean_text(&node.name, secrets, MAX_NAVIGATION_NAME_CHARS, reveal);
                node.name = if name.is_empty() {
                    "Unnamed route".to_string()
                } else {
                    name
                };
                if node.depth > MAX_NAVIGATION_DEPTH {
                    node.depth = MAX_NAVIGATION_DEPTH;
                }
                node.navigator_type = if node.kind == "navigator" {
                    Some(match node.navigator_type.as_deref() {
                        Some(value) if is_valid_navigator_type(value) => value.to_string(),
                        _ => "other".to_string(),
                    })
                } else {
                    None
                };
                if let Some(path) = &mut node.path {
                    let cleaned = clean_text(path, secrets, MAX_NAVIGATION_PATH_CHARS, reveal);
                    if cleaned.is_empty() {
                        node.path = None;
                    } else {
                        *path = cleaned;
                    }
                }
                if let Some(params) = &mut node.params {
                    let truncated =
                        sanitize_params(params, secrets, config.max_navigation_param_bytes, reveal);
                    node.params_truncated |= truncated;
                }
                if let Some(stack_index) = node.stack_index {
                    node.stack_index = Some(stack_index.min(1000));
                }
                if let Some(tab_index) = node.tab_index {
                    node.tab_index = Some(tab_index.min(1000));
                }
            }
            if !state.current_route_id.is_empty() {
                state.current_route_id = clean_text(&state.current_route_id, secrets, 64, reveal);
            }
            if let Some(previous) = &state.previous_route_id {
                if previous.is_empty() {
                    state.previous_route_id = None;
                }
            }
        }
        CapturedNavigationEvent::Action(action) => {
            if !is_valid_action_kind(&action.kind) {
                action.kind = if action.from_label.is_some() {
                    "route_change".to_string()
                } else {
                    "initial".to_string()
                };
            }
            if let Some(from_label) = &action.from_label {
                let cleaned = clean_text(from_label, secrets, MAX_NAVIGATION_LABEL_CHARS, reveal);
                action.from_label = if cleaned.is_empty() {
                    Some("Unknown route".to_string())
                } else {
                    Some(cleaned)
                };
            }
            if let Some(from_path) = &action.from_path {
                let cleaned = clean_text(from_path, secrets, MAX_NAVIGATION_PATH_CHARS, reveal);
                action.from_path = if cleaned.is_empty() {
                    None
                } else {
                    Some(cleaned)
                };
            }
            let to_label = clean_text(
                &action.to_label,
                secrets,
                MAX_NAVIGATION_LABEL_CHARS,
                reveal,
            );
            action.to_label = if to_label.is_empty() {
                "Unnamed route".to_string()
            } else {
                to_label
            };
            if let Some(to_path) = &action.to_path {
                let cleaned = clean_text(to_path, secrets, MAX_NAVIGATION_PATH_CHARS, reveal);
                action.to_path = if cleaned.is_empty() {
                    None
                } else {
                    Some(cleaned)
                };
            }
            action.stack_depth = action
                .stack_depth
                .map(|depth| depth.min(MAX_NAVIGATION_STACK_DEPTH));
        }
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

fn apply_integration(
    tx: &rusqlite::Transaction<'_>,
    integration: &CapturedNavigationIntegration,
) -> Result<(), rusqlite::Error> {
    tx.execute(
        "INSERT INTO navigation_integrations (
            session_id, provider, hierarchy, stack, tabs, params, updated_at_ms
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(session_id) DO UPDATE SET
            provider = excluded.provider,
            hierarchy = excluded.hierarchy,
            stack = excluded.stack,
            tabs = excluded.tabs,
            params = excluded.params,
            updated_at_ms = excluded.updated_at_ms",
        params![
            integration.session_id,
            integration.provider,
            i64::from(integration.hierarchy),
            i64::from(integration.stack),
            i64::from(integration.tabs),
            i64::from(integration.params),
            integration.received_at_ms.max(1) as i64,
        ],
    )?;
    Ok(())
}

fn trim_nodes(
    nodes: &[CapturedNavigationNode],
    current_route_id: &str,
    max_nodes: usize,
) -> Vec<CapturedNavigationNode> {
    if nodes.len() <= max_nodes {
        return nodes.to_vec();
    }
    let by_id: std::collections::HashMap<&str, usize> = nodes
        .iter()
        .enumerate()
        .map(|(index, node)| (node.node_id.as_str(), index))
        .collect();
    let chain_for = |index: usize| -> Vec<usize> {
        let mut chain = Vec::new();
        let mut cursor = Some(index);
        let mut guard = 0;
        while let Some(current_index) = cursor {
            chain.push(current_index);
            guard += 1;
            if guard > 64 {
                break;
            }
            cursor = nodes[current_index]
                .parent_id
                .as_deref()
                .and_then(|parent| by_id.get(parent).copied());
        }
        chain.reverse();
        chain
    };
    let mut keep = std::collections::HashSet::new();
    let mut count = 0usize;
    let add_chain =
        |index: usize, keep: &mut std::collections::HashSet<usize>, count: &mut usize| {
            let chain = chain_for(index);
            let additions = chain.iter().filter(|item| !keep.contains(item)).count();
            for item in chain {
                if keep.insert(item) {
                    *count += 1;
                }
            }
            let _ = additions;
        };
    if let Some(current_index) = nodes
        .iter()
        .position(|node| node.node_id == current_route_id)
    {
        add_chain(current_index, &mut keep, &mut count);
    }
    for (index, node) in nodes.iter().enumerate() {
        if !node.active || keep.contains(&index) {
            continue;
        }
        let chain = chain_for(index);
        let additions = chain.iter().filter(|item| !keep.contains(item)).count();
        if count + additions <= max_nodes {
            add_chain(index, &mut keep, &mut count);
        }
    }
    for index in 0..nodes.len() {
        if keep.contains(&index) {
            continue;
        }
        let chain = chain_for(index);
        let additions = chain.iter().filter(|item| !keep.contains(item)).count();
        if count + additions <= max_nodes {
            add_chain(index, &mut keep, &mut count);
        }
    }
    nodes
        .iter()
        .enumerate()
        .filter(|(index, _)| keep.contains(index))
        .map(|(_, node)| node.clone())
        .collect()
}

fn apply_state(
    tx: &rusqlite::Transaction<'_>,
    config: &StorageConfig,
    state: &CapturedNavigationState,
) -> Result<(), rusqlite::Error> {
    let mut nodes = trim_nodes(
        &state.nodes,
        &state.current_route_id,
        config.max_navigation_routes.max(1),
    );
    let routes_truncated = state.routes_truncated || nodes.len() < state.nodes.len();
    if !nodes
        .iter()
        .any(|node| node.node_id == state.current_route_id)
    {
        nodes = state.nodes.clone();
    }
    let previous = state
        .previous_route_id
        .as_deref()
        .filter(|id| *id != state.current_route_id && nodes.iter().any(|node| node.node_id == *id));
    let updated_at_ms = state.received_at_ms.max(1) as i64;
    tx.execute(
        "INSERT INTO navigation_states (
            session_id, state_revision, current_route_id, previous_route_id,
            routes_truncated, captured_at_ms, updated_at_ms
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(session_id) DO UPDATE SET
            state_revision = excluded.state_revision,
            current_route_id = excluded.current_route_id,
            previous_route_id = excluded.previous_route_id,
            routes_truncated = excluded.routes_truncated,
            captured_at_ms = excluded.captured_at_ms,
            updated_at_ms = excluded.updated_at_ms",
        params![
            state.session_id,
            state.state_revision.min(i64::MAX as u64) as i64,
            state.current_route_id,
            previous,
            i64::from(routes_truncated),
            state.captured_at_ms.max(1).min(i64::MAX as u64) as i64,
            updated_at_ms,
        ],
    )?;
    tx.execute(
        "DELETE FROM navigation_nodes WHERE session_id = ?1",
        params![state.session_id],
    )?;
    for (ordinal, node) in nodes.iter().enumerate() {
        let params_json = node
            .params
            .as_ref()
            .map(|value| serde_json::to_string(value).unwrap_or_else(|_| "null".to_string()))
            .unwrap_or_else(|| "null".to_string());
        tx.execute(
            "INSERT INTO navigation_nodes (
                session_id, node_id, parent_id, kind, navigator_type, name, path, depth,
                active, stack_index, tab_index, params_json, params_truncated,
                ordinal, updated_at_ms
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
            params![
                state.session_id,
                node.node_id,
                node.parent_id,
                node.kind,
                node.navigator_type,
                node.name,
                node.path,
                i64::from(node.depth),
                i64::from(node.active),
                node.stack_index.map(i64::from),
                node.tab_index.map(i64::from),
                params_json,
                i64::from(node.params_truncated),
                ordinal as i64,
                updated_at_ms,
            ],
        )?;
    }
    Ok(())
}

fn prune_history(
    tx: &rusqlite::Transaction<'_>,
    session_id: &str,
    max_history: usize,
) -> Result<(), rusqlite::Error> {
    let count: i64 = tx.query_row(
        "SELECT COUNT(*) FROM navigation_history WHERE session_id = ?1",
        params![session_id],
        |row| row.get(0),
    )?;
    let excess = (count.max(0) as usize).saturating_sub(max_history);
    if excess == 0 {
        return Ok(());
    }
    tx.execute(
        "DELETE FROM navigation_history WHERE rowid IN (
            SELECT rowid FROM navigation_history
            WHERE session_id = ?1
            ORDER BY timestamp_ms ASC, received_at_ms ASC, rowid ASC
            LIMIT ?2
        )",
        params![session_id, excess as i64],
    )?;
    Ok(())
}

fn apply_action(
    tx: &rusqlite::Transaction<'_>,
    config: &StorageConfig,
    action: &CapturedNavigationAction,
) -> Result<(), rusqlite::Error> {
    tx.execute(
        "INSERT INTO navigation_history (
            session_id, event_id, kind, from_label, from_path, to_label, to_path,
            to_route_id, stack_depth, timestamp_ms, received_at_ms
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
         ON CONFLICT(session_id, event_id) DO NOTHING",
        params![
            action.session_id,
            action.event_id,
            action.kind,
            action.from_label,
            action.from_path,
            action.to_label,
            action.to_path,
            action.to_route_id,
            action.stack_depth.map(i64::from),
            action.action_timestamp_ms.max(1).min(i64::MAX as u64) as i64,
            action.received_at_ms.max(1).min(i64::MAX as u64) as i64,
        ],
    )?;
    prune_history(tx, &action.session_id, config.max_navigation_history.max(1))?;
    Ok(())
}

fn event_is_valid(event: &CapturedNavigationEvent) -> bool {
    match event {
        CapturedNavigationEvent::Integration(integration) => {
            !integration.session_id.is_empty()
                && integration.session_id.len() <= 64
                && is_valid_provider(&integration.provider)
        }
        CapturedNavigationEvent::State(state) => {
            !state.session_id.is_empty()
                && state.session_id.len() <= 64
                && is_valid_id(&state.current_route_id)
                && !state.nodes.is_empty()
                && state.nodes.len() <= MAX_NAVIGATION_NODES
                && state.nodes.iter().all(|node| is_valid_id(&node.node_id))
        }
        CapturedNavigationEvent::Action(action) => {
            !action.session_id.is_empty()
                && action.session_id.len() <= 64
                && is_valid_id(&action.action_id)
                && is_valid_id(&action.to_route_id)
                && is_valid_action_kind(&action.kind)
        }
    }
}

pub(crate) fn apply_navigation_events(
    connection: &mut Connection,
    config: &StorageConfig,
    events: Vec<CapturedNavigationEvent>,
) -> Result<u64, rusqlite::Error> {
    let mut applied = 0u64;
    for event in events {
        if !event_is_valid(&event) {
            continue;
        }
        let transaction = connection.transaction()?;
        let result = match &event {
            CapturedNavigationEvent::Integration(integration) => {
                apply_integration(&transaction, integration)
            }
            CapturedNavigationEvent::State(state) => apply_state(&transaction, config, state),
            CapturedNavigationEvent::Action(action) => apply_action(&transaction, config, action),
        };
        if result.is_ok() {
            transaction.commit()?;
            applied += 1;
        }
    }
    Ok(applied)
}

pub(crate) fn get_navigation_integration(
    connection: &Connection,
    session_id: &str,
) -> Result<Option<NavigationIntegrationSummary>, StorageError> {
    if !session_exists(connection, session_id)? {
        return Err(StorageError::SessionNotFound);
    }
    connection
        .query_row(
            "SELECT i.session_id, i.provider, i.hierarchy, i.stack, i.tabs, i.params,
                    (SELECT COUNT(*) FROM navigation_nodes n WHERE n.session_id = i.session_id),
                    (SELECT COUNT(*) FROM navigation_history h WHERE h.session_id = i.session_id),
                    MAX(i.updated_at_ms, COALESCE(
                        (SELECT s.updated_at_ms FROM navigation_states s WHERE s.session_id = i.session_id),
                        0
                    ))
             FROM navigation_integrations i
             WHERE i.session_id = ?1",
            params![session_id],
            |row| {
                Ok(NavigationIntegrationSummary {
                    session_id: row.get(0)?,
                    provider: row.get(1)?,
                    hierarchy: row.get::<_, i64>(2)? != 0,
                    stack: row.get::<_, i64>(3)? != 0,
                    tabs: row.get::<_, i64>(4)? != 0,
                    params: row.get::<_, i64>(5)? != 0,
                    captured_nodes: row.get::<_, i64>(6)?.max(0) as u64,
                    captured_history: row.get::<_, i64>(7)?.max(0) as u64,
                    updated_at_ms: row.get::<_, i64>(8)?.max(0) as u64,
                })
            },
        )
        .optional()
        .map_err(|_| StorageError::ReadFailed)
}

pub(crate) fn get_navigation_state(
    connection: &Connection,
    session_id: &str,
) -> Result<Option<NavigationStateRecord>, StorageError> {
    if !session_exists(connection, session_id)? {
        return Err(StorageError::SessionNotFound);
    }
    let state_row = connection
        .query_row(
            "SELECT state_revision, current_route_id, previous_route_id, routes_truncated,
                    captured_at_ms, updated_at_ms
             FROM navigation_states WHERE session_id = ?1",
            params![session_id],
            |row| {
                Ok((
                    row.get::<_, i64>(0)?.max(0) as u64,
                    row.get::<_, String>(1)?,
                    row.get::<_, Option<String>>(2)?,
                    row.get::<_, i64>(3)? != 0,
                    row.get::<_, i64>(4)?.max(0) as u64,
                    row.get::<_, i64>(5)?.max(0) as u64,
                ))
            },
        )
        .optional()
        .map_err(|_| StorageError::ReadFailed)?;
    let Some((
        state_revision,
        current_route_id,
        previous_route_id,
        routes_truncated,
        captured_at_ms,
        updated_at_ms,
    )) = state_row
    else {
        return Ok(None);
    };
    let mut statement = connection
        .prepare(
            "SELECT node_id, parent_id, kind, navigator_type, name, path, depth, active,
                    stack_index, tab_index, params_json, params_truncated
             FROM navigation_nodes
             WHERE session_id = ?1
             ORDER BY ordinal ASC",
        )
        .map_err(|_| StorageError::ReadFailed)?;
    let rows = statement
        .query_map(params![session_id], |row| {
            let params_json: String = row.get(10)?;
            Ok(NavigationNodeRecord {
                session_id: session_id.to_string(),
                node_id: row.get(0)?,
                parent_id: row.get(1)?,
                kind: row.get(2)?,
                navigator_type: row.get(3)?,
                name: row.get(4)?,
                path: row.get(5)?,
                depth: row.get::<_, i64>(6)?.max(0) as u32,
                active: row.get::<_, i64>(7)? != 0,
                stack_index: row
                    .get::<_, Option<i64>>(8)?
                    .map(|value| value.max(0) as u32),
                tab_index: row
                    .get::<_, Option<i64>>(9)?
                    .map(|value| value.max(0) as u32),
                params: serde_json::from_str(&params_json).unwrap_or(JsonValue::Null),
                params_truncated: row.get::<_, i64>(11)? != 0,
            })
        })
        .map_err(|_| StorageError::ReadFailed)?;
    let mut nodes = Vec::new();
    for row in rows {
        nodes.push(row.map_err(|_| StorageError::ReadFailed)?);
    }
    Ok(Some(NavigationStateRecord {
        session_id: session_id.to_string(),
        state_revision,
        current_route_id,
        previous_route_id,
        routes_truncated,
        captured_at_ms,
        updated_at_ms,
        nodes,
    }))
}

pub(crate) fn list_navigation_history(
    connection: &Connection,
    session_id: &str,
    limit: Option<u32>,
    offset: Option<u32>,
) -> Result<Vec<NavigationHistoryEntry>, StorageError> {
    if !session_exists(connection, session_id)? {
        return Err(StorageError::SessionNotFound);
    }
    let limit = limit.unwrap_or(200).clamp(1, 200) as i64;
    let offset = offset.unwrap_or(0).min(10_000) as i64;
    let mut statement = connection
        .prepare(
            "SELECT event_id, kind, from_label, from_path, to_label, to_path, to_route_id,
                    stack_depth, timestamp_ms, received_at_ms
             FROM navigation_history
             WHERE session_id = ?1
             ORDER BY timestamp_ms DESC, received_at_ms DESC, rowid DESC
             LIMIT ?2 OFFSET ?3",
        )
        .map_err(|_| StorageError::ReadFailed)?;
    let rows = statement
        .query_map(params![session_id, limit, offset], |row| {
            Ok(NavigationHistoryEntry {
                session_id: session_id.to_string(),
                event_id: row.get(0)?,
                kind: row.get(1)?,
                from_label: row.get(2)?,
                from_path: row.get(3)?,
                to_label: row.get(4)?,
                to_path: row.get(5)?,
                to_route_id: row.get(6)?,
                stack_depth: row
                    .get::<_, Option<i64>>(7)?
                    .map(|value| value.max(0) as u32),
                timestamp_ms: row.get::<_, i64>(8)?.max(0) as u64,
                received_at_ms: row.get::<_, i64>(9)?.max(0) as u64,
            })
        })
        .map_err(|_| StorageError::ReadFailed)?;
    let mut result = Vec::new();
    for row in rows {
        result.push(row.map_err(|_| StorageError::ReadFailed)?);
    }
    Ok(result)
}
