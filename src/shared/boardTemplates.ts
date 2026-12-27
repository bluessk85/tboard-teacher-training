import type { BoardFormat } from "./types";
import { BOARD_FORMATS } from "./types";

/** One-line purpose under the short format label. Keep in lockstep with `BoardFormat`. */
export const BOARD_TEMPLATE_HINTS: Record<BoardFormat, string> = {
  wall: "포스트가 벽에 붙어요",
  columns: "열마다 주제를 나눠요",
  grid: "같은 크기로 나란히",
  stream: "위에서 아래로 읽어요",
  rows: "가로 줄로 펼쳐요",
  timeline: "시간 순서로 놓아요",
  map: "장소에 꽂아요",
  table: "목록으로 정리해요",
  sandbox: "자유 배치·연결·그리기",
};

export type BoardTemplate = {
  readonly id: BoardFormat;
  readonly label: string;
  readonly hint: string;
};

export const BOARD_TEMPLATES: readonly BoardTemplate[] = BOARD_FORMATS.map((f) => ({
  id: f.id,
  label: f.label,
  hint: BOARD_TEMPLATE_HINTS[f.id],
}));

export function boardTemplateHint(format: BoardFormat): string {
  return BOARD_TEMPLATE_HINTS[format];
}
