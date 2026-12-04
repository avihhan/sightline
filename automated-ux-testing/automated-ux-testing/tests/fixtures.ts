import fs from 'fs';
import { test as base } from '@playwright/test';

export const test = base.extend({
  page: async ({ page }, use) => {
    const session = fs.readFileSync('playwright/.auth/session.json', 'utf8');
    await page.addInitScript((value) => {
      sessionStorage.setItem('aegis.session', value);
    }, session);
    await use(page);
  },
});

export { expect } from '@playwright/test';
