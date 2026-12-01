# 점검표: 연말 어림(끝난 달 장부 + 남은 달 예상)·영업외수익 뺀 기준·예상과 실제 대조 (2026-12-01)

화면: web/src/closing/view.ts, web/src/closing/remainview.ts, web/src/closing/ui.ts, web/src/style.css

- [x] 정보 구조: 법인세 예상 표 → 영업외수익 뺀 기준 → 남은 달 예상 → (기존 부분) → 예상과 실제 대조 순서 — 근거: 실제 자료로 그린 화면 캡처 PC·휴대폰(c-tax, c-ops, c-remain, c-compare).
- [x] 부분마다 한 줄 결론 → 까닭 → 근거 표 → 할 일 → 쉬운 뜻 → 세무사 확인 — 근거: remainview.ts remainHtml·opsHtml·compareHtml, 캡처.
- [x] 추정값은 계산식·쓴 자료·기간이 보임 — 근거: 연말 어림 줄마다 「1~N월 장부 얼마 + 남은 M달 예상 얼마」, 프로젝트별 표(견적·장부 매출·요청·남은 실행가).
- [x] 끝난 달 숫자는 장부 그대로 — 근거: 자체 점검 ok(시산표 대조), remaining.test.ts.
- [x] 값이 비면 「보류」 — 근거: 작년 신고서 값이 없을 때 대조 표 신고서 칸 「—」와 보류 안내, 총부담세액 계산 칸 보류(캡처 c-compare).
- [x] 잇기는 프로젝트 코드로만 — 근거: remaining.ts byCode·bRow(코드 키), 이름으로 잇는 곳 없음.
- [x] 휴대폰 390 너비에서 옆으로 넘치지 않음 — 근거: scrollWidth PC 1280·휴대폰 390, 넓은 표는 .tw 안에서만 옆으로 밀림. 항목 칸은 글자 단위로 끊기지 않게 td.lbl(캡처 s3-phone-c-ops).
- [x] 새 색·서체 없음 — 근거: 더한 CSS는 .closing td.lbl 한 줄(너비·줄바꿈)뿐. 화면 모양 조정은 사이트 디자인 확정 뒤로 미룸(사용자 2026-12-01).
