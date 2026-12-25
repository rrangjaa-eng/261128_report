# 현황을 「보고 전 확인표」로 (2026-12-25)

**이유:** 사용자는 보고를 받는 사람이 아니라 하는 사람이다. 첫 화면은 다음 보고서에 들어갈 숫자를 확인하는 곳이어야 한다(사용자 11:33Z, 목업 승인 11:39Z).

**목표:** 현황 첫 화면 = 주간·월간 보고서 항목마다 이번 숫자 · 지난 보고 · 확인할 것과 달라진 까닭 한 줄.

**근원:** 첫 화면이 다른 화면의 값을 따로 모아 요약(summary.ts)했고, 보고서와 다른 셈(summaryWeek)이 하나 더 있었다. 확인표는 보고서가 그리는 바로 그 모델(reportPage)을 읽고, 옛 요약 코드는 지운다.

## 고정한 것
- 숫자는 대표 보고와 같은 모델(체크·고친 값·지난 기록까지 붙은 것). 새 계산 없음.
- 확인할 것은 이미 내린 판단(advice·카드 확정 대기·프로젝트 차이·세법 기준)에서만 읽는다. 화면이 새로 판단하지 않는다.
- 지난 숫자가 기록에 없으면 「기록 없음」. 지어내지 않는다.
- 지금 「확인할 것」 목록은 기능 그대로 `#today/todo` 로 옮긴다. 확인표 아래 「그 밖의 할 일 N건」으로 연다.

## 차례(모두 시험 먼저)
1. `report/readiness.ts`: `weekCheck(m, st)`(6줄) · `monthCheck(m, tax)`(7줄) · `renderCheck(c, x)`. 시험 `readiness.test.ts`.
2. 모델: `ProfitPeriod.sga`, `prevMonth.sga·gapN`, `lastWeek.payDate·asOf·in4w·out4w`, `prevEstimate` 에 `payable`.
3. `reportPage.check(kind)`: 보고서와 확인표가 같은 준비 과정(`prepare`)을 쓴다.
4. 화면: `#today`(주간) · `#today/month`(월간, 볼 때만 셈) · `#today/todo`(목록). 메뉴 배지 = 주간 확인할 것 수.
5. 옛 3단계·요약·summaryWeek 와 그 CSS·시험 삭제. 새 색 두 개는 `:root` 한 곳.
6. RULES·STANDARD·CLAUDE.md, e2e, 실제 자료 대조, 목업 대조.

**되돌리기:** PR 하나이므로 머지 뒤에도 그 PR 만 되돌리면 옛 첫 화면으로 돌아간다. 저장 기록에는 칸을 더하기만 한다(옛 코드도 읽음).
