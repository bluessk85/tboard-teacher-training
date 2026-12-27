import type { StructuredCommand } from "@shared/officeStructuredCommands";
import type { XlsxModel } from "./xlsx";
import type { PptxModel } from "./pptx";
import { xlsxAddress } from "./xlsx";

type Work = {
  label: string;
  preview: object;
  reads: boolean;
  apply(): object | Promise<object>;
};
export type StructuredPreparation<Model> = (model: Model, command: StructuredCommand) => Work | Promise<Work>;

function read(label: string, data: object): Work {
  return { label, preview: data, reads: true, apply: () => data };
}

export const prepareXlsx: StructuredPreparation<XlsxModel> = (model, cmd) => {
  if (cmd.op === "sheet.list") {
    return read("시트 목록 읽기", { sheets: model.sheets.map((name, index) => ({ sheet: index + 1, name })) });
  }
  if (cmd.op !== "cell.read" && cmd.op !== "cell.replace") throw Error("지원하지 않는 XLSX 명령");
  const address = xlsxAddress(cmd.cell);
  if (!address || !model.sheets[cmd.sheet - 1]) throw Error("셀 주소 범위 오류");
  const { row, column } = address;
  const before = model.cell(cmd.sheet - 1, row, column);
  // Never expose hidden, formula, protected, merged, or otherwise locked cells.
  if (before.locked || before.value.length > 4000) throw Error("읽기·수정할 수 없는 셀");
  const target = { sheet: cmd.sheet, cell: cmd.cell };
  if (cmd.op === "cell.read") {
    return read("셀 읽기", { ...target, text: before.value, editable: true, ...(before.kind ? { kind: before.kind } : {}) });
  }
  const inputKind = cmd.kind ?? before.kind ?? "text";
  if (cmd.expected !== before.value || (before.kind && before.kind !== inputKind)) throw Error("현재 셀과 요청이 다릅니다.");
  if (inputKind === "number" && cmd.text && !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(cmd.text.trim())) {
    throw Error("숫자 셀에는 숫자만 입력할 수 있습니다.");
  }
  return {
    label: "셀 수정",
    preview: { ...target, "입력 방식": inputKind === "number" ? "숫자" : "텍스트", "수정 전": cmd.expected, "수정 후": cmd.text },
    reads: false,
    apply() {
      const now = model.cell(cmd.sheet - 1, row, column);
      if (now.locked || now.value !== cmd.expected || now.kind !== before.kind) throw Error("현재 셀이 바뀌었습니다.");
      return { changed: model.setCell(cmd.sheet - 1, row, column, cmd.text, inputKind) };
    },
  };
};

export const preparePptx: StructuredPreparation<PptxModel> = async (model, cmd) => {
  if (cmd.op === "slide.list") return read("슬라이드 수 읽기", { count: model.slideCount });
  if (cmd.op !== "slide.read" && cmd.op !== "slide.replace") throw Error("지원하지 않는 PPTX 명령");
  const slide = await model.readSlide(cmd.slide - 1);
  const shape = slide.shapes.find((item) => item.id === cmd.shape);
  if (!shape) throw Error("편집할 수 있는 텍스트 상자가 아닙니다.");
  const target = { slide: cmd.slide, shape: cmd.shape };
  if (cmd.op === "slide.read") {
    const all = shape.paragraphs.flatMap((paragraph, p) => paragraph.map(({ text }, i) => ({ paragraph: p + 1, run: i + 1, text })));
    const start = cmd.start ?? 0;
    const limit = cmd.limit ?? 6;
    return read("텍스트 상자 읽기", {
      ...target, shapeCount: slide.shapes.length, runs: all.slice(start, start + limit),
      nextOffset: start + limit < all.length ? start + limit : null,
    });
  }
  const paragraph = cmd.paragraph - 1;
  const run = cmd.run - 1;
  if (shape.paragraphs[paragraph]?.[run]?.text !== cmd.expected) throw Error("현재 텍스트와 요청이 다릅니다.");
  return {
    label: "텍스트 상자 수정",
    preview: { ...target, "문단": cmd.paragraph, "글자 묶음": cmd.run, "수정 전": cmd.expected, "수정 후": cmd.text },
    reads: false,
    apply() {
      if (shape.paragraphs[paragraph]?.[run]?.text !== cmd.expected) throw Error("현재 텍스트가 바뀌었습니다.");
      model.setText(cmd.slide - 1, cmd.shape, paragraph, run, cmd.text);
      return { changed: cmd.expected !== cmd.text };
    },
  };
};
