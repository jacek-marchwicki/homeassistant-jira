# Changelog

## 0.15.0

- fix(mcp): implement resources/templates/list endpoint
- fix(mcp): guard localStorage access in sandboxed MCP App iframes
- feat(mcp): add MCP Apps interactive task card UI
- feat(mcp): expose Home Tasks Manager icon and metadata
- feat(task-editor): adopt stacked eyebrow header and move Open in Jira button
- feat(task-editor): add copy task link button and relocate Jira link
- feat(editor): add expand toggle to Write and Preview sections
- feat(settings,theme): add Auto theme default and Standard vs Kiosk OLED dark variant toggle
- feat(editor): make plain-text URLs clickable in description preview
- fix(oauth,pwa): bypass SW on OAuth/MCP routes and resume /oauth/authorize after login
- fix(visual-ci): stabilize PeopleColumn drop badge dimensions across OSes
- fix(visual-ci): bundle deterministic fonts, stabilize heights, and add Linux snapshot tooling
- docs: document Phase 34 Android sleep schedule (HOME-15928)
- feat(android): add sleep schedule UI, exact-alarm prompt, and translations
- feat(android): add sleep schedule AlarmManager and KioskActivity wake support
- feat(android): persist sleep schedule settings in KioskPreferences
- feat(android): add SleepSchedulePolicy and integrate KeepScreenOnPolicy
- docs(android): add sleep schedule implementation plan
- docs: add example dashboard screenshot to README
- docs(android): add sleep schedule design spec (HOME-15928)

## 0.14.3

- fix(cache,tests): purge all local/backend caches on reset and isolate tests to :memory: SQLite
- feat(pwa): auto-update PWA when online while preserving offline version (HOME-15901)
- fix(transitions): support ID-based transitions, per-issue discovery, Polish/English statuses, and 400 rollback
- fix: preserve issue rank and metadata on edit to prevent list jump

## 0.14.2

- fix: guard in-flight temp follow-ups, reject failed create replays, and preserve category-only transitions
- fix: harden temp-key cache preservation, timeout handling, Firestore doc IDs, and frontend reconciliation
- fix: fast-path online task creation, reliable sync events, and preserve requested status (HOME-15806)
- fix: prevent duplicate task creation and add unified TMP keys with issue aliases (HOME-15805)
- fix(celebration): stop all-tasks-done card animation after 2 minutes (HOME-15807)
- fix(frontend): wrap dense issue card metadata to prevent horizontal scroll (HOME-15804)

## 0.14.1

- fix(users): prune removed Jira users and deduplicate renamed users by accountId
- feat(settings): move theme switcher from header to settings view

## 0.14.0

- Added full multi-language support (English and Polish) across the Web Dashboard and Android Kiosk Companion app, defaulting to device system language
- Added per-device Language selector (System default / English / Polski) in Web Settings with instant offline switching and localized celebration UI, mascots, dates, and Polish pluralization
- Added Android OS per-app language preferences (Android 13+ system App languages picker with Android 8-12 in-app fallback) and automatic locale propagation into the Kiosk WebView

## 0.13.0

- Added 12 animated cartoon mascots for completed daily task boards (animated with tap-to-hop sparkle for children; static for parents) (HOME-15784)
- Added zero-collision grand celebration overlay when a child completes their final daily task (Undo-safe and offline-safe)
- Added per-device Celebrations settings with segmented Off/On sound selector and character picker (defaulting to daily Random rotation)

## 0.12.1

- feat(backend): link recreated recurring tasks with clones and is cloned by references (HOME-15717)

## 0.12.0

- feat: add online task completion statistics by week, month, and person with local date picker and header switcher (HOME-15718)
- feat(backend): handle recurring task cloning on Done transitions via UI and MCP with preserved priority and top rank (HOME-15717)
- feat(frontend): auto-refresh dashboard on midnight date rollover (HOME-15715)
- feat(frontend): add Tomorrow quick-date option alongside Today (HOME-15690)
- feat(android): auto-start kiosk app after device reboot (HOME-15721)
- feat(android): add toggle for wake screen lock when charger is unplugged (HOME-15659)

## 0.11.3

- feat(gemini): generate ai background images immediately for newly created tasks (HOME-15653)
- fix(ui): disable autofocus in edit modal and assignee select (HOME-15651)

## 0.11.2

- test: enhance full-stack integration tests with fake jira and playwright (HOME-15508)
- fix: resolve temporary issue keys promptly after task creation (HOME-15503)
- perf: enable instant PWA cache loading with background sync (HOME-15502)
- fix(ci): align visual regression screenshots with Ubuntu CI and prevent auto-flush during test

## 0.11.1

- style: format tests with ruff
- test(backend): isolate issue deletion test from shared fixtures
- fix(backend): configure basicConfig and jira_dashboard logger level to INFO
- feat(backend): add logging for outbox event broadcasts and websocket message transmissions
- test(backend): update all WebSocket test clients to supply last_seq and expect outbox_delta
- refactor(backend): remove legacy WebSocketHub broadcast and subscribed_connections
- feat(backend): route MCP tool mutations through monotonic outbox sequence
- feat(backend): sequence task deletions, comments, account types, and polling via outbox
- feat(backend): route Jira webhooks through monotonic outbox sequence
- feat(backend): require valid last_seq on /ws and reject with WS 1008

## 0.11.0

- fix(tests): restore both task sync and websocket offline tests in App.test.tsx
- fix(frontend): auto-flush offline outbox on websocket reconnect and clear pending badge
- docs: document GCP PubSub and MQTT outbox architecture under Phase 5.36
- feat(frontend): track lastSeenSeq and process WebSocket outbox_delta catchup
- feat(backend): add WebSocket outbox sequence catch-up and live streaming
- feat(backend): implement AsyncioEventRouter and lifespan event bus wiring
- feat(navigation): enable URL-based anchor navigation and direct backlog task modal access (HOME-15491)
- feat(backend): implement unified event bus with GCP PubSub and Mosquitto MQTT adapters
- feat(backend): add board outbox event storage and monotonic sequence control
- docs: add implementation plan for GCP PubSub and MQTT outbox architecture
- docs: add design spec for GCP PubSub, HA MQTT, and outbox architecture
- fix(router): handle loading state and sync delays for direct task URLs (HOME-15484)
- feat(backend): implement unified DATA_DIR and deterministic path resolution (HOME-15483)
- fix(ci): route GCP secret describe through run_cmd and add UndoSnackbar test teardown

## 0.10.2

- fix(addon): remove obsolete jira_webhook_secret from Home Assistant configuration
- fix(ui): prevent Android WebView black screen and card blink during view transitions

## 0.10.1

- feat(webhook): support Jira native X-Hub-Signature HMAC and add HA configuration option
- feat(gcp): include JIRA_WEBHOOK_SECRET in deployment secret provisioning
- test(visual): align visual regression snapshots with Ubuntu Linux CI rendering
- refactor(gcp): remove unused optional secret files from backup script
- feat(ci): add android companion app unit tests to local CI runner and github actions

## 0.10.0

- feat(webhook): automatic jira webhook registration and dual-mode cloudhook ingestion
- feat(android): import and integrate Android Kiosk companion application with lockscreen persistence, display zoom, and offline recovery
- feat(gemini): display image generation usage stats on dashboard
- feat(gemini): handle HTTP 429 rate limit errors gracefully with cooldown
- feat(mcp): default newly created task status to Ready
- feat(gcp): add secret manager backup and restore automation script
- fix(ui): prevent background image disappearing when marking task as done
- docs: document Android Kiosk companion application in README and AGENTS

## 0.9.1

- fix(ingress): prevent HTML fallback for missing static assets and fix Ingress base tag resolution
- feat(release): implement unified release automation script and agent workflow skill

## 0.9.0

- **Task Deletion with Confirmation**: Permanently delete tasks directly from the task edit/details screen with an interactive confirmation prompt, optimistic UI removal, and real-time synchronization across connected clients.
- **Linked Issues & Navigation**: Render linked Jira issues ("blocks", "is blocked by", "relates to") inside task details cards and dialogs with clickable badges for instant deep-linking and in-place navigation.
- **Mobile & PWA Safe Area Layouts**: Hardened viewport layouts for standalone PWA mode and iOS Safari with dynamic `env(safe-area-inset-*)` notches/home bars, responsive modal header offsets, and automatic viewport scrolling to keep form inputs fully visible when virtual keyboards open.
- **Translucent Destructive Action Styling**: Refined the modal cancel/close action button with a modern translucent red circular indicator for distinct visual clarity without clutter.
- **Storage Reset Hardening**: Added table existence checks during test and staging sync outbox resets for reliable database resets.

## 0.8.0

- **Serverless Persistence (Firestore & Google Cloud Storage)**: Native Google Cloud Firestore adapter for transactional multi-instance storage (board cache, outbox mutations, account types, and Gemini AI image metadata) and Google Cloud Storage (GCS) adapter for chore/task background image blobs, removing single-instance SQLite and Cloud Storage FUSE dependencies on GCP Cloud Run.
- **PWA Auto-Refresh & Instant Cache Invalidation**: Configured service worker network-first HTML revalidation with `updateViaCache: 'none'` and periodic 60-second update polling, coupled with granular server-side `Cache-Control` headers (immutable hashed assets, `no-cache` for HTML/service-worker/manifest) so client browsers and installed PWAs refresh immediately upon updates.
- **Application Version Display**: Added an "About" section in the full-screen Settings screen displaying the installed frontend application version and backend API build version badges.
- **Toggle AI Background Images**: Added a user setting toggle to show or hide AI-generated task background images on cards, conditionally visible only when Gemini AI is enabled.
- **Enhanced Home Tasks MCP**: Tasks created via MCP (e.g., from Gemini or other AI assistants) now automatically broadcast via WebSockets to all connected dashboard displays and return clickable dashboard URLs directly in the response.
- **Automated Cloud Run Provisioning**: Enhanced `scripts/deploy_gcp.py` with automated Firestore database creation, image storage bucket provisioning, IAM permissions, and volume cleanup.

## 0.7.0

- **Task Cloning**: Easily clone existing tasks directly from the task details/edit screen with pre-filled summary, description, assignee, and tags for rapid task creation.
- **Sticky Modal Headers**: Keep task creation and edit dialog action buttons ("Save" / "Create" and "Close" / "Cancel") pinned and accessible at the top while scrolling long forms.
- **Fluid Task Completion & Layout Transitions**: Smoothly animate task completion and card layout repositioning using CSS View Transitions for a polished and reactive user experience.
- **Quick Done with Undo**: Mark tasks done immediately on the board with a transient undo notification bar, giving quick recovery before synchronizing with Jira.
- **Top Placement & LexoRank Ranking**: Unified top placement when creating tasks from the UI or MCP tools, ensuring tasks added to the top are consistently ranked above existing items.
- **Home Tasks Model Context Protocol (MCP)**: Native integration for AI agents (e.g., Gemini) with tools to list, create, edit tasks, list assignable people, and OAuth 2.0 authentication.
- **Vibrant Celebrations**: Engaging celebratory confetti and star animations when children complete tasks.

## 0.6.0

- **Details Screen & Modal Improvements**: Replaced bottom action buttons in Edit and Create issue dialogs with easily accessible top header actions: primary "Save" / "Create" button on the far right and a dynamic zero-shift "Close" / "Cancel" toggle on the far left. Reordered fields so Assignee immediately follows Description and Issue Type is cleanly positioned at the bottom of the form.
- **Pending Transactions Management & Local Data Reset**: Added the ability to inspect and selectively delete individual pending offline transactions directly from the Connection Status dialog (`/status`), safely reverting uncommitted edits or purging locally created drafts. Added a one-click "Clear local data & re-fetch" control to reset stale caches and re-synchronize directly from Jira.
- **Retirement of "Home as Usual" Section**: Retired the separate "Home as Usual" column divider, normalizing daily recurring tasks (`recreate_after == "1d"`) into standard "To Do", Overdue, or In Progress sections for a simpler, less cluttered board layout while preserving full recurrence metadata.

## 0.5.0

- **People Board as Default View**: Streamlined dashboard views by establishing the People board as the primary default view alongside Backlog, retiring the separate status-column Kanban board. Navigating to `/board` or using legacy saved preferences smoothly redirects to `/people`.
- **Direct Card Details Navigation**: Clicking anywhere on an issue card directly opens the ticket details dialog (`EditIssueModal`), removing the redundant pencil edit icon and decluttering card headers while preserving isolated one-tap completion on the "Done" action button.
- **External Jira Link Streamlining**: Consolidated direct Jira navigation (`https://<domain>/browse/<KEY>`) into the ticket details dialog header, avoiding accidental tab opens during card clicks and touch scrolling.

## 0.4.0

- **URL-Based Navigation & Deep Linking**: Full browser history integration (History API) with dedicated URL routes for `/board`, `/backlog`, `/people`, `/task/{key}`, `/create`, `/settings`, and `/status`. Deep links resolve gracefully after cache/API load, browser back/forward buttons seamlessly update state without page reload, and SPA fallback serves `index.html` across all dynamic subpaths.
- **Dedicated Settings View & Account Classification**: Full-screen Settings screen (`/settings`) allowing classification of household/team members as Parent (default) or Child. Account types are persisted in backend SQLite storage (`/api/account-types`) and synchronized real-time via WebSocket events (`account_types_updated`) with offline caching.
- **"Show child" Filter Toggle**: One-tap filter toggle on Board and People views enabling parents to view tasks assigned to children in addition to their own and unassigned tasks, while ensuring child accounts only see tasks assigned directly to them.
- **Connection Status Diagnostics Modal**: Dedicated connection status dialog (`/status`) accessible by clicking the header connection badge, providing live WebSocket status, failure cause diagnostics, automatic reconnect retry countdown, and inspection of pending offline outbox mutations.
- **Bidirectional Atlassian Document Format (ADF) Engine**: Lossless conversion between Jira Cloud ADF JSON structures and Markdown text, supporting headings, bold, italics, strikethrough (`~~text~~`), inline code, links, bulleted/numbered lists, blockquotes, code blocks, horizontal rules, and task list checkboxes across issue descriptions and comments.
- **Filter Bar Avatars-First Visual Polish**: Positioned assignee avatars first in the filter bar with interactive click selection, visual ring indicators, and responsive mobile expandable quick-search input.
- **Shared Worktree Data & Developer Experience**: Automated symlinking and sharing of data directory, SQLite database schemas, and AI image cache across Git worktrees via `.githooks/post-checkout` and `scripts/setup_worktree_data.py`.

## 0.3.1

- **Home Assistant UI Gemini AI Configuration**: Exposed all Gemini AI background configuration options (`gemini_api_key`, `gemini_model`, `gemini_prompt_template`, `gemini_daily_limit`, `gemini_debounce_seconds`, `gemini_cache_retention_seconds`) in Home Assistant Add-on manifest with typed schema (`password?`, `str?`, `int?`).
- **Add-on UI Configuration Translations**: Added `addon/translations/en.yaml` providing clear titles and descriptive tooltips for all settings in the Home Assistant Configuration tab.
- **Robust Field Sanitization & Defaults**: Added sanitizing field validators ensuring blank or whitespace-only inputs gracefully fall back to default behavior without error.
- **Container Environment Templates**: Updated `.env.example`, `docker-compose.yml`, and `docker-compose.dev.yml` with `GEMINI_*` environment variables.

## 0.3.0

- **Dedicated "People" Board View**: Introduced a specialized "People" board organizing tasks into assignee columns, featuring 24-hour retention for completed issues, drag-and-drop reassignment, and scoped sortable drag identifiers.
- **Gemini AI Task Background Illustrations**: Whimsical, child-friendly task illustrations generated via Google GenAI (`gemini-3.1-flash-lite-image`) with SHA-256 deduplication, settling debouncing, daily quota caps (100/day), automatic 30-day cache pruning, and WCAG AAA readability gradient overlays.
- **Complete Team Member Discovery in "Assigned to Me"**: Integrated assignable team members from the backend and cached storage so all household and project members are selectable in the "Who is Me" filter, even when they currently have zero tasks assigned.
- **Browser State & View Tab Persistence**: Saved active user identity selection (`ha_jira_current_user`) and selected board view (`ha_jira_current_view`: Board, People, or Backlog) in `localStorage`, seamlessly restoring preferences across reloads and offline sessions.
- **Streamlined Column Cards & Contextual Backlog Controls**: Removed redundant status picker dropdowns from Board and People column cards for cleaner visual design and gesture safety, while retaining universal status selectors in the Backlog view and collapsible backlog panel.

## 0.2.1

- **Sidebar Visibility for Non-Admin Users**: Configured `panel_admin: false` in add-on manifest (`addon/config.yaml`), enabling the Jira dashboard panel in the Home Assistant sidebar for all household members and standard accounts without requiring administrator privileges.

## 0.2.0

- **Resilient Offline Synchronization & Two-Tier Outbox**: Local SQLite storage persistence with background `SyncWorker` processing pending rank and issue updates, frontend resilient offline queue (`flushOfflineQueue`), and visual synchronization status header badge.
- **LexoRank Drag-and-Drop Reordering**: Alphanumeric LexoRank sorting and sub-50ms optimistic vertical card reordering in both Kanban Board and Backlog views without card snapback or rollback.
- **Top-Rank Placement & Issue Creation Fidelity**: Guaranteed 100% field preservation on issue creation, resolved backlog status classification, and automatic top-rank positioning for newly created tasks with Jira Cloud sync reconciliation.
- **Full-Fidelity Assignee Management**: Support for unassigning issues (`assignee = null`), keyboard-accessible assignee search filtering, and resilient Jira Cloud account ID resolution.
- **Portaled DatePicker Component**: Modern dependency-free React 19 `DatePicker` rendered via `createPortal` with dynamic viewport collision detection, multi-year jump navigation (`<<`, `>>`), native year/month dropdown selectors, and two-way date clearing.
- **"Home as Usual" Daily Tasks Section**: Dedicated sub-section in the Ready column grouping daily recurring tasks (`recreate_after == "1d"`).
- **Persistent PWA Install Banner Dismissal**: Upgraded mobile install prompt dismissal persistence to `localStorage` across browser restarts.
- **Backend Robustness**: ISO timestamp parsing with timezone offsets during issue sorting, Jira Cloud assignee resolution resilience, and startup race condition prevention.

## 0.1.1

- Display Create Issue and Edit Issue screens as full-screen modal overlays on mobile viewports for enhanced touch usability.
- Optimized mobile header navigation with right-pinned Create action, compact icon-only navigation tabs with counter badges, and theme selector dropdown (Dark, Light, Kiosk).
- Concealed board title and sprint text on small viewports (<640px) to maximize horizontal room for search and actions.
- Header-integrated In-Progress drop target within the Ready column header bar, eliminating layout shift during drag operations.
- Enhanced touch drag interactions with segregated mobile touch sensor (press-and-hold delay) and desktop mouse sensor, container edge auto-scrolling, and `touch-manipulation` optimization.
- Streamlined live WebSocket status indicator into a compact pulsing dot badge on mobile viewports.
- Streamlined Add-on configuration schema by standardizing on Jira Cloud API token and agile boards.
- Visual regression testing stabilization with Playwright `toHaveScreenshot` snapshot assertions.
- Improved CI build resilience against Docker Hub registry rate limiting.

## 0.1.0

- Initial release of the Home Assistant Jira Dashboard Add-on.
- Native Home Assistant Ingress support with dynamic proxy URL resolution (`X-Ingress-Path`).
- Automatic Home Assistant theme design token bridge (`--primary-background-color`, `--card-background-color`, `--ha-card-background`, `--accent-color`).
- Multi-architecture 64-bit Docker container support (`aarch64`, `amd64`).
- Full support for both Jira Cloud (API token) and Jira Data Center / Server (Personal Access Token).
- Real-time WebSocket synchronization across mobile, desktop, and wallboard kiosks.
- Sub-50ms optimistic UI mutations with automatic rollback.
