//! Test harness binary used by cross-language integration tests (and useful
//! for manual probing). It prints protocol-neutral JSON lines containing only
//! synthetic event metadata — never pairing credentials after the initial
//! handshake line required by the local harness.

use std::sync::Arc;
use std::time::Duration;

use reactocrown_core::{Core, CoreEvent, RedactionPolicy};
use reactocrown_protocol::CapturePolicyPayload;
use reactocrown_server::{start_server, ServerConfig};

fn parse_args() -> (u16, Option<String>, bool) {
    let mut port = 0u16;
    let mut token: Option<String> = None;
    let mut reveal_sensitive_values = false;
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        if arg == "--port" {
            if let Some(value) = args.next() {
                if let Ok(parsed) = value.parse::<u16>() {
                    port = parsed;
                }
            }
        } else if arg == "--token" {
            token = args.next();
        } else if arg == "--reveal-sensitive-values" {
            reveal_sensitive_values = true;
        }
    }
    (port, token, reveal_sensitive_values)
}

#[tokio::main]
async fn main() {
    let (port, fixed_token, reveal_sensitive_values) = parse_args();
    let core = Arc::new(match fixed_token {
        Some(token) => Core::with_pairing_token(
            token,
            Duration::from_millis(reactocrown_core::DEFAULT_PAIRING_TTL_MS),
        ),
        None => Core::new(),
    });
    if reveal_sensitive_values {
        core.set_redaction_policy(RedactionPolicy {
            reveal_sensitive_values: true,
            ..RedactionPolicy::default()
        });
        core.set_capture_policy(CapturePolicyPayload {
            reveal_sensitive_values: true,
            ..CapturePolicyPayload::default()
        });
    }
    let mut events = core.subscribe();
    let config = ServerConfig {
        port,
        handshake_timeout: Duration::from_secs(5),
        ..ServerConfig::default()
    };
    let handle = match start_server(config, core.clone()).await {
        Ok(handle) => handle,
        Err(error) => {
            eprintln!("ERROR {error}");
            std::process::exit(2);
        }
    };
    let pairing = core.pairing_info();
    let ready = serde_json::json!({
        "port": handle.port,
        "address": handle.address(),
        "token": pairing.token,
        "expiresAtMs": pairing.expires_at_ms,
    });
    println!("READY {ready}");
    use std::io::Write;
    let _ = std::io::stdout().flush();

    let event_task = tokio::spawn(async move {
        loop {
            match events.recv().await {
                Ok(CoreEvent::Log(log)) => {
                    if let Ok(line) = serde_json::to_string(&log) {
                        println!("LOG {line}");
                    }
                }
                Ok(CoreEvent::DeviceUpdated(device)) => {
                    if let Ok(line) = serde_json::to_string(&device) {
                        println!("DEVICE {line}");
                    }
                }
                Ok(CoreEvent::StatusChanged) => {}
                Ok(CoreEvent::Network) => {
                    println!("NETWORK");
                }
                Ok(CoreEvent::State) => {
                    println!("STATE");
                }
                Ok(CoreEvent::Storage) => {
                    println!("STORAGE");
                }
                Ok(CoreEvent::Query) => {
                    println!("QUERY");
                }
                Ok(CoreEvent::Navigation) => {
                    println!("NAVIGATION");
                }
                Ok(CoreEvent::Commands) => {
                    println!("COMMANDS");
                }
                Err(tokio::sync::broadcast::error::RecvError::Lagged(skipped)) => {
                    println!("LAGGED {skipped}");
                }
                Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
            }
            let _ = std::io::stdout().flush();
        }
    });

    let _ = tokio::signal::ctrl_c().await;
    event_task.abort();
    handle.shutdown().await;
}
