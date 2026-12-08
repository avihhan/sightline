import type { Locator, Page } from '@playwright/test';
import type { ElementTarget } from '../../shared/types.ts';

type Role = Parameters<Page['getByRole']>[0];

export function locate(page: Page, target: ElementTarget): Locator {
  const value = target.value;
  switch (target.by) {
    case 'role':
      return page.getByRole(target.role as Role, value ? { name: value, exact: target.exact } : undefined);
    case 'text':
      return page.getByText(value, { exact: target.exact });
    case 'label':
      return page.getByLabel(value, { exact: target.exact });
    case 'placeholder':
      return page.getByPlaceholder(value, { exact: target.exact });
    case 'testid':
      return page.getByTestId(value);
    case 'css':
      return page.locator(value);
  }
}

/** The first match that is actually visible. A hidden namesake does not cover it. */
export function visibleLocate(page: Page, target: ElementTarget) {
  return locate(page, target).filter({ visible: true }).first();
}

export function cleanError(error: unknown): string {
  const text = (error instanceof Error ? error.message : String(error)).replace(/\u001b\[[0-9;]*m/g, '');
  const kept: string[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('Call log')) break;
    if (line) kept.push(line);
  }
  return kept.slice(0, 6).join(' · ').slice(0, 600);
}
