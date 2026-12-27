# TBoard 교사연수 실습용 저장소

> 이 저장소는 연수 참가자가 자신의 Cloudflare 계정에서 **독립된 TBoard**를 만들어 보는 실습본입니다. 강사의 운영 서버·학생 게시물·기존 데이터베이스를 복제하지 않습니다. **핵심은 OpenBot에 GitHub·Cloudflare를 연결하고 프롬프트로 작업을 맡기는 것입니다.** 각 단계에서 OpenBot이 읽기 조회와 실행 결과를 보고하고 교사는 승인합니다. 계정 인증, 보호된 Secret 설정 등은 안전한 전용 입력 화면에서 본인이 직접 진행합니다. 2026.12.27. 강사 계정에서는 실제 독립 배포, MCP 연결, 비공개 가상 글의 저장·웹 새로고침·MCP 재조회 일치를 확인했습니다. 새 참가자는 자신의 계정·권한·비용·공개 범위를 확인한 후 진행하세요. [실제 시연 화면](https://sonssam-ai-workshop.bluesskssk.workers.dev/tboard-demo).

## OpenBot 자동 설정 실습의 기본 원칙

**실제 연수는 통합 프롬프트 한 번으로 시작합니다.** [실습 웹슬라이드](https://sonssam-ai-workshop.bluesskssk.workers.dev/tboard-practice)에서 요청을 복사해 같은 OpenBot 대화에 보내세요. 이름·ID를 직접 입력할 필요는 없습니다. 아래 상세 단계는 OpenBot의 수행 지침이자 교사의 검증·문제 해결용 참고 자료입니다. OpenBot은 연결 계정과 기준 커밋을 확인하고, 독립 실습용 자원 이름을 제안한 뒤 승인된 신규 자원만 생성합니다. 반환된 실제 이름과 ID를 개인 로컬 실습 기록(Git 작업 폴더 밖)에 남기고 다음 단계에서는 다시 조회하여 대조합니다. 값이 누락되면 추측하지 않습니다. 비밀번호·토큰·API 키·실제 학생 자료는 일반 실습 기록에 남기지 않습니다. 계정은 공식 로그인(OAuth)을 우선 이용하며, 별도 키나 토큰이 필요하면 확인된 전용 보안 입력·저장 기능을 이용합니다. Worker에서 필요한 비밀은 암호화된 Cloudflare Secret으로 등록하고 값 대신 등록 여부만 확인합니다.

- 교사: 본인 계정 연결·인증, 변경 계획 승인, 보호된 Secret 입력, 실제 동작 확인.
- OpenBot: 연결 계정·자원 이름과 ID 조회, 설정 파일 자동 반영, 빌드 및 승인 후 배포, 버전·시험 주소·가상 글 검증.
- 새 대화에서 재개 시 로컬 기록과 현재 계정·자원을 재검증합니다. 일반 프롬프트에는 수동 자리표시자가 없습니다. 웹슬라이드의 접힌 문제 해결 입력은 필요한 때에만 별도 진단 프롬프트를 만드는 보조 기능입니다.

## 1. 연수 전에 준비할 것

- OpenBot (사용할 AI 서비스의 실습 가능한 유료 구독 계정), GitHub 계정, Cloudflare 계정
- OpenBot에서 GitHub와 Cloudflare 연결 확인. Cloudflare 연결과 실행 환경의 Wrangler 인증은 별개입니다.
- Node.js 22 권장, npm, Git. 기존 버전을 지우기보다는 `node -v`, `npm -v`, `git --version`으로 먼저 확인하세요.
- 저장소는 준비 기간 비공개이며 연수 시 공개를 계획하고 있습니다. 공개 전에 권리와 데이터 안전을 최종 확인합니다. 그 전에는 진행자가 안내한 범위에서만 사용하세요. 저장소의 주소만 안다고 파일을 읽을 수 있는 것은 아닙니다. 참가자별 접근 권한은 진행자가 확인합니다.
- [교사연수 실습 웹슬라이드](https://sonssam-ai-workshop.bluesskssk.workers.dev/tboard-practice) · [사전 준비](https://sonssam-ai-workshop.bluesskssk.workers.dev/prepare)

## 2. 나만의 작업 사본 만들기

진행자가 지정한 커밋을 **새 폴더**에 체크아웃하고 원본 저장소에는 푸시하지 않습니다. OpenBot에서 작업 폴더, 커밋, 프로젝트가 사용하는 Node/npm 버전, 설치 출처와 대상 계정을 먼저 확인합니다. 가급적 실습 기준 커밋을 사용하세요. `npm ci`는 프로젝트의 잠금 파일을 사용하며 인터넷 접속 및 패키지 설치가 필요합니다. 실행 전 설치 계획을 확인하세요.

```sh
npm run check:training
npm ci
node -v
npm -v
npx wrangler --version
npx wrangler whoami
```

첫 번째 명령은 의존성 설치 없이 템플릿을 확인합니다. `whoami`는 로그인 대상 계정을 확인하는 명령이며, 인증이 필요할 경우 교사가 직접 브라우저에서 인증합니다. 토큰은 프롬프트에 쓰지 마세요. 별도 인증정보가 필요하면 공식 로그인 또는 지원이 확인된 보안 입력 화면을 이용합니다. 여기서 대상이 다르면 멈춥니다.

## 3. Cloudflare 자원 4개를 새로 준비하기

| 구분 | 내 새 자원 | 설정의 바인딩 |
| --- | --- | --- |
| D1 데이터베이스 | 빈 DB 1개 | `DB` |
| R2 저장 공간 | 빈 비공개 버킷 1개 | `MEDIA` |
| KV 1 | 새 세션 KV | `SESSIONS`, `OAUTH_KV` (같은 ID) |
| KV 2 | 새 미디어 KV | `MEDIA_KV` (별도 ID) |

Worker 이름과 요청 제한 ID도 고유해야 합니다. OpenBot이 고유한 이름 세트를 제안하고 승인 후 빈 자원을 생성·재조회합니다. 기존 DB·R2·KV를 재사용하지 않고, 동명이거나 권한이 불확실하면 중단합니다. 계정·자원 이름과 실제 ID는 OpenBot이 로컬 기록에서 대조합니다. ID는 비밀번호가 아니지만 불필요하게 공유할 필요가 없습니다.

## 4. 설정 파일 바꾸기

`wrangler.jsonc`에는 `REPLACE_WITH_...` 자리표시자가 있습니다. 별도 원격 전용 작업 사본에서만 OpenBot이 조회한 실제 값으로 자동 교체합니다. 교사가 ID를 수동으로 찾아 적을 필요가 없습니다.

| 항목 | 값 |
| --- | --- |
| `name` | 본인의 새 Worker 이름 |
| D1 `database_name`, `database_id` | 본인의 빈 DB 이름과 UUID |
| R2 `bucket_name` | 본인의 새 버킷 이름 |
| `SESSIONS`, `OAUTH_KV`의 `id` | 동일한 새 세션 KV ID |
| `MEDIA_KV`의 `id` | 별도의 새 미디어 KV ID |
| `AUTH_RATE_LIMITER.namespace_id` | 계정 안에서 충돌이 없는 양의 정수 문자열 |
| `workers_dev`, `preview_urls` | **처음에는 둘 다 false** |

`ASSETS`, `AI`, `BOARD_DO`, `DOC_DO`, Durable Objects 마이그레이션은 유지합니다. 기존 강사 계정 ID, 운영 주소, `.dev.vars`, 토큰, 비밀번호, 실사용 데이터를 복사하지 않습니다. `vars`에 비밀을 넣지 않습니다. 이전 `npm run check:*`는 본 실습 스냅샷에 포함되지 않은 개발 전용 테스트를 가리켰으므로 제거했습니다.

```sh
npm run check:training -- --configured
```

이는 자리표시자, 형식, 바인딩, 공개 주소 차단, 숨김파일만 점검합니다. **계정의 실제 소유권·원격 자원 충돌·쓰기 권한은 증명하지 않습니다.** OpenBot의 변경 요약을 Cloudflare 대시보드와 직접 대조하세요.

## 5. D1 마이그레이션 및 빌드

진행자가 본인 계정과 빈 DB를 확인한 뒤에만 진행합니다. 프로젝트 기준 SQL 파일은 18개입니다. `0008` 파일 두 개는 각각 별개의 이력입니다. 오류/부분 적용 시 자동 재시도하거나 이력을 수동으로 성공 처리하지 않습니다.

```sh
# 먼저 읽기 전용으로 대상과 미적용 목록 확인
npx wrangler d1 migrations list DB --remote
# 진행자 확인 후에만, 정확한 새 DB에 적용
npm run db:migrate:remote
# 적용 후 다시 목록 확인
npx wrangler d1 migrations list DB --remote
# 빌드 (원격 게시가 아님)
npm run build
```

Cloudflare D1 대시보드에서 `d1_migrations` 이력과 실제 테이블을 확인합니다. 그 다음 `dist`의 파일 수·개별 크기·숨김파일과 생성 설정을 확인합니다. 시험 기준 빌드는 25 MiB 미만의 최대 자산을 만들었으나, 버전마다 다시 확인해야 합니다. 무료 플랜 한도·요금·계정 제한은 최신 Cloudflare 문서와 대시보드에서 확인합니다. 외부 AI를 호출하는 기능은 실제 요청/비용이 발생할 수 있습니다. 실습에는 합성 자료만 사용합니다.

## 6. 최초 배포는 비공개, 그 후 비밀 직접 입력 (진행자 검증 후)

이 단계부터는 **전체 원격 시연이 확인된 경우에만** 진행합니다. 첫 업로드 전에 `workers_dev: false`, `preview_urls: false`, 사용자 지정 도메인/라우트 없음, 정확한 새 계정과 네 자원, 승인된 정책을 대조합니다. `npm run deploy`는 구성 점검과 빌드 후 Worker에 실제 배포합니다. 이 명령은 미리 실행하거나 타인 Worker를 대상으로 하지 않습니다.

1. 진행자 승인 후 `npm run deploy`. 첫 배포 후 대시보드에서 대상과 바인딩, 공개·미리보기 주소 비활성 상태를 확인합니다.
2. 보호된 Secret 입력 기능이 검증된 경우 본인이 해당 화면에서, 아니면 Cloudflare 대시보드 → Worker → Settings → Variables and Secrets에서 **Secret**으로 `SESSION_SECRET`과 `OWNER_PASSWORD`를 입력합니다. 강력하고 서로 다른 값을 사용합니다. 값은 AI 대화·코드·Git·공유 화면에 넣지 마세요. `OWNER_PASSWORD_HASH`를 함께 입력하지 않는 실습 기준이며, 별도 해시 사용 시 우선순위를 확인합니다.
3. 두 비밀이 등록된 사실만 확인합니다. 실제 값은 표시하지 않습니다. 진행자가 주소 공개의 필요성과 접근 통제를 확인할 때까지 두 URL을 꺼 둡니다.
4. 필요한 경우 진행자 승인 후 Cloudflare Access 등 접근 통제 또는 별도 시험 URL을 구성합니다. 공개 URL은 누구나 접근 가능하다는 전제에서 **합성 데이터만** 사용합니다. 브라우저 로그인 실패 시 즉시 비활성화하고 원인을 확인합니다. 대시보드에서만 설정을 바꾸면 다음 Wrangler 배포 때 덮어쓸 수 있으므로 승인된 구성도 일치시킵니다.

## 7. 결과 검증과 MCP 연결 (선택)

- 시험 URL → 올바른 비밀번호/틀린 비밀번호 → 새 시험 보드 → 글 저장 → 새로고침 → 보기/참여 링크를 별도 브라우저 프로필에서 시험 → 이미지 → 로그아웃을 실제 확인합니다.
- AI 기능은 비용·데이터 전달 범위·바인딩을 확인한 뒤에만 합성 자료로 시험합니다. 보드 글이나 댓글이 모델 입력에 포함될 수 있습니다.
- MCP는 본인의 주소와 별도 권한으로 연결합니다. 공식 인증(OAuth)을 우선 이용하고, 토큰이 필요한 경우 앱의 전용 보안 입력·저장이 지원되는지 확인한 뒤 직접 등록합니다. 먼저 읽기 전용 도구 목록과 합성 게시물 조회를 확인하고, 쓰기는 별도 승인 후 시험합니다. 실습 학생 실명·상담 정보는 넣지 않습니다.
- 오류가 발생하면 자동 재배포/재시도/삭제하지 말고, **현재 단계, 오류 문구, 대상 이름, 다음 확인 한 가지**를 기록합니다. 비밀·개인 데이터는 제외합니다.

## 공유·라이선스

이 저장소의 접근 허용 범위는 진행자가 결정합니다. TBoard 자체 소스 전체를 오픈소스로 공개한다는 의미가 아닙니다. IeumOffice, rhwp, PDF.js, 글꼴 등 제3자 구성 요소의 고지와 라이선스를 유지합니다. [라이선스 및 데이터 검토](TRAINING-LICENSES.md)를 참고하세요. 실습본은 전체 법적 검토나 보안 인증을 받은 제품이 아닙니다.

공식 참고: [D1 마이그레이션](https://developers.cloudflare.com/d1/reference/migrations/), [Workers.dev 주소](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/), [Version URLs](https://developers.cloudflare.com/workers/versions-and-deployments/version-urls/), [Secrets](https://developers.cloudflare.com/workers/configuration/secrets/).
## 보충: 로컬에서 먼저 실습하는 방법

**권한과 비용:** 개인 GitHub 비공개 저장소에 협업자를 초대하면 읽기 권한뿐 아니라 쓰기 권한도 생깁니다. 참가자가 소스만 사용할 경우, 권리·개인정보 검토 완료 후 지정 커밋의 소스 ZIP을 학교 승인 경로로 받아 자기 컴퓨터에 푸는 방식이 적절합니다. [GitHub 권한 안내](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/repository-access-and-collaboration/permission-levels-for-a-personal-account-repository). R2는 무료 제공량과 별도로 활성화에 구독 등록/checkout이 필요할 수 있습니다. [R2 시작 안내](https://developers.cloudflare.com/r2/get-started/). ChatGPT 유료 구독과 API 결제는 별개입니다. [OpenAI 도움말](https://help.openai.com/en/articles/9039756-managing-billing-for-chatgpt-and-the-api-platform).

진행자에게 받은 실습 소스를 새 로컬 전용 폴더에 풀고 아래 명령을 그 폴더에서 실행합니다. 로컬 환경 준비 명령은 자리표시자를 합성 값으로 바꾸고 AI 바인딩을 제거합니다. 기존 설정과 비밀을 덮어쓰지 않으며 `.dev.vars`에는 로컬 시험용 무작위 값이 생성됩니다. 이 파일 자체는 암호화되지 않으므로 실제 계정 비밀을 담지 말고 Git·공유·동기화에서 제외합니다. 본인이 로컬 편집기로만 열어 `OWNER_PASSWORD`를 확인해 로그인하고 AI 대화나 화면 공유에 공개하지 않습니다.

```sh
npm ci
npm run prepare:local
npm run check:training -- --local
npm run db:migrate:local
npm run dev -- --host 127.0.0.1
```

브라우저에서 실행 주소를 열어 가상 보드와 글, 이미지 저장 및 새로고침을 확인한 후 종료합니다. D1/R2/KV는 로컬 모의 환경이며 원격 AI는 호출하지 않습니다. 원격 배포와 원격 DB 명령은 로컬 모드의 사전 검사에서 거부됩니다. 원격 실습은 새로운 원본 사본에서 진행하고, 계정과 비용을 확인한 경우에만 참여합니다. 원격 전체 시연이 완료되지 않으면 로컬 실습 또는 진행자 시연에서 마칩니다. [Cloudflare 로컬 데이터 안내](https://developers.cloudflare.com/workers/local-development/local-data/).
