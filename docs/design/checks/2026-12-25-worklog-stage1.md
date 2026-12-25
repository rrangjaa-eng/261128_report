# 업무일지 다시 설계 1단계 (2026-12-25)

화면: web/src/worklog/, web/src/styles/07-worklog.css
시안: 사용자 승인 2026-12-25 카드 「이대로 만들기」(설계 계획안)

- [x] 시안과 실제 화면 대조. 근거: PC 1280, 휴대폰 390 에서 오늘·한 주·이달·진행 건·업무 보고·일지 작성 창을 찍어 견줌. 가로 넘침 0.
- [x] 적을 칸 셋. 근거: 한 일만 적고 저장됨(`quick.test.ts`, e2e).
- [x] 역할 다섯. 근거: 첫 장 건수가 화면과 같은 함수(`dutySummary`)의 값(`dutypaper.test.ts`). 업무 내역의 누가·왜·어느 건도 같은 이름표.
- [x] 같은 일 한 번만. 근거: 초안·옮긴 줄의 일지 번호가 줄에서 정해져 두 창에서 넣어도 한 건(`drafts.test.ts`, `board.test.ts`).
- [x] 대표용에 업무 시간·자료 수집·「성과」 없음. 근거: `dutypaper.test.ts`, `fivew.test.ts`.
- [x] 지난 보고서 모양 그대로. 근거: 저장된 문서가 쓰는 `.wl-ach` 너비를 남기고 `styles.standard.test.ts` 가 지킴.
- [x] 다른 화면 숫자 그대로. 근거: `real-check` 14화면·점검 211줄 같음.
- [x] 옛 길이 남지 않음. 근거: `completeTodo`·`typeCounts`·`nestByCase` 를 지우고 끝내기·종류별 건수·묶기를 한 길로.
- [ ] 메일·드라이브(2단계), 법인카드내역(3단계)은 아직 없음.
