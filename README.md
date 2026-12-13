# Sightline

Sightline tests the UX of a web app on your machine. Point it at the app you are building, on localhost or a deployed URL. Write the outcome you expect: a route loads, a button opens a dialog, a form keeps the value you typed, a signed-in user lands on the right page. Sightline opens that app in Chromium, runs the steps, and reports whether the app matched, including the step that failed, what was expected, what happened, and a screenshot.

A developer uses it in three ways.

- **Build the test.** On the Playbooks canvas, connect actions and checks, save the playbook, and run it.
- **Draft the test from a sentence.** In Explore, give the start URL and what to test. Sightline maps the app, tries the matching controls, and leaves a draft you approve before it is saved.
- **Let a coding agent write the test.** The agent maps the app through the local API or MCP, writes a playbook from the pages and controls it found, and runs it. You open the playbook and the report in Sightline. Setup is in [Use Sightline from an agent](#use-sightline-from-an-agent).

The run stays on this machine, in headless Chromium, at 1280×720. Sign in once with a saved test account and reuse that session. A visual step can send a snapshot to Percy so you can compare the screen with an approved image.

## Features

### Product

**Product** explains what Sightline does and how a run moves from an outcome, to steps, to Chromium, to a report. It links to Playbooks, Explore, Accounts, and Reports. Open it from the sidebar or at `#/product`.

### Dashboard

The dashboard shows how many playbooks you have, the result of the latest run, and recent reports. **Run all playbooks** queues every saved playbook and opens the report when the run finishes.

![Dashboard. Playbook count, whether the latest run matched, and recent reports.](docs/dashboard.png)

### Playbooks

A playbook has a name, a start URL, an optional description, and the outcome you expect. A wait belongs on the block that should pause. The workflow is a graph on the canvas, not a vertical list. **Execute** saves the playbook first, then runs it. **Refresh** clears the pass and fail marks from the canvas and cancels a run that is still going. See [Playbook Builder](#playbook-builder) for how to connect blocks, including a sequence saved on the Blocks page.

### Explore

**Explore** builds a playbook from a prompt. Enter a start URL, choose an account when the page requires a sign-in, and write **What should this playbook test?** **Build playbook** maps up to 8 pages (24 if you raise the cap from an agent), tries the matching controls, and checks what changed.

A control is kept when the click or the search changes the path, the query, a dialog, or the heading. Delete, pay, and send are listed and left unclicked. Sightline waits for the page to finish its own redirect, then closes a panel that is already open, such as What’s new, before trying controls. That close step is part of the draft. A URL the page sets by itself is not credited to a button.

The draft lists the steps from that run, including steps that failed. **Revise this draft** can drop a branch, keep only a named branch, add a heading check for text already on the draft, or turn a path check into an exact path. A heading that was not on the page is not added. **Discard** drops the draft. Nothing is stored until **Save playbook**. Save stays off when the prompt names a page that was not on the map, or when every branch has been dropped. The saved playbook uses the blocks the runner already knows. When you chose an account, Login is the start, and each route is its own branch. One route failing does not stop the others. A stale session uses the same sign-in popup as a playbook.

### Validation blocks

A validation block is a reusable check. It does not belong to a particular page. It takes a target and an expected state, runs a Playwright assertion, and returns its own **pass** or **fail**.

| Type | What it checks |
| --- | --- |
| Element visibility | An element is visible, or hidden and gone. |
| URL | The address contains text, has a path, matches exactly, matches a pattern, or does not contain text. |
| Text | Text appears on the page or inside an element, reads exactly, or does not appear. |
| Application state | A control is expanded or collapsed, a modal is open or closed, loading has finished, an attribute equals a value, a count matches, a URL parameter equals a value, or a stored value equals a value. |
| Element state | An element is enabled, disabled, checked, unchecked, selected, editable, focused, or holds a value. |

Every validation has:

- a type and an expected state
- a target element, when the check needs one (find it by role and name, visible text, field label, placeholder, test id, or CSS selector)
- an expected value, when the check compares one
- a timeout, in seconds
- a wait before the check
- failure handling: **stop the workflow**, or **record the failure and continue**

### Interaction blocks

Interactions do the work between checks:

- click, type into a field, choose an option, check, uncheck, hover, press a key
- go to a URL or path
- remember the text of an element under a name, so a later block can use it

Each interaction has a timeout, a wait before it runs, and failure handling: stop the workflow, or record the failure and continue.

### Accounts and sessions

The **Accounts** screen stores a test account. A workflow only refers to that account. It does not store the password, the mailbox password, or the saved browser session.

![Accounts. A saved test account, the sign-in method, and the checks that confirm the session is still valid.](docs/accounts.png)

Sign-in methods:

| Method | What Sightline does |
| --- | --- |
| Email and password | Fills the fields you labeled, then submits. A field can be marked secret. A password is optional. |
| Email or SMS code | Fills the form, then reads the code from an IMAP mailbox or an HTTPS provider you configure. It does not bypass a second factor. |
| Single sign-on | Clicks the provider button you name (Google, Microsoft, Okta, or another) and signs in with the test account. A challenge still falls through to the person at the machine. |
| Manual sign-in | Opens a visible browser and waits, up to five minutes, for someone to finish signing in. |

On an authentication block you choose:

- **Reuse the signed-in session** or **sign in again**
- if automatic sign-in cannot finish: **pause and ask**, or **stop**

The session is checked against the live site. A saved file is not treated as proof that the user is still signed in. When a session has to be refreshed and automatic sign-in does not finish, Sightline opens a browser window and a popup so someone can finish signing in. Sessions are encrypted on disk. Reports never include passwords, codes, or session files.

### Reusable blocks

The **Blocks** page stores a named sequence you can drop onto a playbook canvas. A block such as "Sign in" can be followed by "Add an item to cart" by connecting them on the canvas, or both steps can live inside one saved block.

Write `{{name}}` anywhere a value should come from the playbook that uses the block. Selecting that block on the canvas shows an input for each name. `{{startUrl}}` and `{{origin}}` are filled in automatically. Text saved with **Remember text** is available to later steps in the same run.

A saved block cannot contain another saved block. Deleting a block that a playbook still uses is refused until you remove it from those playbooks. Create and edit sequences on the Blocks page, then place them on a playbook.

### Playbook Builder

**Playbooks** is the canvas for the blocks the runner already knows how to execute, plus any sequence saved on the Blocks page. The library lists those blocks only.

![Playbook Builder. The block library is on the left. The canvas shows a multi-branch route and control check, with Save, Execute, and Arrange in the toolbar.](docs/playbook-builder.png)

1. Drag a block onto the canvas, or click it to add it.
2. Connect the handles from left to right. The connections decide the order, not the position on the canvas.
3. Select a block to name it and set its fields.
4. Save the playbook, then choose **Execute**.

A block can connect to more than one next block. Sightline finishes the first branch, then runs the next branch. The first connection you draw is the first branch. A block that two branches both reach runs once, the first time a branch gets there. The run still uses one Chromium page, so branches do not run at the same time.

Before a run, Sightline checks for a name, a full start URL, an expected outcome, one connected workflow, the settings on the blocks that will run, and a loop. A block left off that workflow is skipped. Two separate workflows do not start.

During a run each block shows waiting, running, passed, failed, skipped, or cancelled. Select a finished block for the duration, the start and finish times, the error, and the screenshot from the start and the end of that block. The same run is listed under **Reports**.

**Arrange** lays a single path in a row and stacks branches under one another. Duplicate and delete apply to a block or to the whole playbook. Unsaved edits are marked, and leaving the page asks before discarding them.

### Visual comparison

A visual block sends a snapshot to Percy, of the full page at 1280 pixels wide or of one region. Percy compares it with the approved snapshot of that name. Set `PERCY_TOKEN` in `sightline/.env`. Sightline starts Percy for the run and finishes the build when the run ends. The token is not saved in the playbook. The report and the playbook link to that Percy build. Explore can snapshot the region a control changed when the token is set.

A failure screenshot can outline the element the check was looking for.

### Reports

Each case in a report is marked matched or not matched, with:

- validation counts: passed, failed, and not run
- the expected output beside what happened
- the first failure
- every block, marked pass, fail, fail-and-continued, or skipped
- a wait, when the block paused before it ran
- for a failure: expected value, actual value, the reason, the steps up to that failure, and a screenshot of the page
- a screenshot of the page at the end of the case
- for a sign-in: whether the session was reused, signed in fresh, or had to be signed in again, and why a sign-in failed

Blocks that came from a saved block are labelled with that block's name.

![A matched report. Expected output sits beside what was confirmed, and each block is marked pass.](docs/report-matched.png)

![A report that did not match. The failing step shows the expected state and what Chromium found.](docs/report-did-not-match.png)

Runs are queued, so only one Chromium session runs at a time.

### Workspace

Opening a playbook, or reloading the page, does not paint the previous run onto the blocks. **Refresh** clears the marks on the canvas. The report is kept.

Deep links open a saved page. `#/playbooks/:id` opens that playbook on the canvas, `#/reports/:runId` opens that report, `#/accounts` opens Accounts, and `#/product` opens Product. Vite writes the URL it opened to `sightline/data/app-url`, and those links use that address. Set `SIGHTLINE_APP_URL` to override it.

The sidebar, and the block settings panel in the Playbook Builder, can be collapsed. The choice is remembered in the browser.

### Agents

A coding agent can map the site, read the step reference, check a playbook, save it, and run it. The agent uses the headings, buttons, and fields the map returned. It does not create accounts. A run the agent started uses the same browser window and **I've signed in** dialog as a run from the canvas. The helper CLI, the skill, and the MCP server are described in [Use Sightline from an agent](#use-sightline-from-an-agent).

### CI

A pipeline runs the playbooks that cover the routes a UI change touches. On the playbook, **Routes this playbook covers** lists paths such as `/` or `/#skills`. The job starts Sightline on the runner, matches the changed files to those routes, and runs each match against the deployment URL. The saved start URL stays as you wrote it. The job fails when a run fails. A playbook with no routes is skipped. Setup is in [Run from CI](#run-from-ci).

## Still planned

These are not built yet:

- hosting on Google Cloud
- Firefox, WebKit, and other browsers
- more than one device size
- branches that run at the same time, each with its own page
- a conversational workflow that turns a description into cases and expected outputs

## Requirements

- [Node.js](https://nodejs.org/) 20 or newer
- npm, which ships with Node.js
- a network connection the first time Playwright downloads Chromium

## Installation

From the project root:

```bash
cd sightline
npm install
npx playwright install chromium
```

`npm install` installs the app. `npx playwright install chromium` downloads the browser Sightline drives. You only need to download it again when the Playwright version changes.

## Run it

```bash
cd sightline
npm run dev
```

Open the URL Vite prints. The configured port is 5173; if that port is taken, Vite uses the next free one. Sightline writes the URL it opened to `sightline/data/app-url`, and agent links use that address. Set `SIGHTLINE_APP_URL` to override it.

That starts two processes:

- the web app, served by Vite
- the API, on `127.0.0.1:8787`

Vite forwards `/api` and `/screenshots` to the API, so the browser only talks to the Vite port. The API binds to localhost and is not exposed on your network.

`npm start` runs the API on its own, without the web app. Day-to-day use is `npm run dev`.

Stop the app with Ctrl+C in the terminal that started it.

The first visit creates `sightline/data/db.json` with one sample case that opens [example.com](https://example.com) and checks that the page text is there.

Set `PORT` to move the API off 8787. Set `SIGHTLINE_DATA` to store cases, accounts, and sessions somewhere other than `sightline/data`.

## Build a playbook

1. Open **Playbooks** and choose **New**.
2. Name it, set the start URL, describe the expected outcome, and add an optional description.
3. Add blocks from the library, including a sequence from the Blocks page, and connect them.
4. Select each block and fill in its settings.
5. Save, then choose **Execute**.

## Use Sightline from an agent

A coding agent can write and run a playbook against the local API. The agent does not create accounts and does not drive the browser itself. If the site needs a sign-in, the account must already exist on the Accounts screen. If the named account is missing, or the page is a sign-in page and no account was given, the agent stops and sends the accounts link (`#/accounts` on the app URL).

When a run needs a person to finish signing in, `signIn` is set. Finish in the browser window Sightline opened, then click **I've signed in**. After you confirm, the agent can call `POST /api/auth/continue`. `POST /api/auth/cancel` abandons that sign-in.

### Install the skill

Copy `sightline/agent/skills/sightline` into one of:

- `~/.claude/skills/`
- `~/.cursor/skills/`
- `~/.agents/skills/`
- a project's `.claude/skills/`

An agent that does not load skills can take `sightline/agent/skills/sightline/SKILL.md` as a rule. The helper is `node <skill-dir>/scripts/sightline.mjs`. `SIGHTLINE_API` overrides the API base, which defaults to `http://127.0.0.1:8787`. Set it when `PORT` is not 8787.

### MCP

The server speaks MCP on stdio and calls the local API. `npm run mcp` from `sightline/` starts it. Point the client at that folder so `npx` can resolve `tsx`. Replace `<abs path>` with the absolute path of this repo.

Claude Code, from the `sightline` folder:

```bash
claude mcp add sightline -- npx tsx <abs path>/sightline/mcp/server.ts
```

Cursor, in `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "sightline": {
      "command": "npx",
      "args": ["tsx", "<abs path>/sightline/mcp/server.ts"],
      "cwd": "<abs path>/sightline"
    }
  }
}
```

Antigravity uses the same command and args in its MCP config, `mcp_config.json`, with the working directory set to the `sightline` folder.

### API

| Method and path | What it does |
| --- | --- |
| `GET /api/agent/status` | Whether the API is up, the app URL, whether a run is busy, and a sign-in prompt if one is waiting |
| `GET /api/agent/accounts` | Saved accounts and the accounts link. Does not create an account |
| `POST /api/agent/map` | Start a site map. Returns an id. Optional `account`, and `maxPages` up to 24 |
| `GET /api/agent/map/:id` | Map status, pages, whether the page is a sign-in page, and a sign-in prompt |
| `GET /api/agent/reference` | Interactions, checks, conditions, targets, and roles |
| `POST /api/agent/playbooks/check` | Validate a playbook. Returns `issues` without saving |
| `POST /api/agent/playbooks` | Save a playbook and, by default, start a run. Returns the playbook and report links |
| `GET /api/agent/runs/:runId` | Run status, failures, Percy URL, links, and a sign-in prompt |
| `POST /api/playbooks/:id/run` | Start a saved playbook. Optional `baseUrl` runs it against that origin without changing the saved playbook |
| `POST /api/auth/continue` | Continue after the person has signed in |
| `POST /api/auth/cancel` | Cancel a sign-in that is waiting |

Errors are JSON `{ "error", "issues"? }`.

### Links

The app URL is the one in `sightline/data/app-url`, or `SIGHTLINE_APP_URL` when that is set.

- `#/product` opens the product description
- `#/playbooks/:id` opens the playbook on the canvas, where blocks can be added
- `#/reports/:runId` opens the report
- `#/accounts` opens Accounts

## Run from CI

A pipeline starts Sightline on the runner and calls the local API. Nothing is exposed on the network. Copy [`sightline/ci/github-workflow.yml`](sightline/ci/github-workflow.yml) to `.github/workflows/sightline.yml` in the app repository, and add a `sightline.routes.json` next to the workflow's checkout root. [`sightline/ci/sightline.routes.example.json`](sightline/ci/sightline.routes.example.json) shows the shape.

1. On the playbook, fill **Routes this playbook covers** with the paths that playbook checks, separated by commas. `/` and `/#skills` are paths. Leave the field empty and CI will not select that playbook.
2. In the route map, `ui` is the set of files that count as a UI change. Each route lists the files that affect that path. A path of `*` means a shared file, such as the header, and selects every playbook that has at least one route.
3. Set the repository variable `SIGHTLINE_BASE_URL` to the deployment or preview URL. The job runs the playbook against that origin and leaves the saved start URL unchanged.
4. Playbooks are read from `sightline/data`. That folder is not in git. Restore `db.json` in the job when the runner does not already have it.

The job lists the files in the push, starts Sightline, and runs:

```bash
node agent/skills/sightline/scripts/sightline.mjs ci \
  --base-url "$BASE_URL" \
  --map sightline.routes.json \
  --files changed.txt
```

The command exits with an error when a selected run fails. The output includes each report link. `PERCY_TOKEN` can be set as a secret for visual steps. A playbook that pauses for **I've signed in** cannot finish in the job. Keep that playbook for a local run until sign-in completes without a person.

## Where data is stored

| Path | Contents |
| --- | --- |
| `sightline/data/db.json` | Cases, saved blocks, playbooks, and run reports |
| `sightline/data/screenshots/` | Page screenshots for each run |
| `sightline/data/accounts.bin` | Encrypted account records |
| `sightline/data/sessions/` | Encrypted browser sessions, one file per account |
| `sightline/data/secret.key` | The key for those files. It stays on this machine. |
| `sightline/data/app-url` | The web app URL Vite opened, used in agent links |

All of `sightline/data/` is local and is left out of git. Case text is still plain text inside `db.json`. Account secrets and sessions are encrypted, and they are not copied into reports. Do not commit the data folder, and do not put a real password in a case field you plan to share.

## Project layout

```
sightline/
  src/                 React app: product, dashboard, playbooks, explore, blocks, accounts, reports
  server/              Express API and the workflow runner
    orchestrator.ts    Runs a case's blocks in series and writes the report
    playbook-runner.ts Runs a playbook graph, one branch at a time
    explore-routes.ts  Opens one page and compiles a route playbook for review
    auth/              Sign-in, session checks, and the headed manual step
    blocks/            Locators, interactions, and Playwright assertions
    schema.ts          Checks a case or saved block before it is stored
    store.ts           Reads and writes db.json
    vault.ts           Encrypts accounts and sessions
  shared/              Types and block definitions used by the app and the API
  agent/skills/sightline/  Skill, step reference, and the sightline.mjs CLI for coding agents
  ci/                  Example route map and GitHub Actions workflow
  mcp/server.ts        MCP server (stdio) that calls the local API
  data/                Local database, sessions, screenshots, and app-url (not in git)
automated-ux-testing/  A separate Playwright Test suite for the AEGIS dashboard
```

The web app and the API share `shared/types.ts`, `shared/blocks.ts`, `shared/playbooks.ts`, and `shared/explore.ts`, so a block means the same thing in the editor and in the runner.

## Scripts

Run these from `sightline/`.

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the web app and the API together, and reloads when files change |
| `npm start` | Starts the API only |
| `npm run mcp` | Starts the MCP server on stdio for a coding agent |
| `npx tsc --noEmit` | Typechecks the app, the API, and the shared code |

## Stack

- React 19 and Vite 6 for the interface
- Express 4 for the API
- Playwright (`@playwright/test`) for Chromium and for assertions
- React Flow for the playbook canvas
- TypeScript
- `@modelcontextprotocol/sdk` and `zod` for the MCP server (`npm run mcp`)
- A JSON file for playbooks and reports, and encrypted files for accounts and sessions, so there is no database to install

## The AEGIS test suite

`automated-ux-testing/automated-ux-testing` is a standalone [Playwright Test](https://playwright.dev/) project. It is not part of the Sightline app. It covers login, forms, the dashboard, navigation, and finding filters for the AEGIS dashboard.

```bash
cd automated-ux-testing/automated-ux-testing
npm install
npx playwright install
```

Create a `.env` file in that folder (it is gitignored):

```
AEGIS_IDENTITY=you@example.com
AEGIS_PASSWORD=your-password
```

Then run the suite:

```bash
npx playwright test
npx playwright show-report
```

Signed-in tests save the AEGIS session under `playwright/.auth/`, which is also gitignored.
