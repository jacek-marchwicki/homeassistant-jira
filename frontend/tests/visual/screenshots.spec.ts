import { test, expect } from '@playwright/test';
import {
  FAMILY_ACCOUNT_TYPES,
  FAMILY_AVATAR_FILES,
  FAMILY_BOARD_RESPONSE,
  FAMILY_DASHBOARD_FIXED_TIME,
  FAMILY_GEMINI_STATS,
  FAMILY_ISSUE_BACKGROUNDS,
  FAMILY_USERS,
  readFixtureImage,
} from '../fixtures/dashboard-example/familyBoardFixture';

/**
 * Visual Screenshot & Regression Suite.
 *
 * Captures high-fidelity screenshots across all supported responsive viewports
 * (Desktop, Tablet, Mobile, Wallboard Kiosk) and color themes (Dark, Light, Kiosk).
 */

async function switchThemeViaSettings(
  page: import('@playwright/test').Page,
  theme: 'dark' | 'light' | 'kiosk'
) {
  await page.locator('header [aria-label="Settings"]').click();
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  if (theme === 'light') {
    await page.getByTestId('theme-option-light').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  } else if (theme === 'kiosk') {
    await page.getByTestId('theme-option-dark').click();
    await page.getByTestId('dark-variant-option-kiosk').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'kiosk');
  } else {
    await page.getByTestId('theme-option-dark').click();
    await page.getByTestId('dark-variant-option-standard').click();
    await expect(page.locator('html')).not.toHaveAttribute('data-theme', /.+/);
  }
  await page.locator('[aria-label="Back to board"]').click();
  await expect(page.locator('h1')).toHaveText('Engineering Sprint Board');
  await page.waitForTimeout(200); // Allow 150ms CSS color transition to fully settle
}

test.describe('Visual Screenshot Tests across Viewports & Themes', () => {
  test.beforeEach(async ({ page }) => {
    await page.request.post('/api/test/reset');
    await page.goto('/');
    // Wait for the board title and issues to be fully rendered
    await expect(page.locator('h1')).toHaveText('Engineering Sprint Board');
    await expect(page.getByText('PROJ-101')).toBeVisible();
  });

  test('Capture Desktop Viewports (Dark, Light, Kiosk Themes)', async ({ page }) => {
    // 1. Desktop Dark Mode (Default)
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page).toHaveScreenshot('desktop-dark.png', {
      fullPage: true,
    });

    // 2. Switch to Light Mode via Settings and Capture
    await switchThemeViaSettings(page, 'light');
    await expect(page).toHaveScreenshot('desktop-light.png', {
      fullPage: true,
    });

    // 3. Switch to Kiosk / Wallboard Mode via Settings and Capture
    await switchThemeViaSettings(page, 'kiosk');
    await expect(page).toHaveScreenshot('desktop-kiosk.png', {
      fullPage: true,
    });
  });

  test('Capture Tablet Viewport (768x1024)', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(page).toHaveScreenshot('tablet-768x1024.png', {
      fullPage: true,
    });
  });

  test('Capture Mobile Viewport (375x667)', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await expect(page).toHaveScreenshot('mobile-375x667.png', {
      fullPage: true,
    });
  });

  test('Capture Mobile Single-Line Top Header & Filter Bar Snapshots (375x667)', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });

    const header = page.locator('header');
    await expect(header).toBeVisible();
    const headerBox = await header.boundingBox();
    expect(headerBox).not.toBeNull();
    // Verify top header takes exactly 1 line (44px touch targets + padding ≈ 71px, definitely not 2 lines of 100px+)
    if (headerBox) {
      expect(headerBox.height).toBeLessThanOrEqual(76);
    }
    await expect(header).toHaveScreenshot('component-header-mobile.png');

    const filterBar = page.locator('section').filter({ hasText: 'All Issues' });
    await expect(filterBar).toBeVisible();
    const filterBox = await filterBar.boundingBox();
    expect(filterBox).not.toBeNull();
    // Verify filter bar takes exactly 1 line (height around 36-48px, definitely not 2 lines of 75px+)
    if (filterBox) {
      expect(filterBox.height).toBeLessThan(56);
    }
    await expect(filterBar).toHaveScreenshot('component-filterbar-mobile.png');
  });

  test('Capture Settings Theme Switcher Snapshot (Light & Kiosk)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    // Confirm theme switcher is no longer in the header
    await expect(page.locator('header button[aria-label="Theme Selection"]')).toHaveCount(0);

    // Open Settings and switch to Light Mode
    await page.locator('header [aria-label="Settings"]').click();
    await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();

    const themeSelector = page.getByTestId('theme-selector');
    await expect(themeSelector).toBeVisible();

    await page.getByTestId('theme-option-light').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.getByTestId('dark-variant-option-standard')).toBeDisabled();
    await expect(page.getByTestId('dark-variant-option-kiosk')).toBeDisabled();
    await page.waitForTimeout(200);
    await expect(page).toHaveScreenshot('settings-view-desktop-light.png', {
      fullPage: true,
    });

    // Mobile viewport in Dark + Kiosk (OLED) Mode
    await page.setViewportSize({ width: 375, height: 667 });
    await page.getByTestId('theme-option-dark').click();
    await page.getByTestId('dark-variant-option-kiosk').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'kiosk');
    await page.waitForTimeout(200);
    await expect(page).toHaveScreenshot('settings-view-mobile-kiosk.png', {
      fullPage: true,
    });
  });

  test('Capture Mobile Scrolled Content under Header Snapshot (verifying no overlap)', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });

    // Scroll page down so filter bar and top issues slide under sticky header
    await page.evaluate(() => window.scrollTo(0, 150));
    await page.waitForTimeout(100);

    const header = page.locator('header');
    await expect(header).toBeVisible();

    await expect(page).toHaveScreenshot('mobile-scrolled-under-header.png');
  });

  test('Capture Compact Mobile Viewport (320x568 - iPhone SE)', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await expect(page).toHaveScreenshot('mobile-320x568-compact.png', {
      fullPage: true,
    });
  });

  test('Capture 1080p Wallboard Viewport (1920x1080)', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await expect(page).toHaveScreenshot('wallboard-1920x1080.png', {
      fullPage: true,
    });
  });

  test('Capture Key Component Snapshots', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    // 1. Navigation Header & Status Badge
    const header = page.locator('header');
    await expect(header).toHaveScreenshot('component-header.png');

    // 2. Kanban Column & Issue Card with Quick Action
    const proj101 = page.locator('article', { hasText: 'PROJ-101' });
    await expect(proj101).toHaveScreenshot('component-card.png');
  });

  test('Capture Workflow Columns Snapshot', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    const board = page.locator('main');
    await expect(board).toHaveScreenshot('board-workflow-columns.png');
  });

  test('Capture Ready Column Sub-Sections (Overdue, Expedited, and In Progress) Snapshot', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    // Mock /api/board with Ready column containing Overdue, Expedited, In Progress, and Other issues
    await page.route('**/api/board', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          board_id: 'engineering-1',
          board_name: 'Engineering Sprint Board',
          sprint_name: 'Active Sprint 42',
          columns: [
            { id: 'col-ready', name: 'Ready', category: 'todo', status_ids: ['10003'] },
            { id: 'col-inprogress', name: 'In Progress', category: 'inprogress', status_ids: ['2'] },
            { id: 'col-done', name: 'Done', category: 'done', status_ids: ['4'] },
          ],
          issues: [
            {
              id: '101',
              key: 'PROJ-101',
              summary: 'Critical server outage remediation',
              issue_type: 'bug',
              priority: 'highest',
              status: { id: '10003', name: 'Ready', category: 'todo' },
              due_date: '2020-01-01',
              updated_at: '2026-10-05T00:00:00Z',
            },
            {
              id: '102',
              key: 'PROJ-102',
              summary: 'Zero-day vulnerability patch deployment',
              issue_type: 'task',
              priority: 'highest',
              status: { id: '10003', name: 'Ready', category: 'todo' },
              start_date: null,
              due_date: null,
              updated_at: '2026-10-05T00:00:00Z',
            },
            {
              id: '104',
              key: 'PROJ-104',
              summary: 'Real-time telemetry WebSocket streaming',
              issue_type: 'task',
              priority: 'high',
              status: { id: '2', name: 'In Progress', category: 'inprogress' },
              due_date: '2028-06-01',
              updated_at: '2026-10-05T00:00:00Z',
            },
            {
              id: '105',
              key: 'PROJ-105',
              summary: 'Daily standup preparation and sync',
              issue_type: 'task',
              priority: 'medium',
              status: { id: '10003', name: 'Ready', category: 'todo' },
              recreate_after: '1d',
              start_date: '2026-10-01',
              due_date: '2028-06-01',
              updated_at: '2026-10-05T00:00:00Z',
            },
            {
              id: '103',
              key: 'PROJ-103',
              summary: 'Quarterly roadmap documentation cleanup',
              issue_type: 'story',
              priority: 'medium',
              status: { id: '10003', name: 'Ready', category: 'todo' },
              due_date: '2028-06-01',
              updated_at: '2026-10-05T00:00:00Z',
            },
          ],
        }),
      });
    });

    await page.goto('/');

    const readyColumn = page.locator('[data-testid^="people-column-"]').first();
    await expect(readyColumn).toBeVisible();

    const overdueSection = page.getByTestId('people-section-overdue').first();
    const expeditedSection = page.getByTestId('people-section-expedited').first();
    const inProgressSection = page.getByTestId('people-section-inprogress').first();
    const otherSection = page.getByTestId('people-section-other').first();

    await expect(overdueSection).toBeVisible();
    await expect(expeditedSection).toBeVisible();
    await expect(inProgressSection).toBeVisible();
    await expect(otherSection).toBeVisible();
    await expect(page.getByTestId('people-section-home-as-usual')).toHaveCount(0);

    // 1. Capture Overdue section snapshot
    await expect(overdueSection).toHaveScreenshot('ready-section-overdue.png');

    // 2. Capture Expedited section snapshot
    await expect(expeditedSection).toHaveScreenshot('ready-section-expedited.png');

    // 3. Capture In Progress section snapshot
    await expect(inProgressSection).toHaveScreenshot('ready-section-inprogress.png');

    // 4. Capture full person column snapshot with all sub-sections
    await expect(readyColumn).toHaveScreenshot('ready-column-sections.png');
  });

  test('Capture People Column Drop Target during Drag Snapshot', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');

    const card = page.locator('article', { hasText: 'PROJ-101' }).first();
    await expect(card).toBeVisible();

    const box = await card.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      // Move 25px down to activate mouse sensor
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 25);
    }

    const targetColumn = page.getByTestId('people-column-usr-2');
    await expect(targetColumn).toBeVisible();

    const targetBox = await targetColumn.boundingBox();
    if (targetBox) {
      await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2);
    }
    await page.waitForTimeout(100);

    const dropBadge = targetColumn.getByTestId('drop-badge-usr-2');
    await expect(dropBadge).toBeVisible();
    await expect(dropBadge).toHaveScreenshot('ready-header-drop-target-inprogress.png');
    await expect(targetColumn).toHaveScreenshot('ready-drop-target-inprogress-column.png');

    await page.mouse.up();
  });

  test('Capture Touch Device Viewport Drag and Zero Layout Shift Snapshot', async ({ page }) => {
    // 375x667 mobile viewport
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/');

    const card1 = page.locator('article', { hasText: 'PROJ-85' }).first();
    const card2 = page.locator('article', { hasText: 'PROJ-101' }).first();
    await expect(card1).toBeVisible();
    await expect(card2).toBeVisible();

    await card1.scrollIntoViewIfNeeded();

    const readyColumn = page.locator('[data-testid^="people-column-"]').first();
    const colBoxBefore = await readyColumn.boundingBox();
    const initialBox2 = await card2.boundingBox();
    expect(colBoxBefore).not.toBeNull();
    expect(initialBox2).not.toBeNull();
    const initialRelativeY = (initialBox2?.y ?? 0) - (colBoxBefore?.y ?? 0);

    // Initiate drag on first card
    const box1 = await card1.boundingBox();
    expect(box1).not.toBeNull();
    if (box1) {
      await page.mouse.move(box1.x + box1.width / 2, box1.y + box1.height / 2);
      await page.mouse.down();
      await page.mouse.move(box1.x + box1.width / 2 + 15, box1.y + box1.height / 2, { steps: 5 });
    }

    // Verify secondary card has not shifted relative to the column header (layout shift <= 2px)
    const colBoxAfter = await readyColumn.boundingBox();
    const currentBox2 = await card2.boundingBox();
    expect(colBoxAfter).not.toBeNull();
    expect(currentBox2).not.toBeNull();
    const currentRelativeY = (currentBox2?.y ?? 0) - (colBoxAfter?.y ?? 0);

    expect(Math.abs(currentRelativeY - initialRelativeY)).toBeLessThanOrEqual(2);

    // Capture mobile screen with active drag
    await expect(page).toHaveScreenshot('mobile-touch-dnd-zero-shift.png');

    await page.mouse.up();
  });

  test('Capture Create Issue Modal Snapshot', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const createButton = page.getByRole('button', { name: 'Create Issue' });
    await createButton.click();

    const modal = page.locator('div[role="dialog"]');
    await expect(modal).toBeVisible();
    await expect(page.locator('#create-issue-title')).toHaveText('Create Issue');

    // 1. Capture full screen modal snapshot
    await expect(page).toHaveScreenshot('modal-create-issue.png');

    // 2. Capture isolated modal dialog container
    const dialogBox = modal.locator('> div');
    await expect(dialogBox).toHaveScreenshot('component-modal-create.png');

    // 3. Switch to Preview in RichTextEditor and verify plain & markdown links in preview
    const descTextarea = page.locator('#create-description');
    await descTextarea.fill(
      '### Rich Text Formatting\n\n- Feature item 1\n- **Bold point**\n- `inline code`\n- Plain link: https://home-assistant.io/docs/\n\n> Important quote'
    );
    const previewBtn = page.getByRole('button', { name: 'Preview tab' });
    await previewBtn.click();
    const previewArea = page.getByTestId('rich-text-preview');
    await expect(previewArea).toBeVisible();
    await expect(previewArea.locator('a[href="https://home-assistant.io/docs/"]')).toBeVisible();

    // 4. Verify Expand toggle in Preview & Write expands inline without inner scroll
    const expandToggle = page.getByTestId('rich-text-expand-toggle');
    await expect(expandToggle).toHaveAttribute('aria-pressed', 'false');

    const writeBtn = page.getByRole('button', { name: 'Write tab' });
    await writeBtn.click();
    const longMarkdown = Array.from(
      { length: 18 },
      (_, idx) => `- Item ${idx + 1}: Expanded line`
    ).join('\n');
    await page.locator('#create-description').fill(longMarkdown);

    await previewBtn.click();
    const collapsedBox = await previewArea.boundingBox();
    expect(collapsedBox).not.toBeNull();
    expect(collapsedBox!.height).toBeLessThanOrEqual(230);

    await expandToggle.click();
    await expect(expandToggle).toHaveAttribute('aria-pressed', 'true');
    const expandedPreviewMetrics = await previewArea.evaluate((el) => ({
      clientHeight: el.clientHeight,
      scrollHeight: el.scrollHeight,
    }));
    expect(expandedPreviewMetrics.clientHeight).toBeGreaterThan(250);
    expect(expandedPreviewMetrics.scrollHeight).toBeLessThanOrEqual(
      expandedPreviewMetrics.clientHeight + 2
    );
    await expect(dialogBox).toHaveScreenshot('component-modal-create-preview-expanded.png');

    await writeBtn.click();
    await expect(expandToggle).toHaveAttribute('aria-pressed', 'true');
    const expandedTextareaMetrics = await page.locator('#create-description').evaluate((el) => ({
      clientHeight: el.clientHeight,
      scrollHeight: el.scrollHeight,
    }));
    expect(expandedTextareaMetrics.clientHeight).toBeGreaterThan(250);
    expect(expandedTextareaMetrics.scrollHeight).toBeLessThanOrEqual(
      expandedTextareaMetrics.clientHeight + 2
    );
    await expect(dialogBox).toHaveScreenshot('component-modal-create-write-expanded.png');

    await expandToggle.click();
    await expect(expandToggle).toHaveAttribute('aria-pressed', 'false');
  });

  test('Capture Mobile Create Issue Full-Screen Modal Snapshot (375x667)', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    const createButton = page.getByRole('button', { name: 'Create Issue' });
    await createButton.click();

    const modal = page.locator('div[role="dialog"]');
    await expect(modal).toBeVisible();
    await expect(page.locator('#create-issue-title')).toHaveText('Create Issue');

    const dialogBox = modal.locator('> div');
    const box = await dialogBox.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      // In mobile full-screen mode, the modal box spans full viewport width and height
      expect(box.width).toBe(375);
      expect(box.height).toBe(667);
      expect(box.x).toBe(0);
      expect(box.y).toBe(0);
    }

    await expect(page).toHaveScreenshot('modal-create-issue-mobile.png');

    // Verify sticky header stays on top when content scrolls
    const header = modal.getByTestId('create-issue-modal-header');
    const headerBoxBefore = await header.boundingBox();
    expect(headerBoxBefore).not.toBeNull();

    const content = modal.getByTestId('create-issue-modal-content');
    await content.evaluate((el) => { el.scrollTop = 300; });
    await page.waitForTimeout(100);

    const headerBoxAfter = await header.boundingBox();
    expect(headerBoxAfter).not.toBeNull();
    expect(headerBoxAfter?.y).toBe(headerBoxBefore?.y);
    await expect(page.locator('#create-issue-title')).toBeVisible();
    await expect(header.getByRole('button', { name: 'Close create dialog' })).toBeVisible();
    await expect(header.getByRole('button', { name: 'Create', exact: true })).toBeVisible();
  });

  test('Capture Edit Issue Modal Snapshot', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const card = page.locator('article', { hasText: 'PROJ-101' }).first();
    await card.click();

    const modal = page.locator('div[role="dialog"]');
    await expect(modal).toBeVisible();
    await expect(page.locator('#edit-issue-title')).toContainText('Edit Issue');

    // 1. Verify description defaults to Preview style when editing
    const previewArea = modal.getByTestId('rich-text-preview');
    await expect(previewArea).toBeVisible();

    // 2. Verify Recreate after hints are present
    const hint1d = modal.getByRole('button', { name: '1d' });
    const hint2y = modal.getByRole('button', { name: '2y!' });
    await expect(hint1d).toBeVisible();
    await expect(hint2y).toBeVisible();

    // 3. Verify comments section is present
    const commentsSection = modal.getByTestId('comments-section');
    await expect(commentsSection).toBeVisible();
    await expect(commentsSection.getByText(/Comments/)).toBeVisible();

    // 3b. Verify Clone task button is present at bottom of form
    const cloneBtn = modal.getByTestId('clone-issue-button');
    await expect(cloneBtn).toBeVisible();
    await expect(cloneBtn).toContainText('Clone task');

    // 3c. Verify red Delete task button is present right after Clone task
    const deleteBtn = modal.getByTestId('delete-issue-button');
    await expect(deleteBtn).toBeVisible();
    await expect(deleteBtn).toContainText('Delete task');

    // 3d. Verify Open in Jira button is present in the buttons row right after Delete task
    const modalJiraLink = modal.getByTestId('open-in-jira-link');
    await expect(modalJiraLink).toBeVisible();
    await expect(modalJiraLink).toHaveText('Open in Jira');
    await expect(modalJiraLink).toHaveAttribute('target', '_blank');
    await expect(modalJiraLink).toHaveAttribute('href', /browse\/PROJ-101/);

    // 3e. Verify linked tasks section is present right above dates and capture snapshot
    const linkedSection = modal.getByTestId('linked-issues-section');
    await expect(linkedSection).toBeVisible();
    await expect(linkedSection.getByText(/Linked tasks/)).toBeVisible();
    await expect(linkedSection).toHaveScreenshot('component-linked-issues.png');


    // 4. Capture full screen modal snapshot
    await expect(page).toHaveScreenshot('modal-edit-issue.png');

    // 4. Capture isolated modal dialog container
    const dialogBox = modal.locator('> div');
    await expect(dialogBox).toHaveScreenshot('component-modal-edit.png');

    // 5. Verify header shows stacked key eyebrow + equal-height Copy link & Save buttons without Jira link
    const header = modal.getByTestId('edit-issue-modal-header');
    await expect(header.getByTestId('edit-issue-key')).toHaveText('PROJ-101');
    const copyBtn = header.getByTestId('copy-task-link-button');
    const saveBtn = header.getByRole('button', { name: 'Save' });
    await expect(copyBtn).toBeVisible();
    await expect(copyBtn).toContainText('Copy link');
    await expect(header.locator('a[aria-label="Open PROJ-101 in Jira"]')).toHaveCount(0);
    const copyBox = await copyBtn.boundingBox();
    const saveBox = await saveBtn.boundingBox();
    expect(copyBox?.height).toBe(saveBox?.height);

    // 6. Verify and capture Created & Updated dates badge (above comments)
    const datesBar = modal.getByTestId('edit-issue-dates');
    await expect(datesBar).toBeVisible();
    await expect(datesBar).toContainText('Created:');
    await expect(datesBar).toContainText('Updated:');
    await expect(datesBar).toHaveScreenshot('component-edit-dates.png');

    // 7. Verify dynamic replacement of X with Cancel when edits occur
    await expect(header.getByRole('button', { name: 'Close edit dialog' })).toBeVisible();
    await expect(header.getByRole('button', { name: 'Cancel' })).not.toBeVisible();
    await expect(header.getByRole('button', { name: 'Save' })).toBeVisible();

    // Make an edit to trigger dirty state
    await modal.locator('#edit-summary').fill('Updated Summary for Dirty Snapshot');
    await expect(header.getByRole('button', { name: 'Close edit dialog' })).not.toBeVisible();
    await expect(header.getByRole('button', { name: 'Cancel' })).toBeVisible();
    await expect(dialogBox).toHaveScreenshot('component-modal-edit-dirty.png');
  });

  test('Capture Mobile Edit Issue Full-Screen Modal Snapshot (375x667)', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    const card = page.locator('article', { hasText: 'PROJ-101' }).first();
    await card.click();

    const modal = page.locator('div[role="dialog"]');
    await expect(modal).toBeVisible();
    await expect(page.locator('#edit-issue-title')).toContainText('Edit Issue');

    const dialogBox = modal.locator('> div');
    const box = await dialogBox.boundingBox();
    expect(box).not.toBeNull();
    if (box) {
      // In mobile full-screen mode, the modal box spans full viewport width and height
      expect(box.width).toBe(375);
      expect(box.height).toBe(667);
      expect(box.x).toBe(0);
      expect(box.y).toBe(0);
    }

    await expect(page).toHaveScreenshot('modal-edit-issue-mobile.png');

    // Verify sticky header stays on top when content scrolls
    const header = modal.getByTestId('edit-issue-modal-header');
    const headerBoxBefore = await header.boundingBox();
    expect(headerBoxBefore).not.toBeNull();

    const content = modal.getByTestId('edit-issue-modal-content');
    await content.evaluate((el) => { el.scrollTop = 300; });
    await page.waitForTimeout(100);

    const headerBoxAfter = await header.boundingBox();
    expect(headerBoxAfter).not.toBeNull();
    expect(headerBoxAfter?.y).toBe(headerBoxBefore?.y);
    await expect(page.locator('#edit-issue-title')).toBeVisible();
    await expect(header.getByRole('button', { name: 'Close edit dialog' })).toBeVisible();
    await expect(header.getByRole('button', { name: 'Save' })).toBeVisible();
  });

  test('Capture Direct Task URL Not Found Modal Snapshot', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/task/NONEXISTENT-999');

    const modal = page.locator('div[role="dialog"]');
    await expect(modal).toBeVisible();

    const notFoundView = modal.getByTestId('task-not-found');
    await expect(notFoundView).toBeVisible();
    await expect(modal.locator('> div')).toHaveScreenshot('component-modal-task-not-found.png');
  });

  test('Capture Create Issue Modal with Assignee Picker Open Snapshot', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const createButton = page.getByRole('button', { name: 'Create Issue' });
    await createButton.click();

    const modal = page.locator('div[role="dialog"]');
    await expect(modal).toBeVisible();

    // Click assignee combobox to open the suggestions dropdown
    const assigneePicker = modal.locator('[role="combobox"][aria-label="Assignee"]');
    await assigneePicker.click();

    const listbox = modal.locator('[role="listbox"]');
    await expect(listbox).toBeVisible();

    // Capture the modal with open assignee suggestions dropdown
    await expect(modal.locator('> div')).toHaveScreenshot('component-modal-create-assignee-picker.png');
  });

  test('Capture Create Issue Modal with Description and Details Filled Snapshot', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const createButton = page.getByRole('button', { name: 'Create Issue' });
    await createButton.click();

    const modal = page.locator('div[role="dialog"]');
    await expect(modal).toBeVisible();

    await page.locator('#create-summary').fill('Investigate edge gateway telemetry latency');
    await page
      .locator('#create-description')
      .fill(
        'Detailed technical description:\n- Verify MQTT broker keepalive\n- Inspect bridge buffer utilisation\n- Measure roundtrip ACK latency'
      );

    const dialogBox = modal.locator('> div');
    await expect(dialogBox).toHaveScreenshot('component-modal-create-description.png');
  });

  test('Capture Create Issue Modal with Status Selector Open Snapshot', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const createButton = page.getByRole('button', { name: 'Create Issue' });
    await createButton.click();

    const modal = page.locator('div[role="dialog"]');
    await expect(modal).toBeVisible();

    const statusPicker = modal.locator('[role="combobox"][aria-label="Status"]');
    await statusPicker.click();

    const listbox = modal.locator('[role="listbox"][aria-label="Status"]');
    await expect(listbox).toBeVisible();

    await expect(modal.locator('> div')).toHaveScreenshot('component-modal-create-status-picker.png');
  });

  test('Capture Backlog Row with Status Selector Open Snapshot', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    const backlogBtn = page.locator('header [aria-label="Backlog View"]');
    await backlogBtn.click();
    await expect(page.getByRole('heading', { name: /Active Sprint/ })).toBeVisible();

    const row = page.locator('[data-testid="backlog-row-PROJ-104"]');
    await expect(row).toBeVisible();

    const statusPicker = row.locator('[role="combobox"][aria-label="Change status for PROJ-104"]');
    await statusPicker.click();

    const listbox = row.locator('[role="listbox"][aria-label="Change status for PROJ-104"]');
    await expect(listbox).toBeVisible();

    await expect(row).toHaveScreenshot('component-backlog-row-status-picker.png');
  });

  test('Capture Board Filtered by Search Query Snapshot', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    const searchInput = page.getByPlaceholder('Search key, summary, description...');
    await searchInput.fill('PROJ-101');
    await page.waitForTimeout(100);

    await expect(page).toHaveScreenshot('board-search-filtered.png', {
      fullPage: true,
    });
  });

  test('Capture Filter Bar with "Who is Me" Picker Open Snapshot', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    const mePickerBtn = page.getByRole('button', { name: 'Change who is Me' });
    await expect(mePickerBtn).toBeVisible();
    await mePickerBtn.click();

    const listbox = page.locator('[role="listbox"][aria-label="Choose who is Me"]');
    await expect(listbox).toBeVisible();

    await expect(page).toHaveScreenshot('filter-who-is-me-picker.png', {
      fullPage: true,
    });
  });

  test('Capture Issue Card with Jira Link Hover Snapshot', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    const issueCard = page.locator('article', { hasText: 'PROJ-101' });
    await expect(issueCard).toBeVisible();

    // Verify Board Card does NOT contain direct Jira link or Edit button
    await expect(issueCard.locator('a[aria-label="Open PROJ-101 in Jira"]')).toHaveCount(0);
    await expect(issueCard.locator('button[aria-label="Edit PROJ-101"]')).toHaveCount(0);

    await issueCard.hover();
    await page.waitForTimeout(100);

    await expect(issueCard).toHaveScreenshot('component-card-jira-link-hover.png');
  });

  test('Capture Edit Issue Modal Jira Link Hover Snapshot', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const card = page.locator('article', { hasText: 'PROJ-101' }).first();
    await card.click();

    const modal = page.locator('div[role="dialog"]');
    await expect(modal).toBeVisible();

    const modalJiraLink = modal.getByTestId('open-in-jira-link');
    await modalJiraLink.scrollIntoViewIfNeeded();
    await expect(modalJiraLink).toBeVisible();
    await expect(modalJiraLink).toHaveText('Open in Jira');
    await expect(modalJiraLink).toHaveAttribute('href', /browse\/PROJ-101/);

    await modalJiraLink.hover();
    await page.waitForTimeout(100);

    await expect(modalJiraLink).toHaveScreenshot('component-modal-edit-jira-link-hover.png');
  });

  test('Capture Edit Issue Modal Copy Task Link Copied Snapshot', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.setViewportSize({ width: 1440, height: 900 });
    const card = page.locator('article', { hasText: 'PROJ-101' }).first();
    await card.click();

    const modal = page.locator('div[role="dialog"]');
    await expect(modal).toBeVisible();

    const header = modal.getByTestId('edit-issue-modal-header');
    const copyBtn = header.getByTestId('copy-task-link-button');
    await expect(copyBtn).toBeVisible();
    await copyBtn.click();

    await expect(copyBtn).toHaveAttribute('data-copied', 'true');
    const copiedText = await page.evaluate(() => navigator.clipboard.readText());
    expect(copiedText).toMatch(/\/task\/PROJ-101$/);
    expect(copiedText).not.toContain('browse/PROJ-101');

    await expect(header).toHaveScreenshot('component-modal-edit-copy-link-copied.png');
  });

  test('Capture High Volume Multi-Page Issues Snapshot', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    const largeIssues = Array.from({ length: 125 }, (_, i) => ({
      id: `${1000 + i}`,
      key: `HOME-${1000 + i}`,
      summary: `Paginated Issue #${i + 1} - System optimization and monitoring`,
      issue_type: i % 4 === 0 ? 'bug' : i % 3 === 0 ? 'story' : 'task',
      priority: i % 5 === 0 ? 'highest' : i % 3 === 0 ? 'high' : 'medium',
      status: {
        id: i % 2 === 0 ? '1' : '2',
        name: i % 2 === 0 ? 'To Do' : 'In Progress',
        category: i % 2 === 0 ? 'todo' : 'inprogress',
      },
      assignee: {
        account_id: 'usr-1',
        display_name: 'Jacek Marchwicki',
      },
      updated_at: new Date().toISOString(),
    }));

    await page.route('**/api/board', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          board_id: 'HOME',
          board_name: 'Engineering Sprint Board (125 Issues)',
          sprint_name: 'Active Sprint 42',
          jira_url: 'https://marchwicki.atlassian.net',
          columns: [
            { id: 'col-todo', name: 'To Do', category: 'todo', status_ids: ['1'] },
            { id: 'col-inprogress', name: 'In Progress', category: 'inprogress', status_ids: ['2'] },
            { id: 'col-done', name: 'Done', category: 'done', status_ids: ['4'] },
          ],
          issues: largeIssues,
        }),
      });
    });

    await page.goto('/');
    await page.waitForLoadState('networkidle');

    // Select "All Issues" filter to ensure all paginated tickets are rendered
    const allIssuesButton = page.getByRole('button', { name: /All Issues/ });
    await allIssuesButton.click();

    const firstCard = page.locator('article', { hasText: 'HOME-1000' });
    await expect(firstCard).toBeVisible();

    await expect(page).toHaveScreenshot('board-high-volume-pagination.png');
  });

  test('Capture Create Issue Modal with Issue Type Selector Open Snapshot (with Epic)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const createButton = page.getByRole('button', { name: 'Create Issue' });
    await createButton.click();

    const modal = page.locator('div[role="dialog"]');
    await expect(modal).toBeVisible();

    const typePicker = modal.locator('[role="combobox"][aria-label="Issue Type"]');
    await typePicker.click();

    const listbox = modal.locator('[role="listbox"][aria-label="Issue Type Options"]');
    await expect(listbox).toBeVisible();
    const epicOption = listbox.locator('[role="option"]', { hasText: 'Epic' });
    await expect(epicOption).toBeVisible();

    await expect(modal.locator('> div')).toHaveScreenshot('component-modal-create-type-picker.png');
  });

  test('Capture Epic Issue Card Snapshot (HOME-2200)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    await page.route('**/api/board', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          board_id: 'HOME',
          board_name: 'Home Sprint Board',
          sprint_name: 'Current Sprint',
          columns: [
            { id: 'col-todo', name: 'To Do', category: 'todo', status_ids: ['10003'] },
            { id: 'col-inprogress', name: 'In Progress', category: 'inprogress', status_ids: ['2'] },
            { id: 'col-done', name: 'Done', category: 'done', status_ids: ['4'] },
          ],
          issues: [
            {
              id: '12203',
              key: 'HOME-2200',
              summary: 'Wiara, spowiedź i Pismo Święte',
              issue_type: 'epic',
              priority: 'medium',
              status: { id: '10003', name: 'Ready', category: 'todo' },
              recreate_after: '!1y',
              updated_at: '2026-10-06T00:00:00Z',
            },
          ],
        }),
      });
    });

    await page.goto('/');

    // Toggle off "Hide Epics" to reveal the epic card on the board
    const hideEpicsBtn = page.getByRole('button', { name: 'Hide Epics' });
    await expect(hideEpicsBtn).toBeVisible();
    await hideEpicsBtn.click();

    const epicCard = page.locator('article', { hasText: 'HOME-2200' }).first();
    await expect(epicCard).toBeVisible();
    const epicIcon = epicCard.locator('[aria-label="Epic"]');
    await expect(epicIcon).toBeVisible();

    await expect(epicCard).toHaveScreenshot('component-card-epic.png');
  });

  test('Capture Filter Bar with "Hide Epics" Toggle Snapshot', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    const filterBar = page.locator('section').filter({ hasText: 'All Issues' });
    await expect(filterBar).toBeVisible();

    const hideEpicsBtn = filterBar.getByRole('button', { name: 'Hide Epics' });
    await expect(hideEpicsBtn).toBeVisible();

    await expect(filterBar).toHaveScreenshot('component-filterbar-hide-epics.png');
  });

  test('Capture Mobile Expanded Search Bar Snapshot', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });

    const openSearchBtn = page.getByRole('button', { name: 'Open search' });
    if (await openSearchBtn.isVisible()) {
      await openSearchBtn.click();
      const searchInput = page.locator('input[data-mobile-search="true"]');
      await expect(searchInput).toBeVisible();
      await searchInput.fill('PROJ');
      const filterBar = page.locator('section').filter({ hasText: 'All Issues' });
      await expect(filterBar).toHaveScreenshot('component-filterbar-mobile-search-expanded.png');
    }
  });

  test('Capture Home Assistant Ingress Viewport & Theme Bridge Snapshot', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    // Inject Home Assistant design tokens to simulate Home Assistant Ingress host styling
    await page.evaluate(() => {
      document.documentElement.style.setProperty('--primary-background-color', '#101724');
      document.documentElement.style.setProperty('--card-background-color', '#1c2538');
      document.documentElement.style.setProperty('--ha-card-background', '#232e42');
      document.documentElement.style.setProperty('--primary-text-color', '#e1e7f0');
      document.documentElement.style.setProperty('--secondary-text-color', '#94a3b8');
      document.documentElement.style.setProperty('--accent-color', '#0284c7');
      document.documentElement.style.setProperty('--divider-color', '#2d3b55');
    });

    await page.waitForTimeout(200);

    await expect(page).toHaveScreenshot('home-assistant-ingress.png', {
      fullPage: true,
    });
  });

  test('Capture Home Assistant Ingress with Host Sidebar Navigation Snapshot', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    // Inject Home Assistant UI host frame with sidebar and Ingress header bar
    await page.evaluate(() => {
      document.documentElement.style.setProperty('--primary-background-color', '#101724');
      document.documentElement.style.setProperty('--card-background-color', '#1c2538');
      document.documentElement.style.setProperty('--ha-card-background', '#232e42');
      document.documentElement.style.setProperty('--primary-text-color', '#e1e7f0');
      document.documentElement.style.setProperty('--secondary-text-color', '#94a3b8');
      document.documentElement.style.setProperty('--accent-color', '#0284c7');
      document.documentElement.style.setProperty('--divider-color', '#2d3b55');

      const haContainer = document.createElement('div');
      haContainer.id = 'ha-host-simulation';
      haContainer.style.display = 'flex';
      haContainer.style.position = 'fixed';
      haContainer.style.inset = '0';
      haContainer.style.zIndex = '99999';
      haContainer.style.backgroundColor = '#101724';
      haContainer.style.fontFamily = 'system-ui, -apple-system, sans-serif';

      haContainer.innerHTML = `
        <div style="width: 256px; height: 100%; background: #111827; border-right: 1px solid #1f2937; display: flex; flex-direction: column; justify-content: space-between; padding: 16px 12px; box-sizing: border-box;">
          <div>
            <div style="display: flex; align-items: center; gap: 10px; padding: 8px 12px; margin-bottom: 20px;">
              <div style="width: 28px; height: 28px; border-radius: 6px; background: #0284c7; display: flex; align-items: center; justify-content: center; color: white; font-weight: bold; font-size: 14px;">HA</div>
              <span style="color: #f3f4f6; font-size: 16px; font-weight: 600;">Home Assistant</span>
            </div>
            <nav style="display: flex; flex-direction: column; gap: 4px;">
              <div style="padding: 10px 14px; border-radius: 8px; color: #9ca3af; font-size: 14px; display: flex; align-items: center; gap: 12px;">
                <span>🏠</span> Overview
              </div>
              <div style="padding: 10px 14px; border-radius: 8px; color: #9ca3af; font-size: 14px; display: flex; align-items: center; gap: 12px;">
                <span>⚡</span> Energy
              </div>
              <div style="padding: 10px 14px; border-radius: 8px; color: #9ca3af; font-size: 14px; display: flex; align-items: center; gap: 12px;">
                <span>🗺️</span> Map
              </div>
              <div style="padding: 10px 14px; border-radius: 8px; background: rgba(2, 132, 199, 0.15); color: #38bdf8; font-size: 14px; font-weight: 600; display: flex; align-items: center; gap: 12px; border-left: 3px solid #0284c7;">
                <span>📋</span> Jira Dashboard
              </div>
              <div style="padding: 10px 14px; border-radius: 8px; color: #9ca3af; font-size: 14px; display: flex; align-items: center; gap: 12px;">
                <span>⚙️</span> Settings
              </div>
            </nav>
          </div>
          <div style="padding: 12px; border-top: 1px solid #1f2937; display: flex; align-items: center; gap: 10px;">
            <div style="width: 32px; height: 32px; border-radius: 50%; background: #374151; display: flex; align-items: center; justify-content: center; font-size: 12px; color: #e5e7eb;">JM</div>
            <div style="display: flex; flex-direction: column;">
              <span style="font-size: 13px; color: #f3f4f6; font-weight: 500;">Admin</span>
              <span style="font-size: 11px; color: #9ca3af;">homeassistant.local</span>
            </div>
          </div>
        </div>
        <div id="ha-ingress-frame-container" style="flex: 1; height: 100%; display: flex; flex-direction: column; overflow: hidden; background: #0f172a;">
          <div style="height: 52px; background: #111827; border-bottom: 1px solid #1f2937; display: flex; align-items: center; justify-content: space-between; padding: 0 20px;">
            <div style="display: flex; align-items: center; gap: 12px;">
              <span style="color: #9ca3af; font-size: 14px;">Add-on Ingress</span>
              <span style="color: #4b5563;">/</span>
              <span style="color: #f3f4f6; font-size: 14px; font-weight: 500;">Jira</span>
            </div>
            <div style="display: flex; align-items: center; gap: 8px;">
              <span style="font-size: 11px; background: #1e293b; color: #38bdf8; padding: 3px 8px; border-radius: 4px; border: 1px solid #334155;">Ingress Active</span>
            </div>
          </div>
          <div id="ha-ingress-content-slot" style="flex: 1; overflow: auto;"></div>
        </div>
      `;

      document.body.appendChild(haContainer);
      const slot = document.getElementById('ha-ingress-content-slot');
      const root = document.getElementById('root');
      if (slot && root) {
        slot.appendChild(root);
      }
    });

    await page.waitForTimeout(200);

    await expect(page).toHaveScreenshot('home-assistant-ingress-embedded.png', {
      fullPage: true,
    });
  });

  test('Capture Home Assistant Ingress Mobile Companion App Snapshot', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });

    // Inject Home Assistant Companion Mobile App navigation bar
    await page.evaluate(() => {
      document.documentElement.style.setProperty('--primary-background-color', '#101724');
      document.documentElement.style.setProperty('--card-background-color', '#1c2538');
      document.documentElement.style.setProperty('--ha-card-background', '#232e42');
      document.documentElement.style.setProperty('--primary-text-color', '#e1e7f0');
      document.documentElement.style.setProperty('--secondary-text-color', '#94a3b8');
      document.documentElement.style.setProperty('--accent-color', '#0284c7');
      document.documentElement.style.setProperty('--divider-color', '#2d3b55');

      const mobileTopBar = document.createElement('div');
      mobileTopBar.id = 'ha-mobile-header';
      mobileTopBar.style.position = 'sticky';
      mobileTopBar.style.top = '0';
      mobileTopBar.style.left = '0';
      mobileTopBar.style.right = '0';
      mobileTopBar.style.height = '48px';
      mobileTopBar.style.background = '#111827';
      mobileTopBar.style.borderBottom = '1px solid #1f2937';
      mobileTopBar.style.display = 'flex';
      mobileTopBar.style.alignItems = 'center';
      mobileTopBar.style.padding = '0 16px';
      mobileTopBar.style.gap = '12px';
      mobileTopBar.style.zIndex = '50';
      mobileTopBar.innerHTML = `
        <span style="font-size: 18px; color: #9ca3af;">☰</span>
        <span style="font-size: 16px; font-weight: 600; color: #f3f4f6;">Jira</span>
      `;

      const root = document.getElementById('root');
      if (root && root.parentNode) {
        root.parentNode.insertBefore(mobileTopBar, root);
      }
    });

    await page.waitForTimeout(200);

    await expect(page).toHaveScreenshot('home-assistant-ingress-mobile.png', {
      fullPage: true,
    });
  });

  test('Capture Standalone Docker Packaging Web Application Snapshot', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    const header = page.locator('header');
    await expect(header).toBeVisible();

    await expect(page).toHaveScreenshot('standalone-docker.png', {
      fullPage: true,
    });
  });

  test('Capture Board Drag-and-Drop Rank Reordering Snapshot', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    const cardTodo = page.locator('[data-testid="issue-card-PROJ-101"]');
    const cardDone = page.locator('[data-testid="issue-card-PROJ-72"]');
    await expect(cardTodo).toBeVisible();
    await expect(cardDone).toBeVisible();

    const boxTodo = await cardTodo.boundingBox();
    const boxDone = await cardDone.boundingBox();
    expect(boxTodo).not.toBeNull();
    expect(boxDone).not.toBeNull();

    const rankPromise = page.waitForResponse(
      (res) => res.url().includes('/api/issues/PROJ-101/rank') && res.status() === 200
    );

    // Drag PROJ-101 directly onto PROJ-72 in the Done column
    await page.mouse.move(boxTodo!.x + boxTodo!.width / 2, boxTodo!.y + boxTodo!.height / 2);
    await page.mouse.down();
    await page.mouse.move(boxDone!.x + boxDone!.width / 2, boxDone!.y + boxDone!.height / 2, { steps: 10 });
    await page.mouse.up();

    await rankPromise;
    await page.waitForTimeout(300);

    // Verify PROJ-101 is now in the Done column positioned above PROJ-72
    const newBoxTodo = await cardTodo.boundingBox();
    const newBoxDone = await cardDone.boundingBox();
    expect(newBoxTodo).not.toBeNull();
    expect(newBoxDone).not.toBeNull();
    expect(newBoxTodo!.y).toBeLessThan(newBoxDone!.y);

    await expect(page).toHaveScreenshot('board-rank-reordered.png', {
      fullPage: true,
    });
  });

  test('Capture Backlog View Drag-and-Drop Rank Reordering Snapshot', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    const backlogBtn = page.locator('header [aria-label="Backlog View"]');
    await backlogBtn.click();
    await expect(page.getByRole('heading', { name: /Active Sprint/ })).toBeVisible();

    const row1 = page.locator('[data-testid="backlog-row-PROJ-101"]');
    const row2 = page.locator('[data-testid="backlog-row-PROJ-85"]');
    await expect(row1).toBeVisible();
    await expect(row2).toBeVisible();

    const handle2 = page.locator('[aria-label="Drag handle for PROJ-85"]');
    await expect(handle2).toBeVisible();

    const box1 = await row1.boundingBox();
    const box2 = await row2.boundingBox();
    const handleBox2 = await handle2.boundingBox();
    expect(box1).not.toBeNull();
    expect(box2).not.toBeNull();
    expect(handleBox2).not.toBeNull();
    expect(box1!.y).toBeLessThan(box2!.y);

    const rankPromise = page.waitForResponse(
      (res) => res.url().includes('/api/issues/PROJ-85/rank') && res.status() === 200
    );

    // Drag handle2 directly onto the center of row1
    await page.mouse.move(handleBox2!.x + handleBox2!.width / 2, handleBox2!.y + handleBox2!.height / 2);
    await page.mouse.down();
    await page.mouse.move(box1!.x + box1!.width / 2, box1!.y + box1!.height / 2, { steps: 10 });
    await page.mouse.up();

    await rankPromise;
    await page.waitForTimeout(300);

    const newBox1 = await row1.boundingBox();
    const newBox2 = await row2.boundingBox();
    expect(newBox2!.y).toBeLessThan(newBox1!.y);

    await expect(page).toHaveScreenshot('backlog-rank-reordered.png', {
      fullPage: true,
    });
  });

  test('Capture Edit Issue Modal with Assignee Picker Open Snapshot', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const card = page.locator('article', { hasText: 'PROJ-101' }).first();
    await card.click();

    const modal = page.locator('div[role="dialog"]');
    await expect(modal).toBeVisible();

    const assigneePicker = modal.locator('[role="combobox"][aria-label="Assignee"]');
    await assigneePicker.click();

    const listbox = modal.locator('[role="listbox"]');
    await expect(listbox).toBeVisible();

    await expect(modal.locator('> div')).toHaveScreenshot('component-modal-edit-assignee-picker.png');
  });

  test('Capture Edit Issue Modal with DatePicker Popover Open Snapshot', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const card = page.locator('article', { hasText: 'PROJ-101' }).first();
    await card.click();

    const modal = page.getByRole('dialog', { name: /Edit Issue/ });
    await expect(modal).toBeVisible();

    const dueDateInput = modal.locator('#edit-due-date');
    const dueWrapper = dueDateInput.locator('xpath=ancestor::div[contains(@class, "relative")][1]');
    const datePickerTrigger = dueWrapper.getByRole('button', { name: 'Open calendar' });
    await expect(datePickerTrigger).toBeVisible();
    await datePickerTrigger.click();

    const popover = page.getByTestId('date-picker-popover');
    await expect(popover).toBeVisible();

    // Verify popover renders in document.body outside modal dialog
    await expect(page).toHaveScreenshot('component-modal-edit-datepicker-open.png');
  });

  test('Capture Newly Created Issue with Status and Assignee at Highest Rank Top of List Snapshot', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    // Switch to All Issues filter so issues assigned to any user are visible
    const allIssuesBtn = page.getByRole('button', { name: /all issues/i });
    await allIssuesBtn.click();

    const createButton = page.getByRole('button', { name: 'Create Issue' });
    await createButton.click();

    const modal = page.locator('div[role="dialog"]');
    await expect(modal).toBeVisible();

    await page.locator('#create-summary').fill('Urgent Hotfix Top Priority Task');

    // Select status "To Do"
    const statusPicker = modal.locator('[role="combobox"][aria-label="Status"]');
    await statusPicker.click();
    await modal.locator('[role="option"]').filter({ hasText: 'To Do' }).click();

    // Select assignee "Alex Lead"
    const assigneePicker = modal.locator('[role="combobox"][aria-label="Assignee"]');
    await assigneePicker.click();
    await modal.locator('[role="option"]').filter({ hasText: 'Alex Lead' }).click();

    // Submit form
    const submitBtn = modal.locator('button[type="submit"]');
    await submitBtn.click();
    await expect(modal).not.toBeVisible();

    // Verify the newly created card is displayed in Alex Lead's column under To Do
    const alexColumn = page.getByTestId('people-column-usr-2');
    await expect(alexColumn).toBeVisible();
    const otherSection = alexColumn.locator('[data-testid="people-section-other"]');
    const firstCard = otherSection.locator('article').first();
    await expect(firstCard).toContainText('Urgent Hotfix Top Priority Task');
    await expect(firstCard).toContainText('AL');

    await expect(page).toHaveScreenshot('board-newly-created-issue-top-ranked.png', {
      fullPage: true,
    });
  });

  test('Capture Mobile Install Banner Dismissed State Persistence Snapshot', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });

    const banner = page.locator('div[role="banner"][aria-label="Install Jira Dashboard"]');
    await expect(banner).toBeVisible();

    const dismissBtn = banner.locator('button[aria-label="Dismiss install banner"]');
    await dismissBtn.click();
    await expect(banner).not.toBeVisible();

    // Reload page and verify banner remains dismissed from localStorage
    await page.reload();
    await expect(page.locator('h1')).toHaveText('Engineering Sprint Board');
    await expect(banner).not.toBeVisible();

    await expect(page).toHaveScreenshot('mobile-install-banner-dismissed-persistent.png', {
      fullPage: true,
    });
  });

  test('Capture People View across Desktop and Mobile Viewports', async ({ page }) => {
    // 1. Desktop 1440x900
    await page.setViewportSize({ width: 1440, height: 900 });

    const peopleBtn = page.locator('header [aria-label="People View"]');
    await expect(peopleBtn).toBeVisible();
    await peopleBtn.click();

    // Verify columns by assignee are rendered
    const peopleColumns = page.locator('[data-testid^="people-column-"]');
    await expect(peopleColumns.first()).toBeVisible();

    await expect(page).toHaveScreenshot('people-view-desktop.png', {
      fullPage: true,
    });

    // 2. Mobile 375x667
    await page.setViewportSize({ width: 375, height: 667 });
    await page.waitForTimeout(150);
    await expect(page).toHaveScreenshot('people-view-mobile.png', {
      fullPage: true,
    });
  });

  test('Capture Task Card with AI Background Illustration and Modal Banner', async ({ page }) => {
    // 1. Mock background image endpoint with a colorful sample illustration
    const samplePngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAGQAAABkCAYAAABw4pVUAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAA7SURBVHhe7cExAQAAAMKg9U9tDQ8gAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgG8a+BwAAXg9f7EAAAAASUVORK5CYII=';
    const sampleBuffer = Buffer.from(samplePngBase64, 'base64');

    await page.route('**/api/issues/PROJ-101/background', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'image/png',
        headers: {
          'Cache-Control': 'public, max-age=86400',
        },
        body: sampleBuffer,
      });
    });

    // Reload page to fetch the background
    await page.goto('/');
    await expect(page.locator('h1')).toHaveText('Engineering Sprint Board');
    const card = page.locator('[data-testid="issue-card-PROJ-101"]');
    await expect(card).toBeVisible();

    // Allow image load to trigger and style to apply
    await page.waitForTimeout(300);

    // Verify card component screenshot
    await expect(card).toHaveScreenshot('component-issue-card-background.png');

    // Switch to Light theme via Settings and verify card overlay
    await switchThemeViaSettings(page, 'light');
    await expect(card).toBeVisible();
    await expect(card).toHaveScreenshot('component-issue-card-background-light.png');

    // Open Edit Issue Modal and verify modal banner with background
    await card.click();
    const modalHeader = page.locator('[data-testid="edit-issue-modal-header"]');
    await expect(modalHeader).toBeVisible();
    await page.waitForTimeout(200);
    await expect(modalHeader).toHaveScreenshot('component-edit-modal-header-background.png');
  });

  test('Capture Connection Status Modal (Desktop and Mobile Fullscreen)', async ({ page }) => {
    // 1. Desktop (Centered dialog)
    await page.setViewportSize({ width: 1440, height: 900 });
    const connBtn = page.locator('[data-testid="connection-status-button"]');
    await expect(connBtn).toBeVisible();
    await connBtn.click();

    const dialog = page.locator('div[role="dialog"][aria-labelledby="connection-modal-title"]');
    await expect(dialog).toBeVisible();
    await expect(page).toHaveScreenshot('modal-connection-status-desktop.png');

    // Close via escape
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();

    // 2. Mobile (Fullscreen popup)
    await page.setViewportSize({ width: 375, height: 667 });
    await connBtn.click();
    await expect(dialog).toBeVisible();
    await expect(page).toHaveScreenshot('modal-connection-status-mobile.png');
  });

  test('Capture Connection Status Modal with Pending Transactions and Clear Option', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    // Seed outbox items in localStorage
    await page.evaluate(() => {
      window.localStorage.setItem(
        'ha_jira_offline_outbox_v1',
        JSON.stringify([
          {
            id: 'tx-visual-1',
            action: 'transition_issue',
            issueKey: 'PROJ-101',
            payload: { target_status: 'In Progress', target_category: 'inprogress' },
            createdAt: 1773000000000,
          },
          {
            id: 'tx-visual-2',
            action: 'update_issue',
            issueKey: 'PROJ-102',
            payload: { summary: 'Fix login button layout', priority: 'high', status_name: 'Done' },
            createdAt: 1773000000000,
          },
        ])
      );
    });

    // Prevent auto-draining the outbox during this pending transaction snapshot test
    await page.addInitScript(() => {
      (window as any).__DISABLE_AUTO_FLUSH__ = true;
    });

    await page.reload();
    await expect(page.locator('h1')).toHaveText('Engineering Sprint Board');

    const connBtn = page.locator('[data-testid="connection-status-button"]');
    await expect(connBtn).toBeVisible();
    await connBtn.click();

    const dialog = page.locator('div[role="dialog"][aria-labelledby="connection-modal-title"]');
    await expect(dialog).toBeVisible();
    await expect(page.getByText('Pending to send (2)')).toBeVisible();
    await expect(page).toHaveScreenshot('modal-connection-status-pending-transactions.png');
  });

  test('Capture Settings View with Version Display (Desktop Dark & Mobile)', async ({ page }) => {
    // Navigate to Settings
    const settingsButton = page.locator('header [aria-label="Settings"]');
    await expect(settingsButton).toBeVisible();
    await settingsButton.click();

    // Verify Settings page is rendered
    await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'About', level: 2 })).toBeVisible();
    await expect(page.getByTestId('app-version')).toBeVisible();

    // 1. Desktop Dark Mode Settings View
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page).toHaveScreenshot('settings-view-desktop-dark.png', {
      fullPage: true,
    });

    // 2. Mobile Viewport Settings View
    await page.setViewportSize({ width: 375, height: 667 });
    await expect(page).toHaveScreenshot('settings-view-mobile.png', {
      fullPage: true,
    });
  });

  test('Capture Child All-Tasks-Done Cartoon Card & Grand Celebration Overlay (Dark & Light)', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1440, height: 900 });

    // 1. Mark Alex Lead as Child and pick deterministic Astro-Dino mascot in Settings
    const settingsButton = page.locator('header [aria-label="Settings"]');
    await settingsButton.click();
    await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();

    const saveAccountType = page.waitForResponse(
      (res) =>
        res.url().includes('/api/account-types') &&
        res.request().method() === 'PUT' &&
        res.status() === 200
    );
    await page.getByRole('radio', { name: 'Alex Lead Child' }).click();
    await saveAccountType;

    await page.getByTestId('mascot-option-astro-dino').click();
    await expect(page.getByTestId('mascot-option-astro-dino')).toHaveAttribute('aria-checked', 'true');

    // Return to board
    await page.locator('[aria-label="Back to board"]').click();
    await expect(page.getByTestId('people-column-usr-2')).toBeVisible();

    // 2. Mark Alex Lead's final active task (PROJ-98) as Done
    const alexCol = page.getByTestId('people-column-usr-2');
    const doneBtn = alexCol.locator('button[aria-label="Mark PROJ-98 as Done"]');
    await expect(doneBtn).toBeVisible();
    await doneBtn.click();

    // 3. Wait for Grand Celebration Overlay after View Transition settles (~450ms)
    const overlay = page.getByTestId('all-done-applause-overlay');
    await expect(overlay).toBeVisible({ timeout: 3000 });
    await expect(overlay.getByTestId('mascot-astro-dino')).toBeVisible();
    await expect(overlay).not.toContainText('Bravo');
    await expect(overlay).not.toContainText('Hurray');

    await expect(page).toHaveScreenshot('all-tasks-done-overlay-dark.png');

    // 4. Dismiss overlay and capture persistent AllTasksDoneCard in child column (Dark)
    await page.getByTestId('all-done-dismiss-btn').click();
    await expect(overlay).not.toBeVisible();

    const allDoneCard = alexCol.getByTestId('all-tasks-done-card');
    await expect(allDoneCard).toBeVisible();
    await expect(alexCol).toHaveScreenshot('all-tasks-done-column-dark.png');

    // 5. Switch to Light Mode via Settings and capture child column AllTasksDoneCard
    await switchThemeViaSettings(page, 'light');
    await expect(alexCol).toHaveScreenshot('all-tasks-done-column-light.png');
  });

  test('Capture Polish Localization (Settings & Desktop Board)', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });

    // Open Settings and switch language to Polish
    const settingsButton = page.locator('header [aria-label="Settings"]');
    await expect(settingsButton).toBeVisible();
    await settingsButton.click();

    const polishOption = page.getByTestId('language-option-pl');
    await expect(polishOption).toBeVisible();
    await polishOption.click();

    await expect(page.getByRole('heading', { name: 'Ustawienia', level: 1 })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'pl');
    await expect(page).toHaveScreenshot('settings-view-polish-desktop.png', {
      fullPage: true,
    });

    // Return to main board and verify Polish navigation & layout
    const backLink = page.locator('[aria-label="Wróć do tablicy"]');
    await backLink.click();
    await expect(page.getByRole('button', { name: 'Widok osób' })).toBeVisible();
    await expect(page).toHaveScreenshot('desktop-dark-polish.png', {
      fullPage: true,
    });
  });

  test('Capture MCP App Task Card View (Dark & Light Themes via resources/read)', async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 920 });

    // Create/read a task and fetch the MCP App HTML bundle through the real /mcp JSON-RPC endpoint
    const toolRes = await page.request.post('/mcp', {
      data: {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'home_tasks_get_task',
          arguments: { task_key: 'PROJ-101' },
        },
      },
    });
    expect(toolRes.status()).toBe(200);
    const toolJson = await toolRes.json();
    const structuredContent = toolJson.result.structuredContent;

    const resRead = await page.request.post('/mcp', {
      data: {
        jsonrpc: '2.0',
        id: 2,
        method: 'resources/read',
        params: { uri: 'ui://home-tasks/task-card' },
      },
    });
    expect(resRead.status()).toBe(200);
    const html = resRead.json ? (await resRead.json()).result.contents[0].text : '';

    const mountHostWithTheme = async (theme: 'dark' | 'light') => {
      const pageErrors: string[] = [];
      page.removeAllListeners('pageerror');
      page.on('pageerror', (err) => pageErrors.push(err.message));

      await page.setContent(`<!doctype html>
<html>
  <body style="margin:0;padding:16px;background:${theme === 'dark' ? '#0b1120' : '#f1f5f9'}">
    <iframe id="mcp-app-frame" sandbox="allow-scripts" style="width:100%;height:860px;border:0;border-radius:12px;"></iframe>
  </body>
</html>`);

      await page.evaluate(
        ({ frameHtml, taskData, activeTheme }) => {
          const frame = document.getElementById('mcp-app-frame') as HTMLIFrameElement;
          window.addEventListener('message', (event) => {
            if (event.source !== frame.contentWindow) return;
            const msg = event.data as { jsonrpc?: string; method?: string; id?: unknown } | null;
            if (!msg || msg.jsonrpc !== '2.0') return;
            if (msg.method === 'ui/initialize' && msg.id !== undefined) {
              frame.contentWindow?.postMessage(
                {
                  jsonrpc: '2.0',
                  id: msg.id,
                  result: {
                    protocolVersion: '2026-01-26',
                    hostInfo: { name: 'playwright-host', version: '1.0.0' },
                    hostCapabilities: {},
                    hostContext: { theme: activeTheme },
                  },
                },
                '*'
              );
            } else if (msg.method === 'ui/notifications/initialized') {
              frame.contentWindow?.postMessage(
                {
                  jsonrpc: '2.0',
                  method: 'ui/notifications/tool-result',
                  params: {
                    content: [{ type: 'text', text: JSON.stringify(taskData) }],
                    structuredContent: taskData,
                    isError: false,
                  },
                },
                '*'
              );
            }
          });
          frame.srcdoc = frameHtml;
        },
        { frameHtml: html, taskData: structuredContent, activeTheme: theme }
      );
      return pageErrors;
    };

    const darkErrors = await mountHostWithTheme('dark');
    const darkFrame = page.frameLocator('#mcp-app-frame');
    await expect(darkFrame.getByTestId('mcp-task-key')).toHaveText('PROJ-101');
    await expect(darkFrame.getByTestId('mcp-task-preview-card')).toBeVisible();
    // Ignore Playwright's own `serviceWorkers: 'block'` init hook inside sandboxed iframes
    expect(darkErrors.filter((msg) => !msg.includes("Failed to read the 'serviceWorker'"))).toEqual([]);
    await page.waitForTimeout(200);
    await expect(page).toHaveScreenshot('mcp-task-card-dark.png');

    const lightErrors = await mountHostWithTheme('light');
    const lightFrame = page.frameLocator('#mcp-app-frame');
    await expect(lightFrame.getByTestId('mcp-task-key')).toHaveText('PROJ-101');
    await expect(lightFrame.locator('html')).toHaveAttribute('data-theme', 'light');
    expect(lightErrors.filter((msg) => !msg.includes("Failed to read the 'serviceWorker'"))).toEqual([]);
    await page.waitForTimeout(200);
    await expect(page).toHaveScreenshot('mcp-task-card-light.png');
  });
});

test.describe('README Dashboard Example Screenshot', () => {
  test.use({
    timezoneId: 'UTC',
    locale: 'en-US',
  });

  test('Capture English family dashboard example screenshot (dashboard-example.png)', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.clock.setFixedTime(FAMILY_DASHBOARD_FIXED_TIME);

    await page.request.post('/api/test/reset');

    await page.route('**/api/board*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(FAMILY_BOARD_RESPONSE),
      });
    });

    await page.route('**/api/users', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(FAMILY_USERS),
      });
    });

    await page.route('**/api/account-types', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(FAMILY_ACCOUNT_TYPES),
      });
    });

    await page.route('**/api/gemini/stats', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(FAMILY_GEMINI_STATS),
      });
    });

    await page.route('**/api/test/family-avatars/*', async (route) => {
      const url = new URL(route.request().url());
      const fileName = url.pathname.split('/').pop() || '';
      const filePath = FAMILY_AVATAR_FILES[fileName];
      if (!filePath) {
        await route.fulfill({ status: 404 });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'image/jpeg',
        body: readFixtureImage(filePath),
      });
    });

    await page.route('**/api/issues/*/background*', async (route) => {
      const url = new URL(route.request().url());
      const parts = url.pathname.split('/');
      const issueKey = parts[parts.indexOf('issues') + 1] || '';
      const filePath = FAMILY_ISSUE_BACKGROUNDS[issueKey];
      if (!filePath) {
        await route.fulfill({ status: 204 });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'image/jpeg',
        body: readFixtureImage(filePath),
      });
    });

    await page.goto('/');

    await expect(page.locator('h1')).toHaveText('HOME Board');
    await expect(page.getByText('HOME-412')).toBeVisible();
    await expect(page.getByText('HOME-410')).toBeVisible();
    await expect(page.getByText('Gemini images: 2 / 100')).toBeVisible();

    // Wait for Live WebSocket badge so the screenshot captures the connected state
    await expect(page.getByText('Live WebSocket')).toBeVisible();

    // Deselect default "My" avatar filter if active so all 4 family avatars display uniformly
    const jackFilterBtn = page.getByRole('button', { name: /Filter by Jack/i });
    if ((await jackFilterBtn.getAttribute('aria-pressed')) === 'true') {
      await jackFilterBtn.click();
    }

    // Ensure all fixture task backgrounds & avatars have finished loading
    await page.waitForFunction(() => {
      const imgs = Array.from(document.querySelectorAll('img'));
      const cards = Array.from(document.querySelectorAll('article[data-testid^="issue-card-"]'));
      return (
        imgs.length > 0 &&
        imgs.every((img) => img.complete && img.naturalWidth > 0) &&
        cards.length === 13 &&
        cards.every((card) =>
          (card as HTMLElement).style.backgroundImage.includes('/background')
        )
      );
    });
    await page.waitForTimeout(200);

    await expect(page).toHaveScreenshot('dashboard-example.png', {
      fullPage: true,
    });
  });
});



