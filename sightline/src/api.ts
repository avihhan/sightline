import type { LibraryBlock, RunReport, TestCase } from '@shared/types';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error || 'The request failed.');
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
  runs: () => request<RunReport[]>('/api/runs'),
  run: (caseIds?: string[]) =>
    request<RunReport>('/api/runs', {
      method: 'POST',
      body: JSON.stringify(caseIds ? { caseIds } : {}),
    }),
};
