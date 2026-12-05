# 2026-12-05 시스템 문구를 업무 용어로

화면: web/src (보고서 4종·경영관리 보고·업무 보고 제외)

## 기준
- 승인된 대조표(약 50가지 바꾸기 규칙)대로 단어만 바꾼다. 뜻·숫자·구조·메뉴 순서는 그대로.
- 「쉬운 뜻」 → 「용어 설명」. 「돈」은 쓰지 않는다.
- 저장 값·비교 키·확장과 맞춰야 하는 이름은 바꾸지 않는다. 화면에만 `termShow`로 바꿔 보인다.

## 그대로 둔 것(까닭)
- 보고서 본문: docs.ts, mgmtDocs.ts, charts.ts, fromCalc의 보고서 문장, model.ts, derive.ts, worklog/paper.ts.
- 계산 이름표: calc/inflow.ts·cashflow.ts(보고서에 그대로 나감), mock/.
- view.ts SOURCES 이름(확장과 같은 글자여야 함).
- 저장 값(낼 것·냄·쌓음·모름 등): termShow로 화면에서만 바꿈.

## 키가 바뀐 곳과 대응
- 점검 제목 「…거래처 줄 → 거래처코드」 → 「…행 →」: 이미 「확인함」 표시한 것이 풀리지 않게 옛 키를 별칭(RENAMED)으로 이음.
- 자료 수집 점검 판정: 정규식을 `isCollectCheck`로 옮기고 새 제목에 맞춤(「지금 모으기」 단추 유지).

## 확인
- [x] typecheck 통과. 근거: `npx tsc --noEmit`
- [x] test 1,636개 통과. 근거: `npx vitest run`
- [x] build·e2e 58/58 통과. 근거: `npm run build`, `npm run e2e`
- [x] 실제 자료 전·후 화면 금액 같음, 점검 상태 개수 같음(통과 78·확인 못 함 6·실패 2). 근거: `scripts/real-check.mjs`
- [x] 대표·팀장 보고서 화면은 차이 목록에 없음. 근거: real-check 상세
- [x] 화면 사진 전·후 대조(가짜 자료: 현황·할 일·자금·프로젝트·점검·결산·세금·업무일지). 근거: 헤드리스 Chromium 캡처
