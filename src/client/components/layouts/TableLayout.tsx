import { useMemo, useState } from "react";
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type {
  CustomFieldDef,
  Post,
  ReactionsMode,
  TableColumnId,
} from "@shared/types";
import { DEFAULT_TABLE_COLUMNS } from "@shared/types";
import {
  REACTION_HEART_EMOJI,
  REACTION_THUMB_EMOJI,
  getReactionsMode,
} from "@shared/boardAccess";
import { formatFieldDisplay, sortCustomFieldDefs } from "@shared/customFields";
import { classifyBody } from "@shared/urlMedia";
import { canManagePost } from "../../lib/postPerms";
import { groupPostsBySections, type SectionBucket } from "../../lib/postDnd";
import type { LayoutProps } from "./BoardLayout";
import { PostFab } from "../PostFab";
import { Icon } from "../Icon";
import { LayoutEmpty } from "./LayoutEmpty";
import { TableAttachmentCell } from "./TableAttachmentCell";
import { TableAuthorCell } from "./TableAuthorCell";
import "../../styles/format-table.css";

type SortDirection = "asc" | "desc";
type TableSort = { key: string; direction: SortDirection };

type SortValue =
  | { kind: "empty" }
  | { kind: "text"; text: string }
  | { kind: "number"; value: number };

const SORT_LABELS: Record<string, string> = {
  title: "제목",
  body: "본문",
  author: "작성자",
  reactions: "반응",
  status: "상태",
  createdAt: "작성일",
};

function tableReactEmoji(mode: ReactionsMode): string | null {
  if (mode === "off") return null;
  if (mode === "thumb") return REACTION_THUMB_EMOJI;
  return REACTION_HEART_EMOJI;
}

/** Cell text for a custom field; empty → "—". */
function customFieldCell(def: CustomFieldDef, post: Post): string {
  return formatFieldDisplay(def, post.fields?.[def.id]) ?? "—";
}

function textSortValue(value: string | null | undefined): SortValue {
  const text = value?.trim();
  return text ? { kind: "text", text } : { kind: "empty" };
}

function sortValueFor(
  post: Post,
  key: string,
  fieldDefs: readonly CustomFieldDef[],
): SortValue {
  if (key.startsWith("cf:")) {
    const def = fieldDefs.find((d) => `cf:${d.id}` === key);
    if (!def) return { kind: "empty" };
    const raw = post.fields?.[def.id];
    if (raw === undefined || raw === null) return { kind: "empty" };
    if (typeof raw === "string" && raw.trim() === "") return { kind: "empty" };
    if (def.type === "number" || def.type === "stars") {
      const n = typeof raw === "number" ? raw : Number(raw);
      return Number.isFinite(n)
        ? { kind: "number", value: n }
        : { kind: "text", text: String(raw) };
    }
    return textSortValue(formatFieldDisplay(def, raw));
  }

  switch (key) {
    case "title":
      return textSortValue(post.title);
    case "body":
      return textSortValue(classifyBody(post.body || "", post.attachments).text);
    case "author":
      return textSortValue(post.authorName);
    case "reactions": {
      const total = (post.reactions || []).reduce((n, r) => n + r.count, 0);
      return total > 0 ? { kind: "number", value: total } : { kind: "empty" };
    }
    case "status":
      return textSortValue(post.status);
    case "createdAt": {
      const time = Date.parse(post.createdAt);
      return Number.isFinite(time)
        ? { kind: "number", value: time }
        : { kind: "empty" };
    }
    default:
      return { kind: "empty" };
  }
}

/** Empty values always sink to the bottom, in both directions. */
function compareSortValues(a: SortValue, b: SortValue, direction: SortDirection): number {
  if (a.kind === "empty" || b.kind === "empty") {
    if (a.kind === "empty" && b.kind === "empty") return 0;
    return a.kind === "empty" ? 1 : -1;
  }
  let cmp: number;
  if (a.kind === "number" && b.kind === "number") {
    cmp = a.value - b.value;
  } else {
    const aText = a.kind === "number" ? String(a.value) : a.text;
    const bText = b.kind === "number" ? String(b.value) : b.text;
    cmp = aText.localeCompare(bText, "ko");
  }
  return direction === "asc" ? cmp : -cmp;
}

function sortPostsForTable(
  list: readonly Post[],
  sort: TableSort,
  fieldDefs: readonly CustomFieldDef[],
): Post[] {
  return list
    .map((post, index) => ({
      post,
      index,
      value: sortValueFor(post, sort.key, fieldDefs),
    }))
    .sort((a, b) => {
      const cmp = compareSortValues(a.value, b.value, sort.direction);
      return cmp !== 0 ? cmp : a.index - b.index;
    })
    .map((entry) => entry.post);
}

function sortKeyLabel(key: string, fieldDefs: readonly CustomFieldDef[]): string {
  if (key.startsWith("cf:")) {
    return fieldDefs.find((d) => `cf:${d.id}` === key)?.label ?? "사용자 필드";
  }
  return SORT_LABELS[key] ?? key;
}

function SortableRow({
  post,
  canWrite,
  isOwner,
  visible,
  fieldDefs,
  reactEmoji,
  onEdit,
  onDelete,
  onApprove,
  onReact,
  onMovePost,
  disabled,
}: {
  post: Post;
  canWrite: boolean;
  isOwner: boolean;
  visible: ReadonlySet<TableColumnId>;
  /** Always shown when present (independent of tableColumns). */
  fieldDefs: readonly CustomFieldDef[];
  /** null when reactionsMode is off — hide react action, keep count column. */
  reactEmoji: string | null;
  onEdit: () => void;
  onDelete: () => void;
  onApprove: () => void;
  onReact: () => void;
  onMovePost: (post: Post, patch: Record<string, unknown>) => Promise<unknown>;
  disabled?: boolean;
}) {
  const canManage = canManagePost(post, { isOwner, canWrite });
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: post.id,
    disabled,
  });
  return (
    <tr
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.5 : 1,
        background: isDragging ? "rgba(15,118,110,0.06)" : undefined,
      }}
    >
      <td className="handle-cell">
        {disabled ? null : (
          <button type="button" className="row-handle" title="드래그하여 이동" {...attributes} {...listeners}>
            <Icon name="grip" size={14} />
          </button>
        )}
      </td>
      {visible.has("title") ? <td>{post.title || "—"}</td> : null}
      {visible.has("body") ? (
        <td className="body">{classifyBody(post.body || "", post.attachments).text || "—"}</td>
      ) : null}
      {visible.has("author") ? (
        <TableAuthorCell
          post={post}
          canEdit={canManage}
          onSave={(authorName) => onMovePost(post, { authorName })}
        />
      ) : null}
      {visible.has("reactions") ? (
        <td>
          {(post.reactions || []).map((r) => `${r.emoji}${r.count}`).join(" ") || "—"}
        </td>
      ) : null}
      {visible.has("status") ? <td>{post.status}</td> : null}
      {visible.has("createdAt") ? (
        <td>{new Date(post.createdAt).toLocaleDateString("ko-KR")}</td>
      ) : null}
      {visible.has("attachments") ? <TableAttachmentCell attachments={post.attachments} /> : null}
      {visible.has("poll") ? <td>{post.poll ? "투표" : "—"}</td> : null}
      {visible.has("comments") ? (
        <td>{post.comments?.length ? `${post.comments.length}개` : "—"}</td>
      ) : null}
      {fieldDefs.map((def) => (
        <td key={def.id} className="cf-cell">
          {customFieldCell(def, post)}
        </td>
      ))}
      {visible.has("actions") ? (
        <td className="actions">
          {reactEmoji ? (
            <button type="button" className="linkish" onClick={onReact}>
              {reactEmoji}
            </button>
          ) : null}
          {canManage ? (
            <button type="button" className="linkish" onClick={onEdit}>
              수정
            </button>
          ) : null}
          {isOwner && post.status === "pending" ? (
            <button type="button" className="linkish" onClick={onApprove}>
              승인
            </button>
          ) : null}
          {canManage ? (
            <button type="button" className="linkish danger" onClick={onDelete}>
              삭제
            </button>
          ) : null}
        </td>
      ) : null}
    </tr>
  );
}

export function TableLayout({
  board,
  sections,
  posts,
  searchQuery = "",
  canWrite,
  isOwner,
  sectionsEnabled,
  onAdd,
  onAddSection,
  onEdit,
  onDelete,
  onApprove,
  onReact,
  onMovePost,
  onReorderPosts,
}: LayoutProps & { sectionsEnabled?: boolean }) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));
  const [sort, setSort] = useState<TableSort | null>(null);
  const canDrag = Boolean(isOwner && onReorderPosts);
  const visible = new Set<TableColumnId>(
    (board.settings.tableColumns as readonly TableColumnId[] | undefined) ||
      [...DEFAULT_TABLE_COLUMNS],
  );
  const fieldDefs = useMemo(
    () => sortCustomFieldDefs(board.settings.customFields),
    [board.settings.customFields],
  );
  const reactionsMode = getReactionsMode(board.settings);
  const reactionsLive = !(board.settings.frozen === true && !isOwner);
  const reactEmoji = reactionsLive ? tableReactEmoji(reactionsMode) : null;
  const useSections = Boolean(sectionsEnabled && sections.length > 0);

  const buckets = useMemo(
    () =>
      useSections
        ? groupPostsBySections(sections, posts)
        : [{ id: "all", title: "", posts }],
    [useSections, sections, posts],
  );
  const displayBuckets = useMemo(
    () =>
      sort
        ? buckets.map((bucket) => ({
            ...bucket,
            posts: sortPostsForTable(bucket.posts, sort, fieldDefs),
          }))
        : buckets,
    [buckets, sort, fieldDefs],
  );
  const displayPosts = useMemo(
    () => displayBuckets.flatMap((bucket) => bucket.posts),
    [displayBuckets],
  );

  const columnCount =
    1 +
    (
      [
        "title",
        "body",
        "author",
        "reactions",
        "status",
        "createdAt",
        "attachments",
        "poll",
        "comments",
        "actions",
      ] as const
    ).filter((id) => visible.has(id)).length +
    fieldDefs.length;

  function cycleSort(key: string) {
    setSort((prev) => {
      if (!prev || prev.key !== key) return { key, direction: "asc" };
      if (prev.direction === "asc") return { key, direction: "desc" };
      return null;
    });
  }

  function renderSortableHeader(key: string, label: string, className?: string) {
    const active = sort?.key === key;
    const direction = active ? sort.direction : null;
    return (
      <th
        key={key}
        className={className}
        aria-sort={active ? (direction === "asc" ? "ascending" : "descending") : "none"}
      >
        <button
          type="button"
          className="th-sort"
          onClick={() => cycleSort(key)}
          title={`${label} 정렬`}
        >
          <span className="th-sort-label">{label}</span>
          <span className="th-sort-icon" aria-hidden="true">
            {direction === "asc" ? "▲" : direction === "desc" ? "▼" : "↕"}
          </span>
        </button>
      </th>
    );
  }

  function renderSectionRow(bucket: SectionBucket) {
    const title = bucket.title || "섹션";
    return (
      <tr key={`section-${bucket.id}`} className="table-section-row">
        <th className="table-section-head" scope="rowgroup" colSpan={columnCount}>
          <span className="table-section-title">{title}</span>
          <span
            className="table-section-count"
            aria-label={`${bucket.posts.length}개 포스트`}
          >
            {bucket.posts.length}
          </span>
          <span className="table-section-actions">
            {canWrite ? (
              <button
                type="button"
                className="table-section-add"
                title="이 섹션에 포스트 추가"
                aria-label={`${title}에 포스트 추가`}
                onClick={() => onAdd(bucket.id === "default" ? null : bucket.id)}
              >
                <Icon name="plus" size={14} />
              </button>
            ) : null}
            {isOwner && onAddSection ? (
              <button
                type="button"
                className="table-section-add-section"
                title="섹션 추가"
                aria-label="섹션 추가"
                onClick={onAddSection}
              >
                + 섹션
              </button>
            ) : null}
          </span>
        </th>
      </tr>
    );
  }

  async function onDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id || !onReorderPosts) return;
    const ids = displayPosts.map((p) => p.id);
    const oldIndex = ids.indexOf(String(active.id));
    const newIndex = ids.indexOf(String(over.id));
    if (oldIndex < 0 || newIndex < 0) return;
    const next = arrayMove(ids, oldIndex, newIndex);
    const sectionOf = new Map(posts.map((p) => [p.id, p.sectionId]));
    await onReorderPosts(
      next.map((id, order) => ({
        id,
        sectionId: sectionOf.get(id) ?? null,
        order,
      })),
    );
  }

  if (posts.length === 0 && !searchQuery.trim() && !useSections) {
    return (
      <div className="table-layout">
        <LayoutEmpty
          title="표가 비어 있습니다"
          body={
            canWrite
              ? "표에 첫 행을 추가해 보세요."
              : "아직 등록된 포스트가 없습니다."
          }
          canWrite={canWrite}
          onAdd={() => onAdd()}
        />
        {canWrite ? <PostFab onClick={() => onAdd()} /> : null}
      </div>
    );
  }

  return (
    <div className="table-layout">
      <p className="table-scroll-hint" id="table-scroll-hint">
        표를 좌우로 스크롤하면 모든 열을 볼 수 있습니다.
      </p>
      {sort ? (
        <div className="table-sort-status" role="status" aria-live="polite">
          <span>
            {sortKeyLabel(sort.key, fieldDefs)}{" "}
            {sort.direction === "asc" ? "오름차순" : "내림차순"}
          </span>
          <button
            type="button"
            className="table-sort-reset"
            onClick={() => setSort(null)}
          >
            정렬 해제
          </button>
        </div>
      ) : null}
      <div
        className="table-wrap h-scroll"
        role="region"
        aria-label="게시물 표"
        aria-describedby="table-scroll-hint"
        tabIndex={0}
      >
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={(e) => void onDragEnd(e)}>
          <table>
            <thead>
              <tr>
                <th className="handle-cell" />
                {visible.has("title") ? renderSortableHeader("title", "제목") : null}
                {visible.has("body") ? renderSortableHeader("body", "본문") : null}
                {visible.has("author") ? renderSortableHeader("author", "작성자") : null}
                {visible.has("reactions") ? renderSortableHeader("reactions", "반응") : null}
                {visible.has("status") ? renderSortableHeader("status", "상태") : null}
                {visible.has("createdAt") ? renderSortableHeader("createdAt", "작성일") : null}
                {visible.has("attachments") ? <th>첨부</th> : null}
                {visible.has("poll") ? <th>투표</th> : null}
                {visible.has("comments") ? <th>댓글 수</th> : null}
                {fieldDefs.map((def) =>
                  renderSortableHeader(`cf:${def.id}`, def.label, "cf-th"),
                )}
                {visible.has("actions") ? <th /> : null}
              </tr>
            </thead>
            <SortableContext
              items={displayPosts.map((p) => p.id)}
              strategy={verticalListSortingStrategy}
            >
              {displayBuckets.map((bucket) => (
                <tbody key={bucket.id} className={useSections ? "table-section-body" : undefined}>
                  {useSections ? renderSectionRow(bucket) : null}
                  {bucket.posts.map((post) => (
                    <SortableRow
                      key={post.id}
                      post={post}
                      canWrite={canWrite}
                      isOwner={isOwner}
                      visible={visible}
                      fieldDefs={fieldDefs}
                      reactEmoji={reactEmoji}
                      disabled={!canDrag || sort !== null}
                      onEdit={() => onEdit(post)}
                      onDelete={() => onDelete(post)}
                      onApprove={() => onApprove(post)}
                      onReact={() => {
                        if (reactEmoji) onReact(post, reactEmoji);
                      }}
                      onMovePost={onMovePost}
                    />
                  ))}
                </tbody>
              ))}
            </SortableContext>
          </table>
        </DndContext>
      </div>
      {canWrite ? <PostFab onClick={() => onAdd()} /> : null}
    </div>
  );
}