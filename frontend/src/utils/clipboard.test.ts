import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { copyToClipboard } from './clipboard.ts';

describe('copyToClipboard', () => {
  const originalClipboard = navigator.clipboard;
  const originalExecCommand = document.execCommand;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: originalClipboard,
      configurable: true,
      writable: true,
    });
    document.execCommand = originalExecCommand;
  });

  it('uses navigator.clipboard.writeText when available', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
      writable: true,
    });

    const result = await copyToClipboard('https://tasks.example.com/task/HOME-42');
    expect(result).toBe(true);
    expect(writeText).toHaveBeenCalledWith('https://tasks.example.com/task/HOME-42');
  });

  it('falls back to document.execCommand copy when navigator.clipboard is unavailable', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    const execMock = vi.fn().mockReturnValue(true);
    document.execCommand = execMock;

    const result = await copyToClipboard('https://tasks.example.com/task/HOME-42');
    expect(result).toBe(true);
    expect(execMock).toHaveBeenCalledWith('copy');
  });

  it('falls back to document.execCommand copy when navigator.clipboard.writeText rejects', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('Permission denied'));
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
      writable: true,
    });
    const execMock = vi.fn().mockReturnValue(true);
    document.execCommand = execMock;

    const result = await copyToClipboard('https://tasks.example.com/task/HOME-42');
    expect(result).toBe(true);
    expect(execMock).toHaveBeenCalledWith('copy');
  });

  it('returns false when both clipboard API and execCommand fail', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    document.execCommand = vi.fn().mockReturnValue(false);

    const result = await copyToClipboard('https://tasks.example.com/task/HOME-42');
    expect(result).toBe(false);
  });
});
