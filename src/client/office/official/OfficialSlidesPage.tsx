import { useEffect, useRef, useState, type MouseEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useConfirm } from "../../lib/confirm";
import { OfficeEditorToolbar } from "../OfficeEditorToolbar";
import { officeBoardQuery } from "../officeNavigation";
import { StructuredMcpPanel } from "../editors/StructuredMcpPanel";
import type { StructuredPreparation } from "../editors/structuredEditing";
import { connectSlideFrame, type CopyVersion, type SlideFrame } from "./slideFrame";
import "./officialSlides.css";

const FRAME_TITLE = "이음오피스 프레젠테이션 편집기";
const STUDIO = "/office-official-slides/index.html";
const prepareSlides: StructuredPreparation<{ port: SlideFrame; epoch: number }> = async ({ port, epoch }, command) => {
  if (command.op !== "slide.list" && command.op !== "slide.read" && command.op !== "slide.replace") throw Error("지원하지 않는 프레젠테이션 명령");
  const expected = port.state();
  if (!expected?.ready || expected.epoch !== epoch) throw Error("열린 문서가 바뀌었습니다.");
  const work = await port.request("preview", command, expected) as { label?: unknown; reads?: unknown; preview?: unknown };
  if (typeof work.label !== "string" || typeof work.reads !== "boolean" || !work.preview || typeof work.preview !== "object") throw Error("미리보기 형식 오류");
  const { label, reads, preview } = work;
  return { label, reads, preview, apply: () => port.request("execute", command, expected) };
};

export function OfficialSlidesPage() {
  const query = officeBoardQuery(useLocation().search);
  const confirm = useConfirm();
  const navigate = useNavigate();
  const frame = useRef<HTMLIFrameElement>(null);
  const port = useRef<SlideFrame | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const generation = useRef(0);
  const [active, setActive] = useState<{ port: SlideFrame; epoch: number; generation: number; ready: boolean } | null>(null);
  const [frameFailed, setFrameFailed] = useState(false);
  const [copy, setCopy] = useState<{ name: string; url: string; version: CopyVersion } | null>(null);
  const copyUrl = useRef<string | null>(null);
  const copyEpoch = useRef<number | null>(null);

  function clearCopy() {
    if (copyUrl.current) URL.revokeObjectURL(copyUrl.current);
    copyUrl.current = null; copyEpoch.current = null; setCopy(null);
  }
  function receiveCopy(name: string, bytes: Uint8Array, version: CopyVersion) {
    clearCopy();
    const url = URL.createObjectURL(new Blob([new Uint8Array(bytes).buffer], {
      type: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    }));
    copyUrl.current = url; copyEpoch.current = version.epoch; setCopy({ name, url, version });
  }

  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!port.current?.state()?.dirty) return;
      event.preventDefault(); event.returnValue = true;
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      if (timer.current) clearTimeout(timer.current);
      port.current?.close(); port.current = null;
      if (copyUrl.current) URL.revokeObjectURL(copyUrl.current);
    };
  }, []);
  function loaded() {
    if (timer.current) clearTimeout(timer.current);
    port.current?.close(); port.current = null; setActive(null); setFrameFailed(false); clearCopy();
    const target = frame.current?.contentWindow;
    if (!target) return;
    const g = ++generation.current;
    try {
      const nextPort = connectSlideFrame(target, ({ epoch, ready }) => {
        if (port.current !== nextPort) return;
        if (timer.current) clearTimeout(timer.current);
        if (copyEpoch.current !== null && copyEpoch.current !== epoch) clearCopy();
        setActive((old) => old?.port === nextPort && old.epoch === epoch && old.ready === ready
          ? old : { port: nextPort, epoch, generation: g, ready });
      }, receiveCopy);
      port.current = nextPort;
      timer.current = setTimeout(() => { if (port.current === nextPort && !nextPort.state()) setFrameFailed(true); }, 7_000);
    } catch { setFrameFailed(true); }
  }
  function version(editor: SlideFrame, epoch: number) {
    const value = editor.state();
    return editor === port.current && value?.epoch === epoch && value.ready ? value.revision : -1;
  }

  async function leave(event: MouseEvent<HTMLAnchorElement>, path: string) {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !port.current?.state()?.dirty) return;
    event.preventDefault();
    if (await confirm({ title: "프레젠테이션을 닫을까요?", message: "내려받지 않은 수정 사항이 있습니다.",
      confirmLabel: "변경 버리기", cancelLabel: "계속 편집" })) navigate(path);
  }

  return <main className="office-slides-native">
    <h1 className="office-visually-hidden">프레젠테이션 · 공식 렌더러</h1>
    <OfficeEditorToolbar back={<Link className="office-back" to={"/office" + query} aria-label="오피스 작업실로 돌아가기" onClick={(event) => void leave(event, "/office" + query)}>←</Link>}
      kind="PPTX" name="프레젠테이션 · 공식 렌더러" ready={!!active?.ready}
      status={active?.ready ? "현재 문서 편집 가능" : "열린 문서 확인 중"}
      actions={<>{copy && <a className="office-action primary" href={copy.url} download={copy.name} onClick={() => port.current?.confirmDownload(copy.version)}>PPTX 다운로드</a>}
        <Link className="office-action" to={"/office/pptx" + query} onClick={(event) => void leave(event, "/office/pptx" + query)}>간편 편집기</Link></>}
      connection={active && <StructuredMcpPanel key={active.generation + ":" + active.epoch} format="pptx" model={active}
        disabled={!active.ready} prepare={prepareSlides} onEdit={() => {}}
        revision={() => version(active.port, active.epoch)}
        available={() => version(active.port, active.epoch) >= 0} />}
    />
    {frameFailed && <p role="alert" className="office-slides-native-alert">공식 편집기를 불러오지 못했습니다. 위의 간편 편집기로 돌아갈 수 있습니다.</p>}
    <iframe ref={frame} title={FRAME_TITLE} src={STUDIO} onLoad={loaded}
      sandbox="allow-scripts allow-modals" referrerPolicy="no-referrer" />
  </main>;
}
