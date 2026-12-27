/* Thin implementation of the native IeumOffice preload contract; no credentials/network. */
(() => {
  const memory = new Map();
  Object.defineProperty(window, 'localStorage', {value:{getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,String(v)),removeItem:k=>memory.delete(k),clear:()=>memory.clear()}});
  let port, deliverInitial, initial = new Promise(resolve => {deliverInitial=resolve;}), saveHandler, action, waiter;
  let dirty = false, sharedMode = false, generation=0, lastDocument=null, captured=false, captureTimer, rebasing=false;
  let mcpMode='none',mcpEpoch=null,wbRevision=0,wbReady=false,staged=null;
  let readHandler=null,applyHandler=null,qSeq=0;
  const readPending=new Map(),applyPending=new Map();
  function capture(session, immediate=false){
    if(!sharedMode||!session||rebasing)return;
    const digest=JSON.stringify(session.getDocument());
    if(digest===lastDocument)return;
    clearTimeout(captureTimer);
    const run=()=>{
      try {
        const value=JSON.stringify(session.getDocument());
        if(value===lastDocument)return;
        const bytes=session.archive.save();
        if(bytes.byteLength>8*1024*1024)throw new Error('화이트보드 8MB 제한');
        lastDocument=value;
        const type=captured?'collab-update':'collab-baseline';
        captured=true;
        post({type,bytes,generation:++generation});
      }catch(e){status('협업 저장 실패: '+String(e.message||e));}
    };
    if(immediate)run();else captureTimer=setTimeout(run,220);
  }
  window.tboardWhiteboardNotify = s=>capture(s);
  const post = msg => port?.postMessage(msg);
  const status = message => post({type:'status',message});
  const blocked = async () => ({ok:false,error:'이 기능은 데스크톱 전용입니다. TBoard에서 지원하지 않습니다.'});
  const no = () => {}, on = () => () => {};
  const cancel = () => ({ok:false,canceled:true});
  const emitState = () => post({type:'state',dirty,wbReady:wbReady&&mcpMode!=='none'&&!!readHandler&&!!applyHandler,wbRevision});

  const validId = id => typeof id === 'string' && /^[A-Za-z0-9_:-]{1,128}$/.test(id);
  const validLine = t => typeof t === 'string' && !/[^\x09\x20-\x7e\u00a0-\u2027\u202a-\ud7ff\ue000-\ufefe\uff00-\ufffd\u{10000}-\u{10ffff}]/u.test(t);
  const validMultiline = (t, max) => typeof t === 'string' && t.length <= max && !/[^\x09\x0a\x20-\x7e\u00a0-\u2027\u202a-\ud7ff\ue000-\ufefe\uff00-\ufffd\u{10000}-\u{10ffff}]/u.test(t);
  const cleanText = t => String(t ?? '').replace(/\r\n?/g, '\n').replace(/[^\x09\x0a\x20-\x7e\u00a0-\u2027\u202a-\ud7ff\ue000-\ufefe\uff00-\ufffd\u{10000}-\u{10ffff}]/gu, ' ').slice(0, 1000);
  const cleanTitle = t => String(t ?? '').replace(/[\r\n]+/g, ' ').replace(/[^\x09\x20-\x7e\u00a0-\u2027\u202a-\ud7ff\ue000-\ufefe\uff00-\ufffd\u{10000}-\u{10ffff}]/gu, ' ').slice(0, 200);
  const allowedKinds = new Set(['sticky','text','shape','stroke','connector','image','table','sticker','link','frame']);
  const editableKinds = new Set(['sticky','text','shape']);
  const allowedShapes = new Set(['rectangle','rounded_rectangle','ellipse','diamond','triangle']);
  const hexColor = c => typeof c === 'string' && /^#[0-9A-Fa-f]{6}$/.test(c);

  const readCurrentPage = () => new Promise((resolve, reject) => {
    if (!readHandler) return reject(new Error('not ready'));
    const id = 'wb-read-' + (++qSeq);
    const timer = setTimeout(() => { readPending.delete(id); reject(new Error('timeout')); }, 6000);
    readPending.set(id, { resolve, reject, timer });
    readHandler({ id, current: true });
  });
  const applyNativeOps = (ops, defaultPageId) => new Promise((resolve, reject) => {
    if (sharedMode||mcpMode!=='local'||!applyHandler) return reject(new Error('read-only'));
    const id = 'wb-apply-' + (++qSeq);
    const timer = setTimeout(() => { applyPending.delete(id); reject(new Error('timeout')); }, 6000);
    applyPending.set(id, { resolve, reject, timer });
    applyHandler({ id, ops, ...(defaultPageId ? { defaultPageId } : {}) });
  });

  function summarizePage(reply) {
    const page = reply?.table?.pages?.[0];
    if (!page || !validId(page.id)) return null;
    const rawObjects = Array.isArray(page.objects) ? page.objects : [];
    const elements = rawObjects.slice(0, 1200).map(o => {
      const kind = allowedKinds.has(o.kind) ? o.kind : 'other';
      const item = {
        id: String(o.id),
        kind,
        x: Number.isFinite(o.x) ? Math.round(o.x * 100) / 100 : 0,
        y: Number.isFinite(o.y) ? Math.round(o.y * 100) / 100 : 0,
        width: Number.isFinite(o.width) && o.width >= 0 ? Math.round(o.width * 100) / 100 : 0,
        height: Number.isFinite(o.height) && o.height >= 0 ? Math.round(o.height * 100) / 100 : 0,
      };
      if (typeof o.text === 'string') item.text = cleanText(o.text);
      if (typeof o.shape === 'string' && o.shape.length <= 40) item.shape = o.shape;
      return item;
    });
    if (elements.some(e => !validId(e.id))) return null;
    return {
      pageId: page.id,
      pageTitle: cleanTitle(page.title || '페이지 1'),
      total: Math.min(rawObjects.length, 1200),
      elements,
      fingerprint: JSON.stringify({ pageId: page.id, elements }),
    };
  }

  async function handleWbMcp(m) {
    const id = m.id;
    const replyOk = value => post({type:'wb-mcp-result', id, ok:true, value});
    const replyFail = () => post({type:'wb-mcp-result', id, ok:false});
    if (!Number.isSafeInteger(id) || m.epoch !== mcpEpoch || mcpMode==='none' || !wbReady || !readHandler || !applyHandler || action) return replyFail();
    if(m.kind==='prepare' && m.command?.op!=='element.list' && (sharedMode||mcpMode!=='local'))return replyFail();
    if(m.kind==='apply' && staged?.command?.op!=='element.list' && (sharedMode||mcpMode!=='local'))return replyFail();
    try {
      const readReply = await readCurrentPage();
      const summary = summarizePage(readReply);
      if (!summary) return replyFail();

      if (m.kind === 'prepare') {
        staged = null;
        const c = m.command;
        if (!c || typeof c !== 'object') return replyFail();
        let label = '', reads = false, preview = {};
        if (c.op === 'element.list') {
          const start = Number(c.start ?? 0), limit = Number(c.limit ?? 6);
          if (!Number.isInteger(start) || start < 0 || start > 1200 || !Number.isInteger(limit) || limit < 1 || limit > 8) return replyFail();
          if (start > summary.total) return replyFail();
          const slice = summary.elements.slice(start, start + limit);
          const next = start + slice.length < summary.total ? start + slice.length : null;
          label = '화이트보드 요소 읽기';
          reads = true;
          preview = { pageId: summary.pageId, pageTitle: summary.pageTitle, total: summary.total, elements: slice, next };
        } else if (c.op === 'element.add') {
          if (!editableKinds.has(c.kind) || !validMultiline(c.text, 1000) || !c.text.trim()) return replyFail();
          if (summary.total >= 1200) return replyFail();
          if (c.shape !== undefined && !allowedShapes.has(c.shape)) return replyFail();
          if (c.color !== undefined && !hexColor(c.color)) return replyFail();
          if (c.x !== undefined && (!Number.isFinite(c.x) || c.x < -10000 || c.x > 10000)) return replyFail();
          if (c.y !== undefined && (!Number.isFinite(c.y) || c.y < -10000 || c.y > 10000)) return replyFail();
          if (c.width !== undefined && (!Number.isFinite(c.width) || c.width < 40 || c.width > 1200)) return replyFail();
          if (c.height !== undefined && (!Number.isFinite(c.height) || c.height < 40 || c.height > 1200)) return replyFail();
          const kindLabel = c.kind === 'sticky' ? '포스트잇' : c.kind === 'text' ? '텍스트 상자' : '도형';
          label = `화이트보드 ${kindLabel} 추가`;
          reads = false;
          preview = {
            '종류': kindLabel,
            ...(c.shape ? {'모양': c.shape} : {}),
            ...(c.color ? {'색상': c.color} : {}),
            ...(c.x !== undefined && c.y !== undefined ? {'좌표': `(${Math.round(c.x)}, ${Math.round(c.y)})`} : {'배치': '빈 공간 자동 배치'}),
            '내용': c.text,
          };
        } else if (c.op === 'element.update_text') {
          if (!validId(c.id) || !validMultiline(c.expected, 1000) || !validMultiline(c.text, 1000) || !c.text.trim()) return replyFail();
          const target = summary.elements.find(e => e.id === c.id);
          if (!target || !editableKinds.has(target.kind)) return replyFail();
          if ((target.text ?? '') !== c.expected) return replyFail();
          label = '화이트보드 요소 텍스트 수정';
          reads = false;
          preview = { '요소 ID': target.id, '종류': target.kind, '수정 전': c.expected, '수정 후': c.text };
        } else {
          return replyFail();
        }
        const token = crypto.randomUUID();
        staged = { token, command: c, preview, fingerprint: summary.fingerprint, pageId: summary.pageId, revision: wbRevision, expires: Date.now() + 60000 };
        return replyOk({ token, preview, label, reads });
      }

      if (m.kind !== 'apply' || !staged || m.token !== staged.token || staged.revision !== wbRevision || staged.pageId !== summary.pageId || staged.fingerprint !== summary.fingerprint || staged.expires < Date.now()) {
        return replyFail();
      }
      const item = staged; staged = null;
      const c = item.command;
      if (c.op === 'element.list') return replyOk(item.preview);
      // A frame connected to the collaborative board can never execute a write.
      if(sharedMode||mcpMode!=='local')return replyFail();
      if (c.op === 'element.add') {
        const op = { op: 'add', kind: c.kind, text: c.text };
        if (c.kind === 'shape') op.shape = c.shape || 'rounded_rectangle';
        if (c.x !== undefined && c.y !== undefined) { op.x = c.x; op.y = c.y; }
        if (c.width !== undefined) op.width = c.width;
        if (c.height !== undefined) op.height = c.height;
        if (c.color) {
          if (c.kind === 'shape') op.fill = c.color;
          else op.color = c.color;
        }
        const applied = await applyNativeOps([op], summary.pageId);
        const createdId = Array.isArray(applied?.created) && validId(applied.created[0]) ? applied.created[0] : undefined;
        wbRevision++; dirty = true; emitState();
        return replyOk({ changed: true, ...(createdId ? { id: createdId } : {}) });
      }
      if (c.op === 'element.update_text') {
        if (c.expected === c.text) return replyOk({ changed: false });
        await applyNativeOps([{ op: 'update', id: c.id, props: { text: c.text } }], summary.pageId);
        wbRevision++; dirty = true; emitState();
        return replyOk({ changed: true });
      }
      return replyFail();
    } catch {
      return replyFail();
    }
  }

  window.addEventListener('message', event => {
    if (event.source !== parent || event.origin !== location.origin || event.data?.type !== 'tboard-whiteboard-connect' || port || !event.ports[0]) return;
    port = event.ports[0];
    sharedMode=typeof event.data.sharedId==='string';
    window.tboardWhiteboardShared=sharedMode?event.data.sharedId:undefined;
    mcpEpoch=Number.isSafeInteger(event.data.mcpEpoch)?event.data.mcpEpoch:null;
    mcpMode=mcpEpoch===null?'none':sharedMode?(event.data.mcpMode==='read'?'read':'none'):(event.data.mcpMode==='local'?'local':'none');
    port.onmessage = ({data:m}) => {
      if (m?.type === 'save' && !action && saveHandler && typeof m.id === 'string') {
        action = m; saveHandler('save');
      } else if(m?.type==='wb-mcp') { void handleWbMcp(m); } else if(m?.type==='collab-rebase'&&sharedMode&&window.tboardWhiteboardSession) {
        clearTimeout(captureTimer);
        rebasing=true;
        const session=window.tboardWhiteboardSession;
        try{
          const result=session.tboardRebase(m.base,m.remote);
          lastDocument=JSON.stringify(session.getDocument());
          post({type:'collab-rebased',id:m.id,ok:true,bytes:result.bytes,localPending:result.localPending,generation:++generation});
        }catch(e){post({type:'collab-rebased',id:m.id,ok:false,error:String(e.message||e)});}
        finally{rebasing=false;}
      }else if(m?.type==='collab-flush'&&sharedMode)capture(window.tboardWhiteboardSession,true);
      else if(m?.type==='collab-saved'&&sharedMode&&m.generation===generation&&JSON.stringify(window.tboardWhiteboardSession?.getDocument())===lastDocument)window.tboardWhiteboardSession?.markSaved('board.whiteboard');
      else if (m?.type === 'save-result' && action?.id === m.id && waiter) {
        waiter(m.ok ? {ok:true,filePath:'board.whiteboard'} : {ok:false,error:String(m.error||'저장 실패')});
      }
    };
    deliverInitial(event.data.initial);
  });
  const readImage = async f => {
    if (!f || !/\.(png|jpeg|jpg|webp|gif)$/i.test(f.name) || f.size > 4*1024*1024) return {ok:false,error:'PNG, JPG, WEBP, GIF (4MB 이하)만 사용할 수 있습니다.'};
    return {ok:true,name:f.name,path:f.name,bytes:new Uint8Array(await f.arrayBuffer())};
  };
  const pickImage = () => new Promise(resolve => {
    const input=document.createElement('input'); input.type='file'; input.accept='image/png,image/jpeg,image/webp,image/gif';
    input.style.display='none'; document.body.append(input);
    const finish = async f => {input.remove(); resolve(f ? await readImage(f) : cancel());};
    input.onchange=()=>void finish(input.files?.[0]); input.oncancel=()=>void finish();
    input.click();
  });
  window.aiOfficeEditorChoice = {get:async()=>({off:[],aiFeatures:false,locked:true}),onChange:on};
  window.whiteboardApi = {
    core:{
      consumePending:()=>initial, openFile:blocked,
      saveTarget:async r=>action && r.mode==='save' ? {ok:true,token:action.id,filePath:'board.whiteboard'} : (status('상단의 보드 저장 또는 사본 다운로드 버튼을 이용하세요.'),cancel()),
      save:r=>new Promise(resolve=>{
        if (!action || action.id !== r.token || !(r.bytes instanceof Uint8Array)) return resolve(cancel());
        const timeout=setTimeout(()=>{waiter=null;resolve({ok:false,error:'저장 응답 시간 초과'});},20000);
        waiter=result=>{clearTimeout(timeout);waiter=null;resolve(result);};
        post({type:'save-bytes',id:action.id,bytes:r.bytes});
      }),
      sendSaveRequestAck:ok=>{if(action){post({type:'save-finished',id:action.id,ok});action=null;}},
      onSaveRequest:fn=>{saveHandler=fn;return()=>{if(saveHandler===fn)saveHandler=null;};},
      saveIntoProject:blocked,setDirty:d=>{dirty=!!d;wbReady=true;wbRevision++;staged=null;emitState();if(sharedMode&&!captured)capture(window.tboardWhiteboardSession,true);},
      onCloseSaveRequest:on, sendCloseSaveResult:no,onFileRenamed:on,openLink:async()=>false,readLinkPreview:blocked,
      openHelp:()=>status('TBoard 도구: 편집, 사본 다운로드, 보드 저장.'),openFailed:async message=>status(String(message)),
      onMenuCommand:on,getLanguage:async()=> 'ko',onLanguageChanged:on,getTheme:async()=> 'light',onThemeChanged:on,
      getAutoSaveDefault:async()=>({on:false,updatedAt:0}),onAutoSaveDefaultChanged:on,onChromePressed:on,
      pickPdfFile:blocked,pickImageFile:pickImage,readDroppedFile:readImage,setProvisionalTitle:no
    },
    exporting:{
      onExportRequest:on,onPrintRequest:on,
      exportImages:async request=>{
        if(!['png','svg'].includes(request.format)||!Array.isArray(request.pages)||request.pages.length>100)return {ok:false,error:'지원하지 않는 내보내기'};
        let total=0;
        for(const page of request.pages){if(!(page.bytes instanceof Uint8Array)||(total+=page.bytes.length)>32*1024*1024)return {ok:false,error:'내보내기 32MB 제한'};}
        if(!request.pages.length)return {ok:false,error:'내보낼 페이지 없음'};
        post({type:'export-images',format:request.format,pages:request.pages});
        return {ok:true,paths:request.pages.map(p=>'page-'+p.number+'.'+request.format)};
      },copyImage:async()=>false,exportPdf:blocked,print:blocked,
      printLayout:{print:blocked,listPrinters:async()=>[]}
    },
    recovery:{writeRecoveryCopy:async()=>({ok:false}),onRecoveryCopyNow:on,sendRecoveryCopyNowDone:no,onRecoveryReset:on},
    queries:{
      onReadRequest:fn=>{readHandler=fn;if(wbReady)emitState();return()=>{if(readHandler===fn)readHandler=null;};},
      sendReadResult:reply=>{
        const pending=readPending.get(reply?.id);
        if(!pending)return;
        clearTimeout(pending.timer);readPending.delete(reply.id);
        if(reply?.error)pending.reject(new Error(reply.error));else pending.resolve(reply);
      },
      onApplyRequest:fn=>{applyHandler=fn;if(wbReady)emitState();return()=>{if(applyHandler===fn)applyHandler=null;};},
      sendApplyResult:reply=>{
        const pending=applyPending.get(reply?.id);
        if(!pending)return;
        clearTimeout(pending.timer);applyPending.delete(reply.id);
        if(reply?.error)pending.reject(new Error(reply.error));else pending.resolve(reply?.result);
      },
      onBytesRequest:on,sendBytesResult:no,
    },
    headless:{headlessJob:async()=>null,headlessDone:no},
    handoff:{take:async()=>null,reportRunStarted:no},
    ai:{getPanelPrefs:async()=>({}),onPanelPrefsChanged:on},
  };
  // Disable desktop-only controls rather than presenting them as functioning browser tools.
  const desktopLabels = new Set(['그림으로 복사','인쇄 (⌘P)','인쇄 옵션','PDF 불러오기','버전 기록','자동 저장']);
  const disableUnavailable = () => {
    for (const el of document.querySelectorAll('button, input[type="checkbox"]')) {
      const label = el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent?.trim() || el.closest('label')?.textContent?.trim();
      if (desktopLabels.has(label) && !el.disabled) {
        el.disabled = true;
        el.setAttribute('title', '데스크톱 전용 기능 — TBoard에서 지원하지 않음');
      }
    }
  };
  new MutationObserver(disableUnavailable).observe(document.getElementById('root'), {childList:true,subtree:true});
  window.addEventListener('error',e=>status('편집기 오류: '+String(e.message||'알 수 없는 오류').slice(0,180)));
})();
