import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Plugin } from 'vite';

const BUILD_ID_PLACEHOLDER = '__PWA_BUILD_ID__';
const BUILD_ASSETS_PLACEHOLDER = '/*__PWA_BUILD_ASSETS__*/ []';

/**
 * Recursively collects relative runtime asset paths under `<distDir>/assets/`,
 * excluding source maps (`.map`) so the Service Worker only precaches runtime files.
 */
export function collectBuildAssets(distDir: string): string[] {
  const assetsRoot = path.join(distDir, 'assets');
  if (!fs.existsSync(assetsRoot)) {
    return [];
  }

  const collected: string[] = [];

  const walk = (dir: string) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.isFile() && !entry.name.endsWith('.map')) {
        const rel = path.relative(distDir, fullPath).split(path.sep).join('/');
        collected.push(`./${rel}`);
      }
    }
  };

  walk(assetsRoot);
  return collected.sort();
}

/**
 * Computes a deterministic `<version>-<shortHash>` build identifier over the app version,
 * built `index.html`, and all built runtime assets.
 * Any frontend code, style, HTML, or version change produces a distinct ID so browsers
 * automatically detect a new `sw.js` and trigger a PWA update.
 */
export function computePwaBuildId(version: string, distDir: string, assets: string[]): string {
  const hash = crypto.createHash('sha256');
  hash.update(`version:${version}\n`);

  const indexPath = path.join(distDir, 'index.html');
  if (fs.existsSync(indexPath)) {
    hash.update('index.html:');
    hash.update(fs.readFileSync(indexPath));
    hash.update('\n');
  }

  for (const asset of assets) {
    const assetPath = path.join(distDir, asset.replace(/^\.\//, ''));
    if (fs.existsSync(assetPath)) {
      hash.update(`asset:${asset}:`);
      hash.update(fs.readFileSync(assetPath));
      hash.update('\n');
    }
  }

  const shortHash = hash.digest('hex').slice(0, 12);
  return `${version}-${shortHash}`;
}

/**
 * Replaces build placeholders inside the Service Worker source template.
 */
export function stampServiceWorkerSource(
  swSource: string,
  buildId: string,
  assets: string[]
): string {
  return swSource
    .replace(BUILD_ID_PLACEHOLDER, buildId)
    .replace(BUILD_ASSETS_PLACEHOLDER, JSON.stringify(assets));
}

/**
 * Stamps `<distDir>/sw.js` in-place with the deterministic build ID and precache asset list.
 */
export function stampDistServiceWorker(distDir: string, version: string): string | null {
  const swPath = path.join(distDir, 'sw.js');
  if (!fs.existsSync(swPath)) {
    return null;
  }

  const assets = collectBuildAssets(distDir);
  const buildId = computePwaBuildId(version, distDir, assets);
  const swSource = fs.readFileSync(swPath, 'utf-8');
  const stamped = stampServiceWorkerSource(swSource, buildId, assets);
  fs.writeFileSync(swPath, stamped, 'utf-8');
  return buildId;
}

/**
 * Vite plugin that stamps `dist/sw.js` after bundle emission so every frontend build
 * produces a unique Service Worker with an atomic precache manifest.
 */
export function pwaServiceWorkerPlugin(version: string): Plugin {
  let resolvedOutDir = 'dist';

  return {
    name: 'pwa-service-worker-stamp',
    apply: 'build',
    configResolved(config) {
      resolvedOutDir = path.resolve(config.root, config.build.outDir);
    },
    writeBundle() {
      stampDistServiceWorker(resolvedOutDir, version);
    },
  };
}
