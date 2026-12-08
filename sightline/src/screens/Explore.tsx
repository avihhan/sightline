import { useEffect, useMemo, useState } from 'react';
import type { MapPage } from '@shared/agent';
import { reviseDraft } from '@shared/explore';
import type { Playbook } from '@shared/playbooks';
import type { CaseResult, PublicAccount, TestCase } from '@shared/types';
import { ApiError, api } from '../api';
import { ThemedSelect } from '../components/ThemedSelect';

type PromptJob = {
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
};

const EXPLORE_SESSION = 'sightline-explore-session';

type ExploreSession = {
  startUrl: string;
  accountId: string;
  prompt: string;
  revisionText: string;
  job: PromptJob | null;
};

function readExploreSession(): ExploreSession | null {
  try {
    const raw = sessionStorage.getItem(EXPLORE_SESSION);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ExploreSession;
    if (!parsed || typeof parsed.prompt !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}

const EXAMPLES = [
  'Open People and check all the functionality is working on this page',
  'Open People and check the heading',
  'Test each collector section',
  'Search for a host',
];
const REVISIONS = ['Drop Help', 'Keep only People', 'Check the heading People', 'Use the exact path'];

export function Explore({
  accounts,
  onRunning,
  onSaved,
  onOpenPlaybook,
  onError,
}: {
  accounts: PublicAccount[];
  onRunning: (running: boolean) => void;
  onSaved: () => Promise<void>;
  onOpenPlaybook: (id: string) => void;
  onError: (message: string | null) => void;
}) {
  const restored = useState(readExploreSession)[0];
  const [startUrl, setStartUrl] = useState(restored?.startUrl || 'https://');
  const [accountId, setAccountId] = useState(restored?.accountId ?? '');
  const [prompt, setPrompt] = useState(restored?.prompt || 'Open People and check the heading');
  const [revisionText, setRevisionText] = useState(restored?.revisionText ?? '');
  const [jobId, setJobId] = useState<string | null>(restored?.job?.status === 'running' ? restored.job.id : null);
  const [job, setJob] = useState<PromptJob | null>(restored?.job ?? null);
  const [saving, setSaving] = useState(false);
  const observed = useMemo(() => {
    const pages = job?.pages ?? [];
    return pages.flatMap((page) => [page.label, ...page.headings, ...page.buttons.map((button) => button.name), ...page.fields.map((field) => field.name)]);
  }, [job]);
  const revision = useMemo(
    () => (job?.playbook ? reviseDraft(job.playbook, revisionText, observed) : { playbook: null, summary: '' }),
    [job?.playbook, revisionText, observed],
  );
  const savedDraft = revision.playbook;

  useEffect(() => {
    onRunning(job?.status === 'running');
  }, [job?.status, onRunning]);

  useEffect(() => {
    try {
      sessionStorage.setItem(EXPLORE_SESSION, JSON.stringify({ startUrl, accountId, prompt, revisionText, job }));
    } catch {
      // The last explore result still stays on screen when storage is full.
    }
  }, [startUrl, accountId, prompt, revisionText, job]);

  useEffect(() => {
    if (!jobId || job?.status === 'ready' || job?.status === 'failed') return;
    let stop = false;
    let timer = 0;
    const poll = async () => {
      try {
        const next = await api.promptPlaybook(jobId);
        if (stop) return;
        setJob(next);
        if (next.status === 'running') timer = window.setTimeout(() => void poll(), 800);
      } catch (reason) {
        if (stop) return;
        setJob({
          id: jobId,
          status: 'failed',
          error: reason instanceof Error ? reason.message : 'The playbook could not be built.',
          startUrl,
          accountId,
          prompt,
          summary: '',
          pages: [],
          testCase: null,
          caseResult: null,
          playbook: null,
        });
      }
    };
    void poll();
    return () => {
      stop = true;
      window.clearTimeout(timer);
    };
  }, [jobId, job?.status]);

  async function start() {
    onError(null);
    setJobId(null);
    setJob(null);
    setRevisionText('');
    try {
      const started = await api.startPromptPlaybook({ startUrl: startUrl.trim(), accountId, prompt: prompt.trim() });
      setJobId(started.id);
      setJob({
        id: started.id,
        status: 'running',
        startUrl: startUrl.trim(),
        accountId,
        prompt: prompt.trim(),
        summary: '',
        pages: [],
        testCase: null,
        caseResult: null,
        playbook: null,
      });
    } catch (reason) {
      onError(reason instanceof ApiError ? reason.message : 'Could not start the playbook.');
    }
  }

  async function save() {
    if (!savedDraft) return;
    setSaving(true);
    onError(null);
    try {
      const stored = await api.createPlaybook(savedDraft);
      await onSaved();
      onOpenPlaybook(stored.id);
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : 'Could not save the playbook.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Explore</h1>
          <p>
            Describe what to test. Sightline tries each matching control, checks the change it made, snapshots that page, and turns that case into a playbook. Save is the approval.
          </p>
        </div>
        <button className="button primary" type="button" disabled={job?.status === 'running'} onClick={() => void start()}>
          {job?.status === 'running' ? 'Building playbook…' : 'Build playbook'}
        </button>
      </header>

      <section className="panel explore-form">
        <label className="field-row">
          <span className="field-label">Start URL</span>
          <input value={startUrl} onChange={(event) => setStartUrl(event.target.value)} placeholder="https://example.com" />
        </label>
        <ThemedSelect
          label="Account"
          value={accountId}
          placeholder="No sign-in"
          options={[{ value: '', label: 'No sign-in' }, ...accounts.map((account) => ({ value: account.id, label: account.name }))]}
          onChange={setAccountId}
        />
        <label className="field-row">
          <span className="field-label">What should this playbook test?</span>
          <textarea value={prompt} rows={3} onChange={(event) => setPrompt(event.target.value)} placeholder="Open People and check the heading" />
        </label>
        <div className="example-row">
          {EXAMPLES.map((example) => (
            <button key={example} className="button quiet" type="button" onClick={() => setPrompt(example)}>
              {example}
            </button>
          ))}
        </div>
      </section>

      {job?.status === 'running' ? (
        <p className="hint">Mapping the site, then running the test case in Playwright. If sign-in needs you, the popup will appear.</p>
      ) : null}
      {job?.status === 'failed' ? <p className="banner">{job.error || 'The playbook could not be built.'}</p> : null}
      {job?.status === 'ready' ? (
        <section className="panel">
          <div className="panel-head">
            <h2>{job.testCase?.name ?? 'No test case'}</h2>
            <div className="editor-actions">
              <button
                className="button quiet"
                type="button"
                onClick={() => {
                  setJob(null);
                  setRevisionText('');
                }}
              >
                Discard
              </button>
              <button className="button primary" type="button" disabled={saving || !savedDraft} onClick={() => void save()}>
                {saving ? 'Saving…' : 'Save playbook'}
              </button>
            </div>
          </div>
          <p className="hint">{job.summary} {savedDraft ? savedDraft.expectedOutput : 'Change the prompt, or name a page that was mapped.'}</p>
          {job.testCase ? <h3>{job.testCase.name}</h3> : null}
          <ul className="route-list">
            {(job.caseResult?.steps ?? []).map((step, index) => (
              <li key={`${index}:${step.label}`} className={step.status === 'passed' ? undefined : 'left-out'}>
                <strong>{step.label}</strong>
                <span>{step.status === 'passed' ? 'Passed' : step.status === 'failed' ? step.reason || 'Failed' : 'Not run'}</span>
              </li>
            ))}
            {!job.caseResult ? (
              <li>
                <strong>No test case</strong>
                <span>{job.pages.map((page) => page.label).join(', ') || 'No pages'}</span>
              </li>
            ) : null}
          </ul>
          {savedDraft ? <p className="hint">Playbook from this test case: {savedDraft.name}</p> : null}
          {job.playbook ? (
            <label className="field-row">
              <span className="field-label">Revise this draft</span>
              <textarea
                value={revisionText}
                rows={2}
                onChange={(event) => setRevisionText(event.target.value)}
                placeholder="Drop a branch, or check a heading already on the draft"
              />
            </label>
          ) : null}
          {job.playbook ? (
            <div className="example-row">
              {REVISIONS.map((example) => (
                <button key={example} className="button quiet" type="button" onClick={() => setRevisionText(example)}>
                  {example}
                </button>
              ))}
            </div>
          ) : null}
          {revision.summary ? <p className="hint">{revision.summary} Nothing is saved until you approve the draft.</p> : null}
        </section>
      ) : null}
    </div>
  );
}
