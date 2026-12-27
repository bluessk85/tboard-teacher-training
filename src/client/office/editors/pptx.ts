import { checkOfficeText, openOfficePackage, partTarget } from "./officePackage";

const P = "http://schemas.openxmlformats.org/presentationml/2006/main";
const A = "http://schemas.openxmlformats.org/drawingml/2006/main";
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const REL = "http://schemas.openxmlformats.org/package/2006/relationships";
const MAIN = "ppt/presentation.xml";
const MAIN_RELS = "ppt/_rels/presentation.xml.rels";
const MAX_SLIDES = 120;
const MAX_OBJECTS = 800;
const MAX_COORD = 100_000_000;
export const PPTX_RUN_LIMIT = 4_000;

const is = (node: Element, ns: string, name: string) => node.namespaceURI === ns && node.localName === name;
const children = (node: Element | undefined, ns: string, name: string) =>
  node ? Array.from(node.children).filter((part) => is(part, ns, name)) : [];
const child = (node: Element | undefined, ns: string, name: string) => children(node, ns, name)[0];

type Frame = { x: number; y: number; width: number; height: number };
export type PptxRun = { text: string };
export type PptxShape = { id: number; frame: Frame | null; paragraphs: ReadonlyArray<ReadonlyArray<PptxRun>> };
export type PptxSlide = { shapes: readonly PptxShape[]; preserved: number };
export type PptxModel = {
  width: number;
  height: number;
  slideCount: number;
  readSlide(index: number): Promise<PptxSlide>;
  setText(slide: number, shape: number, paragraph: number, run: number, text: string): void;
  save(): Promise<Uint8Array>;
};

type EditRun = PptxRun & { source: Element; original: string };
type EditShape = PptxShape & { paragraphs: EditRun[][] };
type LoadedSlide = PptxSlide & { document: Document; shapes: EditShape[]; edited: Set<EditRun> };

function integer(node: Element | undefined, attr: string, minimum: number) {
  const value = node?.getAttribute(attr);
  if (!value || !/^-?[0-9]+$/.test(value)) return undefined;
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= minimum && n <= MAX_COORD ? n : undefined;
}

function shapeFrame(shape: Element): Frame | null {
  const transform = child(child(shape, P, "spPr"), A, "xfrm");
  if (!transform || (transform.getAttribute("rot") ?? "0") !== "0" ||
      /^(?:1|true)$/i.test(transform.getAttribute("flipH") ?? "") ||
      /^(?:1|true)$/i.test(transform.getAttribute("flipV") ?? "")) return null;
  const offset = child(transform, A, "off");
  const size = child(transform, A, "ext");
  const x = integer(offset, "x", -MAX_COORD);
  const y = integer(offset, "y", -MAX_COORD);
  const width = integer(size, "cx", 1);
  const height = integer(size, "cy", 1);
  return x !== undefined && y !== undefined && width !== undefined && height !== undefined
    ? { x, y, width, height }
    : null;
}

function editShape(node: Element, id: number): EditShape | null {
  if (!is(node, P, "sp")) return null;
  const nonVisual = child(node, P, "nvSpPr");
  const ownProps = child(nonVisual, P, "cNvPr");
  if (/^(?:1|true)$/i.test(ownProps?.getAttribute("hidden") ?? "")) return null;
  const shapeProperties = child(nonVisual, P, "cNvSpPr");
  const locks = child(shapeProperties, A, "spLocks");
  if (/^(?:1|true)$/i.test(locks?.getAttribute("noTextEdit") ?? "")) return null;
  const body = child(node, P, "txBody");
  const paragraphs = children(body, A, "p");
  if (!paragraphs.length || paragraphs.length > 30) return null;
  const model: EditRun[][] = [];
  let runTotal = 0;
  let textTotal = 0;
  for (const paragraph of paragraphs) {
    const runs: EditRun[] = [];
    for (const part of paragraph.children) {
      if (is(part, A, "pPr") || is(part, A, "endParaRPr")) continue;
      // Fields, breaks, math, wildcard extensions and linked runs are preserved, not rewritten.
      if (!is(part, A, "r") || part.children.length > 2 ||
          !Array.from(part.children).every((entry) => is(entry, A, "rPr") || is(entry, A, "t"))) return null;
      const source = child(part, A, "t");
      const properties = children(part, A, "rPr");
      if (children(part, A, "t").length !== 1 || !source || source.childElementCount || properties.length > 1 ||
          (properties[0] && (child(properties[0], A, "hlinkClick") || child(properties[0], A, "hlinkMouseOver")))) return null;
      const text = source.textContent ?? "";
      if (/[\t\r\n]/.test(text) || text.length > PPTX_RUN_LIMIT) return null;
      if (++runTotal > 100 || (textTotal += text.length) > 24_000) return null;
      runs.push({ source, text, original: text });
    }
    model.push(runs);
  }
  return runTotal ? { id, frame: shapeFrame(node), paragraphs: model } : null;
}

function readSlidePart(document: Document): LoadedSlide {
  const slide = document.documentElement;
  const tree = child(child(slide, P, "cSld"), P, "spTree");
  if (!is(slide, P, "sld") || !tree || tree.children.length > MAX_OBJECTS) {
    throw Error("슬라이드 구조를 읽을 수 없거나 개체가 너무 많습니다.");
  }
  const shapes: EditShape[] = [];
  let preserved = 0;
  for (const node of tree.children) {
    if (is(node, P, "nvGrpSpPr") || is(node, P, "grpSpPr") || is(node, P, "extLst")) continue;
    const shape = editShape(node, shapes.length + 1);
    if (shape) shapes.push(shape);
    else preserved++;
  }
  return { document, shapes, preserved, edited: new Set() };
}

export async function openPptx(file: File): Promise<PptxModel> {
  const pkg = await openOfficePackage(file, "pptx");
  const [pres, relations] = await Promise.all([pkg.readXml(MAIN), pkg.readXml(MAIN_RELS)]);
  const root = pres.documentElement;
  const rel = relations.documentElement;
  const size = child(root, P, "sldSz");
  const width = integer(size, "cx", 1);
  const height = integer(size, "cy", 1);
  if (!is(root, P, "presentation") || !is(rel, REL, "Relationships") || !width || !height ||
      width / height > 12 || height / width > 12) {
    throw Error("지원하는 PPTX 프레젠테이션 크기나 구조가 아닙니다.");
  }
  const list = children(child(root, P, "sldIdLst"), P, "sldId");
  if (!list.length || list.length > MAX_SLIDES) throw Error(`슬라이드 1~${MAX_SLIDES}장인 PPTX를 열 수 있습니다.`);
  const targets = new Map<string, Element>();
  for (const entry of children(rel, REL, "Relationship")) {
    const id = entry.getAttribute("Id");
    if (!id || targets.has(id)) throw Error("발표 문서의 내부 연결이 올바르지 않습니다.");
    targets.set(id, entry);
  }
  const used = new Set<string>();
  const paths = list.map((slide) => {
    const id = slide.getAttributeNS(R, "id");
    const entry = id ? targets.get(id) : undefined;
    const mode = entry?.getAttribute("TargetMode");
    const raw = entry?.getAttribute("Target");
    if (!raw || entry?.getAttribute("Type") !== R + "/slide" || (mode && mode !== "Internal")) {
      throw Error("외부 슬라이드나 지원하지 않는 연결이 있는 PPTX는 열 수 없습니다.");
    }
    const path = partTarget(MAIN, raw);
    if (!/^ppt\/slides\/[^/]+\.xml$/i.test(path) || used.has(path) || !pkg.has(path)) {
      throw Error("슬라이드 내부 파일의 위치가 올바르지 않습니다.");
    }
    used.add(path);
    return path;
  });

  const pending = new Map<number, Promise<LoadedSlide>>();
  const loaded = new Map<number, LoadedSlide>();
  function readSlide(index: number) {
    if (!Number.isInteger(index) || !paths[index]) return Promise.reject(Error("슬라이드 번호가 올바르지 않습니다."));
    const existing = pending.get(index);
    if (existing) return existing;
    const result = pkg.readXml(paths[index]).then((doc) => {
      const slide = readSlidePart(doc);
      loaded.set(index, slide);
      return slide;
    }).catch((error: unknown) => {
      pending.delete(index);
      throw error;
    });
    pending.set(index, result);
    return result;
  }

  await readSlide(0);
  return {
    width, height, slideCount: paths.length, readSlide,
    setText(slideIndex, shapeId, paragraph, runIndex, text) {
      checkOfficeText(text, PPTX_RUN_LIMIT);
      if (/[\t\r\n]/.test(text)) throw Error("한 줄의 텍스트만 바꿀 수 있습니다.");
      const slide = loaded.get(slideIndex);
      const run = slide?.shapes[shapeId - 1]?.paragraphs[paragraph]?.[runIndex];
      if (!slide || !run) throw Error("선택한 텍스트를 편집할 수 없습니다.");
      if (run.text === text) return;
      run.text = text;
      // Only this <a:t> is updated; run, shape, relationships, and other package parts are kept.
      run.source.textContent = text;
      if (run.original !== text) slide.edited.add(run);
      else slide.edited.delete(run);
    },
    async save() {
      const changes = new Map<string, Document>();
      for (const [index, slide] of loaded) {
        if (slide.edited.size) changes.set(paths[index], slide.document);
      }
      return pkg.save(changes);
    },
  };
}
