import type { BoardFormat } from "./types";

/** Classroom starter packs. Applied from board settings on an empty board — never on create. */
export type ContentPackPost = {
  readonly sectionIndex: number;
  readonly title: string;
  readonly body: string;
};

export type ContentPack = {
  readonly id: string;
  readonly label: string;
  readonly hint: string;
  readonly formats: readonly BoardFormat[];
  readonly sections: readonly string[];
  readonly posts: readonly ContentPackPost[];
};

export const CONTENT_PACKS: readonly ContentPack[] = [
  {
    id: "class-discuss",
    label: "수업 토론",
    hint: "열기 · 본활동 · 정리 열 + 안내 포스트",
    formats: ["columns"],
    sections: ["생각 열기", "본 활동", "정리"],
    posts: [
      {
        sectionIndex: 0,
        title: "오늘의 질문",
        body: "오늘 배울 내용에서 궁금한 점을 한 줄로 적어 보세요.",
      },
      {
        sectionIndex: 1,
        title: "모둠 의견",
        body: "모둠에서 나눈 핵심을 여기에 올려 주세요.",
      },
    ],
  },
  {
    id: "group-present",
    label: "모둠 발표",
    hint: "모둠별 열 + 발표·질문 안내",
    formats: ["columns"],
    sections: ["1모둠", "2모둠", "3모둠", "4모둠", "질문·피드백"],
    posts: [
      {
        sectionIndex: 0,
        title: "발표 자료",
        body: "모둠 핵심 내용·사진·링크를 올려 주세요.",
      },
      {
        sectionIndex: 4,
        title: "듣고 난 질문",
        body: "다른 모둠에게 하고 싶은 질문이나 칭찬을 적어 주세요.",
      },
    ],
  },
  {
    id: "peer-feedback",
    label: "피드백",
    hint: "잘한 점 · 아쉬운 점 · 다음에 열",
    formats: ["columns", "grid"],
    sections: ["잘한 점", "아쉬운 점", "다음에 시도"],
    posts: [
      {
        sectionIndex: 0,
        title: "칭찬 한마디",
        body: "친구의 좋은 점을 구체적으로 적어 주세요.",
      },
    ],
  },
  {
    id: "attendance",
    label: "출석 체크",
    hint: "출석 · 지각 · 결석 열",
    formats: ["columns"],
    sections: ["출석", "지각", "결석"],
    posts: [
      {
        sectionIndex: 0,
        title: "이름 적기",
        body: "출석한 친구는 자기 이름을 올려 주세요.",
      },
    ],
  },
  {
    id: "exit-ticket",
    label: "나가기 티켓",
    hint: "한 줄 소감 스트림·벽용 안내 포스트",
    formats: ["stream", "wall"],
    sections: [],
    posts: [
      {
        sectionIndex: -1,
        title: "나가기 전에",
        body: "오늘 가장 기억에 남는 것 한 가지를 적어 주세요.",
      },
    ],
  },
  {
    id: "timeline-week",
    label: "한 주 기록",
    hint: "월~금 줄 + 주간 회고",
    formats: ["timeline", "rows"],
    sections: ["월요일", "화요일", "수요일", "목요일", "금요일", "주간 회고"],
    posts: [
      {
        sectionIndex: 5,
        title: "이번 주 한 줄",
        body: "가장 보람 있었던 일과 다음에 할 일을 적어 보세요.",
      },
    ],
  },
  {
    id: "map-field",
    label: "현장 탐방",
    hint: "지도에 찍을 장소 안내 포스트",
    formats: ["map"],
    sections: [],
    posts: [
      {
        sectionIndex: -1,
        title: "장소 핀 찍기",
        body: "방문한 장소를 지도에 핀으로 남기고, 느낀 점을 적어 주세요.",
      },
    ],
  },
];

export function contentPacksForFormat(format: BoardFormat): ContentPack[] {
  return CONTENT_PACKS.filter((p) => p.formats.includes(format));
}

export function contentPackById(id: string): ContentPack | undefined {
  return CONTENT_PACKS.find((p) => p.id === id);
}
