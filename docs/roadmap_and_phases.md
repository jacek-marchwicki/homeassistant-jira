# 🗺️ Roadmap & Phases

This document details the architectural phases, delivered features, and evolutionary milestones of the **Home Assistant Jira Dashboard**.

---

- [x] **Phase 1: Project Scaffolding & Requirements**
  - [x] Initialize Git repository
  - [x] Define business needs and architecture vision
  - [x] Establish developer & agent guidelines (`AGENTS.md`)
- [x] **Phase 2: Technology Stack Selection & Design System**
  - [x] Evaluate and select Python backend framework (FastAPI + Pydantic v2 + uv)
  - [x] Evaluate and select Frontend framework (React 19 + TypeScript + Vite + Tailwind CSS v4 + Zustand + @dnd-kit + pnpm)
  - [x] Publish Architecture Decision Record ([`ADR-001`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/docs/architecture_decision_records/ADR-001-technology-stack.md))
  - [x] Define comprehensive [Design System](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/docs/design_system.md) with Home Assistant theme bridge
  - [x] Scaffold initial backend and frontend directory structures
- [x] **Phase 3: Core Implementation**
  - [x] Jira Cloud adapter and webhook parser
  - [x] WebSocket hub and client state reconciliation
  - [x] Responsive board and card components with optimistic UI
  - [x] Comprehensive unit and integration test coverage
- [x] **Phase 3.5: User Experience Polish & Issue Management**
  - [x] **Initial Board Loading State**: Display a dedicated, accessible progress indicator while sprint data is loading, preventing the flash of placeholder text ("Engineering Sprint Board", "Active Sprint 42") and sample columns
  - [x] **Issue Editing**: Full-stack capability to edit issue details (summary, issue type, priority, workflow status, assignee, story points, due date, start date) with sub-50ms optimistic UI updates, background Jira synchronization, WebSocket broadcast, and automatic rollback on failure
  - [x] **Issue Creation**: Direct issue creation modal accessible from the top navigation bar with optimistic UI state mutation (<50ms), field validation (summary, issue type, priority, destination status, assignee, story points, due/start dates), REST API endpoint (`POST /api/issues`), real-time WebSocket broadcast (`issue_created`), and duplicate resolution
  - [x] **Recent Done Column Filtering**: Refined the 'Done' column to display exclusively issues completed or updated within the last 2 days (<=48 hours or calendar threshold), preserving team focus on recent progress and preventing board clutter while retaining full historical issues in the backlog
  - [x] **Visual Screenshot Testing for Issue Dialogs**: Automated Playwright visual regression testing suite capturing full-viewport and isolated component snapshots for both Create Issue and Edit Issue modal dialogs across UI themes
  - [x] **Interactive Assignee Selector with Suggestions & Search**: Dedicated touch-friendly assignee picker for issue creation and editing with avatar previews, quick suggestion list populated from active board assignees, unassigned quick-toggle, instant search filtering, and custom assignee entry
  - [x] **'Recreate After' Interval Support**: Support for recurring task recreation intervals (e.g. '7d', '2 weeks', '1 month') across domain models, REST API (`PUT`/`POST`), WebSocket broadcasts, issue creation/editing dialogs, and issue card indicators
  - [x] **Issue Description Field Support**: Support for multi-line issue descriptions across domain models, Jira Cloud ADF (Atlassian Document Format) bidirectional text extraction and formatting, REST API creation and update payloads, optimistic board state management, Create and Edit issue modals with responsive textareas, and visual regression test coverage
  - [x] **Semantic Selectors with Icons & Unified Status Dropdown**: Custom, touch-friendly selectors with rich icons for 'Issue Type' (Story, Task, Bug, Subtask), 'Priority' (Highest, High, Medium, Low, Lowest), and a universal 'Status' selector used across Create Issue modals, Edit Issue modals, Kanban issue cards, and Backlog rows with properly padded chevrons, category icons, and visual regression snapshot verification
  - [x] **Multi-Attribute Search Filtering**: Enhanced real-time search across Issue Key, Issue Summary, and Issue Description fields, providing instant client-side filtering across both Kanban board and Backlog views with updated input affordance and visual regression verification
  - [x] **Configurable 'Who is Me' User Filter**: Interactive user picker attached to the "Assigned to Me" quick filter in the filter bar, enabling users to switch their active identity across board assignees with persistent `localStorage` state, display name badge, touch-friendly dropdown with avatar previews, and instant sub-50ms board and backlog filtering
  - [x] **Direct Jira Navigation via Issue Key**: Interactive hyperlinks on issue keys across Kanban cards, Backlog rows, and the Edit Issue dialog header with dedicated external link affordances, opening directly into Jira in a new tab (`target="_blank"`, `rel="noopener noreferrer"`), with isolated pointer event handling preventing accidental drag or modal triggers
  - [x] **Issue Comments Management (View, Add, Edit, Delete)**: Full-lifecycle comment management enabling users to view issue discussions, post new comments with active user attribution, perform inline edits, and delete comments with confirmation. Supported across backend REST APIs (`GET`/`POST`/`PUT`/`DELETE /api/issues/{key}/comments`), domain models (`JiraComment`), Jira Cloud ADF parsing, real-time WebSocket broadcast events (`comment_created`, `comment_updated`, `comment_deleted`), and automated Playwright visual screenshot regression testing
  - [x] **Issue Lifecycle Timestamps in Details Screen**: Dedicated metadata display of Created and Updated dates in the Edit Issue details dialog with calendar and clock indicators, formatted locale timestamps, domain model integration (`created_at` field on `JiraIssue`), Jira Cloud API parsing, and automated visual screenshot regression verification
  - [x] **Rich Text & Markdown Formatting in Issue Creation and Details**: Rich text markdown editor with formatting toolbar (Bold, Italic, Headings, Bullet Lists, Numbered Lists, Code Snippets, Blockquotes, Hyperlinks), keyboard shortcuts (Ctrl/Cmd+B, Ctrl/Cmd+I), selection preservation, dual 'Write' and 'Preview' tabs, and custom safe markdown parsing without heavy external dependencies across Create Issue and Edit Issue modals, backed by comprehensive unit tests and automated Playwright visual screenshot regression testing
  - [x] **Context-Aware Assignee Discovery & Clean Identity Modeling**: Replaced hardcoded static user placeholders with dynamic assignee discovery synthesized directly from live board issues and configurable user preferences, ensuring clean identity modeling across pickers, filters, and cards
  - [x] **Filter Bar Visual Rhythm & Control Standardization**: Harmonized control heights (`h-7`/`h-8` responsive) and vertical alignment across all filter components—including quick-filter pills, the "Assigned to Me" identity picker, toggle buttons, and search inputs—eliminating layout jitter, establishing consistent touch targets, and refining visual rhythm across viewports.
  - [x] **Create and Edit Issue Form Field Height Standardization**: Enforced consistent height (`h-10` / 40px) across all form inputs (summary, due date, start date, recreate interval) and custom semantic select triggers (Issue Type, Priority, Status, Assignee) in Create Issue and Edit Issue dialogs, eliminating vertical discrepancies.
  - [x] **Estimation-Free Workflow Support (Story Points Concealment)**: Streamlined Kanban cards, Backlog rows, view headers, and Create/Edit issue dialogs by cleanly concealing story point inputs and badges, allowing teams practicing estimation-free flow to focus purely on delivery without visual distraction.
  - [x] **Canonical Jira Issue Browse Link Normalization**: Ensured all issue hyperlinks across Kanban cards, Backlog rows, and Edit Issue headers reliably format as human-browsable links (`https://<domain>/browse/<KEY>`, e.g. `https://marchwicki.atlassian.net/browse/HOME-15103`), eliminating Atlassian API Gateway internal URLs (`api.atlassian.com`) and sanitizing redundant path suffixes, verified with unit tests and visual screenshot regression testing.
  - [x] **Comprehensive Multi-Page Issue & Comment Pagination**: Implemented complete multi-page pagination in the Jira Cloud adapter (`get_board_issues` and `get_comments`), paging through all issues via both Jira Agile API (`startAt`, `maxResults`, `total`, `isLast`) and standard/modern JQL search fallback (`nextPageToken`, `startAt`), removing the previous 100-issue limit so large backlogs and active boards load 100% of their issues, verified with unit tests and visual screenshot regression testing.
  - [x] **Epic Issue Type Classification & Recurrence Interval Suggestions**: Resolved issue type misclassification where Jira epics (e.g. `HOME-2200`) defaulted to tasks by introducing first-class `IssueType.EPIC` support across domain models, Jira Cloud client adapters, frontend types, purple lightning icon badges (`Zap`), and semantic type selectors. Added bidirectional parsing for recurrence intervals (`customfield_10027`) alongside one-tap suggestion chips (`1d`, `1w`, `1y`, `2y!`) and input hints matching real-world recurring Jira task schedules.
  - [x] **Edit Issue Modal Layout Hierarchy & Description Preview Polish**: Reorganized issue editing modal layout by repositioning creation and update timestamps immediately above the comments stream, introducing generous vertical spacing and a distinct border divider below primary action buttons, and configuring the markdown description editor to default to 'Preview' mode when viewing existing issues while preserving 'Write' mode for new issue creation, fully backed by unit tests and automated Playwright visual screenshot regression testing.
  - [x] **Consolidated In-Progress Tasks in Ready Column & 'Hide Epics' Filter**: Unified all uncompleted intermediate workflow tasks (e.g., "In Progress", "In Review") directly into the "Ready" / "To Do" column under a dedicated "In Progress" sub-section positioned below "Overdue" and "Expedited" tasks (hierarchical precedence: `Overdue` > `Expedited` > `In Progress` > `Other/Ready`). Added a default-enabled "Hide Epics" toggle pill to the filter bar, keeping the board uncluttered while allowing instant one-tap inspection of epic initiatives.
  - [x] **Header-Integrated 'In Progress' Drop Target with Zero Layout Shift & Workflow Column Concealment**: Concealed intermediate workflow columns ("In Progress", "In Review") from the board grid to preserve clean focus on actionable backlog and completed work. Integrated a sleek, high-visibility "In Progress" drop target directly into the Ready column header bar (`min-h-[38px]`) during drag operations. This architectural design eliminates vertical layout shifts (0px shift) for cards below, preventing jarring UI jumps during drag interactions while providing instantaneous, sub-50ms optimistic transitions to In Progress, backed by unit tests, Playwright E2E coverage, and visual regression snapshot verification (`ready-header-drop-target-inprogress.png`, `ready-drop-target-inprogress.png`, `ready-drop-target-inprogress-hover.png`, `ready-drop-target-inprogress-column.png`).
  - [x] **Touch vs. Mouse Drag Gesture Disambiguation & Viewport Edge Auto-Scrolling**: Solved mobile touch gesture conflicts between scrolling and dragging by segregating input sensors across Kanban and Backlog boards. Desktop environments utilize a zero-delay `MouseSensor` with a 5px movement threshold for instant drag responsiveness, while touch devices utilize a 250ms press-and-hold `TouchSensor` with an 8px cancellation tolerance, ensuring natural vertical scrolling without accidental drag activations. Configured responsive viewport edge auto-scrolling (`threshold: { x: 0.1, y: 0.15 }`, `acceleration: 10`) to smoothly scroll column lists when dragging items near top or bottom boundaries, and applied `touch-manipulation select-none` styles across cards to prevent text selection callouts. Verified through automated unit tests and mobile viewport visual regression testing (`mobile-touch-dnd-zero-shift.png`).
  - [x] **Mobile Responsive Navigation Header, Streamlined Controls & Scroll Stacking Hierarchy**: Optimized small screen viewports ($320\text{px}-414\text{px}$) by transitioning both the Top Navigation Header and Filter Bar into ultra-compact, single-row layouts (`flex-nowrap`, `overflow-x-auto no-scrollbar`), completely eliminating multi-line wrapping on mobile devices. Streamlined the mobile top header by concealing both the board title and sprint name ("Active issues") on mobile viewports to maximize horizontal space for interactive controls, switching Board and Backlog navigation tabs to icon-only buttons with counter badges, condensing live WebSocket status to a pulsing indicator, and converting the multi-button theme switcher into an elegant mobile dropdown selector. Pinned the primary "Create" action to the top-right corner (`ml-auto`) to mirror search placement in the filter bar. Resolved scroll stacking collisions by elevating Header stacking priority (`z-30`) over the filter section (`z-10`) with an opaque surface background (`bg-[var(--jira-surface)]`), ensuring cards and controls glide smoothly beneath the header. Decoupled both the "Who is Me" user selector and theme selector dropdowns to eliminate clipping inside scrollable containers, verified with 100% unit test coverage and automated Playwright visual regression snapshots (`component-header-mobile.png`, `mobile-theme-dropdown.png`, `component-filterbar-mobile.png`, `mobile-scrolled-under-header.png`, `mobile-320x568-compact.png`).
  - [x] **Linked Tasks & Relationship Navigation (Cloned, Blocked, Relates)**: Comprehensive support for displaying and interacting with linked Jira issues (e.g., "is cloned by", "clones", "is blocked by", "blocks", "relates to") positioned immediately above the Created and Updated metadata timestamps in the Edit Issue details dialog:
    - **Domain Models & Client Adapters**: Introduced `JiraLinkedIssue` and `JiraIssueLink` domain models with directional relationship semantics (`inward`/`outward`). Configured `issuelinks` field retrieval in the Jira Cloud adapter (`JIRA_ISSUE_FIELDS`), bidirectional link parsing in `_parse_issue`, SQLite caching via `raw_json` preservation, and direct issue lookup endpoint (`GET /api/issues/{key}`).
    - **Touch-Friendly & Accessible UI Component**: Developed `LinkedIssuesSection` presenting relationship tags, issue type glyphs (`IssueTypeIcon`), priority indicators (`PriorityIcon`), status pills (`StatusIcon`), and external Jira browse links with isolated event propagation to prevent accidental card navigation.
    - **Zero-Latency In-App Navigation**: Seamless one-tap navigation to linked issues in the dashboard modal (`openIssueByKey`) supporting both in-memory issues and on-demand retrieval, backed by automated unit tests, Playwright E2E integration tests, and visual screenshot regression verification (`component-linked-issues.png`).
- [x] **Phase 4: Home Assistant Integration & Packaging**
  - [x] **Home Assistant Add-on Packaging & Ingress Architecture (`config.yaml`, `build.yaml`, Ingress)**: Complete Home Assistant Add-on specification featuring official Add-on store repository registration ([`repository.yaml`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/repository.yaml)), multi-architecture build matrix (`aarch64`, `amd64` in [`addon/build.yaml`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/addon/build.yaml)), options schema supporting both Jira Cloud API tokens and Jira Data Center Personal Access Tokens ([`addon/config.yaml`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/addon/config.yaml)), embedded store documentation ([`addon/DOCS.md`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/addon/DOCS.md)), changelog ([`addon/CHANGELOG.md`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/addon/CHANGELOG.md)), and branding assets (`icon.png`, `logo.png`). Configured `panel_admin: false` in `addon/config.yaml` to ensure sidebar panel visibility is accessible to non-administrator household members and standard users. Implemented dynamic ASGI `DynamicIngressMiddleware` resolving `X-Ingress-Path` headers and rewriting `scope['root_path']` on the fly, paired with frontend relative asset pathing and client path resolution (`getBasePath`, `getApiUrl`, `getWsUrl`) ensuring seamless operation within Home Assistant dynamic web and mobile Ingress proxies without port forwarding.
  - [x] **Pre-Built Multi-Architecture GHCR Packaging & Zero-Git Local Builds**: Configured official pre-compiled multi-architecture container images hosted on GitHub Container Registry (`image: "ghcr.io/jacek-marchwicki/homeassistant-jira-{arch}"` in [`addon/config.yaml`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/addon/config.yaml)), enabling instant one-click installation from the Home Assistant Add-on store on low-power hardware (Raspberry Pi 4/5, Home Assistant Yellow/Green) without on-device compilation. Implemented multi-platform GitHub Actions workflow ([`.github/workflows/publish-images.yml`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/.github/workflows/publish-images.yml)) for automated publishing across `aarch64` and `amd64`. Standardized container definitions ([`Dockerfile`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/Dockerfile) and [`addon/Dockerfile`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/addon/Dockerfile)) to build directly from local source files (`COPY frontend/ ...`, `COPY backend/ ...`), allowing offline and local development with zero Git repository dependencies.
  - [x] **Standalone Docker Packaging & Container Orchestration (`Dockerfile`, `docker-compose.yml`)**: Production-hardened multi-stage [`Dockerfile`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/Dockerfile) packaging pre-built React 19 static distribution into a minimal Python 3.11-alpine runtime executed under an unprivileged non-root user (`appuser` UID 10001) with automated HTTP healthcheck probes. Provided production [`docker-compose.yml`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/docker-compose.yml) with automated restart policies and container health monitoring, hot-reloading development orchestration [`docker-compose.dev.yml`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/docker-compose.dev.yml) with live volume mounts, documented [`.env.example`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/.env.example) configuration template, optimized [`.dockerignore`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/.dockerignore), comprehensive automated packaging test suites in backend pytest/unittest and frontend Vitest, and Playwright visual regression snapshots capturing Home Assistant Ingress with host sidebar navigation (`home-assistant-ingress-embedded.png`), mobile companion app (`home-assistant-ingress-mobile.png`), and standalone web application (`standalone-docker.png`).
- [x] **Phase 5: Resilient Offline Synchronization & LexoRank Drag-and-Drop Issue Ranking**
  - [x] **LexoRank Issue Ranking, Drag-and-Drop Reordering & Resilient Offline Synchronization**: Full-stack Jira issue ranking using LexoRank ordering across both the Kanban Board and Backlog views with sub-50ms optimistic UI updates, persistent offline outbox queuing, and automatic bi-directional Jira synchronization:
    - **Native LexoRank Sorting**: Issues across Kanban columns and the Backlog list are deterministically sorted by Jira LexoRank strings (`rank`), with seamless fallback to creation timestamps and issue keys for legacy or unranked items.
    - **Optimistic Drag-and-Drop Reordering Without Rollback**: Engineered pure drag-end orchestration handlers (`handleKanbanDragEnd`, `handleBacklogDragEnd`) eliminating card snapbacks and unwanted column resets during vertical reordering. Dropping a card instantly computes its new relative position and updates the view in under 50ms.
    - **Collision-Free Fractional Midpoint Calculation**: Client-side rank calculation algorithm (`calculateRankBetween`) computes alphanumeric LexoRank midpoint keys between adjacent neighboring cards, accommodating insertion at the head (before lowest rank), tail (after highest rank), or between arbitrary existing keys without full-board reindexing.
    - **Dual-Layer Offline Outbox & Auto-Reconnection Draining**:
      - *Frontend*: When offline or disconnected, `rankIssueOptimistic` queues mutations into a resilient offline queue. Upon network restoration (`online` event), `flushOfflineQueue` replays queued operations in FIFO order with automatic deduplication, rolling back gracefully with non-blocking user feedback if rejected.
      - *Backend*: Persistent SQLite storage migration adding an indexed `rank` column and a durable `outbox` table. An asynchronous background `SyncWorker` processes pending rank updates with exponential backoff, jitter, and automatic retry reconciliation across Jira API downtime.
    - **Jira Cloud & Data Center API Adapter with Test Double**: Implemented `rank_issue` across Jira client adapters via the Jira Agile REST API (`/rest/agile/1.0/issue/{key}/rank`) supporting `rankBeforeIssue` and `rankAfterIssue` semantics, accompanied by `FakeJiraClient` deterministic test double support for offline testing.
    - **Real-Time WebSocket Synchronization**: State deltas are broadcast immediately over WebSockets as `issue_ranked` events, instantly reflecting rank adjustments across all connected wallboards, desktop displays, and mobile devices.
    - **Comprehensive Test Coverage & Visual Regression Snapshots**: Backed by 100% unit test coverage across LexoRank mathematics, optimistic Zustand mutations, SQLite persistence, and outbox workers, plus automated Playwright visual regression screenshots (`board-rank-reordered.png`, `backlog-rank-reordered.png`).
- [x] **Phase 5.5: Issue Creation Field Fidelity, Top-Rank Placement, Assignee Management & Persistent PWA Experience**
  - [x] **Issue Creation Field Fidelity & Backlog Misclassification Resolution**:
    - Guaranteed 100% fidelity across all fields during issue creation (`summary`, `issue_type`, `priority`, `status_category`, `status_name`, `status_id`, `assignee`, `story_points`, `due_date`, `start_date`, `recreate_after`).
    - Resolved a bug where newly created tasks selecting active column statuses (e.g. "Ready" / "To Do") were erroneously classified as Backlog issues; refined `isBacklogIssue` heuristics and status mapping to prioritize active board column assignments over general category heuristics.
  - [x] **Top-Rank Placement for Newly Created Tasks & Jira Sync Reconciliation**:
    - Newly created tasks automatically receive the highest priority LexoRank (calculated via fractional midpoint algorithm `calculateRankBetween(null, minRank)`) and are placed immediately at the top of their respective column/list in both Kanban and Backlog views with sub-50ms optimistic latency.
    - Preserved top-rank position after Jira Cloud synchronization: relative ranking (`rankBeforeIssue` targeting the top existing board issue) is automatically calculated and dispatched via the Jira Agile REST API, and post-creation reconciliation guards on backend adapters, SQLite storage, and frontend stores prevent Jira Cloud's default bottom-rank assignment from displacing newly created issues to the bottom.
  - [x] **Full-Fidelity Assignee Editing, Search & Unassignment**:
    - Fixed assignee updates in the Edit Issue dialog with seamless account ID tracking (`assignee_account_id`), keyboard-accessible search filtering, and full support for unassigning tasks (`assignee = null`) across frontend state, SQLite local storage, and Jira Cloud API synchronization (`fields["assignee"] = None`).
  - [x] **Persistent Mobile Install Prompt Dismissal**:
    - Upgraded mobile PWA install banner dismissal persistence from ephemeral session storage to `localStorage` (with session fallback), ensuring that once dismissed, the banner remains hidden across future browser sessions and device restarts.
  - [x] **Resilient Offline Outbox Queuing & Key Reconciliation**:
    - Offline issue creation generates temporary local items (`PROJ-TEMP-<timestamp>`), immediately renders them at the top rank, persists complete creation payloads to the SQLite outbox, and reconciles temporary IDs to permanent Jira keys upon background sync without card duplication.
    - Offline assignee mutations and unassignments are enqueued and safely drained upon network restoration.
  - [x] **Automated Screenshot Regression Test Coverage**:
    - Added comprehensive visual regression test cases covering the Edit Issue assignee search dropdown (`component-modal-edit-assignee-picker.png`), newly created top-ranked issues (`board-newly-created-issue-top-ranked.png`), and persistent mobile install banner dismissal (`mobile-install-banner-dismissed-persistent.png`), verified across all 39 Playwright visual snapshots.
- [x] **Phase 5.6: Date Picker Component, "Home as Usual" Daily Section & AI Development Workflow Skill**
  - [x] **Interactive Date Picker with Hybrid Input & Two-Way Clearability**:
    - Created lightweight, dependency-free React 19 `DatePicker` component ([`frontend/src/components/DatePicker.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/DatePicker.tsx)) supporting both Start Date and Due Date fields in Create and Edit modals.
    - Preserved seamless manual text entry (`YYYY-MM-DD` formatting with keystroke filtering and auto-clearing) alongside a keyboard-accessible popup calendar with month navigation and quick "Today" selection.
    - Added two-way date clearing: users can clear dates either manually (clearing input text or tapping the input clear 'X' button) or via the "Clear" button in the date picker popover.
    - Verified optimistic UI mutations and offline queuing for date edits (`offlineReactivity.test.ts`).
  - [x] **"Home as Usual" Daily Tasks Section in Ready Column**:
    - Added dedicated "Home as Usual" sub-section rendered between "In Progress" and "Other" within the "Ready" (To Do) column ([`frontend/src/components/KanbanColumn.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/KanbanColumn.tsx), [`frontend/src/utils/boardUtils.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/utils/boardUtils.ts)).
    - Automatically groups tasks that are "Active" (`isIssueActive(issue, now)`) and configured with daily recurrence (`recreate_after == "1d"`).
    - Styled with distinct Home icon and emerald color accents, collapsible section headers, and full drag-and-drop / ranking interoperability.
  - [x] **Jira Test Double Webhook Parsing for `recreate_after`**:
    - Enhanced `FakeJiraClient.process_webhook` ([`backend/src/jira_dashboard/adapters/jira_client.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/adapters/jira_client.py)) to parse recurrence fields (`customfield_10027`, `recreate_after`, `recreateAfter`) across simulated Jira webhook events.
  - [x] **AI Developer Workflow Skill**:
    - Created reusable AI skill ([`.agents/skills/implement-feature-workflow/SKILL.md`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/.agents/skills/implement-feature-workflow/SKILL.md)) documenting the full-cycle development workflow: Git worktree isolation, TDD unit & offline reactivity tests, end-to-end acceptance tests with fake Jira mock, visual screenshot regression, documentation updates, and pre-commit local CI validation.
  - [x] **Automated Acceptance & Visual Regression Coverage**:
    - Added offline reactivity unit tests (`frontend/src/store/offlineReactivity.test.ts`) and end-to-end acceptance tests 14 & 15 (`frontend/tests/integration/fullstack_e2e.spec.ts`).
    - Added visual regression tests in `frontend/tests/visual/screenshots.spec.ts` capturing the DatePicker popover in Edit Issue modal (`component-modal-edit-datepicker-open.png`) and the Home as Usual section (`ready-section-home-as-usual.png`, `ready-column-sections.png`).
- [x] **Phase 5.7: DatePicker Portal Architecture, Quick Year Navigation & Modal Date Ordering Alignment**
  - [x] **Portal-Based Popover Rendering & Collision Avoidance**:
    - Re-architected `DatePicker` popover to render via React 19 `createPortal` into `document.body`, completely escaping modal overflow boundaries (`overflow-y-auto` and `overflow-hidden` clipping).
    - Equipped with dynamic viewport collision detection: automatically flips above input when space below is limited, horizontally clamps to viewport edges, and tracks window resize and scroll events with zero truncation across all device sizes.
  - [x] **Quick Year Navigation & Direct Year Selection**:
    - Added quick year jump controls (`<<` and `>>`) allowing instant multi-year stepping without manual month-by-month cycling.
    - Integrated native styled Year and Month `<select>` dropdowns directly in the calendar header, enabling instant 1-click jumps across arbitrary multi-year spans (2-5+ years).
  - [x] **Date Order Alignment Across Modals**:
    - Aligned field ordering in `CreateIssueModal`: placed "Start Date" before "Due Date", matching `EditIssueModal` layout consistency.
  - [x] **Comprehensive Test Verification**:
    - Unit tests covering portal rendering, quick year navigation buttons, and dropdown year selection (`DatePicker.test.tsx`, `CreateIssueModal.test.tsx`).
    - Visual regression snapshots updated for the portaled DatePicker popover (`component-datepicker-popover.png`, `component-modal-edit-datepicker-open.png`).
- [x] **Phase 5.8: "People" Board with Assignee Columns & 24h Done Task Retention**
  - [x] **Dedicated "People" Board View & Assignee Columns**:
    - Introduced a third board view, **"People"** ([`frontend/src/components/PeopleBoard.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/PeopleBoard.tsx)), directly switchable from the top navigation header alongside "Board" and "Backlog".
    - Columns are organized by Assignee (Column 1 - Person 1, Column 2 - Person 2) synthesized from active issues, backend available users, and current user identity via `getAssigneesFromBoard`, ordering current user first followed by other team members alphabetically.
  - [x] **Universal Unassigned Task Visibility**:
    - Unassigned tasks are presented across every person column (`isAssignedToPersonOrUnassigned`), ensuring unassigned items remain immediately visible and actionable for all team members (mirroring the behavior of "Assigned to Me").
  - [x] **Ready-Style Task Hierarchy with All Statuses Represented**:
    - Every person column organizes tasks according to the "Ready" board hierarchy (`Overdue` > `Expedited` > `In Progress` > `Home as Usual` > `To Do` > `Done`), with all statuses visible.
  - [x] **24-Hour Done Task Retention with Crossed-Out Formatting**:
    - Tasks marked as "Done" remain visible in their assignee's column for 24 hours (`isDoneIssueWithinDays(issue, 1, now)`), rendered with crossed-out summary text (`line-through`), a green checkmark badge, and the last updated at timestamp. Tasks completed older than 24 hours are cleanly filtered out.
  - [x] **Drag-and-Drop Reassignment & Sub-50ms Offline Resilience**:
    - Dragging cards between person columns reassigns the issue to the target person optimistically in under 50ms with drag-and-drop orchestration (`handlePeopleDragEnd`), queuing changes into `offlineOutbox` when disconnected with rollback safety and automatic reconciliation.
  - [x] **Comprehensive Test Coverage & Visual Regression Snapshots**:
    - Added unit test suites for People utilities (`boardUtils.test.ts`), column components (`PeopleColumn.test.tsx`), board view (`PeopleBoard.test.tsx`), header navigation (`Header.test.tsx`), and offline reactivity (`offlineReactivity.test.ts`).
    - Added automated Playwright visual regression snapshots capturing the People Board on Desktop (`people-view-desktop.png`) and Mobile (`people-view-mobile.png`).
- [x] **Phase 5.9: Streamlined Column Cards & Contextual Backlog Status Control**
  - [x] **Status Picker Removal from Board & People Column Cards**:
    - Streamlined issue cards (`IssueCard`) across both "Board" workflow columns and "People" assignee columns by removing the embedded status select dropdown (`StatusSelect`), decluttering card headers and eliminating accidental status changes during card dragging or tapping.
    - Preserved direct one-tap Quick Action (`Done`) and Edit (`Pencil`) buttons on column cards for rapid completion and full-field updates.
  - [x] **Contextual Status Control in Backlog**:
    - Retained the universal status dropdown selector (`StatusSelect`) in `BacklogIssueRow` across both the dedicated **Backlog** board (`BacklogView`) and the collapsible **Backlog** panel at the bottom of the **Board** and **People** tabs (`BacklogPanel`), providing immediate status reassignment before or during sprint planning without having to drag items to the board.
  - [x] **Sub-50ms Optimistic Transitions & Offline Outbox Integrity**:
    - Maintained optimistic status mutations in Backlog rows with $<50\text{ms}$ latency and automatic queuing to `offlineOutbox` when disconnected (`ha_jira_offline_outbox_v1`), verified via unit and offline reactivity test suites.
  - [x] **Comprehensive Test Verification & Visual Regression Snapshots**:
    - Added dedicated unit test suite for `IssueCard` ([`frontend/src/components/IssueCard.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/IssueCard.test.tsx)) asserting card element rendering and verifying absence of status picker dropdowns.
    - Updated `KanbanBoard.test.tsx` verifying board column cards contain no select dropdowns while backlog controls maintain unique ID attributes.
    - Updated Full-Stack E2E acceptance tests ([`frontend/tests/integration/fullstack_e2e.spec.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/tests/integration/fullstack_e2e.spec.ts)) validating removal of status dropdowns from Board and People column cards, presence and functionality in Backlog View, and presence in the bottom Backlog panel.
    - Updated automated Playwright visual regression snapshots capturing Backlog row with open status selector (`component-backlog-row-status-picker.png`) and verified all 40 visual snapshots pass cleanly.
- [x] **Phase 5.10: Gemini AI Task Background Illustrations for Children**
  - [x] **Google GenAI Image Generation Client & Test Double**:
    - Created `GeminiImageClient` adapter interface ([`backend/src/jira_dashboard/adapters/gemini_client.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/adapters/gemini_client.py)) utilizing Google GenAI SDK (`google-genai`) with model `gemini-3.1-flash-lite-image` and aspect ratio `16:9` (`1280x720`).
    - Enforced kid-friendly illustration prompts ("whimsical, warm, colorful, friendly storybook illustration suitable for children...").
    - Implemented deterministic `MockGeminiImageClient` test double returning valid 1x1 PNG bytes for cost-free automated testing across backend unit, acceptance, Vitest, and visual regression suites.
  - [x] **Content Deduplication, Settling Debounce & Persistent Caching**:
    - Normalized SHA-256 content hashing (`compute_background_content_hash`) across issue summary, description, issue type, and labels.
    - Tiered cache architecture storing binary image assets on filesystem (`background_cache/<sha256>.png`) and metadata links in SQLite (`background_images`, `issue_background_links`, `gemini_daily_usage`).
    - Settling debouncing (`GEMINI_DEBOUNCE_SECONDS`, default 300s): returns existing cached images for recently updated tasks to prevent redundant AI generation while users edit descriptions.
    - Automatic 30-day cache pruning (`GEMINI_CACHE_RETENTION_SECONDS`, default 2,592,000s) removing unlinked or expired cache files on filesystem and SQLite.
  - [x] **Cost Controls, Daily Quota Caps & Graceful 204 Degradation**:
    - Enforced strict daily generation caps (`GEMINI_DAILY_LIMIT`, default 100/day) tracked atomically by UTC date in SQLite.
    - Graceful degradation: returns `204 No Content` when `GEMINI_API_KEY` is unset, daily quota is reached, or external generation encounters upstream errors, allowing frontend cards to render standard backgrounds without failure.
  - [x] **WCAG AAA Gradient Overlays & UI Polish**:
    - High-contrast multi-layer gradient overlays added to theme tokens (`--card-bg-overlay-light`, `--card-bg-overlay-dark`, `--card-bg-overlay-high-contrast`) in [`frontend/src/tokens/theme.css`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/tokens/theme.css) ensuring 100% WCAG AAA readability for text and status indicators across dark, light, and high-contrast modes.
    - React hook `useTaskBackground` ([`frontend/src/utils/useTaskBackground.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/utils/useTaskBackground.ts)) providing cached image resolution and smooth image load transitions.
    - Consistent visual integration across Kanban issue cards ([`frontend/src/components/IssueCard.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/IssueCard.tsx)) and Edit Issue modal header banner ([`frontend/src/components/EditIssueModal.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/EditIssueModal.tsx)).
  - [x] **Comprehensive Test Verification & Visual Regression Snapshots**:
    - Backend unit tests (`backend/tests/test_gemini_client.py`) and acceptance tests (`backend/tests/test_task_backgrounds.py`) covering deduplication, debouncing, daily quota enforcement, and pruning.
    - Frontend unit tests for hook (`useTaskBackground.test.tsx`), card integration (`IssueCard.test.tsx`), and edit modal banner (`EditIssueModal.test.tsx`).
    - Automated Playwright visual regression snapshots capturing cards with illustrations in dark and light themes (`component-issue-card-background.png`, `component-issue-card-background-light.png`) and the Edit Issue modal header banner (`component-edit-modal-header-background.png`).
- [x] **Phase 5.11: Complete "Assigned to Me" People Discovery & Browser View/Identity Persistence**
  - [x] **Complete Team Member Discovery in "Assigned to Me"**:
    - Resolved issue where only people with currently assigned board issues appeared in the "Assigned to Me" picker by integrating `availableUsers` (from backend `/api/users` and cached storage) into `FilterBar` via `getAssigneesFromBoard`.
    - All Jira assignable users and project team members are now visible in the "Who is Me" dropdown even if they currently have 0 issues assigned to them, complete with avatars and display names.
  - [x] **Persistent "Who is Me" Active Identity**:
    - When a user changes their "Assigned to Me" selection to another person, the choice is saved to browser `localStorage` (`ha_jira_current_user`).
    - The setting is restored when the browser is reopened or reloaded, and persists seamlessly even during offline mode.
  - [x] **Persistent Board View Tab ("Board", "People", or "Backlog")**:
    - The last selected view tab ("Board", "People", or "Backlog") is tracked and persisted to browser `localStorage` (`ha_jira_current_view`).
    - When reopening or refreshing the browser, the dashboard immediately restores the user's last selected board view with zero flicker.
  - [x] **Offline Cache for Available Team Members**:
    - `availableUsers` is included in `CachedBoardData` (`ha_jira_board_cache_v1`), allowing the "Who is Me" picker to display all team members immediately upon startup or when operating completely offline.
  - [x] **Comprehensive Test Verification**:
    - Unit tests in `FilterBar.test.tsx`, `boardStore.test.ts`, and `offlineReactivity.test.ts` verifying team member discovery, localStorage persistence, view tab restoration, and offline resilience.
    - Full-stack E2E Playwright integration test validating user switching in "Who is Me", view tab switching to "People", and persistence across browser reload.
    - 100% passing visual regression snapshot suite across 40 snapshots.
- [x] **Phase 5.12: Home Assistant Add-on UI Gemini Configuration & Translations**
  - [x] **Home Assistant Add-on Options & Typed Schema**:
    - Configured complete `gemini_*` configuration options and typed schema in [`addon/config.yaml`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/addon/config.yaml): `gemini_api_key` (`password?`), `gemini_model` (`str?`), `gemini_prompt_template` (`str?`), `gemini_daily_limit` (`int?`), `gemini_debounce_seconds` (`int?`), and `gemini_cache_retention_seconds` (`int?`).
  - [x] **Home Assistant Add-on Configuration UI Translations**:
    - Created [`addon/translations/en.yaml`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/addon/translations/en.yaml) providing human-readable names and explanatory descriptions for all configuration settings in the Home Assistant Add-on Configuration tab.
  - [x] **Documentation & Container Orchestration**:
    - Added dedicated Gemini AI configuration guide and Google AI Studio key acquisition steps to [`addon/DOCS.md`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/addon/DOCS.md).
    - Documented all `GEMINI_*` variables in [`.env.example`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/.env.example) and mapped them in [`docker-compose.yml`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/docker-compose.yml) and [`docker-compose.dev.yml`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/docker-compose.dev.yml).
  - [x] **Robust Empty-String Sanitization & Fallback**:
    - Added Pydantic field validators to `JiraDashboardSettings` in [`backend/src/jira_dashboard/config.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/config.py) ensuring empty or whitespace-only strings from Home Assistant forms safely fallback to standard defaults (`None` for API key, default model ID, and default prompt template).
  - [x] **Automated Test Coverage**:
    - Added comprehensive test assertions in [`backend/tests/test_packaging_and_addon.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_packaging_and_addon.py) and [`backend/tests/test_gemini_config.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_gemini_config.py).
- [x] **Phase 5.13: Filter Bar Style Polish: Assignee Avatars First & Mobile Expandable Search**
  - [x] **Assignee Avatars First on Filter Bar**:
    - Reordered the filter bar elements so that the Assignee Avatars group appears as the very first item, preceding "All Issues", "Active", and "Hide Epics".
  - [x] **Clickable Assignee Avatars with Active State Indicators**:
    - Rendered board assignees directly as interactive avatar buttons (`AssigneeAvatar`) on the bar with accessible tooltips and `aria-pressed` states.
    - One-tap selection: clicking an inactive avatar selects that user and enables the assignee filter, while clicking an active avatar deselects it and toggles the user filter off.
    - Active visual indicators: highlighted with a prominent theme ring (`ring-2 ring-[var(--jira-primary)]`) and full opacity.
    - Preserved dropdown chevron button for picking from the full available users list.
  - [x] **Mobile Expandable Quick Search**:
    - Replaced the static search input on mobile viewports (`< sm`) with a compact search icon button that expands to an overlaid full search input upon touch or click.
    - Automatically focuses the input when expanded and includes a dedicated clear/close button (`X`) and `Escape` key handler to collapse back.
    - Displays active accent border and color on the search icon button when a query is active while collapsed.
  - [x] **Comprehensive Test Verification & Visual Regression Snapshots**:
    - Unit tests in `FilterBar.test.tsx` verifying avatars-first ordering, avatar click interactions, and mobile search expand/collapse.
    - Full-stack E2E Playwright test validating assignee avatar filtering and toggle behavior.
    - Playwright visual regression snapshots capturing mobile expanded search (`component-filterbar-mobile-search-expanded.png`) and updated filter bar snapshots across 42 tests.

- [x] **Phase 5.14: URL-Based Navigation**
  - [x] **Routes**: Every navigable state maps to a URL so browser back/forward work: `/board`, `/backlog`, `/people`, `/task/HOME-123` (task modal), `/create` (create dialog), `/settings` (settings view), and `/status` (connection status modal). Implemented in [`frontend/src/utils/navigation.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/utils/navigation.ts) using the History API (no new dependency); `/` redirects to the last used view.
  - [x] **Store integration**: `boardStore` setters push history entries and update state immediately (optimistic, no latency); a `popstate` listener applies the URL back to state. Deep links to `/task/KEY` resolve once issues load (from offline cache, API or WebSocket); unknown keys fall back to the current view. Closing an overlay opened in-app goes back one entry so history does not grow.
  - [x] **Ingress / standalone**: Routes are resolved relative to the Ingress base path; `index.html` sets a runtime `<base href>` so relative assets load on deep links, and the backend serves `index.html` as an SPA fallback for unknown paths (`SPAStaticFiles`).
  - [x] **Offline**: Navigation is purely client-side and works offline using the cached board.
  - [x] **Tests**: [`navigation.test.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/utils/navigation.test.ts), URL navigation cases in `boardStore.test.ts`, and [`backend/tests/test_spa_fallback.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_spa_fallback.py).

- [x] **Phase 5.15: Child Accounts & "Show child" Switch**
  - [x] **Account Types**: Each person can be marked "Parent" (default) or "Child" in the "Who is Me" picker. Stored client-side in `localStorage` (`ha_jira_account_types`), keyed by lower-cased display name; updates apply instantly and work offline.
  - [x] **Filtering**: A child never sees unassigned tasks in "Assigned to Me" (Board/Backlog) or in their People column. Parents see own + unassigned tasks.
  - [x] **Show child switch**: Off-by-default switch in the filter bar (Board and People views) that adds child-assigned tasks to parents' views.
  - [x] **Tests**: `boardUtils.test.ts`, `boardStore.test.ts`, `FilterBar.test.tsx`.
  - [x] **Settings screen**: Account types are now managed in a dedicated "Settings" view (header gear button) instead of the "Who is Me" drop-down, which is back to its original behavior. Tests: `SettingsView.test.tsx`.
  - [x] **Full-screen Settings & shared backend storage**: Settings is now a full-screen page opened from an icon-only gear button in the header (route `/settings`, part of URL-based navigation; browser back returns to the previous screen). Account types are persisted in the backend SQLite `account_types` table (`GET/PUT /api/account-types`), broadcast to all clients via the `account_types_updated` WebSocket event, applied optimistically with rollback on failure, and cached in `localStorage` for offline start-up.

- [x] **Phase 5.16: Jira Rich Formatting (ADF <-> Markdown) for Descriptions & Comments**
  - [x] **Bidirectional Atlassian Document Format (ADF) Engine**:
    - Implemented [`backend/src/jira_dashboard/adapters/adf.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/adapters/adf.py) for lossless bidirectional conversion between Jira Cloud ADF JSON structures and Markdown text.
    - Preserves headings, bold, italics, strikethrough, inline code, links, bulleted lists, numbered lists, blockquotes, fenced code blocks, task list items, and horizontal rules.
    - Replaced legacy text squashing in [`backend/src/jira_dashboard/adapters/jira_cloud_client.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/adapters/jira_cloud_client.py) where Jira descriptions and comments were flattened into space-delimited text.
  - [x] **Frontend Rich Text Formatting Polish**:
    - Extended `renderRichText` in [`frontend/src/components/RichTextEditor.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/RichTextEditor.tsx) to support strikethrough (`~~text~~`), horizontal rules (`---`), and interactive task list checkboxes (`- [ ]`, `- [x]`).
    - Connected `renderRichText` into [`frontend/src/components/CommentsSection.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/CommentsSection.tsx) so comments render with full markdown formatting.
  - [x] **Comprehensive Test Verification**:
    - Backend unit tests in [`backend/tests/test_adf.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_adf.py) and [`backend/tests/test_jira_cloud_client.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_jira_cloud_client.py) verifying ADF parsing, serialization, and roundtripping.
    - Frontend component tests in [`frontend/src/components/RichTextEditor.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/RichTextEditor.test.tsx).
    - 100% passing local CI verification across all backend and frontend test suites.

- [x] **Phase 5.17: Connection Status Details Popup**
  - [x] **Clickable Connection Badge & /status Route**:
    - Clicking the header sync / live WebSocket badge opens [`ConnectionStatusModal`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/ConnectionStatusModal.tsx) (full screen on mobile, centered dialog on larger viewports, 44px touch targets).
    - Mapped to `/status` URL route with browser back/forward and Escape key support, matching the new navigation and overlay architecture.
  - [x] **Connection Diagnostics**:
    - Shows connected / reconnecting state, cause of the last failure (WebSocket error or close code, last sync error), live retry countdown, failed attempt count, and last connected / disconnected times.
    - `boardStore` tracks `connectionDetails` and `syncError`, populated by the WebSocket lifecycle in `App.tsx` and `flushOfflineQueue`.
  - [x] **Pending Changes**:
    - Lists every queued `offlineOutbox` mutation (action, issue key, time) or "Nothing pending". Read-only; no effect on optimistic latency or FIFO replay.
  - [x] **Test Coverage**:
    - `ConnectionStatusModal.test.tsx`, `navigation.test.ts`, and `boardStore.test.ts` covering closed, connected, disconnected-with-pending, close action, Escape key, and URL routing.

- [x] **Phase 5.18: Streamlined Board Card Interaction & Direct Details Navigation**
  - [x] **Direct Ticket Details Navigation on Card Click**:
    - Clicking anywhere on an issue card on the board now opens the ticket details screen (`EditIssueModal`), streamlining user workflow.
    - Preserved isolated pointer and click event propagation on the quick "Done" action button so marking a task complete transitions it without triggering the details modal.
  - [x] **Removal of Card Edit Icon & Board Jira Link**:
    - Removed redundant "Edit" pencil icon from board cards, decluttering the card header.
    - Removed the direct external Jira hyperlink from the issue key text on board cards, reserving direct Jira navigation (`https://<domain>/browse/<KEY>`) exclusively for the ticket details screen header.
  - [x] **Comprehensive Test Verification & Visual Regression Snapshots**:
    - Unit tests in [`IssueCard.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/IssueCard.test.tsx) and [`KanbanColumn.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/KanbanColumn.test.tsx).
    - Full-stack E2E integration tests in [`fullstack_e2e.spec.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/tests/integration/fullstack_e2e.spec.ts).
    - Playwright visual regression snapshots updated across 43 scenarios in [`screenshots.spec.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/tests/visual/screenshots.spec.ts).

- [x] **Phase 5.19: Worktrees Data Reusability & Shared Caches**
  - [x] **Shared Data Symlinking for Isolated Worktrees**:
    - Introduced [`scripts/setup_worktree_data.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/scripts/setup_worktree_data.py) and Git `post-checkout` hook linking worktree `data -> ../../data`.
    - Enables automatic sharing of SQLite database, schema migrations, and cached background pictures across all parallel branches and worktrees.
    - Tested in [`backend/tests/test_worktree_data_setup.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_worktree_data_setup.py).

- [x] **Phase 5.20: Removal of Kanban Board View & People Board Default**
  - [x] **Removal of Kanban Board (`/board`)**:
    - Completely removed the "Board" view and deprecated components (`KanbanBoard.tsx`, `KanbanColumn.tsx`, and associated tests).
    - Updated navigation routing in [`frontend/src/utils/navigation.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/utils/navigation.ts) so `VIEWS = ['people', 'backlog']`; requests to `/board` automatically resolve to the root route and redirect to `/people`.
  - [x] **People Board as Default View**:
    - "People" view (`/people`) is now the default root view in [`frontend/src/store/boardStore.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/store/boardStore.ts) and [`frontend/src/App.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/App.tsx).
    - Legacy cached view preferences in `localStorage` (`'board'`) cleanly fall back to `'people'`.
    - Streamlined view switcher in [`frontend/src/components/Header.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/Header.tsx) to toggle between "People" and "Backlog".
  - [x] **Full-Stack Automated Verification**:
    - Updated Vitest unit tests in `navigation.test.ts`, `boardStore.test.ts`, `offlineReactivity.test.ts`, and `Header.test.tsx` (36 test files, 330 tests passing).
    - Updated Playwright integration and E2E test suites in [`frontend/tests/integration/fullstack_e2e.spec.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/tests/integration/fullstack_e2e.spec.ts) (17/17 tests passing).
    - Updated Playwright visual regression snapshots in [`frontend/tests/visual/screenshots.spec.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/tests/visual/screenshots.spec.ts) (43/43 snapshots passing).

- [x] **Phase 5.21: Retirement of "Home as Usual" Section & Normalization into "To Do"**
  - [x] **Retirement of Dedicated "Home as Usual" Section**:
    - Resigned the separate "Home as Usual" section on the board and removed the section divider, icon, and special-case branching from [`frontend/src/components/PeopleColumn.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/PeopleColumn.tsx).
    - Daily routine tasks (`recreate_after == "1d"`) are now treated as regular tasks in the standard "To Do" list (or Overdue / Expedited / In Progress based on due date, priority, and status), simplifying the column layout and reducing visual clutter.
  - [x] **Domain Logic & Section Splitting Normalization**:
    - Streamlined `splitReadyIssues` and `splitReadyAndDoneIssues` in [`frontend/src/utils/boardUtils.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/utils/boardUtils.ts) by removing `homeAsUsual` group from `ReadySections` and `ReadyAndDoneSections`.
    - Removed `isIssueHomeAsUsual` helper while preserving full recurrence metadata (`recreate_after`) on task cards.
  - [x] **Full-Stack Automated Verification & Snapshot Cleanup**:
    - Updated Vitest unit test suites in `boardUtils.test.ts`, `PeopleColumn.test.tsx`, and `offlineReactivity.test.ts` (36 test files, 330 tests passing).
    - Updated Playwright full-stack E2E acceptance tests in [`frontend/tests/integration/fullstack_e2e.spec.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/tests/integration/fullstack_e2e.spec.ts) verifying daily routine tasks display in the standard "To Do" section.
    - Removed obsolete snapshot `ready-section-home-as-usual.png` and updated visual regression snapshots across all 43 scenarios in [`frontend/tests/visual/screenshots.spec.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/tests/visual/screenshots.spec.ts).

- [x] **Phase 5.22: Pending Transactions Management & Local Data Reset**
  - [x] **Individual Pending Transaction Removal**:
    - Users can inspect and selectively delete individual pending transactions directly from [`ConnectionStatusModal`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/ConnectionStatusModal.tsx) via an accessible trash button (`removePendingTransaction`).
    - If a locally created issue (`create_issue`) is removed from the outbox, the temporary issue is cleanly purged from state.
    - If a status transition, update, or rank change is removed and no other pending transactions remain for that issue, it safely reverts to its baseline pre-mutation state from `rollbackQueue`.
  - [x] **Detailed Transaction Changes Inspection**:
    - Each pending transaction card provides detailed insight into what is changing:
      - `transition_issue`: Target status and category (`Status: In Progress`).
      - `update_issue`: Detailed breakdown of changed fields (`Summary`, `Status`, `Priority`, `Type`, `Assignee`, `Start date`, `Due date`, `Description`).
      - `create_issue`: Summary, issue type, priority, and assigned user.
      - `rank_issue`: Explicit relative positioning (`Move before ...`, `Move after ...`, or `Reorder between ...`).
  - [x] **Reset & Re-sync Local Data**:
    - Added "Clear local data & re-fetch" control in [`ConnectionStatusModal`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/ConnectionStatusModal.tsx).
    - Purges outbox queue and board cache in `localStorage`, resets store rollback queues and sync errors, and refetches fresh board data from `/api/board` and `/api/users`.
  - [x] **Automated Testing & Visual Verification**:
    - Store unit tests in [`frontend/src/store/boardStore.test.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/store/boardStore.test.ts) covering removal of creations, status rollback, outbox cache persistence, and data reset.
    - Component interaction tests in [`frontend/src/components/ConnectionStatusModal.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/ConnectionStatusModal.test.tsx).
    - Offline reactivity tests in [`frontend/src/store/offlineReactivity.test.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/store/offlineReactivity.test.ts).
    - Playwright visual screenshot snapshot `modal-connection-status-pending-transactions.png` in [`frontend/tests/visual/screenshots.spec.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/tests/visual/screenshots.spec.ts) (44/44 tests passing).

- [x] **Phase 5.23: Details Screen UX Polish, Top Action Buttons & Field Reordering**
  - [x] **Easily Accessible Top Action Buttons & Left-Aligned Dismissal**:
    - Placed primary "Save" / "Create" button on the **far right** of the header bar.
    - Positioned the single dismissal action on the **far left** of the header bar, preceding the issue title, icon, and external Jira link.
    - Removed bottom action button rows from both [`EditIssueModal.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/EditIssueModal.tsx) and [`CreateIssueModal.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/CreateIssueModal.tsx), completely eliminating the need to scroll past long descriptions, form attributes, dates, or comments to save or discard changes.
  - [x] **Dynamic "Close" (Back Arrow) / "Cancel" (X) Zero-Shift Toggle**:
    - In pristine state (no unsaved edits), the far-left button renders as "Close" using an **ArrowLeft** back-arrow icon.
    - When the user enters any edits that can be saved or discarded (`isDirty`), the button smoothly transitions to "Cancel" using an **X** icon.
    - Both states share identical dimensions (`w-8 h-8`), padding, and flex properties, guaranteeing **zero UI layout shift** when toggling between pristine and dirty states.
  - [x] **Optimized Field Ordering**:
    - Positioned "Assignee" directly after "Description", allowing users reviewing an issue to immediately view or reassign ticket ownership without scanning past workflow statuses.
    - Positioned "Issue Type" as the last field at the bottom of the form (after "Recreate after"), de-emphasizing static ticket classification in favor of dynamic workflow fields (Status, Priority, Dates, Recurrence).
  - [x] **Full Test Coverage & Visual Regression Verification**:
    - Vitest unit tests in [`EditIssueModal.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/EditIssueModal.test.tsx) and [`CreateIssueModal.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/CreateIssueModal.test.tsx) covering field document order, dynamic ArrowLeft-to-X transition, zero-shift CSS class equivalence, Escape key handling, and top button submission (334/334 passed).
    - Full-stack Playwright E2E tests in [`frontend/tests/integration/fullstack_e2e.spec.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/tests/integration/fullstack_e2e.spec.ts) (17/17 passed).
    - Playwright visual regression snapshots in [`frontend/tests/visual/screenshots.spec.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/tests/visual/screenshots.spec.ts) capturing clean and dirty modal states (43/43 passed).

- [x] **Phase 5.24: Google Cloud Platform (Cloud Run) Deployment & Model Context Protocol (MCP)**
  - [x] **Remote Model Context Protocol (MCP) Server for Gemini Web & AI Assistants**:
    - Implemented JSON-RPC 2.0 Model Context Protocol server ("Home Tasks Manager", `home-tasks-manager`) supporting both modern **Streamable HTTP** (`POST /mcp`) and streaming **Server-Sent Events** (`GET /sse` and `POST /messages?session_id=...`).
    - Exposed eight specialized tools tailored for family task management:
      - `jira_get_board`: Returns tasks formatted identically to the People board (grouped by assignee, defaulting to active tasks, hiding epics and child account tasks, returning start/due/end dates, recreation recurrence, and dashboard URLs).
      - `jira_list_users`: Lists all available Jira users/assignees.
      - `jira_list_issues`: Searches and filters issues.
      - `jira_get_issue`: Retrieves single issue details with dashboard URLs (`/task/<KEY>`).
      - `jira_create_issue`: Creates new tasks with full field support matching GUI defaults and assignee assignment.
      - `jira_transition_issue`: Moves tasks across workflow categories/statuses.
      - `jira_assign_issue`: Reassigns task ownership to any team/family member.
      - `jira_add_comment`: Adds comments to issues.
    - Decorated with official MCP tool annotations: `readOnlyHint`, `destructiveHint`, `idempotentHint`, and `openWorldHint = False`.
    - Tested in [`backend/tests/test_mcp.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_mcp.py).
  - [x] **Google OAuth 2.0 & Identity Security**:
    - Pluggable authentication provider in [`backend/src/jira_dashboard/presentation/auth.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/presentation/auth.py) supporting `none`, `homeassistant`, and `gcp_oauth`.
    - Restricts access exclusively to authorized family Gmail accounts (`ALLOWED_EMAILS`), blocking unauthorized access with 403 Forbidden.
    - Verifies Google ID tokens using official `google-auth` library and issues secure, tamper-proof session tokens for web browsers.
    - Authenticated WebSocket endpoint protecting `/ws` in `GCP_OAUTH` mode (close code 1008).
    - Tested in [`backend/tests/test_auth.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_auth.py).
  - [x] **Budget-Friendly Serverless Persistence (Firestore & Google Cloud Storage)**:
    - Replaced heavy Litestream continuous WAL daemon and Cloud Storage FUSE mounts with lightweight, native serverless adapters:
      - **Cloud Firestore Adapter** ([`FirestoreStorage`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/adapters/firestore_storage.py)): Full implementation of [`StorageProtocol`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/adapters/storage_protocol.py) using the official `google-cloud-firestore` SDK. Fits comfortably within Firestore's Always Free tier (50,000 reads, 20,000 writes/day).
      - **Cloud Storage API Adapter** ([`GoogleCloudStorageBlobStorage`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/adapters/blob_storage.py)): Direct API upload/fetch of generated task background images using `google-cloud-storage` SDK, avoiding FUSE mounts and file locks completely.
    - Strictly environment-driven factory switching ([`adapters/factory.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/adapters/factory.py)): Automatically activates Firestore + GCS when `AUTH_MODE=gcp_oauth` or explicit env flags, while preserving purely local SQLite and filesystem disk storage on Home Assistant and local development.
    - Contract compliance tested with a shared test suite ([`backend/tests/test_storage_compliance.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_storage_compliance.py) and [`backend/tests/test_blob_storage_compliance.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_blob_storage_compliance.py)).
  - [x] **Zero-to-Minimal Cost Guarantee (< $2 USD / month)**:
    - Designed strictly around GCP's **Always Free Tier**:
      - Scale to zero (`--min-instances 0`).
      - CPU throttling allocated strictly during active requests.
      - Instance scaling cap (`--max-instances 2`).
      - Direct native HTTPS domain mapping avoiding the ~$18/month HTTP(S) Load Balancer trap.
  - [x] **Privacy & Secret Management Architecture**:
    - Zero email addresses or credentials stored in Git repository or committed code.
    - Credentials managed via local `.env.gcp` (git-ignored) and uploaded directly into encrypted **Google Cloud Secret Manager**.
    - Cloud Run mounts Secret Manager secrets at runtime.
  - [x] **Python Single-Command Deployment Automation**:
    - Implemented [`scripts/deploy_gcp.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/scripts/deploy_gcp.py) with subcommands `sync-secrets`, `deploy`, and `status`.
    - Tested in [`backend/tests/test_deploy_gcp.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_deploy_gcp.py).
  - [x] **Complete Deployment Documentation**:
    - Comprehensive guide published at [`docs/gcp_deployment.md`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/docs/gcp_deployment.md) and linked directly from [`README.md`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/README.md).

- [x] **Phase 5.25: Task Editing via MCP & Neutral Home Tasks Naming**
  - [x] **Neutral "Home Tasks" MCP Naming (Zero Jira Exposure)**:
    - Standardized all Model Context Protocol (MCP) tool names and schema descriptions under the neutral "Home Tasks" domain (`home_tasks_*`), completely eliminating external "Jira" terminology from MCP discovery and AI assistant prompts.
    - Exposed tools in `tools/list`: `home_tasks_get_board`, `home_tasks_list_users`, `home_tasks_list_tasks`, `home_tasks_get_task`, `home_tasks_create_task`, `home_tasks_edit_task`, `home_tasks_assign_task`, `home_tasks_transition_task`, and `home_tasks_add_comment`.
    - Maintained backward-compatibility aliases in `execute_tool` so existing scripts and client integrations continue functioning without interruption.
  - [x] **Comprehensive Task Editing Tool (`home_tasks_edit_task`)**:
    - Added dedicated task editing capability to the MCP server with support for updating `summary`, `description`, `task_type` / `issue_type`, `priority`, `status` (status name or status category transition), `assignee` (with user matching and unassign support), `start_date`, `due_date` / `end_date`, `recreate_after`, and `story_points`.
    - Synchronizes changes to Jira and updates local SQLite storage cache with updated task details and dashboard task URL (`/task/<KEY>`).
    - Covered by comprehensive unit tests in [`backend/tests/test_mcp.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_mcp.py) and verified across the local CI runner.

- [x] **Phase 5.26: Task Order Top-Placement & Deterministic Move-to-Top Ranking**
  - [x] **Deterministic Move to Top in Drag & Drop (PeopleBoard & BacklogView)**:
    - Fixed rank reordering in [`handlePeopleDragEnd`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/utils/boardUtils.ts): Dropping a card onto the first card or dropping onto the column container/header now places it at the top before the first card (previously it incorrectly ranked after the target card or ignored container drops).
    - Fixed [`handleBacklogDragEnd`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/utils/boardUtils.ts): Dropping cards onto list containers (`backlog-view-sprint-list`, `backlog-view-backlog-list`) ranks and moves tasks to the very top.
    - Upgraded [`calculateRankBetween`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/utils/boardUtils.ts): Successive rank-to-top calculations strictly decrease lexicographically across all complex Jira LexoRank formats without emitting punctuation or duplicating prefixes.
  - [x] **Unified Top-Placement for New Tasks (Board & MCP)**:
    - Introduced [`compute_top_rank_and_before_key`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/domain/models.py) in domain logic shared across backend API endpoints and MCP server.
    - Both board UI creations ([`boardStore.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/store/boardStore.ts) / `POST /api/issues`) and MCP tool calls (`home_tasks_create_task` in [`backend/src/jira_dashboard/presentation/mcp.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/presentation/mcp.py)) now automatically calculate the top rank and supply `rank_before_key`.
    - Handled boards with unranked issues gracefully: new tasks target the top real issue via `rank_before_key` and assign an initial top rank so they land deterministically at index 0.
    - MCP task creation now broadcasts `issue_created` to active WebSockets and maintains cache consistency so newly created tasks appear at the top immediately across all clients.
  - [x] **Comprehensive Automated Test Coverage**:
    - Vitest unit tests in `frontend/src/utils/boardUtils.test.ts` and `frontend/src/store/boardStore.test.ts` (38 test files, 365 tests passing).
    - Pytest backend suite in `backend/tests/test_mcp.py` and `backend/tests/test_domain_models.py` verifying MCP rank calculation, `rank_before_key` propagation, and WebSocket delta broadcast (199 tests passing).
    - 100% green local CI verification via `./scripts/run_ci_locally.py`.

- [x] **Phase 5.27: Delayed Mark-as-Done with Undo Snackbar**
  - [x] **Zero-Latency Optimistic UI with Delayed Jira Sync**:
    - Tapping the quick "Done" button on an issue card updates the UI state immediately (< 50ms) to Done, providing instantaneous visual feedback.
    - Postpones backend synchronization by 5 seconds, giving users a generous window to undo accidental taps before mutating Jira Cloud state.
    - If another issue is marked Done within the window, the prior issue is immediately flushed to the backend and the 5-second window starts for the new issue.
  - [x] **Accessible Undo Snackbar Component (`UndoSnackbar.tsx`)**:
    - Fixed floating notification at bottom-center adhering to the Design System tokens (`--jira-surface-elevated`, `--jira-border`, `--jira-text-primary`).
    - Features a 5-second linear progress countdown indicator, clear text label ("Marked KEY as Done"), and an accessible one-tap Undo button meeting the minimum $44 \times 44\text{px}$ touch target guideline.
    - Fully accessible with `role="status"` and `aria-live="polite"`.
  - [x] **Offline Resilience & Error Rollback**:
    - If the user clicks "Undo", the issue reverts immediately (< 50ms) to its original status with zero requests sent to Jira.
    - If the delayed timer expires while offline, the mutation is automatically captured in `offlineOutbox` (`ha_jira_offline_outbox_v1`) to sync upon reconnection.
    - If the backend rejects the change, the UI gracefully rolls back to the prior state with non-blocking error feedback.
  - [x] **Comprehensive Automated Test Coverage**:
    - Store tests in [`frontend/src/store/boardStore.test.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/store/boardStore.test.ts) covering immediate optimistic mutation, delayed sync, undo cancellation, rapid successive flushing, and offline outbox queuing.
    - Component unit tests in [`frontend/src/components/UndoSnackbar.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/UndoSnackbar.test.tsx), [`frontend/src/components/IssueCard.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/IssueCard.test.tsx), and [`frontend/src/App.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/App.test.tsx).
    - 100% green local CI verification via `./scripts/run_ci_locally.py`.

- [x] **Phase 5.28: Sticky Modal Headers for Task Creation and Task Edition**
  - [x] **Always-Visible Top Header during Content Scrolling**:
    - Upgraded both [`CreateIssueModal.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/CreateIssueModal.tsx) and [`EditIssueModal.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/EditIssueModal.tsx) to use structured flexbox containers (`flex flex-col overflow-hidden`).
    - Modal headers (`shrink-0 sticky top-0 z-10 bg-[var(--jira-surface)] border-b border-[var(--jira-border)]`) stay firmly pinned at the top whenever users scroll through long descriptions, comments, or form fields.
    - Title (with task issue key link in Edit modal) and action buttons (Close/Cancel on the left, Create/Save on the right) remain continuously visible and clickable at all scroll positions.
    - Form content and metadata sections are contained in dedicated scrollable content bodies (`flex-1 min-h-0 overflow-y-auto overscroll-contain`).
  - [x] **Preserved Theme & AI Background Banner Compatibility**:
    - Seamlessly supports task background banners in [`EditIssueModal.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/EditIssueModal.tsx) with rounded corner clipping on desktop and edge-to-edge coverage.
  - [x] **Comprehensive Automated Test Coverage**:
    - Unit tests in [`frontend/src/components/CreateIssueModal.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/CreateIssueModal.test.tsx) and [`frontend/src/components/EditIssueModal.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/EditIssueModal.test.tsx) verifying sticky header behavior and scrollable content separation (39 test files, 376 tests passing).
    - Playwright mobile modal scrolling tests in [`frontend/tests/visual/screenshots.spec.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/tests/visual/screenshots.spec.ts) verifying that header bounding boxes and action buttons remain visible at scroll position.
    - 100% green local CI verification via `./scripts/run_ci_locally.py`.

- [x] **Phase 5.29: Task Cloning Feature from Edit Task Screen**
  - [x] **Discrete Clone Action in Edit Task Screen**:
    - Added a "Clone task" button placed cleanly at the bottom of the form fields in [`EditIssueModal.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/EditIssueModal.tsx) (below Issue Type, above the metadata/comments divider).
    - Touch-friendly target ($\ge 44\text{px}$) with `Copy` icon and subtle secondary styling to avoid cluttering header actions.
  - [x] **Prefilled Create Task Screen**:
    - Clicking "Clone task" transitions to the [`CreateIssueModal.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/CreateIssueModal.tsx) with all fields prefilled from the task (summary, description, issue type, priority, status, assignee, start date, due date, recreate after interval).
    - If user modified any field values prior to clicking Clone, those updated values are accurately carried over into the clone dialog.
  - [x] **Clean Discard & Optimistic Creation Flow**:
    - Discarding task creation (Cancel, Escape key, backdrop click) safely dismisses the dialog with zero side effects or tasks created.
    - Submitting the form creates the task optimistically (<50ms) using `createIssueOptimistic`, assigning top rank and synchronizing to Jira in the background.
  - [x] **Automated Test Coverage & Verification**:
    - Unit tests in [`frontend/src/store/boardStore.test.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/store/boardStore.test.ts), [`frontend/src/components/EditIssueModal.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/EditIssueModal.test.tsx), and [`frontend/src/components/CreateIssueModal.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/CreateIssueModal.test.tsx).
    - Visual regression test coverage in [`frontend/tests/visual/screenshots.spec.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/tests/visual/screenshots.spec.ts).
    - 100% green local CI verification via `./scripts/run_ci_locally.py`.

- [x] **Phase 5.30: Application Version Display in Settings Screen**
  - [x] **Installed Version Display in Settings Screen (`SettingsView.tsx`)**:
    - Introduced a dedicated "About" section in the full-screen Settings page displaying the application name ("Jira Dashboard"), subtitle ("Home Assistant Integration"), and installed application version badge (`v0.7.0`).
    - Provides instant verification of installed app version for Home Assistant users and administrators directly from the UI without navigating to external Docker or supervisor dashboards.
  - [x] **Build-Time Version Injection & Backend Version Verification**:
    - Injected `__APP_VERSION__` directly from `package.json` into Vite's compiler definition (`vite.config.ts`), exported via [`frontend/src/utils/version.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/utils/version.ts).
    - Asynchronously verifies backend version against `/api/health`, displaying a secondary badge (`backend: v<version>`) if the backend version differs from the client bundle.
  - [x] **Offline Resilience & Zero Latency**:
    - Because the version string is embedded into the client bundle at build time, it renders immediately (<50ms) even when offline or disconnected.
    - If the backend health endpoint is unreachable, the installed client version continues to display smoothly without alerts or errors.
  - [x] **Comprehensive Automated Test Coverage**:
    - Unit tests in [`frontend/src/utils/version.test.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/utils/version.test.ts) and [`frontend/src/components/SettingsView.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/SettingsView.test.tsx).
    - Packaging tests in [`backend/tests/test_packaging_and_addon.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_packaging_and_addon.py) enforcing version parity across frontend `package.json`, backend `pyproject.toml`, and `addon/config.yaml`.
    - Automated Playwright visual regression tests in [`frontend/tests/visual/screenshots.spec.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/tests/visual/screenshots.spec.ts) covering Desktop Dark and Mobile viewports (`settings-view-desktop-dark.png`, `settings-view-mobile.png`).
    - 100% green local CI verification via `./scripts/run_ci_locally.py`.

- [x] **Phase 5.31: MCP Task Creation Live WebSocket Broadcast & Dashboard Task URLs**
  - [x] **Real-Time WebSocket Delivery on MCP Task Creation**:
    - Creating a task via Model Context Protocol (`home_tasks_create_task` tool via Streamable HTTP `POST /mcp` or SSE transport `/messages`) immediately dispatches an `issue_created` event over the WebSocket hub (`ws_hub.broadcast`) to all connected dashboard browsers.
    - WebSocket delta payload delivers `event: "issue_created"`, `issue_key`, `status_name`, `status_category`, `dashboard_url`, and the complete JSON-serialized issue model.
    - Also extended WebSocket broadcast to task edits (`home_tasks_edit_task`), assignments (`home_tasks_assign_task`), and status transitions (`home_tasks_transition_task`).
  - [x] **Direct Dashboard Task URLs in MCP Tool Return**:
    - The MCP tool response returns the direct deep link to the dashboard task (`/task/{key}`) under `url`, `task_url`, and `dashboard_url`.
    - Tool schema description in `AVAILABLE_TOOLS` explicitly indicates that the created task details and direct dashboard task URL are returned.
    - Supports configurable canonical base URL via `DASHBOARD_URL` (or `DASHBOARD_BASE_URL` / `PUBLIC_URL`) in application settings and environment, seamlessly falling back to incoming request proxy headers (`x-forwarded-proto`, `x-forwarded-host`, `root_path`).
  - [x] **Frontend Real-Time State Reconciliation & Cache Persistence**:
    - Incoming `issue_created` WebSocket events sort newly created tasks to the top according to top rank.
    - Dynamically appends any new assignee to `availableUsers` so their column immediately displays on the People board without requiring a page refresh.
    - Persists the newly arrived task into localStorage board cache (`ha_jira_board_cache_v1`).
    - Automatically resolves any pending `/task/KEY` deep link route to open the task details modal immediately.
  - [x] **Comprehensive Automated Test Coverage**:
    - Integration tests in [`backend/tests/test_mcp.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_mcp.py) verifying WebSocket event broadcast, dashboard task URL construction, and `DASHBOARD_URL` configuration.
    - Frontend store tests in [`frontend/src/store/boardStore.test.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/store/boardStore.test.ts) verifying real-time WebSocket reconciliation, user listing expansion, and cache persistence.
    - 100% green local CI verification via `./scripts/run_ci_locally.py`.

- [x] **Phase 5.32: Red Circular Background for Destructive Cancel "X" Action on Task Modals**
  - [x] **Destructive Visual Cue for Cancel "X" Button**:
    - When users edit fields in [`CreateIssueModal.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/CreateIssueModal.tsx) or [`EditIssueModal.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/EditIssueModal.tsx), the top-left navigation button switches from the neutral Close back arrow (`ArrowLeft`) to the destructive Cancel button (`X`).
    - Upgraded the Cancel button styling to feature a circular red background (`rounded-full bg-red-500/20 text-red-600 dark:text-red-400 hover:bg-red-500/30 hover:text-red-700 dark:hover:text-red-300 transition-colors cursor-pointer shrink-0`), cleanly communicating that clicking the button will discard unsaved form edits without being overly alarming.
  - [x] **Accessible Contrast & Visual Hierarchy**:
    - Provides high-contrast red glyph over a refined translucent red circle adhering to WCAG 2.1 AA accessibility standards across both light and dark themes as well as AI banner backgrounds.
    - Preserves fixed 32x32px (`w-8 h-8`) touch and click bounding box, preventing any layout shift in the modal header.
  - [x] **Automated Test Coverage & Visual Regressions**:
    - Unit tests in [`frontend/src/components/CreateIssueModal.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/CreateIssueModal.test.tsx) and [`frontend/src/components/EditIssueModal.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/EditIssueModal.test.tsx) verifying presence of `rounded-full`, `bg-red-500`, and `text-red` when form is dirty.
    - Playwright visual regression snapshots updated in [`frontend/tests/visual/screenshots.spec.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/tests/visual/screenshots.spec.ts) (`component-modal-edit-dirty.png`, `component-modal-create-description.png`).
    - 100% green local CI verification via `./scripts/run_ci_locally.py`.

- [x] **Phase 5.33: Task Deletion with Confirmation & Real-Time Sync**
  - [x] **Red Danger Delete Task Action in Edit Screen (`EditIssueModal.tsx`)**:
    - Placed a dedicated "Delete task" button in the secondary action row immediately following "Clone task", styled with red danger tokens (`text-red-400`, `border-red-500/30`, hover `bg-red-500/10`) and a `Trash2` icon.
    - Preserves touch-target compliance ($\ge 44\text{px}$) across mobile, tablet, and desktop viewports.
  - [x] **Two-Step Destructive Confirmation Prompt**:
    - Clicking "Delete task" smoothly replaces the button with an in-place confirmation prompt: *"Delete task?"* alongside a prominent red *"Delete"* confirm button and a *"Cancel"* button to prevent accidental deletions.
    - Clicking "Cancel" instantly restores the button state without mutating state or triggering network requests.
    - Confirming deletion closes the modal and removes the issue optimistically.
  - [x] **Optimistic UI (<50ms) with Rollback & Outbox Offline Resilience**:
    - `deleteIssueOptimistic(issueKey)` removes the issue from local state in $<50\text{ms}$ while enqueuing previous state to `rollbackQueue`.
    - If the backend or Jira rejects the deletion, state is gracefully restored and an error message is surfaced.
    - When offline, enqueues a `'delete_issue'` transaction to `offlineOutbox` (`ha_jira_offline_outbox_v1` in `localStorage`), which automatically drains via `flushOfflineQueue` upon reconnection.
  - [x] **Backend & Jira Cloud REST Integration**:
    - Added `delete_issue(self, issue_key: str) -> bool` to `JiraClient` protocol, `FakeJiraClient`, and `JiraCloudClient` (`DELETE /rest/api/3/issue/{key}`).
    - Added `DELETE /api/issues/{key}` endpoint in [`main.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/presentation/main.py) which cleans up Jira, local SQLite cache (`storage.delete_issue(key)`), and broadcasts `{"event": "issue_deleted", "issue_key": key}` over WebSocket to connected clients.
  - [x] **Comprehensive Automated Test Coverage & Local CI Verification**:
    - Backend unit tests in [`backend/tests/test_jira_client.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_jira_client.py), [`backend/tests/test_jira_cloud_client.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_jira_cloud_client.py), and [`backend/tests/test_api.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_api.py).
    - Frontend unit and offline reactivity tests in [`frontend/src/store/boardStore.test.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/store/boardStore.test.ts), [`frontend/src/store/offlineReactivity.test.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/store/offlineReactivity.test.ts), and [`frontend/src/components/EditIssueModal.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/EditIssueModal.test.tsx).
    - Visual regression test coverage in [`frontend/tests/visual/screenshots.spec.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/tests/visual/screenshots.spec.ts).
    - 100% green local CI verification via `./scripts/run_ci_locally.py`.

- [x] **Phase 5.34: Mobile Layout Safe-Area Insets, PWA Compatibility & Virtual Keyboard Scrollability**
  - [x] **Safe-Area Top Inset Padding for App & Modal Headers**:
    - Configured App Header ([`Header.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/Header.tsx)), Settings Header ([`SettingsView.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/SettingsView.tsx)), and Task Modal Headers ([`CreateIssueModal.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/CreateIssueModal.tsx), [`EditIssueModal.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/EditIssueModal.tsx)) with `pt-[calc(0.5rem+env(safe-area-inset-top,0px))]` / `pt-[calc(1rem+env(safe-area-inset-top,0px))]`.
    - Enables headers to extend seamlessly edge-to-edge underneath translucent device status bars while ensuring interactive buttons (navigation, settings, close, create/save) are safely displayed below the status bar.
  - [x] **Safe-Area Bottom Inset Padding for Mobile Screen Content & Navigation Buttons**:
    - Added bottom inset padding (`pb-[calc(1rem+env(safe-area-inset-bottom,0px))]` / `pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))]` / `pb-[calc(2rem+env(safe-area-inset-bottom,0px))]`) to [`PeopleBoard.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/PeopleBoard.tsx), [`BacklogView.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/BacklogView.tsx), [`SettingsView.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/SettingsView.tsx), and [`UndoSnackbar.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/UndoSnackbar.tsx).
    - Screen content renders edge-to-edge behind translucent system navigation buttons / home indicator, but when scrolled to the bottom, all task cards and controls are completely visible and clear of system navigation buttons.
  - [x] **Mobile Virtual Keyboard Tracking & Bottom Scrollability in Create/Edit Task Screens**:
    - Added `interactive-widget=resizes-content` to the viewport meta tag in [`index.html`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/index.html) for Chromium-based mobile browsers.
    - Created [`useMobileViewport.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/utils/useMobileViewport.ts) hook tracking `window.visualViewport` dimensions, keyboard appearance, and standalone PWA mode across mobile platforms (including iOS Safari and WebKit).
    - Dynamically constrains the full-screen modal dialog's height on mobile to `visualViewport.height`, placing the scroll container's bottom edge directly above the virtual keyboard.
    - Automatically brings focused input fields into view via `onFocusCapture`, ensuring form fields and selectors down to the very bottom are fully scrollable and visible when the keyboard appears.
  - [x] **PWA Standalone Mode & Theme Color Synchronization**:
    - Document background overflow locking and window scroll reset prevent modal displacement on iOS PWAs.
    - Dynamic `<meta name="theme-color">` updates in [`themeBridge.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/tokens/themeBridge.ts) ensure system status bar matches the active theme seamlessly.
  - [x] **Comprehensive Automated Test Coverage & Verification**:
    - Unit tests in [`frontend/src/utils/useMobileViewport.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/utils/useMobileViewport.test.tsx), [`frontend/src/components/Header.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/Header.test.tsx), [`frontend/src/components/CreateIssueModal.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/CreateIssueModal.test.tsx), [`frontend/src/components/EditIssueModal.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/EditIssueModal.test.tsx), [`frontend/src/components/PeopleBoard.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/PeopleBoard.test.tsx), [`frontend/src/components/BacklogView.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/BacklogView.test.tsx), [`frontend/src/components/SettingsView.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/SettingsView.test.tsx), and [`frontend/src/components/UndoSnackbar.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/UndoSnackbar.test.tsx).
    - Updated Playwright visual regression snapshots in [`frontend/tests/visual/screenshots.spec.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/tests/visual/screenshots.spec.ts).
    - 100% green local CI verification via `./scripts/run_ci_locally.py`.

- [x] **Phase 5.35: Fast Unified Release Automation Script & Skill**
  - [x] **Release Automation CLI Script ([`scripts/release.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/scripts/release.py))**:
    - Automates the full dual-deployment release lifecycle across Home Assistant Add-on / GHCR multi-architecture container images and Google Cloud Platform (Cloud Run).
    - Automatically bumps and keeps 13 repository version manifests synchronized in lockstep (`addon/config.yaml`, `addon/build.yaml`, `addon/CHANGELOG.md`, `backend/pyproject.toml`, `backend/src/jira_dashboard/__init__.py`, `backend/src/jira_dashboard/adapters/jira_cloud_client.py`, `backend/src/jira_dashboard/presentation/main.py`, packaging tests, frontend `package.json`, frontend `APP_VERSION` utils, and settings view tests).
    - Generates markdown changelog entries and release notes directly from conventional Git commits since the previous tag.
    - Runs mandatory pre-release local CI verification (`./scripts/run_ci_locally.py`) guaranteeing 100% test pass rate.
    - Creates Git commits, annotated tags `vX.Y.Z`, pushes to remote, and publishes GitHub Releases via `gh release create`.
    - Deploys to GCP Cloud Run via `scripts/deploy_gcp.py deploy`.
    - Supports CLI flags: `--bump patch|minor|major`, `--version X.Y.Z`, `--dry-run`, `--skip-ci`, `--home-assistant-only`, `--skip-gcp`, and `--gcp-only`.
  - [x] **Agent Skill ([`.agents/skills/release-app-workflow/SKILL.md`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/.agents/skills/release-app-workflow/SKILL.md))**:
    - Complete workflow documentation and operational guidance for AI agents and human contributors to execute dual-target releases rapidly and safely.
  - [x] **Comprehensive Automated Test Coverage**:
    - Unit tests in [`backend/tests/test_release_script.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_release_script.py) verifying semver calculations, manifest updates, changelog formatting, and CLI `--dry-run` behavior.
    - 100% green local CI verification via `./scripts/run_ci_locally.py`.

- [x] **Phase 5.36: CI Test Fixes: GCP Secrets Backup Mocking & Frontend Test Teardown Lifecycle**
  - [x] **Hermetic GCP Secrets Backup Mock Compatibility**:
    - Replaced direct `subprocess.run` with `run_cmd` in [`scripts/backup_secrets_gcp.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/scripts/backup_secrets_gcp.py) wrapped in `try/except (subprocess.CalledProcessError, OSError)`, preventing `FileNotFoundError: [Errno 2] No such file or directory: 'gcloud'` on systems without Google Cloud CLI.
    - Added unit test assertion in [`backend/tests/test_backup_secrets_gcp.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_backup_secrets_gcp.py) ensuring Secret Manager `describe` commands are routed through mockable `run_cmd`.
  - [x] **Frontend Component Test Teardown & Timer Lifecycle Cleanup**:
    - Added `afterEach` hook to [`frontend/src/components/UndoSnackbar.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/UndoSnackbar.test.tsx) unmounting the React DOM root (`root.unmount()`) and resetting Zustand store state (`useBoardStore.setState({ pendingQuickDone: null })`).
    - Eliminates unhandled `ReferenceError: window is not defined` timer exceptions occurring when component intervals fire after Vitest/happy-dom environment teardown.
  - [x] **Comprehensive Verification**:
    - 100% green local CI pipeline verification via `./scripts/run_ci_locally.py`.

- [x] **Phase 5.37: Outbox Notification Architecture with GCP PubSub & Home Assistant MQTT (HOME-15405)**
  - [x] **Outbox Pattern & Monotonic Sequence Control**:
    - Created durable outbox event log (`outbox_events`) and monotonic stream sequence counter (`board_streams`) across SQLite storage ([`storage.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/adapters/storage.py)) and Cloud Firestore ([`firestore_storage.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/adapters/firestore_storage.py)).
    - Storage methods `append_board_event`, `get_board_events_since`, and `get_latest_board_seq` guarantee strictly monotonic sequencing ($1, 2, 3, \dots$) per board.
  - [x] **Pluggable Event Bus Abstraction (`EventBusProtocol`)**:
    - Pluggable event bus ([`event_bus.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/adapters/event_bus.py)) with `InMemoryEventBus` (local dev & tests), `GCPPubSubEventBus` (Cloud Run multi-instance fanout via ephemeral subscriptions), and `MosquittoMQTTEventBus` (Home Assistant native MQTT broker integration).
    - Factory function `create_event_bus` dynamically instantiates the bus based on `EVENT_BUS_BACKEND` (`"none"`, `"in_memory"`, `"gcp_pubsub"`, `"mqtt"`).
  - [x] **Asyncio In-Memory Event Router & Mutation Broadcasting**:
    - Implemented `AsyncioEventRouter` ([`event_router.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/presentation/event_router.py)) routing wake-up pulses to in-memory subscription queues.
    - Integrated event router lifecycle into FastAPI startup/shutdown lifespan.
    - Added outbox event recording and event bus publication across all issue mutations (`transition_issue`, `rank_issue`, `update_issue`, `create_issue`, and `_sync_broadcast`).
  - [x] **WebSocket Resilient Outbox Catch-Up & Live Outbox Delta Streaming**:
    - Upgraded `/ws` endpoint with `board_id` and `last_seq` query parameters.
    - On connection, replays missed events as `outbox_delta` followed by `catchup_complete` with `synced_seq`, then delivers live outbox deltas.
    - Preserves 100% backward compatibility for legacy clients without `last_seq`.
  - [x] **Frontend Sequence Tracking & Automatic Outbox Catchup**:
    - [`boardStore.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/store/boardStore.ts) tracks `lastSeenSeq` monotonically across `outbox_delta` and `catchup_complete` events and persists to local cache.
    - [`App.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/App.tsx) supplies `board_id` and `last_seq` to `getWsUrl()` on connection and auto-reconnect, ensuring zero missed events across network hiccups or container restarts.
  - [x] **Reconnection Offline Outbox Auto-Flush**:
    - Added automatic draining of pending offline changes via `flushOfflineQueue()` on WebSocket reconnection (`socket.onopen` and `setWsConnected(true)`), resetting `syncStatus` from `'offline'` back to `'synced'` once drained.
  - [x] **Comprehensive Automated Test Coverage & Verification**:
    - Unit tests in [`test_board_outbox_storage.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_board_outbox_storage.py), [`test_event_bus.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_event_bus.py), [`test_event_router.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_event_router.py), and [`test_websocket_outbox_catchup.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_websocket_outbox_catchup.py).
    - Frontend tests in [`boardStore.test.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/store/boardStore.test.ts), [`paths.test.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/utils/paths.test.ts), [`offlineReactivity.test.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/store/offlineReactivity.test.ts), [`Header.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/Header.test.tsx), [`ConnectionStatusModal.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/ConnectionStatusModal.test.tsx), and [`App.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/App.test.tsx).
    - 100% green local CI verification via `./scripts/run_ci_locally.py`.

---

### Phase 14: Android Companion App CI & Local Verification Pipeline Integration

- **Overview**:
  Integrated Android unit tests (`./gradlew test`) into both the GitHub Actions CI workflow (`ci.yml`) and the local CI runner (`scripts/run_ci_locally.py`), guaranteeing automated verification of the Android companion application alongside backend and frontend test suites.
- **Key Enhancements**:
  - **GitHub Actions CI Workflow (`.github/workflows/ci.yml`)**:
    - Added dedicated `android` job running on `ubuntu-latest` with JDK 17 (`actions/setup-java@v4` with Gradle caching), Android SDK 36 platform installation, Gradle wrapper permission check, and test execution (`./gradlew test --no-daemon`).
    - Automated upload of Android unit test reports (`testDebugUnitTest`) as build artifacts.
    - Extended branch triggers to include feature and fix branches (`push: branches: [main, "feat/**", "fix/**"]`).
  - **Local CI Runner (`scripts/run_ci_locally.py`)**:
    - Added Step 6 to execute `./gradlew test` in `android/` directly during native verification.
    - Added `--android` flag to run Android unit tests independently.
    - Added `--skip-android` flag for fast backend/frontend-only verification on machines without Java/Android tooling.
    - Updated `validate_ci_workflow` to mandate the `android` job in `ci.yml`.
  - **Automated Testing (`backend/tests/test_ci_runner.py`)**:
    - Added unit test suite covering workflow validation, Android flags parsing, duration formatting, and validation against the real `ci.yml`.
    - 100% green verification via `./scripts/run_ci_locally.py`.

---

---

### Phase 15: Unified DATA_DIR Environment Variable & Deterministic Path Resolution

- **Overview**:
  Introduced a unified `DATA_DIR` environment variable and deterministic path resolution hierarchy across the backend configuration loader (`config.py`) and SQLite storage adapter (`storage.py`), eliminating fragile `mkdir` exception catching that caused failures on platforms like Android/Termux where `/data` exists as an un-writable system directory.
- **Key Enhancements**:
  - **Deterministic Path Resolution Hierarchy (`resolve_data_dir`)**:
    1. Explicit `DATA_DIR` environment variable acts as the single source of truth for SQLite database, AI background cache, and Home Assistant options.
    2. Active Home Assistant Environment (`/data`) — only selected if `SUPERVISOR_TOKEN` or `/data/options.json` exists AND `/data` is verified writable via canary probe.
    3. Local Development (`./data`) — seamlessly falls back to `ensure_local_data_dir()` with automatic symlink preservation across Git worktrees.
  - **Configuration Settings (`JiraDashboardSettings`)**:
    - `data_dir` defaults using `default_factory=resolve_data_dir`.
    - Added `effective_sqlite_db_path` resolving custom, in-memory, or default database paths relative to `data_dir`.
    - Added `background_cache_dir` resolving directly into `data_dir / "background_cache"`.
    - Unified options file loading: checks `options.json` in resolved `data_dir` when `HA_OPTIONS_PATH` is not explicitly set.
  - **Simplified SQLite Storage Adapter (`SQLiteStorage`)**:
    - Simplified initialization to resolve paths directly via `resolve_data_dir()`.
    - Completely removed brittle `try/except OSError` blocks that previously attempted directory creation to trigger fallback switching.
  - **Automated Verification**:
    - Comprehensive unit test suite in [`backend/tests/test_data_dir_resolution.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_data_dir_resolution.py).
    - 100% green verification via `./scripts/run_ci_locally.py`.

---

### Phase 16: Direct Task URL Loading State & Synchronization Resilience (HOME-15484)

- **Overview**:
  Enhanced the application lifecycle and deep-link routing for direct task URLs (`/task/<KEY>`) so that opening newly created tasks (e.g., via MCP or external systems) cleanly displays loading screens while the initial board synchronization is in progress, automatically transitions to the loaded task upon sync completion, handles missing tasks with a dedicated "Task Not Found" state, handles network/sync failures with an actionable "Sync Error" and retry screen, and recovers immediately when background updates or WebSockets deliver the task.
- **Key Enhancements**:
  - **In-Modal Loading State**:
    - When direct task links are opened before or during initial board data synchronization, the task details modal (`EditIssueModal`) opens immediately with `data-testid="task-sync-loading"` and a clean, accessible spinner rather than displaying a blank board or prematurely redirecting to the root URL.
  - **Automatic Transition on Sync Completion**:
    - As soon as the initial data sync (`loadBoard`) completes and the requested issue is present in board data or resolved via single-task retrieval (`/api/issues/{key}`), the modal seamlessly transitions from the loading state directly into the fully populated edit task dialog.
  - **Dedicated "Task Not Found" State**:
    - If synchronization finishes successfully and the issue key cannot be found in the board data or on the Jira backend, a friendly "Task Not Found" screen (`data-testid="task-not-found"`) is presented with a "Back to board" action.
  - **Actionable "Sync Error" State & Retry Capability**:
    - If the initial synchronization fails (e.g. offline, connection error, or backend 500), the task details modal displays a "Sync could not be completed" banner (`data-testid="task-sync-error"`) along with a "Retry Sync" action that re-triggers `loadBoard()`.
  - **Instant Background Sync Recovery**:
    - If a subsequent background sync succeeds or a WebSocket event (`issue_created`, `issue_updated`, `issue_transitioned`, `board_synced`) delivers the task while the modal is in loading, not found, or error state, the modal immediately updates and displays the task without user intervention.
- **Verification & Testing**:
  - Store unit tests in `frontend/src/store/boardStore.test.ts` verifying URL preservation, loading states, sync resolution, error states, and WebSocket recovery.
  - Component unit tests in `frontend/src/components/EditIssueModal.test.tsx` and full-app deep link tests in `frontend/src/App.test.tsx`.
  - Automated visual regression testing snapshot `component-modal-task-not-found.png` in `frontend/tests/visual/screenshots.spec.ts`.
  - 100% green verification via `./scripts/run_ci_locally.py`.

---

### Phase 17: Universal URL-Based Navigation & Backlog Task Details Direct Access (HOME-15491)

- **Overview**:
  Enhanced dashboard accessibility and browser interoperability by transitioning all navigational triggers into semantic anchor elements (`<a>`) with dynamic Ingress-aware URLs (`href`), while enabling direct dashboard task description access when clicking issue keys in the Backlog view.
- **Key Enhancements**:
  - **Backlog Direct Task Description Access**:
    - Clicking the issue key (e.g. `HOME-1234`) in the Backlog view opens the internal dashboard task description/edit modal directly, rather than navigating away to external Jira.
    - External Jira links remain conveniently accessible inside the task edit modal header with dedicated external link affordances.
  - **Universal URL Navigation & Context Menu Support**:
    - Converted all primary navigation elements into semantic `<a>` tags supporting native browser right-click context menus ("Copy link address", "Open link in new tab"), middle mouse button clicks, and keyboard modifiers (Cmd/Ctrl+click).
    - **Header Controls**: View switchers (`/people`, `/backlog`), "Create" modal trigger (`/create`), Settings page trigger (`/settings`), and Live connection status badge (`/status`).
    - **Backlog View & Panel**: Task keys, summaries, and edit buttons in `BacklogIssueRow`, as well as "Open Backlog View" in `BacklogPanel`.
    - **People Board**: Issue keys and summaries in `IssueCard`.
    - **Settings & Linked Issues**: "Back to board" link in `SettingsView` and linked issue rows in `LinkedIssuesSection`.
  - **Client-Side Routing & Navigation Helpers**:
    - Added `buildHref(route: Route): string` in [`frontend/src/utils/navigation.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/utils/navigation.ts) combining dynamic Home Assistant Ingress base paths with route paths.
    - Added `shouldHandleNavigation(event: React.MouseEvent): boolean` ensuring standard left-clicks trigger instant optimistic Zustand store navigation without full-page reloads, while preserving native browser behaviors for right clicks and modified clicks.
- **Testing & Verification**:
  - Unit tests in `frontend/src/utils/navigation.test.ts`, `frontend/src/components/BacklogIssueRow.test.tsx`, `frontend/src/components/Header.test.tsx`, `frontend/src/components/BacklogPanel.test.tsx`, `frontend/src/components/IssueCard.test.tsx`, `frontend/src/components/SettingsView.test.tsx`, and `frontend/src/components/LinkedIssuesSection.test.tsx`.
  - 18 Playwright full-stack E2E tests passing cleanly.
  - 45 Playwright visual screenshot regression tests passing cleanly.
  - 100% green local CI verification via `./scripts/run_ci_locally.py`.

---

### Phase 18: Disable Automatic Focus on Task Edit & Assignee Selection (HOME-15651)

- **Overview**:
  Disabled unwanted autofocus behavior when opening the task editing modal (`EditIssueModal`) and the assignee selector (`AssigneeSelect`). On mobile phones and tablets, opening these views previously caused the virtual on-screen keyboard to immediately pop up, obscuring modal content and disrupting the user experience.
- **Key Enhancements**:
  - **Edit Issue Modal Autofocus Removal**:
    - Removed `autoFocus` prop from the `#edit-summary` input in [`EditIssueModal.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/EditIssueModal.tsx), preventing automatic focus acquisition on modal mount.
  - **Assignee Select Dropdown Focus Removal**:
    - Removed the programmatic `.focus()` timer on dropdown open in [`AssigneeSelect.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/AssigneeSelect.tsx) while retaining search query reset behavior.
  - **Mobile Touch Usability**:
    - On-screen virtual keyboards now only summon when the user explicitly taps or clicks a text input field.
- **Verification & Testing**:
  - Unit tests in [`EditIssueModal.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/EditIssueModal.test.tsx) asserting that `#edit-summary` does not autofocus or trigger programmatic `.focus()` on mount.
  - Unit tests in [`AssigneeSelect.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/AssigneeSelect.test.tsx) asserting that opening the assignee dropdown does not invoke `.focus()` on the search input.
  - 100% green local CI verification via `./scripts/run_ci_locally.py`.

---

### Phase 19: Immediate Gemini AI Background Generation for New Tasks (HOME-15653)

- **Overview**:
  Eliminated the 5-minute debounce delay for newly created tasks so that Gemini illustration background images are generated eagerly upon task creation without requiring client polling or delay.
- **Key Enhancements**:
  - **Debounce Bypass for Fresh Tasks**:
    - Fixed `get_issue_background` debounce settling check: debounce now only applies if an issue already has a previously generated background in storage (`has_previous_image`). Newly created tasks with no existing image bypass debounce immediately, returning a 200 `image/webp` response instead of 204 No Content.
  - **Eager Background Generation on Creation**:
    - Added `generate_task_background(issue_key, board_id, issue)` helper in [`backend/src/jira_dashboard/presentation/main.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/presentation/main.py).
    - In `create_issue` (`POST /api/issues`), background image generation is dispatched asynchronously via `asyncio.create_task(...)` immediately upon issue creation, ensuring Gemini generates and stores the card illustration in the background before the user even navigates or requests it.
    - Handles rate limits and daily limits gracefully, stores images in blob storage and SQLite database, links across both temporary keys (`PROJ-TEMP-...`) and promoted Jira keys (`PROJ-105`), and broadcasts WebSocket events (`gemini_stats_updated` and `issue_background_updated`).
  - **Real-Time Client Background Availability Invalidation**:
    - WebSocket event `issue_background_updated` is received by the Zustand board store and dispatches a `task-background-updated` window event.
    - The `useTaskBackground` hook invalidates cached negative availability for the issue and immediately re-probes `/api/issues/{key}/background`, displaying the background illustration without requiring a page refresh.
- **Testing & Verification**:
  - Unit tests in `backend/tests/test_task_backgrounds.py`:
    - `test_newly_created_task_generates_image_immediately_without_debounce` verifies immediate 200 OK generation for new tasks inside the debounce window.
    - `test_existing_task_with_previous_image_serves_previous_during_debounce` verifies debounce still protects existing tasks with images during rapid edits.
    - `test_post_issue_triggers_eager_background_generation` verifies that `POST /api/issues` triggers eager background generation and saves to cache.
  - Frontend unit tests in `frontend/src/utils/useTaskBackground.test.tsx` and `frontend/src/store/boardStore.test.ts`.
  - 100% green local CI verification via `./scripts/run_ci_locally.py`.

---

### Phase 20: Android Kiosk Auto-Start After Device Reboot (HOME-15721)

- **Overview**:
  Added automatic post-reboot startup to the Android Kiosk Companion (`android/`) so wallboard tablets and kiosk devices automatically restore the Home Tasks Manager kiosk and lockscreen monitoring service after device restarts or app updates across Android 8.0–16 (API 26–36).
- **Key Enhancements**:
  - **Boot Broadcast Receiver & Direct Boot Safety**:
    - Declared `android.permission.RECEIVE_BOOT_COMPLETED` and registered `BootReceiver` (`android:directBootAware="true"`) handling `ACTION_BOOT_COMPLETED`, `ACTION_LOCKED_BOOT_COMPLETED`, OEM `QUICKBOOT_POWERON`, and `ACTION_MY_PACKAGE_REPLACED`.
    - Mirrored boot-relevant settings (`auto_start_on_boot`, `service_enabled`, `kiosk_url`) to device-protected storage in `KioskPreferences` so Direct Boot events safely defer launch until user unlock (`ACTION_BOOT_COMPLETED`) without crashing on credential-encrypted storage or premature WebView initialization.
  - **Android 10–16 Background Activity Launch (BAL) Handling & Fallback**:
    - Pure decision engine (`BootLaunchPolicy`) evaluates configured URL / service state, user preference, lock state, API level, and `SYSTEM_ALERT_WINDOW` permission.
    - When overlay permission is granted (or on pre-API 29 devices), automatically restores `ScreenStateService` (if enabled) and launches `KioskActivity`.
    - When overlay permission is absent on Android 10–16 (or if activity launch fails), gracefully posts an actionable localized (EN/PL) launch notification (`PendingIntent.getActivity`) to open `KioskActivity` in one tap.
  - **Configuration Toggle**:
    - Exposed an **Auto-Start After Reboot** switch (defaulted `true` for configured kiosks) in `MainConfigScreen` with English and Polish translations and live permission-aware status descriptions.
- **Testing & Verification**:
  - Added 26 new unit tests in `BootLaunchPolicyTest.kt` and `KioskPreferencesTest.kt` (46 Android unit tests passing).
  - Verified `./gradlew test`, `./gradlew assembleDebug`, `./scripts/run_ci_locally.py --android`, real cold reboot on `emulator-5554`, and physical tablet verification on `HA2BXNQC`.

---

### Phase 21: Android Wake Screen Lock When Unplugged Setting (HOME-15659)

- **Overview**:
  Added a dedicated Android companion app setting controlling whether the kiosk "Wake screen lock" (`FLAG_KEEP_SCREEN_ON`) remains active when the device is disconnected from external power, preventing unnecessary battery drain while preserving always-on wallboard behavior when charging.
- **Key Enhancements**:
  - **Pure Power-Aware Policy**:
    - Added [`KeepScreenOnPolicy`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/android/app/src/main/java/com/jacek/test/app/power/KeepScreenOnPolicy.kt) evaluating `FLAG_KEEP_SCREEN_ON` from master `keepScreenOn`, `keepScreenOnWhenUnplugged`, and `BatteryManager.EXTRA_PLUGGED` flags (AC, USB, Wireless, Dock, or unplugged).
  - **Persisted Preference & Localized Settings UI**:
    - Added `keepScreenOnWhenUnplugged` (`key: keep_screen_on_when_unplugged`, default `false`) to [`KioskPreferences.kt`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/android/app/src/main/java/com/jacek/test/app/data/KioskPreferences.kt).
    - Added an accessible, touch-friendly (`48dp+` row target, `Role.Switch` semantics) toggle switch in [`MainConfigScreen.kt`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/android/app/src/main/java/com/jacek/test/app/ui/MainConfigScreen.kt) wired through [`MainActivity.kt`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/android/app/src/main/java/com/jacek/test/app/MainActivity.kt), with English ([`strings.xml`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/android/app/src/main/res/values/strings.xml)) and Polish ([`values-pl/strings.xml`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/android/app/src/main/res/values-pl/strings.xml)) translations.
  - **Dynamic Runtime Charger Monitoring**:
    - Updated [`KioskActivity.kt`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/android/app/src/main/java/com/jacek/test/app/ui/KioskActivity.kt) to read sticky `ACTION_BATTERY_CHANGED` state and dynamically observe `ACTION_POWER_CONNECTED`, `ACTION_POWER_DISCONNECTED`, and `ACTION_BATTERY_CHANGED` broadcasts, immediately applying or clearing `FLAG_KEEP_SCREEN_ON` when the charger is plugged in or unplugged.
- **Testing & Verification**:
  - Added [`KeepScreenOnPolicyTest.kt`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/android/app/src/test/java/com/jacek/test/app/power/KeepScreenOnPolicyTest.kt) (6 tests) and expanded [`KioskPreferencesTest.kt`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/android/app/src/test/java/com/jacek/test/app/data/KioskPreferencesTest.kt) (+4 tests covering defaults, persistence, and policy delegation).
  - Verified with `./gradlew test`, `./gradlew assembleDebug`, `./scripts/run_ci_locally.py --android`, and live physical tablet verification on `HA2BXNQC`.

---

### Phase 22: Quick "Tomorrow" Date Selection (HOME-15690)

- **Overview**:
  Added a one-tap **"Tomorrow"** quick-select option alongside **"Today"** in the interactive `DatePicker` popover so users can schedule task Start Dates and Due Dates for tomorrow in both Create Issue and Edit Issue dialogs with zero perceptual latency and full offline outbox support.
- **Key Enhancements**:
  - **DST-Safe Local Calendar Date Utilities**:
    - Added pure local-calendar date helpers (`formatLocalIsoDate`, `getLocalIsoDateWithOffset`, `getTodayIsoDate`, `getTomorrowIsoDate`) in [`frontend/src/utils/boardUtils.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/utils/boardUtils.ts) using local-noon calendar arithmetic to safely handle month-end, leap year (`Feb 28 -> Feb 29`), year-end (`Dec 31 -> Jan 1`), and DST transitions.
  - **Accessible `DatePicker` "Tomorrow" Quick Action**:
    - Added the **Tomorrow** quick-select button (`data-testid="date-picker-tomorrow"`, `aria-label="Select tomorrow"`) alongside **Today** in [`frontend/src/components/DatePicker.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/DatePicker.tsx), upgrading popover footer action targets (`Today`, `Tomorrow`, `Clear`) to $\ge 44 \times 44\text{ px}$ touch targets using semantic design tokens.
- **Testing & Verification**:
  - Unit tests in `frontend/src/utils/boardUtils.test.ts`, `frontend/src/components/DatePicker.test.tsx`, `frontend/src/components/CreateIssueModal.test.tsx`, and `frontend/src/components/EditIssueModal.test.tsx`.
  - Offline reactivity test in `frontend/src/store/offlineReactivity.test.ts` verifying optimistic tomorrow scheduling, `localStorage` outbox persistence, and clean flush on reconnect.
  - Full-stack Playwright E2E integration test in `frontend/tests/integration/fullstack_e2e.spec.ts` verifying "Tomorrow" selection and backend PATCH persistence.
  - 100% green local CI verification via `./scripts/run_ci_locally.py`.

---

### Phase 23: Midnight / Day-Rollover Auto-Refresh for Always-On Dashboards (HOME-15715)

- **Overview**:
  Implemented automatic local-midnight date rollover detection and dashboard refresh so 24/7 Home Assistant wallboards, tablets, and Android kiosks automatically update date-dependent task visibility, overdue/expedited sections, due-date badges, and backend data when the calendar day changes without manual reloads.
- **Key Enhancements**:
  - **DST-Safe Self-Rescheduling Midnight Hook (`useMidnightRefresh`)**:
    - Added [`frontend/src/utils/useMidnightRefresh.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/utils/useMidnightRefresh.ts) with `getLocalDateKey` (`YYYY-MM-DD` local calendar key) and `getMsUntilNextMidnight` targeting `00:00:01` local time dynamically across DST transitions, month/year boundaries, and consecutive days.
    - Handles sleep/background wakeups via `visibilitychange` (when visible), `window` `focus`, `online`, and a lightweight 60-second drift check interval with per-day callback deduplication and clean unmount teardown.
  - **Reactive Date State & Offline-Safe Background Refresh**:
    - Added reactive `currentDateKey`, `pendingRolloverRefresh`, `setCurrentDateKey`, and `handleDateRollover` to [`frontend/src/store/boardStore.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/store/boardStore.ts), along with silent background board refresh support (`loadBoard({ silent: true })`).
    - Wired `currentDateKey` into all date-dependent views and components (`PeopleBoard`, `PeopleColumn`, `IssueCard`, `BacklogView`, `BacklogPanel`, `BacklogList`, `BacklogIssueRow`, `Header`, and `DatePicker`) so future `start_date` tasks become active, yesterday's due tasks move to Overdue, today's due tasks become Expedited, and >24h Done items clear immediately — even while offline without showing disruptive error banners.
    - Deferred rollovers that occur offline or while offline mutations are queued automatically replay their silent board refresh when connectivity returns (`online` event).
- **Testing & Verification**:
  - Unit tests in `frontend/src/utils/useMidnightRefresh.test.tsx` (10 tests covering local date formatting, DST-safe midnight delay math, multi-day rescheduling, `visibilitychange`/`focus`/`online`/drift-check recovery, and unmount cleanup).
  - Store and component integration tests in `frontend/src/store/boardStore.test.ts`, `frontend/src/App.test.tsx`, and `frontend/src/components/BacklogView.test.tsx` covering midnight rollover, offline resilience, wake-from-sleep recovery, and immediate UI re-filtering.
  - 100% green local CI verification via `./scripts/run_ci_locally.py`.

---

### Phase 24: Backend Recurring Task Cloning (`recreate_after`) on Done Transitions (HOME-15717)

- **Overview**:
  Migrated recurring task recreation (`customfield_10027` / `recreate_after`) from Jira ScriptRunner Groovy scripts directly into the Python backend, ensuring consistent recurring task cloning regardless of whether a task is marked Done via the web UI or MCP tools.
- **Key Enhancements**:
  - **Pure Domain Recurrence Engine**:
    - Added [`backend/src/jira_dashboard/domain/recurrence.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/domain/recurrence.py) parsing `recreate_after` tokens (`d`, `w`, `m`, `y`, compound periods, and leading `!` force mode) with calendar-aware month-end and leap-year clamping, safe handling of invalid values, and Done-transition eligibility guards preventing duplicate clones.
  - **Shared Cloning Service with Preserved Priority, Top-of-Board Placement & Bidirectional Clone Links**:
    - Added [`backend/src/jira_dashboard/adapters/recurrence_service.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/adapters/recurrence_service.py) cloning completed repeating tasks while preserving the original task's `priority`, ranking at the very top via LexoRank (`compute_top_rank_and_before_key` + Jira Agile `rankBeforeIssue`), recalculating `start_date` and `due_date`, preserving fields (`summary`, `description`, `issue_type`, `assignee`, `story_points`, `recreate_after`), persisting to local storage, updating board cache, and broadcasting real-time `issue_created` WebSocket events.
    - Added bidirectional Jira `"Cloners"` issue linking (`link_issues` across `JiraClientProtocol`, `JiraCloudClient` via `POST /rest/api/3/issueLink` with `GET /rest/api/3/issueLinkType` fallback for customized link type names, and `FakeJiraClient`) so newly recreated tasks carry an outward **`clones`** reference to the completed source task and the completed source task carries an inward **`is cloned by`** reference to the recreated task (preserving pre-existing links, persisted in storage and board cache, broadcast via `issue_created` + `issue_updated`, exposed in MCP tool responses, and resilient to link API errors without aborting clone creation).
  - **Unified Entry Points & Webhook Exclusion**:
    - Wired into `JiraSyncWorker` (`_process_transition` and `_process_update`) for UI HTTP transitions/updates and `MCPServerHandler` (`home_tasks_transition_task` and `home_tasks_edit_task`), while explicitly excluding `JiraWebhookProcessor` and background polling so external Jira webhooks never trigger duplicate clones.
- **Testing & Verification**:
  - Domain unit tests in [`backend/tests/test_recurrence.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_recurrence.py) (26 tests), adapter tests in [`backend/tests/test_jira_cloud_client.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_jira_cloud_client.py) and [`backend/tests/test_jira_client.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_jira_client.py), integration tests in [`backend/tests/test_recurrence_integration.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_recurrence_integration.py) (13 tests covering UI HTTP, MCP, priority preservation across all levels, bidirectional clone links, webhook exclusion, `JiraCloudClient` mock HTTP payload/ranking/linking, and failure resilience), and frontend WebSocket store tests in [`frontend/src/store/boardStore.test.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/store/boardStore.test.ts).
  - Full local CI verification (`./scripts/run_ci_locally.py --skip-android`) and all Playwright E2E tests passing cleanly.

---

### Phase 25: Online Task Completion Statistics by Week, Month & Person (HOME-15718)

- **Overview**:
  Added an online-only Task Statistics view allowing household/team members to review completed task counts by ISO week or calendar month and by person, with dedicated highlighting and frequency counts for recurring tasks (`recreate_after`).
- **Key Enhancements**:
  - **Domain & Aggregation Logic**:
    - Added Pydantic v2 models (`TaskStatsResponse`, `AssigneeStats`, `TaskCountItem`, `TaskAssigneeCount`) and pure period/aggregation logic (`compute_period_range`, `aggregate_task_stats`) in [`backend/src/jira_dashboard/domain/stats.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/domain/stats.py).
    - Added `resolved_at` (`resolutiondate`) parsing on `JiraIssue` and `JiraCloudClient`.
  - **Online-Only Jira Querying & API**:
    - Added `get_completed_issues` to `JiraClientProtocol`, `JiraCloudClient` (paginated `/rest/api/3/search/jql` with `/rest/api/3/search` fallback and `customfield_10027` / `resolutiondate` retrieval), and `FakeJiraClient` (seeded historical recurring and one-off completions).
    - Added authenticated `GET /api/stats` endpoint (`period=week|month`, `date=YYYY-MM-DD`, `assignee_id`) returning period metadata, total/recurring/one-off summary KPIs, per-person breakdown, grouped task completion counts, and full available assignee list without offline SQLite caching.
  - **Accessible Responsive Statistics UI**:
    - Integrated the touch-friendly (`44x44px`) **Stats** navigation tab (`/stats`) directly inside the unified **People / Backlog / Stats** view switcher box in [`Header.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/Header.tsx) with mutually exclusive active state and Home Assistant Ingress base-path support via [`navigation.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/utils/navigation.ts).
    - Built [`StatsView.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/StatsView.tsx) featuring Week/Month switcher, instant local period-label computation (`statsUtils.ts`) with Previous/Current/Next navigation bounded to the current week/month (Next disabled in present/future), stale-response protection, All People / per-person / Unassigned selector, All tasks vs Recurring only filter, KPI cards, interactive per-person comparison bars, ranked grouped task completion counts (`12×`), and explicit online-only offline/error recovery with Retry.
- **Testing & Verification**:
  - Backend unit & API tests in [`backend/tests/test_task_stats.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_task_stats.py) and [`backend/tests/test_jira_cloud_client.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_jira_cloud_client.py).
  - Frontend unit & component tests in [`frontend/src/components/StatsView.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/StatsView.test.tsx), [`frontend/src/utils/statsUtils.test.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/utils/statsUtils.test.ts), [`frontend/src/components/Header.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/Header.test.tsx), and [`frontend/src/utils/navigation.test.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/utils/navigation.test.ts).
  - Verified with `./scripts/run_ci_locally.py --e2e` across the full combined codebase.

---

### Phase 26: Child All-Tasks-Done Cartoon Celebrations & Per-Device Mascot/Sound Settings (HOME-15784)

- **Overview**:
  Added a joyful, kid-friendly "All Done for Today!" celebration experience when a child finishes all scheduled active tasks for the day, paired with a zero-collision grand celebration overlay, 12 original animated SVG cartoon mascots, and per-device Settings controls.
- **Key Enhancements**:
  - **12 Hand-Crafted Animated Inline SVG Cartoon Mascots (`celebrationMascots.ts`, `CartoonVictoryMascot.tsx`)**:
    - Implemented 12 original animated cartoon characters (`Astro-Cat`, `Astro-Dino`, `Astro-Dragon`, `Star-Dragon`, `Rocket-Fox`, `Cosmo-Bot`, `Astro-Unicorn`, `Space-Pup`, `Galaxy-Owl`, `Octo-Pilot`, `Astro-Panda`, and `Jet-Penguin`) with bespoke CSS keyframe animations (floating, victory jumps, blinking eyes, wing flaps, tail wags, flickering jetpack flames, twinkling stars, and reduced-motion accessibility support).
    - Deterministic daily rotation (`getDailyMascotId` / `resolveMascotId`) cycles all 12 mascots without consecutive-day repeats when set to the default `"Random (Daily)"` mode, automatically updating on local midnight rollover (`currentDateKey`).
  - **Persistent In-Column Celebration Card (`AllTasksDoneCard.tsx`)**:
    - Automatically renders at the top of any person's `PeopleColumn` (above `Done (last 24h)`) when all active tasks (`Overdue`, `Expedited`, `In Progress`, `To Do`) are complete and at least one task was completed today (`isPersonAllDoneForDay`), preserving the standard empty state for zero-task columns or active searches.
    - Child accounts get full mascot animations, sunburst glow, and an interactive tap-to-hop easter egg (`triggerMascotHopSparkle`), while parent accounts display the same friendly cartoon character statically (`animated={false}`) with zero animations. Adapts to Dark, Light, and Kiosk themes.
  - **Zero-Collision Last-Task Choreography & Undo Safety (`IssueCard.tsx`, `AllDoneApplauseOverlay.tsx`, `celebrationEffects.ts`)**:
    - Detects when a child marks their final remaining active task for the day (`isLastActiveTaskForPerson`) and suppresses the single-task `triggerDoneCelebration()` burst so the two animations never collide.
    - Lets the `420ms` CSS View Transition smoothly glide the final card into Done and reveal `AllTasksDoneCard`, then launches `AllDoneApplauseOverlay` (`z-40`) with the jumping cartoon mascot, staged golden/emoji confetti (`triggerAllDoneApplause`), and optional synthesized Web Audio victory chime (`playVictoryChime`).
    - Keeps `UndoSnackbar` (`z-50`) clickable above the overlay; clicking **Undo** immediately cancels any pending finale timers, resets confetti, closes the overlay, and restores the task with zero perceptual latency even while offline.
  - **Per-Device Celebration Settings (`SettingsView.tsx`, `boardStore.ts`)**:
    - Added a **"Celebrations (This device)"** section in Settings backed exclusively by `localStorage` (`ha_jira_celebration_sound_v1`, `ha_jira_celebration_mascot_v1`): a per-device celebration sound toggle (default `Off`) and visual character picker defaulting to **Random (Daily)** alongside all 12 animated mascots.
- **Testing & Verification**:
  - Unit & component tests in `celebrationMascots.test.ts`, `celebrationEffects.test.ts`, `boardUtils.test.ts`, `CartoonVictoryMascot.test.tsx`, `AllTasksDoneCard.test.tsx`, `AllDoneApplauseOverlay.test.tsx`, `PeopleColumn.test.tsx`, `IssueCard.test.tsx`, `SettingsView.test.tsx`, `boardStore.test.ts`, and `offlineReactivity.test.ts`.
  - Full-stack Playwright E2E test (`22. All Tasks Done`) and visual regression snapshots (`all-tasks-done-overlay-dark.png`, `all-tasks-done-column-dark.png`, `all-tasks-done-column-light.png`, `settings-view-desktop-dark.png`, `settings-view-mobile.png`).
  - Verified with full local CI (`./scripts/run_ci_locally.py --e2e --visual`).

---

### Phase 27: Multi-Language Support (English & Polish) Across Web Dashboard & Android Kiosk App

- **Overview**:
  Implemented comprehensive multi-language localization across both the React Web Dashboard (`frontend/`) and the Android Kiosk Companion App (`android/`), shipping with English (`en`) and Polish (`pl`) translations while defaulting to the device's system language settings.
- **Key Enhancements**:
  - **Zero-Dependency Typed Frontend i18n Core (`frontend/src/i18n/`)**:
    - Built strictly typed translation dictionaries (`locales/en.ts`, `locales/pl.ts` with compile-time `satisfies TranslationDictionary` key parity), `Intl.PluralRules`-powered pluralization (accurately handling Polish `one` / `few` / `many` forms), locale-aware date/time formatting, and standard Jira status/priority/issue-type translation with custom status passthrough.
    - Added Zustand `i18nStore` (`ha_jira_language_v1` in `localStorage`) supporting synchronous (`< 50ms`), offline-safe language switching without touching `offlineOutbox`, plus live reactivity to `languagechange` and Android WebView `kiosk-locale-change` events.
    - Localized all frontend components (including the Phase 26 celebration overlays, all-done cards, 12 cartoon mascot names, and per-device celebration settings), `App.tsx`, `boardStore.ts`, `DatePicker.tsx`, and `statsUtils.ts`, and added a per-device **Language** selector (`System default` / `English` / `Polski`) in [`SettingsView.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/SettingsView.tsx).
  - **Android OS Per-App Language Support & WebView Locale Propagation**:
    - Added [`locales_config.xml`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/android/app/src/main/res/xml/locales_config.xml) (`en`, `pl`), `android:localeConfig`, and `androidx.appcompat` (`AppCompatActivity`, `AppLocalesMetadataHolderService` with `autoStoreLocales=true`) so Android 13+ users select the app language directly in Android System Settings → App languages while Android 8–12 falls back to an in-app Material 3 dialog.
    - Added [`AppLocaleManager.kt`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/android/app/src/main/java/com/jacek/test/app/data/AppLocaleManager.kt) and wired [`ModernKioskWebView.kt`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/android/app/src/main/java/com/jacek/test/app/ui/components/ModernKioskWebView.kt) to propagate the effective app locale via `Accept-Language` headers and `window.__KIOSK_APP_LOCALE__` / `kiosk-locale-change` JS injection (including into same-origin Home Assistant Ingress iframes).
    - Extracted and translated all remaining hardcoded UI, toast, dialog, and notification strings across `MainConfigScreen.kt`, `MainActivity.kt`, `KioskActivity.kt`, `WebPreviewScreen.kt`, and `ScreenStateService.kt` into `values/strings.xml` and `values-pl/strings.xml`, and added a **Language** settings card in `MainConfigScreen.kt`.
- **Testing & Verification**:
  - Frontend unit & parity tests in [`frontend/src/i18n/i18n.test.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/i18n/i18n.test.ts), [`frontend/src/components/SettingsView.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/SettingsView.test.tsx), [`frontend/src/components/AllTasksDoneCard.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/AllTasksDoneCard.test.tsx), and [`frontend/src/components/AllDoneApplauseOverlay.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/AllDoneApplauseOverlay.test.tsx).
  - Android JUnit tests in [`AppLocaleManagerTest.kt`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/android/app/src/test/java/com/jacek/test/app/data/AppLocaleManagerTest.kt) and [`StringResourcesParityTest.kt`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/android/app/src/test/java/com/jacek/test/app/resources/StringResourcesParityTest.kt).
  - Full-stack Playwright E2E and visual regression tests (including Polish desktop board & Settings snapshots) in `frontend/tests/integration/fullstack_e2e.spec.ts` and `frontend/tests/visual/screenshots.spec.ts`.
  - Live on-device verification on connected Android 16 tablet (`TB361FU`) confirming OS App Language picker integration and immediate Polish/English switching.
  - 100% green local CI verification via `./scripts/run_ci_locally.py --visual --e2e`.

---

### Phase 28: Streamlined Header & Settings-Integrated Theme Switcher

- **Overview**:
  Moved the Dark / Light / Kiosk theme switcher out of the top navigation bar into the dedicated **Settings** page (`SettingsView.tsx`), decluttering both mobile and desktop headers while grouping per-device appearance controls together.
- **Key Enhancements**:
  - **Decluttered Responsive Header (`Header.tsx`)**:
    - Removed both the mobile theme dropdown menu (with dynamic fixed positioning and click-outside listeners) and the desktop icon-only theme toggle group from [`Header.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/Header.tsx), freeing horizontal navigation space across mobile ($320\text{px}$–$414\text{px}$) and desktop viewports.
  - **Accessible Per-Device Theme Selector in Settings (`SettingsView.tsx`)**:
    - Added a **Theme** (`#settings-theme-heading`) section directly below **Language** in [`SettingsView.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/SettingsView.tsx) with a segmented `radiogroup` (`data-testid="theme-selector"`) offering **Dark**, **Light**, and **Kiosk** modes with `Moon`/`Sun`/`Tv` icons and touch-friendly $44 \times 44\text{px}$ targets.
    - Fully localized in English and Polish ([`locales/en.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/i18n/locales/en.ts), [`locales/pl.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/i18n/locales/pl.ts)).
    - Zero perceptual latency ($< 50\text{ms}$) and strictly offline-safe: applies `data-theme` and persists to `localStorage` (`ha_jira_theme_mode`) locally without issuing backend requests or touching `offlineOutbox`.
- **Testing & Verification**:
  - Unit, component, and offline reactivity tests in [`Header.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/Header.test.tsx), [`SettingsView.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/SettingsView.test.tsx), and [`offlineReactivity.test.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/store/offlineReactivity.test.ts).
  - Full-stack Playwright E2E test (`24. Theme switcher lives in Settings tab`) and updated visual regression snapshots (including `settings-view-desktop-light.png`, `settings-view-mobile-kiosk.png`, and decluttered header snapshots) in [`fullstack_e2e.spec.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/tests/integration/fullstack_e2e.spec.ts) and [`screenshots.spec.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/tests/visual/screenshots.spec.ts).
  - Verified with full local CI (`./scripts/run_ci_locally.py --visual --e2e`).

---

### Phase 29: Auto-Stop All-Tasks-Done Celebration Animation After 2 Minutes (HOME-15807)

- **Overview**:
  Bounded the persistent child "All Done for Today!" celebration card (`AllTasksDoneCard`) continuous animations (spinning sunburst and infinite SVG mascot idle loops) to automatically stop after 2 minutes (`120_000 ms`), preserving the encouraging celebration upon finishing all tasks while keeping always-on wallboards and tablets calm and power-efficient afterward.
- **Key Enhancements**:
  - **Pure Completion-Timestamp Window Helpers (`boardUtils.ts`)**:
    - Added `ALL_DONE_ANIMATION_DURATION_MS = 2 * 60 * 1000`, `getLatestCompletedAtMs(doneIssues)`, and `getRemainingCelebrationAnimationMs(completedAtMs, nowMs, durationMs)` in [`frontend/src/utils/boardUtils.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/utils/boardUtils.ts), handling missing timestamps and minor server/client clock skew cleanly.
  - **2-Minute Auto-Stop & Sleep/Reload Resilience (`AllTasksDoneCard.tsx`, `PeopleColumn.tsx`, `PeopleBoard.tsx`, `theme.css`)**:
    - Updated [`AllTasksDoneCard.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/AllTasksDoneCard.tsx) to automatically transition from animated (`data-animated="true"`, sunburst active, mascot `variant="idle"`) to static (`data-animated="false"`, `.all-done-card-static`, sunburst removed, mascot `variant="static"`) once 2 minutes elapse since the final task completion, while keeping the celebratory card, completion count, and interactive one-tap mascot hop (`triggerMascotHopSparkle`) working for children without restarting infinite loops.
    - Added `visibilitychange` and `focus` deadline checks so wallboards waking from sleep past the 2-minute mark stop animating immediately, and guarded mounted cards so background sync or offline reconnect timestamp updates never restart an already-stopped animation.
    - Wired `getLatestCompletedAtMs(done)` in [`PeopleColumn.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/PeopleColumn.tsx) and passed explicit test clock `now` cleanly from [`PeopleBoard.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/PeopleBoard.tsx) so page reloads or tab switches more than 2 minutes after completion render statically right away.
    - Updated [`theme.css`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/tokens/theme.css) so explicit child mascot taps still play the brief `620ms` hop on a static mascot while respecting `prefers-reduced-motion: reduce`.
- **Testing & Verification**:
  - Unit, component, and offline reactivity tests in [`boardUtils.test.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/utils/boardUtils.test.ts), [`AllTasksDoneCard.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/AllTasksDoneCard.test.tsx), [`PeopleColumn.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/PeopleColumn.test.tsx), and [`offlineReactivity.test.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/store/offlineReactivity.test.ts).
  - Full-stack Playwright E2E test (`26. All-Tasks-Done card animation stops automatically after 2 minutes`) in [`fullstack_e2e.spec.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/tests/integration/fullstack_e2e.spec.ts) and visual regression verification in [`screenshots.spec.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/tests/visual/screenshots.spec.ts).
  - Verified with full local CI (`./scripts/run_ci_locally.py --visual --e2e`).

---

### Phase 30: Preserve Issue Rank & Metadata on Edit (Zero List Jump / Flicker)

- **Overview**:
  Eliminated the temporary disappearance / jump-to-bottom of edited issues by preserving `rank`, `resolved_at`, `issue_links`, and assignee `avatar_url` across `PATCH /api/issues/{key}`, local SQLite hydration, WebSocket updates, and optimistic store reconciliation.
- **Root Cause & Fix**:
  - **Backend `update_issue` Preservation ([`main.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/presentation/main.py))**: Replaced manual `JiraIssue(...)` construction (which dropped `rank`, `resolved_at`, and `issue_links`) with `current_issue.model_copy(update={...})` and preserved assignee `avatar_url`, preventing the immediate `issue_updated` broadcast and `PATCH` response from stripping rank and pushing the edited card to the bottom of the list until `JiraSyncWorker` finished.
  - **SQLite `resolved_at` Round-Trip ([`storage.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/adapters/storage.py))**: Restored `resolved_at` from `raw_json` in `_row_to_issue`.
  - **Frontend Reconciliation & Modal Parity ([`boardStore.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/store/boardStore.ts), [`EditIssueModal.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/EditIssueModal.tsx))**: Preserved existing `rank` as a fallback across `updateIssueOptimistic`, `syncTransitionToBackend`, `flushOfflineQueue`, and `handleWsMessage`, and read snake_case `assignee.account_id` in `EditIssueModal`.
- **Testing & Verification**:
  - Backend API test `test_update_issue_preserves_rank_links_resolved_and_avatar` in [`test_api.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_api.py).
  - Frontend unit tests in [`boardStore.test.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/store/boardStore.test.ts) and [`EditIssueModal.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/EditIssueModal.test.tsx).
  - Full-stack Playwright E2E test (`27. Issue Editing: preserves rank and keeps edited card in place without jumping off-screen`) in [`fullstack_e2e.spec.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/tests/integration/fullstack_e2e.spec.ts).
  - Verified with full local CI (`./scripts/run_ci_locally.py --e2e`).

---

### Phase 31: ID-Based Workflow Transitions, Per-Issue Transition Discovery & Bidirectional Polish/English Status Support

- **Overview**:
  Hardened Jira workflow transitions across frontend, backend, and offline synchronization by introducing per-issue transition discovery, passing real Jira status and transition IDs, enabling safe category fallback for one-tap Quick Done across multilingual Jira workflows, removing English-only status heuristics, and failing fast on deterministic `400`/`404`/`422` Jira rejections.
- **Key Enhancements**:
  - **Per-Issue Transition Discovery & ID-First Matching (`main.py`, `jira_cloud_client.py`, `jira_client.py`, `EditIssueModal.tsx`)**:
    - Added `GET /api/issues/{key}/transitions` backed by Jira Cloud `GET /rest/api/3/issue/{key}/transitions` (`JiraTransition`), populating `EditIssueModal` with reachable workflow transitions for the specific issue while gracefully falling back to project columns offline.
    - Extended `TransitionRequest`, `IssueUpdateRequest`, `SyncWorker`, `StatusOption`, and `boardStore` to pass and prioritize `transition_id` and `target_status_id` (`statusId` from `BoardColumn.status_ids` / `JiraTransition.to_status.id`) so transitions remain resilient to Jira status renames or localization.
  - **Language-Independent Quick Done & Bidirectional Polish/English Status Handling (`IssueCard.tsx`, `translate.ts`, `StatusIcon.tsx`, `models.py`)**:
    - Updated `IssueCard` Quick Done (`markIssueDoneWithUndo`) to pass `targetStatusId` and `allowCategoryFallback: true`, ensuring one-tap completion succeeds even if a Jira project uses Polish status names (`"Gotowe"`) or distinct per-issue-type Done statuses.
    - Added shared `infer_status_category` helper in [`models.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/domain/models.py), expanded [`map_category_key`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/adapters/jira_cloud_client.py) and [`StatusIcon.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/StatusIcon.tsx) with Polish status tokens (`"W przeglądzie"`, `"Zablokowane"`, `"W toku"`, `"Gotowe"`), and made [`translateStatus`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/i18n/translate.ts) bidirectional between English and Polish.
  - **Deterministic Rejection Rollback in `SyncWorker` (`sync_worker.py`)**:
    - Marked `400`, `404`, and `422` Jira API errors on transitions/updates/ranking as unrecoverable (`failed`), preventing infinite retry loops and immediately restoring remote state in SQLite with an `issue_updated` WebSocket broadcast.
- **Testing & Verification**:
  - Backend unit & integration tests in [`test_jira_cloud_client.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_jira_cloud_client.py), [`test_api.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_api.py), and [`test_sync_worker.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_sync_worker.py).
  - Frontend unit, component, and offline reactivity tests in [`i18n.test.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/i18n/i18n.test.ts), [`boardUtils.test.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/utils/boardUtils.test.ts), [`StatusSelect.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/StatusSelect.test.tsx), [`IssueCard.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/IssueCard.test.tsx), [`EditIssueModal.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/EditIssueModal.test.tsx), [`boardStore.test.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/store/boardStore.test.ts), and [`offlineReactivity.test.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/store/offlineReactivity.test.ts).
  - Full-stack Playwright E2E test (`28. Per-issue workflow transitions & ID-based status updates in Edit modal and Polish Quick Done`) and full local CI verification (`./scripts/run_ci_locally.py --visual --e2e`).

---

<<<<<<< HEAD
### Phase 32: Automatic PWA Frontend Updates & Atomic Offline Version Preservation (HOME-15901)

- **Overview**:
  Upgraded the Progressive Web App (PWA) Service Worker build and runtime lifecycle so installed PWAs and always-on dashboards automatically update to newly deployed frontend versions whenever network connectivity is available, while preserving the cached offline version intact whenever offline or during interrupted updates—without sacrificing sub-10ms instant cache-first startup (`HOME-15502`).
- **Key Enhancements**:
  - **Deterministic Build-Time Service Worker Stamping (`pwaBuildPlugin.ts`, `vite.config.ts`)**:
    - Added [`pwaServiceWorkerPlugin`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/utils/pwaBuildPlugin.ts) wired into [`vite.config.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/vite.config.ts) to compute a deterministic `<version>-<12-char-sha256>` `BUILD_ID` over `package.json`, built `index.html`, and all emitted runtime assets (`./assets/*`, excluding `.map` sourcemaps) and stamp `dist/sw.js` on every build.
    - Guarantees every frontend release or hotfix produces a byte-distinct `sw.js` and versioned cache (`jira-dashboard-v4-<buildId>`) so browsers detect updates automatically.
  - **Atomic, Offline-Safe Service Worker (`frontend/public/sw.js`)**:
    - Updated `install` to atomically precache the HTML shell (`./`) and all stamped runtime bundles with `{ cache: 'reload' }`; if the device is offline or any critical asset fails to download, the incomplete cache is deleted and `install` aborts so the previously installed offline Service Worker and cache stay 100% untouched.
    - Preserved instant `< 10ms` Stale-While-Revalidate navigation startup while guarding versioned builds against overwriting a working offline HTML cache with newer uncached HTML (proactively invoking `self.registration.update()` instead).
    - Passed `{ ignoreVary: true }` on cache lookups so CORS/proxy `Vary` headers (e.g. FastAPI `CORSMiddleware` on Vite `<script crossorigin>` modules) never break offline bundle serving, served immutable `/assets/` cache-first, and handled `{ type: 'SKIP_WAITING' }` messages.
  - **Seamless Client Auto-Reload & Safe Modal Guards (`pwa.ts`, `App.tsx`, `SettingsView.tsx`)**:
    - Wired `navigator.serviceWorker` `controllerchange` handling in [`pwa.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/utils/pwa.ts) to reload automatically when a newer Service Worker replaces an existing controller (skipping initial first-visit claim and enforcing a 10s `sessionStorage` reload-loop cooldown).
    - Added `online`, `focus`, `visibilitychange`, periodic (15m), WebSocket reconnect (`App.tsx`), and backend version mismatch (`SettingsView.tsx`) update checks, skipping all update checks while `navigator.onLine === false`.
    - Deferred automatic reloads via `setPwaReloadGuard` / `applyPendingPwaUpdate` while a Create or Edit issue modal is open so active user input is never lost.
- **Testing & Verification**:
  - Unit and offline reactivity tests in [`pwaBuildPlugin.test.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/utils/pwaBuildPlugin.test.ts), [`serviceWorkerCache.test.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/utils/serviceWorkerCache.test.ts), [`pwa.test.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/utils/pwa.test.ts), [`App.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/App.test.tsx), and [`offlineReactivity.test.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/store/offlineReactivity.test.ts).
  - Full-stack real-browser Service Worker Playwright E2E test (`29. PWA Auto-Update when online and offline version preservation when offline (HOME-15901)`) in [`fullstack_e2e.spec.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/tests/integration/fullstack_e2e.spec.ts).
  - Verified with full local CI (`./scripts/run_ci_locally.py --e2e --visual`).

---

### Phase 33: Complete Cache Reset & In-Memory Test Database Isolation

- **Overview**:
  Prevented automated test runs from polluting the local preview SQLite database (`data/jira_dashboard.sqlite3`) with `FakeJiraClient` seed data (including `"Alex Lead"`), and hardened "Clear local data & re-fetch" (`Wyczyść dane lokalne i pobierz ponownie`) so it purges all cached frontend and backend state without stale users or race conditions surviving.
- **Key Enhancements**:
  - **In-Memory Test Database Isolation ([`conftest.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/conftest.py), [`backend/tests/__init__.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/__init__.py), [`run_ci_locally.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/scripts/run_ci_locally.py), [`playwright.config.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/playwright.config.ts))**:
    - Configured pytest, unittest, local CI runner, and Playwright E2E/Visual servers to default to `SQLITE_DB_PATH=":memory:"` (and isolated `HA_OPTIONS_PATH` for backend unit/integration tests), keeping local preview (`data/jira_dashboard.sqlite3`) completely untouched.
    - Guarded `FakeJiraClient.get_assignable_users` in [`jira_client.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/adapters/jira_client.py) so fallback `"Alex Lead"` / `"Jacek Marchwicki"` profiles are only synthesized when `JIRA_USE_FAKE=1`.
  - **Full Backend & Frontend Cache Reset ([`main.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/presentation/main.py), [`storage.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/adapters/storage.py), [`firestore_storage.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/adapters/firestore_storage.py), [`jira_cloud_client.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/adapters/jira_cloud_client.py), [`boardStore.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/store/boardStore.ts))**:
    - Added `StorageProtocol.clear_board_cache()`, `JiraCloudClient.clear_user_cache()`, and `POST /api/cache/clear` to wipe backend cached board metadata, issues (including stale `TMP-` entries), sync outbox, aliases, event streams, and in-memory Jira user caches while preserving shared `account_types` and image caches.
    - Updated `clearLocalDataAndRefetch()` to clear all cached Zustand fields (`issues`, `availableUsers`, `currentUser`, `currentUserAccountId`, `accountTypes`, `activeFilters`, `searchQuery`, `pendingQuickDone`, `offlineOutbox`, `rollbackQueue`) and `localStorage` keys, call `POST /api/cache/clear`, and sequentially await `/api/board?refresh=true` before `/api/users` and `/api/account-types` so `/api/users` never races against stale backend storage.
- **Testing & Verification**:
  - Backend unit, storage compliance, and API tests in [`test_storage_compliance.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_storage_compliance.py), [`test_jira_client.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_jira_client.py), and [`test_api.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_api.py).
  - Frontend store unit tests in [`boardStore.test.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/store/boardStore.test.ts) and Playwright E2E test 30 in [`fullstack_e2e.spec.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/tests/integration/fullstack_e2e.spec.ts).

---

### Phase 34: Android Kiosk Scheduled Sleep & Wake Time (HOME-15928)

- **Overview**:
  Added a configurable Sleep Schedule system to the Android Kiosk Companion (`android/`) so wallboard tablets automatically release `FLAG_KEEP_SCREEN_ON` at a configured sleep time (default **22:30**) to let the screen sleep, and automatically wake the display and resume keeping it awake at a configured wake time (default **06:00**).
- **Key Enhancements**:
  - **Pure Sleep-Window & Transition Engine (`SleepSchedulePolicy.kt`, `KeepScreenOnPolicy.kt`)**:
    - Added [`SleepSchedulePolicy`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/android/app/src/main/java/com/jacek/test/app/power/SleepSchedulePolicy.kt) supporting overnight (`22:30 -> 06:00`) and same-day sleep windows, equal-time no-op safety, `0..1439` minute clamping, and DST-aware next-transition computation (`computeNextTransition`).
    - Integrated sleep-window suppression into [`KeepScreenOnPolicy.kt`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/android/app/src/main/java/com/jacek/test/app/power/KeepScreenOnPolicy.kt) and [`KioskPreferences.kt`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/android/app/src/main/java/com/jacek/test/app/data/KioskPreferences.kt) (`sleep_schedule_enabled` default `false`, `sleep_time_minutes` default `1350`, `wake_time_minutes` default `360`).
  - **Play-Compliant Exact Alarm Scheduling & Android 16 Display Wake (`SleepScheduleManager.kt`, `SleepScheduleReceiver.kt`, `KioskActivity.kt`)**:
    - Added [`SleepScheduleManager`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/android/app/src/main/java/com/jacek/test/app/power/SleepScheduleManager.kt) using `AlarmManager.setExactAndAllowWhileIdle` (`SCHEDULE_EXACT_ALARM`) with automatic `setAndAllowWhileIdle` fallback, and [`SleepScheduleRescheduleReceiver`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/android/app/src/main/java/com/jacek/test/app/receiver/SleepScheduleRescheduleReceiver.kt) + [`BootReceiver`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/android/app/src/main/java/com/jacek/test/app/receiver/BootReceiver.kt) for reboot, clock, timezone, and permission-change rescheduling.
    - Added [`SleepScheduleReceiver`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/android/app/src/main/java/com/jacek/test/app/receiver/SleepScheduleReceiver.kt) and transient `EXTRA_WAKE_SCREEN` handling in [`KioskActivity.kt`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/android/app/src/main/java/com/jacek/test/app/ui/KioskActivity.kt) (with `ACTION_TIME_TICK` and `ACTION_SLEEP_SCHEDULE_EVALUATE` sync) to wake the display on schedule without breaking manual power-off sleep behavior.
  - **Material 3 Time Picker UI & EN/PL Localization (`MainConfigScreen.kt`, `MainActivity.kt`)**:
    - Added the **Sleep Schedule** toggle, **Sleep Time** / **Wake Time** Material 3 `TimePicker` dialogs, and an **Alarms & Reminders** permission row (`ACTION_REQUEST_SCHEDULE_EXACT_ALARM`) in [`MainConfigScreen.kt`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/android/app/src/main/java/com/jacek/test/app/ui/MainConfigScreen.kt), localized in English and Polish (`values/strings.xml`, `values-pl/strings.xml`).
- **Testing & Verification**:
  - Added unit tests in `SleepSchedulePolicyTest.kt`, `KeepScreenOnPolicyTest.kt`, and `KioskPreferencesTest.kt`, plus EN/PL resource parity verification via `StringResourcesParityTest.kt`.
  - Verified live end-to-end sleep, display timeout (`mWakefulness=Asleep`), scheduled wake (`mWakefulness=Awake`), and manual power-off retention on physical Android 16 tablet (`HA2BXNQC`).
  - Verified via `./gradlew test`, `./gradlew assembleDebug`, and `./scripts/run_ci_locally.py`.

---

### Phase 35: Deterministic Self-Hosted Fonts, Layout Stability & Linux Visual CI Tooling

- **Overview**:
  Eliminated cross-OS typography and layout-height drift between macOS development machines and Ubuntu Linux GitHub Actions runners by bundling self-hosted webfonts, stabilizing dynamic-height components with `minHeight`, and adding canonical Linux Docker and GitHub Actions tooling for Playwright visual snapshots.
- **Key Enhancements**:
  - **Self-Hosted Deterministic Webfonts (`fonts.css`, `theme.css`, `main.tsx`)**:
    - Bundled `@fontsource/inter` (weights `400`–`900`) and `@fontsource/jetbrains-mono` (weights `400`–`700`) `latin` and `latin-ext` `.woff2` subsets (covering English and Polish) in [`fonts.css`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/tokens/fonts.css) and mapped `--font-sans` / `--font-mono` via Tailwind CSS v4 `@theme` in [`theme.css`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/tokens/theme.css).
    - Because Vite emits `.woff2` files into `dist/assets/`, the PWA Service Worker build plugin automatically precaches them for zero-network offline rendering.
  - **Component `minHeight` Layout Stabilizers (`CreateIssueModal.tsx`, `RichTextEditor.tsx`, `SettingsView.tsx`)**:
    - Added `sm:min-h-[min(780px,90vh)]` to the desktop dialog container in [`CreateIssueModal.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/CreateIssueModal.tsx) and `leading-5` to [`RichTextEditor.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/RichTextEditor.tsx) so modal heights remain identical across OSes without overflowing shorter viewports.
    - Added uniform `min-h-[116px]` across all celebration mascot cards in [`SettingsView.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/SettingsView.tsx).
  - **Canonical Linux Playwright Container & GitHub Action (`run_playwright_docker.py`, `update-visual-snapshots.yml`)**:
    - Added [`run_playwright_docker.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/scripts/run_playwright_docker.py), `test:visual:docker` / `test:visual:update:docker` npm scripts in [`package.json`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/package.json), `--visual-docker` in [`run_ci_locally.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/scripts/run_ci_locally.py), and `PLAYWRIGHT_PYTHON` override in [`playwright.config.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/playwright.config.ts) to run Playwright in `mcr.microsoft.com/playwright:v<version>-noble` (`linux/amd64`) with isolated Linux volumes.
    - Added [`update-visual-snapshots.yml`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/.github/workflows/update-visual-snapshots.yml) (`workflow_dispatch`) to regenerate and verify Linux visual baselines directly on `ubuntu-latest` (`pr` or `commit` publish modes).
- **Testing & Verification**:
  - Added typography token tests in [`fonts.test.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/tokens/fonts.test.ts), component layout tests in [`CreateIssueModal.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/CreateIssueModal.test.tsx) and [`SettingsView.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/SettingsView.test.tsx), and Docker/workflow tests in [`test_playwright_docker.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_playwright_docker.py).

---

### Phase 36: Clickable Plain-Text Links in Description Preview

- **Overview**:
  Made plain-text URLs (`https://...`, `http://...`, angle-bracketed `<https://...>`, and `www....`) clickable in the Description **Preview** (and comments) even when they are not written in Markdown `[text](url)` syntax—including Jira Cloud `inlineCard` links converted to bare URLs by `adf_to_markdown`.
- **Key Enhancements**:
  - **Safe Plain-URL Autolinking (`RichTextEditor.tsx`)**:
    - Extended `parseInline` inside `renderRichText` to autolink bare `http://` / `https://` URLs, `<https://...>` autolinks, and standalone `www....` domains via shared `renderSafeLink` (`target="_blank"`, `rel="noopener noreferrer"`, `break-words` wrapping).
    - Added `splitTrailingUrlPunctuation` so trailing prose punctuation (`.,;:!?"'`) and unmatched closing brackets (`)`, `]`) remain plain text outside the link while balanced parentheses inside URLs (such as Wikipedia links) stay intact.
    - Enabled recursive inline parsing inside `**bold**`, `*italic*`, and `~~strikethrough~~` spans while keeping URLs inside inline code (`` `...` ``), fenced code blocks (` ``` `), incomplete schemes (`https://...`), and existing `[label](url)` anchors free of nested or broken links.
- **Testing & Verification**:
  - Added unit and component tests in [`RichTextEditor.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/RichTextEditor.test.tsx) and [`EditIssueModal.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/EditIssueModal.test.tsx).
  - Added full-stack Playwright E2E test (`31. Description Preview renders plain-text URLs as clickable links`) in [`fullstack_e2e.spec.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/tests/integration/fullstack_e2e.spec.ts) and Preview link verification in [`screenshots.spec.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/tests/visual/screenshots.spec.ts).
  - Verified with full local CI (`./scripts/run_ci_locally.py`).

---

<<<<<<< HEAD
### Phase 37: Auto Theme Mode & Dark Theme Style Toggle (Standard vs. Kiosk OLED)

- **Overview**:
  Refined the per-device Settings **Theme** experience to default to **Auto** (following the browser/OS/Android WebView `prefers-color-scheme`), paired with a dedicated **Dark theme style** toggle allowing users to select between **Standard** (slate dark) and **Kiosk (OLED)** (pure black high-contrast) whenever dark mode can apply.
- **Key Enhancements**:
  - **System-Reactive Theme Resolution & Migration ([`themeBridge.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/tokens/themeBridge.ts), [`boardStore.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/store/boardStore.ts), [`App.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/App.tsx))**:
    - Updated `ThemeMode` to `'auto' | 'dark' | 'light'` (defaulting to `'auto'`) and added `DarkThemeVariant` (`'standard' | 'kiosk'`, persisted in `ha_jira_dark_variant`) alongside `ResolvedTheme` (`'dark' | 'light' | 'kiosk'`).
    - Migrated legacy standalone `'kiosk'` preferences cleanly to `theme: 'dark'` + `darkVariant: 'kiosk'`.
    - Added `getSystemThemeScheme()`, `resolveTheme()`, and `subscribeToSystemThemeChange()` so **Auto** dynamically responds in $< 50\text{ms}$ to live `prefers-color-scheme` transitions without network requests or `offlineOutbox` mutations.
  - **Settings UI & Localization ([`SettingsView.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/SettingsView.tsx), [`en.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/i18n/locales/en.ts), [`pl.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/i18n/locales/pl.ts))**:
    - Replaced the primary 3-way selector with **Auto**, **Dark**, and **Light** (`Auto` / `Ciemny` / `Jasny` in Polish), displaying the active resolved scheme when **Auto** is selected.
    - Added the **Dark theme style** (`Styl ciemnego motywu`) toggle with **Standard** (`Standardowy`) and **Kiosk (OLED)** options, automatically disabled (`disabled` / `aria-disabled` with muted styling) when **Light** is selected while preserving the chosen variant for **Auto** and **Dark**.
- **Testing & Verification**:
  - Unit, component, and offline reactivity tests in [`themeBridge.test.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/tokens/themeBridge.test.ts), [`SettingsView.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/SettingsView.test.tsx), [`App.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/App.test.tsx), [`Header.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/Header.test.tsx), and [`offlineReactivity.test.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/store/offlineReactivity.test.ts).
  - Full-stack Playwright E2E test (`24. Theme switcher lives in Settings tab`) and updated Settings visual regression snapshots (`settings-view-desktop-dark.png`, `settings-view-desktop-light.png`, `settings-view-mobile.png`, `settings-view-mobile-kiosk.png`, `settings-view-polish-desktop.png`).
  - Verified with full local CI (`./scripts/run_ci_locally.py --visual --e2e`).

---

### Phase 38: Expandable Write & Preview Description Editor

- **Overview**:
  Added a shared expand/collapse toggle in [`RichTextEditor.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/RichTextEditor.tsx) available in both **Write** and **Preview** modes (off by default), letting users expand long descriptions inline to full content height so scrolling happens naturally via the outer modal instead of a cramped inner scroll box.
- **Key Enhancements**:
  - **Shared Header Toggle (`RichTextEditor.tsx`)**:
    - Added a compact icon toggle (`data-testid="rich-text-expand-toggle"`, `Maximize2`/`Minimize2`, `aria-pressed`) in the editor header bar, accessible in both **Write** and **Preview** tabs and initialized to `false` (off) by default.
    - Preserves the expanded state when switching between **Write** and **Preview**, and resets automatically when closing the modal or switching issues.
  - **Unbounded Inline Expansion (`Preview` & `Write`)**:
    - **Preview**: Removes `max-h-56` and `overflow-y-auto` when expanded so long markdown renders at full height inline and scrolls smoothly with the modal.
    - **Write**: Uses `useLayoutEffect` to auto-size the `<textarea>` height to its full `scrollHeight` (minimum `80px`) on toggle and as text changes, replacing manual `resize-y` with `resize-none overflow-hidden` while expanded and restoring defaults on collapse.
  - **Localization (`en.ts`, `pl.ts`)**:
    - Added English and Polish `aria-label` and `title` strings (`editor.expandTitle`, `editor.collapseTitle`, `editor.expandAria`, `editor.collapseAria`).
- **Testing & Verification**:
  - Added component unit tests in [`RichTextEditor.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/RichTextEditor.test.tsx) covering default-off behavior, Preview expand/collapse, Write auto-height expansion/typing updates, and shared state across tab switches.
  - Added Playwright visual & scroll-height verification in [`screenshots.spec.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/tests/visual/screenshots.spec.ts) with new snapshots `component-modal-create-preview-expanded.png` and `component-modal-create-write-expanded.png`.
  - Verified with full local CI (`./scripts/run_ci_locally.py`).

---

### Phase 39: Task Editor Quick Copy Link & Relocated Jira Issue Link

- **Overview**:
  Improved link sharing and header hierarchy in the Task Editor (`EditIssueModal`) by introducing a stacked eyebrow header with a neutral task key, adding an equal-height **Copy link** button that copies the Home Tasks Manager deep link (Ingress-aware), and relocating the external Jira issue link into the secondary buttons row as **Open in Jira**.
- **Key Enhancements**:
  - **Stacked Header & Quick Copy Task Link (`EditIssueModal.tsx`, `navigation.ts`, `clipboard.ts`)**:
    - Added [`buildTaskUrl`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/utils/navigation.ts) to build the full origin-qualified Home Tasks Manager `/task/<KEY>` URL (preserving any `/api/hassio_ingress/<token>` prefix).
    - Added [`copyToClipboard`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/utils/clipboard.ts) using `navigator.clipboard.writeText` with a `document.execCommand('copy')` fallback for non-HTTPS local/Ingress origins.
    - Redesigned the sticky header with a muted monospace eyebrow task key (`data-testid="edit-issue-key"`) above the modal title, paired on the right with equal-height (`36px`) **Copy link** (`data-testid="copy-task-link-button"`) and **Save** buttons and zero network/outbox side effects when offline.
  - **Relocated Original Jira Button & Localization (`EditIssueModal.tsx`, `en.ts`, `pl.ts`)**:
    - Removed the external Jira anchor from the modal header and placed `Open in Jira` (`data-testid="open-in-jira-link"`) directly in the secondary actions row alongside `Clone task` and `Delete task`.
    - Added English and Polish translations (`modal.copyTaskLink`, `modal.copyLinkShort`, `modal.taskLinkCopied`, `modal.copiedShort`, `modal.openInJira`).
- **Testing & Verification**:
  - Unit and component tests in [`navigation.test.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/utils/navigation.test.ts), [`clipboard.test.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/utils/clipboard.test.ts), and [`EditIssueModal.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/EditIssueModal.test.tsx).
  - Full-stack Playwright E2E verification (`10. Issue Editing`) in [`fullstack_e2e.spec.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/tests/integration/fullstack_e2e.spec.ts) and visual snapshots (`component-modal-edit-jira-link-hover.png`, `component-modal-edit-copy-link-copied.png`) in [`screenshots.spec.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/tests/visual/screenshots.spec.ts).
  - Verified with full local CI (`./scripts/run_ci_locally.py`).

---

### Phase 40: Home Tasks Manager Icon & Metadata for MCP Servers

- **Overview**:
  Exposed the Home Tasks Manager branding icon (`pwa-192x192.png` / `favicon.svg` / `favicon.ico`) and display metadata (`title: "Home Tasks Manager"`, `description`, `websiteUrl`, and `icons`) across the Model Context Protocol (`MCP`) server endpoints so Gemini and other MCP clients render the Home Tasks Manager icon instead of a generic default icon.
- **Key Enhancements**:
  - **MCP `initialize` `serverInfo` & `GET /mcp` Metadata ([`mcp.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/presentation/mcp.py), [`main.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/presentation/main.py))**:
    - Added `SERVER_TITLE` (`"Home Tasks Manager"`), `SERVER_DESCRIPTION`, `websiteUrl`, and `get_server_icons(base_url)` conforming to the MCP 2025-11-25 `Implementation` / `Icon` schema.
    - When served over `https://` (e.g., Google Cloud Run for Gemini), emits public `https://.../pwa-192x192.png` (`192x192`) and `https://.../favicon.svg` (`any`) icon URLs followed by inline base64 `data:` URI fallbacks; over local `http://` or empty base URLs, emits only `data:` URIs to comply with MCP client security rules.
    - Updated `GET /mcp` JSON status metadata to include `title`, `description`, and `icons`.
  - **Packaged Icon Assets & Public HTTP Icon Routes (`backend/src/jira_dashboard/presentation/assets/`, [`main.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/presentation/main.py))**:
    - Bundled `home-tasks-manager.png` and `home-tasks-manager.svg` inside the backend package so MCP icon responses and fallback HTTP routes work even without a prebuilt frontend distribution.
    - Added unauthenticated `GET`/`HEAD` `/favicon.ico` (PNG-wrapped ICO) and fallback `/favicon.svg` and `/pwa-192x192.png` routes with `Cache-Control: public, max-age=86400`.
- **Testing & Verification**:
  - Added unit and integration tests in [`test_mcp.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_mcp.py) (`test_mcp_initialize_includes_server_icons_for_https_and_local_urls`, `test_mcp_http_endpoints_serve_icons_and_metadata`) and official MCP Python Client SDK assertions in [`test_mcp_client_sdk.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_mcp_client_sdk.py).
  - Verified with full local CI (`./scripts/run_ci_locally.py`).




---

### Phase 41: MCP Apps Interactive Task Card & Inline Editor (`ui://home-tasks/task-card`)

- **Overview**:
  Added support for the **MCP Apps** extension (`io.modelcontextprotocol/ui`) so supporting AI hosts (Claude, ChatGPT, VS Code, etc.) render an interactive task preview and inline editor directly inside the chat thread whenever tasks are created, edited, assigned, transitioned, commented on, or inspected—reusing Home Tasks Manager's familiar UI controls and design tokens.
- **Key Enhancements**:
  - **MCP Apps Protocol Support ([`mcp.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/presentation/mcp.py), [`main.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/src/jira_dashboard/presentation/main.py))**:
    - Negotiates `resources` and `io.modelcontextprotocol/ui` (`mimeTypes: ["text/html;profile=mcp-app"]`) during `initialize`.
    - Implements `resources/list` and `resources/read` serving `ui://home-tasks/task-card` (`text/html;profile=mcp-app`) with strict deny-by-default `_meta.ui.csp` (`connectDomains: []`, `resourceDomains: []`).
    - Binds `_meta.ui.resourceUri` on `home_tasks_create_task`, `home_tasks_edit_task`, `home_tasks_assign_task`, `home_tasks_transition_task`, `home_tasks_add_comment`, and `home_tasks_get_task`, returning `structuredContent` (task fields, `available_users`, `available_statuses`, `comments`, and `recreated_task`) alongside existing text `content` for progressive enhancement.
    - Allows unauthenticated `resources/list` and static `ui://home-tasks/*` `resources/read` shells while enforcing `AuthProvider` on `tools/call` and any non-`ui://` resource reads across `/mcp` and `/messages`.
  - **Single-File React MCP App Bundle ([`TaskCardApp.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/mcp/TaskCardApp.tsx), [`main.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/mcp/main.tsx), [`vite.mcp.config.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/vite.mcp.config.ts))**:
    - Renders a live card preview paired with the familiar inline adjustment controls (`AssigneeSelect`, `IssueTypeSelect`, `StatusSelect`, `PrioritySelect`, `DatePicker`, `RichTextEditor`, `recreate_after` presets, one-tap **Done**, and inline comments) synced via `@modelcontextprotocol/ext-apps` (`ontoolresult`, `callServerTool`, `updateModelContext`, `openLink`, and `useHostStyleVariables` / `applyDocumentTheme`).
    - Applies sub-50ms optimistic card preview updates before `home_tasks_edit_task` / `home_tasks_transition_task` resolves and rolls back cleanly on server errors; broadcasts mutations to wallboards and PWAs via `_mcp_broadcast`.
    - Compiles into a self-contained single-file bundle (`frontend/dist/mcp-apps/task-card.html`) via `vite-plugin-singlefile` during `pnpm build`, automatically packaged into Docker and Home Assistant Add-on images.
- **Testing & Verification**:
  - Backend unit & OAuth integration tests in [`test_mcp_apps.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_mcp_apps.py).
  - Frontend component tests (optimistic update, error rollback, Mark Done with recurring task creation, comments) in [`TaskCardApp.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/mcp/TaskCardApp.test.tsx).
  - Playwright visual regression snapshots (`mcp-task-card-dark.png`, `mcp-task-card-light.png`) in [`screenshots.spec.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/tests/visual/screenshots.spec.ts) verified via `resources/read` and `tools/call`.
  - Verified with full local CI (`./scripts/run_ci_locally.py --visual --e2e`).

---

### Phase 42: Cross-OS Visual CI Hardening & Linux Baseline Guard

- **Overview**:
  Eliminated recurring Ubuntu Linux visual CI failures caused by macOS CoreText vs. Linux FreeType/Skia glyph rasterization and intrinsic width drift on newly introduced UI controls and dense-text snapshots.
- **Key Enhancements**:
  - **Deterministic Minimum Dimensions (`EditIssueModal.tsx`)**:
    - Added `justify-center min-w-[128px] min-h-[44px]` to `open-in-jira-link` so its bounding box no longer drifts (`120x45` on macOS vs. `118x45` on Linux) across OS font engines.
  - **Dense-Text Snapshot Resilience (`screenshots.spec.ts`)**:
    - Concisely sized the 18-line expanded Markdown fixture in `Capture Create Issue Modal Snapshot` so it continues validating collapsed (`<= 230px`) vs. expanded (`> 250px`) inline scroll behavior while avoiding >5% subpixel glyph-edge noise.
  - **Host Snapshot Update Guard & Workflow Alignment (`run_playwright_visual_update.py`, `package.json`, `implement-feature-workflow`)**:
    - Added [`run_playwright_visual_update.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/scripts/run_playwright_visual_update.py) behind `pnpm --dir frontend test:visual:update` to block accidental non-Linux host baseline updates unless `ALLOW_HOST_SNAPSHOT_UPDATE=1` is explicitly set, steering contributors to `test:visual:update:docker` or `.github/workflows/update-visual-snapshots.yml`.
- **Testing & Verification**:
  - Added component layout assertions in [`EditIssueModal.test.tsx`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/src/components/EditIssueModal.test.tsx) and host-guard unit tests in [`test_playwright_docker.py`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/backend/tests/test_playwright_docker.py).

---

### Phase 43: Automated README Example Dashboard Screenshot & Family Fixtures

- **Overview**:
  Replaced the manually captured `docs/images/dashboard-example.png` with an automated, deterministic Playwright visual regression test generating `frontend/tests/screenshots/dashboard-example.png` directly from the live React SPA and FastAPI backend, ensuring the README hero screenshot stays up to date automatically on every UI change and release.
- **Key Enhancements**:
  - **Realistic English Family Board Fixture (`frontend/tests/fixtures/dashboard-example/`)**:
    - Added [`familyBoardFixture.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/tests/fixtures/dashboard-example/familyBoardFixture.ts) defining an English `HOME Board` (`Active Issues`) across 4 family members (**Jack**, **Anna**, **Luna**, **Zoe**) with realistic household, childcare, health, and school tasks spanning `Overdue`, `In Progress`, `To Do`, `Done (last 24h)`, and `Backlog` sections.
    - Added 4 illustrated family avatars (`avatar_jack.jpg`, `avatar_anna.jpg`, `avatar_luna.jpg`, `avatar_zoe.jpg`) and 15 task illustrations (`task_*.jpg`) covering every fixture issue, served deterministically via Playwright route handlers without live Gemini API calls.
  - **Visual Regression & Single Source of Truth (`screenshots.spec.ts`, `README.md`)**:
    - Added `Capture English family dashboard example screenshot (dashboard-example.png)` in [`screenshots.spec.ts`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/frontend/tests/visual/screenshots.spec.ts) pinned to `UTC` / `en-US` and fixed clock `2026-10-15T18:30:00Z` for deterministic rendering.
    - Removed legacy `docs/images/dashboard-example.png` and updated [`README.md`](file:///Users/jacek/Documents/apps/jacek-marchwicki/homeassistant-jira/README.md) to link directly to `frontend/tests/screenshots/dashboard-example.png`, leveraging CI (`ci.yml`) and `update-visual-snapshots.yml` as a single automated workflow.
- **Testing & Verification**:
  - Verified screenshot generation and visual regression pass via Playwright (`screenshots.spec.ts`).
  - Verified full local CI pipeline (`./scripts/run_ci_locally.py`).
