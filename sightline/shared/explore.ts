import { createPlaybookNode, type Playbook, type PlaybookEdge, type PlaybookNode } from './playbooks.ts';

export type DiscoveredLink = {
  href: string;
  label: string;
  /** True when the link sits in the page header or navigation. */
  nav?: boolean;
};

export type DiscoveredRoute = {
  url: string;
  path: string;
  label: string;
  /** True when this is the page that was open when the links were read. */
  current: boolean;
  /** True when at least one link to this path was in the header or navigation. */
  nav: boolean;
};

export type RouteSelection = {
  routes: DiscoveredRoute[];
  summary: string;
  note?: string;
};

/** How many controls to try on a probe, across the pages the sentence kept. */
export const PROBE_ACTION_CAP = 8;
/** How many of the selected routes to open when the sentence asks for buttons or fields. */
export const PROBE_PAGE_CAP = 3;

const DESTRUCTIVE = /\b(delete|remove|destroy|erase|drop|pay|purchase|checkout|buy|send|unsubscribe|deactivate)\b/i;
const SEARCH = /\b(search|filter|find|query)\b/i;

export type PageSnapshot = {
  href: string;
  dialog: string;
  heading: string;
};

export type ControlOutcome =
  | { kind: 'url-path'; path: string }
  | { kind: 'url-contains'; value: string }
  | { kind: 'dialog' }
  | { kind: 'text'; text: string };

/** A dialog that was already open when the page settled. The playbook closes it before trying a control. */
export type StartupBlocker = { action: 'press'; key: 'Escape' } | { action: 'click'; name: string };

export type ExploredControl = {
  pagePath: string;
  pageUrl: string;
  pageLabel: string;
  name: string;
  role: 'button' | 'textbox';
  action: 'click' | 'fill';
  /** Role uses the accessible name. Placeholder is used when the field has no name. */
  targetBy: 'role' | 'placeholder';
  status: 'kept' | 'unchanged' | 'destructive' | 'budget';
  detail: string;
  outcome: ControlOutcome | null;
  prepare: StartupBlocker | null;
};

/** True when the sentence asks to try buttons or fields, not only to open routes. */
export function wantsControlProbe(instruction: string) {
  return /\b(buttons?|forms?|fields?|inputs?|clicks?|clicking)\b/i.test(instruction);
}

export function isDestructiveControl(name: string) {
  return DESTRUCTIVE.test(name);
}

export function isSearchField(name: string) {
  return SEARCH.test(name);
}

/** A check Sightline can write down. Off-site navigations and unchanged pages return null. */
export function outcomeFromChange(before: PageSnapshot, after: PageSnapshot): ControlOutcome | null {
  let left: URL;
  let right: URL;
  try {
    left = new URL(before.href);
    right = new URL(after.href);
  } catch {
    return null;
  }
  if (right.protocol !== 'http:' && right.protocol !== 'https:') return null;
  if (left.origin !== right.origin) return null;
  const beforePath = cleanPath(left.pathname);
  const afterPath = cleanPath(right.pathname);
  if (afterPath !== beforePath) return { kind: 'url-path', path: afterPath };
  if (right.search !== left.search && right.search.length > 1) {
    return { kind: 'url-contains', value: right.search.slice(0, 80) };
  }
  if (after.dialog && after.dialog !== before.dialog) return { kind: 'dialog' };
  const heading = after.heading.replace(/\s+/g, ' ').trim();
  if (heading && heading !== before.heading.trim()) return { kind: 'text', text: heading.slice(0, 80) };
  return null;
}

const FILE = /\.(png|jpe?g|gif|svg|webp|ico|pdf|zip|css|js|mjs|woff2?|map)$/i;

function cleanPath(pathname: string) {
  const withSlash = pathname.startsWith('/') ? pathname : `/${pathname}`;
  return withSlash.length > 1 ? withSlash.replace(/\/+$/, '') : withSlash;
}

function cleanLabel(label: string, path: string) {
  const text = label.replace(/\s+/g, ' ').trim().slice(0, 60);
  if (text) return text;
  if (path === '/') return 'Home';
  const segment = path.split('/').filter(Boolean).pop() ?? path;
  try {
    return decodeURIComponent(segment).replace(/[-_]+/g, ' ').slice(0, 60);
  } catch {
    return segment.slice(0, 60);
  }
}

/** Same-origin routes from the current page and the links on it. Hash, files, and duplicate paths are dropped. */
export function discoverRoutes(currentUrl: string, links: DiscoveredLink[], maxPages: number): DiscoveredRoute[] {
  let here: URL;
  try {
    here = new URL(currentUrl);
  } catch {
    return [];
  }
  if (here.protocol !== 'http:' && here.protocol !== 'https:') return [];
  const cap = Math.min(24, Math.max(1, Math.floor(maxPages) || 12));
  const byPath = new Map<string, DiscoveredRoute>();

  const consider = (href: string, label: string, nav: boolean) => {
    let url: URL;
    try {
      url = new URL(href, here);
    } catch {
      return;
    }
    if (url.origin !== here.origin) return;
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
    if (FILE.test(url.pathname)) return;
    const path = cleanPath(url.pathname);
    const existing = byPath.get(path);
    if (existing) {
      if (existing.label === cleanLabel('', path) && label.trim()) existing.label = cleanLabel(label, path);
      if (nav) existing.nav = true;
      return;
    }
    const current = path === cleanPath(here.pathname);
    byPath.set(path, { url: `${url.origin}${path}`, path, label: cleanLabel(label, path), current, nav });
  };

  consider(here.href, '', false);
  for (const link of links) consider(link.href, link.label, Boolean(link.nav));

  const currentPath = cleanPath(here.pathname);
  return [...byPath.values()]
    .sort((a, b) => {
      if (a.path === currentPath) return -1;
      if (b.path === currentPath) return 1;
      return a.path.localeCompare(b.path);
    })
    .slice(0, cap);
}

function nodeId(index: number) {
  return `node_${index.toString(36).padStart(4, '0')}`;
}

function focusWords(instruction: string) {
  const paths = instruction.match(/\/[a-z0-9][a-z0-9_-]*/gi)?.map((token) => token.slice(1).toLowerCase()) ?? [];
  const stripped = instruction
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/don't|do not/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(
      /\b(test|tests|testing|check|cover|open|map|all|every|the|and|or|url|urls|routes?|links?|pages?|only|just|stay|this|that|main|functionality|primary|top|level|navigation|nav|buttons?|forms?|fields?|inputs?|clicks?|clicking|crawl|same|origin|please|with|from|into|onto|for|not|no)\b/g,
      ' ',
    );
  return [...new Set([...paths, ...stripped.split(/\s+/).filter((word) => word.length > 2)])];
}

function mentions(route: DiscoveredRoute, word: string) {
  const segment = (route.path.split('/').filter(Boolean).pop() ?? (route.path === '/' ? 'home' : '')).toLowerCase();
  const label = route.label.toLowerCase();
  if (label === word || segment === word || route.path.toLowerCase() === `/${word}`) return true;
  return `${label} ${segment}`.split(/[^a-z0-9]+/).includes(word);
}

function mainRoutes(routes: DiscoveredRoute[]): RouteSelection {
  const nav = routes.filter((route) => route.nav);
  if (nav.length > 0) return { routes: nav, summary: 'Main navigation only.' };
  const top = routes.filter((route) => route.path.split('/').filter(Boolean).length <= 1);
  if (top.length > 0) {
    return { routes: top, summary: 'Top-level paths, because the page had no navigation links.' };
  }
  return { routes: [], summary: 'No main navigation links were on the page.' };
}

/**
 * Keep routes the sentence names. Routes that were not on the map are never added.
 * An empty sentence, or “test all URL routes”, keeps the whole map.
 */
export function selectRoutes(routes: DiscoveredRoute[], instruction: string): RouteSelection {
  const text = instruction.replace(/\s+/g, ' ').trim();
  const all =
    text.length === 0 ||
    /^(please\s+)?(test|check|open|cover|map)?\s*(all|every)(\s+(the|of))?\s*(same[-\s]?origin\s+)?(url\s+)?(routes?|links?|pages?)\s*$/i.test(text);
  if (all) return { routes, summary: 'Every mapped route.' };

  const buttonAsk = wantsControlProbe(text);
  const mainAsk = /\b(main(\s+functionality)?|primary(\s+nav(igation)?)?|top[-\s]?level(\s+nav(igation)?)?|navigation|nav)\b/i.test(text);
  const hereAsk = /\b(this page|stay here|don'?t crawl|do not crawl|no crawl)\b/i.test(text);
  const words = focusWords(text);
  const named = words.length > 0 ? routes.filter((route) => words.some((word) => mentions(route, word))) : [];

  if (words.length > 0) {
    if (named.length === 0) return { routes: [], summary: 'No mapped route matches that sentence.' };
    return {
      routes: named,
      summary: named.length === 1 ? `${named[0].label} only.` : 'Routes named in the sentence.',
    };
  }

  if (mainAsk) return mainRoutes(routes);

  if (hereAsk || buttonAsk) {
    const current = routes.filter((route) => route.current);
    const chosen = current.length > 0 ? current : routes.slice(0, 1);
    if (chosen.length === 0) return { routes: [], summary: 'No page was open to stay on.' };
    return { routes: chosen, summary: 'This page only.' };
  }

  return { routes: [], summary: 'No mapped route matches that sentence.' };
}

/** Login, when an account is chosen, then one branch per route: open the URL, then check the path. */
export function compileRoutePlaybook(options: {
  startUrl: string;
  accountId: string;
  routes: DiscoveredRoute[];
  /** Why these routes were kept. Omitted when the playbook covers the whole map. */
  summary?: string;
}): Omit<Playbook, 'id' | 'updatedAt'> {
  if (options.routes.length === 0) throw new Error('No routes were found to turn into a playbook.');
  const host = new URL(options.startUrl).hostname;
  const nodes: PlaybookNode[] = [];
  const edges: PlaybookEdge[] = [];
  let index = 0;
  let rootId = '';

  if (options.accountId) {
    const id = nodeId(index);
    index += 1;
    const login = createPlaybookNode('login', id, { x: 0, y: 80 });
    login.name = 'Login';
    if (login.block.type === 'authentication') {
      login.block = { ...login.block, accountId: options.accountId, session: 'reuse', fallback: 'pause' };
    }
    nodes.push(login);
    rootId = id;
  }

  options.routes.forEach((route, routeIndex) => {
    const navigateId = nodeId(index);
    index += 1;
    const checkId = nodeId(index);
    index += 1;
    const y = 80 + routeIndex * 150;
    const navigate = createPlaybookNode('navigate', navigateId, { x: rootId ? 280 : routeIndex === 0 ? 80 : 360, y });
    navigate.name = `Open ${route.label}`;
    if (navigate.block.type === 'interaction') {
      navigate.block = { ...navigate.block, value: route.url, timeoutMs: 15_000, onFailure: 'continue' };
    }
    const check = createPlaybookNode('url', checkId, { x: rootId ? 560 : routeIndex === 0 ? 360 : 640, y });
    check.name = `URL is ${route.path}`;
    if (check.block.type === 'validation') {
      check.block = { ...check.block, condition: 'path-is', value: route.path, timeoutMs: 8_000, onFailure: 'continue' };
    }
    nodes.push(navigate, check);
    const from = rootId || nodes.find((node) => node.kind === 'navigate')?.id || navigateId;
    if (from !== navigateId) {
      edges.push({ id: `edge_${edges.length.toString(36).padStart(4, '0')}`, source: from, target: navigateId });
    }
    edges.push({ id: `edge_${edges.length.toString(36).padStart(4, '0')}`, source: navigateId, target: checkId });
  });

  const focused = Boolean(options.summary) && options.summary !== 'Every mapped route.';
  const single = options.routes.length === 1 ? options.routes[0] : null;
  return {
    name: single && focused ? `${single.label} on ${host}` : focused ? `Selected routes on ${host}` : `Routes on ${host}`,
    description: focused
      ? `${options.summary} Built from the links on the page after it opened.`
      : 'Built from the links on the page after it opened.',
    version: 1,
    executionMode: 'sequential',
    startUrl: options.startUrl,
    expectedOutput: single && focused
      ? `${single.label} on ${host} opens.`
      : focused
        ? `Each selected route on ${host} opens.`
        : `Each mapped route on ${host} opens.`,
    startDelayMs: 0,
    nodes,
    edges,
  };
}

function addLogin(nodes: PlaybookNode[], accountId: string): { index: number; rootId: string } {
  if (!accountId) return { index: 0, rootId: '' };
  const login = createPlaybookNode('login', nodeId(0), { x: 0, y: 80 });
  login.name = 'Login';
  if (login.block.type === 'authentication') {
    login.block = { ...login.block, accountId, session: 'reuse', fallback: 'pause' };
  }
  nodes.push(login);
  return { index: 1, rootId: login.id };
}

function edge(edges: PlaybookEdge[], source: string, target: string) {
  edges.push({ id: `edge_${edges.length.toString(36).padStart(4, '0')}`, source, target });
}

/**
 * One branch per control that changed the page: open the page, act, then check what was seen.
 * Branches run one after another. Destructive controls are not included.
 */
export function compileControlPlaybook(options: {
  startUrl: string;
  accountId: string;
  controls: ExploredControl[];
}): Omit<Playbook, 'id' | 'updatedAt'> {
  const kept = options.controls.filter((control) => control.status === 'kept' && control.outcome);
  if (kept.length === 0) throw new Error('No control changed the page in a way a check can confirm.');
  const host = new URL(options.startUrl).hostname;
  const nodes: PlaybookNode[] = [];
  const edges: PlaybookEdge[] = [];
  const { index: startIndex, rootId } = addLogin(nodes, options.accountId);
  let index = startIndex;
  let firstOpen = '';

  kept.forEach((control, controlIndex) => {
    const y = 80 + controlIndex * 160;
    const openX = rootId ? 280 : 80;
    const openId = nodeId(index);
    index += 1;
    const open = createPlaybookNode('navigate', openId, { x: openX, y });
    open.name = `Open ${control.pageLabel}`;
    if (open.block.type === 'interaction') {
      open.block = { ...open.block, value: control.pageUrl, timeoutMs: 15_000, onFailure: 'continue' };
    }
    nodes.push(open);
    let previousId = openId;
    if (control.prepare?.action === 'press') {
      const pressId = nodeId(index);
      index += 1;
      const press = createPlaybookNode('press', pressId, { x: openX + 200, y });
      press.name = 'Close the dialog';
      if (press.block.type === 'interaction') {
        press.block = { ...press.block, value: control.prepare.key, target: null, timeoutMs: 5_000, onFailure: 'continue' };
      }
      nodes.push(press);
      edge(edges, previousId, pressId);
      previousId = pressId;
    } else if (control.prepare?.action === 'click') {
      const closeId = nodeId(index);
      index += 1;
      const close = createPlaybookNode('click', closeId, { x: openX + 200, y });
      close.name = /^close$/i.test(control.prepare.name) ? 'Close the dialog' : `Close ${control.prepare.name}`;
      if (close.block.type === 'interaction') {
        close.block = {
          ...close.block,
          target: { by: 'role', role: 'button', value: control.prepare.name, exact: true },
          timeoutMs: 5_000,
          onFailure: 'continue',
        };
      }
      nodes.push(close);
      edge(edges, previousId, closeId);
      previousId = closeId;
    }

    const actionId = nodeId(index);
    index += 1;
    const actionKind = control.action === 'fill' ? 'fill' : 'click';
    const actionX = openX + (control.prepare ? 480 : 280);
    const action = createPlaybookNode(actionKind, actionId, { x: actionX, y });
    action.name = control.action === 'fill' ? `Type into ${control.name}` : `Click ${control.name}`;
    if (action.block.type === 'interaction') {
      action.block = {
        ...action.block,
        value: control.action === 'fill' ? 'sightline' : '',
        target: { by: control.targetBy, role: control.role, value: control.name, exact: true },
        timeoutMs: 8_000,
        onFailure: 'continue',
      };
    }
    nodes.push(action);

    let checkSource = actionId;
    if (control.action === 'fill') {
      const pressId = nodeId(index);
      index += 1;
      const press = createPlaybookNode('press', pressId, { x: actionX + 220, y });
      press.name = 'Press Enter';
      if (press.block.type === 'interaction') {
        press.block = { ...press.block, value: 'Enter', target: null, timeoutMs: 5_000, onFailure: 'continue' };
      }
      nodes.push(press);
      edge(edges, actionId, pressId);
      checkSource = pressId;
    }

    const checkId = nodeId(index);
    index += 1;
    const outcome = control.outcome as ControlOutcome;
    const checkKind = outcome.kind === 'dialog' ? 'app-state' : outcome.kind === 'text' ? 'text' : 'url';
    const check = createPlaybookNode(checkKind, checkId, { x: actionX + (control.action === 'fill' ? 440 : 280), y });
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
    nodes.push(check);
    edge(edges, checkSource, checkId);

    if (rootId) {
      edge(edges, rootId, openId);
    } else if (!firstOpen) {
      firstOpen = openId;
    } else {
      edge(edges, firstOpen, openId);
    }
    edge(edges, previousId, actionId);
  });

  const pageLabel = kept.every((control) => control.pageLabel === kept[0].pageLabel) ? kept[0].pageLabel : '';
  return {
    name: pageLabel ? `Controls on ${pageLabel}` : `Controls on ${host}`,
    description: 'Built from buttons and search fields that changed the page. Delete, pay, and send were not clicked.',
    version: 1,
    executionMode: 'sequential',
    startUrl: options.startUrl,
    expectedOutput: pageLabel
      ? `Each tried control on ${pageLabel} does what it did when the page was explored.`
      : `Each tried control on ${host} does what it did when the page was explored.`,
    startDelayMs: 0,
    nodes,
    edges,
  };
}

export type DraftRevision = {
  playbook: Omit<Playbook, 'id' | 'updatedAt'> | null;
  summary: string;
};

function clonePlaybook(playbook: Omit<Playbook, 'id' | 'updatedAt'>): Omit<Playbook, 'id' | 'updatedAt'> {
  return JSON.parse(JSON.stringify(playbook)) as Omit<Playbook, 'id' | 'updatedAt'>;
}

function phrase(text: string) {
  return text.toLowerCase().replace(/[^a-z0-9?=/-\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

function mentionsPhrase(text: string, term: string) {
  const hay = phrase(text);
  const needle = phrase(term);
  if (!needle) return false;
  return hay === needle || hay.startsWith(`${needle} `) || hay.endsWith(` ${needle}`) || hay.includes(` ${needle} `);
}

function nodeBlob(node: PlaybookNode) {
  const block = node.block;
  const target = block.type === 'interaction' || block.type === 'validation' ? block.target?.value ?? '' : '';
  const value = block.type === 'interaction' || block.type === 'validation' ? block.value : '';
  return `${node.name} ${target} ${value}`;
}

function childrenOf(edges: PlaybookEdge[], id: string) {
  return edges.filter((edge) => edge.source === id).map((edge) => edge.target);
}

function exclusiveDescendants(edges: PlaybookEdge[], rootId: string, hold: Set<string>) {
  const found: string[] = [];
  const seen = new Set<string>();
  const stack = childrenOf(edges, rootId).filter((id) => !hold.has(id));
  while (stack.length) {
    const id = stack.pop() as string;
    if (seen.has(id) || hold.has(id)) continue;
    seen.add(id);
    found.push(id);
    stack.push(...childrenOf(edges, id).filter((next) => !hold.has(next)));
  }
  return found;
}

function journeyRoots(playbook: Omit<Playbook, 'id' | 'updatedAt'>) {
  const login = playbook.nodes.find((node) => node.kind === 'login');
  if (login) return childrenOf(playbook.edges, login.id);
  const targeted = new Set(playbook.edges.map((edge) => edge.target));
  const roots = playbook.nodes.filter((node) => node.kind !== 'login' && !targeted.has(node.id)).map((node) => node.id);
  if (roots.length !== 1) return roots;
  const nested = childrenOf(playbook.edges, roots[0]).filter((id) => playbook.nodes.find((node) => node.id === id)?.kind === 'navigate');
  return [roots[0], ...nested];
}

function pushEdge(edges: PlaybookEdge[], source: string, target: string) {
  edges.push({ id: `edge_rev_${edges.length.toString(36).padStart(4, '0')}`, source, target });
}

function removeJourney(playbook: Omit<Playbook, 'id' | 'updatedAt'>, rootId: string) {
  const siblingOpens = new Set(
    childrenOf(playbook.edges, rootId).filter((id) => playbook.nodes.find((node) => node.id === id)?.kind === 'navigate'),
  );
  const drop = new Set([rootId, ...exclusiveDescendants(playbook.edges, rootId, siblingOpens)]);
  const parents = playbook.edges.filter((edge) => edge.target === rootId).map((edge) => edge.source);
  playbook.nodes = playbook.nodes.filter((node) => !drop.has(node.id));
  playbook.edges = playbook.edges.filter((edge) => !drop.has(edge.source) && !drop.has(edge.target));
  const orphans = [...siblingOpens].filter((id) => playbook.nodes.some((node) => node.id === id) && !playbook.edges.some((edge) => edge.target === id));
  const attach = parents.find((id) => playbook.nodes.some((node) => node.id === id));
  if (attach) {
    for (const orphan of orphans) pushEdge(playbook.edges, attach, orphan);
  } else if (orphans.length > 1) {
    const [first, ...rest] = orphans;
    for (const orphan of rest) pushEdge(playbook.edges, first, orphan);
  }
}

function removeNode(playbook: Omit<Playbook, 'id' | 'updatedAt'>, id: string) {
  const incoming = playbook.edges.filter((edge) => edge.target === id);
  const outgoing = playbook.edges.filter((edge) => edge.source === id);
  playbook.nodes = playbook.nodes.filter((node) => node.id !== id);
  playbook.edges = playbook.edges.filter((edge) => edge.source !== id && edge.target !== id);
  for (const source of incoming) {
    for (const target of outgoing) pushEdge(playbook.edges, source.source, target.target);
  }
}

function branchNodes(playbook: Omit<Playbook, 'id' | 'updatedAt'>, rootId: string) {
  const siblingOpens = new Set(
    childrenOf(playbook.edges, rootId).filter((id) => playbook.nodes.find((node) => node.id === id)?.kind === 'navigate'),
  );
  const ids = new Set([rootId, ...exclusiveDescendants(playbook.edges, rootId, siblingOpens)]);
  return playbook.nodes.filter((node) => ids.has(node.id));
}

function deepest(playbook: Omit<Playbook, 'id' | 'updatedAt'>, rootId: string) {
  const siblingOpens = new Set(
    childrenOf(playbook.edges, rootId).filter((id) => playbook.nodes.find((node) => node.id === id)?.kind === 'navigate'),
  );
  let current = rootId;
  const seen = new Set<string>();
  while (!seen.has(current)) {
    seen.add(current);
    const next = childrenOf(playbook.edges, current).find((id) => !siblingOpens.has(id));
    if (!next) return current;
    current = next;
  }
  return current;
}

/**
 * Change a draft without opening the browser again.
 * A sentence can drop a branch, keep only named branches, turn a path check into an exact path,
 * or add a heading check whose text is already a label or an observed result on the draft.
 */
export function reviseDraft(
  playbook: Omit<Playbook, 'id' | 'updatedAt'>,
  sentence: string,
  observed: string[],
): DraftRevision {
  const text = sentence.replace(/\s+/g, ' ').trim();
  if (!text) return { playbook, summary: '' };
  const draft = clonePlaybook(playbook);
  const notes: string[] = [];
  const clauses = text.split(/\s*(?:\.|;|\bthen\b)\s*/i).map((clause) => clause.trim()).filter(Boolean);

  for (const clause of clauses) {
    const drop = clause.match(/^(?:please\s+)?(?:drop|remove|skip|exclude|without|except|leave out)\s+(.+)$/i);
    const only = clause.match(/^(?:please\s+)?(?:keep\s+)?only\s+(.+)$/i);
    const heading = clause.match(/^(?:please\s+)?(?:check|expect|tighten)(?:\s+the)?\s+heading(?:\s+(?:is|reads|says))?\s+(.+)$/i);
    const exactPath = /\b(exact path|use the path|check the path|path only)\b/i.test(clause);

    if (drop) {
      const terms = drop[1].split(/\s*,\s*|\s+\band\b\s+/i).map((term) => term.replace(/^(?:the|a|an)\s+/i, '').trim()).filter(Boolean);
      const dropped: string[] = [];
      const missed: string[] = [];
      for (const term of terms) {
        const matches = draft.nodes.filter((node) => node.kind !== 'login' && mentionsPhrase(nodeBlob(node), term));
        if (matches.length === 0) {
          missed.push(term);
          continue;
        }
        if (matches.every((node) => /^close\b/i.test(node.name))) {
          for (const node of matches) {
            if (draft.nodes.some((item) => item.id === node.id)) removeNode(draft, node.id);
          }
          dropped.push(term);
          continue;
        }
        const roots = new Set(
          matches
            .filter((node) => !/^close\b/i.test(node.name))
            .map((node) => journeyRoots(draft).find((root) => branchNodes(draft, root).some((item) => item.id === node.id)) ?? node.id),
        );
        for (const root of roots) {
          if (draft.nodes.some((node) => node.id === root)) removeJourney(draft, root);
        }
        dropped.push(term);
      }
      if (dropped.length) notes.push(`Dropped ${dropped.join(', ')}.`);
      if (missed.length) notes.push(`${missed.join(', ')} is not on this draft.`);
      continue;
    }

    if (only) {
      const term = only[1].replace(/^(?:the|a|an)\s+/i, '').trim();
      const roots = journeyRoots(draft);
      const remove = roots.filter((root) => !branchNodes(draft, root).some((node) => mentionsPhrase(nodeBlob(node), term)));
      if (remove.length === roots.length) {
        notes.push(`Nothing on this draft matches “${term}”.`);
        continue;
      }
      for (const root of remove) removeJourney(draft, root);
      notes.push(`Kept only ${term}.`);
      continue;
    }

    if (heading) {
      const requested = heading[1].replace(/[."]+$/g, '').trim();
      const known = observed.find((item) => phrase(item) === phrase(requested));
      if (!known) {
        notes.push(`“${requested}” was not found on this draft.`);
        continue;
      }
      const roots = journeyRoots(draft);
      const root = roots.find((id) => branchNodes(draft, id).some((node) => mentionsPhrase(nodeBlob(node), known)));
      if (!root) {
        notes.push(`No branch is named “${known}”.`);
        continue;
      }
      const already = branchNodes(draft, root).some(
        (node) => node.block.type === 'validation' && node.block.validation === 'text' && phrase(node.block.value) === phrase(known),
      );
      if (already) {
        notes.push(`The heading “${known}” is already checked.`);
        continue;
      }
      const lastId = deepest(draft, root);
      const last = draft.nodes.find((node) => node.id === lastId);
      const id = `node_rev_${draft.nodes.length.toString(36).padStart(4, '0')}`;
      const check = createPlaybookNode('text', id, { x: (last?.position.x ?? 0) + 280, y: last?.position.y ?? 80 });
      check.name = `Text “${known}” appears`;
      if (check.block.type === 'validation') {
        check.block = { ...check.block, condition: 'contains', value: known, target: null, timeoutMs: 8_000, onFailure: 'continue' };
      }
      draft.nodes.push(check);
      pushEdge(draft.edges, lastId, id);
      notes.push(`Added a heading check for “${known}”.`);
      continue;
    }

    if (exactPath) {
      let changed = 0;
      for (const node of draft.nodes) {
        if (node.block.type !== 'validation' || node.block.validation !== 'url' || node.block.condition !== 'contains') continue;
        const value = node.block.value.trim();
        if (!value.startsWith('/') || value.includes('?')) continue;
        node.block = { ...node.block, condition: 'path-is', value };
        node.name = `URL is ${value}`;
        changed += 1;
      }
      notes.push(changed ? `Tightened ${changed} path ${changed === 1 ? 'check' : 'checks'} to an exact path.` : 'No path check could be tightened.');
      continue;
    }

    notes.push('Say which branch to drop, which branch to keep, a heading already on the draft, or to use the exact path.');
  }

  const journeys = draft.nodes.filter((node) => node.kind !== 'login');
  if (journeys.length === 0) return { playbook: null, summary: notes.join(' ') || 'Every branch was dropped.' };
  if (notes.length) draft.description = `${draft.description} Revision: ${notes.join(' ')}`.trim();
  return { playbook: draft, summary: notes.join(' ') };
}
