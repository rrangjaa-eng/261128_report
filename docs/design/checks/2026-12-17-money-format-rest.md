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
| real-check(실제 자료, 기준 origin/main) | 화면 14개·점검 210줄 모두 같음 |
| 보고서 4종 글(실제 자료, 주간·월간·연간·팀) | origin/main 과 줄마다 같음(111·189·342·106줄) |
| 옛 길 남음(리뷰 에이전트 2회) | 아래 |
| 색·선 새로 없음 | CSS 안 고침 |

리뷰 1회(정확성: 지운 함수 정의와 바뀐 자리를 줄마다 대조) — 잘못 바뀐 자리 없음. 남은 옛 길로 짚은 것(docs·mgmtDocs·planchanges·today 손 부호, fromCalc `nK`·`wonS`, 빈 값 글만 바꾸던 얇은 함수 4개, 테스트가 놓치는 꼴)을 모두 고침.
이번 범위 밖, 다음 PR(같은 원인): 비율(%) 꼴도 화면마다 따로다(`pct` 함수 8벌·`toFixed(1)}%` 28곳·손 부호 %). 금액과 같은 방법으로 한 곳으로 모은다.
