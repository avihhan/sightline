import fs from 'fs';
import { expect, test as setup } from '@playwright/test';

const sessionFile = 'playwright/.auth/session.json';

setup('authenticate', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Identity').fill(process.env.AEGIS_IDENTITY!);
  await page.getByLabel('Password').fill(process.env.AEGIS_PASSWORD!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible({
    timeout: 15_000,
  });

  const session = await page.evaluate(() => sessionStorage.getItem('aegis.session'));
  expect(session).toBeTruthy();

  fs.mkdirSync('playwright/.auth', { recursive: true });
  fs.writeFileSync(sessionFile, session!);
});
