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
  /** Wait this long before the step runs. */
  delayMs?: number;
  /** What to do when the action fails. Omitted means stop. */
  onFailure?: FailureMode;
  /** Region whose text changed when this control was used. Explore copies it onto the visual block. */
  region?: ElementTarget;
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
  delayMs?: number;
};

export type UseBlock = {
  id: string;
  type: 'use';
  libraryId: string;
  inputs: Record<string, string>;
  /** Wait this long before the first step of the saved block. */
  delayMs?: number;
};

export type AuthMethod = 'password' | 'email-otp' | 'sso' | 'manual';

export type SsoProvider = 'google' | 'microsoft' | 'okta' | 'other';

export type SessionBehavior = 'reuse' | 'fresh';

export type AuthFallback = 'pause' | 'stop';

export type AuthBlock = {
  id: string;
  type: 'authentication';
  accountId: string;
  session: SessionBehavior;
  fallback: AuthFallback;
  delayMs?: number;
};

export type PublicOtp =
  | {
      kind: 'imap';
      host: string;
      port: number;
      secure: boolean;
      username: string;
      from: string;
      subject: string;
      hasPassword: boolean;
    }
  | {
      kind: 'http';
      url: string;
      headerName: string;
      hasSecret: boolean;
    };

/** One value Sightline types into the sign-in form. Secret values are never included. */
export type PublicCredentialField = {
  id: string;
  label: string;
  value: string;
  secret: boolean;
  hasValue: boolean;
};

/** A test account as the editor sees it. Passwords and mailbox secrets are never included. */
export type PublicAccount = {
  id: string;
  name: string;
  origin: string;
  method: AuthMethod;
  fields: PublicCredentialField[];
  submitLabel: string;
  ssoProvider: SsoProvider;
  ssoButton: string;
  signedInUrl: string;
  signedInText: string;
  otp: PublicOtp | null;
  sessionSavedAt: string | null;
  updatedAt: string;
};

export type AuthPrompt = {
  account: string;
  origin: string;
  message: string;
  since: string;
};

export type BuildingBlock = InteractionBlock | ValidationBlock | AuthBlock;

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
  /** Wait this long after the start page opens, before the first step. */
  startDelayMs?: number;
  steps: WorkflowStep[];
  updatedAt: string;
};

export type StepStatus = 'passed' | 'failed' | 'skipped';

export type StepLog = {
  label: string;
  status: StepStatus;
  kind?: 'navigate' | 'interaction' | 'validation' | 'authentication';
  group?: string;
  expected?: string;
  actual?: string;
  reason?: string;
  detail?: string;
  durationMs?: number;
  /** How long Sightline waited on purpose: before this step, or after the start page opened. */
  waitedMs?: number;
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
  authentication?: {
    account: string;
    outcome: 'reused' | 'signed-in' | 'reauthenticated' | 'assisted' | 'failed';
    attempts: number;
  };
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
  /** Percy build page for this run. The visual diff stays in Percy. */
  percyUrl?: string;
};

export const DESKTOP_VIEWPORT = {
  width: 1280,
  height: 720,
  label: 'Desktop',
} as const;
