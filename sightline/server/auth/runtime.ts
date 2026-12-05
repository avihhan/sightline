import { chromium, type Browser, type BrowserContext } from '@playwright/test';
import { DESKTOP_VIEWPORT } from '../../shared/types.ts';
import type { Account } from '../accounts.ts';
import { loadSession, saveSession, type StorageState } from '../sessions.ts';

const viewport = { width: DESKTOP_VIEWPORT.width, height: DESKTOP_VIEWPORT.height };

export class SessionRuntime {
  private contexts = new Map<string, BrowserContext>();

  constructor(private browser: Browser) {}

  async acquire(account: Account, behavior: 'reuse' | 'fresh'): Promise<BrowserContext> {
    if (behavior === 'fresh') {
      await this.contexts.get(account.id)?.close().catch(() => undefined);
      const context = await this.browser.newContext({ viewport });
      this.contexts.set(account.id, context);
      return context;
    }
    const existing = this.contexts.get(account.id);
    if (existing) return existing;
    const saved = loadSession(account.id);
    const context = await this.browser.newContext({ viewport, storageState: saved ?? undefined });
    this.contexts.set(account.id, context);
    return context;
  }

  async remember(account: Account, context: BrowserContext) {
    const state = await context.storageState();
    saveSession(account.id, account.origin, state);
    this.contexts.set(account.id, context);
  }

  async replace(account: Account, state: StorageState): Promise<BrowserContext> {
    await this.contexts.get(account.id)?.close().catch(() => undefined);
    const context = await this.browser.newContext({ viewport, storageState: state });
    this.contexts.set(account.id, context);
    saveSession(account.id, account.origin, state);
    return context;
  }

  async close() {
    for (const context of this.contexts.values()) await context.close().catch(() => undefined);
    this.contexts.clear();
  }
}

export async function openAssistedWindow(state: StorageState) {
  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext({ viewport, storageState: state });
  const page = await context.newPage();
  return { browser, context, page };
}
