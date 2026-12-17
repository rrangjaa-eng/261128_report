# 2026-12-17 금액·건수 꼴 남은 옛 길 지우기(사용 편의성 3단계-다)

계기: 사용자 「또 땜빵?」(09:38Z). PR 277(3-나)은 `calc/money.ts` 를 만들었지만 옛 길이 옆에 남았다. 머지 뒤 전수 조사로 확인한 것:
부호 붙은 금액을 손으로 만드는 곳 12곳, 차트 축이 억·만을 따로 만듦, 「…원」을 손으로 붙이는 곳, money 함수를 다른 이름(won·W·num·nf·evWon…)으로 다시 부르는 곳 40여 개(내보낸 것 3개 포함), 건수 꼴 7벌·쉼표 꼴 55곳.
원인: money.ts 에 없는 꼴(부호 붙은 원·억, 차트 축, 건수, 단위 붙은 수량)을 더하지 않고 각자 두었고, 막는 테스트가 일부 꼴만 잡았고, 확인을 「값이 같나」로만 했다.

고친 곳(공용): `calc/money.ts` 에 `signedWonT`·`signedEok`·`signedEokT`·`eokAxis`·`cnt`·`withUnit` 를 더하고 `eok` 에 빈 값 글(`empty`) 인자. `report/format.ts` 에 `figT`(근거 링크+원).
지운 것: 다른 이름으로 부르던 함수 전부(내보낸 `report/format.ts won`·`closing/corptax.ts won`·`calc/checks.ts evWon`·`worklog/uiParts.ts nf` 포함), 손으로 만든 부호·「원」·억·만, 차트 `short`. 부르던 곳은 money.ts 함수를 바로 부른다.
막는 것: `moneyFormat.standard.test` — money.ts 밖의 `toLocaleString`(날짜 빼고)·`Intl.NumberFormat`·다른 이름 부르기(템플릿·그대로 넣기 포함)·금액 앞 손 부호·`${…}원`(「원가」「원천」 같은 낱말은 뺌)·`toFixed`로 만든 억·만. 견본 테스트가 옛 꼴 11가지를 실제로 잡는지 확인. 「(금액 꼴 아님)」 표시는 「원」 붙이기 규칙만 빼고, 저장 규칙 글·입력 칸 옆 단위 글 4줄(`closing/lawview.ts`)에만 씀.

| 점검 | 결과 |
| --- | --- |
| typecheck · vitest | 통과(2632) |
| build · e2e | 통과(69/69) |
| real-check(실제 자료, 기준 origin/main) | 다른 곳 8곳 — 모두 1,000 넘는 건수·행 수에 쉼표가 붙은 것(「전표 N개」「N행」). 금액·판정은 같음 |
| 보고서 4종 글(실제 자료, 주간·월간·연간·팀) | origin/main 과 줄마다 같음(111·189·342·106줄) |
| 옛 길 남음(리뷰 에이전트 2회) | 아래 |
| 색·선 새로 없음 | CSS 안 고침 |

리뷰 1회(정확성: 지운 함수 정의와 바뀐 자리를 줄마다 대조) — 잘못 바뀐 자리 없음. 남은 옛 길로 짚은 것(docs·mgmtDocs·planchanges·today 손 부호, fromCalc `nK`·`wonS`, 빈 값 글만 바꾸던 얇은 함수 4개, 테스트가 놓치는 꼴)을 모두 고침.
리뷰 2회(옛 길만) — 정확성 문제 없음. 남은 것: 글 안에서 금액 앞에 붙인 손 부호(`summary.ts` 예상 입·출금, `views.ts`·`proofs.ts`·`baddebt.ts`), 단위 붙은 수를 따로 만들던 `creditrating.ts`·`whtform.ts`, `report/format.ts` 가 `eok` 를 다시 내보내던 것. 모두 money.ts 함수(`signedEok`·`signedAmt`·`signedWonT`·`withUnit`)로 옮기고 다시 내보내기를 지움(부르던 곳은 `calc/money` 에서 바로). 테스트에 「글자 + 금액 함수 앞 부호」·「money 함수 다시 내보내기」 규칙과 견본 2개를 더함.
이번 범위 밖, 다음 PR(같은 원인): 비율(%) 꼴도 화면마다 따로다(`pct` 함수 8벌·`toFixed(1)}%` 28곳·손 부호 %). 금액과 같은 방법으로 한 곳으로 모은다.
리뷰 3회(옛 길만) — 남은 것: `whtform.ts` 빈 값 글만 바꾸는 `people`, `corptax.ts` 세율 경계 꼴 `edge`, `creditrating.ts` 손으로 붙인 `${x}${unit}`. 모두 money.ts 로(`withUnit` 빈 값 인자, 새 `eokExact`, `withUnit`). 같은 검토에서 건수·인원 꼴 `${n}건`·`${n}개`·`${n}명` 등 517곳이 cnt 를 거치지 않아 1,000 넘으면 쉼표가 빠졌다 — 모두 `cnt` 로 옮기고, `toFixed(2)` 로 만든 인원 평균·`amt(건수)` 도 `cnt(n, 2)`·`cnt(n)` 로. 테스트에 「빈 값만 바꾸는 얇은 함수」·「cnt 안 거친 건수」 규칙을 더함. 순번(`${n}번`)은 쉼표를 붙이면 안 되므로 뺐다.
리뷰 4회(옛 길만, 94361a0) — cnt 감싼 곳 400여 표현에 연도·순번·코드를 잘못 감싼 곳 없음. 남은 것: 확장(`extension/src`)이 따로 `toLocaleString` 으로 쉼표 꼴을 만듦(테스트가 web/src 만 봄), 단위 없는 표 건수 칸(`report/views.ts`), 「장·회·일」 건수, 출금 칸 손 부호(`views.ts` 나감 −/+), 업무 지연 일수 `entrylag.ts days`. 확장도 같은 `calc/money.ts` 의 `cnt` 를 묶어 쓰게 하고(확장 0.11.27, 보이는 글은 같음) 테스트가 확장 파일도 보게 함. 나머지는 `cnt`·`signedAmt`·`withUnit` 로. 「회」와 「글자 부호 + 금액 함수」를 막는 규칙 더함. 「장」은 직함(팀장)과 겹쳐 규칙에선 뺐고, 날짜와 겹치는 「일」도 규칙엔 넣지 않았다(건수인 곳은 고침).
리뷰 5회(f5e78e4) — 확장 묶음 5개 모두 빌드·확장 테스트 통과. 남은 것: 표 건수 칸 `scorecard.ts`·`stagesView.ts`, 빈 값 일수 함수 `scorecard.ts days`, 「a/b」 쌍 건수(`paper.ts`·확장 `collect.js`·`wehago-relay.js`), 쪽 번호, 「묶음·팀·달·가지」 건수. 모두 `cnt`·`withUnit` 로 옮기고, 테스트에 「쌍·띄운 단위」·「빈 값 일수 함수」 규칙과 묶음·가지·달 단위를 더함(「팀」은 부서 이름과 겹쳐 규칙에선 뺌). 보이는 차이: 신용평가 배·회의 반 올림이 toFixed(이진수) 대신 십진 반올림(1.45 → 1.5배), 출금 0원이 「±0」 대신 「0」. 실제 자료 견주기 결과는 앞과 같음(건수 쉼표 8곳뿐).
리뷰 6회(45b4d0c) — 그 고침에서 보이는 글은 쉼표 말고 바뀐 것 없음. 돈·쉼표 꼴(toLocaleString·Intl·손 부호·「원」·toFixed 억/만·이름만 바꾼 함수·다시 내보내기)은 남은 곳 없음. 남은 것은 표 칸 일수·횟수 6곳(`views.ts`·`mgmtDocs.ts`·`docs.ts`·`paper.ts`·`planchg/ui.ts`) — `cnt` 로 옮김. 「일」은 날짜(「12일」)와 겹쳐 테스트 규칙엔 넣지 않았다. 마지막 확인: typecheck·vitest 2632·build·e2e 69/69·real-check(건수 쉼표 8곳만)·보고서 4종 같음.
