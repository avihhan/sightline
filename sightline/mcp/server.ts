// shortcut: HTTP polling is duplicated in agent/skills/sightline/scripts/sightline.mjs, fold them together if the agent API grows.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

const NOT_RUNNING = "Sightline isn't running; start it with `npm run dev` in the sightline folder.";

class ApiError extends Error {
  detail: unknown;

  constructor(message: string, detail?: unknown) {
    super(message);
    this.detail = detail;
  }
}

function base() {
  return (process.env.SIGHTLINE_API || 'http://127.0.0.1:8787').replace(/\/$/, '');
}

function isRefused(err: unknown): boolean {
  const seen = new Set<unknown>();
  const walk = (value: unknown): boolean => {
    if (!value || typeof value !== 'object' || seen.has(value)) return false;
    seen.add(value);
    if ('code' in value && value.code === 'ECONNREFUSED') return true;
    if ('cause' in value && walk(value.cause)) return true;
    return 'errors' in value && Array.isArray(value.errors) && value.errors.some(walk);
  };
  return walk(err);
}

async function call(method: string, path: string, body?: unknown): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`${base()}${path}`, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    if (isRefused(err)) throw new ApiError(NOT_RUNNING);
    throw new ApiError(err instanceof Error ? err.message : String(err));
  }
  if (response.status === 204) return { ok: true };
  const text = await response.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }
  if (!response.ok) {
    const parsed = httpError(response.status, data);
    throw new ApiError(parsed.message, parsed.detail);
  }
  return data;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function httpError(status: number, data: unknown): { message: string; detail?: unknown } {
  const error = data && typeof data === 'object' && 'error' in data ? data.error : undefined;
  if (typeof error === 'string') {
    const pre = error.match(/<pre>([^<]*)<\/pre>/);
    if (pre) return { message: pre[1] };
    if (!error.trimStart().startsWith('<')) return { message: error, detail: data };
  }
  return { message: `HTTP ${status}` };
}

function asRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ApiError('Sightline returned a response that was not a JSON object.');
  }
  return value as Record<string, unknown>;
}

function signInLine(signIn: unknown) {
  if (!signIn || typeof signIn !== 'object') return '';
  const prompt = signIn as { message?: unknown; account?: unknown };
  if (typeof prompt.message === 'string' && prompt.message) return prompt.message;
  const account = typeof prompt.account === 'string' ? prompt.account : 'the account';
  return `Finish signing in as ${account} in the browser window, then click "I've signed in" in Sightline.`;
}

/** Poll a GET until `finished`. When sign-in is waiting, return that payload so the agent can tell the user. */
async function poll(path: string, timeoutSec: number, finished: (data: Record<string, unknown>) => boolean) {
  const deadline = Date.now() + timeoutSec * 1000;
  let latest: Record<string, unknown> | null = null;
  let lastLine = '';
  while (Date.now() < deadline) {
    latest = asRecord(await call('GET', path));
    const line = signInLine(latest.signIn);
    if (line && line !== lastLine) {
      console.error(line);
      lastLine = line;
    }
    if (finished(latest)) return latest;
    if (latest.signIn) return latest;
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;
    await sleep(Math.min(2000, remaining));
  }
  throw new ApiError(`Timed out after ${timeoutSec}s.`, latest);
}

function jsonText(data: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] };
}

function failure(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  const detail = err instanceof ApiError && err.detail !== undefined ? `\n${JSON.stringify(err.detail, null, 2)}` : '';
  return { isError: true as const, content: [{ type: 'text' as const, text: message + detail }] };
}

async function runTool(fn: () => Promise<unknown>) {
  try {
    return jsonText(await fn());
  } catch (err) {
    return failure(err);
  }
}

const playbookSchema = z.looseObject({}).describe('Compact Sightline playbook: name, startUrl, expectedOutput, optional account, trunk, branches');

const server = new McpServer({ name: 'sightline', version: '2.6.0' });

server.registerTool(
  'sightline_status',
  { description: 'Whether the local Sightline API is up, which app URL to use in links, and whether a run or a sign-in is in progress.', inputSchema: {} },
  async () => runTool(() => call('GET', '/api/agent/status')),
);

server.registerTool(
  'sightline_list_accounts',
  {
    description:
      'Accounts already saved in Sightline. Never create an account. If the user named one that is not listed, or the site needs a sign-in and they did not name one, stop and send accountsLink.',
    inputSchema: {},
  },
  async () => runTool(() => call('GET', '/api/agent/accounts')),
);

server.registerTool(
  'sightline_map_site',
  {
    description:
      'Open a URL, map up to maxPages same-site pages (headings, buttons, fields), and wait until the map is ready. account is a name or id that already exists. If signIn is set, tell the user to finish in the browser and click "I\'ve signed in", then call again. Use only controls the map returned.',
    inputSchema: {
      startUrl: z.string().describe('Absolute URL to open'),
      account: z.string().optional().describe('Existing Sightline account name or id'),
      maxPages: z.number().int().min(1).max(24).optional().describe('Page cap, at most 24'),
      timeoutSec: z.number().positive().optional().describe('Seconds to wait. Default 180.'),
    },
  },
  async ({ startUrl, account, maxPages, timeoutSec }) =>
    runTool(async () => {
      const started = asRecord(await call('POST', '/api/agent/map', { startUrl, account, maxPages }));
      if (typeof started.id !== 'string') throw new ApiError('Map did not return an id.', started);
      const mapped = await poll(
        `/api/agent/map/${started.id}`,
        timeoutSec ?? 180,
        (data) => data.status === 'ready' || data.status === 'failed',
      );
      if (mapped.status === 'failed') throw new ApiError(typeof mapped.error === 'string' ? mapped.error : 'Site map failed.', mapped);
      return mapped;
    }),
);

server.registerTool(
  'sightline_reference',
  {
    description: 'Interactions, checks, conditions, target shapes, and roles the playbook format accepts. Read this before writing steps.',
    inputSchema: {},
  },
  async () => runTool(() => call('GET', '/api/agent/reference')),
);

server.registerTool(
  'sightline_check_playbook',
  {
    description: 'Validate a compact playbook without saving it. issues lists what to fix. ok false is still a successful tool result.',
    inputSchema: { playbook: playbookSchema },
  },
  async ({ playbook }) => runTool(() => call('POST', '/api/agent/playbooks/check', { playbook })),
);

server.registerTool(
  'sightline_create_and_run',
  {
    description:
      'Save a compact playbook and run it. wait defaults to true and polls until the run finishes (default timeout 600s). A failed run is returned as JSON, not a tool error. If signIn is set, tell the user, then call sightline_confirm_sign_in or sightline_get_run. playbookId updates an existing playbook.',
    inputSchema: {
      playbook: playbookSchema,
      agent: z.string().optional().describe('Name of the coding agent writing the playbook'),
      prompt: z.string().optional().describe('The user request that produced the playbook'),
      playbookId: z.string().optional().describe('Existing playbook to replace'),
      wait: z.boolean().optional().describe('Poll until the run finishes. Default true.'),
      timeoutSec: z.number().positive().optional().describe('Seconds to wait when wait is true. Default 600.'),
    },
  },
  async ({ playbook, agent, prompt, playbookId, wait, timeoutSec }) =>
    runTool(async () => {
      const created = asRecord(
        await call('POST', '/api/agent/playbooks', { playbook, agent, prompt, playbookId, run: true }),
      );
      if (wait === false || typeof created.runId !== 'string') return created;
      return poll(`/api/agent/runs/${created.runId}`, timeoutSec ?? 600, (data) => data.status !== 'running');
    }),
);

server.registerTool(
  'sightline_get_run',
  {
    description:
      'Fetch a run. wait true polls until it is no longer running. If signIn is set, tell the user to finish signing in. The report and playbook links are on links.',
    inputSchema: {
      runId: z.string(),
      wait: z.boolean().optional().describe('Poll until the run finishes. Default false.'),
      timeoutSec: z.number().positive().optional().describe('Seconds to wait. Default 600.'),
    },
  },
  async ({ runId, wait, timeoutSec }) =>
    runTool(async () => {
      if (!wait) return call('GET', `/api/agent/runs/${encodeURIComponent(runId)}`);
      return poll(`/api/agent/runs/${encodeURIComponent(runId)}`, timeoutSec ?? 600, (data) => data.status !== 'running');
    }),
);

server.registerTool(
  'sightline_confirm_sign_in',
  {
    description:
      'After the user confirms they finished signing in in the browser window, continue the paused run. cancel abandons that sign-in.',
    inputSchema: { action: z.enum(['continue', 'cancel']) },
  },
  async ({ action }) => runTool(() => call('POST', action === 'continue' ? '/api/auth/continue' : '/api/auth/cancel')),
);

const transport = new StdioServerTransport();
await server.connect(transport);
