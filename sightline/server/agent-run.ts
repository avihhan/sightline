import { chromium, type Browser, type Page } from '@playwright/test';
import { AGENT_PAGE_CAP, buttonsForMap, caseFromJourneys, changedRegionTarget, effectsFromChange, planJourneys, playbookFromCase, type MapPage, type PageSignal, type PlannedJourney, type RegionProbe } from '../shared/agent.ts';
import { discoverRoutes, type DiscoveredLink } from '../shared/explore.ts';
import type { Playbook } from '../shared/playbooks.ts';
import { DESKTOP_VIEWPORT, type CaseResult, type ElementTarget, type TestCase } from '../shared/types.ts';
import { getAccount, type Account } from './accounts.ts';
import { looksSignedOut } from './auth/detect.ts';
import { establishSession } from './auth/manager.ts';
import { SessionRuntime } from './auth/runtime.ts';
import { closeStartupDialog, settle } from './explore-routes.ts';
import { runInteraction } from './blocks/interaction.ts';
import { runCases } from './orchestrator.ts';

const viewport = { width: DESKTOP_VIEWPORT.width, height: DESKTOP_VIEWPORT.height };

export type PromptExploration = {
  id: string;
  status: 'running' | 'ready' | 'failed';
  startedAt: string;
  finishedAt?: string;
  error?: string;
  startUrl: string;
  accountId: string;
  prompt: string;
  summary: string;
  pages: MapPage[];
  testCase: Omit<TestCase, 'id' | 'updatedAt'> | null;
  caseResult: CaseResult | null;
  playbook: Omit<Playbook, 'id' | 'updatedAt'> | null;
};

const jobs = new Map<string, PromptExploration>();

export function getPromptExploration(id: string) {
  return jobs.get(id) ?? null;
}

export function beginPromptExploration(id: string, startUrl: string, accountId: string, prompt: string) {
  const job: PromptExploration = {
    id,
    status: 'running',
    startedAt: new Date().toISOString(),
    startUrl,
    accountId,
    prompt,
    summary: '',
    pages: [],
    testCase: null,
    caseResult: null,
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

async function controlName(locator: ReturnType<Page['getByRole']>) {
  return locator.evaluate((element) => {
    const node = element as HTMLElement;
    const labelled = node.getAttribute('aria-label')?.replace(/\s+/g, ' ').trim() ?? '';
    const text = (node.innerText || node.textContent || '').replace(/\s+/g, ' ').trim();
    return (labelled || text).slice(0, 80);
  });
}

async function readMapPage(page: Page): Promise<MapPage> {
  await settle(page);
  const prepare = await closeStartupDialog(page);
  await settle(page);
  const here = new URL(page.url());
  const headings: string[] = [];
  const headingLocator = page.getByRole('heading');
  const headingCount = Math.min(await headingLocator.count().catch(() => 0), 6);
  for (let index = 0; index < headingCount; index += 1) {
    const text = (await headingLocator.nth(index).innerText().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 80);
    if (text && !headings.includes(text)) headings.push(text);
  }
  const buttons: MapPage['buttons'] = [];
  const seen = new Set<string>();
  const buttonLocator = page.getByRole('button');
  const buttonCount = Math.min(await buttonLocator.count().catch(() => 0), 40);
  for (let index = 0; index < buttonCount; index += 1) {
    const button = buttonLocator.nth(index);
    if (!(await button.isVisible().catch(() => false))) continue;
    if (await button.isDisabled().catch(() => false)) continue;
    const name = (await controlName(button).catch(() => '')).trim();
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    buttons.push({ name });
  }
  const keptButtons = buttonsForMap(buttons);
  const fields: MapPage['fields'] = [];
  const fieldLocator = page.getByRole('textbox');
  const fieldCount = Math.min(await fieldLocator.count().catch(() => 0), 12);
  for (let index = 0; index < fieldCount && fields.length < 6; index += 1) {
    const field = fieldLocator.nth(index);
    if (!(await field.isVisible().catch(() => false))) continue;
    const type = await field.evaluate((element) => (element instanceof HTMLInputElement ? element.type : '')).catch(() => '');
    if (type === 'password' || type === 'file' || type === 'hidden') continue;
    const name = (await controlName(field).catch(() => '')).trim();
    const placeholder = ((await field.getAttribute('placeholder')) || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const label = name || placeholder;
    if (!label || seen.has(label.toLowerCase())) continue;
    seen.add(label.toLowerCase());
    fields.push({ name: label, targetBy: name ? 'role' : 'placeholder' });
  }
  const path = here.pathname.length > 1 ? here.pathname.replace(/\/+$/, '') : here.pathname || '/';
  return {
    url: here.href,
    path,
    label: headings[0] || path,
    headings,
    buttons: keptButtons,
    fields,
    prepare,
  };
}

const READ_SIGNAL = `(() => {
  const visible = (element) => {
    const box = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return box.width > 0 && box.height > 0 && style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity) > 0.05;
  };
  const nameOf = (element) => (element.getAttribute('aria-label') || element.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 80);
  const dialog = [...document.querySelectorAll('[role="dialog"]')].find(visible);
  const headings = [...document.querySelectorAll('h1, h2, [role="heading"]')].filter(visible).map(nameOf).filter(Boolean).slice(0, 6);
  const panel = [...document.querySelectorAll('aside, [role="menu"], [role="listbox"]')].find((element) => visible(element) && nameOf(element).length > 1);
  const texts = panel ? [nameOf(panel)].filter((item) => item.length > 1 && item.length <= 80) : [];
  const pressed = {};
  const expanded = {};
  let closeName = null;
  for (const button of document.querySelectorAll('button')) {
    if (!visible(button)) continue;
    const name = nameOf(button);
    if (!name) continue;
    const pressedValue = button.getAttribute('aria-pressed');
    if (pressedValue) pressed[name] = pressedValue;
    const expandedValue = button.getAttribute('aria-expanded');
    if (expandedValue) expanded[name] = expandedValue;
    if (!closeName && /^(close|dismiss)\\b/i.test(name)) closeName = name;
  }
  const url = new URL(location.href);
  const path = url.pathname.length > 1 ? url.pathname.replace(/\\/+$/, '') : url.pathname || '/';
  return { path, search: url.search, dialog: dialog ? nameOf(dialog).slice(0, 80) : '', headings, texts, pressed, expanded, closeName };
})()`;

async function readSignal(page: Page): Promise<PageSignal> {
  return page.evaluate(READ_SIGNAL);
}

const emptyRegion = (): RegionProbe => ({ controlText: '', dialogText: '', panelText: '', panelTag: '', panelLabel: '' });

/** Text inside the control, an open dialog, and a panel named like the control. */
async function readRegion(page: Page, controlName: string, role: 'button' | 'textbox'): Promise<RegionProbe> {
  const probe = await page.evaluate(({ name, role: controlRole }) => {
    const norm = (value: string | null | undefined) => (value || '').replace(/\s+/g, ' ').trim();
    const visible = (element: Element) => {
      const style = getComputedStyle(element);
      const box = element.getBoundingClientRect();
      return style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity) > 0.1 && box.width > 2 && box.height > 2;
    };
    const textOf = (element: Element) => {
      if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) return element.value;
      return (element as HTMLElement).innerText || '';
    };
    const named = (element: Element) => norm(element.getAttribute('aria-label') || element.getAttribute('placeholder') || (element as HTMLElement).innerText);
    const controls = [...document.querySelectorAll(controlRole === 'button' ? 'button' : 'input, textarea')].filter(visible);
    const control = controls.find((element) => named(element) === name) ?? null;
    const dialog = [...document.querySelectorAll('[role="dialog"], dialog')].find(visible) ?? null;
    const controlBox = control?.getBoundingClientRect();
    const panels = [...document.querySelectorAll('[aria-label]')].filter((element) => {
      if (!visible(element) || element === control) return false;
      if (norm(element.getAttribute('aria-label')) !== name) return false;
      const box = element.getBoundingClientRect();
      if (!controlBox) return true;
      return box.width * box.height > controlBox.width * controlBox.height * 1.4;
    });
    panels.sort((left, right) => {
      const a = left.getBoundingClientRect();
      const b = right.getBoundingClientRect();
      return b.width * b.height - a.width * a.height;
    });
    const panel = panels[0] ?? null;
    return {
      controlText: control ? textOf(control).slice(0, 2000) : '',
      dialogText: dialog ? textOf(dialog).slice(0, 2000) : '',
      panelText: panel ? textOf(panel).slice(0, 2000) : '',
      panelTag: panel ? panel.tagName.toLowerCase() : '',
      panelLabel: panel ? norm(panel.getAttribute('aria-label')) : '',
    };
  }, { name: controlName, role }).catch(() => emptyRegion());
  return probe;
}

function controlTarget(journey: PlannedJourney): ElementTarget | null {
  if (journey.click) return { by: 'role', role: 'button', value: journey.click, exact: true };
  if (journey.fill) return { by: journey.fill.targetBy, role: 'textbox', value: journey.fill.name, exact: true };
  return null;
}

async function needsHover(page: Page, name: string) {
  const expression = `((name) => {
    const button = [...document.querySelectorAll('button')].find((element) => (element.getAttribute('aria-label') || '').replace(/\\s+/g, ' ').trim() === name);
    if (!button) return false;
    const parent = button.parentElement;
    const style = parent ? getComputedStyle(parent) : null;
    const hiddenParent = Boolean(style && (parent.inert || style.pointerEvents === 'none' || Number(style.opacity) < 0.2));
    return hiddenParent || String(button.className).includes('opacity-0');
  })(${JSON.stringify(name)})`;
  return page.evaluate(expression).catch(() => false) as Promise<boolean>;
}

/** Try each control and keep the change it made, so the test case checks that change. */
async function observeJourneys(page: Page, journeys: PlannedJourney[]) {
  for (const journey of journeys) {
    const controlName = journey.click || journey.fill?.name;
    if (!controlName) continue;
    await page.goto(journey.url, { waitUntil: 'domcontentloaded', timeout: 20_000 }).catch(() => undefined);
    await settle(page);
    if (journey.prepare) await closeStartupDialog(page);
    const before = await readSignal(page);
    const control = controlTarget(journey);
    const beforeRegion = control ? await readRegion(page, control.value, journey.click ? 'button' : 'textbox') : emptyRegion();
    try {
      if (journey.click) {
        journey.hover = await needsHover(page, journey.click);
        await runInteraction(page, {
          id: 'probe',
          type: 'interaction',
          kind: 'click',
          target: { by: 'role', role: 'button', value: journey.click, exact: true },
          value: '',
          timeoutMs: 8_000,
          onFailure: 'continue',
        }, {});
      } else if (journey.fill) {
        await runInteraction(page, {
          id: 'probe',
          type: 'interaction',
          kind: 'fill',
          target: { by: journey.fill.targetBy, role: 'textbox', value: journey.fill.name, exact: true },
          value: 'sightline',
          timeoutMs: 8_000,
          onFailure: 'continue',
        }, {});
        if (journey.pressEnter) await page.keyboard.press('Enter');
      }
      await page.waitForTimeout(400);
      const after = await readSignal(page);
      journey.effects = effectsFromChange(before, after, controlName);
      if (control) {
        const afterRegion = await readRegion(page, control.value, journey.click ? 'button' : 'textbox');
        journey.visualRegion = changedRegionTarget(beforeRegion, afterRegion, control) ?? undefined;
      }
      const close = journey.effects.find((effect) => effect.kind === 'close');
      if (close?.kind === 'close') {
        await page.getByRole('button', { name: close.name, exact: true }).click({ timeout: 2_000 }).catch(() => undefined);
      }
    } catch {
      journey.effects = [{ kind: 'unchanged', name: controlName }];
    }
  }
}

export const AGENT_MAP_PAGE_MAX = 24;

export type MappedRoute = { url: string; path: string; label: string; nav: boolean };
export type MappedPage = MapPage & { routes: MappedRoute[] };

function pageLimit(maxPages: number | undefined) {
  if (maxPages == null || !Number.isFinite(maxPages)) return AGENT_PAGE_CAP;
  return Math.min(AGENT_MAP_PAGE_MAX, Math.max(1, Math.floor(maxPages)));
}

/** BFS the same way prompt exploration does, and keep the routes found on each page. */
async function crawlPages(page: Page, startUrl: string, maxPages: number): Promise<MappedPage[]> {
  const start = new URL(startUrl);
  const pages: MappedPage[] = [];
  const seen = new Set<string>();
  const queue: string[] = [];
  const visit = async (url: string) => {
    if (pages.length >= maxPages) return;
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20_000 }).catch(() => undefined);
    await page.waitForLoadState('networkidle', { timeout: 8_000 }).catch(() => undefined);
    if (!page.url().startsWith(start.origin)) return;
    const mapped = await readMapPage(page);
    if (seen.has(mapped.path)) return;
    seen.add(mapped.path);
    const links = await readLinks(page);
    const found = discoverRoutes(page.url(), links, 24);
    pages.push({
      ...mapped,
      routes: found.map((route) => ({ url: route.url, path: route.path, label: route.label, nav: route.nav })),
    });
    const ordered = [...found.filter((route) => route.nav), ...found.filter((route) => !route.nav)];
    for (const route of ordered) {
      if (!seen.has(route.path) && !queue.includes(route.url)) queue.push(route.url);
    }
  };
  await visit(page.url().startsWith('http') ? page.url() : startUrl);
  while (queue.length && pages.length < maxPages) {
    const next = queue.shift() as string;
    await visit(next);
  }
  if (pages.length === 0) throw new Error('No pages were mapped.');
  return pages;
}

async function crawlPrepared(page: Page, startUrl: string, account: Account | null, maxPages: number) {
  const start = new URL(startUrl);
  if (!page.url().startsWith(start.origin)) {
    await page.goto(startUrl, { waitUntil: 'domcontentloaded', timeout: 20_000 });
  }
  await page.waitForLoadState('networkidle', { timeout: 8_000 }).catch(() => undefined);
  const signInPage = !account && (await looksSignedOut(page));
  const pages = await crawlPages(page, startUrl, maxPages);
  return { pages, signInPage };
}

/**
 * Open the site, sign in when an account is given, and map up to maxPages (default 8, cap 24).
 * Pass page to crawl a browser the caller already opened and will keep using.
 */
export async function mapSite(options: {
  startUrl: string;
  account: Account | null;
  maxPages?: number;
  page?: Page;
}) {
  const maxPages = pageLimit(options.maxPages);
  if (options.page) return crawlPrepared(options.page, options.startUrl, options.account, maxPages);
  let browser: Browser | null = null;
  let runtime: SessionRuntime | null = null;
  try {
    browser = await chromium.launch({ headless: true });
    runtime = new SessionRuntime(browser);
    const account = options.account;
    const context = account ? await runtime.acquire(account, 'reuse') : await browser.newContext({ viewport });
    let page = await context.newPage();
    await page.goto(options.startUrl, { waitUntil: 'domcontentloaded', timeout: 20_000 });
    if (account) {
      const established = await establishSession({
        page,
        account,
        block: { id: 'explore_login', type: 'authentication', accountId: account.id, session: 'reuse', fallback: 'pause' },
        runtime,
        skipReuse: false,
      });
      if (!established.ok) throw new Error(established.detail || 'Sign-in did not finish.');
      page = established.page;
    }
    return await crawlPrepared(page, options.startUrl, account, maxPages);
  } finally {
    await runtime?.close();
    await browser?.close().catch(() => undefined);
  }
}

export async function runPromptExploration(id: string) {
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
        block: { id: 'explore_login', type: 'authentication', accountId: account.id, session: 'reuse', fallback: 'pause' },
        runtime,
        skipReuse: false,
      });
      if (!established.ok) throw new Error(established.detail || 'Sign-in did not finish.');
      page = established.page;
    }
    const mapped = await mapSite({ startUrl: job.startUrl, account, maxPages: AGENT_PAGE_CAP, page });
    const pages = mapped.pages.map(({ routes: _routes, ...item }) => item);
    job.pages = pages;

    const plan = planJourneys(job.prompt, pages);
    await observeJourneys(page, plan.journeys);
    await runtime.close();
    await browser.close().catch(() => undefined);
    runtime = null;
    browser = null;
    if (plan.journeys.length === 0) {
      job.summary = plan.summary;
      job.status = 'ready';
      return;
    }
    const drafted = caseFromJourneys({
      startUrl: job.startUrl,
      accountId: job.accountId,
      journeys: plan.journeys,
    });
    const testCase: TestCase = { ...drafted, id: `case_${job.id}`, updatedAt: new Date().toISOString() };
    job.testCase = drafted;
    const [result] = await runCases([testCase], [], job.id);
    job.caseResult = result;
    job.playbook = playbookFromCase(drafted, result);
    const passed = result.steps.filter((step) => step.status === 'passed').length;
    job.summary = job.playbook
      ? `${plan.summary} Playwright ran the test case: ${passed} of ${result.steps.length} steps passed. The playbook is that case, including the steps that failed.`
      : `${plan.summary} Playwright ran the test case: ${passed} of ${result.steps.length} steps passed. No check was left to save.`;
    job.status = 'ready';
  } catch (error) {
    job.status = 'failed';
    job.error = error instanceof Error ? error.message : 'The playbook could not be built.';
  } finally {
    job.finishedAt = new Date().toISOString();
    await runtime?.close();
    await browser?.close().catch(() => undefined);
  }
}
