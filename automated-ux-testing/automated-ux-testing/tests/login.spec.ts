import { expect, test } from '@playwright/test';

test('valid user reaches the dashboard', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'AEGIS' })).toBeVisible();
  await expect(page.getByText(/Sign in to Meridian Trust/)).toBeVisible();

  const identity = page.getByLabel('Identity');
  const password = page.getByLabel('Password');
  await expect(identity).toBeVisible();
  await expect(password).toBeVisible();
  await expect(password).toHaveAttribute('type', 'password');

  await identity.fill(process.env.AEGIS_IDENTITY!);
  await password.fill(process.env.AEGIS_PASSWORD!);
  await expect(identity).toHaveValue(process.env.AEGIS_IDENTITY!);

  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible({
    timeout: 15_000,
  });
  await expect(identity).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Agents by risk' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'HR Agent' })).toBeVisible();
});
