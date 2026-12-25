# Sprint 15 — Capture request/response bodies by default

**Date:** 2026-12-25  
**Status:** Implemented; automated checks run on Linux

## Implemented

- **SDK defaults:** `networkCapture` now captures bounded request and response
  bodies by default (`captureRequestBodies` / `captureResponseBodies` default
  `true`) with 16 KiB request / 24 KiB response default caps (protocol/storage
  limits unchanged). Explicit `false` still disables bodies; active redaction
  policy, pairing-credential masking, endpoint exclusions and truncation flags
  still apply.
- **Playground:** body-capture toggle defaults on and the client config no
  longer forces bodies off unless the toggle is off.
- **Desktop copy:** the omitted-body explanation and Settings capture-policy
  description reflect default-on bounded body capture; legacy stored
  `capture_disabled` rows explain how to re-enable capture.
- **Streaming previews:** `text/event-stream` and unknown-length response bodies
  are read from the response clone up to the byte cap with a 1.5 s read timeout
  (flagged truncated when timed out) instead of being skipped immediately; the
  original app stream is never consumed. Binary/unsupported bodies remain
  flagged.
- **Payload inspection UI:** Request Detail Payload and Response tabs show the
  full captured body in JSON or raw view, add Copy request payload / Copy
  response payload actions, and provide in-payload search that highlights all
  matches with a live match count without hiding non-matching lines. Raw view
  no longer has an inner height cap.
- **Tests/docs:** updated core network assertions for default body capture,
  added payload copy/search/highlight UI coverage, and updated network capture,
  protocol, desktop shell, settings/privacy, SDK integration, desktop README
  and project-plan notes.

## Verification

- `pnpm check` — pass.
- `pnpm test` — pass (desktop UI 30 files / 165 tests, SDK 16 files / 98 tests,
  Rust workspace tests).
- `pnpm build:web` — pass.
