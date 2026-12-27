import { useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/core";
import { useLocation, useNavigate } from "react-router-dom";
import { OfficeEditorToolbar } from "./OfficeEditorToolbar";
import { officeBoardQuery } from "./officeNavigation";
import { DocxMcpPanel } from "./web/DocxMcpPanel";
import { createDocxMcpAdapter } from "./web/docxMcp";
import "./officeToolbar.css";
type WordState = { epoch:number;name:string;ready:boolean };
type WordBridge = {state():WordState;isDirty():boolean;editor():Editor|null;menu(action:"new"|"open"|"save"|"save-as"):boolean};
export function NativeWordPage(){
 const frame=useRef<HTMLIFrameElement>(null),navigate=useNavigate(),query=officeBoardQuery(useLocation().search);
 const [state,setState]=useState<WordState>({epoch:0,name:"새 문서.docx",ready:false}),[notice,setNotice]=useState("");
 const bridge=()=> (frame.current?.contentWindow as (Window & {tboardWordBridge?:WordBridge})|null)?.tboardWordBridge;
 useEffect(()=>{
  const update=()=>{const b=bridge();if(!b)return;const s=b.state();const ready=!!b.editor();setState(prev=>prev.epoch===s.epoch&&prev.name===s.name&&prev.ready===ready?prev:{...s,ready});};
  const message=(e:MessageEvent)=>{if(e.origin!==location.origin||e.source!==frame.current?.contentWindow)return;
   if(e.data?.type==="tboard-word-state")update();
   else if(e.data?.type==="tboard-word-status"&&typeof e.data.message==="string")setNotice(e.data.message.slice(0,200));
  };
  const guard=(e:BeforeUnloadEvent)=>{if(bridge()?.isDirty()){e.preventDefault();e.returnValue="";}};
  const timer=setInterval(update,350);
  window.addEventListener("message",message);window.addEventListener("beforeunload",guard);
  return()=>{clearInterval(timer);window.removeEventListener("message",message);window.removeEventListener("beforeunload",guard);};
 },[]);
 useEffect(()=>{if(!notice)return;const timer=setTimeout(()=>setNotice(""),5000);return()=>clearTimeout(timer);},[notice]);
 function menu(action:"new"|"open"|"save"){if(!bridge()?.menu(action))setNotice("편집기를 준비하고 있습니다.");}
 function back(){if(!bridge()?.isDirty()||confirm("저장하지 않은 변경 내용이 있습니다. 나갈까요?"))navigate("/office"+query);}
 return <main className="office-editor-shell">
  <OfficeEditorToolbar back={<button className="office-back" title="오피스로 돌아가기" aria-label="오피스로 돌아가기" onClick={back}>←</button>} kind="Word" name={state.name} ready={state.ready} status={state.ready?"실제 이음오피스 워드 편집기 · 브라우저 사본 저장":"편집기 준비 중"}
   actions={<><button className="office-action" disabled={!state.ready} onClick={()=>menu("new")}>새 문서</button><button className="office-action" disabled={!state.ready} onClick={()=>menu("open")}>파일 열기</button><button className="office-action primary" disabled={!state.ready} onClick={()=>menu("save")}>DOCX 저장</button></>}
   connection={<DocxMcpPanel key={state.epoch} disabled={!state.ready} open={gate=>{const b=bridge(),editor=b?.editor();if(!b||!editor)throw Error("편집기 연결 실패");const epoch=b.state().epoch;return createDocxMcpAdapter(editor,{...gate,nativeWord:true,isCurrent:()=>gate.isCurrent()&&bridge()===b&&b.state().epoch===epoch&&b.editor()===editor,prepareExport:async()=>{throw Error("사용자가 DOCX 저장 버튼을 사용하세요.");},downloadExport:()=>{}});}}/>}/>
  <div style={{flex:1,minHeight:0,position:"relative",overflow:"hidden"}}><iframe ref={frame} title="이음오피스 워드 실제 편집기" src="/office-word-studio/index.html" sandbox="allow-scripts allow-same-origin allow-downloads allow-modals" style={{border:0,width:"100%",height:"100%",display:"block"}}/>{notice&&<div role="status" style={{position:"absolute",bottom:28,right:12,background:"#fff",border:"1px solid #d6dce0",padding:"8px 12px",borderRadius:6,fontSize:12,maxWidth:"calc(100% - 24px)"}}>{notice}</div>}</div>
 </main>;
}
