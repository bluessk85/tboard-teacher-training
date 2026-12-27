import { useEffect, useRef, useState } from "react";
import { ID_RE } from "@shared/officeBridge";
import { docxCommandSchema, type DocxCommand } from "@shared/officeDocxCommands";
import type { DocxApprovalPreview, DocxMcpAdapter, DocxMcpGate } from "./docxMcp";

import { OfficeMcpChrome } from "../OfficeMcpChrome";
import { officeConnectionCall, openOfficeConnection, stopOfficeConnection, type OfficeSession } from "../officeConnection";
type Job = { id: string; operation: DocxCommand; claimed: boolean };
type Connection = { session: OfficeSession; controller: AbortController; adapter?: DocxMcpAdapter; job?: Job };
type Approval = { preview: DocxApprovalPreview; decide(allow: boolean): void };
const labels: Record<DocxCommand["op"], string> = {
  "document.read": "본문 읽기", "document.find": "문구 찾기", "document.replace": "문구 바꾸기",
  "document.insert": "글자 삽입", "document.insertParagraphs": "문단 삽입",
  "document.format": "서식 적용", "table.insert": "새 표 넣기", "document.export": "DOCX 사본 다운로드",
};

function readJob(input: unknown): Job {
  const job = input as { id?: unknown; operation?: unknown } | null;
  if (!job || typeof job.id !== "string" || !ID_RE.test(job.id)) throw Error("유효하지 않은 DOCX 요청입니다.");
  return { id: job.id, operation: docxCommandSchema.parse(job.operation), claimed: false };
}

function call(conn: Connection, action: "poll" | "claim" | "reject" | "finish", body: object = {}, signal = conn.controller.signal) {
  return officeConnectionCall(conn.session, action, body, signal);
}

function stop(conn: Connection) {
  conn.adapter?.dispose();
  conn.controller.abort();
  stopOfficeConnection(conn.session);
}

function pause(signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, 2_500);
    if (signal.aborted) done();
    else signal.addEventListener("abort", done, { once: true });
  });
}

export function DocxMcpPanel({ disabled, open }: { disabled: boolean; open(gate: DocxMcpGate): DocxMcpAdapter }) {
  const [eligible, setEligible] = useState(false);
  const [starting, setStarting] = useState(false);
  const [session, setSession] = useState<OfficeSession | null>(null);
  const generation = useRef(0);
  const [status, setStatus] = useState("");
  const [approval, setApproval] = useState<Approval | null>(null);
  const live = useRef<Connection | null>(null);
  const mounted = useRef(true);
  const startingRef = useRef(false);

  useEffect(() => {
    mounted.current = true;
    const hide = () => disconnect("창을 떠나 AI 연결을 종료했습니다.");
    window.addEventListener("pagehide", hide);
    return () => {
      window.removeEventListener("pagehide", hide);
      generation.current++;
      mounted.current = false;
      if (live.current) stop(live.current);
      live.current = null;
    };
  }, []);

  const active = (conn: Connection) =>
    mounted.current && live.current === conn && !conn.controller.signal.aborted && Date.now() < conn.session.expires;

  function disconnect(message: string) {
    const conn = live.current;
    live.current = null;
    if (conn) stop(conn);
    generation.current++;
    setSession(null);
    setEligible(false);
    setApproval(null);
    setStatus(message);
  }

  async function handle(conn:Connection,job:Job) {
    try {
      const result = await conn.adapter!.run(job.operation);
      if(!active(conn))return;
      if(job.claimed)await call(conn,"finish",{jobId:job.id,ok:result.ok,result});
      else {
        const code=result.ok?"unavailable":result.code;
        const reason=code==="denied"?"declined":code==="expired"?"approval_timeout":code==="revision_changed"?"document_changed":code==="unavailable"?"unavailable":"cannot_prepare";
        await call(conn,"reject",{jobId:job.id,reason});
      }
      if(active(conn))setStatus(result.ok?"승인한 요청을 처리했습니다.":result.code==="expired"?"승인 시간이 지나 요청이 취소되었습니다. 다시 요청해 주세요.":result.code==="revision_changed"?"문서 내용이 바뀌어 요청을 실행하지 않았습니다.":result.code==="denied"?"사용자가 요청을 거절했습니다.":"요청을 적용하지 못했습니다. 지원 범위와 편집 상태를 확인해 주세요.");
    }catch {
      if(active(conn))disconnect("DOCX MCP 연결이 종료됐습니다. 승인한 요청이 있었다면 문서 화면에서 결과를 확인하세요.");
    }finally{
      if(conn.job===job)conn.job=undefined;
    }
  }
  async function watch(conn: Connection) {
    try {
      while (active(conn)) {
        const answer = await call(conn, "poll") as { pending?: unknown } | null;
        if (!active(conn)) break;
        if (answer?.pending && !conn.job) {
          const job = readJob(answer.pending);
          conn.job=job;
          // Keep the 20-second directory lease alive while approval is on screen.
          // Never start a second job while one is in review or executing.
          void handle(conn,job);
        }
        await pause(conn.controller.signal);
      }
      if (mounted.current && live.current === conn) disconnect("DOCX MCP 연결이 만료됐습니다.");
    } catch {
      if (mounted.current && live.current === conn) {
        disconnect("DOCX MCP 연결이 종료됐습니다. 승인한 요청이 있었다면 문서 화면에서 결과를 확인하세요.");
      }
    }
  }

  async function connect() {
    if (!eligible || disabled || startingRef.current || live.current) return;
    startingRef.current = true;
    const current = generation.current;
    setStarting(true);
    setStatus("");
    try {
      const session = await openOfficeConnection("docx");
      const conn: Connection = { session, controller: new AbortController() };
      if (!mounted.current || current !== generation.current) { stop(conn); return; }
      live.current = conn;
      conn.adapter = open({
        isCurrent: () => active(conn),
        isShareableDocument: () => active(conn) && eligible,
        approve: (preview, signal) => new Promise<boolean>((resolve) => {
          const decide = (allow: boolean) => {
            signal.removeEventListener("abort", cancel);
            if (mounted.current) setApproval(null);
            resolve(allow && active(conn) && !signal.aborted);
          };
          const cancel = () => decide(false);
          if (!active(conn) || signal.aborted) { cancel(); return; }
          signal.addEventListener("abort", cancel, { once: true });
          setApproval({ preview, decide });
        }),
        async claim(signal) {
          const job = conn.job;
          if (!job || !active(conn) || signal.aborted) return false;
          const reply = await call(conn, "claim", { jobId: job.id }, signal) as { job?: unknown };
          const claimed = readJob(reply.job);
          if (claimed.id !== job.id || JSON.stringify(claimed.operation) !== JSON.stringify(job.operation)) {
            disconnect("승인한 내용과 받은 요청이 달라 연결을 종료했습니다.");
            return false;
          }
          job.claimed = true;
          return active(conn);
        },
      });
      setSession(session);
      setStatus("기존 TBoard MCP에서 이 문서를 찾을 수 있습니다. 요청은 여기에서 승인하거나 거절하세요.");
      void watch(conn);
    } catch {
      if (mounted.current) disconnect("DOCX MCP 연결을 시작하지 못했습니다.");
    } finally {
      startingRef.current = false;
      if (mounted.current) setStarting(false);
    }
  }

  return <OfficeMcpChrome label="DOCX MCP" session={session} disabled={disabled} starting={starting}
    eligible={eligible} status={status} onEligible={setEligible} onConnect={() => void connect()}
    onStop={() => disconnect("DOCX MCP 연결을 종료했습니다.")}
    approval={approval ? <div className="office-mcp-job" role="region" aria-label="DOCX MCP 요청 승인">
      <strong>{labels[approval.preview.op]}</strong>
      {approval.preview.textToShare !== undefined
        ? <p>승인하면 아래 내용만 연결한 MCP로 전달됩니다. 개인정보가 있으면 거절하세요.</p>
        : <p>승인하면 아래 작업을 수행합니다. 원본 파일은 변경하지 않습니다.</p>}
      <pre>{JSON.stringify(approval.preview.textToShare ?? approval.preview.change, null, 2)}</pre>
      <div className="office-mcp-actions">
        <button type="button" className="office-action primary" disabled={disabled} onClick={() => approval.decide(true)}>승인</button>
        <button type="button" className="office-action" onClick={() => approval.decide(false)}>거절</button>
        <button type="button" className="office-action" onClick={() => disconnect("DOCX MCP 연결을 종료했습니다.")}>연결 종료</button>
      </div>
    </div> : undefined}
  />;
}
