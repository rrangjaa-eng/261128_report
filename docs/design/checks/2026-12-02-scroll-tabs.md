# 점검표: 긴 스크롤 없애기 — 작은 탭·쪽 나누기 (2026-12-02)

화면: web/src/today.ts, web/src/secTabs.ts, web/src/report/filterTable.ts, web/src/report/ownPage.ts, web/src/proof.ts, web/src/closing/ui.ts, web/src/closing/remainview.ts, web/src/closing/view.ts, web/src/main.ts, web/src/view.ts, web/src/styles/17-mockup.css, web/src/styles/08-own-tables.css

- [x] 손익·프로젝트 › 프로젝트: 프로젝트 표·이익 차이·차이 까닭·진행 단계·수주 잔고 작은 탭, 한 번에 한 묶음 — 근거: 큰 가짜 자료(프로젝트 120개)에서 안쪽 길이 PC 7.2→1배, 휴대폰 25→2.1배. 그림 scroll/after_proj_*.
- [x] 손익·프로젝트 › 손익: 매출·이익·계산서 낼 것·팀별 실적·입금·출금·비용 계정별·거래처별·입력 지연·손익분기 작은 탭 — 근거: PC 3.5→1.3, 휴대폰 4.6→1.9. 그림 scroll/after_pl_*.
- [x] 결산·세금 › 영업외수익 뺀 기준은 「연말 어림」을 따로 묶고, 감면·공제는 묶음 탭+목록 쪽 나누기 — 근거: 감면·공제 3.1→1.7.
- [x] 자료 수집 › 받은 자료: 받은 자료 / 자료별 칸 탭, 표는 PC 8줄·휴대폰 6줄 쪽 — 근거: PC 1.6→1, 휴대폰 2.2→1. 확장 받기 칸은 받은 자료 탭(e2e 「확장 있음·없음」 모두 #extget 보임).
- [x] 프로젝트 보기 서랍: 요약 / 근거 전표 탭, 근거 전표 표 쪽 나누기 — 근거: 1.7→화면 안. 그림 scroll/after_drawer_*.
- [x] 「50줄 더 보기」 → 「‹ 이전 · n / m쪽 · 다음 ›」. 쪽 크기는 보이는 높이로 재서 정함. 거르기·정렬·검색 바꾸면 1쪽, 찾기로 간 줄은 그 쪽으로 — 근거: filterTable.ts, e2e 작년 프로젝트 검사 통과.
- [x] 오늘 할 일 목록 쪽 나누기 — 근거: 손익·프로젝트 탭 120건 PC 12.5→1, 휴대폰 24.6→1.3. 그림 scroll/after_todaylist_*.
- [x] 보고서(주간·월간·연간·경영관리)는 손대지 않음 — 근거: 사용자 결정 카드 「보고서는 빼고 진행」.
- [x] 새 색·서체 없음, 인쇄는 모든 묶음·모든 줄 — 근거: .stabs·.ft-pager 는 no-print, 인쇄 때 .stab-body 모두 보임(17-mockup.css).
- [x] 법인세 예상 표를 「세전이익까지」와 「법인세 · 세액 계산」 두 묶음으로, 첫 묶음 위에 추가 납부세액 한 줄 — 근거: 사용자 카드 「법인세 예상 표도 나눈 뒤」. PC 1.7→1.2, 휴대폰 2.9→2.2. 그림 scroll/after_tax_*, after_tax2_*.
