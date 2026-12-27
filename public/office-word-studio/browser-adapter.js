/* TBoard browser adapter for the official IeumOffice 0.14.4 Docs renderer.
 * No Electron IPC, local path access, cloud AI, or automatic storage. */
(()=>{
"use strict";
const noop=()=>{},sub=()=>noop,ret=value=>async()=>value;
const safeName=(name='새 문서.docx')=>String(name).split(/[\\/]/).pop().replace(/[:*?"<>|]/g,'_').slice(0,120).replace(/\.docx$/i,'')+'.docx';
const status=(message)=>{window.parent.postMessage({type:'tboard-word-status',message},location.origin);};
let lastMenu=null,lastObjectUrl=null,menuHandler=null,closeHandler=null,checkedDirty=false,epoch=0,filename='새 문서.docx',nativeReady=false;
const signal=()=>window.parent.postMessage({type:'tboard-word-state',epoch,name:filename,ready:nativeReady},location.origin);
function dirty(){checkedDirty=false;closeHandler?.();return checkedDirty;}
function replace(){if(dirty()&&!confirm("저장하지 않은 변경 내용을 버릴까요?"))return false;epoch++;if(lastMenu==='new')filename='새 문서.docx';signal();return true;}
function registerMenu(fn){menuHandler=fn;return ()=>{if(menuHandler===fn)menuHandler=null;};}
function bytesUrl(bytes){if(lastObjectUrl)URL.revokeObjectURL(lastObjectUrl);lastObjectUrl=URL.createObjectURL(new Blob([bytes]));return lastObjectUrl;}
function chooseLocal(accept,handler){
 return new Promise(resolve=>{const input=document.createElement('input');input.type='file';input.accept=accept;input.hidden=true;document.body.append(input);
 const done=v=>{input.remove();resolve(v)};input.addEventListener('cancel',()=>done(null));input.addEventListener('change',async()=>{try{done(input.files?.[0]?await handler(input.files[0]):null)}catch(e){status(e instanceof Error?e.message:String(e));done(null)}});input.click()});
}
async function openDocx(){
 return chooseLocal('.docx',async f=>{if(!/\.docx$/i.test(f.name)||f.size>25*1024*1024)throw Error('DOCX 25MB 이하 파일을 선택하세요.');const b=await f.arrayBuffer(),v=new Uint8Array(b);
 if(v.length<4||v[0]!==0x50||v[1]!==0x4b)throw Error('암호화된 파일 또는 유효하지 않은 DOCX는 지원하지 않습니다.');
 filename=safeName(f.name);signal();return {path:filename,name:filename,hash:'browser-copy',dataUrl:bytesUrl(b),untitledCopy:true};});
}
async function pickImage(){return chooseLocal('.png,.jpg,.jpeg,.gif',async f=>{if(!['image/png','image/jpeg','image/gif'].includes(f.type)||f.size>8*1024*1024)throw Error('PNG·JPEG·GIF 8MB 이하를 선택하세요.');const data=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result));r.onerror=reject;r.readAsDataURL(f);});return {base64:data.split(',')[1],mime:f.type,name:f.name};});}
async function save(path,data,auto=false){if(auto===true)return {ok:false,skipped:true};const name=safeName(path),url=URL.createObjectURL(new Blob([data],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'})),a=document.createElement('a');a.href=url;a.download=name.replace(/\.docx$/i,'').replace(/-편집본$/,'')+'-편집본.docx';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);filename=name;signal();status('DOCX 사본 다운로드 요청 완료. 원본은 변경되지 않았습니다.');return {ok:true,path:name,dataUrl:bytesUrl(data)}}
function unsupported(){status('이 기능은 데스크톱 전용입니다. 웹에서는 파일 편집 및 DOCX 사본 저장을 지원합니다.');return {ok:false,error:'브라우저에서 지원하지 않는 데스크톱 기능입니다.'};}
const refuse=async()=>unsupported(),warnNull=async()=>{unsupported();return null;};
const desktop={
 getLanguage:ret('ko'),getSystemLocale:ret('ko-KR'),getTheme:ret('light'),getDocumentTheme:ret('light'),getAutoSaveDefault:ret({on:false,updatedAt:0}),getAuthorName:ret('TBoard'),getAiPanelPrefs:ret({}),getDocDefaultZoom:ret(100),getRecentFiles:ret([]),getAiSettings:ret({provider:'auto',providers:{}}),getPathForFile:()=>'',fontFamilyInfo:ret([]),
 onLanguageChanged:sub,onThemeChanged:sub,onDocumentThemeChanged:sub,onAiPanelPrefsChanged:sub,onAuthorNameChanged:sub,onAutoSaveDefaultChanged:sub,onAiSettingsChanged:sub,onChromePressed:sub,onRenamedDocx:sub,onOpenDocx:sub,onZoteroRequest:sub,onMenuCommand:registerMenu,onContextMenuRequest:sub,onViewImage:sub,onMcpCommand:sub,signalMcpReady(){nativeReady=true;signal();},reportViewMenuState:noop,onTeardown:sub,onCloseCheck:fn=>{closeHandler=fn;return ()=>{if(closeHandler===fn)closeHandler=null;};},onCloseSaveRequest:sub,onWriteRecoveryNow:sub,onRecoveryCopyDropped:sub,
 docPasswordIntentRevision:ret(0),discardDocPasswordIntents:ret(undefined),consumePendingOpenDocx:ret(null),consumeNewBlankDoc:ret(true),consumeAiDocContent:ret(null),consumeDocCopy:ret(null),consumeHeadlessExport:ret(null),confirmDocumentReplace:async()=>replace(),openDocx,openDocxPath:warnNull,openDocxDecrypt:refuse,pickSaveAsPath:async(name)=>({path:safeName(name),kind:'docx'}),saveDocx:save,saveDocxAs:(path,data)=>save(path,data,false),saveDocxNew:save,pickImage,
 reportCloseCheck:s=>{checkedDirty=!!s.dirty;},reportCloseSaveResult:noop,reportMcpResult:noop,writeRecoveryCopy:ret({ok:false,skipped:true}),listPrinters:ret([]),spellLanguages:ret([]),spellDiag:noop,armContextMenu:noop,claimContextMenu:noop,printLayout:{print:refuse,onProgress:sub,closePreview:ret(undefined)},print:refuse,printPdfBuffer:warnNull,exportPdf:refuse,exportHwp:refuse,exportHtml:refuse,exportMarkdown:refuse,printSelectionPdf:refuse,pickMergeDataSource:warnNull,writeMergeOutput:refuse,setDocPassword:refuse,saveDocxTo:refuse,saveDocxIntoProject:refuse,materializeDocx:warnNull,fetchImage:warnNull,aiGenerateImage:refuse,readUrl:refuse,webSearch:refuse,kbSearch:refuse,kbRead:refuse,setAiSettings:refuse,openAiModelSettings:unsupported,openNewTab:unsupported,createDocument:refuse,saveImageAs:refuse,readAttachment:warnNull,readAttachmentImage:warnNull,pickAttachments:warnNull,openSourcePath:unsupported,zoteroCommand:refuse,respondToZotero:noop,spellAddWord:refuse,spellIgnoreWord:refuse,spellReplace:refuse,spellSetLanguages:refuse
};
window.desktop=desktop;
window.aiOfficeEditorChoice={get:ret({off:[],aiFeatures:false,locked:true}),onChange:sub};
window.tboardWordBridge=Object.freeze({
 state:()=>({epoch,name:filename,ready:nativeReady}),
 isDirty:dirty,
 editor:()=>document.querySelector('.tiptap[contenteditable]')?.editor ?? null,
 menu:action=>{if(!['new','open','save','save-as'].includes(action))return false;if(!menuHandler)return false;lastMenu=action;menuHandler(action);signal();return true;}
});
window.addEventListener('beforeunload',e=>{if(dirty()){e.preventDefault();e.returnValue='';}});
window.addEventListener('DOMContentLoaded',()=>{
 const style=document.createElement('link');style.rel='stylesheet';style.href='./browser-adapter.css';document.head.append(style);
 // Native app's quick print/autosave are not browser file operations.
 const hideUnsupported=()=>{for(const b of document.querySelectorAll('button[aria-label^="인쇄"],button[aria-label="인쇄 옵션"],[role="switch"]')){const label=(b.getAttribute('aria-label')||'')+(b.textContent||'');if(b.matches('[role="switch"]')&&!label.includes('자동 저장')&&!b.closest('[class*="autosave"], [class*="auto-save"]'))continue;b.setAttribute('disabled','');b.setAttribute('aria-disabled','true');b.title='웹에서는 지원하지 않는 데스크톱 기능입니다.';}};
 const mo=new MutationObserver(hideUnsupported);mo.observe(document.body,{childList:true,subtree:true});hideUnsupported();
});
})();
