# 점검표: 업무 보고·하루 흐름 내용 칸, 전표별 목록, 프로그램 작업 빼기 (2026-12-01)

화면: web/src/worklog/paper.ts, web/src/worklog/flow.ts, web/src/style.css

- [x] 결재 양식·괘선 표 유지 — 근거: 주간 「주간 업무 내역」을 4칸 표(일자/분야/업무/처리 내용)로, 테스트 자료 화면 캡처로 확인.
- [x] 입력 그대로, 적힌 칸만 — 근거: entryDetailSegs가 빈 칸은 건너뜀(report-detail.test.ts).
- [x] 인쇄는 흑백·요약만 — 근거: 전표별 목록은 details.no-print, 인쇄 CSS에서 숨김.
- [x] 프로그램 작업 흔적 없음 — 근거: 보고 HTML에 「사이트」「자료 수집」 없음(report-detail.test.ts).
