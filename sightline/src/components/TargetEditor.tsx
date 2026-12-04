import { ROLES, TARGET_BY, emptyTarget, type TargetNeed } from '@shared/blocks';
import type { ElementTarget, TargetBy } from '@shared/types';
import { ThemedSelect } from './ThemedSelect';

const valuePlaceholder: Record<TargetBy, string> = {
  role: 'Accessible name, such as Sign in',
  text: 'Text shown on the page',
  label: 'Field label, such as Email',
  placeholder: 'Placeholder text',
  testid: 'data-testid value',
  css: 'CSS selector, such as .cart-count',
};

export function TargetEditor({
  target,
  need,
  hint,
  onChange,
}: {
  target: ElementTarget | null;
  need: TargetNeed;
  hint?: string;
  onChange: (target: ElementTarget | null) => void;
}) {
  if (need === 'none') return null;

  if (!target) {
    return (
      <div className="field-row">
        <span className="field-label">Element</span>
        <div className="target-off">
          <span>{hint ?? 'Not needed for this check.'}</span>
          <button type="button" className="button quiet small" onClick={() => onChange(emptyTarget('heading'))}>
            Pick an element
          </button>
        </div>
      </div>
    );
  }

  const patch = (next: Partial<ElementTarget>) => onChange({ ...target, ...next });

  return (
    <div className="field-row">
      <span className="field-label">Element</span>
      <div className="target-editor">
        <ThemedSelect
          label="Find element by"
          value={target.by}
          options={TARGET_BY}
          onChange={(by) => patch({ by: by as TargetBy })}
        />
        {target.by === 'role' ? (
          <ThemedSelect
            label="Role"
            value={target.role}
            options={ROLES.map((role) => ({ value: role, label: role }))}
            onChange={(role) => patch({ role })}
          />
        ) : null}
        <input
          aria-label="Element"
          value={target.value}
          placeholder={target.by === 'role' ? 'Name (optional)' : valuePlaceholder[target.by]}
          onChange={(event) => patch({ value: event.target.value })}
        />
        {target.by !== 'css' && target.by !== 'testid' ? (
          <label className="check">
            <input type="checkbox" checked={target.exact} onChange={(event) => patch({ exact: event.target.checked })} />
            Exact
          </label>
        ) : null}
        {need === 'optional' ? (
          <button type="button" className="button quiet small" onClick={() => onChange(null)}>
            Whole page
          </button>
        ) : null}
      </div>
      {hint && need === 'optional' ? <span className="field-hint">{hint}</span> : null}
    </div>
  );
}
