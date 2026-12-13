import fs from 'fs';
import path from 'path';
import express from 'express';
import {
  DEFAULT_INTERACTION_TIMEOUT,
  DEFAULT_VALIDATION_TIMEOUT,
  INTERACTIONS,
  ROLES,
  VALIDATION_TYPES,
} from '../shared/blocks.ts';
import { AGENT_PLAYBOOK_FORMAT, compileAgentPlaybook, type AgentIssue } from '../shared/agent-playbook.ts';
import { executionOrder, validatePlaybook, type Playbook, type PlaybookIssue } from '../shared/playbooks.ts';
import type { AuthPrompt } from '../shared/types.ts';
import { AGENT_MAP_PAGE_MAX, mapSite, type MappedPage } from './agent-run.ts';
import { getAccount, listAccounts } from './accounts.ts';
import { currentPrompt } from './auth/prompt.ts';
import { livePlaybookRun } from './playbook-runner.ts';
import { cleanPlaybook } from './playbooks.ts';
import { dataDir, getPlaybook, getPlaybookRun, getRun, listLibrary, savePlaybook } from './store.ts';

type StartResult = { runId: string } | { error: string; issues: PlaybookIssue[] };

type MapJob = {
  id: string;
  status: 'running' | 'ready' | 'failed';
  error?: string;
  startUrl: string;
  account: string | null;
  pages: MappedPage[];
  signInPage: boolean;
};

const jobs = new Map<string, MapJob>();

/** Web app origin. Env wins, then the file Vite writes, then the Vite default. */
export function appUrl() {
  const fromEnv = process.env.SIGHTLINE_APP_URL?.trim();
  if (fromEnv) return fromEnv.replace(/\/+$/, '');
  try {
    const stored = fs.readFileSync(path.join(dataDir, 'app-url'), 'utf8').trim();
    if (stored) return stored.replace(/\/+$/, '');
  } catch {
    // The dev server writes this file once Vite has picked a port.
  }
  return 'http://localhost:5173';
}

function accountsLink() {
  return `${appUrl()}/#/accounts`;
}

function playbookLink(id: string) {
  return `${appUrl()}/#/playbooks/${id}`;
}

function reportLink(id: string) {
  return `${appUrl()}/#/reports/${id}`;
}

function screenshotUrl(stored?: string) {
  if (!stored) return undefined;
  if (/^https?:\/\//i.test(stored)) return stored;
  const base = appUrl();
  return stored.startsWith('/') ? `${base}${stored}` : `${base}/${stored}`;
}

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function message(error: unknown, fallback: string) {
  return error instanceof Error ? error.message : fallback;
}

function accountRefs() {
  return listAccounts().map((account) => ({ id: account.id, name: account.name }));
}

function accountNames() {
  return listAccounts().map((account) => account.name);
}

function resolveAccount(ref: string) {
  const trimmed = ref.trim();
  const lower = trimmed.toLowerCase();
  const match =
    listAccounts().find((account) => account.id === trimmed) ??
    listAccounts().find((account) => account.name.toLowerCase() === lower) ??
    listAccounts().find((account) => account.id.toLowerCase() === lower);
  return match ? getAccount(match.id) : null;
}

function httpUrl(value: unknown) {
  const startUrl = text(value);
  try {
    const url = new URL(startUrl);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url.href;
  } catch {
    return null;
  }
}

function publicIssues(issues: Array<AgentIssue | PlaybookIssue>) {
  return issues.map((item) => {
    const path = 'path' in item && item.path ? item.path : 'nodeId' in item ? item.nodeId : undefined;
    return path ? { path, message: item.message } : { message: item.message };
  });
}

function publicPage(page: MappedPage) {
  return {
    url: page.url,
    path: page.path,
    label: page.label,
    headings: page.headings,
    buttons: page.buttons.map((button) => ({ name: button.name })),
    fields: page.fields.map((field) => ({ name: field.name, targetBy: field.targetBy })),
    routes: page.routes.map((route) => ({ url: route.url, path: route.path, label: route.label, nav: route.nav })),
  };
}

function branchName(playbook: Playbook, nodeId: string) {
  const byId = new Map(playbook.nodes.map((node) => [node.id, node]));
  const parent = new Map<string, string>();
  const outgoing = new Map<string, number>();
  for (const node of playbook.nodes) outgoing.set(node.id, 0);
  for (const edge of playbook.edges) {
    if (!parent.has(edge.target)) parent.set(edge.target, edge.source);
    outgoing.set(edge.source, (outgoing.get(edge.source) ?? 0) + 1);
  }
  const prefix = (name: string) => /^([^:]{1,80}):\s+\S/.exec(name)?.[1];
  let current: string | undefined = nodeId;
  const seen = new Set<string>();
  while (current && !seen.has(current)) {
    seen.add(current);
    const name = byId.get(current)?.name ?? '';
    const labeled = prefix(name);
    if (labeled) return labeled;
    const parentId = parent.get(current);
    if (parentId && (outgoing.get(parentId) ?? 0) > 1) return name || undefined;
    current = parentId;
  }
  return undefined;
}

function referenceBody() {
  return {
    format: AGENT_PLAYBOOK_FORMAT,
    interactions: Object.entries(INTERACTIONS).map(([action, spec]) => {
      const item: { do: string; label: string; target: string; valueLabel?: string } = {
        do: action,
        label: spec.label,
        target: spec.target,
      };
      if (spec.valueLabel) item.valueLabel = spec.valueLabel;
      return item;
    }),
    checks: Object.entries(VALIDATION_TYPES).map(([check, spec]) => ({
      check,
      label: spec.label,
      summary: spec.summary,
      conditions: spec.conditions.map((condition) => {
        const item: {
          condition: string;
          label: string;
          target: string;
          valueLabel?: string;
          keyLabel?: string;
          targetHint?: string;
        } = { condition: condition.value, label: condition.label, target: condition.target };
        if (condition.valueLabel) item.valueLabel = condition.valueLabel;
        if (condition.keyLabel) item.keyLabel = condition.keyLabel;
        if (condition.targetHint) item.targetHint = condition.targetHint;
        return item;
      }),
    })),
    targets: [
      '{"role":"button","name":"Save"}',
      '{"role":"heading","name":"Plans"}',
      '{"text":"Example Domain"}',
      '{"label":"Email"}',
      '{"placeholder":"Search"}',
      '{"testid":"submit"}',
      '{"css":"button.primary"}',
    ],
    roles: [...ROLES],
    defaults: {
      validationTimeoutMs: DEFAULT_VALIDATION_TIMEOUT,
      interactionTimeoutMs: DEFAULT_INTERACTION_TIMEOUT,
      branchOnFailure: 'continue' as const,
    },
  };
}

function signIn(): AuthPrompt | null {
  return currentPrompt();
}

export function createAgentRouter(deps: {
  enqueue: <T>(job: () => Promise<T>) => Promise<T>;
  startPlaybookRun: (playbook: Playbook) => StartResult;
  busy: () => boolean;
}) {
  const router = express.Router();

  router.get('/api/agent/status', (_req, res) => {
    res.json({ ok: true, version: '2.6.0', appUrl: appUrl(), busy: deps.busy(), signIn: signIn() });
  });

  router.get('/api/agent/accounts', (_req, res) => {
    res.json({
      accounts: listAccounts().map((account) => ({
        id: account.id,
        name: account.name,
        origin: account.origin,
        method: account.method,
        sessionSavedAt: account.sessionSavedAt,
      })),
      accountsLink: accountsLink(),
    });
  });

  router.get('/api/agent/reference', (_req, res) => {
    res.json(referenceBody());
  });

  router.post('/api/agent/map', (req, res) => {
    const startUrl = httpUrl(req.body?.startUrl);
    if (!startUrl) {
      res.status(400).json({ error: 'The start address must be a full URL, including https://.', accountsLink: accountsLink() });
      return;
    }
    const requested = req.body?.maxPages;
    let maxPages: number | undefined;
    if (requested != null && requested !== '') {
      if (typeof requested !== 'number' || !Number.isFinite(requested) || requested < 1 || requested > AGENT_MAP_PAGE_MAX) {
        res.status(400).json({ error: `maxPages must be a number from 1 to ${AGENT_MAP_PAGE_MAX}.`, accountsLink: accountsLink() });
        return;
      }
      maxPages = Math.floor(requested);
    }
    const accountRef = text(req.body?.account);
    const account = accountRef ? resolveAccount(accountRef) : null;
    if (accountRef && !account) {
      res.status(400).json({
        error: `Unknown account "${accountRef}".`,
        accounts: accountNames(),
        accountsLink: accountsLink(),
      });
      return;
    }
    const id = `map_${crypto.randomUUID().slice(0, 8)}`;
    const job: MapJob = {
      id,
      status: 'running',
      startUrl,
      account: account?.name ?? null,
      pages: [],
      signInPage: false,
    };
    jobs.set(id, job);
    res.status(202).json({ id });
    deps.enqueue(async () => {
      try {
        const mapped = await mapSite({ startUrl, account, maxPages });
        job.pages = mapped.pages;
        job.signInPage = mapped.signInPage;
        job.status = 'ready';
      } catch (error) {
        job.status = 'failed';
        job.error = message(error, 'The site map failed.');
      }
    }).catch((error) => {
      if (job.status === 'running') {
        job.status = 'failed';
        job.error = message(error, 'The site map failed.');
      }
    });
  });

  router.get('/api/agent/map/:id', (req, res) => {
    const job = jobs.get(req.params.id);
    if (!job) {
      res.status(404).json({ error: 'That site map was not found.' });
      return;
    }
    const body = {
      id: job.id,
      status: job.status,
      startUrl: job.startUrl,
      account: job.account,
      pages: job.pages.map(publicPage),
      signInPage: job.signInPage,
      accountsLink: accountsLink(),
      signIn: signIn(),
    };
    res.json(job.error ? { ...body, error: job.error } : body);
  });

  router.post('/api/agent/playbooks/check', (req, res) => {
    const compiled = compileAgentPlaybook(req.body?.playbook, { accounts: accountRefs() });
    const issues: Array<AgentIssue | PlaybookIssue> = [...compiled.issues];
    if (compiled.playbook) {
      try {
        const cleaned = cleanPlaybook(compiled.playbook, 'playbook_check');
        issues.push(...validatePlaybook(cleaned, listLibrary()));
      } catch (error) {
        issues.push({ message: message(error, 'Could not read the playbook.') });
      }
    }
    res.json({ ok: issues.length === 0, issues: publicIssues(issues), outline: compiled.outline });
  });

  router.post('/api/agent/playbooks', (req, res) => {
    const body = req.body ?? {};
    const compiled = compileAgentPlaybook(body.playbook, {
      accounts: accountRefs(),
      agent: text(body.agent),
      prompt: text(body.prompt),
    });
    if (!compiled.playbook || compiled.issues.length) {
      res.status(400).json({ error: 'This playbook is not valid.', issues: publicIssues(compiled.issues) });
      return;
    }
    const requested = text(body.playbookId);
    if (requested && !getPlaybook(requested)) {
      res.status(404).json({ error: 'Playbook not found.' });
      return;
    }
    let cleaned;
    try {
      cleaned = cleanPlaybook(compiled.playbook, requested || `playbook_${crypto.randomUUID().slice(0, 8)}`);
    } catch (error) {
      res.status(400).json({ error: message(error, 'Could not save the playbook.'), issues: [{ message: message(error, 'Could not save the playbook.') }] });
      return;
    }
    const issues: PlaybookIssue[] = validatePlaybook(cleaned, listLibrary());
    for (const node of cleaned.nodes) {
      if (node.block.type === 'authentication' && !getAccount(node.block.accountId)) {
        issues.push({ nodeId: node.id, message: `“${node.name}” uses a test account that no longer exists.` });
      }
    }
    if (issues.length) {
      res.status(400).json({ error: 'This playbook is not valid.', issues: publicIssues(issues) });
      return;
    }
    const saved = savePlaybook(cleaned);
    let runId: string | null = null;
    if (body.run !== false) {
      const started = deps.startPlaybookRun(saved);
      if (!('runId' in started)) {
        res.status(400).json({ error: started.error, issues: publicIssues(started.issues) });
        return;
      }
      runId = started.runId;
    }
    res.status(201).json({
      playbookId: saved.id,
      runId,
      links: { playbook: playbookLink(saved.id), report: runId ? reportLink(runId) : null },
    });
  });

  router.get('/api/agent/runs/:runId', (req, res) => {
    const runId = req.params.runId;
    const run = livePlaybookRun(runId) ?? getPlaybookRun(runId);
    if (!run) {
      res.status(404).json({ error: 'That run was not found.' });
      return;
    }
    const playbook = getPlaybook(run.playbookId);
    const report = getRun(runId);
    const steps = report?.results[0]?.steps ?? [];
    const order = playbook ? executionOrder(playbook) : [];
    let passed = 0;
    let failed = 0;
    let skipped = 0;
    for (const node of run.nodes) {
      if (node.status === 'passed' || node.status === 'not-compared') passed += 1;
      else if (node.status === 'failed') failed += 1;
      else if (node.status === 'skipped' || node.status === 'cancelled') skipped += 1;
    }
    const failures = run.nodes.flatMap((node, index) => {
      if (node.status !== 'failed') return [];
      const orderedIndex = order.findIndex((item) => item.id === node.nodeId);
      const step = steps[orderedIndex >= 0 ? orderedIndex : index];
      const name = order.find((item) => item.id === node.nodeId)?.name ?? step?.label ?? node.nodeId;
      const failure: {
        branch?: string;
        step: string;
        expected?: string;
        actual?: string;
        reason?: string;
        screenshot?: string;
      } = { step: name };
      const branch = playbook ? branchName(playbook, node.nodeId) : undefined;
      if (branch) failure.branch = branch;
      if (step?.expected) failure.expected = step.expected;
      const actual = step?.actual ?? node.message;
      const reason = step?.reason ?? node.error;
      if (actual) failure.actual = actual;
      if (reason) failure.reason = reason;
      const shot = screenshotUrl(step?.screenshot ?? node.endScreenshot);
      if (shot) failure.screenshot = shot;
      return [failure];
    });
    const percyUrl = run.percyUrl ?? report?.percyUrl;
    const body = {
      runId: run.id,
      playbookId: run.playbookId,
      playbookName: run.playbookName,
      status: run.status,
      passed,
      failed,
      skipped,
      failures,
      links: { playbook: playbookLink(run.playbookId), report: reportLink(run.id) },
      signIn: signIn(),
    };
    res.json(percyUrl ? { ...body, percyUrl } : body);
  });

  return router;
}
