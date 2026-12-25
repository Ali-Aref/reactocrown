use reactocrown_core::{now_ms, Core, RedactionPolicy};
use reactocrown_protocol::{
    Capability, ClientMetadata, Event, EventBatchPayload, HttpMethod, LogEntryPayload, LogLevel,
    NetworkBody, NetworkCompletePayload, NetworkStartPayload, NetworkTransport,
};
use reactocrown_storage::{LogQuery, PageDirection, SessionMetadata, Storage, StorageConfig};

fn metadata() -> ClientMetadata {
    ClientMetadata {
        name: "@reactocrown/react-native".to_string(),
        version: "0.1.0".to_string(),
        platform: Some("android".to_string()),
        device_name: Some("Pixel".to_string()),
        device_id: Some("core-settings-device".to_string()),
        app_name: Some("Core Settings".to_string()),
        app_version: Some("1.0.0".to_string()),
        os_version: Some("15".to_string()),
        runtime_version: None,
    }
}

fn seed_storage_session(storage: &Storage, session_id: &str) {
    storage.upsert_session(SessionMetadata {
        session_id: session_id.to_string(),
        client_name: "@reactocrown/react-native".to_string(),
        client_version: "0.1.0".to_string(),
        capabilities: vec!["logs".to_string(), "network".to_string()],
        app_name: Some("Core Settings".to_string()),
        app_version: Some("1.0.0".to_string()),
        platform: Some("android".to_string()),
        device_name: Some("Pixel".to_string()),
        device_id: Some("core-settings-device".to_string()),
        os_version: Some("15".to_string()),
        runtime_version: None,
        started_at_ms: now_ms(),
    });
}

#[tokio::test]
async fn storage_config_limits_are_applied_to_new_capture() {
    let storage = Storage::open_in_memory(StorageConfig::default()).expect("storage");
    let core = Core::with_storage(storage.clone());
    let config = StorageConfig {
        max_message_chars: 256,
        max_args_bytes: 1024,
        ..StorageConfig::default()
    };
    storage.update_config(config.clone()).await.expect("config");
    core.set_storage_config(config);
    let (session, _, _) = core
        .register_session(metadata(), vec![Capability::Logs, Capability::Network])
        .expect("register");
    seed_storage_session(&storage, &session);

    core.handle_batch(
        &session,
        EventBatchPayload {
            seq: 1,
            dropped: 0,
            events: vec![Event::LogEntry {
                id: "evt-long".to_string(),
                timestamp: now_ms(),
                payload: LogEntryPayload {
                    level: LogLevel::Info,
                    message: "x".repeat(1000),
                    source: None,
                    args: Some(vec![serde_json::json!({ "blob": "y".repeat(4000) })]),
                    stack: None,
                },
            }],
        },
    )
    .expect("batch");
    storage.flush().await.expect("flush");

    let detail = storage
        .get_log_detail(&session, "evt-long")
        .await
        .expect("detail")
        .expect("stored");
    assert!(detail.message_truncated);
    assert!(detail.message.chars().count() <= 256);
    assert!(detail.args_truncated);
    assert_eq!(
        detail.args,
        Some(serde_json::json!([serde_json::json!(
            "[Structured data truncated: exceeded 1024 bytes]"
        )]))
    );
}

#[tokio::test]
async fn redaction_policy_and_excluded_endpoints_apply_before_persistence() {
    let storage = Storage::open_in_memory(StorageConfig::default()).expect("storage");
    let core = Core::with_storage(storage.clone());
    core.set_redaction_policy(RedactionPolicy {
        fields: vec!["customerEmail".to_string()],
        headers: vec!["x-tenant-secret".to_string()],
        query_params: vec!["shareToken".to_string()],
        excluded_endpoints: vec!["/v1/health".to_string()],
        ..RedactionPolicy::default()
    });
    let (session, _, _) = core
        .register_session(metadata(), vec![Capability::Logs, Capability::Network])
        .expect("register");
    seed_storage_session(&storage, &session);

    let outcome = core
        .handle_batch(
            &session,
            EventBatchPayload {
                seq: 1,
                dropped: 0,
                events: vec![
                    Event::LogEntry {
                        id: "evt-private-log".to_string(),
                        timestamp: now_ms(),
                        payload: LogEntryPayload {
                            level: LogLevel::Info,
                            message: "email customerEmail=secret@example.test".to_string(),
                            source: None,
                            args: Some(vec![serde_json::json!({
                                "customerEmail": "secret@example.test",
                                "safe": "visible"
                            })]),
                            stack: None,
                        },
                    },
                    Event::NetworkStart {
                        id: "evt-health-start".to_string(),
                        timestamp: now_ms(),
                        payload: NetworkStartPayload {
                            request_id: "req-health".to_string(),
                            method: HttpMethod::Get,
                            url: "http://127.0.0.1:7070/v1/health".to_string(),
                            transport: NetworkTransport::Fetch,
                            request_headers: Some(std::collections::BTreeMap::from([(
                                "x-tenant-secret".to_string(),
                                "hidden".to_string(),
                            )])),
                            request_body: None,
                            request_body_omitted: None,
                            request_size_bytes: None,
                        },
                    },
                    Event::NetworkComplete {
                        id: "evt-health-complete".to_string(),
                        timestamp: now_ms() + 5,
                        payload: NetworkCompletePayload {
                            request_id: "req-health".to_string(),
                            status: 200,
                            status_text: Some("OK".to_string()),
                            duration_ms: 5,
                            response_headers: None,
                            response_body: Some(NetworkBody {
                                value: serde_json::json!({ "customerEmail": "secret@example.test" }),
                                bytes: Some(32),
                                truncated: None,
                            }),
                            response_body_omitted: None,
                            request_size_bytes: None,
                            response_size_bytes: Some(32),
                            timing: None,
                        },
                    },
                ],
            },
        )
        .expect("batch");
    assert_eq!(outcome.accepted, 1);
    assert_eq!(outcome.rejected, 2);
    storage.flush().await.expect("flush");

    let page = storage
        .query_logs(LogQuery {
            session_id: session.clone(),
            direction: PageDirection::Latest,
            cursor_id: None,
            limit: 10,
            level: None,
            source: None,
            search: None,
        })
        .await
        .expect("query logs");
    assert_eq!(page.rows.len(), 1);
    let detail = storage
        .get_log_detail(&session, "evt-private-log")
        .await
        .expect("detail")
        .expect("stored");
    let serialized = serde_json::to_string(&detail).expect("serialize");
    assert!(!serialized.contains("secret@example.test"));
    assert!(serialized.contains("visible"));
    assert!(serialized.contains("[redacted]"));

    let network = storage
        .query_network(reactocrown_storage::NetworkQuery {
            direction: Default::default(),
            session_id: session,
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
        .expect("network");
    assert!(network.rows.is_empty());
}

#[tokio::test]
async fn reveal_mode_persists_raw_values_but_masks_pairing_token_and_exports() {
    let storage = Storage::open_in_memory(StorageConfig::default()).expect("storage");
    let core = Core::with_storage(storage.clone());
    let config = StorageConfig {
        max_message_chars: 512,
        reveal_sensitive_values: true,
        ..StorageConfig::default()
    };
    storage.update_config(config.clone()).await.expect("config");
    core.set_storage_config(config);
    core.set_redaction_policy(RedactionPolicy {
        fields: vec!["customerEmail".to_string()],
        headers: vec!["x-tenant-secret".to_string()],
        query_params: vec!["shareToken".to_string()],
        excluded_endpoints: vec!["/v1/health".to_string()],
        reveal_sensitive_values: true,
    });
    let (session, _, _) = core
        .register_session(metadata(), vec![Capability::Logs, Capability::Network])
        .expect("register");
    seed_storage_session(&storage, &session);
    let pairing_token = core.pairing_info().token;

    let mut response_headers = std::collections::BTreeMap::new();
    response_headers.insert("set-cookie".to_string(), "session=raw-cookie".to_string());
    let outcome = core
        .handle_batch(
            &session,
            EventBatchPayload {
                seq: 1,
                dropped: 0,
                events: vec![
                    Event::LogEntry {
                        id: "evt-reveal-log".to_string(),
                        timestamp: now_ms(),
                        payload: LogEntryPayload {
                            level: LogLevel::Info,
                            message: format!(
                                "password=raw-password token={pairing_token} customerEmail=raw@example.test?shareToken=raw-share {}",
                                "x".repeat(600)
                            ),
                            source: None,
                            args: Some(vec![serde_json::json!({
                                "password": "raw-arg-password",
                                "customerEmail": "raw-arg-email",
                                "safe": "visible"
                            })]),
                            stack: None,
                        },
                    },
                    Event::NetworkStart {
                        id: "evt-reveal-net-start".to_string(),
                        timestamp: now_ms(),
                        payload: NetworkStartPayload {
                            request_id: "req-reveal".to_string(),
                            method: HttpMethod::Post,
                            url: format!(
                                "http://127.0.0.1:7070/v1/tasks?token=raw-query-token&shareToken=raw-share-token&pair={pairing_token}"
                            ),
                            transport: NetworkTransport::Fetch,
                            request_headers: Some(std::collections::BTreeMap::from([
                                ("authorization".to_string(), "Bearer raw-auth-header".to_string()),
                                ("x-tenant-secret".to_string(), "raw-custom-header".to_string()),
                                ("x-pair".to_string(), pairing_token.clone()),
                            ])),
                            request_body: Some(NetworkBody {
                                value: serde_json::json!({
                                    "password": "raw-body-password",
                                    "customerEmail": "raw-body-email",
                                    "pair": pairing_token,
                                }),
                                bytes: Some(64),
                                truncated: None,
                            }),
                            request_body_omitted: None,
                            request_size_bytes: Some(64),
                        },
                    },
                    Event::NetworkComplete {
                        id: "evt-reveal-net-complete".to_string(),
                        timestamp: now_ms() + 5,
                        payload: NetworkCompletePayload {
                            request_id: "req-reveal".to_string(),
                            status: 200,
                            status_text: Some("OK".to_string()),
                            duration_ms: 5,
                            response_headers: Some(response_headers),
                            response_body: Some(NetworkBody {
                                value: serde_json::json!({
                                    "token": "raw-response-token",
                                    "safe": "visible"
                                }),
                                bytes: Some(48),
                                truncated: None,
                            }),
                            response_body_omitted: None,
                            request_size_bytes: Some(64),
                            response_size_bytes: Some(48),
                            timing: None,
                        },
                    },
                ],
            },
        )
        .expect("batch");
    assert_eq!(outcome.accepted, 3);
    storage.flush().await.expect("flush");

    let detail = storage
        .get_log_detail(&session, "evt-reveal-log")
        .await
        .expect("detail")
        .expect("stored");
    assert!(detail.message_truncated);
    let log_json = serde_json::to_string(&detail).expect("serialize log");
    assert!(log_json.contains("raw-password"));
    assert!(log_json.contains("raw@example.test"));
    assert!(log_json.contains("raw-share"));
    assert!(log_json.contains("raw-arg-password"));
    assert!(log_json.contains("raw-arg-email"));
    assert!(!log_json.contains(&pairing_token));

    let network = storage
        .get_network_detail(&session, "req-reveal")
        .await
        .expect("network detail")
        .expect("stored network");
    let network_json = serde_json::to_string(&network).expect("serialize network");
    assert!(network_json.contains("raw-query-token"));
    assert!(network_json.contains("raw-share-token"));
    assert!(network_json.contains("raw-auth-header"));
    assert!(network_json.contains("raw-custom-header"));
    assert!(network_json.contains("raw-body-password"));
    assert!(network_json.contains("raw-body-email"));
    assert!(network_json.contains("raw-cookie"));
    assert!(network_json.contains("raw-response-token"));
    assert!(!network_json.contains(&pairing_token));

    // Exports remain sanitized even while reveal mode is active.
    let archive = storage
        .export_session_archive(&session, &[pairing_token.as_str()])
        .await
        .expect("archive");
    let archive_json = serde_json::to_string(&archive).expect("serialize archive");
    assert!(!archive_json.contains("raw-password"));
    assert!(!archive_json.contains("raw-query-token"));
    assert!(!archive_json.contains("raw-auth-header"));
    assert!(!archive_json.contains("raw-body-password"));
    assert!(!archive_json.contains("raw-cookie"));
    assert!(!archive_json.contains("raw-response-token"));
    assert!(!archive_json.contains(&pairing_token));
    assert!(archive_json.contains("[redacted]"));

    // Imports are always re-redacted into a historical session.
    let imported = storage
        .import_session_archive(archive, &[pairing_token.as_str()])
        .await
        .expect("import");
    source_import_check(&storage, &imported.session_id, &pairing_token).await;
}

async fn source_import_check(storage: &Storage, session_id: &str, pairing_token: &str) {
    let logs = storage
        .query_logs(LogQuery {
            session_id: session_id.to_string(),
            direction: PageDirection::Latest,
            cursor_id: None,
            limit: 10,
            level: None,
            source: None,
            search: None,
        })
        .await
        .expect("imported logs");
    let encoded = serde_json::to_string(&logs).expect("serialize imported");
    assert!(!encoded.contains("raw-password"));
    assert!(!encoded.contains(pairing_token));
}

#[tokio::test]
async fn clearing_disconnected_device_history_preserves_live_sessions() {
    let core = Core::new();
    let (first_session, _, _) = core
        .register_session(metadata(), vec![Capability::Logs])
        .expect("register first");
    core.disconnect_session(&first_session);
    let mut second_metadata = metadata();
    second_metadata.device_id = Some("core-settings-device-live".to_string());
    let (second_session, _, _) = core
        .register_session(second_metadata, vec![Capability::Logs])
        .expect("register second");
    assert_eq!(core.snapshot().devices.len(), 2);
    core.clear_disconnected_devices();
    let devices = core.snapshot().devices;
    assert_eq!(devices.len(), 1);
    assert_eq!(devices[0].session_id, second_session);
    assert!(core.is_session_connected(&second_session));
}

#[test]
fn redaction_policy_is_normalized_and_revoked_identities_are_bounded() {
    let core = Core::new();
    core.set_redaction_policy(RedactionPolicy {
        fields: vec![
            " customerEmail ".to_string(),
            "customerEmail".to_string(),
            "bad\nfield".to_string(),
            "x".repeat(100),
        ],
        headers: vec!["x-tenant-secret".to_string(), "x-tenant-secret".to_string()],
        query_params: vec!["shareToken".to_string()],
        excluded_endpoints: vec!["/v1/health".to_string(), "/v1/health".to_string()],
        reveal_sensitive_values: true,
    });
    let policy = core.redaction_policy();
    assert_eq!(policy.fields, vec!["customerEmail".to_string()]);
    assert_eq!(policy.headers, vec!["x-tenant-secret".to_string()]);
    assert_eq!(policy.query_params, vec!["shareToken".to_string()]);
    assert_eq!(policy.excluded_endpoints, vec!["/v1/health".to_string()]);
    assert!(policy.reveal_sensitive_values);

    for index in 0..reactocrown_core::MAX_REVOKED_IDENTITIES {
        core.revoke_identity(&format!("device-{index}"))
            .expect("revoke within bound");
    }
    assert_eq!(
        core.revoked_identities().len(),
        reactocrown_core::MAX_REVOKED_IDENTITIES
    );
    assert_eq!(
        core.revoke_identity("device-overflow").unwrap_err(),
        reactocrown_core::CoreError::RevocationLimitReached
    );
    assert!(core
        .revoke_identity("bad\nidentity")
        .expect("invalid is no-op")
        .is_empty());
    core.restore_identity("device-0");
    assert!(!core.is_identity_revoked("device-0"));
    // A slot is freed after restore and can be reused.
    core.revoke_identity("device-new")
        .expect("reuse freed slot");
    assert!(core.is_identity_revoked("device-new"));
}
