# 교사연수 실습본: 공유 범위와 제3자 고지

## 배포 범위
- TBoard 자체 코드는 소유자의 비공개 교사연수 실습본입니다. 저장소 접근 권한이 코드 전체의 공개 재배포 허가를 뜻하지 않습니다. 제3자 권리는 각각의 라이선스를 따릅니다. 참가자 접근을 열거나 공개 저장소로 바꾸기 전, 진행자가 대상과 범위 및 라이선스 검토를 완료해야 합니다.
- 운영 데이터를 포함시키지 않으며, 실제 학생·교직원 개인정보, 비밀, 토큰, 계정 자원 ID 및 실사용 스냅샷을 전달하지 않습니다. 실습본의 과거 커밋도 접근 시 읽을 수 있으니 공유 범위를 검토합니다.

## 구성 요소 및 원문 고지
| 구성 요소 | 출처와 고지 |
| --- | --- |
| IeumOffice (Apache-2.0) 및 GenOffice 기반 구성 요소 | [IeumOffice](https://github.com/pblsketch/ieumoffice), [GenOffice](https://github.com/genspark-ai/genoffice). `public/licenses/office/IEUM-LICENSE.txt`, `IEUM-NOTICE.txt`, `README.txt` 참조. 원문 고지 유지. |
| HWP/rhwp | [rhwp](https://github.com/edwardkim/rhwp). `public/office-studio/LICENSE-rhwp.txt`, `THIRD-PARTY-LICENSES-rhwp.md`, `public/licenses/office/RHWP-LICENSE.txt`, `RHWP-THIRD-PARTY.md`. |
| 스프레드시트·슬라이드·마인드맵 | 각 `public/office-official-{sheets,slides,mindmap}/LICENSE.txt`, `NOTICE.txt`, `THIRD-PARTY-NOTICES.txt`, 유니코드 및 글꼴 고지. |
| 화이트보드 | `public/office-official-whiteboard/BROWSER-ADAPTER.txt`의 수정·출처·동일 제품군 라이선스 경로(슬라이드의 원문 고지) 참조. |
| PDF 편집기·PDF.js·글꼴 | `public/licenses/office/pdf/`와 `public/office-official-pdf/pdfjs/` 내 라이선스. |
| Word | `public/office-word-studio/LICENSE-IEUM.txt`, `NOTICE-IEUM.txt`, 글꼴 라이선스. |
| npm 의존성 | `package-lock.json`으로 버전 고정. 설치한 각 의존성의 라이선스·저작권 고지 준수. 번들 재배포 시 별도 확인. |

## 2026년 12월 27일 파일 검토 결과
- 기존 950개 추적 파일 전체의 바이트에서 알려진 계정/학교 식별 문자열, 일반적 API 토큰·AWS 키·개인키 패턴, 내부 주소·전화번호 패턴, 금지 환경 파일 이름을 검사했습니다. 해당 패턴 0건. 이 검사는 모든 형태의 비밀·인코딩·개인정보를 보증하지 않습니다.
- 4개 rhwp JS/타입 선언의 문서 주석에서 upstream 예제 로컬 경로의 사용자 부분을 중립 경로로 교체했습니다. 모듈 동작 코드는 그대로입니다. 공식 upstream의 빈 HWP 원본은 바이트 동일성을 확인한 뒤 현재 연수본에서 작성자 관련 요약 문자열 및 작성·저장 시간 필드를 비웠습니다. 이외 OLE 스트림은 바이트 동일합니다. 원본의 공개 upstream 이력은 보존되며, 기존 커밋의 공개 출처 메타데이터는 남습니다. 수정된 HWP는 편집기에서 재검증이 필요합니다.
- PNG 5개는 텍스트형 메타데이터가 없음을 확인했습니다. 공개 Office 번들·글꼴·고지에서 이메일 형식 문자열이 발견되어 원문 라이선스/저작권 고지는 손대지 않았습니다. 해당 문자열 전체를 개인 정보 없음으로 단정하지 않습니다.
- 원본에 포함된 고지와 주요 출처를 대조하고 결손된 안내를 정리했습니다. 제3자 전체 번들의 재배포 의무, 이메일의 모든 소유자 및 권리, 이미지 내용과 메타데이터 전반에 관한 법적 보증은 아닙니다.

참가자 실제 접근은 원격 시연·검증 및 권한 결정이 끝난 후 진행합니다. 이 문서는 소스의 LICENSE/NOTICE를 대체하지 않습니다.

### 갱신된 실습 스냅샷 로컬 검증
- `npm run check:training` 템플릿 통과, 미설정 상태의 `--configured` 의도대로 거부. 격리된 임시 사본의 합성 이름·ID 구성 통과.
- 기존 설치 의존성을 이용한 격리 빌드 성공: 파일 725개, 최대 24,035,439바이트, 산출물 `.DS_Store` 0개. 실제 원격 배포 없이 확인했습니다.
- 수정된 빈 HWP의 kordoc 읽기 성공, 나머지 OLE 스트림 해시 동일. 브라우저 HWP 편집기의 실제 새 문서 편집 및 저장 테스트는 별도 확인합니다.
- 로컬 전용 실습 추가: 새로운 임시 사본의 합성 구성, 18개 로컬 D1 마이그레이션, 127.0.0.1 HTTP 실행, 잘못된/올바른 로그인, 가상 비공개 보드, 이미지 저장·읽기, 글 저장 후 조회, 로그아웃 성공. 원격 배포용 검사 및 준비 중복 실행은 의도대로 거부. AI 호출 없이 서버 종료 완료. 신규 교사 PC의 npm 설치·원격 배포 재현은 미확인.
