import { useDeferredValue, useEffect, useRef, useState, type MouseEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useConfirm } from "../../lib/confirm";
import { StructuredMcpPanel } from "../editors/StructuredMcpPanel";
import { MARKDOWN_MAX_BYTES as MAX_BYTES, prepareMarkdown } from "./markdownMcp";
import { OfficeEditorToolbar } from "../OfficeEditorToolbar";
import { officeBoardQuery } from "../officeNavigation";
import { MarkdownPreview } from "./MarkdownPreview";
import { readSourceText, writeSourceText, type SourceTextFormat } from "./sourceText";
import "./markdownEditor.css";

const MIME = "text/markdown;charset=utf-8";
const DEFAULT_NAME = "새-마크다운-문서.md";
type LocalSource = { name: string; text: string; raw: string; format: SourceTextFormat };

function create(): LocalSource {
  return { name: DEFAULT_NAME, text: "", raw: "", format: { bom: false, eol: "\n", trailingNewline: false } };
}
async function load(file: File): Promise<LocalSource> {
  if (!/\.(md|markdown)$/i.test(file.name)) throw Error("MD 또는 MARKDOWN 파일을 선택해 주세요.");
  if (file.size > MAX_BYTES) throw Error("최대 1MiB의 UTF-8 마크다운 파일을 열 수 있습니다.");
  let raw: string;
  try { raw = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer()); }
  catch { throw Error("UTF-8 마크다운 파일만 열 수 있습니다."); }
  if (raw.includes("\0")) throw Error("텍스트가 아닌 데이터가 포함된 파일은 열 수 없습니다.");
  return { name: file.name, raw, ...readSourceText(raw) };
}
function exportName(name: string) {
  const stem = name.normalize("NFC").replace(/\.(md|markdown)$/i,"").replace(/[\x00-\x1f\x7f/\\:*?"<>|]/g,"_").trim();
  return (Array.from(stem).slice(0,90).join("") || "마크다운") + "-편집본.md";
}
function download(name: string, bytes: Blob) {
  const url = URL.createObjectURL(bytes), link = document.createElement("a");
  link.href = url; link.download = name;
  document.body.appendChild(link);
  link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url),30_000);
}

export function MarkdownEditorPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const picker = useRef<HTMLInputElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const lock = useRef(false);
  const [source,setSource] = useState<LocalSource>(create);
  const [text,setText] = useState(source.text);
  const [epoch,setEpoch] = useState(0);
  const [opening,setOpening] = useState(false);
  const currentText = useRef(source.text);
  const format = useRef(source.format);
  const revision = useRef(0);
  const composing = useRef(false);
  const [preview,setPreview] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  const dirty = text !== source.text;
  const previewText = useDeferredValue(text);
  const back = "/office" + officeBoardQuery(location.search);

  useEffect(() => {
    if (!dirty) return;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload",guard);
    return () => window.removeEventListener("beforeunload",guard);
  }, [dirty]);

  function canDiscard(action: string) {
    return !dirty ? Promise.resolve(true) : confirm({
      title: action, message: "사본으로 저장하지 않은 변경이 있습니다.",
      confirmLabel: "변경 버리기", cancelLabel: "계속 편집",
    });
  }
  function change(next: string) {
    if (next === currentText.current) return;
    currentText.current = next;
    revision.current++;
    setText(next);
    setNotice(""); setError("");
  }
  function show(next: LocalSource, status: string) {
    format.current = next.format;
    composing.current = false;
    revision.current++;
    change(next.text);
    setEpoch((id) => id + 1);
    setSource(next); setError(""); setNotice(status);
  }
  async function open(file: File) {
    if (lock.current) return;
    lock.current = true; setOpening(true); setBusy(true); setError(""); setNotice("");
    try {
      const next = await load(file);
      if (await canDiscard("다른 파일을 열까요?")) show(next,"마크다운 파일을 열었습니다.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "파일을 열지 못했습니다.");
    } finally { lock.current = false; setOpening(false); setBusy(false); }
  }
  async function newDocument() {
    if (lock.current) return;
    lock.current = true;
    try {
      if (!await canDiscard("새 문서를 만들까요?")) return;
      show(create(),"비어 있는 새 마크다운 문서를 열었습니다.");
      editor.current?.focus();
    } finally { lock.current = false; }
  }
  async function goBack(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (lock.current) return;
    lock.current = true;
    try { if (await canDiscard("작업실로 돌아갈까요?")) navigate(back); }
    finally { lock.current = false; }
  }
  function save() {
    if (lock.current) return;
    if (text.includes("\0")) { setError("텍스트에서 NUL 문자를 제거해 주세요."); return; }
    // Keep mixed original line endings on a no-op save. For changed text, serialize
    // textarea LF using the chosen original EOL; honor the user's final newline.
    const raw = dirty ? writeSourceText(text, { ...source.format, trailingNewline: false }) : source.raw;
    const bytes = new Blob([raw], { type: MIME });
    if (bytes.size > MAX_BYTES) { setError("편집 사본은 최대 1MiB까지 저장할 수 있습니다."); return; }
    try {
      download(exportName(source.name), bytes);
      setSource({ ...source,text,raw }); setError(""); setNotice("마크다운 사본 다운로드를 시작했습니다. 원본은 그대로입니다.");
    } catch {
      setError("사본을 다운로드하지 못했습니다.");
    }
  }
  function insert(startToken: string, endToken = "", placeholder = "") {
    const input = editor.current;
    if (!input || busy || lock.current) return;
    const start = input.selectionStart;
    const end = input.selectionEnd;
    const selection = text.slice(start,end) || placeholder;
    const replacement = startToken + selection + endToken;
    if (text.length - (end-start) + replacement.length > MAX_BYTES) return;
    input.focus();
    input.setRangeText(replacement,start,end);
    input.setSelectionRange(start + startToken.length, start + startToken.length + selection.length);
    change(input.value);
  }

  return <main className="office-md" aria-label="마크다운 편집기">
    <OfficeEditorToolbar
      back={<a href={back} className="office-back" onClick={(e) => void goBack(e)} aria-label="작업실로 돌아가기">←</a>}
      kind="MD" name={source.name}
      ready={!busy} status={busy ? "파일 확인 중" : dirty ? "저장하지 않은 변경 있음" : "편집 가능"}
      connection={!opening && <StructuredMcpPanel key={epoch} format="markdown" model={{
        read: () => currentText.current, write: change,
        eolBytes: () => format.current.eol.length, bomBytes: () => format.current.bom ? 3 : 0,
      }} prepare={prepareMarkdown} disabled={busy} revision={() => revision.current}
        available={() => !lock.current && !composing.current}
        onEdit={() => setNotice("AI가 승인한 내용을 편집기에 적용했습니다. 저장은 직접 사본으로 받으세요.")}/>}
      actions={<>
        <button type="button" className="office-action" disabled={busy} onClick={() => void newDocument()}>새 문서</button>
        <button type="button" className="office-action" disabled={busy} onClick={() => picker.current?.click()}>MD 열기</button>
        <button type="button" className="office-action primary" disabled={busy} onClick={save}>MD 사본 저장</button>
      </>}
    />
    <input ref={picker} type="file" hidden aria-label="MD 파일 열기" accept=".md,.markdown,text/markdown"
      onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) void open(file); }}/>
    <nav className="office-md-format" aria-label="마크다운 서식">
      <button type="button" className="office-action" disabled={busy} onClick={() => insert("## ","","제목")}>제목</button>
      <button type="button" className="office-action" disabled={busy} onClick={() => insert("**","**","강조")}>굵게</button>
      <button type="button" className="office-action" disabled={busy} onClick={() => insert("- ","","항목")}>목록</button>
      <button type="button" className="office-action" disabled={busy} onClick={() => insert("```\n","\n```","코드")}>코드 블록</button>
      <button type="button" className="office-action office-md-toggle" aria-pressed={preview} onClick={() => setPreview(!preview)}>서식 미리보기</button>
    </nav>
    {error && <p role="alert" className="office-md-alert">{error}</p>}
    <p role="status" className="office-md-status">{notice || (dirty ? "저장하지 않은 변경 있음" : "UTF-8 · 브라우저에서만 편집")}</p>
    <div className={`office-md-grid${preview ? " has-preview" : ""}`}>
      <textarea ref={editor} aria-label="마크다운 원문" className="office-md-source" value={text} maxLength={MAX_BYTES}
        spellCheck={false} disabled={busy} placeholder="# 제목을 쓰고 본문을 작성하세요."
        onCompositionStart={() => { composing.current = true; revision.current++; }}
        onCompositionEnd={() => { composing.current = false; }}
        onChange={(event) => change(event.currentTarget.value)}/>
      {preview && <MarkdownPreview text={previewText}/>}
    </div>
  </main>;
}
