import fs from 'fs';
import path from 'path';
import { chromium, type Page } from '@playwright/test';
import { resolveBlock } from '../shared/blocks.ts';
import { executionOrder, percyBuildLink, validatePlaybook, type Playbook, type PlaybookNode, type PlaybookNodeResult, type PlaybookRun } from '../shared/playbooks.ts';
import { DESKTOP_VIEWPORT, type BuildingBlock, type ElementTarget } from '../shared/types.ts';
import { getAccount, secretsOf } from './accounts.ts';
import { establishSession } from './auth/manager.ts';
import { SessionRuntime } from './auth/runtime.ts';
import { runInteraction } from './blocks/interaction.ts';
import { cleanError } from './blocks/locator.ts';
import { runValidation } from './blocks/validation.ts';
import { outlineOf, saveOutlinedScreenshot } from './blocks/annotate.ts';
import { captureVisual } from './blocks/visual.ts';
import { beginPercyRun, finishPercyRun } from './percy-run.ts';
import { dataDir, listLibrary } from './store.ts';

const viewport = { width: DESKTOP_VIEWPORT.width, height: DESKTOP_VIEWPORT.height };

const live = new Map<string, PlaybookRun>();
const cancelled = new Set<string>();

export function livePlaybookRun(id: string) {
  return live.get(id) ?? null;
}

export function cancelPlaybookRun(id: string) {
  cancelled.add(id);
}

function publish(run: PlaybookRun, onProgress: (run: PlaybookRun) => void) {
  const snapshot = structuredClone(run);
  live.set(run.id, snapshot);
  onProgress(snapshot);
}

function redact(value: string, secrets: string[]) {
  let out = value;
  for (const secret of secrets) {
    if (secret.length >= 4) out = out.split(secret).join('••••');
  }
  return out;
}

/**
 * Runs the graph depth-first on one page. The first connection from a block is
 * finished, including that whole branch, before the next connection starts.
 */
export async function runPlaybook(playbook: Playbook, runId: string, onProgress: (run: PlaybookRun) => void): Promise<PlaybookRun> {
  const issues = validatePlaybook(playbook, listLibrary());
  for (const node of playbook.nodes) {
    if (node.block.type === 'authentication' && !getAccount(node.block.accountId)) {
      issues.push({ nodeId: node.id, message: `“${node.name}” uses a test account that no longer exists.` });
    }
  }
  if (issues.length) {
    throw new Error(issues.map((issue) => issue.message).join(' '));
  }
  const order = executionOrder(playbook);
  if (order.length === 0) {
    throw new Error('The playbook is not one connected workflow.');
  }

  const run: PlaybookRun = {
    id: runId,
    playbookId: playbook.id,
    playbookName: playbook.name,
    startedAt: new Date().toISOString(),
    status: 'running',
    nodes: order.map((node) => ({ nodeId: node.id, status: 'waiting' })),
  };
  publish(run, onProgress);

  const shotDir = path.join(dataDir, 'screenshots', runId);
  fs.mkdirSync(shotDir, { recursive: true });
  const shot = async (page: Page, name: string, outline?: { target: ElementTarget; caption: string }) => {
    const plainPath = path.join(shotDir, `${name}.png`);
    const markedPath = path.join(shotDir, `${name}-marked.png`);
    try {
      const mark = outline ? await outlineOf(page, outline.target, outline.caption) : undefined;
      if (!mark) {
        await page.screenshot({ path: plainPath });
        return `/screenshots/${runId}/${name}.png`;
      }
      await saveOutlinedScreenshot(page, plainPath, markedPath, mark);
      return `/screenshots/${runId}/${name}-marked.png`;
    } catch {
      return undefined;
    }
  };

  const secrets: string[] = [];
  for (const node of order) {
    if (node.block.type === 'authentication') {
      const account = getAccount(node.block.accountId);
      if (account) secrets.push(...secretsOf(account));
    }
  }
  const hide = (value: string) => redact(value, secrets);

  const browser = await chromium.launch({ headless: true });
  const runtime = new SessionRuntime(browser);
  const firstLogin = order.find((node) => node.block.type === 'authentication');
  const firstAccount = firstLogin?.block.type === 'authentication' ? getAccount(firstLogin.block.accountId) : null;
  let page: Page | null = null;
  let ownsPercy = false;
  let lastClick: { target: ElementTarget; caption: string } | undefined;
  try {
    ownsPercy = order.some((node) => node.block.type === 'visual') ? await beginPercyRun() : false;
    const context =
      firstLogin && firstAccount && firstLogin.block.type === 'authentication'
        ? await runtime.acquire(firstAccount, firstLogin.block.session)
        : await browser.newContext({ viewport });
    page = await context.newPage();
    const origin = new URL(playbook.startUrl).origin;
    const variables: Record<string, string> = { startUrl: playbook.startUrl, origin };

    try {
      await page.goto(playbook.startUrl, { waitUntil: 'domcontentloaded', timeout: 20_000 });
    } catch (error) {
      const reason = hide(cleanError(error));
      for (const result of run.nodes) result.status = 'skipped';
      run.nodes[0].status = 'failed';
      run.nodes[0].error = reason;
      run.nodes[0].finishedAt = new Date().toISOString();
      run.status = 'failed';
      run.finishedAt = new Date().toISOString();
      publish(run, onProgress);
      return run;
    }

    for (let index = 0; index < order.length; index += 1) {
      const node = order[index];
      const result = run.nodes[index];
      if (cancelled.has(runId)) {
        result.status = 'cancelled';
        result.finishedAt = new Date().toISOString();
        for (const later of run.nodes.slice(index + 1)) later.status = 'cancelled';
        run.status = 'cancelled';
        run.finishedAt = new Date().toISOString();
        publish(run, onProgress);
        return run;
      }

      result.status = 'running';
      result.startedAt = new Date().toISOString();
      result.startScreenshot = await shot(page, `${node.id}-start`);
      publish(run, onProgress);
      const began = Date.now();
      const click = clickOutline(node);
      if (node.block.type === 'interaction' && node.block.kind === 'navigate') lastClick = undefined;
      const region = node.block.type === 'visual' ? visualOutline(node, lastClick) : click;
      try {
        const outcome = await runNode(page, node, runtime, variables, secrets, region);
        page = outcome.page;
        result.status = outcome.compared === false ? 'not-compared' : 'passed';
        result.message = outcome.message;
        const percyUrl = percyBuildLink(outcome.percyUrl);
        if (percyUrl) run.percyUrl = percyUrl;
      } catch (error) {
        const halt = error instanceof BlockFailure ? error.halt : stopsOnFailure(node);
        result.status = 'failed';
        result.error = hide(cleanError(error));
        result.endScreenshot = await shot(page, `${node.id}-end`, region);
        result.finishedAt = new Date().toISOString();
        result.durationMs = Date.now() - began;
        for (const later of run.nodes.slice(index + 1)) later.status = halt ? 'skipped' : later.status;
        publish(run, onProgress);
        if (halt) break;
        continue;
      }
      result.endScreenshot = await shot(page, `${node.id}-end`, region);
      result.finishedAt = new Date().toISOString();
      result.durationMs = Date.now() - began;
      if (click && !/^(close|dismiss)\b/i.test(click.caption)) lastClick = click;
      publish(run, onProgress);
    }

    const failed = run.nodes.some((node) => node.status === 'failed');
    run.status = failed ? 'failed' : 'passed';
    run.finishedAt = new Date().toISOString();
    for (const node of run.nodes) {
      if (node.status === 'waiting' || node.status === 'running') node.status = 'skipped';
    }
    publish(run, onProgress);
    return run;
  } finally {
    if (ownsPercy) {
      const link = await finishPercyRun();
      if (link) run.percyUrl = link;
      else {
        for (let index = 0; index < order.length; index += 1) {
          const node = order[index];
          const result = run.nodes[index];
          if (node.block.type !== 'visual' || result?.status !== 'passed') continue;
          result.status = 'not-compared';
          result.message = `“${node.block.snapshot}” was not compared. Percy did not finish a build.`;
        }
      }
      publish(run, onProgress);
    }
    await runtime.close();
    await browser.close();
    cancelled.delete(runId);
  }
}

function clickOutline(node: PlaybookNode): { target: ElementTarget; caption: string } | undefined {
  const block = node.block;
  if (block.type === 'interaction' && block.kind === 'click' && block.target?.value) {
    return { target: block.target, caption: block.target.value };
  }
}

function visualOutline(
  node: PlaybookNode,
  lastClick?: { target: ElementTarget; caption: string },
): { target: ElementTarget; caption: string } | undefined {
  const block = node.block;
  if (block.type !== 'visual') return;
  if (block.scope) return { target: block.scope, caption: block.caption || block.snapshot };
  return lastClick;
}

function stopsOnFailure(node: PlaybookNode) {
  const block = node.block;
  if (block.type === 'wait' || block.type === 'saved') return false;
  if (block.type === 'authentication' || block.type === 'visual') return true;
  return block.onFailure !== 'continue';
}

async function runNode(
  page: Page,
  node: PlaybookNode,
  runtime: SessionRuntime,
  variables: Record<string, string>,
  secrets: string[],
  region?: { target: ElementTarget; caption: string },
): Promise<{ page: Page; message?: string; compared?: boolean; percyUrl?: string }> {
  const block = node.block;
  if (block.type === 'saved') return runSaved(page, block, runtime, variables, secrets);
  if (block.type === 'visual') {
    if (block.delayMs) await page.waitForTimeout(block.delayMs);
    const outcome = await captureVisual(page, block.snapshot, block.scope ?? region?.target, block.caption ?? region?.caption);
    return { page, message: outcome.message, compared: outcome.compared, percyUrl: outcome.percyUrl };
  }
  if (block.type !== 'wait' && block.delayMs) await page.waitForTimeout(block.delayMs);
  if (block.type === 'wait') {
    await page.waitForTimeout(block.delayMs);
    return { page, message: `Waited ${Math.round(block.delayMs / 100) / 10}s.` };
  }
  return runBuilding(page, block, runtime, variables, secrets);
}

async function runSaved(
  page: Page,
  block: Extract<PlaybookNode['block'], { type: 'saved' }>,
  runtime: SessionRuntime,
  variables: Record<string, string>,
  secrets: string[],
): Promise<{ page: Page; message?: string }> {
  const saved = listLibrary().find((item) => item.id === block.libraryId);
  if (!saved) throw new BlockFailure('This saved block has been deleted.', true);
  const scoped = { ...variables, ...block.inputs };
  const notes: string[] = [];
  let continuedFailure = false;
  if (block.delayMs) await page.waitForTimeout(block.delayMs);
  for (const step of saved.steps) {
    if (step.delayMs) await page.waitForTimeout(step.delayMs);
    try {
      const outcome = await runBuilding(page, step, runtime, scoped, secrets);
      page = outcome.page;
      if (outcome.message) notes.push(outcome.message);
    } catch (error) {
      const reason = cleanError(error);
      notes.push(reason);
      const halt = step.type === 'authentication' || step.onFailure !== 'continue';
      if (halt) throw new BlockFailure(notes.join(' '), true);
      continuedFailure = true;
    }
  }
  const message = notes.filter(Boolean).join(' ') || `Ran ${saved.name}.`;
  if (continuedFailure) throw new BlockFailure(message, false);
  return { page, message };
}

class BlockFailure extends Error {
  halt: boolean;

  constructor(message: string, halt: boolean) {
    super(message);
    this.halt = halt;
  }
}

async function runBuilding(
  page: Page,
  block: BuildingBlock,
  runtime: SessionRuntime,
  variables: Record<string, string>,
  secrets: string[],
): Promise<{ page: Page; message?: string }> {
  if (block.type === 'authentication') {
    const account = getAccount(block.accountId);
    if (!account) throw new Error('This sign-in block points at an account that has been deleted.');
    const established = await establishSession({
      page,
      account,
      block,
      runtime,
      skipReuse: block.session === 'fresh',
    });
    secrets.push(...established.secrets);
    if (!established.ok) throw new Error(established.detail || 'Sign-in failed.');
    return { page: established.page, message: established.detail };
  }
  const resolved = resolveBlock(block, variables);
  if (resolved.type === 'validation') {
    const outcome = await runValidation(page, resolved);
    if (!outcome.passed) throw new Error(outcome.reason || outcome.actual);
    return { page, message: outcome.actual };
  }
  if (resolved.type === 'interaction') {
    const note = await runInteraction(page, resolved, variables);
    return { page, message: note };
  }
  return { page };
}

export function playbookRunReport(playbook: Playbook, run: PlaybookRun) {
  const byId = new Map(run.nodes.map((node) => [node.nodeId, node]));
  const order = executionOrder(playbook);
  const steps = order.map((node) => {
    const result = byId.get(node.id);
    const status = result?.status === 'passed' ? 'passed' : result?.status === 'failed' ? 'failed' : 'skipped';
    return {
      label: node.name,
      status: status as 'passed' | 'failed' | 'skipped',
      kind: node.block.type === 'validation' || node.block.type === 'visual' ? 'validation' as const : node.block.type === 'authentication' ? 'authentication' as const : 'interaction' as const,
      actual: result?.message,
      reason: result?.error,
      durationMs: result?.durationMs,
      screenshot: result?.endScreenshot,
      onFailure: node.block.type === 'validation' || node.block.type === 'interaction' ? node.block.onFailure : undefined,
    };
  });
    const failed = steps.find((step) => step.status === 'failed');
    const passed = run.status === 'passed';
    const passedCount = steps.filter((step) => step.status === 'passed').length;
    const notCompared = run.nodes.filter((node) => node.status === 'not-compared').length;
    return {
    id: run.id,
    startedAt: run.startedAt,
    finishedAt: run.finishedAt ?? new Date().toISOString(),
    browser: 'chromium' as const,
    viewport: DESKTOP_VIEWPORT,
    passed: passed ? 1 : 0,
    failed: passed ? 0 : 1,
    percyUrl: run.percyUrl,
    results: [
      {
        caseId: playbook.id,
        caseName: playbook.name,
        startUrl: playbook.startUrl,
        expectedOutput: playbook.expectedOutput,
        matched: passed,
        status: passed ? 'passed' as const : 'failed' as const,
        actualOutput: `${passed
          ? notCompared
            ? `${passedCount} blocks passed. ${notCompared} visual ${notCompared === 1 ? 'check was' : 'checks were'} not compared.`
            : `All ${passedCount} blocks passed.`
          : failed
            ? `Stopped at ${failed.label}${failed.reason ? `: ${failed.reason}` : '.'}`
            : 'The playbook did not finish.'}${run.percyUrl ? ' The visual diff is in Percy.' : ''}`,
        failedAt: failed?.label,
        steps,
        screenshot: run.nodes.find((node) => node.endScreenshot)?.endScreenshot,
      },
    ],
  };
}

export type { PlaybookNodeResult };
