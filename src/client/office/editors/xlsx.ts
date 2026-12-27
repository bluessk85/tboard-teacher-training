import { checkOfficeText, openOfficePackage, partTarget, type OfficePackage } from "./officePackage";

const S = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const PKG_REL = "http://schemas.openxmlformats.org/package/2006/relationships";
const XML = "http://www.w3.org/XML/1998/namespace";
const WORKBOOK = "xl/workbook.xml";
export const XLSX_LAST_ROW = 1_048_576;
export const XLSX_LAST_COLUMN = 16_384;
const CELL_LIMIT = 80_000;
const TEXT_LIMIT = 4_096;

type Address = { row: number; column: number };
type Area = { top: number; left: number; bottom: number; right: number };
export type XlsxCellKind = "text" | "number";
type Cell = { value: string; kind?: XlsxCellKind; locked: boolean; exists: boolean };
type SourceCell = { node: Element; address: Address };
type Shared = { value: string; rich: boolean };
type Edit = { value: string; kind: XlsxCellKind; address: Address };
type Sheet = {
  name: string; path: string; doc: Document;
  cells: Map<string, SourceCell>; locked: Area[]; hidden: Area[];
  protected: boolean; edits: Map<string, Edit>;
};

export type XlsxModel = {
  sheets: readonly string[];
  cell(sheet: number, row: number, column: number): Cell;
  setCell(sheet: number, row: number, column: number, value: string, emptyKind: XlsxCellKind): boolean;
  save(): Promise<Uint8Array>;
};

const kids = (el: Element, ns: string, name: string) => Array.from(el.children).filter((child) => child.namespaceURI === ns && child.localName === name);
const one = (el: Element, name: string) => kids(el, S, name)[0];
const yes = (value: string | null) => value === "1" || value === "true";
const node = (doc: Document, name: string) => doc.createElementNS(S, name);
function root(doc: Document, ns: string, tag: string) {
  if (doc.documentElement.namespaceURI !== ns || doc.documentElement.localName !== tag) throw Error("XLSX 내부 문서의 형식을 확인할 수 없습니다.");
  return doc.documentElement;
}

export function xlsxColumnName(column: number): string {
  let label = "";
  while (column > 0) {
    column--;
    label = String.fromCharCode(65 + column % 26) + label;
    column = Math.floor(column / 26);
  }
  return label;
}

export function xlsxAddress(ref: string): Address | null {
  const matched = /^([A-Z]{1,3})([1-9][0-9]{0,6})$/.exec(ref.toUpperCase());
  if (!matched) return null;
  const column = [...matched[1]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
  const row = Number(matched[2]);
  return row <= XLSX_LAST_ROW && column <= XLSX_LAST_COLUMN ? { row, column } : null;
}
function refOf({ row, column }: Address) { return xlsxColumnName(column) + row; }
function area(ref: string): Area | null {
  const refs = ref.split(":");
  if (!refs.length || refs.length > 2) return null;
  const a = xlsxAddress(refs[0]);
  const b = refs.length === 2 ? xlsxAddress(refs[1]) : a;
  return a && b && a.row <= b.row && a.column <= b.column
    ? { top: a.row, left: a.column, bottom: b.row, right: b.column }
    : null;
}
const inside = ({ row, column }: Address, a: Area) => row >= a.top && row <= a.bottom && column >= a.left && column <= a.right;

function numeric(input: string) {
  const trimmed = input.trim();
  if (!/^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/.test(trimmed)) throw Error("숫자 셀에는 숫자만 입력할 수 있습니다.");
  const value = Number(trimmed);
  const mantissa = trimmed.split(/[eE]/)[0].replace(/[+.-]/g, "").replace(/^0+|0+$/g, "");
  if (!Number.isFinite(value) || (value === 0 && mantissa.length > 0) || mantissa.length > 15) {
    throw Error("Excel 숫자 범위와 유효 숫자 15자리 이내로 입력하세요.");
  }
  return String(value);
}

async function sharedStrings(pkg: OfficePackage, path: string): Promise<Shared[]> {
  const sst = root(await pkg.readXml(path), S, "sst");
  const entries = kids(sst, S, "si");
  if (entries.length > CELL_LIMIT) throw Error("공유 문자열이 너무 많은 XLSX입니다.");
  return entries.map((si) => {
    const t = one(si, "t");
    if (t && si.childElementCount === 1 && t.childElementCount === 0) return { value: t.textContent ?? "", rich: false };
    return { value: kids(si, S, "r").map((r) => one(r, "t")?.textContent ?? "").join(""), rich: true };
  });
}

function scanSheet(doc: Document, path: string, name: string, protectedWorkbook: boolean): Sheet {
  const worksheet = root(doc, S, "worksheet");
  const data = one(worksheet, "sheetData");
  if (!data) throw Error("워크시트에 편집 가능한 셀 영역이 없습니다.");
  const cells = new Map<string, SourceCell>();
  const locked: Area[] = [];
  const hidden: Area[] = [];
  let protectedSheet = protectedWorkbook || !!one(worksheet, "sheetProtection");
  // Formatting/values in hidden columns and rows are kept, without exposing them in the active grid.
  for (const cols of kids(worksheet, S, "cols")) {
    for (const col of kids(cols, S, "col")) {
      if (!yes(col.getAttribute("hidden"))) continue;
      const left = Number(col.getAttribute("min"));
      const right = Number(col.getAttribute("max"));
      if (left >= 1 && right <= XLSX_LAST_COLUMN && left <= right) hidden.push({ top: 1, bottom: XLSX_LAST_ROW, left, right });
    }
  }
  const merged = one(worksheet, "mergeCells");
  if (merged) for (const region of kids(merged, S, "mergeCell")) {
    const bounds = area(region.getAttribute("ref") ?? "");
    if (bounds) locked.push(bounds);
    else protectedSheet = true;
  }
  const existingRows = kids(data, S, "row");
  if (existingRows.length > CELL_LIMIT) throw Error("행이 너무 많은 XLSX입니다.");
  let lastRow = 0;
  for (const row of existingRows) {
    const number = Number(row.getAttribute("r"));
    if (!Number.isInteger(number) || number <= lastRow || number > XLSX_LAST_ROW) throw Error("행 번호가 잘못된 XLSX입니다.");
    lastRow = number;
    if (yes(row.getAttribute("hidden"))) hidden.push({ top: number, bottom: number, left: 1, right: XLSX_LAST_COLUMN });
    let lastColumn = 0;
    for (const c of kids(row, S, "c")) {
      const address = xlsxAddress(c.getAttribute("r") ?? "");
      if (!address || address.row !== number || address.column <= lastColumn) throw Error("셀 주소가 잘못된 XLSX입니다.");
      if (cells.size >= CELL_LIMIT) throw Error("셀이 너무 많은 XLSX입니다.");
      lastColumn = address.column;
      cells.set(refOf(address), { node: c, address });
      const f = one(c, "f");
      const range = f?.getAttribute("ref");
      if (range) {
        const region = area(range);
        if (region) locked.push(region);
        else protectedSheet = true;
      }
    }
  }
  if (locked.length + hidden.length > CELL_LIMIT) throw Error("셀 범위가 너무 많은 XLSX입니다.");
  return { name, path, doc, cells, locked, hidden, protected: protectedSheet, edits: new Map() };
}

function rawCell(cell: Element, shared: readonly Shared[]): Cell {
  const value = one(cell, "v")?.textContent ?? "";
  const kind = cell.getAttribute("t");
  const formula = one(cell, "f");
  if (formula) return { value: formula.textContent ? "=" + formula.textContent : "공유·배열 수식", locked: true, exists: true };
  if (cell.hasAttribute("cm") || cell.hasAttribute("vm") || cell.hasAttribute("ph") ||
      Array.from(cell.children).some((el) => el.namespaceURI !== S || !["v", "is"].includes(el.localName))) {
    return { value: "", locked: true, exists: true };
  }
  if (kind === "s") {
    const ix = /^(0|[1-9][0-9]*)$/.test(value) ? Number(value) : -1;
    const item = shared[ix];
    return item ? { value: item.value, kind: "text", locked: item.rich, exists: true } : { value: "", locked: true, exists: true };
  }
  if (kind === "inlineStr") {
    const inline = one(cell, "is");
    if (!inline) return { value: "", kind: "text", locked: false, exists: true };
    const text = one(inline, "t");
    return text && inline.childElementCount === 1 && text.childElementCount === 0
      ? { value: text.textContent ?? "", kind: "text", locked: false, exists: true }
      : { value: kids(inline, S, "r").map((r) => one(r, "t")?.textContent ?? "").join(""), locked: true, exists: true };
  }
  if (kind === "str") return { value, kind: "text", locked: false, exists: true };
  if (kind === "n" || !kind) return { value, kind: value ? "number" : undefined, locked: false, exists: true };
  // Booleans, errors and ISO date cells stay as authored; dates using numeric styles retain their raw number.
  return { value, locked: true, exists: true };
}

function addBounds(bounds: Area | null, { row, column }: Address): Area {
  return bounds ? {
    top: Math.min(bounds.top, row), bottom: Math.max(bounds.bottom, row),
    left: Math.min(bounds.left, column), right: Math.max(bounds.right, column),
  } : { top: row, bottom: row, left: column, right: column };
}

function updatedSheet(sheet: Sheet) {
  // Work on a clone so download failures and repeated saves cannot replace the editing baseline.
  const doc = sheet.doc.cloneNode(true) as Document;
  const worksheet = root(doc, S, "worksheet");
  const data = one(worksheet, "sheetData")!;
  const rows = new Map(kids(data, S, "row").map((r) => [Number(r.getAttribute("r")), r]));
  let bounds = area(one(worksheet, "dimension")?.getAttribute("ref") ?? "");
  for (const { address } of sheet.cells.values()) bounds = addBounds(bounds, address);
  const edits = [...sheet.edits.values()].sort((a, b) => a.address.row - b.address.row || a.address.column - b.address.column);
  for (const { address, value, kind } of edits) {
    const ref = refOf(address);
    let row = rows.get(address.row);
    if (!row) {
      if (!value) continue;
      row = node(doc, "row");
      row.setAttribute("r", String(address.row));
      const ahead = [...rows].filter(([n]) => n > address.row).reduce<number | null>((min, [n]) => min === null || n < min ? n : min, null);
      data.insertBefore(row, ahead === null ? null : rows.get(ahead)!);
      rows.set(address.row, row);
    }
    const rowCells = kids(row, S, "c");
    let cell = rowCells.find((item) => item.getAttribute("r")?.toUpperCase() === ref);
    if (!cell) {
      if (!value) continue;
      cell = node(doc, "c"); cell.setAttribute("r", ref);
      const ahead = rowCells.find((item) => xlsxAddress(item.getAttribute("r") ?? "")!.column > address.column);
      row.insertBefore(cell, ahead ?? one(row, "extLst") ?? null);
      row.removeAttribute("spans");
    }
    for (const el of Array.from(cell.children)) if (el.namespaceURI === S && (el.localName === "v" || el.localName === "is")) el.remove();
    cell.removeAttribute("t");
    if (!value) continue;
    if (kind === "text") {
      cell.setAttribute("t", "inlineStr");
      const inline = node(doc, "is");
      const t = node(doc, "t");
      t.setAttributeNS(XML, "xml:space", "preserve");
      // SpreadsheetML escapes special sequences such as _x000D_. Escape an input that literally spells one.
      t.textContent = value.replace(/_x[\da-f]{4}_/gi, (match) => "_x005F_" + match.slice(1));
      inline.appendChild(t); cell.appendChild(inline);
    } else {
      const v = node(doc, "v"); v.textContent = value; cell.appendChild(v);
    }
    bounds = addBounds(bounds, address);
  }
  const dimension = one(worksheet, "dimension");
  if (dimension && bounds) {
    const start = refOf({ row: bounds.top, column: bounds.left });
    const end = refOf({ row: bounds.bottom, column: bounds.right });
    dimension.setAttribute("ref", start === end ? start : `${start}:${end}`);
  }
  return doc;
}

const unescapeText = (value: string) => value.replace(/_x([a-f0-9]{4})_/gi, (_, digits: string) => String.fromCharCode(Number.parseInt(digits, 16)));

export async function openXlsx(file: File): Promise<XlsxModel> {
  const pkg = await openOfficePackage(file, "xlsx");
  const workbook = await pkg.readXml(WORKBOOK);
  const book = root(workbook, S, "workbook");
  const sheetsRoot = one(book, "sheets");
  if (!sheetsRoot) throw Error("XLSX 시트 목록을 찾을 수 없습니다.");
  const relationships = root(await pkg.readXml("xl/_rels/workbook.xml.rels"), PKG_REL, "Relationships");
  const rels = new Map<string, {type: string; path: string}>();
  for (const rel of kids(relationships, PKG_REL, "Relationship")) {
    const id = rel.getAttribute("Id");
    const type = rel.getAttribute("Type");
    if (!id || !type || rels.has(id)) throw Error("XLSX 연결 목록을 확인할 수 없습니다.");
    if (type !== REL + "/worksheet" && type !== REL + "/sharedStrings") continue;
    if (/external/i.test(rel.getAttribute("TargetMode") ?? "")) throw Error("외부 시트 연결을 열 수 없습니다.");
    rels.set(id, { type, path: partTarget(WORKBOOK, rel.getAttribute("Target") ?? "") });
  }
  const sharedPath = [...rels.values()].find((r) => r.type === REL + "/sharedStrings")?.path;
  const shared = sharedPath ? await sharedStrings(pkg, sharedPath) : [];
  const visible = kids(sheetsRoot, S, "sheet").filter((s) => (s.getAttribute("state") ?? "visible") === "visible");
  if (!visible.length || visible.length > 24) throw Error("이 편집기는 보이는 시트 1~24개인 XLSX를 지원합니다.");
  const protectedWorkbook = !!one(book, "workbookProtection");
  const seenPaths = new Set<string>();
  const sheets: Sheet[] = [];
  let total = 0;
  for (const sheet of visible) {
    const rel = rels.get(sheet.getAttributeNS(REL, "id") ?? "");
    if (!rel || rel.type !== REL + "/worksheet" || seenPaths.has(rel.path)) throw Error("일반 워크시트만 열 수 있습니다.");
    const name = unescapeText(sheet.getAttribute("name") ?? "");
    if (!name) throw Error("이름 없는 워크시트는 열 수 없습니다.");
    const parsed = scanSheet(await pkg.readXml(rel.path), rel.path, name, protectedWorkbook);
    seenPaths.add(rel.path);
    total += parsed.cells.size;
    if (total > CELL_LIMIT) throw Error("보이는 시트의 셀을 합쳐 최대 8만 개까지 지원합니다.");
    sheets.push(parsed);
  }

  function cell(index: number, row: number, column: number): Cell {
    const sheet = sheets[index];
    const address = { row, column };
    if (!sheet || !Number.isInteger(row) || !Number.isInteger(column) || row < 1 || row > XLSX_LAST_ROW || column < 1 || column > XLSX_LAST_COLUMN) {
      throw Error("시트 또는 셀 주소가 범위를 벗어났습니다.");
    }
    if (sheet.hidden.some((range) => inside(address, range))) return { value: "", locked: true, exists: false };
    const ref = refOf(address);
    const source = sheet.cells.get(ref);
    const original: Cell = source ? rawCell(source.node, shared) : { value: "", locked: false, exists: false };
    const edit = sheet.edits.get(ref);
    const value = edit?.value ?? (original.kind === "text" ? unescapeText(original.value) : original.value);
    return { ...original, value, kind: edit?.kind ?? original.kind,
      // Single-line inputs must never silently drop line breaks or other unsupported characters on blur.
      locked: original.locked || value.length > TEXT_LIMIT || /[^\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u.test(value)
        || sheet.protected || sheet.locked.some((range) => inside(address, range)) };
  }

  return {
    sheets: sheets.map((s) => s.name),
    cell,
    setCell(index, row, column, value, emptyKind) {
      const state = cell(index, row, column);
      if (state.locked) throw Error("수식·병합·보호·복합 셀은 수정하지 않습니다.");
      if (emptyKind !== "text" && emptyKind !== "number") throw Error("지원하지 않는 셀 입력 방식입니다.");
      const kind = state.kind ?? emptyKind;
      const final = value !== "" && kind === "number" ? numeric(value) : value;
      checkOfficeText(final, TEXT_LIMIT);
      if (/[\t\r\n]/.test(final)) throw Error("여러 줄 또는 탭이 포함된 셀은 원본으로 보존합니다.");
      if (state.value === final) return false;
      const address = { row, column };
      const sheet = sheets[index];
      const ref = refOf(address);
      if (!sheet.edits.has(ref) && sheet.edits.size >= CELL_LIMIT) throw Error("한 번에 수정할 수 있는 셀이 너무 많습니다.");
      sheet.edits.set(ref, { value: final, kind, address });
      return true;
    },
    async save() {
      const changes = new Map<string, Document>();
      for (const sheet of sheets) if (sheet.edits.size) changes.set(sheet.path, updatedSheet(sheet));
      if (changes.size) {
        // Input values can affect cached results. Do not compute or remove formulas in the web editor.
        const updated = workbook.cloneNode(true) as Document;
        const w = updated.documentElement;
        const calc = one(w, "calcPr") ?? node(updated, "calcPr");
        if (!calc.parentNode) w.insertBefore(calc, Array.from(w.children).find((el) => el.namespaceURI === S &&
          ["oleSize", "customWorkbookViews", "pivotCaches", "smartTagPr", "smartTagTypes", "webPublishing", "fileRecoveryPr", "webPublishObjects", "extLst"].includes(el.localName)) ?? null);
        calc.setAttribute("fullCalcOnLoad", "1");
        changes.set(WORKBOOK, updated);
      }
      return pkg.save(changes);
    },
  };
}
