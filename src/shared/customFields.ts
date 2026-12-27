/**
 * Pure custom-field def/value helpers.
 * Assert via: npm run check:fields (imports this module).
 */

import type {
  BoardSettings,
  CustomFieldDef,
  CustomFieldType,
  PostFields,
  ReactionsMode,
  TableColumnId,
} from "./types";


export const MAX_CUSTOM_FIELD_DEFS = 12;
export const MAX_SELECT_OPTIONS = 20;

const FIELD_TYPES: ReadonlySet<string> = new Set([
  "text",
  "select",
  "number",
  "date",
  "mood",
  "stars",
  "yesno",
]);

export function isCustomFieldType(value: unknown): value is CustomFieldType {
  return typeof value === "string" && FIELD_TYPES.has(value);
}

export const MOOD_CHOICES = [
  { id: "good", emoji: "😊", label: "좋아요" },
  { id: "best", emoji: "🤩", label: "최고" },
  { id: "ok", emoji: "😐", label: "그냥 그래" },
  { id: "think", emoji: "🤔", label: "고민중" },
  { id: "sad", emoji: "😢", label: "아쉬워" },
  { id: "mad", emoji: "😤", label: "화나요" },
] as const;

export type MoodId = (typeof MOOD_CHOICES)[number]["id"];

export function moodById(id: string): (typeof MOOD_CHOICES)[number] | undefined {
  return MOOD_CHOICES.find((m) => m.id === id);
}

export const STARS_MIN = 1;
export const STARS_MAX = 5;

export function isValidStars(value: number): boolean {
  return Number.isInteger(value) && value >= STARS_MIN && value <= STARS_MAX;
}

export function formatStars(value: number): string {
  if (!isValidStars(value)) return String(value);
  return `${"★".repeat(value)}${"☆".repeat(STARS_MAX - value)}`;
}

export const YESNO_YES = "yes";
export const YESNO_NO = "no";

export function formatYesNo(value: string): string | null {
  if (value === YESNO_YES) return "👍 찬성";
  if (value === YESNO_NO) return "👎 반대";
  return null;
}

export const CUSTOM_FIELD_TYPE_LABELS: Record<CustomFieldType, string> = {
  text: "짧은 글",
  select: "고르기",
  number: "숫자",
  date: "날짜",
  mood: "기분",
  stars: "별점",
  yesno: "찬반",
};

export type FieldPreset = {
  readonly id: string;
  readonly title: string;
  readonly hint: string;
  readonly sample: string;
  readonly type: CustomFieldType;
  readonly label: string;
  readonly options?: readonly { readonly label: string }[];
};

/** One-click classroom items for board settings. */
export const FIELD_PRESETS: readonly FieldPreset[] = [
  {
    id: "mood",
    title: "기분",
    hint: "지금 마음을 이모지로",
    sample: "😊 🤩 😢",
    type: "mood",
    label: "지금 기분",
  },
  {
    id: "stars",
    title: "별점",
    hint: "1~5점으로 평가",
    sample: "★★★☆☆",
    type: "stars",
    label: "별점",
  },
  {
    id: "yesno",
    title: "찬반",
    hint: "찬성 또는 반대",
    sample: "👍 👎",
    type: "yesno",
    label: "의견",
  },
  {
    id: "understand",
    title: "이해도",
    hint: "수업이 얼마나 남았는지",
    sample: "🟢 🟡 🔴",
    type: "select",
    label: "이해도",
    options: [
      { label: "🟢 잘 이해함" },
      { label: "🟡 보통" },
      { label: "🔴 어려움" },
    ],
  },
  {
    id: "confidence",
    title: "자신감",
    hint: "이 과제에 대한 자신감",
    sample: "💪 🌱",
    type: "select",
    label: "자신감",
    options: [
      { label: "💪 할 수 있어" },
      { label: "🌱 아직 연습 중" },
      { label: "🆘 도움이 필요해" },
    ],
  },
  {
    id: "group",
    title: "조",
    hint: "모둠 이름",
    sample: "3모둠",
    type: "text",
    label: "조",
  },
  {
    id: "score",
    title: "점수",
    hint: "숫자로 기록",
    sample: "95",
    type: "number",
    label: "점수",
  },
  {
    id: "when",
    title: "날짜",
    hint: "날짜 찍기",
    sample: "5/12",
    type: "date",
    label: "날짜",
  },
  {
    id: "note",
    title: "한줄",
    hint: "짧은 소감",
    sample: "재미있었어요",
    type: "text",
    label: "한줄 소감",
  },
];

export function sortCustomFieldDefs(
  defs: readonly CustomFieldDef[] | undefined | null,
): CustomFieldDef[] {
  if (!defs?.length) return [];
  return [...defs].sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
}

/** Display string for a stored value; null when empty. Select resolves option label. */
export function formatFieldDisplay(
  def: CustomFieldDef,
  value: string | number | null | undefined,
): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value === "string" && value.trim() === "") return null;
  if (def.type === "select") {
    const opt = (def.options || []).find((o) => o.id === value);
    return opt?.label ?? String(value);
  }
  if (def.type === "mood") {
    const mood = moodById(String(value));
    return mood ? `${mood.emoji} ${mood.label}` : String(value);
  }
  if (def.type === "stars") {
    const n = typeof value === "number" ? value : Number(value);
    return Number.isFinite(n) ? formatStars(n) : String(value);
  }
  if (def.type === "yesno") {
    return formatYesNo(String(value)) ?? String(value);
  }
  return String(value);
}

/** Strict calendar date: YYYY-MM-DD, real day in month. */
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidCustomFieldDate(value: string): boolean {
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return (
    dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d
  );
}

export type ValidatePostFieldsResult =
  | { ok: true; fields: PostFields }
  | { ok: false; error: string };

function isEmptyValue(v: unknown): boolean {
  if (v === undefined || v === null) return true;
  if (typeof v === "string" && v.trim() === "") return true;
  return false;
}

/**
 * Validate and normalize post field values against board defs.
 * - Unknown keys are stripped
 * - Optional empty → key omitted
 * - Required missing → error
 * - select stores option **id** string
 * - number: finite number or null
 * - date: YYYY-MM-DD only
 */
export function validatePostFields(
  defs: readonly CustomFieldDef[] | undefined | null,
  fields: unknown,
): ValidatePostFieldsResult {
  const list = Array.isArray(defs) ? defs : [];
  if (fields === undefined || fields === null) {
    // treat as empty object
  } else if (typeof fields !== "object" || Array.isArray(fields)) {
    return { ok: false, error: "fields must be an object" };
  }
  const raw: Record<string, unknown> =
    fields && typeof fields === "object" && !Array.isArray(fields)
      ? (fields as Record<string, unknown>)
      : {};

  const out: PostFields = {};

  for (const def of list) {
    if (!def || typeof def.id !== "string" || !def.id) continue;
    const key = def.id;
    const hasKey = Object.prototype.hasOwnProperty.call(raw, key);
    const value = hasKey ? raw[key] : undefined;

    if (isEmptyValue(value)) {
      if (def.required) {
        return { ok: false, error: `required field missing: ${key}` };
      }
      continue;
    }

    if (def.type === "text") {
      if (typeof value !== "string") {
        return { ok: false, error: `field ${key}: expected string` };
      }
      out[key] = value;
      continue;
    }

    if (def.type === "select") {
      if (typeof value !== "string") {
        return { ok: false, error: `field ${key}: expected option id string` };
      }
      const optionIds = new Set<string>();
      for (const opt of def.options ?? []) {
        if (opt && typeof opt.id === "string") optionIds.add(opt.id);
      }
      if (!optionIds.has(value)) {
        return { ok: false, error: `field ${key}: invalid option` };
      }
      out[key] = value;
      continue;
    }

    if (def.type === "number") {
      let n: number | null;
      if (value === null) {
        n = null;
      } else if (typeof value === "number") {
        n = value;
      } else if (typeof value === "string" && value.trim() !== "") {
        n = Number(value);
      } else {
        return { ok: false, error: `field ${key}: expected number` };
      }
      if (n !== null && !Number.isFinite(n)) {
        return { ok: false, error: `field ${key}: number must be finite` };
      }
      if (n === null) {
        if (def.required) {
          return { ok: false, error: `required field missing: ${key}` };
        }
        continue;
      }
      out[key] = n;
      continue;
    }

    if (def.type === "date") {
      if (typeof value !== "string") {
        return { ok: false, error: `field ${key}: expected YYYY-MM-DD string` };
      }
      if (!isValidCustomFieldDate(value)) {
        return { ok: false, error: `field ${key}: invalid date (use YYYY-MM-DD)` };
      }
      out[key] = value;
      continue;
    }

    if (def.type === "mood") {
      if (typeof value !== "string") {
        return { ok: false, error: `field ${key}: expected mood id` };
      }
      if (!moodById(value)) {
        return { ok: false, error: `field ${key}: invalid mood` };
      }
      out[key] = value;
      continue;
    }

    if (def.type === "stars") {
      let n: number;
      if (typeof value === "number") n = value;
      else if (typeof value === "string" && value.trim() !== "") n = Number(value);
      else return { ok: false, error: `field ${key}: expected 1-5` };
      if (!isValidStars(n)) {
        return { ok: false, error: `field ${key}: stars must be ${STARS_MIN}-${STARS_MAX}` };
      }
      out[key] = n;
      continue;
    }

    if (def.type === "yesno") {
      if (value !== YESNO_YES && value !== YESNO_NO) {
        return { ok: false, error: `field ${key}: expected yes or no` };
      }
      out[key] = value;
      continue;
    }

    return { ok: false, error: `field ${key}: unknown type` };
  }

  // Unknown keys intentionally not copied (strip).
  return { ok: true, fields: out };
}

export type NormalizeCustomFieldDefsResult =
  | { ok: true; defs: CustomFieldDef[] }
  | { ok: false; error: string };

export type NormalizeCustomFieldDefsOpts = {
  /**
   * When true (default for UI prepare), blank select option labels are dropped.
   * When false, blank option id/label is an error (strict API).
   */
  dropBlankSelectOptions?: boolean;
};

/**
 * Normalize/validate board custom field definitions (settings save).
 * Caps: max 12 defs, select max 20 options.
 */
export function normalizeCustomFieldDefs(
  raw: unknown,
  opts?: NormalizeCustomFieldDefsOpts,
): NormalizeCustomFieldDefsResult {
  const dropBlank = opts?.dropBlankSelectOptions === true;
  if (raw === undefined || raw === null) {
    return { ok: true, defs: [] };
  }
  if (!Array.isArray(raw)) {
    return { ok: false, error: "customFields must be an array" };
  }
  if (raw.length > MAX_CUSTOM_FIELD_DEFS) {
    return {
      ok: false,
      error: `customFields max ${MAX_CUSTOM_FIELD_DEFS} definitions`,
    };
  }

  const defs: CustomFieldDef[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < raw.length; i++) {
    const row = raw[i];
    if (!row || typeof row !== "object") {
      return { ok: false, error: `customFields[${i}]: invalid` };
    }
    const obj = row as Record<string, unknown>;
    const id = typeof obj.id === "string" ? obj.id.trim() : "";
    const label = typeof obj.label === "string" ? obj.label.trim() : "";
    const type = obj.type;
    if (!id) return { ok: false, error: `customFields[${i}]: id required` };
    if (seen.has(id)) return { ok: false, error: `customFields[${i}]: duplicate id` };
    seen.add(id);
    if (!label) return { ok: false, error: `customFields[${i}]: label required` };
    if (!isCustomFieldType(type)) {
      return { ok: false, error: `customFields[${i}]: invalid type` };
    }

    const position =
      typeof obj.position === "number" && Number.isFinite(obj.position)
        ? obj.position
        : i;
    const required = obj.required === true;

    const def: CustomFieldDef = {
      id: id.slice(0, 64),
      label: label.slice(0, 120),
      type,
      position,
    };
    if (required) def.required = true;

    if (type === "select") {
      if (obj.options != null && !Array.isArray(obj.options)) {
        return { ok: false, error: `customFields[${i}]: select options required` };
      }
      const rawOpts = Array.isArray(obj.options) ? obj.options : [];
      if (rawOpts.length > MAX_SELECT_OPTIONS) {
        return {
          ok: false,
          error: `customFields[${i}]: max ${MAX_SELECT_OPTIONS} options`,
        };
      }
      const options: { id: string; label: string }[] = [];
      const optIds = new Set<string>();
      for (let j = 0; j < rawOpts.length; j++) {
        const o = rawOpts[j];
        if (!o || typeof o !== "object") {
          if (dropBlank) continue;
          return { ok: false, error: `customFields[${i}].options[${j}]: invalid` };
        }
        const orow = o as Record<string, unknown>;
        const oid = typeof orow.id === "string" ? orow.id.trim() : "";
        const olabel = typeof orow.label === "string" ? orow.label.trim() : "";
        if (!oid || !olabel) {
          if (dropBlank) continue;
          return {
            ok: false,
            error: `customFields[${i}].options[${j}]: id and label required`,
          };
        }
        if (optIds.has(oid)) {
          return {
            ok: false,
            error: `customFields[${i}].options[${j}]: duplicate id`,
          };
        }
        optIds.add(oid);
        options.push({ id: oid.slice(0, 64), label: olabel.slice(0, 120) });
      }
      if (options.length > MAX_SELECT_OPTIONS) {
        return {
          ok: false,
          error: `customFields[${i}]: max ${MAX_SELECT_OPTIONS} options`,
        };
      }
      def.options = options;
    }

    defs.push(def);
  }

  defs.sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));
  // Stable positions 0..n-1 after sort
  for (let i = 0; i < defs.length; i++) defs[i]!.position = i;
  return { ok: true, defs };
}

/**
 * Single entry for UI + API: trim, reindex, drop blank select labels, then normalize.
 * Prefer this over hand-rolled client prepare helpers.
 */
export function prepareCustomFieldDefs(
  defs: readonly CustomFieldDef[],
): NormalizeCustomFieldDefsResult {
  if (defs.length > MAX_CUSTOM_FIELD_DEFS) {
    return {
      ok: false,
      error: `customFields max ${MAX_CUSTOM_FIELD_DEFS} definitions`,
    };
  }
  const raw = defs.map((d, i) => ({
    id: d.id,
    label: d.label,
    type: d.type,
    required: d.required,
    position: i,
    options: d.type === "select" ? d.options : undefined,
  }));
  return normalizeCustomFieldDefs(raw, { dropBlankSelectOptions: true });
}

/** Drop field keys that are not in current defs (e.g. after def delete). */
export function stripUnknownPostFields(
  defs: readonly CustomFieldDef[] | undefined | null,
  fields: PostFields | undefined | null,
): PostFields {
  if (!fields || typeof fields !== "object") return {};
  const allowed = new Set((defs || []).map((d) => d.id));
  const out: PostFields = {};
  for (const [k, v] of Object.entries(fields)) {
    if (allowed.has(k)) out[k] = v;
  }
  return out;
}

// --- Board settings allowlist merge (kept here so strip-types checks have no cross-file value imports) ---


const SORT_BY = new Set(["newest", "oldest", "score", "manual"]);
const TABLE_COLS = new Set<string>([
  "title",
  "body",
  "author",
  "reactions",
  "status",
  "createdAt",
  "attachments",
  "poll",
  "comments",
  "actions",
]);

const DEFAULT_TABLE_COLUMN_IDS: readonly TableColumnId[] = [
  "title",
  "body",
  "author",
  "reactions",
  "createdAt",
  "attachments",
  "actions",
];

export type MergeBoardSettingsResult =
  | { ok: true; settings: BoardSettings }
  | { ok: false; error: string; code: string };

function asBool(v: unknown): boolean | undefined {
  if (typeof v === "boolean") return v;
  return undefined;
}

function asString(v: unknown): string | undefined {
  if (typeof v === "string") return v;
  return undefined;
}

function parseReactionsModeLocal(value: unknown): ReactionsMode {
  if (value === "all" || value === "heart" || value === "thumb" || value === "off") return value;
  return "all";
}

function parseTableColumns(v: unknown): readonly TableColumnId[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: TableColumnId[] = [];
  for (const item of v) {
    if (typeof item === "string" && TABLE_COLS.has(item)) {
      out.push(item as TableColumnId);
    }
  }
  return out.length ? out : [...DEFAULT_TABLE_COLUMN_IDS];
}

/**
 * Allowlist-merge a settings patch. Unknown keys dropped.
 * customFields fully replaced after normalize (blank select options dropped).
 */
export function mergeBoardSettings(
  current: BoardSettings,
  patch: unknown,
): MergeBoardSettingsResult {
  if (patch === undefined || patch === null) {
    return { ok: true, settings: { ...current } };
  }
  if (typeof patch !== "object" || Array.isArray(patch)) {
    return { ok: false, error: "settings must be an object", code: "invalid_settings" };
  }

  const p = patch as Record<string, unknown>;
  const next: BoardSettings = { ...current };

  const sectionsEnabled = asBool(p.sectionsEnabled);
  if (sectionsEnabled !== undefined) next.sectionsEnabled = sectionsEnabled;
  const attribution = asBool(p.attribution);
  if (attribution !== undefined) next.attribution = attribution;
  const requireApproval = asBool(p.requireApproval);
  if (requireApproval !== undefined) next.requireApproval = requireApproval;
  const frozen = asBool(p.frozen);
  if (frozen !== undefined) next.frozen = frozen;
  const commentsEnabled = asBool(p.commentsEnabled);
  if (commentsEnabled !== undefined) next.commentsEnabled = commentsEnabled;
  const showTimestamps = asBool(p.showTimestamps);
  if (showTimestamps !== undefined) next.showTimestamps = showTimestamps;
  const viewShareEnabled = asBool(p.viewShareEnabled);
  if (viewShareEnabled !== undefined) next.viewShareEnabled = viewShareEnabled;
  const editShareEnabled = asBool(p.editShareEnabled);
  if (editShareEnabled !== undefined) next.editShareEnabled = editShareEnabled;
  const mapClusterPins = asBool(p.mapClusterPins);
  if (mapClusterPins !== undefined) next.mapClusterPins = mapClusterPins;
  const mapShowRoute = asBool(p.mapShowRoute);
  if (mapShowRoute !== undefined) next.mapShowRoute = mapShowRoute;
  const requireDisplayName = asBool(p.requireDisplayName);
  if (requireDisplayName !== undefined) next.requireDisplayName = requireDisplayName;
  const timerAutoFreeze = asBool(p.timerAutoFreeze);
  if (timerAutoFreeze !== undefined) next.timerAutoFreeze = timerAutoFreeze;
  if ("timerEndsAt" in p) {
    if (p.timerEndsAt === null || p.timerEndsAt === "") next.timerEndsAt = null;
    else if (typeof p.timerEndsAt === "string") next.timerEndsAt = p.timerEndsAt;
  }
  if ("spotlightPostId" in p) {
    if (p.spotlightPostId === null || p.spotlightPostId === "") next.spotlightPostId = null;
    else if (typeof p.spotlightPostId === "string" && p.spotlightPostId.length <= 80) {
      next.spotlightPostId = p.spotlightPostId;
    }
  }
  if ("cardSize" in p) {
    const s = asString(p.cardSize);
    if (s === "s" || s === "m" || s === "l") next.cardSize = s;
  }
  if ("font" in p) {
    const s = asString(p.font);
    if (s === "sans" || s === "serif" || s === "rounded") next.font = s;
  }

  if ("reactionsMode" in p) {
    next.reactionsMode = parseReactionsModeLocal(p.reactionsMode);
  }
  if ("sortBy" in p) {
    const s = asString(p.sortBy);
    if (s && SORT_BY.has(s)) next.sortBy = s as BoardSettings["sortBy"];
  }
  if ("tableColumns" in p) {
    const cols = parseTableColumns(p.tableColumns);
    if (cols) next.tableColumns = cols;
  }
  if ("customFields" in p) {
    const norm = normalizeCustomFieldDefs(p.customFields, { dropBlankSelectOptions: true });
    if (!norm.ok) return { ok: false, error: norm.error, code: "invalid_fields" };
    next.customFields = norm.defs;
  }

  return { ok: true, settings: next };
}
