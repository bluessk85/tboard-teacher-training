import { useEffect, useRef, useState } from "react";
import { ID_RE } from "@shared/officeBridge";
import { parseStructuredCommand, type StructuredFormat } from "@shared/officeStructuredCommands";
import { OfficeMcpChrome } from "../OfficeMcpChrome";
import { officeConnectionCall, openOfficeConnection, stopOfficeConnection, type OfficeSession } from "../officeConnection";
import type { StructuredPreparation } from "./structuredEditing";

const APPROVAL_MS = 50_000;
type Connection = { session: OfficeSession; controller: AbortController; job: string | null };
type Approval = { label: string; reads: boolean; preview: object; deadline: number; decide(allow: boolean): void };
type ApprovalDecision="approved"|"declined"|"approval_timeout"|"unavailable";
type Job = { id: string; operation: unknown };

function isJob(value: unknown): value is Job {
  if (!value || typeof value !== "object") return false;
  const job = value as Partial<Job>;
  return typeof job.id === "string" && ID_RE.test(job.id) && job.operation !== undefined;
}
function ask(signal: AbortSignal, show: (decide: Approval["decide"],deadline:number) => void) {
  return new Promise<ApprovalDecision>((resolve) => {
    if (signal.aborted) { resolve("unavailable"); return; }
    let settled=false;
    const deadline=Date.now()+APPROVAL_MS;
    const finish = (decision: ApprovalDecision) => {
      if(settled)return;
      settled=true;
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      resolve(signal.aborted?"unavailable":decision);
    };
    const cancel = () => finish("unavailable");
    const timer = setTimeout(()=>finish("approval_timeout"), APPROVAL_MS);
    signal.addEventListener("abort", cancel, { once: true });
    show(allow=>finish(allow?"approved":"declined"),deadline);
  });
}

function ApprovalTimer({deadline}:{deadline:number}) {
  const [remaining,setRemaining]=useState(Math.max(0,Math.ceil((deadline-Date.now())/1000)));
  useEffect(()=>{
    const tick=()=>setRemaining(Math.max(0,Math.ceil((deadline-Date.now())/1000)));
    tick();const id=setInterval(tick,500);return()=>clearInterval(id);
  },[deadline]);
  return <span className="office-mcp-countdown">승인 남은 시간 {remaining}초</span>;
}

export function StructuredMcpPanel<Model>({ format, model, disabled, prepare, revision, available, onEdit }: {
  format: StructuredFormat; model: Model; disabled: boolean; prepare: StructuredPreparation<Model>;
  revision(): number; available(): boolean; onEdit(): void;
}) {
  const latest=useRef({model,disabled,prepare,revision,available,onEdit});
  latest.current={model,disabled,prepare,revision,available,onEdit};
  const [eligible, setEligible] = useState(false);
  const [starting, setStarting] = useState(false);
  const [session, setSession] = useState<OfficeSession | null>(null);
  const [approval, setApproval] = useState<Approval | null>(null);
  const [status, setStatus] = useState("");
  const live = useRef<Connection | null>(null);
  const mounted = useRef(false);
  const startGeneration = useRef(0);
  const connecting = useRef(false);
  const title = format.toUpperCase();

  function shutdown(conn: Connection) {
    conn.controller.abort();
    stopOfficeConnection(conn.session);
  }

  function disconnect(message: string) {
    startGeneration.current++;
    const conn = live.current;
    live.current = null;
    if (conn) shutdown(conn);
    if (!mounted.current) return;
    setSession(null);
    setApproval(null);
    setEligible(false);
    setStatus(message);
  }

  useEffect(() => {
    mounted.current = true;
    const leave = () => disconnect("이 문서의 AI 연결을 종료했습니다.");
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      mounted.current = false;
      disconnect("");
    };
  }, []);

  const active = (conn: Connection) => mounted.current && conn === live.current &&
    !conn.controller.signal.aborted && Date.now() < conn.session.expires;

  async function handle(conn: Connection, job: Job) {
    const call = <T,>(action: "claim" | "reject" | "finish", extra: object = {}) =>
      officeConnectionCall<T>(conn.session, action, { jobId: job.id, ...extra }, conn.controller.signal);
    const requestProps=latest.current;
    const before = requestProps.revision();
    const current = () => active(conn) && !latest.current.disabled && latest.current.available() && before === latest.current.revision();
    let work;
    let command;
    try {
      command = parseStructuredCommand(format, job.operation);
      if (current()) work = await requestProps.prepare(requestProps.model, command);
    } catch { /* Do not disclose locked content or a mismatching value. */ }
    if (!active(conn)) return;
    if (!work || !current()) {
      const reason=!current()?"document_changed":"cannot_prepare";
      await call("reject",{reason});
      if (active(conn)) setStatus(reason==="document_changed"?"문서 또는 편집 상태가 바뀌었습니다. 새 요청을 보내세요.":"이 작업을 준비할 수 없습니다. 입력이나 편집을 마친 뒤 다시 요청해 주세요.");
      return;
    }

    const decision = await ask(conn.controller.signal, (decide,deadline) => setApproval({ ...work, decide,deadline }));
    if (!active(conn)) return;
    setApproval(null);
    if (decision !== "approved" || !current()) {
      const reason=decision!=="approved"?decision:"document_changed";
      await call("reject",{reason});
      if (active(conn)) setStatus(reason==="approval_timeout"?"승인 시간이 지나 요청이 취소되었습니다. 다시 요청해 주세요.":reason==="declined"?"사용자가 요청을 거절했습니다.":"문서 상태가 바뀌어 요청을 실행하지 않았습니다. 다시 요청해 주세요.");
      return;
    }
    const { job: claimed } = await call<{ job: unknown }>("claim");
    if (!active(conn)) return;
    if (!isJob(claimed) || claimed.id !== job.id ||
        JSON.stringify(parseStructuredCommand(format, claimed.operation)) !== JSON.stringify(command)) {
      disconnect("승인한 요청과 실행 요청이 달라 연결을 종료했습니다.");
      return;
    }
    let result: { ok: true; data: object } | { ok: false; code: "stale" | "invalid" };
    if (!current()) result = { ok: false, code: "stale" };
    else {
      try {
        const data = await work.apply();
        if (!active(conn)) return;
        result = { ok: true, data };
        if ("changed" in data && data.changed === true) latest.current.onEdit();
      } catch { result = { ok: false, code: "invalid" }; }
    }
    if (!active(conn)) return;
    await call("finish", { ok: result.ok, result });
    if (active(conn)) setStatus(result.ok ? "승인한 요청을 적용했습니다. 저장은 직접 사본으로 받으세요." : "요청을 적용하지 않았습니다.");
  }

  useEffect(() => {
    const conn = live.current;
    if (!session || !conn || conn.session !== session) return;
    let timer: ReturnType<typeof setTimeout>;
    const expires = setTimeout(() => {
      if (mounted.current && live.current === conn) disconnect("AI 연결 시간이 끝났습니다.");
    }, Math.max(0, conn.session.expires - Date.now()));
    let disposed = false;
    async function poll(value: Connection) {
      if (disposed) return;
      if (!active(value)) {
        if (mounted.current && live.current === value) disconnect("AI 연결 시간이 끝났습니다.");
        return;
      }
      try {
        const { pending } = await officeConnectionCall<{ pending: unknown }>(value.session, "poll", {}, value.controller.signal);
        if (!active(value) || disposed) return;
        if (isJob(pending) && !value.job) {
          value.job = pending.id;
          void handle(value, pending).catch(() => {
            if (active(value)) disconnect("문서 연결이 끝났습니다. 편집 화면에서 결과를 확인하세요.");
          }).finally(() => { value.job = null; });
        }
        // Keep the directory lease alive even while the user is reviewing.
        timer = setTimeout(() => void poll(value), 2500);
      } catch {
        if (mounted.current && live.current === value) disconnect("AI 연결이 만료되었거나 종료됐습니다.");
      }
    }
    void poll(conn);
    return () => { disposed = true; clearTimeout(timer); clearTimeout(expires); };
  }, [session]);

  async function connect() {
    if (disabled || !eligible || live.current || connecting.current) return;
    connecting.current = true;
    const generation = startGeneration.current;
    setStarting(true);
    try {
      const next = await openOfficeConnection(format);
      const conn = { session: next, controller: new AbortController(), job: null };
      if (!mounted.current || generation !== startGeneration.current || !latest.current.available()) { shutdown(conn); return; }
      live.current = conn;
      setSession(next);
      setStatus("연결됐습니다. 기존 TBoard MCP에서 이 문서를 찾을 수 있습니다.");
    } catch {
      if (mounted.current && generation === startGeneration.current) setStatus("AI 연결에 실패했습니다.");
    } finally {
      connecting.current = false;
      if (mounted.current) setStarting(false);
    }
  }

  return <OfficeMcpChrome label={title + " MCP"} session={session} disabled={disabled} starting={starting}
    eligible={eligible} status={status} onEligible={setEligible} onConnect={() => void connect()}
    onStop={() => disconnect("AI 연결을 종료했습니다.")}
    approval={approval && <div className="office-mcp-job" role="region" aria-label={title + " MCP 요청 승인"}>
      <div className="office-mcp-approval-head"><strong>{approval.label}</strong><ApprovalTimer deadline={approval.deadline}/></div>
      <p>{approval.reads ? "승인하면 아래 내용만 MCP에 전달됩니다." : "승인하면 편집 중인 문서가 바뀝니다. 원본은 저장하지 않습니다."}</p>
      <pre>{JSON.stringify(approval.preview, null, 2)}</pre>
      <div className="office-mcp-actions">
        <button type="button" className="office-action primary" disabled={disabled} onClick={() => approval.decide(true)}>승인</button>
        <button type="button" className="office-action" onClick={() => approval.decide(false)}>거절</button>
        <button type="button" className="office-action" onClick={() => disconnect("AI 연결을 종료했습니다.")}>연결 종료</button>
      </div>
    </div>} />;
}
