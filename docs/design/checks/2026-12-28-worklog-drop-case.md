# 업무일지: 사안을 없앰 (2026-12-28)

화면: `web/src/worklog/ui.ts` · `web/src/worklog/uiParts.ts` · `web/src/worklog/boardPart.ts` · `web/src/worklog/dayPart.ts` · `web/src/styles/07-worklog.css`
요청: 사용자 카드 「사안 없애기」. 색·글꼴·표 모양은 그대로.

- [x] 푸는 곳은 한 곳: 저장본을 읽을 때 `web/src/worklog/model.ts` 의 `dropCases`. 일지·할 일의 수·글·고친 시각은 그대로이고, 사안에만 있던 뜻(업무 구분, 끝낸 날)은 일지로 옮김.
- [x] 없앤 화면: 「사안」 탭과 목록, 일지 적기의 사안 고르기, 「이어서 기록」, 겹침 알림과 하나로 합치기. 옛 주소 `#log/case` 는 「오늘」로 감.
- [x] 이어지는 일은 「다음 할 일」로만 묶임. 업무 한 건 = 줄기(`web/src/worklog/thread.ts`) 하나로, 업무 보고와 진행 건이 같은 것을 씀. 확인된 결과와 바로잡은 금액은 결과를 적은 일지마다 하나씩 셈(`aggregate.ts` `units`).
- [x] 앞 일지에 결과를 적었어도 뒤 일지에 남은 다음 조치는 기한이 지나면 「오늘」에 뜸.
- [x] 확정 전 보고서에서 사안으로 고른 업무는 그 사안에서 가장 여러 날 이어진 업무 하나로, 뺀 업무는 모두로, 고친 문장은 한 줄로 옮김. 확정한 내용은 그대로 두되, 사본을 만들 때 쓰는 고른 업무·뺀 업무·고친 문장은 확정본도 옮김. 뺀 것은 나중에 더한 일지까지 모두 뺌(머지 뒤 자동 검토 지적).
- [x] 실제 업무일지로 없애기 전후를 견줌: 일지·할 일·진행 건 카드·처리 건수·진행 업무는 같음. 완료 업무 수만 늘어남(사안 하나로 묶여 한 건이던 일지가 저마다 한 건).
- [x] 근거: `worklog/dropcase.test.ts`, `worklog/chainresult.test.ts`, `worklog/thread.test.ts`, `worklog/importFile.test.ts`, e2e PC·휴대폰.

확정한 지난 업무 보고는 바뀌지 않는다. 저장본의 빈 `cases` 칸은 서버의 모양 검사와 배포 전에 연 화면 때문에 남긴다.
