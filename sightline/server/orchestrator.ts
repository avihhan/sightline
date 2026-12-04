import fs from 'fs';
import path from 'path';
import { chromium, type Browser, type Page } from '@playwright/test';
import { describeBlock, fillPlaceholders, resolveBlock } from '../shared/blocks.ts';
import {
  DESKTOP_VIEWPORT,
  type BuildingBlock,
  type CaseResult,
  type LibraryBlock,
  type StepLog,
  type TestCase,
} from '../shared/types.ts';
import { runInteraction } from './blocks/interaction.ts';
import { cleanError } from './blocks/locator.ts';
import { runValidation } from './blocks/validation.ts';
import { dataDir } from './store.ts';

const NAV_TIMEOUT = 20_000;

type PlannedStep = {
  block: BuildingBlock;
  group?: string;
  inputs: Record<string, string>;
};

class PlanError extends Error {}

export function expandSteps(testCase: TestCase, library: LibraryBlock[]): PlannedStep[] {
  const planned: PlannedStep[] = [];
  for (const step of testCase.steps) {
    if (step.type !== 'use') {
      planned.push({ block: step, inputs: {} });
      continue;
    }
    const saved = library.find((item) => item.id === step.libraryId);
    if (!saved) throw new PlanError('A saved block used by this case has been deleted.');
    for (const block of saved.steps) {
      planned.push({ block, group: saved.name, inputs: step.inputs });
    }
  }
  return planned;
}

function trailMark(step: StepLog) {
  const mark = step.status === 'passed' ? '✓' : step.status === 'failed' ? '✗' : '–';
  return `${mark} ${step.group ? `${step.group}: ` : ''}${step.label}`;
}

export async function runCases(cases: TestCase[], library: LibraryBlock[], runId: string): Promise<CaseResult[]> {
  const browser = await chromium.launch({ headless: true });
  const results: CaseResult[] = [];
  try {
    for (const testCase of cases) {
      results.push(await runOne(browser, testCase, library, runId));
    }
  } finally {
    await browser.close();
  }
  return results;
}

async function runOne(browser: Browser, testCase: TestCase, library: LibraryBlock[], runId: string): Promise<CaseResult> {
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

  const steps: StepLog[] = [
    { label: `Open ${testCase.startUrl}`, status: 'skipped', kind: 'navigate' },
    ...planned.map(
      ({ block, group }): StepLog => ({
        label: describeBlock(block),
        status: 'skipped',
        kind: block.type,
        group,
        onFailure: block.type === 'validation' ? block.onFailure : undefined,
      }),
    ),
  ];
  const trail = () => steps.filter((step) => step.status !== 'skipped').map(trailMark);

  const context = await browser.newContext({
    viewport: { width: DESKTOP_VIEWPORT.width, height: DESKTOP_VIEWPORT.height },
  });
  const page = await context.newPage();
  let stoppedEarly = false;

  try {
    const open = steps[0];
    const started = Date.now();
    try {
      await page.goto(testCase.startUrl, { waitUntil: 'domcontentloaded', timeout: NAV_TIMEOUT });
      open.status = 'passed';
      open.actual = `Loaded ${page.url()}`;
    } catch (error) {
      open.status = 'failed';
      open.reason = cleanError(error);
      open.screenshot = await shot(page, `${testCase.id}-0`);
      open.trail = trail();
      stoppedEarly = true;
    }
    open.durationMs = Date.now() - started;

    const origin = new URL(testCase.startUrl).origin;
    const variables: Record<string, string> = { startUrl: testCase.startUrl, origin };

    for (let index = 0; index < planned.length && !stoppedEarly; index += 1) {
      const { block, inputs } = planned[index];
      const log = steps[index + 1];
      const began = Date.now();
      try {
        const scope = { ...variables };
        for (const [name, raw] of Object.entries(inputs)) scope[name] = fillPlaceholders(raw, variables);
        const resolved = resolveBlock(block, scope);
        log.label = describeBlock(resolved);

        if (resolved.type === 'validation') {
          const outcome = await runValidation(page, resolved);
          log.expected = outcome.expected;
          log.actual = outcome.actual;
          if (outcome.passed) {
            log.status = 'passed';
          } else {
            log.status = 'failed';
            log.reason = outcome.reason;
            log.screenshot = await shot(page, `${testCase.id}-${index + 1}`);
            log.trail = trail();
            if (resolved.onFailure === 'stop') stoppedEarly = true;
          }
        } else {
          const note = await runInteraction(page, resolved, variables);
          log.status = 'passed';
          if (note) log.actual = note;
        }
      } catch (error) {
        log.status = 'failed';
        log.reason = cleanError(error);
        log.screenshot = await shot(page, `${testCase.id}-${index + 1}`);
        log.trail = trail();
        stoppedEarly = true;
      }
      log.durationMs = Date.now() - began;
    }

    const screenshot = await shot(page, testCase.id);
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
      actualOutput = `All ${validations.passed} validation${validations.passed === 1 ? '' : 's'} passed.`;
    } else {
      const parts = [`${validations.passed} of ${checks.length} validations passed.`];
      parts.push(`First failure: ${first.label}${first.actual ? ` (${first.actual})` : ''}.`);
      if (stoppedEarly && steps.some((step) => step.status === 'skipped')) parts.push('The workflow stopped there.');
      actualOutput = parts.join(' ');
    }

    return {
      ...base,
      matched,
      status: matched ? 'passed' : 'failed',
      actualOutput,
      failedAt: first ? `${first.group ? `${first.group}: ` : ''}${first.label}` : undefined,
      steps,
      validations,
      stoppedEarly: stoppedEarly && steps.some((step) => step.status === 'skipped'),
      screenshot,
    };
  } finally {
    await context.close();
  }
}
