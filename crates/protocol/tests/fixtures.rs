use std::fs;
use std::path::{Path, PathBuf};

use reactocrown_protocol::{
    parse_client_message, parse_server_message, RejectionCode, ServerMessage, MAX_FRAME_BYTES,
    PROTOCOL_VERSION,
};

fn fixture_dir(kind: &str, validity: &str) -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../schemas/fixtures")
        .join(kind)
        .join(validity)
}

fn json_fixtures(directory: &Path) -> Vec<PathBuf> {
    let mut files: Vec<PathBuf> = fs::read_dir(directory)
        .expect("fixture directory exists")
        .map(|entry| entry.expect("fixture entry").path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "json"))
        .collect();
    files.sort();
    files
}

#[test]
fn valid_client_fixtures_parse_and_round_trip() {
    let files = json_fixtures(&fixture_dir("client", "valid"));
    assert!(files.len() >= 5, "expected shared valid client fixtures");
    for path in files {
        let raw = fs::read_to_string(&path).expect("read fixture");
        let message = parse_client_message(&raw)
            .unwrap_or_else(|error| panic!("{} should be valid: {error}", path.display()));
        let reserialized = message.to_json_string().expect("serialize client message");
        let reparsed = parse_client_message(&reserialized)
            .unwrap_or_else(|error| panic!("{} round-trip failed: {error}", path.display()));
        assert_eq!(
            message,
            reparsed,
            "round-trip mismatch for {}",
            path.display()
        );
    }
}

#[test]
fn invalid_client_fixtures_are_rejected() {
    let files = json_fixtures(&fixture_dir("client", "invalid"));
    assert!(files.len() >= 10, "expected shared invalid client fixtures");
    for path in files {
        let raw = fs::read_to_string(&path).expect("read fixture");
        assert!(
            parse_client_message(&raw).is_err(),
            "{} should have been rejected",
            path.display()
        );
    }
}

#[test]
fn valid_server_fixtures_parse_and_round_trip() {
    let files = json_fixtures(&fixture_dir("server", "valid"));
    assert!(files.len() >= 6, "expected shared valid server fixtures");
    for path in files {
        let raw = fs::read_to_string(&path).expect("read fixture");
        let message = parse_server_message(&raw)
            .unwrap_or_else(|error| panic!("{} should be valid: {error}", path.display()));
        let reserialized = message.to_json_string().expect("serialize server message");
        let reparsed = parse_server_message(&reserialized)
            .unwrap_or_else(|error| panic!("{} round-trip failed: {error}", path.display()));
        assert_eq!(
            message,
            reparsed,
            "round-trip mismatch for {}",
            path.display()
        );
    }
}

#[test]
fn invalid_server_fixtures_are_rejected() {
    let files = json_fixtures(&fixture_dir("server", "invalid"));
    assert!(files.len() >= 8, "expected shared invalid server fixtures");
    for path in files {
        let raw = fs::read_to_string(&path).expect("read fixture");
        assert!(
            parse_server_message(&raw).is_err(),
            "{} should have been rejected",
            path.display()
        );
    }
}

#[test]
fn specific_failures_map_to_expected_codes() {
    let protocol_v2 = r#"{"v":1,"type":"control.hello","id":"h1","timestamp":1,"payload":{"protocolVersion":2,"client":{"name":"a","version":"1"},"capabilities":[],"pairingToken":"t"}}"#;
    let error = parse_client_message(protocol_v2).expect_err("v2 payload rejected");
    assert_eq!(error.rejection_code(), "unsupported_protocol");

    let top_level_v2 = r#"{"v":2,"type":"control.ping","id":"p1","timestamp":1,"payload":{}}"#;
    assert_eq!(
        parse_client_message(top_level_v2)
            .expect_err("top-level v2 rejected")
            .rejection_code(),
        "unsupported_protocol"
    );

    let unknown_type = r#"{"v":1,"type":"state.edit","id":"s1","timestamp":1,"payload":{}}"#;
    assert_eq!(
        parse_client_message(unknown_type)
            .expect_err("unknown type rejected")
            .rejection_code(),
        "malformed"
    );

    let mut oversized = String::from(
        r#"{"v":1,"type":"control.hello","id":"h2","timestamp":1,"payload":{"protocolVersion":1,"client":{"name":"a","version":"1"},"capabilities":[],"pairingToken":""#,
    );
    oversized.push_str(&"a".repeat(MAX_FRAME_BYTES));
    oversized.push_str(r#""}}"#);
    let error = parse_client_message(&oversized).expect_err("oversized frame rejected");
    assert_eq!(error.rejection_code(), "frame_too_large");
}

#[test]
fn hello_debug_never_prints_pairing_token() {
    let raw = fs::read_to_string(fixture_dir("client", "valid").join("hello.json"))
        .expect("read hello fixture");
    let message = parse_client_message(&raw).expect("valid hello");
    let rendered = format!("{message:?}");
    assert!(!rendered.contains("rc_test_pairing_token_do_not_use"));
    assert!(rendered.contains("[redacted]"));
}

#[test]
fn server_constructors_emit_valid_v1_messages() {
    let rejected = ServerMessage::rejected(
        "rej-1",
        1,
        RejectionCode::Unauthorized,
        "Pairing credential was rejected.",
        None,
    );
    let raw = rejected.to_json_string().expect("serialize");
    assert!(raw.contains("\"type\":\"control.rejected\""));
    let parsed = parse_server_message(&raw).expect("constructors stay valid");
    assert_eq!(parsed, rejected);
    assert_eq!(PROTOCOL_VERSION, 1);
}
