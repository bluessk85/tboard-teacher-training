import JSZip from "jszip";
import type { JSONContent } from "@tiptap/core";
import { assertZipInflatesWithinLimits } from "../vendor/zip-gate";
import { parseDocxTableRows } from "@shared/officeDocxTable";

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const XML = "http://www.w3.org/XML/1998/namespace";
const CT = "http://schemas.openxmlformats.org/package/2006/content-types";
const RELS = "http://schemas.openxmlformats.org/package/2006/relationships";
const OFFICE_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/";
const MAIN = "word/document.xml";
const DOCX_CT = "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml";
export const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export const DOCX_MAX_BYTES = 25 * 1024 * 1024;
const MAX_TEXT = 300_000;
const MAX_NODES = 30_000;
const MARKS = { bold: "b", italic: "i", underline: "u" } as const;
const RUN_ORDER = "rStyle rFonts b bCs i iCs caps smallCaps strike dstrike outline shadow emboss imprint noProof snapToGrid vanish webHidden color spacing w kern position sz szCs highlight u effect bdr shd fitText vertAlign rtl cs em lang eastAsianLayout specVanish oMath rPrChange".split(" ");

// From IeumOffice / GenOffice docx-engine generate.ts (Apache-2.0); namespace-aware adaptation.
const P_ORDER = "pStyle keepNext keepLines pageBreakBefore framePr widowControl numPr suppressLineNumbers pBdr shd tabs suppressAutoHyphens kinsoku wordWrap overflowPunct topLinePunct autoSpaceDE autoSpaceDN bidi adjustRightInd snapToGrid spacing ind contextualSpacing mirrorIndents suppressOverlap jc textDirection textAlignment textboxTightWrap outlineLvl divId cnfStyle rPr sectPr pPrChange".split(" ");

const isW = (el: Element, name: string) => el.namespaceURI === W && el.localName === name;
const child = (el: Element, name: string) => Array.from(el.children).find((e) => isW(e, name));
const val = (el: Element | undefined) => el?.getAttributeNS(W, "val");
const attr = (el: Element, name: string, value: string) => el.setAttributeNS(W, `w:${name}`, value);
const element = (doc: Document, name: string) => doc.createElementNS(W, `w:${name}`);
const alignOf = (value: unknown) => value === "center" || value === "right" || value === "both" || value === "left" ? value : null;
const enabled = (el: Element | undefined) => !!el && !/^(0|off|false|none)$/i.test(val(el) ?? "");

export type DocxSession = {
  content: JSONContent;
  locked: readonly number[];
  save(content: JSONContent): Promise<Uint8Array>;
};

function xml(bytes: Uint8Array): Document {
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { throw Error("UTF-8로 저장된 DOCX 문서만 열 수 있습니다."); }
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw Error("외부 선언을 포함한 XML은 열 수 없습니다.");
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.getElementsByTagNameNS("*", "parsererror").length) throw Error("DOCX 내부 문서를 읽을 수 없습니다.");
  return doc;
}

function setProperty(parent: Element, name: string, value: string, order: readonly string[]) {
  const found = child(parent, name);
  const node = found ?? element(parent.ownerDocument, name);
  attr(node, "val", value);
  if (!found) {
    const ahead = Array.from(parent.children).find((e) => e.namespaceURI === W && order.indexOf(e.localName) > order.indexOf(name));
    parent.insertBefore(node, ahead ?? null);
  }
}

function paragraphModel(p: Element, sourceId: number, runs: Element[]): JSONContent | null {
  const props = child(p, "pPr");
  // Section breaks, lists and changes require document-level commands; keep them untouched.
  if (props && ["sectPr", "numPr", "pPrChange"].some((name) => child(props, name))) return null;
  const chunks: JSONContent[] = [];
  for (const run of p.children) {
    if (run === props) continue;
    if (!isW(run, "r")) return null;
    const rPr = child(run, "rPr");
    if (rPr && child(rPr, "rPrChange")) return null;
    const parts = Array.from(run.children).filter((e) => e !== rPr);
    if (parts.some((part) => !isW(part, "t") || part.childElementCount > 0 || /[\t\r\n]/.test(part.textContent ?? ""))) return null;
    const text = parts.map((part) => part.textContent).join("");
    if (!text) continue;
    const marks: NonNullable<JSONContent["marks"]> = [];
    for (const [mark, tag] of Object.entries(MARKS)) {
      if (rPr && enabled(child(rPr, tag))) marks.push({ type: mark });
    }
    if (rPr || run.attributes.length) {
      const id = runs.push(run) - 1;
      const rawSize = Number(rPr && val(child(rPr, "sz")));
      const size = rawSize >= 12 && rawSize <= 144 ? rawSize / 2 : null;
      const rawColor = rPr && val(child(rPr, "color"));
      const color = rawColor && /^[A-Fa-f0-9]{6}$/.test(rawColor) ? `#${rawColor}` : null;
      marks.push({ type: "sourceRun", attrs: { id, size, color } });
    }
    chunks.push({ type: "text", text, ...(marks.length ? { marks } : {}) });
  }
  return { type: "paragraph", attrs: { sourceId, align: alignOf(props && val(child(props, "jc"))) }, content: chunks };
}

function makeParagraph(doc: Document, node: JSONContent, source: Element | undefined, runs: readonly Element[]): Element {
  const p = source ? doc.importNode(source, false) : element(doc, "p");
  const original = source && child(source, "pPr");
  const existingAlign = original && alignOf(val(child(original, "jc")));
  const align = alignOf(node.attrs?.align);
  if (original || align) {
    const pPr = original ? doc.importNode(original, true) : element(doc, "pPr");
    if (align && align !== existingAlign) setProperty(pPr, "jc", align, P_ORDER);
    p.appendChild(pPr);
  }
  for (const chunk of node.content ?? []) {
    if (chunk.type !== "text" || !chunk.text || /[^\x09\x0A\x0D\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u.test(chunk.text) || /[\t\r\n]/.test(chunk.text)) {
      throw Error("문단에 DOCX로 저장할 수 없는 문자가 있습니다.");
    }
    const marks = chunk.marks ?? [];
    const sourceRun = runs[marks.find((mark) => mark.type === "sourceRun")?.attrs?.id];
    const before = sourceRun && child(sourceRun, "rPr");
    const run = sourceRun ? doc.importNode(sourceRun, false) : element(doc, "r");
    const props = before ? doc.importNode(before, true) : element(doc, "rPr");
    for (const [mark, tag] of Object.entries(MARKS)) {
      const selected = marks.some((m) => m.type === mark);
      if (selected !== (before ? enabled(child(before, tag)) : false)) {
        setProperty(props, tag, selected ? (tag === "u" ? "single" : "1") : (tag === "u" ? "none" : "0"), RUN_ORDER);
      }
    }
    if (props.childNodes.length || props.attributes.length) run.appendChild(props);
    const text = element(doc, "t");
    text.setAttributeNS(XML, "xml:space", "preserve");
    text.textContent = chunk.text;
    run.appendChild(text);
    p.appendChild(run);
  }
  return p;
}

function makeTable(doc: Document, rows: readonly (readonly string[])[]): Element {
  const table = element(doc, "tbl");
  function add(parent: Element, name: string, attrs?: Record<string, string>): Element {
    const node = element(doc, name);
    for (const [key, value] of Object.entries(attrs ?? {})) attr(node, key, value);
    parent.appendChild(node);
    return node;
  }
  const columns = rows[0].length;
  const width = String(Math.floor(8400 / columns));
  const props = add(table, "tblPr");
  add(props, "tblW", { type: "auto", w: "0" });
  const borders = add(props, "tblBorders");
  for (const edge of ["top", "left", "bottom", "right", "insideH", "insideV"]) {
    add(borders, edge, { val: "single", sz: "4", color: "auto" });
  }
  const grid = add(table, "tblGrid");
  for (let i = 0; i < columns; i++) add(grid, "gridCol", { w: width });
  for (const row of rows) {
    const tr = add(table, "tr");
    for (const value of row) {
      const cell = add(tr, "tc");
      add(add(cell, "tcPr"), "tcW", { type: "dxa", w: width });
      const paragraph = add(cell, "p");
      if (value) {
        const text = add(add(paragraph, "r"), "t");
        text.setAttributeNS(XML, "xml:space", "preserve");
        text.textContent = value;
      }
    }
  }
  return table;
}

function sameParagraph(a: JSONContent, b: JSONContent): boolean {
  // ProseMirror omits empty content arrays and canonicalizes adjacent identical runs.
  const compact = (n: JSONContent) => {
    const chunks: [string, string][] = [];
    for (const part of n.content ?? []) {
      const marks = JSON.stringify([...(part.marks ?? [])].sort((x, y) => (x.type ?? "").localeCompare(y.type ?? "")));
      const last = chunks.at(-1);
      if (last?.[0] === marks) last[1] += part.text ?? "";
      else chunks.push([marks, part.text ?? ""]);
    }
    return JSON.stringify([n.attrs?.align ?? null, chunks]);
  };
  return compact(a) === compact(b);
}

export async function openDocx(file: File): Promise<DocxSession> {
  if (!/\.docx$/i.test(file.name) || !file.size || file.size > DOCX_MAX_BYTES) {
    throw Error("25MB 이하의 DOCX 파일을 선택해 주세요.");
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  let archive: JSZip;
  try {
    await assertZipInflatesWithinLimits(bytes, { maxParts: 1024, maxPartBytes: 25 * 1024 * 1024, maxTotalBytes: 64 * 1024 * 1024 });
    archive = await JSZip.loadAsync(bytes);
  } catch {
    throw Error("손상·암호화된 파일이거나 DOCX 압축 안전 한도를 넘었습니다.");
  }
  const read = async (path: string) => {
    const part = archive.file(path);
    if (!part) throw Error("표준 DOCX 구성 파일이 없습니다.");
    return xml(await part.async("uint8array"));
  };
  if (Object.values(archive.files).some((entry) => entry.unsafeOriginalName && entry.unsafeOriginalName !== entry.name)) {
    throw Error("안전하지 않은 내부 경로가 있는 파일은 열 수 없습니다.");
  }
  const types = await read("[Content_Types].xml");
  const rootRels = await read("_rels/.rels");
  const rootLink = Array.from(rootRels.getElementsByTagNameNS(RELS, "Relationship")).filter((e) => e.getAttribute("Type") === OFFICE_REL + "officeDocument");
  if (rootLink.length !== 1 || rootLink[0].getAttribute("TargetMode") === "External" || ![MAIN, "/" + MAIN].includes(rootLink[0].getAttribute("Target") ?? "") ||
    !Array.from(types.getElementsByTagNameNS(CT, "Override")).some((e) => e.getAttribute("PartName") === "/" + MAIN && e.getAttribute("ContentType") === DOCX_CT)) {
    throw Error("현재는 일반 Word DOCX 파일만 편집할 수 있습니다.");
  }
  const forbiddenPart = Object.keys(archive.files).some((path) => /(?:^|\/)(?:_xmlsignatures|activex|embeddings|vbaproject[^/]*)(?:\/|$)/i.test(path));
  const forbiddenType = Array.from(types.documentElement.children).some((e) =>
    /(?:vbaProject|macroEnabled|activeX|oleObject|digital-signature)/i.test(e.getAttribute("ContentType") ?? ""));
  if (forbiddenPart || forbiddenType) {
    throw Error("전자서명·매크로·ActiveX·삽입 객체가 있는 문서는 이 편집기에서 열지 않습니다.");
  }
  // Resolve settings through package relationships, not only the conventional filename.
  const relsPath = "word/_rels/document.xml.rels";
  const docRels = archive.file(relsPath) ? Array.from((await read(relsPath)).getElementsByTagNameNS(RELS, "Relationship")) : [];
  const settingsRels = docRels.filter((r) => r.getAttribute("Type") === OFFICE_REL + "settings");
  if (settingsRels.length > 1) throw Error("문서 설정이 여러 개여서 안전하게 열 수 없습니다.");
  const settingsPath = settingsRels[0];
  if (settingsPath?.getAttribute("TargetMode") === "External") throw Error("외부 문서 설정은 지원하지 않습니다.");
  const target = settingsPath?.getAttribute("Target");
  if (settingsPath && !target) throw Error("문서 설정 위치가 없습니다.");
  const settings = target ? new URL(target, "https://package.invalid/word/document.xml") : null;
  if (settings && (settings.origin !== "https://package.invalid" || settings.search || settings.hash)) throw Error("외부 문서 설정은 지원하지 않습니다.");
  const settingsPart = settings ? decodeURIComponent(settings.pathname.slice(1)) : "word/settings.xml";
  if (settings || archive.file(settingsPart)) {
    const docSettings = await read(settingsPart);
    if (["documentProtection", "writeProtection", "trackRevisions", "attachedTemplate"].some((name) =>
      docSettings.getElementsByTagNameNS(W, name).length > 0)) {
      throw Error("편집 보호·변경 추적·연결된 서식이 있는 문서는 편집하지 않습니다.");
    }
  }
  const doc = await read(MAIN);
  const body = child(doc.documentElement, "body");
  if (!isW(doc.documentElement, "document") || !body || !body.children.length) throw Error("지원하지 않는 DOCX 본문입니다.");
  if (body.getElementsByTagName("*").length > MAX_NODES || (body.textContent?.length ?? 0) > MAX_TEXT) {
    throw Error("이 웹 편집기의 본문 크기 한도를 초과했습니다.");
  }
  const source = Array.from(body.children);
  const section = isW(source.at(-1)!, "sectPr") ? source.pop() : undefined;
  const runs: Element[] = [];
  const locked: number[] = [];
  const models = source.map((el, i): JSONContent => {
    const simple = isW(el, "p") ? paragraphModel(el, i, runs) : null;
    if (simple) return simple;
    locked.push(i);
    const label = isW(el, "tbl") ? "표" : "복합 요소";
    return { type: "lockedDocx", attrs: { sourceId: i, label } };
  });
  if (!models.some((m) => m.type === "paragraph")) models.push({ type: "paragraph" });

  return {
    content: { type: "doc", content: models },
    locked,
    async save(content) {
      const blocks = content.content ?? [];
      const used = new Set<number>();
      const lockedInOutput = blocks.filter((b) => b.type === "lockedDocx").map((b) => b.attrs?.sourceId);
      if (locked.length !== lockedInOutput.length || locked.some((id, i) => id !== lockedInOutput[i])) {
        throw Error("보존 대상 요소가 바뀌었습니다. 되돌리기 후 다시 저장하세요.");
      }
      if (blocks.length > 5_000) throw Error("편집한 본문의 크기 한도를 초과했습니다.");
      const tableRows = new Map<JSONContent, string[][]>();
      let textSize = 0;
      for (const block of blocks) {
        if (block.type === "docxTable") {
          const rows = parseDocxTableRows(block.attrs?.rows);
          tableRows.set(block, rows);
          for (const row of rows) for (const cell of row) textSize += cell.length;
        } else {
          for (const node of block.content ?? []) textSize += node.text?.length ?? 0;
        }
        if (textSize > MAX_TEXT) throw Error("편집한 본문의 크기 한도를 초과했습니다.");
      }
      const unchanged = blocks.length === models.length && blocks.every((block, i) => {
        const model = models[i];
        return block.type === model.type && (block.attrs?.sourceId ?? null) === (model.attrs?.sourceId ?? null) &&
          (block.type === "lockedDocx" || sameParagraph(block, model));
      });
      if (unchanged) return bytes.slice();
      const next = doc.cloneNode(true) as Document;
      const nextBody = child(next.documentElement, "body")!;
      const output = blocks.map((b) => {
        const rows = tableRows.get(b);
        if (rows) return makeTable(next, rows);
        const id = b.attrs?.sourceId;
        const saved = Number.isInteger(id) && !used.has(id) ? source[id] : undefined;
        if (saved) used.add(id);
        if (b.type === "lockedDocx" && saved) return next.importNode(saved, true);
        if (b.type !== "paragraph") throw Error("알 수 없는 편집 요소가 있습니다.");
        if (saved && models[id]?.type !== "paragraph") throw Error("보존 대상 요소를 문단으로 바꿀 수 없습니다.");
        if (saved && sameParagraph(b, models[id])) return next.importNode(saved, true);
        return makeParagraph(next, b, saved, runs);
      });
      if (section) output.push(next.importNode(section, true));
      nextBody.replaceChildren(...output);
      if (nextBody.getElementsByTagName("*").length > MAX_NODES) {
        throw Error("편집한 본문의 구조 크기 한도를 초과했습니다.");
      }
      const result = await JSZip.loadAsync(bytes);
      result.file(MAIN, '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + new XMLSerializer().serializeToString(next.documentElement));
      return result.generateAsync({ type: "uint8array", compression: "DEFLATE" });
    },
  };
}
