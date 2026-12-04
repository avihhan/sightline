import express from 'express';
import path from 'path';
import { DESKTOP_VIEWPORT } from '../shared/types.ts';
import { runCases } from './orchestrator.ts';
import { cleanCase, cleanLibraryBlock } from './schema.ts';
import {
  casesUsing,
  dataDir,
  deleteCase,
  deleteLibraryBlock,
  getRun,
  listCases,
  listLibrary,
  listRuns,
  migrate,
  saveCase,
  saveLibraryBlock,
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

function enqueue<T>(job: () => Promise<T>) {
  const run = queue.then(job, job);
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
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
  const users = casesUsing(req.params.id);
  if (users.length > 0) {
    const names = users.map((testCase) => `“${testCase.name}”`).join(', ');
    res.status(409).json({ error: `This block is used by ${names}. Remove it from those cases first.` });
    return;
  }
  deleteLibraryBlock(req.params.id);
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

const port = 8787;
app.listen(port, '127.0.0.1', () => {
  console.log(`Sightline API on http://127.0.0.1:${port}`);
});
