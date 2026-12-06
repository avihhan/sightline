# Sightline

**Version 2.4**

Sightline is a local platform for checking the UX of any website. You write the workflow and the outcome you expect. Sightline opens the site in Chromium, runs the workflow you built, and reports whether the site matched that outcome, including the step where it failed.

Version 2.4 runs on this machine, in headless Chromium, at one desktop size (1280×720). A playbook can branch, and each branch runs to the end before the next branch starts. Workflows are built and run on the Playbooks canvas. **Explore** drafts a playbook from a page, tries safe buttons and search fields when asked, and lets you revise that draft before saving it.

## What changed in Version 2

Version 1 was a straight line of blocks, with no saved sign-in. Version 2 adds:

- **Accounts and sessions.** Sign in once and reuse that browser session across the workflow. Methods are email and password, an email or SMS code from a mailbox you authorize, single sign-on with a test account, and a manual sign-in when a person has to finish in the browser.
- **Labeled sign-in fields.** A site does not have to use the labels "username" and "password". Password can be left off. Secret values stay in an encrypted store, not in the workflow.
- **Waits.** Pause after the page opens, or before a block, for a preset time or a custom number of seconds.
- **Failure handling on interactions.** An interaction can stop the workflow or record the failure and continue. Version 1 always stopped.
- **Playbook Builder.** Build a workflow on a canvas: drag blocks, connect them, configure them, save the graph, and run it. Execution order comes from the connections. Several outgoing connections are walked one branch at a time, depth-first.
- **Collapsible panels.** The sidebar, and the block settings panel in the Playbook Builder, can be collapsed. The choice is remembered in the browser.

## What changed in Version 2.1

- **Playbooks replace test cases.** The Test cases screen is gone. The dashboard runs playbooks. A sequence saved on the Blocks page can be placed on the canvas as one block, and a wait belongs on that block.
- **A loose block does not stop the run.** A block with no connection is skipped. The run follows the connected workflow. Two separate workflows, a loop, or a block on that workflow that is missing its settings still stop the run.
- **Sign-in help is a popup.** When a saved session has to be refreshed and automatic sign-in does not finish, including a code page that stays on Verifying, Sightline opens a browser window and a dialog. Finish signing in, then choose **I’ve signed in**.
- **Run marks stay with the run.** Opening a playbook, or reloading the page, does not paint the previous run onto the blocks. **Refresh** clears the marks on the canvas. The report is kept.

## What changed in Version 2.2

- **Explore maps routes.** Give a start URL and, when the page needs a sign-in, an existing account. Sightline opens that page, reads the links on it, and lists the same-site routes. It does not click through the product.
- **A playbook is saved only when you approve it.** The list is a draft. **Save playbook** stores it and opens it on the canvas. **Discard** drops it. Login is the start when you chose an account, then each route is its own branch: open the URL, then check that the path matches. One route failing does not stop the others.

## What changed in Version 2.3

- **A sentence filters the route map.** After the links are read, **What should this playbook cover?** keeps part of that list. “Test all URL routes” keeps every mapped route. “Test the main functionality” keeps header and navigation links. “Stay on this page,” or a page name from the list, keeps that route. Routes that do not match are shown as left out and are not saved.
- **The sentence cannot invent a page.** A name that was not on the map matches nothing, and Save stays off. A sentence about buttons or forms keeps the named route and says this step does not click or fill anything.

## What changed in Version 2.4

- **Explore tries safe buttons and search fields.** A sentence such as “Test all buttons on this page” opens that page and tries up to eight controls. A control is kept only when the click or the search changes the path, the query, a dialog, or the heading. Delete, pay, and send are listed and not clicked. Other fields are left alone.
- **A dialog that is already open is closed first.** Sightline waits for the page to finish its own redirect, then closes a panel such as What’s new before trying controls. The playbook includes that close step. A URL the page sets by itself is not credited to a button.
- **Revise the draft before saving.** **Revise this draft** can drop a branch, keep only a named branch, add a heading check for text already on the draft, or turn a path check into an exact path. A heading that was not found is not added. Save stays off if every branch is dropped.

Google Cloud hosting, other browsers, other device sizes, branches that run at the same time, and a conversational case builder are still later work.

## Features

### Dashboard

The dashboard shows how many playbooks you have, the result of the latest run, and recent reports. **Run all playbooks** queues every saved playbook and opens the report when the run finishes.

### Playbooks

A playbook has a name, a start URL, an optional description, and the outcome you expect. A wait belongs on the block that should pause. The workflow is a graph on the canvas, not a vertical list. **Execute** saves the playbook first, then runs it. **Refresh** clears the pass and fail marks from the canvas and cancels a run that is still going. See [Playbook Builder](#playbook-builder) for how to connect blocks, including a sequence saved on the Blocks page.

### Explore

**Explore** is the first step of mapping a site from the page itself. Enter a start URL, choose an account if the page requires a sign-in, and choose how many routes to keep (8, 12, or 24). **Map routes** opens the page. A stale session uses the same sign-in popup as a playbook.

The result is a list of same-site links found on that page. Other sites and file links are left out. Write what the playbook should cover, or use one of the examples. The list marks routes the sentence leaves out.

If the sentence asks to test buttons or fields, Sightline tries the safe ones on the selected page and keeps a branch only when the page changes. A dialog that is already open is closed before those tries. Search fields are limited to search, filter, find, and query.

**Revise this draft** edits the list without opening the browser again. Drop a branch, keep only one, check a heading whose text is already on the draft, or use an exact path. Nothing is stored until you choose **Save playbook**. The saved playbook uses the blocks the runner already knows: Login when an account was chosen, then one branch per route or control.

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

1. Drag a block onto the canvas, or click it to add it.
2. Connect the handles from left to right. The connections decide the order, not the position on the canvas.
3. Select a block to name it and set its fields.
4. Save the playbook, then choose **Execute**.

A block can connect to more than one next block. Sightline finishes the first branch, then runs the next branch. The first connection you draw is the first branch. A block that two branches both reach runs once, the first time a branch gets there. The run still uses one Chromium page, so branches do not run at the same time.

Before a run, Sightline checks for a name, a full start URL, an expected outcome, one connected workflow, the settings on the blocks that will run, and a loop. A block left off that workflow is skipped. Two separate workflows do not start.

During a run each block shows waiting, running, passed, failed, skipped, or cancelled. Select a finished block for the duration, the start and finish times, the error, and the screenshot from the start and the end of that block. The same run is listed under **Reports**.

**Arrange** lays a single path in a row and stacks branches under one another. Duplicate and delete apply to a block or to the whole playbook. Unsaved edits are marked, and leaving the page asks before discarding them.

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

Runs are queued, so only one Chromium session runs at a time.

## Still planned

These were named for a later version and are not in Version 2.4:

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

Open [http://localhost:5173](http://localhost:5173).

That starts two processes:

- the web app, served by Vite on port 5173
- the API, on `127.0.0.1:8787`

Vite forwards `/api` and `/screenshots` to the API, so the browser only talks to port 5173. The API binds to localhost and is not exposed on your network.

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

## Where data is stored

| Path | Contents |
| --- | --- |
| `sightline/data/db.json` | Cases, saved blocks, playbooks, and run reports |
| `sightline/data/screenshots/` | Page screenshots for each run |
| `sightline/data/accounts.bin` | Encrypted account records |
| `sightline/data/sessions/` | Encrypted browser sessions, one file per account |
| `sightline/data/secret.key` | The key for those files. It stays on this machine. |

All of `sightline/data/` is local and is left out of git. Case text is still plain text inside `db.json`. Account secrets and sessions are encrypted, and they are not copied into reports. Do not commit the data folder, and do not put a real password in a case field you plan to share.

## Project layout

```
sightline/
  src/                 React app: dashboard, playbooks, explore, blocks, accounts, reports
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
  data/                Local database, sessions, and screenshots (not in git)
automated-ux-testing/  A separate Playwright Test suite for the AEGIS dashboard
```

The web app and the API share `shared/types.ts`, `shared/blocks.ts`, `shared/playbooks.ts`, and `shared/explore.ts`, so a block means the same thing in the editor and in the runner.

## Scripts

Run these from `sightline/`.

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the web app and the API together, and reloads when files change |
| `npm start` | Starts the API only |
| `npx tsc --noEmit` | Typechecks the app, the API, and the shared code |

## Stack

- React 19 and Vite 6 for the interface
- Express 4 for the API
- Playwright (`@playwright/test`) for Chromium and for assertions
- React Flow for the playbook canvas
- TypeScript
- A JSON file for playbooks and reports, and encrypted files for accounts and sessions, so Version 2.4 has no database to install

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
