use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use reactocrown_core::{Core, CoreEvent, DeviceStatus};
use reactocrown_protocol::{
    parse_server_message, AckPayload, Capability, CapturePolicyPayload, ClientMessage,
    ClientMetadata, Event, EventBatchPayload, HelloPayload, LogEntryPayload, LogLevel, PingPayload,
    RejectionCode, ServerMessage, StateEditResultPayload, StateResyncPayload, MAX_FRAME_BYTES,
    PROTOCOL_VERSION,
};
use reactocrown_server::{
    start_server, ServerActionError, ServerConfig, ServerHandle, ServerStartError,
};
use tokio::net::TcpStream;
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{connect_async, MaybeTlsStream, WebSocketStream};

type Client = WebSocketStream<MaybeTlsStream<TcpStream>>;

fn fast_config(port: u16) -> ServerConfig {
    ServerConfig {
        port,
        handshake_timeout: Duration::from_millis(400),
        heartbeat_interval: Duration::from_millis(1000),
        heartbeat_timeout: Duration::from_millis(5000),
        ..ServerConfig::default()
    }
}

async fn start_with(config: ServerConfig, core: Arc<Core>) -> ServerHandle {
    start_server(config, core).await.expect("server starts")
}

async fn start(config: ServerConfig) -> (Arc<Core>, ServerHandle) {
    let core = Arc::new(Core::new());
    let handle = start_with(config, core.clone()).await;
    (core, handle)
}

async fn connect(port: u16) -> Client {
    let (socket, _) = connect_async(format!("ws://127.0.0.1:{port}/ws"))
        .await
        .expect("websocket connects");
    socket
}

fn hello_message(token: &str) -> ClientMessage {
    ClientMessage::Hello {
        v: PROTOCOL_VERSION,
        id: "hello-001".to_string(),
        timestamp: reactocrown_core::now_ms(),
        payload: Box::new(HelloPayload {
            protocol_version: 1,
            client: ClientMetadata {
                name: "@reactocrown/react-native".to_string(),
                version: "0.1.0".to_string(),
                platform: Some("android".to_string()),
                device_name: Some("Pixel 8".to_string()),
                device_id: Some("emulator-5554".to_string()),
                app_name: Some("ReactoCrown Playground".to_string()),
                app_version: Some("0.1.0".to_string()),
                os_version: Some("15".to_string()),
                runtime_version: Some("0.81.0".to_string()),
            },
            capabilities: vec![Capability::Logs],
            pairing_token: token.to_string(),
            resume_token: None,
        }),
    }
}

fn log_event(id: &str, message: &str) -> Event {
    Event::LogEntry {
        id: id.to_string(),
        timestamp: reactocrown_core::now_ms(),
        payload: LogEntryPayload {
            level: LogLevel::Info,
            message: message.to_string(),
            source: Some("test".to_string()),
            args: None,
            stack: None,
        },
    }
}

fn batch_message(id: &str, seq: u64, events: Vec<Event>, dropped: u64) -> ClientMessage {
    ClientMessage::EventBatch {
        v: PROTOCOL_VERSION,
        id: id.to_string(),
        timestamp: reactocrown_core::now_ms(),
        payload: EventBatchPayload {
            seq,
            dropped,
            events,
        },
    }
}

async fn send_json(client: &mut Client, message: &ClientMessage) {
    let text = message.to_json_string().expect("serialize client message");
    client
        .send(Message::Text(text.into()))
        .await
        .expect("send frame");
}

async fn recv_server_raw(client: &mut Client) -> ServerMessage {
    loop {
        let frame = tokio::time::timeout(Duration::from_secs(2), client.next())
            .await
            .expect("frame arrives before timeout")
            .expect("stream still open")
            .expect("frame is ok");
        if let Message::Text(text) = frame {
            return parse_server_message(text.as_str()).expect("server frame matches v1 schema");
        }
    }
}

async fn recv_server(client: &mut Client) -> ServerMessage {
    loop {
        let message = recv_server_raw(client).await;
        if !matches!(message, ServerMessage::CapturePolicy { .. }) {
            return message;
        }
    }
}

async fn expect_close(client: &mut Client) {
    let result = tokio::time::timeout(Duration::from_secs(3), async {
        loop {
            match client.next().await {
                None => return,
                Some(Err(_)) => return,
                Some(Ok(Message::Close(_))) => return,
                Some(Ok(_)) => continue,
            }
        }
    })
    .await;
    assert!(result.is_ok(), "expected connection close");
}

async fn wait_for<F>(mut predicate: F)
where
    F: FnMut() -> bool,
{
    let deadline = tokio::time::Instant::now() + Duration::from_secs(2);
    loop {
        if predicate() {
            return;
        }
        assert!(
            tokio::time::Instant::now() < deadline,
            "condition was not met before timeout"
        );
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
}

async fn handshake(port: u16, token: &str) -> (Client, String) {
    let mut client = connect(port).await;
    send_json(&mut client, &hello_message(token)).await;
    let welcome = recv_server_raw(&mut client).await;
    match welcome {
        ServerMessage::Welcome { payload, .. } => {
            assert_eq!(payload.protocol_version, 1);
            assert_eq!(payload.server.name, "ReactoCrown");
            assert!(!payload.resume);
            // Older strict v1 SDK builds only accept the legacy welcome range.
            assert!((1024..=1_048_576).contains(&payload.max_frame_bytes));
            let policy = recv_server_raw(&mut client).await;
            match policy {
                ServerMessage::CapturePolicy { payload, .. } => {
                    assert!((1024..=65_536).contains(&payload.max_payload_bytes));
                }
                other => panic!("expected capture policy, got {other:?}"),
            }
            (client, payload.session_id)
        }
        other => panic!("expected welcome, got {other:?}"),
    }
}

#[tokio::test]
async fn resumes_a_saved_session_after_server_restart_until_deleted() {
    use reactocrown_storage::{Storage, StorageConfig};

    let path = std::env::temp_dir().join(format!(
        "reactocrown-resume-{}.sqlite3",
        uuid::Uuid::new_v4()
    ));
    let storage = Storage::open(&path, StorageConfig::default()).expect("storage opens");
    let core = Arc::new(Core::with_storage(storage.clone()));
    let server = start_with(fast_config(0), core.clone()).await;
    let port = server.local_addr.port();
    let mut hello = hello_message(&core.pairing_info().token);
    let ClientMessage::Hello { payload, .. } = &mut hello else {
        unreachable!();
    };
    payload.resume_token = Some("new".to_string());
    let mut first = connect(port).await;
    send_json(&mut first, &hello).await;
    let ServerMessage::Welcome { payload, .. } = recv_server(&mut first).await else {
        panic!("expected initial welcome");
    };
    assert!(!payload.resume);
    let session_id = payload.session_id;
    let resume_token = payload.resume_token.expect("server issues a resume token");
    send_json(
        &mut first,
        &batch_message(
            "batch-first",
            1,
            vec![log_event("evt-first", "before reload")],
            0,
        ),
    )
    .await;
    assert!(matches!(
        recv_server(&mut first).await,
        ServerMessage::Ack { .. }
    ));
    drop(first);
    wait_for(|| !core.is_session_connected(&session_id)).await;
    server.shutdown().await;
    drop(core);
    drop(storage);

    let storage = Storage::open(&path, StorageConfig::default()).expect("storage reopens");
    // A new core has no previous in-memory devices or pairing credential.
    let core = Arc::new(Core::with_storage(storage.clone()));
    let server = start_with(fast_config(0), core.clone()).await;
    let port = server.local_addr.port();
    let mut hello = hello_message(&core.pairing_info().token);
    let ClientMessage::Hello { payload, .. } = &mut hello else {
        unreachable!();
    };
    payload.resume_token = Some(resume_token.clone());
    let mut second = connect(port).await;
    send_json(&mut second, &hello).await;
    let ServerMessage::Welcome { payload, .. } = recv_server(&mut second).await else {
        panic!("expected resumed welcome");
    };
    assert!(payload.resume);
    assert_eq!(payload.session_id, session_id);
    assert_eq!(payload.resume_token.as_deref(), Some(resume_token.as_str()));
    let mut duplicate = connect(port).await;
    send_json(&mut duplicate, &hello).await;
    let ServerMessage::Welcome { payload, .. } = recv_server(&mut duplicate).await else {
        panic!("expected resumed welcome for the replacement connection");
    };
    assert!(payload.resume);
    assert_eq!(payload.session_id, session_id);
    assert_eq!(payload.resume_token.as_deref(), Some(resume_token.as_str()));
    expect_close(&mut second).await;
    send_json(
        &mut duplicate,
        &batch_message(
            "batch-second",
            1,
            vec![log_event("evt-second", "after reload")],
            0,
        ),
    )
    .await;
    assert!(matches!(
        recv_server(&mut duplicate).await,
        ServerMessage::Ack { .. }
    ));
    let sessions = storage
        .list_sessions(10)
        .await
        .expect("list stored sessions");
    assert_eq!(sessions.len(), 1);
    assert_eq!(sessions[0].log_count, 2);

    drop(duplicate);
    wait_for(|| !core.is_session_connected(&session_id)).await;
    storage
        .delete_session(&session_id)
        .await
        .expect("delete captured session");
    let mut third = connect(port).await;
    send_json(&mut third, &hello).await;
    let ServerMessage::Welcome { payload, .. } = recv_server(&mut third).await else {
        panic!("expected fresh welcome after delete");
    };
    assert!(!payload.resume);
    assert_ne!(payload.session_id, session_id);
    assert_ne!(payload.resume_token.as_deref(), Some(resume_token.as_str()));
    let sessions = storage
        .list_sessions(10)
        .await
        .expect("list stored sessions");
    assert_eq!(sessions.len(), 1);
    assert_eq!(sessions[0].log_count, 0);
    server.shutdown().await;
    drop(core);
    drop(storage);
    std::fs::remove_file(&path).expect("remove test database");
}

#[tokio::test]
async fn handshake_batch_ack_dedupe_ping_and_disconnect() {
    let (core, handle) = start(fast_config(0)).await;
    let token = core.pairing_info().token;
    let mut events = core.subscribe();
    let (mut client, session_id) = handshake(handle.port, &token).await;
    assert!(session_id.starts_with("sess_"));
    assert_eq!(core.snapshot().connected_devices, 1);
    let device = core.snapshot().devices[0].clone();
    assert_eq!(device.name, "Pixel 8");
    assert_eq!(device.app_name.as_deref(), Some("ReactoCrown Playground"));
    assert_eq!(device.capabilities, vec![Capability::Logs]);

    send_json(
        &mut client,
        &batch_message(
            "batch-001",
            1,
            vec![log_event("evt-1", "hello from device")],
            0,
        ),
    )
    .await;
    let ack = recv_server(&mut client).await;
    match ack {
        ServerMessage::Ack { payload, .. } => {
            assert_eq!(
                payload,
                AckPayload {
                    reference: "batch-001".to_string(),
                    seq: 1,
                    accepted: 1,
                    rejected: 0,
                    duplicates: 0,
                    dropped: 0,
                }
            );
        }
        other => panic!("expected ack, got {other:?}"),
    }

    let received_log = tokio::time::timeout(Duration::from_secs(2), async {
        loop {
            match events.recv().await.expect("event channel open") {
                CoreEvent::Log(log) => return log,
                _ => continue,
            }
        }
    })
    .await
    .expect("log event broadcast");
    assert_eq!(received_log.message, "hello from device");
    assert_eq!(received_log.session_id, session_id);
    assert_eq!(received_log.device_name, "Pixel 8");

    // Duplicate event ID in a later batch is acknowledged but not stored twice.
    send_json(
        &mut client,
        &batch_message("batch-002", 2, vec![log_event("evt-1", "duplicate")], 3),
    )
    .await;
    match recv_server(&mut client).await {
        ServerMessage::Ack { payload, .. } => {
            assert_eq!(payload.accepted, 0);
            assert_eq!(payload.duplicates, 1);
            assert_eq!(payload.dropped, 3);
        }
        other => panic!("expected ack, got {other:?}"),
    }
    assert_eq!(core.snapshot().total_events, 1);
    assert_eq!(core.snapshot().total_dropped, 3);

    send_json(
        &mut client,
        &ClientMessage::Ping {
            v: PROTOCOL_VERSION,
            id: "ping-001".to_string(),
            timestamp: reactocrown_core::now_ms(),
            payload: PingPayload {
                nonce: Some("abc".to_string()),
            },
        },
    )
    .await;
    match recv_server(&mut client).await {
        ServerMessage::Pong { payload, .. } => {
            assert_eq!(payload.reference, "ping-001");
            assert_eq!(payload.nonce.as_deref(), Some("abc"));
        }
        other => panic!("expected pong, got {other:?}"),
    }

    client.close(None).await.expect("close client");
    wait_for(|| core.snapshot().connected_devices == 0).await;
    let snapshot = core.snapshot();
    assert_eq!(snapshot.devices[0].status, DeviceStatus::Disconnected);
    handle.shutdown().await;
}

#[tokio::test]
async fn unauthorized_handshake_is_rejected_without_leaking_token() {
    let (core, handle) = start(fast_config(0)).await;
    let token = core.pairing_info().token;
    let mut client = connect(handle.port).await;
    send_json(&mut client, &hello_message("rc_wrong_credential")).await;
    match recv_server(&mut client).await {
        ServerMessage::Rejected { payload, .. } => {
            assert_eq!(payload.code, RejectionCode::Unauthorized);
            assert!(!payload.message.contains(&token));
            assert!(payload.message.contains("rejected"));
        }
        other => panic!("expected rejection, got {other:?}"),
    }
    expect_close(&mut client).await;
    let snapshot = core.snapshot();
    assert_eq!(snapshot.connected_devices, 0);
    assert_eq!(snapshot.handshake_attempts, 1);
    assert_eq!(snapshot.handshake_failures, 1);
    assert_eq!(
        snapshot.last_failure.as_ref().map(|failure| failure.code),
        Some(RejectionCode::Unauthorized)
    );
    handle.shutdown().await;
}

#[tokio::test]
async fn expired_pairing_credential_is_rejected() {
    let core = Arc::new(Core::with_pairing_ttl(Duration::from_millis(30)));
    let handle = start_with(fast_config(0), core.clone()).await;
    let token = core.pairing_info().token;
    tokio::time::sleep(Duration::from_millis(60)).await;
    let mut client = connect(handle.port).await;
    send_json(&mut client, &hello_message(&token)).await;
    match recv_server(&mut client).await {
        ServerMessage::Rejected { payload, .. } => {
            assert_eq!(payload.code, RejectionCode::Unauthorized);
            assert!(payload.message.contains("expired"));
        }
        other => panic!("expected rejection, got {other:?}"),
    }
    expect_close(&mut client).await;
    handle.shutdown().await;
}

#[tokio::test]
async fn unsupported_protocol_version_is_rejected_clearly() {
    let (core, handle) = start(fast_config(0)).await;
    let token = core.pairing_info().token;
    let mut client = connect(handle.port).await;
    let mut hello = hello_message(&token);
    if let ClientMessage::Hello { payload, .. } = &mut hello {
        payload.protocol_version = 2;
    }
    send_json(&mut client, &hello).await;
    match recv_server(&mut client).await {
        ServerMessage::Rejected { payload, .. } => {
            assert_eq!(payload.code, RejectionCode::UnsupportedProtocol);
            assert!(payload.message.contains("version 2"));
        }
        other => panic!("expected rejection, got {other:?}"),
    }
    expect_close(&mut client).await;
    handle.shutdown().await;
}

#[tokio::test]
async fn malformed_messages_are_rejected_and_server_stays_healthy() {
    let (core, handle) = start(fast_config(0)).await;
    let token = core.pairing_info().token;

    let mut client = connect(handle.port).await;
    client
        .send(Message::Text("{not json".into()))
        .await
        .expect("send malformed");
    match recv_server(&mut client).await {
        ServerMessage::Rejected { payload, .. } => {
            assert_eq!(payload.code, RejectionCode::Malformed);
        }
        other => panic!("expected rejection, got {other:?}"),
    }
    expect_close(&mut client).await;

    // Malformed batch after a valid handshake is rejected and closes only that client.
    let (mut client, _) = handshake(handle.port, &token).await;
    client
        .send(Message::Text(
            r#"{"v":1,"type":"event.batch","id":"b1","timestamp":1,"payload":{"seq":1,"events":"nope"}}"#
                .into(),
        ))
        .await
        .expect("send bad batch");
    match recv_server(&mut client).await {
        ServerMessage::Rejected { payload, .. } => {
            assert_eq!(payload.code, RejectionCode::Malformed);
        }
        other => panic!("expected rejection, got {other:?}"),
    }
    expect_close(&mut client).await;

    let (mut healthy, _) = handshake(handle.port, &token).await;
    send_json(
        &mut healthy,
        &ClientMessage::Ping {
            v: PROTOCOL_VERSION,
            id: "ping-002".to_string(),
            timestamp: reactocrown_core::now_ms(),
            payload: PingPayload::default(),
        },
    )
    .await;
    assert!(matches!(
        recv_server(&mut healthy).await,
        ServerMessage::Pong { .. }
    ));
    handle.shutdown().await;
}

#[tokio::test]
async fn oversized_frames_are_dropped_and_server_survives() {
    let (core, handle) = start(fast_config(0)).await;
    let token = core.pairing_info().token;
    let mut client = connect(handle.port).await;
    let huge = "x".repeat(MAX_FRAME_BYTES + 4096);
    let _ = client.send(Message::Text(huge.into())).await;
    let result = tokio::time::timeout(Duration::from_secs(3), async {
        loop {
            match client.next().await {
                None => return,
                Some(Err(_)) => return,
                Some(Ok(Message::Close(_))) => return,
                Some(Ok(_)) => continue,
            }
        }
    })
    .await;
    assert!(result.is_ok(), "oversized connection should close");

    let (mut healthy, _) = handshake(handle.port, &token).await;
    send_json(
        &mut healthy,
        &ClientMessage::Ping {
            v: PROTOCOL_VERSION,
            id: "ping-003".to_string(),
            timestamp: reactocrown_core::now_ms(),
            payload: PingPayload::default(),
        },
    )
    .await;
    assert!(matches!(
        recv_server(&mut healthy).await,
        ServerMessage::Pong { .. }
    ));
    handle.shutdown().await;
}

#[tokio::test]
async fn repeated_handshake_failures_are_rate_limited() {
    let core = Arc::new(Core::new());
    let config = ServerConfig {
        port: 0,
        handshake_rate_limit_max_failures: 2,
        handshake_rate_limit_window: Duration::from_millis(400),
        ..fast_config(0)
    };
    let handle = start_with(config, core.clone()).await;
    let token = core.pairing_info().token;

    for attempt in 0..2 {
        let mut client = connect(handle.port).await;
        send_json(&mut client, &hello_message("rc_bad_token")).await;
        match recv_server(&mut client).await {
            ServerMessage::Rejected { payload, .. } => {
                assert_eq!(
                    payload.code,
                    RejectionCode::Unauthorized,
                    "attempt {attempt}"
                );
            }
            other => panic!("expected unauthorized, got {other:?}"),
        }
        expect_close(&mut client).await;
    }

    let mut limited = connect(handle.port).await;
    send_json(&mut limited, &hello_message(&token)).await;
    match recv_server(&mut limited).await {
        ServerMessage::Rejected { payload, .. } => {
            assert_eq!(payload.code, RejectionCode::RateLimited);
            assert!(payload.retry_after_ms.is_some_and(|ms| ms > 0));
        }
        other => panic!("expected rate limit rejection, got {other:?}"),
    }
    expect_close(&mut limited).await;

    tokio::time::sleep(Duration::from_millis(450)).await;
    let (mut allowed, _) = handshake(handle.port, &token).await;
    send_json(
        &mut allowed,
        &ClientMessage::Ping {
            v: PROTOCOL_VERSION,
            id: "ping-after-limit".to_string(),
            timestamp: reactocrown_core::now_ms(),
            payload: PingPayload::default(),
        },
    )
    .await;
    assert!(matches!(
        recv_server(&mut allowed).await,
        ServerMessage::Pong { .. }
    ));
    handle.shutdown().await;
}

#[tokio::test]
async fn handshake_timeout_is_enforced() {
    let core = Arc::new(Core::new());
    let config = ServerConfig {
        port: 0,
        handshake_timeout: Duration::from_millis(80),
        ..fast_config(0)
    };
    let handle = start_with(config, core.clone()).await;
    let mut client = connect(handle.port).await;
    match recv_server(&mut client).await {
        ServerMessage::Rejected { payload, .. } => {
            assert_eq!(payload.code, RejectionCode::InvalidHandshake);
            assert!(payload.message.contains("timed out"));
        }
        other => panic!("expected timeout rejection, got {other:?}"),
    }
    expect_close(&mut client).await;
    handle.shutdown().await;
}

#[tokio::test]
async fn duplicate_hello_after_handshake_is_rejected() {
    let (core, handle) = start(fast_config(0)).await;
    let token = core.pairing_info().token;
    let (mut client, _) = handshake(handle.port, &token).await;
    send_json(&mut client, &hello_message(&token)).await;
    match recv_server(&mut client).await {
        ServerMessage::Rejected { payload, .. } => {
            assert_eq!(payload.code, RejectionCode::InvalidHandshake);
        }
        other => panic!("expected rejection, got {other:?}"),
    }
    expect_close(&mut client).await;
    handle.shutdown().await;
}

#[tokio::test]
async fn connection_limit_rejects_extra_clients_without_hurting_existing() {
    let core = Arc::new(Core::new());
    let config = ServerConfig {
        port: 0,
        max_connections: 1,
        ..fast_config(0)
    };
    let handle = start_with(config, core.clone()).await;
    let token = core.pairing_info().token;
    let (mut first, _) = handshake(handle.port, &token).await;

    let mut second = connect(handle.port).await;
    send_json(&mut second, &hello_message(&token)).await;
    match recv_server(&mut second).await {
        ServerMessage::Rejected { payload, .. } => {
            assert_eq!(payload.code, RejectionCode::ServerBusy);
        }
        other => panic!("expected busy rejection, got {other:?}"),
    }
    expect_close(&mut second).await;

    send_json(
        &mut first,
        &ClientMessage::Ping {
            v: PROTOCOL_VERSION,
            id: "ping-first".to_string(),
            timestamp: reactocrown_core::now_ms(),
            payload: PingPayload::default(),
        },
    )
    .await;
    assert!(matches!(
        recv_server(&mut first).await,
        ServerMessage::Pong { .. }
    ));
    handle.shutdown().await;
}

#[tokio::test]
async fn per_connection_message_rate_is_limited() {
    let core = Arc::new(Core::new());
    let config = ServerConfig {
        port: 0,
        max_messages_per_second: 2,
        ..fast_config(0)
    };
    let handle = start_with(config, core.clone()).await;
    let token = core.pairing_info().token;
    let (mut client, _) = handshake(handle.port, &token).await;
    for index in 0..2 {
        send_json(
            &mut client,
            &ClientMessage::Ping {
                v: PROTOCOL_VERSION,
                id: format!("ping-{index}"),
                timestamp: reactocrown_core::now_ms(),
                payload: PingPayload::default(),
            },
        )
        .await;
        assert!(matches!(
            recv_server(&mut client).await,
            ServerMessage::Pong { .. }
        ));
    }
    send_json(
        &mut client,
        &ClientMessage::Ping {
            v: PROTOCOL_VERSION,
            id: "ping-over".to_string(),
            timestamp: reactocrown_core::now_ms(),
            payload: PingPayload::default(),
        },
    )
    .await;
    match recv_server(&mut client).await {
        ServerMessage::Rejected { payload, .. } => {
            assert_eq!(payload.code, RejectionCode::RateLimited);
        }
        other => panic!("expected rate limit, got {other:?}"),
    }
    expect_close(&mut client).await;
    handle.shutdown().await;
}

#[tokio::test]
async fn heartbeat_timeout_closes_silent_client() {
    let core = Arc::new(Core::new());
    let config = ServerConfig {
        port: 0,
        heartbeat_timeout: Duration::from_millis(2000),
        ..fast_config(0)
    };
    let handle = start_with(config, core.clone()).await;
    let token = core.pairing_info().token;
    let (mut client, _) = handshake(handle.port, &token).await;
    expect_close(&mut client).await;
    wait_for(|| core.snapshot().connected_devices == 0).await;
    handle.shutdown().await;
}

#[tokio::test]
async fn desktop_disconnect_closes_only_the_selected_session() {
    let (core, handle) = start(fast_config(0)).await;
    let token = core.pairing_info().token;
    let (mut first, first_id) = handshake(handle.port, &token).await;
    let (mut second, second_id) = handshake(handle.port, &token).await;
    assert_eq!(core.snapshot().connected_devices, 2);

    assert!(handle.disconnect_device(&first_id));
    expect_close(&mut first).await;
    wait_for(|| core.snapshot().connected_devices == 1).await;
    assert!(!handle.disconnect_device(&first_id));
    assert_eq!(
        core.snapshot()
            .devices
            .iter()
            .filter(|d| d.status == DeviceStatus::Connected)
            .count(),
        1
    );
    assert_eq!(
        core.snapshot()
            .devices
            .iter()
            .find(|d| d.session_id == second_id)
            .map(|d| d.status),
        Some(DeviceStatus::Connected)
    );

    send_json(
        &mut second,
        &ClientMessage::Ping {
            v: PROTOCOL_VERSION,
            id: "ping-second".to_string(),
            timestamp: reactocrown_core::now_ms(),
            payload: PingPayload::default(),
        },
    )
    .await;
    assert!(matches!(
        recv_server(&mut second).await,
        ServerMessage::Pong { .. }
    ));
    handle.shutdown().await;
}

#[tokio::test]
async fn graceful_shutdown_closes_connections_and_releases_port() {
    let core = Arc::new(Core::new());
    let handle = start_with(fast_config(0), core.clone()).await;
    let port = handle.port;
    let token = core.pairing_info().token;
    let (mut client, _) = handshake(port, &token).await;
    handle.shutdown().await;
    expect_close(&mut client).await;
    assert_eq!(core.snapshot().connected_devices, 0);

    let rebound = tokio::time::timeout(
        Duration::from_secs(2),
        tokio::net::TcpListener::bind(SocketAddr::from(([127, 0, 0, 1], port))),
    )
    .await
    .expect("rebind attempt completes");
    assert!(rebound.is_ok(), "port should be free after shutdown");
}

#[tokio::test]
async fn port_in_use_is_reported_as_a_structured_error() {
    let occupied = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind occupied port");
    let port = occupied.local_addr().expect("local addr").port();
    let core = Arc::new(Core::new());
    let error = start_server(fast_config(port), core.clone())
        .await
        .err()
        .expect("port conflict");
    assert!(matches!(error, ServerStartError::PortInUse { port: p } if p == port));
    assert!(error.is_port_in_use());
    drop(occupied);
    let handle = start_server(fast_config(port), core)
        .await
        .expect("port available after release");
    assert_eq!(handle.port, port);
    handle.shutdown().await;
}

#[tokio::test]
async fn root_path_is_supported_as_an_alias_for_ws() {
    let (core, handle) = start(fast_config(0)).await;
    let token = core.pairing_info().token;
    let (mut client, _) = connect_async(format!("ws://127.0.0.1:{}", handle.port))
        .await
        .expect("root path connects");
    send_json(&mut client, &hello_message(&token)).await;
    assert!(matches!(
        recv_server(&mut client).await,
        ServerMessage::Welcome { .. }
    ));
    handle.shutdown().await;
}

#[tokio::test]
async fn ten_concurrent_clients_can_handshake_send_and_disconnect_independently() {
    let (core, handle) = start(fast_config(0)).await;
    let token = core.pairing_info().token;
    let mut clients: Vec<(Client, String)> = Vec::new();
    for index in 0..10u16 {
        let mut client = connect(handle.port).await;
        let mut hello = hello_message(&token);
        if let ClientMessage::Hello { payload, .. } = &mut hello {
            payload.client.device_id = Some(format!("smoke-device-{index}"));
            payload.client.device_name = Some(format!("Synthetic Device {index}"));
            payload.client.app_name = Some(format!("Synthetic App {index}"));
        }
        send_json(&mut client, &hello).await;
        let session_id = match recv_server(&mut client).await {
            ServerMessage::Welcome { payload, .. } => payload.session_id,
            other => panic!("expected welcome, got {other:?}"),
        };
        send_json(
            &mut client,
            &batch_message(
                &format!("batch-{index}"),
                1,
                vec![log_event(
                    &format!("evt-{index}"),
                    &format!("synthetic event from client {index}"),
                )],
                0,
            ),
        )
        .await;
        match recv_server(&mut client).await {
            ServerMessage::Ack { payload, .. } => assert_eq!(payload.accepted, 1),
            other => panic!("expected ack, got {other:?}"),
        }
        clients.push((client, session_id));
    }

    let snapshot = core.snapshot();
    assert_eq!(snapshot.connected_devices, 10);
    assert_eq!(snapshot.total_events, 10);
    for (index, (_, session_id)) in clients.iter().enumerate() {
        let device = snapshot
            .devices
            .iter()
            .find(|device| &device.session_id == session_id)
            .expect("device recorded");
        assert_eq!(device.identity_key, format!("smoke-device-{index}"));
        assert_eq!(device.name, format!("Synthetic Device {index}"));
        assert_eq!(device.events_received, 1);
    }

    // Disconnect only one client; the remaining nine stay healthy.
    let first_session = clients[0].1.clone();
    assert!(handle.disconnect_device(&first_session));
    expect_close(&mut clients[0].0).await;
    wait_for(|| core.snapshot().connected_devices == 9).await;
    for (client, _) in clients.iter_mut().skip(1).take(2) {
        send_json(
            client,
            &ClientMessage::Ping {
                v: PROTOCOL_VERSION,
                id: format!("ping-{}", reactocrown_core::now_ms()),
                timestamp: reactocrown_core::now_ms(),
                payload: PingPayload::default(),
            },
        )
        .await;
        assert!(matches!(
            recv_server(client).await,
            ServerMessage::Pong { .. }
        ));
    }
    assert_eq!(core.snapshot().connected_devices, 9);
    handle.shutdown().await;
}

#[tokio::test]
async fn state_edit_and_resync_actions_round_trip_with_correlation_and_timeouts() {
    let (core, handle) = start(fast_config(0)).await;
    let token = core.pairing_info().token;
    let mut hello = hello_message(&token);
    if let ClientMessage::Hello { payload, .. } = &mut hello {
        payload.capabilities.push(Capability::State);
    }
    let mut client = connect(handle.port).await;
    send_json(&mut client, &hello).await;
    let session_id = match recv_server(&mut client).await {
        ServerMessage::Welcome { payload, .. } => payload.session_id,
        other => panic!("expected welcome, got {other:?}"),
    };
    assert!(core.session_has_capability(&session_id, Capability::State));
    let control = handle.control();

    // Correlated state edit request -> client result round trip.
    let request_control = control.clone();
    let request_session = session_id.clone();
    let request = tokio::spawn(async move {
        request_control
            .request_state_edit(
                &request_session,
                "profile-store".to_string(),
                "profile.displayName".to_string(),
                serde_json::json!("Edited Name"),
                Some(4),
                Duration::from_secs(2),
            )
            .await
    });
    let (message_id, request_id) = match recv_server(&mut client).await {
        ServerMessage::StateEdit { id, payload, .. } => {
            assert_eq!(payload.store_id, "profile-store");
            assert_eq!(payload.path, "profile.displayName");
            assert_eq!(payload.value, serde_json::json!("Edited Name"));
            assert_eq!(payload.expected_revision, Some(4));
            assert_eq!(payload.request_id, id);
            (id, payload.request_id)
        }
        other => panic!("expected state edit request, got {other:?}"),
    };
    let _ = message_id;
    send_json(
        &mut client,
        &ClientMessage::StateEditResult {
            v: PROTOCOL_VERSION,
            id: "result-frame-1".to_string(),
            timestamp: reactocrown_core::now_ms(),
            payload: StateEditResultPayload {
                request_id,
                store_id: "profile-store".to_string(),
                path: "profile.displayName".to_string(),
                ok: true,
                error: None,
                revision: Some(5),
            },
        },
    )
    .await;
    let outcome = request.await.expect("task joined").expect("edit result");
    assert!(outcome.ok);
    assert_eq!(outcome.revision, Some(5));
    assert_eq!(outcome.store_id, "profile-store");

    // Resync is fire-and-forget with a bounded request payload.
    control
        .request_state_resync(&session_id, Some("profile-store".to_string()))
        .expect("resync sent");
    match recv_server(&mut client).await {
        ServerMessage::StateResync { id, payload, .. } => {
            assert_eq!(
                payload,
                StateResyncPayload {
                    request_id: id,
                    store_id: Some("profile-store".to_string()),
                }
            );
        }
        other => panic!("expected state resync, got {other:?}"),
    }

    // Disconnected/unknown sessions never receive requests.
    assert_eq!(
        control
            .request_state_resync("sess_missing", None)
            .unwrap_err(),
        ServerActionError::NotConnected
    );
    assert_eq!(
        control
            .request_state_edit(
                "sess_missing",
                "store".to_string(),
                "path".to_string(),
                serde_json::json!("x"),
                None,
                Duration::from_millis(50),
            )
            .await
            .unwrap_err(),
        ServerActionError::NotConnected
    );

    // A silent client times out cleanly and the connection stays usable.
    let timeout_control = control.clone();
    let timeout_session = session_id.clone();
    let timeout_request = tokio::spawn(async move {
        timeout_control
            .request_state_edit(
                &timeout_session,
                "profile-store".to_string(),
                "profile.displayName".to_string(),
                serde_json::json!("Ignored"),
                None,
                Duration::from_millis(80),
            )
            .await
    });
    match recv_server(&mut client).await {
        ServerMessage::StateEdit { payload, .. } => {
            assert_eq!(payload.value, serde_json::json!("Ignored"));
        }
        other => panic!("expected state edit request, got {other:?}"),
    }
    assert_eq!(
        timeout_request.await.expect("task joined").unwrap_err(),
        ServerActionError::Timeout
    );
    send_json(
        &mut client,
        &ClientMessage::Ping {
            v: PROTOCOL_VERSION,
            id: "ping-after-timeout".to_string(),
            timestamp: reactocrown_core::now_ms(),
            payload: PingPayload { nonce: None },
        },
    )
    .await;
    match recv_server(&mut client).await {
        ServerMessage::Pong { payload, .. } => {
            assert_eq!(payload.reference, "ping-after-timeout");
        }
        other => panic!("expected pong, got {other:?}"),
    }

    client.close(None).await.expect("close client");
    wait_for(|| core.snapshot().connected_devices == 0).await;
    handle.shutdown().await;
}

#[tokio::test]
async fn storage_requests_correlate_validate_mismatches_timeout_and_disconnect() {
    use reactocrown_protocol::{
        StorageKeyRow, StorageListPage, StorageOperation, StorageRequestPayload,
        StorageResponsePayload, StorageValueType,
    };
    let (core, handle) = start(fast_config(0)).await;
    let token = core.pairing_info().token;
    let mut hello = hello_message(&token);
    if let ClientMessage::Hello { payload, .. } = &mut hello {
        payload.capabilities.push(Capability::Storage);
    }
    let mut client = connect(handle.port).await;
    send_json(&mut client, &hello).await;
    let session_id = match recv_server(&mut client).await {
        ServerMessage::Welcome { payload, .. } => payload.session_id,
        other => panic!("expected welcome, got {other:?}"),
    };
    assert!(core.session_has_capability(&session_id, Capability::Storage));
    let control = handle.control();

    let request_control = control.clone();
    let request_session = session_id.clone();
    let request = tokio::spawn(async move {
        request_control
            .request_storage(
                &request_session,
                StorageRequestPayload {
                    request_id: String::new(),
                    provider_id: "playground-mmkv".to_string(),
                    operation: StorageOperation::List,
                    search: Some("playground".to_string()),
                    offset: Some(0),
                    limit: Some(25),
                    key: None,
                    value_type: None,
                    value: None,
                },
                Duration::from_secs(2),
            )
            .await
    });
    let request_id = match recv_server(&mut client).await {
        ServerMessage::StorageRequest { id, payload, .. } => {
            assert_eq!(payload.request_id, id);
            assert_eq!(payload.provider_id, "playground-mmkv");
            assert_eq!(payload.operation, StorageOperation::List);
            assert_eq!(payload.search.as_deref(), Some("playground"));
            assert_eq!(payload.limit, Some(25));
            payload.request_id
        }
        other => panic!("expected storage request, got {other:?}"),
    };

    let make_page = |provider_id: &str| StorageListPage {
        provider_id: provider_id.to_string(),
        keys: vec![StorageKeyRow {
            key: "playground.note".to_string(),
            value_type: StorageValueType::String,
            size_bytes: 7,
            preview: "updated".to_string(),
            truncated: false,
            unsupported_reason: None,
        }],
        total_keys: 1,
        matched_keys: 1,
        scanned_keys: 1,
        has_more: false,
        next_offset: None,
        keys_truncated: false,
        refreshed_at_ms: reactocrown_core::now_ms(),
    };

    // A response for the wrong provider is ignored; the request stays pending.
    send_json(
        &mut client,
        &ClientMessage::StorageResponse {
            v: PROTOCOL_VERSION,
            id: "storage-res-mismatch".to_string(),
            timestamp: reactocrown_core::now_ms(),
            payload: StorageResponsePayload {
                request_id: request_id.clone(),
                provider_id: "other-provider".to_string(),
                operation: StorageOperation::List,
                ok: true,
                error: None,
                list: Some(make_page("other-provider")),
                item: None,
                changed: None,
            },
        },
    )
    .await;

    send_json(
        &mut client,
        &ClientMessage::StorageResponse {
            v: PROTOCOL_VERSION,
            id: "storage-res-ok".to_string(),
            timestamp: reactocrown_core::now_ms(),
            payload: StorageResponsePayload {
                request_id,
                provider_id: "playground-mmkv".to_string(),
                operation: StorageOperation::List,
                ok: true,
                error: None,
                list: Some(make_page("playground-mmkv")),
                item: None,
                changed: None,
            },
        },
    )
    .await;
    let outcome = request.await.expect("task joined").expect("storage result");
    assert!(outcome.ok);
    assert_eq!(outcome.operation, StorageOperation::List);
    assert_eq!(
        outcome.list.expect("list page").keys[0].key,
        "playground.note"
    );

    // Unknown/disconnected sessions never receive requests.
    assert_eq!(
        control
            .request_storage(
                "sess_missing",
                StorageRequestPayload {
                    request_id: String::new(),
                    provider_id: "playground-mmkv".to_string(),
                    operation: StorageOperation::Clear,
                    search: None,
                    offset: None,
                    limit: None,
                    key: None,
                    value_type: None,
                    value: None,
                },
                Duration::from_millis(50),
            )
            .await
            .unwrap_err(),
        ServerActionError::NotConnected
    );

    // A silent client times out cleanly and remains usable.
    let timeout_control = control.clone();
    let timeout_session = session_id.clone();
    let timeout_request = tokio::spawn(async move {
        timeout_control
            .request_storage(
                &timeout_session,
                StorageRequestPayload {
                    request_id: String::new(),
                    provider_id: "playground-mmkv".to_string(),
                    operation: StorageOperation::Get,
                    search: None,
                    offset: None,
                    limit: None,
                    key: Some("playground.note".to_string()),
                    value_type: None,
                    value: None,
                },
                Duration::from_millis(80),
            )
            .await
    });
    match recv_server(&mut client).await {
        ServerMessage::StorageRequest { payload, .. } => {
            assert_eq!(payload.operation, StorageOperation::Get);
            assert_eq!(payload.key.as_deref(), Some("playground.note"));
        }
        other => panic!("expected storage get request, got {other:?}"),
    }
    assert_eq!(
        timeout_request.await.expect("task joined").unwrap_err(),
        ServerActionError::Timeout
    );
    send_json(
        &mut client,
        &ClientMessage::Ping {
            v: PROTOCOL_VERSION,
            id: "ping-after-storage-timeout".to_string(),
            timestamp: reactocrown_core::now_ms(),
            payload: PingPayload { nonce: None },
        },
    )
    .await;
    assert!(matches!(
        recv_server(&mut client).await,
        ServerMessage::Pong { .. }
    ));

    // Disconnecting fails any pending storage request rather than hanging.
    let pending_control = control.clone();
    let pending_session = session_id.clone();
    let pending_request = tokio::spawn(async move {
        pending_control
            .request_storage(
                &pending_session,
                StorageRequestPayload {
                    request_id: String::new(),
                    provider_id: "playground-mmkv".to_string(),
                    operation: StorageOperation::Clear,
                    search: None,
                    offset: None,
                    limit: None,
                    key: None,
                    value_type: None,
                    value: None,
                },
                Duration::from_secs(2),
            )
            .await
    });
    assert!(matches!(
        recv_server(&mut client).await,
        ServerMessage::StorageRequest { .. }
    ));
    client.close(None).await.expect("close client");
    assert_eq!(
        pending_request.await.expect("task joined").unwrap_err(),
        ServerActionError::ResponseLost
    );
    handle.shutdown().await;
}

#[tokio::test]
async fn query_requests_correlate_validate_mismatches_timeout_and_disconnect() {
    use reactocrown_protocol::{
        QueryAction, QueryOperation, QueryRequestPayload, QueryResponsePayload,
    };
    let (core, handle) = start(fast_config(0)).await;
    let token = core.pairing_info().token;
    let mut hello = hello_message(&token);
    if let ClientMessage::Hello { payload, .. } = &mut hello {
        payload.capabilities.push(Capability::Queries);
    }
    let mut client = connect(handle.port).await;
    send_json(&mut client, &hello).await;
    let session_id = match recv_server(&mut client).await {
        ServerMessage::Welcome { payload, .. } => payload.session_id,
        other => panic!("expected welcome, got {other:?}"),
    };
    assert!(core.session_has_capability(&session_id, Capability::Queries));
    let control = handle.control();

    let request_control = control.clone();
    let request_session = session_id.clone();
    let request = tokio::spawn(async move {
        request_control
            .request_query(
                &request_session,
                QueryRequestPayload {
                    request_id: String::new(),
                    operation: QueryOperation::Action,
                    query_id: Some("q_abc123".to_string()),
                    mutation_id: None,
                    action: Some(QueryAction::Refetch),
                },
                Duration::from_secs(2),
            )
            .await
    });
    let request_id = match recv_server(&mut client).await {
        ServerMessage::QueryRequest { id, payload, .. } => {
            assert_eq!(payload.request_id, id);
            assert_eq!(payload.operation, QueryOperation::Action);
            assert_eq!(payload.query_id.as_deref(), Some("q_abc123"));
            assert_eq!(payload.action, Some(QueryAction::Refetch));
            payload.request_id
        }
        other => panic!("expected query request, got {other:?}"),
    };

    // A response for the wrong target is ignored; the request stays pending.
    send_json(
        &mut client,
        &ClientMessage::QueryResponse {
            v: PROTOCOL_VERSION,
            id: "query-res-mismatch".to_string(),
            timestamp: reactocrown_core::now_ms(),
            payload: Box::new(QueryResponsePayload {
                request_id: request_id.clone(),
                operation: QueryOperation::Action,
                ok: true,
                error: None,
                query_id: Some("q_other".to_string()),
                mutation_id: None,
                action: Some(QueryAction::Refetch),
                query: None,
                mutation: None,
                changed: Some(true),
            }),
        },
    )
    .await;
    send_json(
        &mut client,
        &ClientMessage::QueryResponse {
            v: PROTOCOL_VERSION,
            id: "query-res-ok".to_string(),
            timestamp: reactocrown_core::now_ms(),
            payload: Box::new(QueryResponsePayload {
                request_id,
                operation: QueryOperation::Action,
                ok: true,
                error: None,
                query_id: Some("q_abc123".to_string()),
                mutation_id: None,
                action: Some(QueryAction::Refetch),
                query: None,
                mutation: None,
                changed: Some(true),
            }),
        },
    )
    .await;
    let outcome = request.await.expect("task joined").expect("query result");
    assert!(outcome.ok);
    assert_eq!(outcome.operation, QueryOperation::Action);
    assert_eq!(outcome.changed, Some(true));

    assert_eq!(
        control
            .request_query(
                "sess_missing",
                QueryRequestPayload {
                    request_id: String::new(),
                    operation: QueryOperation::Resync,
                    query_id: None,
                    mutation_id: None,
                    action: None,
                },
                Duration::from_millis(50),
            )
            .await
            .unwrap_err(),
        ServerActionError::NotConnected
    );

    let timeout_control = control.clone();
    let timeout_session = session_id.clone();
    let timeout_request = tokio::spawn(async move {
        timeout_control
            .request_query(
                &timeout_session,
                QueryRequestPayload {
                    request_id: String::new(),
                    operation: QueryOperation::GetQuery,
                    query_id: Some("q_timeout".to_string()),
                    mutation_id: None,
                    action: None,
                },
                Duration::from_millis(80),
            )
            .await
    });
    match recv_server(&mut client).await {
        ServerMessage::QueryRequest { payload, .. } => {
            assert_eq!(payload.operation, QueryOperation::GetQuery);
            assert_eq!(payload.query_id.as_deref(), Some("q_timeout"));
        }
        other => panic!("expected query get request, got {other:?}"),
    }
    assert_eq!(
        timeout_request.await.expect("task joined").unwrap_err(),
        ServerActionError::Timeout
    );
    send_json(
        &mut client,
        &ClientMessage::Ping {
            v: PROTOCOL_VERSION,
            id: "ping-after-query-timeout".to_string(),
            timestamp: reactocrown_core::now_ms(),
            payload: PingPayload { nonce: None },
        },
    )
    .await;
    assert!(matches!(
        recv_server(&mut client).await,
        ServerMessage::Pong { .. }
    ));

    // Disconnecting fails a pending query request instead of hanging.
    let pending_control = control.clone();
    let pending_session = session_id.clone();
    let pending_request = tokio::spawn(async move {
        pending_control
            .request_query(
                &pending_session,
                QueryRequestPayload {
                    request_id: String::new(),
                    operation: QueryOperation::Resync,
                    query_id: None,
                    mutation_id: None,
                    action: None,
                },
                Duration::from_secs(2),
            )
            .await
    });
    assert!(matches!(
        recv_server(&mut client).await,
        ServerMessage::QueryRequest { .. }
    ));
    client.close(None).await.expect("close client");
    assert_eq!(
        pending_request.await.expect("task joined").unwrap_err(),
        ServerActionError::ResponseLost
    );
    handle.shutdown().await;
}

#[tokio::test]
async fn command_requests_validate_registration_round_trip_timeout_and_disconnect() {
    use reactocrown_protocol::{
        CommandDescriptorPayload, CommandParameterPayload, CommandParameterType,
        CommandRegistryPayload, CommandResponsePayload,
    };
    let (core, handle) = start(fast_config(0)).await;
    let token = core.pairing_info().token;
    let mut hello = hello_message(&token);
    if let ClientMessage::Hello { payload, .. } = &mut hello {
        payload.capabilities.push(Capability::Commands);
    }
    let mut client = connect(handle.port).await;
    send_json(&mut client, &hello).await;
    let session_id = match recv_server(&mut client).await {
        ServerMessage::Welcome { payload, .. } => payload.session_id,
        other => panic!("expected welcome, got {other:?}"),
    };
    let control = handle.control();

    // Without a registry event the command is not authorized yet.
    assert_eq!(
        control
            .request_command(
                &session_id,
                "demo.echo",
                "Echo",
                serde_json::json!({ "value": "x" }),
                Duration::from_millis(50),
            )
            .await
            .unwrap_err(),
        ServerActionError::CommandNotRegistered
    );
    assert_eq!(
        control
            .request_command(
                "sess_missing",
                "demo.echo",
                "Echo",
                serde_json::json!({}),
                Duration::from_millis(50),
            )
            .await
            .unwrap_err(),
        ServerActionError::NotConnected
    );

    let registry = Event::CommandRegistry {
        id: "evt-cmd-reg-1".to_string(),
        timestamp: reactocrown_core::now_ms(),
        payload: CommandRegistryPayload {
            registry_revision: 1,
            captured_at_ms: reactocrown_core::now_ms(),
            truncated: false,
            commands: vec![CommandDescriptorPayload {
                id: "demo.echo".to_string(),
                name: "Echo".to_string(),
                description: "Synthetic command".to_string(),
                parameters: vec![CommandParameterPayload {
                    name: "value".to_string(),
                    label: "Value".to_string(),
                    parameter_type: CommandParameterType::String,
                    required: true,
                    description: None,
                    options: None,
                }],
                destructive: false,
                mutating: false,
                shortcut: None,
            }],
        },
    };
    send_json(
        &mut client,
        &batch_message("batch-cmd-reg", 1, vec![registry], 0),
    )
    .await;
    assert!(matches!(
        recv_server(&mut client).await,
        ServerMessage::Ack { .. }
    ));
    assert!(core.is_command_registered(&session_id, "demo.echo"));

    // Correlated round trip.
    let request_control = control.clone();
    let request_session = session_id.clone();
    let request = tokio::spawn(async move {
        request_control
            .request_command(
                &request_session,
                "demo.echo",
                "Echo",
                serde_json::json!({ "value": "hello" }),
                Duration::from_secs(2),
            )
            .await
    });
    let request_id = match recv_server(&mut client).await {
        ServerMessage::CommandRequest { id, payload, .. } => {
            assert_eq!(payload.request_id, id);
            assert_eq!(payload.command_id, "demo.echo");
            assert_eq!(payload.params["value"], "hello");
            payload.request_id
        }
        other => panic!("expected command request, got {other:?}"),
    };
    // A mismatched command id response is ignored; the request stays pending.
    send_json(
        &mut client,
        &ClientMessage::CommandResponse {
            v: PROTOCOL_VERSION,
            id: "cmd-res-mismatch".to_string(),
            timestamp: reactocrown_core::now_ms(),
            payload: Box::new(CommandResponsePayload {
                request_id: request_id.clone(),
                command_id: "demo.other".to_string(),
                ok: true,
                result: Some(serde_json::json!("ignored")),
                result_truncated: Some(false),
                error: None,
                duration_ms: Some(1),
            }),
        },
    )
    .await;
    send_json(
        &mut client,
        &ClientMessage::CommandResponse {
            v: PROTOCOL_VERSION,
            id: "cmd-res-ok".to_string(),
            timestamp: reactocrown_core::now_ms(),
            payload: Box::new(CommandResponsePayload {
                request_id,
                command_id: "demo.echo".to_string(),
                ok: true,
                result: Some(serde_json::json!({ "value": "hello" })),
                result_truncated: Some(false),
                error: None,
                duration_ms: Some(4),
            }),
        },
    )
    .await;
    let outcome = request
        .await
        .expect("task joined")
        .expect("command response");
    assert!(outcome.ok);
    assert_eq!(
        outcome.result,
        Some(serde_json::json!({ "value": "hello" }))
    );

    // Silent client times out; a late response is ignored after cleanup.
    let timeout_control = control.clone();
    let timeout_session = session_id.clone();
    let timeout_request = tokio::spawn(async move {
        timeout_control
            .request_command(
                &timeout_session,
                "demo.echo",
                "Echo",
                serde_json::json!({ "value": "slow" }),
                Duration::from_millis(80),
            )
            .await
    });
    let timeout_request_id = match recv_server(&mut client).await {
        ServerMessage::CommandRequest { payload, .. } => payload.request_id,
        other => panic!("expected command request, got {other:?}"),
    };
    assert_eq!(
        timeout_request.await.expect("task joined").unwrap_err(),
        ServerActionError::Timeout
    );
    send_json(
        &mut client,
        &ClientMessage::CommandResponse {
            v: PROTOCOL_VERSION,
            id: "cmd-res-late".to_string(),
            timestamp: reactocrown_core::now_ms(),
            payload: Box::new(CommandResponsePayload {
                request_id: timeout_request_id,
                command_id: "demo.echo".to_string(),
                ok: true,
                result: Some(serde_json::json!("late")),
                result_truncated: Some(false),
                error: None,
                duration_ms: Some(90),
            }),
        },
    )
    .await;
    send_json(
        &mut client,
        &ClientMessage::Ping {
            v: PROTOCOL_VERSION,
            id: "ping-after-cmd-timeout".to_string(),
            timestamp: reactocrown_core::now_ms(),
            payload: PingPayload { nonce: None },
        },
    )
    .await;
    assert!(matches!(
        recv_server(&mut client).await,
        ServerMessage::Pong { .. }
    ));

    // Disconnecting fails a pending command request instead of hanging.
    let pending_control = control.clone();
    let pending_session = session_id.clone();
    let pending_request = tokio::spawn(async move {
        pending_control
            .request_command(
                &pending_session,
                "demo.echo",
                "Echo",
                serde_json::json!({ "value": "pending" }),
                Duration::from_secs(2),
            )
            .await
    });
    assert!(matches!(
        recv_server(&mut client).await,
        ServerMessage::CommandRequest { .. }
    ));
    client.close(None).await.expect("close client");
    assert_eq!(
        pending_request.await.expect("task joined").unwrap_err(),
        ServerActionError::ResponseLost
    );
    handle.shutdown().await;
}

#[tokio::test]
async fn capture_policy_is_sent_after_welcome_and_broadcast_to_clients() {
    let (core, handle) = start(fast_config(0)).await;
    let token = core.pairing_info().token;
    let custom_policy = CapturePolicyPayload {
        max_message_chars: 2048,
        max_queue_events: 250,
        max_payload_bytes: 8192,
        excluded_endpoints: vec!["/v1/health".to_string()],
        allow_network_bodies: false,
    };
    core.set_capture_policy(custom_policy.clone());

    let mut client = connect(handle.port).await;
    send_json(&mut client, &hello_message(&token)).await;
    assert!(matches!(
        recv_server_raw(&mut client).await,
        ServerMessage::Welcome { .. }
    ));
    match recv_server_raw(&mut client).await {
        ServerMessage::CapturePolicy { payload, .. } => assert_eq!(payload, custom_policy),
        other => panic!("expected capture policy, got {other:?}"),
    }
    let encoded = ServerMessage::capture_policy("policy-1", 1, custom_policy.clone())
        .to_json_string()
        .expect("serialize");
    assert!(parse_server_message(&encoded).is_ok());

    let updated = CapturePolicyPayload {
        max_message_chars: 1024,
        ..custom_policy
    };
    assert_eq!(
        handle.control().broadcast_capture_policy(updated.clone()),
        1
    );
    match recv_server_raw(&mut client).await {
        ServerMessage::CapturePolicy { payload, .. } => assert_eq!(payload, updated),
        other => panic!("expected updated capture policy, got {other:?}"),
    }
    handle.shutdown().await;
}

#[tokio::test]
async fn revoked_device_identity_is_rejected_until_authorization_is_restored() {
    let (core, handle) = start(fast_config(0)).await;
    let token = core.pairing_info().token;
    let (client, session_id) = handshake(handle.port, &token).await;
    let revoked_sessions = core
        .revoke_identity("emulator-5554")
        .expect("revoke identity");
    assert_eq!(revoked_sessions, vec![session_id.clone()]);
    assert!(core.is_identity_revoked("emulator-5554"));
    handle.control().disconnect_device(&session_id);
    core.disconnect_session(&session_id);
    drop(client);

    let mut rejected = connect(handle.port).await;
    send_json(&mut rejected, &hello_message(&token)).await;
    match recv_server_raw(&mut rejected).await {
        ServerMessage::Rejected { payload, .. } => {
            assert_eq!(payload.code, RejectionCode::Unauthorized);
            assert!(payload.message.contains("revoked"));
        }
        other => panic!("expected unauthorized rejection, got {other:?}"),
    }

    core.restore_identity("emulator-5554");
    assert!(!core.is_identity_revoked("emulator-5554"));
    let mut restored = connect(handle.port).await;
    send_json(&mut restored, &hello_message(&token)).await;
    match recv_server_raw(&mut restored).await {
        ServerMessage::Welcome { .. } => {}
        other => panic!("expected welcome after restore, got {other:?}"),
    }
    handle.shutdown().await;
}
