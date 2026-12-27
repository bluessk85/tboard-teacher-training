import { isWhiteboardArchiveShape, WHITEBOARD_MIME } from "@shared/whiteboardArchive";

type Draft = { bytes: Uint8Array; generation: number };
type Rebase = { ok: boolean; bytes?: Uint8Array; generation?: number; localPending?: boolean; error?: string };
type Hooks = { status: (s:string)=>void; dirty:(v:boolean)=>void; busy:(v:boolean)=>void; canWrite:()=>boolean };

export class NativeWhiteboardCollab {
  private base: Uint8Array|null=null;
  private pending: Draft|null=null;
  private port: MessagePort|null=null;
  private timer: ReturnType<typeof setTimeout>|undefined;
  private epoch=0;
  private running=false;
  private shared=false;
  private remoteWanted=false;
  private blocked=false;
  private failures=0;
  private lastWriteAt=0;
  private retryAt=0;
  private rebase: {id:string; resolve:(r: Rebase)=>void; timer:ReturnType<typeof setTimeout>}|null=null;
  revision="new";
  constructor(private path:string, private hooks:Hooks) {}
  reset(shared:boolean, revision:string, initial?:Uint8Array){
    this.epoch++; this.shared=shared; this.revision=revision;this.base=initial??null;
    this.pending=null;this.blocked=false;this.remoteWanted=false;this.failures=0;this.lastWriteAt=0;this.retryAt=0;this.port=null;this.running=false;
    clearTimeout(this.timer);this.timer=undefined;
    if(this.rebase){clearTimeout(this.rebase.timer);this.rebase.resolve({ok:false,error:"편집기 종료"});this.rebase=null;}
    this.hooks.busy(false);
  }
  attach(port:MessagePort){this.port=port;}
  dispose(){this.reset(false,"new");}
  get active(){return this.shared;}
  get currentForRead(){return this.shared && !this.remoteWanted && !this.running && !this.blocked;}
  receive(m:any):boolean {
    if(m.type==="collab-baseline"||m.type==="collab-update"){
      if(!this.shared||!(m.bytes instanceof Uint8Array)||!isWhiteboardArchiveShape(m.bytes)||!Number.isSafeInteger(m.generation))return true;
      if(m.type==="collab-baseline"){
        this.base??=m.bytes;this.hooks.status("공유 화이트보드 준비 완료 · 참여자 변경 내용이 자동으로 반영됩니다.");
        if(this.remoteWanted)this.schedule(0);
      }else {
        this.pending={bytes:m.bytes,generation:m.generation};this.hooks.dirty(true);
        if(!this.hooks.canWrite())this.hooks.status("보기 권한 · 개인 사본에만 반영됩니다.");
        else if(!this.blocked){this.hooks.status("변경 내용 동기화 대기…");this.schedule(1200);}
      }
      return true;
    }
    if(m.type==="collab-rebased"){
      if(this.rebase&&m.id===this.rebase.id){const r=this.rebase;this.rebase=null;clearTimeout(r.timer);r.resolve(m);}
      return true;
    }
    return false;
  }
  signal(rev?:string){if(!this.shared||this.blocked||rev===this.revision)return;this.remoteWanted=true;this.schedule(250);}
  permissionLost(){if(this.shared)this.hooks.status("공유 편집 권한이 없습니다. 변경 내용은 개인 사본으로 보존됩니다.");}
  flush(){
    if(!this.shared)return;
    if(this.blocked){this.hooks.status("동시 수정 충돌: 사본을 다운로드한 뒤 보드 다시 열기를 선택하세요.");return;}
    this.failures=0;this.port?.postMessage({type:"collab-flush"});this.schedule(100);
  }
  private schedule(ms:number){
    if(!this.shared||this.blocked||this.running)return;
    ms=Math.max(ms,this.retryAt-Date.now());
    clearTimeout(this.timer);this.timer=setTimeout(()=>{this.timer=undefined;void this.pump();},ms);
  }
  private async getRemote(epoch:number){
    const response=await fetch(this.path,{cache:"no-store",credentials:"include",headers:{"x-whiteboard-if-revision":this.revision}});
    if(epoch!==this.epoch)return;
    if(response.status===304)return;
    if(response.status===204){if(this.revision!=="new")throw new Error("저장된 화이트보드가 없어졌습니다.");return;}
    if(!response.ok)throw new Error("공유 권한 또는 연결을 확인하세요.");
    const revision=response.headers.get("x-whiteboard-revision");
    if(revision===this.revision)return;
    const bytes=new Uint8Array(await response.arrayBuffer());
    if(!revision||!isWhiteboardArchiveShape(bytes)||!this.base||!this.port)throw new Error("공유 화이트보드를 읽을 수 없습니다.");
    const id=crypto.randomUUID();
    const result=await new Promise<Rebase>(resolve=>{
      const timer=setTimeout(()=>{this.rebase=null;resolve({ok:false,error:"동시 수정 병합 시간 초과"});},10000);
      this.rebase={id,resolve,timer};
      this.port?.postMessage({type:"collab-rebase",id,base:this.base,remote:bytes});
    });
    if(epoch!==this.epoch)return;
    if(!result.ok||!result.bytes||typeof result.generation!=="number"||!isWhiteboardArchiveShape(result.bytes)){
      this.blocked=true;this.hooks.dirty(true);
      this.hooks.status("동시 수정 충돌: "+(result.error||"병합할 수 없음")+". 편집 내용은 유지했습니다. 사본 다운로드 후 보드 다시 열기를 선택하세요.");return;
    }
    this.base=bytes;this.revision=revision;
    if(!this.pending||this.pending.generation<=result.generation) this.pending=result.localPending?{bytes:result.bytes,generation:result.generation}:null;
    this.hooks.dirty(!!this.pending);
    this.hooks.status(this.pending?"다른 참여자의 수정 내용을 병합했습니다. 내 변경을 저장합니다…":"다른 참여자의 수정 내용을 반영했습니다.");
  }
  private async pump(){
    if(this.running||!this.shared||this.blocked||!this.base||!this.port)return;
    const epoch=this.epoch;
    this.running=true;this.hooks.busy(true);
    try{
      if(this.remoteWanted){this.remoteWanted=false;await this.getRemote(epoch);}
      if(epoch!==this.epoch||this.blocked)return;
      if(!this.pending||!this.hooks.canWrite())return;
      if(Date.now()-this.lastWriteAt<1200)return;
      const draft=this.pending;this.lastWriteAt=Date.now();
      const res=await fetch(this.path,{method:"PUT",credentials:"include",headers:{"content-type":WHITEBOARD_MIME,"x-whiteboard-revision":this.revision},body:draft.bytes as Uint8Array<ArrayBuffer>});
      if(epoch!==this.epoch)return;
      if(res.status===429){this.retryAt=Date.now()+Math.max(1000,Number(res.headers.get("retry-after")||2)*1000);this.hooks.status("저장 요청이 많아 잠시 대기합니다. 편집 내용은 유지됩니다.");return;}
      if(res.status===409){this.remoteWanted=true;await this.getRemote(epoch);return;}
      const data=await res.json().catch(()=>({})) as {revision?:string;error?:string};
      if(!res.ok||!data.revision){
        if(res.status===403){this.blocked=true;this.hooks.status("공유 저장 권한이 없습니다. 편집 내용은 개인 사본으로 다운로드할 수 있습니다.");return;}
        throw new Error(data.error||"동기화 실패");
      }
      this.base=draft.bytes;this.revision=data.revision;this.failures=0;
      if(this.pending?.generation===draft.generation){this.pending=null;this.hooks.dirty(false);this.port.postMessage({type:"collab-saved",generation:draft.generation});}
      this.hooks.status(this.pending?"추가 변경 내용 동기화 대기…":"이 보드에 저장했습니다. 참여자에게 변경 내용을 알렸습니다.");
    }catch(e){this.failures++;this.hooks.status("동기화 실패: "+(e instanceof Error?e.message:String(e))+". 편집 내용은 유지됩니다.");}
    finally{
      if(epoch===this.epoch){
        this.running=false;this.hooks.busy(false);
        if(!this.blocked&&(this.pending&&this.hooks.canWrite()||this.remoteWanted)&&this.failures<4)this.schedule(this.failures?3000:1000);
      }
    }
  }
}
