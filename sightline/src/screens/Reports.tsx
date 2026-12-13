import { formatDelay } from '@shared/blocks';
import { percyBuildLink } from '@shared/playbooks';
import type { CaseResult, RunReport, StepLog } from '@shared/types';

function when(value: string) {
  return new Date(value).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function statusLabel(step: StepLog) {
  if (step.status === 'passed') return 'Pass';
  if (step.status === 'skipped') return 'Skipped';
  return step.onFailure === 'continue' ? 'Fail · continued' : 'Fail';
}

function kindLabel(step: StepLog) {
  if (step.kind === 'validation') return 'Validation';
  if (step.kind === 'interaction') return 'Interaction';
  if (step.kind === 'navigate') return 'Start';
  if (step.kind === 'authentication') return 'Sign in';
  return null;
}

function authOutcome(outcome: string) {
  switch (outcome) {
    case 'reused':
      return 'Signed-in session reused';
    case 'reauthenticated':
      return 'Session had expired and was signed in again';
    case 'assisted':
      return 'Someone finished signing in';
    case 'failed':
      return 'Sign-in failed';
    default:
      return 'Signed in';
  }
}

function Step({ step }: { step: StepLog }) {
  const kind = kindLabel(step);
  return (
    <li className={`step ${step.status}${step.kind ? ` ${step.kind}` : ''}`}>
      <span className="step-status">{statusLabel(step)}</span>
      <div className="step-body">
        <p className="step-title">
          {kind ? <span className="step-kind">{kind}</span> : null}
          {step.group ? <span className="step-group">{step.group}</span> : null}
          <span>{step.label}</span>
          {step.durationMs !== undefined && step.status !== 'skipped' ? (
            <span className="step-time">{(step.durationMs / 1000).toFixed(1)}s</span>
          ) : null}
        </p>

        {step.waitedMs ? (
          <p className="detail quiet">
            Waited {formatDelay(step.waitedMs)} {step.kind === 'navigate' ? 'after the page opened' : 'before this step'}.
          </p>
        ) : null}

        {step.status === 'passed' && step.actual && step.kind !== 'validation' ? (
          <p className="detail quiet">{step.actual}</p>
        ) : null}
        {step.status === 'passed' && step.kind === 'validation' && step.actual ? (
          <p className="detail quiet">Observed: {step.actual}</p>
        ) : null}
        {step.status !== 'failed' && step.screenshot?.includes('-marked.png') ? (
          <a className="shot" href={step.screenshot} target="_blank" rel="noreferrer">
            <img src={step.screenshot} alt={`“${step.label}” with the control outlined`} />
            <span>The control under test is outlined. Open full size.</span>
          </a>
        ) : null}

        {step.status === 'failed' ? (
          <div className="failure">
            {step.expected || step.actual ? (
              <div className="compare tight">
                <section>
                  <h4>Expected</h4>
                  <p>{step.expected ?? step.label}</p>
                </section>
                <section>
                  <h4>Actual</h4>
                  <p>{step.actual ?? 'The step could not finish.'}</p>
                </section>
              </div>
            ) : null}
            {step.reason || step.detail ? (
              <p className="reason">
                <strong>Reason:</strong> {step.reason ?? step.detail}
              </p>
            ) : null}
            {step.trail?.length ? (
              <details className="trail">
                <summary>Steps up to this failure ({step.trail.length})</summary>
                <ol>
                  {step.trail.map((line, index) => (
                    <li key={index} className={line.startsWith('✗') ? 'bad' : ''}>
                      {line}
                    </li>
                  ))}
                </ol>
              </details>
            ) : null}
            {step.screenshot ? (
              <a className="shot" href={step.screenshot} target="_blank" rel="noreferrer">
                <img src={step.screenshot} alt={`Page when “${step.label}” failed`} />
                <span>{step.screenshot.includes('-marked.png') ? 'The control under test is outlined. Open full size.' : 'Screenshot at failure. Open full size.'}</span>
              </a>
            ) : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}

function Counts({ result }: { result: CaseResult }) {
  if (!result.validations) return null;
  const { passed, failed, skipped } = result.validations;
  return (
    <div className="counts">
      <span className="pass">{passed} passed</span>
      <span className="fail">{failed} failed</span>
      {skipped ? <span>{skipped} not run</span> : null}
      {result.stoppedEarly ? <span className="fail">Stopped early</span> : null}
    </div>
  );
}

export function Reports({
  runs,
  selectedId,
  onSelect,
}: {
  runs: RunReport[];
  selectedId?: string;
  onSelect: (runId: string) => void;
}) {
  const selected = (selectedId ? runs.find((run) => run.id === selectedId) : runs[0]) ?? null;
  const percyUrl = percyBuildLink(selected?.percyUrl);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Reports</h1>
          <p>Every validation block reports pass or fail on its own, with what was expected, what Chromium saw, and why it failed.</p>
        </div>
      </header>

      {runs.length === 0 ? (
        <p className="empty">No reports yet. Run a test case from the dashboard.</p>
      ) : (
        <div className="report-layout">
          <ul className="report-list">
            {runs.map((run) => (
              <li key={run.id}>
                <button className={run.id === selected?.id ? 'active' : ''} onClick={() => onSelect(run.id)}>
                  <span>{when(run.finishedAt)}</span>
                  <span className="meta">
                    {run.passed} matched · {run.failed} did not
                  </span>
                </button>
              </li>
            ))}
          </ul>

          {selected ? (
            <div className="report-detail">
              <p className="meta">
                {selected.browser} · {selected.viewport.label} {selected.viewport.width}×{selected.viewport.height}
              </p>
              {percyUrl ? (
                <p className="percy-link">
                  <a href={percyUrl} target="_blank" rel="noreferrer">
                    Open this run in Percy
                  </a>
                  <span>The visual diff stays in Percy.</span>
                </p>
              ) : null}
              {selected.results.map((result) => (
                <article className="result" key={result.caseId}>
                  <header>
                    <h2>{result.caseName}</h2>
                    <span className={result.matched ? 'badge pass' : 'badge fail'}>
                      {result.matched ? 'Matched' : 'Did not match'}
                    </span>
                  </header>
                  <p className="url">{result.startUrl}</p>
                  <Counts result={result} />
                  {result.authentication ? (
                    <p className="meta">
                      {authOutcome(result.authentication.outcome)} · {result.authentication.account} ·{' '}
                      {result.authentication.attempts} sign-in attempt{result.authentication.attempts === 1 ? '' : 's'}
                    </p>
                  ) : null}
                  <div className="compare">
                    <section>
                      <h3>Expected output</h3>
                      <p>{result.expectedOutput}</p>
                    </section>
                    <section>
                      <h3>{result.matched ? 'What was confirmed' : 'What happened'}</h3>
                      <p>{result.actualOutput}</p>
                    </section>
                  </div>
                  {result.failedAt ? (
                    <p className="failed-at">
                      First failure: <strong>{result.failedAt}</strong>
                    </p>
                  ) : null}
                  <h3>Workflow</h3>
                  <ol className="timeline">
                    {result.steps.map((step, index) => (
                      <Step key={`${result.caseId}-${index}`} step={step} />
                    ))}
                  </ol>
                  {result.screenshot ? (
                    <>
                      <h3>Final page</h3>
                      <img src={result.screenshot} alt={`Page at the end of ${result.caseName}`} />
                    </>
                  ) : null}
                </article>
              ))}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
