import { useEffect, useMemo, useState } from 'react';
import { compileRoutePlaybook, selectRoutes, type DiscoveredRoute } from '@shared/explore';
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
  routes: DiscoveredRoute[];
  playbook: Omit<Playbook, 'id' | 'updatedAt'> | null;
};

const EXAMPLES = ['Test all URL routes', 'Test the main functionality', 'Stay on this page'];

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
  const [mapId, setMapId] = useState<string | null>(null);
  const [map, setMap] = useState<RouteMap | null>(null);
  const [saving, setSaving] = useState(false);
  const selection = useMemo(() => selectRoutes(map?.routes ?? [], instruction), [map?.routes, instruction]);
  const draft = useMemo(() => {
    if (!map || map.status !== 'ready' || selection.routes.length === 0) return null;
    return compileRoutePlaybook({
      startUrl: map.startUrl,
      accountId: map.accountId,
      routes: selection.routes,
      summary: selection.summary,
    });
  }, [map, selection]);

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
          routes: [],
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
    try {
      const started = await api.startRouteMap({
        startUrl: startUrl.trim(),
        accountId,
        maxPages: Number(maxPages),
      });
      setMapId(started.id);
      setMap({ id: started.id, status: 'running', startUrl: startUrl.trim(), accountId, routes: [], playbook: null });
    } catch (reason) {
      onError(reason instanceof ApiError ? reason.message : 'Could not start the route map.');
    }
  }

  async function save() {
    if (!draft) return;
    setSaving(true);
    onError(null);
    try {
      const stored = await api.createPlaybook(draft);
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
          <p>Map the routes on a page, then say which of them the playbook should cover. This step reads links only. It does not click through the product.</p>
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
        <p className="hint">Opening the page and reading its links. If sign-in needs you, the popup will appear.</p>
      ) : null}
      {map?.status === 'failed' ? <p className="banner">{map.error || 'The route map failed.'}</p> : null}
      {map?.status === 'ready' ? (
        <section className="panel">
          <div className="panel-head">
            <h2>{draft?.name ?? 'No matching routes'}</h2>
            <div className="editor-actions">
              <button className="button quiet" type="button" onClick={() => setMap(null)}>
                Discard
              </button>
              <button className="button primary" type="button" disabled={saving || !draft} onClick={() => void save()}>
                {saving ? 'Saving…' : 'Save playbook'}
              </button>
            </div>
          </div>
          <p className="hint">
            {selection.summary} {draft ? `${draft.expectedOutput} Routes left out are not saved.` : 'Change the sentence to use routes from the list.'}
          </p>
          {selection.note ? <p className="hint">{selection.note}</p> : null}
          <ul className="route-list">
            {map.routes.map((route) => {
              const kept = selection.routes.some((item) => item.path === route.path);
              return (
                <li key={route.path} className={kept ? undefined : 'left-out'}>
                  <strong>{route.label}</strong>
                  <span>{kept ? route.path : `Left out · ${route.path}`}</span>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
