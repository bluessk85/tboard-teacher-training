import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { OfficeConnectionInfo } from "./OfficeConnectionInfo";
import type { OfficeSession } from "./officeConnection";
import "./officeToolbar.css";

export function OfficeMcpChrome({ label, session, disabled, starting, eligible, automatic, status, approval, onEligible, onConnect, onStop, options }: {
  label: string; session: OfficeSession | null; disabled: boolean; starting: boolean; eligible: boolean;
  automatic?: boolean; status: string; approval?: ReactNode; options?: ReactNode;
  onEligible(checked: boolean): void; onConnect(): void; onStop(): void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [dismissedStatus,setDismissedStatus]=useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const settingsId = useId();
  const showSettings = expanded && !approval;
  const feedback=!!status&&!showSettings&&!approval&&dismissedStatus!==status;
  const urgent=/실패|오류|거절|취소|만료|바뀌|하지 않았|않았습니다|없습니다|종료|제한/.test(status);
  useEffect(()=>{setDismissedStatus("");if(!status||urgent)return;const id=setTimeout(()=>setDismissedStatus(status),7000);return()=>clearTimeout(id)},[status,urgent]);
  function close() { setExpanded(false); trigger.current?.focus(); }

  useEffect(() => {
    if (!showSettings) return;
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [showSettings]);

  return <aside className="office-mcp" aria-label={label}>
    <button ref={trigger} type="button" className={`office-action office-mcp-trigger ${session ? "connected" : ""}`}
      aria-expanded={showSettings} aria-controls={showSettings ? settingsId : undefined} disabled={!!approval || (!session && disabled)}
      title={session ? `${session.label} · ${automatic ? "자동 실행" : "개별 승인"}` : "현재 문서 AI 연결 설정"}
      onClick={() => setExpanded((previous) => !previous)}>
      <span className="office-mcp-light" aria-hidden="true" />
      {session ? "AI 연결됨" : "AI 연결"}{session && <small>{automatic ? "자동" : "승인"}</small>}
    </button>
    {showSettings && <div id={settingsId} className="office-mcp-popover" role="region" aria-label="AI 연결 설정">
      <div className="office-mcp-popover-head"><strong>AI 연결 설정</strong>
        <button type="button" className="office-action" aria-label="연결 설정 닫기" onClick={close}>×</button>
      </div>
      {session ? <>
        <p>기존 TBoard MCP에서 아래 표시 이름으로 이 문서를 선택합니다.</p>
        <OfficeConnectionInfo session={session} onStop={() => { onStop(); close(); }} />
        {options}
      </> : <>
        <p>이 문서만 최대 5분 동안 발견할 수 있습니다. 개인·학생 정보와 학교 비공개 문서는 연결하지 마세요.</p>
        <label><input type="checkbox" checked={eligible} disabled={starting || disabled} onChange={(e) => onEligible(e.target.checked)} /> 공개·가상 문서만 연결합니다</label>
        <button type="button" className="office-action primary" disabled={!eligible || disabled || starting} onClick={onConnect}>현재 문서 연결</button>
      </>}
      <p className="office-mcp-message" role="status">{status}</p>
    </div>}
    {feedback ? <div className={"office-mcp-feedback"+(urgent?" urgent":"")} role="status">
      <span>{status}</span><button type="button" aria-label="AI 상태 알림 닫기" onClick={()=>setDismissedStatus(status)}>×</button>
    </div> : !showSettings && <span className="office-visually-hidden" role="status">{status}</span>}
    {approval}
  </aside>;
}
