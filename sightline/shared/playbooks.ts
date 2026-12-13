import {
  conditionSpec,
  describeBlock,
  emptyTarget,
  formatDelay,
  inputsNeeded,
  newAuth,
  newInteraction,
  newValidation,
  MAX_DELAY_MS,
} from './blocks.ts';
import type { AuthBlock, BuildingBlock, ElementTarget, InteractionBlock, InteractionKind, LibraryBlock, ValidationBlock, ValidationType } from './types.ts';

/** A pause. The runner waits, then continues. It does not talk to the page. */
export type WaitBlock = {
  id: string;
  type: 'wait';
  delayMs: number;
};

/** A sequence saved on the Blocks page. The runner plays its steps in order. */
export type SavedBlock = {
  id: string;
  type: 'saved';
  libraryId: string;
  inputs: Record<string, string>;
  delayMs?: number;
};

/** A Percy snapshot. A scope compares that element; without one, Percy compares the page. */
export type VisualBlock = {
  id: string;
  type: 'visual';
  snapshot: string;
  delayMs?: number;
  /** Element Percy compares. The report outlines this same element. */
  scope?: ElementTarget;
  /** Control name drawn on the outlined screenshot. */
  caption?: string;
};

export type PlaybookBlock = BuildingBlock | WaitBlock | SavedBlock | VisualBlock;

export type PlaybookKind =
  | 'login'
  | 'navigate'
  | 'click'
  | 'fill'
  | 'select'
  | 'check'
  | 'uncheck'
  | 'hover'
  | 'press'
  | 'save-text'
  | 'wait'
  | 'visibility'
  | 'url'
  | 'text'
  | 'app-state'
  | 'element-state'
  | 'visual'
  | 'saved';

export type PlaybookNode = {
  id: string;
  kind: PlaybookKind;
  name: string;
  position: { x: number; y: number };
  block: PlaybookBlock;
};

export type PlaybookEdge = {
  id: string;
  source: string;
  target: string;
};

export type Playbook = {
  id: string;
  name: string;
  description: string;
  version: 1;
  /** Branches run one after another, in depth-first connection order, on one page. */
  executionMode: 'sequential';
  startUrl: string;
  /** Paths this playbook covers, such as `/` or `/#skills`. Empty means CI does not select it. */
  routes?: string[];
  expectedOutput: string;
  /** Wait this long after the start page opens, before the first block. */
  startDelayMs?: number;
  nodes: PlaybookNode[];
  edges: PlaybookEdge[];
  updatedAt: string;
};

export type PlaybookNodeStatus =
  | 'not-started'
  | 'waiting'
  | 'running'
  | 'passed'
  | 'failed'
  | 'skipped'
  | 'cancelled'
  | 'not-compared';

export type PlaybookNodeResult = {
  nodeId: string;
  status: PlaybookNodeStatus;
  startedAt?: string;
  finishedAt?: string;
  durationMs?: number;
  message?: string;
  error?: string;
  startScreenshot?: string;
  endScreenshot?: string;
};

export type PlaybookRun = {
  id: string;
  playbookId: string;
  playbookName: string;
  startedAt: string;
  finishedAt?: string;
  status: 'running' | 'passed' | 'failed' | 'cancelled';
  nodes: PlaybookNodeResult[];
  /** Percy build page. The visual diff stays in Percy. */
  percyUrl?: string;
};

export type PlaybookIssue = {
  nodeId?: string;
  message: string;
};

export type CatalogItem = {
  kind: PlaybookKind;
  name: string;
  description: string;
};

export type CatalogGroup = {
  category: string;
  items: CatalogItem[];
};

/** Blocks the runner can execute today. Kinds without a runner are not listed. */
export const PLAYBOOK_CATALOG: CatalogGroup[] = [
  {
    category: 'Authentication',
    items: [
      { kind: 'login', name: 'Login', description: 'Sign in with a saved test account and keep the session.' },
    ],
  },
  {
    category: 'Navigation',
    items: [{ kind: 'navigate', name: 'Navigate to URL', description: 'Open an address or a path on the current site.' }],
  },
  {
    category: 'Interactions',
    items: [
      { kind: 'click', name: 'Click', description: 'Click a button, link, or other element.' },
      { kind: 'fill', name: 'Input', description: 'Type into a field. Use {{name}} for a remembered value.' },
      { kind: 'select', name: 'Select', description: 'Choose an option in a dropdown.' },
      { kind: 'hover', name: 'Hover', description: 'Move the pointer over an element.' },
      { kind: 'check', name: 'Check', description: 'Tick a checkbox or radio button.' },
      { kind: 'uncheck', name: 'Uncheck', description: 'Clear a checkbox.' },
      { kind: 'press', name: 'Press a key', description: 'Press a key, such as Enter, in a field or on the page.' },
      { kind: 'save-text', name: 'Remember text', description: 'Read an element and keep its text for a later block.' },
      { kind: 'wait', name: 'Wait', description: 'Pause before the next block. Use this when the page needs time to settle.' },
    ],
  },
  {
    category: 'Validation',
    items: [
      { kind: 'visibility', name: 'Element visibility', description: 'Check that an element is visible or gone.' },
      { kind: 'url', name: 'URL validation', description: 'Check the address the browser is on.' },
      { kind: 'text', name: 'Text validation', description: 'Check that text is present or absent.' },
      { kind: 'app-state', name: 'Application state', description: 'Check a menu, dialog, spinner, attribute, or stored value.' },
      { kind: 'element-state', name: 'Element state', description: 'Check that an element is enabled, checked, focused, or holds a value.' },
      { kind: 'visual', name: 'Visual validation', description: 'Send the current page to Percy and compare it with the approved snapshot of this name.' },
    ],
  },
];

const CATALOG_ITEMS = PLAYBOOK_CATALOG.flatMap((group) => group.items);
const KINDS = new Set<PlaybookKind>([...CATALOG_ITEMS.map((item) => item.kind), 'saved']);

export function catalogItem(kind: PlaybookKind): CatalogItem {
  if (kind === 'saved') {
    return { kind: 'saved', name: 'Saved block', description: 'Run a sequence from the Blocks page.' };
  }
  return CATALOG_ITEMS.find((item) => item.kind === kind) ?? CATALOG_ITEMS[0];
}

export function isPlaybookKind(value: string): value is PlaybookKind {
  return KINDS.has(value as PlaybookKind);
}

const VALIDATION_KINDS = new Set<PlaybookKind>(['visibility', 'url', 'text', 'app-state', 'element-state']);

function interactionKind(kind: PlaybookKind): InteractionKind {
  if (kind === 'fill') return 'fill';
  if (kind === 'navigate' || kind === 'click' || kind === 'select' || kind === 'check' || kind === 'uncheck' || kind === 'hover' || kind === 'press' || kind === 'save-text') {
    return kind;
  }
  return 'click';
}

export function createPlaybookNode(kind: PlaybookKind, id: string, position: { x: number; y: number }): PlaybookNode {
  const item = catalogItem(kind);
  let block: PlaybookBlock;
  if (kind === 'login') {
    block = newAuth(id);
  } else if (kind === 'wait') {
    block = { id, type: 'wait', delayMs: 1_000 };
  } else if (kind === 'saved') {
    block = { id, type: 'saved', libraryId: '', inputs: {}, delayMs: 0 };
  } else if (kind === 'visual') {
    block = { id, type: 'visual', snapshot: 'Page', delayMs: 0 };
  } else if (VALIDATION_KINDS.has(kind)) {
    const validation = kind as ValidationType;
    const base = newValidation(id);
    const first = conditionSpec({ ...base, validation });
    block = {
      ...base,
      validation,
      condition: first.value,
      target: first.target === 'none' ? null : base.target ?? emptyTarget(validation === 'visibility' ? 'heading' : 'button'),
      value: '',
      key: '',
    };
  } else {
    const action = interactionKind(kind);
    const base = newInteraction(id);
    block = {
      ...base,
      kind: action,
      target: action === 'navigate' ? null : base.target,
      value: '',
    };
  }
  return { id, kind, name: item.name, position, block };
}

export function createSavedPlaybookNode(
  saved: Pick<LibraryBlock, 'id' | 'name' | 'steps'>,
  id: string,
  position: { x: number; y: number },
): PlaybookNode {
  const inputs = Object.fromEntries(inputsNeeded(saved.steps).map((name) => [name, '']));
  return {
    id,
    kind: 'saved',
    name: saved.name,
    position,
    block: { id, type: 'saved', libraryId: saved.id, inputs, delayMs: 0 },
  };
}
export function nodeSummary(node: PlaybookNode): string {
  if (node.block.type === 'wait') return `Wait ${formatDelay(node.block.delayMs)}`;
  if (node.block.type === 'saved') return 'Runs a sequence from the Blocks page.';
  if (node.block.type === 'visual') {
    const snapshot = node.block.snapshot.trim();
    if (!snapshot) return 'Needs a snapshot name.';
    return node.block.caption ? `Percy snapshot “${snapshot}” of ${node.block.caption}` : `Percy snapshot “${snapshot}”`;
  }
  return describeBlock(node.block);
}

function hasTarget(block: InteractionBlock | ValidationBlock) {
  const target = block.target;
  if (!target) return false;
  return target.by === 'role' ? Boolean(target.role) : Boolean(target.value.trim());
}

function configIssues(node: PlaybookNode): string[] {
  const who = `“${node.name}”`;
  const block = node.block;
  if (block.type === 'wait') {
    if (!Number.isFinite(block.delayMs) || block.delayMs <= 0) return [`${who} needs a wait longer than 0.`];
    if (block.delayMs > MAX_DELAY_MS) return [`${who} can wait at most 5 minutes.`];
    return [];
  }
  if (block.type === 'authentication') {
    if (!block.accountId) return [`${who} needs a test account.`];
    return [];
  }
  if (block.type === 'saved') return [];
  if (block.type === 'visual') {
    if (!block.snapshot.trim()) return [`${who} needs a snapshot name.`];
    return [];
  }
  if (block.type === 'interaction') {
    const issues: string[] = [];
    if (block.kind === 'navigate' && !block.value.trim()) issues.push(`${who} needs an address or path.`);
    if (block.kind === 'select' && !block.value.trim()) issues.push(`${who} needs the option to choose.`);
    if (block.kind === 'press' && !block.value.trim()) issues.push(`${who} needs a key, such as Enter.`);
    if (block.kind === 'save-text' && !/^[A-Za-z_]\w*$/.test(block.value.trim())) {
      issues.push(`${who} needs a variable name made of letters, numbers, and underscores.`);
    }
    if (block.kind !== 'navigate' && block.kind !== 'press' && !hasTarget(block)) issues.push(`${who} needs an element.`);
    return issues;
  }
  const condition = conditionSpec(block);
  const issues: string[] = [];
  if (condition.target === 'required' && !hasTarget(block)) issues.push(`${who} needs an element.`);
  if (condition.valueLabel && !block.value.trim()) issues.push(`${who} needs ${condition.valueLabel.toLowerCase()}.`);
  if (condition.keyLabel && !block.key.trim()) issues.push(`${who} needs ${condition.keyLabel.toLowerCase()}.`);
  return issues;
}

/**
 * Checks that the graph has one start, no loops, and every block is configured
 * and connected. A block may lead to several branches. They run one at a time.
 */
export function validatePlaybook(
  playbook: Pick<Playbook, 'name' | 'startUrl' | 'expectedOutput' | 'nodes' | 'edges'>,
  library?: Pick<LibraryBlock, 'id' | 'name' | 'steps'>[],
): PlaybookIssue[] {
  const issues: PlaybookIssue[] = [];
  if (!playbook.name.trim()) issues.push({ message: 'Give the playbook a name.' });
  if (!playbook.expectedOutput.trim()) issues.push({ message: 'Describe what this playbook should confirm.' });
  let start: URL | null = null;
  try {
    start = new URL(playbook.startUrl);
  } catch {
    start = null;
  }
  if (!start || (start.protocol !== 'http:' && start.protocol !== 'https:')) {
    issues.push({ message: 'The start address must be a full URL, including https://.' });
  }
  if (playbook.nodes.length === 0) issues.push({ message: 'Add at least one block to the canvas.' });

  const ids = new Set<string>();
  for (const node of playbook.nodes) {
    if (ids.has(node.id)) issues.push({ nodeId: node.id, message: `“${node.name}” uses an id that another block already has.` });
    ids.add(node.id);
    if (!node.name.trim()) issues.push({ nodeId: node.id, message: 'A block is missing a name.' });
  }

  if (library && playbook.nodes.length > 0 && !playbookHasValidation(playbook, library)) {
    issues.push({ message: 'Add at least one validation, on the canvas or inside a saved block, so the report can say whether it matched.' });
  }

  const incoming = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  for (const node of playbook.nodes) {
    incoming.set(node.id, 0);
    outgoing.set(node.id, []);
  }
  for (const edge of playbook.edges) {
    if (!ids.has(edge.source) || !ids.has(edge.target)) {
      issues.push({ message: 'A connection points at a block that is not on the canvas.' });
      continue;
    }
    if (edge.source === edge.target) {
      issues.push({ nodeId: edge.source, message: `“${nameOf(playbook, edge.source)}” cannot connect to itself.` });
      continue;
    }
    incoming.set(edge.target, (incoming.get(edge.target) ?? 0) + 1);
    outgoing.get(edge.source)?.push(edge.target);
  }

  const reachableFrom = (startId: string) => {
    const seen = new Set<string>();
    const queue = [startId];
    while (queue.length) {
      const id = queue.shift() as string;
      if (seen.has(id)) continue;
      seen.add(id);
      for (const next of outgoing.get(id) ?? []) queue.push(next);
    }
    return seen;
  };

  const roots = playbook.nodes.filter((node) => (incoming.get(node.id) ?? 0) === 0);
  if (playbook.nodes.length > 0 && roots.length === 0) {
    issues.push({ message: 'The connections form a loop, so there is no block to start from.' });
  } else if (roots.length > 0) {
    let main = roots[0];
    let mainSet = reachableFrom(main.id);
    for (const root of roots.slice(1)) {
      const set = reachableFrom(root.id);
      if (set.size > mainSet.size) {
        main = root;
        mainSet = set;
      }
    }
    const otherStarts = roots.filter((root) => root.id !== main.id && reachableFrom(root.id).size > 1);
    if (otherStarts.length) {
      const names = otherStarts.map((node) => `“${node.name}”`).join(', ');
      issues.push({
        message: `A playbook needs one starting block. ${names} also ${otherStarts.length === 1 ? 'starts' : 'start'} a path. Connect ${otherStarts.length === 1 ? 'it' : 'them'} to “${main.name}”.`,
      });
    }
    for (const node of playbook.nodes) {
      if (!mainSet.has(node.id)) continue;
      issues.push(...configIssues(node).map((message) => ({ nodeId: node.id, message })));
      if (node.block.type === 'saved') issues.push(...savedBlockIssues(node, library));
    }
  }

  const color = new Map<string, number>();
  const walk = (id: string) => {
    color.set(id, 1);
    for (const next of outgoing.get(id) ?? []) {
      const state = color.get(next) ?? 0;
      if (state === 1) {
        issues.push({ nodeId: next, message: `“${nameOf(playbook, next)}” is part of a loop.` });
      } else if (state === 0) {
        walk(next);
      }
    }
    color.set(id, 2);
  };
  for (const node of playbook.nodes) {
    if ((color.get(node.id) ?? 0) === 0) walk(node.id);
  }

  return issues;
}

function savedBlockIssues(node: PlaybookNode, library?: Pick<LibraryBlock, 'id' | 'name' | 'steps'>[]): PlaybookIssue[] {
  const block = node.block;
  if (block.type !== 'saved') return [];
  const who = `“${node.name}”`;
  if (!block.libraryId) return [{ nodeId: node.id, message: `${who} is not connected to a saved block.` }];
  if (!library) return [];
  const saved = library.find((item) => item.id === block.libraryId);
  if (!saved) return [{ nodeId: node.id, message: `${who} uses a saved block that has been deleted.` }];
  const missing = inputsNeeded(saved.steps).filter((name) => !block.inputs[name]?.trim());
  if (!missing.length) return [];
  return [{ nodeId: node.id, message: `${who} needs a value for ${missing.map((name) => `{{${name}}}`).join(', ')}.` }];
}

function playbookHasValidation(
  playbook: Pick<Playbook, 'nodes'>,
  library: Pick<LibraryBlock, 'id' | 'steps'>[],
) {
  return playbook.nodes.some((node) => {
    const block = node.block;
    if (block.type === 'validation' || block.type === 'visual') return true;
    if (block.type !== 'saved') return false;
    return library.find((item) => item.id === block.libraryId)?.steps.some((step) => step.type === 'validation') ?? false;
  });
}

function nameOf(playbook: Pick<Playbook, 'nodes'>, id: string) {
  return playbook.nodes.find((node) => node.id === id)?.name ?? 'A block';
}

/** Depth-first order from the starting block. The first connection drawn is the first branch. A block that several branches reach runs once, the first time a branch reaches it. */
export function executionOrder(playbook: Pick<Playbook, 'nodes' | 'edges'>): PlaybookNode[] {
  const { incoming, outgoing } = links(playbook);
  const start = mainStart(playbook.nodes, incoming, outgoing);
  if (!start) return [];
  const byId = new Map(playbook.nodes.map((node) => [node.id, node]));
  const order: PlaybookNode[] = [];
  const seen = new Set<string>();
  const visit = (id: string) => {
    if (seen.has(id)) return;
    const node = byId.get(id);
    if (!node) return;
    seen.add(id);
    order.push(node);
    for (const next of outgoing.get(id) ?? []) visit(next);
  };
  visit(start);
  return order;
}

function reachableIds(outgoing: Map<string, string[]>, startId: string) {
  const seen = new Set<string>();
  const queue = [startId];
  while (queue.length) {
    const id = queue.shift() as string;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const next of outgoing.get(id) ?? []) queue.push(next);
  }
  return seen;
}

/** The root that reaches the most blocks. A block left off to the side does not take over the run. */
function mainStart(nodes: PlaybookNode[], incoming: Map<string, number>, outgoing: Map<string, string[]>) {
  const roots = nodes.filter((node) => incoming.get(node.id) === 0);
  if (roots.length === 0) return null;
  let best = roots[0].id;
  let bestSize = reachableIds(outgoing, best).size;
  for (const root of roots.slice(1)) {
    const size = reachableIds(outgoing, root.id).size;
    if (size > bestSize) {
      best = root.id;
      bestSize = size;
    }
  }
  return best;
}

function links(playbook: Pick<Playbook, 'nodes' | 'edges'>) {
  const incoming = new Map(playbook.nodes.map((node) => [node.id, 0]));
  const outgoing = new Map<string, string[]>(playbook.nodes.map((node) => [node.id, []]));
  for (const edge of playbook.edges) {
    if (!incoming.has(edge.source) || !incoming.has(edge.target) || edge.source === edge.target) continue;
    const list = outgoing.get(edge.source);
    if (!list || list.includes(edge.target)) continue;
    list.push(edge.target);
    incoming.set(edge.target, (incoming.get(edge.target) ?? 0) + 1);
  }
  return { incoming, outgoing };
}

/** Places the starting block on the left and stacks each branch below the previous one. */
export function arrangedPositions(playbook: Pick<Playbook, 'nodes' | 'edges'>): Record<string, { x: number; y: number }> {
  const { incoming, outgoing } = links(playbook);
  const start = mainStart(playbook.nodes, incoming, outgoing);
  const positions: Record<string, { x: number; y: number }> = {};
  if (!start) {
    playbook.nodes.forEach((node, index) => {
      positions[node.id] = { x: (index % 3) * 280, y: Math.floor(index / 3) * 160 };
    });
    return positions;
  }
  const placed = new Set<string>();
  let row = 0;
  const visit = (id: string, depth: number): { top: number; bottom: number } | null => {
    if (placed.has(id)) return null;
    placed.add(id);
    const spans = (outgoing.get(id) ?? []).flatMap((child) => {
      const span = visit(child, depth + 1);
      return span ? [span] : [];
    });
    const top = spans.length ? spans[0].top : row;
    const bottom = spans.length ? spans[spans.length - 1].bottom : row;
    if (spans.length === 0) row += 1;
    positions[id] = { x: depth * 280, y: ((top + bottom) / 2) * 160 };
    return { top, bottom };
  };
  visit(start, 0);
  let extra = 0;
  for (const node of playbook.nodes) {
    if (placed.has(node.id)) continue;
    positions[node.id] = { x: (extra % 3) * 280, y: (row + Math.floor(extra / 3)) * 160 };
    extra += 1;
  }
  return positions;
}

/** A path plus an optional hash, such as `/` or `/#skills`. A full URL keeps its path and hash. */
export function normalizeRoute(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed === '*') return null;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
      const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname || '/';
      return `${path}${url.search}${url.hash}`;
    } catch {
      return null;
    }
  }
  const hashed = trimmed.startsWith('#') ? `/${trimmed}` : trimmed;
  const withSlash = hashed.startsWith('/') ? hashed : `/${hashed}`;
  const hashAt = withSlash.indexOf('#');
  const before = hashAt === -1 ? withSlash : withSlash.slice(0, hashAt);
  const hash = hashAt === -1 ? '' : withSlash.slice(hashAt);
  const queryAt = before.indexOf('?');
  const pathname = queryAt === -1 ? before : before.slice(0, queryAt);
  const search = queryAt === -1 ? '' : before.slice(queryAt);
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname || '/';
  return `${path}${search}${hash}`;
}

export function cleanRoutes(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const routes: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const route = normalizeRoute(item);
    if (route && !routes.includes(route)) routes.push(route);
  }
  return routes;
}

export function emptyPlaybook(id: string): Playbook {
  return {
    id,
    name: '',
    description: '',
    version: 1,
    executionMode: 'sequential',
    startUrl: 'https://',
    routes: [],
    expectedOutput: '',
    startDelayMs: 0,
    nodes: [],
    edges: [],
    updatedAt: new Date().toISOString(),
  };
}

/** Keep only a real Percy build page. Anything else is not stored or linked. */
export function percyBuildLink(value: unknown) {
  if (typeof value !== 'string') return;
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return;
  }
  const host = url.hostname.toLowerCase();
  const allowed = host === 'percy.io' || host.endsWith('.percy.io') || host === 'browserstack.com' || host.endsWith('.browserstack.com');
  if (url.protocol !== 'https:' || !allowed) return;
  return url.toString();
}

export type { AuthBlock, InteractionBlock, ValidationBlock };
