import { ImapFlow } from 'imapflow';
import type { Account } from '../accounts.ts';

function extractCode(text: string): string | null {
  try {
    const parsed = JSON.parse(text) as { code?: unknown };
    if (typeof parsed.code === 'string' && /^\d{4,8}$/.test(parsed.code)) return parsed.code;
  } catch {
    /* A mailbox or a plain-text provider. */
  }
  const labeled = text.match(/(?:code|otp|passcode|pin)[^0-9]{0,24}(\d{4,8})/i);
  if (labeled) return labeled[1];
  const standalone = text.match(/\b(\d{6})\b/);
  return standalone?.[1] ?? null;
}

async function fromHttp(account: Account): Promise<string | null> {
  if (account.otp?.kind !== 'http') return null;
  const headers: Record<string, string> = {};
  if (account.otp.headerName && account.otp.headerValue) headers[account.otp.headerName] = account.otp.headerValue;
  const response = await fetch(account.otp.url, { headers, signal: AbortSignal.timeout(10_000) });
  if (!response.ok) return null;
  return extractCode(await response.text());
}

async function fromImap(account: Account, since: Date): Promise<string | null> {
  if (account.otp?.kind !== 'imap') return null;
  const mailbox = account.otp;
  const client = new ImapFlow({
    host: mailbox.host,
    port: mailbox.port,
    secure: mailbox.secure,
    auth: { user: mailbox.username, pass: mailbox.password },
    logger: false,
  });
  await client.connect();
  const lock = await client.getMailboxLock('INBOX');
  try {
    const ids = await client.search({ since }, { uid: true });
    const list = Array.isArray(ids) ? ids.slice(-8) : [];
    if (list.length === 0) return null;
    const messages = await client.fetchAll(list, { envelope: true, source: true }, { uid: true });
    const newestFirst = [...messages].reverse();
    for (const message of newestFirst) {
      const sent = message.envelope?.date ? new Date(message.envelope.date) : null;
      if (sent && sent.getTime() + 15_000 < since.getTime()) continue;
      const from = (message.envelope?.from ?? []).map((item) => item.address ?? '').join(' ');
      const subject = message.envelope?.subject ?? '';
      if (mailbox.from && !from.toLowerCase().includes(mailbox.from.toLowerCase()) && !subject.toLowerCase().includes(mailbox.from.toLowerCase())) {
        continue;
      }
      if (mailbox.subject && !subject.toLowerCase().includes(mailbox.subject.toLowerCase())) continue;
      const raw = message.source?.toString('utf8') ?? `${subject}`;
      const code = extractCode(`${subject}\n${raw}`);
      if (code) return code;
    }
    return null;
  } finally {
    lock.release();
    await client.logout().catch(() => undefined);
  }
}

export async function readVerificationCode(account: Account, since: Date): Promise<string> {
  if (!account.otp) throw new Error('This account has no mailbox or provider for the verification code.');
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const code = account.otp.kind === 'imap' ? await fromImap(account, since) : await fromHttp(account);
    if (code) return code;
    await new Promise((resolve) => setTimeout(resolve, 3_000));
  }
  throw new Error(
    account.otp?.kind === 'imap'
      ? `No verification code arrived within 60 seconds. Sightline checked the test mailbox${
          account.otp.subject ? ` for a subject containing “${account.otp.subject}”` : ''
        }${account.otp.from ? ` from “${account.otp.from}”` : ''}.`
      : 'No verification code arrived from the test mailbox or provider within 60 seconds.',
  );
}
