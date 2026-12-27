import { useEffect, useRef, useState } from 'react';
import type { RhwpEditor } from '@rhwp/editor';
import { type OfficeJob, type OfficeOperation } from '@shared/officeBridge';
import { OfficeMcpChrome } from './OfficeMcpChrome';
import { officeConnectionCall, openOfficeConnection, stopOfficeConnection, type OfficeSession } from './officeConnection';
const actionLabels:Record<string,string>={read_text:'문서 본문 읽기',find_text:'텍스트 찾기',list_tables:'표 목록 읽기',read_table:'표 읽기',list_fields:'누름틀·필드 목록 읽기',check_layout:'표 레이아웃 점검',replace_text:'특정 문구 수정',replace_all:'모든 일치 문구 수정',insert_paragraphs:'문단 삽입',insert_table:'표 삽입',fill_field:'필드 채우기',fill_cells:'표의 셀 채우기'};
const reading=new Set(['read_text','find_text','list_tables','read_table','list_fields','check_layout']);
async function execute(editor:RhwpEditor,op:OfficeOperation){
 const a=op.args;const invoke=(name:string,args:unknown[]=[])=>editor.plugins.invoke('ieum-agent',name,args);
 switch(op.action){
 case 'read_text': {const t=String(await invoke('readText'));return {text:t.slice(0,40000),truncated:t.length>40000};}
 case 'find_text':return invoke('findText',[a.find]);case 'list_tables':return invoke('listTables');case 'read_table':return invoke('readTable',[a.table,a.fromRow??null]);case 'list_fields':return invoke('listFields');case 'check_layout':return invoke('checkLayout');
 case 'replace_text':return invoke('replaceText',[a.find,a.replacement,a.occurrence??null]);case 'replace_all':return invoke('replaceAllText',[a.find,a.replacement]);
 case 'insert_paragraphs':return invoke('insertParagraphs',[a.anchor??'',a.occurrence??null,a.where,a.paragraphs]);
 case 'insert_table':return invoke('insertTable',[a.anchor??'',a.occurrence??null,a.where,a.rows,a.header??null]);
 case 'fill_field':return invoke('fillField',[a.field,a.value]);case 'fill_cells':return invoke('fillCells',[a.table,a.cells,a.overwrite===true]);
 }
}

export function OfficeMcpPanel({editor,disabled}:{editor:RhwpEditor|null;disabled:boolean}){
  const [session, setSession] = useState<OfficeSession | null>(null);
  const [job, setJob] = useState<OfficeJob | null>(null);
  const [status, setStatus] = useState('');
  const [eligible, setEligible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [automatic, setAutomatic] = useState(false);
  const live = useRef<OfficeSession | null>(null);
  const working = useRef(false);
  const generation = useRef(0);
  const epoch = useRef<number | null>(null);
  const mounted = useRef(true);

  function disconnect(message: string) {
    generation.current++;
    if (live.current) stopOfficeConnection(live.current);
    live.current = null;
    if (!mounted.current) return;
    setSession(null);
    setJob(null);
    setEligible(false);
    setAutomatic(false);
    setStatus(message);
  }

  useEffect(() => {
    mounted.current = true;
    const hide = () => disconnect('창을 떠나 AI 연결을 종료했습니다.');
    window.addEventListener('pagehide', hide);
    return () => {
      window.removeEventListener('pagehide', hide);
      mounted.current = false;
      disconnect('');
    };
  }, []);

  async function current(s: OfficeSession) {
    return editor && live.current === s && s.expires > Date.now()
      && (await editor.getDocumentState()).documentEpoch === epoch.current && live.current === s;
  }

  useEffect(() => {
    if (!session) return;
    const conn = session;
    let timer: ReturnType<typeof setTimeout>, stopped = false;
    async function poll() {
      try {
        if (conn.expires<=Date.now()||(!working.current&&!await current(conn))) {
          if (!stopped && live.current === conn) disconnect('문서가 바뀌었거나 연결이 만료되었습니다.');
          return;
        }
        if (stopped || live.current !== conn) return;
        // Heartbeat also during an approved long editor operation.
        const r = await officeConnectionCall<{pending: OfficeJob | null}>(conn, 'poll');
        if (!stopped && live.current === conn && !working.current) setJob(r.pending);
        if (!stopped) timer = setTimeout(() => void poll(), 3000);
      } catch {
        if (!stopped && live.current === conn) disconnect('한글 AI 연결을 종료했습니다.');
      }
    }
    void poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [session, editor]);

  async function start() {
    if (disabled || !editor || !eligible || working.current || live.current) return;
    working.current = true;
    const sequence = generation.current;
    setBusy(true);
    try {
      await editor.plugins.load('ieum-agent');
      epoch.current = (await editor.getDocumentState()).documentEpoch;
      if (!mounted.current || generation.current !== sequence) return;
      const s = await openOfficeConnection('hwp');
      if (!mounted.current || generation.current !== sequence) { stopOfficeConnection(s); return; }
      live.current = s;
      setSession(s);
      setStatus('기존 TBoard MCP에서 이 문서를 찾을 수 있습니다. 요청은 여기에서 승인하거나 거절하세요.');
    } catch {
      if (mounted.current && generation.current === sequence) setStatus('한글 AI 연결을 시작하지 못했습니다.');
    } finally {
      working.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  async function finish(approve: boolean) {
    if (!session || !job || !editor || disabled || working.current) return;
    working.current = true;
    setBusy(true);
    try {
      if (!approve) {
        await officeConnectionCall(session, 'reject', { jobId: job.id, reason:'declined' });
        if (live.current === session) setStatus('요청을 거절했습니다.');
        return;
      }
      if (!await current(session)) {
        if (live.current === session) disconnect('문서가 바뀌어 AI 연결을 종료했습니다.');
        return;
      }
      const { job: claimed } = await officeConnectionCall<{job: OfficeJob}>(session, 'claim', { jobId: job.id });
      if (claimed.id !== job.id || JSON.stringify(claimed.operation) !== JSON.stringify(job.operation) || !await current(session)) {
        if (live.current === session) disconnect('문서 또는 요청이 바뀌어 AI 연결을 종료했습니다.');
        return;
      }
      let result: unknown, ok = false;
      try {
        result = await execute(editor, claimed.operation);
        ok = !(typeof result === 'object' && result !== null && 'ok' in result && result.ok === false);
        if (JSON.stringify(result ?? null).length > 70_000) {
          result = {error:'결과가 너무 큽니다. 범위를 줄여 다시 요청하세요.'}; ok = false;
        }
      } catch (e) { result = {error: String((e as Error).message || e)}; }
      if (!await current(session)) {
        if (live.current === session) disconnect('문서가 바뀌어 결과를 전달하지 않았습니다.');
        return;
      }
      await officeConnectionCall(session, 'finish', { jobId: job.id, ok, result: result ?? null });
      if (live.current === session) setStatus(ok ? 'AI 요청을 처리했습니다. 편집한 내용은 화면에서 확인하세요.' : '요청 처리 실패 또는 제한됨.');
    } catch {
      if (live.current === session) disconnect('문서 연결이 종료됐습니다. 작업 결과는 편집기에서 확인하세요.');
    } finally {
      working.current = false;
      if (mounted.current) { setBusy(false); setJob(null); }
    }
  }

  useEffect(() => {
    if (automatic && job && !busy && !disabled && !working.current) void finish(true);
  }, [automatic, job, busy, disabled]);

  return <OfficeMcpChrome label="한글 MCP" session={session} disabled={disabled} starting={busy} eligible={eligible}
    automatic={automatic} status={status} onEligible={setEligible} onConnect={() => void start()}
    onStop={() => disconnect('AI 연결을 종료했습니다.')}
    options={<button type="button" className="office-action" disabled={busy || disabled} aria-pressed={automatic} onClick={() => {
      if (automatic) { setAutomatic(false); setStatus('개별 승인 모드로 바꿨습니다.'); }
      else if (window.confirm('이 문서의 남은 연결 시간 동안에만 읽기와 편집 요청을 자동 승인할까요? 원본은 저장하지 않습니다.')) {
        setAutomatic(true); setStatus('현재 문서만 자동 실행 · 연결을 종료하거나 문서를 바꾸면 해제됩니다.');
      }
    }}>{automatic ? '자동 실행 끄기' : '자동 실행 허용'}</button>}
    approval={job && !automatic ? <div className="office-mcp-job" role="region" aria-label="AI 요청 승인">
      <strong>{actionLabels[job.operation.action] || job.operation.action}</strong>
      <p>{reading.has(job.operation.action) ? '승인하면 현재 문서의 요청된 내용이 연결된 AI에 전달됩니다. 민감정보가 있으면 거절하세요.' : '승인하면 현재 편집기의 문서가 바뀝니다. 원본 파일은 자동 저장되지 않습니다.'}</p>
      <pre>{JSON.stringify(job.operation.args,null,2)}</pre>
      <div className="office-mcp-actions">
        <button type="button" className="office-action primary" disabled={busy || disabled} onClick={() => void finish(true)}>요청 승인</button>
        <button type="button" className="office-action" disabled={busy || disabled} onClick={() => void finish(false)}>거절</button>
        <button type="button" className="office-action" onClick={() => disconnect('AI 연결을 종료했습니다.')}>연결 종료</button>
      </div>
    </div> : undefined}
  />;
}
