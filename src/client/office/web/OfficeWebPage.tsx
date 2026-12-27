import { OfficeEditorToolbar } from "../OfficeEditorToolbar";
import { officeBoardQuery } from "../officeNavigation";
import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import { useConfirm } from "../../lib/confirm";
import { DOCX_MIME, openDocx, type DocxSession } from "./docx";
import { createDocxMcpAdapter, type DocxMcpGate } from "./docxMcp";
import { DocxMcpPanel } from "./DocxMcpPanel";
import { webDocxExtensions } from "./editor";
import "./webOffice.css";

type Loaded = { name: string; session: DocxSession; generation: number };
type Tab = "file" | "home" | "view";
const tabs = [{ id: "file", label: "파일" }, { id: "home", label: "홈" }, { id: "view", label: "보기" }] as const;

function downloadCopy(name: string, bytes: Uint8Array) {
  const url = URL.createObjectURL(new Blob([bytes.slice().buffer], { type: DOCX_MIME }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name.replace(/\.docx$/i, "") + "-편집본.docx";
  document.body.appendChild(link);
  link.click();
  link.remove();
  // WebKit may start the download after the click handler returns.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function DocxToolbar({ name, search, busy, onOpen, onSave, connection }: {
  name?: string; search: string; busy: boolean; onOpen(): void; onSave?(): void; connection?: React.ReactNode;
}) {
  const query = officeBoardQuery(search);
  const slug = new URLSearchParams(query).get("board");
  return <OfficeEditorToolbar kind="DOCX" name={name ?? "열린 문서 없음"} ready={!!name && !busy}
    status={busy ? "문서 처리 중" : name ? "DOCX 편집 준비 완료" : "열린 문서 없음"}
    back={<a href={slug ? `/b/${encodeURIComponent(slug)}` : `/office${query}`} className="office-back"
      aria-label={slug ? "← 보드로" : "오피스 작업실로 돌아가기"} title={slug ? "보드로 돌아가기" : "오피스 작업실로 돌아가기"}>←</a>}
    actions={<>
      <button className="office-action" type="button" disabled={busy} onClick={onOpen}>DOCX 열기</button>
      <button className="office-action primary" type="button" disabled={!onSave || busy} onClick={onSave}>DOCX 사본 저장</button>
    </>} connection={connection} />;
}

function DocxEditor({
  loaded, tab, dirtyRef, zoom, setZoom, setNotice, setError, busy, setSaving, opening, onOpen, onTab, search,
}: {
  loaded: Loaded;
  opening: boolean;
  search: string;
  onOpen(): void;
  onTab(value: Tab): void;
  tab: Tab;
  dirtyRef: { current: boolean };
  zoom: number;
  setZoom(value: number): void;
  setNotice(value: string): void;
  setError(value: string): void;
  busy: boolean;
  setSaving(value: boolean): void;
}) {
  const editor = useEditor({
    extensions: webDocxExtensions,
    content: loaded.session.content,
    editorProps: { attributes: { "aria-label": "DOCX 본문", "aria-multiline": "true", role: "textbox" } },
  });
  const baseline = useRef(editor?.state.doc);
  const blockedForMcp = useRef(busy);
  blockedForMcp.current = busy;
  const state = useEditorState({
    editor,
    selector: ({ editor: active }) => ({
      bold: active?.isActive("bold") ?? false,
      italic: active?.isActive("italic") ?? false,
      underline: active?.isActive("underline") ?? false,
      align: active?.getAttributes("paragraph").align as string | undefined,
      undo: active?.can().undo() ?? false,
      redo: active?.can().redo() ?? false,
      dirty: active && baseline.current ? !active.state.doc.eq(baseline.current) : false,
    }),
  });

  useEffect(() => {
    if (!editor) return;
    baseline.current ??= editor.state.doc;
    function markDirty() {
      dirtyRef.current = !!editor && !editor.state.doc.eq(baseline.current!);
    }
    editor.on("update", markDirty);
    return () => { editor.off("update", markDirty); };
  }, [editor, dirtyRef]);

  const connectMcp = useCallback((gate: DocxMcpGate) => {
    if (!editor) throw Error("DOCX 편집 준비가 아직 끝나지 않았습니다.");
    return createDocxMcpAdapter(editor, {
      ...gate,
      isCurrent: () => !blockedForMcp.current && gate.isCurrent(),
      prepareExport: (content) => loaded.session.save(content),
      downloadExport: (bytes) => downloadCopy(loaded.name, bytes),
    });
  }, [editor, loaded]);

  if (!editor) return <DocxToolbar name={loaded.name} busy search={search} onOpen={onOpen} />;
  const keepCursor = (e: MouseEvent<HTMLButtonElement>) => e.preventDefault();

  async function save() {
    if (!editor || busy) return;
    const snapshot = editor.state.doc;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const result = await loaded.session.save(snapshot.toJSON());
      downloadCopy(loaded.name, result);
      baseline.current = snapshot;
      dirtyRef.current = !editor.state.doc.eq(snapshot);
      setNotice("DOCX 사본을 내려받았습니다. 원본 파일은 변경되지 않았습니다.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "사본을 저장하지 못했습니다.");
    } finally {
      setSaving(false);
    }
  }

  function align(value: "left" | "center" | "right") {
    if (!editor) return;
    const { state: current } = editor;
    const { from, to, $from } = current.selection;
    const tr = current.tr;
    if (from === to && $from.parent.type.name === "paragraph") {
      tr.setNodeMarkup($from.before(), undefined, { ...$from.parent.attrs, align: value });
    } else {
      current.doc.nodesBetween(from, to, (node, pos) => {
        if (node.type.name !== "paragraph") return;
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, align: value });
      });
    }
    if (tr.docChanged) editor.view.dispatch(tr);
    editor.commands.focus();
  }

  return <>
    <DocxToolbar name={loaded.name} busy={busy} search={search} onOpen={onOpen} onSave={() => void save()}
      connection={!opening && <DocxMcpPanel disabled={busy} open={connectMcp} />} />
    <div className="web-office-tabs"><nav aria-label="리본 메뉴">
      {tabs.map(({ id, label }) => <button key={id} type="button" aria-pressed={tab === id} onClick={() => onTab(id)}>{label}</button>)}
    </nav></div>
    <div className="web-office-ribbon" aria-label="문서 리본">
      {tab === "home" && <>
        <div className="web-office-group" role="group" aria-label="편집 기록">
          <button type="button" disabled={!state?.undo || busy} onMouseDown={keepCursor} onClick={() => editor.chain().focus().undo().run()}>되돌리기</button>
          <button type="button" disabled={!state?.redo || busy} onMouseDown={keepCursor} onClick={() => editor.chain().focus().redo().run()}>다시 실행</button>
        </div>
        <div className="web-office-group" role="group" aria-label="글자 서식">
          <button type="button" aria-pressed={state?.bold} onMouseDown={keepCursor} onClick={() => editor.chain().focus().toggleBold().run()}>굵게</button>
          <button type="button" aria-pressed={state?.italic} onMouseDown={keepCursor} onClick={() => editor.chain().focus().toggleItalic().run()}>기울임</button>
          <button type="button" aria-pressed={state?.underline} onMouseDown={keepCursor} onClick={() => editor.chain().focus().toggleUnderline().run()}>밑줄</button>
        </div>
        <div className="web-office-group" role="group" aria-label="문단 맞춤">
          <button type="button" aria-pressed={!state?.align || state.align === "left"} onMouseDown={keepCursor} onClick={() => align("left")}>왼쪽</button>
          <button type="button" aria-pressed={state?.align === "center"} onMouseDown={keepCursor} onClick={() => align("center")}>가운데</button>
          <button type="button" aria-pressed={state?.align === "right"} onMouseDown={keepCursor} onClick={() => align("right")}>오른쪽</button>
        </div>
      </>}
      {tab === "file" && <p>편집 결과는 새 DOCX 사본으로 저장합니다.</p>}
      {tab === "view" && <div className="web-office-group" role="group" aria-label="보기 배율">
        {[90, 100, 125].map((value) => <button type="button" key={value} aria-pressed={zoom === value} onClick={() => setZoom(value)}>{value}%</button>)}
      </div>}
    </div>
    <div className="web-office-canvas">
      <article className="web-office-paper" aria-label="편집 용지" data-zoom={zoom}>
        <EditorContent editor={editor} />
      </article>
    </div>
    <div className="web-office-document-status">
      <span>{dirtyRef.current ? "저장하지 않은 변경 있음" : "작업 중인 문서"}</span>
      {loaded.session.locked.length > 0 && <span>원본 보존 요소 {loaded.session.locked.length}개</span>}
      <span>{zoom}%</span>
    </div>
  </>;
}

export function OfficeWebPage() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [tab, setTab] = useState<Tab>("file");
  const [zoom, setZoom] = useState(100);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const dirty = useRef(false);
  const generation = useRef(0);
  const openInput = useRef<HTMLInputElement>(null);
  const confirm = useConfirm();
  const openFile = () => openInput.current?.click();

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (!dirty.current) return;
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  async function pick(file?: File) {
    if (!file || busy || saving) return;
    if (dirty.current && !await confirm({
      title: "다른 DOCX를 여시겠어요?",
      message: "현재 문서에 저장하지 않은 변경이 있습니다. 지금 변경을 버리거나, 취소하고 먼저 사본을 저장하세요.",
      confirmLabel: "다른 파일 열기",
    })) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const session = await openDocx(file);
      dirty.current = false;
      setLoaded({ name: file.name, session, generation: ++generation.current });
      setTab("home");
      setNotice("DOCX를 열었습니다. 용지를 눌러 본문을 편집하세요.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "DOCX를 열 수 없습니다.");
    } finally {
      setBusy(false);
    }
  }

  return <main className="web-office">
    <h1 className="office-visually-hidden">웹 오피스 · DOCX 편집기</h1>
    <input hidden ref={openInput} type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" aria-label="DOCX 파일 열기" onChange={(e) => {
      const file = e.currentTarget.files?.[0];
      e.currentTarget.value = "";
      void pick(file);
    }} />
    {(error || notice || busy || saving) && <div className="web-office-messages">
      {error && <p role="alert">{error}</p>}
      {!error && (notice || busy || saving) && <p role="status">{busy ? "DOCX 여는 중…" : saving ? "DOCX 사본 만드는 중…" : notice}</p>}
    </div>}
    {loaded ? <DocxEditor key={loaded.generation} loaded={loaded} tab={tab} dirtyRef={dirty} zoom={zoom} setZoom={setZoom} setNotice={setNotice} setError={setError} busy={busy || saving} opening={busy} setSaving={setSaving} onOpen={openFile} onTab={setTab} search={location.search} />
      : <>
      <DocxToolbar busy={busy} onOpen={openFile} search={location.search} />
      <div className="web-office-canvas">
        <article className="web-office-paper web-office-start">
          <p className="web-office-eyebrow">TBOARD · DOCX</p>
          <h2>원본 DOCX에서 시작하세요</h2>
          <p>내 기기에서 파일을 열고 본문과 기본 서식을 편집한 뒤, 같은 형식으로 사본을 받습니다.</p>
          <button className="web-office-save" type="button" disabled={busy} onClick={openFile}>파일 선택</button>
          <small>25MB 이하 일반 DOCX · 파일 내용을 서버에 올리지 않음</small>
        </article>
      </div></>}
    <footer className="web-office-foot">
      문단과 기본 글자 서식을 편집합니다. 표·그림이 있는 문단·복합 요소는 원본에 남지만 화면에서는 편집할 수 없습니다. 실제 페이지 모양은 Word와 다를 수 있습니다.
      {" "}<a href="/licenses/office/README.txt">라이선스</a>
    </footer>
  </main>;
}
