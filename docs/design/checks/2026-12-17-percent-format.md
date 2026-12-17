# 비율(%) 꼴 한 곳 — 사용 편의성 3-라 (2026-12-17)

## 왜
금액·건수는 `calc/money.ts` 한 곳으로 모았는데(3-나·3-다), 비율은 화면마다 따로 만들었다.
- 따로 만든 비율 함수 12벌: `pct`·`pc`·`pc1`·`pctText`·`p1`·`P`(format·costs·scorecard·keys·corptax·divprint·rules·payout·breakeven·views·backlog·creditrating·credits·teambudget·findProjects·main)
- 부호 붙은 % 두 벌: `gapTxt`(views)·`rateGap`(docs), 그리고 손 부호 두 곳(docs 영업이익률 증감·결산 예산 `up`)
- 글 속 「…%」 약 60줄이 `toFixed`·`Math.round(x*1000)/10`·`ratio()` 를 섞어 씀. 음수가 「-」(붙임표)로 나오고, 반올림·자릿수가 화면마다 다름

## 고친 것
- `calc/money.ts` 에 `pct`(표·보고, 자릿수 고정)·`pctT`(글, 끝 0 없음)·`pctPt`(이미 % 단위인 값)·`signedPct`·`signedPctPt` 를 더함. 음수는 「−」, 반올림해 0 이면 부호 없음, 1,000% 넘으면 쉼표.
- 따로 만든 함수는 모두 지우고 호출을 money.ts 로 옮김. `report/format.ts` 의 `pct`·`ratio` 지움. 목표 대비 「달성/미달」 글은 `report/format.ts` `rateGap` 하나(대표 보고·본인 화면이 함께 씀).
- `moneyFormat.standard.test` 가 손으로 만든 「${…}%」·`+ "%"`·손 부호 % 를 막음(CSS 너비와 「(금액 꼴 아님)」 저장 글은 뺌).
- 덤: main 에 들어간 빈 파일 「amt(」(셸 리디렉션 찌꺼기) 지움. `repoFiles.guard.test` 가 셸 특수 글자 이름·맨 위 빈 파일을 막음.

## 실제 자료 견주기(real-check, origin/main 대비)
다른 곳은 꼴만:
- 음수 비율 「-7.0%」 → 「−7.0%」(수익률·영업이익률 등 50여 곳)
- 1,000% 넘는 비율에 쉼표
- 「법인세를 N~NN% 감면」 → 「N%~NN% 감면」
- 반올림해 0 인 증감 「−0.0%」 → 「0.0%」
- 대표 연간 팀 막대 이름표: 연 목표가 없는 팀 「0%」 → 「–」(목표가 없으면 비율이 없음, 표의 같은 칸은 이미 「–」)
금액·건수는 같음. 대표 보고 글(주간·월간·연간·팀장)은 위 꼴 차이만.

## 리뷰 뒤 더 고친 것

- 리뷰가 찾은 옛 길: `credits.ts` 「50~100%」 앞쪽 맨 숫자, `views.ts` `gapRate`·`rate` 별칭, `entrylag.ts` `pc`, `keys.ts` `share`, `docs.ts` `opRate`.
  모두 지우고 부르는 곳에서 `pct`·`pctT` 를 바로 부른다.
- 비율을 ×100 해 `pctPt` 로 넘기던 8곳을 `pct(비율)` 로. 이미 % 단위인 값을 ÷100 해 `pctT` 로 되돌리던 7곳은 새 `pctPtT`(끝 0 없는 % 단위 꼴)로. 신용평가 기준 글(「100% 이하 양호」)도 pctPtT.
- 검사 규칙 여섯 더함: ÷100 되돌리기, ×100 넘기기(괄호 안 식까지), 「${n}~${pct…}」 범위, 비율 함수를 감싸는 얇은 함수(화살표·function), withUnit(x, "%").
- real-check: 위 바뀐 꼴 + 잇는 키 점검 건수에 쉼표(「1,234/1,300」). 그 밖 같음.

## main 합치기(세금 계산 한 벌 #284 등)

- main 에 새로 생긴 `ratePct`(money.ts, 글 속 비율)는 `pctT` 와 같은 일을 하는 두 번째 길이라 지우고 부르는 곳 20여 곳을 `pctT` 로 옮김. 숫자 꼴 같음.
- 저장소 찌꺼기: 「amt(」 빈 파일과 자기 자신을 가리키는 `node_modules` 심볼릭 링크(PR 281 때 들어감, 링크는 #282 가 지움). `.gitignore` 를 `node_modules/`(폴더만) → `node_modules`(링크도)로, `repoFiles.guard.test` 가 올린 심볼릭 링크를 막음(가짜 링크를 올려 걸리는 것 확인).
