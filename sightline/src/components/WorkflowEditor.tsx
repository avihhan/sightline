import { useState } from 'react';
import {
  INTERACTIONS,
  VALIDATION_TYPES,
  describeBlock,
  formatDelay,
  inputsNeeded,
  newAuth,
  newInteraction,
  newValidation,
} from '@shared/blocks';
import type { BuildingBlock, LibraryBlock, PublicAccount, UseBlock, WorkflowStep } from '@shared/types';
import { BlockEditor } from './BlockEditor';
import { DelayField } from './DelayField';
import { ThemedSelect } from './ThemedSelect';

function newId(prefix: string) {
  return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
}

function chip(step: WorkflowStep) {
  if (step.type === 'use') return { label: 'Saved block', tone: 'use' };
  if (step.type === 'validation') return { label: VALIDATION_TYPES[step.validation].label, tone: 'validation' };
  if (step.type === 'authentication') return { label: 'Sign in', tone: 'authentication' };
  return { label: INTERACTIONS[step.kind].label, tone: 'interaction' };
}

function UseNode({
  step,
  saved,
  onChange,
}: {
  step: UseBlock;
  saved: LibraryBlock | undefined;
  onChange: (step: UseBlock) => void;
}) {
  if (!saved) return <p className="node-warning">This saved block was deleted. Remove it from the workflow.</p>;
  const inputs = inputsNeeded(saved.steps);
  return (
    <div className="use-body">
      {saved.description ? <p className="field-hint">{saved.description}</p> : null}
      <ol className="inner-steps">
        {saved.steps.map((block) => (
          <li key={block.id} className={block.type}>
            <span>{block.type === 'validation' ? 'Check' : block.type === 'authentication' ? 'Auth' : 'Do'}</span>
            {describeBlock(block)}
          </li>
        ))}
      </ol>
      {inputs.length ? (
        <div className="field-grid">
          {inputs.map((name) => (
            <label className="field-row" key={name}>
              <span className="field-label">{`{{${name}}}`}</span>
              <input
                value={step.inputs[name] ?? ''}
                type={/password|secret/i.test(name) ? 'password' : 'text'}
                placeholder={`Value for ${name}`}
                onChange={(event) => onChange({ ...step, inputs: { ...step.inputs, [name]: event.target.value } })}
              />
            </label>
          ))}
        </div>
      ) : null}
      <DelayField
        label="Wait before this block"
        hint="Sightline pauses for this long before the first step of the saved block."
        value={step.delayMs ?? 0}
        onChange={(delayMs) => onChange({ ...step, delayMs })}
      />
    </div>
  );
}

export function WorkflowEditor<T extends WorkflowStep>({
  steps,
  library,
  accounts,
  allowSaved,
  startLabel,
  onChange,
}: {
  steps: T[];
  library: LibraryBlock[];
  accounts: PublicAccount[];
  allowSaved: boolean;
  startLabel?: string;
  onChange: (steps: T[]) => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);

  const replace = (id: string, next: WorkflowStep) =>
    onChange(steps.map((step) => (step.id === id ? (next as T) : step)));

  function move(index: number, offset: number) {
    const target = index + offset;
    if (target < 0 || target >= steps.length) return;
    const next = [...steps];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  }

  function add(step: WorkflowStep) {
    onChange([...steps, step as T]);
    setOpenId(step.type === 'use' ? null : step.id);
  }

  function addSaved(libraryId: string) {
    const saved = library.find((item) => item.id === libraryId);
    if (!saved) return;
    const inputs = Object.fromEntries(inputsNeeded(saved.steps).map((name) => [name, '']));
    add({ id: newId('use'), type: 'use', libraryId, inputs });
  }

  return (
    <div className="workflow">
      {startLabel ? (
        <div className="node start">
          <span className="node-dot" />
          <div className="node-card">
            <div className="node-head">
              <span className="chip">Start</span>
              <p className="node-title">{startLabel}</p>
            </div>
          </div>
        </div>
      ) : null}

      {steps.map((step, index) => {
        const saved = step.type === 'use' ? library.find((item) => item.id === step.libraryId) : undefined;
        const open = openId === step.id;
        const badge = chip(step);
        const named =
          step.type === 'authentication' ? accounts.find((account) => account.id === step.accountId)?.name : undefined;
        const title = step.type === 'use' ? saved?.name ?? 'Missing saved block' : describeBlock(step as BuildingBlock, named);
        return (
          <div className={`node ${badge.tone}${open ? ' open' : ''}`} key={step.id}>
            <span className="node-dot">{index + 1}</span>
            <div className="node-card">
              <div className="node-head">
                <span className={`chip ${badge.tone}`}>{badge.label}</span>
                <p className="node-title">{title}</p>
                {step.type === 'validation' ? (
                  <span className={`policy ${step.onFailure}`}>
                    {step.onFailure === 'stop' ? 'Stops on fail' : 'Continues on fail'}
                  </span>
                ) : null}
                {step.type === 'authentication' ? (
                  <span className="policy">{step.session === 'fresh' ? 'Signs in again' : 'Reuses session'}</span>
                ) : null}
                {step.delayMs ? <span className="policy delay">Waits {formatDelay(step.delayMs)}</span> : null}
                <div className="node-actions">
                  <button type="button" aria-label="Move up" disabled={index === 0} onClick={() => move(index, -1)}>
                    ↑
                  </button>
                  <button
                    type="button"
                    aria-label="Move down"
                    disabled={index === steps.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    ↓
                  </button>
                  {step.type !== 'use' ? (
                    <button type="button" onClick={() => setOpenId(open ? null : step.id)}>
                      {open ? 'Done' : 'Edit'}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="remove"
                    onClick={() => onChange(steps.filter((item) => item.id !== step.id))}
                  >
                    Remove
                  </button>
                </div>
              </div>
              {step.type === 'use' ? (
                <UseNode step={step} saved={saved} onChange={(next) => replace(step.id, next)} />
              ) : open ? (
                <BlockEditor block={step} accounts={accounts} onChange={(next) => replace(step.id, next)} />
              ) : null}
            </div>
          </div>
        );
      })}

      <div className="node add">
        <span className="node-dot">+</span>
        <div className="add-row">
          <button type="button" className="button quiet" onClick={() => add(newInteraction(newId('act')))}>
            + Interaction
          </button>
          <button type="button" className="button quiet" onClick={() => add(newValidation(newId('val')))}>
            + Validation
          </button>
          <button type="button" className="button quiet" onClick={() => add(newAuth(newId('auth')))}>
            + Sign in
          </button>
          {allowSaved ? (
            <ThemedSelect
              className="saved-picker"
              label="Add a saved block"
              value=""
              placeholder={library.length ? 'Add a saved block' : 'No saved blocks yet'}
              options={library.map((item) => ({ value: item.id, label: item.name }))}
              onChange={addSaved}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
