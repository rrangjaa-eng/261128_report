# 2026-12-17 법인세 항목 풀이·휴대폰 현황 순서 (디자인 개선 6단계)

화면: web/src/closing/estview.ts(새, view.ts 의 estimateTable 을 옮김), web/src/closing/corptax.ts(steps.key·plain), web/src/closing/ui.ts(줄 고르기), web/src/styles/20-layout.css(.md-cols.md-main·.est-side·휴대폰 #summary 순서)

## 무엇을
- 코덱스 04: 법인세 예상 표 왼쪽, 오른쪽 「선택한 항목」. 줄을 누르면(키보드 Enter·Space도) 그 줄 이름·쉬운 풀이·계산식(지금까지/연말 추정)이 보인다. 처음엔 추가 납부세액.
- 쉬운 풀이는 계산 줄과 같은 곳(corptax steps.plain, surplus.ts 의 plain 과 같은 방식). 줄 이름은 steps.key.
- 계산식은 표 칸에서 빼고 풀이 칸에만(한 곳). 옛 「연말 추정: …」 칸 안 줄과 그 CSS(`.closing .est td > div.meta`) 지움. 표 아래 설명 한 줄은 「계산에 쓴 자료」로 오른쪽에.
- 격자는 공용 `.md-cols` 에 비율만 바꾸는 `.md-main`(2:1). 고른 줄 모양은 .md-cols 그대로.
- 휴대폰(860px 이하) 현황: 위 3단계 → 요약(대표 보고·법인세·이번 주 자금) → 확인할 것 목록. 넓은 화면은 그대로.

## 확인
- [x] TDD: estview.test(줄마다 key·plain, 고른 줄·풀이 하나, 표 칸에 계산식 없음) 먼저 실패 확인. e2e 「법인세 예상 줄 고르면 풀이」(pc·phone)·「요약과 확인할 것 자리」(phone)는 main 빌드에서 실패(74/86) 확인. 근거: 실행 결과.
- [x] typecheck 0 · vitest 2954 · build · e2e 87/87. 근거: 새로 돌린 결과.
- [x] real-check: 결산 화면 4곳 글이 바뀜(배치) — 화면마다 금액(…원) 모음은 전·후 같음. 근거: --detail 로 견줌.
- [x] 화면 사진 1280: 표 왼쪽·풀이 오른쪽, 세전이익을 누르면 고른 줄 표시·풀이 바뀜. 390: 풀이가 표 아래, 누르면 그쪽으로 옮겨 보임. 근거: 헤드리스 사진(실제 자료, 올리지 않음).
- [x] 색·글꼴 기준 안: 새 색 없음(var(--ink)). 근거: styles.standard.test 통과.

## 남긴 것
- 휴대폰 현황 「확인할 것」은 쪽 나누기 없이 다 흐름(휴대폰 쪽 흐름 규칙). 목록이 길면 아래로 길다 — 휴대폰 흐름 유지는 코덱스 질문으로 남은 것이라 이번엔 순서만.
