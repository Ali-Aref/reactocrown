# Dependency licenses (Sprint 12 audit)

ReactoCrown is licensed under the MIT License (see [../LICENSE](../LICENSE)).
Runtime dependencies were reviewed for license families; no GPL/AGPL runtime
dependencies were found. Exact transitive versions are pinned by
`pnpm-lock.yaml` and `Cargo.lock`.

| Dependency / family                                 | License                      |
| --------------------------------------------------- | ---------------------------- |
| ReactoCrown source                                  | MIT                          |
| Tauri v2 + Tauri plugins (runtime)                  | MIT OR Apache-2.0            |
| React, React DOM                                    | MIT                          |
| TypeScript (build tool)                             | Apache-2.0                   |
| Vite (build tool)                                   | MIT                          |
| Tailwind CSS                                        | MIT                          |
| Radix UI primitives                                 | MIT                          |
| Lucide icons                                        | ISC                          |
| TanStack Query / Virtual                            | MIT                          |
| Zustand                                             | MIT                          |
| React Native / Expo (playground only)               | MIT                          |
| Chakra Petch, Inter, JetBrains Mono fonts           | SIL Open Font License 1.1    |
| Tokio, Axum, tower, tungstenite, thiserror, tracing | MIT OR Apache-2.0            |
| serde / serde_json                                  | MIT OR Apache-2.0            |
| rusqlite + bundled SQLite                           | MIT / Public Domain (SQLite) |
| uuid                                                | Apache-2.0 OR MIT            |

Font files are redistributed through `@fontsource` packages under SIL OFL 1.1.
This notice is a summary for the in-app About page; a full generated
third-party notice file should be produced before public binary distribution.
No dependency license was changed or removed by this audit.
