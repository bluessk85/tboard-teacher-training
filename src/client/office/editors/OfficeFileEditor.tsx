import { useEffect, useRef, useState, type ComponentType } from "react";
import { useLocation } from "react-router-dom";
import { useConfirm } from "../../lib/confirm";
import { OfficeEditorToolbar } from "../OfficeEditorToolbar";
import { officeBoardQuery } from "../officeNavigation";
import { StructuredMcpPanel } from "./StructuredMcpPanel";
import type { StructuredPreparation } from "./structuredEditing";
import type { LocalOfficeFormat } from "./officePackage";
import "./officeFileEditor.css";

type Edition = { save(): Promise<Uint8Array> };
type SurfaceProps<Model> = { model: Model; onChange(): void; remoteRevision: number };
const mime: Record<LocalOfficeFormat, string> = {
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

function download(format: LocalOfficeFormat, name: string, bytes: Uint8Array) {
  const url = URL.createObjectURL(new Blob([bytes.slice().buffer], { type: mime[format] }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name.slice(0, -(format.length + 1)) + "-편집본." + format;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function OfficeFileEditor<Model extends Edition>({ format, title, description, open, Surface, prepare }: {
  format: LocalOfficeFormat; title: string; description: string;
  open(file: File): Promise<Model>; Surface: ComponentType<SurfaceProps<Model>>; prepare: StructuredPreparation<Model>;
}) {
  const query = officeBoardQuery(useLocation().search);
  const confirm = useConfirm();
  const input = useRef<HTMLInputElement>(null);
  const surface = useRef<HTMLFieldSetElement>(null);
  const unchanged = useRef(0);
  const version = useRef(0);
  const sequence = useRef(0);
  const working = useRef(false);
  const [loaded, setLoaded] = useState<{ name: string; model: Model; id: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [opening, setOpening] = useState(false);
  const [remoteRevision, setRemoteRevision] = useState(0);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const label = format.toUpperCase();

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (unchanged.current === version.current) return;
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  // Some browsers do not move focus from an input when a toolbar button is clicked.
  function commitFocusedCell() {
    const focused = document.activeElement;
    if (focused instanceof HTMLInputElement && surface.current?.contains(focused)) focused.blur();
  }

  function showPicker() {
    commitFocusedCell();
    input.current?.click();
  }

  async function choose(file?: File) {
    if (!file || working.current) return;
    commitFocusedCell();
    working.current = true;
    try {
      if (version.current !== unchanged.current && !await confirm({
        title: `다른 ${label}를 여시겠어요?`,
        message: "현재 파일에 저장하지 않은 변경이 있습니다. 계속하면 사본으로 받지 않은 변경을 잃습니다.",
        confirmLabel: "다른 파일 열기",
      })) return;
      setBusy(true);
      setOpening(true);
      setError("");
      setNotice(`${label} 파일을 확인하는 중입니다.`);
      const model = await open(file);
      version.current = 0;
      unchanged.current = 0;
      setLoaded({ name: file.name, model, id: ++sequence.current });
      setNotice("");
    } catch (e) {
      setNotice("");
      setError(e instanceof Error ? e.message : "파일을 열지 못했습니다.");
    } finally {
      setOpening(false);
      setBusy(false);
      working.current = false;
    }
  }

  async function save() {
    if (!loaded || working.current) return;
    commitFocusedCell();
    working.current = true;
    setError("");
    setBusy(true);
    setNotice("사본을 만드는 중입니다.");
    const savedVersion = version.current;
    try {
      const bytes = await loaded.model.save();
      download(format, loaded.name, bytes);
      unchanged.current = savedVersion;
      setNotice(`${label} 사본 다운로드를 시작했습니다. 원본은 변경하지 않았습니다.`);
    } catch (e) {
      setNotice("");
      setError(e instanceof Error ? e.message : "사본을 저장하지 못했습니다.");
    } finally {
      setBusy(false);
      working.current = false;
    }
  }

  return <main className="office-format-editor">
    <h1 className="office-visually-hidden">{title}</h1>
    <OfficeEditorToolbar kind={label} name={loaded?.name ?? "열린 문서 없음"} ready={!!loaded && !busy}
      status={busy ? "파일 처리 중" : loaded ? "편집 준비 완료" : "열린 문서 없음"}
      back={<a className="office-back" href={`/office${query}`} aria-label="오피스 작업실로 돌아가기" title="오피스 작업실로 돌아가기">←</a>}
      actions={<>
        <button className="office-action" type="button" disabled={busy} onClick={showPicker}>{label} 열기</button>
        <button className="office-action primary" type="button" disabled={!loaded || busy} onClick={() => void save()}>{label} 사본 저장</button>
      </>}
      connection={loaded && !opening && <StructuredMcpPanel key={loaded.id} format={format} model={loaded.model} disabled={busy}
        prepare={prepare} revision={() => version.current} available={() => !working.current}
        onEdit={() => { version.current++; setRemoteRevision((current) => current + 1); setNotice(""); }} />}
    />
    <input ref={input} type="file" hidden accept={`.${format},${mime[format]}`} aria-label={`${label} 파일 열기`} onChange={(e) => {
      const file = e.currentTarget.files?.[0];
      e.currentTarget.value = "";
      void choose(file);
    }} />
    {loaded ? <fieldset ref={surface} className="office-format-surface" disabled={busy} aria-label={`${label} 편집 영역`}>
      <Surface key={loaded.id} model={loaded.model} remoteRevision={remoteRevision} onChange={() => { version.current++; setNotice(""); }} />
    </fieldset> : <div className="office-format-start">
      <section>
        <p>티보드 오피스 · {label} 편집 실험판</p>
        <h2>{title}</h2>
        <p>{description}</p>
        <button className="office-action primary" type="button" disabled={busy} onClick={showPicker}>파일 선택</button>
        <small>25 MiB 이하 · 파일은 브라우저에서만 처리 · 원본은 그대로 유지</small>
      </section>
    </div>}
    {error && <p className="office-format-toast" role="alert">{error}</p>}
    {!error && notice && <p className="office-format-toast" role="status">{notice}</p>}
  </main>;
}
