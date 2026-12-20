import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const tokensDir = path.resolve(__dirname);
const srcDir = path.resolve(tokensDir, '..');

describe('Self-hosted deterministic typography tokens', () => {
  it('defines latin and latin-ext woff2 @font-face rules for Inter and JetBrains Mono', () => {
    const fontsCssPath = path.join(tokensDir, 'fonts.css');
    expect(fs.existsSync(fontsCssPath)).toBe(true);

    const fontsCss = fs.readFileSync(fontsCssPath, 'utf-8');
    for (const weight of [400, 500, 600, 700, 800, 900]) {
      expect(fontsCss).toContain(`@fontsource/inter/files/inter-latin-${weight}-normal.woff2`);
      expect(fontsCss).toContain(`@fontsource/inter/files/inter-latin-ext-${weight}-normal.woff2`);
    }
    for (const weight of [400, 500, 600, 700]) {
      expect(fontsCss).toContain(
        `@fontsource/jetbrains-mono/files/jetbrains-mono-latin-${weight}-normal.woff2`
      );
      expect(fontsCss).toContain(
        `@fontsource/jetbrains-mono/files/jetbrains-mono-latin-ext-${weight}-normal.woff2`
      );
    }
    expect(fontsCss).toContain('unicode-range:');
    expect(fontsCss).toContain('font-display: swap;');
  });

  it('configures Tailwind v4 --font-sans and --font-mono in theme.css', () => {
    const themeCss = fs.readFileSync(path.join(tokensDir, 'theme.css'), 'utf-8');
    expect(themeCss).toMatch(/--font-sans:\s*["']Inter["']/);
    expect(themeCss).toMatch(/--font-mono:\s*["']JetBrains Mono["']/);
  });

  it('imports fonts.css from main.tsx before theme.css', () => {
    const mainTsx = fs.readFileSync(path.join(srcDir, 'main.tsx'), 'utf-8');
    const fontsIdx = mainTsx.indexOf("./tokens/fonts.css");
    const themeIdx = mainTsx.indexOf("./tokens/theme.css");
    expect(fontsIdx).toBeGreaterThan(-1);
    expect(themeIdx).toBeGreaterThan(fontsIdx);
  });
});
