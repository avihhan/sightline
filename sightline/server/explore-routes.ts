import { chromium, type Browser, type Page } from '@playwright/test';
import { compileRoutePlaybook, discoverRoutes, type DiscoveredLink, type DiscoveredRoute } from '../shared/explore.ts';
import type { Playbook } from '../shared/playbooks.ts';
import { DESKTOP_VIEWPORT } from '../shared/types.ts';
import { getAccount } from './accounts.ts';
import { establishSession } from './auth/manager.ts';
import { SessionRuntime } from './auth/runtime.ts';

const viewport = { width: DESKTOP_VIEWPORT.width, height: DESKTOP_VIEWPORT.height };

export type RouteExploration = {
  id: string;
  status: 'running' | 'ready' | 'failed';
  startedAt: string;
  finishedAt?: string;
  error?: string;
  startUrl: string;
  accountId: string;
  routes: DiscoveredRoute[];
  playbook: Omit<Playbook, 'id' | 'updatedAt'> | null;
};

const jobs = new Map<string, RouteExploration>();

export function getRouteExploration(id: string) {
  return jobs.get(id) ?? null;
}

export function beginRouteExploration(id: string, startUrl: string, accountId: string) {
  const job: RouteExploration = {
    id,
    status: 'running',
    startedAt: new Date().toISOString(),
    startUrl,
    accountId,
    routes: [],
    playbook: null,
  };
  jobs.set(id, job);
  return job;
}

async function readLinks(page: Page): Promise<DiscoveredLink[]> {
  return page.locator('a[href]').evaluateAll((elements) =>
    elements.slice(0, 400).map((element) => ({
      href: (element as HTMLAnchorElement).href,
      label: (element.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80),
      nav: Boolean(element.closest('nav, header, [role="navigation"]')),
    })),
  );
}

export async function runRouteExploration(id: string, maxPages: number) {
  const job = jobs.get(id);
  if (!job) return;
  let browser: Browser | null = null;
  let runtime: SessionRuntime | null = null;
  try {
    browser = await chromium.launch({ headless: true });
    runtime = new SessionRuntime(browser);
    const account = job.accountId ? getAccount(job.accountId) : null;
    if (job.accountId && !account) throw new Error('Choose an account that still exists.');
    const context = account ? await runtime.acquire(account, 'reuse') : await browser.newContext({ viewport });
    let page = await context.newPage();
    await page.goto(job.startUrl, { waitUntil: 'domcontentloaded', timeout: 20_000 });
    if (account) {
      const established = await establishSession({
        page,
        account,
        block: {
          id: 'explore_login',
          type: 'authentication',
          accountId: account.id,
          session: 'reuse',
          fallback: 'pause',
        },
        runtime,
        skipReuse: false,
      });
      if (!established.ok) throw new Error(established.detail || 'Sign-in did not finish.');
      page = established.page;
    }
    const start = new URL(job.startUrl);
    if (!page.url().startsWith(start.origin)) {
      await page.goto(job.startUrl, { waitUntil: 'domcontentloaded', timeout: 20_000 });
    }
    await page.waitForLoadState('networkidle', { timeout: 8_000 }).catch(() => undefined);
    const routes = discoverRoutes(page.url().startsWith('http') ? page.url() : job.startUrl, await readLinks(page), maxPages);
    if (routes.length === 0) throw new Error('No routes were found on the page.');
    job.routes = routes;
    job.playbook = compileRoutePlaybook({ startUrl: job.startUrl, accountId: job.accountId, routes });
    job.status = 'ready';
  } catch (error) {
    job.status = 'failed';
    job.error = error instanceof Error ? error.message : 'The route map failed.';
  } finally {
    job.finishedAt = new Date().toISOString();
    await runtime?.close();
    await browser?.close().catch(() => undefined);
  }
}
