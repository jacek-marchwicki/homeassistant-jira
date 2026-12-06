import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { AssigneeSelect } from './AssigneeSelect.tsx';
import { useBoardStore } from '../store/boardStore.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('AssigneeSelect component', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    vi.restoreAllMocks();
    useBoardStore.setState({
      issues: [
        {
          id: '1',
          key: 'TEST-1',
          summary: 'Test issue',
          issue_type: 'task',
          priority: 'medium',
          status: { id: '1', name: 'To Do', category: 'todo' },
          assignee: { accountId: 'usr-10', displayName: 'Samantha Miller' },
          updated_at: '2026-10-05T00:00:00Z',
        },
      ],
      columns: [],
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

  function setInputValue(element: HTMLInputElement, value: string) {
    const prototype = window.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
    if (setter) {
      setter.call(element, value);
    } else {
      element.value = value;
    }
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
  }

  it('renders unassigned placeholder when value is empty', async () => {
    const handleChange = vi.fn();

    await act(async () => {
      root.render(<AssigneeSelect value="" onChange={handleChange} />);
    });

    const combobox = container.querySelector('[role="combobox"]') as HTMLDivElement;
    expect(combobox).not.toBeNull();
    expect(combobox.textContent).toContain('Unassigned');
  });

  it('renders current assignee name when value is provided', async () => {
    const handleChange = vi.fn();

    await act(async () => {
      root.render(<AssigneeSelect value="Jacek Marchwicki" onChange={handleChange} />);
    });

    const combobox = container.querySelector('[role="combobox"]') as HTMLDivElement;
    expect(combobox.textContent).toContain('Jacek Marchwicki');
  });

  it('opens dropdown and displays suggestions including board assignees', async () => {
    const handleChange = vi.fn();

    await act(async () => {
      root.render(<AssigneeSelect value="" onChange={handleChange} />);
    });

    const combobox = container.querySelector('[role="combobox"]') as HTMLDivElement;
    await act(async () => {
      combobox.click();
    });

    const listbox = container.querySelector('[role="listbox"]');
    expect(listbox).not.toBeNull();
    expect(listbox?.textContent).toContain('Unassigned');
    expect(listbox?.textContent).toContain('Jacek Marchwicki');
    expect(listbox?.textContent).not.toContain('Alex Lead');
    expect(listbox?.textContent).toContain('Samantha Miller');
  });

  it('filters suggestions when typing in search input', async () => {
    const handleChange = vi.fn();

    await act(async () => {
      root.render(<AssigneeSelect value="" onChange={handleChange} />);
    });

    const combobox = container.querySelector('[role="combobox"]') as HTMLDivElement;
    await act(async () => {
      combobox.click();
    });

    const searchInput = container.querySelector('input[placeholder="Search assignees..."]') as HTMLInputElement;
    expect(searchInput).not.toBeNull();

    await act(async () => {
      setInputValue(searchInput, 'Samantha');
    });

    const listbox = container.querySelector('[role="listbox"]');
    expect(listbox?.textContent).toContain('Samantha Miller');
    expect(listbox?.textContent).not.toContain('Jacek Marchwicki');
  });

  it('allows picking a suggestion and triggers onChange', async () => {
    const handleChange = vi.fn();

    await act(async () => {
      root.render(<AssigneeSelect value="" onChange={handleChange} />);
    });

    const combobox = container.querySelector('[role="combobox"]') as HTMLDivElement;
    await act(async () => {
      combobox.click();
    });

    const samanthaBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Samantha Miller')
    );
    expect(samanthaBtn).toBeDefined();

    await act(async () => {
      samanthaBtn?.click();
    });

    expect(handleChange).toHaveBeenCalledWith('Samantha Miller');
    expect(container.querySelector('[role="listbox"]')).toBeNull();
  });

  it('allows setting custom assignee name when search does not match', async () => {
    const handleChange = vi.fn();

    await act(async () => {
      root.render(<AssigneeSelect value="" onChange={handleChange} />);
    });

    const combobox = container.querySelector('[role="combobox"]') as HTMLDivElement;
    await act(async () => {
      combobox.click();
    });

    const searchInput = container.querySelector('input[placeholder="Search assignees..."]') as HTMLInputElement;

    await act(async () => {
      setInputValue(searchInput, 'New Developer');
    });

    const customBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Assign to "New Developer"')
    );
    expect(customBtn).toBeDefined();

    await act(async () => {
      customBtn?.click();
    });

    expect(handleChange).toHaveBeenCalledWith('New Developer');
  });

  it('closes dropdown on Escape key', async () => {
    const handleChange = vi.fn();

    await act(async () => {
      root.render(<AssigneeSelect value="" onChange={handleChange} />);
    });

    const combobox = container.querySelector('[role="combobox"]') as HTMLDivElement;
    await act(async () => {
      combobox.click();
    });
    expect(container.querySelector('[role="listbox"]')).not.toBeNull();

    await act(async () => {
      container.querySelector('[role="listbox"]')?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
      );
    });

    expect(container.querySelector('[role="listbox"]')).toBeNull();
  });

  it('generates unique id attribute when id is omitted across multiple instances', async () => {
    await act(async () => {
      root.render(
        <div>
          <AssigneeSelect value="Samantha Miller" onChange={vi.fn()} />
          <AssigneeSelect value="" onChange={vi.fn()} />
        </div>
      );
    });

    const inputs = container.querySelectorAll('input[type="text"]');
    expect(inputs.length).toBeGreaterThanOrEqual(2);
    const id1 = inputs[0].getAttribute('id');
    const id2 = inputs[1].getAttribute('id');
    expect(id1).toBeTruthy();
    expect(id2).toBeTruthy();
    expect(id1).not.toBe(id2);
  });

  it('includes users from availableUsers and passes real accountId to onSelectOption', async () => {
    useBoardStore.setState({
      availableUsers: [
        {
          accountId: '712020:real-cloud-user',
          displayName: 'Jacek Marchwicki',
        },
      ],
    });

    const handleChange = vi.fn();
    const handleSelectOption = vi.fn();

    await act(async () => {
      root.render(
        <AssigneeSelect
          value=""
          onChange={handleChange}
          onSelectOption={handleSelectOption}
        />
      );
    });

    const combobox = container.querySelector('[role="combobox"]') as HTMLDivElement;
    await act(async () => {
      combobox.click();
    });

    const jacekBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Jacek Marchwicki')
    );
    expect(jacekBtn).toBeDefined();

    await act(async () => {
      jacekBtn?.click();
    });

    expect(handleChange).toHaveBeenCalledWith('Jacek Marchwicki');
    expect(handleSelectOption).toHaveBeenCalledWith(
      expect.objectContaining({
        displayName: 'Jacek Marchwicki',
        accountId: '712020:real-cloud-user',
      })
    );
  });

  it('does not automatically focus the search input when dropdown is opened to avoid mobile virtual keyboard popup', async () => {
    vi.useFakeTimers();
    try {
      const focusSpy = vi.spyOn(HTMLInputElement.prototype, 'focus');
      const handleChange = vi.fn();

      await act(async () => {
        root.render(<AssigneeSelect value="" onChange={handleChange} />);
      });

      const combobox = container.querySelector('[role="combobox"]') as HTMLDivElement;
      await act(async () => {
        combobox.click();
      });

      const searchInput = container.querySelector('input[placeholder="Search assignees..."]') as HTMLInputElement;
      expect(searchInput).not.toBeNull();

      await act(async () => {
        vi.advanceTimersByTime(100);
      });

      expect(focusSpy).not.toHaveBeenCalled();
      expect(document.activeElement).not.toBe(searchInput);
    } finally {
      vi.useRealTimers();
    }
  });

  it('deduplicates a renamed user by accountId so they only appear once with the new name', async () => {
    useBoardStore.setState({
      availableUsers: [
        { accountId: 'acc-1', displayName: 'New Name', avatarUrl: 'https://new.example/a.png' },
        { accountId: 'acc-2', displayName: 'Bob Backend' },
      ],
      issues: [
        {
          id: '10',
          key: 'HOME-10',
          summary: 'Stale assignee name issue',
          issue_type: 'task',
          priority: 'medium',
          status: { id: '1', name: 'To Do', category: 'todo' },
          assignee: { accountId: 'acc-1', displayName: 'Old Name' },
          updated_at: '2026-10-05T00:00:00Z',
        },
      ],
      currentUser: 'Old Name',
    });

    const handleChange = vi.fn();
    await act(async () => {
      root.render(<AssigneeSelect value="" onChange={handleChange} />);
    });

    const combobox = container.querySelector('[role="combobox"]') as HTMLDivElement;
    await act(async () => {
      combobox.click();
    });

    const listbox = container.querySelector('[role="listbox"]');
    expect(listbox).not.toBeNull();
    expect(listbox?.textContent).toContain('New Name');
    expect(listbox?.textContent).toContain('Bob Backend');
    expect(listbox?.textContent).not.toContain('Old Name');
  });

  it('excludes a removed user in currentUser or Done issues when availableUsers is populated', async () => {
    useBoardStore.setState({
      availableUsers: [{ accountId: 'acc-new', displayName: 'Replacement User' }],
      issues: [
        {
          id: '11',
          key: 'HOME-11',
          summary: 'Old done task',
          issue_type: 'task',
          priority: 'medium',
          status: { id: '30', name: 'Done', category: 'done' },
          assignee: { accountId: 'acc-old', displayName: 'Removed User' },
          updated_at: '2026-10-01T00:00:00Z',
        },
      ],
      currentUser: 'Removed User',
    });

    const handleChange = vi.fn();
    await act(async () => {
      root.render(<AssigneeSelect value="" onChange={handleChange} />);
    });

    const combobox = container.querySelector('[role="combobox"]') as HTMLDivElement;
    await act(async () => {
      combobox.click();
    });

    const listbox = container.querySelector('[role="listbox"]');
    expect(listbox).not.toBeNull();
    expect(listbox?.textContent).toContain('Replacement User');
    expect(listbox?.textContent).not.toContain('Removed User');
  });
});

