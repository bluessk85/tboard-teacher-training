import {
  FormEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { Link, useNavigate } from "react-router-dom";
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
  horizontalListSortingStrategy,
  rectSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { Board, BoardFormat, Shelf } from "@shared/types";
import { asVisibility } from "@shared/boardAccess";
import { BOARD_FORMATS, boardFormatLabel, dashboardCover, visibilityLabel } from "@shared/types";
import { boardTemplateHint } from "@shared/boardTemplates";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useConfirm } from "../lib/confirm";
import { usePrompt } from "../lib/prompt";
import { BoardSettingsModal } from "../components/BoardSettingsModal";
import { BoardTemplatePicker, CreateBoardModal } from "../components/CreateBoardModal";
import { FormatThumb } from "../components/FormatThumb";
import { McpConnectModal } from "../components/McpConnectModal";
import { OverflowMenu, type OverflowMenuItem } from "../components/OverflowMenu";
import { Icon } from "../components/Icon";

type TabId = "all" | "favorites" | string;

function dashboardTabIds(shelves: readonly Shelf[]): readonly TabId[] {
  return ["all", "favorites", "hidden", ...shelves.map((s) => s.id)];
}

function tabIndexForKey(key: string, currentIndex: number, count: number): number | null {
  if (count === 0) return null;
  switch (key) {
    case "ArrowRight":
      return currentIndex < 0 ? 0 : (currentIndex + 1) % count;
    case "ArrowLeft":
      return currentIndex < 0 ? count - 1 : (currentIndex - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

function SortableShelfTab({
  shelf,
  active,
  tabIndex,
  buttonRef,
  onSelect,
  onRename,
  onDelete,
}: {
  shelf: Shelf;
  active: boolean;
  tabIndex: number;
  buttonRef: (el: HTMLButtonElement | null) => void;
  onSelect: () => void;
  onRename: () => void;
  onDelete: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: shelf.id,
  });
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.85 : 1,
    zIndex: isDragging ? 5 : undefined,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`dash-tab-wrap${active ? " active" : ""}${isDragging ? " dragging" : ""}`}
    >
      <button
        ref={buttonRef}
        type="button"
        className={`dash-tab shelf-tab${active ? " active" : ""}`}
        title="드래그하여 선반 순서 변경"
        aria-selected={active}
        aria-controls="dashboard-board-panel"
        data-tab={shelf.id}
        onClick={onSelect}
        {...attributes}
        {...listeners}
        id={`dash-tab-${shelf.id}`}
        role="tab"
        tabIndex={tabIndex}
      >
        {shelf.title}
      </button>
      {active ? (
        <OverflowMenu
          label="선반 메뉴"
          items={[
            { label: "이름 변경", onClick: onRename },
            { label: "선반 삭제", onClick: onDelete, danger: true },
          ]}
        />
      ) : null}
    </div>
  );
}

function SortableBoardCard({
  board,
  index,
  shelves,
  draggable,
  onEdit,
  onClone,
  onDelete,
  onOpen,
  onToggleBookmark,
  onToggleHidden,
  hidden,
  onToggleShelf,
}: {
  board: Board;
  index: number;
  shelves: Shelf[];
  draggable: boolean;
  onEdit: () => void;
  onClone: () => void;
  onDelete: () => void;
  onOpen: () => void;
  onToggleBookmark: () => void;
  onToggleHidden: () => void;
  hidden: boolean;
  onToggleShelf: (shelfId: string, inShelf: boolean) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: board.id,
    disabled: !draggable,
  });
  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.85 : 1,
    zIndex: isDragging ? 5 : undefined,
    animationDelay: `${index * 40}ms`,
  };

  const menuItems: OverflowMenuItem[] = [
    { label: "열기", onClick: onOpen },
    { label: "설정", onClick: onEdit },
    { label: "복제", onClick: onClone },
    { label: hidden ? "숨기기 해제" : "내 목록에서 숨기기", onClick: onToggleHidden },
    ...shelves.map((shelf) => {
      const inShelf = shelf.boardIds.includes(board.id);
      return {
        label: inShelf ? `「${shelf.title}」에서 제거` : `「${shelf.title}」에 추가`,
        onClick: () => onToggleShelf(shelf.id, inShelf),
      };
    }),
    { label: "삭제", onClick: onDelete, danger: true },
  ];

  const cover = dashboardCover(board);
  const coverStyle: React.CSSProperties = cover.image
    ? { backgroundImage: `url(${cover.image})`, backgroundColor: cover.color }
    : cover.theme
      ? {
          backgroundColor: cover.theme.backgroundColor,
          backgroundImage: cover.theme.backgroundImage,
          ...(cover.theme.backgroundSize
            ? { backgroundSize: cover.theme.backgroundSize }
            : {}),
        }
      : { background: cover.color };
  const desc = board.description.trim();
  const updated = new Date(board.updatedAt).toLocaleDateString("ko-KR", {
    month: "short",
    day: "numeric",
  });

  return (
    <article ref={setNodeRef} style={style} className="board-card rise">
      <Link
        to={`/b/${encodeURIComponent(board.slug)}`}
        aria-label={`${board.title} 보드 열기`}
        className={`card-cover${cover.image ? " has-photo" : ""}`}
        style={coverStyle}
      >
        {cover.image ? null : <FormatThumb format={board.format} />}
        <span className="format">{board.settings.nativeWhiteboard ? "화이트보드" : boardFormatLabel(board.format)}</span>
      </Link>
      <div className={`card-tools${board.bookmarked ? " starred" : ""}`}>
        {draggable ? (
          <button
            type="button"
            className="drag-handle"
            title="드래그하여 순서 변경"
            aria-label={`${board.title} 순서 변경`}
            {...attributes}
            {...listeners}
          >
            <Icon name="grip" size={14} />
          </button>
        ) : null}
        <button
          type="button"
          className={`star-btn${board.bookmarked ? " on" : ""}`}
          title={board.bookmarked ? "즐겨찾기 해제" : "즐겨찾기"}
          aria-label={board.bookmarked ? "즐겨찾기 해제" : "즐겨찾기"}
          aria-pressed={board.bookmarked}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onToggleBookmark();
          }}
        >
          {board.bookmarked ? <Icon name="starFill" size={15} /> : <Icon name="star" size={15} />}
        </button>
        <OverflowMenu label="보드 메뉴" items={menuItems} />
      </div>
      <Link to={`/b/${encodeURIComponent(board.slug)}`} className="card-main">
        <h2>{board.title}</h2>
        {desc ? <p>{desc}</p> : null}
        <small>
          {hidden ? "목록에서 숨김 · " : ""}{visibilityLabel(asVisibility(board.visibility))} · {updated}
        </small>
      </Link>
      {hidden ? <button type="button" className="board-restore-btn" onClick={onToggleHidden}>숨기기 해제</button> : null}
    </article>
  );
}


export function DashboardPage() {
  const { logout } = useAuth();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const prompt = usePrompt();
  const [boards, setBoards] = useState<Board[]>([]);
  const [shelves, setShelves] = useState<Shelf[]>([]);
  const [hiddenBoardIds, setHiddenBoardIds] = useState<Set<string>>(new Set());
  const hidePending = useRef(new Set<string>());
  const [hideNotice, setHideNotice] = useState("");
  const [tab, setTab] = useState<TabId>("all");
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");
  const createPending = useRef(false);
  const [showMcp, setShowMcp] = useState(false);
  const [editing, setEditing] = useState<Board | null>(null);
  const [title, setTitle] = useState("");
  const [nativeCreating, setNativeCreating] = useState(false);
  const [format, setFormat] = useState<BoardFormat>("wall");
  /** null = blank board (no gallery seed). */
  const [starterId, setStarterId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [cloningId, setCloningId] = useState<string | null>(null);

  async function createWhiteboard() {
    if(nativeCreating)return;
    const next=await prompt({title:"새 화이트보드",label:"화이트보드 이름 (비공개로 생성, 편집 공유 링크로 초대)",defaultValue:"새 화이트보드"});
    if(!next?.trim())return;
    setNativeCreating(true);
    try{const {board}=await api.createBoard({title:next.trim(),nativeWhiteboard:true});navigate(`/b/${encodeURIComponent(board.slug)}`);}
    catch(e){setError(e instanceof Error?e.message:"화이트보드를 만들지 못했습니다.");}
    finally{setNativeCreating(false);}
  }
  useEffect(()=>{
    if(new URLSearchParams(location.search).get("create")==="whiteboard"){
      window.history.replaceState(null,"",location.pathname);
      void createWhiteboard();
    }
  },[]);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const activeShelf = tab !== "all" && tab !== "favorites" && tab !== "hidden" ? shelves.find((s) => s.id === tab) : null;
  const currentTabLabel =
    tab === "all" ? "전체 보드" : tab === "favorites" ? "즐겨찾기" : tab === "hidden" ? "숨긴 보드" : (activeShelf?.title ?? "선반");
  const canReorder = tab === "all" && !search.trim();
  const pendingTabFocusRef = useRef<TabId | null>(null);
  const tabButtonRefs = useRef(new Map<TabId, HTMLButtonElement>());
  const tabIds = useMemo(() => dashboardTabIds(shelves), [shelves]);

  function bindTabButton(id: TabId) {
    return (node: HTMLButtonElement | null) => {
      if (node) tabButtonRefs.current.set(id, node);
      else tabButtonRefs.current.delete(id);
    };
  }

  function focusTabButton(id: TabId) {
    tabButtonRefs.current.get(id)?.focus();
  }

  useLayoutEffect(() => {
    const id = pendingTabFocusRef.current;
    if (id === null || id !== tab) return;
    pendingTabFocusRef.current = null;
    focusTabButton(id);
  }, [tab]);

  function onTabListKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (!(e.target instanceof HTMLElement) || e.target.getAttribute("role") !== "tab") return;
    const nextIndex = tabIndexForKey(e.key, tabIds.indexOf(tab), tabIds.length);
    if (nextIndex === null) return;
    const nextId = tabIds[nextIndex];
    if (nextId === undefined) return;
    e.preventDefault();
    if (nextId === tab) {
      pendingTabFocusRef.current = null;
      focusTabButton(nextId);
      return;
    }
    pendingTabFocusRef.current = nextId;
    setTab(nextId);
  }

  const tabBoards = useMemo(() => {
    if (tab === "hidden") return boards.filter((b) => hiddenBoardIds.has(b.id));
    const visible = boards.filter((b) => !hiddenBoardIds.has(b.id));
    if (tab === "favorites") return visible.filter((b) => b.bookmarked);
    if (tab !== "all") {
      const shelf = shelves.find((s) => s.id === tab);
      if (!shelf) return [];
      const idSet = new Set(shelf.boardIds);
      return visible.filter((b) => idSet.has(b.id));
    }
    return visible;
  }, [boards, shelves, tab, hiddenBoardIds]);

  const filteredBoards = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return tabBoards;
    return tabBoards.filter(
      (b) =>
        b.title.toLowerCase().includes(q) ||
        b.description.toLowerCase().includes(q) ||
        b.format.toLowerCase().includes(q) ||
        boardFormatLabel(b.format).toLowerCase().includes(q) ||
        boardTemplateHint(b.format).toLowerCase().includes(q) ||
        b.slug.toLowerCase().includes(q),
    );
  }, [tabBoards, search]);

  async function load() {
    setLoading(true);
    try {
      const res = await api.getDashboard();
      setBoards(res.boards);
      setShelves(res.shelves);
      setHiddenBoardIds(new Set(res.hiddenBoardIds ?? []));
    } catch (err) {
      setError(err instanceof Error ? err.message : "불러오기 실패");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    if (tab !== "all" && tab !== "favorites" && tab !== "hidden" && !shelves.some((s) => s.id === tab)) {
      setTab("all");
    }
  }, [shelves, tab]);

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    if (createPending.current) return;
    createPending.current = true;
    setCreating(true);
    setCreateError("");
    try {
      const { board } = await api.createBoard({
        title: title.trim() || "새 보드",
        format: starterId ? undefined : format,
        starterId: starterId || undefined,
      });
      setShowCreate(false);
      setTitle("");
      setFormat("wall");
      setStarterId(null);
      navigate(`/b/${encodeURIComponent(board.slug)}`);
    } catch (err) {
      setCreateError(err instanceof Error && "status" in err
        ? err.message
        : "보드를 만들지 못했어요. 연결 상태를 확인해 주세요.");
    } finally {
      createPending.current = false;
      setCreating(false);
    }
  }

  async function onDelete(board: Board) {
    const ok = await confirm({
      title: "보드 삭제",
      message: `「${board.title}」 보드를 삭제할까요?`,
      confirmLabel: "삭제",
      danger: true,
    });
    if (!ok) return;
    await api.deleteBoard(board.id);
    setBoards((prev) => prev.filter((b) => b.id !== board.id));
    setHiddenBoardIds((prev) => { const next = new Set(prev); next.delete(board.id); return next; });
    setShelves((prev) =>
      prev.map((s) => ({ ...s, boardIds: s.boardIds.filter((id) => id !== board.id) })),
    );
  }

  async function onClone(board: Board) {
    const ok = await confirm({
      title: "보드 복제",
      message: `「${board.title}」 보드를 복제할까요?`,
      confirmLabel: "복제",
      danger: false,
    });
    if (!ok) return;
    setCloningId(board.id);
    setError("");
    try {
      const { board: copy } = await api.cloneBoard(board.id);
      setBoards((prev) => [copy, ...prev]);
      navigate(`/b/${encodeURIComponent(copy.slug)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "복제 실패");
    } finally {
      setCloningId(null);
    }
  }

  async function onToggleBookmark(board: Board) {
    const next = !board.bookmarked;
    setBoards((prev) =>
      prev.map((b) =>
        b.id === board.id
          ? { ...b, bookmarked: next, bookmarkedAt: next ? new Date().toISOString() : null }
          : b,
      ),
    );
    try {
      const { board: saved } = await api.setBookmark(board.id, next);
      setBoards((prev) => prev.map((b) => (b.id === saved.id ? saved : b)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "즐겨찾기 저장 실패");
      await load();
    }
  }

  async function onToggleHidden(board: Board) {
    if (hidePending.current.has(board.id)) return;
    const hidden = !hiddenBoardIds.has(board.id);
    hidePending.current.add(board.id);
    setError("");
    try {
      const saved = await api.setDashboardHidden(board.id, hidden);
      setHiddenBoardIds((prev) => {
        const next = new Set(prev);
        if (saved.hidden) next.add(saved.boardId);
        else next.delete(saved.boardId);
        return next;
      });
      setHideNotice(saved.hidden ? `「${board.title}」 보드를 숨겼습니다. 숨긴 보드 탭에서 볼 수 있습니다.` : `「${board.title}」 보드를 다시 표시했습니다.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "숨김 설정 저장 실패");
    } finally {
      hidePending.current.delete(board.id);
    }
  }

  useEffect(() => {
    if (!hideNotice) return;
    const timer = setTimeout(() => setHideNotice(""), 5000);
    return () => clearTimeout(timer);
  }, [hideNotice]);

  async function onToggleShelf(board: Board, shelfId: string, inShelf: boolean) {
    try {
      const { shelf } = inShelf
        ? await api.removeBoardFromShelf(shelfId, board.id)
        : await api.addBoardToShelf(shelfId, board.id);
      setShelves((prev) => prev.map((s) => (s.id === shelf.id ? shelf : s)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "선반 저장 실패");
    }
  }

  async function onCreateShelf() {
    const name = await prompt({
      title: "선반 만들기",
      label: "선반 이름",
      defaultValue: "새 선반",
      confirmLabel: "확인",
      cancelLabel: "취소",
      required: true,
    });
    if (name === null) return;
    const shelfTitle = name.trim() || "새 선반";
    try {
      const { shelf } = await api.createShelf(shelfTitle);
      setShelves((prev) => [...prev, shelf]);
      setTab(shelf.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "선반 만들기 실패");
    }
  }

  async function onRenameShelf(shelf: Shelf) {
    const name = await prompt({
      title: "선반 이름 변경",
      label: "선반 이름",
      defaultValue: shelf.title,
      confirmLabel: "확인",
      cancelLabel: "취소",
      required: true,
    });
    if (name === null) return;
    const shelfTitle = name.trim();
    if (!shelfTitle || shelfTitle === shelf.title) return;
    try {
      const { shelf: saved } = await api.updateShelf(shelf.id, { title: shelfTitle });
      setShelves((prev) => prev.map((s) => (s.id === saved.id ? saved : s)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "선반 이름 변경 실패");
    }
  }

  async function onDeleteShelf(shelf: Shelf) {
    const ok = await confirm({
      title: "선반 삭제",
      message: `「${shelf.title}」 선반을 삭제할까요? 보드는 삭제되지 않습니다.`,
      confirmLabel: "삭제",
      danger: true,
    });
    if (!ok) return;
    try {
      await api.deleteShelf(shelf.id);
      setShelves((prev) => prev.filter((s) => s.id !== shelf.id));
      if (tab === shelf.id) setTab("all");
    } catch (err) {
      setError(err instanceof Error ? err.message : "선반 삭제 실패");
    }
  }

  async function onDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    if (!canReorder) {
      setError("전체 탭에서만 순서를 바꿀 수 있습니다. 검색을 비운 뒤 드래그하세요.");
      return;
    }
    const visible = boards.filter((b) => !hiddenBoardIds.has(b.id));
    const oldIndex = visible.findIndex((b) => b.id === active.id);
    const newIndex = visible.findIndex((b) => b.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    const reordered = arrayMove(visible, oldIndex, newIndex);
    let visibleIndex = 0;
    // Hidden boards keep their positions while visible cards are reordered.
    const next = boards.map((b) => hiddenBoardIds.has(b.id) ? b : reordered[visibleIndex++]);
    setBoards(next);
    try {
      const { boards: saved } = await api.reorderBoards(next.map((b) => b.id));
      setBoards(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : "순서 저장 실패");
      await load();
    }
  }

  async function onShelfDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = shelves.findIndex((s) => s.id === active.id);
    const newIndex = shelves.findIndex((s) => s.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    const next = arrayMove(shelves, oldIndex, newIndex);
    setShelves(next);
    try {
      const { shelves: saved } = await api.reorderShelves(next.map((s) => s.id));
      setShelves(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : "선반 순서 저장 실패");
      await load();
    }
  }

  const freshStart = tab === "all" && !loading && boards.length === 0 && !search.trim();
  const emptyMessage = (() => {
    if (freshStart) return null;
    if (search.trim() && filteredBoards.length === 0) {
      return {
        title: "검색 결과 없음",
        body:
          tab === "all"
            ? `「${search}」에 맞는 보드가 없습니다.`
            : `${currentTabLabel}에서 「${search}」에 맞는 보드를 찾지 못했습니다.`,
        action:
          tab === "all" ? (
            <button className="btn secondary" type="button" onClick={() => setSearch("")}>
              검색 지우기
            </button>
          ) : (
            <div className="empty-actions">
              <button className="btn secondary" type="button" onClick={() => setTab("all")}>
                전체에서 찾기
              </button>
              <button className="btn secondary" type="button" onClick={() => setSearch("")}>
                검색 지우기
              </button>
            </div>
          ),
      };
    }
    if (tab === "hidden" && tabBoards.length === 0) {
      return {
        title: "숨긴 보드가 없습니다",
        body: "보드 메뉴에서 ‘내 목록에서 숨기기’를 선택하면 이곳에서 다시 볼 수 있습니다.",
        action: <button className="btn secondary" type="button" onClick={() => setTab("all")}>전체 보기</button>,
      };
    }
    if (tab === "all" && tabBoards.length === 0 && boards.length > 0) {
      return {
        title: "표시할 보드가 없습니다",
        body: "숨긴 보드 탭에서 기존 보드를 다시 표시할 수 있습니다.",
        action: <button className="btn secondary" type="button" onClick={() => setTab("hidden")}>숨긴 보드 보기</button>,
      };
    }
    if (tab === "favorites" && tabBoards.length === 0) {
      return {
        title: "즐겨찾기한 보드가 없습니다",
        body: "보드 카드의 별을 눌러 즐겨찾기에 추가하세요.",
        action: (
          <button className="btn secondary" type="button" onClick={() => setTab("all")}>
            전체 보기
          </button>
        ),
      };
    }
    if (activeShelf && tabBoards.length === 0) {
      return {
        title: `「${activeShelf.title}」이 비어 있습니다`,
        body: "보드 메뉴에서 이 선반에 보드를 추가하세요.",
        action: (
          <button className="btn secondary" type="button" onClick={() => setTab("all")}>
            전체 보기
          </button>
        ),
      };
    }
    return null;
  })();

  return (
    <div className="app-shell dash">
      <header className="dash-head">
        <div className="dash-identity">
          <p className="brand">TBoard</p>
          <h1>내 보드</h1>
        </div>
        <div className="actions">
          <input
            className="dash-search"
            type="search"
            placeholder={tab === "all" ? "보드 검색…" : `${currentTabLabel} 검색…`}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label={`${currentTabLabel} 검색`}
            aria-controls="dashboard-board-panel"
          />
          <Link className="btn secondary" to="/office">오피스 작업실</Link>
          <Link className="btn secondary" to="/docs">
            페이지
          </Link>
          <button className="btn secondary" type="button" disabled={nativeCreating} onClick={()=>void createWhiteboard()}>새 화이트보드</button>
          <button className="btn" type="button" disabled={creating} onClick={() => {
            setCreateError("");
            setShowCreate(true);
          }}>
            새 보드
          </button>
          <OverflowMenu label="계정 메뉴" items={[
            { label: "MCP 연결", onClick: () => setShowMcp(true) },
            { label: "로그아웃", onClick: () => void logout().then(() => navigate("/login")) },
          ]} />
        </div>
      </header>

      <div
        className="dash-tabs"
        role="tablist"
        aria-label="보드 분류"
        aria-orientation="horizontal"
        onKeyDown={onTabListKeyDown}
      >
        <button
          ref={bindTabButton("all")}
          id="dash-tab-all"
          type="button"
          role="tab"
          aria-selected={tab === "all"}
          aria-controls="dashboard-board-panel"
          tabIndex={tab === "all" ? 0 : -1}
          data-tab="all"
          className={`dash-tab${tab === "all" ? " active" : ""}`}
          onClick={() => setTab("all")}
        >
          전체
        </button>
        <button
          ref={bindTabButton("favorites")}
          id="dash-tab-favorites"
          type="button"
          role="tab"
          aria-selected={tab === "favorites"}
          aria-controls="dashboard-board-panel"
          tabIndex={tab === "favorites" ? 0 : -1}
          data-tab="favorites"
          className={`dash-tab${tab === "favorites" ? " active" : ""}`}
          onClick={() => setTab("favorites")}
        >
          즐겨찾기
        </button>
        <button
          ref={bindTabButton("hidden")}
          id="dash-tab-hidden"
          type="button"
          role="tab"
          aria-selected={tab === "hidden"}
          aria-controls="dashboard-board-panel"
          tabIndex={tab === "hidden" ? 0 : -1}
          data-tab="hidden"
          className={`dash-tab${tab === "hidden" ? " active" : ""}`}
          onClick={() => setTab("hidden")}
        >
          숨긴 보드 {hiddenBoardIds.size > 0 ? <span className="dash-hidden-count">{hiddenBoardIds.size}</span> : null}
        </button>
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={(e) => void onShelfDragEnd(e)}
        >
          <SortableContext items={shelves.map((s) => s.id)} strategy={horizontalListSortingStrategy}>
            {shelves.map((shelf) => (
              <SortableShelfTab
                key={shelf.id}
                shelf={shelf}
                active={tab === shelf.id}
                tabIndex={tab === shelf.id ? 0 : -1}
                buttonRef={bindTabButton(shelf.id)}
                onSelect={() => setTab(shelf.id)}
                onRename={() => void onRenameShelf(shelf)}
                onDelete={() => void onDeleteShelf(shelf)}
              />
            ))}
          </SortableContext>
        </DndContext>
        <button type="button" className="dash-tab add" onClick={() => void onCreateShelf()}>
          <Icon name="plus" size={12} />
          선반
        </button>
      </div>

      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
      {search.trim() && !loading ? (
        <p className="dash-result-count" role="status" aria-live="polite">
          {currentTabLabel}에서 「{search.trim()}」 검색 결과 {filteredBoards.length}개
        </p>
      ) : null}

      {loading ? (
        <div
          className="board-grid"
          id="dashboard-board-panel"
          role="tabpanel"
          aria-labelledby={`dash-tab-${tab}`}
          aria-busy="true"
        >
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="panel skeleton-card" />
          ))}
        </div>
      ) : freshStart ? (
        <form
          className="panel dash-start rise"
          id="dashboard-board-panel"
          role="tabpanel"
          aria-labelledby={`dash-tab-${tab}`}
          onSubmit={onCreate}
        >
          <h2>어떤 모양으로 시작할까요?</h2>
          <p>이름을 붙이고 템플릿을 고르면 보드가 열립니다.</p>
          <div className="field">
            <label htmlFor="dash-start-title">제목</label>
            <input
              id="dash-start-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="보드 이름"
              autoComplete="off"
            />
          </div>
          <div className="field">
            <span className="tpl-legend" id="dash-start-format-label">
              모양
            </span>
            <BoardTemplatePicker
              format={format}
              onFormatChange={setFormat}
              labelledBy="dash-start-format-label"
            />
          </div>
          {createError ? <p className="error" role="alert">{createError}</p> : null}
          <button className="btn" type="submit" disabled={creating}>
            {creating ? "보드 만드는 중…" : "보드 만들기"}
          </button>
        </form>
      ) : emptyMessage ? (
        <div
          className="panel empty rise"
          id="dashboard-board-panel"
          role="tabpanel"
          aria-labelledby={`dash-tab-${tab}`}
        >
          <h2>{emptyMessage.title}</h2>
          <p>{emptyMessage.body}</p>
          {emptyMessage.action}
        </div>
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={(e) => void onDragEnd(e)}>
          <SortableContext items={filteredBoards.map((b) => b.id)} strategy={rectSortingStrategy}>
            <div
              className="board-grid"
              id="dashboard-board-panel"
              role="tabpanel"
              aria-labelledby={`dash-tab-${tab}`}
            >
              {filteredBoards.map((board, i) => (
                <SortableBoardCard
                  key={board.id}
                  board={board}
                  index={i}
                  shelves={shelves}
                  draggable={canReorder}
                  onEdit={() => setEditing(board)}
                  onClone={() => void onClone(board)}
                  onDelete={() => void onDelete(board)}
                  onOpen={() => navigate(`/b/${encodeURIComponent(board.slug)}`)}
                  onToggleBookmark={() => void onToggleBookmark(board)}
                  onToggleHidden={() => void onToggleHidden(board)}
                  hidden={hiddenBoardIds.has(board.id)}
                  onToggleShelf={(shelfId, inShelf) => void onToggleShelf(board, shelfId, inShelf)}
                />
              ))}
              {canReorder ? (
                <button
                  type="button"
                  className="board-card board-card-add"
                  disabled={creating}
                  onClick={() => {
                    setCreateError("");
                    setShowCreate(true);
                  }}
                >
                  <Icon name="plus" size={22} />
                  새 보드
                </button>
              ) : null}
            </div>
          </SortableContext>
        </DndContext>
      )}

      {hideNotice ? <div className="cloning-toast" role="status">{hideNotice}</div> : null}
      {cloningId ? (
        <div className="cloning-toast" role="status">
          보드 복제 중…
        </div>
      ) : null}

      {showMcp ? <McpConnectModal onClose={() => setShowMcp(false)} /> : null}

      {showCreate ? (
        <CreateBoardModal
          title={title}
          format={format}
          starterId={starterId}
          creating={creating}
          createError={createError}
          onTitleChange={setTitle}
          onFormatChange={setFormat}
          onStarterChange={setStarterId}
          onAiBoardCreated={(board) => {
            setShowCreate(false);
            setTitle("");
            setFormat("wall");
            setStarterId(null);
            navigate(`/b/${encodeURIComponent(board.slug)}`);
          }}
          onClose={() => {
            setShowCreate(false);
            setStarterId(null);
          }}
          onSubmit={onCreate}
        />
      ) : null}

      {editing ? (
        <BoardSettingsModal
          board={editing}
          formats={BOARD_FORMATS}
          onClose={() => setEditing(null)}
          onSave={async (patch) => {
            const { board } = await api.updateBoard(editing.id, patch);
            setBoards((prev) => prev.map((b) => (b.id === board.id ? board : b)));
            setEditing(null);
          }}
        />
      ) : null}

      <style>{`
        .dash { max-width: 1100px; margin: 0 auto; padding: 1rem 1rem 3rem; }
        .dash-head {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 0.5rem 0.85rem;
          min-height: var(--control-h-sm);
          margin-bottom: 0.55rem;
          flex-wrap: nowrap;
        }
        .dash-identity {
          display: flex;
          align-items: center;
          gap: 0.65rem;
          min-width: 0;
          min-height: var(--control-h-sm);
        }
        .dash-head .brand {
          font-family: var(--font);
          font-size: var(--text-sm);
          margin: 0;
          color: var(--accent);
          font-weight: 700;
          letter-spacing: -0.02em;
          line-height: 1.2;
          white-space: nowrap;
        }
        .dash-head h1 {
          margin: 0;
          font-size: var(--text-lg);
          font-weight: 700;
          letter-spacing: -0.02em;
          line-height: 1.25;
        }
        .actions { display: flex; gap: 0.3rem; align-items: center; flex-wrap: nowrap; }
        .dash-head .actions .btn {
          display: inline-flex; align-items: center; justify-content: center; text-decoration: none; white-space: nowrap;
          height: var(--control-h-sm);
          min-height: var(--control-h-sm);
          padding: 0 0.7rem;
          font-size: var(--text-sm);
          line-height: 1.2;
          box-shadow: none;
        }
        .dash-head .actions .btn:focus-visible {
          box-shadow: var(--focus-ring);
        }
        .dash-credit { color: var(--muted); font-size: var(--text-xs); margin: 1.1rem 0 0; text-align: center; }
        .dash-head .overflow-trigger {
          width: var(--control-h-sm);
          height: var(--control-h-sm);
        }
        .dash-search {
          width: min(180px, 42vw);
          height: var(--control-h-sm);
          min-height: var(--control-h-sm);
          border: 1px solid var(--border);
          border-radius: 999px;
          padding: 0 0.65rem;
          background: var(--box);
          font: inherit;
          font-size: var(--text-sm);
          line-height: 1.2;
          box-shadow: none;
        }
        .dash-search::placeholder { color: var(--muted); }
        .dash-search:focus-visible {
          outline: none;
          border-color: var(--accent);
          box-shadow: var(--focus-ring);
        }
        .dash-tabs {
          display: flex;
          flex-wrap: wrap;
          gap: 0.35rem;
          align-items: center;
          margin-bottom: 1.25rem;
          padding-bottom: 0.75rem;
          border-bottom: 1px solid rgba(28,25,23,0.08);
        }
        .dash-tab-wrap {
          display: inline-flex;
          align-items: center;
          gap: 0.15rem;
        }
        .dash-tab-wrap.dragging { position: relative; }
        .dash-tab {
          min-height: var(--control-h);
          display: inline-flex;
          align-items: center;
          justify-content: center;
          border: 1px solid transparent;
          background: transparent;
          border-radius: 999px;
          padding: 0.4rem 0.85rem;
          font: inherit;
          font-size: var(--text-base);
          line-height: 1.2;
          white-space: nowrap;
          color: var(--muted);
          cursor: pointer;
          touch-action: manipulation;
        }
        .dash-tab.shelf-tab { cursor: grab; touch-action: none; }
        .dash-tab.shelf-tab:active { cursor: grabbing; }
        .dash-tab:hover { color: var(--ink); background: rgba(28,25,23,0.04); }
        .dash-tab.active {
          color: var(--accent);
          background: var(--accent-soft);
          border-color: rgba(15,118,110,0.18);
          font-weight: 600;
        }
        .dash-tab.add {
          display: inline-flex;
          align-items: center;
          gap: 0.2rem;
          color: var(--accent);
          border: 1px dashed rgba(15,118,110,0.35);
        }
        .dash-tab-wrap .overflow-trigger {
          width: 2rem;
          height: 2rem;
          border-radius: 8px;
          background: transparent;
          border: none;
          color: rgba(28,25,23,0.4);
        }
        .board-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 1.15rem; }
        .board-card {
          overflow: hidden;
          display: flex;
          flex-direction: column;
          position: relative;
          border-radius: 10px;
          min-height: 0;
        }

        .card-cover {
          display: flex;
          align-items: flex-start;
          position: relative;
          aspect-ratio: 16 / 10;
          border-radius: 10px;
          overflow: hidden;
          padding: 0.45rem;
          text-decoration: none;
          color: inherit;
          background-size: cover;
          background-position: center;
        }
        .card-cover .format-thumb {
          position: absolute;
          left: 50%;
          top: 50%;
          width: 88%;
          height: 82%;
          transform: translate(-50%, -50%);
          pointer-events: none;
          filter: drop-shadow(0 8px 14px rgba(28,25,23,0.1));
        }
        .board-card-add {
          appearance: none;
          border: 1.5px dashed rgba(15,118,110,0.38);
          background: rgba(255,255,255,0.62);
          box-shadow: none;
          min-height: 13rem;
          display: grid;
          place-content: center;
          justify-items: center;
          gap: 0.3rem;
          color: var(--accent);
          font: inherit;
          font-weight: 700;
          cursor: pointer;
        }
        .board-card-add span { font-size: 1.55rem; line-height: 1; font-weight: 500; }
        .board-card-add:hover {
          border-color: var(--accent);
          background: var(--accent-soft);
          transform: none;
        }
        .board-card-add:focus-visible { outline: none; box-shadow: var(--focus-ring); }
        .dash-start {
          padding: 1.35rem 1.25rem 1.5rem;
          display: grid;
          gap: 1rem;
          background: #fff;
          border: 1px solid rgba(28,25,23,0.1);
          box-shadow: 0 10px 24px rgba(28,25,23,0.08);
        }
        .dash-start h2 { margin: 0; font-size: 1.15rem; font-weight: 700; letter-spacing: -0.02em; }
        .dash-start > p { margin: 0; color: var(--muted); }
        .dash-start .btn { justify-self: start; }
        .card-tools {
          position: absolute;
          top: 0.5rem;
          right: 0.5rem;
          z-index: 3;
          display: flex;
          align-items: center;
          gap: 0.2rem;
          opacity: 0;
          pointer-events: none;
          transition: opacity 0.15s ease;
        }
        .board-card:hover .card-tools,
        .board-card:focus-within .card-tools,
        .card-tools.starred { opacity: 1; pointer-events: auto; }
        .card-tools.starred .drag-handle,
        .card-tools.starred .overflow-trigger { opacity: 0; pointer-events: none; }
        .board-card:hover .card-tools.starred .drag-handle,
        .board-card:focus-within .card-tools.starred .drag-handle,
        .board-card:hover .card-tools.starred .overflow-trigger,
        .board-card:focus-within .card-tools.starred .overflow-trigger {
          opacity: 1; pointer-events: auto;
        }
        .drag-handle {
          display: inline-grid;
          place-items: center;
          border: none;
          background: rgba(255,253,249,0.94);
          border-radius: 8px;
          width: 1.75rem;
          height: 1.75rem;
          cursor: grab;
          color: rgba(28,25,23,0.45);
          font-size: 0.75rem;
          letter-spacing: -0.05em;
          line-height: 1;
        }
        .drag-handle:active { cursor: grabbing; }
        .star-btn {
          display: inline-grid;
          place-items: center;
          border: none;
          background: rgba(255,253,249,0.94);
          border-radius: 8px;
          width: 1.75rem;
          height: 1.75rem;
          cursor: pointer;
          color: rgba(28,25,23,0.4);
          font-size: 1rem;
          line-height: 1;
          padding: 0;
        }
        .star-btn.on { color: #c27803; }
        .star-btn:hover { color: #c27803; }
        .card-tools .overflow-trigger {
          width: 1.75rem;
          height: 1.75rem;
          border-radius: 8px;
          background: rgba(255,253,249,0.94);
          border: none;
          color: rgba(28,25,23,0.5);
        }
        .card-main {
          text-decoration: none;
          padding: 0.5rem 0.05rem 0.75rem;
          display: grid;
          gap: 0.35rem;
          flex: 1;
          color: inherit;
        }
        .card-main h2 {
          margin: 0;
          font-size: 1.05rem;
          font-family: var(--font);
          font-weight: 700;
          line-height: 1.3;
          letter-spacing: -0.02em;
          display: -webkit-box;
          -webkit-line-clamp: 2;
          -webkit-box-orient: vertical;
          overflow: hidden;
        }
        .card-main p {
          margin: 0;
          color: var(--muted);
          font-size: 0.86rem;
          line-height: 1.4;
          display: -webkit-box;
          -webkit-line-clamp: 2;
          -webkit-box-orient: vertical;
          overflow: hidden;
        }
        .card-main small { display: block; color: var(--muted); font-size: 0.78rem; }
        .format {
          position: relative;
          z-index: 1;
          display: inline-block;
          letter-spacing: 0.04em;
          font-size: 0.68rem;
          font-weight: 700;
          color: var(--ink);
          background: rgba(255,253,249,0.88);
          border-radius: 999px;
          padding: 0.18rem 0.5rem;
        }
        @media (hover: none) {
          .card-tools { opacity: 1; pointer-events: auto; }
          .card-tools.starred .drag-handle,
          .card-tools.starred .overflow-trigger { opacity: 1; pointer-events: auto; }
        }
        .empty {
          padding: 2.2rem 1.5rem;
          text-align: center;
          display: grid;
          gap: 0.85rem;
          justify-items: center;
          background: #fff;
        }
        .empty-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 0.5rem; }
        .dash-result-count { margin: 0 0 0.75rem; color: var(--muted); font-size: 0.82rem; }
        .muted, .error { color: var(--muted); }
        .error { margin: 0 0 0.75rem; color: var(--accent-2); }
        .cloning-toast {
          position: fixed;
          bottom: max(1.25rem, env(safe-area-inset-bottom, 0px));
          left: 50%;
          transform: translateX(-50%);
          background: rgba(28,25,23,0.9);
          color: #fffefb;
          padding: 0.65rem 1rem;
          border-radius: 999px;
          font-size: 0.9rem;
          z-index: 40;
          max-width: calc(100vw - 2rem);
        }
        @media (max-width: 800px) {
          .dash { padding: 0.75rem 0.75rem 4rem; }
          .dash-head { align-items: center; margin-bottom: 0.45rem; }
          .dash-head .brand { font-size: var(--text-sm); }
          .dash-head .actions .btn {
            flex: 0 0 auto;
            height: var(--control-h-sm);
            min-height: var(--control-h-sm);
            padding: 0 0.62rem;
            font-size: var(--text-sm);
            line-height: 1.2;
          }
          .dash-tabs {
            flex-wrap: nowrap;
            overflow-x: auto;
            -webkit-overflow-scrolling: touch;
            scrollbar-width: none;
            margin-bottom: 1rem;
            padding-bottom: 0.65rem;
          }
          .dash-tabs::-webkit-scrollbar { display: none; }
          .dash-tab {
            flex-shrink: 0;
            min-height: var(--control-h);
            padding: 0.38rem 0.75rem;
            font-size: var(--text-base);
            line-height: 1.2;
          }
          .dash-tab-wrap .overflow-trigger {
            width: var(--control-h);
            height: var(--control-h);
            flex-shrink: 0;
          }
          .board-grid { gap: 0.75rem; }
        }
        @media (max-width: 560px) {
          .dash-head { display: grid; grid-template-columns: minmax(0, 1fr) repeat(3, auto); }
          .dash-identity {
            grid-column: 1;
            grid-row: 1;
            flex-wrap: wrap;
            gap: 0.16rem 0.4rem;
          }
          .dash-head .actions { display: contents; }
          .dash-head .actions .btn {
            height: var(--control-h-sm);
            min-height: var(--control-h-sm);
          }
          .dash-head .actions .overflow-trigger {
            width: var(--control-h-sm);
            height: var(--control-h-sm);
          }
          .dash-head .actions .btn, .dash-head .actions .overflow-menu { grid-row: 1; }
          .dash-head .actions > a.btn { grid-column: 2; }
          .dash-head .actions > button.btn { grid-column: 3; }
          .dash-head .actions > .overflow-menu { grid-column: 4; }
          .dash-search {
            grid-row: 2;
            grid-column: 1 / -1;
            width: 100%;
            height: var(--control-h-sm);
            min-height: var(--control-h-sm);
          }
          .empty { padding: 1.75rem 1rem; }
        }
        @media (max-width: 420px) {
          .dash-head .actions .btn.secondary { padding-inline: 0.55rem; }
        }
      `}</style>
      <p className="dash-credit">만든이: T.Son</p>
    </div>
  );
}
