import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { OfficeEditorToolbar } from "../OfficeEditorToolbar";
import { officeBoardQuery } from "../officeNavigation";
import { StructuredMcpPanel } from "../editors/StructuredMcpPanel";
import type { StructuredPreparation } from "../editors/structuredEditing";
import "./officialPdf.css";

const LIMIT=25*1024*1024;
type Input={name:string;bytes?:ArrayBuffer;blank?:boolean; epoch:number};
type PdfStatus={pdfReady:boolean;pdfEpoch:number;pdfRevision:number};
type PendingReq={resolve:(v:unknown)=>void;reject:()=>void;timer:ReturnType<typeof setTimeout>};

// WebKit resolves CSP 'self' against the opaque sandbox, not the network URL.
// Build the frame shell from the trusted static manifest and an exact origin/path,
// rather than adding allow-same-origin or permitting arbitrary network connections.
async function frameDocument(){
  const base=new URL("/office-official-pdf/",window.location.origin);
  const response=await fetch(new URL("index.html",base),{credentials:"omit",cache:"no-cache"});
  if(!response.ok)throw Error("PDF 편집기 파일을 불러오지 못했습니다.");
  const parsed=new DOMParser().parseFromString(await response.text(),"text/html");
  const asset=(value:string|null,extension:string)=>{
    const url=new URL(value||"invalid",base);
    if(url.origin!==base.origin||!url.pathname.startsWith(base.pathname+"assets/")||url.search||url.hash||!url.pathname.endsWith(extension)||!/^[a-zA-Z0-9_./-]+$/.test(url.pathname))throw Error("PDF 편집기 파일이 올바르지 않습니다.");
    return url.href;
  };
  const scripts=[...parsed.querySelectorAll<HTMLScriptElement>('script[type="module"][src]')];
  const sheets=[...parsed.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][href]')];
  if(scripts.length!==1||sheets.length!==1)throw Error("PDF 편집기 배포 파일이 올바르지 않습니다.");
  const script=asset(scripts[0].getAttribute("src"),".js"),css=asset(sheets[0].getAttribute("href"),".css");
  const staticSource=base.href;
  const csp=`default-src 'none'; script-src ${staticSource} 'wasm-unsafe-eval'; style-src ${staticSource} 'unsafe-inline'; img-src ${staticSource} data: blob:; font-src ${staticSource} data: blob:; worker-src ${staticSource} blob:; connect-src ${staticSource}; base-uri ${staticSource}; form-action 'none'; object-src 'none'`;
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="viewport" content="width=device-width, initial-scale=1"><base href="${base.href}"><link rel="stylesheet" crossorigin href="${css}"><title>IeumOffice PDF</title></head><body><div id="root"></div><script type="module" crossorigin src="${script}"></script></body></html>`;
}

export function OfficialPdfPage(){
  const query=officeBoardQuery(useLocation().search);
  const frame=useRef<HTMLIFrameElement>(null);
  const port=useRef<MessagePort|null>(null), inputRef=useRef<HTMLInputElement>(null);
  const epoch=useRef(0),dirtyRef=useRef(false), unexportedRef=useRef(false), urlRef=useRef<string|null>(null);
  const reqId=useRef(0), nativeReqs=useRef(new Map<number,PendingReq>());
  const pdfStatusRef=useRef<PdfStatus>({pdfReady:false,pdfEpoch:0,pdfRevision:0});
  const [doc,setDoc]=useState<Input|null>(null),[ready,setReady]=useState(false),[message,setMessage]=useState("");
  const [pdfStatus,setPdfStatus]=useState<PdfStatus>({pdfReady:false,pdfEpoch:0,pdfRevision:0});
  const [frameHtml,setFrameHtml]=useState<string|null>(null);
  const [copy,setCopy]=useState<{url:string;name:string}|null>(null);

  function clearCopy(){if(urlRef.current)URL.revokeObjectURL(urlRef.current);urlRef.current=null;setCopy(null)}
  function rejectPending(){
    for(const item of nativeReqs.current.values()){clearTimeout(item.timer);item.reject()}
    nativeReqs.current.clear()
  }
  function dispose(){rejectPending();port.current?.close();port.current=null}

  useEffect(()=>{let live=true;void frameDocument().then(html=>{if(live)setFrameHtml(html)}).catch(error=>{if(live)setMessage(String(error))});return()=>{live=false}},[]);
  useEffect(()=>{
    const exit=(event:BeforeUnloadEvent)=>{if(dirtyRef.current||unexportedRef.current){event.preventDefault();event.returnValue=true}};
    window.addEventListener("beforeunload",exit);return()=>{window.removeEventListener("beforeunload",exit);dispose();if(urlRef.current)URL.revokeObjectURL(urlRef.current)}
  },[]);

  function canReplace(){return !(dirtyRef.current||unexportedRef.current)||window.confirm("내려받지 않은 편집 내용이 있습니다. 변경 사항을 버릴까요?")}
  function open(next:Omit<Input,"epoch">){
    dispose();clearCopy();dirtyRef.current=false;unexportedRef.current=false;setReady(false);setMessage("");
    const resetStatus={pdfReady:false,pdfEpoch:0,pdfRevision:0};
    pdfStatusRef.current=resetStatus;setPdfStatus(resetStatus);
    setDoc({...next,epoch:++epoch.current});
  }
  async function choose(event:ChangeEvent<HTMLInputElement>){
    const file=event.currentTarget.files?.[0];event.currentTarget.value="";
    if(!file||!canReplace())return;
    if(!/\.pdf$/i.test(file.name)||file.size>LIMIT){setMessage("PDF 파일(25MB 이하)을 선택해 주세요.");return}
    open({name:file.name,bytes:await file.arrayBuffer()})
  }

  function requestNative(payload: Record<string,unknown>): Promise<unknown> {
    const p=port.current;
    if(!p)return Promise.reject(Error("PDF 편집기와 연결되지 않았습니다."));
    const id=++reqId.current;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{nativeReqs.current.delete(id);reject(Error("PDF 응답 시간 초과"))},8_000);
      nativeReqs.current.set(id,{resolve,reject:()=>reject(Error("PDF 요청 거부")),timer});
      p.postMessage({type:"pdf-mcp",id,...payload});
    });
  }

  const preparePdfMcp: StructuredPreparation<{docEpoch:number;pdfEpoch:number}> = async ({docEpoch,pdfEpoch}, command) => {
    if(command.op!=="page.list"&&command.op!=="page.read"&&command.op!=="note.add"&&command.op!=="text.add")throw Error("지원하지 않는 PDF 명령");
    if(epoch.current!==docEpoch||!pdfStatusRef.current.pdfReady||pdfStatusRef.current.pdfEpoch!==pdfEpoch)throw Error("열린 PDF가 바뀌었습니다.");
    const prepared=await requestNative({kind:"prepare",pdfEpoch,command}) as {token?:unknown;label?:unknown;reads?:unknown;preview?:unknown};
    if(typeof prepared.token!=="string"||typeof prepared.label!=="string"||typeof prepared.reads!=="boolean"||!prepared.preview||typeof prepared.preview!=="object")throw Error("PDF 미리보기 오류");
    const {token,label,reads,preview}=prepared;
    return {
      label,reads,preview,
      apply:async()=>{
        if(epoch.current!==docEpoch||pdfStatusRef.current.pdfEpoch!==pdfEpoch)throw Error("열린 PDF가 바뀌었습니다.");
        return await requestNative({kind:"apply",pdfEpoch,token}) as object;
      },
    };
  };

  function loaded(){
    if(!doc||!frame.current?.contentWindow)return;
    dispose();const channel=new MessageChannel();port.current=channel.port1;
    channel.port1.onmessage=event=>{
      if(port.current!==channel.port1||doc.epoch!==epoch.current)return;
      const data=event.data;
      if(data?.type==="ready"){setReady(true);setMessage("")}
      else if(data?.type==="state"&&typeof data.pdfEpoch==="number"&&typeof data.pdfRevision==="number"){
        const next={pdfReady:data.pdfReady===true,pdfEpoch:data.pdfEpoch,pdfRevision:data.pdfRevision};
        pdfStatusRef.current=next;setPdfStatus(next);
      }
      else if(data?.type==="pdf-mcp-result"&&Number.isSafeInteger(data.id)){
        const req=nativeReqs.current.get(data.id);
        if(!req)return;
        clearTimeout(req.timer);nativeReqs.current.delete(data.id);
        if(data.ok===true)req.resolve(data.value);else req.reject();
      }
      else if(data?.type==="dirty"){dirtyRef.current=!!data.dirty;if(data.dirty){unexportedRef.current=true;clearCopy()}}
      else if(data?.type==="error"){setMessage(String(data.message).slice(0,400))}
      else if(data?.type==="copy"&&data.bytes instanceof Uint8Array&&data.bytes.byteLength<=LIMIT&&typeof data.name==="string"){
        clearCopy();const url=URL.createObjectURL(new Blob([new Uint8Array(data.bytes).buffer],{type:"application/pdf"}));
        urlRef.current=url;setCopy({url,name:data.name.replace(/[\\/]/g,"_")});setMessage("편집 사본이 준비되었습니다.")
      }
    };
    channel.port1.start();
    // MessagePort is transferred only to this opaque sandboxed frame.
    frame.current.contentWindow.postMessage({type:"tboard-pdf-connect",name:doc.name,blank:doc.blank,bytes:doc.bytes},"*",[channel.port2])
  }

  return <main className="office-pdf-native">
    <OfficeEditorToolbar back={<Link className="office-back" to={"/office"+query} onClick={event=>{if(!canReplace())event.preventDefault()}}>←</Link>}
      kind="PDF" name={doc?.name??"PDF · 이음오피스 공식 편집기"} ready={ready} status={ready?"현재 문서 편집 가능":"PDF 선택"}
      actions={<><input ref={inputRef} hidden type="file" accept=".pdf,application/pdf" onChange={choose}/>
        <button type="button" className="office-action" onClick={()=>inputRef.current?.click()}>PDF 열기</button>
        <button type="button" className="office-action" onClick={()=>{if(canReplace())open({name:"새 문서.pdf",blank:true})}}>새 PDF</button>
        <button type="button" className="office-action" disabled={!ready} onClick={()=>port.current?.postMessage({type:"copy"})}>편집 사본 준비</button>
        {copy&&<a className="office-action primary" href={copy.url} download={copy.name} onClick={()=>{dirtyRef.current=false;unexportedRef.current=false}}>PDF 다운로드</a>}</>}
      connection={doc&&pdfStatus.pdfEpoch>0&&<StructuredMcpPanel key={doc.epoch+":"+pdfStatus.pdfEpoch} format="pdf"
        model={{docEpoch:doc.epoch,pdfEpoch:pdfStatus.pdfEpoch}} disabled={!pdfStatus.pdfReady}
        prepare={preparePdfMcp} onEdit={()=>{}}
        revision={()=>epoch.current===doc.epoch&&pdfStatusRef.current.pdfEpoch===pdfStatus.pdfEpoch?pdfStatusRef.current.pdfRevision:-1}
        available={()=>epoch.current===doc.epoch&&pdfStatusRef.current.pdfReady&&pdfStatusRef.current.pdfEpoch===pdfStatus.pdfEpoch} />}/>
    {message&&<div className="office-pdf-message" role="status">{message}</div>}
    {!doc?<section className="office-pdf-empty"><h1>PDF 편집기</h1><p>이음오피스 공식 PDF 편집기 · PDF.js 화면과 실제 PDF 저장 엔진</p><p>브라우저에서만 작업합니다. 원본은 그대로 두고 편집 사본을 내려받습니다.</p><small>25MB·300쪽 이하의 암호 없는 PDF. AI 연결을 허용하면 페이지 수·텍스트 조회와 메모·텍스트 상자 주석 추가를 요청마다 승인할 수 있습니다. 인증서·OCR·PDF 변환 등 앱 전용 기능은 지원하지 않습니다.</small></section>:
      frameHtml?<iframe ref={frame} key={doc.epoch} title="이음오피스 PDF 편집기" srcDoc={frameHtml} onLoad={loaded} sandbox="allow-scripts allow-modals" referrerPolicy="no-referrer"/>:<p role="status">PDF 편집기를 불러오는 중…</p>}
  </main>
}
