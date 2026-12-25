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
- **Tests/docs:** updated core network assertions for default body capture and
  updated network capture, protocol, desktop shell, settings/privacy, SDK
  integration, desktop README and project-plan notes.

## Verification

- `pnpm check`, `pnpm test`, `pnpm build:web` — see final check output.
