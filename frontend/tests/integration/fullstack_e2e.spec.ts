import { test, expect } from '@playwright/test';
import * as http from 'node:http';

/**
 * End-to-End Integration Suite.
 *
 * Tests the complete application stack (React Frontend <-> WebSocket Hub <-> FastAPI REST API <-> Fake Jira Engine).
 * Validates data loading, optimistic UI transitions, live webhook updates, and graceful rollback on simulated failure.
 */

test.describe('Full-Stack Dashboard Integration (Frontend <-> FastAPI <-> Fake Jira)', () => {
  test.beforeEach(async ({ page }) => {
    // Reset test state and wipe database cleanly before each test to guarantee test isolation
    await page.request.post('/api/test/reset');
    await page.goto('/');
    await expect(page.locator('h1')).toHaveText('Engineering Sprint Board');
  });

  test.afterEach(async ({ page }) => {
    // Clean SQLite database and in-memory Fake Jira state after each test
    try {
      await page.request.post('/api/test/reset');
    } catch {
      // Ignore if server or page context is already terminated
    }
  });

  test('1. Full-Stack Data Loading: renders board, sprint, and issues from backend', async ({ page }) => {
    // 1. Validate Board Header
    await expect(page.locator('h1')).toHaveText('Engineering Sprint Board');
    await expect(page.getByText('Active Sprint 42')).toBeVisible();

    // 2. Validate Live WebSocket Connection badge
    await expect(page.getByText('Live WebSocket')).toBeVisible();

    // 3. Validate Columns and Seed Issues (by default "Assigned to Me" and "Active" are selected)
    await expect(page.locator('article', { hasText: 'PROJ-101' }).first()).toBeVisible();
    await expect(page.getByText('Configure Home Assistant Ingress dynamic proxy support').first()).toBeVisible();
    await expect(page.locator('article', { hasText: 'PROJ-85' }).first()).toBeVisible();
    await expect(page.locator('article', { hasText: 'PROJ-72' }).first()).toBeVisible();
    // PROJ-98 is visible in Alex Lead's column on the People board
    await expect(page.locator('article', { hasText: 'PROJ-98' }).first()).toBeVisible();
  });

  test('2. User Interaction: one-tap "Done" triggers optimistic mutation and syncs with backend', async ({ page }) => {
    // Locate card PROJ-101 in To Do column
    const proj101Article = page.locator('article', { hasText: 'PROJ-101' }).first();
    await expect(proj101Article).toBeVisible();

    // Intercept transition request to verify backend communication
    const transitionPromise = page.waitForResponse(
      (res) => res.url().includes('/api/issues/PROJ-101/transition') && res.status() === 200
    );

    // Click the "Done" quick action button
    const doneButton = proj101Article.getByTitle('Quick Action: Mark as Done');
    await doneButton.click();

    // Await API confirmation
    const transitionResponse = await transitionPromise;
    expect(transitionResponse.ok()).toBeTruthy();

    // Card should now be marked as done (line-through summary text)
    await expect(proj101Article.locator('p')).toHaveClass(/line-through/);
  });

  test('3. Real-Time Webhook Push: incoming Jira webhook updates UI automatically via WebSocket', async ({ page }) => {
    // Verify PROJ-85 is initially on board (not line-through)
    const proj85Article = page.locator('article', { hasText: 'PROJ-85' }).first();
    await expect(proj85Article).toBeVisible();
    await expect(proj85Article.locator('p')).not.toHaveClass(/line-through/);

    // Simulate an external Jira Cloud webhook arriving at the FastAPI backend
    const webhookPayload = {
      webhookEvent: 'jira:issue_updated',
      issue: {
        id: '85',
        key: 'PROJ-85',
        fields: {
          summary: 'Jira webhook ingestion & signature validation engine (Done via Jira Webhook)',
          status: {
            name: 'Done',
            statusCategory: { id: 3, key: 'done', name: 'Done' },
          },
        },
      },
    };

    const webhookRes = await page.request.post('/api/webhooks/jira', {
      data: webhookPayload,
    });
    expect(webhookRes.ok()).toBeTruthy();

    // Verify UI updates live over WebSocket without page refresh!
    await expect(proj85Article.locator('p')).toHaveText(
      'Jira webhook ingestion & signature validation engine (Done via Jira Webhook)',
      { timeout: 5000 }
    );
    await expect(proj85Article.locator('p')).toHaveClass(/line-through/);
  });

  test('4. Optimistic Rollback: simulated Jira API rejection gracefully reverts UI and shows error banner', async ({
    page,
  }) => {
    // 1. Enable simulated Jira failure on backend (target: 'reject' rejects the transition on the Python backend)
    await page.request.post('/api/test/simulate-error', {
      data: {
        enable: true,
        status_code: 503,
        message: 'Jira Cloud service unavailable',
        target: 'reject',
      },
    });

    // Make sure all issues are visible to access PROJ-98 (assigned to Alex)
    await page.getByRole('button', { name: /All Issues/ }).click();

    const proj98Article = page.locator('article', { hasText: 'PROJ-98' });
    await expect(proj98Article).toBeVisible();

    // Attempt to transition PROJ-98 to "Done" (backend will reject with 503)
    const doneButton = proj98Article.getByTitle('Quick Action: Mark as Done');
    await doneButton.click();

    // UI should display error rollback banner once delayed undo timer (5000ms) dispatches
    const alertBanner = page.getByText('Failed to transition PROJ-98. Reverting to previous status.');
    await expect(alertBanner).toBeVisible({ timeout: 10000 });

    // PROJ-98 should NOT be struck through (reverted back to In Progress)
    await expect(proj98Article.locator('p')).not.toHaveClass(/line-through/);

    // Reset error simulation
    await page.request.post('/api/test/simulate-error', {
      data: { enable: false },
    });
  });

  test('5. People Board Sub-Sections: renders In Progress, Expedited, and Done sections for assignees', async ({
    page,
  }) => {
    // Show all issues to inspect cards across all people columns
    await page.getByRole('button', { name: /All Issues/ }).click();

    // 1. Verify visible people columns are rendered
    await expect(page.locator('h2', { hasText: 'Jacek Marchwicki' })).toBeVisible();
    await expect(page.locator('h2', { hasText: 'Alex Lead' })).toBeVisible();

    // 2. Verify In Progress section renders in-progress issues (PROJ-85)
    const inProgressSection = page.getByTestId('people-section-inprogress');
    await expect(inProgressSection.first().locator('article', { hasText: 'PROJ-85' })).toBeVisible();

    // 3. Verify Expedited section renders expedited issues (highest priority PROJ-98 in Alex Lead column)
    const expeditedSection = page.getByTestId('people-section-expedited');
    await expect(expeditedSection.locator('article', { hasText: 'PROJ-98' })).toBeVisible();

    // 4. Verify completed cards appear in Done section
    const doneSection = page.getByTestId('people-section-done');
    await expect(doneSection.first().locator('article', { hasText: 'PROJ-72' })).toBeVisible();
  });

  test('6. Status Dropdown Transition: Board & People columns have no status select, Backlog retains status dropdown', async ({
    page,
  }) => {
    // 0. Ensure all issues are visible (clear filters)
    await page.getByRole('button', { name: /All Issues/ }).click();

    // 1. Verify People column cards do NOT contain a status dropdown
    const proj101Article = page.locator('article', { hasText: 'PROJ-101' }).first();
    await expect(proj101Article).toBeVisible();
    await expect(proj101Article.locator('select[id^="status-select"]')).toHaveCount(0);
    await expect(proj101Article.locator('[role="combobox"][aria-label^="Change status"]')).toHaveCount(0);

    // 2. Switch to Backlog View and verify status select dropdown is present and functional
    await page.locator('header [aria-label="Backlog View"]').click();
    const proj104Row = page.locator('[data-testid="backlog-row-PROJ-104"]');
    await expect(proj104Row).toBeVisible();

    const backlogStatusSelect = proj104Row.locator('select[id^="backlog-status-select-PROJ-104"]');
    await expect(backlogStatusSelect).toHaveValue('Backlog');

    // Intercept transition request
    const transitionPromise = page.waitForResponse(
      (res) => res.url().includes('/api/issues/PROJ-104/transition') && res.status() === 200
    );

    // Select "In Progress" column option
    await backlogStatusSelect.selectOption('In Progress');

    // Verify backend received transition call
    const res = await transitionPromise;
    expect(res.ok()).toBeTruthy();

    // Verify select value is now updated
    await expect(backlogStatusSelect).toHaveValue('In Progress');

    // 3. Return to People view and verify bottom Backlog panel also retains status dropdown
    await page.locator('header [aria-label="People View"]').click();
    const expandBacklogBtn = page.locator('button[aria-label="Expand Backlog list"]');
    await expect(expandBacklogBtn).toBeVisible();
    await expandBacklogBtn.click();

    const panelRow = page.locator('[data-testid="backlog-panel"]').locator('[data-testid^="backlog-row-"]').first();
    await expect(panelRow.locator('select[id^="backlog-status-select-"]')).toBeAttached();
  });

  test('7. Filter and Search: instant search query filters displayed cards', async ({
    page,
  }) => {
    // Show all issues before testing text search query
    await page.getByRole('button', { name: /All Issues/ }).click();

    const searchInput = page.getByPlaceholder('Search key, summary, description...');
    await expect(searchInput).toBeVisible();

    // Filter by specific keyword
    await searchInput.fill('dynamic proxy');

    // PROJ-101 matches summary
    await expect(page.locator('article', { hasText: 'PROJ-101' })).toBeVisible();
    // PROJ-98 does not match
    await expect(page.locator('article', { hasText: 'PROJ-98' })).not.toBeVisible();

    // Clear search
    await searchInput.clear();
    await expect(page.locator('article', { hasText: 'PROJ-98' })).toBeVisible();
  });

  test('8. Quick Filters: "Assigned to Me", "Active", and "Hide Epics" toggle correctly and filter issues', async ({
    page,
  }) => {
    // Switch to Backlog View to test issue filtering by quick filters
    await page.locator('header [aria-label="Backlog View"]').click();

    // By default: "Assigned to Me" (current user avatar), "Active", and "Hide Epics" are selected
    const myBtn = page.getByRole('button', { name: /Filter by Jacek|Assigned to Me/i });
    const activeBtn = page.getByRole('button', { name: 'Active' });
    const hideEpicsBtn = page.getByRole('button', { name: 'Hide Epics' });
    const allBtn = page.getByRole('button', { name: /All Issues/ });

    await expect(myBtn).toHaveClass(/ring-\[var\(--jira-primary\)\]|bg-\[var\(--jira-primary\)\]/);
    await expect(activeBtn).toHaveClass(/bg-\[var\(--jira-primary\)\]/);
    await expect(hideEpicsBtn).toHaveClass(/bg-\[var\(--jira-primary\)\]/);
    await expect(allBtn).not.toHaveClass(/bg-\[var\(--jira-primary\)\]/);

    // PROJ-101 (Jacek) and PROJ-85 (unassigned) are visible; PROJ-98 (Alex) is hidden
    await expect(page.locator('div', { hasText: 'PROJ-101' }).first()).toBeVisible();
    await expect(page.locator('div', { hasText: 'PROJ-85' }).first()).toBeVisible();
    await expect(page.locator('div', { hasText: 'PROJ-98' })).not.toBeVisible();

    // Toggle "Assigned to Me" off -> PROJ-98 should become visible
    await myBtn.click();
    await expect(myBtn).not.toHaveClass(/ring-\[var\(--jira-primary\)\]|bg-\[var\(--jira-primary\)\]/);
    await expect(page.locator('div', { hasText: 'PROJ-98' }).first()).toBeVisible();

    // Toggle "Assigned to Me" back on -> PROJ-98 should be hidden again
    await myBtn.click();
    await expect(myBtn).toHaveClass(/ring-\[var\(--jira-primary\)\]|bg-\[var\(--jira-primary\)\]/);
    await expect(page.locator('div', { hasText: 'PROJ-98' })).not.toBeVisible();

    // Click "All Issues" -> all filters cleared, all issues visible
    await allBtn.click();
    await expect(allBtn).toHaveClass(/bg-\[var\(--jira-primary\)\]/);
    await expect(myBtn).not.toHaveClass(/ring-\[var\(--jira-primary\)\]|bg-\[var\(--jira-primary\)\]/);
    await expect(activeBtn).not.toHaveClass(/bg-\[var\(--jira-primary\)\]/);
    await expect(hideEpicsBtn).not.toHaveClass(/bg-\[var\(--jira-primary\)\]/);
    await expect(page.locator('div', { hasText: 'PROJ-98' }).first()).toBeVisible();
  });

  test('9. PWA Installability: serves valid manifest, icons, service worker, and mobile install prompt', async ({
    page,
    request,
  }) => {
    // 1. Verify Web App Manifest link in DOM
    const manifestLink = page.locator('link[rel="manifest"]');
    await expect(manifestLink).toHaveAttribute('href', 'manifest.webmanifest');

    // 2. Fetch and validate Manifest JSON
    const manifestRes = await request.get('/manifest.webmanifest');
    expect(manifestRes.ok()).toBeTruthy();
    const manifest = await manifestRes.json();
    expect(manifest.name).toBe('Jira Dashboard');
    expect(manifest.short_name).toBe('Jira');
    expect(manifest.display).toBe('standalone');
    expect(manifest.start_url).toBe('./');
    expect(manifest.scope).toBe('./');
    expect(manifest.theme_color).toBe('#0f172a');
    expect(manifest.background_color).toBe('#0f172a');

    // 3. Verify Android-required icons (192x192 and 512x512 including maskable)
    const icon192 = manifest.icons.find(
      (i: { sizes: string; purpose: string }) => i.sizes === '192x192' && i.purpose === 'any'
    );
    const icon512 = manifest.icons.find(
      (i: { sizes: string; purpose: string }) => i.sizes === '512x512' && i.purpose === 'any'
    );
    const iconMaskable192 = manifest.icons.find(
      (i: { sizes: string; purpose: string }) => i.sizes === '192x192' && i.purpose === 'maskable'
    );
    const iconMaskable512 = manifest.icons.find(
      (i: { sizes: string; purpose: string }) => i.sizes === '512x512' && i.purpose === 'maskable'
    );

    expect(icon192).toBeDefined();
    expect(icon512).toBeDefined();
    expect(iconMaskable192).toBeDefined();
    expect(iconMaskable512).toBeDefined();

    // 4. Verify icon assets exist on server
    const res192 = await request.get(`/${icon192.src}`);
    expect(res192.ok()).toBeTruthy();
    expect(res192.headers()['content-type']).toContain('image/png');

    const res512 = await request.get(`/${icon512.src}`);
    expect(res512.ok()).toBeTruthy();
    expect(res512.headers()['content-type']).toContain('image/png');

    // 5. Verify Service Worker asset is served
    const swRes = await request.get('/sw.js');
    expect(swRes.ok()).toBeTruthy();
    const swContent = await swRes.text();
    expect(swContent).toMatch(/jira-dashboard-v\d+/);
    expect(swContent).toContain('skipWaiting');

    // 6. Verify Install Button in Header triggers Guidance Modal
    const installBtn = page.getByRole('button', { name: 'Install App' });
    await expect(installBtn).toBeVisible();
    await installBtn.click();

    // Modal appears
    await expect(page.getByRole('dialog', { name: 'Install Jira Dashboard' })).toBeVisible();
    await expect(page.getByText('Desktop Browser')).toBeVisible();

    // Close modal
    await page.getByRole('button', { name: 'Got it' }).click();
    await expect(page.getByRole('dialog', { name: 'Install Jira Dashboard' })).not.toBeVisible();
  });

  test('10. Issue Editing: opens modal, copies task link, verifies lower Jira link, edits issue details, and saves to backend', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const proj101Article = page.locator('article', { hasText: 'PROJ-101' });
    await expect(proj101Article).toBeVisible();

    // Verify Edit button and direct Jira link are not present on board card
    await expect(proj101Article.getByRole('button', { name: 'Edit PROJ-101' })).toHaveCount(0);
    await expect(proj101Article.locator('a[aria-label="Open PROJ-101 in Jira"]')).toHaveCount(0);

    // Click the card to open details screen
    await proj101Article.click();

    // Modal dialog appears
    const dialog = page.getByRole('dialog', { name: /Edit Issue PROJ-101/ });
    await expect(dialog).toBeVisible();

    // Header has copy task link button and issue key, without Jira link
    const header = dialog.getByTestId('edit-issue-modal-header');
    await expect(header.getByTestId('edit-issue-key')).toHaveText('PROJ-101');
    await expect(header.locator('a[aria-label="Open PROJ-101 in Jira"]')).toHaveCount(0);
    const copyLinkBtn = header.getByTestId('copy-task-link-button');
    await expect(copyLinkBtn).toBeVisible();
    await copyLinkBtn.click();
    await expect(copyLinkBtn).toHaveAttribute('data-copied', 'true');
    const copiedTaskUrl = await page.evaluate(() => navigator.clipboard.readText());
    expect(copiedTaskUrl).toMatch(/^https?:\/\/[^/]+\/task\/PROJ-101$/);

    // Original Jira link is available in the lower buttons row as "Open in Jira"
    const openInJiraLink = dialog.getByTestId('open-in-jira-link');
    await expect(openInJiraLink).toBeVisible();
    await expect(openInJiraLink).toHaveText('Open in Jira');

    const summaryInput = dialog.locator('#edit-summary');
    await expect(summaryInput).toHaveValue(
      'Configure Home Assistant Ingress dynamic proxy support'
    );

    // Intercept PATCH request
    const patchPromise = page.waitForResponse(
      (res) => res.url().includes('/api/issues/PROJ-101') && res.status() === 200
    );

    // Edit summary
    await summaryInput.fill('Configure Home Assistant Ingress dynamic proxy support (Edited)');

    // Save changes
    await dialog.getByRole('button', { name: 'Save' }).click();

    // Verify modal closes
    await expect(dialog).not.toBeVisible();

    // Verify backend received update
    const patchRes = await patchPromise;
    expect(patchRes.ok()).toBeTruthy();

    // Verify card summary updated on board
    await expect(
      proj101Article.getByText(
        'Configure Home Assistant Ingress dynamic proxy support (Edited)'
      )
    ).toBeVisible();
  });

  test('11. Issue Creation: opens create modal from header, creates issue, and displays on board', async ({
    page,
  }) => {
    // Click the Create button in the Header
    const createBtn = page.getByRole('button', { name: 'Create Issue' });
    await expect(createBtn).toBeVisible();
    await createBtn.click();

    // Verify modal dialog appears
    const dialog = page.getByRole('dialog', { name: 'Create Issue' });
    await expect(dialog).toBeVisible();

    const summaryInput = dialog.locator('#create-summary');
    await expect(summaryInput).toBeVisible();

    // Intercept POST request
    const postPromise = page.waitForResponse(
      (res) => res.url().includes('/api/issues') && res.request().method() === 'POST' && res.status() === 201
    );

    // Fill in summary
    await summaryInput.fill('Automated E2E Created Issue');

    // Submit form
    await dialog.getByRole('button', { name: 'Create', exact: true }).click();

    // Verify modal closes
    await expect(dialog).not.toBeVisible();

    // Verify backend received POST and returned 201
    const postRes = await postPromise;
    expect(postRes.ok()).toBeTruthy();

    // Verify newly created issue appears on board
    await expect(page.locator('article', { hasText: 'Automated E2E Created Issue' }).first()).toBeVisible();
  });

  test('12. Done Column Filter: displays recently updated Done issues and hides Done issues older than 2 days', async ({
    page,
  }) => {
    // Wait for the board to be fully loaded and WebSocket connected
    await expect(page.locator('h1')).toHaveText('Engineering Sprint Board');
    await expect(page.getByText('Live WebSocket')).toBeVisible();
    await expect(page.locator('article', { hasText: 'PROJ-101' }).first()).toBeVisible();

    // 1. Post webhook with a Done issue completed 5 days ago
    const fiveDaysAgo = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString();
    const oldDoneRes = await page.request.post('/api/webhooks/jira', {
      data: {
        webhookEvent: 'jira:issue_created',
        issue: {
          id: '990',
          key: 'PROJ-990',
          fields: {
            summary: 'Done Issue Completed 5 Days Ago',
            status: {
              id: '4',
              name: 'Done',
              statusCategory: { id: 3, key: 'done', name: 'Done' },
            },
            updated: fiveDaysAgo,
          },
        },
      },
    });
    expect(oldDoneRes.ok()).toBeTruthy();

    // 2. Post webhook with a Done issue completed 1 hour ago
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const recentDoneRes = await page.request.post('/api/webhooks/jira', {
      data: {
        webhookEvent: 'jira:issue_created',
        issue: {
          id: '991',
          key: 'PROJ-991',
          fields: {
            summary: 'Done Issue Completed 1 Hour Ago',
            status: {
              id: '4',
              name: 'Done',
              statusCategory: { id: 3, key: 'done', name: 'Done' },
            },
            updated: oneHourAgo,
          },
        },
      },
    });
    expect(recentDoneRes.ok()).toBeTruthy();

    // 3. Clear quick filters to show all issues
    const allBtn = page.getByRole('button', { name: /All Issues/ });
    await allBtn.click();

    // 4. Verify recently completed issue is displayed in the Done column
    await expect(page.locator('article', { hasText: 'PROJ-991' }).first()).toBeVisible();

    // 5. Verify issue completed 5 days ago is NOT displayed in the Done column
    await expect(page.locator('article', { hasText: 'PROJ-990' })).not.toBeVisible();
  });

  test('13. Drag-and-Drop: dragging issue to another person column reassigns it', async ({
    page,
  }) => {
    // Wait for the board to be fully loaded and WebSocket connected
    await expect(page.locator('h1')).toHaveText('Engineering Sprint Board');
    await expect(page.getByText('Live WebSocket')).toBeVisible();

    // Show all issues so all people columns are visible
    await page.getByRole('button', { name: /All Issues/ }).click();

    // Locate card PROJ-101
    const proj101Article = page.locator('article', { hasText: 'PROJ-101' }).first();
    await expect(proj101Article).toBeVisible();

    const box = await proj101Article.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      // Move 25px down to activate pointer sensor
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 25, { steps: 5 });
    }

    // Locate Alex Lead column
    const alexColumn = page.getByTestId('people-column-usr-2');
    await expect(alexColumn).toBeVisible();

    const targetBox = await alexColumn.boundingBox();
    expect(targetBox).not.toBeNull();
    if (targetBox) {
      await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2, { steps: 5 });
    }

    await page.waitForTimeout(100);

    const updatePromise = page.waitForResponse(
      (res) => res.url().includes('/api/issues/PROJ-101') && res.request().method() === 'PUT' && res.status() === 200
    );

    await page.mouse.up();

    const updateResponse = await updatePromise;
    expect(updateResponse.ok()).toBeTruthy();
    const responseJson = await updateResponse.json();
    expect(responseJson.assignee.display_name).toBe('Alex Lead');
  });

  test('14. DatePicker in Edit Modal: selects date via popover, enters date manually, clears date via clear button, and syncs to backend', async ({
    page,
  }) => {
    const proj101Article = page.locator('article', { hasText: 'PROJ-101' });
    await expect(proj101Article).toBeVisible();

    // Click card to open details
    await proj101Article.click();

    const dialog = page.getByRole('dialog', { name: /Edit Issue PROJ-101/ });
    await expect(dialog).toBeVisible();

    const startDateInput = dialog.locator('#edit-start-date');
    const dueDateInput = dialog.locator('#edit-due-date');
    await expect(startDateInput).toBeVisible();
    await expect(dueDateInput).toBeVisible();

    // 1. Enter Due Date manually
    await dueDateInput.fill('2026-11-20');
    await expect(dueDateInput).toHaveValue('2026-11-20');

    // 2. Open Calendar popover on Start Date via calendar button
    const startWrapper = startDateInput.locator('xpath=ancestor::div[contains(@class, "relative")][1]');
    const openCalendarBtn = startWrapper.getByRole('button', { name: 'Open calendar' });
    await openCalendarBtn.click();

    // Popover is visible
    const popover = page.getByTestId('date-picker-popover');
    await expect(popover).toBeVisible();

    // Click "Today" in popover
    const todayBtn = popover.getByTestId('date-picker-today');
    await todayBtn.click();

    // Popover closes and start date has a value
    await expect(popover).not.toBeVisible();
    const todayVal = await startDateInput.inputValue();
    expect(todayVal).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    // 2b. Open Calendar popover on Due Date and click "Tomorrow"
    const dueWrapper = dueDateInput.locator('xpath=ancestor::div[contains(@class, "relative")][1]');
    const openDueCalendarBtn = dueWrapper.getByRole('button', { name: 'Open calendar' });
    await openDueCalendarBtn.click();
    await expect(popover).toBeVisible();

    const tomorrowBtn = popover.getByTestId('date-picker-tomorrow');
    await expect(tomorrowBtn).toBeVisible();
    await tomorrowBtn.click();
    await expect(popover).not.toBeVisible();

    const tomorrowVal = await dueDateInput.inputValue();
    expect(tomorrowVal).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(tomorrowVal).not.toBe(todayVal);

    // 3. Clear Due Date via the input clear button ('X')
    const clearDueBtn = dueWrapper.getByRole('button', { name: 'Clear date' });
    await expect(clearDueBtn).toBeVisible();
    await clearDueBtn.click();
    await expect(dueDateInput).toHaveValue('');

    // Re-select Tomorrow on Due Date to verify backend PATCH persistence
    await openDueCalendarBtn.click();
    await expect(popover).toBeVisible();
    await popover.getByTestId('date-picker-tomorrow').click();
    await expect(popover).not.toBeVisible();
    await expect(dueDateInput).toHaveValue(tomorrowVal);

    // 4. Save and verify backend PATCH call
    const patchPromise = page.waitForResponse(
      (res) => res.url().includes('/api/issues/PROJ-101') && res.status() === 200
    );

    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).not.toBeVisible();

    const patchRes = await patchPromise;
    expect(patchRes.ok()).toBeTruthy();
    const patchJson = await patchRes.json();
    expect(patchJson.start_date).toBe(todayVal);
    expect(patchJson.due_date).toBe(tomorrowVal);
  });

  test('15. Daily Tasks with recreate_after == "1d" are displayed in normal To Do section in People column', async ({
    page,
  }) => {
    // Show all issues
    await page.getByRole('button', { name: /All Issues/ }).click();

    // Post a webhook creating a daily routine task: Active (start_date in past) and recreate_after: '1d'
    const dailyWebhookRes = await page.request.post('/api/webhooks/jira', {
      data: {
        webhookEvent: 'jira:issue_created',
        issue: {
          id: '888',
          key: 'PROJ-888',
          fields: {
            summary: 'Daily Morning Checklist',
            status: {
              id: '1',
              name: 'To Do',
              statusCategory: { id: 2, key: 'new', name: 'To Do' },
            },
            priority: { id: '3', name: 'Medium' },
            issuetype: { id: '3', name: 'Task' },
            customfield_10015: '2026-10-01', // start_date: Active
            customfield_10027: '1d', // recreate_after: '1d'
          },
        },
      },
    });
    expect(dailyWebhookRes.ok()).toBeTruthy();

    // Verify "Home as Usual" sub-section does NOT exist
    await expect(page.getByTestId('people-section-home-as-usual')).toHaveCount(0);

    // Verify task is displayed in the normal To Do section
    const otherSection = page.getByTestId('people-section-other').first();
    await expect(otherSection).toBeVisible();
    await expect(otherSection.locator('article', { hasText: 'PROJ-888' })).toBeVisible();
  });

  test('16. Preferences & View Persistence: "Who is Me" shows all available users and view choice persists across reload', async ({
    page,
  }) => {
    // 1. Initially on People view
    await expect(page.getByRole('button', { name: 'People View' })).toBeVisible();

    // 2. Open "Who is Me" picker
    const meChevron = page.getByRole('button', { name: 'Change who is Me' });
    await expect(meChevron).toBeVisible();
    await meChevron.click();

    const listbox = page.locator('[role="listbox"][aria-label="Choose who is Me"]');
    await expect(listbox).toBeVisible();

    // Verify available users from backend /api/users are listed (e.g. Alex Lead)
    await expect(listbox.getByText('Alex Lead')).toBeVisible();

    // Click Alex Lead to change active identity
    await listbox.getByText('Alex Lead').click();

    // Verify localStorage has saved ha_jira_current_user
    const savedUser = await page.evaluate(() => localStorage.getItem('ha_jira_current_user'));
    expect(savedUser).toBe('Alex Lead');

    // 3. Switch to Backlog view
    const backlogBtn = page.locator('header [aria-label="Backlog View"]');
    await expect(backlogBtn).toBeVisible();
    await backlogBtn.click();
    await expect(page.locator('[data-testid^="backlog-row-"]').first()).toBeVisible();

    // Verify localStorage has saved ha_jira_current_view as 'backlog'
    const savedView = await page.evaluate(() => localStorage.getItem('ha_jira_current_view'));
    expect(savedView).toBe('backlog');

    // 4. Reload page (simulate opening browser next time)
    await page.reload();

    // 5. Verify user is still Alex Lead and view is still Backlog
    await expect(page.locator('[data-testid^="backlog-row-"]').first()).toBeVisible();
    const reloadedUser = await page.evaluate(() => localStorage.getItem('ha_jira_current_user'));
    expect(reloadedUser).toBe('Alex Lead');
    const reloadedView = await page.evaluate(() => localStorage.getItem('ha_jira_current_view'));
    expect(reloadedView).toBe('backlog');
  });

  test('Account types: saving a Child account succeeds, no error, and is stored on the backend', async ({
    page,
  }) => {
    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();

    const saved = page.waitForResponse(
      (res) =>
        res.url().includes('/api/account-types') &&
        res.request().method() === 'PUT' &&
        res.status() === 200
    );
    await page.getByRole('radio', { name: 'Alex Lead Child' }).click();
    await saved;
    await expect(page.getByText(/Could not save account type/)).toHaveCount(0);

    // Source of truth is the backend: wipe the local cache and reload.
    await page.evaluate(() => window.localStorage.removeItem('ha_jira_account_types'));
    await page.reload();
    await expect(page.getByRole('radio', { name: 'Alex Lead Child' })).toHaveAttribute(
      'aria-checked',
      'true'
    );
    const res = await page.request.get('/api/account-types');
    expect((await res.json()).account_types).toEqual({ 'alex lead': 'child' });
  });

  test('18. Linked Issues: displays linked tasks and supports clicking to open linked task', async ({
    page,
  }) => {
    // 1. Open PROJ-101
    const card = page.getByText('PROJ-101').first();
    await card.click();

    const modal = page.locator('div[role="dialog"]');
    await expect(modal).toBeVisible();

    // 2. Verify Linked tasks section
    const linkedSection = modal.getByTestId('linked-issues-section');
    await expect(linkedSection).toBeVisible();
    await expect(linkedSection.getByText(/Linked tasks/)).toBeVisible();

    // Verify relationships and linked tickets
    await expect(linkedSection.getByText('is cloned by')).toBeVisible();
    await expect(linkedSection.getByText('blocks')).toBeVisible();
    await expect(linkedSection.getByText('PROJ-98')).toBeVisible();
    await expect(linkedSection.getByText('PROJ-85')).toBeVisible();

    // 3. Click PROJ-98 to open linked issue
    const proj98Link = linkedSection.getByTestId('linked-issue-PROJ-98');
    await proj98Link.click();

    // Modal switches to PROJ-98
    await expect(modal.locator('#edit-summary')).toHaveValue(/Design system tokens/);
    await expect(page).toHaveURL(/\/task\/PROJ-98/);
  });

  test('19. Seeding Fake Jira: pre-seeds issues before page load and verifies user interactions are registered in Fake Jira', async ({
    page,
  }) => {
    // 1. Seed a brand new task directly into Fake Jira before loading page
    const seedRes = await page.request.post('/api/test/jira/issues', {
      data: {
        summary: 'Pre-seeded Task for Fake Jira Verification',
        status_name: 'To Do',
        status_category: 'todo',
        priority: 'high',
        assignee_name: 'Jacek Marchwicki',
        assignee_account_id: 'usr-1',
      },
      params: { trigger_webhook: 'false' },
    });
    expect(seedRes.ok()).toBeTruthy();
    const seeded = await seedRes.json();
    const seededKey = seeded.key;

    // 2. Open the page and verify the pre-seeded task is present
    await page.goto('/');
    await expect(page.locator('h1')).toHaveText('Engineering Sprint Board');

    const card = page.locator('article', { hasText: seededKey }).first();
    await expect(card).toBeVisible();
    await expect(card.getByText('Pre-seeded Task for Fake Jira Verification')).toBeVisible();

    // 3. User interaction 1: Quick Action: Mark as Done
    const doneBtn = card.getByTitle('Quick Action: Mark as Done');
    await doneBtn.click();
    await expect(card.locator('p')).toHaveClass(/line-through/);

    // Verify change is registered on the Fake Jira backend!
    await expect.poll(async () => {
      const res = await page.request.get(`/api/test/jira/issues/${seededKey}`);
      if (!res.ok()) return null;
      const jiraIssue = await res.json();
      return jiraIssue.status.name;
    }, { timeout: 10000 }).toBe('Done');

    // 4. User interaction 2: Edit issue summary in modal
    await card.click();
    const dialog = page.getByRole('dialog', { name: new RegExp(`Edit Issue ${seededKey}`) });
    await expect(dialog).toBeVisible();

    const summaryInput = dialog.locator('#edit-summary');
    await summaryInput.fill('Pre-seeded Task (Edited via UI)');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).not.toBeVisible();

    await expect(card.getByText('Pre-seeded Task (Edited via UI)')).toBeVisible();

    // Verify summary change is registered on Fake Jira backend!
    await expect.poll(async () => {
      const res = await page.request.get(`/api/test/jira/issues/${seededKey}`);
      if (!res.ok()) return null;
      const jiraIssue = await res.json();
      return jiraIssue.summary;
    }, { timeout: 10000 }).toBe('Pre-seeded Task (Edited via UI)');
  });

  test('20. Fake Jira Webhooks: adding and updating task in Fake Jira automatically syncs to browser UI via WebSockets', async ({
    page,
  }) => {
    await expect(page.locator('h1')).toHaveText('Engineering Sprint Board');
    await expect(page.getByText('Live WebSocket')).toBeVisible();

    // 1. Add a task to Fake Jira with webhook dispatch enabled (simulates external Jira webhook creation)
    const addRes = await page.request.post('/api/test/jira/issues', {
      data: {
        summary: 'Task Dispatched from Fake Jira Webhook Engine',
        status_name: 'To Do',
        status_category: 'todo',
        priority: 'medium',
        assignee_name: 'Jacek Marchwicki',
        assignee_account_id: 'usr-1',
      },
      params: { trigger_webhook: 'true' },
    });
    expect(addRes.ok()).toBeTruthy();
    const created = await addRes.json();
    const newKey = created.key;

    // 2. Without refreshing the page, verify new task appears in UI via WebSocket broadcast
    const newCard = page.locator('article', { hasText: newKey }).first();
    await expect(newCard).toBeVisible({ timeout: 10000 });
    await expect(newCard.getByText('Task Dispatched from Fake Jira Webhook Engine')).toBeVisible();

    // 3. Update this task in Fake Jira using simulated Jira webhook event
    await page.request.post('/api/test/jira/webhooks/dispatch', {
      data: {
        event: 'jira:issue_updated',
        issue_key: newKey,
        fields: {
          summary: 'Task Dispatched from Fake Jira (Updated externally)',
          status_name: 'Done',
          status_category: 'done',
        },
      },
    });

    // 4. Verify browser UI updates automatically without refresh
    await expect(newCard.getByText('Task Dispatched from Fake Jira (Updated externally)')).toBeVisible({ timeout: 10000 });
    await expect(newCard.locator('p')).toHaveClass(/line-through/);
  });

  test('21. Cross-Browser Synchronization: simultaneous browser contexts synchronize updates in real time', async ({
    browser,
  }) => {
    // Open two distinct browser contexts simulating two open browsers/devices simultaneously
    const contextA = await browser.newContext();
    const contextB = await browser.newContext();
    const pageA = await contextA.newPage();
    const pageB = await contextB.newPage();

    try {
      await pageA.goto('/');
      await pageB.goto('/');

      await expect(pageA.locator('h1')).toHaveText('Engineering Sprint Board');
      await expect(pageB.locator('h1')).toHaveText('Engineering Sprint Board');

      await expect(pageA.getByText('Live WebSocket')).toBeVisible();
      await expect(pageB.getByText('Live WebSocket')).toBeVisible();

      // Ensure both have PROJ-101 in To Do
      const cardA = pageA.locator('article', { hasText: 'PROJ-101' }).first();
      const cardB = pageB.locator('article', { hasText: 'PROJ-101' }).first();
      await expect(cardA).toBeVisible();
      await expect(cardB).toBeVisible();
      await expect(cardA.locator('p')).not.toHaveClass(/line-through/);
      await expect(cardB.locator('p')).not.toHaveClass(/line-through/);

      // In Browser A: user clicks "Done" on PROJ-101
      const doneBtnA = cardA.getByTitle('Quick Action: Mark as Done');
      await doneBtnA.click();
      await expect(cardA.locator('p')).toHaveClass(/line-through/);

      // In Browser B: WITHOUT ANY RELOAD, Browser B receives WebSocket broadcast and updates
      await expect(cardB.locator('p')).toHaveClass(/line-through/, { timeout: 10000 });

      // In Browser B: user edits summary of PROJ-85
      const cardB_85 = pageB.locator('article', { hasText: 'PROJ-85' }).first();
      await cardB_85.click();

      const dialogB = pageB.getByRole('dialog', { name: /Edit Issue PROJ-85/ });
      await expect(dialogB).toBeVisible();
      const summaryInputB = dialogB.locator('#edit-summary');
      await summaryInputB.fill('Jira webhook ingestion engine (Edited from Browser B)');
      await dialogB.getByRole('button', { name: 'Save' }).click();
      await expect(dialogB).not.toBeVisible();

      // In Browser A: verify the edited summary appears live via WebSockets
      const cardA_85 = pageA.locator('article', { hasText: 'PROJ-85' }).first();
      await expect(
        cardA_85.getByText('Jira webhook ingestion engine (Edited from Browser B)')
      ).toBeVisible({ timeout: 10000 });
    } finally {
      await contextA.close();
      await contextB.close();
    }
  });

  test('22. Connection Resilience: browser recovers when network connection to Python server drops and reconnects', async ({
    page,
    context,
  }) => {
    await expect(page.locator('h1')).toHaveText('Engineering Sprint Board');
    await expect(page.getByText('Live WebSocket')).toBeVisible();

    // 1. Simulate browser losing connection to Python server
    await context.setOffline(true);

    // Header badge indicates Reconnecting / offline
    await expect(page.getByText('Reconnecting')).toBeVisible({ timeout: 5000 });

    // 2. Perform an optimistic action while disconnected
    const proj101Article = page.locator('article', { hasText: 'PROJ-101' }).first();
    const doneBtn = proj101Article.getByTitle('Quick Action: Mark as Done');
    await doneBtn.click();

    // UI updates optimistically locally
    await expect(proj101Article.locator('p')).toHaveClass(/line-through/);

    // 3. Restore network connection to Python server
    await context.setOffline(false);

    // WebSocket reconnects successfully
    await expect(page.getByText('Live WebSocket')).toBeVisible({ timeout: 10000 });

    // Queued outbox mutation is synced to Python server and applied in Fake Jira
    await expect.poll(async () => {
      const res = await page.request.get('/api/test/jira/issues/PROJ-101');
      if (!res.ok()) return null;
      const issue = await res.json();
      return issue.status.name;
    }, { timeout: 10000 }).toBe('Done');
  });

  test('23. Connection Resilience: Python server handles Jira connectivity outage gracefully via outbox queue', async ({
    page,
  }) => {
    await expect(page.locator('h1')).toHaveText('Engineering Sprint Board');
    await expect(page.getByText('Live WebSocket')).toBeVisible();

    // 1. Simulate Jira API becoming unreachable (503 Service Unavailable)
    await page.request.post('/api/test/simulate-error', {
      data: {
        enable: true,
        status_code: 503,
        message: 'Jira Cloud connection timeout',
        target: 'all',
      },
    });

    // 2. User transitions PROJ-101 to Done
    // Python server saves change locally to SQLite and queues it in sync_outbox
    const proj101Article = page.locator('article', { hasText: 'PROJ-101' }).first();
    const transitionPromise = page.waitForResponse(
      (res) => res.url().includes('/api/issues/PROJ-101/transition') && res.status() === 200
    );
    const doneBtn = proj101Article.getByTitle('Quick Action: Mark as Done');
    await doneBtn.click();

    // UI maintains optimistic Done state immediately
    await expect(proj101Article.locator('p')).toHaveClass(/line-through/);

    // Wait for transition sync request to reach the server
    await transitionPromise;

    // Verify backend outbox has the queued item
    await expect.poll(async () => {
      const res = await page.request.get('/api/test/outbox');
      if (!res.ok()) return [];
      return await res.json();
    }, { timeout: 5000 }).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          issue_key: 'PROJ-101',
          action_type: 'transition_issue',
          status: 'pending',
        }),
      ])
    );

    // 3. Jira comes back online
    await page.request.post('/api/test/simulate-error', {
      data: { enable: false },
    });

    // Drain outbox queue
    await page.request.post('/api/test/sync-drain');

    // Verify outbox is drained
    await expect.poll(async () => {
      const res = await page.request.get('/api/test/outbox');
      if (!res.ok()) return [{}];
      return await res.json();
    }, { timeout: 10000 }).toHaveLength(0);

    // Verify Jira received and recorded the transition to Done
    const jiraRes = await page.request.get('/api/test/jira/issues/PROJ-101');
    expect(jiraRes.ok()).toBeTruthy();
    const jiraIssue = await jiraRes.json();
    expect(jiraIssue.status.name).toBe('Done');
  });

  test('22. All Tasks Done: per-device celebration settings, cartoon card, grand overlay, and Undo cancellation', async ({
    page,
  }) => {
    // 1. Open Settings and configure Alex Lead as Child + per-device sound & mascot
    await page.getByRole('button', { name: 'Settings' }).click();
    await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();

    const saved = page.waitForResponse(
      (res) =>
        res.url().includes('/api/account-types') &&
        res.request().method() === 'PUT' &&
        res.status() === 200
    );
    await page.getByRole('radio', { name: 'Alex Lead Child' }).click();
    await saved;

    // Verify default per-device celebration preferences
    const soundOff = page.getByTestId('celebration-sound-off');
    const soundOn = page.getByTestId('celebration-sound-on');
    await expect(soundOff).toHaveAttribute('aria-checked', 'true');
    await expect(soundOn).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByTestId('mascot-option-random')).toHaveAttribute('aria-checked', 'true');

    // Switch sound on & pick Astro-Dragon
    await soundOn.click();
    await expect(soundOn).toHaveAttribute('aria-checked', 'true');
    await expect(soundOff).toHaveAttribute('aria-checked', 'false');
    await page.getByTestId('mascot-option-astro-dragon').click();
    await expect(page.getByTestId('mascot-option-astro-dragon')).toHaveAttribute(
      'aria-checked',
      'true'
    );

    // Reload to verify per-device localStorage persistence
    await page.reload();
    await expect(page.getByTestId('celebration-sound-on')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('celebration-sound-off')).toHaveAttribute('aria-checked', 'false');
    await expect(page.getByTestId('mascot-option-astro-dragon')).toHaveAttribute(
      'aria-checked',
      'true'
    );

    // Return to board
    await page.locator('[aria-label="Back to board"]').click();
    const alexCol = page.getByTestId('people-column-usr-2');
    await expect(alexCol).toBeVisible();

    // 2. Mark Alex Lead's final active task (PROJ-98) as Done
    const doneBtn = alexCol.locator('button[aria-label="Mark PROJ-98 as Done"]');
    await expect(doneBtn).toBeVisible();
    await doneBtn.click();

    // 3. Persistent cartoon AllTasksDoneCard appears in Alex Lead's column
    await expect(alexCol.getByTestId('all-tasks-done-card')).toBeVisible();
    await expect(alexCol.getByTestId('mascot-astro-dragon')).toBeVisible();

    // 4. Grand Celebration Overlay launches after View Transition settle (~450ms) without Bravo/Hurray
    const overlay = page.getByTestId('all-done-applause-overlay');
    await expect(overlay).toBeVisible({ timeout: 3000 });
    await expect(overlay).toContainText('Way to go, Alex!');
    await expect(overlay).not.toContainText('Bravo');
    await expect(overlay).not.toContainText('Hurray');

    // 5. Undo Snackbar remains clickable above overlay; clicking Undo closes overlay and restores task
    const undoSnackbar = page.getByTestId('undo-snackbar');
    await expect(undoSnackbar).toBeVisible();
    await undoSnackbar.getByRole('button', { name: /Undo/ }).click();

    await expect(overlay).not.toBeVisible();
    await expect(alexCol.getByTestId('all-tasks-done-card')).not.toBeVisible();
    await expect(alexCol.locator('button[aria-label="Mark PROJ-98 as Done"]')).toBeVisible();
  });

  test('23. Multi-language support: switches to Polish, persists across reload, and respects Android WebView locale', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1')).toHaveText('Engineering Sprint Board');

    // 1. Open Settings and switch to Polish
    await page.locator('header [aria-label="Settings"]').click();
    await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
    await page.getByTestId('language-option-pl').click();
    await expect(page.getByRole('heading', { name: 'Ustawienia', level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Świętowanie (to urządzenie)' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'pl');

    // 2. Reload page and verify Polish persists via localStorage
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Ustawienia', level: 1 })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'pl');

    // 3. Switch back to System default and verify Android WebView __KIOSK_APP_LOCALE__ bridge
    await page.getByTestId('language-option-system').click();
    await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();

    await page.evaluate(() => {
      (window as unknown as Record<string, unknown>).__KIOSK_APP_LOCALE__ = 'pl';
      window.dispatchEvent(new CustomEvent('kiosk-locale-change', { detail: { locale: 'pl' } }));
    });
    await expect(page.getByRole('heading', { name: 'Ustawienia', level: 1 })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'pl');
  });

  test('24. Theme switcher lives in Settings tab with Auto default, dark variant toggle (disabled on Light), and persists across reload', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('h1')).toHaveText('Engineering Sprint Board');

    // 1. Header must NOT contain theme switcher controls
    await expect(page.locator('header button[aria-label="Theme Selection"]')).toHaveCount(0);
    await expect(page.locator('header button[aria-label="Dark Mode"]')).toHaveCount(0);
    await expect(page.locator('header button[aria-label="Light Mode"]')).toHaveCount(0);
    await expect(page.locator('header button[aria-label="Kiosk Mode"]')).toHaveCount(0);

    // 2. Open Settings and verify Theme selector defaults to Auto + Standard dark variant
    await page.locator('header [aria-label="Settings"]').click();
    await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
    await expect(page.getByTestId('theme-selector')).toBeVisible();
    await expect(page.getByTestId('theme-option-auto')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('dark-variant-selector')).toBeVisible();
    await expect(page.getByTestId('dark-variant-option-standard')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('dark-variant-option-standard')).toBeEnabled();
    await expect(page.getByTestId('dark-variant-option-kiosk')).toBeEnabled();

    // 3. Auto reacts dynamically to system colorScheme (Light -> Light, Dark -> Kiosk OLED when selected)
    await page.getByTestId('dark-variant-option-kiosk').click();
    await expect(page.getByTestId('dark-variant-option-kiosk')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'kiosk');

    await page.emulateMedia({ colorScheme: 'light' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    // In Auto mode, dark variant toggle remains enabled so user can configure dark appearance anytime
    await expect(page.getByTestId('dark-variant-option-standard')).toBeEnabled();
    await expect(page.getByTestId('dark-variant-option-kiosk')).toBeEnabled();

    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'kiosk');

    // 4. Switch to explicit Light Mode -> dark variant toggle MUST be disabled and Light persists across reload
    await page.getByTestId('theme-option-light').click();
    await expect(page.getByTestId('theme-option-light')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.getByTestId('dark-variant-option-standard')).toBeDisabled();
    await expect(page.getByTestId('dark-variant-option-kiosk')).toBeDisabled();

    await page.locator('[aria-label="Back to board"]').click();
    await expect(page.locator('h1')).toHaveText('Engineering Sprint Board');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    await page.reload();
    await expect(page.locator('h1')).toHaveText('Engineering Sprint Board');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

    // 5. Switch to explicit Dark Mode -> dark variant toggle re-enables with preserved Kiosk OLED, then switch to Standard
    await page.locator('header [aria-label="Settings"]').click();
    await expect(page.getByTestId('dark-variant-option-standard')).toBeDisabled();
    await page.getByTestId('theme-option-dark').click();
    await expect(page.getByTestId('theme-option-dark')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByTestId('dark-variant-option-standard')).toBeEnabled();
    await expect(page.getByTestId('dark-variant-option-kiosk')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'kiosk');

    await page.getByTestId('dark-variant-option-standard').click();
    await expect(page.getByTestId('dark-variant-option-standard')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.+/);
  });

  test('25. People board has no horizontal scrolling with dense card metadata at 1280x800 and 375x800 (HOME-15804)', async ({ page }) => {
    const nowIso = new Date().toISOString();
    const fourUsers = [
      { account_id: 'usr-jacek', display_name: 'Jacek', avatar_url: null },
      { account_id: 'usr-ania', display_name: 'Ania', avatar_url: null },
      { account_id: 'usr-luna', display_name: 'Luna', avatar_url: null },
      { account_id: 'usr-zoja', display_name: 'Zoja', avatar_url: null },
    ];
    const denseBoardPayload = {
      board_id: 'home-1',
      board_name: 'HOME Board',
      sprint_name: 'Active Issues',
      jira_url: 'https://example.atlassian.net',
      columns: [
        { id: 'col-todo', name: 'Ready', category: 'todo', status_ids: ['10003'] },
        { id: 'col-inprogress', name: 'In Progress', category: 'inprogress', status_ids: ['10004'] },
        { id: 'col-done', name: 'Done', category: 'done', status_ids: ['10005'] },
      ],
      issues: [
        {
          id: '1',
          key: 'HOME-15804',
          summary: 'Home Tasks Manager - fix horizontal scrolling',
          priority: 'medium',
          status: { id: '10003', name: 'Ready', category: 'todo' },
          assignee: { account_id: 'usr-jacek', display_name: 'Jacek' },
          updated_at: nowIso,
        },
        {
          id: '2',
          key: 'HOME-15805',
          summary: 'https://home-taskmanager-4ln37ygzvq-ew.a.run.app/task/HOME-15804-unbroken-url-regression-check',
          priority: 'high',
          status: { id: '10003', name: 'Ready', category: 'todo' },
          assignee: { account_id: 'usr-ania', display_name: 'Ania' },
          updated_at: nowIso,
        },
        {
          id: '3',
          key: 'HOME-15806',
          summary: 'Regular task for Luna',
          priority: 'medium',
          status: { id: '10003', name: 'Ready', category: 'todo' },
          assignee: { account_id: 'usr-luna', display_name: 'Luna' },
          updated_at: nowIso,
        },
        {
          id: '4',
          key: 'HOME-15828',
          summary: 'Regulacja aparatu do zębów Zoi',
          priority: 'highest',
          status: { id: '10005', name: 'Done', category: 'done' },
          assignee: { account_id: 'usr-zoja', display_name: 'Zoja' },
          due_date: '2026-12-12',
          recreate_after: '2d',
          updated_at: nowIso,
        },
      ],
    };

    await page.route('**/api/board**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(denseBoardPayload) });
    });
    await page.route('**/api/users**', async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fourUsers) });
    });

    for (const locale of ['pl', 'en'] as const) {
      await page.addInitScript(
        ({ loc }) => {
          localStorage.setItem('ha_jira_current_user', 'Jacek');
          localStorage.setItem('ha_jira_current_user_account_id', 'usr-jacek');
          localStorage.setItem('ha_jira_language_v1', loc);
        },
        { loc: locale }
      );

      for (const viewport of [
        { width: 1280, height: 800 },
        { width: 375, height: 800 },
      ]) {
        await page.setViewportSize(viewport);
        await page.goto('/people', { waitUntil: 'domcontentloaded' });
        await expect(page.getByTestId('issue-card-HOME-15828')).toBeVisible();
        await expect(page.getByTestId('people-column-usr-zoja')).toBeVisible();

        const metrics = await page.evaluate(() => {
          const doc = document.documentElement;
          const main = document.querySelector('main');
          const boardRow = main?.firstElementChild as HTMLElement | null;
          const columns = Array.from(document.querySelectorAll<HTMLElement>('[data-testid^="people-column-"]')).map(
            (col) => ({
              id: col.getAttribute('data-testid'),
              scrollWidth: col.scrollWidth,
              clientWidth: col.clientWidth,
            })
          );
          const cards = Array.from(document.querySelectorAll<HTMLElement>('article[data-testid^="issue-card-"]')).map(
            (card) => {
              const cardRect = card.getBoundingClientRect();
              const maxChildRight = Math.max(
                ...Array.from(card.querySelectorAll<HTMLElement>('*')).map((el) => el.getBoundingClientRect().right),
                cardRect.right
              );
              return {
                id: card.getAttribute('data-testid'),
                scrollWidth: card.scrollWidth,
                clientWidth: card.clientWidth,
                cardRight: Math.round(cardRect.right),
                maxChildRight: Math.round(maxChildRight),
              };
            }
          );
          return {
            docScrollWidth: doc.scrollWidth,
            docClientWidth: doc.clientWidth,
            boardRowScrollWidth: boardRow?.scrollWidth ?? 0,
            boardRowClientWidth: boardRow?.clientWidth ?? 0,
            columns,
            cards,
          };
        });

        expect(
          metrics.docScrollWidth,
          `document horizontal overflow at ${viewport.width}x${viewport.height} (${locale})`
        ).toBeLessThanOrEqual(metrics.docClientWidth);
        expect(
          metrics.boardRowScrollWidth,
          `PeopleBoard row horizontal overflow at ${viewport.width}x${viewport.height} (${locale})`
        ).toBeLessThanOrEqual(metrics.boardRowClientWidth);

        for (const col of metrics.columns) {
          expect(
            col.scrollWidth,
            `column ${col.id} overflow at ${viewport.width}x${viewport.height} (${locale})`
          ).toBeLessThanOrEqual(col.clientWidth);
        }

        for (const card of metrics.cards) {
          expect(
            card.scrollWidth,
            `card ${card.id} overflow at ${viewport.width}x${viewport.height} (${locale})`
          ).toBeLessThanOrEqual(card.clientWidth);
          expect(
            card.maxChildRight,
            `card ${card.id} child exceeds right edge at ${viewport.width}x${viewport.height} (${locale})`
          ).toBeLessThanOrEqual(card.cardRight + 1);
        }
      }
    }
  });

  test('26. All-Tasks-Done card animation stops automatically after 2 minutes (HOME-15807)', async ({ page }) => {
    // Install controllable Playwright clock before navigating so timers & Date.now stay in sync
    await page.clock.install();
    await page.goto('/');
    await expect(page.locator('h1')).toHaveText('Engineering Sprint Board');

    // 1. Mark Alex Lead as Child and pick Astro-Dino mascot
    await page.locator('header [aria-label="Settings"]').click();
    await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();

    const saved = page.waitForResponse(
      (res) =>
        res.url().includes('/api/account-types') &&
        res.request().method() === 'PUT' &&
        res.status() === 200
    );
    await page.getByRole('radio', { name: 'Alex Lead Child' }).click();
    await saved;

    await page.getByTestId('mascot-option-astro-dino').click();
    await page.locator('[aria-label="Back to board"]').click();

    const alexCol = page.getByTestId('people-column-usr-2');
    await expect(alexCol).toBeVisible();

    // 2. Mark Alex Lead's final active task (PROJ-98) as Done
    const doneBtn = alexCol.locator('button[aria-label="Mark PROJ-98 as Done"]');
    await expect(doneBtn).toBeVisible();
    await doneBtn.click();

    const card = alexCol.getByTestId('all-tasks-done-card');
    const mascot = alexCol.getByTestId('mascot-astro-dino');
    const sunburst = alexCol.getByTestId('all-done-card-sunburst');

    // 3. Initially animated (idle mascot + spinning sunburst)
    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute('data-animated', 'true');
    await expect(mascot).toHaveAttribute('data-variant', 'idle');
    await expect(sunburst).toBeVisible();

    // 4. Advance browser clock by 2 minutes -> continuous animation stops while card stays visible
    await page.clock.fastForward(2 * 60 * 1000);

    await expect(card).toBeVisible();
    await expect(card).toHaveAttribute('data-animated', 'false');
    await expect(mascot).toHaveAttribute('data-variant', 'static');
    await expect(sunburst).toHaveCount(0);
    await expect(card).toContainText('All done for today!');
  });

  test('27. Issue Editing: preserves rank and keeps edited card in place without jumping off-screen', async ({
    page,
  }) => {
    // Seed 12 top-ranked tasks so Jacek's column extends past the 900px viewport
    let topKey = '';
    for (let i = 1; i <= 12; i++) {
      const res = await page.request.post('/api/test/jira/issues', {
        data: {
          summary: `Ranked Task ${i}`,
          status_name: 'To Do',
          status_category: 'todo',
          priority: 'medium',
          assignee_name: 'Jacek Marchwicki',
          assignee_account_id: 'usr-1',
        },
        params: { trigger_webhook: 'false' },
      });
      expect(res.ok()).toBeTruthy();
      const created = await res.json();
      topKey = created.key;
    }

    await page.reload();
    await expect(page.locator('h1')).toHaveText('Engineering Sprint Board');
    await expect(page.getByText('Live WebSocket')).toBeVisible();

    const topCard = page.locator(`article[data-testid="issue-card-${topKey}"]`);
    await expect(topCard).toBeVisible();

    // Observe every WebSocket issue_updated frame and PATCH response
    const wsRanks: Array<{ seq: unknown; rank: unknown }> = [];
    page.on('websocket', (ws) => {
      ws.on('framereceived', (frame) => {
        const text = String(frame.payload);
        if (!text.includes('issue_updated')) return;
        const parsed = JSON.parse(text);
        const issue = parsed?.payload?.issue ?? parsed?.issue;
        if (issue?.key === topKey) {
          wsRanks.push({ seq: parsed?.seq, rank: issue?.rank ?? null });
        }
      });
    });

    const patchPromise = page.waitForResponse(
      (res) =>
        res.url().includes(`/api/issues/${topKey}`) &&
        res.request().method() === 'PATCH' &&
        res.status() === 200
    );

    // Record DOM position & viewport visibility on every mutation after Save
    await page.evaluate((k) => {
      (window as any).__editSnapshots = [];
      const capture = (reason: string) => {
        const col = document.querySelector('[data-testid="people-column-usr-1"]');
        const otherKeys = col
          ? Array.from(col.querySelectorAll('[data-testid="people-section-other"] article')).map((el) =>
              el.getAttribute('data-testid')
            )
          : [];
        const el = document.querySelector(`article[data-testid="issue-card-${k}"]`);
        const rect = el ? el.getBoundingClientRect() : null;
        const inViewport = Boolean(rect && rect.top >= 0 && rect.bottom <= window.innerHeight);
        (window as any).__editSnapshots.push({
          reason,
          index: otherKeys.indexOf(`issue-card-${k}`),
          total: otherKeys.length,
          inViewport,
        });
      };
      (window as any).__captureEditSnapshot = capture;
      const obs = new MutationObserver(() => capture('mutation'));
      (window as any).__editObs = obs;
      obs.observe(document.body, { childList: true, subtree: true });
    }, topKey);

    // Open Edit modal on top-ranked card, edit summary, and save
    await topCard.click();
    const dialog = page.getByRole('dialog', { name: new RegExp(`Edit Issue ${topKey}`) });
    await expect(dialog).toBeVisible();
    await dialog.locator('#edit-summary').fill(`Ranked Task 12 (Edited)`);

    await page.evaluate(() => {
      (window as any).__editSnapshots = [];
      (window as any).__captureEditSnapshot('before-save');
    });

    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).not.toBeVisible();

    const patchRes = await patchPromise;
    const patchBody = await patchRes.json();
    expect(patchBody.rank).toBeTruthy();

    // Allow any background sync_worker / webhook broadcasts to settle
    await page.waitForTimeout(400);

    const snapshots = await page.evaluate(() => {
      (window as any).__editObs?.disconnect();
      return (window as any).__editSnapshots as Array<{
        reason: string;
        index: number;
        total: number;
        inViewport: boolean;
      }>;
    });

    expect(snapshots.length).toBeGreaterThanOrEqual(2);
    for (const snap of snapshots) {
      expect(snap.index, `card jumped out of top slot (${JSON.stringify(snap)})`).toBe(0);
      expect(snap.inViewport, `card disappeared below viewport (${JSON.stringify(snap)})`).toBe(true);
    }
    for (const ev of wsRanks) {
      expect(ev.rank, `WS issue_updated seq=${String(ev.seq)} dropped rank`).toBeTruthy();
    }
  });

  test('28. Per-issue workflow transitions & ID-based status updates in Edit modal and Polish Quick Done', async ({
    page,
  }) => {
    // 1. Open PROJ-101 Edit modal and verify GET /api/issues/PROJ-101/transitions is fetched
    const transitionsPromise = page.waitForResponse(
      (res) => res.url().includes('/api/issues/PROJ-101/transitions') && res.status() === 200
    );
    const proj101Card = page.locator('[data-testid="issue-card-PROJ-101"]').first();
    await expect(proj101Card).toBeVisible();
    await proj101Card.click();

    const transitionsRes = await transitionsPromise;
    const transitionsData = await transitionsRes.json();
    expect(Array.isArray(transitionsData)).toBe(true);
    expect(transitionsData.length).toBeGreaterThan(0);

    // 2. Select "Done" status and save -> verify PATCH carries status_id and transition_id
    const statusSelect = page.locator('#edit-status');
    await expect(statusSelect).toBeAttached();
    await statusSelect.selectOption('Done');

    const patchPromise = page.waitForRequest(
      (req) => req.url().includes('/api/issues/PROJ-101') && req.method() === 'PATCH'
    );
    await page.getByRole('button', { name: 'Save' }).click();

    const patchReq = await patchPromise;
    const patchBody = patchReq.postDataJSON();
    expect(patchBody.status_name).toBe('Done');
    expect(patchBody.status_category).toBe('done');
    expect(patchBody.status_id).toBe('4');
    expect(patchBody.transition_id).toBe('tr-4');

    // 3. Switch UI to Polish and Quick Done PROJ-85 -> verify Polish button & backend sync
    await page.locator('header [aria-label="Ustawienia"], header [aria-label="Settings"]').click();
    await page.getByTestId('language-option-pl').click();
    await page.locator('[aria-label="Wróć do tablicy"]').click();

    const proj85Card = page.locator('[data-testid="issue-card-PROJ-85"]').first();
    await expect(proj85Card).toBeVisible();
    const polishDoneBtn = proj85Card.getByRole('button', { name: /Oznacz PROJ-85 jako gotowe/ });
    await expect(polishDoneBtn).toContainText('Gotowe');

    const quickDonePromise = page.waitForRequest(
      (req) => req.url().includes('/api/issues/PROJ-85/transition') && req.method() === 'POST',
      { timeout: 10000 }
    );
    await polishDoneBtn.click();
    const quickDoneReq = await quickDonePromise;
    const quickDoneBody = quickDoneReq.postDataJSON();
    expect(quickDoneBody.target_category).toBe('done');
    expect(quickDoneBody.allow_category_fallback).toBe(true);
  });

  test('29. PWA Auto-Update when online and offline version preservation when offline (HOME-15901)', async ({
    browser,
    baseURL,
  }) => {
    let servedVersion: 'v1' | 'v2' | 'v3-broken' = 'v1';

    // Real local HTTP proxy in front of the live FastAPI server so Chromium fetches
    // genuine versioned /sw.js, /, and /assets/* over HTTP (bypassing CDP route limitations on SW scripts).
    const proxyServer = http.createServer(async (req, res) => {
      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');

      if (reqUrl.pathname === '/assets/e2e-v1.js' || reqUrl.pathname === '/assets/e2e-v2.js') {
        res.writeHead(200, {
          'Content-Type': 'application/javascript',
          'Cache-Control': 'public, max-age=31536000, immutable',
        });
        res.end(`/* marker ${reqUrl.pathname} */`);
        return;
      }

      if (reqUrl.pathname === '/assets/e2e-v3-broken.js') {
        res.writeHead(503, { 'Content-Type': 'text/plain' });
        res.end('Simulated network failure during update');
        return;
      }

      if (reqUrl.pathname === '/api/board') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            board_id: 'home-1',
            board_name: 'Home Tasks',
            sprint_name: 'Active Sprint',
            columns: [
              { id: 'col-todo', name: 'Ready', category: 'todo', status_ids: ['1'] },
              { id: 'col-done', name: 'Done', category: 'done', status_ids: ['4'] },
            ],
            issues: [
              {
                id: '15901',
                key: 'HOME-15901',
                summary: 'Update PWA automatically when online',
                priority: 'medium',
                issue_type: 'task',
                status: { id: '1', name: 'Ready', category: 'todo' },
                assignee: { display_name: 'Jacek', account_id: 'acc-1' },
                rank: '0|i00001:',
              },
            ],
          })
        );
        return;
      }

      const upstream = await fetch(`${baseURL}${reqUrl.pathname}${reqUrl.search}`);
      const contentType = upstream.headers.get('content-type') || 'application/octet-stream';

      if (reqUrl.pathname === '/sw.js') {
        let swText = await upstream.text();
        swText = swText.replace(
          /const BUILD_ID = '[^']+';/,
          `const BUILD_ID = '0.14.2-e2e-${servedVersion}';`
        );
        swText = swText.replace(
          /const BUILD_PRECACHE_ASSETS = (\[[^\]]*\]);/,
          (_match, arrJson: string) => {
            const existing = JSON.parse(arrJson) as string[];
            const next = [...existing, `./assets/e2e-${servedVersion}.js`];
            return `const BUILD_PRECACHE_ASSETS = ${JSON.stringify(next)};`;
          }
        );
        res.writeHead(200, {
          'Content-Type': 'application/javascript',
          'Cache-Control': 'no-cache, must-revalidate',
        });
        res.end(swText);
        return;
      }

      if (reqUrl.pathname === '/' || reqUrl.pathname === '/index.html' || reqUrl.pathname === '/people') {
        const html = (await upstream.text()).replace(
          '</head>',
          `<meta name="e2e-frontend-version" content="${servedVersion}" /></head>`
        );
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-cache, must-revalidate',
        });
        res.end(html);
        return;
      }

      const body = Buffer.from(await upstream.arrayBuffer());
      const headers: Record<string, string> = { 'Content-Type': contentType };
      const cc = upstream.headers.get('cache-control');
      if (cc) headers['Cache-Control'] = cc;
      const vary = upstream.headers.get('vary');
      if (vary) headers['Vary'] = vary;
      res.writeHead(upstream.status, headers);
      res.end(body);
    });

    await new Promise<void>((resolve) => proxyServer.listen(0, '127.0.0.1', resolve));
    const addr = proxyServer.address();
    const proxyPort = typeof addr === 'object' && addr ? addr.port : 0;
    const proxyBaseUrl = `http://127.0.0.1:${proxyPort}`;

    const context = await browser.newContext({
      baseURL: proxyBaseUrl,
      serviceWorkers: 'allow',
    });

    const page = await context.newPage();

    try {
      // 1. Cold start on V1: registers SW, caches V1 atomically, does NOT reload on initial claim
      await page.goto('/');
      await expect(page.getByText('HOME-15901').first()).toBeVisible({ timeout: 15000 });
      await expect
        .poll(() =>
          page.evaluate(() => ({
            version: document
              .querySelector('meta[name="e2e-frontend-version"]')
              ?.getAttribute('content'),
            hasController: Boolean(navigator.serviceWorker.controller),
          }))
        )
        .toEqual({ version: 'v1', hasController: true });

      const v1Caches = await page.evaluate(() => caches.keys());
      expect(v1Caches).toContain('jira-dashboard-v4-0.14.2-e2e-v1');

      // 2. Go OFFLINE: reloading must keep serving cached V1 offline version
      await context.setOffline(true);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.getByText('HOME-15901').first()).toBeVisible({ timeout: 15000 });
      const offlineV1 = await page.evaluate(() =>
        document.querySelector('meta[name="e2e-frontend-version"]')?.getAttribute('content')
      );
      expect(offlineV1).toBe('v1');

      // 3. Deploy V2 and restore network: PWA auto-updates and reloads to V2 without manual refresh
      servedVersion = 'v2';
      await context.setOffline(false);

      await expect
        .poll(
          async () => {
            try {
              return await page.evaluate(() =>
                document
                  .querySelector('meta[name="e2e-frontend-version"]')
                  ?.getAttribute('content')
              );
            } catch {
              return 'reloading';
            }
          },
          { timeout: 15000 }
        )
        .toBe('v2');

      await expect(page.getByText('HOME-15901').first()).toBeVisible({ timeout: 15000 });

      // Verify old V1 cache was evicted and V2 cache is active
      const cacheNames = await page.evaluate(() => caches.keys());
      expect(cacheNames).toContain('jira-dashboard-v4-0.14.2-e2e-v2');
      expect(cacheNames).not.toContain('jira-dashboard-v4-0.14.2-e2e-v1');

      // 4. Go OFFLINE again: V2 must now work completely offline
      await context.setOffline(true);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.getByText('HOME-15901').first()).toBeVisible({ timeout: 15000 });
      const offlineV2 = await page.evaluate(() =>
        document.querySelector('meta[name="e2e-frontend-version"]')?.getAttribute('content')
      );
      expect(offlineV2).toBe('v2');

      // 5. Simulate flaky/failed V3 deploy (sw.js downloads, critical bundle returns 503):
      // V3 install must abort and keep V2 intact both online and offline.
      servedVersion = 'v3-broken';
      await context.setOffline(false);
      await page.evaluate(async () => {
        window.sessionStorage.removeItem('ha_jira_pwa_last_reload_at');
        const reg = await navigator.serviceWorker.getRegistration('./');
        await reg?.update();
      });
      await page.waitForTimeout(800);

      const stillV2 = await page.evaluate(() =>
        document.querySelector('meta[name="e2e-frontend-version"]')?.getAttribute('content')
      );
      expect(stillV2).toBe('v2');

      await context.setOffline(true);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.getByText('HOME-15901').first()).toBeVisible({ timeout: 15000 });
      const preservedV2 = await page.evaluate(() =>
        document.querySelector('meta[name="e2e-frontend-version"]')?.getAttribute('content')
      );
      expect(preservedV2).toBe('v2');
    } finally {
      await context.close();
      await new Promise<void>((resolve) => proxyServer.close(() => resolve()));
    }
  });

  test('30. Clear local data & re-fetch purges stale Alex Lead user and cached issues completely', async ({
    page,
  }) => {
    // 1. Verify initial seed shows Alex Lead on the board and in Who is Me
    await expect(page.getByText('Alex Lead').first()).toBeVisible();
    await page.evaluate(() => {
      window.localStorage.setItem('ha_jira_current_user', 'Alex Lead');
      window.localStorage.setItem('ha_jira_current_user_account_id', 'usr-2');
      window.localStorage.setItem('ha_jira_account_types', JSON.stringify({ 'alex lead': 'child' }));
    });
    await page.reload();
    await expect(page.getByText('Alex Lead').first()).toBeVisible();

    // 2. Replace remote FakeJiraClient state so Alex Lead no longer exists remotely
    //    (browser still has Alex Lead in Zustand + localStorage until user clicks Clear & Re-fetch)
    await page.request.post('/api/test/reset', {
      data: {
        seed_default: false,
        initial_issues: [
          {
            id: '501',
            key: 'HOME-501',
            summary: 'Fresh household chore',
            issue_type: 'task',
            priority: 'medium',
            status: { id: '1', name: 'To Do', category: 'todo' },
            assignee: { account_id: 'usr-1', display_name: 'Jacek Marchwicki' },
            rank: '0|i00001:',
            updated_at: '2026-10-05T10:00:00Z',
          },
        ],
      },
    });

    // 3. Open Connection Status modal and click "Clear local data & re-fetch"
    await page.locator('[data-testid="connection-status-button"]').click();
    const clearBtn = page.locator('[data-testid="clear-local-data-button"]');
    await expect(clearBtn).toBeVisible();

    const clearCachePromise = page.waitForResponse(
      (res) => res.url().includes('/api/cache/clear') && res.request().method() === 'POST'
    );
    const boardRefreshPromise = page.waitForResponse(
      (res) => res.url().includes('/api/board?refresh=true') && res.status() === 200
    );
    const usersPromise = page.waitForResponse(
      (res) => res.url().includes('/api/users') && res.status() === 200
    );

    await clearBtn.click();
    await clearCachePromise;
    await boardRefreshPromise;
    await usersPromise;

    // Close modal
    await page.keyboard.press('Escape');

    // 4. Verify fresh data is rendered and Alex Lead is completely gone from UI and localStorage
    await expect(page.locator('article', { hasText: 'HOME-501' }).first()).toBeVisible();
    await expect(page.getByText('Alex Lead')).toHaveCount(0);

    const lsDump = await page.evaluate(() => JSON.stringify(window.localStorage));
    expect(lsDump).not.toContain('Alex Lead');
    expect(lsDump).not.toContain('alex lead');
  });

  test('31. Description Preview renders plain-text URLs as clickable links', async ({ page }) => {
    const card = page.locator('article', { hasText: 'PROJ-101' }).first();
    await card.click();

    const modal = page.locator('div[role="dialog"]');
    await expect(modal).toBeVisible();

    // Switch to Write tab, enter plain-text URLs alongside markdown link, then switch to Preview
    await modal.getByRole('button', { name: 'Write tab' }).click();
    const textarea = modal.locator('#edit-description');
    await textarea.fill(
      'See https://home-assistant.io/integrations/jira/ and (http://localhost:8123/lovelace) or [Docs](https://example.com).'
    );

    await modal.getByRole('button', { name: 'Preview tab' }).click();
    const preview = modal.getByTestId('rich-text-preview');
    await expect(preview).toBeVisible();

    const haLink = preview.locator('a[href="https://home-assistant.io/integrations/jira/"]');
    await expect(haLink).toBeVisible();
    await expect(haLink).toHaveAttribute('target', '_blank');
    await expect(haLink).toHaveAttribute('rel', 'noopener noreferrer');

    const localLink = preview.locator('a[href="http://localhost:8123/lovelace"]');
    await expect(localLink).toBeVisible();
    await expect(localLink).toHaveAttribute('target', '_blank');

    const mdLink = preview.locator('a[href="https://example.com"]');
    await expect(mdLink).toBeVisible();
    await expect(mdLink).toHaveText('Docs');

    // Save and reopen to verify default Preview mode also renders plain-text URLs as clickable links
    const savePromise = page.waitForResponse(
      (res) => res.url().includes('/api/issues/PROJ-101') && res.request().method() === 'PATCH'
    );
    await modal.getByRole('button', { name: 'Save', exact: true }).click();
    await savePromise;
    await expect(modal).not.toBeVisible();

    await card.click();
    await expect(modal).toBeVisible();
    const reopenedPreview = modal.getByTestId('rich-text-preview');
    await expect(reopenedPreview).toBeVisible();
    await expect(
      reopenedPreview.locator('a[href="https://home-assistant.io/integrations/jira/"]')
    ).toBeVisible();
  });
});



