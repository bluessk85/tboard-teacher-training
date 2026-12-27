import type { BoardFormat } from "./types";

export interface AiStatusResponse {
  available: boolean;
  provider: "workers-ai" | "none";
  model: string;
}

export interface AiBoardDesign {
  title: string;
  description: string;
  format: BoardFormat;
  wallpaper: string;
  sections: string[];
  guidePost: {
    title: string;
    body: string;
  };
  rubric: string[];
  aiCoachEnabled: boolean;
}

export interface AiStudentHint {
  praise: string;
  questions: string[];
  nextStep: string;
}

export interface AiRadarCluster {
  label: string;
  insight: string;
  postIds: string[];
}

export interface AiRadarMisconception {
  topic: string;
  detail: string;
  postIds: string[];
}

export interface AiRadarSpotlight {
  postId: string;
  authorName: string;
  reason: string;
}

export interface AiClassroomRadar {
  summary: string;
  clusters: AiRadarCluster[];
  misconceptions: AiRadarMisconception[];
  spotlights: AiRadarSpotlight[];
  nextAction: string;
}

export type AiFeedbackTone = "warm" | "coaching" | "rubric";

export interface AiFeedbackDraft {
  postId: string;
  authorName: string;
  postTitle: string;
  comment: string;
  evidence?: string;
}

export interface AiBoardAnswerResponse {
  result: {
    answer: string | null;
    sources: { postId: string; title: string; quote: string }[];
  };
  analyzedCount: number;
  totalCount: number;
  commentCount: number;
  textAttachmentCount: number;
  skippedAttachmentCount: number;
}
