# API overview

Call the local API to map a site, save a playbook, and run it. The web app, a coding agent, and CI all use the same process.

Every endpoint lives on this machine:

```
http://127.0.0.1:8787/api/...
```

The API binds to `127.0.0.1` and is not exposed on your network. The web app is served by Vite, which forwards `/api` and `/screenshots` to that process, so the browser only talks to the Vite port.

## Installation

You need [Node.js](https://nodejs.org/) 20 or newer, and npm, which ships with Node.js. The first Playwright download of Chromium needs a network connection.

From the repository root:

```bash
cd sightline
npm install
npx playwright install chromium
```

`npm install` installs the app. `npx playwright install chromium` downloads the browser Sightline drives. Download it again only when the Playwright version changes.

## Run the app

```bash
cd sightline
npm run dev
```

Open the URL Vite prints. The configured port is 5173. If that port is taken, Vite uses the next free one. Sightline writes the URL it opened to `sightline/data/app-url`. Agent links use that address. Set `SIGHTLINE_APP_URL` to override it.

`npm run dev` starts two processes:

- the web app, served by Vite
- the API, on `127.0.0.1:8787`

`npm start` runs the API on its own, without the web app. Day-to-day use is `npm run dev`. Stop either with Ctrl+C in the terminal that started it.

The first visit creates `sightline/data/db.json` with one sample case that opens [example.com](https://example.com) and checks that the page text is there.

| Variable | What it changes |
| --- | --- |
| `PORT` | Moves the API off 8787 |
| `SIGHTLINE_DATA` | Stores cases, accounts, and sessions somewhere other than `sightline/data` |
| `SIGHTLINE_APP_URL` | Overrides the app URL written into agent links |
| `SIGHTLINE_API` | Overrides the API base the helper CLI calls. Defaults to `http://127.0.0.1:8787` |
| `PERCY_TOKEN` | Enables visual snapshots. It is read from `sightline/.env` and is not saved in a playbook |

## Features

### Explore

**Explore** builds a playbook from a prompt. Enter a start URL, choose an account when the page requires a sign-in, and write **What should this playbook test?** **Build playbook** maps up to 8 pages (24 if you raise the cap from an agent), tries the matching controls, and checks what changed.

A control is kept when the click or the search changes the path, the query, a dialog, or the heading. Delete, pay, and send are listed and left unclicked. Sightline waits for the page to finish its own redirect, then closes a panel that is already open, such as What’s new, before trying controls. That close step is part of the draft. A URL the page sets by itself is not credited to a button.

The draft lists the steps from that run, including steps that failed. **Revise this draft** can drop a branch, keep only a named branch, add a heading check for text already on the draft, or turn a path check into an exact path. A heading that was not on the page is not added. **Discard** drops the draft. Nothing is stored until **Save playbook**. Save stays off when the prompt names a page that was not on the map, or when every branch has been dropped. The saved playbook uses the blocks the runner already knows. When you chose an account, Login is the start, and each route is its own branch. One route failing does not stop the others. A stale session uses the same sign-in popup as a playbook.

`POST /api/explore/prompt` starts a prompt draft. `GET /api/explore/prompt/:id` reads it. `POST /api/explore/routes` starts a route draft for one page. `GET /api/explore/routes/:id` reads that draft.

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

`GET /api/accounts` lists accounts without secrets. `POST /api/accounts` creates one. `PUT /api/accounts/:id` updates one. `DELETE /api/accounts/:id` deletes one. `DELETE /api/accounts/:id/session` forgets the saved browser session. `GET /api/auth/status` reports a sign-in that is waiting. `POST /api/auth/continue` continues after the person has signed in. `POST /api/auth/cancel` abandons that sign-in.

### Playbooks

A playbook has a name, a start URL, an optional description, and the outcome you expect. A wait belongs on the block that should pause. The workflow is a graph on the canvas, not a vertical list. **Execute** saves the playbook first, then runs it. **Refresh** clears the pass and fail marks from the canvas and cancels a run that is still going.

1. Open **Playbooks** and choose **New**.
2. Name it, set the start URL, describe the expected outcome, and add an optional description.
3. Add blocks from the library, including a sequence from the Blocks page, and connect them.
4. Select each block and fill in its settings.
5. Save, then choose **Execute**.

A block can connect to more than one next block. Sightline finishes the first branch, then runs the next branch. The first connection you draw is the first branch. A block that two branches both reach runs once, the first time a branch gets there. The run still uses one Chromium page, so branches do not run at the same time.

Before a run, Sightline checks for a name, a full start URL, an expected outcome, one connected workflow, the settings on the blocks that will run, and a loop. A block left off that workflow is skipped. Two separate workflows do not start.

During a run each block shows waiting, running, passed, failed, skipped, or cancelled. Select a finished block for the duration, the start and finish times, the error, and the screenshot from the start and the end of that block. The same run is listed under **Reports**.

**Arrange** lays a single path in a row and stacks branches under one another. Duplicate and delete apply to a block or to the whole playbook. Unsaved edits are marked, and leaving the page asks before discarding them.

Opening a playbook, or reloading the page, does not paint the previous run onto the blocks. **Refresh** clears the marks on the canvas. The report is kept.

Deep links open a saved page. `#/playbooks/:id` opens that playbook on the canvas, `#/reports/:runId` opens that report, `#/accounts` opens Accounts, and `#/product` opens Product. The sidebar, and the block settings panel, can be collapsed. The choice is remembered in the browser.

### Reusable blocks

The **Blocks** page stores a named sequence you can drop onto a playbook canvas. A block such as "Sign in" can be followed by "Add an item to cart" by connecting them on the canvas, or both steps can live inside one saved block.

Write `{{name}}` anywhere a value should come from the playbook that uses the block. Selecting that block on the canvas shows an input for each name. `{{startUrl}}` and `{{origin}}` are filled in automatically. Text saved with **Remember text** is available to later steps in the same run.

A saved block cannot contain another saved block. Deleting a block that a playbook still uses is refused until you remove it from those playbooks.

`GET /api/library` lists saved blocks. `POST /api/library` creates one. `PUT /api/library/:id` updates one. `DELETE /api/library/:id` deletes one.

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

Blocks that came from a saved block are labelled with that block's name. Runs are queued, so only one Chromium session runs at a time.

`GET /api/runs` lists reports. `GET /api/runs/:id` reads one. `POST /api/runs` starts a case run. `GET /api/playbooks/:id/run` and `GET /api/playbook-runs/:id` read a playbook run. `POST /api/playbook-runs/:id/cancel` cancels one that is still going.

## Components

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
    agent-api.ts       The agent routes under /api/agent
  shared/              Types and block definitions used by the app and the API
  agent/skills/sightline/  Skill, step reference, and the sightline.mjs CLI
  ci/                  Example route map and GitHub Actions workflow
  mcp/server.ts        MCP server (stdio) that calls the local API
  data/                Local database, sessions, screenshots, and app-url (not in git)
```

The web app and the API share `shared/types.ts`, `shared/blocks.ts`, `shared/playbooks.ts`, and `shared/explore.ts`, so a block means the same thing in the editor and in the runner.

| Piece | Role |
| --- | --- |
| React 19 and Vite 6 | The interface |
| Express 4 | The API |
| Playwright (`@playwright/test`) | Chromium and the assertions |
| React Flow | The playbook canvas |
| TypeScript | The app, the API, and the shared types |
| `@modelcontextprotocol/sdk` and `zod` | The MCP server (`npm run mcp`) |
| JSON file plus encrypted files | Playbooks, reports, accounts, and sessions. There is no database to install |

`automated-ux-testing/` is a separate Playwright Test suite. It is not part of the Sightline app. See [The AEGIS test suite](#the-aegis-test-suite).

| Path | Contents |
| --- | --- |
| `sightline/data/db.json` | Cases, saved blocks, playbooks, and run reports |
| `sightline/data/screenshots/` | Page screenshots for each run |
| `sightline/data/accounts.bin` | Encrypted account records |
| `sightline/data/sessions/` | Encrypted browser sessions, one file per account |
| `sightline/data/secret.key` | The key for those files. It stays on this machine. |
| `sightline/data/app-url` | The web app URL Vite opened, used in agent links |

All of `sightline/data/` is local and is left out of git. Case text is still plain text inside `db.json`. Account secrets and sessions are encrypted, and they are not copied into reports. Do not commit the data folder, and do not put a real password in a case field you plan to share.

Run these from `sightline/`.

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the web app and the API together, and reloads when files change |
| `npm start` | Starts the API only |
| `npm run mcp` | Starts the MCP server on stdio for a coding agent |
| `npx tsc --noEmit` | Typechecks the app, the API, and the shared code |

## API

Errors are JSON:

```
{ "error": "human-readable message", "issues": [] }
```

`issues` is present when a playbook or a case fails validation. A missing resource returns `404`. A body the server cannot accept returns `400`.

### Agent

These routes are what a coding agent and the CI helper call. They do not create accounts.

| Method and path | What it does |
| --- | --- |
| `GET /api/agent/status` | Whether the API is up, the app URL, whether a run is busy, and a sign-in prompt if one is waiting |
| `GET /api/agent/accounts` | Saved accounts by id, name, origin, and method, plus the accounts link. No secrets |
| `POST /api/agent/map` | Start a site map. Body: `startUrl`, optional `account`, optional `maxPages` from 1 to 24. Returns `202` and an `id` |
| `GET /api/agent/map/:id` | Map status, pages, whether the page is a sign-in page, and a sign-in prompt |
| `GET /api/agent/reference` | Interactions, checks, conditions, targets, and roles |
| `POST /api/agent/playbooks/check` | Validate a playbook. Returns `ok`, `issues`, and an outline. Does not save |
| `POST /api/agent/playbooks` | Save a playbook and, unless `run` is `false`, start a run. Optional `playbookId` updates an existing playbook. Returns the playbook and report links |
| `GET /api/agent/runs/:runId` | Run status, pass and fail counts, Percy URL, links, and a sign-in prompt |

`POST /api/agent/map` returns `400` when the start address is not a full URL, `maxPages` is outside 1–24, or the named account does not exist. The response includes `accountsLink` and, for an unknown account, the account names.

### App

The web app uses these routes. A run started here uses the same queue as an agent run, so only one Chromium session runs at a time.

| Method and path | What it does |
| --- | --- |
| `GET /api/playbooks` | List playbooks |
| `POST /api/playbooks` | Create a playbook |
| `PUT /api/playbooks/:id` | Update a playbook |
| `DELETE /api/playbooks/:id` | Delete a playbook |
| `POST /api/playbooks/:id/duplicate` | Copy a playbook |
| `POST /api/playbooks/:id/run` | Start a saved playbook. Optional `baseUrl` runs it against that origin and leaves the saved start URL unchanged |
| `POST /api/playbooks/run` | Run every saved playbook |
| `GET /api/playbooks/:id/run` | Read the latest run for a playbook |
| `GET /api/playbook-runs/:id` | Read one playbook run |
| `POST /api/playbook-runs/:id/cancel` | Cancel a playbook run |
| `GET /api/cases` | List cases |
| `POST /api/cases` | Create a case |
| `PUT /api/cases/:id` | Update a case |
| `DELETE /api/cases/:id` | Delete a case |
| `POST /api/runs` | Start a case run |
| `GET /api/runs` | List reports |
| `GET /api/runs/:id` | Read one report |
| `GET /api/library` | List saved blocks |
| `POST /api/library` | Create a saved block |
| `PUT /api/library/:id` | Update a saved block |
| `DELETE /api/library/:id` | Delete a saved block |
| `GET /api/accounts` | List accounts, without secrets |
| `POST /api/accounts` | Create an account |
| `PUT /api/accounts/:id` | Update an account |
| `DELETE /api/accounts/:id` | Delete an account |
| `DELETE /api/accounts/:id/session` | Forget a saved session |
| `GET /api/auth/status` | A sign-in that is waiting for a person |
| `POST /api/auth/continue` | Continue after **I've signed in** |
| `POST /api/auth/cancel` | Abandon that sign-in |
| `POST /api/explore/prompt` | Start an Explore draft from a prompt |
| `GET /api/explore/prompt/:id` | Read that draft |
| `POST /api/explore/routes` | Start a route draft |
| `GET /api/explore/routes/:id` | Read that route draft |

## Coding agents

A coding agent can write and run a playbook against the local API. The agent does not create accounts and does not drive the browser itself. If the site needs a sign-in, the account must already exist on the Accounts screen. If the named account is missing, or the page is a sign-in page and no account was given, the agent stops and sends the accounts link (`#/accounts` on the app URL).

When a run needs a person to finish signing in, `signIn` is set. Finish in the browser window Sightline opened, then click **I've signed in**. After you confirm, the agent can call `POST /api/auth/continue`. `POST /api/auth/cancel` abandons that sign-in.

The app URL is the one in `sightline/data/app-url`, or `SIGHTLINE_APP_URL` when that is set.

- `#/docs` opens this API overview
- `#/product` opens the product description
- `#/playbooks/:id` opens the playbook on the canvas
- `#/reports/:runId` opens the report
- `#/accounts` opens Accounts

### Install the skill

Copy `sightline/agent/skills/sightline` into one of:

- `~/.claude/skills/`
- `~/.cursor/skills/`
- `~/.agents/skills/`
- a project's `.claude/skills/`

An agent that does not load skills can take `sightline/agent/skills/sightline/SKILL.md` as a rule. The helper is `node <skill-dir>/scripts/sightline.mjs`.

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

## CI

A pipeline starts Sightline on the runner and calls the local API. Nothing is exposed on the network. Copy [`sightline/ci/github-workflow.yml`](../../sightline/ci/github-workflow.yml) to `.github/workflows/sightline.yml` in the app repository, and add a `sightline.routes.json` next to the workflow's checkout root. [`sightline/ci/sightline.routes.example.json`](../../sightline/ci/sightline.routes.example.json) shows the shape.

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

## Still planned

These are not built yet:

- hosting on Google Cloud
- Firefox, WebKit, and other browsers
- more than one device size
- branches that run at the same time, each with its own page
- a conversational workflow that turns a description into cases and expected outputs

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
