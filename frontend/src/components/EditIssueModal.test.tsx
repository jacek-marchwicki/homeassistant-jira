import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { EditIssueModal } from './EditIssueModal.tsx';
import { useBoardStore } from '../store/boardStore.ts';
import { JiraIssue } from '../types/jira.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const testIssue: JiraIssue = {
  id: '101',
  key: 'PROJ-101',
  summary: 'Original Summary',
  description: 'Original detailed description',
  issue_type: 'task',
  priority: 'medium',
  status: { id: 'col-todo', name: 'To Do', category: 'todo' },
  assignee: { accountId: 'usr-1', displayName: 'Jane Doe' },
  story_points: 3,
  due_date: '2026-11-01',
  start_date: '2026-10-01',
  recreate_after: '14 days',
  created_at: '2026-10-01T10:00:00Z',
  updated_at: '2026-10-05T00:00:00Z',
};

describe('EditIssueModal component', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    vi.restoreAllMocks();
    useBoardStore.setState({
      issues: [testIssue],
      columns: [
        { id: 'col-todo', name: 'To Do', category: 'todo', status_ids: ['1'] },
        { id: 'col-inprogress', name: 'In Progress', category: 'inprogress', status_ids: ['2'] },
      ],
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('renders prefilled form fields when open', async () => {
    const handleClose = vi.fn();

    await act(async () => {
      root.render(<EditIssueModal issue={testIssue} isOpen={true} onClose={handleClose} />);
    });

    const summaryInput = container.querySelector('#edit-summary') as HTMLInputElement;
    expect(summaryInput).not.toBeNull();
    expect(summaryInput.value).toBe('Original Summary');

    // Description defaults to Preview mode
    const previewArea = container.querySelector('[data-testid="rich-text-preview"]');
    expect(previewArea).not.toBeNull();
    expect(previewArea?.textContent).toContain('Original detailed description');

    // Switching to Write tab exposes textarea
    const writeTabBtn = container.querySelector('button[aria-label="Write tab"]') as HTMLButtonElement;
    expect(writeTabBtn).not.toBeNull();
    await act(async () => {
      writeTabBtn.click();
    });

    const descriptionInput = container.querySelector('#edit-description') as HTMLTextAreaElement;
    expect(descriptionInput).not.toBeNull();
    expect(descriptionInput.value).toBe('Original detailed description');

    const prioritySelect = container.querySelector('#edit-priority') as HTMLSelectElement;
    expect(prioritySelect.value).toBe('medium');

    const typeSelect = container.querySelector('#edit-type') as HTMLSelectElement;
    expect(typeSelect.value).toBe('task');

    const assigneeInput = container.querySelector('#edit-assignee') as HTMLInputElement;
    expect(assigneeInput.value).toBe('Jane Doe');

    const pointsInput = container.querySelector('#edit-points');
    expect(pointsInput).toBeNull();

    const recreateAfterInput = container.querySelector('#edit-recreate-after') as HTMLInputElement;
    expect(recreateAfterInput).not.toBeNull();
    expect(recreateAfterInput.value).toBe('14 days');

    const jiraLink = container.querySelector('a[data-testid="open-in-jira-link"]') as HTMLAnchorElement;
    expect(jiraLink).not.toBeNull();
    expect(jiraLink.getAttribute('target')).toBe('_blank');
    expect(jiraLink.getAttribute('rel')).toBe('noopener noreferrer');
    expect(jiraLink.getAttribute('href')).toBe('https://jira.example.com/browse/PROJ-101');
    expect(jiraLink.textContent?.trim()).toBe('Open in Jira');

    // Header must show issue key in neutral (non-blue) eyebrow text without Jira external link
    const header = container.querySelector('[data-testid="edit-issue-modal-header"]') as HTMLElement;
    const issueKeyEl = header.querySelector('[data-testid="edit-issue-key"]') as HTMLElement;
    expect(issueKeyEl).not.toBeNull();
    expect(issueKeyEl.textContent).toBe('PROJ-101');
    expect(issueKeyEl.className).not.toContain('text-[var(--jira-primary)]');
    expect(header.contains(jiraLink)).toBe(false);

    const datesContainer = container.querySelector('[data-testid="edit-issue-dates"]');
    expect(datesContainer).not.toBeNull();
    expect(datesContainer?.textContent).toContain('Created:');
    expect(datesContainer?.textContent).toContain('Updated:');

    // Open in Jira button is placed in the form buttons section above dates/comments
    const cloneBtn = container.querySelector('[data-testid="clone-issue-button"]') as HTMLElement;
    const commentsSection = container.querySelector('[data-testid="comments-section"]');
    expect(commentsSection).not.toBeNull();
    expect(cloneBtn.parentElement?.contains(jiraLink)).toBe(true);
    expect(
      Boolean(jiraLink.compareDocumentPosition(datesContainer!) & Node.DOCUMENT_POSITION_FOLLOWING)
    ).toBe(true);
  });

  it('does not have autoFocus on edit-summary input to prevent unwanted keyboard popup on mobile', async () => {
    const focusSpy = vi.spyOn(HTMLInputElement.prototype, 'focus');
    const handleClose = vi.fn();

    await act(async () => {
      root.render(<EditIssueModal issue={testIssue} isOpen={true} onClose={handleClose} />);
    });

    const summaryInput = container.querySelector('#edit-summary') as HTMLInputElement;
    expect(summaryInput).not.toBeNull();
    expect(focusSpy).not.toHaveBeenCalled();
    expect(summaryInput.hasAttribute('autofocus')).toBe(false);
    expect(summaryInput.autofocus).toBe(false);
  });

function setInputValue(element: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, value: string) {
  const prototype =
    element instanceof HTMLInputElement
      ? window.HTMLInputElement.prototype
      : element instanceof HTMLTextAreaElement
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLSelectElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
  if (setter) {
    setter.call(element, value);
  } else {
    element.value = value;
  }
  element.dispatchEvent(new Event('input', { bubbles: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
}

  it('validates that summary is required', async () => {
    const handleClose = vi.fn();

    await act(async () => {
      root.render(<EditIssueModal issue={testIssue} isOpen={true} onClose={handleClose} />);
    });

    const summaryInput = container.querySelector('#edit-summary') as HTMLInputElement;
    const form = container.querySelector('form') as HTMLFormElement;

    await act(async () => {
      setInputValue(summaryInput, '');
    });

    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(container.textContent).toContain('Summary is required.');
    expect(handleClose).not.toHaveBeenCalled();
  });

  it('submits updated values and calls updateIssueOptimistic', async () => {
    const handleClose = vi.fn();
    const updateSpy = vi.spyOn(useBoardStore.getState(), 'updateIssueOptimistic');

    await act(async () => {
      root.render(<EditIssueModal issue={testIssue} isOpen={true} onClose={handleClose} />);
    });

    const summaryInput = container.querySelector('#edit-summary') as HTMLInputElement;
    const prioritySelect = container.querySelector('#edit-priority') as HTMLSelectElement;
    const recreateAfterInput = container.querySelector('#edit-recreate-after') as HTMLInputElement;
    const form = container.querySelector('form') as HTMLFormElement;

    // Switch to write tab to edit description
    const writeTabBtn = container.querySelector('button[aria-label="Write tab"]') as HTMLButtonElement;
    await act(async () => {
      writeTabBtn.click();
    });
    const descriptionInput = container.querySelector('#edit-description') as HTMLTextAreaElement;

    await act(async () => {
      setInputValue(summaryInput, 'Updated Summary via Modal');
      setInputValue(descriptionInput, 'Updated description text');
      setInputValue(prioritySelect, 'highest');
      setInputValue(recreateAfterInput, '30 days');
    });

    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(updateSpy).toHaveBeenCalledWith(
      'PROJ-101',
      expect.objectContaining({
        summary: 'Updated Summary via Modal',
        description: 'Updated description text',
        priority: 'highest',
        recreate_after: '30 days',
      })
    );
    expect(handleClose).toHaveBeenCalledTimes(1);
  });

  it('preserves snake_case assignee account_id from backend payload on submit', async () => {
    const handleClose = vi.fn();
    const updateSpy = vi.spyOn(useBoardStore.getState(), 'updateIssueOptimistic');
    const backendIssue = {
      ...testIssue,
      assignee: {
        account_id: 'usr-snake-42',
        display_name: 'Alex Lead',
      },
    } as unknown as JiraIssue;

    await act(async () => {
      root.render(<EditIssueModal issue={backendIssue} isOpen={true} onClose={handleClose} />);
    });

    const summaryInput = container.querySelector('#edit-summary') as HTMLInputElement;
    const form = container.querySelector('form') as HTMLFormElement;

    await act(async () => {
      setInputValue(summaryInput, 'Edited Snake Case Assignee Task');
    });

    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(updateSpy).toHaveBeenCalledWith(
      'PROJ-101',
      expect.objectContaining({
        assignee_name: 'Alex Lead',
        assignee_account_id: 'usr-snake-42',
      })
    );
  });

  it('allows clicking recreate after hint buttons to populate input', async () => {
    const handleClose = vi.fn();

    await act(async () => {
      root.render(<EditIssueModal issue={testIssue} isOpen={true} onClose={handleClose} />);
    });

    const recreateAfterInput = container.querySelector('#edit-recreate-after') as HTMLInputElement;
    const hint2yBtn = container.querySelector('button[title="Set recreate after to 2y!"]') as HTMLButtonElement;
    expect(hint2yBtn).not.toBeNull();

    await act(async () => {
      hint2yBtn.click();
    });

    expect(recreateAfterInput.value).toBe('2y!');
  });

  it('closes on Close (back arrow) button click, Cancel (X) button click when dirty, and Escape key', async () => {
    const handleClose = vi.fn();

    await act(async () => {
      root.render(<EditIssueModal issue={testIssue} isOpen={true} onClose={handleClose} />);
    });

    // Default pristine state: Close button (back arrow) on the far left, no Cancel button
    const cancelBtnBefore = container.querySelector('button[aria-label="Cancel changes"]');
    expect(cancelBtnBefore).toBeNull();

    const closeBtn = container.querySelector('button[aria-label="Close edit dialog"]') as HTMLButtonElement;
    expect(closeBtn).not.toBeNull();
    const initialCloseBtnClassName = closeBtn.className;
    // Verify it uses ArrowLeft icon
    expect(closeBtn.querySelector('svg.lucide-arrow-left')).not.toBeNull();

    await act(async () => {
      closeBtn.click();
    });
    expect(handleClose).toHaveBeenCalledTimes(1);

    // Escape key closes as well
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(handleClose).toHaveBeenCalledTimes(2);

    // When dirty: Close button is replaced with Cancel (X icon) button on the far left
    const summaryInput = container.querySelector('#edit-summary') as HTMLInputElement;
    await act(async () => {
      setInputValue(summaryInput, 'Modified Summary');
    });

    const closeBtnAfter = container.querySelector('button[aria-label="Close edit dialog"]');
    expect(closeBtnAfter).toBeNull();

    const cancelBtnAfter = container.querySelector('button[aria-label="Cancel changes"]') as HTMLButtonElement;
    expect(cancelBtnAfter).not.toBeNull();
    // Verify it uses X icon
    expect(cancelBtnAfter.querySelector('svg.lucide-x')).not.toBeNull();

    // Verify Cancel button has a red round background to clearly signal a destructive action
    expect(cancelBtnAfter.className).toContain('rounded-full');
    expect(cancelBtnAfter.className).toContain('bg-red-500');
    expect(cancelBtnAfter.className).toContain('text-red');
    expect(cancelBtnAfter.className).not.toBe(initialCloseBtnClassName);

    await act(async () => {
      cancelBtnAfter.click();
    });
    expect(handleClose).toHaveBeenCalledTimes(3);
  });

  it('renders Close/Cancel on the far left and Save on the far right in header', async () => {
    await act(async () => {
      root.render(<EditIssueModal issue={testIssue} isOpen={true} onClose={() => {}} />);
    });

    const header = container.querySelector('[data-testid="edit-issue-modal-header"]');
    expect(header).not.toBeNull();

    const closeButtonInHeader = header?.querySelector('button[aria-label="Close edit dialog"]');
    const title = header?.querySelector('#edit-issue-title');
    const saveButtonInHeader = header?.querySelector('button[type="submit"]');

    expect(closeButtonInHeader).not.toBeNull();
    expect(title).not.toBeNull();
    expect(saveButtonInHeader).not.toBeNull();
    expect(saveButtonInHeader?.textContent).toContain('Save');

    // Close button is on the far left (before title)
    expect(
      Boolean(closeButtonInHeader!.compareDocumentPosition(title!) & Node.DOCUMENT_POSITION_FOLLOWING)
    ).toBe(true);

    // Save button is on the far right (after title)
    expect(
      Boolean(title!.compareDocumentPosition(saveButtonInHeader!) & Node.DOCUMENT_POSITION_FOLLOWING)
    ).toBe(true);

    // Verify there are no bottom action buttons (no Save button outside the header)
    const allSaveButtons = Array.from(container.querySelectorAll('button[type="submit"]')).filter(
      (b) => b.getAttribute('form') === 'edit-issue-form' || b.textContent?.includes('Save')
    );
    expect(allSaveButtons.length).toBe(1);
    expect(header?.contains(allSaveButtons[0])).toBe(true);
  });

  it('orders fields with Assignee right after Description and Issue Type as the last field', async () => {
    await act(async () => {
      root.render(<EditIssueModal issue={testIssue} isOpen={true} onClose={() => {}} />);
    });

    const summaryInput = container.querySelector('#edit-summary');
    const descriptionArea = container.querySelector('[data-testid="rich-text-preview"]') || container.querySelector('#edit-description');
    const assigneeInput = container.querySelector('#edit-assignee');
    const statusSelect = container.querySelector('#edit-status');
    const prioritySelect = container.querySelector('#edit-priority');
    const startDateInput = container.querySelector('#edit-start-date');
    const dueDateInput = container.querySelector('#edit-due-date');
    const recreateAfterInput = container.querySelector('#edit-recreate-after');
    const typeSelect = container.querySelector('#edit-type');

    expect(summaryInput).not.toBeNull();
    expect(descriptionArea).not.toBeNull();
    expect(assigneeInput).not.toBeNull();
    expect(statusSelect).not.toBeNull();
    expect(prioritySelect).not.toBeNull();
    expect(startDateInput).not.toBeNull();
    expect(dueDateInput).not.toBeNull();
    expect(recreateAfterInput).not.toBeNull();
    expect(typeSelect).not.toBeNull();

    // 1. Summary comes before Description
    expect(
      Boolean(summaryInput!.compareDocumentPosition(descriptionArea!) & Node.DOCUMENT_POSITION_FOLLOWING)
    ).toBe(true);

    // 2. Assignee comes right after Description (before Status, Priority, Dates, Recreate, Issue Type)
    expect(
      Boolean(descriptionArea!.compareDocumentPosition(assigneeInput!) & Node.DOCUMENT_POSITION_FOLLOWING)
    ).toBe(true);
    expect(
      Boolean(assigneeInput!.compareDocumentPosition(statusSelect!) & Node.DOCUMENT_POSITION_FOLLOWING)
    ).toBe(true);

    // 3. Issue Type is the last field (after Recreate after)
    expect(
      Boolean(recreateAfterInput!.compareDocumentPosition(typeSelect!) & Node.DOCUMENT_POSITION_FOLLOWING)
    ).toBe(true);
  });

  it('applies full-screen styling on mobile viewports and dialog styling on desktop', async () => {
    const handleClose = vi.fn();

    await act(async () => {
      root.render(<EditIssueModal issue={testIssue} isOpen={true} onClose={handleClose} />);
    });

    const modalDialog = container.querySelector('div[role="dialog"]') as HTMLDivElement;
    expect(modalDialog).not.toBeNull();
    expect(modalDialog.className).toContain('fixed inset-0');
    expect(modalDialog.className).toContain('sm:items-center');
    expect(modalDialog.className).toContain('sm:justify-center');
    expect(modalDialog.className).toContain('sm:p-4');

    const dialogBox = modalDialog.querySelector(':scope > div') as HTMLDivElement;
    expect(dialogBox).not.toBeNull();
    expect(dialogBox.className).toContain('w-full');
    expect(dialogBox.className).toContain('h-full');
    expect(dialogBox.className).toContain('sm:h-auto');
    expect(dialogBox.className).toContain('sm:max-h-[90vh]');
    expect(dialogBox.className).toContain('sm:max-w-lg');
    expect(dialogBox.className).toContain('rounded-none');
    expect(dialogBox.className).toContain('sm:rounded-xl');
    expect(dialogBox.className).toContain('border-0');
    expect(dialogBox.className).toContain('sm:border');
    expect(dialogBox.className).toContain('shadow-none');
    expect(dialogBox.className).toContain('sm:shadow-2xl');
    expect(dialogBox.className).toContain('flex');
    expect(dialogBox.className).toContain('flex-col');
    expect(dialogBox.className).toContain('overflow-hidden');
  });

  it('keeps header fixed/sticky at the top with title and top buttons when modal content scrolls', async () => {
    const handleClose = vi.fn();

    await act(async () => {
      root.render(<EditIssueModal issue={testIssue} isOpen={true} onClose={handleClose} />);
    });

    const modalDialog = container.querySelector('div[role="dialog"]') as HTMLDivElement;
    const dialogBox = modalDialog.querySelector(':scope > div') as HTMLDivElement;
    expect(dialogBox).not.toBeNull();
    expect(dialogBox.className).toContain('flex');
    expect(dialogBox.className).toContain('flex-col');
    expect(dialogBox.className).toContain('overflow-hidden');

    const header = container.querySelector('[data-testid="edit-issue-modal-header"]') as HTMLElement;
    expect(header).not.toBeNull();
    expect(header.className).toContain('shrink-0');
    expect(header.className).toContain('sticky');
    expect(header.className).toContain('top-0');
    expect(header.className).toContain('z-10');
    expect(header.className).toContain('bg-[var(--jira-surface)]');

    const title = header.querySelector('#edit-issue-title');
    const closeBtn = header.querySelector('button[aria-label="Close edit dialog"]');
    const saveBtn = header.querySelector('button[form="edit-issue-form"]');
    expect(title).not.toBeNull();
    expect(closeBtn).not.toBeNull();
    expect(saveBtn).not.toBeNull();

    const content = container.querySelector('[data-testid="edit-issue-modal-content"]') as HTMLElement;
    expect(content).not.toBeNull();
    expect(content.className).toContain('flex-1');
    expect(content.className).toContain('overflow-y-auto');
    expect(content.contains(header)).toBe(false);
  });

  it('allows updating and clearing start date and due date via DatePicker', async () => {
    const handleClose = vi.fn();
    const updateSpy = vi.spyOn(useBoardStore.getState(), 'updateIssueOptimistic');

    await act(async () => {
      root.render(<EditIssueModal issue={testIssue} isOpen={true} onClose={handleClose} />);
    });

    const startDateInput = container.querySelector('#edit-start-date') as HTMLInputElement;
    const dueDateInput = container.querySelector('#edit-due-date') as HTMLInputElement;
    expect(startDateInput.value).toBe('2026-10-01');
    expect(dueDateInput.value).toBe('2026-11-01');

    // Clear start date manually using clear button
    const startDateWrapper = startDateInput.closest('div.relative') as HTMLElement;
    const clearStartBtn = startDateWrapper.querySelector('button[aria-label="Clear date"]') as HTMLButtonElement;
    expect(clearStartBtn).not.toBeNull();
    await act(async () => {
      clearStartBtn.click();
    });
    expect(startDateInput.value).toBe('');

    // Update due date manually
    await act(async () => {
      setInputValue(dueDateInput, '2026-12-31');
    });
    expect(dueDateInput.value).toBe('2026-12-31');

    // Submit form
    const form = container.querySelector('form') as HTMLFormElement;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(updateSpy).toHaveBeenCalledWith(
      'PROJ-101',
      expect.objectContaining({
        start_date: null,
        due_date: '2026-12-31',
      })
    );
  });

  it('allows quick-selecting Tomorrow for Start Date and Due Date via DatePicker', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 9, 5, 10, 0, 0)); // 2026-10-05
    try {
      const handleClose = vi.fn();
      const updateSpy = vi.spyOn(useBoardStore.getState(), 'updateIssueOptimistic');

      await act(async () => {
        root.render(<EditIssueModal issue={testIssue} isOpen={true} onClose={handleClose} />);
      });

      const startDateInput = container.querySelector('#edit-start-date') as HTMLInputElement;
      const dueDateInput = container.querySelector('#edit-due-date') as HTMLInputElement;

      // Select Tomorrow for Start Date
      const startWrapper = startDateInput.closest('div.relative') as HTMLElement;
      const startCalBtn = startWrapper.querySelector('button[aria-label="Open calendar"]') as HTMLButtonElement;
      await act(async () => {
        startCalBtn.click();
      });

      const startTomorrowBtn = document.body.querySelector('button[data-testid="date-picker-tomorrow"]') as HTMLButtonElement;
      expect(startTomorrowBtn).not.toBeNull();
      await act(async () => {
        startTomorrowBtn.click();
      });
      expect(startDateInput.value).toBe('2026-10-06');

      // Select Tomorrow for Due Date
      const dueWrapper = dueDateInput.closest('div.relative') as HTMLElement;
      const dueCalBtn = dueWrapper.querySelector('button[aria-label="Open calendar"]') as HTMLButtonElement;
      await act(async () => {
        dueCalBtn.click();
      });

      const dueTomorrowBtn = document.body.querySelector('button[data-testid="date-picker-tomorrow"]') as HTMLButtonElement;
      expect(dueTomorrowBtn).not.toBeNull();
      await act(async () => {
        dueTomorrowBtn.click();
      });
      expect(dueDateInput.value).toBe('2026-10-06');

      // Form should be marked dirty (cancel X button shown)
      expect(container.querySelector('button[aria-label="Cancel changes"]')).not.toBeNull();

      // Submit form
      const form = container.querySelector('form') as HTMLFormElement;
      await act(async () => {
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });

      expect(updateSpy).toHaveBeenCalledWith(
        'PROJ-101',
        expect.objectContaining({
          start_date: '2026-10-06',
          due_date: '2026-10-06',
        })
      );
      expect(handleClose).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('renders modal header with background banner when task background is available', async () => {
    let triggerOnload: (() => void) | null = null;
    const MockImg = class {
      set onload(cb: () => void) {
        triggerOnload = cb;
      }
      set onerror(_cb: () => void) {}
      set src(_val: string) {}
    } as unknown as typeof Image;
    window.Image = MockImg;
    globalThis.Image = MockImg;

    await act(async () => {
      root.render(<EditIssueModal issue={testIssue} isOpen={true} onClose={() => {}} />);
    });

    await act(async () => {
      triggerOnload?.();
    });

    const header = container.querySelector('[data-testid="edit-issue-modal-header"]') as HTMLElement;
    expect(header).not.toBeNull();
    expect(header.style.backgroundImage).toContain('/api/issues/PROJ-101/background');
    expect(header.style.backgroundImage).toContain('linear-gradient');
  });

  it('renders a Clone task button at the bottom of the form and triggers openCreateModal on click', async () => {
    const openCreateModalSpy = vi.fn();
    useBoardStore.setState({
      openCreateModal: openCreateModalSpy,
    });

    await act(async () => {
      root.render(<EditIssueModal issue={testIssue} isOpen={true} onClose={() => {}} />);
    });

    const cloneBtn = container.querySelector('[data-testid="clone-issue-button"]') as HTMLButtonElement;
    expect(cloneBtn).not.toBeNull();
    expect(cloneBtn.textContent).toContain('Clone task');

    // Click the clone button
    await act(async () => {
      cloneBtn.click();
    });

    expect(openCreateModalSpy).toHaveBeenCalledTimes(1);
    expect(openCreateModalSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        summary: 'Original Summary',
        description: 'Original detailed description',
        issue_type: 'task',
        priority: 'medium',
        status_name: 'To Do',
        assignee_name: 'Jane Doe',
        assignee_account_id: 'usr-1',
        due_date: '2026-11-01',
        start_date: '2026-10-01',
        recreate_after: '14 days',
      })
    );
  });

  it('passes modified form values to openCreateModal when fields were edited before cloning', async () => {
    const openCreateModalSpy = vi.fn();
    useBoardStore.setState({
      openCreateModal: openCreateModalSpy,
    });

    await act(async () => {
      root.render(<EditIssueModal issue={testIssue} isOpen={true} onClose={() => {}} />);
    });

    const summaryInput = container.querySelector('#edit-summary') as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
      setter?.call(summaryInput, 'Modified Cloned Title');
      summaryInput.dispatchEvent(new Event('input', { bubbles: true }));
      summaryInput.dispatchEvent(new Event('change', { bubbles: true }));
    });

    const cloneBtn = container.querySelector('[data-testid="clone-issue-button"]') as HTMLButtonElement;
    await act(async () => {
      cloneBtn.click();
    });

    expect(openCreateModalSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        summary: 'Modified Cloned Title',
      })
    );
  });

  it('renders linked issues section right above Created/Updated dates section and allows clicking linked issue', async () => {
    const linkedIssue: JiraIssue = {
      id: '102',
      key: 'PROJ-102',
      summary: 'Second linked issue',
      issue_type: 'bug',
      priority: 'high',
      status: { id: 'col-inprogress', name: 'In Progress', category: 'inprogress' },
      updated_at: '2026-10-05T00:00:00Z',
    };

    const issueWithLinks: JiraIssue = {
      ...testIssue,
      issue_links: [
        {
          id: 'link-101-102',
          relationship: 'blocks',
          direction: 'outward',
          issue: {
            id: '102',
            key: 'PROJ-102',
            summary: 'Second linked issue',
            issue_type: 'bug',
            priority: 'high',
            status: { id: 'col-inprogress', name: 'In Progress', category: 'inprogress' },
            url: 'https://jira.example.com/browse/PROJ-102',
          },
        },
      ],
    };

    const setEditingIssueSpy = vi.fn();
    useBoardStore.setState({
      issues: [issueWithLinks, linkedIssue],
      setEditingIssue: setEditingIssueSpy,
    });

    await act(async () => {
      root.render(<EditIssueModal issue={issueWithLinks} isOpen={true} onClose={() => {}} />);
    });

    const linkedSection = container.querySelector('[data-testid="linked-issues-section"]');
    const datesSection = container.querySelector('[data-testid="edit-issue-dates"]');

    expect(linkedSection).not.toBeNull();
    expect(datesSection).not.toBeNull();

    // Verify ordering: linked issues section appears right above dates section
    if (linkedSection && datesSection) {
      expect(
        linkedSection.compareDocumentPosition(datesSection) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    }

    // Verify clicking linked issue opens that issue
    const linkedItem = container.querySelector('[data-testid="linked-issue-PROJ-102"]') as HTMLElement;
    expect(linkedItem).not.toBeNull();

    await act(async () => {
      linkedItem.click();
    });

    expect(setEditingIssueSpy).toHaveBeenCalledWith(
      expect.objectContaining({ key: 'PROJ-102' })
    );
  });

  it('renders a red circular background on destructive cancel "x" button when form is modified', async () => {
    await act(async () => {
      root.render(<EditIssueModal issue={testIssue} isOpen={true} onClose={() => {}} />);
    });

    const summaryInput = container.querySelector('#edit-summary') as HTMLInputElement;
    await act(async () => {
      setInputValue(summaryInput, 'Changed task title');
    });

    const cancelBtn = container.querySelector('button[aria-label="Cancel changes"]') as HTMLButtonElement;
    expect(cancelBtn).not.toBeNull();
    expect(cancelBtn.className).toContain('rounded-full');
    expect(cancelBtn.className).toContain('bg-red-500');
    expect(cancelBtn.className).toContain('text-red');
  });

  it('renders a red Delete task button right after Clone task button', async () => {
    await act(async () => {
      root.render(<EditIssueModal issue={testIssue} isOpen={true} onClose={() => {}} />);
    });

    const cloneBtn = container.querySelector('[data-testid="clone-issue-button"]') as HTMLButtonElement;
    expect(cloneBtn).not.toBeNull();

    const deleteBtn = container.querySelector('[data-testid="delete-issue-button"]') as HTMLButtonElement;
    expect(deleteBtn).not.toBeNull();
    expect(deleteBtn.textContent).toContain('Delete task');

    // Placed right after Clone task
    expect(cloneBtn.nextElementSibling).toBe(deleteBtn);

    // Styled in red
    expect(deleteBtn.className).toMatch(/red/);
  });

  it('shows confirmation when Delete task is clicked, and cancels without deleting', async () => {
    const deleteSpy = vi.fn();
    const onCloseSpy = vi.fn();
    useBoardStore.setState({
      deleteIssueOptimistic: deleteSpy,
    });

    await act(async () => {
      root.render(<EditIssueModal issue={testIssue} isOpen={true} onClose={onCloseSpy} />);
    });

    const deleteBtn = container.querySelector('[data-testid="delete-issue-button"]') as HTMLButtonElement;
    await act(async () => {
      deleteBtn.click();
    });

    // Confirmation dialog/buttons must be shown
    const confirmBtn = container.querySelector('[data-testid="confirm-delete-button"]') as HTMLButtonElement;
    const cancelBtn = container.querySelector('[data-testid="cancel-delete-button"]') as HTMLButtonElement;
    expect(confirmBtn).not.toBeNull();
    expect(cancelBtn).not.toBeNull();
    expect(deleteSpy).not.toHaveBeenCalled();

    // Click cancel
    await act(async () => {
      cancelBtn.click();
    });

    // Confirmation dismissed, delete still not called, modal remains open
    expect(container.querySelector('[data-testid="confirm-delete-button"]')).toBeNull();
    expect(deleteSpy).not.toHaveBeenCalled();
    expect(onCloseSpy).not.toHaveBeenCalled();
  });

  it('calls deleteIssueOptimistic and onClose when deletion is confirmed', async () => {
    const deleteSpy = vi.fn().mockResolvedValue(undefined);
    const onCloseSpy = vi.fn();
    useBoardStore.setState({
      deleteIssueOptimistic: deleteSpy,
    });

    await act(async () => {
      root.render(<EditIssueModal issue={testIssue} isOpen={true} onClose={onCloseSpy} />);
    });

    const deleteBtn = container.querySelector('[data-testid="delete-issue-button"]') as HTMLButtonElement;
    await act(async () => {
      deleteBtn.click();
    });

    const confirmBtn = container.querySelector('[data-testid="confirm-delete-button"]') as HTMLButtonElement;
    await act(async () => {
      confirmBtn.click();
    });

    expect(deleteSpy).toHaveBeenCalledWith('PROJ-101');
    expect(onCloseSpy).toHaveBeenCalled();
  });

  it('applies safe-area insets on mobile for status bar and navigation buttons', async () => {
    await act(async () => {
      root.render(<EditIssueModal issue={testIssue} isOpen={true} onClose={() => {}} />);
    });

    const header = container.querySelector('[data-testid="edit-issue-modal-header"]');
    expect(header).not.toBeNull();
    expect(header?.className).toContain('pt-[calc(1rem+env(safe-area-inset-top,0px))]');

    const content = container.querySelector('[data-testid="edit-issue-modal-content"]');
    expect(content).not.toBeNull();
    expect(content?.className).toContain('pb-[calc(2rem+env(safe-area-inset-bottom,0px))]');
  });

  it('dynamically sizes modal height to visualViewport on mobile when keyboard opens', async () => {
    const originalInnerWidth = window.innerWidth;
    const originalInnerHeight = window.innerHeight;
    const originalVisualViewport = window.visualViewport;

    Object.defineProperty(window, 'innerWidth', { value: 375, writable: true });
    Object.defineProperty(window, 'innerHeight', { value: 667, writable: true });

    let resizeCallback: (() => void) | null = null;
    const mockVisualViewport = {
      height: 667,
      width: 375,
      offsetTop: 0,
      pageTop: 0,
      addEventListener: vi.fn((event: string, cb: () => void) => {
        if (event === 'resize') resizeCallback = cb;
      }),
      removeEventListener: vi.fn(),
    };
    Object.defineProperty(window, 'visualViewport', { value: mockVisualViewport, writable: true });

    try {
      await act(async () => {
        root.render(<EditIssueModal issue={testIssue} isOpen={true} onClose={() => {}} />);
      });

      const outerWrapper = container.querySelector('[role="dialog"]') as HTMLElement;
      expect(outerWrapper).not.toBeNull();
      expect(outerWrapper.style.height).toBe('667px');

      const dialogBox = container.querySelector('[role="dialog"] > div') as HTMLElement;
      expect(dialogBox).not.toBeNull();
      expect(dialogBox.style.height).toBe('667px');

      // Simulate keyboard opening (height shrinks to 350px)
      mockVisualViewport.height = 350;
      await act(async () => {
        resizeCallback?.();
      });

      expect(outerWrapper.style.height).toBe('350px');
      expect(dialogBox.style.height).toBe('350px');
      expect(dialogBox.style.maxHeight).toBe('350px');
    } finally {
      Object.defineProperty(window, 'innerWidth', { value: originalInnerWidth, writable: true });
      Object.defineProperty(window, 'innerHeight', { value: originalInnerHeight, writable: true });
      Object.defineProperty(window, 'visualViewport', { value: originalVisualViewport, writable: true });
    }
  });

  describe('Direct Task URL Loading, Not Found, Error, and Recovery States', () => {
    it('renders loading state within task details view while initial data sync is in progress', async () => {
      useBoardStore.setState({
        routeTaskKey: 'HOME-15483',
        routeTaskStatus: 'loading',
      });

      await act(async () => {
        root.render(
          <EditIssueModal
            issue={null}
            taskKey="HOME-15483"
            isOpen={true}
            onClose={vi.fn()}
          />
        );
      });

      const loadingView = container.querySelector('[data-testid="task-sync-loading"]');
      expect(loadingView).not.toBeNull();
      expect(container.textContent).toContain('HOME-15483');
      expect(container.textContent).toMatch(/loading task|syncing/i);
    });

    it('renders Task Not Found message when sync completes but task is missing', async () => {
      const handleClose = vi.fn();
      useBoardStore.setState({
        routeTaskKey: 'HOME-15483',
        routeTaskStatus: 'not_found',
      });

      await act(async () => {
        root.render(
          <EditIssueModal
            issue={null}
            taskKey="HOME-15483"
            isOpen={true}
            onClose={handleClose}
          />
        );
      });

      const notFoundView = container.querySelector('[data-testid="task-not-found"]');
      expect(notFoundView).not.toBeNull();
      expect(container.textContent).toContain('Task Not Found');
      expect(container.textContent).toContain('HOME-15483');

      // Click "Back to board"
      const backBtn = container.querySelector('button[data-testid="back-to-board-button"]') ||
        Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Back to board'));
      expect(backBtn).not.toBeNull();

      await act(async () => {
        backBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      expect(handleClose).toHaveBeenCalledTimes(1);
    });

    it('renders Sync Error state with retry button when sync cannot be completed', async () => {
      const loadBoardSpy = vi.fn().mockResolvedValue(undefined);
      useBoardStore.setState({
        routeTaskKey: 'HOME-15483',
        routeTaskStatus: 'error',
        routeTaskError: 'Unable to connect to Jira backend server.',
        loadBoard: loadBoardSpy,
      });

      await act(async () => {
        root.render(
          <EditIssueModal
            issue={null}
            taskKey="HOME-15483"
            isOpen={true}
            onClose={vi.fn()}
          />
        );
      });

      const errorView = container.querySelector('[data-testid="task-sync-error"]');
      expect(errorView).not.toBeNull();
      expect(container.textContent).toMatch(/sync error|sync could not/i);
      expect(container.textContent).toContain('Unable to connect to Jira backend server.');

      const retryBtn = container.querySelector('button[data-testid="retry-sync-button"]') ||
        Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.includes('Retry'));
      expect(retryBtn).not.toBeNull();

      await act(async () => {
        retryBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      expect(loadBoardSpy).toHaveBeenCalledTimes(1);
    });

    it('automatically transitions from loading state to full task view when issue is loaded', async () => {
      useBoardStore.setState({
        routeTaskKey: 'HOME-15483',
        routeTaskStatus: 'loading',
      });

      await act(async () => {
        root.render(
          <EditIssueModal
            issue={null}
            taskKey="HOME-15483"
            isOpen={true}
            onClose={vi.fn()}
          />
        );
      });

      expect(container.querySelector('[data-testid="task-sync-loading"]')).not.toBeNull();

      // Issue becomes available (sync complete or recovery)
      const syncedIssue: JiraIssue = {
        id: '15483',
        key: 'HOME-15483',
        summary: 'Newly synced task from Jira',
        priority: 'high',
        issue_type: 'task',
        status: { id: 'col-todo', name: 'To Do', category: 'todo' },
      };

      await act(async () => {
        root.render(
          <EditIssueModal
            issue={syncedIssue}
            taskKey="HOME-15483"
            isOpen={true}
            onClose={vi.fn()}
          />
        );
      });

      expect(container.querySelector('[data-testid="task-sync-loading"]')).toBeNull();
      const summaryInput = container.querySelector('#edit-summary') as HTMLInputElement;
      expect(summaryInput?.value).toBe('Newly synced task from Jira');
      expect(container.textContent).toContain('HOME-15483');
    });
  });

  it('fetches per-issue available transitions and submits real Jira status_id and transition_id', async () => {
    const updateSpy = vi.fn();
    useBoardStore.setState({
      updateIssueOptimistic: updateSpy,
    });

    const originalFetch = global.fetch;
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [
        {
          id: '31',
          name: 'Zakończ',
          to_status: { id: '10050', name: 'Gotowe', category: 'done' },
        },
      ],
    });

    try {
      await act(async () => {
        root.render(<EditIssueModal issue={testIssue} isOpen={true} onClose={() => {}} />);
      });
      await act(async () => {
        await Promise.resolve();
      });

      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/issues/PROJ-101/transitions'),
        expect.anything()
      );

      const statusSelect = container.querySelector('#edit-status') as HTMLSelectElement;
      expect(statusSelect).not.toBeNull();
      const optionValues = Array.from(statusSelect.options).map((o) => o.value);
      expect(optionValues).toContain('Gotowe');

      await act(async () => {
        statusSelect.value = 'Gotowe';
        statusSelect.dispatchEvent(new Event('change', { bubbles: true }));
      });

      const form = container.querySelector('form') as HTMLFormElement;
      await act(async () => {
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      });

      expect(updateSpy).toHaveBeenCalledWith(
        'PROJ-101',
        expect.objectContaining({
          status_id: '10050',
          status_name: 'Gotowe',
          status_category: 'done',
          transition_id: '31',
        })
      );
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('renders plain-text URLs in Description Preview as clickable links', async () => {
    const issueWithPlainLink: JiraIssue = {
      ...testIssue,
      description: 'Details at https://home-assistant.io/docs/ and [Manual](https://example.com)',
    };

    await act(async () => {
      root.render(<EditIssueModal issue={issueWithPlainLink} isOpen={true} onClose={vi.fn()} />);
    });

    const preview = container.querySelector('[data-testid="rich-text-preview"]');
    expect(preview).not.toBeNull();
    const links = Array.from(preview!.querySelectorAll('a'));
    expect(links.length).toBe(2);
    expect(links[0].getAttribute('href')).toBe('https://home-assistant.io/docs/');
    expect(links[0].getAttribute('target')).toBe('_blank');
    expect(links[0].getAttribute('rel')).toBe('noopener noreferrer');
    expect(links[1].getAttribute('href')).toBe('https://example.com');
    expect(links[1].textContent).toBe('Manual');
  });

  it('provides a quick Copy task link button in the header that copies the Home Tasks Manager task URL (not Jira URL) and works offline', async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    const originalClipboard = navigator.clipboard;
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: writeTextMock },
      configurable: true,
      writable: true,
    });
    window.history.replaceState(null, '', '/board');
    const outboxBefore = useBoardStore.getState().offlineOutbox.length;

    try {
      await act(async () => {
        root.render(<EditIssueModal issue={testIssue} isOpen={true} onClose={vi.fn()} />);
      });

      const header = container.querySelector('[data-testid="edit-issue-modal-header"]') as HTMLElement;
      const copyBtn = header.querySelector('[data-testid="copy-task-link-button"]') as HTMLButtonElement;
      const saveBtn = header.querySelector('button[type="submit"]') as HTMLButtonElement;
      expect(copyBtn).not.toBeNull();
      expect(saveBtn).not.toBeNull();
      expect(copyBtn.getAttribute('aria-label')).toBe('Copy task link');
      expect(copyBtn.textContent).toContain('Copy link');
      // Copy link button and Save button share matching h-9 height on the right side
      expect(copyBtn.className).toContain('h-9');
      expect(saveBtn.className).toContain('h-9');
      expect(
        Boolean(copyBtn.compareDocumentPosition(saveBtn) & Node.DOCUMENT_POSITION_FOLLOWING)
      ).toBe(true);

      await act(async () => {
        copyBtn.click();
      });

      expect(writeTextMock).toHaveBeenCalledTimes(1);
      expect(writeTextMock).toHaveBeenCalledWith(`${window.location.origin}/task/PROJ-101`);
      expect(writeTextMock).not.toHaveBeenCalledWith(expect.stringContaining('jira.example.com'));

      // Copied feedback state
      expect(copyBtn.getAttribute('aria-label')).toBe('Task link copied');
      expect(copyBtn.getAttribute('data-copied')).toBe('true');

      // Offline safety: copying a link does not mutate offlineOutbox
      expect(useBoardStore.getState().offlineOutbox.length).toBe(outboxBefore);
    } finally {
      Object.defineProperty(navigator, 'clipboard', {
        value: originalClipboard,
        configurable: true,
        writable: true,
      });
    }
  });

  it('renders Open in Jira button in the secondary buttons section even when created_at and updated_at are absent', async () => {
    const issueWithoutDates: JiraIssue = {
      ...testIssue,
      created_at: undefined,
      updated_at: undefined,
    };

    await act(async () => {
      root.render(<EditIssueModal issue={issueWithoutDates} isOpen={true} onClose={vi.fn()} />);
    });

    const header = container.querySelector('[data-testid="edit-issue-modal-header"]') as HTMLElement;
    const cloneBtn = container.querySelector('[data-testid="clone-issue-button"]') as HTMLElement;
    const deleteBtn = container.querySelector('[data-testid="delete-issue-button"]') as HTMLElement;
    const jiraLink = container.querySelector('a[data-testid="open-in-jira-link"]') as HTMLAnchorElement;

    expect(jiraLink).not.toBeNull();
    expect(jiraLink.textContent?.trim()).toBe('Open in Jira');
    expect(header.contains(jiraLink)).toBe(false);
    expect(cloneBtn.parentElement?.contains(jiraLink)).toBe(true);
    expect(deleteBtn.nextElementSibling).toBe(jiraLink);
    expect(jiraLink.getAttribute('href')).toBe('https://jira.example.com/browse/PROJ-101');
  });

  it('applies deterministic min-w-[128px] and min-h-[44px] to the Open in Jira link to prevent cross-OS width drift', async () => {
    await act(async () => {
      root.render(<EditIssueModal issue={testIssue} isOpen={true} onClose={vi.fn()} />);
    });

    const jiraLink = container.querySelector('a[data-testid="open-in-jira-link"]') as HTMLAnchorElement;
    expect(jiraLink).not.toBeNull();
    expect(jiraLink.className).toContain('inline-flex');
    expect(jiraLink.className).toContain('items-center');
    expect(jiraLink.className).toContain('justify-center');
    expect(jiraLink.className).toContain('min-w-[128px]');
    expect(jiraLink.className).toContain('min-h-[44px]');
  });
});


