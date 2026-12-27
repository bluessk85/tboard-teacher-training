# Workers AI 호출 정책 (2026-12-27)

기존 레이더의 성공한 모델/형식 설정을 다른 AI 기능에도 적용한다. 유료 전용 모델이나 다른 서비스/API 키를 추가하지 않는다.

| 기능 | 기본 모델 | 대체 | 출력 상한 | 시간 제한(기본/대체) |
| --- | --- | --- | --- | --- |
| 보드에 물어보기 | Gemma 4 26B A4B | Llama 4 Scout | 2,000 | 30/18초 |
| 교실 레이더 | 동일 | 동일 | 1,050 | 30/18초 |
| 수업 보드 설계 | 동일 | 동일 | 1,000 | 28/18초 |
| 학습 힌트 | 동일 | 동일 | 360 | 15/12초 |
| 개인 피드백 | 동일 | 동일 | 220+글당 200 (최대 1,220) | 28/16초 |

- Gemma `max_completion_tokens`, `enable_thinking: false`, JSON 객체 모드 + 기능별 검증. Scout는 문서의 일반 chat/max_tokens 및 엄격한 응답 검사로 제한적 대체. 계정 할당량/유료 요금제 요구/입력 과다에는 대체 호출하지 않는다. 대형 보드 입력은 잘라 보내지 않는다.
- 한 번의 피드백 HTTP 요청은 최대 5개의 글. UI는 전체 요청 대상이 끝날 때까지 순차 처리한다(총수 고정 상한 없음). 모델 응답에 누락된 글은 한 차례 자동으로 다시 요청하며, 반복 누락·할당량·통신 오류는 명확히 표시하고 이어서 생성할 수 있다. 검토 후 선택한 댓글 등록도 5개씩 전체를 처리한다. 상태가 바뀐 글은 별도 표시한다. 이미 만든 초안·교사가 수정한 내용을 보존하고 실제 댓글은 기존 선택·승인 절차로만 작성한다. AI 모달을 닫을 때 이후 묶음을 더 요청하지 않는다.
- 로그는 작업 종류, 모델, 시도, 소요시간, 입력 바이트와 토큰/Neurons 수치(제공되는 경우), 오류 코드만 기록한다. 게시물 본문, 프롬프트, 작성자, 보드 ID, 비밀은 기록하지 않는다.
- 공식 단가(2026-12-27, 100만 토큰): Gemma 4 입력 $0.10/출력 $0.30, Llama 3.3 70B FP8 Fast 입력 $0.293/출력 $2.253, Scout 입력 $0.27/출력 $0.85. 동일 토큰 기준 Gemma의 입력 단가 약 66%, 출력 단가 약 87% 낮다. 실제 절감률은 생성량·재시도·프롬프트 반복 등에 따라 달라진다. 무료 제공량 10,000 Neurons/일.
- 실제 Workers AI API의 가상 글 5개 짧은 시험: Gemma 4 JSON 5건/약 6.6초/9.78 Neurons(사용량 158 입력, 306 출력). 전체 학급 실데이터나 배포 환경 성능을 보증하지 않는다. 테스트는 실제 학생 데이터 없이 실행했다.

공식 문서: [Gemma 4](https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/), [Scout](https://developers.cloudflare.com/workers-ai/models/llama-4-scout-17b-16e-instruct/), [가격](https://developers.cloudflare.com/workers-ai/platform/pricing/), [오류 코드](https://developers.cloudflare.com/workers-ai/platform/errors/), [JSON Mode](https://developers.cloudflare.com/workers-ai/features/json-mode/).
