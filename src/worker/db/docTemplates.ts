import { emptyTipTapDoc, normalizeTipTapDoc, type TipTapDoc } from "@shared/docYjs";
import { nowIso, uid } from "@shared/utils";

export type DocTemplate = {
  id: string;
  title: string;
  icon: string | null;
  content: TipTapDoc;
  createdAt: string;
};

const SEED: { title: string; icon: string; content: TipTapDoc }[] = [
  {
    title: "회의록",
    icon: "📝",
    content: {
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "회의록" }] },
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "참석" }] },
        { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph" }] }] },
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "안건" }] },
        { type: "paragraph" },
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "결정" }] },
        { type: "taskList", content: [{ type: "taskItem", attrs: { checked: false }, content: [{ type: "paragraph" }] }] },
      ],
    },
  },
  {
    title: "수업 계획",
    icon: "📚",
    content: {
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "수업 계획" }] },
        { type: "callout", content: [{ type: "paragraph", content: [{ type: "text", text: "목표를 한 줄로" }] }] },
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "도입" }] },
        { type: "paragraph" },
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "전개" }] },
        { type: "paragraph" },
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "정리" }] },
        { type: "paragraph" },
      ],
    },
  },
  {
    title: "빈 페이지",
    icon: "📄",
    content: emptyTipTapDoc(),
  },
];

export class DocTemplateStore {
  constructor(private db: D1Database) {}

  async ensureSeed(): Promise<void> {
    const row = await this.db.prepare("SELECT id FROM doc_templates LIMIT 1").first();
    if (row) return;
    const now = nowIso();
    for (const item of SEED) {
      await this.db
        .prepare(
          "INSERT INTO doc_templates (id, title, icon, content_json, created_at) VALUES (?, ?, ?, ?, ?)",
        )
        .bind(uid("tpl"), item.title, item.icon, JSON.stringify(item.content), now)
        .run();
    }
  }

  async list(): Promise<DocTemplate[]> {
    await this.ensureSeed();
    const { results } = await this.db
      .prepare("SELECT id, title, icon, content_json, created_at FROM doc_templates ORDER BY created_at ASC")
      .all<{ id: string; title: string; icon: string | null; content_json: string; created_at: string }>();
    return (results ?? []).map((row) => ({
      id: row.id,
      title: row.title,
      icon: row.icon,
      content: normalizeTipTapDoc(JSON.parse(row.content_json)) ?? emptyTipTapDoc(),
      createdAt: row.created_at,
    }));
  }

  async get(id: string): Promise<DocTemplate | null> {
    const row = await this.db
      .prepare("SELECT id, title, icon, content_json, created_at FROM doc_templates WHERE id = ?")
      .bind(id)
      .first<{ id: string; title: string; icon: string | null; content_json: string; created_at: string }>();
    if (!row) return null;
    return {
      id: row.id,
      title: row.title,
      icon: row.icon,
      content: normalizeTipTapDoc(JSON.parse(row.content_json)) ?? emptyTipTapDoc(),
      createdAt: row.created_at,
    };
  }
}
