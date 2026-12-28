# 업무일지: 지난 일지를 달력에서 고르고 찾기 (2026-12-28)

화면: `web/src/worklog/pastPart.ts` · `web/src/worklog/entryFacts.ts` · `web/src/worklog/dayPart.ts` · `web/src/worklog/ui.ts` · `web/src/styles/07-worklog.css`
요청: 사용자 「지난 일지도 목록에서 내용을 찾아보기 힘드니까」, 시안 셋 가운데 카드 「B 달력에서 날짜 고르기」.

원인: 최근 30건만 보이고 찾기가 없었다. 처리 내용·근거는 목록에 안 보였다.

- [x] 옛 길을 지움: 최근 30건 목록과 날짜 칸, 그 화면만 쓰던 날짜 칸 CSS. 줄은 「오늘」과 같은 `logRow` 한 곳에서 그림.
- [x] 시안 대조(PC 1366, 휴대폰 390, 실제 업무일지): 두 칸 너비, 달 단추 6열, 달력 7열, 날짜 머리줄, 줄 칸 순서, 찾은 글자 노랑, 휴대폰 위아래 순서가 같음. 가로 넘침 0.
- [x] 시안과 다른 곳: 머리 오른쪽에 건수와 「분야 확인 필요」 수를 둠(예전 화면에 있던 것). 줄 아래에 다음 할 일과 「끝남」을 둠(예전 화면에 있던 것).
- [x] 구르면 달력과 날짜 머리줄은 붙어 있고 목록만 구름. 줄을 펴고 고쳐도 구른 자리와 찾는 말이 그대로.
- [x] 휴대폰은 15건씩 더 보기. 날짜 머리줄은 건수에 세지 않음(`secTabs.ts` `moreList` 의 `data-lead`).
- [x] 근거: `worklog/pastPart.test.ts`, `worklog/dayPart.test.ts`, `oneSource.standard.test.ts`, e2e PC 「지난 일지 달력」(휴대폰은 실제 자료 화면으로 눌러 봄).
