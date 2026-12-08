import { describeBlock } from './blocks.ts';
import { arrangedPositions, createPlaybookNode, type Playbook, type PlaybookEdge, type PlaybookKind, type PlaybookNode } from './playbooks.ts';
import { isDestructiveControl, isSearchField, type ControlOutcome, type StartupBlocker } from './explore.ts';
import type { BuildingBlock, CaseResult, ElementTarget, InteractionBlock, TestCase, ValidationBlock } from './types.ts';

export const AGENT_PAGE_CAP = 8;
export const AGENT_JOURNEY_CAP = 3;
export const AGENT_ACTION_CAP = 12;

export type MapButton = { name: string };
export type MapField = { name: string; targetBy: 'role' | 'placeholder' };
export type MapPage = {
  url: string;
  path: string;
  label: string;
  headings: string[];
  buttons: MapButton[];
  fields: MapField[];
  prepare: StartupBlocker | null;
};

export type PlannedJourney = {
  name: string;
  url: string;
  path: string;
  label: string;
  prepare: StartupBlocker | null;
  fill: MapField | null;
  pressEnter: boolean;
  click: string | null;
  /** A heading already on the page. Used when the journey only needs to confirm the open page. */
  heading: string | null;
  /** Hover the control's row before clicking. Set when the control is hidden until hover. */
  hover?: boolean;
  /** What changed when this control was used. Empty means the case still uses the heading or the URL. */
  effects?: ObservedEffect[];
  /** Element whose text changed. Absent when the change was outside that control, or nothing changed. */
  visualRegion?: ElementTarget;
};

/** Visible text around a control, read before and after it is used. */
export type RegionProbe = {
  controlText: string;
  dialogText: string;
  panelText: string;
  panelTag: string;
  panelLabel: string;
};

/** Relative times change on their own, so they are not a difference under test. */
export function stableRegionText(value: string) {
  return value
    .replace(/\b\d+\s*(?:seconds?|secs?|sec|minutes?|mins?|min|hours?|hrs?|hr|days?|[smhd])\s+ago\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cssAttr(value: string) {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/** The element Percy should compare. Null when the text inside the control's region did not change. */
export function changedRegionTarget(before: RegionProbe, after: RegionProbe, control: ElementTarget): ElementTarget | null {
  if (stableRegionText(after.dialogText) && stableRegionText(after.dialogText) !== stableRegionText(before.dialogText)) {
    return { by: 'role', role: 'dialog', value: '', exact: false };
  }
  const panelTag = /^[a-z][a-z0-9-]*$/.test(after.panelTag) ? after.panelTag : '';
  if (panelTag && after.panelLabel && stableRegionText(after.panelText) !== stableRegionText(before.panelText)) {
    return { by: 'css', role: 'generic', value: `${panelTag}[aria-label="${cssAttr(after.panelLabel)}"]`, exact: true };
  }
  if (stableRegionText(after.controlText) !== stableRegionText(before.controlText)) return control;
  return null;
}

export type ObservedEffect =
  | { kind: 'url-path'; path: string }
  | { kind: 'url-contains'; value: string }
  | { kind: 'text'; text: string }
  | { kind: 'dialog-open' }
  | { kind: 'pressed'; name: string; value: string }
  | { kind: 'expanded'; name: string }
  | { kind: 'close'; name: string }
  | { kind: 'unchanged'; name: string };

export type PageSignal = {
  path: string;
  search: string;
  dialog: string;
  headings: string[];
  texts: string[];
  pressed: Record<string, string>;
  expanded: Record<string, string>;
  closeName: string | null;
};

export type JourneyAction =
  | { action: 'fill'; name: string; targetBy: 'role' | 'placeholder' }
  | { action: 'press' }
  | { action: 'click'; name: string };

/** What one run of a journey actually changed. Actions that did nothing are omitted. */
export type JourneyTrace = {
  label: string;
  url: string;
  path: string;
  prepare: StartupBlocker | null;
  actions: JourneyAction[];
  outcome: ControlOutcome;
  dropped: string[];
};

const STOP = new Set([
  'test', 'tests', 'testing', 'the', 'and', 'for', 'with', 'from', 'that', 'this', 'them', 'then',
  'page', 'pages', 'check', 'confirm', 'open', 'into', 'please', 'should', 'heading', 'headings',
  'button', 'buttons', 'feature', 'features', 'functionality', 'section', 'sections', 'tab', 'tabs',
  'route', 'routes', 'link', 'links', 'url', 'each', 'every', 'all', 'can', 'see', 'make', 'sure',
]);

const CHROME = /\b(help|close|dismiss|light mode|dark mode|notifications?|what'?s new|see all updates|account menu)\b/i;

function phrase(text: string) {
  return text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

function mentions(text: string, word: string) {
  if (!word) return false;
  return phrase(text)
    .split(' ')
    .some((token) => token === word || (word.length >= 4 && token.startsWith(word)));
}

function promptWords(prompt: string) {
  return [...new Set(phrase(prompt).split(' ').filter((word) => word.length > 2 && !STOP.has(word)))];
}

function isChrome(name: string) {
  return CHROME.test(name);
}

function scorePage(page: MapPage, words: string[]) {
  let score = 0;
  for (const word of words) {
    if (mentions(page.label, word) || mentions(page.path, word)) score += 4;
    if (page.headings.some((heading) => mentions(heading, word))) score += 3;
    if (page.buttons.some((button) => mentions(button.name, word))) score += 2;
    if (page.fields.some((field) => mentions(field.name, word))) score += 2;
  }
  return score;
}

function matchingHeading(page: MapPage, words: string[]) {
  return page.headings.find((heading) => words.some((word) => mentions(heading, word))) ?? (words.some((word) => mentions(page.label, word)) ? page.label : null);
}

function wantsPageFunctionality(prompt: string) {
  return /\b(each|every|all|everything|entire)\b/i.test(prompt)
    && /\b(functionality|features?|controls?|buttons?|sections?|tabs?|fields?|inputs?|working|works)\b/i.test(prompt);
}

/** Keep the page's real controls when the map has more buttons than the planner will use. */
export function buttonsForMap(buttons: MapButton[], cap = AGENT_ACTION_CAP): MapButton[] {
  if (buttons.length <= cap) return buttons;
  const functional = buttons.filter((button) => !isChrome(button.name));
  const chrome = buttons.filter((button) => isChrome(button.name));
  return [...functional, ...chrome].slice(0, cap);
}

function promptAllows(prompt: string, name: string) {
  if (!isDestructiveControl(name)) return true;
  return promptWords(prompt).some((word) => mentions(name, word));
}

/**
 * Turn a prompt and a page map into a few journeys. Every click and field is one the map recorded.
 * The planner does not invent pages, and it does not choose delete, pay, or send unless the prompt names them.
 */
export function planJourneys(prompt: string, pages: MapPage[]): { journeys: PlannedJourney[]; summary: string } {
  if (pages.length === 0) return { journeys: [], summary: 'No pages were mapped.' };
  const words = promptWords(prompt);
  const ranked = pages
    .map((page) => ({ page, score: scorePage(page, words) }))
    .sort((a, b) => b.score - a.score);
  const top = ranked[0]?.score ?? 0;
  const chosen = (top > 0 ? ranked.filter((item) => item.score > 0 && top - item.score <= 2) : ranked.slice(0, 1))
    .slice(0, AGENT_JOURNEY_CAP)
    .map((item) => item.page);

  if (wantsPageFunctionality(prompt)) {
    const page = chosen[0];
    const journeys = pageFunctionalityJourneys(page, prompt);
    const controls = journeys.filter((journey) => journey.click || journey.fill).length;
    return {
      summary: controls
        ? `Planned a test case that opens ${page.label} and tries ${controls} control${controls === 1 ? '' : 's'} on that page.`
        : `Planned a test case that opens ${page.label}. No safe controls were on the page to try.`,
      journeys,
    };
  }

  const journeys = chosen.map((page) => {
    const button = page.buttons.find((item) => words.some((word) => mentions(item.name, word)) && promptAllows(prompt, item.name) && !isChrome(item.name));
    const field = page.fields.find((item) => words.some((word) => mentions(item.name, word)))
      ?? (/\b(search|find|filter|query)\b/i.test(prompt) ? page.fields.find((item) => isSearchField(item.name)) : undefined);
    const search = field ? isSearchField(field.name) : false;
    return {
      name: page.label,
      url: page.url,
      path: page.path,
      label: page.label,
      prepare: page.prepare,
      fill: field ?? null,
      pressEnter: Boolean(field && search),
      click: button && !(search && field && !words.some((word) => mentions(button.name, word))) ? button.name : null,
      heading: matchingHeading(page, words),
    };
  });

  const summary = top > 0
    ? `Planned ${journeys.length === 1 ? 'a test case' : `${journeys.length} parts of a test case`} from the pages that match the prompt.`
    : 'No page matched the prompt, so the test case uses the page that was open.';
  return { journeys, summary };
}

/** The check is the change a control made. A control that changes nothing gets a check that fails. */
export function effectsFromChange(before: PageSignal, after: PageSignal, controlName: string): ObservedEffect[] {
  const effects: ObservedEffect[] = [];
  const pressed = Object.keys(after.pressed).find((name) => before.pressed[name] !== undefined && before.pressed[name] !== after.pressed[name]);
  const expanded = Object.keys(after.expanded).find((name) => after.expanded[name] === 'true' && before.expanded[name] !== 'true');
  const heading = after.headings.find((item) => item && !before.headings.includes(item));
  const text = after.texts.find((item) => item && item !== controlName && !before.texts.includes(item) && !before.headings.includes(item));
  if (pressed) effects.push({ kind: 'pressed', name: pressed, value: after.pressed[pressed] });
  else if (expanded) effects.push({ kind: 'expanded', name: expanded });
  else if (before.path !== after.path) effects.push({ kind: 'url-path', path: after.path });
  else if (before.search !== after.search && after.search) effects.push({ kind: 'url-contains', value: after.search.slice(0, 80) });
  else if (after.dialog && after.dialog !== before.dialog) effects.push({ kind: 'dialog-open' });
  else if (heading || text) effects.push({ kind: 'text', text: heading || text || '' });
  else effects.push({ kind: 'unchanged', name: controlName });
  if (effects[0]?.kind !== 'unchanged' && after.closeName && after.closeName !== before.closeName && !/^(close|dismiss)\b/i.test(controlName)) {
    effects.push({ kind: 'close', name: after.closeName });
  }
  return effects;
}

function pageFunctionalityJourneys(page: MapPage, prompt: string): PlannedJourney[] {
  const shared = { url: page.url, path: page.path, label: page.label, prepare: page.prepare };
  const heading = page.headings[0] || page.label;
  const open: PlannedJourney = { ...shared, name: page.label, fill: null, pressEnter: false, click: null, heading };
  const fields = page.fields.filter((field) => isSearchField(field.name)).slice(0, 3);
  const buttons = page.buttons.filter((button) => promptAllows(prompt, button.name) && !isChrome(button.name)).slice(0, AGENT_ACTION_CAP);
  return [
    open,
    ...fields.map((field) => ({ ...shared, name: field.name, fill: field, pressEnter: true, click: null, heading: null })),
    ...buttons.map((button) => ({ ...shared, name: button.name, fill: null, pressEnter: false, click: button.name, heading: null })),
  ];
}

function target(role: string, value: string, by: 'role' | 'placeholder' = 'role'): ElementTarget {
  return { by, role, value, exact: true };
}

function clickBlock(name: string): InteractionBlock {
  return {
    id: '',
    type: 'interaction',
    kind: 'click',
    target: target('button', name),
    value: '',
    timeoutMs: 8_000,
    onFailure: 'continue',
  };
}

function addStep(steps: BuildingBlock[], block: BuildingBlock) {
  steps.push({ ...block, id: `step_${steps.length}` });
}

/** A case the existing Playwright runner can execute. Checks come from the mapped page, not from a guess. */
export function caseFromJourneys(options: {
  startUrl: string;
  accountId: string;
  journeys: PlannedJourney[];
}): Omit<TestCase, 'id' | 'updatedAt'> {
  if (options.journeys.length === 0) throw new Error('No test case could be planned from that prompt.');
  const steps: BuildingBlock[] = [];
  if (options.accountId) {
    addStep(steps, { id: '', type: 'authentication', accountId: options.accountId, session: 'reuse', fallback: 'pause' });
  }
  for (const journey of options.journeys) {
    addStep(steps, {
      id: '',
      type: 'interaction',
      kind: 'navigate',
      target: null,
      value: journey.url,
      timeoutMs: 15_000,
      onFailure: 'continue',
    });
    if (journey.prepare?.action === 'press') {
      addStep(steps, { id: '', type: 'interaction', kind: 'press', target: null, value: journey.prepare.key, timeoutMs: 5_000, onFailure: 'continue' });
    } else if (journey.prepare?.action === 'click') {
      addStep(steps, clickBlock(journey.prepare.name));
    }
    if (journey.fill) {
      const fill: InteractionBlock = {
        id: '',
        type: 'interaction',
        kind: 'fill',
        target: target('textbox', journey.fill.name, journey.fill.targetBy),
        value: 'sightline',
        timeoutMs: 8_000,
        onFailure: 'continue',
      };
      if (!journey.click && journey.visualRegion) fill.region = journey.visualRegion;
      addStep(steps, fill);
    }
    if (journey.pressEnter) {
      addStep(steps, { id: '', type: 'interaction', kind: 'press', target: null, value: 'Enter', timeoutMs: 5_000, onFailure: 'continue' });
    }
    if (journey.hover && journey.click) {
      addStep(steps, { id: '', type: 'interaction', kind: 'hover', target: target('button', journey.click), value: '', timeoutMs: 5_000, onFailure: 'continue' });
    }
    if (journey.click) {
      const click = clickBlock(journey.click);
      if (journey.visualRegion) click.region = journey.visualRegion;
      addStep(steps, click);
    }
    if (journey.effects?.length) {
      for (const effect of journey.effects) addEffect(steps, effect);
      continue;
    }
    const check: ValidationBlock = journey.heading
      ? {
          id: '',
          type: 'validation',
          validation: 'text',
          condition: 'contains',
          target: null,
          key: '',
          value: journey.heading,
          timeoutMs: 8_000,
          onFailure: 'continue',
        }
      : {
          id: '',
          type: 'validation',
          validation: 'url',
          condition: 'path-is',
          target: null,
          key: '',
          value: journey.path,
          timeoutMs: 8_000,
          onFailure: 'continue',
        };
    addStep(steps, check);
  }
  const labels = [...new Set(options.journeys.map((journey) => journey.label))];
  const onePage = labels.length === 1 ? labels[0] : '';
  const manyControls = options.journeys.filter((journey) => journey.click || journey.fill).length > 1;
  return {
    name: onePage ? (manyControls ? `${onePage} functionality` : `${onePage} case`) : `Case on ${new URL(options.startUrl).hostname}`,
    startUrl: options.startUrl,
    expectedOutput: onePage && manyControls ? `Each control on ${onePage} makes the change it made when the page was explored.` : onePage ? `${onePage} matches the prompt.` : 'Each planned part of the prompt matches.',
    startDelayMs: 0,
    steps,
  };
}

function addEffect(steps: BuildingBlock[], effect: ObservedEffect) {
  const check = (partial: Pick<ValidationBlock, 'validation' | 'condition' | 'target' | 'key' | 'value'>) => {
    addStep(steps, { id: '', type: 'validation', timeoutMs: 8_000, onFailure: 'continue', ...partial });
  };
  switch (effect.kind) {
    case 'url-path':
      check({ validation: 'url', condition: 'path-is', target: null, key: '', value: effect.path });
      return;
    case 'url-contains':
      check({ validation: 'url', condition: 'contains', target: null, key: '', value: effect.value });
      return;
    case 'text':
      check({ validation: 'text', condition: 'contains', target: null, key: '', value: effect.text });
      return;
    case 'dialog-open':
      check({ validation: 'app-state', condition: 'dialog-open', target: null, key: '', value: '' });
      return;
    case 'pressed':
      check({ validation: 'app-state', condition: 'attribute-equals', target: target('button', effect.name), key: 'aria-pressed', value: effect.value });
      return;
    case 'expanded':
      check({ validation: 'app-state', condition: 'expanded', target: target('button', effect.name), key: '', value: '' });
      return;
    case 'close':
      addStep(steps, clickBlock(effect.name));
      check({ validation: 'text', condition: 'absent', target: null, key: '', value: effect.name });
      return;
    case 'unchanged':
      check({ validation: 'text', condition: 'contains', target: null, key: '', value: `Visible change from ${effect.name}` });
      return;
  }
}

function playbookKind(block: BuildingBlock): PlaybookKind {
  if (block.type === 'authentication') return 'login';
  if (block.type === 'validation') {
    if (block.validation === 'text') return 'text';
    if (block.validation === 'app-state') return 'app-state';
    if (block.validation === 'element-state') return 'element-state';
    if (block.validation === 'visibility') return 'visibility';
    return 'url';
  }
  if (block.kind === 'navigate' || block.kind === 'fill' || block.kind === 'press' || block.kind === 'click' || block.kind === 'hover') return block.kind;
  return 'click';
}

type TriedStep = { step: BuildingBlock; status: 'passed' | 'failed' };

function sameStep(left: BuildingBlock, right: BuildingBlock) {
  if (left.type !== right.type) return false;
  if (left.type === 'authentication' && right.type === 'authentication') return left.accountId === right.accountId;
  if (left.type === 'interaction' && right.type === 'interaction') {
    return left.kind === right.kind && left.value === right.value && (left.target?.value ?? '') === (right.target?.value ?? '') && (left.target?.role ?? '') === (right.target?.role ?? '');
  }
  if (left.type === 'validation' && right.type === 'validation') {
    return left.validation === right.validation && left.condition === right.condition && left.value === right.value && left.key === right.key;
  }
  return false;
}

function isCloseClick(step: BuildingBlock) {
  return step.type === 'interaction' && step.kind === 'click' && /^(close|dismiss)\b/i.test(step.target?.value ?? '');
}

function isUnchangedCheck(step: BuildingBlock) {
  return step.type === 'validation' && step.value.startsWith('Visible change from ');
}

function snapshotPage(name: string) {
  return name.replace(/ functionality$/, '').replace(/ case$/, '').trim() || 'Page';
}

type SnapshotStep = { type: 'visual'; snapshot: string; scope?: ElementTarget; caption?: string };

function actedControl(steps: BuildingBlock[]): InteractionBlock | undefined {
  const found = [...steps].reverse().find((step) => step.type === 'interaction' && (step.kind === 'click' || step.kind === 'fill') && !isCloseClick(step));
  return found?.type === 'interaction' ? found : undefined;
}

/** A snapshot of a page that changed, placed before that page is closed. Unchanged controls, and changes outside the control's region, are skipped. */
function withSnapshot(steps: BuildingBlock[], page: string): Array<BuildingBlock | SnapshotStep> {
  if (!steps.some((step) => step.type === 'validation' && !isUnchangedCheck(step))) return steps;
  const control = actedControl(steps);
  const controlName = control?.type === 'interaction' ? control.target?.value ?? '' : '';
  if (control && !control.region) return steps;
  const snapshot = (controlName && controlName.toLowerCase() !== page.toLowerCase() ? `${page} — ${controlName}` : page).slice(0, 200);
  const visual: SnapshotStep = {
    type: 'visual',
    snapshot,
    scope: control?.region,
    caption: controlName || undefined,
  };
  const closeAt = steps.findIndex(isCloseClick);
  if (closeAt >= 0) return [...steps.slice(0, closeAt), visual, ...steps.slice(closeAt)];
  return [...steps, visual];
}

function isNavigate(step: BuildingBlock) {
  return step.type === 'interaction' && step.kind === 'navigate';
}

/** Steps before the first page open stay on the trunk. Each later page open starts a branch. */
function splitBranches(items: TriedStep[]) {
  const head: TriedStep[] = [];
  const branches: TriedStep[][] = [];
  let current: TriedStep[] | null = null;
  for (const item of items) {
    if (isNavigate(item.step)) {
      if (current) branches.push(current);
      current = [item];
    } else if (current) current.push(item);
    else head.push(item);
  }
  if (current) branches.push(current);
  return { head, branches };
}

function sharedPrefixLength(branches: TriedStep[][]) {
  if (branches.length < 2) return 0;
  let count = 0;
  const first = branches[0];
  while (count < first.length && branches.every((branch) => branch[count] && sameStep(branch[count].step, first[count].step))) count += 1;
  return count;
}

/** The playbook is the test case Playwright ran, including steps that failed. Shared steps are one block; each difference is a branch. */
export function playbookFromCase(
  testCase: Omit<TestCase, 'id' | 'updatedAt'>,
  result: Pick<CaseResult, 'steps'>,
): Omit<Playbook, 'id' | 'updatedAt'> | null {
  const logs = result.steps.slice(1);
  const tried: TriedStep[] = [];
  testCase.steps.forEach((step, index) => {
    if (step.type === 'use') return;
    const status = logs[index]?.status;
    if (status === 'passed' || status === 'failed') tried.push({ step, status });
  });
  if (!tried.some((item) => item.step.type === 'validation')) return null;
  const nodes: PlaybookNode[] = [];
  const edges: PlaybookEdge[] = [];
  const append = (steps: Array<BuildingBlock | SnapshotStep>, previous: string | null) => {
    let prev = previous;
    let first: string | null = null;
    for (const step of steps) {
      const id = nodeId(nodes.length);
      const node = step.type === 'visual'
        ? createPlaybookNode('visual', id, { x: 0, y: 0 })
        : createPlaybookNode(playbookKind(step), id, { x: 0, y: 0 });
      if (step.type === 'visual') {
        node.name = `Snapshot “${step.snapshot}”`;
        if (node.block.type === 'visual') {
          node.block = { ...node.block, snapshot: step.snapshot, scope: step.scope, caption: step.caption };
        }
      } else if (step.type === 'interaction') {
        const { region, ...rest } = step;
        node.name = describeBlock(rest);
        node.block = { ...rest, id };
      } else {
        node.name = step.type === 'authentication' ? 'Login' : describeBlock(step);
        node.block = { ...step, id } as PlaybookNode['block'];
      }
      nodes.push(node);
      if (!first) first = id;
      if (prev) edge(edges, prev, id);
      prev = id;
    }
    return { first, last: prev };
  };

  const { head, branches } = splitBranches(tried);
  const prefix = sharedPrefixLength(branches);
  const trunk = append(head.map((item) => item.step), null);
  let fork = trunk.last;
  if (prefix > 0) fork = append(branches[0].slice(0, prefix).map((item) => item.step), fork).last;
  const page = snapshotPage(testCase.name);
  const tails = prefix > 0 ? branches.map((branch) => branch.slice(prefix)) : branches;
  if (!fork && tails.length > 1) {
    const first = append(withSnapshot(tails[0].map((item) => item.step), page), null);
    fork = first.first;
    for (const tail of tails.slice(1)) append(withSnapshot(tail.map((item) => item.step), page), fork);
  } else {
    for (const tail of tails) append(withSnapshot(tail.map((item) => item.step), page), fork);
  }

  const positions = arrangedPositions({ nodes, edges });
  for (const node of nodes) node.position = positions[node.id] ?? node.position;
  return {
    name: / case$/.test(testCase.name) ? testCase.name.replace(/ case$/, ' playbook') : `${testCase.name} playbook`,
    description: `Created from the test case “${testCase.name}” after Playwright ran it. Failed steps are kept, shared steps branch to each control, and a visual snapshot of the changed region follows each change.`,
    version: 1,
    executionMode: 'sequential',
    startUrl: testCase.startUrl,
    expectedOutput: testCase.expectedOutput,
    startDelayMs: 0,
    nodes,
    edges,
  };
}

function edge(edges: PlaybookEdge[], source: string, target: string) {
  edges.push({ id: `edge_${edges.length.toString(36).padStart(4, '0')}`, source, target });
}

function nodeId(index: number) {
  return `node_${index.toString(36).padStart(4, '0')}`;
}

/**
 * Login, when an account is chosen, then one branch per journey that changed the page.
 * The check is the outcome the run recorded.
 */
export function compileJourneyPlaybook(options: {
  startUrl: string;
  accountId: string;
  prompt: string;
  journeys: JourneyTrace[];
}): Omit<Playbook, 'id' | 'updatedAt'> {
  if (options.journeys.length === 0) throw new Error('No journey changed the page in a way a check can confirm.');
  const host = new URL(options.startUrl).hostname;
  const nodes: PlaybookNode[] = [];
  const edges: PlaybookEdge[] = [];
  let index = 0;
  let rootId = '';
  if (options.accountId) {
    const login = createPlaybookNode('login', nodeId(index), { x: 0, y: 80 });
    index += 1;
    login.name = 'Login';
    if (login.block.type === 'authentication') {
      login.block = { ...login.block, accountId: options.accountId, session: 'reuse', fallback: 'pause' };
    }
    nodes.push(login);
    rootId = login.id;
  }
  let firstOpen = '';

  options.journeys.forEach((journey, journeyIndex) => {
    const y = 80 + journeyIndex * 160;
    const openX = rootId ? 280 : 80;
    const openId = nodeId(index);
    index += 1;
    const open = createPlaybookNode('navigate', openId, { x: openX, y });
    open.name = `Open ${journey.label}`;
    if (open.block.type === 'interaction') {
      open.block = { ...open.block, value: journey.url, timeoutMs: 15_000, onFailure: 'continue' };
    }
    nodes.push(open);
    let previous = openId;
    let x = openX + 280;

    const chain: PlaybookNode[] = [];
    if (journey.prepare?.action === 'press') {
      const press = createPlaybookNode('press', nodeId(index), { x, y });
      index += 1;
      press.name = 'Close the dialog';
      if (press.block.type === 'interaction') press.block = { ...press.block, value: journey.prepare.key, target: null, timeoutMs: 5_000, onFailure: 'continue' };
      chain.push(press);
    } else if (journey.prepare?.action === 'click') {
      const close = createPlaybookNode('click', nodeId(index), { x, y });
      index += 1;
      close.name = /^close$/i.test(journey.prepare.name) ? 'Close the dialog' : `Close ${journey.prepare.name}`;
      if (close.block.type === 'interaction') {
        close.block = { ...close.block, target: { by: 'role', role: 'button', value: journey.prepare.name, exact: true }, timeoutMs: 5_000, onFailure: 'continue' };
      }
      chain.push(close);
    }
    for (const action of journey.actions) {
      x += 220;
      if (action.action === 'fill') {
        const fill = createPlaybookNode('fill', nodeId(index), { x, y });
        index += 1;
        fill.name = `Type into ${action.name}`;
        if (fill.block.type === 'interaction') {
          fill.block = { ...fill.block, value: 'sightline', target: { by: action.targetBy, role: 'textbox', value: action.name, exact: true }, timeoutMs: 8_000, onFailure: 'continue' };
        }
        chain.push(fill);
      } else if (action.action === 'press') {
        const press = createPlaybookNode('press', nodeId(index), { x, y });
        index += 1;
        press.name = 'Press Enter';
        if (press.block.type === 'interaction') press.block = { ...press.block, value: 'Enter', target: null, timeoutMs: 5_000, onFailure: 'continue' };
        chain.push(press);
      } else {
        const click = createPlaybookNode('click', nodeId(index), { x, y });
        index += 1;
        click.name = `Click ${action.name}`;
        if (click.block.type === 'interaction') {
          click.block = { ...click.block, target: { by: 'role', role: 'button', value: action.name, exact: true }, timeoutMs: 8_000, onFailure: 'continue' };
        }
        chain.push(click);
      }
    }
    x += 220;
    const outcome = journey.outcome;
    const checkKind = outcome.kind === 'dialog' ? 'app-state' : outcome.kind === 'text' ? 'text' : 'url';
    const check = createPlaybookNode(checkKind, nodeId(index), { x, y });
    index += 1;
    if (check.block.type === 'validation') {
      if (outcome.kind === 'url-path') {
        check.name = `URL is ${outcome.path}`;
        check.block = { ...check.block, condition: 'path-is', value: outcome.path, target: null, timeoutMs: 8_000, onFailure: 'continue' };
      } else if (outcome.kind === 'url-contains') {
        check.name = `URL contains ${outcome.value}`;
        check.block = { ...check.block, condition: 'contains', value: outcome.value, target: null, timeoutMs: 8_000, onFailure: 'continue' };
      } else if (outcome.kind === 'dialog') {
        check.name = 'Dialog opens';
        check.block = { ...check.block, condition: 'dialog-open', value: '', target: null, timeoutMs: 8_000, onFailure: 'continue' };
      } else {
        check.name = `Text “${outcome.text}” appears`;
        check.block = { ...check.block, condition: 'contains', value: outcome.text, target: null, timeoutMs: 8_000, onFailure: 'continue' };
      }
    }
    chain.push(check);
    nodes.push(...chain);
    for (const step of chain) {
      edge(edges, previous, step.id);
      previous = step.id;
    }
    if (rootId) edge(edges, rootId, openId);
    else if (!firstOpen) firstOpen = openId;
    else edge(edges, firstOpen, openId);
  });

  const single = options.journeys.length === 1 ? options.journeys[0] : null;
  return {
    name: single ? `${single.label} journey` : `Journeys on ${host}`,
    description: `Built from the prompt “${options.prompt.slice(0, 180)}”. Checks are what the run observed.`,
    version: 1,
    executionMode: 'sequential',
    startUrl: options.startUrl,
    expectedOutput: single
      ? `${single.label} ends the way it did when the prompt was run.`
      : `Each journey on ${host} ends the way it did when the prompt was run.`,
    startDelayMs: 0,
    nodes,
    edges,
  };
}
