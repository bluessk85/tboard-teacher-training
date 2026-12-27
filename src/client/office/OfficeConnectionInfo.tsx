import { useEffect, useState } from "react";
import "./officeConnection.css";
import type { OfficeSession } from "./officeConnection";

export function OfficeConnectionInfo({ session, onStop }: { session: OfficeSession; onStop(): void }) {
  const [copied, setCopied] = useState("");
  const [remaining,setRemaining]=useState(()=>Math.max(0,Math.ceil((session.expires-Date.now())/1000)));
  useEffect(()=>{const tick=()=>setRemaining(Math.max(0,Math.ceil((session.expires-Date.now())/1000)));tick();const id=setInterval(tick,1000);return()=>clearInterval(id)},[session.expires]);
  const legacy=session.format==="hwp"||session.format==="docx"||session.format==="xlsx"||session.format==="pptx";
  const name={hwp:"한글",docx:"DOCX",xlsx:"XLSX",pptx:"PPTX",markdown:"마크다운",mindmap:"마인드맵",pdf:"PDF",whiteboard:"화이트보드"}[session.format];
  const time=Math.floor(remaining/60)+":"+String(remaining%60).padStart(2,"0");
  return <div className="office-connection-info">
    <strong>{session.label || "수동 코드 연결"}</strong>
    <span> · 현 문서만 연결됨 · 남은 시간 {time}</span>
    <button type="button" onClick={onStop}>연결 종료</button>
    <details>
      <summary>{legacy?"수동 연결 코드":"문서 연결 ID (여러 문서를 구분할 때)"}</summary>
      {!legacy&&<small>AI가 문서를 자동으로 찾습니다. ID는 필요한 경우에만 복사하세요.</small>}
      <code aria-label={legacy?name+" MCP 연결 코드":name+" MCP 문서 ID"}>{session.id}</code>
      <button type="button" onClick={() => void navigator.clipboard.writeText(session.id).then(() => setCopied("복사했습니다.")).catch(() => setCopied("코드를 직접 복사하세요."))}>코드 복사</button>
      {copied && <span role="status">{copied}</span>}
    </details>
  </div>;
}
