# AGENTS.md

Guidance for AI coding agents working on ReactoCrown.

## Read first

- [docs/plans/project-plan.md](docs/plans/project-plan.md) — product scope, architecture, sprint execution contract and roadmap.
- [docs/plans/figma-design.md](docs/plans/figma-design.md) — approved HUD Minimalism visual design brief.
- The latest report in [docs/sprints/](docs/sprints/) before starting a sprint.
- [docs/architecture/desktop-shell.md](docs/architecture/desktop-shell.md) for current implementation boundaries.

## Working rules

- Follow the execution contract in the MVP plan. Implement only the requested scope and keep the desktop app runnable.
- Do not add explicitly excluded features or Reactotron protocol, SDK or compatibility code.
- Keep the Rust core independent of Tauri where practical, and keep shared UI primitives under `apps/desktop/src/components/ui/`.
- Preserve the local-first security posture: loopback only, no telemetry or accounts, minimal Tauri capabilities and fictional redacted demo data.
- Never commit secrets, tokens, personal data, captured runtime data or local machine paths.
- Update docs, the README workspace layout and the sprint report when structure, commands or behavior changes.
- Reuse the approved design tokens and existing components instead of introducing hard-coded styles.

## Checks before finishing

Run these from the repository root:

```bash
pnpm check
pnpm test
pnpm build:web
```
