//! Loopback-only WebSocket server for the ReactoCrown v1 protocol.
//!
//! Security posture for Sprint 02:
//! - binds 127.0.0.1 only (no LAN mode),
//! - requires the generated pairing credential in `control.hello`,
//! - rejects incompatible protocol versions, malformed or oversized frames,
//! - rate-limits handshake attempts and per-connection message bursts,
//! - bounds frame size, batch size, connection count and heartbeat stalls,
//! - never logs pairing credentials or payload contents.

use std::collections::{HashMap, VecDeque};
use std::net::{IpAddr, SocketAddr};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use axum::extract::ws::{CloseFrame, Message, WebSocket, WebSocketUpgrade};
use axum::extract::{ConnectInfo, State};
use axum::response::Response;
use axum::routing::get;
use axum::Router;
use futures_util::{SinkExt, StreamExt};
use reactocrown_core::{device_identity_key, now_ms, CommandExecutionInput, Core};
use reactocrown_protocol::{
    parse_client_message, AckPayload, Capability, CapturePolicyPayload, ClientMessage,
    CommandRequestPayload, CommandResponsePayload, QueryAction, QueryOperation,
    QueryRequestPayload, QueryResponsePayload, RejectionCode, ServerInfo, ServerMessage,
    StateEditResultPayload, StateResyncPayload, StorageOperation, StorageRequestPayload,
    StorageResponsePayload, WelcomePayload, DEFAULT_HEARTBEAT_INTERVAL_MS,
    DEFAULT_HEARTBEAT_TIMEOUT_MS, DEFAULT_MAX_QUEUE_EVENTS, MAX_EVENTS_PER_BATCH, MAX_FRAME_BYTES,
    MAX_WELCOME_FRAME_BYTES, PROTOCOL_VERSION,
};
use thiserror::Error;
use tokio::net::TcpListener;
use tokio::sync::{mpsc, oneshot};
use tokio_util::sync::CancellationToken;

pub const LOOPBACK_BIND_ADDRESS: &str = "127.0.0.1";
pub const DEFAULT_PORT: u16 = 9090;

#[derive(Debug, Clone)]
pub struct ServerConfig {
    pub port: u16,
    pub server_name: String,
    pub server_version: String,
    pub handshake_timeout: Duration,
    pub heartbeat_interval: Duration,
    pub heartbeat_timeout: Duration,
    pub max_connections: usize,
    pub handshake_rate_limit_max_failures: u32,
    pub handshake_rate_limit_window: Duration,
    pub max_messages_per_second: u32,
    pub send_timeout: Duration,
}

impl Default for ServerConfig {
    fn default() -> Self {
        Self {
            port: DEFAULT_PORT,
            server_name: "ReactoCrown".to_string(),
            server_version: env!("CARGO_PKG_VERSION").to_string(),
            handshake_timeout: Duration::from_secs(5),
            heartbeat_interval: Duration::from_millis(DEFAULT_HEARTBEAT_INTERVAL_MS),
            heartbeat_timeout: Duration::from_millis(DEFAULT_HEARTBEAT_TIMEOUT_MS),
            max_connections: reactocrown_protocol::MAX_CONNECTIONS,
            handshake_rate_limit_max_failures: 8,
            handshake_rate_limit_window: Duration::from_secs(10),
            max_messages_per_second: 300,
            send_timeout: Duration::from_secs(2),
        }
    }
}

impl ServerConfig {
    pub fn for_port(port: u16) -> Self {
        Self {
            port,
            ..Self::default()
        }
    }
}

#[derive(Debug, Error)]
pub enum ServerStartError {
    #[error("Port {port} is already in use.")]
    PortInUse { port: u16 },
    #[error("Could not bind the local server to 127.0.0.1:{port}.")]
    BindFailed { port: u16 },
}

impl ServerStartError {
    pub fn is_port_in_use(&self) -> bool {
        matches!(self, Self::PortInUse { .. })
    }
}

/// Sliding-window limiter for failed handshake attempts per IP address.
#[derive(Debug)]
pub struct HandshakeRateLimiter {
    max_failures: u32,
    window: Duration,
    failures: HashMap<IpAddr, VecDeque<Instant>>,
}

impl HandshakeRateLimiter {
    pub fn new(max_failures: u32, window: Duration) -> Self {
        Self {
            max_failures: max_failures.max(1),
            window,
            failures: HashMap::new(),
        }
    }

    fn prune(failures: &mut VecDeque<Instant>, now: Instant, window: Duration) {
        while let Some(front) = failures.front() {
            if now.saturating_duration_since(*front) >= window {
                failures.pop_front();
            } else {
                break;
            }
        }
    }

    /// Returns `Err(retry_after)` when the address is currently limited.
    pub fn check_at(&mut self, ip: IpAddr, now: Instant) -> Result<(), Duration> {
        let window = self.window;
        let failures = self.failures.entry(ip).or_default();
        Self::prune(failures, now, window);
        if failures.len() as u32 >= self.max_failures {
            let retry_after = failures
                .front()
                .map(|first| window.saturating_sub(now.saturating_duration_since(*first)))
                .unwrap_or(window);
            return Err(retry_after.max(Duration::from_millis(1)));
        }
        Ok(())
    }

    pub fn record_failure(&mut self, ip: IpAddr, now: Instant) {
        let window = self.window;
        let failures = self.failures.entry(ip).or_default();
        Self::prune(failures, now, window);
        failures.push_back(now);
    }

    pub fn record_success(&mut self, ip: IpAddr) {
        self.failures.remove(&ip);
    }

    pub fn failure_count(&mut self, ip: IpAddr, now: Instant) -> usize {
        let window = self.window;
        let failures = self.failures.entry(ip).or_default();
        Self::prune(failures, now, window);
        failures.len()
    }
}

#[derive(Debug)]
struct MessageRate {
    max_per_second: u32,
    window_start: Instant,
    count: u32,
}

impl MessageRate {
    fn new(max_per_second: u32) -> Self {
        Self {
            max_per_second: max_per_second.max(1),
            window_start: Instant::now(),
            count: 0,
        }
    }

    fn allow(&mut self, now: Instant) -> bool {
        if now.saturating_duration_since(self.window_start) >= Duration::from_secs(1) {
            self.window_start = now;
            self.count = 0;
        }
        if self.count >= self.max_per_second {
            return false;
        }
        self.count += 1;
        true
    }
}

struct ConnectionEntry {
    connection_id: String,
    cancel: CancellationToken,
    outbound: mpsc::Sender<ServerMessage>,
}

#[derive(Default)]
struct ConnectionRegistry {
    connections: Mutex<HashMap<String, ConnectionEntry>>,
}

impl ConnectionRegistry {
    fn insert(
        &self,
        session_id: String,
        connection_id: String,
        token: CancellationToken,
        outbound: mpsc::Sender<ServerMessage>,
    ) {
        let previous = self
            .connections
            .lock()
            .expect("connection registry lock")
            .insert(
                session_id,
                ConnectionEntry {
                    connection_id,
                    cancel: token,
                    outbound,
                },
            );
        if let Some(previous) = previous {
            // A resumed session takes ownership; the previous socket must not
            // clean up the new connection when it closes.
            previous.cancel.cancel();
        }
    }

    /// Removes the registry entry only if it still belongs to this connection.
    fn remove(&self, session_id: &str, connection_id: &str) -> bool {
        let mut connections = self.connections.lock().expect("connection registry lock");
        let owns_entry = connections
            .get(session_id)
            .is_some_and(|entry| entry.connection_id == connection_id);
        if owns_entry {
            connections.remove(session_id);
        }
        owns_entry
    }

    fn contains(&self, session_id: &str) -> bool {
        self.connections
            .lock()
            .expect("connection registry lock")
            .contains_key(session_id)
    }

    fn send(&self, session_id: &str, message: ServerMessage) -> bool {
        let sender = self
            .connections
            .lock()
            .expect("connection registry lock")
            .get(session_id)
            .map(|entry| entry.outbound.clone());
        sender
            .map(|sender| sender.try_send(message).is_ok())
            .unwrap_or(false)
    }

    fn disconnect(&self, session_id: &str) -> bool {
        let token = self
            .connections
            .lock()
            .expect("connection registry lock")
            .get(session_id)
            .map(|entry| entry.cancel.clone());
        if let Some(token) = token {
            token.cancel();
            true
        } else {
            false
        }
    }

    fn cancel_all(&self) {
        for entry in self
            .connections
            .lock()
            .expect("connection registry lock")
            .values()
        {
            entry.cancel.cancel();
        }
    }

    fn session_ids(&self) -> Vec<String> {
        self.connections
            .lock()
            .expect("connection registry lock")
            .keys()
            .cloned()
            .collect()
    }
}

const MAX_PENDING_STATE_ACTIONS: usize = 32;

struct PendingStateAction {
    session_id: String,
    reply: oneshot::Sender<StateEditResultPayload>,
}

#[derive(Default)]
struct PendingStateActions {
    actions: Mutex<HashMap<String, PendingStateAction>>,
}

impl PendingStateActions {
    fn insert(
        &self,
        request_id: String,
        session_id: String,
        reply: oneshot::Sender<StateEditResultPayload>,
    ) -> bool {
        let mut actions = self.actions.lock().expect("pending actions lock");
        if actions.len() >= MAX_PENDING_STATE_ACTIONS {
            return false;
        }
        actions.insert(request_id, PendingStateAction { session_id, reply });
        true
    }

    fn remove(&self, request_id: &str) -> Option<oneshot::Sender<StateEditResultPayload>> {
        self.actions
            .lock()
            .expect("pending actions lock")
            .remove(request_id)
            .map(|entry| entry.reply)
    }

    fn resolve(&self, payload: StateEditResultPayload) -> bool {
        let Some(reply) = self.remove(&payload.request_id) else {
            return false;
        };
        reply.send(payload).is_ok()
    }

    fn fail_session(&self, session_id: &str) {
        let mut actions = self.actions.lock().expect("pending actions lock");
        actions.retain(|_, entry| entry.session_id != session_id);
    }
}

const MAX_PENDING_STORAGE_REQUESTS: usize = 32;

struct PendingStorageRequest {
    session_id: String,
    provider_id: String,
    operation: StorageOperation,
    reply: oneshot::Sender<StorageResponsePayload>,
}

#[derive(Default)]
struct PendingStorageRequests {
    requests: Mutex<HashMap<String, PendingStorageRequest>>,
}

impl PendingStorageRequests {
    fn insert(
        &self,
        request_id: String,
        session_id: String,
        provider_id: String,
        operation: StorageOperation,
        reply: oneshot::Sender<StorageResponsePayload>,
    ) -> bool {
        let mut requests = self.requests.lock().expect("pending storage requests lock");
        if requests.len() >= MAX_PENDING_STORAGE_REQUESTS {
            return false;
        }
        requests.insert(
            request_id,
            PendingStorageRequest {
                session_id,
                provider_id,
                operation,
                reply,
            },
        );
        true
    }

    fn remove(&self, request_id: &str) -> Option<oneshot::Sender<StorageResponsePayload>> {
        self.requests
            .lock()
            .expect("pending storage requests lock")
            .remove(request_id)
            .map(|entry| entry.reply)
    }

    fn resolve(&self, payload: StorageResponsePayload) -> bool {
        let sender = {
            let mut requests = self.requests.lock().expect("pending storage requests lock");
            let Some(entry) = requests.get(&payload.request_id) else {
                return false;
            };
            if entry.provider_id != payload.provider_id || entry.operation != payload.operation {
                return false;
            }
            requests
                .remove(&payload.request_id)
                .map(|entry| entry.reply)
        };
        sender.is_some_and(|reply| reply.send(payload).is_ok())
    }

    fn fail_session(&self, session_id: &str) {
        let mut requests = self.requests.lock().expect("pending storage requests lock");
        requests.retain(|_, entry| entry.session_id != session_id);
    }
}

const MAX_PENDING_QUERY_REQUESTS: usize = 32;

struct PendingQueryRequest {
    session_id: String,
    operation: QueryOperation,
    query_id: Option<String>,
    mutation_id: Option<String>,
    action: Option<QueryAction>,
    reply: oneshot::Sender<QueryResponsePayload>,
}

#[derive(Default)]
struct PendingQueryRequests {
    requests: Mutex<HashMap<String, PendingQueryRequest>>,
}

impl PendingQueryRequests {
    fn insert(
        &self,
        request_id: String,
        session_id: String,
        payload: &QueryRequestPayload,
        reply: oneshot::Sender<QueryResponsePayload>,
    ) -> bool {
        let mut requests = self.requests.lock().expect("pending query requests lock");
        if requests.len() >= MAX_PENDING_QUERY_REQUESTS {
            return false;
        }
        requests.insert(
            request_id,
            PendingQueryRequest {
                session_id,
                operation: payload.operation,
                query_id: payload.query_id.clone(),
                mutation_id: payload.mutation_id.clone(),
                action: payload.action,
                reply,
            },
        );
        true
    }

    fn remove(&self, request_id: &str) -> Option<oneshot::Sender<QueryResponsePayload>> {
        self.requests
            .lock()
            .expect("pending query requests lock")
            .remove(request_id)
            .map(|entry| entry.reply)
    }

    fn resolve(&self, payload: &QueryResponsePayload) -> bool {
        let sender = {
            let mut requests = self.requests.lock().expect("pending query requests lock");
            let Some(entry) = requests.get(&payload.request_id) else {
                return false;
            };
            if entry.operation != payload.operation {
                return false;
            }
            match entry.operation {
                QueryOperation::Resync => {}
                QueryOperation::GetQuery => {
                    if payload.query_id != entry.query_id {
                        return false;
                    }
                }
                QueryOperation::GetMutation => {
                    if payload.mutation_id != entry.mutation_id {
                        return false;
                    }
                }
                QueryOperation::Action => {
                    if payload.query_id != entry.query_id || payload.action != entry.action {
                        return false;
                    }
                }
            }
            requests
                .remove(&payload.request_id)
                .map(|entry| entry.reply)
        };
        sender.is_some_and(|reply| reply.send(payload.clone()).is_ok())
    }

    fn fail_session(&self, session_id: &str) {
        let mut requests = self.requests.lock().expect("pending query requests lock");
        requests.retain(|_, entry| entry.session_id != session_id);
    }
}

const MAX_PENDING_COMMAND_REQUESTS: usize = 16;

struct PendingCommandRequest {
    session_id: String,
    command_id: String,
    command_name: String,
    params: serde_json::Value,
    started_at_ms: u64,
    reply: Option<oneshot::Sender<CommandResponsePayload>>,
}

#[derive(Default)]
struct PendingCommandRequests {
    requests: Mutex<HashMap<String, PendingCommandRequest>>,
}

impl PendingCommandRequests {
    #[allow(clippy::too_many_arguments)]
    fn insert(
        &self,
        request_id: String,
        session_id: String,
        command_id: String,
        command_name: String,
        params: serde_json::Value,
        started_at_ms: u64,
        reply: oneshot::Sender<CommandResponsePayload>,
    ) -> bool {
        let mut requests = self.requests.lock().expect("pending command requests lock");
        if requests.len() >= MAX_PENDING_COMMAND_REQUESTS {
            return false;
        }
        requests.insert(
            request_id,
            PendingCommandRequest {
                session_id,
                command_id,
                command_name,
                params,
                started_at_ms,
                reply: Some(reply),
            },
        );
        true
    }

    fn remove(&self, request_id: &str) -> Option<oneshot::Sender<CommandResponsePayload>> {
        self.requests
            .lock()
            .expect("pending command requests lock")
            .remove(request_id)
            .and_then(|entry| entry.reply)
    }

    fn resolve(&self, payload: &CommandResponsePayload, core: &Core) -> bool {
        let removed = {
            let mut requests = self.requests.lock().expect("pending command requests lock");
            match requests.get(&payload.request_id) {
                Some(entry) if entry.command_id == payload.command_id => {
                    requests.remove(&payload.request_id)
                }
                _ => None,
            }
        };
        let Some(mut entry) = removed else {
            return false;
        };
        let Some(reply) = entry.reply.take() else {
            return false;
        };
        let executed_at_ms = now_ms();
        let duration_ms = payload
            .duration_ms
            .or_else(|| Some(executed_at_ms.saturating_sub(entry.started_at_ms)));
        core.record_command_execution(CommandExecutionInput {
            session_id: entry.session_id,
            request_id: payload.request_id.clone(),
            command_id: entry.command_id,
            command_name: entry.command_name,
            params: entry.params,
            status: if payload.ok { "success" } else { "error" }.to_string(),
            result: payload.result.clone(),
            result_truncated: payload.result_truncated.unwrap_or(false),
            error: payload.error.clone(),
            duration_ms,
            started_at_ms: entry.started_at_ms,
            executed_at_ms,
        });
        reply.send(payload.clone()).is_ok()
    }

    fn fail_session(&self, session_id: &str, core: &Core) {
        let failed: Vec<(String, PendingCommandRequest)> = {
            let mut requests = self.requests.lock().expect("pending command requests lock");
            let ids: Vec<String> = requests
                .iter()
                .filter(|(_, entry)| entry.session_id == session_id)
                .map(|(id, _)| id.clone())
                .collect();
            ids.into_iter()
                .filter_map(|id| requests.remove(&id).map(|entry| (id, entry)))
                .collect()
        };
        let executed_at_ms = now_ms();
        for (request_id, entry) in failed {
            core.record_command_execution(CommandExecutionInput {
                session_id: entry.session_id,
                request_id,
                command_id: entry.command_id,
                command_name: entry.command_name,
                params: entry.params,
                status: "unknown".to_string(),
                result: None,
                result_truncated: false,
                error: Some(
                    "Device disconnected before a command result was received. Outcome unknown."
                        .to_string(),
                ),
                duration_ms: Some(executed_at_ms.saturating_sub(entry.started_at_ms)),
                started_at_ms: entry.started_at_ms,
                executed_at_ms,
            });
            drop(entry.reply);
        }
    }
}

struct AppState {
    core: Arc<Core>,
    config: Arc<ServerConfig>,
    connection_count: Arc<AtomicUsize>,
    rate_limiter: Arc<Mutex<HandshakeRateLimiter>>,
    registry: Arc<ConnectionRegistry>,
    pending_actions: Arc<PendingStateActions>,
    pending_storage: Arc<PendingStorageRequests>,
    pending_query: Arc<PendingQueryRequests>,
    pending_commands: Arc<PendingCommandRequests>,
    cancel: CancellationToken,
}

#[derive(Debug, Error, Clone, PartialEq, Eq)]
pub enum ServerActionError {
    #[error("Device is not connected.")]
    NotConnected,
    #[error("The request could not be sent to the device.")]
    SendFailed,
    #[error("The device did not answer in time.")]
    Timeout,
    #[error("The device response was lost.")]
    ResponseLost,
    #[error("The command is not registered by the connected application.")]
    CommandNotRegistered,
    #[error("The command request identifier was already pending.")]
    DuplicateRequest,
}

/// Control surface retained by the desktop runtime to disconnect one device
/// or stop the whole server.
#[derive(Clone)]
pub struct ServerControl {
    core: Arc<Core>,
    registry: Arc<ConnectionRegistry>,
    pending_actions: Arc<PendingStateActions>,
    pending_storage: Arc<PendingStorageRequests>,
    pending_query: Arc<PendingQueryRequests>,
    pending_commands: Arc<PendingCommandRequests>,
    cancel: CancellationToken,
}

impl ServerControl {
    pub fn disconnect_device(&self, session_id: &str) -> bool {
        self.registry.disconnect(session_id)
    }

    pub fn cancel(&self) {
        self.registry.cancel_all();
        self.cancel.cancel();
    }

    /// Sends the narrow capture policy to every connected session.
    /// Clients may only narrow their own capture.
    pub fn broadcast_capture_policy(&self, payload: CapturePolicyPayload) -> usize {
        let mut sent = 0usize;
        for session_id in self.registry.session_ids() {
            let message =
                ServerMessage::capture_policy(new_message_id("policy"), now_ms(), payload.clone());
            if self.registry.send(&session_id, message) {
                sent += 1;
            }
        }
        sent
    }

    /// Sends an allowlisted server-to-client state resync request. This is only
    /// a trigger; the SDK responds with a fresh bounded snapshot event.
    pub fn request_state_resync(
        &self,
        session_id: &str,
        store_id: Option<String>,
    ) -> Result<(), ServerActionError> {
        if !self.registry.contains(session_id) {
            return Err(ServerActionError::NotConnected);
        }
        let request_id = new_message_id("resync");
        let message = ServerMessage::state_resync(
            request_id.clone(),
            now_ms(),
            StateResyncPayload {
                request_id,
                store_id,
            },
        );
        if self.registry.send(session_id, message) {
            Ok(())
        } else {
            Err(ServerActionError::SendFailed)
        }
    }

    /// Sends a bounded state edit request to one connected session and waits
    /// for the SDK's correlated result. Never retries automatically.
    #[allow(clippy::too_many_arguments)]
    pub async fn request_state_edit(
        &self,
        session_id: &str,
        store_id: String,
        path: String,
        value: serde_json::Value,
        expected_revision: Option<u64>,
        timeout: Duration,
    ) -> Result<StateEditResultPayload, ServerActionError> {
        if !self.registry.contains(session_id) {
            return Err(ServerActionError::NotConnected);
        }
        let request_id = new_message_id("edit");
        let (reply, receiver) = oneshot::channel();
        if !self
            .pending_actions
            .insert(request_id.clone(), session_id.to_string(), reply)
        {
            return Err(ServerActionError::SendFailed);
        }
        let message = ServerMessage::state_edit(
            request_id.clone(),
            now_ms(),
            reactocrown_protocol::StateEditPayload {
                request_id: request_id.clone(),
                store_id,
                path,
                value,
                expected_revision,
            },
        );
        if !self.registry.send(session_id, message) {
            let _ = self.pending_actions.remove(&request_id);
            return Err(ServerActionError::NotConnected);
        }
        match tokio::time::timeout(timeout, receiver).await {
            Ok(Ok(result)) => Ok(result),
            Ok(Err(_)) => {
                let _ = self.pending_actions.remove(&request_id);
                Err(ServerActionError::ResponseLost)
            }
            Err(_) => {
                let _ = self.pending_actions.remove(&request_id);
                Err(ServerActionError::Timeout)
            }
        }
    }

    /// Sends one bounded storage request to a connected session and waits for
    /// the correlated response. Requests are never retried automatically.
    pub async fn request_storage(
        &self,
        session_id: &str,
        mut payload: StorageRequestPayload,
        timeout: Duration,
    ) -> Result<StorageResponsePayload, ServerActionError> {
        if !self.registry.contains(session_id) {
            return Err(ServerActionError::NotConnected);
        }
        let request_id = new_message_id("storage");
        payload.request_id = request_id.clone();
        let (reply, receiver) = oneshot::channel();
        if !self.pending_storage.insert(
            request_id.clone(),
            session_id.to_string(),
            payload.provider_id.clone(),
            payload.operation,
            reply,
        ) {
            return Err(ServerActionError::SendFailed);
        }
        let message = ServerMessage::storage_request(request_id.clone(), now_ms(), payload.clone());
        if !self.registry.send(session_id, message) {
            let _ = self.pending_storage.remove(&request_id);
            return Err(ServerActionError::NotConnected);
        }
        match tokio::time::timeout(timeout, receiver).await {
            Ok(Ok(result)) => Ok(result),
            Ok(Err(_)) => {
                let _ = self.pending_storage.remove(&request_id);
                Err(ServerActionError::ResponseLost)
            }
            Err(_) => {
                let _ = self.pending_storage.remove(&request_id);
                Err(ServerActionError::Timeout)
            }
        }
    }

    /// Sends one explicitly registered custom command to a connected session
    /// and waits for the correlated response. Requests are never retried; a
    /// timeout leaves the outcome unknown.
    pub async fn request_command(
        &self,
        session_id: &str,
        command_id: &str,
        command_name: &str,
        params: serde_json::Value,
        timeout: Duration,
    ) -> Result<CommandResponsePayload, ServerActionError> {
        if !self.registry.contains(session_id) {
            return Err(ServerActionError::NotConnected);
        }
        if !self.core.is_command_registered(session_id, command_id) {
            return Err(ServerActionError::CommandNotRegistered);
        }
        let request_id = new_message_id("cmd");
        let started_at_ms = now_ms();
        let (reply, receiver) = oneshot::channel();
        if !self.pending_commands.insert(
            request_id.clone(),
            session_id.to_string(),
            command_id.to_string(),
            command_name.to_string(),
            params.clone(),
            started_at_ms,
            reply,
        ) {
            return Err(ServerActionError::DuplicateRequest);
        }
        let message = ServerMessage::command_request(
            request_id.clone(),
            started_at_ms,
            CommandRequestPayload {
                request_id: request_id.clone(),
                command_id: command_id.to_string(),
                params: params.clone(),
            },
        );
        if !self.registry.send(session_id, message) {
            let _ = self.pending_commands.remove(&request_id);
            return Err(ServerActionError::NotConnected);
        }
        match tokio::time::timeout(timeout, receiver).await {
            Ok(Ok(result)) => Ok(result),
            Ok(Err(_)) => {
                let _ = self.pending_commands.remove(&request_id);
                Err(ServerActionError::ResponseLost)
            }
            Err(_) => {
                let _ = self.pending_commands.remove(&request_id);
                let executed_at_ms = now_ms();
                self.core.record_command_execution(CommandExecutionInput {
                    session_id: session_id.to_string(),
                    request_id,
                    command_id: command_id.to_string(),
                    command_name: command_name.to_string(),
                    params,
                    status: "timeout".to_string(),
                    result: None,
                    result_truncated: false,
                    error: Some(
                        "Command timed out. The application may or may not have executed it."
                            .to_string(),
                    ),
                    duration_ms: Some(executed_at_ms.saturating_sub(started_at_ms)),
                    started_at_ms,
                    executed_at_ms,
                });
                Err(ServerActionError::Timeout)
            }
        }
    }

    /// Sends one bounded query inspection request to a connected session and
    /// waits for the correlated response. Requests are never retried.
    pub async fn request_query(
        &self,
        session_id: &str,
        mut payload: QueryRequestPayload,
        timeout: Duration,
    ) -> Result<QueryResponsePayload, ServerActionError> {
        if !self.registry.contains(session_id) {
            return Err(ServerActionError::NotConnected);
        }
        let request_id = new_message_id("query");
        payload.request_id = request_id.clone();
        let (reply, receiver) = oneshot::channel();
        if !self
            .pending_query
            .insert(request_id.clone(), session_id.to_string(), &payload, reply)
        {
            return Err(ServerActionError::SendFailed);
        }
        let message = ServerMessage::query_request(request_id.clone(), now_ms(), payload.clone());
        if !self.registry.send(session_id, message) {
            let _ = self.pending_query.remove(&request_id);
            return Err(ServerActionError::NotConnected);
        }
        match tokio::time::timeout(timeout, receiver).await {
            Ok(Ok(result)) => Ok(result),
            Ok(Err(_)) => {
                let _ = self.pending_query.remove(&request_id);
                Err(ServerActionError::ResponseLost)
            }
            Err(_) => {
                let _ = self.pending_query.remove(&request_id);
                Err(ServerActionError::Timeout)
            }
        }
    }
}

pub struct ServerHandle {
    pub port: u16,
    pub local_addr: SocketAddr,
    control: ServerControl,
    join: tokio::task::JoinHandle<()>,
}

impl ServerHandle {
    pub fn address(&self) -> String {
        format!("ws://{LOOPBACK_BIND_ADDRESS}:{}", self.port)
    }

    pub fn control(&self) -> ServerControl {
        self.control.clone()
    }

    pub fn disconnect_device(&self, session_id: &str) -> bool {
        self.control.disconnect_device(session_id)
    }

    pub async fn shutdown(self) {
        self.control.cancel();
        let mut join = self.join;
        if tokio::time::timeout(Duration::from_secs(3), &mut join)
            .await
            .is_err()
        {
            join.abort();
        }
    }
}

pub async fn start_server(
    config: ServerConfig,
    core: Arc<Core>,
) -> Result<ServerHandle, ServerStartError> {
    let bind_address = format!("{LOOPBACK_BIND_ADDRESS}:{}", config.port);
    let listener = TcpListener::bind(&bind_address)
        .await
        .map_err(|error| match error.kind() {
            std::io::ErrorKind::AddrInUse => ServerStartError::PortInUse { port: config.port },
            _ => ServerStartError::BindFailed { port: config.port },
        })?;
    let local_addr = listener
        .local_addr()
        .map_err(|_| ServerStartError::BindFailed { port: config.port })?;
    let actual_port = local_addr.port();
    let cancel = CancellationToken::new();
    let registry = Arc::new(ConnectionRegistry::default());
    let pending_actions = Arc::new(PendingStateActions::default());
    let pending_storage = Arc::new(PendingStorageRequests::default());
    let pending_query = Arc::new(PendingQueryRequests::default());
    let pending_commands = Arc::new(PendingCommandRequests::default());
    let config = Arc::new(config);
    let state = Arc::new(AppState {
        core: core.clone(),
        rate_limiter: Arc::new(Mutex::new(HandshakeRateLimiter::new(
            config.handshake_rate_limit_max_failures,
            config.handshake_rate_limit_window,
        ))),
        config,
        connection_count: Arc::new(AtomicUsize::new(0)),
        registry: registry.clone(),
        pending_actions: pending_actions.clone(),
        pending_storage: pending_storage.clone(),
        pending_query: pending_query.clone(),
        pending_commands: pending_commands.clone(),
        cancel: cancel.clone(),
    });

    let app = Router::new()
        .route("/", get(ws_handler))
        .route("/ws", get(ws_handler))
        .with_state(state.clone());

    let shutdown_cancel = cancel.clone();
    let join = tokio::spawn(async move {
        let server = axum::serve(
            listener,
            app.into_make_service_with_connect_info::<SocketAddr>(),
        )
        .with_graceful_shutdown(async move {
            shutdown_cancel.cancelled().await;
        });
        let _ = server.await;
    });

    let control = ServerControl {
        core,
        registry,
        pending_actions,
        pending_storage,
        pending_query,
        pending_commands,
        cancel: cancel.clone(),
    };
    Ok(ServerHandle {
        port: actual_port,
        local_addr,
        control,
        join,
    })
}

async fn ws_handler(
    ws: WebSocketUpgrade,
    State(state): State<Arc<AppState>>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
) -> Response {
    ws.max_message_size(MAX_FRAME_BYTES)
        .max_frame_size(MAX_FRAME_BYTES)
        .on_upgrade(move |socket| handle_socket(socket, state, addr))
}

fn new_message_id(prefix: &str) -> String {
    format!("{prefix}-{}", uuid::Uuid::new_v4().simple())
}

struct SessionGuard {
    core: Arc<Core>,
    connection_count: Arc<AtomicUsize>,
    session_id: Option<String>,
    connection_id: String,
    registry: Arc<ConnectionRegistry>,
    pending_actions: Arc<PendingStateActions>,
    pending_storage: Arc<PendingStorageRequests>,
    pending_query: Arc<PendingQueryRequests>,
    pending_commands: Arc<PendingCommandRequests>,
}

impl Drop for SessionGuard {
    fn drop(&mut self) {
        if let Some(session_id) = &self.session_id {
            if self.registry.remove(session_id, &self.connection_id) {
                self.pending_actions.fail_session(session_id);
                self.pending_storage.fail_session(session_id);
                self.pending_query.fail_session(session_id);
                self.pending_commands.fail_session(session_id, &self.core);
                self.core.disconnect_session(session_id);
            }
        }
        self.connection_count.fetch_sub(1, Ordering::SeqCst);
    }
}

async fn send_server_message(
    sender: &mut futures_util::stream::SplitSink<WebSocket, Message>,
    timeout: Duration,
    message: &ServerMessage,
) -> bool {
    let Ok(payload) = message.to_json_string() else {
        return false;
    };
    matches!(
        tokio::time::timeout(timeout, sender.send(Message::Text(payload.into()))).await,
        Ok(Ok(()))
    )
}

async fn send_rejection(
    sender: &mut futures_util::stream::SplitSink<WebSocket, Message>,
    timeout: Duration,
    code: RejectionCode,
    message: &str,
    retry_after_ms: Option<u64>,
) -> bool {
    let rejection = ServerMessage::rejected(
        new_message_id("rej"),
        now_ms(),
        code,
        message,
        retry_after_ms,
    );
    let sent = send_server_message(sender, timeout, &rejection).await;
    let _ = tokio::time::timeout(
        timeout,
        sender.send(Message::Close(Some(CloseFrame {
            code: 1008,
            reason: "Handshake rejected".into(),
        }))),
    )
    .await;
    sent
}

async fn handle_socket(socket: WebSocket, state: Arc<AppState>, addr: SocketAddr) {
    let current = state.connection_count.fetch_add(1, Ordering::SeqCst);
    if current >= state.config.max_connections {
        state.connection_count.fetch_sub(1, Ordering::SeqCst);
        let (mut sender, _receiver) = socket.split();
        let _ = send_rejection(
            &mut sender,
            state.config.send_timeout,
            RejectionCode::ServerBusy,
            "Server has reached the maximum number of connections.",
            None,
        )
        .await;
        return;
    }

    let mut guard = SessionGuard {
        core: state.core.clone(),
        connection_count: state.connection_count.clone(),
        session_id: None,
        connection_id: new_message_id("conn"),
        registry: state.registry.clone(),
        pending_actions: state.pending_actions.clone(),
        pending_storage: state.pending_storage.clone(),
        pending_query: state.pending_query.clone(),
        pending_commands: state.pending_commands.clone(),
    };
    let ip = addr.ip();

    // Rate-limit before reading the credential so failures cannot be used to
    // brute force a pairing token.
    let rate_check = state
        .rate_limiter
        .lock()
        .expect("rate limiter lock")
        .check_at(ip, Instant::now());
    match rate_check {
        Ok(()) => {}
        Err(retry_after) => {
            state.core.begin_handshake();
            let retry_ms = u64::try_from(retry_after.as_millis()).unwrap_or(10_000);
            let message = "Too many handshake attempts. Try again later.";
            state
                .core
                .reject_handshake(RejectionCode::RateLimited, message);
            let (mut sender, _receiver) = socket.split();
            let _ = send_rejection(
                &mut sender,
                state.config.send_timeout,
                RejectionCode::RateLimited,
                message,
                Some(retry_ms),
            )
            .await;
            return;
        }
    }

    state.core.begin_handshake();
    let (mut sender, mut receiver) = socket.split();
    let timeout = state.config.send_timeout;

    let first_frame = tokio::time::timeout(state.config.handshake_timeout, receiver.next()).await;
    let hello_text = match first_frame {
        Err(_) => {
            let message = "Handshake timed out.";
            state
                .core
                .reject_handshake(RejectionCode::InvalidHandshake, message);
            state
                .rate_limiter
                .lock()
                .expect("rate limiter lock")
                .record_failure(ip, Instant::now());
            let _ = send_rejection(
                &mut sender,
                timeout,
                RejectionCode::InvalidHandshake,
                message,
                None,
            )
            .await;
            return;
        }
        Ok(None) => {
            state.core.clear_connecting();
            return;
        }
        Ok(Some(Err(_))) => {
            let message = "Handshake frame was invalid or too large.";
            state
                .core
                .reject_handshake(RejectionCode::Malformed, message);
            state
                .rate_limiter
                .lock()
                .expect("rate limiter lock")
                .record_failure(ip, Instant::now());
            let _ = send_rejection(
                &mut sender,
                timeout,
                RejectionCode::Malformed,
                message,
                None,
            )
            .await;
            return;
        }
        Ok(Some(Ok(Message::Text(text)))) => text.to_string(),
        Ok(Some(Ok(_))) => {
            let message = "Expected a JSON text handshake frame.";
            state
                .core
                .reject_handshake(RejectionCode::InvalidHandshake, message);
            state
                .rate_limiter
                .lock()
                .expect("rate limiter lock")
                .record_failure(ip, Instant::now());
            let _ = send_rejection(
                &mut sender,
                timeout,
                RejectionCode::InvalidHandshake,
                message,
                None,
            )
            .await;
            return;
        }
    };

    let hello = match parse_client_message(&hello_text) {
        Ok(ClientMessage::Hello { payload, .. }) => *payload,
        Ok(_) => {
            let message = "Expected control.hello as the first message.";
            state
                .core
                .reject_handshake(RejectionCode::InvalidHandshake, message);
            state
                .rate_limiter
                .lock()
                .expect("rate limiter lock")
                .record_failure(ip, Instant::now());
            let _ = send_rejection(
                &mut sender,
                timeout,
                RejectionCode::InvalidHandshake,
                message,
                None,
            )
            .await;
            return;
        }
        Err(error) => {
            let code = match error.rejection_code() {
                "unsupported_protocol" => RejectionCode::UnsupportedProtocol,
                "frame_too_large" => RejectionCode::FrameTooLarge,
                _ => RejectionCode::Malformed,
            };
            let message = error.rejection_message();
            state.core.reject_handshake(code, &message);
            state
                .rate_limiter
                .lock()
                .expect("rate limiter lock")
                .record_failure(ip, Instant::now());
            let _ = send_rejection(&mut sender, timeout, code, &message, None).await;
            return;
        }
    };

    state.core.set_connecting_metadata(&hello.client);
    if let Err(rejection) = state.core.authorize_pairing(&hello.pairing_token) {
        state
            .core
            .reject_handshake(rejection.code, &rejection.message);
        state
            .rate_limiter
            .lock()
            .expect("rate limiter lock")
            .record_failure(ip, Instant::now());
        let _ = send_rejection(
            &mut sender,
            timeout,
            rejection.code,
            &rejection.message,
            None,
        )
        .await;
        return;
    }
    if state
        .core
        .is_identity_revoked(&device_identity_key(&hello.client))
    {
        let message = "Device authorization was revoked. Re-authorize it in ReactoCrown.";
        state
            .core
            .reject_handshake(RejectionCode::Unauthorized, message);
        state
            .rate_limiter
            .lock()
            .expect("rate limiter lock")
            .record_failure(ip, Instant::now());
        let _ = send_rejection(
            &mut sender,
            timeout,
            RejectionCode::Unauthorized,
            message,
            None,
        )
        .await;
        return;
    }

    let lifecycle = tokio::select! {
        _ = state.cancel.cancelled() => return,
        lifecycle = state.core.lock_session_lifecycle() => lifecycle,
    };
    let (session_id, resumed, resume_token) = match state
        .core
        .register_connection(hello.client, hello.capabilities, hello.resume_token)
        .await
    {
        Ok(registered) => registered,
        Err(error) => {
            drop(lifecycle);
            let message = error.to_string();
            state
                .core
                .reject_handshake(RejectionCode::ServerBusy, &message);
            let _ = send_rejection(
                &mut sender,
                timeout,
                RejectionCode::ServerBusy,
                &message,
                None,
            )
            .await;
            return;
        }
    };
    state
        .rate_limiter
        .lock()
        .expect("rate limiter lock")
        .record_success(ip);

    let connection_cancel = CancellationToken::new();
    let (outbound_tx, mut outbound_rx) = mpsc::channel::<ServerMessage>(32);
    state.registry.insert(
        session_id.clone(),
        guard.connection_id.clone(),
        connection_cancel.clone(),
        outbound_tx,
    );
    guard.session_id = Some(session_id.clone());
    drop(lifecycle);

    let welcome = ServerMessage::welcome(
        new_message_id("welcome"),
        now_ms(),
        WelcomePayload {
            session_id: session_id.clone(),
            protocol_version: PROTOCOL_VERSION,
            server: ServerInfo {
                name: state.config.server_name.clone(),
                version: state.config.server_version.clone(),
            },
            heartbeat_interval_ms: u64::try_from(state.config.heartbeat_interval.as_millis())
                .unwrap_or(DEFAULT_HEARTBEAT_INTERVAL_MS),
            heartbeat_timeout_ms: u64::try_from(state.config.heartbeat_timeout.as_millis())
                .unwrap_or(DEFAULT_HEARTBEAT_TIMEOUT_MS),
            // Keep the welcome advertisement within the legacy v1 ceiling so
            // older strict CLIENTS still accept it; the server itself accepts
            // frames up to MAX_FRAME_BYTES.
            max_frame_bytes: MAX_WELCOME_FRAME_BYTES as u64,
            max_batch_events: MAX_EVENTS_PER_BATCH as u64,
            max_queue_events: DEFAULT_MAX_QUEUE_EVENTS as u64,
            resume: resumed,
            resume_token,
            capabilities: vec![Capability::Logs],
        },
    );
    if !send_server_message(&mut sender, timeout, &welcome).await {
        return;
    }
    let capture_policy = ServerMessage::capture_policy(
        new_message_id("policy"),
        now_ms(),
        state.core.capture_policy(),
    );
    if !send_server_message(&mut sender, timeout, &capture_policy).await {
        return;
    }

    let mut message_rate = MessageRate::new(state.config.max_messages_per_second);
    let mut last_activity = tokio::time::Instant::now();
    let heartbeat_timeout = state.config.heartbeat_timeout;
    let cancel = state.cancel.clone();

    loop {
        let deadline = last_activity + heartbeat_timeout;
        tokio::select! {
            _ = cancel.cancelled() => {
                let _ = tokio::time::timeout(
                    timeout,
                    sender.send(Message::Close(Some(CloseFrame {
                        code: 1001,
                        reason: "Server shutting down".into(),
                    }))),
                )
                .await;
                break;
            }
            _ = connection_cancel.cancelled() => {
                let _ = tokio::time::timeout(
                    timeout,
                    sender.send(Message::Close(Some(CloseFrame {
                        code: 1000,
                        reason: "Disconnected by ReactoCrown".into(),
                    }))),
                )
                .await;
                break;
            }
            outbound = outbound_rx.recv() => {
                match outbound {
                    Some(message) => {
                        if !send_server_message(&mut sender, timeout, &message).await {
                            break;
                        }
                    }
                    None => break,
                }
            }
            incoming = tokio::time::timeout_at(deadline, receiver.next()) => {
                match incoming {
                    Err(_) => {
                        let _ = tokio::time::timeout(
                            timeout,
                            sender.send(Message::Close(Some(CloseFrame {
                                code: 1001,
                                reason: "Heartbeat timeout".into(),
                            }))),
                        )
                        .await;
                        break;
                    }
                    Ok(None) => break,
                    Ok(Some(Err(_))) => break,
                    Ok(Some(Ok(message))) => {
                        last_activity = tokio::time::Instant::now();
                        match message {
                            Message::Text(text) => {
                                if !message_rate.allow(Instant::now()) {
                                    let message = "Client message rate limit exceeded.";
                                    let _ = send_rejection(
                                        &mut sender,
                                        timeout,
                                        RejectionCode::RateLimited,
                                        message,
                                        Some(1000),
                                    )
                                    .await;
                                    break;
                                }
                                state.core.touch_session(&session_id);
                                match parse_client_message(text.as_str()) {
                                    Ok(ClientMessage::Ping { id, payload, .. }) => {
                                        let pong = ServerMessage::pong(
                                            new_message_id("pong"),
                                            now_ms(),
                                            id,
                                            payload.nonce,
                                        );
                                        if !send_server_message(&mut sender, timeout, &pong).await {
                                            break;
                                        }
                                    }
                                    Ok(ClientMessage::EventBatch { id, payload, .. }) => {
                                        match state.core.handle_batch(&session_id, payload) {
                                            Ok(outcome) => {
                                                let ack = ServerMessage::ack(
                                                    new_message_id("ack"),
                                                    now_ms(),
                                                    AckPayload {
                                                        reference: id,
                                                        seq: outcome.seq,
                                                        accepted: outcome.accepted as u64,
                                                        rejected: outcome.rejected as u64,
                                                        duplicates: outcome.duplicates as u64,
                                                        dropped: outcome.dropped,
                                                    },
                                                );
                                                if !send_server_message(&mut sender, timeout, &ack).await {
                                                    break;
                                                }
                                            }
                                            Err(_) => {
                                                let message = "Session is no longer active.";
                                                let _ = send_rejection(
                                                    &mut sender,
                                                    timeout,
                                                    RejectionCode::InvalidHandshake,
                                                    message,
                                                    None,
                                                )
                                                .await;
                                                break;
                                            }
                                        }
                                    }
                                    Ok(ClientMessage::StateEditResult { payload, .. }) => {
                                        state.pending_actions.resolve(payload);
                                    }
                                    Ok(ClientMessage::StorageResponse { payload, .. }) => {
                                        state.pending_storage.resolve(payload);
                                    }
                                    Ok(ClientMessage::QueryResponse { payload, .. }) => {
                                        state.pending_query.resolve(payload.as_ref());
                                    }
                                    Ok(ClientMessage::CommandResponse { payload, .. }) => {
                                        state.pending_commands.resolve(payload.as_ref(), &state.core);
                                    }
                                    Ok(ClientMessage::Hello { .. }) => {
                                        let message = "Duplicate handshake rejected.";
                                        let _ = send_rejection(
                                            &mut sender,
                                            timeout,
                                            RejectionCode::InvalidHandshake,
                                            message,
                                            None,
                                        )
                                        .await;
                                        break;
                                    }
                                    Err(error) => {
                                        let code = match error.rejection_code() {
                                            "frame_too_large" => RejectionCode::FrameTooLarge,
                                            "unsupported_protocol" => RejectionCode::UnsupportedProtocol,
                                            _ => RejectionCode::Malformed,
                                        };
                                        let message = error.rejection_message();
                                        let _ = send_rejection(
                                            &mut sender,
                                            timeout,
                                            code,
                                            &message,
                                            None,
                                        )
                                        .await;
                                        break;
                                    }
                                }
                            }
                            Message::Binary(_) => {
                                let message = "Binary frames are not supported.";
                                let _ = send_rejection(
                                    &mut sender,
                                    timeout,
                                    RejectionCode::Malformed,
                                    message,
                                    None,
                                )
                                .await;
                                break;
                            }
                            Message::Ping(payload) => {
                                if !matches!(
                                    tokio::time::timeout(timeout, sender.send(Message::Pong(payload))).await,
                                    Ok(Ok(()))
                                ) {
                                    break;
                                }
                            }
                            Message::Pong(_) => {}
                            Message::Close(_) => break,
                        }
                    }
                }
            }
        }
    }

    drop(guard);
}

// Re-export protocol constants that desktop/UI layers reference.
pub use reactocrown_protocol::{
    DEFAULT_HEARTBEAT_INTERVAL_MS as HEARTBEAT_INTERVAL_MS,
    DEFAULT_HEARTBEAT_TIMEOUT_MS as HEARTBEAT_TIMEOUT_MS,
};
