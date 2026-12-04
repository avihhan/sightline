import type { Page } from '@playwright/test';
import type { InteractionBlock } from '../../shared/types.ts';
import { locate } from './locator.ts';

function element(page: Page, block: InteractionBlock) {
  if (!block.target) throw new Error('This step needs an element to act on.');
  return locate(page, block.target).first();
}

export async function runInteraction(
  page: Page,
  block: InteractionBlock,
  variables: Record<string, string>,
): Promise<string | undefined> {
  const timeout = block.timeoutMs;
  switch (block.kind) {
    case 'click':
      await element(page, block).click({ timeout });
      return;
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
