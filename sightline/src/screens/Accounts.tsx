import { useState } from 'react';
import type { AuthMethod, PublicAccount, PublicCredentialField, SsoProvider } from '@shared/types';
import { api, type AccountDraft } from '../api';
import { ThemedSelect } from '../components/ThemedSelect';

type FieldDraft = PublicCredentialField;

function newField(secret = false): FieldDraft {
  return { id: `fld_${Math.random().toString(36).slice(2, 10)}`, label: '', value: '', secret, hasValue: false };
}

type Draft = {
  id: string;
  name: string;
  origin: string;
  method: AuthMethod;
  fields: FieldDraft[];
  submitLabel: string;
  ssoProvider: SsoProvider;
  ssoButton: string;
  signedInUrl: string;
  signedInText: string;
  otpKind: 'imap' | 'http';
  imapHost: string;
  imapPort: string;
  imapSecure: boolean;
  imapUser: string;
  imapPassword: string;
  imapFrom: string;
  imapSubject: string;
  httpUrl: string;
  httpHeader: string;
  httpSecret: string;
  otpHasSecret: boolean;
  sessionSavedAt: string | null;
};

function empty(): Draft {
  return {
    id: '',
    name: '',
    origin: 'https://',
    method: 'password',
    fields: [newField()],
    submitLabel: '',
    ssoProvider: 'okta',
    ssoButton: '',
    signedInUrl: '',
    signedInText: '',
    otpKind: 'imap',
    imapHost: '',
    imapPort: '993',
    imapSecure: true,
    imapUser: '',
    imapPassword: '',
    imapFrom: '',
    imapSubject: '',
    httpUrl: '',
    httpHeader: '',
    httpSecret: '',
    otpHasSecret: false,
    sessionSavedAt: null,
  };
}

function fromAccount(account: PublicAccount): Draft {
  const base = {
    ...empty(),
    ...account,
    fields: account.fields.length > 0 ? account.fields.map((field) => ({ ...field })) : [newField()],
    imapPassword: '',
    httpSecret: '',
    otpHasSecret: false,
  };
  if (account.otp?.kind === 'imap') {
    return {
      ...base,
      otpKind: 'imap',
      imapHost: account.otp.host,
      imapPort: String(account.otp.port),
      imapSecure: account.otp.secure,
      imapUser: account.otp.username,
      imapFrom: account.otp.from,
      imapSubject: account.otp.subject,
      otpHasSecret: account.otp.hasPassword,
    };
  }
  if (account.otp?.kind === 'http') {
    return {
      ...base,
      otpKind: 'http',
      httpUrl: account.otp.url,
      httpHeader: account.otp.headerName,
      otpHasSecret: account.otp.hasSecret,
    };
  }
  return base;
}

function toDraft(draft: Draft): AccountDraft {
  const otp =
    draft.method !== 'email-otp'
      ? null
      : draft.otpKind === 'imap'
        ? {
            kind: 'imap' as const,
            host: draft.imapHost,
            port: Number(draft.imapPort) || 993,
            secure: draft.imapSecure,
            username: draft.imapUser,
            password: draft.imapPassword,
            from: draft.imapFrom,
            subject: draft.imapSubject,
          }
        : {
            kind: 'http' as const,
            url: draft.httpUrl,
            headerName: draft.httpHeader,
            headerValue: draft.httpSecret,
          };
  return {
    name: draft.name,
    origin: draft.origin,
    method: draft.method,
    fields: draft.fields.map(({ id, label, value, secret }) => ({ id, label, value, secret })),
    submitLabel: draft.submitLabel,
    ssoProvider: draft.ssoProvider,
    ssoButton: draft.ssoButton,
    signedInUrl: draft.signedInUrl,
    signedInText: draft.signedInText,
    otp,
  };
}

const METHODS: { value: AuthMethod; label: string }[] = [
  { value: 'password', label: 'Sign-in form' },
  { value: 'email-otp', label: 'Email or SMS code' },
  { value: 'sso', label: 'Single sign-on' },
  { value: 'manual', label: 'Manual sign-in' },
];

export function Accounts({
  accounts,
  onSaved,
  onError,
}: {
  accounts: PublicAccount[];
  onSaved: () => Promise<void>;
  onError: (message: string | null) => void;
}) {
  const [selectedId, setSelectedId] = useState(accounts[0]?.id ?? 'new');
  const [draft, setDraft] = useState<Draft>(accounts[0] ? fromAccount(accounts[0]) : empty());
  const [saving, setSaving] = useState(false);

  function choose(id: string) {
    setSelectedId(id);
    const account = accounts.find((item) => item.id === id);
    setDraft(account ? fromAccount(account) : empty());
  }

  function patch(next: Partial<Draft>) {
    setDraft({ ...draft, ...next });
  }

  function updateField(id: string, next: Partial<FieldDraft>) {
    patch({ fields: draft.fields.map((field) => (field.id === id ? { ...field, ...next } : field)) });
  }

  function removeField(id: string) {
    const fields = draft.fields.filter((field) => field.id !== id);
    patch({ fields: fields.length > 0 ? fields : [newField()] });
  }

  async function save() {
    setSaving(true);
    onError(null);
    try {
      const saved = draft.id ? await api.updateAccount(draft.id, toDraft(draft)) : await api.createAccount(toDraft(draft));
      await onSaved();
      setSelectedId(saved.id);
      setDraft(fromAccount(saved));
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : 'Could not save the account.');
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!draft.id) {
      choose(accounts[0]?.id ?? 'new');
      return;
    }
    onError(null);
    try {
      await api.deleteAccount(draft.id);
      await onSaved();
      choose('new');
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : 'Could not delete the account.');
    }
  }

  async function forget() {
    if (!draft.id) return;
    onError(null);
    try {
      await api.forgetSession(draft.id);
      await onSaved();
      patch({ sessionSavedAt: null });
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : 'Could not forget the session.');
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Accounts</h1>
          <p>
            Configure a test account once. Workflows refer to it by name. Passwords, mailbox secrets, and saved sessions
            stay encrypted on this machine and never go into a workflow or a report.
          </p>
        </div>
      </header>
      <div className="case-layout">
        <aside className="case-list">
          <button className={selectedId === 'new' ? 'active' : ''} onClick={() => choose('new')}>
            New account
          </button>
          {accounts.map((account) => (
            <button key={account.id} className={selectedId === account.id ? 'active' : ''} onClick={() => choose(account.id)}>
              <strong>{account.name}</strong>
              <span>{account.origin}</span>
            </button>
          ))}
        </aside>
        <form
          className="editor"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <label>
            Name
            <input value={draft.name} placeholder="AEGIS test account" onChange={(event) => patch({ name: event.target.value })} />
          </label>
          <label>
            Application address
            <input value={draft.origin} placeholder="https://demo.company.com" onChange={(event) => patch({ origin: event.target.value })} />
          </label>
          <div className="field-row">
            <span className="field-label">Sign-in method</span>
            <ThemedSelect label="Sign-in method" value={draft.method} options={METHODS} onChange={(method) => patch({ method: method as AuthMethod })} />
          </div>
          {draft.method !== 'manual' ? (
            <fieldset className="account-extra">
              <legend>Sign-in fields</legend>
              <p className="hint">
                {draft.method === 'sso'
                  ? 'Add a field only when the identity provider asks for it. Use the label printed on that page.'
                  : 'Use the label printed on the site, such as Email, Identity, or Passphrase. Add a password only when the site asks for one.'}
              </p>
              <div className="credential-list">
                <div className="credential-head">
                  <span>Label on the page</span>
                  <span>Value</span>
                </div>
                {draft.fields.map((field) => (
                  <div className="credential-row" key={field.id}>
                    <input
                      aria-label="Label on the page"
                      value={field.label}
                      placeholder="Email"
                      onChange={(event) => updateField(field.id, { label: event.target.value })}
                    />
                    <input
                      aria-label={field.secret ? 'Secret value' : 'Value to type'}
                      type={field.secret ? 'password' : 'text'}
                      value={field.value}
                      autoComplete={field.secret ? 'new-password' : 'off'}
                      placeholder={field.secret && field.hasValue ? 'Saved. Leave blank to keep it.' : 'Value to type'}
                      onChange={(event) => updateField(field.id, { value: event.target.value })}
                    />
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={field.secret}
                        onChange={(event) => updateField(field.id, { secret: event.target.checked })}
                      />
                      Secret
                    </label>
                    <button type="button" className="button quiet small" onClick={() => removeField(field.id)}>
                      Remove
                    </button>
                  </div>
                ))}
              </div>
              <button type="button" className="button quiet small" onClick={() => patch({ fields: [...draft.fields, newField()] })}>
                Add field
              </button>
            </fieldset>
          ) : (
            <p className="hint">Sightline opens a browser window and waits while you sign in, then saves the session.</p>
          )}
          {draft.method === 'sso' ? (
            <div className="field-grid">
              <div className="field-row">
                <span className="field-label">Identity provider</span>
                <ThemedSelect
                  label="Identity provider"
                  value={draft.ssoProvider}
                  options={[
                    { value: 'google', label: 'Google' },
                    { value: 'microsoft', label: 'Microsoft' },
                    { value: 'okta', label: 'Okta' },
                    { value: 'other', label: 'Other' },
                  ]}
                  onChange={(ssoProvider) => patch({ ssoProvider: ssoProvider as SsoProvider })}
                />
              </div>
              <label className="field-row">
                <span className="field-label">Button on the login page</span>
                <input
                  value={draft.ssoButton}
                  placeholder="Sign in with Okta"
                  onChange={(event) => patch({ ssoButton: event.target.value })}
                />
              </label>
            </div>
          ) : null}
          {draft.method === 'email-otp' ? (
            <fieldset className="account-extra">
              <legend>Verification code</legend>
              <p className="hint">
                Use a dedicated test mailbox or an authorized provider. Sightline reads the latest code for this attempt.
                It does not bypass multi-factor checks.
              </p>
              <ThemedSelect
                label="Code source"
                value={draft.otpKind}
                options={[
                  { value: 'imap', label: 'Test mailbox (IMAP)' },
                  { value: 'http', label: 'Email or SMS test provider (HTTPS)' },
                ]}
                onChange={(otpKind) => patch({ otpKind: otpKind as 'imap' | 'http' })}
              />
              {draft.otpKind === 'imap' ? (
                <div className="field-grid">
                  <label className="field-row">
                    <span className="field-label">Host</span>
                    <input value={draft.imapHost} placeholder="imap.example.com" onChange={(event) => patch({ imapHost: event.target.value })} />
                  </label>
                  <label className="field-row">
                    <span className="field-label">Port</span>
                    <input value={draft.imapPort} onChange={(event) => patch({ imapPort: event.target.value })} />
                  </label>
                  <label className="field-row">
                    <span className="field-label">Mailbox username</span>
                    <input value={draft.imapUser} onChange={(event) => patch({ imapUser: event.target.value })} />
                  </label>
                  <label className="field-row">
                    <span className="field-label">Mailbox password</span>
                    <input
                      type="password"
                      value={draft.imapPassword}
                      placeholder={draft.otpHasSecret ? 'Saved. Leave blank to keep it.' : 'App password'}
                      onChange={(event) => patch({ imapPassword: event.target.value })}
                    />
                  </label>
                  <label className="field-row">
                    <span className="field-label">From contains</span>
                    <input value={draft.imapFrom} placeholder="optional" onChange={(event) => patch({ imapFrom: event.target.value })} />
                  </label>
                  <label className="field-row">
                    <span className="field-label">Subject contains</span>
                    <input value={draft.imapSubject} placeholder="optional" onChange={(event) => patch({ imapSubject: event.target.value })} />
                  </label>
                </div>
              ) : (
                <div className="field-grid">
                  <label className="field-row">
                    <span className="field-label">Provider URL</span>
                    <input value={draft.httpUrl} placeholder="https://provider.example/latest-code" onChange={(event) => patch({ httpUrl: event.target.value })} />
                  </label>
                  <label className="field-row">
                    <span className="field-label">Header name</span>
                    <input value={draft.httpHeader} placeholder="Authorization" onChange={(event) => patch({ httpHeader: event.target.value })} />
                  </label>
                  <label className="field-row">
                    <span className="field-label">Header value</span>
                    <input
                      type="password"
                      value={draft.httpSecret}
                      placeholder={draft.otpHasSecret ? 'Saved. Leave blank to keep it.' : 'Secret'}
                      onChange={(event) => patch({ httpSecret: event.target.value })}
                    />
                  </label>
                </div>
              )}
            </fieldset>
          ) : null}
          <div className="field-grid">
            <label className="field-row">
              <span className="field-label">Signed-in URL contains</span>
              <input value={draft.signedInUrl} placeholder="/overview" onChange={(event) => patch({ signedInUrl: event.target.value })} />
            </label>
            <label className="field-row">
              <span className="field-label">Signed-in text</span>
              <input value={draft.signedInText} placeholder="Overview" onChange={(event) => patch({ signedInText: event.target.value })} />
            </label>
          </div>
          <p className="hint">
            Sightline checks the live application before it trusts a saved session. Give a URL, some text that only appears
            once signed in, or both.
            {draft.sessionSavedAt ? ` Session saved ${new Date(draft.sessionSavedAt).toLocaleString()}.` : ' No session saved yet.'}
          </p>
          {draft.method !== 'manual' ? (
            <label>
              Submit button
              <input
                value={draft.submitLabel}
                placeholder="Sign in, Log in, or Continue"
                onChange={(event) => patch({ submitLabel: event.target.value })}
              />
            </label>
          ) : null}
          <div className="editor-actions">
            <button className="button primary" type="submit" disabled={saving}>
              {saving ? 'Saving…' : 'Save account'}
            </button>
            {draft.id && draft.sessionSavedAt ? (
              <button className="button" type="button" onClick={() => void forget()}>
                Forget session
              </button>
            ) : null}
            <button className="button danger" type="button" onClick={() => void remove()}>
              Delete
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
