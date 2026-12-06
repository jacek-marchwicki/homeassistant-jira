/**
 * Test environment setup for Vitest.
 * Provides a standard in-memory Storage implementation compatible across all Node versions.
 */

class MockStorage implements Storage {
  private store: Record<string, string> = {};

  get length(): number {
    return Object.keys(this.store).length;
  }

  clear(): void {
    this.store = {};
  }

  getItem(key: string): string | null {
    return this.store[key] ?? null;
  }

  key(index: number): string | null {
    return Object.keys(this.store)[index] ?? null;
  }

  removeItem(key: string): void {
    delete this.store[key];
  }

  setItem(key: string, value: string): void {
    this.store[key] = String(value);
  }
}

const storage = new MockStorage();

Object.defineProperty(window, 'localStorage', {
  value: storage,
  configurable: true,
  writable: true,
});

Object.defineProperty(globalThis, 'localStorage', {
  value: storage,
  configurable: true,
  writable: true,
});

import { afterEach } from 'vitest';
import { useI18nStore } from '../i18n/i18nStore.ts';

afterEach(() => {
  delete (window as unknown as Record<string, unknown>).__KIOSK_APP_LOCALE__;
  useI18nStore.getState().resetForTesting();
});
