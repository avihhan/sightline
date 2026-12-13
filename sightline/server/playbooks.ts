import { VALIDATION_TYPES } from '../shared/blocks.ts';
import {
  catalogItem,
  cleanRoutes,
  createPlaybookNode,
  isPlaybookKind,
  type Playbook,
  type PlaybookBlock,
  type PlaybookEdge,
  type PlaybookKind,
  type PlaybookNode,
} from '../shared/playbooks.ts';
import type { ElementTarget, TargetBy } from '../shared/types.ts';

const TARGET_BY = new Set<TargetBy>(['role', 'text', 'label', 'placeholder', 'testid', 'css']);
const MAX_TIMEOUT = 120_000;
const MAX_DELAY = 5 * 60 * 1000;

type Raw = Record<string, unknown>;

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function finite(value: unknown, fallback: number) {
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function timeout(value: unknown, fallback: number) {
  const number = finite(value, fallback);
  if (number <= 0) return fallback;
  return Math.min(Math.round(number), MAX_TIMEOUT);
}

function delayMs(value: unknown) {
  const number = finite(value, 0);
  if (number <= 0) return 0;
  return Math.min(Math.round(number), MAX_DELAY);
}

function cleanTarget(raw: unknown): ElementTarget | null {
  if (!raw || typeof raw !== 'object') return null;
  const body = raw as Raw;
  const by = TARGET_BY.has(body.by as TargetBy) ? (body.by as TargetBy) : 'role';
  return {
    by,
    role: text(body.role) || 'button',
    value: typeof body.value === 'string' ? body.value : '',
    exact: body.exact === true,
  };
}

function cleanBlock(kind: PlaybookKind, raw: unknown, id: string): PlaybookBlock {
  const body = raw && typeof raw === 'object' ? (raw as Raw) : {};
  if (kind === 'saved') {
    const inputs: Record<string, string> = {};
    if (body.inputs && typeof body.inputs === 'object') {
      for (const [key, value] of Object.entries(body.inputs as Raw)) {
        if (typeof value === 'string') inputs[key] = value;
      }
    }
    return { id, type: 'saved', libraryId: text(body.libraryId), inputs, delayMs: delayMs(body.delayMs) };
  }
  if (kind === 'visual') {
    const caption = text(body.caption).slice(0, 80);
    return {
      id,
      type: 'visual',
      snapshot: text(body.snapshot).slice(0, 200),
      delayMs: delayMs(body.delayMs),
      scope: cleanTarget(body.scope) ?? undefined,
      caption: caption || undefined,
    };
  }
  const seed = createPlaybookNode(kind, id, { x: 0, y: 0 }).block;
  if (seed.type === 'wait') return { id, type: 'wait', delayMs: delayMs(body.delayMs) || 1_000 };
  if (seed.type === 'authentication') {
    return {
      ...seed,
      id,
      accountId: text(body.accountId),
      session: body.session === 'fresh' ? 'fresh' : 'reuse',
      fallback: body.fallback === 'stop' ? 'stop' : 'pause',
      delayMs: delayMs(body.delayMs),
    };
  }
  if (seed.type === 'interaction') {
    return {
      ...seed,
      id,
      target: seed.kind === 'navigate' ? null : cleanTarget(body.target),
      value: typeof body.value === 'string' ? body.value : '',
      timeoutMs: timeout(body.timeoutMs, seed.timeoutMs),
      delayMs: delayMs(body.delayMs),
      onFailure: body.onFailure === 'continue' ? 'continue' : 'stop',
    };
  }
  if (seed.type !== 'validation') return { ...seed, id };
  const spec = VALIDATION_TYPES[seed.validation];
  const condition = spec.conditions.some((item) => item.value === body.condition) ? (body.condition as string) : seed.condition;
  return {
    ...seed,
    id,
    condition,
    target: cleanTarget(body.target),
    key: text(body.key),
    value: typeof body.value === 'string' ? body.value : '',
    timeoutMs: timeout(body.timeoutMs, seed.timeoutMs),
    delayMs: delayMs(body.delayMs),
    onFailure: body.onFailure === 'continue' ? 'continue' : 'stop',
  };
}

function cleanNode(raw: unknown, index: number, used: Set<string>): PlaybookNode {
  if (!raw || typeof raw !== 'object') throw new Error(`Block ${index + 1} is empty.`);
  const body = raw as Raw;
  const kind = text(body.kind);
  if (!isPlaybookKind(kind)) throw new Error(`Block ${index + 1} is not a block Sightline can run.`);
  let id = text(body.id);
  if (!id || used.has(id)) id = `node_${index}_${crypto.randomUUID().slice(0, 6)}`;
  used.add(id);
  const positionBody = body.position && typeof body.position === 'object' ? (body.position as Raw) : {};
  const position = { x: finite(positionBody.x, index * 280), y: finite(positionBody.y, 80) };
  return {
    id,
    kind,
    name: text(body.name) || (kind === 'saved' ? 'Saved block' : catalogItem(kind).name),
    position,
    block: cleanBlock(kind, body.block, id),
  };
}

export function cleanPlaybook(input: unknown, id: string): Playbook {
  if (!input || typeof input !== 'object') throw new Error('The playbook is missing.');
  const body = input as Raw;
  const name = text(body.name);
  if (!name) throw new Error('Give the playbook a name.');
  const used = new Set<string>();
  const nodes = (Array.isArray(body.nodes) ? body.nodes : []).map((node, index) => cleanNode(node, index, used));
  const ids = new Set(nodes.map((node) => node.id));
  const seenEdges = new Set<string>();
  const edges: PlaybookEdge[] = [];
  for (const item of Array.isArray(body.edges) ? body.edges : []) {
    if (!item || typeof item !== 'object') continue;
    const edge = item as Raw;
    const source = text(edge.source);
    const target = text(edge.target);
    if (!ids.has(source) || !ids.has(target) || source === target) continue;
    const pair = `${source}->${target}`;
    if (seenEdges.has(pair)) continue;
    seenEdges.add(pair);
    edges.push({ id: text(edge.id) || `edge_${crypto.randomUUID().slice(0, 8)}`, source, target });
  }
  return {
    id,
    name,
    description: text(body.description),
    version: 1,
    executionMode: 'sequential',
    startUrl: text(body.startUrl) || 'https://',
    routes: cleanRoutes(body.routes),
    expectedOutput: text(body.expectedOutput),
    startDelayMs: delayMs(body.startDelayMs),
    nodes,
    edges,
    updatedAt: new Date().toISOString(),
  };
}

/** A copy of the playbook whose origin is baseUrl. The saved playbook is left as it is. */
export function playbookForBaseUrl(playbook: Playbook, baseUrl: string): Playbook {
  let base: URL;
  try {
    base = new URL(baseUrl.trim());
  } catch {
    throw new Error('baseUrl must be a full URL, including https://.');
  }
  if ((base.protocol !== 'http:' && base.protocol !== 'https:') || !base.host) {
    throw new Error('baseUrl must be a full URL, including https://.');
  }
  let saved: URL;
  try {
    saved = new URL(playbook.startUrl);
  } catch {
    throw new Error('The playbook start URL must be a full URL before it can run against another deployment.');
  }
  const moved = (url: URL) => {
    url.protocol = base.protocol;
    url.host = base.host;
    return url.toString();
  };
  const start = new URL(playbook.startUrl);
  return {
    ...playbook,
    startUrl: moved(start),
    nodes: playbook.nodes.map((node) => {
      if (node.block.type !== 'interaction' || node.block.kind !== 'navigate') return node;
      const value = node.block.value.trim();
      if (!/^https?:\/\//i.test(value)) return node;
      let target: URL;
      try {
        target = new URL(value);
      } catch {
        return node;
      }
      if (target.origin !== saved.origin) return node;
      return { ...node, block: { ...node.block, value: moved(target) } };
    }),
  };
}
