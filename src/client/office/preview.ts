import JSZip from 'jszip';
import { assertZipInflatesWithinLimits } from './vendor/zip-gate';
import { attachmentProblems, readAttachments, readBareSums, readSumReadingMismatches, readWordTimes, readWrongWeekdays, withCommas } from './vendor/doc-rules/official-notation';

export const MAX_FILE = 25 * 1024 * 1024;
const limits = { maxParts: 2500, maxPartBytes: 24 * 1024 * 1024, maxTotalBytes: 80 * 1024 * 1024 };
export type Section = { title: string; text: string };
const all = (e: Document | Element, name: string) => Array.from(e.getElementsByTagNameNS('*', name));
function xml(s: string) {
  if (/<!DOCTYPE|<!ENTITY/i.test(s)) throw Error('외부 XML 정의는 지원하지 않습니다.');
  const d = new DOMParser().parseFromString(s, 'application/xml');
  if (d.querySelector('parsererror')) throw Error('문서 XML을 읽을 수 없습니다.');
  return d;
}
function textLines(d: Document, p: string, t: string) {
  return all(d,p).map(n=>all(n,t).map(x=>x.textContent || '').join('')).filter(Boolean).join('\n');
}
export function extension(name: string) { return name.split('.').pop()?.toLowerCase() || ''; }
export function supportsPreview(name: string) { return ['docx','xlsx','pptx','hwpx','hwp','odt','txt','md','csv'].includes(extension(name)); }
export async function extractDocument(name: string, bytes: Uint8Array): Promise<Section[]> {
  if (bytes.byteLength > MAX_FILE) throw Error('25MB 이하 파일만 미리 볼 수 있습니다.');
  const ext = extension(name);
  if (['txt','md','csv'].includes(ext)) return [{title:'본문',text:new TextDecoder().decode(bytes).slice(0, 500000)}];
  if (ext === 'hwp') throw Error('한글 원본은 페이지 미리보기로 열어 주세요.');
  await assertZipInflatesWithinLimits(bytes,limits,{allowHwpxBinDataTrailer:ext==='hwpx'});
  const zip = await JSZip.loadAsync(bytes);
  const entries = Object.keys(zip.files);
  const load = async (p: string) => { const f = zip.file(p); if (!f) throw Error('문서 본문이 없습니다.'); return xml(await f.async('string')); };
  const seq = (re: RegExp) => entries.filter(p=>re.test(p)).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})).slice(0,100);
  if (ext==='docx') return [{title:'본문',text:textLines(await load('word/document.xml'),'p','t').slice(0,500000)}];
  if (ext==='odt') { const d=await load('content.xml'); return [{title:'본문',text:[...all(d,'h'),...all(d,'p')].map(e=>e.textContent).join('\n').slice(0,500000)}]; }
  if (ext==='hwpx') return Promise.all(seq(/^Contents\/section\d+\.xml$/i).map(async(p,i)=>({title:`구역 ${i+1}`,text:textLines(await load(p),'p','t').slice(0,100000)})));
  if (ext==='pptx') return Promise.all(seq(/^ppt\/slides\/slide\d+\.xml$/).map(async(p,i)=>({title:`슬라이드 파일 ${i+1}`,text:textLines(await load(p),'p','t').slice(0,100000)})));
  if (ext==='xlsx') {
    let strings:string[]=[];
    if(zip.file('xl/sharedStrings.xml')) strings=all(await load('xl/sharedStrings.xml'),'si').map(e=>all(e,'t').map(t=>t.textContent).join(''));
    return Promise.all(seq(/^xl\/worksheets\/sheet\d+\.xml$/).map(async(p,i)=>({title:`시트 파일 ${i+1}`,text:all(await load(p),'row').slice(0,500).map(row=>all(row,'c').slice(0,80).map(c=>{let val=all(c,'v')[0]?.textContent||'';if(c.getAttribute('t')==='s') val=strings[Number(val)]||''; if(c.getAttribute('t')==='inlineStr') val=all(c,'t').map(t=>t.textContent).join('');const f=all(c,'f')[0]?.textContent;return `${c.getAttribute('r')||''}: ${val}${f?' (수식: '+f+')':''}`;}).join(' | ')).join('\n').slice(0,100000)})));
  }
  throw Error('지원하지 않는 형식입니다.');
}
export function checkOfficial(text: string) {
  const paragraphs=text.split('\n').slice(0,10000).map((text,index)=>({text,index}));
  const messages=paragraphs.flatMap(({text,index})=>[
    ...readWrongWeekdays(text).map(x=>`${index+1}줄 · ${x.text}: ${x.actual?`실제 ${x.actual}요일`:'존재하지 않는 날짜'}`),
    ...readSumReadingMismatches(text).map(x=>`${index+1}줄 · 금액 ${x.figure}원과 한글 금액 ${x.words}(${x.wordsValue.toLocaleString('ko-KR')}원) 불일치`),
    ...readBareSums(text).map(x=>`${index+1}줄 · ${x} → ${withCommas(x)} (금액 자릿점)`),
    ...readWordTimes(text).map(x=>`${index+1}줄 · ${x.text} → ${x.suggested} (시간 표기 검토)`),
  ]);
  const {listed,headings}=readAttachments(paragraphs);
  return [...messages,...attachmentProblems(listed,headings).map(x=>`${x.index+1}줄 · ${x.label}`)].slice(0,200);
}

/** Bounded same-origin read; opening a document never forwards its bytes to an external viewer. */
export async function readOfficeAttachment(src:string,signal?:AbortSignal):Promise<Uint8Array>{
  const u=new URL(src,location.href);
  if(u.origin!==location.origin||!u.pathname.startsWith('/api/media/'))throw Error('티보드 첨부파일만 직접 열 수 있습니다. 외부 파일은 다운로드 후 열어 주세요.');
  const r=await fetch(u,{credentials:'include',signal});if(!r.ok||!r.body||r.headers.get('content-type')?.includes('text/html'))throw Error('파일에 접근할 수 없습니다.');
  const reader=r.body.getReader();const parts:Uint8Array[]=[];let n=0;try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>MAX_FILE)throw Error('25MB 이하 파일만 열 수 있습니다.');parts.push(value);}}finally{await reader.cancel().catch(()=>{});}const buf=new Uint8Array(n);let at=0;for(const part of parts){buf.set(part,at);at+=part.length;}return buf;
}
