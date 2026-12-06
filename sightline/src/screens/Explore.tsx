import { useEffect, useMemo, useState } from 'react';
import {
  compileControlPlaybook,
  compileRoutePlaybook,
  reviseDraft,
  selectRoutes,
  wantsControlProbe,
  type DiscoveredRoute,
  type ExploredControl,
} from '@shared/explore';
import type { Playbook } from '@shared/playbooks';
import type { PublicAccount } from '@shared/types';
import { ApiError, api } from '../api';
import { ThemedSelect } from '../components/ThemedSelect';

type RouteMap = {
  id: string;
  status: 'running' | 'ready' | 'failed';
  error?: string;
  startUrl: string;
  accountId: string;
  instruction: string;
  routes: DiscoveredRoute[];
  controls: ExploredControl[];
  probedPaths: string[];
  probed: boolean;
  playbook: Omit<Playbook, 'id' | 'updatedAt'> | null;
};

const EXAMPLES = ['Test all URL routes', 'Test the main functionality', 'Test all buttons on this page'];
const REVISIONS = ['Drop Help', 'Keep only Activity', 'Check the heading Collectors', 'Use the exact path'];

export function Explore({
  accounts,
  onRunning,
  onSaved,
  onOpenPlaybook,
  onError,
}: {
  accounts: PublicAccount[];
  onRunning: (running: boolean) => void;
  onSaved: () => Promise<void>;
  onOpenPlaybook: (id: string) => void;
  onError: (message: string | null) => void;
}) {
  const [startUrl, setStartUrl] = useState('https://');
  const [accountId, setAccountId] = useState('');
  const [maxPages, setMaxPages] = useState('12');
  const [instruction, setInstruction] = useState('Test all URL routes');
  const [revisionText, setRevisionText] = useState('');
  const [mapId, setMapId] = useState<string | null>(null);
  const [map, setMap] = useState<RouteMap | null>(null);
  const [saving, setSaving] = useState(false);
  const selection = useMemo(() => selectRoutes(map?.routes ?? [], instruction), [map?.routes, instruction]);
  const probeMode = wantsControlProbe(instruction);
  const visibleControls = useMemo(() => {
    if (!map?.probed) return [];
    const paths = new Set(selection.routes.map((route) => route.path));
    return map.controls.filter((control) => paths.has(control.pagePath));
  }, [map, selection.routes]);
  const draft = useMemo(() => {
    if (!map || map.status !== 'ready' || selection.routes.length === 0) return null;
    if (probeMode) {
      const kept = visibleControls.filter((control) => control.status === 'kept');
      if (!map.probed || kept.length === 0) return null;
      return compileControlPlaybook({ startUrl: map.startUrl, accountId: map.accountId, controls: kept });
    }
    return compileRoutePlaybook({
      startUrl: map.startUrl,
      accountId: map.accountId,
      routes: selection.routes,
      summary: selection.summary,
    });
  }, [map, probeMode, selection, visibleControls]);
  const observed = useMemo(() => {
    const labels = (map?.routes ?? []).map((route) => route.label);
    const controls = map?.controls ?? [];
    return [
      ...labels,
      ...controls.map((control) => control.name),
      ...controls.flatMap((control) => (control.outcome?.kind === 'text' ? [control.outcome.text] : [])),
    ];
  }, [map]);
  const revision = useMemo(() => (draft ? reviseDraft(draft, revisionText, observed) : { playbook: null, summary: '' }), [draft, revisionText, observed]);
  const savedDraft = revision.playbook;

  useEffect(() => {
    onRunning(map?.status === 'running');
  }, [map?.status, onRunning]);

  useEffect(() => {
    if (!mapId || map?.status === 'ready' || map?.status === 'failed') return;
    let stop = false;
    let timer = 0;
    const poll = async () => {
      try {
        const next = await api.routeMap(mapId);
        if (stop) return;
        setMap(next);
        if (next.status === 'running') timer = window.setTimeout(() => void poll(), 800);
      } catch (reason) {
        if (stop) return;
        setMap({
          id: mapId,
          status: 'failed',
          error: reason instanceof Error ? reason.message : 'The route map failed.',
          startUrl,
          accountId,
          instruction,
          routes: [],
          controls: [],
          probedPaths: [],
          probed: false,
          playbook: null,
        });
      }
    };
    void poll();
    return () => {
      stop = true;
      window.clearTimeout(timer);
    };
  }, [mapId, map?.status]);

  async function start() {
    onError(null);
    setMapId(null);
    setMap(null);
    setRevisionText('');
    try {
      const started = await api.startRouteMap({
        startUrl: startUrl.trim(),
        accountId,
        maxPages: Number(maxPages),
        instruction: instruction.trim(),
      });
      setMapId(started.id);
      setMap({
        id: started.id,
        status: 'running',
        startUrl: startUrl.trim(),
        accountId,
        instruction: instruction.trim(),
        routes: [],
        controls: [],
        probedPaths: [],
        probed: false,
        playbook: null,
      });
    } catch (reason) {
      onError(reason instanceof ApiError ? reason.message : 'Could not start the route map.');
    }
  }

  async function save() {
    if (!savedDraft) return;
    setSaving(true);
    onError(null);
    try {
      const stored = await api.createPlaybook(savedDraft);
      await onSaved();
      onOpenPlaybook(stored.id);
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : 'Could not save the playbook.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Explore</h1>
          <p>
            Map the routes on a page, then say which of them the playbook should cover. Ask it to test buttons or fields and it tries the safe ones on that page. After the list is ready, a second sentence can drop a branch or tighten a check. Delete, pay, and send are not clicked.
          </p>
        </div>
        <button className="button primary" type="button" disabled={map?.status === 'running'} onClick={() => void start()}>
          {map?.status === 'running' ? 'Mapping routes…' : 'Map routes'}
        </button>
      </header>

      <section className="panel explore-form">
        <label className="field-row">
          <span className="field-label">Start URL</span>
          <input value={startUrl} onChange={(event) => setStartUrl(event.target.value)} placeholder="https://example.com" />
        </label>
        <ThemedSelect
          label="Account"
          value={accountId}
          placeholder="No sign-in"
          options={[{ value: '', label: 'No sign-in' }, ...accounts.map((account) => ({ value: account.id, label: account.name }))]}
          onChange={setAccountId}
        />
        <label className="field-row">
          <span className="field-label">What should this playbook cover?</span>
          <textarea
            value={instruction}
            rows={2}
            onChange={(event) => setInstruction(event.target.value)}
            placeholder="Test all URL routes"
          />
        </label>
        <div className="example-row">
          {EXAMPLES.map((example) => (
            <button key={example} className="button quiet" type="button" onClick={() => setInstruction(example)}>
              {example}
            </button>
          ))}
        </div>
        <ThemedSelect
          label="Route limit"
          value={maxPages}
          options={[
            { value: '8', label: 'Up to 8 routes' },
            { value: '12', label: 'Up to 12 routes' },
            { value: '24', label: 'Up to 24 routes' },
          ]}
          onChange={setMaxPages}
        />
      </section>

      {map?.status === 'running' ? (
        <p className="hint">
          {probeMode
            ? 'Opening the page, reading its links, then trying safe buttons and search fields. If sign-in needs you, the popup will appear.'
            : 'Opening the page and reading its links. If sign-in needs you, the popup will appear.'}
        </p>
      ) : null}
      {map?.status === 'failed' ? <p className="banner">{map.error || 'The route map failed.'}</p> : null}
      {map?.status === 'ready' ? (
        <section className="panel">
          <div className="panel-head">
            <h2>{savedDraft?.name ?? draft?.name ?? (probeMode ? 'No control changed the page' : 'No matching routes')}</h2>
            <div className="editor-actions">
              <button
                className="button quiet"
                type="button"
                onClick={() => {
                  setMap(null);
                  setRevisionText('');
                }}
              >
                Discard
              </button>
              <button className="button primary" type="button" disabled={saving || !savedDraft} onClick={() => void save()}>
                {saving ? 'Saving…' : 'Save playbook'}
              </button>
            </div>
          </div>
          <p className="hint">
            {probeMode
              ? !map.probed
                ? 'This map only read links. Map again to try the buttons and fields in the sentence.'
                : selection.routes.some((route) => map.probedPaths.includes(route.path))
                  ? `${selection.summary} ${draft ? draft.expectedOutput : 'A control is kept only when the URL, a dialog, or the heading changed.'}`
                  : 'Map again to try the buttons on this page.'
              : `${selection.summary} ${draft ? `${draft.expectedOutput} Routes left out are not saved.` : 'Change the sentence to use routes from the list.'}`}
          </p>
          {probeMode && map.probed ? (
            <ul className="route-list">
              {visibleControls.length === 0 ? (
                <li>
                  <strong>Nothing to try</strong>
                  <span>No buttons or search fields were found on the selected page.</span>
                </li>
              ) : (
                visibleControls.map((control) => {
                  const removed =
                    control.status === 'kept' &&
                    revisionText.trim().length > 0 &&
                    (!savedDraft || !savedDraft.nodes.some((node) => node.name.toLowerCase().includes(control.name.toLowerCase())));
                  return (
                    <li key={`${control.pagePath}:${control.name}`} className={control.status === 'kept' && !removed ? undefined : 'left-out'}>
                      <strong>{control.name}</strong>
                      <span>{removed ? 'Dropped from the draft' : control.status === 'kept' ? control.detail : `${control.detail} · ${control.pagePath}`}</span>
                    </li>
                  );
                })
              )}
            </ul>
          ) : null}
          {draft ? (
            <label className="field-row">
              <span className="field-label">Revise this draft</span>
              <textarea
                value={revisionText}
                rows={2}
                onChange={(event) => setRevisionText(event.target.value)}
                placeholder="Drop a branch, or check a heading already on the list"
              />
            </label>
          ) : null}
          {draft ? (
            <div className="example-row">
              {REVISIONS.map((example) => (
                <button key={example} className="button quiet" type="button" onClick={() => setRevisionText(example)}>
                  {example}
                </button>
              ))}
            </div>
          ) : null}
          {revision.summary ? <p className="hint">{revision.summary} Nothing is saved until you approve the draft.</p> : null}
          {!probeMode || !map.probed ? (
            <ul className="route-list">
              {map.routes.map((route) => {
                const kept = selection.routes.some((item) => item.path === route.path);
                const removed =
                  kept &&
                  revisionText.trim().length > 0 &&
                  (!savedDraft || !savedDraft.nodes.some((node) => node.name.toLowerCase().includes(route.label.toLowerCase())));
                return (
                  <li key={route.path} className={kept && !removed ? undefined : 'left-out'}>
                    <strong>{route.label}</strong>
                    <span>{removed ? 'Dropped from the draft' : kept ? route.path : `Left out · ${route.path}`}</span>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
