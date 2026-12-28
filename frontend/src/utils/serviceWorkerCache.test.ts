import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

interface FakeSwEnv {
  listeners: Record<string, (e: any) => void>;
  caches: {
    open: ReturnType<typeof vi.fn>;
    match: ReturnType<typeof vi.fn>;
    keys: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
  };
  fetch: ReturnType<typeof vi.fn>;
  skipWaiting: ReturnType<typeof vi.fn>;
  clientsClaim: ReturnType<typeof vi.fn>;
  registrationUpdate: ReturnType<typeof vi.fn>;
  store: Map<string, Map<string, Response>>;
}

function createFakeSwEnv(swCode: string): FakeSwEnv {
  const store = new Map<string, Map<string, Response>>();

  const getOrCreateCache = (name: string) => {
    if (!store.has(name)) {
      store.set(name, new Map());
    }
    const entries = store.get(name)!;
    const keyOf = (req: string | Request) => (typeof req === 'string' ? req : req.url);

    return {
      match: vi.fn((req: string | Request) => {
        const res = entries.get(keyOf(req));
        return Promise.resolve(res ? res.clone() : undefined);
      }),
      put: vi.fn((req: string | Request, res: Response) => {
        entries.set(keyOf(req), res.clone());
        return Promise.resolve();
      }),
      add: vi.fn(async (req: string | Request) => {
        const res = await mockFetch(req);
        if (!res || !res.ok) {
          throw new Error(`Failed to add ${keyOf(req)}`);
        }
        entries.set(keyOf(req), res.clone());
      }),
      addAll: vi.fn(async (reqs: Array<string | Request>) => {
        for (const req of reqs) {
          const res = await mockFetch(req);
          if (!res || !res.ok) {
            throw new Error(`Failed to add ${keyOf(req)}`);
          }
          entries.set(keyOf(req), res.clone());
        }
      }),
    };
  };

  const mockFetch = vi.fn();
  const mockCaches = {
    open: vi.fn((name: string) => Promise.resolve(getOrCreateCache(name))),
    match: vi.fn((req: string | Request) => {
      const key = typeof req === 'string' ? req : req.url;
      for (const entries of store.values()) {
        if (entries.has(key)) {
          return Promise.resolve(entries.get(key)!.clone());
        }
      }
      return Promise.resolve(undefined);
    }),
    keys: vi.fn(() => Promise.resolve(Array.from(store.keys()))),
    delete: vi.fn((name: string) => Promise.resolve(store.delete(name))),
  };

  const listeners: Record<string, (e: any) => void> = {};
  const skipWaiting = vi.fn().mockResolvedValue(undefined);
  const clientsClaim = vi.fn().mockResolvedValue(undefined);
  const registrationUpdate = vi.fn().mockResolvedValue(undefined);

  const fakeScope = {
    addEventListener: (type: string, fn: (e: any) => void) => {
      listeners[type] = fn;
    },
    caches: mockCaches,
    fetch: mockFetch,
    skipWaiting,
    clients: { claim: clientsClaim },
    registration: { update: registrationUpdate },
    location: { origin: 'https://example.com' },
  };

  const swFunction = new Function('self', 'caches', 'fetch', swCode);
  swFunction(fakeScope, mockCaches, mockFetch);

  return {
    listeners,
    caches: mockCaches,
    fetch: mockFetch,
    skipWaiting,
    clientsClaim,
    registrationUpdate,
    store,
  };
}

describe('Service Worker (frontend/public/sw.js)', () => {
  const swPath = path.resolve(__dirname, '../../public/sw.js');
  let swCode: string;

  beforeEach(() => {
    swCode = fs.readFileSync(swPath, 'utf-8');
  });

  it('contains expected precache assets, build placeholders, and versioned cache prefix', () => {
    expect(swCode).toMatch(/jira-dashboard-v\d+/);
    expect(swCode).toContain('__PWA_BUILD_ID__');
    expect(swCode).toContain('__PWA_BUILD_ASSETS__');
    expect(swCode).toContain("'./'");
    expect(swCode).toContain("'./manifest.webmanifest'");
    expect(swCode).toContain("'./favicon.svg'");
    expect(swCode).toContain("'./apple-touch-icon.png'");
  });

  it('bypasses non-GET, API calls (/api/) and WebSockets (/ws)', () => {
    expect(swCode).toContain("request.method !== 'GET'");
    expect(swCode).toContain("url.pathname.includes('/api/')");
    expect(swCode).toContain("url.pathname.includes('/ws')");
  });

  it('does not block HTML navigation with network-first no-cache fetch', () => {
    expect(swCode).not.toContain("fetch(request, { cache: 'no-cache' })");
  });

  it('atomically precaches critical shell and stamped build bundles on install and calls skipWaiting', async () => {
    const stampedCode = swCode
      .replace('__PWA_BUILD_ID__', '0.14.2-abc123def456')
      .replace(
        '/*__PWA_BUILD_ASSETS__*/ []',
        JSON.stringify(['./assets/index-v2.js', './assets/index-v2.css'])
      );
    const env = createFakeSwEnv(stampedCode);

    env.fetch.mockImplementation((url: string) =>
      Promise.resolve(new Response(`body for ${url}`, { status: 200 }))
    );

    let installPromise: Promise<void> | undefined;
    env.listeners['install']({
      waitUntil: (p: Promise<void>) => {
        installPromise = p;
      },
    });

    await installPromise;

    const newCache = env.store.get('jira-dashboard-v4-0.14.2-abc123def456');
    expect(newCache).toBeDefined();
    expect(newCache?.has('./')).toBe(true);
    expect(newCache?.has('./assets/index-v2.js')).toBe(true);
    expect(newCache?.has('./assets/index-v2.css')).toBe(true);
    expect(env.skipWaiting).toHaveBeenCalledTimes(1);
    expect(env.fetch).toHaveBeenCalledWith('./', { cache: 'reload' });
    expect(env.fetch).toHaveBeenCalledWith('./assets/index-v2.js', { cache: 'reload' });
  });

  it('aborts install and cleans up incomplete cache when offline so previous offline version stays intact', async () => {
    const stampedCode = swCode
      .replace('__PWA_BUILD_ID__', '0.14.3-offlinefail1')
      .replace(
        '/*__PWA_BUILD_ASSETS__*/ []',
        JSON.stringify(['./assets/index-v3.js', './assets/index-v3.css'])
      );
    const env = createFakeSwEnv(stampedCode);

    // Pre-existing V2 offline cache must remain untouched
    env.store.set(
      'jira-dashboard-v4-0.14.2-existingv200',
      new Map([['./', new Response('<html>v2 offline</html>', { status: 200 })]])
    );

    // Simulate network dropping mid-install
    env.fetch.mockImplementation((url: string) => {
      if (url === './') {
        return Promise.resolve(new Response('<html>v3</html>', { status: 200 }));
      }
      return Promise.reject(new TypeError('Failed to fetch (offline)'));
    });

    let installPromise: Promise<void> | undefined;
    env.listeners['install']({
      waitUntil: (p: Promise<void>) => {
        installPromise = p;
      },
    });

    await expect(installPromise).rejects.toThrow();
    // Must NOT activate broken version and must clean up partial cache
    expect(env.skipWaiting).not.toHaveBeenCalled();
    expect(env.store.has('jira-dashboard-v4-0.14.3-offlinefail1')).toBe(false);
    // Existing offline V2 cache is 100% preserved
    expect(env.store.has('jira-dashboard-v4-0.14.2-existingv200')).toBe(true);
  });

  it('deletes old caches and claims clients on activate', async () => {
    const stampedCode = swCode.replace('__PWA_BUILD_ID__', '0.14.3-newbuild1234');
    const env = createFakeSwEnv(stampedCode);

    env.store.set('jira-dashboard-v3', new Map());
    env.store.set('jira-dashboard-v4-0.14.2-oldbuild0000', new Map());
    env.store.set('jira-dashboard-v4-0.14.3-newbuild1234', new Map());

    let activatePromise: Promise<void> | undefined;
    env.listeners['activate']({
      waitUntil: (p: Promise<void>) => {
        activatePromise = p;
      },
    });

    await activatePromise;

    expect(env.store.has('jira-dashboard-v3')).toBe(false);
    expect(env.store.has('jira-dashboard-v4-0.14.2-oldbuild0000')).toBe(false);
    expect(env.store.has('jira-dashboard-v4-0.14.3-newbuild1234')).toBe(true);
    expect(env.clientsClaim).toHaveBeenCalledTimes(1);
  });

  it('responds to SKIP_WAITING postMessage by calling self.skipWaiting()', () => {
    const env = createFakeSwEnv(swCode);
    expect(env.listeners['message']).toBeDefined();

    env.listeners['message']({ data: { type: 'SKIP_WAITING' } });
    expect(env.skipWaiting).toHaveBeenCalledTimes(1);
  });

  it('simulates navigation fetch event returning cached HTML immediately and updating cache in background', async () => {
    const env = createFakeSwEnv(swCode);
    env.fetch.mockResolvedValue(new Response('', { status: 200 }));
    env.store.set(
      'jira-dashboard-v4',
      new Map([['./', new Response('<html>cached shell</html>', { status: 200 })]])
    );
    env.fetch.mockResolvedValue(new Response('<html>fresh shell</html>', { status: 200 }));

    let respondWithPromise: Promise<Response> | null = null;
    const waitUntilPromises: Promise<unknown>[] = [];

    env.listeners['fetch']({
      request: {
        method: 'GET',
        url: 'https://example.com/app/task/HOME-1',
        mode: 'navigate',
      },
      respondWith: (p: Promise<Response>) => {
        respondWithPromise = p;
      },
      waitUntil: (p: Promise<unknown>) => {
        waitUntilPromises.push(p);
      },
    });

    expect(respondWithPromise).not.toBeNull();
    const servedResponse = await respondWithPromise!;

    // Must return the cached response immediately for instant shell startup
    expect(await servedResponse.text()).toBe('<html>cached shell</html>');
    expect(env.fetch).toHaveBeenCalled();

    await Promise.all(waitUntilPromises);
  });

  it('preserves active offline HTML cache and triggers SW update when versioned build sees newer HTML', async () => {
    const stampedCode = swCode
      .replace('__PWA_BUILD_ID__', '0.14.2-v1hash000000')
      .replace('/*__PWA_BUILD_ASSETS__*/ []', JSON.stringify(['./assets/index-v1.js']));
    const env = createFakeSwEnv(stampedCode);

    const cacheName = 'jira-dashboard-v4-0.14.2-v1hash000000';
    env.store.set(
      cacheName,
      new Map([
        ['./', new Response('<html><script src="./assets/index-v1.js"></script></html>', { status: 200 })],
      ])
    );

    // Server now serves V2 HTML pointing to index-v2.js (not in V1 cache)
    env.fetch.mockResolvedValue(
      new Response('<html><script src="./assets/index-v2.js"></script></html>', { status: 200 })
    );

    let respondWithPromise: Promise<Response> | null = null;
    const waitUntilPromises: Promise<unknown>[] = [];

    env.listeners['fetch']({
      request: {
        method: 'GET',
        url: 'https://example.com/',
        mode: 'navigate',
      },
      respondWith: (p: Promise<Response>) => {
        respondWithPromise = p;
      },
      waitUntil: (p: Promise<unknown>) => {
        waitUntilPromises.push(p);
      },
    });

    const served = await respondWithPromise!;
    expect(await served.text()).toContain('index-v1.js');

    await Promise.all(waitUntilPromises);

    // Must NOT poison V1 offline cache with V2 HTML
    const cachedRoot = env.store.get(cacheName)?.get('./');
    expect(await cachedRoot?.text()).toContain('index-v1.js');
    expect(env.store.get(cacheName)?.has('https://example.com/')).toBe(false);
    // Must proactively trigger atomic Service Worker update
    expect(env.registrationUpdate).toHaveBeenCalledTimes(1);
  });

  it('serves cached immutable /assets/ bundles directly from cache without redundant network fetch', async () => {
    const stampedCode = swCode
      .replace('__PWA_BUILD_ID__', '0.14.2-v1hash000000')
      .replace('/*__PWA_BUILD_ASSETS__*/ []', JSON.stringify(['./assets/index-v1.js']));
    const env = createFakeSwEnv(stampedCode);

    const assetUrl = 'https://example.com/assets/index-v1.js';
    env.store.set(
      'jira-dashboard-v4-0.14.2-v1hash000000',
      new Map([[assetUrl, new Response('console.log("cached v1");', { status: 200 })]])
    );

    let respondWithPromise: Promise<Response> | null = null;
    env.listeners['fetch']({
      request: {
        method: 'GET',
        url: assetUrl,
        mode: 'cors',
      },
      respondWith: (p: Promise<Response>) => {
        respondWithPromise = p;
      },
    });

    const served = await respondWithPromise!;
    expect(await served.text()).toBe('console.log("cached v1");');
    expect(env.fetch).not.toHaveBeenCalled();
  });

  it('uses ignoreVary: true on cache matches so CORS/proxy Vary headers never break offline assets', () => {
    expect(swCode).toContain('ignoreVary: true');
  });

  it('bypasses OAuth endpoints, well-known metadata, MCP, health, and cross-origin navigations so redirects never serve cached SPA shell', () => {
    const env = createFakeSwEnv(swCode);
    env.fetch.mockResolvedValue(new Response('', { status: 200 }));
    env.store.set(
      'jira-dashboard-v4',
      new Map([['./', new Response('<html>cached shell</html>', { status: 200 })]])
    );

    const bypassUrls = [
      'https://example.com/oauth/authorize?response_type=code&client_id=gemini-mcp-client',
      'https://example.com/oauth/token',
      'https://example.com/.well-known/oauth-authorization-server',
      'https://example.com/.well-known/oauth-protected-resource/mcp',
      'https://example.com/mcp',
      'https://example.com/sse',
      'https://example.com/messages?session_id=123',
      'https://example.com/health',
      'https://accounts.google.com/o/oauth2/v2/auth',
    ];

    for (const targetUrl of bypassUrls) {
      let respondWithCalled = false;
      env.listeners['fetch']({
        request: {
          method: 'GET',
          url: targetUrl,
          mode: 'navigate',
        },
        respondWith: () => {
          respondWithCalled = true;
        },
        waitUntil: () => {},
      });

      expect(respondWithCalled, `Expected SW to bypass ${targetUrl}`).toBe(false);
    }
    expect(env.fetch).not.toHaveBeenCalled();
  });
});
