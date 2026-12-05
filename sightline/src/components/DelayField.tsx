import { useState } from 'react';
import { DELAY_PRESETS, MAX_DELAY_MS } from '@shared/blocks';
import { ThemedSelect } from './ThemedSelect';

const CUSTOM = 'custom';

export function DelayField({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  value: number;
  onChange: (ms: number) => void;
}) {
  const isPreset = DELAY_PRESETS.some((preset) => preset.ms === value);
  const [custom, setCustom] = useState(!isPreset);
  const showCustom = custom || !isPreset;

  const options = [
    ...DELAY_PRESETS.map((preset) => ({ value: String(preset.ms), label: preset.label })),
    { value: CUSTOM, label: 'Custom…' },
  ];

  function choose(next: string) {
    if (next === CUSTOM) {
      setCustom(true);
      if (value === 0) onChange(1_000);
      return;
    }
    setCustom(false);
    onChange(Number(next));
  }

  return (
    <div className="field-row compact delay-field">
      <span className="field-label">{label}</span>
      <div className="delay-controls">
        <ThemedSelect label={label} value={showCustom ? CUSTOM : String(value)} options={options} onChange={choose} />
        {showCustom ? (
          <span className="suffix-input">
            <input
              type="number"
              aria-label={`${label}, in seconds`}
              min={0}
              max={MAX_DELAY_MS / 1000}
              step={0.5}
              value={value / 1000}
              onChange={(event) => {
                const seconds = Number(event.target.value);
                const ms = Number.isFinite(seconds) ? Math.round(seconds * 1000) : 0;
                onChange(Math.min(Math.max(ms, 0), MAX_DELAY_MS));
              }}
            />
            <span>seconds</span>
          </span>
        ) : null}
      </div>
      {hint ? <span className="field-hint">{hint}</span> : null}
    </div>
  );
}
