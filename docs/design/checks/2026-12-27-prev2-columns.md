# 작년과 견주는 표에 재작년 칸 (2026-12-27)

화면: `web/src/report/plSheet.ts` · `web/src/report/projSheet.ts` · `web/src/report/docs.ts` · `web/src/report/extras.ts` · `web/src/closing/sheet.ts` · `web/src/styles/20-layout.css`
시안: 승인 시안 A 「재작년 칸을 하나 더 둠」(사용자 카드 2026-12-27).

- [x] 대표 연간 보고: 재작년 동기 · 작년 동기 · 올해 · 전년 대비 차례가 시안과 같음. 근거: 재작년 장부를 넣은 가짜 자료로 1280px 사진을 시안과 나란히 봄.
- [x] 월별 손익·프로젝트·결산 표: 재작년 칸·단추가 작년 바로 뒤. 근거: 같은 자료로 1280·390px 사진.
- [x] 휴대폰: 월별 손익은 칸이 하나 늘어 마지막 숫자가 홀로 떨어지던 것을 셋씩 놓아 맞춤.
- [x] 가로 넘침 0. 근거: e2e 「재작년 칸」 두 크기.
- [x] 재작년 장부가 없는 지금 자료: 화면 그대로. 근거: `scripts/real-check.mjs` 같음.

남은 것: 시안의 경영 살핌 표와 비용표는 다음 작업에서 넣는다.
