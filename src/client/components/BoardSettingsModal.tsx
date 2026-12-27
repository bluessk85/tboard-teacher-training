import { FormEvent, useRef, useState, type RefObject } from "react";
import type {
  Board,
  BoardFormat,
  CardSize,
  CustomFieldDef,
  BoardFont,
  GuestRole,
  ReactionStyle,
  ReactionsMode,
  Visibility,
  TableColumnId,
} from "@shared/types";
import {
  BOARD_BACKGROUNDS,
  BOARD_THEMES,
  DEFAULT_TABLE_COLUMNS,
  isWallpaperImage,
} from "@shared/types";
import { boardTemplateHint } from "@shared/boardTemplates";
import {
  asGuestRole,
  asVisibility,
  formatForbidsSections,
  formatRequiresSections,
  parseReactionsMode,
} from "@shared/boardAccess";
import { isCommentsEnabled, parseReactionStyle } from "@shared/engagement";
import { api } from "../lib/api";
import { compressImageForUpload } from "../lib/compressImage";
import { useModalChrome } from "../lib/useModalChrome";
import {
  CustomFieldsEditor,
  initialCustomFields,
  prepareCustomFieldsForSave,
} from "./CustomFieldsEditor";

type Props = {
  board: Board;
  formats: { id: BoardFormat; label: string }[];
  contentPacks?: { id: string; label: string; hint: string }[];
  onApplyContentPack?: (packId: string) => Promise<void>;
  onClose: () => void;
  onSave: (patch: Record<string, unknown>) => Promise<void>;
};

export function BoardSettingsModal({
  board,
  formats,
  contentPacks = [],
  onApplyContentPack,
  onClose,
  onSave,
}: Props) {
  const [title, setTitle] = useState(board.title);
  const [description, setDescription] = useState(board.description);
  const [format, setFormat] = useState<BoardFormat>(board.format);
  const [visibility, setVisibility] = useState<Visibility>(asVisibility(board.visibility));
  const [guestRole, setGuestRole] = useState<GuestRole>(asGuestRole(board.guestRole));
  const [guestPassword, setGuestPassword] = useState("");
  const [wallpaper, setWallpaper] = useState(board.wallpaper);
  const [sectionsEnabled, setSectionsEnabled] = useState(
    board.settings.sectionsEnabled ?? formatRequiresSections(board.format),
  );
  const [requireApproval, setRequireApproval] = useState(!!board.settings.requireApproval);
  const [requireAuthorName, setRequireAuthorName] = useState(!!board.settings.requireAuthorName);
  const [frozen, setFrozen] = useState(!!board.settings.frozen);
  const [attribution, setAttribution] = useState(board.settings.attribution !== false);
  const [requireDisplayName, setRequireDisplayName] = useState(
    board.settings.requireDisplayName === true || board.settings.requireAuthorName === true,
  );
  const [commentsEnabled, setCommentsEnabled] = useState(isCommentsEnabled(board.settings));
  const [reactionStyle, setReactionStyle] = useState<ReactionStyle>(
    parseReactionStyle(board.settings.reactionStyle),
  );
  const [reactionsMode, setReactionsMode] = useState<ReactionsMode>(
    parseReactionsMode(board.settings.reactionsMode),
  );
  const [showTimestamps, setShowTimestamps] = useState(board.settings.showTimestamps === true);
  const [aiCoachEnabled, setAiCoachEnabled] = useState(board.settings.aiCoachEnabled !== false);
  const [mapClusterPins, setMapClusterPins] = useState(!!board.settings.mapClusterPins);
  const [mapShowRoute, setMapShowRoute] = useState(!!board.settings.mapShowRoute);
  const [sortBy, setSortBy] = useState(board.settings.sortBy || "newest");
  const [cardSize, setCardSize] = useState<CardSize>(board.settings.cardSize || "m");
  const [font, setFont] = useState<BoardFont>(board.settings.font || "sans");
  const [tableColumns, setTableColumns] = useState<readonly TableColumnId[]>(
    (board.settings.tableColumns as readonly TableColumnId[] | undefined) ||
      [...DEFAULT_TABLE_COLUMNS],
  );
  const [customFields, setCustomFields] = useState<CustomFieldDef[]>(() =>
    initialCustomFields(board.settings.customFields),
  );
  const [fieldsError, setFieldsError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [packBusy, setPackBusy] = useState<string | null>(null);
  const [packError, setPackError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const { containerRef } = useModalChrome({
    onClose,
    initialFocusRef: titleInputRef,
  });

  async function uploadWallpaper(file: File) {
    setUploadError(null);
    setUploading(true);
    try {
      const compressed = await compressImageForUpload(file);
      const up = await api.uploadMedia(compressed, board.slug);
      setWallpaper(up.url);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "업로드에 실패했습니다");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  function onPickFiles(list: FileList | null) {
    const file = list?.[0];
    if (file) void uploadWallpaper(file);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const prepared = prepareCustomFieldsForSave(customFields);
    if (!prepared.ok) {
      setFieldsError(prepared.error);
      return;
    }
    setFieldsError(null);
    setBusy(true);
    try {
      await onSave({
        title,
        description,
        format,
        visibility,
        guestRole,
        wallpaper,
        guestPassword: guestPassword || (visibility === "password" ? undefined : null),
        settings: {
          ...board.settings,
          sectionsEnabled: formatRequiresSections(format)
            ? true
            : formatForbidsSections(format)
              ? false
              : sectionsEnabled,
          requireApproval,
          requireAuthorName,
          frozen,
          attribution,
          requireDisplayName,
          commentsEnabled,
          reactionStyle,
          reactionsMode,
          showTimestamps,
          aiCoachEnabled,
          mapClusterPins: format === "map" ? mapClusterPins : board.settings.mapClusterPins,
          mapShowRoute: format === "map" ? mapShowRoute : board.settings.mapShowRoute,
          sortBy,
          cardSize,
          font,
          tableColumns: format === "table" ? tableColumns : board.settings.tableColumns,
          customFields: prepared.defs,
        },
      });
    } finally {
      setBusy(false);
    }
  }


  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form
        ref={containerRef as RefObject<HTMLFormElement>}
        className="panel modal board-settings"
        role="dialog"
        aria-modal="true"
        aria-label="보드 설정"
        onClick={(e) => e.stopPropagation()}
        onSubmit={submit}
      >
        <header className="bs-head">
          <h2>보드 설정</h2>
          <div className="bs-head-actions">
            <button className="btn secondary" type="button" onClick={onClose}>
              취소
            </button>
            <button className="btn" type="submit" disabled={busy || uploading}>
              저장
            </button>
          </div>
        </header>

        <div className="bs-body">
          <div className="bs-grid">
            <div className="field bs-title">
              <label>제목</label>
              <input
                ref={titleInputRef}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
            <div className="field">
              <label>포맷</label>
              <select
                value={format}
                onChange={(e) => {
                  const next = e.target.value as BoardFormat;
                  setFormat(next);
                  if (next === "columns") setSectionsEnabled(true);
                  if (next === "wall" || next === "sandbox") setSectionsEnabled(false);
                }}
              >
                {formats.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
              <small style={{ color: "var(--muted)", lineHeight: 1.4 }}>{boardTemplateHint(format)}</small>
            </div>
            <div className="field">
              <label>정렬</label>
              <select
                value={sortBy}
                onChange={(e) =>
                  setSortBy(e.target.value as "newest" | "oldest" | "score" | "manual")
                }
              >
                <option value="manual">수동(드래그)</option>
                <option value="newest">최신순</option>
                <option value="oldest">오래된순</option>
                <option value="score">반응순</option>
              </select>
            </div>

            <div className="field bs-span-all">
              <label>설명</label>
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="선택 사항"
              />
            </div>

            {contentPacks.length > 0 && onApplyContentPack ? (
              <div className="field bs-span-all bs-packs">
                <label>수업 시작 콘텐츠</label>
                <p className="bs-pack-hint">빈 보드에만 적용됩니다. 만들기 화면에서는 시드하지 않습니다.</p>
                <div className="bs-pack-list">
                  {contentPacks.map((pack) => (
                    <button
                      key={pack.id}
                      type="button"
                      className="btn secondary bs-pack-btn"
                      disabled={busy || uploading || packBusy !== null}
                      onClick={() => {
                        setPackError(null);
                        setPackBusy(pack.id);
                        void onApplyContentPack(pack.id)
                          .then(() => onClose())
                          .catch((err) => {
                            setPackError(err instanceof Error ? err.message : "적용에 실패했습니다");
                          })
                          .finally(() => setPackBusy(null));
                      }}
                    >
                      <strong>{pack.label}</strong>
                      <span>{packBusy === pack.id ? "적용 중…" : pack.hint}</span>
                    </button>
                  ))}
                </div>
                {packError ? <p className="error">{packError}</p> : null}
              </div>
            ) : null}

            <div className="field">
              <label>공개 범위</label>
              <select
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as Visibility)}
              >
                <option value="public">공개 링크</option>
                <option value="password">비밀번호</option>
                <option value="private">비공개</option>
              </select>
              <p className="hint">
                {visibility === "private"
                  ? "주소만으로는 못 봅니다. 공유 버튼을 눌러 만든 링크를 받은 사람은 볼 수 있습니다."
                  : visibility === "password"
                    ? "링크를 연 뒤 비밀번호를 입력해야 합니다."
                    : "보드 주소만 있으면 게스트 권한으로 열립니다."}
              </p>
            </div>
            <div className="field">
              <label>게스트 권한</label>
              <select
                value={guestRole}
                onChange={(e) => setGuestRole(e.target.value as GuestRole)}
              >
                <option value="reader">읽기</option>
                <option value="commenter">댓글</option>
                <option value="writer">쓰기</option>
                <option value="moderator">승인 필요</option>
              </select>
            </div>
            {visibility === "password" ? (
              <div className="field">
                <label>비밀번호 {board.hasGuestPassword ? "(변경 시)" : ""}</label>
                <input
                  type="password"
                  value={guestPassword}
                  onChange={(e) => setGuestPassword(e.target.value)}
                />
              </div>
            ) : (
              <div className="field bs-spacer" aria-hidden />
            )}

            <div className="bs-checks bs-span-all">
              <label className="bs-check">
                <input
                  type="checkbox"
                  checked={
                    formatRequiresSections(format)
                      ? true
                      : formatForbidsSections(format)
                        ? false
                        : sectionsEnabled
                  }
                  disabled={formatRequiresSections(format) || formatForbidsSections(format)}
                  onChange={(e) => setSectionsEnabled(e.target.checked)}
                />
                <span>
                  섹션
                  {formatForbidsSections(format)
                    ? " 없음"
                    : formatRequiresSections(format)
                      ? " 고정"
                      : ""}
                </span>
              </label>
              <label className="bs-check">
                <input
                  type="checkbox"
                  checked={requireApproval}
                  onChange={(e) => setRequireApproval(e.target.checked)}
                />
                <span>승인</span>
              </label>
              <label className="bs-check" title="게스트 글쓰기·댓글·반응·투표를 막습니다. 소유자는 계속 편집할 수 있습니다.">
                <input
                  type="checkbox"
                  checked={frozen}
                  onChange={(e) => setFrozen(e.target.checked)}
                />
                <span>동결</span>
              </label>
              <label className="bs-check">
                <input
                  type="checkbox"
                  checked={attribution}
                  onChange={(e) => setAttribution(e.target.checked)}
                />
                <span>작성자</span>
              </label>
              <label
                className="bs-check"
                title="비어 있거나 ‘익명’이면 글·댓글을 올릴 수 없습니다."
              >
                <input
                  type="checkbox"
                  checked={requireDisplayName || requireAuthorName}
                  onChange={(e) => {
                    const on = e.target.checked;
                    setRequireDisplayName(on);
                    setRequireAuthorName(on);
                  }}
                />
                <span>이름 필수</span>
              </label>
              <label
                className="bs-check"
                title="끄면 소유자 포함 모두가 새 댓글을 달 수 없습니다. 기존 댓글은 남습니다."
              >
                <input
                  type="checkbox"
                  checked={commentsEnabled}
                  onChange={(e) => setCommentsEnabled(e.target.checked)}
                />
                <span>댓글</span>
              </label>
              <label className="bs-check" title="포스트에 작성 시각을 표시합니다.">
                <input
                  type="checkbox"
                  checked={showTimestamps}
                  onChange={(e) => setShowTimestamps(e.target.checked)}
                />
                <span>작성 시각</span>
              </label>
              <label
                className="bs-check"
                title="TBoard 비밀번호로 로그인한 사용자에게 글쓰기 창 AI 힌트 코치를 표시합니다."
              >
                <input
                  type="checkbox"
                  checked={aiCoachEnabled}
                  onChange={(e) => setAiCoachEnabled(e.target.checked)}
                />
                <span>AI 힌트 코치</span>
              </label>
              {format === "map" ? (
                <>
                  <label className="bs-check">
                    <input
                      type="checkbox"
                      checked={mapClusterPins}
                      onChange={(e) => setMapClusterPins(e.target.checked)}
                    />
                    <span>핀 묶기</span>
                  </label>
                  <label className="bs-check">
                    <input
                      type="checkbox"
                      checked={mapShowRoute}
                      onChange={(e) => setMapShowRoute(e.target.checked)}
                    />
                    <span>이동 경로</span>
                  </label>
                </>
              ) : null}
            </div>

            <div className="field">
              <label>카드 크기</label>
              <select value={cardSize} onChange={(e) => setCardSize(e.target.value as CardSize)}>
                <option value="s">작게</option>
                <option value="m">보통</option>
                <option value="l">크게</option>
              </select>
            </div>
            <div className="field">
              <label>글꼴</label>
              <select value={font} onChange={(e) => setFont(e.target.value as BoardFont)}>
                <option value="sans">고딕</option>
                <option value="serif">명조</option>
                <option value="rounded">둥근고딕</option>
              </select>
            </div>
            <div className="field">
              <label>반응 스타일</label>
              <select
                value={reactionStyle}
                onChange={(e) => setReactionStyle(parseReactionStyle(e.target.value))}
              >
                <option value="emoji">이모지</option>
                <option value="like">좋아요</option>
                <option value="star">별</option>
                <option value="vote">추천</option>
                <option value="off">끄기</option>
              </select>
            </div>
            <div className="field">
              <label>반응 모드</label>
              <select
                value={reactionsMode}
                onChange={(e) => setReactionsMode(parseReactionsMode(e.target.value))}
              >
                <option value="all">전체</option>
                <option value="heart">하트</option>
                <option value="thumb">따봉</option>
                <option value="off">끔</option>
              </select>
            </div>

            {format === "table" ? (
              <div className="field bs-span-all" style={{ marginTop: "0.75rem" }}>
                <label>표시 열</label>
                <div className="bs-checks bs-span-all" style={{ marginTop: "0.25rem" }}>
                  {(
                    [
                      ["title", "제목"],
                      ["body", "본문"],
                      ["author", "작성자"],
                      ["reactions", "반응"],
                      ["status", "상태"],
                      ["createdAt", "작성일"],
                      ["attachments", "첨부"],
                      ["poll", "투표"],
                      ["comments", "댓글 수"],
                      ["actions", "액션"],
                    ] as const
                  ).map(([id, label]) => {
                    const checked = tableColumns.includes(id);
                    return (
                      <label key={id} className="bs-check">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const nextOn = e.target.checked;
                            setTableColumns((prev) => {
                              const next = new Set(prev);
                              if (nextOn) next.add(id);
                              else next.delete(id);
                              return [...next.values()];
                            });
                          }}
                        />
                        <span>{label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ) : null}

            <CustomFieldsEditor
              value={customFields}
              onChange={setCustomFields}
              error={fieldsError}
              onClearError={() => setFieldsError(null)}
            />

            <div className="field bs-span-all bs-bg">
              <div className="bs-bg-row">
                <label>배경</label>
                {wallpaper ? (
                  <button
                    type="button"
                    className="btn ghost bs-clear"
                    onClick={() => setWallpaper("")}
                  >
                    제거
                  </button>
                ) : null}
              </div>
              <div className="bs-theme-palette" role="listbox" aria-label="테마 배경">
                {BOARD_THEMES.map((theme) => {
                  const on = wallpaper === theme.value;
                  return (
                    <button
                      key={theme.id}
                      type="button"
                      role="option"
                      className={`bs-theme-chip ${on ? "on" : ""}`}
                      aria-selected={on}
                      onClick={() => setWallpaper(theme.value)}
                    >
                      <span
                        className="bs-theme-swatch"
                        aria-hidden="true"
                        style={{
                          backgroundColor: theme.backgroundColor,
                          backgroundImage: theme.backgroundImage,
                          ...(theme.backgroundSize
                            ? { backgroundSize: theme.backgroundSize }
                            : {}),
                        }}
                      />
                      <span>{theme.label}</span>
                    </button>
                  );
                })}
              </div>
              <div className="bs-bg-line">
                <div className="bg-palette" role="listbox" aria-label="배경 색상">
                  {BOARD_BACKGROUNDS.map((bg) => {
                    const on = wallpaper === bg.value;
                    return (
                      <button
                        key={bg.id}
                        type="button"
                        role="option"
                        className={`bg-swatch ${on ? "on" : ""}`}
                        title={bg.label}
                        aria-label={bg.label}
                        aria-selected={on}
                        style={{ background: bg.value }}
                        onClick={() => setWallpaper(bg.value)}
                      />
                    );
                  })}
                  <label className="bg-swatch bg-custom" title="직접 고르기">
                    <input
                      type="color"
                      value={
                        wallpaper.startsWith("#") && wallpaper.length === 7
                          ? wallpaper
                          : "#f3efe6"
                      }
                      onChange={(e) => setWallpaper(e.target.value)}
                      aria-label="직접 고르기"
                    />
                    <span>+</span>
                  </label>
                  <button
                    type="button"
                    className={`bs-img-btn ${dragOver ? "over" : ""} ${uploading ? "busy" : ""} ${isWallpaperImage(wallpaper) ? "has-img" : ""}`}
                    disabled={uploading}
                    onDragEnter={(e) => {
                      e.preventDefault();
                      setDragOver(true);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOver(true);
                    }}
                    onDragLeave={(e) => {
                      if (e.currentTarget.contains(e.relatedTarget as Node)) return;
                      setDragOver(false);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragOver(false);
                      onPickFiles(e.dataTransfer.files);
                    }}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {isWallpaperImage(wallpaper) ? (
                      <img src={wallpaper} alt="" className="bs-img-thumb" />
                    ) : null}
                    <span>
                      {uploading
                        ? "업로드…"
                        : isWallpaperImage(wallpaper)
                          ? "이미지 변경"
                          : "이미지"}
                    </span>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      hidden
                      onChange={(e) => onPickFiles(e.target.files)}
                    />
                  </button>
                </div>
              </div>
              {uploadError ? (
                <small style={{ color: "var(--accent-2)" }}>{uploadError}</small>
              ) : null}
            </div>
          </div>
        </div>
      </form>
    </div>
  );
}
