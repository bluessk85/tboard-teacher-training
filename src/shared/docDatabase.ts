export const DOC_PROP_TYPES = [
  "title",
  "text",
  "number",
  "select",
  "multi_select",
  "checkbox",
  "date",
  "url",
  "person",
  "relation",
  "formula",
] as const;

export type DocPropType = (typeof DOC_PROP_TYPES)[number];

export type DocPropOption = { id: string; label: string };

export type DocPropDef = {
  id: string;
  name: string;
  type: DocPropType;
  options?: DocPropOption[];
  /** formula expression, e.g. `prop_a + prop_b` (numbers only). */
  formula?: string;
  /** relation target database id */
  relationDbId?: string;
};

export type DocCellValue = string | number | boolean | null;

export type DocDbRow = {
  id: string;
  cells: Record<string, DocCellValue>;
  position: number;
  pageId?: string | null;
};

export type DocDbViewType = "table" | "board" | "calendar" | "list";

export type DocDbView = {
  id: string;
  name: string;
  type: DocDbViewType;
  groupBy?: string | null;
  filterPropId?: string | null;
  filterValue?: string | null;
  sortPropId?: string | null;
  sortDir?: "asc" | "desc";
};

export type DocDatabase = {
  id: string;
  title: string;
  properties: DocPropDef[];
  rows: DocDbRow[];
  views: DocDbView[];
  createdAt: string;
  updatedAt: string;
};

export function defaultDocViews(): DocDbView[] {
  return [{ id: "view_table", name: "표", type: "table" }];
}

/** Evaluate a tiny numeric formula against row cells. Unknown → null. */
export function evalDocFormula(expr: string, cells: Record<string, DocCellValue>): number | null {
  const trimmed = expr.trim();
  if (!trimmed || trimmed.length > 120) return null;
  if (!/^[\w\s.+\-*/()]+$/.test(trimmed)) return null;
  let code = trimmed;
  for (const [key, value] of Object.entries(cells)) {
    const num = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(num)) continue;
    code = code.replaceAll(key, String(num));
  }
  if (/[a-zA-Z_]/.test(code)) return null;
  try {
    // ponytail: tiny sandbox for number-only exprs; ceiling = no functions/strings.
    const result = Function(`"use strict"; return (${code});`)() as unknown;
    return typeof result === "number" && Number.isFinite(result) ? result : null;
  } catch {
    return null;
  }
}

export function filterSortRows(
  rows: DocDbRow[],
  view: DocDbView | undefined,
): DocDbRow[] {
  let out = rows.slice();
  if (view?.filterPropId && view.filterValue) {
    out = out.filter((row) => String(row.cells[view.filterPropId!] ?? "") === view.filterValue);
  }
  if (view?.sortPropId) {
    const dir = view.sortDir === "desc" ? -1 : 1;
    const key = view.sortPropId;
    out.sort((a, b) => {
      const av = a.cells[key];
      const bv = b.cells[key];
      if (av === bv) return 0;
      if (av == null) return 1;
      if (bv == null) return -1;
      return av < bv ? -dir : av > bv ? dir : 0;
    });
  }
  return out;
}

const PROP_TYPES = new Set<string>(DOC_PROP_TYPES);
const MAX_PROPS = 24;
const MAX_ROWS = 500;
const MAX_OPTIONS = 40;
const MAX_NAME = 80;
const MAX_ID = 40;

export function defaultDocProperties(): DocPropDef[] {
  return [
    { id: "prop_title", name: "이름", type: "title" },
    {
      id: "prop_status",
      name: "상태",
      type: "select",
      options: [
        { id: "opt_todo", label: "시작 전" },
        { id: "opt_doing", label: "진행 중" },
        { id: "opt_done", label: "완료" },
      ],
    },
  ];
}

export function emptyDocRowCells(properties: DocPropDef[]): Record<string, DocCellValue> {
  const cells: Record<string, DocCellValue> = {};
  for (const prop of properties) {
    if (prop.type === "formula") continue;
    cells[prop.id] =
      prop.type === "checkbox" ? false : prop.type === "number" ? null : "";
  }
  return cells;
}

export function normalizeDocViews(input: unknown): DocDbView[] | null {
  if (!Array.isArray(input) || input.length > 20) return null;
  const out: DocDbView[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== "object") return null;
    const rec = raw as Record<string, unknown>;
    if (typeof rec.id !== "string" || typeof rec.name !== "string") return null;
    if (
      rec.type !== "table" &&
      rec.type !== "board" &&
      rec.type !== "calendar" &&
      rec.type !== "list"
    ) {
      return null;
    }
    out.push({
      id: rec.id.slice(0, MAX_ID),
      name: rec.name.slice(0, MAX_NAME),
      type: rec.type,
      groupBy: typeof rec.groupBy === "string" ? rec.groupBy : null,
      filterPropId: typeof rec.filterPropId === "string" ? rec.filterPropId : null,
      filterValue: typeof rec.filterValue === "string" ? rec.filterValue : null,
      sortPropId: typeof rec.sortPropId === "string" ? rec.sortPropId : null,
      sortDir: rec.sortDir === "desc" ? "desc" : "asc",
    });
  }
  return out.length ? out : defaultDocViews();
}

export function normalizeDocProperties(input: unknown): DocPropDef[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > MAX_PROPS) return null;
  const out: DocPropDef[] = [];
  let titles = 0;
  for (const raw of input) {
    if (!raw || typeof raw !== "object") return null;
    const rec = raw as Record<string, unknown>;
    if (typeof rec.id !== "string" || rec.id.length === 0 || rec.id.length > MAX_ID) return null;
    if (typeof rec.name !== "string" || !rec.name.trim()) return null;
    if (typeof rec.type !== "string" || !PROP_TYPES.has(rec.type)) return null;
    const type = rec.type as DocPropType;
    if (type === "title") titles += 1;
    const prop: DocPropDef = {
      id: rec.id,
      name: rec.name.trim().slice(0, MAX_NAME),
      type,
    };
    if (type === "select" || type === "multi_select") {
      if (!Array.isArray(rec.options) || rec.options.length === 0 || rec.options.length > MAX_OPTIONS) {
        return null;
      }
      const options: DocPropOption[] = [];
      for (const opt of rec.options) {
        if (!opt || typeof opt !== "object") return null;
        const o = opt as Record<string, unknown>;
        if (typeof o.id !== "string" || typeof o.label !== "string") return null;
        options.push({ id: o.id.slice(0, MAX_ID), label: o.label.slice(0, MAX_NAME) });
      }
      prop.options = options;
    }
    if (type === "formula" && typeof rec.formula === "string") {
      prop.formula = rec.formula.slice(0, 120);
    }
    if (type === "relation" && typeof rec.relationDbId === "string") {
      prop.relationDbId = rec.relationDbId.slice(0, MAX_ID);
    }
    out.push(prop);
  }
  if (titles !== 1) return null;
  return out;
}

export function normalizeDocCells(
  properties: DocPropDef[],
  input: unknown,
): Record<string, DocCellValue> | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const raw = input as Record<string, unknown>;
  const cells = emptyDocRowCells(properties);
  for (const prop of properties) {
    if (!(prop.id in raw)) continue;
    const value = raw[prop.id];
    if (prop.type === "checkbox") {
      cells[prop.id] = value === true;
      continue;
    }
    if (prop.type === "number") {
      if (value === null || value === "") {
        cells[prop.id] = null;
      } else if (typeof value === "number" && Number.isFinite(value)) {
        cells[prop.id] = value;
      } else if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) {
        cells[prop.id] = Number(value);
      } else {
        return null;
      }
      continue;
    }
    if (typeof value !== "string") return null;
    if (prop.type === "select") {
      const ok = (prop.options ?? []).some((opt) => opt.id === value) || value === "";
      if (!ok) return null;
    }
    if (prop.type === "formula") continue;
    cells[prop.id] = value.slice(0, 4000);
  }
  return cells;
}

export function normalizeDocDbRows(properties: DocPropDef[], input: unknown): DocDbRow[] | null {
  if (!Array.isArray(input) || input.length > MAX_ROWS) return null;
  const out: DocDbRow[] = [];
  for (const raw of input) {
    if (!raw || typeof raw !== "object") return null;
    const rec = raw as Record<string, unknown>;
    if (typeof rec.id !== "string" || rec.id.length === 0 || rec.id.length > MAX_ID) return null;
    if (typeof rec.position !== "number" || !Number.isFinite(rec.position)) return null;
    const cells = normalizeDocCells(properties, rec.cells);
    if (!cells) return null;
    out.push({ id: rec.id, cells, position: rec.position });
  }
  return out;
}
