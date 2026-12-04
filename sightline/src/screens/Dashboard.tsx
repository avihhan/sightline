import type { RunReport, TestCase } from '@shared/types';

function when(value: string) {
  return new Date(value).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function Dashboard({
  cases,
  runs,
  running,
  onRun,
  onOpenCases,
  onOpenReport,
}: {
  cases: TestCase[];
  runs: RunReport[];
  running: boolean;
  onRun: () => void;
  onOpenCases: () => void;
  onOpenReport: (runId: string) => void;
}) {
  const latest = runs[0];
  const passRate = latest && latest.passed + latest.failed > 0
    ? Math.round((latest.passed / (latest.passed + latest.failed)) * 100)
    : null;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Dashboard</h1>
          <p>Write the cases, write what should happen, then run them in Chromium.</p>
        </div>
        <button className="button primary" onClick={onRun} disabled={running || cases.length === 0}>
          {running ? 'Running in Chromium…' : 'Run all cases'}
        </button>
      </header>

      <section className="metrics">
        <article className="metric">
          <span>Test cases</span>
          <strong>{cases.length}</strong>
        </article>
        <article className="metric">
          <span>Last run matched</span>
          <strong>{passRate === null ? '—' : `${passRate}%`}</strong>
        </article>
        <article className="metric">
          <span>Last run</span>
          <strong>{latest ? when(latest.finishedAt) : 'Not yet'}</strong>
        </article>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Recent reports</h2>
          <button className="button quiet" onClick={onOpenCases}>
            Edit cases
          </button>
        </div>
        {runs.length === 0 ? (
          <p className="empty">Run a case and the report will land here, with the expected output beside what Chromium actually found.</p>
        ) : (
          <ul className="report-list">
            {runs.slice(0, 6).map((run) => (
              <li key={run.id}>
                <button onClick={() => onOpenReport(run.id)}>
                  <span>{when(run.finishedAt)}</span>
                  <span>
                    {run.passed} matched · {run.failed} did not
                  </span>
                  <span className="meta">
                    {run.browser} · {run.viewport.width}×{run.viewport.height}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
