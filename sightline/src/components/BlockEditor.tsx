import {
  INTERACTIONS,
  VALIDATION_TYPES,
  conditionSpec,
  emptyTarget,
} from '@shared/blocks';
import type {
  BuildingBlock,
  FailureMode,
  InteractionBlock,
  InteractionKind,
  ValidationBlock,
  ValidationType,
} from '@shared/types';
import { TargetEditor } from './TargetEditor';
import { ThemedSelect } from './ThemedSelect';

function TimeoutField({ value, onChange }: { value: number; onChange: (ms: number) => void }) {
  return (
    <label className="field-row compact">
      <span className="field-label">Timeout</span>
      <span className="suffix-input">
        <input
          type="number"
          min={0.5}
          max={120}
          step={0.5}
          value={value / 1000}
          onChange={(event) => onChange(Math.round(Number(event.target.value) * 1000))}
        />
        <span>seconds</span>
      </span>
    </label>
  );
}

function ValidationFields({ block, onChange }: { block: ValidationBlock; onChange: (block: ValidationBlock) => void }) {
  const spec = VALIDATION_TYPES[block.validation];
  const condition = conditionSpec(block);

  function setType(validation: ValidationType) {
    const first = VALIDATION_TYPES[validation].conditions[0];
    onChange({
      ...block,
      validation,
      condition: first.value,
      target: first.target === 'required' ? block.target ?? emptyTarget('heading') : first.target === 'none' ? null : block.target,
    });
  }

  function setCondition(value: string) {
    const next = spec.conditions.find((item) => item.value === value) ?? spec.conditions[0];
    onChange({
      ...block,
      condition: next.value,
      target: next.target === 'required' ? block.target ?? emptyTarget('button') : next.target === 'none' ? null : block.target,
    });
  }

  return (
    <>
      <div className="field-grid">
        <div className="field-row">
          <span className="field-label">Validation type</span>
          <ThemedSelect
            label="Validation type"
            value={block.validation}
            options={Object.entries(VALIDATION_TYPES).map(([value, item]) => ({ value, label: item.label }))}
            onChange={(value) => setType(value as ValidationType)}
          />
        </div>
        <div className="field-row">
          <span className="field-label">Expected state</span>
          <ThemedSelect
            label="Expected state"
            value={block.condition}
            options={spec.conditions.map((item) => ({ value: item.value, label: item.label }))}
            onChange={setCondition}
          />
        </div>
      </div>
      <p className="field-hint">{spec.summary}</p>
      <TargetEditor
        target={block.target}
        need={condition.target}
        hint={condition.targetHint}
        onChange={(target) => onChange({ ...block, target })}
      />
      {condition.keyLabel || condition.valueLabel ? (
        <div className="field-grid">
          {condition.keyLabel ? (
            <label className="field-row">
              <span className="field-label">{condition.keyLabel.split(',')[0]}</span>
              <input
                value={block.key}
                placeholder={condition.keyLabel}
                onChange={(event) => onChange({ ...block, key: event.target.value })}
              />
            </label>
          ) : null}
          {condition.valueLabel ? (
            <label className="field-row">
              <span className="field-label">Expected value</span>
              <input
                value={block.value}
                placeholder={condition.valueLabel}
                onChange={(event) => onChange({ ...block, value: event.target.value })}
              />
            </label>
          ) : null}
        </div>
      ) : null}
      <div className="field-grid">
        <TimeoutField value={block.timeoutMs} onChange={(timeoutMs) => onChange({ ...block, timeoutMs })} />
        <div className="field-row compact">
          <span className="field-label">If it fails</span>
          <ThemedSelect
            label="If it fails"
            value={block.onFailure}
            options={[
              { value: 'stop', label: 'Stop the workflow' },
              { value: 'continue', label: 'Record it and continue' },
            ]}
            onChange={(onFailure) => onChange({ ...block, onFailure: onFailure as FailureMode })}
          />
        </div>
      </div>
    </>
  );
}

function InteractionFields({ block, onChange }: { block: InteractionBlock; onChange: (block: InteractionBlock) => void }) {
  const spec = INTERACTIONS[block.kind];

  function setKind(kind: InteractionKind) {
    const next = INTERACTIONS[kind];
    onChange({
      ...block,
      kind,
      target: next.target === 'none' ? null : block.target ?? emptyTarget('button'),
    });
  }

  return (
    <>
      <div className="field-row">
        <span className="field-label">Action</span>
        <ThemedSelect
          label="Action"
          value={block.kind}
          options={Object.entries(INTERACTIONS).map(([value, item]) => ({ value, label: item.label }))}
          onChange={(value) => setKind(value as InteractionKind)}
        />
      </div>
      <TargetEditor
        target={block.target}
        need={spec.target}
        hint={spec.target === 'optional' ? 'Leave empty to press the key on the page.' : undefined}
        onChange={(target) => onChange({ ...block, target })}
      />
      <div className="field-grid">
        {spec.valueLabel ? (
          <label className="field-row">
            <span className="field-label">{block.kind === 'save-text' ? 'Variable name' : 'Value'}</span>
            <input
              value={block.value}
              type={block.kind === 'fill' && /password/i.test(block.target?.value ?? '') && !block.value.includes('{{') ? 'password' : 'text'}
              placeholder={spec.valueLabel}
              onChange={(event) => onChange({ ...block, value: event.target.value })}
            />
          </label>
        ) : null}
        <TimeoutField value={block.timeoutMs} onChange={(timeoutMs) => onChange({ ...block, timeoutMs })} />
      </div>
    </>
  );
}

export function BlockEditor({ block, onChange }: { block: BuildingBlock; onChange: (block: BuildingBlock) => void }) {
  return (
    <div className="block-editor">
      {block.type === 'validation' ? (
        <ValidationFields block={block} onChange={onChange} />
      ) : (
        <InteractionFields block={block} onChange={onChange} />
      )}
      <p className="field-hint">
        Use <code>{'{{name}}'}</code> in any value to take it from a block input or from text remembered earlier.
      </p>
    </div>
  );
}
