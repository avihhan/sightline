import type { Locator, Page } from '@playwright/test';
import type { InteractionBlock } from '../../shared/types.ts';
import { locate } from './locator.ts';

function element(page: Page, block: InteractionBlock) {
  if (!block.target) throw new Error('This step needs an element to act on.');
  return locate(page, block.target).first();
}

function blockedClick(error: unknown) {
  const message = error instanceof Error ? error.message : '';
  return /inert|intercepts pointer events|outside of the viewport|element is not visible/.test(message);
}

/** A control can be real and still refuse the first click: it appears on hover, or a panel is covering it. */
async function reveal(page: Page, target: Locator) {
  const closers = page.getByRole('button', { name: /^(close|dismiss)\b/i });
  const count = await closers.count().catch(() => 0);
  for (let index = 0; index < Math.min(count, 3); index += 1) {
    const button = closers.nth(index);
    if (await button.isVisible().catch(() => false)) await button.click({ timeout: 1_000 }).catch(() => undefined);
  }
  await page.keyboard.press('Escape').catch(() => undefined);
  await target.locator('xpath=ancestor::*[contains(@class,"group")][1]').hover({ timeout: 1_000 }).catch(() => undefined);
  await target.locator('xpath=../..').hover({ timeout: 1_000 }).catch(() => undefined);
}

export async function runInteraction(
  page: Page,
  block: InteractionBlock,
  variables: Record<string, string>,
): Promise<string | undefined> {
  const timeout = block.timeoutMs;
  switch (block.kind) {
    case 'click': {
      const target = element(page, block);
      try {
        await target.click({ timeout });
      } catch (error) {
        if (!blockedClick(error)) throw error;
        await reveal(page, target);
        await target.click({ timeout });
      }
      return;
    }
    case 'fill':
      await element(page, block).fill(block.value, { timeout });
      return;
    case 'select': {
      const field = element(page, block);
      try {
        await field.selectOption({ label: block.value }, { timeout });
      } catch {
        await field.selectOption(block.value, { timeout });
      }
      return;
    }
    case 'check':
      await element(page, block).check({ timeout });
      return;
    case 'uncheck':
      await element(page, block).uncheck({ timeout });
      return;
    case 'hover':
      await element(page, block).hover({ timeout });
      return;
    case 'press':
      if (block.target?.value || block.target?.by === 'role') {
        await element(page, block).press(block.value, { timeout });
      } else {
        await page.keyboard.press(block.value);
      }
      return;
    case 'navigate':
      await page.goto(new URL(block.value, page.url()).href, { waitUntil: 'domcontentloaded', timeout });
      return;
    case 'save-text': {
      const text = (await element(page, block).innerText({ timeout })).trim();
      variables[block.value] = text;
      return `Remembered {{${block.value}}} as “${text.slice(0, 80)}”.`;
    }
  }
}
