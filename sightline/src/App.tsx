import { useEffect, useRef, useState } from 'react';
import type { AuthPrompt, LibraryBlock, PublicAccount, RunReport, TestCase } from '@shared/types';
import { api } from './api';
import { Accounts } from './screens/Accounts';
import { Blocks } from './screens/Blocks';
import { Cases } from './screens/Cases';
import { Dashboard } from './screens/Dashboard';
import { Playbooks } from './screens/Playbooks';
import { Reports } from './screens/Reports';

type Screen =
  | { name: 'dashboard' }
  | { name: 'cases' }
  | { name: 'playbooks' }
  | { name: 'blocks' }
  | { name: 'accounts' }
  | { name: 'reports'; runId?: string };

function NavIcon({ name }: { name: Screen['name'] | 'collapse' | 'expand' }) {
  const paths: Record<string, string> = {
    dashboard: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
    cases: 'M8 4h8a2 2 0 0 1 2 2v14l-6-3-6 3V6a2 2 0 0 1 2-2z',
    playbooks: 'M5 7h6M5 12h14M5 17h10',
    blocks: 'M12 3l8 4.5v9L12 21l-8-4.5v-9z',
    accounts: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 20a7 7 0 0 1 14 0',
    reports: 'M7 3h7l5 5v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM14 3v5h5',
    collapse: 'M15 6l-6 6 6 6',
    expand: 'M9 6l6 6-6 6',
  };
  return (
    <svg className="nav-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={paths[name]} />
    </svg>
  );
}

export function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'dashboard' });
  const [cases, setCases] = useState<TestCase[]>([]);
  const [library, setLibrary] = useState<LibraryBlock[]>([]);
  const [accounts, setAccounts] = useState<PublicAccount[]>([]);
  const [runs, setRuns] = useState<RunReport[]>([]);
  const [running, setRunning] = useState(false);
  const [assist, setAssist] = useState<AuthPrompt | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [navCollapsed, setNavCollapsed] = useState(() => {
    try {
      return localStorage.getItem('sightline-nav') === 'collapsed';
    } catch {
      return false;
    }
  });
  const playbookDirty = useRef(false);

  function toggleNav() {
    setNavCollapsed((collapsed) => {
      const next = !collapsed;
      try {
        localStorage.setItem('sightline-nav', next ? 'collapsed' : 'open');
      } catch {
        // The layout still changes for this visit when storage is blocked.
      }
      return next;
    });
  }

  function open(next: Screen) {
    if (screen.name === 'playbooks' && next.name !== 'playbooks' && playbookDirty.current) {
      if (!window.confirm('This playbook has unsaved changes. Leave without saving?')) return;
    }
    setError(null);
    setScreen(next);
  }

  async function refresh() {
    const [nextCases, nextLibrary, nextAccounts, nextRuns] = await Promise.all([
      api.cases(),
      api.library(),
      api.accounts(),
      api.runs(),
    ]);
    setCases(nextCases);
    setLibrary(nextLibrary);
    setAccounts(nextAccounts);
    setRuns(nextRuns);
  }

  useEffect(() => {
    if (!running) {
      setAssist(null);
      return;
    }
    const timer = setInterval(() => {
      api.authStatus().then(setAssist).catch(() => undefined);
    }, 1000);
    return () => clearInterval(timer);
  }, [running]);

  useEffect(() => {
    refresh().catch((reason: Error) => setError(reason.message));
  }, []);

  async function run(caseIds?: string[]) {
    setRunning(true);
    setError(null);
    try {
      const report = await api.run(caseIds);
      await refresh();
      setScreen({ name: 'reports', runId: report.id });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The run failed.');
    } finally {
      setRunning(false);
    }
  }

  const nav: { name: Screen['name']; label: string }[] = [
    { name: 'dashboard', label: 'Dashboard' },
    { name: 'cases', label: 'Test cases' },
    { name: 'playbooks', label: 'Playbooks' },
    { name: 'blocks', label: 'Blocks' },
    { name: 'accounts', label: 'Accounts' },
    { name: 'reports', label: 'Reports' },
  ];

  return (
    <div className={`app${navCollapsed ? ' nav-collapsed' : ''}${screen.name === 'playbooks' ? ' playbook-app' : ''}`}>
      <aside className={`sidebar${navCollapsed ? ' collapsed' : ''}`}>
        <div className="sidebar-head">
          <div>
            <p className="brand">{navCollapsed ? 'S' : 'Sightline'}</p>
            {navCollapsed ? null : (
              <>
                <p className="version">Version 2</p>
                <p className="brand-note">Check a site against the outcome you wrote down.</p>
              </>
            )}
          </div>
          <button
            type="button"
            className="nav-toggle"
            aria-expanded={!navCollapsed}
            aria-label={navCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={toggleNav}
          >
            <NavIcon name={navCollapsed ? 'expand' : 'collapse'} />
          </button>
        </div>
        <nav className="nav">
          {nav.map((item) => (
            <button
              key={item.name}
              className={screen.name === item.name ? 'active' : ''}
              aria-label={item.label}
              title={item.label}
              onClick={() => open({ name: item.name } as Screen)}
            >
              <NavIcon name={item.name} />
              {navCollapsed ? null : <span>{item.label}</span>}
            </button>
          ))}
        </nav>
        {navCollapsed ? null : (
          <p className="scope">
          This machine, Chromium, one desktop size. A sign-in is reused while the session stays valid. Playbook branches run one after another. Other browsers, device sizes, and a conversational case builder come later.
          </p>
        )}
      </aside>
      <main className={`main${screen.name === 'playbooks' ? ' builder' : ''}`}>
        {error ? <p className="banner">{error}</p> : null}
        {assist ? (
          <div className="assist" role="status">
            <div>
              <strong>Sightline needs you to finish signing in</strong>
              <p>
                {assist.account} · {assist.origin}
              </p>
              <p>{assist.message}</p>
            </div>
            <div className="editor-actions">
              <button className="button primary" type="button" onClick={() => void api.authContinue()}>
                I’ve signed in
              </button>
              <button className="button danger" type="button" onClick={() => void api.authCancel()}>
                Cancel sign-in
              </button>
            </div>
          </div>
        ) : null}
        {screen.name === 'dashboard' ? (
          <Dashboard
            cases={cases}
            runs={runs}
            running={running}
            onRun={() => run()}
            onOpenCases={() => setScreen({ name: 'cases' })}
            onOpenReport={(runId) => setScreen({ name: 'reports', runId })}
          />
        ) : null}
        {screen.name === 'cases' ? (
          <Cases
            cases={cases}
            library={library}
            accounts={accounts}
            running={running}
            onSaved={refresh}
            onRun={(id) => run([id])}
            onError={setError}
          />
        ) : null}
        {screen.name === 'playbooks' ? (
          <Playbooks accounts={accounts} onDirty={(dirty) => (playbookDirty.current = dirty)} onError={setError} />
        ) : null}
        {screen.name === 'blocks' ? (
          <Blocks library={library} cases={cases} accounts={accounts} onSaved={refresh} onError={setError} />
        ) : null}
        {screen.name === 'accounts' ? (
          <Accounts accounts={accounts} onSaved={refresh} onError={setError} />
        ) : null}
        {screen.name === 'reports' ? (
          <Reports runs={runs} selectedId={screen.runId} onSelect={(runId) => setScreen({ name: 'reports', runId })} />
        ) : null}
      </main>
    </div>
  );
}
