# 예전 프로그램 대비 빠진 기능 7가지 (2026-11-30)

사용자 카드 선택: "5가지 + 좋은 것 2가지". 목록 문서 https://claude.ai/artifact/66raqUSZ6RZMUbMAjgQNBh

화면: web/src/report/views.ts(본인 확인표), web/src/report/docs.ts(대표 주간·월간), web/src/report/reportPage.ts(막기), web/src/report/ownPage.ts(팀 목표 저장), web/src/style.css(.own-goals)

## 지킨 것(사용자 디자인 결정)
- [x] 대표 보고는 결재 양식·괘선 표·흑백 그대로. 새 표는 기존 grid/remark/sub 만 씀. 근거: docs.ts 에 새 CSS·색 없음.
- [x] 같은 숫자는 한 곳 + 누르면 이동: 대표 월간 팀 이익은 #own/o-dept(부서별 손익)로, 팀 이름은 #own/team-<팀>으로. 근거: teamProfitTable 의 figE/ref.
- [x] 본인 화면은 요약 먼저·나머지 접음: 부서별 손익·입금까지 걸린 날은 접음. 팀 목표 넣기는 목표가 없을 때만 펼침. 근거: views.ts teamSection, r-o-coll.
- [x] 휴대폰 390px 가로 넘침 없음(본인 매출·이익, 본인 자금, 대표 월간), 1024·1280 도 0. 근거: Playwright scrollWidth − innerWidth = 0.
- [x] 대표 월간 표가 휴대폰에서 칸이 넘치지 않게 팀 이익은 3항 표에 칸을 더하지 않고 2항 「이익」에 4칸짜리 표로 따로. 근거: month_390 화면.
- [x] 막혔을 때 인쇄 단추를 숨기고 인쇄 기록도 남기지 않음(틀린 숫자가 대표에게 안 나감). 근거: reportPage.ts draw·saveSnap.

## 확인
- 가짜 숫자(mock/sample)로 실제 CSS를 입혀 390·1024·1280 화면을 찍어 봄.
- 테스트 전체 통과, tsc·build 통과.
