import { describe, it, expect } from 'vitest';
import {
  CELEBRATION_MASCOTS,
  MASCOT_IDS,
  getDailyMascotId,
  getMascotMeta,
  isValidMascotId,
  isValidMascotSelection,
  resolveMascotId,
} from './celebrationMascots.ts';

describe('celebrationMascots', () => {
  it('defines all 12 cartoon mascots with unique ids and metadata', () => {
    expect(CELEBRATION_MASCOTS).toHaveLength(12);
    expect(MASCOT_IDS).toEqual([
      'astro-cat',
      'astro-dino',
      'astro-dragon',
      'cosmo-dragon',
      'rocket-fox',
      'cosmo-bot',
      'astro-unicorn',
      'space-pup',
      'galaxy-owl',
      'octo-pilot',
      'astro-panda',
      'jet-penguin',
    ]);
    for (const mascot of CELEBRATION_MASCOTS) {
      expect(mascot.name.length).toBeGreaterThan(0);
      expect(mascot.emoji.length).toBeGreaterThan(0);
      expect(mascot.description.length).toBeGreaterThan(0);
      expect(getMascotMeta(mascot.id)).toEqual(mascot);
    }
  });

  it('validates mascot ids and selections (including random)', () => {
    expect(isValidMascotId('astro-cat')).toBe(true);
    expect(isValidMascotId('jet-penguin')).toBe(true);
    expect(isValidMascotId('random')).toBe(false);
    expect(isValidMascotId('unknown')).toBe(false);
    expect(isValidMascotId(null)).toBe(false);

    expect(isValidMascotSelection('random')).toBe(true);
    expect(isValidMascotSelection('astro-dino')).toBe(true);
    expect(isValidMascotSelection('invalid')).toBe(false);
  });

  it('selects a deterministic mascot per calendar day and cycles all 12 across 12 consecutive days', () => {
    const first = getDailyMascotId('2026-12-06');
    expect(getDailyMascotId('2026-12-06')).toBe(first);
    expect(isValidMascotId(first)).toBe(true);

    const seen = new Set<string>();
    for (let day = 1; day <= 12; day++) {
      const dateKey = `2026-12-${String(day).padStart(2, '0')}`;
      seen.add(getDailyMascotId(dateKey));
    }
    expect(seen.size).toBe(12);
  });

  it('never repeats the same daily mascot on consecutive days across a month boundary', () => {
    const dec31 = getDailyMascotId('2026-12-31');
    const jan01 = getDailyMascotId('2027-01-01');
    expect(jan01).not.toBe(dec31);
  });

  it('handles malformed date keys gracefully without throwing', () => {
    const fallback = getDailyMascotId('not-a-date');
    expect(isValidMascotId(fallback)).toBe(true);
  });

  it('resolves "random" to the daily mascot and explicit mascot ids directly', () => {
    const daily = getDailyMascotId('2026-12-06');
    expect(resolveMascotId('random', '2026-12-06')).toBe(daily);
    expect(resolveMascotId('astro-dragon', '2026-12-06')).toBe('astro-dragon');
    expect(resolveMascotId('octo-pilot', '2026-12-07')).toBe('octo-pilot');
  });
});
