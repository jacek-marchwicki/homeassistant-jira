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
});
