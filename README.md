# Sightline

Sightline tests the UI/UX of a web app on your machine. Point it at the app you are building, on localhost or a deployed URL. Write the outcome you expect: a route loads, a button opens a dialog, a form keeps the value you typed, a signed-in user lands on the right page. Sightline opens that app in Chromium, runs the steps, and reports whether the app matched, including the step that failed, what was expected, what happened, and a screenshot.

A developer uses it in three ways.

- **Build the test.** On the Playbooks canvas, connect actions and checks, save the playbook, and run it.
- **Draft the test from a sentence.** In Explore, give the start URL and what to test. Sightline maps the app, tries the matching controls, and leaves a draft you approve before it is saved.
- **Let a coding agent write the test.** The agent maps the app through the local API or MCP, writes a playbook from the pages and controls it found, and runs it. You open the playbook and the report in Sightline.

The run stays on this machine, in headless Chromium, at 1280×720. Sign in once with a saved test account and reuse that session. A visual step can send a snapshot to Percy so you can compare the screen with an approved image.

Install, the API, agents, and CI are in the [API overview](docs/api/overview.md).

## Features

### Dashboard

The dashboard shows how many playbooks you have, the result of the latest run, and recent reports. **Run all playbooks** queues every saved playbook and opens the report when the run finishes.

![Dashboard. Playbook count, whether the latest run matched, and recent reports.](docs/dashboard.png)

### Playbooks

A playbook has a name, a start URL, and the outcome you expect. The workflow is a graph. **Execute** saves the playbook, then runs it. **Arrange** lays a single path in a row and stacks branches under one another.

![Playbook Builder. The block library is on the left. The canvas shows a multi-branch route and control check, with Save, Execute, and Arrange in the toolbar.](docs/playbook-builder.png)

1. Drag a block onto the canvas, or click it to add it.
2. Connect the handles from left to right. The connections decide the order.
3. Select a block and set its fields.
4. Save, then choose **Execute**.

A block can lead to more than one next block. Sightline finishes the first branch, then runs the next. One Chromium page is shared, so branches do not run at the same time.

### Explore

Explore builds a playbook from a prompt. Enter a start URL, choose an account when the page requires a sign-in, and describe what to test. Build playbook maps the site, tries the matching controls, and leaves a draft you can revise before it is saved. Nothing is stored until you save. With an account, Login is the start and each route is its own branch, so one failure does not stop the others.

### Validation blocks

A validation block checks one expected state and returns pass or fail. It can check visibility, the URL, text on the page, a dialog or loading state, or whether a control is enabled, checked, or holding a value. Target an element by role, label, text, or selector. Each check has a timeout and a choice: stop the workflow, or record the failure and continue.

### Interaction blocks

Interactions do the work between checks: click, type, choose an option, check, uncheck, hover, press a key, go to a URL, or remember text for a later step. Each one has a timeout and the same failure choice as a validation block.

### Accounts and sessions

The Accounts screen stores a test account. A playbook refers to that account by name. It does not store the password or the saved session.

![Accounts. A saved test account, the sign-in method, and the checks that confirm the session is still valid.](docs/accounts.png)

Sign in with email and password, an email or SMS code, single sign-on, or by finishing the sign-in yourself in a browser window. A login block can reuse the saved session or sign in again. If automatic sign-in cannot finish, the run can pause for you or stop. Sightline checks the session on the live site. Secrets stay encrypted on this machine and never appear in a report.

### Reusable blocks

The Blocks page stores a named sequence you can drop onto a canvas, such as sign-in followed by adding an item to the cart. Write `{{name}}` where a playbook should fill in a value. `{{startUrl}}` and `{{origin}}` are filled in automatically.

### Visual comparison

A visual block sends a full-page or regional snapshot to Percy and compares it with the approved image of that name. Set `PERCY_TOKEN` in `sightline/.env`. The token is not saved in the playbook. The report links to that Percy build.

### Reports

Each run is marked matched or not matched. The report shows the expected output beside what happened, the first failure, and every block as pass, fail, or skipped.

![A matched report. Expected output sits beside what was confirmed, and each block is marked pass.](docs/report-matched.png)

### Agents

A coding agent can map the site, write a playbook from the controls it found, and run it through the local API or MCP. It does not create accounts. The API binds to `http://127.0.0.1:8787`. Setup is in the [API overview](docs/api/overview.md#coding-agents).

| Method and path | What it does |
| --- | --- |
| `GET /api/agent/status` | Whether the API is up, the app URL, whether a run is busy, and a sign-in prompt if one is waiting |
| `GET /api/agent/accounts` | Saved accounts by id, name, origin, and method. No secrets |
| `POST /api/agent/map` | Start a site map. Body: `startUrl`, optional `account`, optional `maxPages` from 1 to 24. Returns `202` and an id |
| `GET /api/agent/map/:id` | Map status, pages, whether the page is a sign-in page, and a sign-in prompt |
| `GET /api/agent/reference` | Interactions, checks, conditions, targets, and roles |
| `POST /api/agent/playbooks/check` | Validate a playbook. Returns issues and does not save |
| `POST /api/agent/playbooks` | Save a playbook and, unless `run` is false, start a run. Returns the playbook and report links |
| `GET /api/agent/runs/:runId` | Run status, pass and fail counts, Percy URL, links, and a sign-in prompt |

### CI

A pipeline runs the playbooks that cover the routes a UI change touches. The job fails when a selected run fails. Setup is in the [API overview](docs/api/overview.md#ci).

## Compared with other tools

For a startup shipping UI changes every few days, with no dedicated QA. Scores are a weighted judgment, not a measured benchmark: 30% write or revise a check the day the UI changes, 25% fail on a real break and stay quiet on a class rename, 20% run that check on the preview, 15% cost and setup, 10% how fast the suite is once it grows.

| Product | Score |
| --- | --- |
| Sightline | 8.1 |
| Playwright | 7.8 |
| Mabl | 7.0 |
| Cypress | 6.4 |

**Yes** means the product does this in its normal workflow. **Partial** means it needs extra setup, a paid tier, or a weaker version. **No** means you build it yourself.

| Checklist | Sightline | Playwright | Cypress | Mabl |
| --- | --- | --- | --- | --- |
| A check can start from a sentence the same day | Yes | No | No | Yes |
| The check can be edited without writing code | Yes | No | Partial | Yes |
| An agent can write the check from the live page | Yes | Partial | Partial | Partial |
| The check asserts the route, label, dialog, or value the user sees | Yes | Yes | Yes | Yes |
| A CSS class rename leaves the check passing | Yes | Yes | Yes | Yes |
| A renamed or removed control fails the check | Yes | Yes | Yes | Partial |
| CI runs only the checks for the files in the push | Yes | No | No | No |
| The same check can target a preview URL | Yes | Yes | Yes | Yes |
| A visual change has a review step | Yes | Partial | Partial | Yes |
| The check is a file in git and shows up in a pull request | No | Yes | Yes | No |
| Many checks finish together in one job | No | Yes | Partial | Yes |
| Chrome, Firefox, and Safari | No | Yes | Partial | Yes |
| No license fee | Yes | Yes | Partial | No |
| Sign-in finishes in CI with no person at the machine | Partial | Yes | Yes | Yes |
| A failed step can be inspected without recording a new test | Partial | Yes | Yes | Yes |
