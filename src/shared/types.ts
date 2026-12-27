export type BoardFormat =
  | "wall"
  | "columns"
  | "grid"
  | "stream"
  | "rows"
  | "timeline"
  | "map"
  | "table"
  | "sandbox";

export type Visibility = "private" | "password" | "public";
/** Guest permission ladder: reader < commenter < writer < moderator */
export type GuestRole = "reader" | "commenter" | "writer" | "moderator";
export type PostStatus = "published" | "pending" | "draft";
export type CardSize = "s" | "m" | "l";
export type BoardFont = "sans" | "serif" | "rounded";
/** Board reaction chrome. Undefined on stored settings means "emoji". */
export type ReactionStyle = "emoji" | "like" | "star" | "vote" | "off";
/** Reaction UI/API mode. Default when unset: `"all"`. Use `"off"` to disable reactions (no separate boolean flag). */
export type ReactionsMode = "all" | "heart" | "thumb" | "off";

export interface BoardSettings {
  /** Dedicated native IeumOffice board opens directly in the whiteboard editor. */
  nativeWhiteboard?: boolean;
  sectionsEnabled?: boolean;
  attribution?: boolean;
  /** Board-level comments. Undefined means on (existing boards keep comments). */
  commentsEnabled?: boolean;
  /** Board-level reaction set. Undefined means the full emoji row. */
  reactionStyle?: ReactionStyle;
  requireApproval?: boolean;
  /** Guests must enter a non-empty display name (empty → reject, not 익명). */
  requireAuthorName?: boolean;
  sortBy?: "newest" | "oldest" | "score" | "manual";
  /** 보기 공유 링크 허용 (기본 true) */
  viewShareEnabled?: boolean;
  /** 편집 공유 링크 허용 (기본: guestRole이 commenter|writer|moderator면 true) */
  editShareEnabled?: boolean;
  /**
   * Lesson freeze: guests cannot post/comment/react/vote/canvas when true.
   * Owner always bypasses. Keep in sync with resolveGuestCanWrite / resolveGuestCanComment.
   */
  frozen?: boolean;
  /**
   * Reaction picker/API mode. Default `"all"`. `"off"` blocks create for owner and guests.
   * `"heart"` / `"thumb"` restrict allowed emoji. Poll vote is independent of this flag.
   * Parallel to reactionStyle (classroom chrome); both may be set during merge.
   */
  reactionsMode?: ReactionsMode;
  /** Show post createdAt on cards. Default false. */
  showTimestamps?: boolean;
  /** Custom field definitions for this board (max 12). Values live on Post.fields. */
  customFields?: CustomFieldDef[];
  /** 맵: 같은 위치(근접) 핀을 하나로 묶기 (기본 false) */
  mapClusterPins?: boolean;
  /** 맵: 목록 순서대로 핀을 이동 경로로 연결 (기본 false) */
  mapShowRoute?: boolean;
  /** table 포맷에서 표시할 열 */
  tableColumns?: readonly TableColumnId[];
  /** Card width: s ~220, m ~280, l ~360. Default m. */
  cardSize?: CardSize;
  /** Allow students/guests who can write to request Socratic AI hints in composer. Default false. */
  aiCoachEnabled?: boolean;
  /** Board UI font. Default sans. */
  font?: BoardFont;
  /** Guests must set a real display name (not blank / 익명) to post or comment. */
  requireDisplayName?: boolean;
  /** ISO end instant for the live lesson timer. Null/omit = off. */
  timerEndsAt?: string | null;
  /** When the timer hits 0, freeze the board. */
  timerAutoFreeze?: boolean;
  /** Class spotlight: this post fills every viewer's screen. Null/omit = off. Owner writes via settings merge. */
  spotlightPostId?: string | null;
}

/** Custom post field value types (defs on BoardSettings.customFields). */
export type CustomFieldType =
  | "text"
  | "select"
  | "number"
  | "date"
  | "mood"
  | "stars"
  | "yesno";

export interface CustomFieldOption {
  id: string;
  label: string;
}

export interface CustomFieldDef {
  /** Stable id, e.g. uid("cf") */
  id: string;
  label: string;
  type: CustomFieldType;
  required?: boolean;
  /** select only */
  options?: CustomFieldOption[];
  position: number;
}

/** Values keyed by CustomFieldDef.id */
export type PostFields = Record<string, string | number | null>;

/** view=read-only · edit=write · submit=blind write (own posts only) */
export type ShareMode = "view" | "edit" | "submit";

export type TableColumnId =
  | "title"
  | "body"
  | "author"
  | "reactions"
  | "status"
  | "createdAt"
  | "attachments"
  | "poll"
  | "comments"
  | "actions";

export const DEFAULT_TABLE_COLUMNS: readonly TableColumnId[] = [
  "title",
  "body",
  "author",
  "reactions",
  "createdAt",
  "attachments",
  "actions",
] as const;

export interface PostPosition {
  order?: number;
  /** Freeform stacking order (higher = front) */
  z?: number;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  lat?: number;
  lng?: number;
  /** 맵 이동 경로에서 이 핀 제외 */
  routeExclude?: boolean;
  col?: number;
  row?: number;
  /** Sandbox: page this post belongs to */
  pageId?: string;
  /** Pin to top of the board (Padlet-like). */
  pinned?: boolean;
  /** Owner-hidden: guests do not see the post. */
  hidden?: boolean;
  /** ISO datetime; draft is published when this instant has passed. */
  scheduledAt?: string;
}

export type CanvasObjectType =
  | "text"
  | "sticky"
  | "shape"
  | "connector"
  | "stroke";

export type CanvasShapeKind = "rect" | "ellipse" | "arrow";

export interface CanvasObjectStyle {
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  fontSize?: number;
  fontWeight?: number;
  color?: string;
  /** degrees, shape/arrow (and optional others) */
  rotation?: number;
}

export interface CanvasObjectContent {
  text?: string;
  shape?: CanvasShapeKind;
  /** connector / stroke */
  points?: number[][];
  fromId?: string;
  toId?: string;
}

export type PollMode = "single" | "multi" | "quiz";

export interface PollOption {
  id: string;
  label: string;
}

export interface PollDefinition {
  mode: PollMode;
  options: PollOption[];
  /** quiz only — single correct option */
  correctOptionId?: string;
  /** default: after_vote */
  resultVisibility?: "after_vote" | "author_reveal";
  /** used when resultVisibility is author_reveal */
  resultsVisible?: boolean;
  /** Optional prompt (trim, max 200). Absent on older polls. */
  question?: string;
  /** When true, voting is closed and every viewer sees results. */
  closed?: boolean;
}

export interface PollOptionView {
  id: string;
  label: string;
  /** Present when this viewer sees results (showResults) */
  count?: number;
}

export interface PollView {
  mode: PollMode;
  options: PollOptionView[];
  hasVoted: boolean;
  myOptionIds: string[];
  showResults: boolean;
  canRevealResults: boolean;
  resultsVisible: boolean;
  resultVisibility: "after_vote" | "author_reveal";
  question?: string;
  closed: boolean;
  canClose: boolean;
  canVote: boolean;
  /** Staff sees tallies but the class has not been published / hasn't voted. */
  peeking: boolean;
  /** Option ids tied for max count; only when showResults; empty if all zero. */
  leadingOptionIds?: string[];
  /** Staff roster names per option. Missing author key → "익명". */
  votersByOption?: { optionId: string; names: string[] }[];
  /** Present only after results are visible to the current user */
  totalVoters?: number;
  /** quiz — revealed only after results are visible to the current user */
  correctOptionId?: string;
}

export const POLL_ATTACHMENT_TYPE = "application/x-poll";

export interface Attachment {
  key: string;
  name: string;
  type: string;
  size: number;
  url?: string;
  /** Open Graph / link card metadata when type is application/x-link-preview */
  preview?: LinkPreview;
  /** Poll definition when type is application/x-poll */
  poll?: PollDefinition;
}

export interface LinkPreview {
  url: string;
  title: string;
  description: string;
  image: string;
  siteName: string;
}

export interface Board {
  id: string;
  slug: string;
  title: string;
  description: string;
  format: BoardFormat;
  wallpaper: string;
  settings: BoardSettings;
  visibility: Visibility;
  guestRole: GuestRole;
  hasGuestPassword: boolean;
  position: number;
  bookmarked: boolean;
  bookmarkedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Shelf {
  id: string;
  title: string;
  position: number;
  createdAt: string;
  boardIds: string[];
}

export interface DashboardPayload {
  boards: Board[];
  shelves: Shelf[];
  /** Owner-only list preference; not board visibility. */
  hiddenBoardIds: string[];
}

export interface Section {
  id: string;
  boardId: string;
  title: string;
  position: number;
  createdAt: string;
}

export interface Post {
  id: string;
  boardId: string;
  sectionId: string | null;
  authorName: string;
  /** Cookie-scoped creator id; used for edit/move permissions. Omitted on non-owner snapshots and socket frames. */
  authorKey?: string | null;
  /** Set for a non-owner viewer when this post's author key is theirs. */
  mine?: boolean;
  title: string;
  body: string;
  color: string;
  attachments: Attachment[];
  position: PostPosition;
  status: PostStatus;
  /** Custom field values keyed by CustomFieldDef.id */
  fields?: PostFields;
  createdAt: string;
  updatedAt: string;
  comments?: Comment[];
  reactions?: ReactionSummary[];
  poll?: PollView;
}

export interface Comment {
  id: string;
  postId: string;
  authorName: string;
  body: string;
  createdAt: string;
}

export interface ReactionSummary {
  emoji: string;
  count: number;
  reacted: boolean;
}

export interface Connection {
  id: string;
  boardId: string;
  fromPostId: string;
  toPostId: string;
  createdAt: string;
}

export interface BoardPage {
  id: string;
  boardId: string;
  title: string;
  position: number;
  createdAt: string;
}

export interface CanvasObject {
  id: string;
  boardId: string;
  pageId: string;
  type: CanvasObjectType;
  x: number;
  y: number;
  w: number | null;
  h: number | null;
  z: number;
  style: CanvasObjectStyle;
  content: CanvasObjectContent;
  createdAt: string;
  updatedAt: string;
}

export interface BoardSnapshot {
  board: Board;
  sections: Section[];
  posts: Post[];
  connections: Connection[];
  pages: BoardPage[];
  canvasObjects: CanvasObject[];
  canWrite: boolean;
  /** Comment form allowed (owner always; guests via role/share; false when frozen for guests). */
  canComment: boolean;
  /** settings.frozen === true (owner still canWrite/canComment). */
  frozen: boolean;
  isOwner: boolean;
  shareMode: ShareMode | null;
  /** Guest breakout: only this section is visible/writable. */
  breakoutSectionId?: string | null;
}

export type RealtimeEvent =
  | { type: "whiteboard.changed"; revision: string }
  | { type: "post.created"; post: Post }
  | { type: "post.updated"; post: Post }
  | { type: "post.deleted"; postId: string; sectionId?: string | null; authorKey?: string | null }
  | { type: "post.moved"; post: Post }
  | {
      type: "comment.created";
      comment: Comment;
      /** Routing only; stripped before the frame leaves the Durable Object. */
      sectionId?: string | null;
      postAuthorKey?: string | null;
    }
  | {
      type: "comment.deleted";
      commentId: string;
      postId: string;
      sectionId?: string | null;
      postAuthorKey?: string | null;
    }
  | {
      type: "reaction.updated";
      postId: string;
      /** Toggled emoji and its new total. */
      emoji: string;
      count: number;
      /** Every emoji's count. No per-viewer reacted flag. */
      reactions: { emoji: string; count: number }[];
      sectionId?: string | null;
      postAuthorKey?: string | null;
    }
  | {
      type: "poll.updated";
      postId: string;
      /** Present only when the class may see results. */
      tallies?: Record<string, number>;
      voterCount?: number;
      resultsVisible?: boolean;
      resultVisibility?: "after_vote" | "author_reveal";
      /** Included when the poll row already has a closed flag. */
      closed?: boolean;
      sectionId?: string | null;
      postAuthorKey?: string | null;
    }
  | { type: "section.created"; section: Section }
  | { type: "section.updated"; section: Section }
  | { type: "section.deleted"; sectionId: string }
  | { type: "board.updated"; board: Board }
  | { type: "connection.created"; connection: Connection }
  | { type: "connection.deleted"; connectionId: string }
  | { type: "board_page.created"; page: BoardPage }
  | { type: "board_page.updated"; page: BoardPage }
  | { type: "board_page.deleted"; pageId: string }
  | { type: "canvas_object.created"; object: CanvasObject }
  | { type: "canvas_object.updated"; object: CanvasObject }
  | { type: "canvas_object.deleted"; objectId: string; pageId: string }
  | { type: "canvas_object.batch_created"; objects: CanvasObject[] }
  | { type: "sync"; snapshot: BoardSnapshot };

export const POST_COLORS = [
  "#ffffff",
  "#ffe4e1",
  "#e0f7fa",
  "#e8f5e9",
  "#f3e5f5",
  "#fff3e0",
  "#e3f2fd",
  "#fce4ec",
] as const;

/** Padlet-style flat board backgrounds (stored in board.wallpaper) */
export const BOARD_BACKGROUNDS: { id: string; label: string; value: string }[] = [
  { id: "cream", label: "크림", value: "#f3efe6" },
  { id: "sand", label: "샌드", value: "#efe2d0" },
  { id: "mint", label: "민트", value: "#d9eee6" },
  { id: "sky", label: "하늘", value: "#d9e8f4" },
  { id: "lilac", label: "라일락", value: "#e6e0ef" },
  { id: "rose", label: "로즈", value: "#f0dddf" },
  { id: "lemon", label: "레몬", value: "#f3ecc0" },
  { id: "peach", label: "피치", value: "#f5dcc8" },
  { id: "fog", label: "포그", value: "#e6e9ee" },
  { id: "sage", label: "세이지", value: "#d5e0d2" },
  { id: "butter", label: "버터", value: "#f3e4a8" },
  { id: "blush", label: "블러시", value: "#efd0de" },
  { id: "slate", label: "슬레이트", value: "#cbd3dc" },
  { id: "teal", label: "틸", value: "#b7d4ce" },
  { id: "ink", label: "잉크", value: "#2c333c" },
  { id: "forest", label: "포레스트", value: "#1f3d38" },
];

export function isWallpaperImage(wallpaper: string): boolean {
  return (
    wallpaper.startsWith("http://") ||
    wallpaper.startsWith("https://") ||
    wallpaper.startsWith("/") ||
    wallpaper.startsWith("blob:")
  );
}

export type BoardThemeWallpaper = {
  readonly id: string;
  readonly value: string;
  readonly label: string;
  readonly backgroundColor: string;
  readonly backgroundImage: string;
  readonly backgroundSize?: string;
};

/** Atmospheric CSS-only board themes (no external images; instant offline/school load). */
export const BOARD_THEMES: readonly BoardThemeWallpaper[] = [
  {
    id: "cork",
    value: "preset:cork",
    label: "코르크 보드",
    backgroundColor: "#d6b588",
    backgroundImage:
      "radial-gradient(rgba(120,76,34,0.16) 1px, transparent 1px), radial-gradient(rgba(255,244,224,0.22) 1px, transparent 1px), linear-gradient(150deg, #dcbf95 0%, #cda877 100%)",
    backgroundSize: "18px 18px, 24px 24px, 100% 100%",
  },
  {
    id: "grid-paper",
    value: "preset:grid-paper",
    label: "모눈 노트",
    backgroundColor: "#eef2ee",
    backgroundImage:
      "linear-gradient(rgba(15,118,110,0.08) 1px, transparent 1px), linear-gradient(90deg, rgba(15,118,110,0.08) 1px, transparent 1px)",
    backgroundSize: "24px 24px",
  },
  {
    id: "dot-paper",
    value: "preset:dot-paper",
    label: "도트 노트",
    backgroundColor: "#f2efe8",
    backgroundImage: "radial-gradient(rgba(28,25,23,0.14) 1.2px, transparent 1.2px)",
    backgroundSize: "20px 20px",
  },
  {
    id: "chalk",
    value: "preset:chalk",
    label: "칠판",
    backgroundColor: "#24423a",
    backgroundImage:
      "radial-gradient(circle at 20% 15%, rgba(255,255,255,0.08), transparent 50%), radial-gradient(circle at 80% 85%, rgba(255,255,255,0.05), transparent 45%), linear-gradient(160deg, #2b4d43 0%, #1d362f 100%)",
  },
  {
    id: "morning",
    value: "preset:morning",
    label: "아침 햇살",
    backgroundColor: "#f4e6d2",
    backgroundImage:
      "linear-gradient(135deg, #f8efe0 0%, #f3dfca 52%, #e8d5c8 100%)",
  },
  {
    id: "forest-mist",
    value: "preset:forest-mist",
    label: "안개 숲",
    backgroundColor: "#cfe0d7",
    backgroundImage:
      "linear-gradient(145deg, #dfece5 0%, #c6dcd3 52%, #b4cfc9 100%)",
  },
  {
    id: "sky-breeze",
    value: "preset:sky-breeze",
    label: "맑은 하늘",
    backgroundColor: "#d6e7f2",
    backgroundImage:
      "linear-gradient(155deg, #e5f1f8 0%, #cfe3f0 55%, #d6ece6 100%)",
  },
  {
    id: "night-desk",
    value: "preset:night-desk",
    label: "밤 서재",
    backgroundColor: "#28323d",
    backgroundImage:
      "radial-gradient(circle at 18% 20%, rgba(183,212,206,0.12), transparent 48%), linear-gradient(150deg, #323e4b 0%, #202832 100%)",
  },
];

export function findBoardTheme(wallpaper: string): BoardThemeWallpaper | undefined {
  const key = (wallpaper || "").trim();
  if (!key.startsWith("preset:")) return undefined;
  return BOARD_THEMES.find((t) => t.value === key);
}

export function wallpaperStyleProps(wallpaper: string): {
  backgroundColor?: string;
  backgroundImage?: string;
  backgroundSize?: string;
  backgroundPosition?: string;
  background?: string;
} {
  const w = (wallpaper || "").trim();
  if (!w) return { background: "var(--stage)" };
  const theme = findBoardTheme(w);
  if (theme) {
    return {
      backgroundColor: theme.backgroundColor,
      backgroundImage: theme.backgroundImage,
      ...(theme.backgroundSize ? { backgroundSize: theme.backgroundSize } : {}),
    };
  }
  if (isWallpaperImage(w)) {
    return {
      backgroundImage: `url(${w})`,
      backgroundSize: "cover",
      backgroundPosition: "center",
    };
  }
  return { background: w };
}

/** Default stage colors that blend into the dashboard wash — not unique as tile covers. */
const STAGE_WALLPAPERS = new Set([
  "",
  "#f3efe6",
  "#f3eee4",
  "#e7dfd0",
  "#e5ddd0",
  "#efe2d0",
]);

/** Pastel covers for dashboard tiles when a board has no custom wallpaper. */
export const DASHBOARD_COVERS: readonly string[] = BOARD_BACKGROUNDS.filter(
  (b) => !["cream", "sand", "ink", "forest"].includes(b.id),
).map((b) => b.value);

function hashIndex(id: string, modulo: number): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 33 + id.charCodeAt(i)) >>> 0;
  return modulo ? h % modulo : 0;
}

export function dashboardCover(board: { id: string; wallpaper: string }): {
  image?: string;
  theme?: BoardThemeWallpaper;
  color: string;
} {
  const wallpaper = (board.wallpaper || "").trim();
  const theme = findBoardTheme(wallpaper);
  if (theme) {
    return { theme, color: theme.backgroundColor };
  }
  if (isWallpaperImage(wallpaper)) {
    return { image: wallpaper, color: DASHBOARD_COVERS[0] || "#d9eee6" };
  }
  if (wallpaper && !STAGE_WALLPAPERS.has(wallpaper.toLowerCase())) {
    return { color: wallpaper };
  }
  const palette = DASHBOARD_COVERS;
  return { color: palette[hashIndex(board.id, palette.length)] || "#d9eee6" };
}

export const BOARD_FORMATS: { id: BoardFormat; label: string }[] = [
  { id: "wall", label: "월" },
  { id: "columns", label: "칸" },
  { id: "grid", label: "격자" },
  { id: "stream", label: "스트림" },
  { id: "rows", label: "행" },
  { id: "timeline", label: "타임라인" },
  { id: "map", label: "지도" },
  { id: "table", label: "표" },
  { id: "sandbox", label: "샌드박스" },
];

export const VISIBILITY_LABELS: Record<Visibility, string> = {
  private: "비공개",
  password: "비밀번호",
  public: "공개",
};

export function boardFormatLabel(format: BoardFormat): string {
  return BOARD_FORMATS.find((f) => f.id === format)?.label ?? format;
}

export function visibilityLabel(v: Visibility): string {
  return VISIBILITY_LABELS[v] ?? v;
}

/** Padlet-like post card width (~280px) */
export const POST_WIDTH = 280;

export function postWidthPx(size?: CardSize): number {
  if (size === "s") return 220;
  if (size === "l") return 360;
  return POST_WIDTH;
}
