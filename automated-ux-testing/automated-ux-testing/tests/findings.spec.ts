import { expect, test } from './fixtures';

test('severity filter returns the expected findings', async ({ page }) => {
  await page.goto('/findings');
  await expect(page.getByRole('heading', { name: 'Findings', level: 1 })).toBeVisible();

  const severity = page.getByRole('combobox', { name: 'Severity' });
  const matches = page.getByRole('row').filter({ hasText: 'Task scope exceeds policy' });

  await severity.selectOption('medium');
  await expect(page).toHaveURL(/severity=medium/);
  await expect(matches).toHaveCount(3);
  await expect(page.getByText('No findings match these filters.')).toBeHidden();

  await severity.selectOption('critical');
  await expect(page).toHaveURL(/severity=critical/);
  await expect(page.getByText('No findings match these filters.')).toBeVisible();
  await expect(matches).toHaveCount(0);

  await severity.selectOption('');
  await expect(matches).toHaveCount(3);
});
