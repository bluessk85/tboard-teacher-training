import type { BoardFormat, BoardSettings, PostPosition } from "./types";

/** Seed post template (server maps sectionIndex → section id). */
export type BoardStarterPost = {
  title: string;
  body?: string;
  color?: string;
  authorName?: string;
  /** Index into starter.sections (when present). */
  sectionIndex?: number;
  position?: PostPosition;
};

export type BoardStarter = {
  id: string;
  label: string;
  description: string;
  format: BoardFormat;
  /** Optional wallpaper preset or color applied on creation. */
  wallpaper?: string;
  /** Section titles in order (columns and section-enabled formats). */
  sections?: string[];
  posts?: BoardStarterPost[];
  settings?: BoardSettings;
};

/**
 * Dashboard gallery starters (Korean labels).
 * Classroom-ready starters lead, followed by general formats.
 */
export const BOARD_STARTERS: BoardStarter[] = [
  {
    id: "class-kwl",
    label: "KWL 탐구 수업",
    description: "알고 있는 것 · 궁금한 것 · 배운 것을 칸별로 정리",
    format: "columns",
    wallpaper: "preset:grid-paper",
    sections: ["알고 있는 것 (K)", "궁금한 것 (W)", "새로 배운 것 (L)"],
    settings: { requireAuthorName: true, requireDisplayName: true },
    posts: [
      {
        title: "수업 전 생각",
        body: "오늘 주제에 대해 이미 알고 있는 내용을 한 줄로 적어 보세요.",
        sectionIndex: 0,
        authorName: "안내",
      },
      {
        title: "궁금한 질문",
        body: "수업을 통해 꼭 알아보고 싶은 질문을 올려 보세요.",
        sectionIndex: 1,
        authorName: "안내",
      },
      {
        title: "배움 정리",
        body: "수업을 마치고 새롭게 알게 된 점을 적어 보세요.",
        sectionIndex: 2,
        authorName: "안내",
      },
    ],
  },
  {
    id: "class-groups",
    label: "모둠 발표 (1~6모둠)",
    description: "6모둠 활동 칸 + 질문·피드백 열을 바로 준비",
    format: "columns",
    wallpaper: "preset:cork",
    sections: ["1모둠", "2모둠", "3모둠", "4모둠", "5모둠", "6모둠", "질문·피드백"],
    settings: { requireAuthorName: true, requireDisplayName: true },
    posts: [
      {
        title: "발표 자료 올리기",
        body: "모둠에서 조사한 핵심 내용, 사진, 링크를 자기 모둠 칸에 올려 주세요.",
        sectionIndex: 0,
        authorName: "안내",
      },
      {
        title: "칭찬과 질문",
        body: "다른 모둠의 발표를 듣고 인상 깊었던 점이나 질문을 남겨 주세요.",
        sectionIndex: 6,
        authorName: "안내",
      },
    ],
  },
  {
    id: "class-debate",
    label: "찬반 토론",
    description: "찬성 · 반대 · 절충안으로 나누어 근거를 모으는 보드",
    format: "columns",
    wallpaper: "preset:forest-mist",
    sections: ["찬성 의견", "반대 의견", "질문 · 절충안"],
    settings: { requireAuthorName: true, requireDisplayName: true },
    posts: [
      {
        title: "찬성 근거 예시",
        body: "주장 한 줄 + 그렇게 생각하는 까닭을 함께 적어 보세요.",
        sectionIndex: 0,
        authorName: "안내",
        color: "#e8f5e9",
      },
      {
        title: "반대 근거 예시",
        body: "다른 관점에서 걱정되는 점이나 근거를 적어 보세요.",
        sectionIndex: 1,
        authorName: "안내",
        color: "#ffe4e1",
      },
    ],
  },
  {
    id: "class-exit",
    label: "오늘의 출구 티켓",
    description: "수업 마무리 한 줄 소감·이해도를 빠르게 모으는 보드",
    format: "wall",
    wallpaper: "preset:morning",
    settings: { requireAuthorName: true, requireDisplayName: true },
    posts: [
      {
        title: "오늘 가장 기억에 남는 점",
        body: "이름을 적고 오늘 배운 핵심 한 가지와 아직 헷갈리는 점을 남겨 주세요.",
        authorName: "안내",
      },
    ],
  },
  {
    id: "wall-ideas",
    label: "아이디어 벽",
    description: "자유롭게 아이디어를 붙이는 월 보드",
    format: "wall",
    wallpaper: "preset:dot-paper",
    posts: [
      {
        title: "첫 번째 아이디어",
        body: "떠오른 생각을 적어 보세요.",
        color: "#fff8e7",
      },
      {
        title: "영감 메모",
        body: "참고할 링크나 키워드를 남겨 두세요.",
        color: "#e0f7fa",
      },
      {
        title: "다음에 할 일",
        body: "실행으로 옮길 항목을 적어 보세요.",
        color: "#e8f5e9",
      },
    ],
  },
  {
    id: "columns-kanban",
    label: "칸반 보드",
    description: "할 일 · 진행 중 · 완료로 나누는 칸 보드",
    format: "columns",
    sections: ["할 일", "진행 중", "완료"],
    posts: [
      {
        title: "과제 준비하기",
        body: "필요한 자료를 모읍니다.",
        sectionIndex: 0,
        color: "#fff8e7",
      },
      {
        title: "초안 작성",
        body: "지금 작업 중인 항목입니다.",
        sectionIndex: 1,
        color: "#e0f7fa",
      },
      {
        title: "제출 완료",
        body: "끝난 일은 여기로 옮기세요.",
        sectionIndex: 2,
        color: "#e8f5e9",
      },
    ],
  },
  {
    id: "grid-gallery",
    label: "격자 갤러리",
    description: "카드가 격자로 정렬되는 보드",
    format: "grid",
    posts: [
      {
        title: "작품 1",
        body: "이미지·링크를 올려 전시를 꾸며 보세요.",
        color: "#f3e5f5",
      },
      {
        title: "작품 2",
        body: "짧은 설명과 함께 카드를 배치합니다.",
        color: "#fff3e0",
      },
      {
        title: "작품 3",
        body: "같은 크기로 비교하기 좋습니다.",
        color: "#e3f2fd",
      },
      {
        title: "작품 4",
        body: "격자 포맷의 샘플 카드입니다.",
        color: "#fce4ec",
      },
    ],
  },
  {
    id: "stream-updates",
    label: "소식 스트림",
    description: "시간 순으로 쌓이는 스트림 보드",
    format: "stream",
    settings: { sortBy: "newest" },
    posts: [
      {
        title: "환영합니다!",
        body: "스트림에 새 소식을 올려 보세요.",
        color: "#fff8e7",
      },
      {
        title: "오늘의 공지",
        body: "중요한 소식을 맨 위에 올려 공유합니다.",
        color: "#e0f7fa",
      },
      {
        title: "질문 있어요",
        body: "댓글로 대화를 이어갈 수 있습니다.",
        color: "#e8f5e9",
      },
    ],
  },
  {
    id: "map-places",
    label: "장소 지도",
    description: "핀으로 장소를 표시하는 지도 보드",
    format: "map",
    posts: [
      {
        title: "서울",
        body: "샘플 핀 — 서울 시청 근처",
        color: "#fff8e7",
        position: { lat: 37.5665, lng: 126.978, order: 0 },
      },
      {
        title: "부산",
        body: "샘플 핀 — 해운대 근처",
        color: "#e0f7fa",
        position: { lat: 35.1587, lng: 129.1604, order: 1 },
      },
      {
        title: "제주",
        body: "샘플 핀 — 제주시",
        color: "#e8f5e9",
        position: { lat: 33.4996, lng: 126.5312, order: 2 },
      },
    ],
  },
  {
    id: "sandbox-canvas",
    label: "자유 캔버스",
    description: "도형·포스트를 자유롭게 배치하는 샌드박스",
    format: "sandbox",
    posts: [
      {
        title: "시작하기",
        body: "캔버스에 포스트를 끌어 배치해 보세요.",
        color: "#fff8e7",
        position: { x: 120, y: 100, w: 240, h: 140, z: 1, order: 0 },
      },
      {
        title: "메모",
        body: "템플릿 메뉴에서 SWOT·칸반 등도 불러올 수 있습니다.",
        color: "#e0f7fa",
        position: { x: 420, y: 180, w: 240, h: 140, z: 2, order: 1 },
      },
    ],
  },
];

export function getBoardStarter(id: string | null | undefined): BoardStarter | undefined {
  if (!id) return undefined;
  return BOARD_STARTERS.find((s) => s.id === id);
}

export function isKnownBoardStarterId(id: string): boolean {
  return BOARD_STARTERS.some((s) => s.id === id);
}
