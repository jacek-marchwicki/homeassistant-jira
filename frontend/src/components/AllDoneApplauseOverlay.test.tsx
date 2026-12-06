import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { AllDoneApplauseOverlay } from './AllDoneApplauseOverlay.tsx';
import { useBoardStore } from '../store/boardStore.ts';
import * as celebrationEffects from '../utils/celebrationEffects.ts';
import { useI18nStore } from '../i18n/index.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('AllDoneApplauseOverlay', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    vi.useFakeTimers();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      useBoardStore.setState({
        activeAllDoneCelebration: null,
        celebrationSoundEnabled: false,
      });
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('renders nothing when no all-done celebration is active', async () => {
    await act(async () => {
      root.render(<AllDoneApplauseOverlay />);
    });
    expect(container.querySelector('[data-testid="all-done-applause-overlay"]')).toBeNull();
  });

  it('renders the jumping mascot without Bravo or Hurray clusters and triggers grand applause', async () => {
    const cancelMock = vi.fn();
    const applauseSpy = vi
      .spyOn(celebrationEffects, 'triggerAllDoneApplause')
      .mockReturnValue({ cancel: cancelMock });

    act(() => {
      useBoardStore.setState({
        celebrationSoundEnabled: true,
        activeAllDoneCelebration: {
          personName: 'Tommy Smith',
          issueKey: 'HOME-102',
          mascotId: 'astro-cat',
          triggeredAt: Date.now(),
        },
      });
    });

    await act(async () => {
      root.render(<AllDoneApplauseOverlay />);
    });

    const overlay = container.querySelector('[data-testid="all-done-applause-overlay"]') as HTMLElement;
    expect(overlay).not.toBeNull();
    expect(overlay.className).toContain('z-40');
    expect(overlay.textContent).toContain('Way to go, Tommy!');
    // User explicitly requested removing Bravo and Hurray icons from the Final animation
    expect(overlay.textContent).not.toContain('Bravo');
    expect(overlay.textContent).not.toContain('Hurray');
    expect(overlay.textContent).not.toContain('👏');

    const mascot = overlay.querySelector('[data-testid="mascot-astro-cat"]');
    expect(mascot).not.toBeNull();
    expect(mascot?.getAttribute('data-variant')).toBe('grand');

    expect(applauseSpy).toHaveBeenCalledTimes(1);
    expect(applauseSpy).toHaveBeenCalledWith({ playSound: true });

    // Dismissing calls cancel and clears store state
    const dismissBtn = overlay.querySelector('[data-testid="all-done-dismiss-btn"]') as HTMLButtonElement;
    expect(dismissBtn).not.toBeNull();
    await act(async () => {
      dismissBtn.click();
    });

    expect(useBoardStore.getState().activeAllDoneCelebration).toBeNull();
    expect(cancelMock).toHaveBeenCalledTimes(1);
  });

  it('dismisses on Escape key and auto-dismisses after timeout', async () => {
    const cancelMock = vi.fn();
    vi.spyOn(celebrationEffects, 'triggerAllDoneApplause').mockReturnValue({
      cancel: cancelMock,
    });

    act(() => {
      useBoardStore.setState({
        activeAllDoneCelebration: {
          personName: 'Mia',
          issueKey: 'HOME-201',
          mascotId: 'astro-dragon',
          triggeredAt: Date.now(),
        },
      });
    });

    await act(async () => {
      root.render(<AllDoneApplauseOverlay />);
    });

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(useBoardStore.getState().activeAllDoneCelebration).toBeNull();
    expect(cancelMock).toHaveBeenCalled();

    // Test auto-dismiss
    act(() => {
      useBoardStore.setState({
        activeAllDoneCelebration: {
          personName: 'Mia',
          issueKey: 'HOME-202',
          mascotId: 'octo-pilot',
          triggeredAt: Date.now(),
        },
      });
    });
    await act(async () => {
      root.render(<AllDoneApplauseOverlay />);
    });
    expect(container.querySelector('[data-testid="all-done-applause-overlay"]')).not.toBeNull();

    await act(async () => {
      vi.advanceTimersByTime(5000);
    });
    expect(useBoardStore.getState().activeAllDoneCelebration).toBeNull();
  });

  it('renders localized Polish celebration copy when Polish locale is active', async () => {
    vi.spyOn(celebrationEffects, 'triggerAllDoneApplause').mockReturnValue({
      cancel: vi.fn(),
    });

    act(() => {
      useI18nStore.getState().setPreference('pl');
      useBoardStore.setState({
        activeAllDoneCelebration: {
          personName: 'Zosia',
          issueKey: 'HOME-300',
          mascotId: 'astro-unicorn',
          triggeredAt: Date.now(),
        },
      });
    });

    await act(async () => {
      root.render(<AllDoneApplauseOverlay />);
    });

    const overlay = container.querySelector('[data-testid="all-done-applause-overlay"]') as HTMLElement;
    expect(overlay).not.toBeNull();
    expect(overlay.textContent).toContain('Misja wykonana');
    expect(overlay.textContent).toContain('Świetna robota, Zosia!');
    expect(overlay.textContent).toContain('Wszystkie dzisiejsze zadania gotowe');
    expect(overlay.textContent).toContain('Super!');
    expect(overlay.textContent).not.toContain('Bravo');
    expect(overlay.textContent).not.toContain('Hurray');
  });
});
