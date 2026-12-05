import fs from 'fs';
import path from 'path';
import type { AuthMethod, PublicAccount, PublicOtp, SsoProvider } from '../shared/types.ts';
import { deleteSession, sessionSavedAt } from './sessions.ts';
import { dataDir } from './store.ts';
import { seal, unseal } from './vault.ts';

export type ImapMailbox = {
  kind: 'imap';
  host: string;
  port: number;
  secure: boolean;
  username: string;
  password: string;
  from: string;
  subject: string;
};

export type HttpCodeProvider = {
  kind: 'http';
  url: string;
  headerName: string;
  headerValue: string;
};

export type CredentialField = {
  id: string;
  label: string;
  value: string;
  secret: boolean;
};

export type Account = {
  id: string;
  name: string;
  origin: string;
  method: AuthMethod;
  fields: CredentialField[];
  submitLabel: string;
  ssoProvider: SsoProvider;
  ssoButton: string;
  signedInUrl: string;
  signedInText: string;
  otp: ImapMailbox | HttpCodeProvider | null;
  updatedAt: string;
};

const METHODS = new Set<AuthMethod>(['password', 'email-otp', 'sso', 'manual']);
const PROVIDERS = new Set<SsoProvider>(['google', 'microsoft', 'okta', 'other']);

const file = path.join(dataDir, 'accounts.bin');

function fieldId(value: unknown, used: Set<string>) {
  const raw = text(value);
  if (/^fld_[a-z0-9_]{1,40}$/.test(raw) && !used.has(raw)) {
    used.add(raw);
    return raw;
  }
  let id = '';
  do {
    id = `fld_${Math.random().toString(36).slice(2, 10)}`;
  } while (used.has(id));
  used.add(id);
  return id;
}

function storedFields(body: Record<string, unknown>): CredentialField[] {
  const used = new Set<string>();
  if (Array.isArray(body.fields)) {
    const fields: CredentialField[] = [];
    for (const item of body.fields) {
      if (!item || typeof item !== 'object') continue;
      const field = item as Record<string, unknown>;
      const label = text(field.label);
      const value = typeof field.value === 'string' ? field.value : '';
      if (!label && !value) continue;
      fields.push({ id: fieldId(field.id, used), label, value, secret: field.secret === true });
    }
    return fields;
  }
  const fields: CredentialField[] = [];
  const username = text(body.username);
  const usernameLabel = text(body.usernameLabel);
  if (username || usernameLabel) {
    fields.push({ id: fieldId('fld_legacy_user', used), label: usernameLabel, value: username, secret: false });
  }
  const password = typeof body.password === 'string' ? body.password : '';
  const passwordLabel = text(body.passwordLabel);
  if (password || passwordLabel) {
    fields.push({ id: fieldId('fld_legacy_pass', used), label: passwordLabel, value: password, secret: true });
  }
  return fields;
}

function storedOtp(value: unknown): Account['otp'] {
  if (!value || typeof value !== 'object') return null;
  const body = value as Record<string, unknown>;
  if (body.kind === 'imap') {
    return {
      kind: 'imap',
      host: text(body.host),
      port: Number(body.port) || 993,
      secure: body.secure !== false,
      username: text(body.username),
      password: typeof body.password === 'string' ? body.password : '',
      from: text(body.from),
      subject: text(body.subject),
    };
  }
  if (body.kind === 'http') {
    return {
      kind: 'http',
      url: text(body.url),
      headerName: text(body.headerName),
      headerValue: typeof body.headerValue === 'string' ? body.headerValue : '',
    };
  }
  return null;
}

function normalize(raw: unknown): Account | null {
  if (!raw || typeof raw !== 'object') return null;
  const body = raw as Record<string, unknown>;
  const id = text(body.id);
  if (!id) return null;
  const method = METHODS.has(body.method as AuthMethod) ? (body.method as AuthMethod) : 'password';
  return {
    id,
    name: text(body.name) || 'Account',
    origin: text(body.origin),
    method,
    fields: storedFields(body),
    submitLabel: text(body.submitLabel),
    ssoProvider: PROVIDERS.has(body.ssoProvider as SsoProvider) ? (body.ssoProvider as SsoProvider) : 'other',
    ssoButton: text(body.ssoButton),
    signedInUrl: text(body.signedInUrl),
    signedInText: text(body.signedInText),
    otp: storedOtp(body.otp),
    updatedAt: text(body.updatedAt) || new Date(0).toISOString(),
  };
}

function readAll(): Account[] {
  if (!fs.existsSync(file)) return [];
  try {
    const parsed = unseal<unknown>(fs.readFileSync(file));
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item) => {
      const account = normalize(item);
      return account ? [account] : [];
    });
  } catch {
    throw new Error('Saved accounts could not be decrypted.');
  }
}

function writeAll(accounts: Account[]) {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(file, seal(accounts), { mode: 0o600 });
}

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function cleanFields(raw: unknown, previous: CredentialField[]): CredentialField[] {
  if (!Array.isArray(raw)) return previous;
  const used = new Set<string>();
  const fields: CredentialField[] = [];
  for (const item of raw.slice(0, 8)) {
    if (!item || typeof item !== 'object') continue;
    const body = item as Record<string, unknown>;
    const label = text(body.label);
    const secret = body.secret === true;
    const id = fieldId(body.id, used);
    const typed = typeof body.value === 'string' ? body.value : '';
    const prior = previous.find((field) => field.id === id);
    const value = secret && !typed ? (prior?.value ?? '') : typed;
    if (!label && !value) continue;
    fields.push({ id, label, value, secret });
  }
  return fields;
}

function originOf(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('The application address must be a full URL, including https://.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('The application address must start with http:// or https://.');
  }
  return url.origin;
}

function cleanOtp(raw: unknown, previous: Account['otp']): Account['otp'] {
  if (!raw || typeof raw !== 'object') throw new Error('Say where the verification code comes from.');
  const body = raw as Record<string, unknown>;
  if (body.kind === 'imap') {
    const host = text(body.host);
    const username = text(body.username);
    if (!host || !username) throw new Error('The test mailbox needs a host and a username.');
    const port = Number(body.port) || 993;
    const previousPassword = previous?.kind === 'imap' ? previous.password : '';
    const password = typeof body.password === 'string' && body.password ? body.password : previousPassword;
    if (!password) throw new Error('The test mailbox needs a password or an app password.');
    return {
      kind: 'imap',
      host,
      port,
      secure: body.secure !== false,
      username,
      password,
      from: text(body.from),
      subject: text(body.subject),
    };
  }
  if (body.kind === 'http') {
    const url = text(body.url);
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error('The verification-code address must be a full URL.');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('The verification-code address must start with http:// or https://.');
    }
    const previousSecret = previous?.kind === 'http' ? previous.headerValue : '';
    const headerValue = typeof body.headerValue === 'string' && body.headerValue ? body.headerValue : previousSecret;
    return { kind: 'http', url: parsed.toString(), headerName: text(body.headerName), headerValue };
  }
  throw new Error('Choose a mailbox or an HTTPS provider for the verification code.');
}

export function toPublic(account: Account): PublicAccount {
  let otp: PublicOtp | null = null;
  if (account.otp?.kind === 'imap') {
    const { password: _password, ...rest } = account.otp;
    otp = { ...rest, hasPassword: Boolean(_password) };
  } else if (account.otp?.kind === 'http') {
    otp = {
      kind: 'http',
      url: account.otp.url,
      headerName: account.otp.headerName,
      hasSecret: Boolean(account.otp.headerValue),
    };
  }
  return {
    id: account.id,
    name: account.name,
    origin: account.origin,
    method: account.method,
    fields: account.fields.map((field) => ({
      id: field.id,
      label: field.label,
      value: field.secret ? '' : field.value,
      secret: field.secret,
      hasValue: Boolean(field.value),
    })),
    submitLabel: account.submitLabel,
    ssoProvider: account.ssoProvider,
    ssoButton: account.ssoButton,
    signedInUrl: account.signedInUrl,
    signedInText: account.signedInText,
    otp,
    sessionSavedAt: sessionSavedAt(account.id),
    updatedAt: account.updatedAt,
  };
}

export function listAccounts(): PublicAccount[] {
  return readAll()
    .map(toPublic)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function getAccount(id: string): Account | null {
  return readAll().find((account) => account.id === id) ?? null;
}

export function saveAccount(input: unknown, id: string): PublicAccount {
  if (!input || typeof input !== 'object') throw new Error('The account is missing.');
  const body = input as Record<string, unknown>;
  const existing = getAccount(id);
  const name = text(body.name);
  if (!name) throw new Error('Give the account a name.');
  const method = METHODS.has(body.method as AuthMethod) ? (body.method as AuthMethod) : 'password';
  const fields = cleanFields(body.fields, existing?.fields ?? []);
  if ((method === 'password' || method === 'email-otp') && !fields.some((field) => field.value)) {
    throw new Error('Add at least one sign-in field. Include a password only if the site asks for one.');
  }
  const signedInUrl = text(body.signedInUrl);
  const signedInText = text(body.signedInText);
  if (!signedInUrl && !signedInText) {
    throw new Error('Say how Sightline can tell the session is valid: a URL, some text, or both.');
  }
  const account: Account = {
    id,
    name,
    origin: originOf(text(body.origin)),
    method,
    fields,
    submitLabel: text(body.submitLabel),
    ssoProvider: PROVIDERS.has(body.ssoProvider as SsoProvider) ? (body.ssoProvider as SsoProvider) : 'other',
    ssoButton: text(body.ssoButton),
    signedInUrl,
    signedInText,
    otp: method === 'email-otp' ? cleanOtp(body.otp, existing?.otp ?? null) : null,
    updatedAt: new Date().toISOString(),
  };
  const accounts = readAll().filter((item) => item.id !== id);
  accounts.push(account);
  writeAll(accounts);
  return toPublic(account);
}

export function deleteAccount(id: string) {
  writeAll(readAll().filter((account) => account.id !== id));
  deleteSession(id);
}

export function secretsOf(account: Account): string[] {
  const secrets = account.fields.filter((field) => field.secret).map((field) => field.value);
  if (account.otp?.kind === 'imap') secrets.push(account.otp.password);
  if (account.otp?.kind === 'http' && account.otp.headerValue) secrets.push(account.otp.headerValue);
  return secrets.filter((secret) => secret.length >= 4);
}
