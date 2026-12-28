# ReactoCrown — Desktop Application MVP Design Brief

## Primary Design Philosophy — HUD Minimalism

ReactoCrown must follow a design philosophy called **HUD Minimalism**: a combination of futuristic technical aesthetics and professional desktop application usability.

Use the following design references in these approximate proportions:

- **30% Linear:** Clean layouts, visual hierarchy, spacing and interaction design.
- **25% HUD:** Dark blue-gray palette, teal accents and technical visual identity.
- **20% Chrome DevTools:** Information density, debugging workflows and inspection panels.
- **15% Proxyman:** Professional network request and response inspection.
- **10% Zed:** Typography, minimalism and lightweight desktop experience.

HUD reference: https://seantheme.com/hud-react/ai

Do not create a futuristic admin dashboard or a gaming-style interface. ReactoCrown is a professional desktop debugging tool designed for developers who may use it continuously for several hours.

### Strict visual requirements

- No decorative background grids.
- No glowing borders or neon effects.
- No gradients.
- No glassmorphism.
- No unnecessary HUD corner decorations.
- No oversized dashboard cards.
- No excessive uppercase text.
- No excessive rounded corners.
- No unnecessary animations.
- No wasted workspace.

Use subtle borders, compact controls, excellent typography, resizable panels, dense data tables and restrained teal accents.

The interface should communicate speed, precision, reliability and professionalism.

Prioritize the following in order:

1. Usability.
2. Information density.
3. Visual consistency.
4. Performance-conscious design.
5. Visual identity.
6. Decoration.

The final product should feel like a modern combination of Linear, Chrome DevTools and Proxyman, using HUD's color palette and technical personality.

**The application should look futuristic because of its precision and visual language, not because of decorative effects.**

## 1. Project introduction

Design a modern, premium, high-performance desktop debugging application named **ReactoCrown**.

ReactoCrown is an independent, local-first developer tool primarily designed for React Native and Expo developers. It provides real-time visibility into application logs, network requests, application state, storage, navigation and other runtime information.

The application will be implemented using:

- Tauri v2
- Rust backend
- React and TypeScript frontend
- Desktop-oriented UI components
- SQLite local persistence

The design must be suitable for implementation as a lightweight, high-performance desktop application on Linux, Windows and macOS.

Do not design a mobile application, marketing website or cloud dashboard.

**Product name:** ReactoCrown

**Tagline:** Take control of your runtime.

## 2. Visual design references

Primary design inspiration:

https://seantheme.com/hud-react/ai

Secondary inspiration:

- Chrome DevTools
- Postman
- Visual Studio Code
- Linear

Use HUD as the primary visual direction. Use the other references for usability, information architecture and developer workflows.

The design should feel like a sophisticated technical command center with a restrained futuristic appearance.

Do not directly copy the HUD template. Create an original design system and brand identity for ReactoCrown.

### Design characteristics

- Dark-first interface.
- Futuristic but professional appearance.
- Deep blue-gray and charcoal surfaces.
- Teal and turquoise accent colors.
- Thin, precise borders.
- Subtle HUD-style corner indicators on selected panels.
- Compact typography.
- High information density.
- Minimal rounded corners.
- Clear visual hierarchy.
- Flat, lightweight components.
- IDE-inspired layouts.
- Consistent spacing and alignment.

### Avoid

- Excessive gradients.
- Heavy glassmorphism.
- Excessive neon glow.
- Large rounded SaaS cards.
- Unnecessary illustrations.
- Oversized headings.
- Large empty spaces between controls.
- Decorative charts without meaningful data.
- Gaming-style interfaces.
- Excessive animations.

The application should remain comfortable to use for several hours during development.

## 3. Branding

Create a minimal, recognizable logo for ReactoCrown.

The logo may combine a geometric crown with a terminal, signal or debugging symbol.

Requirements:

- Original geometric icon.
- Works at 16px, 24px, 32px and 512px.
- Suitable for desktop application icons and system trays.
- Monochrome and colored versions.
- Dark and light background variants.
- Minimal details.

Use the product name exactly as written: **ReactoCrown**.

Do not reuse Reactotron's branding or logo.

## 4. Design system

### Dark mode color palette

| Token            | Color   |
| ---------------- | ------- |
| App background   | #0C1219 |
| Sidebar          | #101821 |
| Panel surface    | #131E28 |
| Elevated surface | #192630 |
| Hover surface    | #1C2C36 |
| Selected surface | #17332F |
| Default border   | #293B45 |
| Strong border    | #3B505B |
| Primary          | #38DFC0 |
| Primary hover    | #5DEBD0 |
| Primary muted    | #173B36 |
| Primary text     | #E2ECF2 |
| Secondary text   | #A6BAC8 |
| Muted text       | #788D9C |
| Success          | #38DFC0 |
| Warning          | #F4C56A |
| Error            | #F87171 |
| Information      | #60A5FA |
| Debug            | #A78BFA |

These colors are starting values. Refine them if necessary to ensure sufficient contrast and visual consistency.

Create equivalent semantic variables for light mode using neutral surfaces and a darker accessible teal accent.

Support Dark, Light and System appearance options.

### Typography

Use three complementary font families:

- **Chakra Petch:** Branding, selected page headings and technical accents.
- **Inter:** General interface text, navigation, tables and controls.
- **JetBrains Mono:** Logs, code, JSON, timestamps, HTTP methods and technical values.

Typography scale:

| Element          | Size    |
| ---------------- | ------- |
| Page heading     | 20–22px |
| Section heading  | 14–16px |
| Navigation       | 13px    |
| General text     | 13px    |
| Table text       | 12–13px |
| Technical values | 12px    |
| Metadata         | 11–12px |

Avoid large marketing-style headings.

### Spacing and shapes

- Base spacing unit: 4px.
- Spacing scale: 4, 8, 12, 16, 20, 24 and 32px.
- Button heights: 28–34px.
- Input heights: 32–34px.
- Table row heights: 28–36px.
- Border radius: 2–6px.
- Border thickness: 1px.
- Minimal shadows.

### Icons

Use Lucide outline icons consistently.

Standard icon sizes:

- Navigation: 18px.
- Toolbar: 16px.
- Inline actions: 14px.
- Empty states: 32–40px.

## 5. Application layout

Design the application primarily for a 1440 × 900 desktop window.

Also create layout variants for:

- 1280 × 800.
- 1920 × 1080.
- Compact window around 1024 × 700.

Use resizable layouts rather than fixed-width content.

### Main application structure

The application consists of:

1. Window title bar.
2. Left navigation sidebar.
3. Main workspace.
4. Contextual detail inspector.
5. Bottom status bar.

### Window title bar

Height: approximately 40px.

Include:

- ReactoCrown logo and wordmark.
- Current workspace or application name.
- Connection status.
- Global search shortcut.
- Platform-appropriate window controls.

The title bar should visually integrate with the application rather than resemble a website header.

### Left navigation sidebar

Expanded width: approximately 208–220px.

Collapsed width: approximately 52px.

The upper section contains the connected application and device selector.

Navigation structure:

**WORKSPACE**

- Overview
- Logs
- Network Requests

**INSPECTORS**

- State
- Storage
- Queries
- Navigation

**TOOLS**

- Commands
- Sessions

**SYSTEM**

- Settings

Include connection and device management through the device selector and a dedicated connection management dialog.

Use a thin teal indicator and a subtle selected background for the active navigation item.

Do not use large rounded navigation pills.

### Main workspace

The workspace must utilize the available screen height.

Each screen includes:

- Compact page heading.
- Contextual toolbar.
- Search and filtering controls where applicable.
- Main data visualization.
- Relevant detail panel.
- Independent scrolling regions.

### Contextual detail inspector

Use resizable right-side or bottom panels for inspecting individual logs, requests and state values.

Avoid opening modal dialogs for routine inspection.

Users should be able to inspect data while keeping the main list visible.

### Bottom status bar

Height: approximately 24–28px.

Display relevant technical information:

- Server status.
- Listening port.
- Connected device count.
- Selected session.
- Capture status.
- Event count.
- Application version.

Use subdued styling with small, readable text.

## 6. Screen: First launch and connection setup

Design a first-launch experience that helps developers connect their React Native application without requiring registration.

Include:

- ReactoCrown branding.
- Short product description.
- Server status.
- Local WebSocket address.
- Configurable port, defaulting to 9090.
- Connection setup instructions.
- Copyable installation and configuration examples.
- Android emulator connection instructions.
- Physical device connection instructions.
- Reactotron compatibility instructions.
- Troubleshooting section.
- Waiting-for-connection indicator.

Include a secondary action to open a demo workspace using fictional debugging data.

Do not include authentication, account creation or subscription screens.

Create states for:

- Waiting for connection.
- Connecting.
- Connected successfully.
- Connection failed.
- Port already in use.

## 7. Screen: Overview

Create a compact technical overview of the currently selected application.

This is not a business analytics dashboard. Its purpose is to summarize the current debugging session and provide quick access to inspection tools.

### Summary panels

Display:

- Total logs.
- Errors and warnings.
- Total network requests.
- Failed network requests.
- Average request duration.
- Connected devices.

Use small rectangular metric panels with thin borders.

### Application information

Include:

- Application name.
- Platform.
- Device model.
- OS version.
- React Native version.
- Expo SDK version.
- Connection duration.
- Session start time.

Show unavailable information as “Not reported.”

### Additional sections

- Request activity graph.
- Error and warning distribution.
- HTTP status distribution.
- Recent errors.
- Recent failed requests.
- Quick access to Logs and Network Requests.

Charts must have a functional debugging purpose.

Do not include a unified event timeline.

## 8. Screen: Device and connection management

Support multiple connected applications and devices.

Each device entry should show:

- Device name.
- Application name.
- Platform.
- Device identifier.
- Connection status.
- Connection duration.
- Last activity.
- Available runtime capabilities.

Provide actions to:

- Switch active device.
- Rename a connection locally.
- Disconnect.
- View connection details.
- Open associated sessions.

Design for connected, disconnected and reconnecting states.

Switching devices must make it visually obvious which application's debugging information is currently displayed.

## 9. Screen: Logs

The Logs screen is one of the most important screens in ReactoCrown.

It must be a dedicated console and must not be combined with network requests.

### Toolbar

Include:

- Search input.
- Log level filter.
- Source filter.
- Pause/resume live view.
- Auto-scroll toggle.
- Clear logs.
- Export.
- Word wrap toggle.
- Timestamp display options.

### Log level filters

- All
- Trace
- Debug
- Info
- Warning
- Error

Display the count for each available level.

Use semantic colors sparingly. Do not color entire log rows unless necessary to indicate selection or critical severity.

### Log list

| Column  | Description                          |
| ------- | ------------------------------------ |
| Time    | Timestamp with millisecond precision |
| Level   | Log severity                         |
| Source  | Module, component or tag             |
| Message | Log content                          |
| Device  | When viewing multiple devices        |

Support:

- Expandable objects and arrays.
- Collapsible JSON.
- Multiline log messages.
- Stack traces.
- Repeated-message grouping.
- Search highlighting.
- Row selection.
- Copy actions.
- Context menus.
- Large volumes of logs.
- New-log indicators when auto-scroll is disabled.

### Log details panel

When a log is selected, display:

- Complete message.
- Severity.
- Timestamp.
- Source information.
- Structured metadata.
- Stack trace.
- Expandable objects.
- Copy message.
- Copy stack trace.
- Copy structured data.

The screen should feel like a modern combination of Chrome Console and an IDE terminal.

## 10. Screen: Network Requests

Design a professional network inspector inspired by Chrome DevTools and Postman.

This should be the flagship feature of ReactoCrown.

### Compact summary

Display:

- Total requests.
- Failed requests.
- Pending requests.
- Average response time.
- Transferred data.

The summary should occupy minimal vertical space and be collapsible.

### Toolbar

Include:

- Search by URL or endpoint.
- HTTP method filter.
- Status code filter.
- Request type filter.
- Pause/resume live view.
- Clear requests.
- Export.
- Preserve captured requests toggle.
- Column visibility control.

### Request table

| Column   | Description                       |
| -------- | --------------------------------- |
| Method   | GET, POST, PUT, PATCH, DELETE     |
| Endpoint | Request path or name              |
| Status   | HTTP status or request state      |
| Type     | Fetch, XHR or supported transport |
| Duration | Request duration                  |
| Size     | Captured response size            |
| Time     | Request start time                |

Support column resizing, sorting, horizontal scrolling and selected-row highlighting.

### HTTP status colors

- 2xx: Green or teal.
- 3xx: Blue.
- 4xx: Amber.
- 5xx: Red.
- Pending: Neutral with activity indicator.
- Cancelled: Muted gray.
- Network failure: Red.

### Request detail inspector

When a request is selected, display its method, full URL, status and duration at the top.

Include the following tabs:

**Overview**

- Request URL.
- HTTP method.
- Status code.
- Duration.
- Request and response size.
- Start and completion timestamps.

**Headers**

- Request headers.
- Response headers.
- Search and copy.
- Bounded sensitive headers.

**Payload**

- Request body.
- Query parameters.
- Form data.
- JSON viewer.

**Response**

- Formatted JSON.
- Raw response.
- Expandable JSON tree.
- Search within response.
- Copy response.
- Download captured response.

**Timing**

- Total request duration.
- Available captured timing information.
- Timing breakdown only when supported by the client SDK.

### Additional actions

- Copy URL.
- Copy request details.
- Copy cURL command (includes captured request headers including authentication unless bounded as `captured value`).
- Export selected request.
- Expand inspector to full workspace.

Support switching the detail inspector between a bottom panel and a right-side panel.

Design specific states for successful requests, failed requests, pending requests, unavailable response bodies and very large payloads.

Large responses should have an explicit load-full-content action instead of automatically expanding everything.

Do not include a cross-feature timeline.

## 11. Screen: State Inspector

Design a generic application state inspector with first-class support for Zustand.

The architecture should visually accommodate Redux and other state management adapters.

### Layout

Left panel:

- Available state stores.
- Store search.
- Store name.
- State size.
- Last update.
- Number of updates.

Main panel:

- Expandable state tree.
- Property names.
- Value types.
- Current values.
- Search by property name.

Detail panel:

- Selected state path.
- Current value.
- Previous value, when captured.
- Last modification.
- Available update metadata.

### Features

- Expand/collapse all.
- Copy state.
- Copy property path.
- Search within state.
- Highlight recently modified properties.
- View previous and current value differences.
- Read-only inspection by default.
- Optional state editing when supported by the connected adapter.
- Confirmation before modifying application state.

Use distinct syntax colors for strings, numbers, booleans, objects, arrays and null values.

## 12. Screen: Storage Inspector

Support local application storage inspection.

Primary integrations:

- React Native MMKV.
- AsyncStorage.
- Custom storage adapters.

### Layout

Left panel:

- Available storage providers.
- Storage instances.
- Item counts.

Main table:

- Key.
- Value preview.
- Data type.
- Size.

Right panel:

- Full selected value.
- JSON/raw view.
- Key information.
- Copy controls.

### Features

- Search by key.
- Refresh storage contents.
- Copy key and value.
- Export selected data.
- Add, edit and delete values when supported.
- Clear selected storage instance with explicit confirmation.

Sensitive keys must be bounded by default.

Do not expose secure storage credentials or authentication tokens automatically.

## 13. Screen: TanStack Query Inspector

Create a dedicated inspector for TanStack Query.

Include two primary tabs:

- Queries
- Mutations

### Query list

Display:

- Query key.
- Status.
- Fetch status.
- Fresh/stale state.
- Last updated time.
- Observer count.

Use clear visual distinctions for:

- Fresh.
- Stale.
- Fetching.
- Paused.
- Inactive.
- Error.

### Query detail panel

Include:

- Query key.
- Cached data.
- Query metadata.
- Error details.
- Available configuration.
- Last fetch time.

Provide supported actions:

- Refetch.
- Invalidate.
- Reset.
- Remove from cache.

Design a dedicated empty state explaining that the required client integration has not been enabled.

## 14. Screen: Navigation Inspector

Support Expo Router and React Navigation.

Display:

- Current route.
- Route hierarchy.
- Navigation stack.
- Route parameters.
- Navigation action history.
- Previous route.
- Current route.

Use an expandable tree for nested layouts, tabs and stacks.

The navigation action history is specific to navigation inspection and must not become a general application timeline.

When selecting a route, show its parameters and available metadata in a contextual inspector.

## 15. Screen: Custom Commands

Allow developers to trigger custom actions registered by their connected application.

Display commands in a compact list containing:

- Command name.
- Description.
- Parameter count.
- Available shortcut.
- Execute action.

Example commands:

- Reset application state.
- Refresh application configuration.
- Toggle development feature flag.
- Clear application cache.
- Load demonstration data.

When selecting a command, display:

- Description.
- Available parameters.
- Appropriate parameter input controls.
- Execute button.
- Execution status.
- Returned result or error.

Only commands actually registered by the connected application should appear.

Include confirmation dialogs for destructive commands.

## 16. Screen: Sessions

Design local debugging session management.

Each session entry should display:

- Session name.
- Application name.
- Device.
- Platform.
- Creation date.
- Duration.
- Log count.
- Network request count.
- Storage size.

Provide actions:

- Open session.
- Rename session.
- Export session.
- Import session.
- Delete session.

Distinguish between active live sessions and historical read-only sessions.

Historical sessions should open using the same Logs, Network Requests and inspector layouts where captured data is available.

Do not introduce a timeline screen.

## 17. Screen: Settings

Use a structured settings layout with category navigation.

### General

- Launch behavior.
- Startup workspace.
- Reopen previous session.
- Application language.

### Appearance

- Dark, Light or System theme.
- Accent color.
- Interface density.
- Font size.
- Sidebar collapse preference.

### Connection

- Listening port.
- Local server status.
- Local-only listening mode.
- Optional local-network device connections.
- Connection authorization settings.
- Start/stop server.

### Capture and performance

- Maximum retained logs.
- Maximum retained requests.
- Maximum captured payload size.
- Session retention.
- Capture filters.
- Automatic cleanup.

### Privacy and security

- Sensitive header bounding.
- Sensitive JSON field bounding.
- Excluded endpoints.
- Sensitive storage key bounding.
- Local data deletion.
- Export privacy settings.

### Keyboard shortcuts

Provide searchable shortcut definitions and customization where appropriate.

### About

- ReactoCrown version.
- Application information.
- GitHub repository placeholder.
- Open-source licenses.
- Acknowledgements.

## 18. Shared components

Create a complete reusable Figma component library, including:

- Window title bar.
- Navigation item.
- Device selector.
- Connection indicator.
- Status bar.
- Buttons and icon buttons.
- Inputs and search fields.
- Selectors and dropdowns.
- Tabs.
- Segmented controls.
- Checkboxes and switches.
- Tooltips.
- Context menus.
- Command palette.
- Data tables.
- Expandable rows.
- JSON tree.
- Code viewer.
- Log entry.
- HTTP method label.
- HTTP status label.
- Metric panel.
- Resizable panel.
- Dialog.
- Toast notification.
- Empty state.
- Loading state.
- Error state.

Provide Default, Hover, Active, Focused, Selected, Disabled and Loading variants where applicable.

## 19. Global interactions

Design keyboard-first developer workflows.

Suggested shortcuts:

| Shortcut     | Action                     |
| ------------ | -------------------------- |
| Ctrl/Cmd + K | Command palette            |
| Ctrl/Cmd + F | Search current screen      |
| Ctrl/Cmd + 1 | Overview                   |
| Ctrl/Cmd + 2 | Logs                       |
| Ctrl/Cmd + 3 | Network Requests           |
| Ctrl/Cmd + B | Toggle sidebar             |
| Escape       | Close contextual inspector |

Support:

- Resizable panels.
- Collapsible sidebar.
- Keyboard navigation.
- Context menus.
- Text selection.
- Copy-to-clipboard controls.
- Remembered panel sizes.
- Persistent filter preferences.

Avoid unnecessary confirmation dialogs for harmless actions.

## 20. Performance-conscious design

Performance and memory efficiency are major product requirements.

The design must support implementation with:

- Virtualized tables and lists.
- Incrementally loaded data.
- Lazy-loaded request payloads.
- Collapsible JSON objects.
- Batched real-time updates.
- Bounded in-memory data.
- Historical data loaded from local storage.
- Independent scrolling panels.

Design for sessions containing more than 100,000 stored events.

Do not assume all events or complete response payloads are loaded into the frontend simultaneously.

Avoid visual effects that require expensive continuous rendering, including animated backgrounds, excessive blur and complex shadows.

## 21. Empty and edge-case states

Design realistic states for:

- No connected application.
- Connected application with no events.
- Lost connection.
- Reconnecting device.
- Unsupported inspector integration.
- No search results.
- Empty storage.
- No registered commands.
- Paused capture.
- Large response payload.
- Truncated payload.
- Bounded sensitive information.
- Historical read-only session.
- Storage limit reached.
- Internal application error.

Every empty state should explain the situation and provide a relevant next action when possible.

## 22. Explicit exclusions

Do not design or include:

- Storybook.
- Image Overlay.
- A unified Timeline page.
- Component rendering inspector.
- JavaScript breakpoint debugger.
- User registration.
- Cloud synchronization.
- Team collaboration.
- Pricing or subscriptions.

Logs and Network Requests must remain two completely separate primary navigation options.

Dedicated performance profiling, MCP integration and AI chat are reserved for later versions.

## 23. Figma deliverables

Organize the Figma file into the following pages:

00 — Cover and product identity

01 — Design foundations

02 — Component library

03 — Application shell

04 — Connection setup

05 — Overview

06 — Logs

07 — Network Requests

08 — State Inspector

09 — Storage Inspector

10 — Queries

11 — Navigation Inspector

12 — Custom Commands

13 — Sessions

14 — Settings

15 — Dialogs and edge cases

16 — Light mode

17 — Interactive prototype

Use Figma Auto Layout throughout.

Create reusable component variants, semantic color variables, typography styles, spacing variables and theme modes.

Use realistic fictional development data rather than lorem ipsum or real customer information.

Ensure text contrast meets WCAG AA where applicable, and ensure the UI is usable without relying on color alone.

## 24. Prototype requirements

Create interactive prototype flows for:

1. Launch application and connect a device.
2. Switch between connected devices.
3. Inspect and filter application logs.
4. Find a failed network request and inspect its response.
5. Expand and inspect a Zustand state object.
6. Inspect MMKV storage.
7. Inspect a TanStack Query cache entry.
8. Execute a registered custom command.
9. Open a historical debugging session.
10. Change the theme and interface density.

Prioritize completing the application shell, Logs and Network Requests before designing the remaining screens.

## 25. Final design objective

ReactoCrown should feel like a next-generation developer debugging application: futuristic, precise, compact, professional and exceptionally usable.

It should have the technical visual identity of HUD, the practical debugging experience of Chrome DevTools and the network inspection quality of Postman.

The final result must be visually distinctive from Reactotron while preserving familiar developer workflows.

Prioritize usability, information density, performance-conscious layouts and consistency over decorative visual complexity.
