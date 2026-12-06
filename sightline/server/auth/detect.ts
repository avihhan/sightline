import type { Page } from '@playwright/test';
import type { Account } from '../accounts.ts';

const LOGIN_PATH = /\/(login|log-in|signin|sign-in|sign_in|access)(\/|$|\?|#)/i;
const IDENTITY_PROVIDER = /(accounts\.google\.com|login\.microsoftonline\.com|login\.live\.com|login\.microsoft\.com|(^|\.)okta\.com|(^|\.)oktapreview\.com)/i;

export function checkUrl(account: Account): string {
  if (!account.signedInUrl) return account.origin;
  if (account.signedInUrl.startsWith('http://') || account.signedInUrl.startsWith('https://')) return account.signedInUrl;
  return new URL(account.signedInUrl, account.origin).href;
}

async function anyVisible(page: Page, selector: string) {
  const locator = page.locator(selector);
  const count = Math.min(await locator.count(), 5);
  for (let index = 0; index < count; index += 1) {
    if (await locator.nth(index).isVisible().catch(() => false)) return true;
  }
  return false;
}

/** A saved storage file is not proof of a session. This looks at the live page. */
export async function looksSignedOut(page: Page): Promise<boolean> {
  const url = page.url();
  if (!url.startsWith('http')) return true;
  if (IDENTITY_PROVIDER.test(url)) return true;
  const passwordVisible = await anyVisible(page, 'input[type="password"]');
  if (!passwordVisible) return false;
  let path = '';
  try {
    path = new URL(url).pathname;
  } catch {
    path = url;
  }
  if (LOGIN_PATH.test(path)) return true;
  return anyVisible(page, 'input[type="email"], input[name="username" i], input[name="identity" i], input[autocomplete="username"]');
}

/** Looks at the current page only. It does not navigate, so a person can finish signing in. */
export async function pageShowsSignedIn(page: Page, account: Pick<Account, 'signedInUrl' | 'signedInText'>): Promise<boolean> {
  const here = page.url();
  if (!here.startsWith('http')) return false;
  if (account.signedInUrl && !here.includes(account.signedInUrl)) return false;
  if (await looksSignedOut(page)) return false;
  if (!account.signedInText) return true;
  return page.getByText(account.signedInText).first().isVisible().catch(() => false);
}

/** Why the current page does not count as signed in. It does not navigate. */
export async function sessionProblem(page: Page, account: Pick<Account, 'signedInUrl' | 'signedInText'>): Promise<string> {
  const here = page.url();
  if (!here.startsWith('http')) return 'The browser was on a blank page.';
  if (account.signedInUrl && !here.includes(account.signedInUrl)) {
    return `The page is ${here}. A signed-in session needs a URL containing “${account.signedInUrl}”.`;
  }
  if (await looksSignedOut(page)) return `The page is ${here}, and it still has a sign-in form.`;
  if (account.signedInText) return `The page is ${here}, but “${account.signedInText}” is not visible.`;
  return `The page is ${here}.`;
}

export async function probeSession(page: Page, account: Account): Promise<boolean> {
  try {
    const here = page.url();
    const needsVisit = !here.startsWith('http') || (account.signedInUrl !== '' && !here.includes(account.signedInUrl));
    if (needsVisit) await page.goto(checkUrl(account), { waitUntil: 'domcontentloaded', timeout: 20_000 });
  } catch {
    return false;
  }
  return pageShowsSignedIn(page, account);
}
