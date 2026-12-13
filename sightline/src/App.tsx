import { useCallback, useEffect, useRef, useState } from 'react';
import type { AuthPrompt, LibraryBlock, PublicAccount, RunReport } from '@shared/types';
import type { Playbook } from '@shared/playbooks';
import { api } from './api';
import { Accounts } from './screens/Accounts';
import { Blocks } from './screens/Blocks';
import { Dashboard } from './screens/Dashboard';
import { Docs } from './screens/Docs';
import { Explore } from './screens/Explore';
import { Playbooks } from './screens/Playbooks';
import { Product } from './screens/Product';
import { Reports } from './screens/Reports';

type Screen =
  | { name: 'dashboard' }
  | { name: 'product' }
  | { name: 'playbooks'; playbookId?: string }
  | { name: 'explore' }
  | { name: 'blocks' }
  | { name: 'accounts' }
  | { name: 'reports'; runId?: string }
  | { name: 'docs' };

function parseHash(hash: string): Screen {
  const [name, rawId] = hash.replace(/^#/, '').split('/').filter(Boolean);
  let id: string | undefined;
  if (rawId) {
    try {
      id = decodeURIComponent(rawId);
    } catch {
      id = rawId;
    }
  }
  switch (name) {
    case 'product':
      return { name: 'product' };
    case 'playbooks':
      return id ? { name: 'playbooks', playbookId: id } : { name: 'playbooks' };
    case 'explore':
      return { name: 'explore' };
    case 'blocks':
      return { name: 'blocks' };
    case 'accounts':
      return { name: 'accounts' };
    case 'reports':
      return id ? { name: 'reports', runId: id } : { name: 'reports' };
    case 'docs':
      return { name: 'docs' };
    default:
      return { name: 'dashboard' };
  }
}

function screenHash(screen: Screen): string {
  switch (screen.name) {
    case 'playbooks':
      return screen.playbookId ? `#/playbooks/${encodeURIComponent(screen.playbookId)}` : '#/playbooks';
    case 'reports':
      return screen.runId ? `#/reports/${encodeURIComponent(screen.runId)}` : '#/reports';
    default:
      return `#/${screen.name}`;
  }
}

function sameScreen(a: Screen, b: Screen): boolean {
  if (a.name !== b.name) return false;
  if (a.name === 'playbooks' && b.name === 'playbooks') return (a.playbookId ?? '') === (b.playbookId ?? '');
  if (a.name === 'reports' && b.name === 'reports') return (a.runId ?? '') === (b.runId ?? '');
  return true;
}

function confirmLeave(current: Screen, next: Screen, dirty: boolean): boolean {
  if (current.name !== 'playbooks' || next.name === 'playbooks' || !dirty) return true;
  return window.confirm('This playbook has unsaved changes. Leave without saving?');
}

function readHash(): Screen {
  return parseHash(window.location.hash);
}

function NavIcon({ name }: { name: Screen['name'] | 'collapse' | 'expand' }) {
  const paths: Record<string, string> = {
    dashboard: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
    product: 'M6 3h9l5 5v13H6zM15 3v5h5M9 13h6M9 17h6',
    playbooks: 'M5 7h6M5 12h14M5 17h10',
    explore: 'M4 6h7l2 3h7v10H4zM8 13h8',
    blocks: 'M12 3l8 4.5v9L12 21l-8-4.5v-9z',
    accounts: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 20a7 7 0 0 1 14 0',
    reports: 'M7 3h7l5 5v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM14 3v5h5',
    docs: 'M6 4h9l3 3v13H6zM15 4v3h3M9 11h6M9 15h4',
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
  const [screen, setScreen] = useState<Screen>(readHash);
  const screenRef = useRef(screen);
  const hashRef = useRef(window.location.hash);
  const missingRefresh = useRef('');
  screenRef.current = screen;
  const [playbooks, setPlaybooks] = useState<Playbook[]>([]);
  const [library, setLibrary] = useState<LibraryBlock[]>([]);
  const [accounts, setAccounts] = useState<PublicAccount[]>([]);
  const [runs, setRuns] = useState<RunReport[]>([]);
  const [running, setRunning] = useState(false);
  const [assist, setAssist] = useState<AuthPrompt | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [, setExploring] = useState(false);
  const [navCollapsed, setNavCollapsed] = useState(() => {
    try {
      return localStorage.getItem('sightline-nav') === 'collapsed';
    } catch {
      return false;
    }
  });
  const noteRunning = useCallback((active: boolean) => setRunning(active), []);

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

  function writeHash(next: Screen) {
    const hash = screenHash(next);
    hashRef.current = hash;
    if (window.location.hash !== hash) window.location.hash = hash;
  }

  function open(next: Screen) {
    if (!sameScreen(screenRef.current, next)) {
      if (!confirmLeave(screenRef.current, next, playbookDirty.current)) return;
      setError(null);
      screenRef.current = next;
      setScreen(next);
    } else {
      setError(null);
    }
    writeHash(next);
  }

  async function refresh() {
    const [nextPlaybooks, nextLibrary, nextAccounts, nextRuns] = await Promise.all([
      api.playbooks(),
      api.library(),
      api.accounts(),
      api.runs(),
    ]);
    setPlaybooks(nextPlaybooks);
    setLibrary(nextLibrary);
    setAccounts(nextAccounts);
    setRuns(nextRuns);
  }

  useEffect(() => {
    const onHashChange = () => {
      const next = readHash();
      if (sameScreen(screenRef.current, next)) {
        hashRef.current = window.location.hash;
        return;
      }
      if (!confirmLeave(screenRef.current, next, playbookDirty.current)) {
        if (window.location.hash !== hashRef.current) window.location.hash = hashRef.current;
        return;
      }
      setError(null);
      screenRef.current = next;
      setScreen(next);
      hashRef.current = window.location.hash;
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    let last: AuthPrompt | null = null;
    let stop = false;
    const look = () => {
      api
        .authStatus()
        .then((next) => {
          if (stop) return;
          setAssist(next);
          if (last && !next) {
            Promise.all([api.playbooks(), api.runs()])
              .then(([nextPlaybooks, nextRuns]) => {
                if (stop) return;
                setPlaybooks(nextPlaybooks);
                setRuns(nextRuns);
              })
              .catch(() => undefined);
          }
          last = next;
        })
        .catch(() => undefined);
    };
    look();
    const timer = window.setInterval(look, 1500);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const onFocus = () => {
      Promise.all([api.playbooks(), api.runs()])
        .then(([nextPlaybooks, nextRuns]) => {
          setPlaybooks(nextPlaybooks);
          setRuns(nextRuns);
        })
        .catch(() => undefined);
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  useEffect(() => {
    const wanted =
      screen.name === 'playbooks' && screen.playbookId
        ? { kind: 'playbook' as const, id: screen.playbookId }
        : screen.name === 'reports' && screen.runId
          ? { kind: 'run' as const, id: screen.runId }
          : null;
    if (!wanted) {
      missingRefresh.current = '';
      return;
    }
    const known =
      wanted.kind === 'playbook' ? playbooks.some((playbook) => playbook.id === wanted.id) : runs.some((run) => run.id === wanted.id);
    const token = `${wanted.kind}:${wanted.id}`;
    if (known || missingRefresh.current === token) return;
    missingRefresh.current = token;
    const apply = wanted.kind === 'playbook' ? api.playbooks().then(setPlaybooks) : api.runs().then(setRuns);
    apply.catch(() => {
      if (missingRefresh.current === token) missingRefresh.current = '';
    });
  }, [screen, playbooks, runs]);

  useEffect(() => {
    refresh().catch((reason: Error) => setError(reason.message));
  }, []);

  async function runAll() {
    setRunning(true);
    setError(null);
    try {
      const report = await api.runAllPlaybooks();
      await refresh();
      open({ name: 'reports', runId: report.id });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The run failed.');
    } finally {
      setRunning(false);
    }
  }

  const nav: { name: Screen['name']; label: string }[] = [
    { name: 'dashboard', label: 'Dashboard' },
    { name: 'product', label: 'Product' },
    { name: 'playbooks', label: 'Playbooks' },
    { name: 'explore', label: 'Explore' },
    { name: 'blocks', label: 'Blocks' },
    { name: 'accounts', label: 'Accounts' },
    { name: 'reports', label: 'Reports' },
    { name: 'docs', label: 'Docs' },
  ];

  return (
    <div className={`app${navCollapsed ? ' nav-collapsed' : ''}${screen.name === 'playbooks' ? ' playbook-app' : ''}`}>
      <aside className={`sidebar${navCollapsed ? ' collapsed' : ''}`}>
        <div className="sidebar-head">
          <div>
            <p className="brand">{navCollapsed ? 'S' : 'Sightline'}</p>
            {navCollapsed ? null : (
              <>
                <p className="version">Version 2.6</p>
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
        {screen.name === 'product' ? (
          <Product
            onOpen={(name) => open({ name })}
          />
        ) : null}
        {screen.name === 'dashboard' ? (
          <Dashboard
            playbooks={playbooks}
            runs={runs}
            running={running}
            onRun={() => void runAll()}
            onOpenPlaybooks={() => open({ name: 'playbooks' })}
            onOpenReport={(runId) => open({ name: 'reports', runId })}
          />
        ) : null}
        <div className="screen-slot" hidden={screen.name !== 'playbooks'}>
          <Playbooks
            accounts={accounts}
            library={library}
            visible={screen.name === 'playbooks'}
            initialPlaybookId={screen.name === 'playbooks' ? screen.playbookId : undefined}
            onDirty={(dirty) => (playbookDirty.current = dirty)}
            onRunning={noteRunning}
            onSaved={refresh}
            onError={setError}
          />
        </div>
        <div className="screen-slot" hidden={screen.name !== 'explore'}>
          <Explore
            accounts={accounts}
            onRunning={setExploring}
            onSaved={refresh}
            onOpenPlaybook={(playbookId) => open({ name: 'playbooks', playbookId })}
            onError={setError}
          />
        </div>
        {screen.name === 'blocks' ? (
          <Blocks library={library} playbooks={playbooks} accounts={accounts} onSaved={refresh} onError={setError} />
        ) : null}
        {screen.name === 'accounts' ? (
          <Accounts accounts={accounts} onSaved={refresh} onError={setError} />
        ) : null}
        {screen.name === 'reports' ? (
          <Reports runs={runs} selectedId={screen.runId} onSelect={(runId) => open({ name: 'reports', runId })} />
        ) : null}
        {screen.name === 'docs' ? <Docs /> : null}
      </main>
      {assist ? (
        <div className="assist-backdrop">
          <div className="assist-dialog" role="dialog" aria-modal="true" aria-labelledby="assist-title">
            <h2 id="assist-title">Sign-in needs your help</h2>
            <p>
              {assist.account} · {assist.origin}
            </p>
            <p>{assist.message}</p>
            <div className="editor-actions">
              <button className="button primary" type="button" onClick={() => void api.authContinue()}>
                I’ve signed in
              </button>
              <button className="button danger" type="button" onClick={() => void api.authCancel()}>
                Cancel sign-in
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
