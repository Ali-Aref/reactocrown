use reactocrown_protocol::LogLevel;
use reactocrown_storage::{
    now_ms, CapturedLog, LogQuery, PageDirection, SessionMetadata, Storage, StorageConfig,
};

fn session(session_id: &str) -> SessionMetadata {
    SessionMetadata {
        session_id: session_id.to_string(),
        client_name: "@reactocrown/react-native".to_string(),
        client_version: "0.1.0".to_string(),
        capabilities: vec!["logs".to_string()],
        app_name: Some("Settings Test".to_string()),
        app_version: Some("1.0.0".to_string()),
        platform: Some("android".to_string()),
        device_name: Some("Pixel".to_string()),
        device_id: Some(format!("device-{session_id}")),
        os_version: Some("15".to_string()),
        runtime_version: None,
        started_at_ms: now_ms(),
    }
}

fn log(session_id: &str, index: usize) -> CapturedLog {
    CapturedLog {
        event_id: format!("evt-{session_id}-{index}"),
        session_id: session_id.to_string(),
        timestamp_ms: now_ms() + index as u64,
        received_at_ms: now_ms() + index as u64,
        level: LogLevel::Info,
        source: Some("settings/test".to_string()),
        message: format!("captured log {index}"),
        args: None,
        stack: None,
        message_truncated: false,
        args_truncated: false,
        stack_truncated: false,
    }
}

#[tokio::test]
async fn updating_storage_config_prunes_existing_rows_and_applies_new_limits() {
    let storage = Storage::open_in_memory(StorageConfig::default()).expect("storage");
    storage.upsert_session(session("sess-settings"));
    storage.insert_logs((0..20).map(|index| log("sess-settings", index)).collect());
    storage.flush().await.expect("flush");

    let mut config = storage.config();
    config.max_logs_per_session = 5;
    config.max_total_logs = 5;
    config.max_message_chars = 256;
    config.max_args_bytes = 1024;
    config.max_sessions = 1;
    config.retention_days = 30;
    let updated = storage.update_config(config).await.expect("update config");
    assert_eq!(updated.max_logs_per_session, 5);
    assert_eq!(storage.config().max_logs_per_session, 5);

    let page = storage
        .query_logs(LogQuery {
            session_id: "sess-settings".to_string(),
            direction: PageDirection::Latest,
            cursor_id: None,
            limit: 100,
            level: None,
            source: None,
            search: None,
        })
        .await
        .expect("query");
    assert_eq!(page.rows.len(), 5);
}

#[tokio::test]
async fn clear_all_data_removes_sessions_logs_network_and_aliases() {
    let storage = Storage::open_in_memory(StorageConfig::default()).expect("storage");
    storage.upsert_session(session("sess-one"));
    storage.upsert_session(session("sess-two"));
    storage.insert_logs(vec![log("sess-one", 0), log("sess-two", 0)]);
    storage
        .set_device_alias("device-one", Some("Lab phone".to_string()))
        .await
        .expect("alias");
    storage.flush().await.expect("flush");

    let result = storage.clear_all_data().await.expect("clear all");
    assert_eq!(result.deleted_sessions, 2);
    assert_eq!(result.deleted_logs, 2);
    assert_eq!(result.deleted_device_aliases, 1);
    assert_eq!(result.deleted_applications, 1);
    assert_eq!(result.deleted_devices, 2);

    let sessions = storage.list_sessions(10).await.expect("list");
    assert!(sessions.is_empty());
    let aliases = storage.list_device_aliases().await.expect("aliases");
    assert!(aliases.is_empty());
}
