# 점검표: 승인 시안(사이트 틀 2)과 다르게 만든 화면 전부 고치기 (2026-12-02)

화면: web/index.html, web/src/main.ts, web/src/shell.ts, web/src/proof.ts, web/src/today.ts, web/src/view.ts, web/src/upload/ui.ts, web/src/report/views.ts, web/src/report/proofs.ts, web/src/report/ownPage.ts, web/src/report/reportPage.ts, web/src/report/filterTable.ts, web/src/worklog/ui.ts, web/src/style.css, web/src/styles/11-site-frame.css, web/src/styles/17-mockup.css

- [x] 줄·숫자 카드를 누르면 아래로 스크롤하지 않고 오른쪽 근거 서랍이 열림(주소 그대로) — 근거: 가짜 자료 Chromium 검사에서 오늘 숫자 카드·자금 주별 줄·프로젝트 줄·손익 카드·입금 예정 카드를 누르면 `#proof-drawer`가 열리고 주소가 바뀌지 않음.
- [x] 페이지 스크롤 없음 — 근거: 1280×800·1920×1080에서 7개 화면 모두 문서 스크롤 0(본문 안쪽만 스크롤).
- [x] 화면마다 시안과 나란히 대조 — 근거: 시안|만든 화면 그림 14장(1280·1920), 코드를 쓰지 않은 독립 검토자가 4차례 요소별로 대조. 1차 결함 43건 → 2차 5건 → 3차 2건 → 4차 결과는 PR 본문에 적음.
- [x] 사용자가 나중에 정한 것은 유지 — 근거: 왼쪽 메뉴 152px, 탭은 제목 줄 오른쪽(PR 127), 결산 7단계 가로 한 줄(PR 128, 이번에 손대지 않음), 업무일지 날짜·계기·관련 프로젝트·구매·조달, 프로젝트 예산 칸과 이익 차이 표, 보고서 팀장 탭.
- [x] 예전 기능을 지우지 않음 — 근거: 자금 화면의 가장 적은 날·최소 보유현금·이번 금요일 출금·계좌 잔액·미지급금·달마다 자금은 「▸ 자세히」 안으로 접음(바로가기는 접힌 곳을 펼쳐 줌), 자료별 칸·결과 확인의 더 적기 칸도 접기만 함. e2e 34/34.
- [x] 저장 자료 형식 바꾸지 않음 — 근거: IndexedDB·버킷 저장 코드는 손대지 않음. 일지 「기다리는 것」을 선택 상자로 바꿨지만 예전 값이 목록에 없으면 선택지로 더해 그대로 보존. 기한 기본 「이번 주」는 다음 할 일을 적었을 때만 저장됨(d.next는 nextWhat이 있을 때만).
- [x] 시안과 같게 못 만든 것은 따로 보고 — 근거: 프로젝트 「미수」 칸·「미수 있음」 칩은 채권을 프로젝트에 잇는 확실한 키(코드)가 없어 만들지 않음(이름으로 잇기 금지 규칙).
- [x] 새 색·서체 없음 — 근거: 17-mockup.css는 기존 변수(--ink·--muted·--line·--warn·--bad·--paper)만 씀.
- [x] 실제 사이트·위하고는 열지 않음 — 근거: 확인은 가짜 자료 화면(e2e 서버)과 시안 HTML로만 함.
