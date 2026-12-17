# 2026-12-17 「배」·「년」·MB 꼴도 money.ts 한 곳

화면: report/docs.ts(급여 대비 영업이익 배수), closing/creditrating.ts(부채비율 배·업력 년), calc/scorecard.ts(느려짐 기준 배·일), worklog/importFile.ts·ui.ts(저장 크기 MB), calc/oldintranet.ts(같은 것 a/b 건수)

## 원인
3-라(PR 287)에서 비율 % 꼴은 한 곳으로 옮겼으나 「배」는 toFixed+replace("-","−") 손 부호로 남음. cnt 가 음수를 「-」로 내서 손 부호가 필요했던 것이 뿌리.

## 고침
- cnt: 음수는 빼기 기호 「−」(amt 와 같게), 반올림해 0이면 부호 없음. 손 부호 replace 지움.
- 「배」「년」「MB」 수는 cnt(n, 자릿수). 가드(moneyFormat.standard.test) 단위 목록에 「배」「MB」 더함. 「년」은 연도(2026년)와 겹쳐 가드에 못 넣음(눈으로).
- 검사: tsc 0 · vitest 2960 · build · e2e 83/83 · real-check 화면 14개·점검 210줄 main 과 같음.

## 리뷰(1회)
- 중: 업력 답 입력 길 `${age}년` 이 손 꼴로 남음 → cnt(age, 1). MB 두 곳 toFixed → cnt. 
- 하: oldintranet a/b 건수 cnt 로. tidy 「N번」은 「번」 단위 규칙(번호와 겹침)대로 둠. 신용평가 기준 칸 「1.5배」(withUnit)와 값 칸 「3.0배」 자릿수 다름은 전부터, 그대로.

옛 길 남음: 없음(리뷰가 짚은 creditrating:189·importFile:48·ui:518 모두 옮김)
