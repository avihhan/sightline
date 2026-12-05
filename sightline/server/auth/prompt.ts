import type { Page } from '@playwright/test';
import type { AuthPrompt } from '../../shared/types.ts';
import type { Account } from '../accounts.ts';
import { pageShowsSignedIn, probeSession } from './detect.ts';

let prompt: AuthPrompt | null = null;
let signal: 'continue' | 'cancel' | null = null;

export function currentPrompt(): AuthPrompt | null {
  return prompt;
}

export function beginPrompt(next: Omit<AuthPrompt, 'since'>) {
  prompt = { ...next, since: new Date().toISOString() };
  signal = null;
}

export function notePrompt(message: string) {
  if (prompt) prompt = { ...prompt, message };
}

export function sendSignal(value: 'continue' | 'cancel') {
  signal = value;
}

export function endPrompt() {
  prompt = null;
  signal = null;
}

export async function waitUntilSignedIn(page: Page, account: Account, timeoutMs: number): Promise<'done' | 'cancel' | 'timeout'> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const decision = signal;
    signal = null;
    if (decision === 'cancel') return 'cancel';
    if (decision === 'continue') {
      const confirmed = await probeSession(page, account).catch(() => false);
      if (confirmed) return 'done';
      notePrompt('Sightline still sees a sign-in page. Finish signing in, then choose “I’ve signed in” again.');
    } else if (await pageShowsSignedIn(page, account).catch(() => false)) {
      return 'done';
    }
    await page.waitForTimeout(1_000).catch(() => undefined);
  }
  return 'timeout';
}
