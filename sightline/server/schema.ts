import { INTERACTIONS, MAX_DELAY_MS, VALIDATION_TYPES, inputsNeeded } from '../shared/blocks.ts';
import type {
  BuildingBlock,
  ElementTarget,
  LibraryBlock,
  TargetBy,
  TestCase,
  WorkflowStep,
} from '../shared/types.ts';
import { getAccount } from './accounts.ts';

const TARGET_BY = new Set<TargetBy>(['role', 'text', 'label', 'placeholder', 'testid', 'css']);
const MAX_TIMEOUT = 120_000;

type Raw = Record<string, unknown>;

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function timeout(value: unknown, fallback: number) {
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(number) || number <= 0) return fallback;
  return Math.min(Math.round(number), MAX_TIMEOUT);
}

/** A delay in milliseconds. Anything missing, negative, or not a number means no wait. */
function delay(value: unknown) {
  const number = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(number) || number <= 0) return 0;
  return Math.min(Math.round(number), MAX_DELAY_MS);
}

function blockId(raw: Raw, prefix: string, index: number) {
  const id = text(raw.id);
  return id || `${prefix}_${index}_${crypto.randomUUID().slice(0, 6)}`;
}

function cleanTarget(raw: unknown, need: 'required' | 'optional' | 'none', where: string): ElementTarget | null {
  if (need === 'none' || !raw || typeof raw !== 'object') {
    if (need === 'required') throw new Error(`${where} needs an element to look at.`);
    return null;
  }
  const body = raw as Raw;
  const by = TARGET_BY.has(body.by as TargetBy) ? (body.by as TargetBy) : 'text';
  const target: ElementTarget = {
    by,
    role: text(body.role) || 'button',
    value: text(body.value),
    exact: body.exact === true,
  };
  if (by !== 'role' && !target.value) {
    if (need === 'required') throw new Error(`${where} needs an element to look at.`);
    return null;
  }
  return target;
}

export function cleanBlock(input: unknown, index: number, where: string): BuildingBlock {
  if (!input || typeof input !== 'object') throw new Error(`${where} is empty.`);
  const raw = input as Raw;

  if (raw.type === 'validation') {
    const validation = raw.validation as keyof typeof VALIDATION_TYPES;
    const spec = VALIDATION_TYPES[validation];
    if (!spec) throw new Error(`${where} has an unknown validation type.`);
    const condition = spec.conditions.find((item) => item.value === raw.condition);
    if (!condition) throw new Error(`${where} has an unknown condition.`);
    const value = text(raw.value);
    const key = text(raw.key);
    if (condition.valueLabel && !value) throw new Error(`${where} needs ${condition.valueLabel.toLowerCase()}.`);
    if (condition.keyLabel && !key) throw new Error(`${where} needs ${condition.keyLabel.toLowerCase()}.`);
    if (condition.value === 'count-equals' && !/^\d+$/.test(value) && !value.includes('{{')) {
      throw new Error(`${where} needs a whole number of matches.`);
    }
    if (condition.value === 'matches' && !value.includes('{{')) {
      try {
        new RegExp(value);
      } catch {
        throw new Error(`${where} has a pattern that is not a valid regular expression.`);
      }
    }
    return {
      id: blockId(raw, 'val', index),
      type: 'validation',
      validation,
      condition: condition.value,
      target: cleanTarget(raw.target, condition.target, where),
      key: condition.keyLabel ? key : '',
      value: condition.valueLabel ? value : '',
      timeoutMs: timeout(raw.timeoutMs, 5_000),
      onFailure: raw.onFailure === 'continue' ? 'continue' : 'stop',
      delayMs: delay(raw.delayMs),
    };
  }

  if (raw.type === 'authentication') {
    const accountId = text(raw.accountId);
    if (!accountId) throw new Error(`${where} needs a test account. Add one on the Accounts screen.`);
    if (!getAccount(accountId)) throw new Error(`${where} uses a test account that no longer exists.`);
    return {
      id: blockId(raw, 'auth', index),
      type: 'authentication',
      accountId,
      session: raw.session === 'fresh' ? 'fresh' : 'reuse',
      fallback: raw.fallback === 'stop' ? 'stop' : 'pause',
      delayMs: delay(raw.delayMs),
    };
  }

  if (raw.type === 'interaction') {
    const kind = raw.kind as keyof typeof INTERACTIONS;
    const spec = INTERACTIONS[kind];
    if (!spec) throw new Error(`${where} is not a supported action.`);
    const value = typeof raw.value === 'string' ? raw.value : '';
    if (spec.valueLabel && !spec.valueOptional && !value.trim()) {
      throw new Error(`${where} needs ${spec.valueLabel.toLowerCase()}.`);
    }
    if (kind === 'save-text' && !/^[A-Za-z_]\w*$/.test(value.trim())) {
      throw new Error(`${where} needs a variable name made of letters, numbers, and underscores.`);
    }
    return {
      id: blockId(raw, 'act', index),
      type: 'interaction',
      kind,
      target: cleanTarget(raw.target, spec.target, where),
      value: kind === 'fill' ? value : value.trim(),
      timeoutMs: timeout(raw.timeoutMs, 10_000),
      delayMs: delay(raw.delayMs),
      onFailure: raw.onFailure === 'continue' ? 'continue' : 'stop',
    };
  }

  throw new Error(`${where} is not a block Sightline understands.`);
}

function cleanSteps(input: unknown, library: LibraryBlock[]): WorkflowStep[] {
  const list = Array.isArray(input) ? input : [];
  return list.map((item, index): WorkflowStep => {
    const where = `Step ${index + 1}`;
    const raw = (item ?? {}) as Raw;
    if (raw.type !== 'use') return cleanBlock(item, index, where);
    const saved = library.find((entry) => entry.id === raw.libraryId);
    if (!saved) throw new Error(`${where} uses a saved block that no longer exists.`);
    const given = raw.inputs && typeof raw.inputs === 'object' ? (raw.inputs as Raw) : {};
    const inputs: Record<string, string> = {};
    for (const name of inputsNeeded(saved.steps)) {
      const value = typeof given[name] === 'string' ? (given[name] as string) : '';
      if (!value.trim()) throw new Error(`${where} (“${saved.name}”) needs a value for {{${name}}}.`);
      inputs[name] = value;
    }
    return { id: blockId(raw, 'use', index), type: 'use', libraryId: saved.id, inputs, delayMs: delay(raw.delayMs) };
  });
}

function httpUrl(value: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Start with a full address, including https://.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('The address must start with http:// or https://.');
  }
  return url.toString();
}

export function cleanCase(input: unknown, id: string, library: LibraryBlock[]): TestCase {
  if (!input || typeof input !== 'object') throw new Error('The test case is missing.');
  const body = input as Raw;
  const name = text(body.name);
  const expectedOutput = text(body.expectedOutput);
  if (!name) throw new Error('Give the test case a name.');
  if (!expectedOutput) throw new Error('Describe the expected output.');
  const steps = cleanSteps(body.steps, library);

  const hasValidation = steps.some((step) =>
    step.type === 'use'
      ? library.find((entry) => entry.id === step.libraryId)?.steps.some((block) => block.type === 'validation')
      : step.type === 'validation',
  );
  if (!hasValidation) {
    throw new Error('Add at least one validation block so the report can say whether it matched.');
  }

  return {
    id,
    name,
    startUrl: httpUrl(text(body.startUrl)),
    expectedOutput,
    startDelayMs: delay(body.startDelayMs),
    steps,
    updatedAt: new Date().toISOString(),
  };
}

export function cleanLibraryBlock(input: unknown, id: string): LibraryBlock {
  if (!input || typeof input !== 'object') throw new Error('The block is missing.');
  const body = input as Raw;
  const name = text(body.name);
  if (!name) throw new Error('Give the block a name.');
  const list = Array.isArray(body.steps) ? body.steps : [];
  if (list.length === 0) throw new Error('A saved block needs at least one step.');
  const steps = list.map((item, index) => {
    if ((item as Raw)?.type === 'use') throw new Error('Saved blocks cannot contain other saved blocks yet.');
    return cleanBlock(item, index, `Step ${index + 1}`);
  });
  return {
    id,
    name,
    description: text(body.description),
    steps,
    updatedAt: new Date().toISOString(),
  };
}
