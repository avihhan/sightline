import { expect, test } from './fixtures';

test('dashboard components load', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
  await expect(
    page.getByText('Authorization activity and risk posture across all registered AI agents.'),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Authorization activity (24h)' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Risk distribution' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Agents by risk' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Infrastructure correlation' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Recent findings' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'HR Agent' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Finance Agent' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Engineering Agent' })).toBeVisible();
});
