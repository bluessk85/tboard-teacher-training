// TBoard browser-only native-preload adapter for IeumOffice Mindmap v0.14.4.
// No Electron, storage, user credentials, uploads, or arbitrary IPC.
(() => {
  'use strict';
  const cap = 25 * 1024 * 1024;
  let port = null, pending = null, initialized, initializedResolve, ready = false, dirty = false, unsavedTyping = false;
  let nextId = 0, mapRevision=0, sheetEpoch=0, binding=null, staged=null;
  const saveEvents = new Set();
  const menuEvents = new Set();
  const noop = () => {};
  const unlisten = () => noop;
  const asyncNoop = async () => undefined;
  const unavailable = async () => ({ok:false,error:'이 기능은 데스크톱 이음오피스에서만 지원됩니다.'});
  const asyncFalse = async () => false;
  const asyncNull = async () => null;
  initialized = new Promise(r => { initializedResolve = r; });
  // The sandbox deliberately has an opaque origin. Preference keys exist only
  // in this iframe's memory for the life of the open map.
  const prefs = new Map();
  const storage = Object.freeze({
    get length() { return prefs.size; },
    clear() { prefs.clear(); },
    key(i) { return [...prefs.keys()][i] ?? null; },
    getItem(k) { return prefs.get(String(k)) ?? null; },
    setItem(k,v) { if(prefs.size<100 || prefs.has(String(k))) prefs.set(String(k).slice(0,200),String(v).slice(0,2000)); },
    removeItem(k) { prefs.delete(String(k)); }
  });
  Object.defineProperty(window,'localStorage',{value:storage, configurable:false});
  Object.defineProperty(window,'sessionStorage',{value:storage, configurable:false});
  const safeName=(stem,ext)=>{
    const name=String(stem || '마인드맵').normalize('NFKC').replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g,'_').trim().slice(0,100);
    return (name.toLowerCase().endsWith('.'+ext) ? name.slice(0,-(ext.length+1)) : name || '마인드맵')+'.'+ext;
  };
  const listen = set => fn => {set.add(fn); return ()=>set.delete(fn);};
  const state=()=>port?.postMessage({type:'state',ready,dirty:dirty||unsavedTyping,busy:pending!==null,mapRevision,sheetEpoch,mapReady:!!binding&&!!binding.getMap()});
  const changed=()=>{mapRevision++;staged=null;state();};
  function bindNativeMap(value) {
    binding=value;sheetEpoch++;changed();
    const off=value.session.subscribe(changed);
    return ()=>{off();if(binding===value){binding=null;sheetEpoch++;changed();}};
  }
  const validId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(id);
  const validTitle=title=>typeof title==='string'&&title.length<=1000&&!/[^\x09\x20-\x7e\u00a0-\u2027\u202a-\ud7ff\ue000-\ufefe\uff00-\ufffd\u{10000}-\u{10ffff}]/u.test(title);
  const branchTitle=t=>validTitle(t)&&t.length<=200&&t.trim().length>0;
  function treeEdits(c,nodes,rootTitle,layoutExact) {
    if(!layoutExact||!Array.isArray(c.branches)||c.branches.length<1||c.branches.length>12)return null;
    if(c.parent!==undefined&&!validId(c.parent))return null;
    const target=c.parent===undefined?nodes.find(n=>n.parent===null):nodes.find(n=>n.id===c.parent);
    if(!target)return null;
    // Only rename a new untouched default root, never overwrite an existing title.
    if(c.rootTitle!==undefined&&(!branchTitle(c.rootTitle)||c.parent!==undefined||nodes.length!==1||!["중심 주제","Central Topic"].includes(rootTitle)))return null;
    const edits=[];let added=0;
    if(c.rootTitle!==undefined&&c.rootTitle!==rootTitle)edits.push({op:"set_title",id:target.id,title:c.rootTitle});
    const refPrefix="tree-"+crypto.randomUUID()+"-";
    function add(title,parent) {
      if(!branchTitle(title)||++added>40||nodes.length+added>1200)throw Error("invalid tree");
      const ref=refPrefix+added;
      edits.push({op:"add",parentId:parent,title,ref});
      return ref;
    }
    try {
      for(const branch of c.branches) {
        if(!branch||typeof branch!=="object"||Object.keys(branch).some(k=>!["title","children"].includes(k)))return null;
        const top=add(branch.title,target.id);
        if(branch.children!==undefined&&(!Array.isArray(branch.children)||branch.children.length>8))return null;
        for(const child of branch.children??[]) {
          if(!child||typeof child!=="object"||Object.keys(child).some(k=>!["title","children"].includes(k)))return null;
          const middle=add(child.title,top);
          if(child.children!==undefined&&(!Array.isArray(child.children)||child.children.length>8))return null;
          for(const leaf of child.children??[])add(leaf,middle);
        }
      }
    }catch{return null}
    return {edits,added,target};
  }
  function mapRequest(data) {
    const result=value=>port.postMessage({type:'map-result',id:data.id,ok:true,value});
    const failed=()=>port.postMessage({type:'map-result',id:data.id,ok:false});
    if(!Number.isSafeInteger(data.id)||!binding||!ready||pending||data.sheetEpoch!==sheetEpoch)return failed();
    const {session,key,getMap,applyEditBatch,takeTree,confirmApplied,boundariesOf}=binding;
    const map=getMap();
    if(!map||map.editingText||map.composing)return failed();
    try {
      map.flush();
      const tree=session.view(key).root;
      const nodes=[];
      function collect(topic,parent=null) {
        if(nodes.length>=1200)throw Error('too many topics');
        if(!validId(topic.id)||parent!==null&&!validId(parent))throw Error('unsupported id');
        nodes.push({id:topic.id,parent,title:validTitle(topic.title)?topic.title:null});
        topic.children.forEach(child=>collect(child,topic.id));
      }
      collect(tree);
      const fingerprint=JSON.stringify(session.view(key));
      if(data.kind==='prepare') {
        staged=null;
        const c=data.command;
        if(!c||typeof c!=='object')return failed();
        let preview, label, reads=false;
        if(c.op==='node.list'){
          if(!Number.isInteger(c.start)||c.start<0||c.start>1200||!Number.isInteger(c.limit)||c.limit<1||c.limit>8)return failed();
          const end=c.start+c.limit;
          preview={nodes:nodes.slice(c.start,end),next:end<nodes.length?end:null};label='현재 마인드맵 시트 노드 읽기';reads=true;
        }else if(c.op==='node.rename'){
          const node=nodes.find(n=>n.id===c.id);
          if(!node||node.title!==c.expected||!validTitle(c.expected)||!validTitle(c.text)||!c.text.trim())return failed();
          preview={'노드 ID':node.id,'현재 이름':c.expected,'새 이름':c.text};label='실제 이음오피스 노드 이름 바꾸기';
        }else if(c.op==='node.add'){
          const parent=nodes.find(n=>n.id===c.parent);
          if(!parent||!validTitle(c.text)||!c.text.trim()||nodes.length>=1200||!map.layoutExact)return failed();
          preview={'부모 ID':parent.id,'부모 이름':parent.title,'새 이름':c.text};label='실제 이음오피스 하위 노드 추가';
        }else if(c.op==='node.add_tree'){
          const planned=treeEdits(c,nodes,tree.title,map.layoutExact);
          if(!planned)return failed();
          preview={'대상 주제':planned.target.title,'중심 주제 이름 변경':c.rootTitle??'유지','추가 노드 수':planned.added,'가지':c.branches};
          label='한 번에 마인드맵 가지 만들기';
        }else return failed();
        const token=crypto.randomUUID();
        staged={token,command:c,preview,fingerprint,key,revision:mapRevision,expires:Date.now()+60000};
        return result({token,preview,label,reads});
      }
      if(data.kind!=='apply'||!staged||data.token!==staged.token||staged.revision!==mapRevision||staged.key!==key||staged.expires<Date.now()||staged.fingerprint!==fingerprint)return failed();
      const item=staged;staged=null;
      const c=item.command;
      if(c.op==='node.list')return result(item.preview);
      if(c.op==='node.rename'&&c.expected===c.text)return result({changed:false});
      // The original renderer's own AI edit path: same copy, batch validation,
      // controller edit, undo history, reconcile and verification. No DOM editing.
      const native=JSON.parse(map.mind.getDataString());
      const parts={arrows:native.arrows??[],summaries:native.summaries??[],boundaries:boundariesOf(native)};
      const planned=c.op==='node.add_tree'?treeEdits(c,nodes,tree.title,map.layoutExact):null;
      if(c.op==='node.add_tree'&&!planned)return failed();
      const edits=planned?.edits??[c.op==='node.add'?{op:'add',parentId:c.parent,title:c.text}:{op:'set_title',id:c.id,title:c.text}];
      const {outcomes,names}=applyEditBatch(native.nodeData,edits,{
        preservedWith:ids=>session.preservedWith(key,ids),hasHiddenLink:id=>session.hasHiddenLink(key,id),
        bothSides:map.layout==='both',textBase:depth=>map.textBaseAt(depth),parts,
      });
      if(outcomes.length!==edits.length||outcomes.some(o=>!o.ok))return failed();
      map.edit(root=>takeTree(root,native.nodeData),names);
      confirmApplied(session,key,outcomes,edits);
      if(outcomes.some(o=>!o.ok))return failed();
      changed();return result(planned?{changed:true,added:planned.added}:{changed:true});
    }catch{return failed();}
  }
  const copy=(name, bytes, markWritten)=>{
    if(!port || pending || !(bytes instanceof Uint8Array) || bytes.byteLength>cap || !bytes.byteLength)
      return Promise.resolve({ok:false,error:'사본이 너무 크거나 다른 저장 작업 중입니다.'});
    return new Promise(resolve=>{
      const id=++nextId;
      const timer=setTimeout(()=>finish(false),120000);
      const finish = downloaded=>{
        if(pending?.id!==id) return;
        clearTimeout(timer);pending=null;
        document.querySelector('#root')?.removeAttribute('data-tboard-map-busy');
        if(downloaded && markWritten) unsavedTyping=false;
        state();
        resolve(downloaded ? {ok:true,path:name} : {ok:true,canceled:true});
      };
      pending={id,finish};document.activeElement?.blur?.();
      document.querySelector('#root')?.setAttribute('data-tboard-map-busy','');
      const clone=new Uint8Array(bytes);
      port.postMessage({type:'download',id,name,bytes:clone,markWritten},[clone.buffer]);
      state();
    });
  };
  let selectedFile=null;
  addEventListener('message', event=>{
    if(event.source!==parent || parent===window || event.origin!==location.origin || event.data?.type!=='tboard-mindmap-connect' || event.ports.length!==1 || port) return;
    const file=event.data.file;
    if(file && (typeof file.name!=='string'||!file.name.toLowerCase().endsWith('.xmind')||file.name.length>200||!(file.bytes instanceof Uint8Array)||file.bytes.byteLength>cap)) return;
    selectedFile=file?{name:safeName(file.name,'xmind'),bytes:file.bytes}:null;
    port=event.ports[0];
    port.onmessage=({data})=>{
      if(data?.type==='save' && ready&&!pending) for(const handler of saveEvents) handler('saveAs');
      if(data?.type==='download-confirm'&&data.id===pending?.id) pending.finish(data.ok===true);
      if(data?.type==='map-command')mapRequest(data);
    };
    initializedResolve();
    state();
  });
  // A pending output stays dirty until the explicit outer download click;
  // don't silently export from keyboard/background automation or auto-save.
  addEventListener('input', e=>{if(e.isTrusted && e.target instanceof HTMLElement && e.target.isContentEditable){unsavedTyping=true;changed();}},true);
  addEventListener('keydown', e=>{if(pending){e.preventDefault();e.stopImmediatePropagation();}},true);
  const api={
    getLanguage:async()=> 'ko', getTheme:async()=> 'light', getAutoSaveDefault:async()=>({on:false,updatedAt:0}),
    onLanguageChanged:unlisten,onThemeChanged:unlisten,onAutoSaveDefaultChanged:unlisten,onChromePressed:unlisten,
    getAiPanelPrefs:async()=>({}),onAiPanelPrefsChanged:unlisten,
    consumePending:async()=>{await initialized;return selectedFile?.name??null;},
    openFile:async name=>{await initialized; if(name!==selectedFile?.name) return {status:'unreadable'};const file=selectedFile;selectedFile=null;return {status:'ok',bytes:file.bytes};},
    takeSeed:asyncNull,takeHandoff:asyncNull,notifyHandoffRunStarted:noop,
    save:async req=>{if(req?.auto) return {ok:false,error:'external-modified'};return copy(safeName(req?.defaultName || currentName || '마인드맵','xmind'),req.bytes,true);},
    saveIntoProject:async()=>({ok:false,skipped:true}),
    setDirty:value=>{ready=true;dirty=value===true;if(dirty)unsavedTyping=false;state();},
    onSaveRequest:listen(saveEvents),sendSaveRequestAck:noop,onCloseSaveRequest:unlisten,sendCloseSaveResult:noop,onFileRenamed:unlisten,
    onMenuCommand:listen(menuEvents),openLink:asyncFalse,readLinkPreview:async()=>({ok:false,reason:'unreachable'}),
    onExportRequest:unlisten,onPrintRequest:unlisten,
    exportPng:async req=>copy(safeName(req?.suggestedName,'png'),req.bytes,false),
    exportSvg:async req=>copy(safeName(req?.suggestedName,'svg'),new TextEncoder().encode(req.svg),false),
    exportMarkdown:async req=>copy(safeName(req?.suggestedName,'md'),new TextEncoder().encode(req.text),false),
    exportPdf:unavailable,print:unavailable,copyImage:asyncFalse,printLayout:{listPrinters:async()=>[],print:unavailable},
    writeRecoveryCopy:async()=> 'skipped',onRecoveryCopyNow:unlisten,sendRecoveryCopyNowDone:noop,onRecoveryReset:unlisten,
    bindNativeMap,onOutlineRequest:unlisten,sendOutlineResult:noop,onBytesRequest:unlisten,sendBytesResult:noop,
    makeFromDocument:noop,getPathForFile:()=>'',pickAttachments:asyncNull,
    aiStream:unavailable,aiStreamCancel:asyncNoop,onAiStream:unlisten,getAiSettings:async()=>({}),onAiSettingsChanged:unlisten,
    aiToolCapabilities:asyncNull,fetchImage:asyncNull
  };
  // Save As may mention an opened name when root title remains the default.
  let currentName=null;
  const origOpen=api.openFile;
  api.openFile=async name=>{const result=await origOpen(name);if(result.status==='ok')currentName=name;return result;};
  Object.defineProperty(window,'mindmapApi',{value:Object.freeze(api),configurable:false});
  Object.defineProperty(window,'aiOfficeEditorChoice',{value:Object.freeze({
    get:async()=>({off:[],aiFeatures:false,locked:true}),onChange:unlisten
  }),configurable:false});
})();
