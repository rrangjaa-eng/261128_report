# 업무일지: 하루 흐름을 없애고 전표 내역을 일일 아래로 (2026-12-28)

화면: `web/src/worklog/ui.ts` · `web/src/worklog/voucherPart.ts` · `web/src/worklog/flow.ts` · `web/src/styles/07-worklog.css`
요청: 사용자 「하루 흐름과 일일 업무일지의 차이가 뭐야? 차이가 없으면 하루 흐름은 없애」. 색·글꼴·표 모양은 그대로.

- [x] 견줌: 하루 흐름에만 있던 것은 고친·지운 전표, 전표별 목록, 시간대별 건수, 할 일 등록 기록. 앞의 둘만 옮김.
- [x] 「오늘」의 탭, 「지난 일지」의 단추, 하루 흐름 화면을 없앰. 옛 주소는 「오늘」로 감.
- [x] 일일 업무 보고 아래 「전표 내역 보기」: 본인 화면에만, 인쇄에 없음, 초안이 없는 날도 보임, 12줄씩 쪽으로.
- [x] 업무 시간·처리 시각의 셈은 그대로(`worktime.test.ts`·`inbox.test.ts` 고치지 않고 통과).
- [x] 근거: `worklog/voucherPart.test.ts`, `worklog/flow.test.ts`, e2e 「일일 전표 내역」(PC·휴대폰).

없앤 것: 시간대별 건수, 할 일 등록 기록(할 일 목록에 남아 있음).
