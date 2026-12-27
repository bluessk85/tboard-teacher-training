import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
// Run only in a fresh local-only practice copy. No network calls or remote writes.
const file='wrangler.jsonc', secret='.dev.vars';
const raw=readFileSync(file,'utf8');
if(!raw.includes('REPLACE_WITH_UNIQUE_WORKER_NAME')||existsSync(secret)||existsSync('.env')||existsSync('.wrangler')){console.error('중단: 새 실습 사본인지 확인하세요. 기존 환경/비밀을 덮어쓰지 않습니다.');process.exit(1)}
const c=JSON.parse(raw.split(/\r?\n/).filter(x=>!x.trimStart().startsWith('//')).join('\n'));
if(c.account_id||c.route||c.routes?.length||c.workers_dev!==false||c.preview_urls!==false){console.error('중단: 배포 설정이 안전한 템플릿이 아닙니다.');process.exit(1)}
c.name='training-local-only';c.d1_databases[0].database_name='training-local-db';c.d1_databases[0].database_id='11111111-1111-4111-8111-111111111111';c.r2_buckets[0].bucket_name='training-local-bucket';for(const k of c.kv_namespaces)k.id=k.binding==='MEDIA_KV'?'2'.repeat(32):'1'.repeat(32);c.ratelimits[0].namespace_id='99887766';delete c.ai;
writeFileSync(secret,`SESSION_SECRET=${randomBytes(32).toString('hex')}\nOWNER_PASSWORD=${randomBytes(16).toString('hex')}\n`,{mode:0o600,flag:'wx'});
writeFileSync(file,JSON.stringify(c,null,2)+'\n');
console.log('로컬 전용 구성 완료. .dev.vars는 본인이 로컬 편집기로만 확인하세요. AI 바인딩 제거. 원격 배포 금지.');
