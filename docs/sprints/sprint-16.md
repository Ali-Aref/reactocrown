# Sprint 16 — Full network capture without truncation

**Date:** 2026-12-26  
**Status:** Implemented; automated checks run on Linux

## Implemented

- **SDK defaults:** network capture now keeps full request/response data within
  generous safety ceilings: 16 MiB request/response bodies, 65,536-char URLs,
  header values up to 65,536 chars, up to 512 headers and no shared header byte
  budget. JSON body serialization keeps long strings, large arrays and large
  objects instead of truncating at 2048 chars/50 items. Bodies over the
  configured/default cap are omitted as `too_large` rather than shown as a
  partial truncated value; unknown-length streams are omitted as `streaming` on
  timeout instead of storing a partial preview. Bounding and pairing-credential
  bounding are unchanged.
- **Protocol and transport ceilings raised:** event limit 64 KiB -> 32 MiB,
  batch limit 192 KiB -> 40 MiB, frame limit 256 KiB -> 48 MiB; network URL,
  header count, header value, body string and body item limits raised in the
  JSON Schemas and both TS/Rust validators. Capture policy `maxPayloadBytes`
  validation follows the new event ceiling; network body caps are controlled by
  SDK config and no longer clamped by desktop `maxPayloadBytes`.
- **Storage:** second-pass network bounding keeps URLs up to 65,536 chars,
  up to 512 headers of 65,536 chars and body JSON up to 64 MiB without the old
  32 KiB truncation.
- **Desktop inspector:** detail views already render full values; legacy
  `truncated` flags from previously stored partial rows remain readable.
- **Tests/docs:** added SDK coverage for 5,000-char bearer tokens, long URLs,
  60 KiB bodies and 120-item arrays stored without truncation; added Rust
  storage persistence coverage for the same; updated protocol fixture size
  checks and network/protocol/settings/state/SDK docs.

## Verification

- `pnpm check` — pass.
- `pnpm test` — pass (desktop UI, SDK, Rust workspace).
- `pnpm build:web` — pass.

## Post-sprint update

- **Pairing credential lifetime:** default raised from 30 minutes to 8 hours
  (480 minutes), configurable range 5–1440 minutes. Preferences schema bumped
  to v4; saved v1–v3 documents still at the old 30-minute default migrate to
  8 hours. Settings select and welcome copy updated; `docs/architecture`
  (settings/privacy, protocol, desktop-shell) and desktop README updated.
- **Copy cURL includes captured request headers:** Copy cURL now includes
  captured authentication/cookie headers (and other request headers); exports
  and imports preserve captured values within bounds. `network-format.test.ts`
  covers header inclusion.
- **SDK packages bumped to `0.1.1`:** rebuilt tarballs pick up full-capture
  header limits (65,536 chars, no truncation) and the updated client version.
  Requests captured with npm `0.1.0` were truncated at 512 chars and must be
  recaptured after installing `0.1.1` (or the rebuilt local tarball).
- **In-payload search navigation:** Enter/Shift+Enter now moves through payload
  and response matches (wrapping) and scrolls the active match into view with a
  distinct highlight; `NetworkPage.test.tsx` covers match stepping.
- **Response bodies:** removed the separate 16 MiB default response limit. The
  SDK captures complete response bodies within the existing 32 MiB event
  budget; oversized bodies are omitted without losing response metadata when
  it fits. Explicit smaller SDK caps still apply. Old partial captures must
  be repeated with the updated SDK and desktop. The JSON viewer skips syntax
  coloring on large payloads so it can display the full content.
- **SDK release:** all eight `@reactocrown` packages were published to npm as
  `0.1.2`. The updated desktop build is still needed for the new response
  capture behavior.
- **Captured values cleanup:** removed the optional value-filtering controls,
  preferences, capture-policy fields and engine passes so captured values are
  always stored and displayed as emitted within configured bounds. Updated
  SDK, protocol fixtures, desktop UI, playground, documentation and tests;
  SQLite databases keep the unused legacy column without affecting queries.
- **Persistent debugging sessions:** clients with a secure `sessionStorage`
  adapter keep the same session across reconnects, app reloads and desktop
  restarts. SQLite migration 10 stores only the resume token digest. Deleting
  a session disconnects it if live, removes its capture and invalidates the
  token. Legacy clients keep per-connection sessions. The Expo playground uses
  SecureStore when the native module is present and otherwise connects without
  resume storage; rebuild its native app with `pnpm playground:android` to
  enable SecureStore session resume. Resuming a still-live session replaces and
  closes its previous socket, so a fast reload does not wait for the old
  connection's heartbeat timeout; SDK storage read/write failures also fall
  back to connecting without resume. The WebSocket heartbeat settings are
  unchanged. `pnpm check`, `pnpm test`, and `pnpm build:web` passed before this
  rebase; the rebased tree is rechecked before pushing. Automated tests cover
  saving and replacing a token in the SDK, storage failure fallback, reopening
  SQLite, live socket takeover, and starting fresh after deletion. A physical
  device reload was not verified.
- **Desktop distribution:** CI runs on `dev`, `production`, and pull requests.
  Version tags on `production` run checks and tests, then build an Ubuntu 24.04
  x86-64 `.deb` and AppImage, macOS Apple Silicon and Intel DMGs, and a Windows
  x64 NSIS installer. All installers land in one draft GitHub prerelease. The
  [release guide](../release.md#cut-a-desktop-release) covers promotion, tagging
  and the install smoke test before publication.
