# Sightline

**Version 1**

Sightline is a local platform for checking the UX of any website. You write the test case and the outcome you expect. Sightline opens the site in Chromium, runs the workflow you built, and reports whether the site matched that outcome, including the step where it failed.

Version 1 runs on this machine, in headless Chromium, at one desktop size (1280×720). Cases and reusable blocks run in series, one after another.

## Features

### Dashboard

The dashboard shows how many cases you have, the result of the latest run, and recent reports. **Run all cases** queues every saved case and opens the report when the run finishes.

### Test cases

Each case has a name, a start URL, a description of the expected output, and a workflow. The workflow is a vertical chain:

1. Sightline opens the start URL.
2. Each block runs in order, top to bottom.
3. Reorder blocks with the up and down controls.

**Run this case** saves the case first, then runs only that case.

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
- failure handling: **stop the workflow**, or **record the failure and continue**

### Interaction blocks

Interactions do the work between checks:

- click, type into a field, choose an option, check, uncheck, hover, press a key
- go to a URL or path
- remember the text of an element under a name, so a later block can use it

An interaction that fails always stops the workflow.

### Reusable blocks

The **Blocks** screen stores a named sequence you can drop into any case. A block such as "Sign in" can be followed by "Add an item to cart" in the same workflow.

Write `{{name}}` anywhere a value should come from the case that uses the block. The case shows an input for each name. `{{startUrl}}` and `{{origin}}` are filled in automatically. Text saved with **Remember text** is available to later blocks in the same run.

A saved block cannot contain another saved block in Version 1. Deleting a block that a case still uses is refused until you remove it from those cases.

**Save steps as a reusable block** on a test case copies that case's workflow into the library.

### Reports

Each case in a report is marked matched or not matched, with:

- validation counts: passed, failed, and not run
- the expected output beside what happened
- the first failure
- every block, marked pass, fail, fail-and-continued, or skipped
- for a failure: expected value, actual value, the reason, the steps up to that failure, and a screenshot of the page
- a screenshot of the page at the end of the case

Blocks that came from a saved block are labelled with that block's name.

Runs are queued, so only one Chromium session runs at a time.

## Planned for Version 2

Version 1 is the local prototype. Version 2 is where the platform grows beyond one machine and one straight line of blocks:

- hosting on Google Cloud
- Firefox, WebKit, and other browsers
- more than one device size
- joining blocks in parallel, not only in series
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

## Build a case

1. Open **Test cases** and choose **New case**.
2. Name it, set the start URL (including `https://`), and describe the expected output.
3. Add blocks with **+ Interaction**, **+ Validation**, or **Add a saved block**.
4. Open a block with **Edit**. Set the element, the expected state, the timeout, and whether a failure should stop the workflow.
5. Save the case, then choose **Run this case**.

The report opens when the run finishes. A case needs at least one validation, so the report can say whether the outcome matched.

## Where data is stored

| Path | Contents |
| --- | --- |
| `sightline/data/db.json` | Cases, saved blocks, and run reports |
| `sightline/data/screenshots/` | Page screenshots for each run |

Both paths are local and are left out of git. Anything you type into a case, including a password passed into a block input, is stored in `db.json` as plain text. That is fine on your own machine. Do not commit that file, and do not put real secrets in a case you plan to share.

## Project layout

```
sightline/
  src/                 React app: dashboard, cases, blocks, reports
  server/              Express API and the workflow runner
    orchestrator.ts    Runs a case's blocks in series and writes the report
    blocks/            Locators, interactions, and Playwright assertions
    schema.ts          Checks a case or saved block before it is stored
    store.ts           Reads and writes db.json
  shared/              Types and block definitions used by the app and the API
  data/                Local database and screenshots (not in git)
automated-ux-testing/  A separate Playwright Test suite for the AEGIS dashboard
```

The web app and the API share `shared/types.ts` and `shared/blocks.ts`, so a block means the same thing in the editor and in the runner.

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
- TypeScript
- A JSON file for storage, so Version 1 has no database to install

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
