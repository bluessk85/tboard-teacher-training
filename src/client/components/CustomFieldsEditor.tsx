import { useState } from "react";
import type { CustomFieldDef, CustomFieldType } from "@shared/types";
import {
  CUSTOM_FIELD_TYPE_LABELS,
  MAX_CUSTOM_FIELD_DEFS,
  MAX_SELECT_OPTIONS,
  isCustomFieldType,
  prepareCustomFieldDefs,
  sortCustomFieldDefs,
  type FieldPreset,
} from "@shared/customFields";
import { uid } from "@shared/utils";
import { FieldPresetPicker } from "./FieldPresetPicker";

const FIELD_TYPE_ORDER = [
  "text",
  "select",
  "number",
  "date",
  "mood",
  "stars",
  "yesno",
] as const satisfies readonly CustomFieldType[];

function reindexPositions(defs: readonly CustomFieldDef[]): CustomFieldDef[] {
  return defs.map((d, i) => ({ ...d, position: i }));
}

export function initialCustomFields(raw: CustomFieldDef[] | undefined): CustomFieldDef[] {
  if (!raw?.length) return [];
  return reindexPositions(
    sortCustomFieldDefs(
      raw.map((d) => ({
        ...d,
        options: d.type === "select" ? (d.options ?? []).map((o) => ({ ...o })) : undefined,
      })),
    ),
  );
}

/** UI save: empty-label Korean message, then shared prepare. */
export function prepareCustomFieldsForSave(defs: readonly CustomFieldDef[]) {
  const empty = defs.findIndex((d) => !(d.label || "").trim());
  if (empty >= 0) return { ok: false as const, error: `필드 ${empty + 1}: 이름을 입력하세요` };
  return prepareCustomFieldDefs(defs);
}

type Props = {
  value: CustomFieldDef[];
  onChange: (next: CustomFieldDef[]) => void;
  error?: string | null;
  onClearError?: () => void;
};

/** Board settings: CRUD for custom field definitions. */
export function CustomFieldsEditor({ value, onChange, error, onClearError }: Props) {
  const [newFieldType, setNewFieldType] = useState<CustomFieldType>("text");
  const atDefCap = value.length >= MAX_CUSTOM_FIELD_DEFS;

  function touch(next: CustomFieldDef[]) {
    onClearError?.();
    onChange(next);
  }

  function addFromPreset(preset: FieldPreset) {
    if (value.length >= MAX_CUSTOM_FIELD_DEFS) return;
    if (value.some((d) => d.label === preset.label && d.type === preset.type)) return;
    const def: CustomFieldDef = {
      id: uid("cf"),
      label: preset.label,
      type: preset.type,
      position: value.length,
      ...(preset.options
        ? {
            options: preset.options.map((o) => ({ id: uid("cfo"), label: o.label })),
          }
        : {}),
    };
    touch([...value, def]);
  }

  function addCustomField() {
    if (value.length >= MAX_CUSTOM_FIELD_DEFS) return;
    const type = newFieldType;
    const def: CustomFieldDef = {
      id: uid("cf"),
      label: "",
      type,
      position: value.length,
      ...(type === "select"
        ? {
            options: [
              { id: uid("cfo"), label: "" },
              { id: uid("cfo"), label: "" },
            ],
          }
        : {}),
    };
    touch([...value, def]);
  }

  function updateCustomField(id: string, patch: Partial<CustomFieldDef>) {
    touch(
      value.map((d) => {
        if (d.id !== id) return d;
        const next = { ...d, ...patch };
        if (patch.type && patch.type !== d.type) {
          if (patch.type === "select") {
            next.options =
              d.options && d.options.length
                ? d.options
                : [
                    { id: uid("cfo"), label: "" },
                    { id: uid("cfo"), label: "" },
                  ];
          } else {
            delete next.options;
          }
        }
        return next;
      }),
    );
  }

  function removeCustomField(id: string) {
    touch(reindexPositions(value.filter((d) => d.id !== id)));
  }

  function moveCustomField(id: string, dir: -1 | 1) {
    const idx = value.findIndex((d) => d.id === id);
    if (idx < 0) return;
    const j = idx + dir;
    if (j < 0 || j >= value.length) return;
    const next = [...value];
    const a = next[idx]!;
    const b = next[j]!;
    next[idx] = b;
    next[j] = a;
    touch(reindexPositions(next));
  }

  function addSelectOption(fieldId: string) {
    touch(
      value.map((d) => {
        if (d.id !== fieldId || d.type !== "select") return d;
        const options = d.options ?? [];
        if (options.length >= MAX_SELECT_OPTIONS) return d;
        return { ...d, options: [...options, { id: uid("cfo"), label: "" }] };
      }),
    );
  }

  function updateSelectOption(fieldId: string, optionId: string, label: string) {
    touch(
      value.map((d) => {
        if (d.id !== fieldId || d.type !== "select") return d;
        return {
          ...d,
          options: (d.options ?? []).map((o) =>
            o.id === optionId ? { ...o, label } : o,
          ),
        };
      }),
    );
  }

  function removeSelectOption(fieldId: string, optionId: string) {
    touch(
      value.map((d) => {
        if (d.id !== fieldId || d.type !== "select") return d;
        return {
          ...d,
          options: (d.options ?? []).filter((o) => o.id !== optionId),
        };
      }),
    );
  }

  return (
    <div className="field bs-span-all bs-cf">
      <div className="bs-bg-row">
        <label>카드 항목</label>
        <span className="bs-cf-count" aria-live="polite">
          {value.length}/{MAX_CUSTOM_FIELD_DEFS}
        </span>
      </div>
      <p className="bs-cf-hint">
        글을 쓸 때 학생이 채우는 칸입니다. 기분·별점·조처럼 카드마다 같은 질문을 붙입니다.
      </p>
      <FieldPresetPicker disabled={atDefCap} onPick={addFromPreset} />
      {value.length === 0 ? (
        <p className="bs-cf-empty">아직 항목이 없습니다. 위에서 골라 붙이거나 아래에서 직접 만드세요.</p>
      ) : (
        <ul className="bs-cf-list">
          {value.map((def, idx) => {
            const options = def.options ?? [];
            const atOptCap = options.length >= MAX_SELECT_OPTIONS;
            return (
              <li key={def.id} className="bs-cf-item">
                <div className="bs-cf-row">
                  <input
                    className="bs-cf-label"
                    value={def.label}
                    onChange={(e) => updateCustomField(def.id, { label: e.target.value })}
                    placeholder="필드 이름"
                    aria-label={`필드 ${idx + 1} 이름`}
                    maxLength={120}
                  />
                  <select
                    className="bs-cf-type"
                    value={def.type}
                    onChange={(e) => {
                      const type = e.target.value;
                      if (!isCustomFieldType(type)) return;
                      updateCustomField(def.id, { type });
                    }}
                    aria-label={`필드 ${idx + 1} 유형`}
                  >
                    {FIELD_TYPE_ORDER.map((t) => (
                      <option key={t} value={t}>
                        {CUSTOM_FIELD_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                  <label className="bs-cf-req" title="필수">
                    <input
                      type="checkbox"
                      checked={!!def.required}
                      onChange={(e) =>
                        updateCustomField(def.id, {
                          required: e.target.checked || undefined,
                        })
                      }
                    />
                    <span>필수</span>
                  </label>
                  <div className="bs-cf-actions">
                    <button
                      type="button"
                      className="btn ghost bs-cf-icon"
                      disabled={idx === 0}
                      onClick={() => moveCustomField(def.id, -1)}
                      title="위로"
                      aria-label="위로"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="btn ghost bs-cf-icon"
                      disabled={idx === value.length - 1}
                      onClick={() => moveCustomField(def.id, 1)}
                      title="아래로"
                      aria-label="아래로"
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className="btn ghost bs-cf-icon bs-cf-del"
                      onClick={() => removeCustomField(def.id)}
                      title="삭제"
                      aria-label="필드 삭제"
                    >
                      ✕
                    </button>
                  </div>
                </div>
                {def.type === "select" ? (
                  <div className="bs-cf-opts">
                    <div className="bs-cf-opts-head">
                      <span>선택지</span>
                      <span className="bs-cf-count">
                        {options.length}/{MAX_SELECT_OPTIONS}
                      </span>
                    </div>
                    {options.map((opt, oi) => (
                      <div key={opt.id} className="bs-cf-opt-row">
                        <input
                          value={opt.label}
                          onChange={(e) =>
                            updateSelectOption(def.id, opt.id, e.target.value)
                          }
                          placeholder={`선택지 ${oi + 1}`}
                          maxLength={120}
                          aria-label={`${def.label || "필드"} 선택지 ${oi + 1}`}
                        />
                        <button
                          type="button"
                          className="btn ghost bs-cf-icon bs-cf-del"
                          onClick={() => removeSelectOption(def.id, opt.id)}
                          title="선택지 삭제"
                          aria-label="선택지 삭제"
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      className="btn secondary bs-cf-add-opt"
                      disabled={atOptCap}
                      onClick={() => addSelectOption(def.id)}
                    >
                      {atOptCap
                        ? `선택지 최대 ${MAX_SELECT_OPTIONS}개`
                        : "+ 선택지"}
                    </button>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      <div className="bs-cf-add-row">
        <select
          value={newFieldType}
          onChange={(e) => {
            const type = e.target.value;
            if (isCustomFieldType(type)) setNewFieldType(type);
          }}
          aria-label="직접 만들 유형"
          disabled={atDefCap}
        >
          {FIELD_TYPE_ORDER.map((t) => (
            <option key={t} value={t}>
              {CUSTOM_FIELD_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="btn secondary"
          disabled={atDefCap}
          onClick={addCustomField}
          title={
            atDefCap ? `최대 ${MAX_CUSTOM_FIELD_DEFS}개까지 추가할 수 있습니다` : undefined
          }
        >
          {atDefCap ? `최대 ${MAX_CUSTOM_FIELD_DEFS}개` : "+ 직접 만들기"}
        </button>
      </div>
      {error ? <small style={{ color: "var(--accent-2)" }}>{error}</small> : null}
    </div>
  );
}
