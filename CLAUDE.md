# 작업 지침

**먼저 `docs/RULES.md`를 읽고, 그 차례에서 맡은 일이 닿는 주제의 `docs/rules/` 파일을 이어 읽는다.** 숫자·화면·보안 규칙은 거기에 있다. 적히지 않은 규칙은 지어내지 말고 사용자에게 묻는다.
일하는 순서(매일·매주·매달·매년)는 `docs/ROUTINE.md`.

## 구조

| 위치 | 역할 |
| --- | --- |
| `web/src` | 화면과 계산(Vite+TS). 계산은 브라우저 안에서 한다. |
| `web/src/shell.ts` | 위 메뉴 한 줄(`MENUS`: 현황 · 보고서 · 업무일지 · 자금 · 손익·세금 · 프로젝트 · 자료, 사용자 승인 2026-12-25)과 쪽(`PAGES` 8개)·주소 규칙. 손익·세금 = 월별 손익·비용표·결산·세금·경영 살핌. 첫 화면 `#today` 는 주간 보고 전 확인표, `#today/month` 는 월간(`web/src/report/readiness.ts`, 숫자는 대표 보고 모델 그대로), `#today/todo` 는 그 밖의 할 일(줄은 `web/src/today.ts`·`homeJudge.ts`, 표는 `web/src/todoSheet.ts`). 메뉴는 여기서 정한다. |
| `web/src/pager.ts` | 긴 표·목록 공용 부품(쪽 없이 이어 보기: 화면에서만 숨기는 표시 `shut-off`·`more-off`, 휴대폰 「15건 더 보기」 `moreButton`, 딸린 줄 `tailRows`). `filterTable`·`secTabs` 가 모두 이것을 쓴다. |
| `web/src/recalc.ts` | 자료가 바뀌면 자동으로 다시 계산하는 모듈. 전체를 다시 계산하는 단추는 없다(결산의 「저장하고 다시 계산」은 그 칸의 저장 단추). 새 메뉴·화면(`web/index.html`의 `#page-…`)은 `RECALC_PAGES`·`NEEDS`에 등록해야 한다. `recalc.test.ts`가 강제한다. |
| `web/src/slowly.ts` | 긴 계산을 나눠 돌리는 한 곳(`job`: 뒤에서는 쉬어 가며, 급하면 이어서 끝냄). 보고 계산·결산 계산이 쓴다. 규칙은 `docs/rules/screens.md` 「빠른 움직임」. |
| `web/src/calc` | 장부·자금·프로젝트 계산. |
| `web/src/calc/judge.ts` · `web/src/homeJudge.ts` | 확인할 것의 판단 한 곳. 대상마다 끝남·지켜보는 중·물어볼 것·판단 못 함과 까닭. 규칙은 주제별 계산 파일에 한 벌씩(`docs/rules/data.md` 「판단은 한 곳」). 화면 코드에서 다시 따지지 않는다. |
| `web/src/calc/how.ts` | 이유·설명을 그리는 한 곳(셈은 표 `howTable`·`howBox`, 이어 쓴 글은 문장마다 한 줄 `say`·`sayHtml`, 만드는 쪽은 `linesOf` 로 문장마다 넘김). 쓰는 때는 `docs/design/STANDARD.md` 4절, 어기면 `calc/how.guard.test.ts` 가 막는다. |
| `web/src/closing` | 결산·세금. |
| `web/src/closing/sheet.ts` · `docs.ts` | 결산·세금 화면 틀(「결과와 계산」·「정한 값」 단추, 서류 이름 일곱)과 서류 모양 표. `docs.ts` 가 서류마다 줄·설명·쓴 값을 결산 모델에서 읽어 정하고, 펼친 안쪽 그리기는 `closing/view.ts`·`taxes.ts`·`cashview.ts`. |
| `web/src/closing/values.ts` · `valuesview.ts` · `valuesui.ts` | 결산에 쓰는 「정한 값」 한 장. 목록·묶음·쓰는 곳은 `values.ts`, 그리기는 `valuesview.ts`, 바로 저장·되돌리기·값 파일(CSV)은 `valuesui.ts`. 저장 길은 `closing/ui.ts` 하나. 새 입력 칸은 여기에만 더한다. |
| `web/src/closing/yearwords.ts` | 결산할 해가 오늘의 해가 아닐 때 결산 글의 「올해」「작년」을 연도로 바꾸는 한 곳. 장부에서 옮긴 이름·적요는 `asIs()` 로 감싸 그대로 둔다. |
| `web/src/readTable.ts` · `web/src/sheetXlsx.ts` | 화면 표를 읽는 한 곳(인쇄 종이와 엑셀이 함께 씀) · 읽은 표를 엑셀 파일로 만드는 곳. |
| `web/src/printpick.ts` · `web/src/toast.ts` | 손익·세금 네 화면의 인쇄 고르기(지금 보는 것만·골라서·전부, 미리보기) · 아래 한 줄 알림과 되돌리기. |
| `web/src/report` | 대표 보고·경영관리 보고. |
| `web/src/report/who.ts` | 보고서의 작성·수신 이름을 읽고 결재란(`signBox`)을 그리는 한 곳(업무 보고·대표 보고·경영관리 보고·배당 판단). 저장과 고치는 창은 업무일지(`worklog.paper`, `worklog/ui.ts` `editWho`) 하나. |
| `web/src/report/nextWeek.ts` | 주간 보고 「다음 지급 주 · 예상」. 이번 주 모델에서 한 주를 굴려 만든다(다음 지급일 출금·4주 창은 `fromCalc.ts` `nextPay`). 새로 계산하지 않는다. |
| `web/src/report/extras.ts` | 대표 보고서에 넣을지 본인이 고르는 항목 일곱 가지의 목록·표·고른 상태. 셈은 `calc/usable`·`workload`·`ended`·`cardteam`·`clientchange` 와 `closing/deadlines`·`staffcost` 에 하나씩. |
| `web/src/report/basis.ts` · `extraBasis.ts` | 경영관리 보고의 근거 묶음을 그리는 도구 한 벌 · 골라 넣는 항목과 연말 전망·차입금·재무 상태의 근거 묶음(항목 코드 `x-…`). 셈은 다시 하지 않고 같은 계산의 건별 줄을 더해 대표 보고 숫자와 대조한다. 근거 없는 항목은 `extraBasis.test.ts` 가 막는다. |
| `web/src/report/editsBox.ts` | 대표 보고 옆 「고친 곳」 표. 그리기만. 고친 값·줄 이름은 `report/edits.ts`(`editStatus`), 노란 줄과 되돌리기는 `reportPage.ts`. |
| `web/src/report/cashSheet.ts` | 자금 화면 4주 표(3개월은 월간 보고와 같은 달 합계). 줄·확인할 것은 대표 보고 모델과 `readiness.ts` 를 읽기만 한다. |
| `web/src/report/incomeSheet.ts` · `requestSheet.ts` · `web/src/planchg/sheet.ts` · `web/src/transfer/sheet.ts` | 자금 안쪽 표 넷(입금 예정·지급 요청·자금계획 변동·대량이체 파일). 그리기만. 지급 요청 표의 옆 단추 「요청 안 올라온 지급」·「매입 증빙 없는 요청」은 보고 모델의 `planNoRequest`·`unbooked` 를 읽기만 한다. 입금 목록은 `report/incoming.ts`, 확인할 것은 `readiness.ts`, 계좌·나누기·저장은 `transfer/ui.ts` 에 있다. |
| `web/src/report/plSheet.ts` | 손익·세금 첫 표(월간 보고에 들어가는 이번 달 손익, 옆 단추로 달마다). 매출부터 영업외 손익까지는 대표 보고 모델, 결산 조정·법인세·당기순이익은 결산 모델을 읽기만 한다. |
| `web/src/costs/sheet.ts` | 비용표(보고 달·달마다). 숫자는 `costs/table.ts`, 확인할 것은 월별 손익(`plRows`)과 같은 말을 읽기만 한다. 줄의 전표는 펼칠 때 만든다(`report/sheet.ts` `mountSheet` 의 `fill`). |
| `web/src/watch/sheet.ts` · `ui.ts` | 경영 살핌 표(달라진 것·모두·직접 적는 값). 숫자와 확인할 것은 `calc/watch.ts` 를 읽기만 한다. `ui.ts` 는 줄 펴기·견주는 달·직접 적는 값 저장. |
| `web/src/report/projSheet.ts` | 프로젝트 표(이익이 다른 곳, 옆 단추로 계산서가 다른 곳(`calc/invoicegap.ts`)·전체 표·작년·재작년·원인과 팀 목표). 차이는 `calc` 의 비교 결과를, 확인할 것은 판단 결과를 읽기만 한다. |
| `web/src/report/clientSheet.ts` | 거래처 표(받을 곳·낼 곳·오갈 것 없는 곳). 금액은 `clients.ts`, 받을 줄은 `incomeSheet.ts` `incomeRows`, 확인할 것은 판단 결과를 읽기만 한다. 펼친 내역은 펼 때 만든다. |
| `web/src/report/checkSheet.ts` | 자료 점검 표(내가 할 것·기다리면 맞춰지는 것·맞는 것, 옆 단추로 직접 정한 것). 맞는지는 점검 결과, 물어볼 것인지는 판단 결과(`calc/advice.ts` `judgeCheck`)를 읽기만 한다. 건별 표와 처리 단추는 펼칠 때 만든다. |
| `web/src/dataSheet.ts` | 자료 표(받는 때·쓰는 보고·맞춰 본 결과, 옆 단추로 자료별 항목). 받을 때는 `collectPlan.ts`, 맞춰 본 결과는 점검 결과를 읽기만 한다. |
| `web/src/upload/sheet.ts` · `ui.ts` | 엑셀 업로드·백업 표(올리는 자료 여섯 줄, 백업과 되돌리기 세 줄). `sheet.ts` 는 그리기만, 올리기·지우기·백업 받기·되돌리기는 `ui.ts`(백업 만들고 되돌리는 동작은 `backup/ui.ts`). |
| `web/src/docs` | 자료 › 서류 표(회사 서류 아홉 가지). `sheet.ts` 는 그리기와 상태 판단, `store.ts` 는 서버와 주고받기, `ui.ts` 는 올리기 창. 원본 파일은 버킷 `docs/` 에만 있다. |
| `web/src/report/sheet.ts` | 표 한 장 화면의 공용 부품(줄 펼치기·기간 단추). 자금·손익·프로젝트·자료가 함께 쓴다. |
| `web/src/worklog` | 업무일지·업무 보고. 지난 일지(찾기·달력·목록)는 `pastPart.ts`, 일지 한 건의 적힌 내용과 찾기는 `entryFacts.ts`. 메일·드라이브 초안은 `inbox.ts`(버킷 `worklog/inbox.json`을 `/api/worklog-inbox`로 읽기만). 「지금 읽기」 단추는 `inboxRun.ts`(예약 작업 시작은 `server/inbox-run.mjs` 하나). 월간·연간 업무 보고는 문서 `briefDoc.ts`, 건수·기간 `periodFacts.ts`, 요약 글 `digest.ts`, 확인·고치는 칸 `digestPart.ts`, 초안 쓰는 쪽이 읽을 자료 `briefSource.ts`. 확정 전 보고서를 고친 칸마다 합치는 규칙은 `reportMerge.ts`. |
| `web/src/localstore.ts` | 설정과 올린 자료는 IndexedDB(이 브라우저)에 둔다. |
| `web/src/otherTabs.ts` | 저장소에 쓴 값이 바뀌면 같은 브라우저의 다른 탭에 알리는 한 곳. 받은 탭은 `main.ts` `rereadSaved` 로 다시 읽는다. |
| `web/src/askServer.ts` · `keepTrying.ts` · `newBuild.ts` | 서버에 말을 거는 한 곳(기다리는 시간·압축·로그인 풀림과 끊김을 가리는 말). 화면 코드에서 `fetch` 를 바로 부르지 않는다(`askServer.test.ts` 가 막음) · 못 보낸 것을 저절로 다시 보내는 한 곳 · 켜 둔 창보다 새 판이 올라갔는지 견주는 곳. |
| `web/src/collectRun.ts` · `extension/src/runlog.js` | 자료 수집이 끝난 뒤 남기는 것: 확장이 단계마다 마지막 결과를 적고(`runlog.js`), 사이트가 읽어 못 받은 자료와 달라진 것을 보인다(`collectRun.ts`). |
| `web/src/cloudFresh.ts` · `server/source-merge.mjs` | 사이트를 열 때 이 PC 자료와 클라우드 최신본을 견주는 곳과, 받은 자료를 조각별로 합치는 규칙 한 벌(사이트·서버·확장이 함께 씀). |
| `extension/` | 크롬 확장. 위하고·인트라넷 자료는 확장에서만 온다(읽기 전용). |
| `server/` | Node 서버. 화면(`dist/`) 제공, 본인 확인(IAP), 버킷 저장·견주기(`/api/save`·`/api/latest-sig`·`/api/worklog`·`/api/accounts`·`/api/transfer-made`). |
| `server/transfer-made.mjs` · `web/src/transfer/claims.ts` | 이체 파일을 만들기 직전에 먼저 적는 기록 한 장(버킷 `transfer/made.json`). 두 PC가 동시에 만드는 것을 막는다. 합치는 규칙은 `server/transfer-ledger.mjs` 하나. |
| `server/docs.mjs` · `server/doc-kinds.mjs` | 회사 서류를 버킷 `docs/` 에 더하고(덮어쓰기·지우기 없음) 여는 곳(`/api/docs`·`/api/docs/file`). 서류 종류와 크기 한도는 `doc-kinds.mjs` 하나를 서버와 화면이 함께 쓴다. |
| `scripts/read-cloud-data.sh` | 버킷 백업을 읽는다. 자료 읽기 계정은 읽기만 하고, 쓰기는 `worklog/inbox.json` 하나만 된다. 계정으로 들어가는 길은 `scripts/data-gcloud.sh` 하나. |
| `scripts/worklog-inbox.mjs` | 메일·드라이브 초안과 월간·연간 요약 글 초안을 버킷 `worklog/inbox.json`에 더하는 유일한 길. 예약 작업이 따르는 순서는 `docs/worklog-inbox.md`. |
| `docs/design/STANDARD.md` | 디자인 기준 한 쪽(색·글자·화면 틀·표·인쇄·CSS 쓰는 법). 화면을 만들거나 고칠 때는 이 기준만 쓴다. |
| `docs/design/checks` | 작업별 점검 기록(날짜순). |

모은 자료는 본인 GCP 버킷에도 백업된다.

## 검사

```
npm ci
npm run typecheck   # tsc --noEmit
npm test            # vitest run (server·web·extension 테스트)
npm run build       # vite build → dist/
npm run e2e         # 화면 자동 검사(빌드 뒤, 시계는 검사하는 날 서울 낮 12시부터: e2e/clock.mjs): 가짜 자료로 Chromium 에서 주요 화면 열기(e2e/run.mjs)과 저장 흐름. 나눠 돌리기: e2e:screen(E2E_VP=pc|phone)·e2e:text(긴 글 찾기. 실제 자료는 E2E_LATEST=<latest.json>)·e2e:flow
```

CI(`.github/workflows/deploy.yml`):

- PR(초안 포함)을 열거나 고칠 때 한 번: 계산 시험(typecheck → test → build)과 화면 검사(PC, 휴대폰·저장 흐름)를 셋으로 나눠 동시에 돌리고, `check`가 결과를 모은다. 머지 규칙은 `check` 하나를 본다. 새 커밋을 올리면 옛 커밋의 검사는 멈춘다. PR 없는 가지는 검사하지 않는다. main과 충돌이 있는 PR도 검사가 돌지 않으니 먼저 합친다.
- `main`에 push(머지)되면 합쳐진 코드가 PR에서 통과한 코드와 꼭 같을 때(파일 전체의 지문으로 견줌, `scripts/ci-check.mjs`)만 검사를 건너뛰고, 다르거나 확인하지 못하면 모두 다시 검사한다. 통과 뒤 Cloud Run에 자동 배포(IAP, 본인 계정만). 더 새 판이 이미 올라가 있으면 옛 판은 건너뛴다(`scripts/deploy-order.sh`).

## 일하는 순서

한 작업 = 한 PR. 환경 지침 1절대로 일의 종류에 맞는 스킬을 먼저 부른다: 코드는 `code-flow`, 화면은 `design-flow`도, 문서·제안서·계획은 `prompt-clarify`. 그다음 단계마다 아래 superpowers 스킬을 Skill 도구로 실제로 부르고 따른다.

1. 계획: 작은 일(파일 한두 개, 쉽게 되돌림)은 한 줄로 알리고 바로 한다. 그 밖은 이유·목표·성공 기준을 적어 사용자 승인을 받는다. 결정이 필요한 것은 결정 카드로(질문 하나에 카드 하나).
2. 만들기·고치기: `test-driven-development`. 실패하는 테스트를 먼저 쓰고 실패를 본 뒤 고친다.
3. 버그·테스트 실패·CI 실패: `systematic-debugging`. 원인을 찾기 전에 고치지 않는다.
4. 확인: `verification-before-completion`. 작업 중에는 typecheck와 고친 곳에 닿는 시험만 돌린다(`npx vitest related --run <고친 파일>`, 걸리는 시험이 없다고 나오면 그 파일을 글로 읽는 검사(`*guard*`·`server/test`)를 직접 돌린다. 화면은 `npm run build` 뒤 `E2E_VP=pc npm run e2e:screen`처럼 필요한 쪽만). 전체 시험은 PR의 GitHub 검사가 한 번 돌리고, 마지막 커밋의 `check`가 통과한 것을 본 뒤에만 「됐다」고 말한다. GitHub 검사가 실패하면 그 검사를 여기서 돌려 원인을 찾는다. 숫자·화면이 바뀔 수 있는 고침은 `node scripts/real-check.mjs` 로 실제 자료의 전·후를 견준다(같으면 0, 다르면 1, 못 견주면 2). 화면 겉모양은 이 검사가 보지 않으므로 화면 사진으로 대조한다.
5. 머지 전: `requesting-code-review`. 단, 작은 고침은 이 검토를 빼고 자동 검토(코덱스)만 받는다. 작은 고침은 시험·문서를 뺀 코드 파일이 3개 이하이고, 금액·세금 계산, 저장 자료(저장·합치기·되돌리기), 로그인·권한, 배포·자동 검사 설정을 건드리지 않는 것이다. 애매하면 작은 고침으로 보지 않는다. 자동 검토가 「응답 없음」으로 풀리면 작은 고침도 `requesting-code-review`를 받는다. 머지 카드에 어느 검토를 받았는지 적는다. 지적은 고치거나 까닭을 들어 반박한다. 자동 검토(코덱스)는 초안을 ready로 바꿀 때 시작된다. 끝나지 않았거나 해결하지 않은 지적 대화가 있으면 머지되지 않는다(`scripts/review-gate.mjs`, `.github/main-ruleset.json`). ready 뒤에 커밋을 올렸으면 초안으로 바꿨다가 다시 ready로 해서 새로 검토받는다. 「응답 없음」으로 풀린 PR은 머지 카드에 그렇게 적는다. 나온 지적과 고친 내용은 사용자에게도 쉬운 말로 알린다.
6. 머지·배포: 점검을 다 통과해도 매번 사용자 확인 뒤.

결정이 생기면 그 작업 PR에서 `docs/rules/`의 맞는 주제 파일(숫자·업무 규칙)이나 `docs/design/STANDARD.md`(모양)도 함께 고친다.

화면 시안(`design-flow`)은 STANDARD 안에서 만든다. 색·글꼴은 고정이므로 시안은 배치와 정보 구조만 달리한다. 색·글꼴 시안은 사용자가 요청할 때만.

해당하지 않는 스킬을 관성으로 덧붙이거나 같은 계획·검토를 겹쳐 쌓지 않는다.

## 금지

- 사이트·위하고를 브라우저로 열지 않는다. 위하고는 한 브라우저만 로그인되어 사용자가 로그아웃된다. 확인은 버킷 자료(`scripts/read-cloud-data.sh`)와 코드로만 한다.
- 머지·배포는 매번 사용자 확인 뒤에 한다.
- 화면을 바꿀 때는 승인된 시안과 실제 화면을 대조·확인한 뒤에 끝낸다.
- 회사 자료 사본은 작업이 끝나면 지운다.
- 실패하는 테스트를 건너뛰게(skip) 하지 않는다. 고친다.
- 키·비밀·계좌번호·사람 이름·실제 금액을 코드·문서·채팅에 쓰지 않는다.
- 같은 계산을 화면마다 되풀이하지 않는다. 한 번 계산한 공용 결과를 함께 쓴다.
- 화면·메뉴를 숨기거나 지우자고 제안하지 않는다. 정리는 숫자·모양을 바꾸지 않는 코드 정리만.

## 예전 기능을 다시 만들 때

예전 화면·칸과 하나씩 대조한다. 빠진 칸이 없는지 목록으로 확인한다.
