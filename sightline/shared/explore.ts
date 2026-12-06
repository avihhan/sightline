import { createPlaybookNode, type Playbook, type PlaybookEdge, type PlaybookNode } from './playbooks.ts';

export type DiscoveredLink = {
  href: string;
  label: string;
};

export type DiscoveredRoute = {
  url: string;
  path: string;
  label: string;
};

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

  const consider = (href: string, label: string) => {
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
      return;
    }
    byPath.set(path, { url: `${url.origin}${path}`, path, label: cleanLabel(label, path) });
  };

  consider(here.href, '');
  for (const link of links) consider(link.href, link.label);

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

/** Login, when an account is chosen, then one branch per route: open the URL, then check the path. */
export function compileRoutePlaybook(options: {
  startUrl: string;
  accountId: string;
  routes: DiscoveredRoute[];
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

  return {
    name: `Routes on ${host}`,
    description: 'Built from the links on the page after it opened.',
    version: 1,
    executionMode: 'sequential',
    startUrl: options.startUrl,
    expectedOutput: `Each mapped route on ${host} opens.`,
    startDelayMs: 0,
    nodes,
    edges,
  };
}
