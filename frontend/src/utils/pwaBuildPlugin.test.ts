import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  collectBuildAssets,
  computePwaBuildId,
  stampServiceWorkerSource,
  stampDistServiceWorker,
} from './pwaBuildPlugin.ts';

describe('PWA Service Worker Build Stamping Plugin', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pwa-build-plugin-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('collects sorted runtime assets under assets/ and excludes sourcemaps (.map)', () => {
    const assetsDir = path.join(tmpDir, 'assets');
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.writeFileSync(path.join(assetsDir, 'index-BBB.js'), 'console.log("app");');
    fs.writeFileSync(path.join(assetsDir, 'index-BBB.js.map'), '{"version":3}');
    fs.writeFileSync(path.join(assetsDir, 'index-AAA.css'), 'body { color: white; }');

    const assets = collectBuildAssets(tmpDir);
    expect(assets).toEqual(['./assets/index-AAA.css', './assets/index-BBB.js']);
  });

  it('computes deterministic build ID that changes when index.html, assets, or version change', () => {
    const assetsDir = path.join(tmpDir, 'assets');
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'index.html'), '<html>v1</html>');
    fs.writeFileSync(path.join(assetsDir, 'index-111.js'), 'console.log(1);');

    const assets = collectBuildAssets(tmpDir);
    const id1 = computePwaBuildId('0.14.2', tmpDir, assets);
    const id1Repeat = computePwaBuildId('0.14.2', tmpDir, assets);

    expect(id1).toBe(id1Repeat);
    expect(id1).toMatch(/^0\.14\.2-[a-f0-9]{12}$/);

    // Changing version produces a different build ID
    const idNewVersion = computePwaBuildId('0.14.3', tmpDir, assets);
    expect(idNewVersion).not.toBe(id1);

    // Changing bundle contents (even without bumping version) produces a different build ID
    fs.writeFileSync(path.join(assetsDir, 'index-111.js'), 'console.log(2);');
    const idNewBundle = computePwaBuildId('0.14.2', tmpDir, assets);
    expect(idNewBundle).not.toBe(id1);
  });

  it('stamps BUILD_ID and BUILD_PRECACHE_ASSETS placeholders into sw.js source', () => {
    const template = [
      "const CACHE_PREFIX = 'jira-dashboard-v4';",
      "const BUILD_ID = '__PWA_BUILD_ID__';",
      'const BUILD_PRECACHE_ASSETS = /*__PWA_BUILD_ASSETS__*/ [];',
    ].join('\n');

    const stamped = stampServiceWorkerSource(template, '0.14.2-abcdef123456', [
      './assets/index-AAA.css',
      './assets/index-BBB.js',
    ]);

    expect(stamped).toContain("const BUILD_ID = '0.14.2-abcdef123456';");
    expect(stamped).toContain(
      'const BUILD_PRECACHE_ASSETS = ["./assets/index-AAA.css","./assets/index-BBB.js"];'
    );
    expect(stamped).not.toContain('__PWA_BUILD_ID__');
    expect(stamped).not.toContain('__PWA_BUILD_ASSETS__');
  });

  it('stamps dist/sw.js on disk from built dist directory', () => {
    const assetsDir = path.join(tmpDir, 'assets');
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'index.html'), '<html>built</html>');
    fs.writeFileSync(path.join(assetsDir, 'index-XYZ.js'), 'console.log("built");');
    fs.writeFileSync(
      path.join(tmpDir, 'sw.js'),
      "const BUILD_ID = '__PWA_BUILD_ID__';\nconst BUILD_PRECACHE_ASSETS = /*__PWA_BUILD_ASSETS__*/ [];\n"
    );

    const buildId = stampDistServiceWorker(tmpDir, '0.14.2');
    const updatedSw = fs.readFileSync(path.join(tmpDir, 'sw.js'), 'utf-8');

    expect(buildId).toMatch(/^0\.14\.2-[a-f0-9]{12}$/);
    expect(updatedSw).toContain(buildId!);
    expect(updatedSw).toContain('./assets/index-XYZ.js');
  });
});
