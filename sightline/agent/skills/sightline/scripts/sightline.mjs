#!/usr/bin/env node
// Zero-dependency CLI for the local Sightline agent API. JSON goes to stdout; errors go to stderr.
import { readFile } from 'node:fs/promises';

const API = (process.env.SIGHTLINE_API || 'http://127.0.0.1:8787').replace(/\/$/, '');
const NOT_RUNNING = "Sightline isn't running; start it with `npm run dev` in the sightline folder.";

const HELP = `Sightline agent CLI

Talks to the local API at ${API} (override with SIGHTLINE_API).
Playbooks are read from a JSON file so the shell does not have to quote JSON.

Commands
  status
  accounts
  map <url> [--account <name>] [--max <n>] [--timeout <sec>]
  reference
  check <file.json>
  run <file.json> [--agent <name>] [--prompt <text>] [--playbook-id <id>] [--no-wait] [--timeout <sec>]
  ci --base-url <url> --map <sightline.routes.json> --files <changed.txt> [--timeout <sec>]
  wait <runId> [--timeout <sec>]
  continue-sign-in
  cancel-sign-in
  help

map polls every 2s (default timeout 180s). run, wait, and ci poll until each run finishes (default 600s).
unless run is passed --no-wait. Sign-in prompts are printed to stderr while a command is waiting.
ci runs saved playbooks whose routes match the changed files. A playbook with no routes is skipped.
`;

function fail(message) {
  console.error(message);
  process.exit(1);
}

function print(data) {
  console.log(JSON.stringify(data, null, 2));
}

function errorText(status, data) {
  const error = data && typeof data === 'object' ? data.error : undefined;
  if (typeof error === 'string') {
    const pre = error.match(/<pre>([^<]*)<\/pre>/);
    if (pre) return pre[1];
    if (error.trimStart().startsWith('<')) return `HTTP ${status}`;
  }
  return JSON.stringify(data ?? { error: `HTTP ${status}` }, null, 2);
}

function isRefused(err) {
  const seen = new Set();
  const walk = (value) => {
    if (!value || typeof value !== 'object' || seen.has(value)) return false;
    seen.add(value);
    if (value.code === 'ECONNREFUSED') return true;
    if (walk(value.cause)) return true;
    return Array.isArray(value.errors) && value.errors.some(walk);
  };
  return walk(err);
}

async function request(method, path, body) {
  let response;
  try {
    response = await fetch(`${API}${path}`, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    if (isRefused(err)) fail(NOT_RUNNING);
    fail(err instanceof Error ? err.message : String(err));
  }
  if (response.status === 204) return { ok: true };
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }
  if (!response.ok) fail(errorText(response.status, data));
  return data;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function signInLine(signIn) {
  if (!signIn || typeof signIn !== 'object') return '';
  return (
    signIn.message ||
    `Finish signing in as ${signIn.account || 'the account'} in the browser window, then click "I've signed in" in Sightline.`
  );
}

async function poll(path, timeoutSec, done) {
  const deadline = Date.now() + timeoutSec * 1000;
  let latest = null;
  let lastLine = '';
  while (Date.now() < deadline) {
    latest = await request('GET', path);
    const line = signInLine(latest?.signIn);
    if (line && line !== lastLine) {
      console.error(line);
      lastLine = line;
    }
    if (done(latest)) return latest;
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    await sleep(Math.min(2000, remaining));
  }
  fail(`Timed out after ${timeoutSec}s.\n${JSON.stringify(latest, null, 2)}`);
}

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--no-wait') {
      flags['no-wait'] = true;
      continue;
    }
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) fail(`Missing value for --${key}`);
      flags[key] = value;
      i += 1;
      continue;
    }
    positional.push(arg);
  }
  return { positional, flags };
}

function seconds(flags, name, fallback) {
  if (flags[name] === undefined) return fallback;
  const value = Number(flags[name]);
  if (!Number.isFinite(value) || value <= 0) fail(`--${name} must be a positive number of seconds`);
  return value;
}

async function readPlaybook(file) {
  if (!file) fail('Give the path to a playbook JSON file.');
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch (err) {
    fail(`Could not read ${file}: ${err instanceof Error ? err.message : String(err)}`);
  }
  try {
    return JSON.parse(text);
  } catch {
    fail(`${file} is not valid JSON.`);
  }
}

function globToRegExp(glob) {
  const source = String(glob).replace(/\\/g, '/');
  let pattern = '^';
  let index = 0;
  while (index < source.length) {
    if (source.startsWith('**/', index)) {
      pattern += '(?:.*/)?';
      index += 3;
      continue;
    }
    if (source.startsWith('**', index)) {
      pattern += '.*';
      index += 2;
      continue;
    }
    const char = source[index];
    if (char === '*') pattern += '[^/]*';
    else if (char === '?') pattern += '[^/]';
    else if (/[.+^${}()|[\]\\]/.test(char)) pattern += `\\${char}`;
    else pattern += char;
    index += 1;
  }
  return new RegExp(`${pattern}$`);
}

function normalizeRoute(value) {
  const trimmed = String(value ?? '').trim();
  if (!trimmed || trimmed === '*') return '';
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
      const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname || '/';
      return `${path}${url.search}${url.hash}`;
    } catch {
      return '';
    }
  }
  const hashed = trimmed.startsWith('#') ? `/${trimmed}` : trimmed;
  const withSlash = hashed.startsWith('/') ? hashed : `/${hashed}`;
  const hashAt = withSlash.indexOf('#');
  const before = hashAt === -1 ? withSlash : withSlash.slice(0, hashAt);
  const hash = hashAt === -1 ? '' : withSlash.slice(hashAt);
  const queryAt = before.indexOf('?');
  const pathname = queryAt === -1 ? before : before.slice(0, queryAt);
  const search = queryAt === -1 ? '' : before.slice(queryAt);
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname || '/';
  return `${path}${search}${hash}`;
}

function matchesAny(file, patterns) {
  return patterns.some((pattern) => pattern.test(file));
}

async function runCi(flags) {
  const baseUrl = flags['base-url'];
  const mapFile = flags.map;
  const filesFile = flags.files;
  if (!baseUrl || !mapFile || !filesFile) {
    fail('Usage: ci --base-url <url> --map <sightline.routes.json> --files <changed.txt> [--timeout <sec>]');
  }
  let map;
  try {
    map = JSON.parse(await readFile(mapFile, 'utf8'));
  } catch (err) {
    fail(`Could not read ${mapFile}: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!map || !Array.isArray(map.ui) || !Array.isArray(map.routes)) {
    fail('The route map needs a ui array and a routes array.');
  }
  let changedText;
  try {
    changedText = await readFile(filesFile, 'utf8');
  } catch (err) {
    fail(`Could not read ${filesFile}: ${err instanceof Error ? err.message : String(err)}`);
  }
  const changed = changedText
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/\\/g, '/'))
    .filter(Boolean);
  const uiPatterns = map.ui.filter((item) => typeof item === 'string').map(globToRegExp);
  const uiFiles = changed.filter((file) => matchesAny(file, uiPatterns));
  const paths = new Set();
  let coverAll = false;
  for (const entry of map.routes) {
    if (!entry || typeof entry !== 'object') continue;
    const routePath = typeof entry.path === 'string' ? entry.path.trim() : '';
    const files = Array.isArray(entry.files) ? entry.files.filter((item) => typeof item === 'string') : [];
    const patterns = files.map(globToRegExp);
    if (!uiFiles.some((file) => matchesAny(file, patterns))) continue;
    if (routePath === '*') coverAll = true;
    else {
      const route = normalizeRoute(routePath);
      if (route) paths.add(route);
    }
  }
  const listed = await request('GET', '/api/playbooks');
  const playbooks = Array.isArray(listed) ? listed : [];
  const selected = playbooks.filter((playbook) => {
    const routes = (Array.isArray(playbook?.routes) ? playbook.routes : []).map(normalizeRoute).filter(Boolean);
    if (!routes.length) return false;
    if (coverAll) return true;
    return routes.some((route) => paths.has(route));
  });
  const runs = [];
  let failed = false;
  for (const playbook of selected) {
    const started = await request('POST', `/api/playbooks/${encodeURIComponent(playbook.id)}/run`, { baseUrl });
    if (!started?.runId) {
      failed = true;
      runs.push({ playbookId: playbook.id, playbookName: playbook.name, status: 'failed' });
      continue;
    }
    const result = await poll(
      `/api/agent/runs/${started.runId}`,
      seconds(flags, 'timeout', 600),
      (data) => (data.status && data.status !== 'running') || Boolean(data.signIn),
    );
    if (result?.signIn) {
      await request('POST', '/api/auth/cancel').catch(() => undefined);
      failed = true;
      runs.push({
        ...result,
        status: 'failed',
        error: 'This playbook stopped for a person to sign in. CI cannot finish that step.',
      });
      continue;
    }
    if (result?.status !== 'passed') failed = true;
    runs.push(result);
  }
  print({
    baseUrl,
    routes: [...paths],
    coverAll,
    selected: selected.map((playbook) => ({ id: playbook.id, name: playbook.name, routes: playbook.routes ?? [] })),
    runs,
  });
  if (failed) process.exit(1);
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  if (!command || command === 'help' || command === '--help' || command === '-h') {
    console.log(HELP);
    return;
  }
  const { positional, flags } = parseArgs(rest);

  if (command === 'status') {
    print(await request('GET', '/api/agent/status'));
    return;
  }
  if (command === 'accounts') {
    print(await request('GET', '/api/agent/accounts'));
    return;
  }
  if (command === 'reference') {
    print(await request('GET', '/api/agent/reference'));
    return;
  }
  if (command === 'map') {
    const startUrl = positional[0];
    if (!startUrl) fail('Usage: map <url> [--account <name>] [--max <n>] [--timeout <sec>]');
    const body = { startUrl };
    if (flags.account) body.account = flags.account;
    if (flags.max !== undefined) {
      const maxPages = Number(flags.max);
      if (!Number.isInteger(maxPages) || maxPages < 1 || maxPages > 24) fail('--max must be an integer from 1 to 24');
      body.maxPages = maxPages;
    }
    const started = await request('POST', '/api/agent/map', body);
    if (!started?.id) fail(JSON.stringify(started, null, 2));
    const mapped = await poll(
      `/api/agent/map/${started.id}`,
      seconds(flags, 'timeout', 180),
      (data) => data.status === 'ready' || data.status === 'failed',
    );
    if (mapped.status === 'failed') fail(JSON.stringify(mapped, null, 2));
    print(mapped);
    return;
  }
  if (command === 'check') {
    print(await request('POST', '/api/agent/playbooks/check', { playbook: await readPlaybook(positional[0]) }));
    return;
  }
  if (command === 'run') {
    const body = { playbook: await readPlaybook(positional[0]), run: true };
    if (flags.agent) body.agent = flags.agent;
    if (flags.prompt) body.prompt = flags.prompt;
    if (flags['playbook-id']) body.playbookId = flags['playbook-id'];
    const created = await request('POST', '/api/agent/playbooks', body);
    if (flags['no-wait'] || !created?.runId) {
      print(created);
      return;
    }
    print(
      await poll(
        `/api/agent/runs/${created.runId}`,
        seconds(flags, 'timeout', 600),
        (data) => data.status && data.status !== 'running',
      ),
    );
    return;
  }
  if (command === 'wait') {
    const runId = positional[0];
    if (!runId) fail('Usage: wait <runId> [--timeout <sec>]');
    print(
      await poll(
        `/api/agent/runs/${runId}`,
        seconds(flags, 'timeout', 600),
        (data) => data.status && data.status !== 'running',
      ),
    );
    return;
  }
  if (command === 'ci') {
    await runCi(flags);
    return;
  }
  if (command === 'continue-sign-in') {
    print(await request('POST', '/api/auth/continue'));
    return;
  }
  if (command === 'cancel-sign-in') {
    print(await request('POST', '/api/auth/cancel'));
    return;
  }
  fail(`Unknown command: ${command}\n\n${HELP}`);
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)));
