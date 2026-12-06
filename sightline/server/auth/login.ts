import type { Locator, Page } from '@playwright/test';
import type { Account } from '../accounts.ts';
import { readVerificationCode } from './otp.ts';

const SUBMIT = /sign in|log in|login|continue|next|submit|verify/i;

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function labeledField(page: Page, label: string) {
  const name = new RegExp(escapeRegExp(label), 'i');
  return page.getByLabel(name).or(page.getByPlaceholder(name)).or(page.getByRole('textbox', { name })).first();
}

function heuristicField(page: Page, secret: boolean) {
  if (secret) return page.getByLabel(/password|passphrase/i).or(page.locator('input[type="password"]')).first();
  return page
    .getByLabel(/email|e-mail|username|user name|identity/i)
    .or(page.locator('input[type="email"], input[name="username" i], input[name="identity" i], input[autocomplete="username"]'))
    .first();
}

function fieldLocator(page: Page, field: Account['fields'][number]) {
  return field.label ? labeledField(page, field.label) : heuristicField(page, field.secret);
}

function buttonName(label: string) {
  const words = label.replace(/[^a-z0-9\s]/gi, ' ').replace(/\s+/g, ' ').trim();
  return words ? new RegExp(escapeRegExp(words), 'i') : null;
}

function submitButton(page: Page, account: Account) {
  const named = account.submitLabel ? buttonName(account.submitLabel) : null;
  if (named) return page.getByRole('button', { name: named }).or(page.getByRole('link', { name: named })).first();
  return page
    .getByRole('button', { name: SUBMIT })
    .or(page.locator('input[type="submit"]'))
    .first();
}

async function revealNextField(page: Page, previous: Locator | null) {
  const next = page.getByRole('button', { name: /next|continue/i }).first();
  if (await next.isVisible().catch(() => false)) {
    await next.click({ timeout: 10_000 });
    return;
  }
  if (previous) await previous.press('Enter');
}

async function clickSubmit(page: Page, account: Account, last: Locator | null) {
  const button = submitButton(page, account);
  if (await button.isVisible().catch(() => false)) {
    const name = ((await button.innerText().catch(() => '')) || account.submitLabel || 'Submit').replace(/\s+/g, ' ').trim();
    await button.click({ timeout: 10_000 });
    return `Clicked “${name}”.`;
  }
  if (last) {
    await last.press('Enter');
    return account.submitLabel
      ? `“${account.submitLabel}” was not on the page, so Sightline pressed Enter.`
      : 'Pressed Enter.';
  }
  return 'No submit button was on the page.';
}

function codeField(page: Page) {
  return page
    .getByLabel(/code|otp|verification|one-time|passcode/i)
    .or(page.locator('input[autocomplete="one-time-code"], input[name*="otp" i], input[name*="code" i]'))
    .first();
}

async function pageMessage(page: Page) {
  const alert = page.getByRole('alert').first();
  if (!(await alert.isVisible().catch(() => false))) return '';
  return ((await alert.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
}

/** Types each configured field into the form that is currently open. Never logs the values. */
export async function fillCredentials(page: Page, account: Account) {
  await typeFields(page, account);
}

async function typeFields(page: Page, account: Account) {
  const fields = account.fields.filter((field) => field.value);
  const filled: string[] = [];
  let last: Locator | null = null;
  for (const field of fields) {
    const input = fieldLocator(page, field);
    if (!(await input.isVisible().catch(() => false))) {
      await revealNextField(page, last);
      await input.waitFor({ state: 'visible', timeout: 15_000 });
    }
    await input.fill(field.value, { timeout: 10_000 });
    filled.push(field.label || (field.secret ? 'password field' : 'text field'));
    last = input;
  }
  const submitted = fields.length > 0 ? await clickSubmit(page, account, last) : 'No sign-in fields were filled.';
  const labels = filled.length > 0 ? `Filled ${filled.join(' and ')}.` : 'No sign-in fields were filled.';
  return `${labels} ${submitted}`;
}

const PROVIDER_BUTTON = {
  google: /google/i,
  microsoft: /microsoft/i,
  okta: /okta/i,
  other: /single sign-on|sso|sign in with/i,
};

export async function startSso(page: Page, account: Account) {
  const preferred = account.ssoButton ? page.getByRole('button', { name: account.ssoButton }).or(page.getByRole('link', { name: account.ssoButton })) : null;
  const fallback = page
    .getByRole('button', { name: PROVIDER_BUTTON[account.ssoProvider] })
    .or(page.getByRole('link', { name: PROVIDER_BUTTON[account.ssoProvider] }));
  const control = (preferred ?? fallback).first();
  await control.click({ timeout: 15_000 });
  await page.waitForURL((url) => !url.href.startsWith(account.origin), { timeout: 10_000 }).catch(() => undefined);
  if (page.url().startsWith(account.origin)) return;
  try {
    await fillCredentials(page, account);
  } catch {
    /* The identity provider is showing something other than a password form. The caller decides whether to ask for help. */
  }
}

async function fillCode(page: Page, code: string) {
  const field = codeField(page);
  await field.waitFor({ state: 'visible', timeout: 20_000 });
  await field.fill(code);
  const button = page.getByRole('button', { name: /verify|continue|submit|sign in|confirm|open the demo/i }).first();
  if (await button.isVisible().catch(() => false)) await button.click({ timeout: 10_000, noWaitAfter: true });
  else await field.press('Enter');
  const finished = await field.waitFor({ state: 'hidden', timeout: 12_000 }).then(() => true).catch(() => false);
  if (!finished) {
    throw new Error('The verification code was submitted, but the sign-in page did not finish.');
  }
}

export async function submitPassword(page: Page, account: Account, attemptStarted: Date, codes: string[]) {
  if (!page.url().startsWith('http')) await page.goto(account.origin, { waitUntil: 'domcontentloaded', timeout: 20_000 });
  const note = await typeFields(page, account);
  if (account.method !== 'email-otp') return note;
  const deadline = Date.now() + 15_000;
  let message = '';
  while (Date.now() < deadline) {
    if (await codeField(page).isVisible().catch(() => false)) {
      try {
        const code = await readVerificationCode(account, attemptStarted);
        codes.push(code);
        await fillCode(page, code);
      } catch (error) {
        const reason = error instanceof Error ? error.message : 'The verification code could not be read.';
        throw new Error(`${note} ${reason}`);
      }
      return `${note} A code field appeared, and Sightline entered the code from the test mailbox.`;
    }
    message = await pageMessage(page);
    if (message) break;
    await page.waitForTimeout(300);
  }
  const where = page.url().startsWith('http') ? ` The page stayed on ${page.url()}.` : '';
  if (message) throw new Error(`${note} The page said “${message}”.${where}`);
  throw new Error(`${note} No code field appeared.${where}`);
}
