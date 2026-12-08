import { chromium, type Browser, type Dialog, type Locator, type Page } from '@playwright/test';
import {
  PROBE_ACTION_CAP,
  PROBE_PAGE_CAP,
  compileControlPlaybook,
  compileRoutePlaybook,
  discoverRoutes,
  isDestructiveControl,
  isSearchField,
  outcomeFromChange,
  selectRoutes,
  wantsControlProbe,
  type StartupBlocker,
  type DiscoveredLink,
  type DiscoveredRoute,
  type ExploredControl,
  type PageSnapshot,
} from '../shared/explore.ts';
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
  instruction: string;
  routes: DiscoveredRoute[];
  controls: ExploredControl[];
  /** Paths that were opened for a button and field probe. */
  probedPaths: string[];
  /** True when this run tried buttons and search fields, not only links. */
  probed: boolean;
  playbook: Omit<Playbook, 'id' | 'updatedAt'> | null;
};

const jobs = new Map<string, RouteExploration>();

export function getRouteExploration(id: string) {
  return jobs.get(id) ?? null;
}

export function beginRouteExploration(id: string, startUrl: string, accountId: string, instruction: string) {
  const job: RouteExploration = {
    id,
    status: 'running',
    startedAt: new Date().toISOString(),
    startUrl,
    accountId,
    instruction,
    routes: [],
    controls: [],
    probedPaths: [],
    probed: false,
    playbook: null,
  };
  jobs.set(id, job);
  return job;
}

async function controlName(locator: Locator) {
  return locator.evaluate((element) => {
    const node = element as HTMLElement;
    const aria = node.getAttribute('aria-label')?.replace(/\s+/g, ' ').trim() ?? '';
    const text = (node.innerText || node.textContent || '').replace(/\s+/g, ' ').trim();
    const value = element instanceof HTMLInputElement ? element.value.replace(/\s+/g, ' ').trim() : '';
    return (aria || text || value).slice(0, 80);
  });
}

export async function snapshot(page: Page): Promise<PageSnapshot> {
  const dialogs = page.getByRole('dialog');
  let dialog = '';
  if ((await dialogs.count().catch(() => 0)) > 0 && (await dialogs.first().isVisible().catch(() => false))) {
    dialog = (await dialogs.first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 120);
  }
  const headings = page.getByRole('heading');
  const heading =
    (await headings.count().catch(() => 0)) > 0
      ? (await headings.first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 80)
      : '';
  return { href: page.url(), dialog, heading };
}

export async function settle(page: Page) {
  let previous = '';
  let stable = 0;
  for (let attempt = 0; attempt < 8 && stable < 2; attempt += 1) {
    const href = page.url();
    if (href === previous) stable += 1;
    else {
      previous = href;
      stable = 0;
    }
    await page.waitForTimeout(250);
  }
}

/** Close a dialog that was already open, such as a What's new panel, before any control is tried. */
export async function closeStartupDialog(page: Page): Promise<StartupBlocker | null> {
  const dialog = page.getByRole('dialog').first();
  if (!(await dialog.isVisible().catch(() => false))) return null;
  const buttons = dialog.getByRole('button');
  const count = Math.min(await buttons.count(), 8);
  let closeName = '';
  for (let index = 0; index < count; index += 1) {
    const name = (await controlName(buttons.nth(index)).catch(() => '')).trim();
    if (!name || isDestructiveControl(name)) continue;
    if (/close|dismiss|not now|got it|skip/i.test(name)) {
      closeName = name;
      break;
    }
  }
  await page.keyboard.press('Escape').catch(() => undefined);
  await page.waitForTimeout(250);
  if (!(await dialog.isVisible().catch(() => false))) return { action: 'press', key: 'Escape' };
  if (closeName) {
    await dialog.getByRole('button', { name: closeName, exact: true }).first().click({ timeout: 2_000, noWaitAfter: true }).catch(() => undefined);
    await page.waitForTimeout(250);
    if (!(await dialog.isVisible().catch(() => false))) return { action: 'click', name: closeName };
  }
  return null;
}

async function restore(page: Page, url: string, prepare: StartupBlocker | null) {
  await page.keyboard.press('Escape').catch(() => undefined);
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15_000 }).catch(() => undefined);
  await settle(page);
  if (prepare) await closeStartupDialog(page);
  await settle(page);
}

type FoundControl = { name: string; role: 'button' | 'textbox'; action: 'click' | 'fill'; targetBy: 'role' | 'placeholder' };

async function listControls(page: Page): Promise<FoundControl[]> {
  const found: FoundControl[] = [];
  const seen = new Set<string>();
  const buttons = page.getByRole('button');
  const buttonCount = Math.min(await buttons.count(), 40);
  for (let index = 0; index < buttonCount && found.length < 12; index += 1) {
    const button = buttons.nth(index);
    if (!(await button.isVisible().catch(() => false))) continue;
    if (await button.isDisabled().catch(() => false)) continue;
    const name = await controlName(button).catch(() => '');
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    found.push({ name, role: 'button', action: 'click', targetBy: 'role' });
  }

  const fields = page.getByRole('textbox');
  const fieldCount = Math.min(await fields.count(), 20);
  let searches = 0;
  for (let index = 0; index < fieldCount && searches < 2; index += 1) {
    const field = fields.nth(index);
    if (!(await field.isVisible().catch(() => false))) continue;
    const type = await field.evaluate((element) => (element instanceof HTMLInputElement ? element.type : '')).catch(() => '');
    if (type === 'password' || type === 'email' || type === 'file') continue;
    const name = await controlName(field).catch(() => '');
    const placeholder = ((await field.getAttribute('placeholder')) || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const namedSearch = isSearchField(name);
    const placeholderSearch = isSearchField(placeholder);
    if (!namedSearch && !placeholderSearch) continue;
    const label = namedSearch ? name : placeholder;
    const key = label.toLowerCase();
    if (!label || seen.has(key)) continue;
    seen.add(key);
    searches += 1;
    found.push({
      name: label,
      role: 'textbox',
      action: 'fill',
      targetBy: namedSearch ? 'role' : 'placeholder',
    });
  }
  return found;
}

/** Try safe buttons and search fields. Delete, pay, and send are listed and left unclicked. */
export async function collectControls(page: Page, route: DiscoveredRoute, remaining: number): Promise<ExploredControl[]> {
  await settle(page);
  const prepare = await closeStartupDialog(page);
  await settle(page);
  let pageUrl = route.url;
  try {
    const here = new URL(page.url());
    if (here.origin === new URL(route.url).origin) pageUrl = here.href;
  } catch {
    pageUrl = route.url;
  }
  const dialogStillOpen = await page.getByRole('dialog').first().isVisible().catch(() => false);
  const listed = await listControls(page);
  const controls: ExploredControl[] = [];
  let left = remaining;
  let nativeDialog = false;
  const onDialog = (dialog: Dialog) => {
    nativeDialog = true;
    return dialog.dismiss();
  };
  page.on('dialog', onDialog);
  try {
    for (const control of listed) {
      const base = {
        pagePath: route.path,
        pageUrl: route.url,
        pageLabel: route.label,
        name: control.name,
        role: control.role,
        action: control.action,
        targetBy: control.targetBy,
        outcome: null,
        prepare,
      };
      if (dialogStillOpen && !prepare) {
        controls.push({ ...base, status: 'unchanged', detail: 'Covered by a dialog that stayed open' });
        continue;
      }
      if (isDestructiveControl(control.name)) {
        controls.push({ ...base, status: 'destructive', detail: 'Not clicked · delete, pay, and send are left alone' });
        continue;
      }
      if (left <= 0) {
        controls.push({ ...base, status: 'budget', detail: `Not tried · ${PROBE_ACTION_CAP} controls were already tried` });
        continue;
      }
      left -= 1;
      nativeDialog = false;
      const before = await snapshot(page);
      let clicked = true;
      try {
        if (control.action === 'fill') {
          const field =
            control.targetBy === 'placeholder'
              ? page.getByPlaceholder(control.name, { exact: true })
              : page.getByRole('textbox', { name: control.name, exact: true });
          await field.first().fill('sightline', { timeout: 4_000 });
          await field.first().press('Enter', { timeout: 4_000 });
        } else {
          await page.getByRole('button', { name: control.name, exact: true }).first().click({ timeout: 4_000, noWaitAfter: true });
        }
        await page.waitForTimeout(500);
      } catch {
        clicked = false;
      }
      const after = await snapshot(page);
      const outcome = !clicked ? null : nativeDialog ? { kind: 'dialog' as const } : outcomeFromChange(before, after);
      if (!clicked) {
        controls.push({ ...base, status: 'unchanged', detail: 'Could not be clicked' });
      } else if (!outcome) {
        controls.push({ ...base, status: 'unchanged', detail: 'No visible change' });
      } else if (outcome.kind === 'url-path') {
        controls.push({ ...base, status: 'kept', detail: `Opened ${outcome.path}`, outcome });
      } else if (outcome.kind === 'url-contains') {
        controls.push({ ...base, status: 'kept', detail: `URL contains ${outcome.value}`, outcome });
      } else if (outcome.kind === 'dialog') {
        controls.push({ ...base, status: 'kept', detail: 'A dialog opened', outcome });
      } else {
        controls.push({ ...base, status: 'kept', detail: `Showed “${outcome.text}”`, outcome });
      }
      await restore(page, pageUrl, prepare);
    }
  } finally {
    page.off('dialog', onDialog);
  }
  return controls;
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
    if (wantsControlProbe(job.instruction)) {
      const pages = selectRoutes(routes, job.instruction).routes.slice(0, PROBE_PAGE_CAP);
      if (pages.length === 0) throw new Error(selectRoutes(routes, job.instruction).summary);
      let remaining = PROBE_ACTION_CAP;
      const controls: ExploredControl[] = [];
      for (const route of pages) {
        await page.goto(route.url, { waitUntil: 'domcontentloaded', timeout: 20_000 });
        await page.waitForLoadState('networkidle', { timeout: 8_000 }).catch(() => undefined);
        const found = await collectControls(page, route, remaining);
        controls.push(...found);
        remaining -= found.filter((control) => control.status === 'kept' || control.status === 'unchanged').length;
      }
      job.controls = controls;
      job.probedPaths = pages.map((route) => route.path);
      job.probed = true;
      const kept = controls.filter((control) => control.status === 'kept');
      job.playbook = kept.length
        ? compileControlPlaybook({ startUrl: job.startUrl, accountId: job.accountId, controls: kept })
        : null;
    } else {
      job.playbook = compileRoutePlaybook({ startUrl: job.startUrl, accountId: job.accountId, routes });
    }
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
