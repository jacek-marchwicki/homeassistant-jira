import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { TaskCardApp, type McpTaskPayload } from './TaskCardApp.tsx';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeSamplePayload(overrides: Partial<McpTaskPayload> = {}): McpTaskPayload {
  return {
    key: 'HOME-42',
    summary: 'Clean the garage',
    description: 'Sweep the floor and organize tools',
    url: 'https://tasks.example.com/task/HOME-42',
    task_url: 'https://tasks.example.com/task/HOME-42',
    dashboard_url: 'https://tasks.example.com/task/HOME-42',
    status: { name: 'Ready', category: 'todo' },
    status_name: 'Ready',
    status_category: 'todo',
    priority: 'high',
    issue_type: 'task',
    assignee: 'Jacek Marchwicki',
    assignee_account_id: 'acc-jacek',
    start_date: '2026-12-29',
    due_date: '2026-12-30',
    recreate_after: '1w',
    available_users: [
      { display_name: 'Jacek Marchwicki', account_id: 'acc-jacek', account_type: 'parent' },
      { display_name: 'Alex Lead', account_id: 'acc-alex', account_type: 'parent' },
    ],
    available_statuses: [
      { id: '1', name: 'Ready', category: 'todo' },
      { id: '2', name: 'In Progress', category: 'inprogress' },
      { id: '3', name: 'Done', category: 'done' },
    ],
    comments: [
      {
        id: 'c-1',
        author: { display_name: 'Alex Lead', account_id: 'acc-alex' },
        body: 'Broom is in the shed',
        created: '2026-12-28T20:00:00Z',
      },
    ],
    ...overrides,
  };
}

function setInputValue(input: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const proto =
    input instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('TaskCardApp', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    document.documentElement.removeAttribute('data-theme');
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

  it('renders a waiting state before tool result arrives', async () => {
    await act(async () => {
      root.render(<TaskCardApp taskPayload={null} onCallTool={vi.fn()} />);
    });

    expect(container.querySelector('[data-testid="mcp-task-loading"]')).not.toBeNull();
  });

  it('renders the familiar task preview and inline adjustment fields from tool result', async () => {
    const payload = makeSamplePayload();
    await act(async () => {
      root.render(<TaskCardApp taskPayload={payload} onCallTool={vi.fn()} />);
    });

    expect(container.querySelector('[data-testid="mcp-task-key"]')?.textContent).toBe('HOME-42');
    const summaryInput = container.querySelector('#mcp-edit-summary') as HTMLInputElement;
    expect(summaryInput.value).toBe('Clean the garage');
    const preview = container.querySelector('[data-testid="mcp-task-preview-card"]');
    expect(preview?.textContent).toContain('Clean the garage');
    expect(preview?.textContent).toContain('1w');
    expect(container.textContent).toContain('Broom is in the shed');
  });

  it('applies optimistic update and calls home_tasks_edit_task + updateModelContext on Save', async () => {
    const initial = makeSamplePayload();
    const updated = makeSamplePayload({
      summary: 'Clean the garage & shed',
      priority: 'medium',
      recreate_after: '2w',
    });

    let resolveSave!: (value: { isError: boolean; structuredContent: McpTaskPayload }) => void;
    const savePromise = new Promise<{ isError: boolean; structuredContent: McpTaskPayload }>(
      (resolve) => {
        resolveSave = resolve;
      }
    );

    const onCallTool = vi.fn().mockReturnValue(savePromise);
    const onUpdateModelContext = vi.fn().mockResolvedValue(undefined);

    await act(async () => {
      root.render(
        <TaskCardApp
          taskPayload={initial}
          onCallTool={onCallTool}
          onUpdateModelContext={onUpdateModelContext}
        />
      );
    });

    const summaryInput = container.querySelector('#mcp-edit-summary') as HTMLInputElement;
    const recreateInput = container.querySelector('#mcp-edit-recreate-after') as HTMLInputElement;
    await act(async () => {
      setInputValue(summaryInput, 'Clean the garage & shed');
      setInputValue(recreateInput, '2w');
    });

    const saveBtn = container.querySelector('[data-testid="mcp-task-save-btn"]') as HTMLButtonElement;
    await act(async () => {
      saveBtn.click();
    });

    // Optimistic preview updates immediately before async tool call resolves
    expect(container.querySelector('[data-testid="mcp-task-preview-card"]')?.textContent).toContain(
      'Clean the garage & shed'
    );
    expect(onCallTool).toHaveBeenCalledWith(
      'home_tasks_edit_task',
      expect.objectContaining({
        task_key: 'HOME-42',
        summary: 'Clean the garage & shed',
        recreate_after: '2w',
      })
    );

    await act(async () => {
      resolveSave({ isError: false, structuredContent: updated });
      await Promise.resolve();
    });

    expect(onUpdateModelContext).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-testid="mcp-task-saved-badge"]')).not.toBeNull();
  });

  it('rolls back optimistic preview and shows error when save fails', async () => {
    const initial = makeSamplePayload();
    const onCallTool = vi.fn().mockResolvedValue({
      isError: true,
      content: [{ type: 'text', text: 'Error: Jira rejected priority' }],
    });

    await act(async () => {
      root.render(<TaskCardApp taskPayload={initial} onCallTool={onCallTool} />);
    });

    const summaryInput = container.querySelector('#mcp-edit-summary') as HTMLInputElement;
    await act(async () => {
      setInputValue(summaryInput, 'Broken Edit');
    });

    const saveBtn = container.querySelector('[data-testid="mcp-task-save-btn"]') as HTMLButtonElement;
    await act(async () => {
      saveBtn.click();
    });

    const errorEl = container.querySelector('[data-testid="mcp-task-error"]');
    expect(errorEl?.textContent).toContain('Jira rejected priority');
    expect(container.querySelector('[data-testid="mcp-task-preview-card"]')?.textContent).toContain(
      'Clean the garage'
    );
  });

  it('supports one-tap Mark Done transition and displays recreated recurring task', async () => {
    const initial = makeSamplePayload();
    const donePayload = makeSamplePayload({
      status: { name: 'Done', category: 'done' },
      status_name: 'Done',
      status_category: 'done',
      recreated_task: makeSamplePayload({
        key: 'HOME-43',
        summary: 'Clean the garage',
        status: { name: 'Ready', category: 'todo' },
        status_name: 'Ready',
        status_category: 'todo',
      }),
    });

    const onCallTool = vi.fn().mockResolvedValue({
      isError: false,
      structuredContent: donePayload,
    });

    await act(async () => {
      root.render(<TaskCardApp taskPayload={initial} onCallTool={onCallTool} />);
    });

    const doneBtn = container.querySelector('[data-testid="mcp-mark-done-btn"]') as HTMLButtonElement;
    await act(async () => {
      doneBtn.click();
    });

    expect(onCallTool).toHaveBeenCalledWith('home_tasks_transition_task', {
      task_key: 'HOME-42',
      target_category: 'done',
    });
    expect(
      container.querySelector('[data-testid="mcp-recreated-task-banner"]')?.textContent
    ).toContain('HOME-43');
  });

  it('submits a new comment via home_tasks_add_comment', async () => {
    const initial = makeSamplePayload();
    const afterComment = makeSamplePayload({
      comments: [
        ...(initial.comments || []),
        {
          id: 'c-2',
          author: { display_name: 'Jacek Marchwicki', account_id: 'acc-jacek' },
          body: 'Done sweeping!',
          created: '2026-12-28T21:00:00Z',
        },
      ],
    });

    const onCallTool = vi.fn().mockResolvedValue({
      isError: false,
      structuredContent: afterComment,
    });

    await act(async () => {
      root.render(<TaskCardApp taskPayload={initial} onCallTool={onCallTool} />);
    });

    const commentInput = container.querySelector(
      '[data-testid="mcp-add-comment-input"]'
    ) as HTMLTextAreaElement;
    await act(async () => {
      setInputValue(commentInput, 'Done sweeping!');
    });

    const submitBtn = container.querySelector(
      '[data-testid="mcp-add-comment-submit"]'
    ) as HTMLButtonElement;
    await act(async () => {
      submitBtn.click();
    });

    expect(onCallTool).toHaveBeenCalledWith('home_tasks_add_comment', {
      task_key: 'HOME-42',
      body: 'Done sweeping!',
    });
    expect(container.textContent).toContain('Done sweeping!');
  });
});
