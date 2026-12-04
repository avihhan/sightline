export type TargetBy = 'role' | 'text' | 'label' | 'placeholder' | 'testid' | 'css';

export type ElementTarget = {
  by: TargetBy;
  role: string;
  value: string;
  exact: boolean;
};

export type InteractionKind =
  | 'click'
  | 'fill'
  | 'select'
  | 'check'
  | 'uncheck'
  | 'hover'
  | 'press'
  | 'navigate'
  | 'save-text';

export type InteractionBlock = {
  id: string;
  type: 'interaction';
  kind: InteractionKind;
  target: ElementTarget | null;
  value: string;
  timeoutMs: number;
};

export type ValidationType = 'visibility' | 'url' | 'text' | 'app-state' | 'element-state';

export type FailureMode = 'stop' | 'continue';

export type ValidationBlock = {
  id: string;
  type: 'validation';
  validation: ValidationType;
  condition: string;
  target: ElementTarget | null;
  key: string;
  value: string;
  timeoutMs: number;
  onFailure: FailureMode;
};

export type UseBlock = {
  id: string;
  type: 'use';
  libraryId: string;
  inputs: Record<string, string>;
};

export type BuildingBlock = InteractionBlock | ValidationBlock;

export type WorkflowStep = BuildingBlock | UseBlock;

export type LibraryBlock = {
  id: string;
  name: string;
  description: string;
  steps: BuildingBlock[];
  updatedAt: string;
};

export type TestCase = {
  id: string;
  name: string;
  startUrl: string;
  expectedOutput: string;
  steps: WorkflowStep[];
  updatedAt: string;
};

export type StepStatus = 'passed' | 'failed' | 'skipped';

export type StepLog = {
  label: string;
  status: StepStatus;
  kind?: 'navigate' | 'interaction' | 'validation';
  group?: string;
  expected?: string;
  actual?: string;
  reason?: string;
  detail?: string;
  durationMs?: number;
  screenshot?: string;
  onFailure?: FailureMode;
  trail?: string[];
};

export type CaseResult = {
  caseId: string;
  caseName: string;
  startUrl: string;
  expectedOutput: string;
  matched: boolean;
  status: 'passed' | 'failed';
  actualOutput: string;
  failedAt?: string;
  steps: StepLog[];
  validations?: { passed: number; failed: number; skipped: number };
  stoppedEarly?: boolean;
  screenshot?: string;
};

export type RunReport = {
  id: string;
  startedAt: string;
  finishedAt: string;
  browser: 'chromium';
  viewport: { width: number; height: number; label: string };
  passed: number;
  failed: number;
  results: CaseResult[];
};

export const DESKTOP_VIEWPORT = {
  width: 1280,
  height: 720,
  label: 'Desktop',
} as const;
