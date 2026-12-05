import {
  INTERACTIONS,
  VALIDATION_TYPES,
  conditionSpec,
  emptyTarget,
} from '@shared/blocks';
import type {
  AuthBlock,
  AuthFallback,
  BuildingBlock,
  FailureMode,
  InteractionBlock,
  InteractionKind,
  PublicAccount,
  SessionBehavior,
  ValidationBlock,
  ValidationType,
} from '@shared/types';
import { DelayField } from './DelayField';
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
        <div className="field-row compact">
          <span className="field-label">If it fails</span>
          <ThemedSelect
            label="If it fails"
            value={block.onFailure ?? 'stop'}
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

function AuthFields({
  block,
  accounts,
  onChange,
}: {
  block: AuthBlock;
  accounts: PublicAccount[];
  onChange: (block: AuthBlock) => void;
}) {
  return (
    <>
      <div className="field-row">
        <span className="field-label">Test account</span>
        {accounts.length === 0 ? (
          <p className="field-hint">Add a test account on the Accounts screen. Its password is stored there, not in this workflow.</p>
        ) : (
          <ThemedSelect
            label="Test account"
            value={block.accountId}
            placeholder="Choose an account"
            options={accounts.map((account) => ({ value: account.id, label: `${account.name} · ${account.origin}` }))}
            onChange={(accountId) => onChange({ ...block, accountId })}
          />
        )}
      </div>
      <div className="field-grid">
        <div className="field-row">
          <span className="field-label">Session</span>
          <ThemedSelect
            label="Session"
            value={block.session}
            options={[
              { value: 'reuse', label: 'Reuse the signed-in session' },
              { value: 'fresh', label: 'Always sign in again' },
            ]}
            onChange={(session) => onChange({ ...block, session: session as SessionBehavior })}
          />
        </div>
        <div className="field-row">
          <span className="field-label">If automatic sign-in cannot finish</span>
          <ThemedSelect
            label="If automatic sign-in cannot finish"
            value={block.fallback}
            options={[
              { value: 'pause', label: 'Pause and ask me' },
              { value: 'stop', label: 'Stop and report the failure' },
            ]}
            onChange={(fallback) => onChange({ ...block, fallback: fallback as AuthFallback })}
          />
        </div>
      </div>
      <p className="field-hint">
        This block asks the session manager for a signed-in browser. While the application still accepts that session,
        later workflows reuse it instead of logging in again.
      </p>
    </>
  );
}

export function BlockEditor({
  block,
  accounts,
  onChange,
}: {
  block: BuildingBlock;
  accounts: PublicAccount[];
  onChange: (block: BuildingBlock) => void;
}) {
  return (
    <div className="block-editor">
      {block.type === 'validation' ? (
        <ValidationFields block={block} onChange={onChange} />
      ) : block.type === 'authentication' ? (
        <AuthFields block={block} accounts={accounts} onChange={onChange} />
      ) : (
        <InteractionFields block={block} onChange={onChange} />
      )}
      <DelayField
        label="Wait before this step"
        hint="Sightline pauses for this long, then runs the step. Use it when the page needs time to settle."
        value={block.delayMs ?? 0}
        onChange={(delayMs) => onChange({ ...block, delayMs })}
      />
      {block.type === 'authentication' ? null : (
        <p className="field-hint">
          Use <code>{'{{name}}'}</code> in any value to take it from a block input or from text remembered earlier.
        </p>
      )}
    </div>
  );
}
