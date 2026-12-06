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
  /** Set when the sentence asks for a click or a form, which this stage does not run. */
  note?: string;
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

const BUTTON_NOTE = 'This step chooses routes. It does not click buttons or fill forms.';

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

  const buttonAsk = /\b(buttons?|forms?|fields?|inputs?|clicks?|clicking)\b/i.test(text);
  const mainAsk = /\b(main(\s+functionality)?|primary(\s+nav(igation)?)?|top[-\s]?level(\s+nav(igation)?)?|navigation|nav)\b/i.test(text);
  const hereAsk = /\b(this page|stay here|don'?t crawl|do not crawl|no crawl)\b/i.test(text);
  const words = focusWords(text);
  const named = words.length > 0 ? routes.filter((route) => words.some((word) => mentions(route, word))) : [];

  if (words.length > 0) {
    if (named.length === 0) {
      return {
        routes: [],
        summary: 'No mapped route matches that sentence.',
        note: buttonAsk ? BUTTON_NOTE : undefined,
      };
    }
    return {
      routes: named,
      summary: named.length === 1 ? `${named[0].label} only.` : 'Routes named in the sentence.',
      note: buttonAsk ? BUTTON_NOTE : undefined,
    };
  }

  if (mainAsk) {
    const selected = mainRoutes(routes);
    return buttonAsk ? { ...selected, note: BUTTON_NOTE } : selected;
  }

  if (hereAsk || buttonAsk) {
    const current = routes.filter((route) => route.current);
    const chosen = current.length > 0 ? current : routes.slice(0, 1);
    if (chosen.length === 0) return { routes: [], summary: 'No page was open to stay on.', note: buttonAsk ? BUTTON_NOTE : undefined };
    return { routes: chosen, summary: 'This page only.', note: buttonAsk ? BUTTON_NOTE : undefined };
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
