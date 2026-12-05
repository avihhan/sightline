import fs from 'fs';
import path from 'path';
import type { BrowserContext } from '@playwright/test';
import { dataDir } from './store.ts';
import { seal, unseal } from './vault.ts';

export type StorageState = Awaited<ReturnType<BrowserContext['storageState']>>;

type Envelope = {
  savedAt: string;
  accountId: string;
  origin: string;
  storageState: StorageState;
};

function fileFor(accountId: string) {
  if (!/^acct_[a-z0-9]+$/i.test(accountId)) throw new Error('Unknown account.');
  return path.join(dataDir, 'sessions', `${accountId}.bin`);
}

export function sessionSavedAt(accountId: string): string | null {
  try {
    const file = fileFor(accountId);
    if (!fs.existsSync(file)) return null;
    return unseal<Envelope>(fs.readFileSync(file)).savedAt;
  } catch {
    return null;
  }
}

export function loadSession(accountId: string): StorageState | null {
  const file = fileFor(accountId);
  if (!fs.existsSync(file)) return null;
  try {
    return unseal<Envelope>(fs.readFileSync(file)).storageState;
  } catch {
    fs.rmSync(file, { force: true });
    return null;
  }
}

export function saveSession(accountId: string, origin: string, storageState: StorageState) {
  const file = fileFor(accountId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const envelope: Envelope = { savedAt: new Date().toISOString(), accountId, origin, storageState };
  fs.writeFileSync(file, seal(envelope), { mode: 0o600 });
}

export function deleteSession(accountId: string) {
  fs.rmSync(fileFor(accountId), { force: true });
}
