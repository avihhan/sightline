type Destination = 'playbooks' | 'explore' | 'accounts' | 'reports';

const steps = [
  {
    title: 'Name the site and the outcome',
    body: 'A playbook has a start URL and the result you expect. That sentence is what the report is graded against.',
  },
  {
    title: 'Write the steps',
    body: 'Draw blocks on the canvas, ask Explore to draft them from a prompt, or let a coding agent write them through the local API or the MCP server.',
  },
  {
    title: 'Run it in Chromium',
    body: 'Sightline opens the site headless at 1280×720. A named account reuses the saved session. If sign-in needs a person, a browser window opens and the app waits for I’ve signed in.',
  },
  {
    title: 'Read the report',
    body: 'Each block is marked passed, failed, or skipped. The report shows the first failure, expected against actual, and a screenshot. Branches run one after another on the same page.',
  },
];

const pieces = [
  {
    title: 'Playbooks',
    body: 'The canvas is the workflow. Connect blocks left to right. A block with several outgoing connections is a branch: the first branch finishes, then the next one starts.',
    to: 'playbooks' as const,
    label: 'Open Playbooks',
  },
  {
    title: 'Explore',
    body: 'Give a start URL and a sentence about what to test. Explore maps up to eight pages, tries the matching controls, and leaves a draft you can revise before saving.',
    to: 'explore' as const,
    label: 'Open Explore',
  },
  {
    title: 'Accounts',
    body: 'A test account lives here, encrypted on this machine. The playbook only stores the account name. Email and password, a mailbox code, single sign-on, and a manual sign-in are supported.',
    to: 'accounts' as const,
    label: 'Open Accounts',
  },
  {
    title: 'Reports',
    body: 'Every run lands here with pass and fail counts, the step that failed, and screenshots. A visual block also links to the Percy build when a token is set.',
    to: 'reports' as const,
    label: 'Open Reports',
  },
];

export function Product({ onOpen }: { onOpen: (name: Destination) => void }) {
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">Version 2.6</p>
          <h1>Sightline</h1>
          <p>
            Sightline checks the UX of a website on this machine. You write the workflow and the outcome you expect. Sightline opens the site, runs those steps, and reports whether the site matched.
          </p>
        </div>
      </header>

      <section className="panel product-lead">
        <h2>How it works</h2>
        <ol className="product-steps">
          {steps.map((step, index) => (
            <li key={step.title}>
              <span>{index + 1}</span>
              <div>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="product-grid">
        {pieces.map((piece) => (
          <article key={piece.title} className="panel product-card">
            <h2>{piece.title}</h2>
            <p>{piece.body}</p>
            <button className="button quiet" type="button" onClick={() => onOpen(piece.to)}>
              {piece.label}
            </button>
          </article>
        ))}
      </section>

      <section className="panel product-lead">
        <h2>What a step can do</h2>
        <div className="product-split">
          <div>
            <h3>Actions</h3>
            <p>Click, fill, select, check, hover, press a key, or go to a path. A step can remember text for a later step to use.</p>
          </div>
          <div>
            <h3>Checks</h3>
            <p>Visibility, the URL, text on the page, a dialog or other app state, and whether a control is enabled, checked, or holding a value.</p>
          </div>
          <div>
            <h3>Visual comparison</h3>
            <p>
              A visual block sends a snapshot to Percy, of the full page or one region. Percy compares it with the approved snapshot of that name. Set <code>PERCY_TOKEN</code> in <code>sightline/.env</code>. The token is not saved in the playbook.
            </p>
          </div>
        </div>
      </section>

      <section className="panel product-lead">
        <h2>From an agent</h2>
        <p>
          The local API and the MCP server let a coding agent map the site, read the step reference, and save a playbook. The agent uses only the headings, buttons, and fields the map returned. It does not create accounts. If the site needs a sign-in, the account must already exist on Accounts.
        </p>
      </section>
    </div>
  );
}
