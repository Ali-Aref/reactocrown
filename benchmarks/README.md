# ReactoCrown benchmarks

Run repeatable synthetic workloads with `pnpm bench` from the repository root.
The script builds release Rust examples and SDK artifacts, then measures:

- SQLite storage: insert 100,000 logs, indexed FTS5 search, latest-page and
  session-library p50/p95 latency, reopen, database size and process RSS.
- Loopback server ingest: 10 authenticated WebSocket clients at 1,000 small
  events/second for 60 seconds with attached SQLite storage; reports accepted,
  rejected, duplicates, drops, ack latency percentiles, CPU/RSS and DB size.
- SDK logging overhead: 20,000 log calls disabled vs enabled with a fake
  transport (redaction/serialization/enqueue measured; transport I/O excluded).

Useful options: `--seconds`, `--events-per-second`, `--clients`,
`--storage-logs`, `--storage-queries`, `--sdk-iterations`, `--out <path>`.

Local output defaults to `benchmarks/local/latest.json` (gitignored). Committed
Sprint 13 results and interpretation live in `docs/benchmarks/`.

Only synthetic fictional data is generated; all temporary benchmark databases
are removed after the run.
