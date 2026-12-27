import { useEffect, useRef, useState, type ChangeEvent, type MouseEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useConfirm } from "../../lib/confirm";
import { OfficeEditorToolbar } from "../OfficeEditorToolbar";
import { officeBoardQuery } from "../officeNavigation";
import "./officialMindmap.css";
import { StructuredMcpPanel } from "../editors/StructuredMcpPanel";
import type { StructuredPreparation } from "../editors/structuredEditing";
import type { StructuredCommand } from "@shared/officeStructuredCommands";

const CAP = 25 * 1024 * 1024;
type Selected = { name: string; bytes: Uint8Array };
type Status = { ready: boolean; dirty: boolean; busy: boolean; mapReady:boolean; mapRevision:number; sheetEpoch:number };
type Download = { id: number; name: string; url: string; port: MessagePort };
const EMPTY: Status = { ready: false, dirty: false, busy: false, mapReady:false,mapRevision:0,sheetEpoch:0 };
const STUDIO = "/office-official-mindmap/index.html";
function validName(name: unknown): name is string {
  return typeof name === "string" && name.length <= 160 && /\.(?:xmind|png|svg|md)$/iu.test(name)
    && !/[\x00-\x1f\x7f/\\:*?"<>|]/u.test(name);
}

export function OfficialMindmapPage() {
  const query = officeBoardQuery(useLocation().search);
  const confirm = useConfirm();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const port = useRef<MessagePort | null>(null);
  const selected = useRef<Selected | null>(null);
  const statusRef = useRef(EMPTY);
  const downloadRef = useRef<Download | null>(null);
  const loadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [generation, setGeneration] = useState(0);
  const [name, setName] = useState("새 마인드맵");
  const [status, setStatus] = useState(EMPTY);
  const [download, setDownload] = useState<Download | null>(null);
  const [error, setError] = useState("");
  const [fileLoading, setFileLoading] = useState(false);
  const requestId=useRef(0);
  const nativeRequests=useRef(new Map<number,{resolve(value:unknown):void;reject():void;timer:ReturnType<typeof setTimeout>}>());
  function mapCommand(kind:"prepare"|"apply",value:object):Promise<unknown>{
    if(!port.current||!statusRef.current.mapReady||statusRef.current.busy)return Promise.reject(Error("마인드맵을 먼저 열어 주세요."));
    const id=++requestId.current;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{nativeRequests.current.delete(id);reject(Error("마인드맵 응답 시간이 끝났습니다."));},8_000);
      nativeRequests.current.set(id,{resolve,reject:()=>reject(Error("현재 마인드맵이 바뀌었거나 편집할 수 없습니다.")),timer});
      port.current?.postMessage({type:"map-command",kind,id,sheetEpoch:statusRef.current.sheetEpoch,...value});
    });
  }
  const nativeModel={request:mapCommand};
  const prepareNative:StructuredPreparation<typeof nativeModel>=async(model,command:StructuredCommand)=>{
    if(!["node.list","node.rename","node.add","node.add_tree"].includes(command.op))throw Error("지원하지 않는 요청");
    const response=await model.request("prepare",{command}) as {token?:unknown;preview?:unknown;label?:unknown;reads?:unknown};
    if(typeof response?.token!=="string"||typeof response.label!=="string"||typeof response.reads!=="boolean"||
       !response.preview||typeof response.preview!=="object")throw Error("잘못된 마인드맵 요청");
    return {label:response.label,reads:response.reads,preview:response.preview as object,apply:async()=>{
      const output=await model.request("apply",{token:response.token});
      if(!output||typeof output!=="object")throw Error("마인드맵 요청 실패");
      return output as object;
    }};
  };
  function clearDownload() {
    const old = downloadRef.current;
    downloadRef.current = null; setDownload(null);
    if (old) setTimeout(() => URL.revokeObjectURL(old.url), 5_000);
  }
  function finishDownload(ok: boolean) {
    const old = downloadRef.current;
    if (!old || old.port !== port.current) return;
    old.port.postMessage({type:"download-confirm",id:old.id,ok});
    if(ok && /\.xmind$/iu.test(old.name)) setName(old.name);
    clearDownload();
  }
  function updateStatus(value: Status) {
    statusRef.current = value; setStatus(value);
  }
  function closeFrame() {
    if(loadTimer.current) clearTimeout(loadTimer.current);
    for(const request of nativeRequests.current.values()){clearTimeout(request.timer);request.reject();}
    nativeRequests.current.clear();
    if(downloadRef.current) URL.revokeObjectURL(downloadRef.current.url);
    downloadRef.current=null;
    port.current?.close();port.current=null;
  }
  useEffect(() => {
    const prevent = (e: BeforeUnloadEvent) => {
      if(statusRef.current.dirty || statusRef.current.busy) {e.preventDefault();e.returnValue=true;}
    };
    window.addEventListener("beforeunload",prevent);
    return () => {window.removeEventListener("beforeunload",prevent);closeFrame();};
  },[]);
  function load() {
    closeFrame();
    const win=frame.current?.contentWindow;
    if(!win) return;
    const channel=new MessageChannel(), bound=channel.port1;
    port.current=bound;
    bound.onmessage=({data})=>{
      if(bound!==port.current || !data || typeof data!=="object")return;
      if(data.type==="state" && ["ready","dirty","busy","mapReady"].every(k=>typeof data[k]==="boolean")&&Number.isSafeInteger(data.mapRevision)&&Number.isSafeInteger(data.sheetEpoch)){
        updateStatus({ready:data.ready,dirty:data.dirty,busy:data.busy,mapReady:data.mapReady,mapRevision:data.mapRevision,sheetEpoch:data.sheetEpoch});
        if(data.ready && loadTimer.current) clearTimeout(loadTimer.current);
        if(data.busy===false && downloadRef.current)clearDownload();
      }else if(data.type==="map-result"){
        const request=nativeRequests.current.get(data.id);
        if(!request)return;
        clearTimeout(request.timer);nativeRequests.current.delete(data.id);
        if(data.ok===true)request.resolve(data.value);else request.reject();
      }else if(data.type==="download"){
        if(downloadRef.current || !Number.isSafeInteger(data.id) || !validName(data.name) ||
          !(data.bytes instanceof Uint8Array) || data.bytes.length<1 || data.bytes.length>CAP ||
          (/\.xmind$/iu.test(data.name) && !(data.bytes[0]===80&&data.bytes[1]===75&&data.bytes[2]===3&&data.bytes[3]===4))){
          if(Number.isSafeInteger(data.id)) bound.postMessage({type:"download-confirm",id:data.id,ok:false});
          return;
        }
        const url=URL.createObjectURL(new Blob([new Uint8Array(data.bytes).buffer],{type:"application/octet-stream"}));
        const item={id:data.id,name:data.name,url,port:bound};
        downloadRef.current=item;setDownload(item);
      }
    };
    const file=selected.current;selected.current=null;
    win.postMessage({type:"tboard-mindmap-connect",file},"*",file?[channel.port2,file.bytes.buffer as ArrayBuffer]:[channel.port2]);
    loadTimer.current=setTimeout(()=>{
      if(port.current===bound&&!statusRef.current.ready)setError("문서를 열 수 없거나 초기화가 지연됩니다. 새 문서 또는 다른 XMind 파일을 열어 주세요. 원본은 변경되지 않습니다.");
    },12_000);
  }
  async function discard() {
    return !statusRef.current.dirty&&!statusRef.current.busy || confirm({
      title:"현재 마인드맵을 닫을까요?",message:"아직 내려받지 않은 변경 사항이 있을 수 있습니다.",confirmLabel:"변경 버리기",cancelLabel:"계속 편집",
    });
  }
  function replace(file:Selected|null){
    closeFrame();clearDownload();
    selected.current=file;updateStatus(EMPTY);setError("");
    setName(file?.name??"새 마인드맵");setGeneration(g=>g+1);
  }
  async function newMap(){
    if(await discard())replace(null);
  }
  async function openMap(e:ChangeEvent<HTMLInputElement>){
    const file=e.target.files?.[0];e.target.value="";
    if(!file)return;
    if(!/\.xmind$/i.test(file.name)||file.size<4||file.size>CAP){
      setError("25 MiB 이하의 XMind(.xmind) 파일을 골라 주세요.");return;
    }
    setFileLoading(true);
    try{
      const bytes=new Uint8Array(await file.arrayBuffer());
      if(bytes[0]!==80||bytes[1]!==75||bytes[2]!==3||bytes[3]!==4){setError("XMind 파일의 형식을 확인해 주세요.");return;}
      if(await discard())replace({name:(file.name.slice(0,-6).replace(/[\x00-\x1f\x7f/\\:*?"<>|]/g,"_").slice(0,120)||"마인드맵")+".xmind",bytes});
    }catch{setError("파일을 읽을 수 없습니다.");}
    finally{setFileLoading(false);}
  }
  async function leave(e:MouseEvent<HTMLAnchorElement>){
    if(e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||(!statusRef.current.dirty&&!statusRef.current.busy))return;
    e.preventDefault();if(await discard())navigate("/office"+query);
  }
  return <main className="office-mindmap-native">
    <h1 className="office-visually-hidden">이음오피스 마인드맵 · 공식 렌더러</h1>
    <OfficeEditorToolbar back={<Link to={"/office"+query} className="office-back" aria-label="오피스 작업실로 돌아가기" onClick={e=>void leave(e)}>←</Link>}
      kind="XMind" name={name} ready={status.ready} status={status.ready?"실제 이음오피스 마인드맵 편집 가능":"문서 초기화 중"}
      actions={<>
        <input ref={input} type="file" accept=".xmind,application/vnd.xmind.workbook" hidden onChange={e=>void openMap(e)} />
        <button className="office-action" type="button" disabled={fileLoading||status.busy} onClick={()=>void newMap()}>새 맵</button>
        <button className="office-action" type="button" disabled={fileLoading||status.busy} onClick={()=>input.current?.click()}>XMind 열기</button>
        {!download&&<button className="office-action primary" type="button" disabled={!status.ready||status.busy} onClick={()=>port.current?.postMessage({type:"save"})}>XMind 사본 저장</button>}
        {download&&<>
          <a className="office-action primary" href={download.url} download={download.name} onClick={()=>finishDownload(true)}>{download.name.split(".").pop()?.toUpperCase()} 다운로드</a>
          <button className="office-action" type="button" onClick={()=>finishDownload(false)}>취소</button>
        </>}
      </>}
      connection={<StructuredMcpPanel key={generation+":"+status.sheetEpoch} format="mindmap" model={nativeModel}
      disabled={!status.mapReady||status.busy} prepare={prepareNative} revision={()=>statusRef.current.mapRevision}
      available={()=>statusRef.current.mapReady&&!statusRef.current.busy} onEdit={()=>{}} />}
    />
    <details className="office-mindmap-native-support"><summary>이동: 가지를 끌어 다른 주제 위에 놓기 · 화면 이동: Space+드래그 · 도움말</summary><p>가지의 위·아래에 놓으면 순서가 바뀌고, 주제 가운데에 놓으면 하위 가지가 됩니다. 중심 주제에 다시 놓으면 최상위 가지로 이동합니다. 이 편집기는 자동 배치 방식이며 빈 공간에 노드를 자유 배치하는 방식은 아닙니다. </p><p>공식 이음오피스 마인드맵 리본·노드 편집·테마·서식·관계·요약·경계·메모·라벨·그림·시트 편집을 사용합니다. XMind 사본 다운로드 및 PNG·SVG·Markdown 내보내기는 준비 후 도구막대에서 내려받습니다. 원본 파일을 덮어쓰지 않습니다. 외부 링크 열기/미리보기, 데스크톱 인쇄·PDF 내보내기, 자동저장·복구 저장, 이음오피스 데스크톱 셸 AI/프로젝트 연동 및 클립보드 이미지 복사는 지원하지 않습니다. AI 연결을 허용하면 현재 시트의 노드 읽기·이름 바꾸기·하위 노드 추가를 요청마다 승인할 수 있습니다.</p></details>
    {error&&<div role="alert" className="office-mindmap-native-alert">{error}</div>}
    <iframe key={generation} data-generation={generation} ref={frame} title="이음오피스 마인드맵 편집기" src={STUDIO}
      sandbox="allow-scripts allow-modals" referrerPolicy="no-referrer" onLoad={load}/>
  </main>;
}
