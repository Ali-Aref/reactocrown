//! Silent loopback server harness for the repeatable ingest benchmark.
//! Prints one READY JSON line, accepts authenticated protocol clients, and
//! shuts down gracefully on Ctrl-C. No captured content is printed.

use std::sync::Arc;

use reactocrown_core::Core;
use reactocrown_server::{start_server, ServerConfig};
use reactocrown_storage::{Storage, StorageConfig};

#[tokio::main]
async fn main() {
    let mut storage_path: Option<String> = None;
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        if arg == "--storage" {
            storage_path = args.next();
        }
    }
    let storage = storage_path.as_ref().map(|path| {
        Storage::open(path, StorageConfig::default()).expect("benchmark storage opens")
    });
    let core = Arc::new(match storage.clone() {
        Some(storage) => Core::with_storage(storage),
        None => Core::new(),
    });
    let handle = match start_server(ServerConfig::for_port(0), core.clone()).await {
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
        "storagePath": storage_path,
    });
    println!("READY {ready}");
    use std::io::Write;
    let _ = std::io::stdout().flush();

    let _ = tokio::signal::ctrl_c().await;
    if let Some(storage) = &storage {
        let _ = storage.flush().await;
    }
    handle.shutdown().await;
}
