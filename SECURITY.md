# Security Policy

ReactoCrown is a local-first desktop debugger that handles runtime logs, network requests and application state. We take security and privacy reports seriously.

## Supported versions

ReactoCrown is pre-1.0. Security fixes are provided for the latest commit on `main` and the most recent published release, when available.

## Reporting a vulnerability

Please **do not** report security vulnerabilities through public GitHub issues, discussions or pull requests.

Report vulnerabilities privately using GitHub's [private vulnerability reporting](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability) from the repository's **Security** tab, or email the maintainer at [aliaref.dev@gmail.com](mailto:aliaref.dev@gmail.com).

Include as much of the following as you can:

- A description of the issue and its potential impact.
- Steps to reproduce, including the affected version or commit and operating system.
- Relevant logs, screenshots or proof-of-concept details, with secrets and real application data removed.
- Any suggested mitigation or fix.

Do not include real tokens, credentials or private application data in your report. Use fictional or redacted fixtures where possible.

We will acknowledge your report as soon as possible, investigate it and coordinate disclosure and a fix with you. Please allow reasonable time for a fix before publishing details publicly.

## Scope

In scope:

- The ReactoCrown desktop application and its Tauri commands, capabilities and webview configuration.
- Local connection server, pairing and wire protocol components once implemented.
- TypeScript and React Native SDK packages and adapters once implemented.
- Release and build configuration maintained in this repository.

Out of scope:

- Vulnerabilities in third-party dependencies without a demonstrated exploit path in ReactoCrown. Report those upstream instead.
- Issues that only affect intentionally unsupported configurations, such as disabling OS security controls or using unreviewed third-party forks.
- Findings that require access to a user's local machine or account without a realistic attack path.

## Security expectations for contributors

- Keep the app loopback-only by default with explicit client authorization.
- Never commit secrets, credentials, tokens, local paths or captured real-user data.
- Keep Tauri capabilities, permissions and CSP as narrow as possible.
- Redact sensitive headers, payloads and state before logging, exporting or persisting data.
- Report suspected vulnerabilities through the private process above.
