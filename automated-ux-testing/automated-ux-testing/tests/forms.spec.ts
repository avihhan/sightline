import { expect, test } from '@playwright/test';

test('required fields block an empty submit and a complete form signs in', async ({ page }) => {
  await page.goto('/');

  const identity = page.getByLabel('Identity');
  const password = page.getByLabel('Password');
  await identity.fill('');
  await password.fill('');
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page.getByText(/Sign in to Meridian Trust/)).toBeVisible();
  await expect(identity).toHaveJSProperty('validity.valueMissing', true);
  await expect(password).toHaveJSProperty('validity.valueMissing', true);

  await identity.fill(process.env.AEGIS_IDENTITY!);
  await password.fill(process.env.AEGIS_PASSWORD!);
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible({
    timeout: 15_000,
  });
});
