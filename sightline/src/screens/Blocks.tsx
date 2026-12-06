import { useEffect, useRef, useState } from 'react';
import { inputsNeeded, newInteraction } from '@shared/blocks';
import type { LibraryBlock, PublicAccount } from '@shared/types';
import type { Playbook } from '@shared/playbooks';
import { api } from '../api';
import { WorkflowEditor } from '../components/WorkflowEditor';

function blank(): LibraryBlock {
  return {
    id: '',
    name: '',
    description: '',
    steps: [newInteraction(`act_${crypto.randomUUID().slice(0, 8)}`)],
    updatedAt: '',
  };
}

export function Blocks({
  library,
  playbooks,
  accounts,
  onSaved,
  onError,
}: {
  library: LibraryBlock[];
  playbooks: Playbook[];
  accounts: PublicAccount[];
  onSaved: () => Promise<void>;
  onError: (message: string | null) => void;
}) {
  const [selectedId, setSelectedId] = useState<string>(library[0]?.id ?? 'new');
  const [draft, setDraft] = useState<LibraryBlock>(library[0] ?? blank());
  const [saving, setSaving] = useState(false);
  const opened = useRef(false);

  useEffect(() => {
    if (opened.current || library.length === 0) return;
    opened.current = true;
    setSelectedId(library[0].id);
    setDraft(library[0]);
  }, [library]);

  const usedBy = playbooks.filter((playbook) =>
    playbook.nodes.some((node) => node.block.type === 'saved' && node.block.libraryId === draft.id),
  );
  const inputs = inputsNeeded(draft.steps);

  function choose(id: string) {
    setSelectedId(id);
    setDraft(id === 'new' ? blank() : library.find((item) => item.id === id) ?? blank());
  }

  async function save() {
    setSaving(true);
    onError(null);
    try {
      const saved = draft.id
        ? await api.updateBlock(draft)
        : await api.createBlock({ name: draft.name, description: draft.description, steps: draft.steps });
      await onSaved();
      setSelectedId(saved.id);
      setDraft(saved);
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : 'Could not save the block.');
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!draft.id) {
      choose(library[0]?.id ?? 'new');
      return;
    }
    onError(null);
    try {
      await api.deleteBlock(draft.id);
      await onSaved();
      choose('new');
    } catch (reason) {
      onError(reason instanceof Error ? reason.message : 'Could not delete the block.');
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Blocks</h1>
          <p>
            Reusable steps that do not belong to any one page. Put <code>{'{{name}}'}</code> where a value should come
            from the playbook that uses the block.
          </p>
        </div>
      </header>
      <div className="case-layout">
        <aside className="case-list">
          <button className={selectedId === 'new' ? 'active' : ''} onClick={() => choose('new')}>
            New block
          </button>
          {library.map((block) => (
            <button key={block.id} className={selectedId === block.id ? 'active' : ''} onClick={() => choose(block.id)}>
              <strong>{block.name}</strong>
              <span>
                {block.steps.length} step{block.steps.length === 1 ? '' : 's'} ·{' '}
                {block.steps.filter((step) => step.type === 'validation').length} validation
                {block.steps.filter((step) => step.type === 'validation').length === 1 ? '' : 's'}
              </span>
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
            <input
              value={draft.name}
              placeholder="Sign in, Add item to cart, Open filters…"
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            />
          </label>
          <label>
            Description
            <input
              value={draft.description}
              placeholder="What this block does"
              onChange={(event) => setDraft({ ...draft, description: event.target.value })}
            />
          </label>
          <p className="hint">
            {inputs.length
              ? `Inputs a playbook must provide: ${inputs.map((name) => `{{${name}}}`).join(', ')}.`
              : 'This block needs no inputs.'}{' '}
            {draft.id ? `Used by ${usedBy.length} playbook${usedBy.length === 1 ? '' : 's'}.` : ''}
          </p>
          <section>
            <div className="panel-head">
              <h2>Steps</h2>
            </div>
            <WorkflowEditor
              steps={draft.steps}
              library={library}
              accounts={accounts}
              allowSaved={false}
              onChange={(steps) => setDraft({ ...draft, steps })}
            />
          </section>
          <div className="editor-actions">
            <button className="button primary" type="submit" disabled={saving}>
              {saving ? 'Saving…' : 'Save block'}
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
