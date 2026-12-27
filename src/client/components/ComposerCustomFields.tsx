import type { CustomFieldDef, PostFields } from "@shared/types";
import {
  MOOD_CHOICES,
  STARS_MAX,
  STARS_MIN,
  YESNO_NO,
  YESNO_YES,
  formatStars,
  sortCustomFieldDefs,
} from "@shared/customFields";
import { DateChip } from "./DateChip";

/** Form state stores all values as strings; convert to PostFields on submit. */
export function initialFieldStrings(
  defs: readonly CustomFieldDef[],
  fields: PostFields | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const def of defs) {
    const v = fields?.[def.id];
    if (v === undefined || v === null) {
      out[def.id] = "";
    } else {
      out[def.id] = String(v);
    }
  }
  return out;
}

export function fieldsFromForm(
  defs: readonly CustomFieldDef[],
  form: Record<string, string>,
): PostFields {
  const out: PostFields = {};
  for (const def of defs) {
    const raw = (form[def.id] ?? "").trim();
    if (raw === "") continue;
    if (def.type === "number" || def.type === "stars") {
      const n = Number(raw);
      if (Number.isFinite(n)) out[def.id] = n;
      else out[def.id] = raw;
      continue;
    }
    out[def.id] = raw;
  }
  return out;
}

/** Client-side required check before submit. */
export function missingRequiredFields(
  defs: readonly CustomFieldDef[],
  form: Record<string, string>,
): string | null {
  for (const def of sortCustomFieldDefs(defs)) {
    if (!def.required) continue;
    if ((form[def.id] ?? "").trim() === "") {
      return `「${def.label}」은(는) 필수입니다`;
    }
  }
  return null;
}

type Props = {
  defs: readonly CustomFieldDef[] | undefined;
  values: Record<string, string>;
  onChange: (fieldId: string, value: string) => void;
  error?: string;
};

export function ComposerCustomFields({ defs, values, onChange, error }: Props) {
  const fieldDefs = sortCustomFieldDefs(defs);
  if (!fieldDefs.length) return null;

  return (
    <div className="composer-custom-fields">
      <p className="cf-ask-label">이 보드에서 묻는 것</p>
      {fieldDefs.map((def) => {
        const value = values[def.id] ?? "";
        const label = def.required ? `${def.label} *` : def.label;
        const id = `cf-${def.id}`;
        return (
          <div className="field" key={def.id}>
            <label htmlFor={id}>{label}</label>
            {def.type === "text" ? (
              <input
                id={id}
                type="text"
                value={value}
                required={def.required === true}
                onChange={(e) => onChange(def.id, e.target.value)}
              />
            ) : null}
            {def.type === "number" ? (
              <input
                id={id}
                type="number"
                value={value}
                required={def.required === true}
                onChange={(e) => onChange(def.id, e.target.value)}
              />
            ) : null}
            {def.type === "date" ? (
              <DateChip
                kind="date"
                value={value}
                onChange={(v) => onChange(def.id, v)}
                emptyLabel={def.required ? "날짜 선택" : "날짜"}
                ariaLabel={def.label}
              />
            ) : null}
            {def.type === "select" ? (
              <div className="cf-chip-row" role="radiogroup" aria-label={def.label}>
                {(def.options || []).map((opt) => {
                  const on = value === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      className={`cf-chip${on ? " on" : ""}`}
                      aria-pressed={on}
                      onClick={() => onChange(def.id, on && !def.required ? "" : opt.id)}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            ) : null}
            {def.type === "mood" ? (
              <div className="cf-mood-row" role="radiogroup" aria-label={def.label}>
                {MOOD_CHOICES.map((mood) => {
                  const on = value === mood.id;
                  return (
                    <button
                      key={mood.id}
                      type="button"
                      className={`cf-mood-btn${on ? " on" : ""}`}
                      aria-pressed={on}
                      title={mood.label}
                      onClick={() => onChange(def.id, on && !def.required ? "" : mood.id)}
                    >
                      <span aria-hidden="true">{mood.emoji}</span>
                      <em>{mood.label}</em>
                    </button>
                  );
                })}
              </div>
            ) : null}
            {def.type === "stars" ? (
              <div className="cf-star-row" role="radiogroup" aria-label={def.label}>
                {Array.from({ length: STARS_MAX }, (_, i) => i + STARS_MIN).map((n) => {
                  const on = Number(value) >= n;
                  return (
                    <button
                      key={n}
                      type="button"
                      className={`cf-star${on ? " on" : ""}`}
                      aria-pressed={Number(value) === n}
                      title={formatStars(n)}
                      onClick={() => onChange(def.id, String(n))}
                    >
                      ★
                    </button>
                  );
                })}
              </div>
            ) : null}
            {def.type === "yesno" ? (
              <div className="cf-chip-row" role="radiogroup" aria-label={def.label}>
                {(
                  [
                    { id: YESNO_YES, label: "👍 찬성" },
                    { id: YESNO_NO, label: "👎 반대" },
                  ] as const
                ).map((opt) => {
                  const on = value === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      className={`cf-chip cf-yesno${on ? " on" : ""}`}
                      aria-pressed={on}
                      onClick={() => onChange(def.id, on && !def.required ? "" : opt.id)}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        );
      })}
      {error ? <small style={{ color: "var(--accent-2)" }}>{error}</small> : null}
    </div>
  );
}
