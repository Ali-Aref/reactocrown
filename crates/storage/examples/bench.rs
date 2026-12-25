//! Repeatable release-build SQLite storage benchmark for ReactoCrown.
//!
//! Usage: cargo run --release -p reactocrown-storage --example bench -- [--logs 100000] [--queries 50]

use std::time::Instant;

use reactocrown_protocol::LogLevel;
use reactocrown_storage::{
    now_ms, CapturedLog, LogQuery, PageDirection, SessionLibraryQuery, SessionMetadata, Storage,
    StorageConfig,
};

fn parse_args() -> (usize, usize) {
    let mut logs = 100_000usize;
    let mut queries = 50usize;
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--logs" => {
                if let Some(value) = args.next() {
                    logs = value.parse().unwrap_or(logs).max(1);
                }
            }
            "--queries" => {
                if let Some(value) = args.next() {
                    queries = value.parse().unwrap_or(queries).max(1);
                }
            }
            _ => {}
        }
    }
    (logs, queries)
}

fn percentile(sorted: &[f64], fraction: f64) -> f64 {
    if sorted.is_empty() {
        return 0.0;
    }
    let index = ((sorted.len() - 1) as f64 * fraction).round() as usize;
    sorted[index.min(sorted.len() - 1)]
}

fn rss_kb() -> Option<u64> {
    let status = std::fs::read_to_string("/proc/self/status").ok()?;
    for line in status.lines() {
        if let Some(value) = line.strip_prefix("VmRSS:") {
            return value
                .split_whitespace()
                .next()
                .and_then(|number| number.parse().ok());
        }
    }
    None
}

#[tokio::main(flavor = "current_thread")]
async fn main() {
    let (log_count, query_count) = parse_args();
    let directory = std::env::temp_dir().join(format!(
        "reactocrown-storage-bench-{}-{}",
        std::process::id(),
        now_ms()
    ));
    std::fs::create_dir_all(&directory).expect("create benchmark directory");
    let database_path = directory.join("bench.sqlite3");

    let storage = Storage::open(&database_path, StorageConfig::default()).expect("open storage");
    let session_id = "sess_bench".to_string();
    let started = now_ms();
    storage.upsert_session(SessionMetadata {
        session_id: session_id.clone(),
        client_name: "@reactocrown/synthetic-bench".to_string(),
        client_version: "0.1.0".to_string(),
        capabilities: vec!["logs".to_string(), "network".to_string()],
        app_name: Some("ReactoCrown Synthetic Benchmark".to_string()),
        app_version: Some("1.0.0".to_string()),
        platform: Some("android".to_string()),
        device_name: Some("Synthetic Bench Device".to_string()),
        device_id: Some("bench-device".to_string()),
        os_version: Some("15".to_string()),
        runtime_version: None,
        started_at_ms: started,
    });

    let levels = [
        LogLevel::Info,
        LogLevel::Debug,
        LogLevel::Info,
        LogLevel::Warning,
        LogLevel::Info,
    ];
    let insert_start = Instant::now();
    let batch_size = 200usize;
    let mut inserted = 0usize;
    let mut pending_flush_every = 0usize;
    while inserted < log_count {
        let take = batch_size.min(log_count - inserted);
        let batch: Vec<CapturedLog> = (0..take)
            .map(|offset| {
                let index = inserted + offset;
                CapturedLog {
                    event_id: format!("bench-evt-{index}"),
                    session_id: session_id.clone(),
                    timestamp_ms: started + index as u64,
                    received_at_ms: started + index as u64,
                    level: levels[index % levels.len()],
                    source: Some(format!("bench/module-{}", index % 12)),
                    message: if index % 100 == 0 {
                        format!("latency-probe synthetic benchmark log {index}")
                    } else {
                        format!("synthetic benchmark log {index}")
                    },
                    args: Some(vec![serde_json::json!({
                        "index": index,
                        "synthetic": true,
                        "note": "fictional benchmark data"
                    })]),
                    stack: None,
                    message_truncated: false,
                    args_truncated: false,
                    stack_truncated: false,
                }
            })
            .collect();
        storage.insert_logs(batch);
        inserted += take;
        pending_flush_every += take;
        if pending_flush_every >= 10_000 {
            storage.flush().await.expect("flush during ingest");
            pending_flush_every = 0;
        }
    }
    storage.flush().await.expect("flush after ingest");
    let insert_ms = insert_start.elapsed().as_secs_f64() * 1000.0;
    let ingest_events_per_sec = log_count as f64 / (insert_ms / 1000.0);

    let mut search_ms = Vec::with_capacity(query_count);
    let mut latest_page_ms = Vec::with_capacity(query_count);
    let mut library_ms = Vec::with_capacity(query_count);
    let mut matched = 0u64;
    for _ in 0..query_count {
        let started = Instant::now();
        let page = storage
            .query_logs(LogQuery {
                session_id: session_id.clone(),
                direction: PageDirection::Latest,
                cursor_id: None,
                limit: 250,
                level: None,
                source: None,
                search: Some("latency-probe".to_string()),
            })
            .await
            .expect("search");
        search_ms.push(started.elapsed().as_secs_f64() * 1000.0);
        matched = page.matched_count;

        let started = Instant::now();
        let page = storage
            .query_logs(LogQuery {
                session_id: session_id.clone(),
                direction: PageDirection::Latest,
                cursor_id: None,
                limit: 250,
                level: None,
                source: None,
                search: None,
            })
            .await
            .expect("latest");
        latest_page_ms.push(started.elapsed().as_secs_f64() * 1000.0);
        assert_eq!(page.rows.len(), 250.min(log_count));

        let started = Instant::now();
        let library = storage
            .list_session_library(SessionLibraryQuery {
                search: None,
                status: None,
                offset: Some(0),
                limit: Some(20),
            })
            .await
            .expect("library");
        library_ms.push(started.elapsed().as_secs_f64() * 1000.0);
        assert_eq!(library.total, 1);
    }
    search_ms.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    latest_page_ms.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    library_ms.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));

    let file_bytes = std::fs::metadata(&database_path)
        .map(|meta| meta.len())
        .unwrap_or(0);
    let wal_bytes = std::fs::metadata(format!("{}-wal", database_path.display()))
        .map(|meta| meta.len())
        .unwrap_or(0);
    let rss_after_ingest = rss_kb();

    drop(storage);
    let reopen_started = Instant::now();
    let reopened = Storage::open(&database_path, StorageConfig::default()).expect("reopen storage");
    let reopen_ms = reopen_started.elapsed().as_secs_f64() * 1000.0;
    let reopened_page = reopened
        .query_logs(LogQuery {
            session_id: session_id.clone(),
            direction: PageDirection::Latest,
            cursor_id: None,
            limit: 1,
            level: None,
            source: None,
            search: None,
        })
        .await
        .expect("reopened query");
    let persisted_total = reopened_page.facets.total;
    drop(reopened);

    let _ = std::fs::remove_dir_all(&directory);

    let result = serde_json::json!({
        "workload": "storage",
        "syntheticOnly": true,
        "logCount": log_count,
        "matchedSearchCount": matched,
        "persistedAfterReopen": persisted_total,
        "ingest": {
            "totalMs": insert_ms,
            "eventsPerSecond": ingest_events_per_sec
        },
        "indexedSearch": {
            "iterations": query_count,
            "p50Ms": percentile(&search_ms, 0.50),
            "p95Ms": percentile(&search_ms, 0.95),
            "maxMs": search_ms.last().copied().unwrap_or(0.0)
        },
        "latestPage250": {
            "iterations": query_count,
            "p50Ms": percentile(&latest_page_ms, 0.50),
            "p95Ms": percentile(&latest_page_ms, 0.95),
            "maxMs": latest_page_ms.last().copied().unwrap_or(0.0)
        },
        "sessionLibraryPage20": {
            "iterations": query_count,
            "p50Ms": percentile(&library_ms, 0.50),
            "p95Ms": percentile(&library_ms, 0.95)
        },
        "reopenMs": reopen_ms,
        "databaseFileBytes": file_bytes,
        "walBytes": wal_bytes,
        "rssKbAfterIngest": rss_after_ingest
    });
    println!("{result}");
}
