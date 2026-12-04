import { type Page } from '@playwright/test';
import { expect, test } from './fixtures';

const sections = [
  { name: 'Agents', url: /\/agents$/, heading: 'Agents' },
  { name: 'Execution traces', url: /\/traces$/, heading: 'Execution traces' },
  { name: 'Findings', url: /\/findings$/, heading: 'Findings' },
  { name: 'Policies', url: /\/policies$/, heading: 'Policies' },
  { name: 'Correlation', url: /\/correlation$/, heading: 'Infrastructure correlation' },
  { name: 'System health', url: /\/system$/, heading: 'System health' },
  { name: 'Privacy', url: /\/privacy$/, heading: 'Privacy' },
  { name: 'Overview', url: /aegis-dashboard-rtytrx7ora-ue\.a\.run\.app\/$/, heading: 'Overview' },
];

async function openSection(page: Page, name: string) {
  const visibleLink = page.getByRole('link', { name, exact: true }).filter({ visible: true });
  if ((await visibleLink.count()) === 0) {
    await page.getByRole('button', { name: 'Open menu' }).click();
  }
  await page.getByRole('link', { name, exact: true }).filter({ visible: true }).first().click();
}

test('menu links open the correct pages', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();

  for (const section of sections) {
    await openSection(page, section.name);
    await expect(page).toHaveURL(section.url);
    await expect(page.getByRole('heading', { name: section.heading, level: 1 })).toBeVisible();
  }
});
