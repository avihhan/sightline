import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  ConnectionLineType,
  Controls,
  MarkerType,
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
  type Edge,
  type EdgeChangeset,
  type Node,
  type NodeChangeset,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { inputsNeeded } from '@shared/blocks';
import {
  PLAYBOOK_CATALOG,
  arrangedPositions,
  catalogItem,
  createPlaybookNode,
  createSavedPlaybookNode,
  emptyPlaybook,
  executionOrder,
  isPlaybookKind,
  nodeSummary,
  percyBuildLink,
  validatePlaybook,
  type Playbook,
  type PlaybookKind,
  type PlaybookNode,
  type PlaybookNodeStatus,
  type PlaybookRun,
} from '@shared/playbooks';
import type { BuildingBlock, LibraryBlock, PublicAccount } from '@shared/types';
import { ApiError, api } from '../api';
import { BlockEditor } from '../components/BlockEditor';
import { DelayField } from '../components/DelayField';
import { ThemedSelect } from '../components/ThemedSelect';
import { playbookNodeTypes, type PlaybookNodeData } from '../playbooks/PlaybookNodeView';
import { BLOCK_COLOR, kindStyle } from '../playbooks/blockColor';

const PLAYBOOK_SESSION = 'sightline-playbook-session';

type PlaybookSession = {
  draft: Playbook;
  saved: string;
  selectedId: string | null;
  run: PlaybookRun | null;
};

function readPlaybookSession(): PlaybookSession | null {
  try {
    const raw = sessionStorage.getItem(PLAYBOOK_SESSION);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PlaybookSession;
    if (!parsed?.draft || !Array.isArray(parsed.draft.nodes)) return null;
    return parsed;
  } catch {
    return null;
  }
}

const STATUS_LABEL: Record<PlaybookNodeStatus, string> = {
  'not-started': 'Not started',
  waiting: 'Waiting',
  running: 'Running',
  passed: 'Passed',
  failed: 'Failed',
  skipped: 'Skipped',
  cancelled: 'Cancelled',
  'not-compared': 'Not compared',
};

function categoryOf(kind: PlaybookKind) {
  if (kind === 'saved') return 'Saved';
  return PLAYBOOK_CATALOG.find((group) => group.items.some((item) => item.kind === kind))?.category ?? 'Block';
}

function fingerprint(playbook: Playbook) {
  const { updatedAt: _updatedAt, ...rest } = playbook;
  return JSON.stringify(rest);
}

function flowNode(node: PlaybookNode, status: PlaybookNodeStatus, issue: string | undefined, selected: boolean): Node<PlaybookNodeData> {
  return {
    id: node.id,
    type: 'playbook',
    position: node.position,
    selected,
    style: { width: 220 },
    data: {
      name: node.name,
      summary: nodeSummary(node),
      category: categoryOf(node.kind),
      kind: node.kind,
      status,
      issue,
    },
  };
}

function clusterNodeIds(nodes: PlaybookNode[]) {
  if (!nodes.length) return [];
  const xs = nodes.map((node) => node.position.x).sort((a, b) => a - b);
  const ys = nodes.map((node) => node.position.y).sort((a, b) => a - b);
  const midX = xs[Math.floor(xs.length / 2)];
  const midY = ys[Math.floor(ys.length / 2)];
  const near = nodes.filter((node) => Math.abs(node.position.x - midX) < 1800 && Math.abs(node.position.y - midY) < 1800);
  return (near.length ? near : nodes).map((node) => node.id);
}

function nextBlockPosition(nodes: PlaybookNode[]) {
  if (!nodes.length) return { x: 80, y: 80 };
  const ids = new Set(clusterNodeIds(nodes));
  const group = nodes.filter((node) => ids.has(node.id));
  return {
    x: Math.max(...group.map((node) => node.position.x)) + 280,
    y: Math.min(...group.map((node) => node.position.y)),
  };
}

function PlaybookCanvas({
  draft,
  selectedId,
  focusId,
  fitToken,
  statuses,
  issues,
  onChange,
  onSelect,
  onAddSaved,
}: {
  draft: Playbook;
  selectedId: string | null;
  focusId: string | null;
  fitToken: number;
  statuses: Map<string, PlaybookNodeStatus>;
  issues: Map<string, string>;
  onChange: (playbook: Playbook) => void;
  onSelect: (id: string | null) => void;
  onAddSaved: (libraryId: string, position: { x: number; y: number }) => void;
}) {
  const flow = useReactFlow();
  const nodes = useMemo(
    () => draft.nodes.map((node) => flowNode(node, statuses.get(node.id) ?? 'not-started', issues.get(node.id), node.id === selectedId)),
    [draft.nodes, statuses, issues, selectedId],
  );
  const edges: Edge[] = useMemo(
    () =>
      draft.edges.map((edge) => ({
        id: edge.id,
        source: edge.source,
        target: edge.target,
        type: 'smoothstep',
      })),
    [draft.edges],
  );

  function fitWorkflow() {
    if (!draft.nodes.length) {
      void flow.fitView({ padding: 0.22, duration: 220, maxZoom: 1 });
      return;
    }
    const startX = Math.min(...draft.nodes.map((node) => node.position.x));
    const opening = draft.nodes.filter((node) => node.position.x - startX < 1200);
    void flow.fitView({
      padding: 0.22,
      duration: 220,
      minZoom: 0.85,
      maxZoom: 1,
      nodes: opening.map((node) => ({ id: node.id })),
    });
  }

  useEffect(() => {
    const timer = window.setTimeout(() => fitWorkflow(), 50);
    return () => window.clearTimeout(timer);
  }, [draft.id, fitToken]);

  useEffect(() => {
    if (!focusId) return;
    const frame = requestAnimationFrame(() => {
      void flow.fitView({ nodes: [{ id: focusId }], padding: 0.45, duration: 220, maxZoom: 1 });
    });
    return () => cancelAnimationFrame(frame);
  }, [focusId]);

  function onNodesChange(changes: NodeChangeset<Node<PlaybookNodeData>>) {
    const moved = new Map<string, { x: number; y: number }>();
    for (const change of changes.getByType('position')) {
      if (change.position) moved.set(change.id, change.position);
    }
    const removed = new Set(changes.getByType('remove').map((change) => change.id));
    if (moved.size === 0 && removed.size === 0) return;
    let changed = removed.size > 0;
    const nextNodes = draft.nodes.flatMap((node) => {
      if (removed.has(node.id)) return [];
      const position = moved.get(node.id);
      if (!position || (position.x === node.position.x && position.y === node.position.y)) return [node];
      changed = true;
      return [{ ...node, position }];
    });
    if (!changed) return;
    onChange({
      ...draft,
      nodes: nextNodes,
      edges: removed.size ? draft.edges.filter((edge) => !removed.has(edge.source) && !removed.has(edge.target)) : draft.edges,
    });
    if (selectedId && removed.has(selectedId)) onSelect(null);
  }

  function onEdgesChange(changes: EdgeChangeset) {
    const removed = new Set(changes.getByType('remove').map((change) => change.id));
    if (removed.size === 0) return;
    onChange({ ...draft, edges: draft.edges.filter((edge) => !removed.has(edge.id)) });
  }

  function closesLoop(source: string, target: string) {
    const next = new Map<string, string[]>();
    for (const edge of draft.edges) {
      const list = next.get(edge.source) ?? [];
      list.push(edge.target);
      next.set(edge.source, list);
    }
    const seen = new Set<string>();
    const stack = [target];
    while (stack.length) {
      const current = stack.pop()!;
      if (current === source) return true;
      if (seen.has(current)) continue;
      seen.add(current);
      stack.push(...(next.get(current) ?? []));
    }
    return false;
  }

  function onConnect(connection: Connection) {
    if (!connection.source || !connection.target || connection.source === connection.target) return;
    if (closesLoop(connection.source, connection.target)) return;
    if (draft.edges.some((edge) => edge.source === connection.source && edge.target === connection.target)) return;
    onChange({
      ...draft,
      edges: [...draft.edges, { id: `edge_${crypto.randomUUID().slice(0, 8)}`, source: connection.source, target: connection.target }],
    });
  }

  function onDrop(event: React.DragEvent) {
    event.preventDefault();
    const token = event.dataTransfer.getData('application/sightline-block');
    const position = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    if (token.startsWith('saved:')) {
      onAddSaved(token.slice('saved:'.length), position);
      return;
    }
    if (!isPlaybookKind(token)) return;
    const node = createPlaybookNode(token, `node_${crypto.randomUUID().slice(0, 8)}`, position);
    onChange({ ...draft, nodes: [...draft.nodes, node] });
    onSelect(node.id);
  }

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={playbookNodeTypes}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onConnect={onConnect}
      onNodeClick={(_event, node) => onSelect(node.id)}
      onPaneClick={() => onSelect(null)}
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
      }}
      onDrop={onDrop}
      deleteKeyCode="Delete"
      autoPanOnNodeFocus={false}
      panOnScroll
      selectionOnDrag={false}
      connectionLineType={ConnectionLineType.SmoothStep}
      minZoom={0.25}
      maxZoom={1.35}
      defaultEdgeOptions={{
        type: 'smoothstep',
        style: { stroke: '#00e783', strokeWidth: 1.6 },
        markerEnd: { type: MarkerType.ArrowClosed, color: '#00e783', width: 16, height: 16 },
      }}
      connectionLineStyle={{ stroke: '#00e783', strokeWidth: 1.6 }}
    >
      <Background color="rgba(255,255,255,0.07)" gap={22} />
      <Controls showInteractive={false} position="bottom-left" />
      <MiniMap
        position="bottom-right"
        pannable
        zoomable
        bgColor="#09130f"
        maskColor="rgba(7, 16, 13, 0.72)"
        nodeColor={(node) => (node.data?.issue ? '#ff8d8d' : BLOCK_COLOR[(node.data as PlaybookNodeData | undefined)?.kind ?? 'click'])}
      />
      <Panel position="top-left">
        <button type="button" className="canvas-fit" onClick={fitWorkflow}>
          Fit workflow
        </button>
      </Panel>
    </ReactFlow>
  );
}

export function Playbooks({
  accounts,
  library,
  visible,
  initialPlaybookId,
  onDirty,
  onRunning,
  onSaved,
  onError,
}: {
  accounts: PublicAccount[];
  library: LibraryBlock[];
  visible: boolean;
  initialPlaybookId?: string | null;
  onDirty: (dirty: boolean) => void;
  onRunning: (running: boolean) => void;
  onSaved: () => Promise<void>;
  onError: (message: string | null) => void;
}) {
  const restored = useState(readPlaybookSession)[0];
  const [playbooks, setPlaybooks] = useState<Playbook[]>([]);
  const [draft, setDraft] = useState<Playbook>(restored?.draft ?? emptyPlaybook(''));
  const [saved, setSaved] = useState(restored?.saved ?? fingerprint(emptyPlaybook('')));
  const [selectedId, setSelectedId] = useState<string | null>(restored?.selectedId ?? null);
  const [run, setRun] = useState<PlaybookRun | null>(restored?.run ?? null);
  const [activeRunId, setActiveRunId] = useState<string | null>(restored?.run?.status === 'running' ? restored.run.id : null);
  const [saving, setSaving] = useState(false);
  const [openGroups, setOpenGroups] = useState<string[]>([...PLAYBOOK_CATALOG.map((group) => group.category), 'Saved blocks']);
  const [settingsCollapsed, setSettingsCollapsed] = useState(() => {
    try {
      return localStorage.getItem('sightline-block-settings') === 'collapsed';
    } catch {
      return false;
    }
  });

  function toggleSettings() {
    setSettingsCollapsed((collapsed) => {
      const next = !collapsed;
      try {
        localStorage.setItem('sightline-block-settings', next ? 'collapsed' : 'open');
      } catch {
        // The panel still changes for this visit when storage is blocked.
      }
      return next;
    });
  }

  const runGeneration = useRef(0);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [fitToken, setFitToken] = useState(0);
  const dirty = fingerprint(draft) !== saved;
  const issues = useMemo(() => (draft.id ? validatePlaybook(draft, library) : []), [draft, library]);
  const issueByNode = useMemo(() => {
    const map = new Map<string, string>();
    for (const issue of issues) {
      if (issue.nodeId && !map.has(issue.nodeId)) map.set(issue.nodeId, issue.message);
    }
    return map;
  }, [issues]);
  const statuses = useMemo(() => new Map((run?.nodes ?? []).map((node) => [node.nodeId, node.status])), [run]);
  const selected = draft.nodes.find((node) => node.id === selectedId) ?? null;
  const selectedResult = run?.nodes.find((node) => node.nodeId === selectedId) ?? null;

  useEffect(() => {
    onDirty(dirty);
  }, [dirty, onDirty]);

  useEffect(() => {
    try {
      sessionStorage.setItem(PLAYBOOK_SESSION, JSON.stringify({ draft, saved, selectedId, run }));
    } catch {
      // The open playbook still stays on screen when storage is full.
    }
  }, [draft, saved, selectedId, run]);

  useEffect(() => {
    if (!visible) return;
    setFitToken((token) => token + 1);
  }, [visible]);

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!dirty) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  useEffect(() => {
    onRunning(Boolean(activeRunId));
  }, [activeRunId, onRunning]);

  useEffect(() => {
    api.playbooks().then(setPlaybooks).catch((reason: Error) => onError(reason.message));
  }, [onError]);

  useEffect(() => {
    if (!initialPlaybookId) return;
    let cancel = false;
    api
      .playbooks()
      .then((list) => {
        if (cancel) return;
        setPlaybooks(list);
        const found = list.find((playbook) => playbook.id === initialPlaybookId);
        if (found) load(found, null);
      })
      .catch((reason: Error) => onError(reason.message));
    return () => {
      cancel = true;
    };
  }, [initialPlaybookId]);

  useEffect(() => {
    if (!activeRunId) return;
    let stop = false;
    let timer = 0;
    const poll = async () => {
      const generation = runGeneration.current;
      try {
        const next = await api.playbookRun(activeRunId);
        if (stop || generation !== runGeneration.current) return;
        setRun(next);
        if (next.status === 'running') timer = window.setTimeout(() => void poll(), 800);
        else setActiveRunId(null);
      } catch {
        if (!stop && generation === runGeneration.current) timer = window.setTimeout(() => void poll(), 800);
      }
    };
    void poll();
    return () => {
      stop = true;
      window.clearTimeout(timer);
    };
  }, [activeRunId]);

  function confirmLeave() {
    return !dirty || window.confirm('This playbook has unsaved changes. Leave without saving?');
  }

  function load(playbook: Playbook, result: PlaybookRun | null) {
    setDraft(playbook);
    setSaved(fingerprint(playbook));
    setSelectedId(null);
    setRun(result);
    setActiveRunId(result?.status === 'running' ? result.id : null);
  }

  async function choose(id: string) {
    if (id === draft.id) return;
    if (!confirmLeave()) return;
    onError(null);
    if (!id) {
      load(emptyPlaybook(''), null);
      return;
    }
    const playbook = playbooks.find((item) => item.id === id);
    if (!playbook) return;
    const latest = await api.latestPlaybookRun(id).catch(() => null);
    load(playbook, latest?.status === 'running' ? latest : null);
  }

  function addKind(kind: PlaybookKind, position = nextBlockPosition(draft.nodes)) {
    const node = createPlaybookNode(kind, `node_${crypto.randomUUID().slice(0, 8)}`, position);
    setDraft({ ...draft, nodes: [...draft.nodes, node] });
    setSelectedId(node.id);
  }

  function addSaved(libraryId: string, position = nextBlockPosition(draft.nodes)) {
    const saved = library.find((item) => item.id === libraryId);
    if (!saved) return;
    const node = createSavedPlaybookNode(saved, `node_${crypto.randomUUID().slice(0, 8)}`, position);
    setDraft({ ...draft, nodes: [...draft.nodes, node] });
    setSelectedId(node.id);
  }

  function updateNode(next: PlaybookNode) {
    setDraft({ ...draft, nodes: draft.nodes.map((node) => (node.id === next.id ? next : node)) });
  }

  function duplicateNode() {
    if (!selected) return;
    const id = `node_${crypto.randomUUID().slice(0, 8)}`;
    const copy: PlaybookNode = {
      ...selected,
      id,
      name: `${selected.name} copy`,
      position: { x: selected.position.x + 48, y: selected.position.y + 48 },
      block: { ...selected.block, id },
    };
    setDraft({ ...draft, nodes: [...draft.nodes, copy] });
    setSelectedId(id);
  }

  function removeNode() {
    if (!selected) return;
    setDraft({
      ...draft,
      nodes: draft.nodes.filter((node) => node.id !== selected.id),
      edges: draft.edges.filter((edge) => edge.source !== selected.id && edge.target !== selected.id),
    });
    setSelectedId(null);
  }

  async function save() {
    setSaving(true);
    onError(null);
    try {
      const stored = draft.id ? await api.updatePlaybook(draft) : await api.createPlaybook(draft);
      setPlaybooks(await api.playbooks());
      load(stored, run?.status === 'running' && run.playbookId === stored.id ? run : null);
      await onSaved();
      return stored;
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : 'Could not save the playbook.');
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function resetRun() {
    runGeneration.current += 1;
    if (activeRunId && run?.status === 'running') {
      await api.cancelPlaybookRun(activeRunId).catch(() => undefined);
    }
    setActiveRunId(null);
    setRun(null);
  }

  async function execute() {
    const stored = await save();
    if (!stored) return;
    const problems = validatePlaybook(stored, library);
    if (problems.length) {
      const stray = problems.find((issue) => issue.nodeId);
      if (stray?.nodeId) setSelectedId(stray.nodeId);
      return;
    }
    try {
      const started = await api.runPlaybook(stored.id);
      setActiveRunId(started.runId);
      setRun({
        id: started.runId,
        playbookId: stored.id,
        playbookName: stored.name,
        startedAt: new Date().toISOString(),
        status: 'running',
        nodes: executionOrder(stored).map((node) => ({ nodeId: node.id, status: 'waiting' })),
      });
    } catch (reason) {
      if (reason instanceof ApiError && reason.issues.length) onError(reason.issues[0].message);
      else onError(reason instanceof Error ? reason.message : 'The playbook could not run.');
    }
  }

  async function duplicate() {
    if (!draft.id) return;
    if (!confirmLeave()) return;
    const copy = await api.duplicatePlaybook(draft.id);
    setPlaybooks(await api.playbooks());
    await onSaved();
    load(copy, null);
  }

  async function remove() {
    if (!draft.id) {
      load(emptyPlaybook(''), null);
      return;
    }
    if (!window.confirm(`Delete “${draft.name}”?`)) return;
    await api.deletePlaybook(draft.id);
    setPlaybooks(await api.playbooks());
    await onSaved();
    load(emptyPlaybook(''), null);
  }

  const percyUrl = percyBuildLink(run?.percyUrl);

  return (
    <ReactFlowProvider>
      <div className="playbook-builder">
        <header className="playbook-toolbar">
          <ThemedSelect
            label="Playbook"
            value={draft.id}
            placeholder="New playbook"
            options={playbooks.map((playbook) => ({ value: playbook.id, label: playbook.name }))}
            onChange={(id) => void choose(id)}
          />
          <button type="button" className="button quiet" onClick={() => void choose('')}>
            New
          </button>
          <input aria-label="Playbook name" value={draft.name} placeholder="Playbook name" onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
          <input aria-label="Start URL" value={draft.startUrl} placeholder="https://start" onChange={(event) => setDraft({ ...draft, startUrl: event.target.value })} />
          <input
            aria-label="Routes this playbook covers"
            value={(draft.routes ?? []).join(', ')}
            placeholder="/, /#skills"
            onChange={(event) => {
              const value = event.target.value;
              const parts = value.split(',');
              const routes: string[] = [];
              parts.forEach((part, index) => {
                const trimmed = part.trim();
                if (trimmed) routes.push(trimmed);
                else if (index === parts.length - 1 && value.trimEnd().endsWith(',')) routes.push('');
              });
              setDraft({ ...draft, routes });
            }}
          />
          <input
            aria-label="What this playbook confirms"
            value={draft.expectedOutput}
            placeholder="What this playbook should confirm"
            onChange={(event) => setDraft({ ...draft, expectedOutput: event.target.value })}
          />
          <span className={`save-state${dirty ? ' dirty' : ''}`}>{dirty ? 'Unsaved changes' : 'Saved'}</span>
          <button
            type="button"
            className="button quiet"
            onClick={() => {
              const positions = arrangedPositions(draft);
              setDraft({ ...draft, nodes: draft.nodes.map((node) => ({ ...node, position: positions[node.id] ?? node.position })) });
              setFitToken((token) => token + 1);
            }}
          >
            Arrange
          </button>
          <button type="button" className="button" disabled={saving} onClick={() => void save()}>
            {saving ? 'Saving…' : 'Save'}
          </button>
          <button type="button" className="button primary" disabled={saving || run?.status === 'running'} onClick={() => void execute()}>
            {run?.status === 'running' ? 'Running…' : 'Execute'}
          </button>
          {run?.status === 'running' && activeRunId ? (
            <button type="button" className="button danger" onClick={() => void api.cancelPlaybookRun(activeRunId)}>
              Cancel
            </button>
          ) : null}
          <button type="button" className="button quiet" disabled={!run} onClick={() => void resetRun()}>
            Refresh
          </button>
          <button type="button" className="button quiet" disabled={!draft.id} onClick={() => void duplicate()}>
            Duplicate
          </button>
          <button type="button" className="button danger" onClick={() => void remove()}>
            Delete
          </button>
        </header>
        <input
          className="playbook-description"
          aria-label="Description"
          value={draft.description}
          placeholder="Optional description"
          onChange={(event) => setDraft({ ...draft, description: event.target.value })}
        />
        {percyUrl ? (
          <p className="percy-link">
            <a href={percyUrl} target="_blank" rel="noreferrer">
              Open this run in Percy
            </a>
            <span>The visual diff stays in Percy.</span>
          </p>
        ) : null}
        {issues.length ? (
          <ul className="playbook-issues">
            {issues.map((issue, index) => (
              <li key={`${issue.nodeId ?? 'playbook'}-${index}`}>
                {issue.nodeId ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedId(issue.nodeId ?? null);
                      setFocusId(issue.nodeId ?? null);
                    }}
                  >
                    {issue.message}
                  </button>
                ) : (
                  issue.message
                )}
              </li>
            ))}
          </ul>
        ) : null}
        <div className={`playbook-body${settingsCollapsed ? ' settings-collapsed' : ''}`}>
          <aside className="playbook-library">
            <h2>Block library</h2>
            <p>Drag a block onto the canvas, or click it to add it. Saved blocks come from the Blocks page.</p>
            {PLAYBOOK_CATALOG.map((group) => (
              <section key={group.category}>
                <button
                  type="button"
                  className="playbook-category"
                  aria-expanded={openGroups.includes(group.category)}
                  onClick={() =>
                    setOpenGroups((current) =>
                      current.includes(group.category) ? current.filter((item) => item !== group.category) : [...current, group.category],
                    )
                  }
                >
                  {group.category}
                </button>
                {openGroups.includes(group.category)
                  ? group.items.map((item) => (
                      <button
                        key={item.kind}
                        type="button"
                        className="library-block"
                        style={kindStyle(item.kind)}
                        draggable
                        onDragStart={(event) => {
                          event.dataTransfer.setData('application/sightline-block', item.kind);
                          event.dataTransfer.effectAllowed = 'move';
                        }}
                        onClick={() => addKind(item.kind)}
                      >
                        <BlockMark kind={item.kind} />
                        <span>
                          <strong>{item.name}</strong>
                          <small>{item.description}</small>
                        </span>
                      </button>
                    ))
                  : null}
              </section>
            ))}
            <section>
              <button
                type="button"
                className="playbook-category"
                aria-expanded={openGroups.includes('Saved blocks')}
                onClick={() =>
                  setOpenGroups((current) =>
                    current.includes('Saved blocks') ? current.filter((item) => item !== 'Saved blocks') : [...current, 'Saved blocks'],
                  )
                }
              >
                Saved blocks
              </button>
              {openGroups.includes('Saved blocks') ? (
                library.length ? (
                  library.map((block) => (
                    <button
                      key={block.id}
                      type="button"
                      className="library-block"
                      style={kindStyle('saved')}
                      draggable
                      onDragStart={(event) => {
                        event.dataTransfer.setData('application/sightline-block', `saved:${block.id}`);
                        event.dataTransfer.effectAllowed = 'move';
                      }}
                      onClick={() => addSaved(block.id)}
                    >
                      <BlockMark kind="saved" />
                      <span>
                        <strong>{block.name}</strong>
                        <small>{block.description || `${block.steps.length} step${block.steps.length === 1 ? '' : 's'}`}</small>
                      </span>
                    </button>
                  ))
                ) : (
                  <p>Save a sequence on the Blocks page, then add it here.</p>
                )
              ) : null}
            </section>
          </aside>
          <div className="playbook-canvas">
            <PlaybookCanvas
              draft={draft}
              selectedId={selectedId}
              focusId={focusId}
              fitToken={fitToken}
              statuses={statuses}
              issues={issueByNode}
              onChange={setDraft}
              onSelect={setSelectedId}
              onAddSaved={addSaved}
            />
          </div>
          <aside className={`playbook-config${settingsCollapsed ? ' collapsed' : ''}`}>
            {settingsCollapsed ? (
              <SettingsToggle collapsed onClick={toggleSettings} />
            ) : selected ? (
              <>
                <div className="playbook-config-head">
                  <h2>{catalogItem(selected.kind).name}</h2>
                  <div className="editor-actions">
                    <button type="button" className="button quiet small" onClick={duplicateNode}>
                      Duplicate
                    </button>
                    <button type="button" className="button danger small" onClick={removeNode}>
                      Delete
                    </button>
                    <SettingsToggle collapsed={false} onClick={toggleSettings} />
                  </div>
                </div>
                <label className="field-row">
                  <span className="field-label">Block name</span>
                  <input value={selected.name} onChange={(event) => updateNode({ ...selected, name: event.target.value })} />
                </label>
                {selected.block.type === 'wait' ? (
                  <DelayField
                    label="Wait"
                    hint="Sightline pauses for this long, then runs the next block."
                    value={selected.block.delayMs}
                    onChange={(delayMs) => updateNode({ ...selected, block: { ...selected.block, delayMs } })}
                  />
                ) : selected.block.type === 'saved' ? (
                  <SavedBlockFields
                    node={selected}
                    library={library}
                    onChange={(block) => updateNode({ ...selected, block })}
                  />
                ) : selected.block.type === 'visual' ? (
                  <>
                    <label className="field-row">
                      <span className="field-label">Snapshot name</span>
                      <input
                        aria-label="Snapshot name"
                        value={selected.block.snapshot}
                        placeholder="Products page"
                        onChange={(event) => {
                          const block = selected.block;
                          if (block.type !== 'visual') return;
                          updateNode({ ...selected, block: { ...block, snapshot: event.target.value } });
                        }}
                      />
                    </label>
                    <p className="hint">
                      {selected.block.scope
                        ? `Percy compares ${selected.block.caption || 'this region'} with the approved snapshot of this name. The rest of the page stays out of the picture, and the report outlines that region.`
                        : 'Percy compares this name with the approved snapshot. After a click, Percy compares that control and the report outlines it. With no click before this block, the snapshot is the full page at 1280 pixels wide.'}
                      {' '}Sightline starts Percy for the run and finishes that build when the run ends. Put PERCY_TOKEN in sightline/.env. The token is not saved in the playbook.
                    </p>
                    <DelayField
                      label="Wait before this block"
                      hint="Sightline waits, then sends the snapshot."
                      value={selected.block.delayMs ?? 0}
                      onChange={(delayMs) => {
                        const block = selected.block;
                        if (block.type !== 'visual') return;
                        updateNode({ ...selected, block: { ...block, delayMs } });
                      }}
                    />
                  </>
                ) : (
                  <BlockEditor
                    block={selected.block}
                    accounts={accounts}
                    onChange={(block) => updateNode({ ...selected, block: { ...block, id: selected.id } as BuildingBlock })}
                  />
                )}
                {selectedResult && selectedResult.status !== 'not-started' && selectedResult.status !== 'waiting' ? (
                  <div className="playbook-result">
                    <h3>{STATUS_LABEL[selectedResult.status]}</h3>
                    {selectedResult.durationMs !== undefined ? <p>Duration {(selectedResult.durationMs / 1000).toFixed(1)}s</p> : null}
                    {selectedResult.startedAt ? <p>Started {new Date(selectedResult.startedAt).toLocaleTimeString()}</p> : null}
                    {selectedResult.finishedAt ? <p>Finished {new Date(selectedResult.finishedAt).toLocaleTimeString()}</p> : null}
                    {selectedResult.message ? <p>{selectedResult.message}</p> : null}
                    {selectedResult.error ? <p className="reason">{selectedResult.error}</p> : null}
                    <div className="playbook-shots">
                      {selectedResult.startScreenshot ? (
                        <a href={selectedResult.startScreenshot} target="_blank" rel="noreferrer">
                          <img src={selectedResult.startScreenshot} alt={`Start of ${selected.name}`} />
                          <span>Start</span>
                        </a>
                      ) : null}
                      {selectedResult.endScreenshot ? (
                        <a href={selectedResult.endScreenshot} target="_blank" rel="noreferrer">
                          <img src={selectedResult.endScreenshot} alt={selectedResult.endScreenshot.includes('-marked.png') ? `${selected.name} with the control outlined` : `End of ${selected.name}`} />
                          <span>{selectedResult.endScreenshot.includes('-marked.png') ? 'Outlined' : 'End'}</span>
                        </a>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </>
            ) : (
              <div className="playbook-config-empty">
                <div className="playbook-config-head">
                  <h2>Block settings</h2>
                  <SettingsToggle collapsed={false} onClick={toggleSettings} />
                </div>
                <p>Select a block on the canvas to name it, choose its target, and set the timeout, wait, and failure behavior.</p>
              </div>
            )}
          </aside>
        </div>
      </div>
    </ReactFlowProvider>
  );
}

function SavedBlockFields({
  node,
  library,
  onChange,
}: {
  node: PlaybookNode;
  library: LibraryBlock[];
  onChange: (block: PlaybookNode['block']) => void;
}) {
  const block = node.block;
  if (block.type !== 'saved') return null;
  const saved = library.find((item) => item.id === block.libraryId);
  const names = saved ? inputsNeeded(saved.steps) : Object.keys(block.inputs);
  return (
    <>
      <DelayField
        label="Wait before this block"
        hint="Sightline pauses, then runs the saved steps in order."
        value={block.delayMs ?? 0}
        onChange={(delayMs) => onChange({ ...block, delayMs })}
      />
      {saved ? (
        <p className="hint">
          {saved.steps.length} step{saved.steps.length === 1 ? '' : 's'} from {saved.name}. Edit the steps on the Blocks page.
        </p>
      ) : (
        <p className="reason">This saved block has been deleted.</p>
      )}
      {names.map((name) => (
        <label className="field-row" key={name}>
          <span className="field-label">{`{{${name}}}`}</span>
          <input
            value={block.inputs[name] ?? ''}
            onChange={(event) => onChange({ ...block, inputs: { ...block.inputs, [name]: event.target.value } })}
          />
        </label>
      ))}
    </>
  );
}

function SettingsToggle({ collapsed, onClick }: { collapsed: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      className="nav-toggle"
      aria-expanded={!collapsed}
      aria-label={collapsed ? 'Expand block settings' : 'Collapse block settings'}
      title={collapsed ? 'Expand block settings' : 'Collapse block settings'}
      onClick={onClick}
    >
      <svg className="nav-icon" viewBox="0 0 24 24" aria-hidden="true">
        <path d={collapsed ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6'} />
      </svg>
    </button>
  );
}

function BlockMark({ kind }: { kind: PlaybookKind }) {
  return (
    <svg className="block-mark" viewBox="0 0 24 24" aria-hidden="true">
      <path d={markPath(kind)} />
    </svg>
  );
}

function markPath(kind: PlaybookKind) {
  if (kind === 'login' || kind === 'saved') return 'M12 12a4 4 0 1 0-4-4 4 4 0 0 0 4 4zm-7 8a7 7 0 0 1 14 0';
  if (kind === 'navigate') return 'M5 12h12m-4-5 5 5-5 5';
  if (kind === 'wait') return 'M12 7v5l3 2M12 21a9 9 0 1 0-9-9 9 9 0 0 0 9 9';
  if (kind === 'visual') return 'M4 6h16v12H4zM8 14l2.5-3 2 2.2L16 9l2 4';
  if (kind === 'click' || kind === 'press') return 'M8 4v9l-2 1 6 8 2-1-4-6h5z';
  if (kind === 'fill' || kind === 'save-text') return 'M5 19l1-4L16 5l3 3L9 18z';
  return 'M5 12l5 5L20 7';
}