import {
  conditionSpec,
  describeBlock,
  emptyTarget,
  formatDelay,
  newAuth,
  newInteraction,
  newValidation,
  MAX_DELAY_MS,
} from './blocks.ts';
import type { AuthBlock, BuildingBlock, InteractionBlock, InteractionKind, ValidationBlock, ValidationType } from './types.ts';

/** A pause. The runner waits, then continues. It does not talk to the page. */
export type WaitBlock = {
  id: string;
  type: 'wait';
  delayMs: number;
};

export type PlaybookBlock = BuildingBlock | WaitBlock;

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
  | 'element-state';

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
  expectedOutput: string;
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
  | 'cancelled';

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
    ],
  },
];

const CATALOG_ITEMS = PLAYBOOK_CATALOG.flatMap((group) => group.items);
const KINDS = new Set<PlaybookKind>(CATALOG_ITEMS.map((item) => item.kind));

export function catalogItem(kind: PlaybookKind): CatalogItem {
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

export function nodeSummary(node: PlaybookNode): string {
  if (node.block.type === 'wait') return `Wait ${formatDelay(node.block.delayMs)}`;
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
export function validatePlaybook(playbook: Pick<Playbook, 'name' | 'startUrl' | 'expectedOutput' | 'nodes' | 'edges'>): PlaybookIssue[] {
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
    issues.push(...configIssues(node).map((message) => ({ nodeId: node.id, message })));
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

  const roots = playbook.nodes.filter((node) => (incoming.get(node.id) ?? 0) === 0);
  if (playbook.nodes.length > 0 && roots.length === 0) {
    issues.push({ message: 'The connections form a loop, so there is no block to start from.' });
  } else if (roots.length > 1) {
    const names = roots.map((node) => `“${node.name}”`).join(', ');
    issues.push({ message: `A playbook needs one starting block. These blocks have no incoming connection: ${names}.` });
  }

  if (roots.length === 1) {
    const reachable = new Set<string>();
    const queue = [roots[0].id];
    while (queue.length) {
      const id = queue.shift() as string;
      if (reachable.has(id)) continue;
      reachable.add(id);
      for (const next of outgoing.get(id) ?? []) queue.push(next);
    }
    for (const node of playbook.nodes) {
      if (!reachable.has(node.id)) {
        issues.push({ nodeId: node.id, message: `“${node.name}” is not connected to the workflow.` });
      }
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

function nameOf(playbook: Pick<Playbook, 'nodes'>, id: string) {
  return playbook.nodes.find((node) => node.id === id)?.name ?? 'A block';
}

/** Depth-first order from the starting block. The first connection drawn is the first branch. A block that several branches reach runs once, the first time a branch reaches it. */
export function executionOrder(playbook: Pick<Playbook, 'nodes' | 'edges'>): PlaybookNode[] {
  const { incoming, outgoing } = links(playbook);
  const roots = playbook.nodes.filter((node) => incoming.get(node.id) === 0);
  if (roots.length !== 1) return [];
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
  visit(roots[0].id);
  return order;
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
  const roots = playbook.nodes.filter((node) => incoming.get(node.id) === 0);
  const positions: Record<string, { x: number; y: number }> = {};
  if (roots.length !== 1) {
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
  visit(roots[0].id, 0);
  let extra = 0;
  for (const node of playbook.nodes) {
    if (placed.has(node.id)) continue;
    positions[node.id] = { x: (extra % 3) * 280, y: (row + Math.floor(extra / 3)) * 160 };
    extra += 1;
  }
  return positions;
}

export function emptyPlaybook(id: string): Playbook {
  return {
    id,
    name: '',
    description: '',
    version: 1,
    executionMode: 'sequential',
    startUrl: 'https://',
    expectedOutput: '',
    nodes: [],
    edges: [],
    updatedAt: new Date().toISOString(),
  };
}

export type { AuthBlock, InteractionBlock, ValidationBlock };
