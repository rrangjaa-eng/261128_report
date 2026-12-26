# 업무일지 메일·드라이브 초안 (2026-12-25)

화면: web/src/worklog/dayPart.ts(확인할 줄), uiParts.ts(할 일 줄), inbox.ts. 새 CSS 없음.
기준: 승인된 「오늘」 화면의 「확인할 줄」 모양 그대로(사용자 2026-12-25 시안 B). 줄과 링크만 더함.

- [x] 한 일은 「넣기」, 할 일 후보는 「할 일에 넣기」, 둘 다 고쳐서 넣기·빼기·다시 보기. 근거: `inbox.test.ts`, e2e 「확인할 줄(메일·드라이브)」.
- [x] 본문은 받지 않고 정해진 칸만 읽음, 링크는 구글 메일·드라이브 주소만. 근거: `inbox.test.ts`.
- [x] 사이트에서 그 칸에 쓰는 길이 없음. 근거: `server/test/app.test.mjs`, `worklog.test.mjs`.
- [x] 보고에 출처가 나오지 않음. 근거: `inbox.test.ts`.
- [x] 다른 창이 늦게 넣어도 고친·끝낸·지운 것을 덮지 않음(전표·승인 초안, 끝낸 할 일 줄도 같은 길). 근거: `inbox.test.ts`, `drafts.test.ts`, `board.test.ts`.
- [x] 일지를 못 읽으면 초안을 보이지 않음. 근거: e2e 「일지를 못 읽으면 초안도 안 보임」.
- [x] 실제 메일·드라이브로 확인(2026-12-26): 최근 7일을 `docs/worklog-inbox.md` 대로 읽어 초안을 올림. 다시 넣어도 늘지 않고, 초안 파일 말고는 쓰기가 막힘. 근거: `scripts/worklog-inbox.mjs`, `server/test/worklog-inbox-tool.test.mjs`.
- [ ] 예약 작업이 스스로 읽어 올리는지: 예약 작업을 켠 뒤 한 번 돌려 확인.
