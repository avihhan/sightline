import percySnapshot from '@percy/playwright';
import type { Locator, Page } from '@playwright/test';
import { percyBuildLink } from '../../shared/playbooks.ts';
import { DESKTOP_VIEWPORT, type ElementTarget } from '../../shared/types.ts';
import { loadLocalEnv } from '../env.ts';
import { visibleLocate } from './locator.ts';
import { percyAgentEnabled, percyRejectedSnapshot } from '../percy-run.ts';

const SCOPE_ATTR = 'data-sightline-visual';

const width = DESKTOP_VIEWPORT.width;

async function readPercyBuildLink() {
  const address = process.env.PERCY_SERVER_ADDRESS?.trim() || 'http://localhost:5338';
  for (let attempt = 0; attempt < 5; attempt += 1) {
    let link: string | undefined;
    try {
      const response = await fetch(new URL('/percy/healthcheck', address));
      if (!response.ok) return;
      const body = (await response.json()) as { build?: { url?: unknown } };
      link = percyBuildLink(body.build?.url);
    } catch {
      return;
    }
    if (link) return link;
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
}

async function markScope(locator: Locator) {
  await locator.evaluate((element, attr) => element.setAttribute(attr, ''), SCOPE_ATTR);
  return `[${SCOPE_ATTR}]`;
}

export async function captureVisual(
  page: Page,
  name: string,
  scope?: ElementTarget,
  caption?: string,
): Promise<{ compared: boolean; message: string; percyUrl?: string }> {
  const snapshot = name.trim();
  if (!snapshot) throw new Error('This visual check needs a snapshot name.');
  loadLocalEnv();
  const region = caption?.trim();
  let locator: Locator | null = null;
  try {
    if (!process.env.PERCY_TOKEN?.trim()) {
      return { compared: false, message: `“${snapshot}” was not compared. Set PERCY_TOKEN to send this snapshot to Percy.` };
    }
    if (!(await percyAgentEnabled())) {
      return { compared: false, message: `“${snapshot}” was not compared. Percy is not running.` };
    }
    let scopeSelector: string | undefined;
    if (scope) {
      locator = visibleLocate(page, scope);
      if (!(await locator.isVisible().catch(() => false))) {
        return { compared: false, message: `“${snapshot}” was not compared. ${region || 'The region'} was not on the page.` };
      }
      scopeSelector = await markScope(locator);
    }
    await percySnapshot(page, snapshot, scopeSelector ? { widths: [width], scope: scopeSelector } : { widths: [width] });
    if (percyRejectedSnapshot()) {
      return { compared: false, message: `“${snapshot}” was not compared. Percy did not accept the snapshot.` };
    }
    const percyUrl = await readPercyBuildLink();
    const where = scope ? ` for ${region || 'the region'}` : '';
    return { compared: true, message: `Sent “${snapshot}” to Percy${where} at ${width}px wide.`, percyUrl };
  } finally {
    if (locator) await locator.evaluate((element, attr) => element.removeAttribute(attr), SCOPE_ATTR).catch(() => undefined);
    await page.setViewportSize({ width, height: DESKTOP_VIEWPORT.height }).catch(() => undefined);
  }
}
