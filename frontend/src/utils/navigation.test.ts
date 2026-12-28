import { describe, it, expect, beforeEach } from 'vitest';
import {
  parseRoute,
  buildPath,
  stripBasePath,
  pushRoute,
  replaceRoute,
  closeOverlayRoute,
  getCurrentRoute,
  buildHref,
  buildTaskUrl,
  shouldHandleNavigation,
} from './navigation';

describe('navigation routes', () => {
  it('parses view, task, create and root routes', () => {
    expect(parseRoute('/')).toEqual({ kind: 'root' });
    expect(parseRoute('/board')).toEqual({ kind: 'root' });
    expect(parseRoute('/backlog/')).toEqual({ kind: 'view', view: 'backlog' });
    expect(parseRoute('/people')).toEqual({ kind: 'view', view: 'people' });
    expect(parseRoute('/task/HOME-123')).toEqual({ kind: 'task', key: 'HOME-123' });
    expect(parseRoute('/create')).toEqual({ kind: 'create' });
    expect(parseRoute('/status')).toEqual({ kind: 'status' });
    expect(parseRoute('/nonsense')).toEqual({ kind: 'root' });
    expect(parseRoute('/task')).toEqual({ kind: 'root' });
    expect(parseRoute('/task/%E0%A4%A')).toEqual({ kind: 'root' });
  });

  it('builds paths that round-trip', () => {
    expect(buildPath({ kind: 'task', key: 'HOME-123' })).toBe('/task/HOME-123');
    expect(buildPath({ kind: 'view', view: 'people' })).toBe('/people');
    expect(buildPath({ kind: 'create' })).toBe('/create');
    expect(buildPath({ kind: 'status' })).toBe('/status');
    expect(buildPath({ kind: 'root' })).toBe('/');
    expect(parseRoute(buildPath({ kind: 'task', key: 'A B-1' }))).toEqual({
      kind: 'task',
      key: 'A B-1',
    });
  });

  it('strips Ingress base path', () => {
    const base = '/api/hassio_ingress/tok';
    expect(stripBasePath(`${base}/task/HOME-1`, base)).toBe('/task/HOME-1');
    expect(stripBasePath(base, base)).toBe('/');
    expect(stripBasePath('/task/HOME-1', '')).toBe('/task/HOME-1');
  });
});

describe('navigation history', () => {
  beforeEach(() => {
    window.history.replaceState(null, '', '/people');
  });

  it('pushes entries and reads the current route', () => {
    pushRoute({ kind: 'task', key: 'HOME-9' });
    expect(window.location.pathname).toBe('/task/HOME-9');
    expect(getCurrentRoute()).toEqual({ kind: 'task', key: 'HOME-9' });
  });

  it('does not push duplicate entries', () => {
    const before = window.history.length;
    pushRoute({ kind: 'view', view: 'people' });
    expect(window.history.length).toBe(before);
  });

  it('replaces the URL on deep-linked overlay close', () => {
    window.history.replaceState(null, '', '/task/HOME-1');
    closeOverlayRoute({ kind: 'view', view: 'people' });
    expect(window.location.pathname).toBe('/people');
  });

  it('replaceRoute swaps the current URL', () => {
    replaceRoute({ kind: 'view', view: 'backlog' });
    expect(window.location.pathname).toBe('/backlog');
  });

  it('parses and builds the settings route', () => {
    expect(parseRoute('/settings')).toEqual({ kind: 'settings' });
    expect(parseRoute('/settings/extra')).toEqual({ kind: 'root' });
    expect(buildPath({ kind: 'settings' })).toBe('/settings');
  });

  it('parses and builds the stats route', () => {
    expect(parseRoute('/stats')).toEqual({ kind: 'stats' });
    expect(parseRoute('/stats/extra')).toEqual({ kind: 'root' });
    expect(buildPath({ kind: 'stats' })).toBe('/stats');
  });

  it('buildHref generates full URLs with or without base path', () => {
    expect(buildHref({ kind: 'view', view: 'backlog' })).toBe('/backlog');
    expect(buildHref({ kind: 'task', key: 'HOME-123' })).toBe('/task/HOME-123');
    expect(buildHref({ kind: 'create' })).toBe('/create');
    expect(buildHref({ kind: 'status' })).toBe('/status');
    expect(buildHref({ kind: 'settings' })).toBe('/settings');
    expect(buildHref({ kind: 'stats' })).toBe('/stats');
  });

  it('buildTaskUrl builds absolute Home Tasks Manager task URL including Ingress base path when active', () => {
    window.history.replaceState(null, '', '/board');
    expect(buildTaskUrl('HOME-123')).toBe(`${window.location.origin}/task/HOME-123`);

    window.history.replaceState(null, '', '/api/hassio_ingress/tok-xyz/board');
    expect(buildTaskUrl('HOME-123')).toBe(
      `${window.location.origin}/api/hassio_ingress/tok-xyz/task/HOME-123`
    );
  });

  it('shouldHandleNavigation accurately distinguishes plain left clicks from modified or right clicks', () => {
    // Normal primary left click
    expect(
      shouldHandleNavigation({
        button: 0,
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        defaultPrevented: false,
      } as unknown as React.MouseEvent)
    ).toBe(true);

    // Right click (button 2)
    expect(
      shouldHandleNavigation({
        button: 2,
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        defaultPrevented: false,
      } as unknown as React.MouseEvent)
    ).toBe(false);

    // Middle click (button 1)
    expect(
      shouldHandleNavigation({
        button: 1,
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        defaultPrevented: false,
      } as unknown as React.MouseEvent)
    ).toBe(false);

    // Left click with Ctrl/Meta/Shift/Alt
    expect(
      shouldHandleNavigation({
        button: 0,
        ctrlKey: true,
        altKey: false,
        metaKey: false,
        shiftKey: false,
        defaultPrevented: false,
      } as unknown as React.MouseEvent)
    ).toBe(false);

    expect(
      shouldHandleNavigation({
        button: 0,
        metaKey: true,
        ctrlKey: false,
        altKey: false,
        shiftKey: false,
        defaultPrevented: false,
      } as unknown as React.MouseEvent)
    ).toBe(false);

    expect(
      shouldHandleNavigation({
        button: 0,
        shiftKey: true,
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        defaultPrevented: false,
      } as unknown as React.MouseEvent)
    ).toBe(false);

    expect(
      shouldHandleNavigation({
        button: 0,
        altKey: true,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        defaultPrevented: false,
      } as unknown as React.MouseEvent)
    ).toBe(false);

    // Already default prevented
    expect(
      shouldHandleNavigation({
        button: 0,
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        defaultPrevented: true,
      } as unknown as React.MouseEvent)
    ).toBe(false);
  });
});
