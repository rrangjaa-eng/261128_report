# 현황 = 보고 전 확인표

화면: web/index.html(#page-today), web/src/report/readiness.ts, web/src/main.ts, web/src/styles/01-base.css, web/src/styles/19-ink-line.css, web/src/styles/20-layout.css
시안: 사용자 승인 2026-12-25 「좋아 이대로 해」

- [x] 시안과 실제 화면 대조. 근거: PC(1280)·휴대폰(390) 주간·월간을 찍어 견줌. 항목 순서, 네 칸, 확인할 줄만 노란 바탕, 노란 으뜸 단추가 같다.
- [x] 시안과 다른 점을 적음. 근거: 왼쪽 메뉴와 위 찾기 줄은 그대로(위 메뉴 틀은 다음 작업).
- [x] 숫자는 보고서와 같은 모델. 근거: `reportPage.nowModel` 하나로 확인표와 근거를 그림.
- [x] 다른 화면 숫자가 안 바뀜. 근거: `real-check` 로 실제 자료 14화면 대조, 글자·숫자는 모두 같고 연도 단추의 class 하나만 다름.
- [x] 모르는 것을 맞다고 하지 않음. 근거: 자료 보류·일부만 받음·모르는 숫자·맞지 않은 점검마다 시험(readiness.test.ts).
- [x] 계산서 미발행 건수가 보고서와 같음. 근거: `monthSales.invoicesDue` 목록 하나를 읽음(PR 355 판정).
- [x] 더 넣기로 고른 요청도 출금 건수·승인 전 확인·잔액 부족에 함께 셈. 근거: 출금 목록은 보고서와 같은 `payoutsOf`, 잔액 부족은 `calc/advice.ts cashLowText` 한 곳(조언과 함께 씀)에 지금 숫자를 넣어 판단, 시험 있음.
- [x] 옛 길이 남지 않음. 근거: 예전 첫 화면 요약(steps·summary·summaryWeek)과 그 CSS 를 지움.
- 전부터 있던 문제: 손익·프로젝트 표 오른쪽 「전표」 단추가 1280px 에서 잘림(main 도 같음). 프로젝트 화면 작업에서 고친다.
