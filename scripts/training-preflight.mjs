import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
// Local-only checks. Never authenticates to Cloudflare, reads secrets or writes to remote resources.
const mode = process.argv.includes('--local') ? 'local' : process.argv.includes('--configured') ? 'configured' : 'template';
const config = JSON.parse(readFileSync('wrangler.jsonc','utf8').split(/\r?\n/).filter(s=>!s.trimStart().startsWith('//')).join('\n'));
const errors=[];const need=(condition,msg)=>{if(!condition)errors.push(msg)};
const name=(s)=>typeof s==='string'&&/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(s);
const uuid=(s)=>typeof s==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s);
const kvId=(s)=>typeof s==='string'&&/^[0-9a-f]{32}$/i.test(s);
const by=(xs,k)=>xs?.find(x=>x.binding===k);
const db=by(config.d1_databases,'DB'),r2=by(config.r2_buckets,'MEDIA'),session=by(config.kv_namespaces,'SESSIONS'),oauth=by(config.kv_namespaces,'OAUTH_KV'),media=by(config.kv_namespaces,'MEDIA_KV');
need(config.workers_dev===false&&config.preview_urls===false&&!config.route&&!(config.routes?.length),'첫 배포는 workers.dev/preview_urls 비활성, 사용자 지정 라우트 없음');
need(!config.account_id&&!config.env,'원본 account_id 및 다른 환경 설정을 복사하지 않음');
need(config.assets?.binding==='ASSETS' && (mode==='local' ? !config.ai : config.ai?.binding==='AI'),'ASSETS, AI mode check');
need(mode==='local' ? config.name==='training-local-only' && config.d1_databases?.[0]?.database_id==='11111111-1111-4111-8111-111111111111' && config.r2_buckets?.[0]?.bucket_name==='training-local-bucket' : config.name!=='training-local-only','Local-only configuration must not deploy remotely');
need(db&&r2&&session&&oauth&&media&&config.kv_namespaces.length===3,'DB, MEDIA, SESSIONS, MEDIA_KV, OAUTH_KV 확인');
need(session?.id===oauth?.id && session?.id!==media?.id,'세션과 OAuth는 같은 KV, 미디어 KV는 별도');
need(config.durable_objects?.bindings?.some(x=>x.name==='BOARD_DO')&&config.durable_objects?.bindings?.some(x=>x.name==='DOC_DO'),'Durable Objects 바인딩 보존');
need(config.migrations?.length===2,'Durable Objects 마이그레이션 보존');
need(!Object.keys(config.vars??{}).some(k=>/SECRET|PASSWORD|TOKEN|API_KEY/i.test(k)),'vars에 비밀을 저장하지 않음');
const sql=readdirSync('migrations').filter(f=>f.endsWith('.sql'));
need(sql.length===18,'D1 SQL 파일 18개 기준 확인(버전이 바뀌면 진행자와 대조)');
for(const f of ['README.md','TRAINING-LICENSES.md','public/licenses/office/IEUM-LICENSE.txt','public/licenses/office/IEUM-NOTICE.txt'])need(existsSync(f),`파일 누락: ${f}`);
const hidden=[];function walk(dir){for(const e of readdirSync(dir,{withFileTypes:true})){const file=join(dir,e.name);if(e.name==='.DS_Store'||e.name==='.dev.vars'||e.name==='.env'||e.isSymbolicLink())hidden.push(file);if(e.isDirectory())walk(file)}}walk('public');need(hidden.length===0,'public 내 숨김파일·비밀·심볼릭 링크 확인');
const raw=JSON.stringify(config);
if(mode==='template'){need(raw.includes('REPLACE_WITH_'),'실습용 템플릿의 자리표시자가 없음: 구성 후에는 --configured 사용');}
else{need(!raw.includes('REPLACE_WITH_'),'모든 자리표시자를 본인 자원으로 교체');need(name(config.name)&&name(db?.database_name)&&name(r2?.bucket_name),'Worker·D1·R2 이름 형식 확인');need(uuid(db?.database_id)&&kvId(session?.id)&&kvId(media?.id),'D1/KV ID 형식 확인');need(/^[1-9][0-9]*$/.test(config.ratelimits?.[0]?.namespace_id??''),'요청 제한 ID는 양의 정수 문자열');}
if(errors.length){console.error('중단:\n- '+errors.join('\n- '));process.exit(1)}
console.log(`PASS (${mode}) · D1 SQL ${sql.length}개 · 자원 구성/공개 차단/파일 검사 통과`);
console.log('계정 소유권, 실제 리소스 ID 일치, 원격 권한, 로그인 및 라이선스 전체 검증은 별도 확인해야 합니다.');
