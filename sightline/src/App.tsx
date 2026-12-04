import { useEffect, useState } from 'react';
import type { LibraryBlock, RunReport, TestCase } from '@shared/types';
import { api } from './api';
import { Blocks } from './screens/Blocks';
import { Cases } from './screens/Cases';
import { Dashboard } from './screens/Dashboard';
import { Reports } from './screens/Reports';

type Screen =
  | { name: 'dashboard' }
  | { name: 'cases' }
  | { name: 'blocks' }
  | { name: 'reports'; runId?: string };

export function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'dashboard' });
  const [cases, setCases] = useState<TestCase[]>([]);
  const [library, setLibrary] = useState<LibraryBlock[]>([]);
  const [runs, setRuns] = useState<RunReport[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    const [nextCases, nextLibrary, nextRuns] = await Promise.all([api.cases(), api.library(), api.runs()]);
    setCases(nextCases);
    setLibrary(nextLibrary);
    setRuns(nextRuns);
  }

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
    { name: 'blocks', label: 'Blocks' },
    { name: 'reports', label: 'Reports' },
  ];

  return (
    <div className="app">
      <aside className="sidebar">
        <div>
          <p className="brand">Sightline</p>
          <p className="version">Version 1</p>
          <p className="brand-note">Check a site against the outcome you wrote down.</p>
        </div>
        <nav className="nav">
          {nav.map((item) => (
            <button
              key={item.name}
              className={screen.name === item.name ? 'active' : ''}
              onClick={() => {
                setError(null);
                setScreen({ name: item.name } as Screen);
              }}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <p className="scope">
          This machine, Chromium, one desktop size. Blocks run in series; parallel branches, other browsers, device
          sizes, and a conversational case builder come later.
        </p>
      </aside>
      <main className="main">
        {error ? <p className="banner">{error}</p> : null}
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
            running={running}
            onSaved={refresh}
            onRun={(id) => run([id])}
            onError={setError}
          />
        ) : null}
        {screen.name === 'blocks' ? (
          <Blocks library={library} cases={cases} onSaved={refresh} onError={setError} />
        ) : null}
        {screen.name === 'reports' ? (
          <Reports runs={runs} selectedId={screen.runId} onSelect={(runId) => setScreen({ name: 'reports', runId })} />
        ) : null}
      </main>
    </div>
  );
}
