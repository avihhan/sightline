---
name: sightline
description: Test, QA, or check the UX or routes of a website with Sightline, or create and run a Sightline playbook. Use when the user asks an agent to try a site, map pages, or turn a prompt into checks Sightline can run locally.
---

# Sightline

You write the playbook. Sightline supplies accounts, a site map, and the step reference, then validates, saves, and runs it. Sightline only listens on 127.0.0.1. Never create an account. If the site needs a sign-in, the account must already exist in Sightline. If the named account is missing, or the map has `signInPage: true` and the user did not name an account, stop and send `accountsLink`.

The helper is `node <skill-dir>/scripts/sightline.mjs`. Set `SIGHTLINE_API` only when the API is not `http://127.0.0.1:8787`. Write playbook JSON to a temp file and pass that path. When the `sightline` MCP server is connected, the `sightline_*` tools do the same calls.

## Workflow

1. **Status.** `status`. If the command says Sightline is not running, start `npm run dev` in the `sightline` folder in the background, wait until `status` returns `ok`, then continue. Do not start a second server if one is already up.

2. **Account.** `accounts`. Use the account the user named (match `name` or `id`). If it is not in the list, stop and send `accountsLink`. If you do not know yet whether the site needs a sign-in, map first, then stop when `signInPage` is true and no account was named.

3. **Map.** `map <startUrl> [--account <name>] [--max <n>]`. Same-site pages come back with headings, buttons, and fields. While it waits, a sign-in message on stderr means the user must finish in the browser window and click **I've signed in** (or, after they confirm, run `continue-sign-in`).

4. **Reference.** `reference`, or read `reference.md` next to this file, before you invent a step.

5. **Write the playbook** to a temp file. For "test the routes", one branch per same-site page from the map: `navigate` to that `path`, `check` `url` / `path-is`, then `check` `visibility` / `visible` on a heading the map listed (`target: { "role": "heading", "name": "<heading>" }`). Use only controls and headings the map reported. Skip destructive buttons (delete, pay, send, and the same idea) unless the user asked for them. `account` is the account name; Sightline inserts Login and reuses the saved session. `trunk` runs once after login, then each branch runs from that fork. Trunk steps default to `onFailure: "stop"`. Branch steps default to `onFailure: "continue"`. A role target’s `exact` defaults to true.

6. **Check.** `check <file>`. If `ok` is false, fix every issue and check again.

7. **Run.** `run <file> --agent "<your name>" --prompt "<the user request>"` and wait. Relay any sign-in prompt. After the user confirms, `continue-sign-in`. `cancel-sign-in` abandons it. `wait <runId>` resumes polling.

8. **Reply** with passed or failed, the counts, and the first failures (`step`, `reason`, expected against actual when present). Include the playbook link (open it to view or add blocks) and the report link.

```bash
node <skill-dir>/scripts/sightline.mjs status
node <skill-dir>/scripts/sightline.mjs accounts
node <skill-dir>/scripts/sightline.mjs map https://app.example.com --account "Staging admin"
node <skill-dir>/scripts/sightline.mjs reference
node <skill-dir>/scripts/sightline.mjs check /tmp/playbook.json
node <skill-dir>/scripts/sightline.mjs run /tmp/playbook.json --agent "Claude Code" --prompt "Test the routes"
```

```powershell
node <skill-dir>/scripts/sightline.mjs status
node <skill-dir>/scripts/sightline.mjs accounts
node <skill-dir>/scripts/sightline.mjs map https://app.example.com --account "Staging admin"
node <skill-dir>/scripts/sightline.mjs reference
node <skill-dir>/scripts/sightline.mjs check $env:TEMP\playbook.json
node <skill-dir>/scripts/sightline.mjs run $env:TEMP\playbook.json --agent "Cursor" --prompt "Test the routes"
```

`<skill-dir>` is the folder that contains this file. A run that needs a person leaves `signIn` set. Tell them to finish in the browser window Sightline opened and click **I've signed in**.
