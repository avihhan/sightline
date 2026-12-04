import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type {
  BuildingBlock,
  ElementTarget,
  LibraryBlock,
  RunReport,
  TestCase,
  WorkflowStep,
} from '../shared/types.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const dataDir = path.join(root, 'data');
const dbPath = path.join(dataDir, 'db.json');

type Database = {
  cases: TestCase[];
  library: LibraryBlock[];
  runs: RunReport[];
};

const seed: Database = {
  cases: [
    {
      id: 'case_example_domain',
      name: 'Example Domain loads',
      startUrl: 'https://example.com',
      expectedOutput: 'The page loads and explains that the domain is for documentation examples.',
      steps: [
        {
          id: 'val_text',
          type: 'validation',
          validation: 'text',
          condition: 'contains',
          target: null,
          key: '',
          value: 'This domain is for use in documentation examples',
          timeoutMs: 5_000,
          onFailure: 'continue',
        },
        {
          id: 'val_url',
          type: 'validation',
          validation: 'url',
          condition: 'contains',
          target: null,
          key: '',
          value: 'example.com',
          timeoutMs: 5_000,
          onFailure: 'stop',
        },
      ],
      updatedAt: new Date().toISOString(),
    },
  ],
  library: [],
  runs: [],
};

type LegacyAction = { id: string; kind: string; target: string; value: string };
type LegacyExpectation = { id: string; kind: string; value: string };
type LegacyCase = Omit<TestCase, 'steps'> & {
  steps?: WorkflowStep[];
  actions?: LegacyAction[];
  expectations?: LegacyExpectation[];
};

function target(by: ElementTarget['by'], value: string, role = 'button'): ElementTarget {
  return { by, role, value, exact: false };
}

function migrateCase(legacy: LegacyCase): TestCase {
  if (Array.isArray(legacy.steps)) return legacy as TestCase;
  const steps: BuildingBlock[] = [];
  for (const action of legacy.actions ?? []) {
    const base = { id: action.id, type: 'interaction' as const, value: action.value ?? '', timeoutMs: 10_000 };
    switch (action.kind) {
      case 'click-button':
        steps.push({ ...base, kind: 'click', target: target('role', action.target, 'button') });
        break;
      case 'click-link':
        steps.push({ ...base, kind: 'click', target: target('role', action.target, 'link') });
        break;
      case 'click-text':
        steps.push({ ...base, kind: 'click', target: target('text', action.target) });
        break;
      case 'fill':
        steps.push({ ...base, kind: 'fill', target: target('label', action.target) });
        break;
      case 'select':
        steps.push({ ...base, kind: 'select', target: target('label', action.target) });
        break;
    }
  }
  for (const expectation of legacy.expectations ?? []) {
    const base = { id: expectation.id, type: 'validation' as const, key: '', timeoutMs: 10_000, onFailure: 'stop' as const };
    switch (expectation.kind) {
      case 'heading':
        steps.push({ ...base, validation: 'visibility', condition: 'visible', target: target('role', expectation.value, 'heading'), value: '' });
        break;
      case 'url':
        steps.push({ ...base, validation: 'url', condition: 'contains', target: null, value: expectation.value });
        break;
      default:
        steps.push({ ...base, validation: 'text', condition: 'contains', target: null, value: expectation.value });
    }
  }
  const { actions: _actions, expectations: _expectations, ...rest } = legacy;
  return { ...rest, steps };
}

function ensure() {
  fs.mkdirSync(dataDir, { recursive: true });
  if (!fs.existsSync(dbPath)) {
    fs.writeFileSync(dbPath, JSON.stringify(seed, null, 2));
  }
}

export function readDb(): Database {
  ensure();
  const parsed = JSON.parse(fs.readFileSync(dbPath, 'utf8')) as Partial<Database> & { cases?: LegacyCase[] };
  return {
    cases: (parsed.cases ?? []).map(migrateCase),
    library: parsed.library ?? [],
    runs: parsed.runs ?? [],
  };
}

function writeDb(db: Database) {
  ensure();
  fs.writeFileSync(dbPath, JSON.stringify(db, null, 2));
}

export function migrate() {
  writeDb(readDb());
}

export function listCases() {
  return readDb().cases.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function saveCase(testCase: TestCase) {
  const db = readDb();
  const index = db.cases.findIndex((item) => item.id === testCase.id);
  if (index === -1) db.cases.push(testCase);
  else db.cases[index] = testCase;
  writeDb(db);
  return testCase;
}

export function deleteCase(id: string) {
  const db = readDb();
  db.cases = db.cases.filter((item) => item.id !== id);
  writeDb(db);
}

export function listLibrary() {
  return readDb().library.sort((a, b) => a.name.localeCompare(b.name));
}

export function saveLibraryBlock(block: LibraryBlock) {
  const db = readDb();
  const index = db.library.findIndex((item) => item.id === block.id);
  if (index === -1) db.library.push(block);
  else db.library[index] = block;
  writeDb(db);
  return block;
}

export function casesUsing(libraryId: string) {
  return readDb().cases.filter((testCase) =>
    testCase.steps.some((step) => step.type === 'use' && step.libraryId === libraryId),
  );
}

export function deleteLibraryBlock(id: string) {
  const db = readDb();
  db.library = db.library.filter((item) => item.id !== id);
  writeDb(db);
}

export function listRuns() {
  return readDb().runs.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

export function getRun(id: string) {
  return readDb().runs.find((run) => run.id === id) ?? null;
}

export function saveRun(run: RunReport) {
  const db = readDb();
  db.runs.unshift(run);
  writeDb(db);
  return run;
}
