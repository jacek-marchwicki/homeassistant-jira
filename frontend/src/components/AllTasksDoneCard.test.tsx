import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { AllTasksDoneCard } from './AllTasksDoneCard.tsx';
import * as celebrationEffects from '../utils/celebrationEffects.ts';
import { useI18nStore } from '../i18n/index.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('AllTasksDoneCard', () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  it('renders child name, completion count pill, and the specified cartoon mascot', async () => {
    await act(async () => {
      root.render(
        <AllTasksDoneCard
          personName="Tommy Smith"
          completedCount={3}
          mascotId="astro-dino"
        />
      );
    });

    const card = container.querySelector('[data-testid="all-tasks-done-card"]');
    expect(card).not.toBeNull();
    expect(card?.textContent).toContain('All done for today!');
    expect(card?.textContent).toContain('Tommy');
    expect(card?.textContent).toContain('3/3 tasks completed');
    expect(container.querySelector('[data-testid="mascot-astro-dino"]')).not.toBeNull();
  });

  it('triggers a playful mascot hop sparkle when the cartoon character button is clicked', async () => {
    const sparkleSpy = vi
      .spyOn(celebrationEffects, 'triggerMascotHopSparkle')
      .mockReturnValue(true);

    await act(async () => {
      root.render(
        <AllTasksDoneCard
          personName="Zosia"
          completedCount={2}
          mascotId="astro-unicorn"
        />
      );
    });

    const mascotBtn = container.querySelector(
      'button[data-testid="all-done-mascot-button"]'
    ) as HTMLButtonElement;
    expect(mascotBtn).not.toBeNull();

    await act(async () => {
      mascotBtn.click();
    });

    expect(sparkleSpy).toHaveBeenCalledTimes(1);
    expect(mascotBtn.getAttribute('data-hopping')).toBe('true');
  });

  it('renders statically without animations or interactive hop button when animated is false (parent profile)', async () => {
    const sparkleSpy = vi
      .spyOn(celebrationEffects, 'triggerMascotHopSparkle')
      .mockReturnValue(true);

    await act(async () => {
      root.render(
        <AllTasksDoneCard
          personName="Alice Engineer"
          completedCount={2}
          mascotId="astro-cat"
          animated={false}
        />
      );
    });

    const card = container.querySelector('[data-testid="all-tasks-done-card"]');
    expect(card).not.toBeNull();
    expect(card?.getAttribute('data-animated')).toBe('false');
    expect(card?.textContent).toContain('All done for today!');
    expect(card?.textContent).toContain('Alice');
    expect(card?.textContent).toContain('2/2 tasks completed');
    expect(card?.textContent).not.toContain('make it hop');

    const mascot = container.querySelector('[data-testid="mascot-astro-cat"]');
    expect(mascot).not.toBeNull();
    expect(mascot?.getAttribute('data-variant')).toBe('static');
    expect(container.querySelector('[data-testid="all-done-mascot-button"]')).toBeNull();
    expect(sparkleSpy).not.toHaveBeenCalled();
  });

  it('renders localized Polish copy, mascot name, and pluralized task counts', async () => {
    act(() => {
      useI18nStore.getState().setPreference('pl');
    });

    await act(async () => {
      root.render(
        <AllTasksDoneCard
          personName="Zosia"
          completedCount={1}
          mascotId="astro-cat"
        />
      );
    });

    let card = container.querySelector('[data-testid="all-tasks-done-card"]');
    expect(card?.textContent).toContain('Wszystko zrobione na dziś!');
    expect(card?.textContent).toContain('Świetna robota, Zosia!');
    expect(card?.textContent).toContain('1/1 zadanie ukończone');
    expect(card?.textContent).toContain('Dotknij Astro-Kot, żeby podskoczył!');

    await act(async () => {
      root.render(
        <AllTasksDoneCard
          personName="Zosia"
          completedCount={5}
          mascotId="cosmo-dragon"
        />
      );
    });

    card = container.querySelector('[data-testid="all-tasks-done-card"]');
    expect(card?.textContent).toContain('5/5 zadań ukończonych');
    expect(card?.textContent).toContain('Dotknij Gwiezdny Smok, żeby podskoczył!');
  });

  it('automatically stops continuous celebration animations after 2 minutes while keeping the card and tap-to-hop active', async () => {
    vi.useFakeTimers();
    try {
      const startMs = Date.parse('2026-10-05T12:00:00.000Z');
      vi.setSystemTime(startMs);

      const sparkleSpy = vi
        .spyOn(celebrationEffects, 'triggerMascotHopSparkle')
        .mockReturnValue(true);

      await act(async () => {
        root.render(
          <AllTasksDoneCard
            personName="Tommy Smith"
            completedCount={3}
            mascotId="astro-dino"
            completedAtMs={startMs}
          />
        );
      });

      const card = container.querySelector('[data-testid="all-tasks-done-card"]') as HTMLElement;
      expect(card.getAttribute('data-animated')).toBe('true');
      expect(card.className).not.toContain('all-done-card-static');
      expect(container.querySelector('[data-testid="all-done-card-sunburst"]')).not.toBeNull();
      expect(
        container.querySelector('[data-testid="mascot-astro-dino"]')?.getAttribute('data-variant')
      ).toBe('idle');

      // 1ms before 2 minutes -> still animating
      await act(async () => {
        vi.advanceTimersByTime(2 * 60 * 1000 - 1);
      });
      expect(card.getAttribute('data-animated')).toBe('true');
      expect(container.querySelector('[data-testid="all-done-card-sunburst"]')).not.toBeNull();
      expect(
        container.querySelector('[data-testid="mascot-astro-dino"]')?.getAttribute('data-variant')
      ).toBe('idle');

      // At exactly 2 minutes -> continuous animation stops
      await act(async () => {
        vi.advanceTimersByTime(1);
      });
      expect(card.getAttribute('data-animated')).toBe('false');
      expect(card.className).toContain('all-done-card-static');
      expect(container.querySelector('[data-testid="all-done-card-sunburst"]')).toBeNull();
      expect(
        container.querySelector('[data-testid="mascot-astro-dino"]')?.getAttribute('data-variant')
      ).toBe('static');
      // Card copy & completion badge remain displayed
      expect(card.textContent).toContain('All done for today!');
      expect(card.textContent).toContain('3/3 tasks completed');

      // Tapping the mascot after timeout still triggers a brief hop sparkle without restarting infinite animation
      const mascotBtn = container.querySelector(
        'button[data-testid="all-done-mascot-button"]'
      ) as HTMLButtonElement;
      expect(mascotBtn).not.toBeNull();

      await act(async () => {
        mascotBtn.click();
      });
      expect(sparkleSpy).toHaveBeenCalledTimes(1);
      expect(mascotBtn.getAttribute('data-hopping')).toBe('true');
      expect(card.getAttribute('data-animated')).toBe('false');

      await act(async () => {
        vi.advanceTimersByTime(640);
      });
      expect(mascotBtn.getAttribute('data-hopping')).toBe('false');
      expect(card.getAttribute('data-animated')).toBe('false');
      expect(
        container.querySelector('[data-testid="mascot-astro-dino"]')?.getAttribute('data-variant')
      ).toBe('static');
    } finally {
      vi.useRealTimers();
    }
  });

  it('honors remaining time on mount and renders statically immediately when completed over 2 minutes ago', async () => {
    vi.useFakeTimers();
    try {
      const nowMs = Date.parse('2026-10-05T12:05:00.000Z');
      vi.setSystemTime(nowMs);

      // Case 1: Completed 90s ago -> animates for remaining 30s only
      await act(async () => {
        root.render(
          <AllTasksDoneCard
            personName="Zosia"
            completedCount={2}
            mascotId="astro-cat"
            completedAtMs={nowMs - 90_000}
          />
        );
      });

      let card = container.querySelector('[data-testid="all-tasks-done-card"]') as HTMLElement;
      expect(card.getAttribute('data-animated')).toBe('true');

      await act(async () => {
        vi.advanceTimersByTime(29_999);
      });
      expect(card.getAttribute('data-animated')).toBe('true');

      await act(async () => {
        vi.advanceTimersByTime(1);
      });
      expect(card.getAttribute('data-animated')).toBe('false');
      expect(
        container.querySelector('[data-testid="mascot-astro-cat"]')?.getAttribute('data-variant')
      ).toBe('static');

      // Remounting when already past 2 minutes (e.g. reload or tab switch) starts immediately static
      await act(async () => {
        root.unmount();
      });
      root = createRoot(container);

      await act(async () => {
        root.render(
          <AllTasksDoneCard
            personName="Zosia"
            completedCount={2}
            mascotId="astro-cat"
            completedAtMs={nowMs - 5 * 60 * 1000}
          />
        );
      });

      card = container.querySelector('[data-testid="all-tasks-done-card"]') as HTMLElement;
      expect(card.getAttribute('data-animated')).toBe('false');
      expect(card.className).toContain('all-done-card-static');
      expect(container.querySelector('[data-testid="all-done-card-sunburst"]')).toBeNull();
      expect(
        container.querySelector('[data-testid="mascot-astro-cat"]')?.getAttribute('data-variant')
      ).toBe('static');
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not restart a stopped animation when completedAtMs drifts during background sync while mounted', async () => {
    vi.useFakeTimers();
    try {
      const startMs = Date.parse('2026-10-05T12:00:00.000Z');
      vi.setSystemTime(startMs);

      await act(async () => {
        root.render(
          <AllTasksDoneCard
            personName="Tommy"
            completedCount={1}
            mascotId="rocket-fox"
            completedAtMs={startMs}
          />
        );
      });

      await act(async () => {
        vi.advanceTimersByTime(2 * 60 * 1000);
      });

      const card = container.querySelector('[data-testid="all-tasks-done-card"]') as HTMLElement;
      expect(card.getAttribute('data-animated')).toBe('false');

      // Simulated reconnect/sync updating server timestamp later while card stays mounted
      await act(async () => {
        root.render(
          <AllTasksDoneCard
            personName="Tommy"
            completedCount={1}
            mascotId="rocket-fox"
            completedAtMs={startMs + 5 * 60 * 1000}
          />
        );
      });

      expect(card.getAttribute('data-animated')).toBe('false');
      expect(container.querySelector('[data-testid="all-done-card-sunburst"]')).toBeNull();
      expect(
        container.querySelector('[data-testid="mascot-rocket-fox"]')?.getAttribute('data-variant')
      ).toBe('static');
    } finally {
      vi.useRealTimers();
    }
  });

  it('stops animation immediately on visibilitychange wake if wall-clock time has passed the 2-minute deadline', async () => {
    vi.useFakeTimers();
    try {
      const startMs = Date.parse('2026-10-05T12:00:00.000Z');
      vi.setSystemTime(startMs);

      await act(async () => {
        root.render(
          <AllTasksDoneCard
            personName="Tommy"
            completedCount={2}
            mascotId="astro-cat"
            completedAtMs={startMs}
          />
        );
      });

      const card = container.querySelector('[data-testid="all-tasks-done-card"]') as HTMLElement;
      expect(card.getAttribute('data-animated')).toBe('true');

      // Simulate device sleep where system clock jumps 5 minutes ahead without firing throttled timers
      vi.setSystemTime(startMs + 5 * 60 * 1000);
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
      });

      expect(card.getAttribute('data-animated')).toBe('false');
      expect(container.querySelector('[data-testid="all-done-card-sunburst"]')).toBeNull();
      expect(
        container.querySelector('[data-testid="mascot-astro-cat"]')?.getAttribute('data-variant')
      ).toBe('static');
    } finally {
      vi.useRealTimers();
    }
  });
});
