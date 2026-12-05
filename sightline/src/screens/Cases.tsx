import { useEffect, useRef, useState } from 'react';
import { newValidation } from '@shared/blocks';
import type { BuildingBlock, LibraryBlock, PublicAccount, TestCase, WorkflowStep } from '@shared/types';
import { api } from '../api';
import { DelayField } from '../components/DelayField';
import { WorkflowEditor } from '../components/WorkflowEditor';

function blank(): TestCase {
  return {
    id: '',
    name: '',
    startUrl: 'https://',
    expectedOutput: '',
    startDelayMs: 0,
    steps: [newValidation(`val_${crypto.randomUUID().slice(0, 8)}`)],
    updatedAt: '',
  };
}

function withInputs(text: string, inputs: Record<string, string>) {
  return text.replace(/\{\{\s*([A-Za-z_]\w*)\s*\}\}/g, (match, name: string) => (name in inputs ? inputs[name] : match));
}

function flatten(steps: WorkflowStep[], library: LibraryBlock[]): BuildingBlock[] {
  return steps.flatMap((step): BuildingBlock[] => {
    if (step.type !== 'use') return [step];
    const saved = library.find((item) => item.id === step.libraryId);
    if (!saved) return [];
    return saved.steps.map((block, position) => {
      // A wait set on the saved block's place in the case stays before its first step.
      const delayMs = (block.delayMs ?? 0) + (position === 0 ? (step.delayMs ?? 0) : 0);
      if (block.type === 'authentication') return { ...block, id: `auth_${crypto.randomUUID().slice(0, 8)}`, delayMs };
      const target = block.target ? { ...block.target, value: withInputs(block.target.value, step.inputs) } : null;
      const id = `${block.type === 'validation' ? 'val' : 'act'}_${crypto.randomUUID().slice(0, 8)}`;
      return block.type === 'validation'
        ? { ...block, id, delayMs, target, key: withInputs(block.key, step.inputs), value: withInputs(block.value, step.inputs) }
        : { ...block, id, delayMs, target, value: withInputs(block.value, step.inputs) };
    });
  });
}

export function Cases({
  cases,
  library,
  accounts,
  running,
  onSaved,
  onRun,
  onError,
}: {
  cases: TestCase[];
  library: LibraryBlock[];
  accounts: PublicAccount[];
  running: boolean;
  onSaved: () => Promise<void>;
  onRun: (id: string) => void;
  onError: (message: string | null) => void;
}) {
  const [selectedId, setSelectedId] = useState<string>(cases[0]?.id ?? 'new');
  const [draft, setDraft] = useState<TestCase>(cases[0] ?? blank());
  const [saving, setSaving] = useState(false);
  const [blockName, setBlockName] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const opened = useRef(false);

  useEffect(() => {
    if (opened.current || cases.length === 0) return;
    opened.current = true;
    setSelectedId(cases[0].id);
    setDraft(cases[0]);
  }, [cases]);

  function choose(id: string) {
    setSelectedId(id);
    setBlockName(null);
    setNotice(null);
    setDraft(id === 'new' ? blank() : cases.find((item) => item.id === id) ?? blank());
  }

  async function save() {
    setSaving(true);
    onError(null);
    try {
      const saved = draft.id
        ? await api.updateCase(draft)
        : await api.createCase({
            name: draft.name,
            startUrl: draft.startUrl,
            expectedOutput: draft.expectedOutput,
            startDelayMs: draft.startDelayMs ?? 0,
            steps: draft.steps,
          });
      await onSaved();
      setSelectedId(saved.id);
      setDraft(saved);
      return saved;
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : 'Could not save the case.');
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function saveAsBlock() {
    if (blockName === null) return;
    onError(null);
    try {
      const block = await api.createBlock({
        name: blockName,
        description: `Saved from “${draft.name || 'an unsaved case'}”.`,
        steps: flatten(draft.steps, library),
      });
      await onSaved();
      setBlockName(null);
      setNotice(`Saved “${block.name}”. Add it to any case from “Add a saved block”.`);
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : 'Could not save the block.');
    }
  }

  async function remove() {
    if (!draft.id) {
      choose(cases[0]?.id ?? 'new');
      return;
    }
    onError(null);
    try {
      await api.deleteCase(draft.id);
      await onSaved();
      setSelectedId('new');
      setDraft(blank());
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : 'Could not delete the case.');
    }
  }

  return (
    <div className="page case-page">
      <header className="page-head">
        <div>
          <h1>Test cases</h1>
          <p>
            Chain interactions and validation blocks in order. Each validation passes or fails on its own, and you
            choose whether a failure stops the workflow.
          </p>
        </div>
      </header>
      <div className="case-layout">
        <aside className="case-list">
          <button className={selectedId === 'new' ? 'active' : ''} onClick={() => choose('new')}>
            New case
          </button>
          {cases.map((testCase) => (
            <button
              key={testCase.id}
              className={selectedId === testCase.id ? 'active' : ''}
              onClick={() => choose(testCase.id)}
            >
              <strong>{testCase.name}</strong>
              <span>{testCase.startUrl}</span>
            </button>
          ))}
        </aside>
        <form
          className="editor"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <label>
            Name
            <input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
          </label>
          <label>
            Start URL
            <input
              value={draft.startUrl}
              onChange={(event) => setDraft({ ...draft, startUrl: event.target.value })}
              placeholder="https://"
            />
          </label>
          <DelayField
            label="Wait after the page opens"
            hint="Sightline pauses this long on the start page before the first step."
            value={draft.startDelayMs ?? 0}
            onChange={(startDelayMs) => setDraft({ ...draft, startDelayMs })}
          />
          <label>
            Expected output
            <textarea
              value={draft.expectedOutput}
              onChange={(event) => setDraft({ ...draft, expectedOutput: event.target.value })}
              rows={2}
              placeholder="What a person should be able to confirm when this case is done."
            />
          </label>

          <section>
            <div className="panel-head">
              <h2>Workflow</h2>
              {draft.steps.length > 0 ? (
                blockName === null ? (
                  <button type="button" className="button quiet" onClick={() => setBlockName(draft.name)}>
                    Save steps as a reusable block
                  </button>
                ) : (
                  <span className="inline-form">
                    <input
                      aria-label="Block name"
                      value={blockName}
                      placeholder="Block name, such as Sign in"
                      onChange={(event) => setBlockName(event.target.value)}
                    />
                    <button type="button" className="button primary" onClick={() => void saveAsBlock()}>
                      Save block
                    </button>
                    <button type="button" className="button quiet" onClick={() => setBlockName(null)}>
                      Cancel
                    </button>
                  </span>
                )
              ) : null}
            </div>
            <p className="hint">
              Blocks run top to bottom. A sign-in block establishes a session once; later workflows reuse it while the
              application still accepts it.
            </p>
            {notice ? <p className="notice">{notice}</p> : null}
            <WorkflowEditor
              steps={draft.steps}
              library={library}
              accounts={accounts}
              allowSaved
              startLabel={`Open ${draft.startUrl || 'the start URL'}`}
              onChange={(steps) => setDraft({ ...draft, steps })}
            />
          </section>

          <div className="editor-actions">
            <button className="button primary" type="submit" disabled={saving || running}>
              {saving ? 'Saving…' : 'Save case'}
            </button>
            <button
              className="button"
              type="button"
              disabled={running}
              onClick={() =>
                void save().then((saved) => {
                  if (saved) onRun(saved.id);
                })
              }
            >
              {running ? 'Running…' : 'Run this case'}
            </button>
            <button className="button danger" type="button" onClick={() => void remove()}>
              Delete
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
