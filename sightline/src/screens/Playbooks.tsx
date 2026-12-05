import { useEffect, useMemo, useState } from 'react';
import {
  Background,
  Controls,
  MarkerType,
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
import {
  PLAYBOOK_CATALOG,
  arrangedPositions,
  catalogItem,
  createPlaybookNode,
  emptyPlaybook,
  executionOrder,
  isPlaybookKind,
  nodeSummary,
  validatePlaybook,
  type Playbook,
  type PlaybookKind,
  type PlaybookNode,
  type PlaybookNodeStatus,
  type PlaybookRun,
} from '@shared/playbooks';
import type { BuildingBlock, PublicAccount } from '@shared/types';
import { ApiError, api } from '../api';
import { BlockEditor } from '../components/BlockEditor';
import { DelayField } from '../components/DelayField';
import { ThemedSelect } from '../components/ThemedSelect';
import { playbookNodeTypes, type PlaybookNodeData } from '../playbooks/PlaybookNodeView';

const STATUS_LABEL: Record<PlaybookNodeStatus, string> = {
  'not-started': 'Not started',
  waiting: 'Waiting',
  running: 'Running',
  passed: 'Passed',
  failed: 'Failed',
  skipped: 'Skipped',
  cancelled: 'Cancelled',
};

function categoryOf(kind: PlaybookKind) {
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
    data: {
      name: node.name,
      summary: nodeSummary(node),
      category: categoryOf(node.kind),
      status,
      issue,
    },
  };
}

function PlaybookCanvas({
  draft,
  selectedId,
  statuses,
  issues,
  onChange,
  onSelect,
}: {
  draft: Playbook;
  selectedId: string | null;
  statuses: Map<string, PlaybookNodeStatus>;
  issues: Map<string, string>;
  onChange: (playbook: Playbook) => void;
  onSelect: (id: string | null) => void;
}) {
  const flow = useReactFlow();
  const nodes = draft.nodes.map((node) => flowNode(node, statuses.get(node.id) ?? 'not-started', issues.get(node.id), node.id === selectedId));
  const edges: Edge[] = draft.edges.map((edge) => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
  }));

  useEffect(() => {
    const frame = requestAnimationFrame(() => flow.fitView({ padding: 0.3, duration: 150 }));
    return () => cancelAnimationFrame(frame);
  }, [draft.nodes.length]);

  function onNodesChange(changes: NodeChangeset<Node<PlaybookNodeData>>) {
    const positional = changes.getByType('position');
    const removedChanges = changes.getByType('remove');
    if (positional.length === 0 && removedChanges.length === 0) return;
    const moved = changes.applyTo(nodes);
    const removed = new Set(removedChanges.map((change) => change.id));
    onChange({
      ...draft,
      nodes: moved.flatMap((item) => {
        const existing = draft.nodes.find((node) => node.id === item.id);
        return existing ? [{ ...existing, position: item.position }] : [];
      }),
      edges: draft.edges.filter((edge) => !removed.has(edge.source) && !removed.has(edge.target)),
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
    const kind = event.dataTransfer.getData('application/sightline-block');
    if (!isPlaybookKind(kind)) return;
    const position = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    const node = createPlaybookNode(kind, `node_${crypto.randomUUID().slice(0, 8)}`, position);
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
      fitView
      defaultEdgeOptions={{
        style: { stroke: '#00e783', strokeWidth: 1.6 },
        markerEnd: { type: MarkerType.ArrowClosed, color: '#00e783' },
      }}
      connectionLineStyle={{ stroke: '#00e783', strokeWidth: 1.6 }}
    >
      <Background color="rgba(255,255,255,0.08)" gap={24} />
      <Controls showInteractive={false} />
    </ReactFlow>
  );
}

export function Playbooks({
  accounts,
  onDirty,
  onError,
}: {
  accounts: PublicAccount[];
  onDirty: (dirty: boolean) => void;
  onError: (message: string | null) => void;
}) {
  const [playbooks, setPlaybooks] = useState<Playbook[]>([]);
  const [draft, setDraft] = useState<Playbook>(emptyPlaybook(''));
  const [saved, setSaved] = useState(fingerprint(emptyPlaybook('')));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [run, setRun] = useState<PlaybookRun | null>(null);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [openGroups, setOpenGroups] = useState<string[]>(PLAYBOOK_CATALOG.map((group) => group.category));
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

  const dirty = fingerprint(draft) !== saved;
  const issues = useMemo(() => (draft.id ? validatePlaybook(draft) : []), [draft]);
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
    const warn = (event: BeforeUnloadEvent) => {
      if (!dirty) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  useEffect(() => {
    api.playbooks().then(setPlaybooks).catch((reason: Error) => onError(reason.message));
  }, [onError]);

  useEffect(() => {
    if (!activeRunId) return;
    let stop = false;
    let timer = 0;
    const poll = async () => {
      try {
        const next = await api.playbookRun(activeRunId);
        if (stop) return;
        setRun(next);
        if (next.status === 'running') timer = window.setTimeout(() => void poll(), 800);
        else setActiveRunId(null);
      } catch {
        if (!stop) timer = window.setTimeout(() => void poll(), 800);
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
    load(playbook, latest);
  }

  function addKind(kind: PlaybookKind, position = { x: 80 + draft.nodes.length * 280, y: 80 }) {
    const node = createPlaybookNode(kind, `node_${crypto.randomUUID().slice(0, 8)}`, position);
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
      load(stored, draft.id ? run : null);
      return stored;
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : 'Could not save the playbook.');
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function execute() {
    const stored = await save();
    if (!stored) return;
    const problems = validatePlaybook(stored);
    if (problems.length) {
      onError(problems[0].message);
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
    load(emptyPlaybook(''), null);
  }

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
        {issues.length ? (
          <ul className="playbook-issues">
            {issues.map((issue, index) => (
              <li key={`${issue.nodeId ?? 'playbook'}-${index}`}>{issue.message}</li>
            ))}
          </ul>
        ) : null}
        <div className={`playbook-body${settingsCollapsed ? ' settings-collapsed' : ''}`}>
          <aside className="playbook-library">
            <h2>Block library</h2>
            <p>Drag a block onto the canvas, or click it to add it. Only blocks Sightline can run are listed.</p>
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
          </aside>
          <div className="playbook-canvas">
            <PlaybookCanvas draft={draft} selectedId={selectedId} statuses={statuses} issues={issueByNode} onChange={setDraft} onSelect={setSelectedId} />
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
                          <img src={selectedResult.endScreenshot} alt={`End of ${selected.name}`} />
                          <span>End</span>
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
  if (kind === 'login') return 'M12 12a4 4 0 1 0-4-4 4 4 0 0 0 4 4zm-7 8a7 7 0 0 1 14 0';
  if (kind === 'navigate') return 'M5 12h12m-4-5 5 5-5 5';
  if (kind === 'wait') return 'M12 7v5l3 2M12 21a9 9 0 1 0-9-9 9 9 0 0 0 9 9';
  if (kind === 'click' || kind === 'press') return 'M8 4v9l-2 1 6 8 2-1-4-6h5z';
  if (kind === 'fill' || kind === 'save-text') return 'M5 19l1-4L16 5l3 3L9 18z';
  return 'M5 12l5 5L20 7';
}
