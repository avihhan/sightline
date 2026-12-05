import type {
  AuthBlock,
  BuildingBlock,
  ElementTarget,
  InteractionBlock,
  InteractionKind,
  TargetBy,
  ValidationBlock,
  ValidationType,
} from './types';

export type TargetNeed = 'required' | 'optional' | 'none';

export type ConditionSpec = {
  value: string;
  label: string;
  target: TargetNeed;
  targetHint?: string;
  valueLabel?: string;
  keyLabel?: string;
};

export type ValidationSpec = {
  label: string;
  summary: string;
  conditions: ConditionSpec[];
};

export const VALIDATION_TYPES: Record<ValidationType, ValidationSpec> = {
  visibility: {
    label: 'Element visibility',
    summary: 'A button, heading, dropdown, modal, or notification is visible or hidden.',
    conditions: [
      { value: 'visible', label: 'Is visible', target: 'required' },
      { value: 'hidden', label: 'Is hidden or gone', target: 'required' },
    ],
  },
  url: {
    label: 'URL',
    summary: 'The app navigated to the expected address or route.',
    conditions: [
      { value: 'contains', label: 'Contains', target: 'none', valueLabel: 'Part of the URL, such as /overview' },
      { value: 'path-is', label: 'Path is', target: 'none', valueLabel: 'Path, such as /overview' },
      { value: 'equals', label: 'Is exactly', target: 'none', valueLabel: 'Full URL or path' },
      { value: 'matches', label: 'Matches pattern', target: 'none', valueLabel: 'Regular expression' },
      { value: 'not-contains', label: 'Does not contain', target: 'none', valueLabel: 'Part of the URL' },
    ],
  },
  text: {
    label: 'Text',
    summary: 'Specific text or content appears on the page, or does not.',
    conditions: [
      {
        value: 'contains',
        label: 'Appears',
        target: 'optional',
        targetHint: 'Leave empty to search the whole page.',
        valueLabel: 'Text to find',
      },
      { value: 'equals', label: 'Reads exactly', target: 'required', valueLabel: 'Exact text' },
      {
        value: 'absent',
        label: 'Does not appear',
        target: 'optional',
        targetHint: 'Leave empty to search the whole page.',
        valueLabel: 'Text that must not show',
      },
    ],
  },
  'app-state': {
    label: 'Application state',
    summary: 'The app reached the expected state, such as a menu opening or loading finishing.',
    conditions: [
      { value: 'expanded', label: 'Control is expanded', target: 'required', targetHint: 'The control that opens, such as a menu button.' },
      { value: 'collapsed', label: 'Control is collapsed', target: 'required', targetHint: 'The control that closes.' },
      { value: 'dialog-open', label: 'Modal is open', target: 'optional', targetHint: 'Leave empty to look for any dialog.' },
      { value: 'dialog-closed', label: 'Modal is closed', target: 'optional', targetHint: 'Leave empty to require that no dialog is open.' },
      {
        value: 'loading-finished',
        label: 'Loading has finished',
        target: 'optional',
        targetHint: 'Leave empty to wait for spinners, progress bars, and busy regions to disappear.',
      },
      { value: 'attribute-equals', label: 'Attribute has value', target: 'required', keyLabel: 'Attribute, such as aria-pressed', valueLabel: 'Expected value' },
      { value: 'count-equals', label: 'Number of matches is', target: 'required', valueLabel: 'Number of matches' },
      { value: 'query-param-equals', label: 'URL parameter is', target: 'none', keyLabel: 'Parameter, such as severity', valueLabel: 'Expected value' },
      { value: 'storage-equals', label: 'Stored value is', target: 'none', keyLabel: 'Local or session storage key', valueLabel: 'Expected value' },
    ],
  },
  'element-state': {
    label: 'Element state',
    summary: 'An element is enabled, disabled, checked, selected, or holds a value.',
    conditions: [
      { value: 'enabled', label: 'Is enabled', target: 'required' },
      { value: 'disabled', label: 'Is disabled', target: 'required' },
      { value: 'checked', label: 'Is checked', target: 'required' },
      { value: 'unchecked', label: 'Is not checked', target: 'required' },
      { value: 'selected', label: 'Is selected', target: 'required' },
      { value: 'editable', label: 'Is editable', target: 'required' },
      { value: 'focused', label: 'Has focus', target: 'required' },
      { value: 'value-equals', label: 'Has value', target: 'required', valueLabel: 'Expected value' },
    ],
  },
};

export type InteractionSpec = {
  label: string;
  target: TargetNeed;
  valueLabel?: string;
  valueOptional?: boolean;
};

export const INTERACTIONS: Record<InteractionKind, InteractionSpec> = {
  click: { label: 'Click', target: 'required' },
  fill: { label: 'Type into a field', target: 'required', valueLabel: 'Text to type', valueOptional: true },
  select: { label: 'Choose an option', target: 'required', valueLabel: 'Option to choose' },
  check: { label: 'Check', target: 'required' },
  uncheck: { label: 'Uncheck', target: 'required' },
  hover: { label: 'Hover', target: 'required' },
  press: { label: 'Press a key', target: 'optional', valueLabel: 'Key, such as Enter' },
  navigate: { label: 'Go to a URL', target: 'none', valueLabel: 'URL or path' },
  'save-text': { label: 'Remember text', target: 'required', valueLabel: 'Save as, such as orderId' },
};

export const TARGET_BY: { value: TargetBy; label: string }[] = [
  { value: 'role', label: 'Role and name' },
  { value: 'text', label: 'Visible text' },
  { value: 'label', label: 'Field label' },
  { value: 'placeholder', label: 'Placeholder' },
  { value: 'testid', label: 'Test id' },
  { value: 'css', label: 'CSS selector' },
];

export const ROLES = [
  'button',
  'link',
  'heading',
  'textbox',
  'checkbox',
  'radio',
  'combobox',
  'listbox',
  'option',
  'menu',
  'menuitem',
  'tab',
  'dialog',
  'alert',
  'status',
  'navigation',
  'region',
  'row',
  'cell',
  'img',
];

export const BUILT_IN_VARIABLES = ['startUrl', 'origin'];

/** The longest a single delay can be. */
export const MAX_DELAY_MS = 5 * 60 * 1000;

export const DELAY_PRESETS: { ms: number; label: string }[] = [
  { ms: 0, label: 'No wait' },
  { ms: 1_000, label: '1 second' },
  { ms: 2_000, label: '2 seconds' },
  { ms: 3_000, label: '3 seconds' },
  { ms: 5_000, label: '5 seconds' },
  { ms: 10_000, label: '10 seconds' },
  { ms: 15_000, label: '15 seconds' },
  { ms: 30_000, label: '30 seconds' },
  { ms: 60_000, label: '1 minute' },
  { ms: 120_000, label: '2 minutes' },
  { ms: 300_000, label: '5 minutes' },
];

export function formatDelay(ms: number): string {
  if (ms < 1_000) return `${ms} ms`;
  const seconds = ms / 1_000;
  if (seconds < 60) return `${Number.isInteger(seconds) ? seconds : seconds.toFixed(1)}s`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds - minutes * 60);
  return rest ? `${minutes}m ${rest}s` : `${minutes}m`;
}

export const DEFAULT_VALIDATION_TIMEOUT = 5_000;
export const DEFAULT_INTERACTION_TIMEOUT = 10_000;

export function conditionSpec(block: ValidationBlock): ConditionSpec {
  const spec = VALIDATION_TYPES[block.validation];
  return spec.conditions.find((item) => item.value === block.condition) ?? spec.conditions[0];
}

export function emptyTarget(role = 'button'): ElementTarget {
  return { by: 'role', role, value: '', exact: false };
}

export function newInteraction(id: string): InteractionBlock {
  return {
    id,
    type: 'interaction',
    kind: 'click',
    target: emptyTarget('button'),
    value: '',
    timeoutMs: DEFAULT_INTERACTION_TIMEOUT,
    onFailure: 'stop',
  };
}

export function newAuth(id: string): AuthBlock {
  return { id, type: 'authentication', accountId: '', session: 'reuse', fallback: 'pause' };
}

export function newValidation(id: string): ValidationBlock {
  return {
    id,
    type: 'validation',
    validation: 'visibility',
    condition: 'visible',
    target: emptyTarget('heading'),
    key: '',
    value: '',
    timeoutMs: DEFAULT_VALIDATION_TIMEOUT,
    onFailure: 'stop',
  };
}

export function targetText(target: ElementTarget | null | undefined): string {
  if (!target || !target.value.trim()) {
    if (target?.by === 'role') return `a ${target.role}`;
    return 'the page';
  }
  const value = target.value;
  switch (target.by) {
    case 'role':
      return `the “${value}” ${target.role}`;
    case 'text':
      return `the text “${value}”`;
    case 'label':
      return `the “${value}” field`;
    case 'placeholder':
      return `the field with placeholder “${value}”`;
    case 'testid':
      return `the element with test id “${value}”`;
    case 'css':
      return `the element matching “${value}”`;
  }
}

function hasTarget(target: ElementTarget | null | undefined) {
  if (!target) return false;
  return target.by === 'role' ? Boolean(target.role) : Boolean(target.value.trim());
}

function capital(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function describeValidation(block: ValidationBlock): string {
  const t = targetText(block.target);
  const subject = capital(t);
  const value = block.value;
  const targeted = hasTarget(block.target);
  switch (block.validation) {
    case 'visibility':
      return block.condition === 'hidden' ? `${subject} is hidden` : `${subject} is visible`;
    case 'url':
      switch (block.condition) {
        case 'path-is':
          return `URL path is “${value}”`;
        case 'equals':
          return `URL is exactly “${value}”`;
        case 'matches':
          return `URL matches /${value}/`;
        case 'not-contains':
          return `URL does not contain “${value}”`;
        default:
          return `URL contains “${value}”`;
      }
    case 'text':
      switch (block.condition) {
        case 'equals':
          return `${subject} reads exactly “${value}”`;
        case 'absent':
          return targeted ? `${subject} does not contain “${value}”` : `“${value}” does not appear on the page`;
        default:
          return targeted ? `${subject} contains “${value}”` : `“${value}” appears on the page`;
      }
    case 'app-state':
      switch (block.condition) {
        case 'expanded':
          return `${subject} is expanded`;
        case 'collapsed':
          return `${subject} is collapsed`;
        case 'dialog-open':
          return targeted ? `${subject} is open` : 'A modal is open';
        case 'dialog-closed':
          return targeted ? `${subject} is closed` : 'No modal is open';
        case 'loading-finished':
          return targeted ? `${subject} has disappeared` : 'Loading indicators have disappeared';
        case 'attribute-equals':
          return `${subject} has ${block.key}="${value}"`;
        case 'count-equals':
          return `${subject} appears ${value} time${value === '1' ? '' : 's'}`;
        case 'query-param-equals':
          return `URL parameter “${block.key}” is “${value}”`;
        case 'storage-equals':
          return `Stored value “${block.key}” is “${value}”`;
        default:
          return `${subject} is in the expected state`;
      }
    case 'element-state':
      switch (block.condition) {
        case 'value-equals':
          return `${subject} has the value “${value}”`;
        case 'unchecked':
          return `${subject} is not checked`;
        case 'focused':
          return `${subject} has focus`;
        default:
          return `${subject} is ${block.condition}`;
      }
  }
}

export function describeInteraction(block: InteractionBlock): string {
  const t = targetText(block.target);
  switch (block.kind) {
    case 'click':
      return `Click ${t}`;
    case 'fill':
      return `Type into ${t}`;
    case 'select':
      return `Choose “${block.value}” in ${t}`;
    case 'check':
      return `Check ${t}`;
    case 'uncheck':
      return `Uncheck ${t}`;
    case 'hover':
      return `Hover over ${t}`;
    case 'press':
      return hasTarget(block.target) ? `Press ${block.value} in ${t}` : `Press ${block.value}`;
    case 'navigate':
      return `Go to ${block.value}`;
    case 'save-text':
      return `Remember the text of ${t} as {{${block.value}}}`;
  }
}

export function describeAuthentication(block: AuthBlock, accountName?: string): string {
  const who = accountName ? ` for ${accountName}` : '';
  return block.session === 'fresh' ? `Sign in again${who}` : `Use the signed-in session${who}`;
}

export function describeBlock(block: BuildingBlock, accountName?: string): string {
  if (block.type === 'validation') return describeValidation(block);
  if (block.type === 'authentication') return describeAuthentication(block, accountName);
  return describeInteraction(block);
}

const PLACEHOLDER = /\{\{\s*([A-Za-z_][\w]*)\s*\}\}/g;

export function placeholdersIn(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER)].map((match) => match[1]);
}

function blockStrings(block: BuildingBlock): string[] {
  if (block.type === 'authentication') return [];
  const strings = [block.value, block.target?.value ?? ''];
  if (block.type === 'validation') strings.push(block.key);
  return strings;
}

export function inputsNeeded(steps: BuildingBlock[]): string[] {
  const produced = new Set(BUILT_IN_VARIABLES);
  const needed: string[] = [];
  for (const block of steps) {
    for (const name of blockStrings(block).flatMap(placeholdersIn)) {
      if (!produced.has(name) && !needed.includes(name)) needed.push(name);
    }
    if (block.type === 'interaction' && block.kind === 'save-text' && block.value) {
      produced.add(block.value);
    }
  }
  return needed;
}

export function fillPlaceholders(text: string, variables: Record<string, string>): string {
  return text.replace(PLACEHOLDER, (_match, name: string) => {
    if (!(name in variables)) {
      throw new Error(`No value for {{${name}}}. Give it as a block input or remember it with an earlier block.`);
    }
    return variables[name];
  });
}

export function resolveBlock<T extends BuildingBlock>(block: T, variables: Record<string, string>): T {
  if (block.type === 'authentication') return block;
  const target = block.target ? { ...block.target, value: fillPlaceholders(block.target.value, variables) } : null;
  if (block.type === 'validation') {
    return {
      ...block,
      target,
      key: fillPlaceholders(block.key, variables),
      value: fillPlaceholders(block.value, variables),
    };
  }
  return {
    ...block,
    target,
    value: block.kind === 'save-text' ? block.value : fillPlaceholders(block.value, variables),
  };
}
