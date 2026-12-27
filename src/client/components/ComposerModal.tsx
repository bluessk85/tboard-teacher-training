import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
  type RefObject,
} from "react";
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
  Attachment,
  CustomFieldDef,
  LinkPreview,
  PollDefinition,
  PollMode,
  Post,
  PostFields,
  PostStatus,
  Section,
} from "@shared/types";
import { POLL_ATTACHMENT_TYPE } from "@shared/types";
import { normalizePollDefinition, pollAttachment } from "@shared/poll";
import { sortCustomFieldDefs } from "@shared/customFields";
import { AUTHOR_NAME_MAX, normalizeAuthorName } from "@shared/utils";
import {
  isFailedPreviewDescription,
  isUsablePreviewTitle,
  linkCardTitle,
  urlHostname,
} from "@shared/urlMedia";
import { api } from "../lib/api";
import {
  ComposerCustomFields,
  fieldsFromForm,
  initialFieldStrings,
  missingRequiredFields,
} from "./ComposerCustomFields";
import {
  fileIcon,
  formatBytes,
  isImage,
  mediaSrc,
} from "../lib/media";
import { compressImageForUpload } from "../lib/compressImage";
import { imageFilesFromPasteData } from "../lib/clipboardImages";
import {
  clearNewPostDraft,
  readNewPostDraft,
  saveNewPostDraft,
  type NewPostDraftInput,
} from "../lib/newPostDraft";
import { useModalChrome } from "../lib/useModalChrome";
import { MediaViewer } from "./MediaViewer";
import { SafeOgImage } from "./SafeOgImage";
import { Icon } from "./Icon";
import { ComposerMediaTools } from "./ComposerMediaTools";
import type { AiStudentHint } from "@shared/aiTypes";
import "../styles/ai-classroom.css";
import { MentionField } from "./MentionField";
import { DateChip } from "./DateChip";

type Props = {
  colors: string[];
  initial?: Post;
  draftTitle?: string;
  draftBody?: string;
  draftAttachments?: Attachment[];
  defaultAuthorName?: string;
  /** Files to upload once on open (e.g. board-level image paste). */
  seedFiles?: File[];
  sections: Section[];
  sectionId?: string | null;
  boardSlug: string;
  /** Stable board identity for per-board new-post draft recovery. */
  boardId: string;
  /** Board custom field definitions (sorted by position in UI). */
  customFields?: CustomFieldDef[];
  mentionNames?: string[];
  aiCoachEnabled?: boolean;
  isOwner?: boolean;
  onClose: () => void;
  onSave: (payload: {
    title: string;
    body: string;
    color: string;
    authorName: string;
    sectionId?: string | null;
    attachments: Attachment[];
    fields?: PostFields;
    status: PostStatus;
    scheduledAt?: string | null;
  }) => Promise<Post | boolean | void>;
};

function extractUrls(text: string): string[] {
  const re = /https?:\/\/[^\s<>"')\]]+/gi;
  return [...new Set((text.match(re) || []).map((u) => u.replace(/[.,;:!?]+$/, "")))];
}

function isHttpUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function linkAttachment(preview: LinkPreview): Attachment {
  return {
    key: `link:${preview.url}`,
    name: linkCardTitle(preview.url, preview),
    type: "application/x-link-preview",
    size: 0,
    url: preview.url,
    preview,
  };
}

function newOptionId(): string {
  return `o_${crypto.randomUUID().replace(/-/g, "").slice(0, 8)}`;
}

function defaultPoll(mode: PollMode = "single"): PollDefinition {
  return {
    mode,
    resultVisibility: "after_vote",
    resultsVisible: false,
    options: [
      { id: newOptionId(), label: "" },
      { id: newOptionId(), label: "" },
    ],
  };
}

type SortablePollOptProps = {
  id: string;
  index: number;
  label: string;
  mode: PollMode;
  checked: boolean;
  canRemove: boolean;
  onLabel: (label: string) => void;
  onCorrect: () => void;
  onRemove: () => void;
};

function SortablePollOpt({
  id,
  index,
  label,
  mode,
  checked,
  canRemove,
  onLabel,
  onCorrect,
  onRemove,
}: SortablePollOptProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id,
  });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.88 : 1,
    zIndex: isDragging ? 2 : undefined,
  };

  return (
    <div ref={setNodeRef} className="poll-opt-edit" style={style}>
      <button
        type="button"
        className="poll-drag"
        aria-label="순서 변경"
        title="드래그해서 순서 변경"
        {...attributes}
        {...listeners}
      >
        ⠿
      </button>
      {mode === "quiz" ? (
        <input
          type="radio"
          name="poll-correct"
          checked={checked}
          onChange={onCorrect}
          aria-label="정답"
        />
      ) : (
        <span className="poll-idx" aria-hidden>
          {index + 1}
        </span>
      )}
      <input
        value={label}
        onChange={(e) => onLabel(e.target.value)}
        placeholder={`선택지 ${index + 1}`}
        aria-label={`투표 선택지 ${index + 1}`}
        required
      />
      <button
        type="button"
        className="btn ghost"
        disabled={!canRemove}
        onClick={onRemove}
        aria-label="삭제"
      >
        −
      </button>
    </div>
  );
}

export function ComposerModal({
  colors,
  initial,
  draftTitle,
  draftBody,
  draftAttachments,
  defaultAuthorName,
  seedFiles,
  sections,
  sectionId,
  boardSlug,
  boardId,
  customFields,
  mentionNames = [],
  aiCoachEnabled = false,
  isOwner = false,
  onClose,
  onSave,
}: Props) {
  const [coachResult, setCoachResult] = useState<{ draft: string; hint: AiStudentHint } | null>(null);
  const [coachBusy, setCoachBusy] = useState(false);
  const [coachError, setCoachError] = useState<string | null>(null);
  const canUseAiCoach = Boolean(isOwner && aiCoachEnabled);
  const fieldDefs = useMemo(() => sortCustomFieldDefs(customFields), [customFields]);
  const initialPoll = initial?.attachments?.find((a) => a.type === POLL_ATTACHMENT_TYPE)?.poll;
  // A per-board autosave is authoritative over one-off seeds (inline
  // composer handoff, link/file drops). Edit mode never restores it.
  const [restoredDraft] = useState(() =>
    !initial ? readNewPostDraft(boardId) : null,
  );
  const [title, setTitle] = useState(
    initial?.title ?? restoredDraft?.title ?? draftTitle ?? "",
  );
  const [authorName, setAuthorName] = useState(
    initial
      ? initial.authorName
      : restoredDraft
        ? restoredDraft.authorName
        : defaultAuthorName || "",
  );
  const [body, setBody] = useState(
    initial?.body ?? restoredDraft?.body ?? draftBody ?? "",
  );
  const coachDraft = JSON.stringify([title.trim(), body.trim()]);
  const coachHint = coachResult?.draft === coachDraft ? coachResult.hint : null;
  const [color, setColor] = useState(initial?.color || restoredDraft?.color || colors[0]);
  const [section, setSection] = useState<string | null | undefined>(() =>
    initial ? initial.sectionId : restoredDraft ? restoredDraft.sectionId : sectionId,
  );
  const [fieldValues, setFieldValues] = useState<Record<string, string>>(() => {
    const base = initialFieldStrings(sortCustomFieldDefs(customFields), initial?.fields);
    return restoredDraft ? { ...base, ...restoredDraft.fieldValues } : base;
  });
  const [fieldsError, setFieldsError] = useState("");
  const [attachments, setAttachments] = useState<Attachment[]>(() =>
    (
      initial?.attachments ??
      restoredDraft?.attachments ??
      draftAttachments ??
      []
    ).filter((a) => a.type !== POLL_ATTACHMENT_TYPE),
  );
  const [pollEnabled, setPollEnabled] = useState(
    Boolean(initialPoll) || (!initial && restoredDraft?.pollEnabled === true),
  );
  const [poll, setPoll] = useState<PollDefinition>(() => {
    if (initialPoll) {
      return {
        mode: initialPoll.mode,
        options: initialPoll.options.map((o) => ({ ...o })),
        correctOptionId: initialPoll.correctOptionId,
        resultVisibility: initialPoll.resultVisibility,
        resultsVisible: initialPoll.resultsVisible,
        question: initialPoll.question,
        closed: initialPoll.closed,
      };
    }
    if (restoredDraft?.poll?.options?.length) {
      return {
        ...restoredDraft.poll,
        options: restoredDraft.poll.options.map((option) => ({ ...option })),
      };
    }
    return defaultPoll();
  });
  const [linkUrl, setLinkUrl] = useState(
    initial?.attachments?.find((a) => a.type === "application/x-link-preview")?.url ||
      restoredDraft?.attachments.find((a) => a.type === "application/x-link-preview")?.url ||
      "",
  );
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [linkOpen, setLinkOpen] = useState(Boolean(linkUrl));
  const linkInputRef = useRef<HTMLInputElement>(null);
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkError, setLinkError] = useState("");
  const [uploadError, setUploadError] = useState("");
  const [pollError, setPollError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(
    Boolean(initialPoll) || (!initial && restoredDraft?.pollEnabled === true),
  );
  const fileInputRef = useRef<HTMLInputElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const closeContinueRef = useRef<HTMLButtonElement>(null);
  const [scheduledAt, setScheduledAt] = useState(() =>
    (initial?.position?.scheduledAt || (!initial ? restoredDraft?.scheduledAt : "") || "").slice(
      0,
      16,
    ),
  );
  const [closePromptOpen, setClosePromptOpen] = useState(false);
  const [hasLocalDraft, setHasLocalDraft] = useState(Boolean(restoredDraft));
  const [draftNote, setDraftNote] = useState(restoredDraft ? "임시 저장 복원됨" : "");
  const savedOnServerRef = useRef(false);
  const allowDraft = !initial || initial.status === "draft";
  const pollSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  );

  const currentDraft = useMemo<NewPostDraftInput>(
    () => ({
      title,
      body,
      authorName,
      color,
      sectionId: section ?? null,
      fieldValues,
      attachments,
      pollEnabled,
      poll,
      scheduledAt,
    }),
    [title, body, authorName, color, section, fieldValues, attachments, pollEnabled, poll, scheduledAt],
  );
  const [baseline, setBaseline] = useState(() => JSON.stringify(currentDraft));
  const currentSerialized = JSON.stringify(currentDraft);
  const dirty = !savedOnServerRef.current && currentSerialized !== baseline;

  useEffect(() => {
    if (initial || savedOnServerRef.current) return;
    if (!dirty) {
      // Typing and then returning to the blank baseline must not leave a
      // previously autosaved draft behind. A restored draft stays intact
      // while it still matches its own restore baseline.
      if (hasLocalDraft && !restoredDraft) {
        clearNewPostDraft(boardId);
        setHasLocalDraft(false);
        setDraftNote("");
      }
      return;
    }
    const timer = window.setTimeout(() => {
      const saved = saveNewPostDraft(boardId, currentDraft);
      setHasLocalDraft(saved);
      setDraftNote(saved ? "임시 저장됨" : "임시 저장 불가");
    }, 250);
    return () => window.clearTimeout(timer);
  }, [initial, dirty, hasLocalDraft, restoredDraft, boardId, currentDraft]);

  useEffect(() => {
    if (initial || !dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [initial, dirty]);

  useEffect(() => {
    if (!closePromptOpen) return;
    closeContinueRef.current?.focus();
  }, [closePromptOpen]);

  function requestClose() {
    if (dirty) {
      setClosePromptOpen(true);
      return;
    }
    onClose();
  }

  function clearLocalDraft() {
    clearNewPostDraft(boardId);
    setHasLocalDraft(false);
    setDraftNote("");
  }

  function resetToBlankDraft() {
    const blank: NewPostDraftInput = {
      title: "",
      body: "",
      authorName: defaultAuthorName || "",
      color: colors[0],
      sectionId: sectionId ?? null,
      fieldValues: initialFieldStrings(fieldDefs, undefined),
      attachments: [],
      pollEnabled: false,
      poll: defaultPoll(),
      scheduledAt: "",
    };
    setTitle("");
    setBody("");
    setAuthorName(defaultAuthorName || "");
    setColor(colors[0]);
    setSection(sectionId);
    setFieldValues(blank.fieldValues);
    setAttachments([]);
    setPollEnabled(false);
    setPoll(blank.poll);
    setScheduledAt("");
    setLinkUrl("");
    setLinkOpen(false);
    setBaseline(JSON.stringify(blank));
  }

  const { containerRef } = useModalChrome({
    onClose: requestClose,
    initialFocusRef: titleInputRef,
    // Pause Escape/trap while nested media viewer or close confirmation owns the keyboard.
    trapActive: previewIndex === null && !closePromptOpen,
  });

  function onPollDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setPoll((p) => {
      const oldIndex = p.options.findIndex((o) => o.id === active.id);
      const newIndex = p.options.findIndex((o) => o.id === over.id);
      if (oldIndex < 0 || newIndex < 0) return p;
      return { ...p, options: arrayMove(p.options, oldIndex, newIndex) };
    });
  }

  const files = useMemo(
    () =>
      attachments.filter(
        (a) => a.type !== "application/x-link-preview" && a.type !== POLL_ATTACHMENT_TYPE,
      ),
    [attachments],
  );
  const linkPreview = useMemo(
    () => attachments.find((a) => a.type === "application/x-link-preview"),
    [attachments],
  );
  const advancedHint = useMemo(() => {
    const active = [
      pollEnabled ? "투표" : "",
      sections.length && section
        ? sections.find((item) => item.id === section)?.title || ""
        : "",
    ].filter(Boolean);
    return active.length ? `선택: ${active.join(" · ")}` : "투표 · 섹션";
  }, [pollEnabled, section, sections]);

  async function onUploadFiles(list: FileList | File[]) {
    const selected = [...list];
    if (!selected.length) return;
    setUploading(true);
    setUploadError("");
    try {
      for (const raw of selected) {
        if (raw.size > 25 * 1024 * 1024) {
          throw new Error(`${raw.name || "파일"}: 최대 25MB`);
        }
        const file = await compressImageForUpload(raw);
        const uploaded = await api.uploadMedia(file, boardSlug);
        setAttachments((prev) => [
          ...prev,
          {
            key: uploaded.key,
            name: uploaded.name,
            type: uploaded.type || file.type || "application/octet-stream",
            size: uploaded.size,
            url: uploaded.url,
          },
        ]);
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "업로드 실패");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  const seedDoneRef = useRef(false);
  useEffect(() => {
    if (seedDoneRef.current || !seedFiles?.length) return;
    seedDoneRef.current = true;
    void onUploadFiles(seedFiles);
  }, [seedFiles]);

  function onPaste(e: ClipboardEvent) {
    const images = imageFilesFromPasteData(e.clipboardData);
    if (!images.length) return;
    e.preventDefault();
    void onUploadFiles(images);
  }

  async function fetchPreview(url?: string) {
    setAdvancedOpen(true);
    const target = (url || linkUrl || extractUrls(body)[0] || "").trim();
    if (!target) {
      setLinkError("URL을 입력하세요.");
      return;
    }
    if (!isHttpUrl(target)) {
      setLinkError("http:// 또는 https://로 시작하는 올바른 URL을 입력하세요.");
      return;
    }
    setLinkBusy(true);
    setLinkError("");
    setLinkOpen(true);
    try {
      const { preview } = await api.linkPreview(target);
      setLinkUrl(preview.url);
      setAttachments((prev) => [
        ...prev.filter((a) => a.type !== "application/x-link-preview"),
        linkAttachment(preview),
      ]);
      if (!title.trim() && isUsablePreviewTitle(preview.title, preview.url)) {
        setTitle(preview.title);
      }
    } catch (err) {
      setLinkError(err instanceof Error ? err.message : "미리보기 실패");
    } finally {
      setLinkBusy(false);
    }
  }

  function setFieldValue(id: string, value: string) {
    setFieldValues((prev) => ({ ...prev, [id]: value }));
  }

  async function submit(e?: FormEvent, asDraft = false) {
    e?.preventDefault();
    if (busy || uploading) return;
    setBusy(true);
    setSaveError("");
    setPollError("");
    setLinkError("");
    setFieldsError("");
    try {
      const missing = missingRequiredFields(fieldDefs, fieldValues);
      if (missing) {
        setFieldsError(missing);
        setBusy(false);
        return;
      }
      const manualLink = linkUrl.trim();
      if (manualLink && !isHttpUrl(manualLink)) {
        setLinkOpen(true);
        setLinkError("http:// 또는 https://로 시작하는 올바른 URL을 입력하세요.");
        setAdvancedOpen(true);
        setBusy(false);
        return;
      }
      if (pollEnabled && poll.options.some((option) => !option.label.trim())) {
        setPollError("빈 투표 선택지를 입력하거나 삭제하세요.");
        setAdvancedOpen(true);
        setBusy(false);
        return;
      }
      let nextAttachments = attachments.filter((a) => a.type !== POLL_ATTACHMENT_TYPE);
      if (!nextAttachments.some((a) => a.type === "application/x-link-preview")) {
        const found = extractUrls(body)[0] || linkUrl.trim();
        if (found) {
          try {
            const { preview } = await api.linkPreview(found);
            nextAttachments = [
              ...nextAttachments.filter((a) => a.type !== "application/x-link-preview"),
              linkAttachment(preview),
            ];
          } catch {
            // ignore auto-preview failures
          }
        }
      }
      if (pollEnabled) {
        const question = poll.question?.trim() ?? "";
        const cleaned: PollDefinition = {
          mode: poll.mode,
          options: poll.options
            .map((o) => ({ id: o.id, label: o.label.trim() }))
            .filter((o) => o.label),
          resultVisibility: poll.resultVisibility === "author_reveal" ? "author_reveal" : "after_vote",
          resultsVisible:
            poll.resultVisibility === "author_reveal" ? poll.resultsVisible === true : false,
          ...(question ? { question } : {}),
          ...(poll.closed === true ? { closed: true } : {}),
          ...(poll.mode === "quiz" ? { correctOptionId: poll.correctOptionId } : {}),
        };
        if (poll.mode === "quiz" && cleaned.options.length && !cleaned.correctOptionId) {
          cleaned.correctOptionId = cleaned.options[0]?.id;
        }
        const normalized = normalizePollDefinition(cleaned);
        if (!normalized) {
          setPollError("투표는 선택지 2~8개, 퀴즈는 정답이 필요합니다");
          setAdvancedOpen(true);
          setBusy(false);
          return;
        }
        nextAttachments = [...nextAttachments, pollAttachment(normalized)];
      }
      const fields = fieldsFromForm(fieldDefs, fieldValues);
      const when = scheduledAt.trim();
      const status: PostStatus =
        asDraft || (when && Date.parse(when) > Date.now()) ? "draft" : "published";
      const result = await onSave({
        title: title.trim(),
        body: body.trim(),
        color,
        authorName: normalizeAuthorName(authorName),
        sectionId: section,
        attachments: nextAttachments,
        fields,
        status,
        scheduledAt: when ? new Date(when).toISOString() : null,
      });
      if (result === false) {
        setSaveError("이름을 입력한 뒤 다시 시도해 주세요. 작성한 글은 그대로예요.");
      } else {
        // Server save is authoritative. Never resurrect a local copy later.
        savedOnServerRef.current = true;
        clearLocalDraft();
        setBaseline(
          JSON.stringify({
            ...currentDraft,
            attachments: nextAttachments,
            pollEnabled,
            poll,
            scheduledAt,
          }),
        );
      }
    } catch (err) {
      setSaveError(err instanceof Error && "status" in err && typeof err.status === "number" &&
        err.status >= 400 && err.status < 500 && err.message
        ? `${err.message} 작성한 글은 그대로예요.`
        : "글을 저장하지 못했어요. 작성한 글은 그대로예요. 연결 상태를 확인해 주세요.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop composer-backdrop" onClick={requestClose}>
      <form
        ref={containerRef as RefObject<HTMLFormElement>}
        className="panel modal composer-modal"
        role="dialog"
        aria-modal="true"
        aria-busy={busy || uploading}
        aria-label={initial ? "글 수정" : "글 쓰기"}
        noValidate
        onClick={(e) => e.stopPropagation()}
        onPaste={onPaste}
        onSubmit={(e) => void submit(e)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
            e.preventDefault();
            void submit();
          }
        }}
      >
        <header className="composer-head">
          <h2>{initial ? "글 수정" : "글 쓰기"}</h2>
          <span className="composer-head-hint" role={draftNote ? "status" : undefined}>
            {draftNote || "Ctrl/⌘ + Enter 게시"}
          </span>
        </header>
        <div className="composer-body form-stack">
        <div className="composer-write" style={{ background: color }}>
          <input
            ref={titleInputRef}
            className="composer-subject"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="제목"
            aria-label="제목"
          />
          <MentionField
            className="composer-copy"
            value={body}
            onChange={setBody}
            names={mentionNames}
            rows={3}
            minHeight={88}
            placeholder="내용을 입력하세요"
          />
        </div>
        <div
          className={`field composer-attachments${dragOver ? " is-dragging" : ""}`}
          onDragOver={(e) => { e.preventDefault(); if (!uploading) setDragOver(true); }}
          onDragLeave={(e) => {
            if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
            setDragOver(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            if (!uploading) void onUploadFiles(e.dataTransfer.files);
          }}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            hidden
            onChange={(e) => {
              if (e.target.files) void onUploadFiles(e.target.files);
            }}
          />
          <ComposerMediaTools
            boardSlug={boardSlug}
            disabled={uploading}
            onPickFile={() => fileInputRef.current?.click()}
            linkOpen={linkOpen}
            onToggleLink={() => {
              setLinkOpen(!linkOpen);
              if (!linkOpen) requestAnimationFrame(() => linkInputRef.current?.focus());
            }}
            onFile={(file) => void onUploadFiles([file])}
            onImported={(uploaded) =>
              setAttachments((prev) => [
                ...prev,
                {
                  key: uploaded.key,
                  name: uploaded.name,
                  type: uploaded.type || "application/octet-stream",
                  size: uploaded.size,
                  url: uploaded.url,
                },
              ])
            }
            onLink={(url) => { setLinkOpen(true); void fetchPreview(url); }}
          />
          {uploading ? <small role="status">파일을 올리는 중…</small> : null}
          <small className="composer-drop-help">파일을 끌어오거나 이미지를 붙여넣을 수 있어요 · 파일당 최대 25MB</small>
          {canUseAiCoach ? (
            <div className="ai-coach-box">
              <div className="ai-coach-head">
                <span className="ai-coach-title">AI 생각 힌트 코치 (대필 없음)</span>
                <button
                  type="button"
                  className="btn secondary"
                  disabled={coachBusy || (!title.trim() && !body.trim())}
                  onClick={async () => {
                    setCoachError(null);
                    setCoachResult(null);
                    setCoachBusy(true);
                    try {
                      const res = await api.aiStudentHint(boardSlug, {
                        title: title.trim(),
                        body: body.trim(),
                      });
                      setCoachResult({ draft: coachDraft, hint: res.hint });
                    } catch (err) {
                      setCoachError(
                        err instanceof Error ? err.message : "AI 힌트를 불러오지 못했습니다.",
                      );
                    } finally {
                      setCoachBusy(false);
                    }
                  }}
                >
                  {coachBusy ? "힌트 생각 중…" : coachHint ? "힌트 다시 받기" : "AI 힌트 받기"}
                </button>
              </div>
              {coachError ? <p className="ai-inline-error" role="alert">{coachError}</p> : null}
              {coachHint ? (
                <div className="ai-coach-result" role="status">
                  {coachHint.praise ? <p style={{ margin: 0 }}><strong>초안에서 잡은 실마리:</strong> {coachHint.praise}</p> : null}
                  <strong>다음 한 문장이 막힐 때</strong>
                  <ul className="ai-coach-questions">
                    {coachHint.questions.map((q, idx) => (
                      <li key={idx}>{q}</li>
                    ))}
                  </ul>
                  <p style={{ margin: 0, color: "var(--accent)", fontWeight: 600 }}>
                    한 걸음 팁: {coachHint.nextStep}
                  </p>
                </div>
              ) : (
                <small style={{ color: "var(--muted)" }}>
                  제목이나 내용을 한 줄 이상 적은 뒤 버튼을 누르면 생각을 넓히는 질문을 드려요.
                </small>
              )}
            </div>
          ) : null}
          {linkOpen ? (
        <div className="field" id="composer-link-panel">
          <label htmlFor="composer-link-url">링크 미리보기</label>
          <div className="field-row">
            <input
              ref={linkInputRef}
              id="composer-link-url"
              type="url"
              inputMode="url"
              aria-label="링크 미리보기 URL"
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder="https://example.com"
            />
            <button
              className="btn secondary"
              type="button"
              disabled={linkBusy}
              onClick={() => void fetchPreview()}
            >
              {linkBusy ? "…" : "가져오기"}
            </button>
          </div>
          {linkError ? (
            <small role="alert" style={{ color: "var(--accent-2)" }}>
              {linkError}
            </small>
          ) : null}
          {linkPreview?.preview ? (
            <div className="og-preview-edit soft-box">
              {linkPreview.preview.image ? (
                <SafeOgImage src={linkPreview.preview.image} />
              ) : null}
              <div>
                <strong>{linkCardTitle(linkPreview.preview.url, linkPreview.preview)}</strong>
                {linkPreview.preview.description &&
                !isFailedPreviewDescription(linkPreview.preview.description) ? (
                  <p>{linkPreview.preview.description}</p>
                ) : null}
                <small>{linkPreview.preview.siteName || urlHostname(linkPreview.preview.url)}</small>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() =>
                    setAttachments((prev) =>
                      prev.filter((a) => a.type !== "application/x-link-preview"),
                    )
                  }
                >
                  링크 카드 제거
                </button>
              </div>
            </div>
          ) : null}
        </div>
          ) : null}
          {uploadError ? (
            <small role="alert" style={{ color: "var(--accent-2)" }}>
              {uploadError}
            </small>
          ) : null}
          {files.length ? (
            <div className="composer-atts">
              {files.map((a, i) => (
                <div key={a.key} className="composer-att">
                  <button
                    type="button"
                    className="att-preview-btn"
                    onClick={() => setPreviewIndex(i)}
                    title="미리보기"
                  >
                    {isImage(a) ? (
                      <img src={mediaSrc(a)} alt={a.name} />
                    ) : (
                      <span className="vid">{fileIcon(a)}</span>
                    )}
                  </button>
                  <div className="att-meta">
                    <strong>{a.name}</strong>
                    <small>
                      {formatBytes(a.size) || a.type} · 클릭하여 확인
                    </small>
                  </div>
                  <button
                    type="button"
                    className="btn ghost"
                    onClick={() => setAttachments((prev) => prev.filter((x) => x.key !== a.key))}
                  >
                    제거
                  </button>
                </div>
              ))}
            </div>
          ) : null}
        </div>
        <div className="field composer-author-field">
          <label htmlFor="composer-author">작성자</label>
          <input
            id="composer-author"
            value={authorName}
            onChange={(e) => setAuthorName(e.target.value)}
            maxLength={AUTHOR_NAME_MAX}
            placeholder="익명"
            autoComplete="nickname"
          />
        </div>

        <ComposerCustomFields
          defs={fieldDefs}
          values={fieldValues}
          onChange={(id, v) => setFieldValue(id, v)}
          error={fieldsError}
        />

        <details
          className="composer-advanced"
          open={advancedOpen}
          onToggle={(e) => setAdvancedOpen(e.currentTarget.open)}
        >
          <summary>
            <span>세부 설정</span>
            <small>{advancedHint}</small>
          </summary>
          <div className="composer-advanced-body">
        <div className="field poll-composer">
          <label className="poll-toggle">
            <input
              type="checkbox"
              checked={pollEnabled}
              onChange={(e) => {
                setPollEnabled(e.target.checked);
                if (e.target.checked && poll.options.length < 2) setPoll(defaultPoll());
              }}
            />
            투표 추가
          </label>
          {pollEnabled ? (
            <div className="poll-editor soft-box">
              <div className="field">
                <label htmlFor="poll-question">질문</label>
                <input
                  id="poll-question"
                  value={poll.question ?? ""}
                  maxLength={200}
                  placeholder="선택 사항"
                  onChange={(e) =>
                    setPoll((prev) => ({ ...prev, question: e.target.value }))
                  }
                />
              </div>
              <div className="field">
                <label>유형</label>
                <select
                  aria-label="투표 유형"
                  value={poll.mode}
                  onChange={(e) => {
                    const mode = e.target.value as PollMode;
                    setPoll((prev) => ({
                      ...prev,
                      mode,
                      correctOptionId:
                        mode === "quiz"
                          ? prev.correctOptionId || prev.options[0]?.id
                          : undefined,
                    }));
                  }}
                >
                  <option value="single">단일 선택</option>
                  <option value="multi">복수 선택</option>
                  <option value="quiz">퀴즈 (정답)</option>
                </select>
              </div>
              <div className="field">
                <label>결과 공개</label>
                <select
                  aria-label="투표 결과 공개"
                  value={poll.resultVisibility === "author_reveal" ? "author_reveal" : "after_vote"}
                  onChange={(e) => {
                    const resultVisibility =
                      e.target.value === "author_reveal" ? "author_reveal" : "after_vote";
                    setPoll((prev) => ({
                      ...prev,
                      resultVisibility,
                      resultsVisible: resultVisibility === "author_reveal" ? prev.resultsVisible === true : false,
                    }));
                  }}
                >
                  <option value="after_vote">투표 후 바로 공개</option>
                  <option value="author_reveal">작성자가 공개하기 전까지 숨김</option>
                </select>
              </div>
              <DndContext
                sensors={pollSensors}
                collisionDetection={closestCenter}
                onDragEnd={onPollDragEnd}
              >
                <SortableContext
                  items={poll.options.map((o) => o.id)}
                  strategy={verticalListSortingStrategy}
                >
                  <div className="poll-opts">
                    {poll.options.map((opt, idx) => (
                      <SortablePollOpt
                        key={opt.id}
                        id={opt.id}
                        index={idx}
                        label={opt.label}
                        mode={poll.mode}
                        checked={poll.correctOptionId === opt.id}
                        canRemove={poll.options.length > 2}
                        onLabel={(label) =>
                          setPoll((p) => ({
                            ...p,
                            options: p.options.map((o) =>
                              o.id === opt.id ? { ...o, label } : o,
                            ),
                          }))
                        }
                        onCorrect={() =>
                          setPoll((p) => ({ ...p, correctOptionId: opt.id }))
                        }
                        onRemove={() =>
                          setPoll((p) => {
                            const options = p.options.filter((o) => o.id !== opt.id);
                            return {
                              ...p,
                              options,
                              correctOptionId:
                                p.correctOptionId === opt.id
                                  ? options[0]?.id
                                  : p.correctOptionId,
                            };
                          })
                        }
                      />
                    ))}
                  </div>
                </SortableContext>
              </DndContext>
              {poll.options.length < 8 ? (
                <button
                  type="button"
                  className="btn secondary"
                  onClick={() =>
                    setPoll((p) => ({
                      ...p,
                      options: [...p.options, { id: newOptionId(), label: "" }],
                    }))
                  }
                >
                  + 선택지
                </button>
              ) : null}
              {poll.mode === "quiz" ? (
                <small className="hint">라디오로 정답을 고르세요</small>
              ) : null}
              {poll.resultVisibility === "author_reveal" ? (
                <small className="hint">투표 결과는 포스트 작성자가 나중에 공개할 수 있습니다</small>
              ) : null}
              {pollError ? (
                <small role="alert" style={{ color: "var(--accent-2)" }}>
                  {pollError}
                </small>
              ) : null}
            </div>
          ) : null}
        </div>

        {sections.length > 0 ? (
          <div className="field">
            <label>섹션</label>
            <select
              aria-label="섹션"
              value={section || ""}
              onChange={(e) => setSection(e.target.value || null)}
            >
              <option value="">없음</option>
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          </div>
        ) : null}
          </div>
        </details>
        </div>
        {saveError ? <p className="composer-save-error" role="alert">{saveError}</p> : null}
        <div className="modal-actions composer-foot">
          <button className="btn secondary" type="button" onClick={requestClose}>
            취소
          </button>
          {!initial && hasLocalDraft ? (
            <button
              className="btn ghost composer-draft-discard"
              type="button"
              title="임시 저장을 지우고 빈 새 포스트로 시작"
              onClick={() => {
                clearLocalDraft();
                resetToBlankDraft();
              }}
            >
              임시 저장 삭제
            </button>
          ) : null}
          {allowDraft ? (
            <>
              <DateChip
                kind="datetime-local"
                value={scheduledAt}
                onChange={setScheduledAt}
                emptyLabel="예약"
                ariaLabel="예약 시각"
              />
              <button
                className="btn secondary"
                type="button"
                disabled={busy || uploading}
                onClick={() => void submit(undefined, true)}
              >
                초안
              </button>
            </>
          ) : null}
        <details className="composer-color">
          <summary aria-label="포스트 색상"><span style={{ background: color }} />색상</summary>
          <div className="swatch-box">
            {colors.map((c) => (
              <button
                key={c}
                type="button"
                className={`swatch ${color === c ? "on" : ""}`}
                onClick={() => setColor(c)}
                style={{ background: c }}
                aria-label={`포스트 색상 ${c}`}
                aria-pressed={color === c}
              />
            ))}
          </div>
        </details>
          <button className="btn" type="submit" disabled={busy || uploading}>
            {busy ? "저장 중…" : scheduledAt ? "예약" : initial && initial.status !== "draft" ? "저장" : "글 올리기"}
          </button>
        </div>
        {previewIndex != null ? (
          <MediaViewer
            items={files}
            index={previewIndex}
            onClose={() => setPreviewIndex(null)}
            onIndexChange={setPreviewIndex}
          />
        ) : null}
        {closePromptOpen ? (
          <div
            className="composer-close-guard"
            role="presentation"
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                setClosePromptOpen(false);
                return;
              }
              if (event.key !== "Tab") return;
              const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
              if (!buttons.length) return;
              const first = buttons[0];
              const last = buttons[buttons.length - 1];
              if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
              } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
              }
            }}
          >
            <div
              className="composer-close-dialog"
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="composer-close-title"
              aria-describedby="composer-close-description"
            >
              <h3 id="composer-close-title">작성 중인 새 포스트를 닫을까요?</h3>
              <p id="composer-close-description">
                임시 저장하고 닫으면 이 보드에서 다시 열 때 이어서 쓸 수 있습니다.
              </p>
              <div className="composer-close-actions">
                <button
                  ref={closeContinueRef}
                  className="btn secondary"
                  type="button"
                  onClick={() => setClosePromptOpen(false)}
                >
                  계속 작성
                </button>
                <button
                  className="btn"
                  type="button"
                  onClick={() => {
                    saveNewPostDraft(boardId, currentDraft);
                    setHasLocalDraft(true);
                    setClosePromptOpen(false);
                    onClose();
                  }}
                >
                  임시 저장하고 닫기
                </button>
                <button
                  className="btn ghost danger"
                  type="button"
                  onClick={() => {
                    clearLocalDraft();
                    setClosePromptOpen(false);
                    onClose();
                  }}
                >
                  버리고 닫기
                </button>
              </div>
            </div>
          </div>
        ) : null}
        <style>{`
          .composer-modal {
            width: min(540px, 100%);
            max-height: min(90vh, 720px);
            overflow: hidden;
            display: flex;
            flex-direction: column;
            gap: 0;
            padding: 0;
          }
          .composer-head {
            flex-shrink: 0;
            display: flex;
            align-items: center;
            gap: 0.75rem;
            padding: 0.85rem 1.15rem;
            border-bottom: 1px solid rgba(28, 25, 23, 0.08);
          }
          .composer-head h2 {
            margin: 0;
            font-family: var(--font);
            font-size: var(--text-xl);
            font-weight: 700;
            line-height: 1.25;
            letter-spacing: -0.02em;
          }
          .composer-head-hint {
            margin-left: auto;
            color: var(--muted);
            font-size: var(--text-xs);
            font-weight: 600;
            line-height: 1.2;
            white-space: nowrap;
          }
          .composer-close-guard {
            position: fixed;
            inset: 0;
            z-index: 80;
            display: grid;
            place-items: center;
            padding: 1rem;
            background: rgba(28, 25, 23, 0.42);
          }
          .composer-close-dialog {
            width: min(26rem, 100%);
            display: grid;
            gap: 0.75rem;
            padding: 1.1rem;
            border: 1px solid var(--border);
            border-radius: 16px;
            background: var(--surface);
            box-shadow: var(--shadow);
          }
          .composer-close-dialog h3 { margin: 0; font-size: var(--text-lg); line-height: 1.25; }
          .composer-close-dialog p { margin: 0; color: var(--muted); line-height: 1.5; font-size: var(--text-base); }
          .composer-close-actions { display: flex; flex-wrap: wrap; gap: 0.45rem; justify-content: flex-end; }
          .composer-close-actions .btn { min-height: var(--control-h); }
          .composer-draft-discard {
            min-height: var(--control-h);
            padding-inline: 0.8rem;
            font-size: var(--text-sm);
          }
          .composer-body {
            flex: 1;
            min-height: 0;
            overflow: auto;
            overscroll-behavior: contain;
            padding: 0.85rem 1.15rem 0.5rem;
          }
          .composer-attachments { border: 1px dashed transparent; border-radius: 10px; }
          .composer-attachments.is-dragging { border-color: var(--accent); background: var(--accent-soft); }
          .composer-drop-help { color: var(--muted); font-size: var(--text-xs); line-height: 1.35; }
          .composer-author-field { display: flex; flex-direction: row; align-items: center; flex-wrap: wrap; }
          .composer-author-field input { width: min(16rem, 100%); }
          .composer-color { position: relative; }
          .composer-color > summary {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 0.35rem;
            min-height: var(--control-h-sm);
            cursor: pointer;
            font-size: var(--text-sm);
            line-height: 1.2;
            white-space: nowrap;
            padding: 0 0.45rem;
            border-radius: 8px;
            color: var(--ink);
          }
          .composer-color > summary::-webkit-details-marker { display: none; }
          .composer-color > summary span {
            width: 1rem; height: 1rem; border: 1px solid var(--border-strong); border-radius: 50%;
          }
          .composer-color .swatch-box {
            position: absolute; bottom: calc(100% + 0.35rem); right: 0; z-index: 1;
            width: 8.7rem; padding: 0.4rem; background: var(--box); border-radius: 10px; box-shadow: var(--shadow);
          }
          .composer-advanced {
            flex-shrink: 0;
            border: 1px solid rgba(28, 25, 23, 0.1);
            border-radius: 12px;
            background: rgba(255, 255, 255, 0.58);
            overflow: hidden;
          }
          .composer-advanced > summary {
            display: flex;
            align-items: center;
            gap: 0.55rem;
            min-height: var(--control-h);
            padding: 0.65rem 0.8rem;
            cursor: pointer;
            list-style: none;
            font-size: var(--text-base);
            font-weight: 750;
            line-height: 1.2;
            color: var(--ink);
          }
          .composer-advanced > summary::-webkit-details-marker { display: none; }
          .composer-advanced > summary::after {
            content: "+";
            margin-left: auto;
            color: var(--accent);
            font-size: 1.1rem;
            line-height: 1;
          }
          .composer-advanced[open] > summary::after { content: "−"; }
          .composer-advanced > summary:focus-visible {
            outline: 2px solid var(--accent);
            outline-offset: -2px;
          }
          .composer-advanced > summary small {
            color: var(--muted);
            font-size: var(--text-xs);
            font-weight: 500;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
          }
          .composer-advanced-body {
            display: grid;
            gap: 1rem;
            padding: 0.1rem 0.8rem 0.9rem;
          }
          .composer-advanced:not([open]) > .composer-advanced-body {
            display: none;
          }
          .composer-write {
            border-radius: 14px;
            padding: 0.85rem 1rem 0.7rem;
            display: grid;
            gap: 0.15rem;
            border: 1px solid rgba(28, 25, 23, 0.08);
          }
          .composer-subject {
            border: 0;
            background: transparent;
            padding: 0.15rem 0 0.35rem;
            font-family: var(--font);
            font-size: var(--text-xl);
            font-weight: 700;
            letter-spacing: -0.03em;
            line-height: 1.3;
            outline: none;
            box-shadow: none;
            width: 100%;
            color: var(--ink);
          }
          .composer-subject::placeholder,
          .composer-copy textarea::placeholder {
            color: rgba(28, 25, 23, 0.38);
            font-weight: 500;
          }
          .composer-copy textarea {
            border: 0;
            background: transparent;
            box-shadow: none;
            border-radius: 0;
            padding: 0.2rem 0 0.4rem;
            min-height: 88px;
            resize: none;
            overflow: hidden;
            line-height: 1.55;
            font-size: var(--text-base);
            width: 100%;
            outline: none;
          }
          .composer-save-error {
            margin: 0;
            padding: 0.4rem 1rem;
            color: var(--accent-2);
            overflow-wrap: anywhere;
          }
          .composer-foot {
            flex-shrink: 0;
            margin-top: 0;
            padding: 0.55rem 1rem;
            background: linear-gradient(180deg, rgba(255, 254, 251, 0.92), #faf6ef);
            border-top: 1px solid rgba(28, 25, 23, 0.08);
          }
          .composer-foot.modal-actions {
            padding-top: 0.55rem;
          }
          .composer-foot .btn {
            min-width: auto;
            height: var(--control-h);
            min-height: var(--control-h);
            padding: 0.45rem 0.9rem;
            font-size: var(--text-base);
            font-weight: 650;
            line-height: 1.2;
            white-space: nowrap;
            box-shadow: none;
          }
          .composer-foot .btn:hover {
            transform: none;
            box-shadow: none;
          }
          .composer-foot .btn:not(:disabled):hover {
            filter: brightness(0.97);
          }
          .poll-toggle {
            display: flex;
            align-items: center;
            gap: 0.5rem;
            font-weight: 650;
            font-size: 0.92rem;
            color: var(--ink);
            line-height: 1.2;
          }
          .poll-toggle input {
            width: 1rem;
            height: 1rem;
            margin: 0;
            padding: 0;
            flex-shrink: 0;
          }
          .poll-editor { display: grid; gap: 0.65rem; margin-top: 0.35rem; }
          .poll-opts { display: grid; gap: 0.4rem; }
          .poll-opt-edit {
            display: grid;
            grid-template-columns: auto auto 1fr auto;
            gap: 0.4rem;
            align-items: center;
          }
          .poll-drag {
            width: 1.5rem;
            height: 1.5rem;
            padding: 0;
            border: none;
            background: transparent;
            color: var(--muted);
            cursor: grab;
            font-size: 1rem;
            line-height: 1;
            touch-action: none;
          }
          .poll-drag:active { cursor: grabbing; }
          .poll-idx {
            width: 1.1rem;
            text-align: center;
            font-size: 0.85rem;
            font-weight: 700;
            color: var(--muted);
          }
          .poll-editor .hint { color: var(--muted); }
          .og-preview-edit {
            display: grid;
            grid-template-columns: 1fr;
            gap: 0.65rem;
            margin-top: 0.15rem;
          }
          .og-preview-edit:has(img) {
            grid-template-columns: 88px 1fr;
          }
          .og-preview-edit img {
            width: 88px;
            height: 66px;
            object-fit: cover;
            border-radius: 10px;
            background: #eee;
          }
          .og-preview-edit strong { display: block; font-size: 0.92rem; }
          .og-preview-edit p {
            margin: 0.25rem 0;
            font-size: 0.8rem;
            color: var(--muted);
            display: -webkit-box;
            -webkit-line-clamp: 2;
            -webkit-box-orient: vertical;
            overflow: hidden;
          }
          .composer-custom-fields {
            display: grid;
            gap: 0.85rem;
          }
          .composer-atts { display: grid; gap: 0.45rem; margin-top: 0.5rem; }
          .composer-att {
            display: grid;
            grid-template-columns: 56px 1fr auto;
            gap: 0.55rem;
            align-items: center;
            padding: 0.45rem;
            border: 1px solid var(--border);
            border-radius: 12px;
            background: var(--box);
          }
          .att-preview-btn {
            border: none;
            padding: 0;
            background: #f0ebe3;
            border-radius: 10px;
            width: 56px;
            height: 56px;
            overflow: hidden;
            cursor: pointer;
          }
          .att-preview-btn img { width: 100%; height: 100%; object-fit: cover; }
          .att-preview-btn .vid {
            display: grid;
            place-items: center;
            height: 100%;
            font-size: 1.4rem;
          }
          .att-meta strong {
            display: block;
            font-size: 0.85rem;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
          }
          .att-meta small { color: var(--muted); font-size: 0.75rem; }
          @media (max-width: 520px) {
            .composer-backdrop {
              place-items: end center;
              padding: 0;
            }
            .composer-modal {
              width: 100%;
              max-height: min(94dvh, 94vh);
              border-radius: 20px 20px 0 0;
              border-bottom: 0;
              animation: composer-sheet-up 0.22s ease-out;
            }
            .composer-head {
              position: relative;
              justify-content: center;
              padding: 0.95rem 1rem 0.75rem;
            }
            .composer-head::before {
              content: "";
              position: absolute;
              top: 0.35rem;
              left: 50%;
              width: 2.25rem;
              height: 0.25rem;
              border-radius: 999px;
              background: rgba(28, 25, 23, 0.18);
              transform: translateX(-50%);
            }
            .composer-head h2 { font-size: var(--text-lg); }
            .composer-head-hint { display: none; }
            .composer-body { padding: 0.75rem 0.9rem 0.5rem; }
            .composer-foot {
              display: grid;
              grid-template-columns: repeat(2, minmax(0, 1fr));
              align-items: center;
              gap: 0.45rem;
              padding: 0.65rem 0.9rem calc(0.65rem + env(safe-area-inset-bottom, 0px));
            }
            .composer-foot .btn {
              width: 100%;
              height: var(--control-h);
              min-height: var(--control-h);
              justify-content: center;
            }
            .composer-foot .date-chip {
              width: 100%;
              height: var(--control-h-sm);
              min-height: var(--control-h-sm);
              justify-content: center;
            }
            .og-preview-edit { grid-template-columns: 1fr; }
          }
          @keyframes composer-sheet-up {
            from { opacity: 0; transform: translateY(24px); }
            to { opacity: 1; transform: translateY(0); }
          }
        `}</style>
      </form>
    </div>
  );
}
