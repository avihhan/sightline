import {
  DEFAULT_INTERACTION_TIMEOUT,
  DEFAULT_VALIDATION_TIMEOUT,
  INTERACTIONS,
  MAX_DELAY_MS,
  ROLES,
  VALIDATION_TYPES,
  describeBlock,
  formatDelay,
} from './blocks.ts';
import { arrangedPositions, createPlaybookNode, normalizeRoute, type Playbook, type PlaybookBlock, type PlaybookEdge, type PlaybookKind, type PlaybookNode } from './playbooks.ts';
import type { AuthBlock, ElementTarget, FailureMode, InteractionBlock, InteractionKind, TargetBy, ValidationBlock, ValidationType } from './types.ts';

export type AgentIssue = { path?: string; message: string };

export type AgentAccountRef = { id: string; name: string };

export type CompiledAgentPlaybook = {
  playbook: Omit<Playbook, 'id' | 'updatedAt'> | null;
  issues: AgentIssue[];
  outline: string[];
};

const TARGET_KEYS = ['text', 'label', 'placeholder', 'testid', 'css'] as const;
const MAX_TIMEOUT_MS = 120_000;

type Scope = 'trunk' | 'branch';
type Raw = Record<string, unknown>;
type CompiledStep = { kind: PlaybookKind; block: PlaybookBlock; label: string };
type CompiledBranch = { name: string; steps: CompiledStep[] };

function issue(path: string, detail: string): AgentIssue {
  return { path, message: `${path}: ${detail}` };
}

function record(value: unknown): Raw | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Raw;
}

function httpUrl(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return url;
  } catch {
    return null;
  }
}

function matchAccount(accounts: AgentAccountRef[], ref: string) {
  const trimmed = ref.trim();
  const lower = trimmed.toLowerCase();
  return (
    accounts.find((account) => account.id === trimmed) ??
    accounts.find((account) => account.name.toLowerCase() === lower) ??
    accounts.find((account) => account.id.toLowerCase() === lower) ??
    null
  );
}

function nodeId(index: number) {
  return `node_${index.toString(36).padStart(4, '0')}`;
}

function link(edges: PlaybookEdge[], source: string, target: string) {
  edges.push({ id: `edge_${edges.length.toString(36).padStart(4, '0')}`, source, target });
}

function readTimeout(raw: unknown, path: string, fallback: number, issues: AgentIssue[]) {
  if (raw == null) return fallback;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) {
    issues.push(issue(path, 'timeoutMs must be a positive number.'));
    return fallback;
  }
  // shortcut: timeouts above 2 minutes are clamped, raise this if a step needs longer
  return Math.min(Math.round(raw), MAX_TIMEOUT_MS);
}

function readDelay(raw: unknown, path: string, issues: AgentIssue[]) {
  if (raw == null) return undefined;
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) {
    issues.push(issue(path, 'delayMs must be zero or a positive number of milliseconds.'));
    return undefined;
  }
  if (raw === 0) return undefined;
  // shortcut: delays above 5 minutes are clamped, raise MAX_DELAY_MS if a pause must be longer
  return Math.min(Math.round(raw), MAX_DELAY_MS);
}

function readFailure(raw: unknown, path: string, fallback: FailureMode, issues: AgentIssue[]): FailureMode {
  if (raw == null) return fallback;
  if (raw === 'stop' || raw === 'continue') return raw;
  issues.push(issue(path, 'onFailure must be "stop" or "continue".'));
  return fallback;
}

function readText(raw: unknown, path: string, field: string, issues: AgentIssue[]) {
  if (raw == null) return '';
  if (typeof raw !== 'string') {
    issues.push(issue(path, `${field} must be a string.`));
    return '';
  }
  return raw;
}

function readTarget(raw: unknown, path: string, issues: AgentIssue[]): { target: ElementTarget | null; malformed: boolean } {
  if (raw == null) return { target: null, malformed: false };
  const body = record(raw);
  if (!body) {
    issues.push(issue(path, 'target must be an object such as {"role":"button","name":"Save"}.'));
    return { target: null, malformed: true };
  }
  const shorthand = TARGET_KEYS.filter((key) => key in body && body[key] != null && body[key] !== '');
  const hasRole = 'role' in body && body.role != null && body.role !== '';
  if (hasRole && shorthand.length > 0) {
    issues.push(issue(path, 'target uses role or one shorthand (text, label, placeholder, testid, css), not both.'));
    return { target: null, malformed: true };
  }
  if (hasRole) {
    const role = typeof body.role === 'string' ? body.role.trim() : '';
    if (!role || !(ROLES as readonly string[]).includes(role)) {
      issues.push(issue(path, `unknown role "${String(body.role)}"; allowed: ${ROLES.join(', ')}`));
      return { target: null, malformed: true };
    }
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name) {
      issues.push(issue(path, 'a role target needs a name.'));
      return { target: null, malformed: true };
    }
    return { target: { by: 'role', role, value: name, exact: body.exact !== false }, malformed: false };
  }
  if (shorthand.length !== 1) {
    issues.push(issue(path, 'target needs {"role":"...","name":"..."} or one of text, label, placeholder, testid, or css.'));
    return { target: null, malformed: true };
  }
  const by = shorthand[0] as TargetBy;
  const value = body[by];
  if (typeof value !== 'string' || !value.trim()) {
    issues.push(issue(path, `target ${by} must be a non-empty string.`));
    return { target: null, malformed: true };
  }
  return { target: { by, role: 'generic', value: value.trim(), exact: true }, malformed: false };
}

function applyTarget(
  path: string,
  need: 'required' | 'optional' | 'none',
  raw: unknown,
  label: string,
  issues: AgentIssue[],
) {
  if (need === 'none') {
    if (raw != null) issues.push(issue(path, `${label} does not take a target.`));
    return null;
  }
  const read = readTarget(raw, path, issues);
  if (need === 'required' && !read.target && !read.malformed) issues.push(issue(path, `${label} needs a target.`));
  return read.target;
}

function compileStep(raw: unknown, path: string, scope: Scope, issues: AgentIssue[]): CompiledStep | null {
  const body = record(raw);
  if (!body) {
    issues.push(issue(path, 'a step must be an object.'));
    return null;
  }
  const present = (['do', 'check', 'wait', 'visual'] as const).filter((key) => key in body);
  if (present.length !== 1) {
    issues.push(issue(path, 'a step needs exactly one of do, check, wait, or visual.'));
    return null;
  }
  const before = issues.length;
  const failure = readFailure(body.onFailure, path, scope === 'branch' ? 'continue' : 'stop', issues);
  const delayMs = readDelay(body.delayMs, path, issues);
  const kind = present[0];

  if (kind === 'wait') {
    const ms = body.wait;
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) {
      issues.push(issue(path, 'wait must be a positive number of milliseconds.'));
      return null;
    }
    // shortcut: waits above 5 minutes are clamped, raise MAX_DELAY_MS if a pause must be longer
    const delay = Math.min(Math.round(ms), MAX_DELAY_MS);
    if (issues.length > before) return null;
    return { kind: 'wait', block: { id: '', type: 'wait', delayMs: delay }, label: `Wait ${formatDelay(delay)}` };
  }

  if (kind === 'visual') {
    const snapshot = typeof body.visual === 'string' ? body.visual.trim().slice(0, 200) : '';
    if (!snapshot) {
      issues.push(issue(path, 'visual needs a snapshot name.'));
      return null;
    }
    const caption = readText(body.caption, path, 'caption', issues).trim().slice(0, 80);
    const scopeTarget = applyTarget(path, 'optional', body.target, 'visual', issues);
    if (issues.length > before) return null;
    const block: PlaybookBlock = {
      id: '',
      type: 'visual',
      snapshot,
      delayMs,
      scope: scopeTarget ?? undefined,
      caption: caption || undefined,
    };
    return { kind: 'visual', block, label: caption ? `Snapshot “${snapshot}” of ${caption}` : `Snapshot “${snapshot}”` };
  }

  if (kind === 'do') {
    const name = typeof body.do === 'string' ? body.do : '';
    if (!Object.hasOwn(INTERACTIONS, name)) {
      issues.push(issue(path, `unknown action "${String(body.do)}"; allowed: ${Object.keys(INTERACTIONS).join(', ')}`));
      return null;
    }
    const action = name as InteractionKind;
    const spec = INTERACTIONS[action];
    const value = readText(body.value, path, 'value', issues);
    const target = applyTarget(path, spec.target, body.target, action, issues);
    if (spec.valueLabel && !spec.valueOptional && !value.trim()) {
      issues.push(issue(path, `needs ${spec.valueLabel.toLowerCase()}.`));
    }
    if (action === 'save-text' && value.trim() && !/^[A-Za-z_]\w*$/.test(value.trim())) {
      issues.push(issue(path, 'value must be a variable name made of letters, numbers, and underscores.'));
    }
    const timeoutMs = readTimeout(body.timeoutMs, path, DEFAULT_INTERACTION_TIMEOUT, issues);
    if (issues.length > before) return null;
    const block: InteractionBlock = {
      id: '',
      type: 'interaction',
      kind: action,
      target: spec.target === 'none' ? null : target,
      value,
      timeoutMs,
      onFailure: failure,
      delayMs,
    };
    return { kind: action, block, label: describeBlock(block) };
  }

  const checkName = typeof body.check === 'string' ? body.check : '';
  if (!Object.hasOwn(VALIDATION_TYPES, checkName)) {
    issues.push(issue(path, `unknown check "${String(body.check)}"; allowed: ${Object.keys(VALIDATION_TYPES).join(', ')}`));
    return null;
  }
  const check = checkName as ValidationType;
  const spec = VALIDATION_TYPES[check];
  const condition = spec.conditions.find((item) => item.value === body.condition);
  if (!condition) {
    const allowed = spec.conditions.map((item) => item.value).join(', ');
    issues.push(issue(path, `unknown condition "${String(body.condition)}" for ${check}; allowed: ${allowed}`));
    return null;
  }
  const value = readText(body.value, path, 'value', issues);
  const key = readText(body.key, path, 'key', issues);
  const target = applyTarget(path, condition.target, body.target, `${check} ${condition.value}`, issues);
  if (condition.valueLabel && !value.trim()) issues.push(issue(path, `needs ${condition.valueLabel.toLowerCase()}.`));
  if (condition.keyLabel && !key.trim()) issues.push(issue(path, `needs ${condition.keyLabel.toLowerCase()}.`));
  const timeoutMs = readTimeout(body.timeoutMs, path, DEFAULT_VALIDATION_TIMEOUT, issues);
  if (issues.length > before) return null;
  const block: ValidationBlock = {
    id: '',
    type: 'validation',
    validation: check,
    condition: condition.value,
    target: condition.target === 'none' ? null : target,
    key,
    value,
    timeoutMs,
    onFailure: failure,
    delayMs,
  };
  return { kind: check, block, label: describeBlock(block) };
}

function compileList(items: unknown[], base: string, scope: Scope, issues: AgentIssue[]) {
  const steps: CompiledStep[] = [];
  const labels: string[] = [];
  items.forEach((item, index) => {
    const step = compileStep(item, `${base}[${index}]`, scope, issues);
    if (!step) return;
    steps.push(step);
    labels.push(step.label);
  });
  return { steps, labels };
}

function writtenBy(agent: string | undefined, prompt: string | undefined, user: string) {
  const who = agent?.trim().slice(0, 80) || 'an agent';
  const asked = prompt?.trim().slice(0, 400);
  const lead = asked ? `Created by ${who} from the prompt "${asked}".` : `Created by ${who}.`;
  const extra = user.trim().slice(0, 2_000);
  return extra ? `${lead} ${extra}` : lead;
}

function addChain(
  nodes: PlaybookNode[],
  edges: PlaybookEdge[],
  steps: CompiledStep[],
  previous: string | null,
  branchName: string | null,
) {
  let prev = previous;
  let first: string | null = null;
  for (const [index, step] of steps.entries()) {
    const id = nodeId(nodes.length);
    const node = createPlaybookNode(step.kind, id, { x: 0, y: 0 });
    node.block = { ...step.block, id };
    node.name = branchName && index === 0 ? `${branchName}: ${step.label}` : step.label;
    nodes.push(node);
    if (!first) first = id;
    if (prev) link(edges, prev, id);
    prev = id;
  }
  return { first, last: prev };
}

/**
 * Turns the compact agent JSON into a playbook graph.
 * Login, then the trunk, then each branch from that fork.
 * With no login and no trunk, the first branch's first block is the fork.
 */
export function compileAgentPlaybook(
  input: unknown,
  options: { accounts: AgentAccountRef[]; agent?: string; prompt?: string },
): CompiledAgentPlaybook {
  const body = record(input);
  if (!body) return { playbook: null, issues: [{ message: 'Playbook must be a JSON object.' }], outline: [] };

  const issues: AgentIssue[] = [];
  const outline: string[] = [];
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const startUrl = typeof body.startUrl === 'string' ? body.startUrl.trim() : '';
  const expectedOutput = typeof body.expectedOutput === 'string' ? body.expectedOutput.trim() : '';
  const description = typeof body.description === 'string' ? body.description : '';
  if (!name) issues.push(issue('name', 'Give the playbook a name.'));
  if (!httpUrl(startUrl)) issues.push(issue('startUrl', 'The start address must be a full URL, including https://.'));
  if (!expectedOutput) issues.push(issue('expectedOutput', 'Describe what this playbook should confirm.'));

  let account: AgentAccountRef | null = null;
  if (body.account != null && body.account !== '') {
    if (typeof body.account !== 'string') {
      issues.push(issue('account', 'account must be an existing account name or id.'));
    } else {
      account = matchAccount(options.accounts, body.account);
      if (!account) {
        const names = options.accounts.map((item) => item.name);
        const available = names.length ? names.join(', ') : 'none';
        issues.push(issue('account', `unknown account "${body.account.trim()}". Available accounts: ${available}.`));
      }
    }
  }
  if (account) outline.push(`Login as ${account.name}`);

  const routes: string[] = [];
  if (body.routes != null) {
    if (!Array.isArray(body.routes) || body.routes.some((item) => typeof item !== 'string')) {
      issues.push(issue('routes', 'routes must be an array of paths, such as / or /#skills.'));
    } else {
      body.routes.forEach((item, index) => {
        const route = normalizeRoute(item);
        if (!route) issues.push(issue(`routes[${index}]`, 'a route must be a path, such as / or /#skills.'));
        else if (!routes.includes(route)) routes.push(route);
      });
    }
  }
  if (routes.length) outline.push(`Routes: ${routes.join(', ')}`);

  if ('trunk' in body && !Array.isArray(body.trunk)) issues.push(issue('trunk', 'trunk must be an array of steps.'));
  if ('branches' in body && !Array.isArray(body.branches)) issues.push(issue('branches', 'branches must be an array.'));
  const trunkRaw = Array.isArray(body.trunk) ? body.trunk : [];
  const branchRaw = Array.isArray(body.branches) ? body.branches : [];
  const trunk = compileList(trunkRaw, 'trunk', 'trunk', issues);
  if (trunk.labels.length) outline.push(`Trunk: ${trunk.labels.join(' -> ')}`);

  const branches: CompiledBranch[] = [];
  branchRaw.forEach((item, index) => {
    const path = `branches[${index}]`;
    const branch = record(item);
    if (!branch) {
      issues.push(issue(path, 'a branch must be an object with a name and steps.'));
      return;
    }
    const branchName = typeof branch.name === 'string' ? branch.name.trim().slice(0, 80) : '';
    if (!branchName) issues.push(issue(`${path}.name`, 'a branch needs a name.'));
    if (!Array.isArray(branch.steps)) {
      issues.push(issue(`${path}.steps`, 'steps must be an array.'));
      return;
    }
    if (branch.steps.length === 0) issues.push(issue(`${path}.steps`, 'a branch needs at least one step.'));
    const compiled = compileList(branch.steps, `${path}.steps`, 'branch', issues);
    if (branchName && compiled.labels.length) outline.push(`Branch ${branchName}: ${compiled.labels.join(' -> ')}`);
    if (branchName) branches.push({ name: branchName, steps: compiled.steps });
  });

  const stepCount = trunkRaw.length + branchRaw.reduce((sum, item) => {
    const branch = record(item);
    return sum + (branch && Array.isArray(branch.steps) ? branch.steps.length : 0);
  }, 0);
  if (stepCount === 0) issues.push(issue('branches', 'Add at least one branch or trunk step.'));
  if (issues.length || !name || !httpUrl(startUrl) || !expectedOutput) {
    return { playbook: null, issues, outline };
  }

  const nodes: PlaybookNode[] = [];
  const edges: PlaybookEdge[] = [];
  let fork: string | null = null;
  if (account) {
    const id = nodeId(nodes.length);
    const block: AuthBlock = { id, type: 'authentication', accountId: account.id, session: 'reuse', fallback: 'pause' };
    const login = createPlaybookNode('login', id, { x: 0, y: 0 });
    login.block = block;
    login.name = describeBlock(block, account.name);
    nodes.push(login);
    fork = id;
  }
  if (trunk.steps.length) fork = addChain(nodes, edges, trunk.steps, fork, null).last;
  if (!fork && branches.length > 1) {
    const first = addChain(nodes, edges, branches[0].steps, null, branches[0].name);
    fork = first.first;
    for (const branch of branches.slice(1)) addChain(nodes, edges, branch.steps, fork, branch.name);
  } else {
    for (const branch of branches) addChain(nodes, edges, branch.steps, fork, branch.name);
  }

  const positions = arrangedPositions({ nodes, edges });
  for (const node of nodes) node.position = positions[node.id] ?? node.position;
  return {
    playbook: {
      name,
      description: writtenBy(options.agent, options.prompt, description),
      version: 1,
      executionMode: 'sequential',
      startUrl,
      routes,
      expectedOutput,
      startDelayMs: 0,
      nodes,
      edges,
    },
    issues,
    outline,
  };
}

export const AGENT_PLAYBOOK_FORMAT = {
  description:
    'Compact JSON playbook. account is an existing account name or id; Sightline adds Login (session reuse, pause if sign-in needs a person) and does not create accounts. routes is an optional list of paths this playbook covers, such as / or /#skills. trunk steps run once after login. Each branch then runs from that fork, in order. A step is do (interaction), check (validation), wait (milliseconds), or visual (Percy snapshot name). Targets are {"role","name","exact?"} (exact defaults true) or one of {"text"}, {"label"}, {"placeholder"}, {"testid"}, {"css"}. onFailure defaults to stop on the trunk and continue inside a branch.',
  example: {
    name: 'Main routes',
    startUrl: 'https://app.example.com',
    expectedOutput: 'Every main route loads',
    account: 'Staging admin',
    description: 'optional',
    trunk: [],
    branches: [
      {
        name: 'Pricing',
        steps: [
          { do: 'navigate', value: '/pricing' },
          { check: 'url', condition: 'path-is', value: '/pricing' },
          { check: 'visibility', condition: 'visible', target: { role: 'heading', name: 'Plans' } },
        ],
      },
    ],
  },
};

function assertCompiler() {
  const bad = compileAgentPlaybook(
    {
      name: 'Main routes',
      startUrl: 'https://app.example.com',
      expectedOutput: 'Every main route loads',
      branches: [{ name: 'Pricing', steps: [{ check: 'url', condition: 'path-iz', value: '/pricing' }] }],
    },
    { accounts: [] },
  );
  const expected = 'branches[0].steps[0]: unknown condition "path-iz" for url; allowed: contains, path-is, equals, matches, not-contains';
  if (bad.playbook || !bad.issues.some((item) => item.message === expected)) {
    throw new Error('Agent playbook compiler rejected the condition check.');
  }
  const accounts = [{ id: 'acct_1', name: 'Staging admin' }];
  const good = compileAgentPlaybook(
    {
      ...AGENT_PLAYBOOK_FORMAT.example,
      trunk: [{ do: 'navigate', value: '/home' }],
      branches: [
        { name: 'Pricing', steps: [{ do: 'navigate', value: '/pricing' }, { check: 'url', condition: 'path-is', value: '/pricing' }] },
        { name: 'Docs', steps: [{ check: 'text', condition: 'contains', value: 'Docs' }] },
      ],
    },
    { accounts, agent: 'Cursor', prompt: 'routes' },
  );
  const login = good.playbook?.nodes[0];
  const trunkNode = good.playbook?.nodes[1];
  const forkEdges = good.playbook?.edges.filter((edge) => edge.source === trunkNode?.id) ?? [];
  if (!good.playbook || good.issues.length || login?.block.type !== 'authentication' || trunkNode?.block.type !== 'interaction') {
    throw new Error('Agent playbook compiler did not build login and trunk.');
  }
  if (trunkNode.block.type === 'interaction' && trunkNode.block.onFailure !== 'stop') {
    throw new Error('Trunk steps must stop on failure unless told otherwise.');
  }
  const priced = good.playbook.nodes.find((node) => node.name.startsWith('Pricing:'));
  if (!priced || priced.block.type !== 'interaction' || priced.block.onFailure !== 'continue' || forkEdges.length !== 2) {
    throw new Error('Branches must fork from the trunk and continue on failure.');
  }
  if (good.outline[0] !== 'Login as Staging admin' || !good.outline.some((line) => line.startsWith('Branch Pricing:'))) {
    throw new Error('Agent playbook outline is missing login or the branch.');
  }
  if (!good.playbook.description.startsWith('Created by Cursor from the prompt "routes".')) {
    throw new Error('Agent playbook description was not written.');
  }
  const routed = compileAgentPlaybook(
    {
      name: 'Skills',
      startUrl: 'https://tushar25.com/',
      expectedOutput: 'The skills section is on the page',
      routes: ['#skills', '/#skills'],
      branches: [{ name: 'Skills', steps: [{ do: 'navigate', value: '/#skills' }] }],
    },
    { accounts: [] },
  );
  if (routed.issues.length || routed.playbook?.routes?.join(',') !== '/#skills') {
    throw new Error('Agent playbook routes were not kept as paths.');
  }
}

assertCompiler();
