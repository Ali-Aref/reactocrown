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
use reactocrown_core::{now_ms, Core};
use reactocrown_protocol::{
    parse_client_message, AckPayload, Capability, ClientMessage, RejectionCode, ServerInfo,
    ServerMessage, WelcomePayload, DEFAULT_HEARTBEAT_INTERVAL_MS, DEFAULT_HEARTBEAT_TIMEOUT_MS,
    DEFAULT_MAX_QUEUE_EVENTS, MAX_EVENTS_PER_BATCH, MAX_FRAME_BYTES, PROTOCOL_VERSION,
};
use thiserror::Error;
use tokio::net::TcpListener;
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

#[derive(Default)]
struct ConnectionRegistry {
    connections: Mutex<HashMap<String, CancellationToken>>,
}

impl ConnectionRegistry {
    fn insert(&self, session_id: String, token: CancellationToken) {
        self.connections
            .lock()
            .expect("connection registry lock")
            .insert(session_id, token);
    }

    fn remove(&self, session_id: &str) {
        self.connections
            .lock()
            .expect("connection registry lock")
            .remove(session_id);
    }

    fn disconnect(&self, session_id: &str) -> bool {
        let token = self
            .connections
            .lock()
            .expect("connection registry lock")
            .get(session_id)
            .cloned();
        if let Some(token) = token {
            token.cancel();
            true
        } else {
            false
        }
    }

    fn cancel_all(&self) {
        for token in self
            .connections
            .lock()
            .expect("connection registry lock")
            .values()
        {
            token.cancel();
        }
    }
}

struct AppState {
    core: Arc<Core>,
    config: Arc<ServerConfig>,
    connection_count: Arc<AtomicUsize>,
    rate_limiter: Arc<Mutex<HandshakeRateLimiter>>,
    registry: Arc<ConnectionRegistry>,
    cancel: CancellationToken,
}

/// Control surface retained by the desktop runtime to disconnect one device
/// or stop the whole server.
#[derive(Clone)]
pub struct ServerControl {
    registry: Arc<ConnectionRegistry>,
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
    let config = Arc::new(config);
    let state = Arc::new(AppState {
        core,
        rate_limiter: Arc::new(Mutex::new(HandshakeRateLimiter::new(
            config.handshake_rate_limit_max_failures,
            config.handshake_rate_limit_window,
        ))),
        config,
        connection_count: Arc::new(AtomicUsize::new(0)),
        registry: registry.clone(),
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
        registry,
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
    registry: Arc<ConnectionRegistry>,
}

impl Drop for SessionGuard {
    fn drop(&mut self) {
        if let Some(session_id) = &self.session_id {
            self.registry.remove(session_id);
            self.core.disconnect_session(session_id);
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
        registry: state.registry.clone(),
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

    state.core.set_connecting_client(hello.client.name.clone());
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

    let (session_id, _device, _) = match state
        .core
        .register_session(hello.client, hello.capabilities)
    {
        Ok(registered) => registered,
        Err(_) => {
            let message = "Server has reached the maximum number of connected devices.";
            state
                .core
                .reject_handshake(RejectionCode::ServerBusy, message);
            let _ = send_rejection(
                &mut sender,
                timeout,
                RejectionCode::ServerBusy,
                message,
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
    state
        .registry
        .insert(session_id.clone(), connection_cancel.clone());
    guard.session_id = Some(session_id.clone());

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
            max_frame_bytes: MAX_FRAME_BYTES as u64,
            max_batch_events: MAX_EVENTS_PER_BATCH as u64,
            max_queue_events: DEFAULT_MAX_QUEUE_EVENTS as u64,
            resume: false,
            capabilities: vec![Capability::Logs],
        },
    );
    if !send_server_message(&mut sender, timeout, &welcome).await {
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
