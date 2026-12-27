import { useEffect, useRef, useState, type MouseEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useConfirm } from "../../lib/confirm";
import { OfficeEditorToolbar } from "../OfficeEditorToolbar";
import { officeBoardQuery } from "../officeNavigation";
import { StructuredMcpPanel } from "../editors/StructuredMcpPanel";
import type { StructuredPreparation } from "../editors/structuredEditing";
import "../officeToolbar.css";
import "./officialSheets.css";

type SheetsState = {
  epoch: number;
  revision: number;
  name: string;
  ready: boolean;
  dirty: boolean;
  sheetCount: number;
};

type SheetsBridge = {
  state(): SheetsState;
  isDirty(): boolean;
  menu(action: "new" | "open" | "save" | "save-as"): boolean;
  openBytes(name: string, bytes: Uint8Array): boolean;
  previewMcp(command: unknown, expectedEpoch: number): Promise<{
    label: string;
    reads: boolean;
    preview: Record<string, unknown>;
  }>;
  executeMcp(command: unknown, expectedEpoch: number): Promise<Record<string, unknown>>;
};

type ActiveSheetsModel = {
  bridge: SheetsBridge;
  epoch: number;
};

const FRAME_TITLE = "이음오피스 스프레드시트 실제 편집기";
const STUDIO_URL = "/office-official-sheets/index.html";

const prepareOfficialXlsx: StructuredPreparation<ActiveSheetsModel> = async ({ bridge, epoch }, command) => {
  if (command.op !== "sheet.list" && command.op !== "cell.read" && command.op !== "cell.replace") {
    throw Error("지원하지 않는 XLSX 명령");
  }
  const current = bridge.state();
  if (!current.ready || current.epoch !== epoch) {
    throw Error("열린 문서가 바뀌었습니다.");
  }
  const work = await bridge.previewMcp(command, epoch);
  return {
    label: work.label,
    reads: work.reads,
    preview: work.preview,
    apply: () => bridge.executeMcp(command, epoch),
  };
};

export function OfficialSheetsPage() {
  const query = officeBoardQuery(useLocation().search);
  const navigate = useNavigate();
  const confirm = useConfirm();
  const frame = useRef<HTMLIFrameElement>(null);
  const [state, setState] = useState<SheetsState>({
    epoch: 0,
    revision: 0,
    name: "새 통합 문서.xlsx",
    ready: false,
    dirty: false,
    sheetCount: 0,
  });
  const [notice, setNotice] = useState<{ text: string; isError: boolean } | null>(null);
  const [frameFailed, setFrameFailed] = useState(false);

  const getBridge = (): SheetsBridge | null =>
    (frame.current?.contentWindow as (Window & { tboardSheetsBridge?: SheetsBridge }) | null)?.tboardSheetsBridge ?? null;

  useEffect(() => {
    let settled = false;
    const sync = () => {
      const b = getBridge();
      if (!b) return;
      const next = b.state();
      if (next.ready) {
        settled = true;
        setFrameFailed(false);
      }
      setState((prev) =>
        prev.epoch === next.epoch &&
        prev.revision === next.revision &&
        prev.name === next.name &&
        prev.ready === next.ready &&
        prev.dirty === next.dirty &&
        prev.sheetCount === next.sheetCount
          ? prev
          : next,
      );
    };
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== frame.current?.contentWindow) return;
      if (event.data?.type === "tboard-sheets-state") {
        sync();
      } else if (event.data?.type === "tboard-sheets-status" && typeof event.data.message === "string") {
        setNotice({ text: event.data.message.slice(0, 240), isError: event.data.isError === true });
      }
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (getBridge()?.isDirty()) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    const poll = setInterval(sync, 300);
    const failTimer = setTimeout(() => {
      if (!settled && !getBridge()?.state()?.ready) setFrameFailed(true);
    }, 20_000);
    window.addEventListener("message", onMessage);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      clearInterval(poll);
      clearTimeout(failTimer);
      window.removeEventListener("message", onMessage);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), notice.isError ? 7000 : 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  function menu(action: "new" | "open" | "save") {
    const b = getBridge();
    if (!b || !b.menu(action)) {
      setNotice({ text: "편집기를 준비하고 있습니다.", isError: false });
    }
  }

  async function leave(event: MouseEvent<HTMLAnchorElement>, path: string) {
    if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !getBridge()?.isDirty()) return;
    event.preventDefault();
    if (
      await confirm({
        title: "스프레드시트를 닫을까요?",
        message: "저장하지 않은 수정 사항이 있습니다.",
        confirmLabel: "변경 버리기",
        cancelLabel: "계속 편집",
      })
    ) {
      navigate(path);
    }
  }

  const liveBridge = getBridge();
  const activeModel: ActiveSheetsModel | null =
    liveBridge && state.ready && state.epoch > 0 ? { bridge: liveBridge, epoch: state.epoch } : null;

  return (
    <main className="office-editor-shell office-sheets-native">
      <h1 className="office-visually-hidden">스프레드시트 · 공식 렌더러</h1>
      <OfficeEditorToolbar
        back={
          <Link
            className="office-back"
            to={"/office" + query}
            title="오피스로 돌아가기"
            aria-label="오피스 작업실로 돌아가기"
            onClick={(event) => void leave(event, "/office" + query)}
          >
            ←
          </Link>
        }
        kind="XLSX"
        name={state.name}
        ready={state.ready}
        status={state.ready ? "실제 이음오피스 스프레드시트 · 브라우저 사본 저장" : "편집기 준비 중"}
        actions={
          <>
            <button type="button" className="office-action" disabled={!state.ready} onClick={() => menu("new")}>
              새 문서
            </button>
            <button type="button" className="office-action" disabled={!state.ready} onClick={() => menu("open")}>
              파일 열기
            </button>
            <button type="button" className="office-action primary" disabled={!state.ready} onClick={() => menu("save")}>
              XLSX 저장
            </button>
            <Link
              className="office-action"
              to={"/office/xlsx" + query}
              onClick={(event) => void leave(event, "/office/xlsx" + query)}
            >
              간편 편집기
            </Link>
          </>
        }
        connection={
          activeModel && (
            <StructuredMcpPanel
              key={state.epoch}
              format="xlsx"
              model={activeModel}
              disabled={!state.ready}
              prepare={prepareOfficialXlsx}
              onEdit={() => {}}
              revision={() => {
                const b = getBridge();
                const cur = b?.state();
                return b === activeModel.bridge && cur?.ready && cur.epoch === activeModel.epoch ? cur.revision : -1;
              }}
              available={() => {
                const b = getBridge();
                const cur = b?.state();
                return !!(b === activeModel.bridge && cur?.ready && cur.epoch === activeModel.epoch);
              }}
            />
          )
        }
      />
      {frameFailed && (
        <p role="alert" className="office-sheets-native-alert">
          공식 스프레드시트 편집기를 불러오지 못했습니다. 위의 간편 편집기로 이동해 작업할 수 있습니다.
        </p>
      )}
      <div className="office-sheets-native-stage">
        <iframe
          ref={frame}
          title={FRAME_TITLE}
          src={STUDIO_URL}
          sandbox="allow-scripts allow-same-origin allow-downloads allow-modals"
          referrerPolicy="no-referrer"
        />
        {notice && (
          <div
            role={notice.isError ? "alert" : "status"}
            className={notice.isError ? "office-sheets-native-toast error" : "office-sheets-native-toast"}
          >
            {notice.text}
          </div>
        )}
      </div>
    </main>
  );
}
