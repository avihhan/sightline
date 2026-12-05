import fs from 'fs';
import path from 'path';
import { chromium, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { describeBlock, fillPlaceholders, resolveBlock } from '../shared/blocks.ts';
import {
  DESKTOP_VIEWPORT,
  type BuildingBlock,
  type CaseResult,
  type LibraryBlock,
  type StepLog,
  type TestCase,
} from '../shared/types.ts';
import { getAccount, type Account } from './accounts.ts';
import { establishSession, type AuthOutcome } from './auth/manager.ts';
import { looksSignedOut } from './auth/detect.ts';
import { SessionRuntime } from './auth/runtime.ts';
import { runInteraction } from './blocks/interaction.ts';
import { cleanError } from './blocks/locator.ts';
import { runValidation } from './blocks/validation.ts';
import { dataDir } from './store.ts';

const NAV_TIMEOUT = 20_000;
const viewport = { width: DESKTOP_VIEWPORT.width, height: DESKTOP_VIEWPORT.height };

type PlannedStep = {
  block: BuildingBlock;
  group?: string;
  inputs: Record<string, string>;
  /** Time to wait before this step runs. */
  delayMs: number;
};

class PlanError extends Error {}

function wait(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

export function expandSteps(testCase: TestCase, library: LibraryBlock[]): PlannedStep[] {
  const planned: PlannedStep[] = [];
  for (const step of testCase.steps) {
    if (step.type !== 'use') {
      planned.push({ block: step, inputs: {}, delayMs: step.delayMs ?? 0 });
      continue;
    }
    const saved = library.find((item) => item.id === step.libraryId);
    if (!saved) throw new PlanError('A saved block used by this case has been deleted.');
    saved.steps.forEach((block, position) => {
      // A wait set on the saved block's place in the case comes before its first step.
      const leading = position === 0 ? (step.delayMs ?? 0) : 0;
      planned.push({ block, group: saved.name, inputs: step.inputs, delayMs: (block.delayMs ?? 0) + leading });
    });
  }
  return planned;
}

function trailMark(step: StepLog) {
  const mark = step.status === 'passed' ? '✓' : step.status === 'failed' ? '✗' : '–';
  return `${mark} ${step.group ? `${step.group}: ` : ''}${step.label}`;
}

function accountName(accountId: string) {
  return getAccount(accountId)?.name;
}

function redact(text: string, secrets: string[]) {
  let out = text;
  for (const secret of secrets) {
    if (secret.length >= 4) out = out.split(secret).join('••••');
  }
  return out;
}

export async function runCases(cases: TestCase[], library: LibraryBlock[], runId: string): Promise<CaseResult[]> {
  const browser = await chromium.launch({ headless: true });
  const runtime = new SessionRuntime(browser);
  const results: CaseResult[] = [];
  try {
    for (const testCase of cases) {
      results.push(await runOne(browser, runtime, testCase, library, runId));
    }
  } finally {
    await runtime.close();
    await browser.close();
  }
  return results;
}

async function runOne(
  browser: Browser,
  runtime: SessionRuntime,
  testCase: TestCase,
  library: LibraryBlock[],
  runId: string,
): Promise<CaseResult> {
  const shotDir = path.join(dataDir, 'screenshots', runId);
  fs.mkdirSync(shotDir, { recursive: true });
  const shot = async (page: Page, name: string) => {
    try {
      await page.screenshot({ path: path.join(shotDir, `${name}.png`), fullPage: true });
      return `/screenshots/${runId}/${name}.png`;
    } catch {
      return undefined;
    }
  };

  const base = {
    caseId: testCase.id,
    caseName: testCase.name,
    startUrl: testCase.startUrl,
    expectedOutput: testCase.expectedOutput,
  };

  let planned: PlannedStep[];
  try {
    planned = expandSteps(testCase, library);
  } catch (error) {
    const reason = cleanError(error);
    return failedPlan(base, reason);
  }

  const authStep = planned.find((step) => step.block.type === 'authentication');
  const authBlock = authStep?.block.type === 'authentication' ? authStep.block : null;
  const account = authBlock ? getAccount(authBlock.accountId) : null;
  if (authBlock && !account) {
    return failedPlan(base, 'This workflow signs in with an account that has been deleted.');
  }

  const steps: StepLog[] = [
    { label: `Open ${testCase.startUrl}`, status: 'skipped', kind: 'navigate' },
    ...planned.map(
      ({ block, group }): StepLog => ({
        label: describeBlock(block, block.type === 'authentication' ? accountName(block.accountId) : undefined),
        status: 'skipped',
        kind: block.type === 'authentication' ? 'authentication' : block.type,
        group,
        onFailure: block.type === 'validation' ? block.onFailure : undefined,
      }),
    ),
  ];
  const trail = () => steps.filter((step) => step.status !== 'skipped').map(trailMark);

  let context: BrowserContext;
  let ownsContext = true;
  try {
    if (authBlock && account) {
      context = await runtime.acquire(account, authBlock.session);
      ownsContext = false;
    } else {
      context = await browser.newContext({ viewport });
    }
  } catch (error) {
    return failedPlan(base, cleanError(error));
  }

  let page = await context.newPage();
  let stoppedEarly = false;
  const secrets: string[] = [];
  let authReport: CaseResult['authentication'];
  let sessionArmed = false;
  let reauths = 0;

  const hide = (value: string | undefined) => (value ? redact(value, secrets) : value);

  try {
    const open = steps[0];
    const started = Date.now();
    try {
      await page.goto(testCase.startUrl, { waitUntil: 'domcontentloaded', timeout: NAV_TIMEOUT });
      open.status = 'passed';
      open.actual = `Loaded ${page.url()}`;
    } catch (error) {
      open.status = 'failed';
      open.reason = hide(cleanError(error));
      open.screenshot = await shot(page, `${testCase.id}-0`);
      open.trail = trail();
      stoppedEarly = true;
    }
    open.durationMs = Date.now() - started;
    if (!stoppedEarly && testCase.startDelayMs) {
      await wait(testCase.startDelayMs);
      open.waitedMs = testCase.startDelayMs;
    }

    const origin = new URL(testCase.startUrl).origin;
    const variables: Record<string, string> = { startUrl: testCase.startUrl, origin };

    for (let index = 0; index < planned.length && !stoppedEarly; index += 1) {
      const { block, inputs, delayMs } = planned[index];
      const log = steps[index + 1];
      if (delayMs > 0) {
        await wait(delayMs);
        log.waitedMs = delayMs;
      }
      const began = Date.now();
      try {
        let recovery = '';
        if (sessionArmed && account && authBlock && block.type !== 'authentication' && reauths < 1 && page.url().startsWith('http')) {
          if (await looksSignedOut(page)) {
            reauths += 1;
            const again = await establishSession({ page, account, block: authBlock, runtime, skipReuse: false });
            page = again.page;
            secrets.push(...again.secrets);
            if (!again.ok) throw new Error(again.detail || 'The session expired and Sightline could not sign in again.');
            if (again.outcome !== 'reused') {
              recovery = 'The session had expired, so Sightline signed in again before this check.';
              authReport = {
                account: account.name,
                outcome: 'reauthenticated',
                attempts: (authReport?.attempts ?? 0) + again.attempts,
              };
            }
          }
        }

        if (block.type === 'authentication') {
          const profile = getAccount(block.accountId);
          if (!profile) throw new Error('This sign-in block points at an account that has been deleted.');
          const established = await establishSession({
            page,
            account: profile,
            block,
            runtime,
            skipReuse: block.session === 'fresh',
          });
          page = established.page;
          secrets.push(...established.secrets);
          log.label = established.summary;
          log.actual = established.detail;
          log.status = established.ok ? 'passed' : 'failed';
          if (!established.ok) {
            log.expected = `Signed in to ${profile.name}`;
            log.reason = established.detail;
            log.screenshot = await shot(page, `${testCase.id}-${index + 1}`);
            log.trail = trail();
            stoppedEarly = true;
          } else {
            sessionArmed = true;
          }
          authReport = mergeAuth(authReport, profile, established.outcome, established.attempts);
        } else {
          const scope = { ...variables };
          for (const [name, raw] of Object.entries(inputs)) scope[name] = fillPlaceholders(raw, variables);
          const resolved = resolveBlock(block, scope);
          log.label = describeBlock(resolved);

          if (resolved.type === 'validation') {
            const outcome = await runValidation(page, resolved);
            log.expected = hide(outcome.expected);
            log.actual = [hide(outcome.actual), recovery].filter(Boolean).join(' ');
            if (outcome.passed) {
              log.status = 'passed';
            } else {
              log.status = 'failed';
              log.reason = hide(outcome.reason);
              log.screenshot = await shot(page, `${testCase.id}-${index + 1}`);
              log.trail = trail();
              if (resolved.onFailure === 'stop') stoppedEarly = true;
            }
          } else if (resolved.type === 'interaction') {
            try {
              const note = await runInteraction(page, resolved, variables);
              log.status = 'passed';
              if (note || recovery) log.actual = [hide(note ?? ''), recovery].filter(Boolean).join(' ');
            } catch (error) {
              log.status = 'failed';
              log.reason = hide(cleanError(error));
              log.screenshot = await shot(page, `${testCase.id}-${index + 1}`);
              log.trail = trail();
              if (resolved.onFailure !== 'continue') stoppedEarly = true;
            }
          }
        }
      } catch (error) {
        log.status = 'failed';
        log.reason = hide(cleanError(error));
        log.screenshot = await shot(page, `${testCase.id}-${index + 1}`);
        log.trail = trail();
        stoppedEarly = true;
      }
      log.durationMs = Date.now() - began;
      log.label = hide(log.label) ?? log.label;
      log.actual = hide(log.actual);
      log.reason = hide(log.reason);
    }

    const screenshot = await shot(page, testCase.id);
    return assemble(base, steps, screenshot, authReport, secrets);
  } finally {
    await page.close().catch(() => undefined);
    if (ownsContext) await context.close().catch(() => undefined);
  }
}

function mergeAuth(
  current: CaseResult['authentication'],
  account: Account,
  outcome: AuthOutcome,
  attempts: number,
): CaseResult['authentication'] {
  const total = (current?.attempts ?? 0) + attempts;
  if (current?.outcome === 'reauthenticated') {
    return { account: account.name, outcome: 'reauthenticated', attempts: total };
  }
  return { account: account.name, outcome, attempts: total };
}

function assemble(
  base: Pick<CaseResult, 'caseId' | 'caseName' | 'startUrl' | 'expectedOutput'>,
  steps: StepLog[],
  screenshot: string | undefined,
  authentication: CaseResult['authentication'],
  secrets: string[],
): CaseResult {
  const checks = steps.filter((step) => step.kind === 'validation');
  const validations = {
    passed: checks.filter((step) => step.status === 'passed').length,
    failed: checks.filter((step) => step.status === 'failed').length,
    skipped: checks.filter((step) => step.status === 'skipped').length,
  };
  const failures = steps.filter((step) => step.status === 'failed');
  const matched = failures.length === 0;
  const first = failures[0];
  let actualOutput: string;
  if (matched) {
    const session = authentication?.outcome === 'reused' ? ' The signed-in session was reused.' : '';
    actualOutput = `All ${validations.passed} validation${validations.passed === 1 ? '' : 's'} passed.${session}`;
  } else {
    const parts = [`${validations.passed} of ${checks.length} validations passed.`];
    parts.push(`First failure: ${first.label}${first.actual ? ` (${first.actual})` : ''}.`);
    if (steps.some((step) => step.status === 'skipped')) parts.push('The workflow stopped there.');
    actualOutput = parts.join(' ');
  }
  return {
    ...base,
    matched,
    status: matched ? 'passed' : 'failed',
    actualOutput: redact(actualOutput, secrets),
    failedAt: first ? `${first.group ? `${first.group}: ` : ''}${first.label}` : undefined,
    steps,
    validations,
    stoppedEarly: !matched && steps.some((step) => step.status === 'skipped'),
    screenshot,
    authentication,
  };
}

function failedPlan(
  base: Pick<CaseResult, 'caseId' | 'caseName' | 'startUrl' | 'expectedOutput'>,
  reason: string,
): CaseResult {
  return {
    ...base,
    matched: false,
    status: 'failed',
    actualOutput: reason,
    failedAt: 'Building the workflow',
    steps: [{ label: 'Building the workflow', status: 'failed', reason }],
    validations: { passed: 0, failed: 0, skipped: 0 },
    stoppedEarly: true,
  };
}
