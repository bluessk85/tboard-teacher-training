import type { CanvasObjectContent, CanvasObjectStyle, CanvasObjectType } from "./types";

const INK = "#1c1917";
const TEAL = "#0f766e";

export type SandboxTemplateCategory = "organizer" | "activity" | "slide";

export type SandboxTemplateObject = {
  readonly type: CanvasObjectType;
  readonly x: number;
  readonly y: number;
  readonly w?: number;
  readonly h?: number;
  readonly z?: number;
  readonly style?: CanvasObjectStyle;
  readonly content?: CanvasObjectContent;
};

export type SandboxTemplate = {
  readonly id: string;
  readonly label: string;
  readonly category: SandboxTemplateCategory;
  readonly objects: readonly SandboxTemplateObject[];
};

export const TEMPLATE_CATEGORY_LABEL: Record<SandboxTemplateCategory, string> = {
  organizer: "정리",
  activity: "활동",
  slide: "슬라이드",
};

export type TemplateBox = { readonly x: number; readonly y: number; readonly w: number; readonly h: number };

export function templateObjectBoxes(objects: readonly SandboxTemplateObject[]): TemplateBox[] {
  return objects.map((o) => ({
    x: o.x,
    y: o.y,
    w: o.w ?? 120,
    h: o.h ?? 48,
  }));
}

export function templateBounds(objects: readonly SandboxTemplateObject[]): TemplateBox {
  const boxes = templateObjectBoxes(objects);
  const minX = Math.min(...boxes.map((b) => b.x));
  const minY = Math.min(...boxes.map((b) => b.y));
  const maxX = Math.max(...boxes.map((b) => b.x + b.w));
  const maxY = Math.max(...boxes.map((b) => b.y + b.h));
  return { x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) };
}

export function shiftTemplateObjects(
  objects: readonly SandboxTemplateObject[],
  dx: number,
  dy: number,
): SandboxTemplateObject[] {
  return objects.map((o) => ({ ...o, x: o.x + dx, y: o.y + dy }));
}

/** Translate objects so their bounding-box center sits on (cx, cy). */
export function centerTemplateObjects(
  objects: readonly SandboxTemplateObject[],
  cx: number,
  cy: number,
): SandboxTemplateObject[] {
  const b = templateBounds(objects);
  return shiftTemplateObjects(objects, cx - (b.x + b.w / 2), cy - (b.y + b.h / 2));
}

export function templatePayload(objects: readonly SandboxTemplateObject[]): {
  type: CanvasObjectType;
  x: number;
  y: number;
  w: number | null;
  h: number | null;
  z?: number;
  style?: CanvasObjectStyle;
  content?: CanvasObjectContent;
}[] {
  return objects.map((o, i) => ({
    type: o.type,
    x: o.x,
    y: o.y,
    w: o.w ?? null,
    h: o.h ?? null,
    z: o.z ?? i + 1,
    style: o.style,
    content: o.content,
  }));
}

function cell(
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  text: string,
  fontSize = 18,
): SandboxTemplateObject {
  return {
    type: "shape",
    x,
    y,
    w,
    h,
    content: { shape: "rect", text },
    style: { fill, stroke: TEAL, strokeWidth: 2, fontSize, fontWeight: 700, color: INK },
  };
}

function oval(
  x: number,
  y: number,
  w: number,
  h: number,
  fill: string,
  text = "",
): SandboxTemplateObject {
  return {
    type: "shape",
    x,
    y,
    w,
    h,
    content: { shape: "ellipse", text },
    style: { fill, stroke: TEAL, strokeWidth: 2, fontSize: 16, fontWeight: 700, color: INK },
  };
}

function arrow(x: number, y: number, w: number, h = 28): SandboxTemplateObject {
  return {
    type: "shape",
    x,
    y,
    w,
    h,
    content: { shape: "arrow" },
    style: { fill: TEAL, stroke: TEAL, strokeWidth: 1 },
  };
}

function caption(x: number, y: number, w: number, text: string, fontSize = 20): SandboxTemplateObject {
  return {
    type: "text",
    x,
    y,
    w,
    h: 36,
    content: { text },
    style: { fontSize, fontWeight: 700, color: INK },
  };
}

export const SANDBOX_TEMPLATES: readonly SandboxTemplate[] = [
  {
    id: "swot",
    label: "SWOT 분석",
    category: "organizer",
    objects: [
      cell(80, 80, 300, 210, "#fff8e7", "강점"),
      cell(400, 80, 300, 210, "#e0f2fe", "약점"),
      cell(80, 310, 300, 210, "#dcfce7", "기회"),
      cell(400, 310, 300, 210, "#fce7f3", "위협"),
    ],
  },
  {
    id: "tchart",
    label: "T차트",
    category: "organizer",
    objects: [
      cell(80, 70, 640, 64, "#fff8e7", "주제", 20),
      cell(80, 150, 310, 340, "#ffffff", "왼쪽"),
      cell(410, 150, 310, 340, "#ffffff", "오른쪽"),
    ],
  },
  {
    id: "venn",
    label: "벤다이어그램",
    category: "organizer",
    objects: [
      oval(90, 120, 320, 280, "rgba(15,118,110,0.16)", "A"),
      oval(280, 120, 320, 280, "rgba(37,99,235,0.16)", "B"),
      caption(300, 80, 120, "공통", 16),
    ],
  },
  {
    id: "kwl",
    label: "KWL",
    category: "organizer",
    objects: [
      cell(60, 70, 220, 70, "#fff8e7", "Know", 18),
      cell(300, 70, 220, 70, "#e0f2fe", "Want", 18),
      cell(540, 70, 220, 70, "#dcfce7", "Learned", 18),
      cell(60, 160, 220, 340, "#ffffff", ""),
      cell(300, 160, 220, 340, "#ffffff", ""),
      cell(540, 160, 220, 340, "#ffffff", ""),
    ],
  },
  {
    id: "timeline",
    label: "타임라인",
    category: "organizer",
    objects: [
      cell(70, 220, 740, 10, TEAL, ""),
      oval(90, 196, 56, 56, "#fff8e7", "1"),
      oval(300, 196, 56, 56, "#e0f2fe", "2"),
      oval(510, 196, 56, 56, "#dcfce7", "3"),
      oval(720, 196, 56, 56, "#fce7f3", "4"),
      caption(70, 270, 160, "시작", 16),
      caption(280, 270, 160, "중간", 16),
      caption(490, 270, 160, "전개", 16),
      caption(700, 270, 160, "끝", 16),
    ],
  },
  {
    id: "cause-effect",
    label: "원인과 결과",
    category: "organizer",
    objects: [
      cell(80, 140, 260, 220, "#fff8e7", "원인"),
      arrow(360, 230, 90),
      cell(470, 140, 260, 220, "#e0f2fe", "결과"),
    ],
  },
  {
    id: "title",
    label: "제목",
    category: "slide",
    objects: [
      cell(140, 160, 560, 120, "#ffffff", "제목을 입력하세요", 28),
      cell(180, 310, 480, 64, "#fff8e7", "부제목", 18),
    ],
  },
  {
    id: "story-map",
    label: "이야기 지도",
    category: "organizer",
    objects: [
      cell(60, 90, 230, 300, "#fff8e7", "시작"),
      cell(320, 90, 230, 300, "#e0f2fe", "중간"),
      cell(580, 90, 230, 300, "#dcfce7", "끝"),
    ],
  },
  {
    id: "matrix",
    label: "2×2 매트릭스",
    category: "organizer",
    objects: [
      cell(80, 80, 300, 210, "#fff8e7", ""),
      cell(400, 80, 300, 210, "#e0f2fe", ""),
      cell(80, 310, 300, 210, "#dcfce7", ""),
      cell(400, 310, 300, 210, "#fce7f3", ""),
    ],
  },
  {
    id: "tps",
    label: "생각·짝·나누기",
    category: "activity",
    objects: [
      cell(60, 120, 220, 280, "#fff8e7", "혼자 생각"),
      cell(310, 120, 220, 280, "#e0f2fe", "짝과 이야기"),
      cell(560, 120, 220, 280, "#dcfce7", "함께 나누기"),
    ],
  },
  {
    id: "flowchart",
    label: "흐름도",
    category: "organizer",
    objects: [
      cell(260, 60, 280, 90, "#fff8e7", "시작"),
      arrow(375, 165, 50, 36),
      cell(260, 215, 280, 90, "#e0f2fe", "다음"),
      arrow(375, 320, 50, 36),
      cell(260, 370, 280, 90, "#dcfce7", "끝"),
    ],
  },
  {
    id: "kanban",
    label: "칸반",
    category: "organizer",
    objects: [
      {
        type: "text",
        x: 80,
        y: 40,
        w: 200,
        h: 36,
        content: { text: "할 일" },
        style: { fontSize: 18, fontWeight: 700, color: "#1c1917" },
      },
      {
        type: "shape",
        x: 80,
        y: 80,
        w: 220,
        h: 360,
        content: { shape: "rect" },
        style: { fill: "#fff8e7", stroke: "#0f766e" },
      },
      {
        type: "sticky",
        x: 100,
        y: 110,
        w: 180,
        h: 80,
        content: { text: "새 작업" },
        style: { fill: "#fef3c7", fontSize: 14, color: "#1c1917" },
      },
      {
        type: "text",
        x: 340,
        y: 40,
        w: 200,
        h: 36,
        content: { text: "진행 중" },
        style: { fontSize: 18, fontWeight: 700, color: "#1c1917" },
      },
      {
        type: "shape",
        x: 340,
        y: 80,
        w: 220,
        h: 360,
        content: { shape: "rect" },
        style: { fill: "#e0f7fa", stroke: "#0f766e" },
      },
      {
        type: "text",
        x: 600,
        y: 40,
        w: 200,
        h: 36,
        content: { text: "완료" },
        style: { fontSize: 18, fontWeight: 700, color: "#1c1917" },
      },
      {
        type: "shape",
        x: 600,
        y: 80,
        w: 220,
        h: 360,
        content: { shape: "rect" },
        style: { fill: "#e8f5e9", stroke: "#0f766e" },
      },
    ],
  },
  {
    id: "weekly-plan",
    label: "주간 계획",
    category: "organizer",
    objects: [
      {
        type: "text",
        x: 80,
        y: 40,
        w: 280,
        h: 36,
        content: { text: "이번 주 계획" },
        style: { fontSize: 22, fontWeight: 700, color: "#1c1917" },
      },
      {
        type: "shape",
        x: 80,
        y: 100,
        w: 140,
        h: 220,
        content: { shape: "rect" },
        style: { fill: "#fff8e7", stroke: "#0f766e" },
      },
      {
        type: "text",
        x: 95,
        y: 115,
        w: 110,
        h: 32,
        content: { text: "월" },
        style: { fontSize: 16, fontWeight: 700, color: "#1c1917" },
      },
      {
        type: "shape",
        x: 240,
        y: 100,
        w: 140,
        h: 220,
        content: { shape: "rect" },
        style: { fill: "#e0f7fa", stroke: "#0f766e" },
      },
      {
        type: "text",
        x: 255,
        y: 115,
        w: 110,
        h: 32,
        content: { text: "화" },
        style: { fontSize: 16, fontWeight: 700, color: "#1c1917" },
      },
      {
        type: "shape",
        x: 400,
        y: 100,
        w: 140,
        h: 220,
        content: { shape: "rect" },
        style: { fill: "#e8f5e9", stroke: "#0f766e" },
      },
      {
        type: "text",
        x: 415,
        y: 115,
        w: 110,
        h: 32,
        content: { text: "수" },
        style: { fontSize: 16, fontWeight: 700, color: "#1c1917" },
      },
      {
        type: "shape",
        x: 560,
        y: 100,
        w: 140,
        h: 220,
        content: { shape: "rect" },
        style: { fill: "#f3e5f5", stroke: "#0f766e" },
      },
      {
        type: "text",
        x: 575,
        y: 115,
        w: 110,
        h: 32,
        content: { text: "목" },
        style: { fontSize: 16, fontWeight: 700, color: "#1c1917" },
      },
      {
        type: "shape",
        x: 720,
        y: 100,
        w: 140,
        h: 220,
        content: { shape: "rect" },
        style: { fill: "#fce4ec", stroke: "#0f766e" },
      },
      {
        type: "text",
        x: 735,
        y: 115,
        w: 110,
        h: 32,
        content: { text: "금" },
        style: { fontSize: 16, fontWeight: 700, color: "#1c1917" },
      },
    ],
  },
  {
    id: "empathy-map",
    label: "공감 지도",
    category: "organizer",
    objects: [
      {
        type: "text",
        x: 320,
        y: 40,
        w: 240,
        h: 36,
        content: { text: "공감 지도" },
        style: { fontSize: 22, fontWeight: 700, color: "#1c1917" },
      },
      {
        type: "shape",
        x: 80,
        y: 100,
        w: 280,
        h: 180,
        content: { shape: "rect" },
        style: { fill: "#e0f7fa", stroke: "#0f766e" },
      },
      {
        type: "text",
        x: 100,
        y: 115,
        w: 240,
        h: 36,
        content: { text: "말한다 (Says)" },
        style: { fontSize: 16, fontWeight: 700, color: "#1c1917" },
      },
      {
        type: "shape",
        x: 400,
        y: 100,
        w: 280,
        h: 180,
        content: { shape: "rect" },
        style: { fill: "#fff8e7", stroke: "#0f766e" },
      },
      {
        type: "text",
        x: 420,
        y: 115,
        w: 240,
        h: 36,
        content: { text: "생각한다 (Thinks)" },
        style: { fontSize: 16, fontWeight: 700, color: "#1c1917" },
      },
      {
        type: "shape",
        x: 80,
        y: 320,
        w: 280,
        h: 180,
        content: { shape: "rect" },
        style: { fill: "#e8f5e9", stroke: "#0f766e" },
      },
      {
        type: "text",
        x: 100,
        y: 335,
        w: 240,
        h: 36,
        content: { text: "한다 (Does)" },
        style: { fontSize: 16, fontWeight: 700, color: "#1c1917" },
      },
      {
        type: "shape",
        x: 400,
        y: 320,
        w: 280,
        h: 180,
        content: { shape: "rect" },
        style: { fill: "#f3e5f5", stroke: "#0f766e" },
      },
      {
        type: "text",
        x: 420,
        y: 335,
        w: 240,
        h: 36,
        content: { text: "느낀다 (Feels)" },
        style: { fontSize: 16, fontWeight: 700, color: "#1c1917" },
      },
      {
        type: "shape",
        x: 300,
        y: 230,
        w: 160,
        h: 80,
        content: { shape: "ellipse" },
        style: { fill: "#fef3c7", stroke: "#0f766e" },
      },
      {
        type: "text",
        x: 320,
        y: 255,
        w: 120,
        h: 36,
        content: { text: "사용자" },
        style: { fontSize: 16, fontWeight: 700, color: "#1c1917" },
      },
    ],
  },
];

export const FEATURED_TEMPLATE_IDS: readonly string[] = [
  "swot",
  "tchart",
  "venn",
  "kwl",
  "timeline",
  "cause-effect",
  "title",
  "story-map",
];

export function featuredTemplates(): SandboxTemplate[] {
  return FEATURED_TEMPLATE_IDS.map((id) => SANDBOX_TEMPLATES.find((t) => t.id === id)).filter(
    (t): t is SandboxTemplate => Boolean(t),
  );
}

export function templateById(id: string): SandboxTemplate | undefined {
  return SANDBOX_TEMPLATES.find((t) => t.id === id);
}
