import { FIELD_PRESETS, type FieldPreset } from "@shared/customFields";

type Props = {
  disabled?: boolean;
  onPick: (preset: FieldPreset) => void;
};

/** One-click classroom field items shown in board settings. */
export function FieldPresetPicker({ disabled, onPick }: Props) {
  return (
    <div className="bs-cf-presets">
      <p className="bs-cf-presets-label">바로 붙이기</p>
      <div className="bs-cf-preset-row" role="list">
        {FIELD_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            role="listitem"
            className="bs-cf-preset"
            disabled={disabled}
            title={preset.hint}
            onClick={() => onPick(preset)}
          >
            <strong>{preset.title}</strong>
            <span>{preset.sample}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
