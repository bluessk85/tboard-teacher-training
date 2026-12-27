import type {
  Attachment,
  Board,
  BoardSettings,
  Connection,
  Post,
  Section,
  BoardPage,
  CanvasObject,
} from "@shared/types";

export type BaseLayoutProps = {
  board: Board;
  sections: Section[];
  posts: Post[];
  /** Raw board-bar search; layouts use this to distinguish a miss from a true empty board. */
  searchQuery?: string;
  connections: Connection[];
  canWrite: boolean;
  isOwner: boolean;
  onAdd: (
    sectionId?: string | null,
    position?: Record<string, number | string>,
    opts?: { title?: string },
  ) => void;
  onEdit: (post: Post) => void;
  onDelete: (post: Post) => void;
  /** Clone post (content/attachments; not comments/reactions) */
  onDuplicate?: (post: Post) => void | Promise<void>;
  onApprove: (post: Post) => void;
  onReact: (post: Post, emoji: string) => void;
  onComment: (post: Post, body: string) => void;
  onMovePost: (post: Post, patch: Record<string, unknown>) => Promise<unknown>;
  onReorderPosts?: (
    placements: { id: string; sectionId: string | null; order: number }[],
  ) => Promise<void> | void;
  onAddSection?: () => void;
  onRenameSection?: (sectionId: string, title: string) => Promise<void> | void;
  onDeleteSection?: (sectionId: string) => Promise<void> | void;
  onReorderSections?: (ids: string[]) => Promise<void> | void;
  /** Columns: compose on the tray instead of opening the modal. */
  inlineCompose?: {
    sectionKey: string | null;
    lastKey?: string | null;
    boardSlug: string;
    authorName?: string;
    onStart: (sectionKey: string) => void;
    onCancel: () => void;
    onSubmit: (payload: {
      sectionId: string | null;
      title: string;
      body: string;
      attachments: Attachment[];
      authorName?: string;
    }) => Promise<void>;
    onExpand: (payload: {
      sectionId: string | null;
      title: string;
      body: string;
      attachments: Attachment[];
      authorName?: string;
    }) => void;
  };
  onPatchSettings?: (patch: Partial<BoardSettings>) => Promise<void> | void;
  onConnect?: (fromPostId: string, toPostId: string) => Promise<unknown>;
  renderPost: (
    post: Post,
    extra?: Partial<{
      compact: boolean;
      style: React.CSSProperties;
      className: string;
      dragHandleProps: React.HTMLAttributes<HTMLDivElement>;
    }>,
  ) => React.ReactNode;
};

export type SandboxLayoutProps = BaseLayoutProps & {
  pages: BoardPage[];
  canvasObjects: CanvasObject[];
  onCreatePage?: () => Promise<BoardPage | void>;
  onDeletePage?: (pageId: string) => Promise<void>;
  onRenamePage?: (pageId: string, title: string) => Promise<void>;
  onReorderPages?: (ids: string[]) => Promise<void>;
  onCreateCanvasObject: (input: {
    pageId: string;
    type: CanvasObject["type"];
    x: number;
    y: number;
    w?: number | null;
    h?: number | null;
    style?: CanvasObject["style"];
    content?: CanvasObject["content"];
  }) => Promise<CanvasObject | void>;
  onUpdateCanvasObject: (
    id: string,
    patch: Partial<{
      x: number;
      y: number;
      w: number | null;
      h: number | null;
      z: number;
      style: CanvasObject["style"];
      content: CanvasObject["content"];
    }>,
  ) => Promise<void>;
  onDeleteCanvasObject: (id: string) => Promise<void>;
  onBatchCanvasObjects: (
    pageId: string,
    objects: {
      type: CanvasObject["type"];
      x: number;
      y: number;
      w?: number | null;
      h?: number | null;
      z?: number;
      style?: CanvasObject["style"];
      content?: CanvasObject["content"];
    }[],
  ) => Promise<CanvasObject[] | void>;
};

/** BoardPage passes sandbox fields optionally; only SandboxLayout requires them. */
export type LayoutProps = BaseLayoutProps & {
  pages?: BoardPage[];
  canvasObjects?: CanvasObject[];
  onCreatePage?: () => Promise<BoardPage | void>;
  onDeletePage?: (pageId: string) => Promise<void>;
  onRenamePage?: (pageId: string, title: string) => Promise<void>;
  onReorderPages?: (ids: string[]) => Promise<void>;
  onCreateCanvasObject?: SandboxLayoutProps["onCreateCanvasObject"];
  onUpdateCanvasObject?: SandboxLayoutProps["onUpdateCanvasObject"];
  onDeleteCanvasObject?: SandboxLayoutProps["onDeleteCanvasObject"];
  onBatchCanvasObjects?: SandboxLayoutProps["onBatchCanvasObjects"];
};
