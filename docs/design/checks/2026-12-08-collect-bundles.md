# 점검표: 자료 수집 매일·매주·매달 묶음 받기 + 수집 중단 (2026-12-08)

화면: web/src/view.ts(renderSources 표 위 줄, stopNote), web/src/main.ts(watchRun·수집 중단 단추), web/index.html(#collect-stop), web/src/styles/17-mockup.css, web/src/styles/01-base.css

사용자 요청(2026-12-08): 「자료 수집 버튼이 따로 왜 있는데? 최상단 자료수집 누르면 전부 받아지잖아. 차라리 매주·매일·매달 묶음 받기를 만들어」 + 「자료 수집을 중단하는 버튼도 만들어」.

- [x] 전: 표 위 「받을 때 된 것 받기(N)」「전부 받기」. 「전부 받기」는 위 「자료 수집」과 같은 일. 근거: PR 213 view.ts.
- [x] 후: 「전부 받기」 뺌, 「매일 묶음(4)」「매주 묶음(6)」「매달 묶음(10)」(큰 묶음이 작은 주기를 품음). 줄 받기·받을 때 된 것 받기는 그대로. 근거: 실제 자료 시안 사진(collect-bundles/1-*), view.test.ts.
- [x] 묶음 단추는 확장에 그 단계만 보냄(only). 근거: e2e 「매주 묶음」 보낸 단계 검사, collectPlan.test.ts.
- [x] 수집 중단 단추: 모으는 동안만, 확장 0.11.5부터. 누르면 「멈추는 중…」, 끝나면 숨김. 근거: 시안 사진(collect-bundles/2-*), 헤드리스 확인.
- [x] 멈춘 뒤 위 줄 한 줄 안내(끝난 n단계·예전 그대로 m단계)와 진행 목록에 「멈춤」 단계. 근거: 시안 사진 3, view.test.ts stopNote.
- [x] 받던 단계는 쓰지 않음, 남은 단계 안 받음, 연 창·탭 닫음, 멈춘 뒤 새 탭 없음. 근거: extension/test/stop.test.js(고치기 전 실패 확인).
- [x] 휴대폰 390: 묶음 단추 한 줄, 「수집 중…」「멈추는 중…」 위 줄 안에 들어감, 가로 넘침 없음. 근거: 시안 사진, e2e 넘침 검사.
- [x] 색·글꼴 새로 없음(변수만). styles.standard.test 통과.
- [x] typecheck·test·build·e2e 통과.
