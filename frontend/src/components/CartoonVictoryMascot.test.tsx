import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { CartoonVictoryMascot } from './CartoonVictoryMascot.tsx';
import { CELEBRATION_MASCOTS } from '../utils/celebrationMascots.ts';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('CartoonVictoryMascot', () => {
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
  });

  it('renders valid SVG artwork for all 12 mascots in idle, grand, and static variants', async () => {
    for (const mascot of CELEBRATION_MASCOTS) {
      for (const variant of ['idle', 'grand', 'static'] as const) {
        await act(async () => {
          root.render(<CartoonVictoryMascot mascotId={mascot.id} variant={variant} size={120} />);
        });

        const wrapper = container.querySelector(`[data-testid="mascot-${mascot.id}"]`);
        expect(wrapper).not.toBeNull();
        expect(wrapper?.getAttribute('data-variant')).toBe(variant);

        const svg = wrapper?.querySelector('svg');
        expect(svg).not.toBeNull();
        expect(svg?.getAttribute('viewBox')).toBe('0 0 200 200');
        expect(svg?.getAttribute('width')).toBe('120');
      }
    }
  });

  it('generates unique gradient ids when multiple mascots render simultaneously', async () => {
    await act(async () => {
      root.render(
        <div>
          <CartoonVictoryMascot mascotId="astro-cat" variant="idle" size={64} />
          <CartoonVictoryMascot mascotId="astro-cat" variant="grand" size={120} />
          <CartoonVictoryMascot mascotId="astro-dino" variant="idle" size={64} />
        </div>
      );
    });

    const defsIds = Array.from(container.querySelectorAll('defs [id]')).map((el) => el.id);
    expect(defsIds.length).toBeGreaterThan(0);
    expect(new Set(defsIds).size).toBe(defsIds.length);
  });
});
