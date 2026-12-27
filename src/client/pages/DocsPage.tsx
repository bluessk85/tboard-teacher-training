import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import type { DocBlockType } from "@shared/docBlocks";
import type { DocDatabase } from "@shared/docDatabase";
import { emptyTipTapDoc, type TipTapDoc } from "@shared/docYjs";
import { DocEditor } from "../components/docs/DocEditor";
import { DocsDbContext } from "../components/docs/DatabaseBlockView";
import { api, type DocCommentDto, type DocTemplateDto } from "../lib/api";

type Summary = {
  id: string;
  title: string;
  parentId: string | null;
  trashed: boolean;
  updatedAt: string;
  icon?: string | null;
};

type Props = { sharedToken?: string };

function labelOf(title: string): string {
  return title || "제목 없음";
}

export function DocsSharePage() {
  const { token } = useParams();
  if (!token) return null;
  return <DocsPage sharedToken={token} />;
}

export function DocsPage({ sharedToken }: Props = {}) {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const trash = searchParams.get("trash") === "1";
  const navigate = useNavigate();
  const [pages, setPages] = useState<Summary[]>([]);
  const [query, setQuery] = useState("");
  const [searchHits, setSearchHits] = useState<Summary[] | null>(null);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState<TipTapDoc>(emptyTipTapDoc());
  const [yjsState, setYjsState] = useState<string | null>(null);
  const [icon, setIcon] = useState<string | null>(null);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [trashedPage, setTrashedPage] = useState(false);
  const [shareToken, setShareToken] = useState<string | null>(null);
  const [shareMode, setShareMode] = useState<"view" | "edit">("view");
  const [canEditShared, setCanEditShared] = useState(false);
  const [sharedDbs, setSharedDbs] = useState<DocDatabase[]>([]);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [dirty, setDirty] = useState(false);
  const [saveState, setSaveState] = useState("");
  const [error, setError] = useState("");
  const [comments, setComments] = useState<DocCommentDto[]>([]);
  const [dark, setDark] = useState(() => localStorage.getItem("docs-dark") === "1");
  const [history, setHistory] = useState<
    { id: string; title: string; content: TipTapDoc; createdAt: string }[]
  >([]);
  const [templates, setTemplates] = useState<DocTemplateDto[]>([]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [pageIdForEditor, setPageIdForEditor] = useState<string | null>(null);
  const contentRef = useRef<TipTapDoc>(emptyTipTapDoc());

  const locked = trashedPage || (Boolean(sharedToken) && !canEditShared);
  const canWrite = !locked && (!sharedToken || canEditShared);

  useEffect(() => {
    if (sharedToken) return;
    let stop = false;
    void api
      .listDocs(trash)
      .then(({ pages: next }) => {
        if (!stop) setPages(next);
      })
      .catch((err: Error) => {
        if (!stop) setError(err.message);
      });
    return () => {
      stop = true;
    };
  }, [trash, id, sharedToken]);

  useEffect(() => {
    if (sharedToken || trash) {
      setSearchHits(null);
      return;
    }
    const q = query.trim();
    if (q.length < 2) {
      setSearchHits(null);
      return;
    }
    let stop = false;
    const handle = window.setTimeout(() => {
      void api
        .listDocs(false, q)
        .then(({ pages: next }) => {
          if (!stop) setSearchHits(next);
        })
        .catch((err: Error) => {
          if (!stop) setError(err.message);
        });
    }, 250);
    return () => {
      stop = true;
      window.clearTimeout(handle);
    };
  }, [query, sharedToken, trash]);

  useEffect(() => {
    if (sharedToken) return;
    void api.listDocTemplates().then(({ templates: next }) => setTemplates(next)).catch(() => {});
  }, [sharedToken]);

  useEffect(() => {
    if (sharedToken) {
      let stop = false;
      void api
        .getSharedDoc(sharedToken)
        .then(({ page, databases, comments: nextComments, canEdit }) => {
          if (stop) return;
          setTitle(page.title);
          setContent(page.content ?? emptyTipTapDoc());
          contentRef.current = page.content ?? emptyTipTapDoc();
          setYjsState(page.yjsState);
          setIcon(page.icon);
          setCoverUrl(page.coverUrl);
          setSharedDbs(databases);
          setComments(nextComments ?? []);
          setCanEditShared(canEdit);
          setPageIdForEditor(page.id);
          setSaveState("");
        })
        .catch((err: Error) => {
          if (!stop) setError(err.message);
        });
      return () => {
        stop = true;
      };
    }
    if (!id) {
      setTitle("");
      setContent(emptyTipTapDoc());
      setYjsState(null);
      setIcon(null);
      setCoverUrl(null);
      setShareToken(null);
      setDirty(false);
      setPageIdForEditor(null);
      setComments([]);
      setHistory([]);
      return;
    }
    let stop = false;
    setDirty(false);
    void api
      .getDoc(id)
      .then(({ page, comments: nextComments, history: nextHistory }) => {
        if (stop) return;
        setTitle(page.title);
        setContent(page.content ?? emptyTipTapDoc());
        contentRef.current = page.content ?? emptyTipTapDoc();
        setYjsState(page.yjsState);
        setIcon(page.icon);
        setCoverUrl(page.coverUrl);
        setTrashedPage(page.trashed);
        setShareToken(page.shareToken);
        setShareMode(page.shareMode === "edit" ? "edit" : "view");
        setComments(nextComments ?? []);
        setHistory(nextHistory ?? []);
        setPageIdForEditor(page.id);
        setSaveState("");
      })
      .catch((err: Error) => {
        if (!stop) setError(err.message);
      });
    return () => {
      stop = true;
    };
  }, [id, sharedToken]);

  useEffect(() => {
    if (!id || !dirty || locked || sharedToken) return;
    const handle = window.setTimeout(() => {
      setSaveState("저장 중");
      void api
        .updateDoc(id, { title, content: contentRef.current, icon, coverUrl })
        .then(() => {
          setSaveState("저장됨");
          setPages((prev) => prev.map((item) => (item.id === id ? { ...item, title } : item)));
        })
        .catch((err: Error) => setSaveState(err.message));
    }, 500);
    return () => window.clearTimeout(handle);
  }, [id, title, dirty, locked, sharedToken, icon, coverUrl]);

  const keyRef = useRef({
    create: () => {},
    up: () => {},
    copy: () => {},
  });
  keyRef.current.create = () => {
    if (!sharedToken) void createPage();
  };
  keyRef.current.up = () => {
    if (sharedToken || !id) return;
    const current = pages.find((page) => page.id === id);
    if (current?.parentId) navigate(`/docs/${current.parentId}`);
    else navigate("/docs");
  };
  keyRef.current.copy = () => {
    void navigator.clipboard.writeText(location.href);
  };

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey) return;
      if (!(event.metaKey || event.ctrlKey)) return;
      const key = event.key.toLowerCase();
      if (key === "k" && !event.shiftKey) {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      } else if (key === "n" && !event.shiftKey) {
        event.preventDefault();
        keyRef.current.create();
      } else if (key === "u" && event.shiftKey) {
        event.preventDefault();
        keyRef.current.up();
      } else if (key === "l" && event.shiftKey) {
        event.preventDefault();
        setDark((on) => {
          localStorage.setItem("docs-dark", on ? "0" : "1");
          return !on;
        });
      } else if (key === "l" && !event.shiftKey) {
        event.preventDefault();
        keyRef.current.copy();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const shown = searchHits ?? pages;

  async function createPage(templateId?: string) {
    const { page } = await api.createDoc(templateId ? { templateId } : {});
    navigate(`/docs/${page.id}`);
  }

  async function onSlashCommand(type: DocBlockType): Promise<Record<string, string> | void> {
    if (!id || locked) return;
    if (type === "database") {
      const { database } = await api.createDocDatabase();
      setSharedDbs((prev) => [...prev, database]);
      setDirty(true);
      return { databaseId: database.id };
    }
    if (type === "page") {
      const { page } = await api.createDoc({ parentId: id });
      setPages((prev) => [
        {
          id: page.id,
          title: page.title,
          parentId: id,
          trashed: false,
          updatedAt: page.updatedAt,
        },
        ...prev,
      ]);
      setDirty(true);
      return { pageId: page.id, title: page.title || "하위 페이지" };
    }
  }

  async function copyShareLink(mode: "view" | "edit") {
    if (!id) return;
    const { token } = await api.shareDoc(id, mode);
    setShareToken(token);
    setShareMode(mode);
    await navigator.clipboard.writeText(`${location.origin}/d/${token}`);
    setSaveState(mode === "edit" ? "편집 링크 복사됨" : "보기 링크 복사됨");
  }

  function treeItems(parentId: string | null): Summary[] {
    return pages.filter((page) => (page.parentId ?? null) === parentId);
  }

  function renderTree(parentId: string | null, depth: number) {
    const items = treeItems(parentId);
    if (items.length === 0) return null;
    return (
      <ul className={depth === 0 ? "docs-tree" : "docs-tree nested"}>
        {items.map((page) => {
          const kids = pages.some((child) => child.parentId === page.id);
          const folded = collapsed[page.id] === true;
          return (
            <li key={page.id}>
              <div className="docs-tree-row">
                {kids ? (
                  <button
                    className="docs-fold"
                    type="button"
                    aria-expanded={!folded}
                    onClick={() => setCollapsed((prev) => ({ ...prev, [page.id]: !folded }))}
                  >
                    {folded ? "▸" : "▾"}
                  </button>
                ) : (
                  <span className="docs-fold" aria-hidden="true" />
                )}
                <span className="docs-tree-icon" aria-hidden="true">
                  {page.icon || "📄"}
                </span>
                <Link className={page.id === id ? "on" : ""} to={`/docs/${page.id}`}>
                  {labelOf(page.title)}
                </Link>
                {!trash ? (
                  <button
                    className="docs-add-child"
                    type="button"
                    aria-label="하위 페이지"
                    onClick={() =>
                      void api.createDoc({ parentId: page.id }).then(({ page: child }) => {
                        setPages((prev) => [
                          {
                            id: child.id,
                            title: child.title,
                            parentId: page.id,
                            trashed: false,
                            updatedAt: child.updatedAt,
                          },
                          ...prev,
                        ]);
                        setCollapsed((prev) => ({ ...prev, [page.id]: false }));
                        navigate(`/docs/${child.id}`);
                      })
                    }
                  >
                    +
                  </button>
                ) : null}
                {!trash ? (
                  <button
                    className="docs-trash"
                    type="button"
                    aria-label="휴지통으로"
                    onClick={() =>
                      void api.trashDoc(page.id).then(() => {
                        setPages((prev) => prev.filter((item) => item.id !== page.id));
                        if (page.id === id) navigate("/docs");
                      })
                    }
                  >
                    ×
                  </button>
                ) : null}
              </div>
              {kids && !folded ? renderTree(page.id, depth + 1) : null}
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <div className={sharedToken ? `docs-shell shared${dark ? " dark" : ""}` : `docs-shell${dark ? " dark" : ""}`}>
      {sharedToken ? null : (
        <aside className="docs-side">
          <Link className="docs-brand" to="/">
            TBoard
          </Link>
          <input
            className="search"
            type="search"
            placeholder="검색"
            aria-label="페이지 검색"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <Link className={id || trash ? "docs-nav" : "docs-nav on"} to="/docs">
            시작
          </Link>
          <button className="docs-new" type="button" onClick={() => void createPage()}>
            + 새 페이지
          </button>
          <p className="docs-label">{searchHits ? "검색" : "비공개 페이지"}</p>
          {searchHits ? (
            <ul className="docs-tree">
              {searchHits.map((page) => (
                <li key={page.id}>
                  <Link className={page.id === id ? "on" : ""} to={`/docs/${page.id}`}>
                    {labelOf(page.title)}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            renderTree(null, 0)
          )}
          <Link className={trash ? "docs-nav on" : "docs-nav"} to="/docs?trash=1">
            휴지통
          </Link>
          {error ? <p className="docs-error">{error}</p> : null}
        </aside>
      )}
      <main className="docs-main">
        <div className="docs-sheet">
          {sharedToken && error ? <p className="docs-error">{error}</p> : null}
          {!id && !sharedToken ? (
            <section>
              <h1 className="docs-home-title">{trash ? "휴지통" : "홈"}</h1>
              {!trash && templates.length > 0 ? (
                <div className="docs-templates">
                  <p className="docs-label">템플릿</p>
                  <ul>
                    {templates.map((tpl) => (
                      <li key={tpl.id}>
                        <button type="button" onClick={() => void createPage(tpl.id)}>
                          {tpl.icon ? `${tpl.icon} ` : ""}
                          {tpl.title}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <ul className="docs-recent">
                {shown.map((page) => (
                  <li key={page.id}>
                    <Link to={`/docs/${page.id}`}>
                      <span className="docs-tree-icon" aria-hidden="true">
                        {page.icon || "📄"}
                      </span>
                      <span>{labelOf(page.title)}</span>
                      <time>
                        {page.updatedAt
                          ? new Date(page.updatedAt).toLocaleDateString()
                          : ""}
                      </time>
                    </Link>
                    {trash ? (
                      <>
                        <button
                          className="btn secondary"
                          type="button"
                          onClick={() =>
                            void api.restoreDoc(page.id).then(() => navigate(`/docs/${page.id}`))
                          }
                        >
                          복원
                        </button>
                        <button
                          className="btn danger"
                          type="button"
                          onClick={() =>
                            void api.deleteDoc(page.id).then(() =>
                              setPages((prev) => prev.filter((item) => item.id !== page.id)),
                            )
                          }
                        >
                          삭제
                        </button>
                      </>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : (
            <article>
              <div className="docs-tools">
                <nav className="docs-crumb" aria-label="경로">
                  <Link to="/docs">페이지</Link>
                  {(() => {
                    const crumbs: Summary[] = [];
                    let cur = pages.find((page) => page.id === (id ?? pageIdForEditor));
                    const guard = new Set<string>();
                    while (cur?.parentId && !guard.has(cur.id)) {
                      guard.add(cur.id);
                      const parent = pages.find((page) => page.id === cur!.parentId);
                      if (!parent) break;
                      crumbs.unshift(parent);
                      cur = parent;
                    }
                    return crumbs.map((page) => (
                      <span key={page.id}>
                        <span aria-hidden="true"> / </span>
                        <Link to={`/docs/${page.id}`}>{labelOf(page.title)}</Link>
                      </span>
                    ));
                  })()}
                </nav>
                <div className="docs-tools-actions">
                  {!locked ? (
                    <button
                      className="docs-share-pill"
                      type="button"
                      onClick={() => void copyShareLink("view")}
                    >
                      공유
                    </button>
                  ) : null}
                  <button
                    className="docs-share"
                    type="button"
                    aria-label="페이지 메뉴"
                    onClick={() => setMoreOpen((open) => !open)}
                  >
                    ···
                  </button>
                  {moreOpen ? (
                    <div className="docs-more">
                      {!locked ? (
                        <button type="button" onClick={() => void copyShareLink("edit")}>
                          편집 링크
                        </button>
                      ) : null}
                      {shareToken && id ? (
                        <button
                          type="button"
                          onClick={() =>
                            void api.unshareDoc(id).then(() => {
                              setShareToken(null);
                              setSaveState("공유 해제");
                              setMoreOpen(false);
                            })
                          }
                        >
                          공유 끄기
                        </button>
                      ) : null}
                      {id ? (
                        <button
                          type="button"
                          onClick={() =>
                            void api.exportDoc(id, "md").then(async (res) => {
                              const text = await res.text();
                              const blob = new Blob([text], { type: "text/markdown" });
                              const url = URL.createObjectURL(blob);
                              const a = document.createElement("a");
                              a.href = url;
                              a.download = `${title || id}.md`;
                              a.click();
                              URL.revokeObjectURL(url);
                              setMoreOpen(false);
                            })
                          }
                        >
                          내보내기
                        </button>
                      ) : null}
                      {history.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() =>
                            id &&
                            void api.restoreDocHistory(id, item.id).then(() => {
                              setContent(item.content);
                              contentRef.current = item.content;
                              setTitle(item.title);
                              setMoreOpen(false);
                            })
                          }
                        >
                          {new Date(item.createdAt).toLocaleString()} 복원
                        </button>
                      ))}
                    </div>
                  ) : null}
                  <span className="docs-save">{saveState}</span>
                </div>
              </div>
              {coverUrl ? (
                <div
                  className="docs-cover"
                  style={{ backgroundImage: `url(${coverUrl})` }}
                  role="img"
                  aria-label="커버"
                />
              ) : null}
              {!locked ? (
                <div className="docs-page-controls">
                  {!icon ? (
                    <button
                      className="docs-share"
                      type="button"
                      onClick={() => {
                        const next = window.prompt("아이콘 (이모지)", "📄");
                        if (next !== null) {
                          setIcon(next || null);
                          setDirty(true);
                        }
                      }}
                    >
                      아이콘 추가
                    </button>
                  ) : null}
                  {!coverUrl ? (
                    <button
                      className="docs-share"
                      type="button"
                      onClick={() => {
                        const next = window.prompt("커버 이미지 URL", "");
                        if (next !== null) {
                          setCoverUrl(next || null);
                          setDirty(true);
                        }
                      }}
                    >
                      커버 추가
                    </button>
                  ) : (
                    <button
                      className="docs-share"
                      type="button"
                      onClick={() => {
                        setCoverUrl(null);
                        setDirty(true);
                      }}
                    >
                      커버 제거
                    </button>
                  )}
                </div>
              ) : (
                <div className="docs-page-controls" />
              )}
              <div className="docs-title-block">
                {icon ? (
                  <button
                    className="docs-icon btnish"
                    type="button"
                    disabled={locked}
                    aria-label="아이콘 변경"
                    onClick={() => {
                      if (locked) return;
                      const next = window.prompt("아이콘 (이모지)", icon);
                      if (next !== null) {
                        setIcon(next || null);
                        setDirty(true);
                      }
                    }}
                  >
                    {icon}
                  </button>
                ) : null}
                <input
                  className="docs-title"
                  value={title}
                  placeholder="제목 없음"
                  disabled={locked}
                  onChange={(event) => {
                    setTitle(event.target.value);
                    setDirty(true);
                  }}
                />
              </div>
              {pageIdForEditor ? (
                <DocsDbContext.Provider
                  value={{
                    disabled: locked,
                    shared: Boolean(sharedToken),
                    byId: new Map(sharedDbs.map((db) => [db.id, db])),
                  }}
                >
                  <DocEditor
                    key={pageIdForEditor}
                    pageId={pageIdForEditor}
                    initialContent={content}
                    yjsState={yjsState}
                    editable={canWrite}
                    canWrite={canWrite}
                    sharedToken={sharedToken}
                    userName={sharedToken ? "손님" : "오너"}
                    pages={pages.map((page) => ({ id: page.id, title: page.title }))}
                    onOpenPage={(pageId) => navigate(`/docs/${pageId}`)}
                    onSlashCommand={onSlashCommand}
                    comments={comments.map((comment) => ({
                      id: comment.id,
                      authorName: comment.authorName,
                      body: comment.body,
                    }))}
                    onResolveComment={
                      sharedToken || !id
                        ? undefined
                        : (commentId) =>
                            void api.resolveDocComment(id, commentId).then(() =>
                              setComments((prev) => prev.filter((comment) => comment.id !== commentId)),
                            )
                    }
                    onAddComment={(body, anchor) => {
                      const done = (comment: { id: string }) => {
                        setComments((prev) => [...prev, comment as (typeof comments)[number]]);
                      };
                      if (sharedToken) {
                        void api
                          .addSharedDocComment(sharedToken, body, "손님", anchor)
                          .then(({ comment }) => done(comment));
                      } else if (id) {
                        void api.addDocComment(id, body, "오너", anchor).then(({ comment }) => done(comment));
                      }
                    }}
                    onContentJson={(json) => {
                      contentRef.current = json;
                      setContent(json);
                      if (canWrite && !sharedToken) setDirty(true);
                    }}
                  />
                </DocsDbContext.Provider>
              ) : null}
            </article>
          )}
        </div>
      </main>
      {paletteOpen && !sharedToken ? (
        <div className="docs-palette" role="dialog" aria-label="명령 팔레트">
          <input
            autoFocus
            placeholder="페이지·템플릿 검색"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setPaletteOpen(false);
              if (event.key === "Enter" && shown[0]) {
                navigate(`/docs/${shown[0].id}`);
                setPaletteOpen(false);
              }
            }}
          />
          <ul>
            {templates.map((tpl) => (
              <li key={tpl.id}>
                <button
                  type="button"
                  onClick={() => {
                    setPaletteOpen(false);
                    void createPage(tpl.id);
                  }}
                >
                  템플릿 · {tpl.title}
                </button>
              </li>
            ))}
            {shown.slice(0, 8).map((page) => (
              <li key={page.id}>
                <button
                  type="button"
                  onClick={() => {
                    setPaletteOpen(false);
                    navigate(`/docs/${page.id}`);
                  }}
                >
                  {labelOf(page.title)}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
