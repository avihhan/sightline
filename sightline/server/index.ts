import './env.ts';
import express from 'express';
import path from 'path';
import { DESKTOP_VIEWPORT } from '../shared/types.ts';
import { validatePlaybook, executionOrder, type Playbook } from '../shared/playbooks.ts';
import { deleteAccount, getAccount, listAccounts, saveAccount } from './accounts.ts';
import { currentPrompt, sendSignal } from './auth/prompt.ts';
import { runCases } from './orchestrator.ts';
import { cancelPlaybookRun, livePlaybookRun, playbookRunReport, runPlaybook } from './playbook-runner.ts';
import { beginPromptExploration, getPromptExploration, runPromptExploration } from './agent-run.ts';
import { createAgentRouter } from './agent-api.ts';
import { beginRouteExploration, getRouteExploration, runRouteExploration } from './explore-routes.ts';
import { cleanPlaybook, playbookForBaseUrl } from './playbooks.ts';
import { cleanCase, cleanLibraryBlock } from './schema.ts';
import { deleteSession } from './sessions.ts';
import {
  playbooksUsing,
  dataDir,
  deleteCase,
  deleteLibraryBlock,
  deletePlaybook,
  getPlaybook,
  getPlaybookRun,
  getRun,
  latestPlaybookRun,
  listCases,
  listLibrary,
  listPlaybooks,
  listRuns,
  migrate,
  saveCase,
  saveLibraryBlock,
  savePlaybook,
  savePlaybookRun,
  failPlaybookRun,
  closeInterruptedPlaybookRuns,
  saveRun,
} from './store.ts';

migrate();

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use('/screenshots', express.static(path.join(dataDir, 'screenshots')));

function message(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

let queue: Promise<unknown> = Promise.resolve();
let pending = 0;

function enqueue<T>(job: () => Promise<T>) {
  pending += 1;
  const run = queue.then(job, job).finally(() => {
    pending -= 1;
  });
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function startPlaybookRun(
  playbook: Playbook,
  baseUrl?: string,
): { runId: string } | { error: string; issues: { nodeId?: string; message: string }[] } {
  let running = playbook;
  if (baseUrl?.trim()) {
    try {
      running = playbookForBaseUrl(playbook, baseUrl);
    } catch (error) {
      return { error: error instanceof Error ? error.message : 'baseUrl must be a full URL, including https://.', issues: [] };
    }
  }
  const issues = validatePlaybook(running, listLibrary());
  for (const node of playbook.nodes) {
    if (node.block.type === 'authentication' && !getAccount(node.block.accountId)) {
      issues.push({ nodeId: node.id, message: `“${node.name}” uses a test account that no longer exists.` });
    }
  }
  if (issues.length) return { error: 'This playbook cannot run yet.', issues };
  const id = `run_${crypto.randomUUID().slice(0, 8)}`;
  const order = executionOrder(running);
  savePlaybookRun({
    id,
    playbookId: playbook.id,
    playbookName: playbook.name,
    startedAt: new Date().toISOString(),
    status: 'running',
    nodes: order.map((node) => ({ nodeId: node.id, status: 'waiting' as const })),
  });
  enqueue(async () => {
    const run = await runPlaybook(running, id, (snapshot) => savePlaybookRun(snapshot));
    saveRun(playbookRunReport(running, run));
  }).catch((error) => {
    const reason = message(error, 'The playbook run failed.');
    console.error(reason);
    failPlaybookRun(id, reason);
  });
  return { runId: id };
}

app.get('/api/cases', (_req, res) => {
  res.json(listCases());
});

app.post('/api/cases', (req, res) => {
  try {
    const id = `case_${crypto.randomUUID().slice(0, 8)}`;
    res.status(201).json(saveCase(cleanCase(req.body, id, listLibrary())));
  } catch (error) {
    res.status(400).json({ error: message(error, 'Could not save the case.') });
  }
});

app.put('/api/cases/:id', (req, res) => {
  try {
    res.json(saveCase(cleanCase(req.body, req.params.id, listLibrary())));
  } catch (error) {
    res.status(400).json({ error: message(error, 'Could not save the case.') });
  }
});

app.delete('/api/cases/:id', (req, res) => {
  deleteCase(req.params.id);
  res.status(204).end();
});

app.get('/api/library', (_req, res) => {
  res.json(listLibrary());
});

app.post('/api/library', (req, res) => {
  try {
    const id = `blk_${crypto.randomUUID().slice(0, 8)}`;
    res.status(201).json(saveLibraryBlock(cleanLibraryBlock(req.body, id)));
  } catch (error) {
    res.status(400).json({ error: message(error, 'Could not save the block.') });
  }
});

app.put('/api/library/:id', (req, res) => {
  try {
    res.json(saveLibraryBlock(cleanLibraryBlock(req.body, req.params.id)));
  } catch (error) {
    res.status(400).json({ error: message(error, 'Could not save the block.') });
  }
});

app.delete('/api/library/:id', (req, res) => {
  const users = playbooksUsing(req.params.id);
  if (users.length > 0) {
    const names = users.map((playbook) => `“${playbook.name}”`).join(', ');
    res.status(409).json({ error: `This block is used by ${names}. Remove it from those playbooks first.` });
    return;
  }
  deleteLibraryBlock(req.params.id);
  res.status(204).end();
});

function accountInUse(accountId: string) {
  const names: string[] = [];
  for (const playbook of listPlaybooks()) {
    const used = playbook.nodes.some((node) => {
      const block = node.block;
      if (block.type === 'authentication') return block.accountId === accountId;
      if (block.type !== 'saved') return false;
      return listLibrary()
        .find((item) => item.id === block.libraryId)
        ?.steps.some((inner) => inner.type === 'authentication' && inner.accountId === accountId);
    });
    if (used) names.push(playbook.name);
  }
  for (const block of listLibrary()) {
    if (block.steps.some((step) => step.type === 'authentication' && step.accountId === accountId)) names.push(block.name);
  }
  return names;
}

app.get('/api/accounts', (_req, res) => {
  try {
    res.json(listAccounts());
  } catch (error) {
    res.status(500).json({ error: message(error, 'Accounts could not be read.') });
  }
});

app.post('/api/accounts', (req, res) => {
  try {
    const id = `acct_${crypto.randomUUID().slice(0, 8)}`;
    res.status(201).json(saveAccount(req.body, id));
  } catch (error) {
    res.status(400).json({ error: message(error, 'Could not save the account.') });
  }
});

app.put('/api/accounts/:id', (req, res) => {
  try {
    if (!getAccount(req.params.id)) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    res.json(saveAccount(req.body, req.params.id));
  } catch (error) {
    res.status(400).json({ error: message(error, 'Could not save the account.') });
  }
});

app.delete('/api/accounts/:id', (req, res) => {
  const users = accountInUse(req.params.id);
  if (users.length > 0) {
    res.status(409).json({ error: `This account is used by ${users.map((name) => `“${name}”`).join(', ')}. Remove it from those workflows first.` });
    return;
  }
  deleteAccount(req.params.id);
  res.status(204).end();
});

app.delete('/api/accounts/:id/session', (req, res) => {
  if (!getAccount(req.params.id)) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }
  deleteSession(req.params.id);
  res.status(204).end();
});

app.get('/api/auth/status', (_req, res) => {
  res.json(currentPrompt());
});

app.post('/api/auth/continue', (_req, res) => {
  sendSignal('continue');
  res.status(204).end();
});

app.post('/api/auth/cancel', (_req, res) => {
  sendSignal('cancel');
  res.status(204).end();
});

app.get('/api/runs', (_req, res) => {
  res.json(listRuns());
});

app.get('/api/runs/:id', (req, res) => {
  const run = getRun(req.params.id);
  if (!run) {
    res.status(404).json({ error: 'Report not found.' });
    return;
  }
  res.json(run);
});

app.post('/api/runs', (req, res) => {
  const ids = Array.isArray(req.body?.caseIds) ? (req.body.caseIds as string[]) : null;
  const cases = listCases().filter((testCase) => (ids ? ids.includes(testCase.id) : true));
  if (cases.length === 0) {
    res.status(400).json({ error: 'There is no test case to run.' });
    return;
  }

  enqueue(async () => {
    const startedAt = new Date().toISOString();
    const id = `run_${crypto.randomUUID().slice(0, 8)}`;
    const results = await runCases(cases, listLibrary(), id);
    const report = saveRun({
      id,
      startedAt,
      finishedAt: new Date().toISOString(),
      browser: 'chromium',
      viewport: DESKTOP_VIEWPORT,
      passed: results.filter((result) => result.matched).length,
      failed: results.filter((result) => !result.matched).length,
      results,
    });
    res.json(report);
  }).catch((error) => {
    if (!res.headersSent) {
      res.status(500).json({ error: message(error, 'The Chromium run failed to start.') });
    }
  });
});

app.get('/api/playbooks', (_req, res) => {
  res.json(listPlaybooks());
});

app.post('/api/explore/prompt', (req, res) => {
  try {
    const startUrl = typeof req.body?.startUrl === 'string' ? req.body.startUrl.trim() : '';
    const accountId = typeof req.body?.accountId === 'string' ? req.body.accountId : '';
    const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim().slice(0, 400) : '';
    if (!prompt) throw new Error('Describe what the playbook should test.');
    let url: URL;
    try {
      url = new URL(startUrl);
    } catch {
      throw new Error('The start address must be a full URL, including https://.');
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new Error('The start address must be a full URL, including https://.');
    }
    if (accountId && !getAccount(accountId)) throw new Error('Choose an account that still exists.');
    const id = `explore_${crypto.randomUUID().slice(0, 8)}`;
    beginPromptExploration(id, url.href, accountId, prompt);
    res.status(202).json({ id });
    enqueue(() => runPromptExploration(id)).catch((error) => {
      console.error(message(error, 'The playbook could not be built.'));
    });
  } catch (error) {
    res.status(400).json({ error: message(error, 'Could not start the playbook.') });
  }
});

app.get('/api/explore/prompt/:id', (req, res) => {
  const job = getPromptExploration(req.params.id);
  if (!job) {
    res.status(404).json({ error: 'That playbook draft was not found.' });
    return;
  }
  res.json(job);
});

app.post('/api/explore/routes', (req, res) => {
  try {
    const startUrl = typeof req.body?.startUrl === 'string' ? req.body.startUrl.trim() : '';
    const accountId = typeof req.body?.accountId === 'string' ? req.body.accountId : '';
    const instruction = typeof req.body?.instruction === 'string' ? req.body.instruction.trim().slice(0, 240) : '';
    const requested = Number(req.body?.maxPages);
    const maxPages = Number.isFinite(requested) ? requested : 12;
    let url: URL;
    try {
      url = new URL(startUrl);
    } catch {
      throw new Error('The start address must be a full URL, including https://.');
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new Error('The start address must be a full URL, including https://.');
    }
    if (accountId && !getAccount(accountId)) throw new Error('Choose an account that still exists.');
    const id = `explore_${crypto.randomUUID().slice(0, 8)}`;
    beginRouteExploration(id, url.href, accountId, instruction);
    res.status(202).json({ id });
    enqueue(() => runRouteExploration(id, maxPages)).catch((error) => {
      console.error(message(error, 'The route map failed.'));
    });
  } catch (error) {
    res.status(400).json({ error: message(error, 'Could not start the route map.') });
  }
});

app.get('/api/explore/routes/:id', (req, res) => {
  const job = getRouteExploration(req.params.id);
  if (!job) {
    res.status(404).json({ error: 'That route map was not found.' });
    return;
  }
  res.json(job);
});

app.post('/api/playbooks', (req, res) => {
  try {
    const playbook = cleanPlaybook(req.body, `playbook_${crypto.randomUUID().slice(0, 8)}`);
    res.status(201).json(savePlaybook(playbook));
  } catch (error) {
    res.status(400).json({ error: message(error, 'Could not save the playbook.') });
  }
});

app.put('/api/playbooks/:id', (req, res) => {
  try {
    if (!getPlaybook(req.params.id)) {
      res.status(404).json({ error: 'Playbook not found.' });
      return;
    }
    res.json(savePlaybook(cleanPlaybook(req.body, req.params.id)));
  } catch (error) {
    res.status(400).json({ error: message(error, 'Could not save the playbook.') });
  }
});

app.delete('/api/playbooks/:id', (req, res) => {
  deletePlaybook(req.params.id);
  res.status(204).end();
});

app.post('/api/playbooks/:id/duplicate', (req, res) => {
  const playbook = getPlaybook(req.params.id);
  if (!playbook) {
    res.status(404).json({ error: 'Playbook not found.' });
    return;
  }
  const ids = new Map(playbook.nodes.map((node) => [node.id, `node_${crypto.randomUUID().slice(0, 8)}`]));
  const copy = cleanPlaybook(
    {
      ...playbook,
      name: `${playbook.name} copy`,
      nodes: playbook.nodes.map((node) => {
        const id = ids.get(node.id) ?? node.id;
        return { ...node, id, block: { ...node.block, id } };
      }),
      edges: playbook.edges.map((edge) => ({
        id: `edge_${crypto.randomUUID().slice(0, 8)}`,
        source: ids.get(edge.source),
        target: ids.get(edge.target),
      })),
    },
    `playbook_${crypto.randomUUID().slice(0, 8)}`,
  );
  res.status(201).json(savePlaybook(copy));
});

app.get('/api/playbooks/:id/run', (req, res) => {
  const run = latestPlaybookRun(req.params.id);
  res.json(run);
});

app.get('/api/playbook-runs/:id', (req, res) => {
  const run = livePlaybookRun(req.params.id) ?? getPlaybookRun(req.params.id);
  if (!run) {
    res.status(404).json({ error: 'Playbook run not found.' });
    return;
  }
  res.json(run);
});

app.post('/api/playbook-runs/:id/cancel', (req, res) => {
  cancelPlaybookRun(req.params.id);
  res.status(204).end();
});

app.post('/api/playbooks/run', async (req, res) => {
  const playbooks = listPlaybooks();
  if (playbooks.length === 0) {
    res.status(400).json({ error: 'Save a playbook before running them.' });
    return;
  }
  const library = listLibrary();
  const issues = playbooks.flatMap((playbook) =>
    validatePlaybook(playbook, library).map((issue) => ({ ...issue, message: `${playbook.name}: ${issue.message}` })),
  );
  if (issues.length) {
    res.status(400).json({ error: 'A playbook cannot run yet.', issues });
    return;
  }
  const startedAt = new Date().toISOString();
  const reportId = `run_${crypto.randomUUID().slice(0, 8)}`;
  try {
    const results = await enqueue(async () => {
      const collected = [];
      for (const playbook of playbooks) {
        const id = `run_${crypto.randomUUID().slice(0, 8)}`;
        savePlaybookRun({
          id,
          playbookId: playbook.id,
          playbookName: playbook.name,
          startedAt: new Date().toISOString(),
          status: 'running',
          nodes: executionOrder(playbook).map((node) => ({ nodeId: node.id, status: 'waiting' as const })),
        });
        const run = await runPlaybook(playbook, id, (snapshot) => savePlaybookRun(snapshot));
        collected.push(playbookRunReport(playbook, run).results[0]);
      }
      return collected;
    });
    const passed = results.filter((result) => result.status === 'passed').length;
    const report = {
      id: reportId,
      startedAt,
      finishedAt: new Date().toISOString(),
      browser: 'chromium' as const,
      viewport: DESKTOP_VIEWPORT,
      passed,
      failed: results.length - passed,
      results,
    };
    saveRun(report);
    res.json(report);
  } catch (error) {
    res.status(500).json({ error: message(error, 'The playbooks could not run.') });
  }
});

app.post('/api/playbooks/:id/run', (req, res) => {
  const playbook = getPlaybook(req.params.id);
  if (!playbook) {
    res.status(404).json({ error: 'Playbook not found.' });
    return;
  }
  const baseUrl = typeof req.body?.baseUrl === 'string' ? req.body.baseUrl : undefined;
  const started = startPlaybookRun(playbook, baseUrl);
  if ('runId' in started) {
    res.json(started);
    return;
  }
  res.status(400).json(started);
});

app.use(createAgentRouter({ enqueue, startPlaybookRun, busy: () => pending > 0 }));

closeInterruptedPlaybookRuns();

const port = Number(process.env.PORT) || 8787;
app.listen(port, '127.0.0.1', () => {
  console.log(`Sightline API on http://127.0.0.1:${port}`);
});
