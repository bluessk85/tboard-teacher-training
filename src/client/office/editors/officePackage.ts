import JSZip from "jszip";
import { assertZipInflatesWithinLimits } from "../vendor/zip-gate";

export type LocalOfficeFormat = "xlsx" | "pptx";
export const MAX_OFFICE_FILE_BYTES = 25 * 1024 * 1024;
const MAIN_PART: Record<LocalOfficeFormat, string> = { xlsx: "xl/workbook.xml", pptx: "ppt/presentation.xml" };
const MAIN_TYPE: Record<LocalOfficeFormat, string> = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml",
};
const CT = "http://schemas.openxmlformats.org/package/2006/content-types";
const RELS = "http://schemas.openxmlformats.org/package/2006/relationships";
const OFFICE_DOCUMENT = "http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument";

export type OfficePackage = {
  readXml(path: string): Promise<Document>;
  has(path: string): boolean;
  save(changes: ReadonlyMap<string, Document>): Promise<Uint8Array>;
};

function parseXml(bytes: Uint8Array): Document {
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { throw Error("UTF-8 OOXML 파일만 열 수 있습니다."); }
  if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(text)) throw Error("외부 선언을 포함한 XML은 열 수 없습니다.");
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.getElementsByTagNameNS("*", "parsererror").length || doc.doctype) throw Error("파일 안의 XML을 읽을 수 없습니다.");
  return doc;
}

export function checkOfficeText(value: string, max = 32_767) {
  if (value.length > max || /[^\x09\x0A\x0D\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u.test(value)) {
    throw Error(`저장할 수 없는 문자이거나 최대 ${max.toLocaleString("ko-KR")}자를 넘었습니다.`);
  }
}

/** OPC relative relationship paths only. Never turn relationship targets into browser URLs. */
export function partTarget(fromPart: string, target: string): string {
  if (!target || /[:\\?#%\x00-\x1f]/.test(target) || target.startsWith("//") || target.trim() !== target) {
    throw Error("외부 연결 또는 비표준 문서 경로는 지원하지 않습니다.");
  }
  const path = target.startsWith("/") ? [] : fromPart.split("/").slice(0, -1);
  for (const segment of target.replace(/^\//, "").split("/")) {
    if (segment === "..") {
      if (!path.length) throw Error("문서 바깥 경로는 지원하지 않습니다.");
      path.pop();
    } else if (segment && segment !== ".") path.push(segment);
    else throw Error("문서 내부 경로 형식을 지원하지 않습니다.");
  }
  if (!path.length) throw Error("파일 안의 연결 대상이 비어 있습니다.");
  return path.join("/");
}

function sourceOfRels(path: string) {
  if (path === "_rels/.rels") return "";
  const match = /^(.*\/)?_rels\/([^/]+)\.rels$/.exec(path);
  if (!match) throw Error("문서 내부 관계 파일의 경로 오류입니다.");
  return (match[1] ?? "") + match[2];
}

function verifyRelationships(doc: Document, path: string) {
  if (doc.documentElement.namespaceURI !== RELS || doc.documentElement.localName !== "Relationships") {
    throw Error("문서 내부 연결 정보의 형식을 지원하지 않습니다.");
  }
  const ids = new Set<string>();
  let rootMain = "";
  for (const el of doc.documentElement.children) {
    const id = el.getAttribute("Id");
    const type = el.getAttribute("Type") ?? "";
    const mode = el.getAttribute("TargetMode");
    const target = el.getAttribute("Target") ?? "";
    if (el.namespaceURI !== RELS || el.localName !== "Relationship" || !id || ids.has(id) || !type) {
      throw Error("문서 내부 연결이 중복되었거나 손상되었습니다.");
    }
    ids.add(id);
    if ((mode && mode !== "Internal") ||
      /\/relationships\/(?:oleObject|package|control|activeXControlBinary|vbaProject|externalLink|externalLinkPath|attachedTemplate)$/i.test(type)) {
      throw Error("외부 링크, 매크로 또는 포함 개체가 있는 파일은 열지 않습니다.");
    }
    const resolved = partTarget(sourceOfRels(path), target);
    if (path === "_rels/.rels" && type === OFFICE_DOCUMENT) {
      if (rootMain) throw Error("여러 주 문서가 있는 패키지는 열 수 없습니다.");
      rootMain = resolved;
    }
  }
  return rootMain;
}

export async function openOfficePackage(file: File, extension: LocalOfficeFormat): Promise<OfficePackage> {
  if (!file.name.toLowerCase().endsWith("." + extension) || file.size < 22 || file.size > MAX_OFFICE_FILE_BYTES) {
    throw Error(`25 MiB 이하의 ${extension.toUpperCase()} 파일을 선택해 주세요.`);
  }
  const input = new Uint8Array(await file.arrayBuffer());
  await assertZipInflatesWithinLimits(input, { maxParts: 2200, maxPartBytes: 18 * 1024 * 1024, maxTotalBytes: 64 * 1024 * 1024 });
  const zip = await JSZip.loadAsync(input);
  const files = Object.values(zip.files).filter((entry) => !entry.dir);
  const folded = new Set<string>();
  for (const entry of files) {
    const key = entry.name.toLowerCase();
    if (folded.has(key) || (key.endsWith(".rels") && !entry.name.endsWith(".rels"))) {
      throw Error("이름이 겹치거나 규격이 다른 문서 구성 요소는 열지 않습니다.");
    }
    folded.add(key);
  }
  if (files.some((entry) => (entry.unsafeOriginalName && entry.unsafeOriginalName !== entry.name) ||
    /(?:^|\/)(?:_xmlsignatures|activeX|embeddings|externalLinks|queryTables)(?:\/|$)|(?:^|\/)(?:vbaProject[^/]*|connections\.xml)$/i.test(entry.name))) {
    throw Error("매크로, 서명, 외부 데이터 연결 또는 포함 개체를 가진 파일은 열지 않습니다.");
  }
  const readXml = async (path: string) => {
    const entry = zip.file(path);
    if (!entry) throw Error("필요한 문서 구성 요소를 찾을 수 없습니다.");
    return parseXml(await entry.async("uint8array"));
  };
  const types = await readXml("[Content_Types].xml");
  if (types.documentElement.namespaceURI !== CT || types.documentElement.localName !== "Types") throw Error("표준 Office 패키지만 열 수 있습니다.");
  const declarations = [...types.documentElement.children];
  if (declarations.some((e) => /macroEnabled|vbaProject|activeX|oleObject|digital-signature|externalLink|spreadsheetml\.connections|queryTable/i.test(e.getAttribute("ContentType") ?? ""))) {
    throw Error("매크로, 서명 또는 외부 데이터 연결을 포함한 파일은 열지 않습니다.");
  }
  const mainDeclarations = declarations.filter((e) => e.namespaceURI === CT && e.localName === "Override" &&
    e.getAttribute("PartName") === "/" + MAIN_PART[extension]);
  if (mainDeclarations.length !== 1 || mainDeclarations[0]?.getAttribute("ContentType") !== MAIN_TYPE[extension] || !zip.file(MAIN_PART[extension])) {
    throw Error(`${extension.toUpperCase()} 원본 형식을 확인하지 못했습니다.`);
  }
  if (verifyRelationships(await readXml("_rels/.rels"), "_rels/.rels") !== MAIN_PART[extension]) {
    throw Error("표준 Office 문서 연결 정보를 확인하지 못했습니다.");
  }
  for (const entry of files) {
    if (entry.name.endsWith(".rels") && entry.name !== "_rels/.rels") verifyRelationships(await readXml(entry.name), entry.name);
  }

  return {
    readXml,
    has: (path) => !!zip.file(path),
    async save(changes) {
      // Fresh ZIP on each save; never mutate the package used for further editing.
      if (!changes.size) return input.slice();
      const output = await JSZip.loadAsync(input);
      const serializer = new XMLSerializer();
      for (const [path, doc] of changes) {
        if (!zip.file(path) || !path.startsWith(extension === "xlsx" ? "xl/" : "ppt/") || !path.endsWith(".xml")) {
          throw Error("편집 대상 문서 영역만 사본에 반영할 수 있습니다.");
        }
        output.file(path, serializer.serializeToString(doc));
      }
      const bytes = await output.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 4 } });
      if (bytes.length > MAX_OFFICE_FILE_BYTES) throw Error("편집 사본이 25 MiB 한도를 넘었습니다.");
      await assertZipInflatesWithinLimits(bytes, { maxParts: 2200, maxPartBytes: 18 * 1024 * 1024, maxTotalBytes: 64 * 1024 * 1024 });
      return bytes;
    },
  };
}
