import type { AuthPrompt, CaseResult, LibraryBlock, PublicAccount, RunReport, TestCase } from '@shared/types';
import type { MapPage } from '@shared/agent';
import type { DiscoveredRoute, ExploredControl } from '@shared/explore';
import type { Playbook, PlaybookIssue, PlaybookRun } from '@shared/playbooks';

export class ApiError extends Error {
  issues: PlaybookIssue[];

  constructor(message: string, issues: PlaybookIssue[] = []) {
    super(message);
    this.issues = issues;
  }
}

export type AccountDraft = {
  name: string;
  origin: string;
  method: PublicAccount['method'];
  fields: { id: string; label: string; value: string; secret: boolean }[];
  submitLabel: string;
  ssoProvider: PublicAccount['ssoProvider'];
  ssoButton: string;
  signedInUrl: string;
  signedInText: string;
  otp?: {
    kind: 'imap' | 'http';
    host?: string;
    port?: number;
    secure?: boolean;
    username?: string;
    password?: string;
    from?: string;
    subject?: string;
    url?: string;
    headerName?: string;
    headerValue?: string;
  } | null;
};

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string; issues?: PlaybookIssue[] } | null;
    throw new ApiError(body?.error || 'The request failed.', body?.issues ?? []);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export const api = {
  cases: () => request<TestCase[]>('/api/cases'),
  createCase: (testCase: Omit<TestCase, 'id' | 'updatedAt'>) =>
    request<TestCase>('/api/cases', { method: 'POST', body: JSON.stringify(testCase) }),
  updateCase: (testCase: TestCase) =>
    request<TestCase>(`/api/cases/${testCase.id}`, { method: 'PUT', body: JSON.stringify(testCase) }),
  deleteCase: (id: string) => request<void>(`/api/cases/${id}`, { method: 'DELETE' }),
  library: () => request<LibraryBlock[]>('/api/library'),
  createBlock: (block: Omit<LibraryBlock, 'id' | 'updatedAt'>) =>
    request<LibraryBlock>('/api/library', { method: 'POST', body: JSON.stringify(block) }),
  updateBlock: (block: LibraryBlock) =>
    request<LibraryBlock>(`/api/library/${block.id}`, { method: 'PUT', body: JSON.stringify(block) }),
  deleteBlock: (id: string) => request<void>(`/api/library/${id}`, { method: 'DELETE' }),
  accounts: () => request<PublicAccount[]>('/api/accounts'),
  createAccount: (account: AccountDraft) =>
    request<PublicAccount>('/api/accounts', { method: 'POST', body: JSON.stringify(account) }),
  updateAccount: (id: string, account: AccountDraft) =>
    request<PublicAccount>(`/api/accounts/${id}`, { method: 'PUT', body: JSON.stringify(account) }),
  deleteAccount: (id: string) => request<void>(`/api/accounts/${id}`, { method: 'DELETE' }),
  forgetSession: (id: string) => request<void>(`/api/accounts/${id}/session`, { method: 'DELETE' }),
  authStatus: () => request<AuthPrompt | null>('/api/auth/status'),
  authContinue: () => request<void>('/api/auth/continue', { method: 'POST' }),
  authCancel: () => request<void>('/api/auth/cancel', { method: 'POST' }),
  runs: () => request<RunReport[]>('/api/runs'),
  run: (caseIds?: string[]) =>
    request<RunReport>('/api/runs', {
      method: 'POST',
      body: JSON.stringify(caseIds ? { caseIds } : {}),
    }),
  playbooks: () => request<Playbook[]>('/api/playbooks'),
  createPlaybook: (playbook: Omit<Playbook, 'id' | 'updatedAt'>) =>
    request<Playbook>('/api/playbooks', { method: 'POST', body: JSON.stringify(playbook) }),
  updatePlaybook: (playbook: Playbook) =>
    request<Playbook>(`/api/playbooks/${playbook.id}`, { method: 'PUT', body: JSON.stringify(playbook) }),
  deletePlaybook: (id: string) => request<void>(`/api/playbooks/${id}`, { method: 'DELETE' }),
  duplicatePlaybook: (id: string) => request<Playbook>(`/api/playbooks/${id}/duplicate`, { method: 'POST' }),
  runPlaybook: (id: string) => request<{ runId: string }>(`/api/playbooks/${id}/run`, { method: 'POST' }),
  runAllPlaybooks: () => request<RunReport>('/api/playbooks/run', { method: 'POST' }),
  playbookRun: (id: string) => request<PlaybookRun>(`/api/playbook-runs/${id}`),
  latestPlaybookRun: (id: string) => request<PlaybookRun | null>(`/api/playbooks/${id}/run`),
  cancelPlaybookRun: (id: string) => request<void>(`/api/playbook-runs/${id}/cancel`, { method: 'POST' }),
  startPromptPlaybook: (body: { startUrl: string; accountId: string; prompt: string }) =>
    request<{ id: string }>('/api/explore/prompt', { method: 'POST', body: JSON.stringify(body) }),
  promptPlaybook: (id: string) =>
    request<{
      id: string;
      status: 'running' | 'ready' | 'failed';
      error?: string;
      startUrl: string;
      accountId: string;
      prompt: string;
      summary: string;
      pages: MapPage[];
      testCase: Omit<TestCase, 'id' | 'updatedAt'> | null;
      caseResult: CaseResult | null;
      playbook: Omit<Playbook, 'id' | 'updatedAt'> | null;
    }>(`/api/explore/prompt/${id}`),
  startRouteMap: (body: { startUrl: string; accountId: string; maxPages: number; instruction: string }) =>
    request<{ id: string }>('/api/explore/routes', { method: 'POST', body: JSON.stringify(body) }),
  routeMap: (id: string) =>
    request<{
      id: string;
      status: 'running' | 'ready' | 'failed';
      error?: string;
      startUrl: string;
      accountId: string;
      instruction: string;
      routes: DiscoveredRoute[];
      controls: ExploredControl[];
      probedPaths: string[];
      probed: boolean;
      playbook: Omit<Playbook, 'id' | 'updatedAt'> | null;
    }>(`/api/explore/routes/${id}`),
};
