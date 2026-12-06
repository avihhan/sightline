import type { Page } from '@playwright/test';
import type { AuthBlock } from '../../shared/types.ts';
import { secretsOf, type Account } from '../accounts.ts';
import { checkUrl, probeSession, sessionProblem } from './detect.ts';
import { startSso, submitPassword } from './login.ts';
import { beginPrompt, endPrompt, waitUntilSignedIn } from './prompt.ts';
import { openAssistedWindow, type SessionRuntime } from './runtime.ts';

const ASSIST_MS = 5 * 60 * 1000;

export type AuthOutcome = 'reused' | 'signed-in' | 'reauthenticated' | 'assisted' | 'failed';

export type Established = {
  ok: boolean;
  page: Page;
  outcome: AuthOutcome;
  summary: string;
  detail: string;
  attempts: number;
  secrets: string[];
};

function redact(text: string, secrets: string[]) {
  let out = text;
  for (const secret of secrets) {
    if (secret.length >= 4) out = out.split(secret).join('••••');
  }
  return out.replace(/\s+/g, ' ').trim().slice(0, 500);
}

function methodLine(account: Account) {
  switch (account.method) {
    case 'password':
      return `Signed in to ${account.name} with the test account`;
    case 'email-otp':
      return `Signed in to ${account.name} with the test account and a verification code`;
    case 'sso':
      return `Signed in to ${account.name} through ${account.ssoProvider === 'other' ? 'the identity provider' : account.ssoProvider}`;
    case 'manual':
      return `Someone finished signing in to ${account.name}`;
  }
}

async function assist(page: Page, account: Account, runtime: SessionRuntime, message: string): Promise<Page> {
  beginPrompt({ account: account.name, origin: account.origin, message });
  const state = await page.context().storageState();
  const headed = await openAssistedWindow(state);
  try {
    const start = page.url().startsWith('http') ? page.url() : account.origin;
    await headed.page.goto(start, { waitUntil: 'domcontentloaded', timeout: 20_000 }).catch(() => undefined);
    const result = await waitUntilSignedIn(headed.page, account, ASSIST_MS);
    if (result === 'cancel') throw new Error('Sign-in was cancelled.');
    if (result === 'timeout') throw new Error('Sign-in assistance timed out after 5 minutes.');
    const saved = await headed.context.storageState();
    const landed = headed.page.url();
    const context = await runtime.replace(account, saved);
    const next = await context.newPage();
    const destination = landed.startsWith('http') ? landed : checkUrl(account);
    await next.goto(destination, { waitUntil: 'domcontentloaded', timeout: 20_000 });
    if (account.signedInUrl) {
      await next.waitForURL((url) => url.href.includes(account.signedInUrl), { timeout: 15_000 }).catch(() => undefined);
    }
    return next;
  } finally {
    endPrompt();
    await headed.browser.close().catch(() => undefined);
  }
}

/**
 * The authentication block asks for a session. This manager reuses a live one,
 * or signs in once and stores it. Later workflows receive the stored session.
 */
export async function establishSession(options: {
  page: Page;
  account: Account;
  block: AuthBlock;
  runtime: SessionRuntime;
  /** Skip the saved session and sign in again. */
  skipReuse: boolean;
  /** This sign-in is replacing a session the application rejected. */
  expired?: boolean;
}): Promise<Established> {
  const { account, block, runtime } = options;
  let page = options.page;
  const secrets = secretsOf(account);
  const codes: string[] = [];
  let attempts = 0;
  let assisted = false;

  const finish = (ok: boolean, outcome: AuthOutcome, detail: string): Established => ({
    ok,
    page,
    outcome: assisted && ok ? 'assisted' : outcome,
    summary: ok
      ? assisted
        ? `Someone finished signing in to ${account.name}`
        : outcome === 'reused'
          ? `Reused the signed-in session for ${account.name}`
          : outcome === 'reauthenticated'
            ? `The session for ${account.name} had expired, so Sightline signed in again`
            : methodLine(account)
      : `Could not sign in to ${account.name}`,
    detail: redact(detail, [...secrets, ...codes]),
    attempts,
    secrets: [...secrets, ...codes],
  });

  try {
    if (!options.skipReuse && block.session === 'reuse' && (await probeSession(page, account))) {
      await runtime.remember(account, page.context());
      return finish(true, 'reused', 'The application accepted the saved session.');
    }

    attempts += 1;
    const started = new Date();
    const stale = block.session === 'reuse' && !options.skipReuse;
    const assistMessage = stale
      ? `The saved sign-in for ${account.name} needs to be refreshed. Finish signing in in the browser window Sightline opened, then choose “I’ve signed in”.`
      : `Sign in to ${account.name} in the browser window Sightline opened, then choose “I’ve signed in”.`;
    if (account.method === 'manual') {
      page = await assist(page, account, runtime, assistMessage);
      assisted = true;
      if (!(await probeSession(page, account))) throw new Error(await sessionProblem(page, account));
    } else {
      try {
        let note = '';
        if (account.method === 'sso') await startSso(page, account);
        else note = (await submitPassword(page, account, started, codes)) ?? '';
        if (!(await probeSession(page, account))) {
          const problem = await sessionProblem(page, account);
          throw new Error([note, problem].filter(Boolean).join(' '));
        }
      } catch (error) {
        if (block.fallback !== 'pause') throw error;
        page = await assist(page, account, runtime, assistMessage);
        assisted = true;
        if (!(await probeSession(page, account))) throw new Error(await sessionProblem(page, account));
      }
    }

    await runtime.remember(account, page.context());
    return finish(true, options.expired ? 'reauthenticated' : 'signed-in', 'The signed-in session was saved.');
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Sign-in failed.';
    return finish(false, 'failed', reason);
  }
}
