# 대표 보고

개인용 경영관리·대표 보고 웹앱. 장부(위하고) 자료로 자금·손익·프로젝트·결산을 보고, 대표 보고서를 인쇄한다.

## 문서

| 문서 | 내용 |
| --- | --- |
| [docs/RULES.md](docs/RULES.md) | 업무·자료·화면·보안 규칙(사용자가 정한 것). 주제별 파일의 차례 |
| [CLAUDE.md](CLAUDE.md) | 이 저장소에서 일하는 AI·개발자 작업 지침 |
| [docs/ROUTINE.md](docs/ROUTINE.md) | 매일·매주·매달·매년 하는 일 순서 |
| `docs/design/checks/` | 화면별 점검표 |

## 구조

| 폴더 | 역할 |
| --- | --- |
| `web/` | 화면과 계산(Vite+TS). 계산은 브라우저 안에서 한다. 위 메뉴 한 줄(이 순서, `web/src/shell.ts` MENUS): 현황 / 보고서 / 업무일지 / 자금 / 손익·세금 / 프로젝트 / 오른쪽 끝 자료 |
| `extension/` | 크롬 확장. 위하고·인트라넷에서 읽기만 해 자료를 모은다. |
| `server/` | Node 서버. 화면 제공, 본인 확인(IAP), 본인 버킷 저장. |
| `scripts/` | `read-cloud-data.sh`: 버킷 백업 읽기(읽기 전용 계정, 열쇠는 환경 변수) |

- 자료는 확장에서만 온다. 설정과 올린 자료는 이 브라우저(IndexedDB)에 둔다.
- 모은 자료는 본인 GCP 비공개 버킷에도 백업된다(서버만 쓴다).
- 본인 구글 계정 하나만 들어가는 Cloud Run + IAP 사이트다.

## 개발

```
npm ci
npm run typecheck
npm test
npm run build      # dist/
npm run e2e        # 빌드 뒤 화면·제출·동시 저장 검사 전체(= e2e:screen + e2e:flow)
E2E_VP=pc npm run e2e:screen  # 화면 검사를 한 크기만(pc 또는 phone)
node e2e/submission.mjs  # 가상 자료로 두 탭의 제출 보관·이전 버전·인쇄 분리 검사
node e2e/concurrent.mjs  # 두 탭에서 동시에 저장한 출금 제외·이체 이력·업로드 검사
node e2e/cross-device.mjs  # 독립된 세 브라우저 → 가상 버킷 → 새 기기에서 중복 경고 확인
npm start          # node server/server.mjs
```

`main`에 합쳐지면 GitHub Actions(`.github/workflows/deploy.yml`)가 Cloud Run 서비스로 배포한다. 합쳐진 코드가 PR 검사를 통과한 코드와 꼭 같으면 검사를 건너뛰고, 다르면 모두 다시 검사한 뒤 배포한다(`scripts/ci-check.mjs`).
더 새 판이 이미 올라가 있으면 옛 판은 배포를 건너뛴다(`scripts/deploy-order.sh`). 그래서 예전 실행을 다시 돌려도 옛 판으로 돌아가지 않는다. 단, 이 확인이 들어가기 전(2026-12-28 이전)의 실행은 확인 없이 옛 판을 배포하니 다시 돌리지 않는다. 되돌리려면 되돌리는 커밋을 `main`에 합친다.
`main`의 머지 조건은 `.github/main-ruleset.json`이다(PR로만, 자동 검사 통과, 자동 검토 끝남, 지적 대화 모두 해결). 이 파일은 GitHub이 저절로 읽지 않는다. 처음 켤 때와 고쳤을 때 저장소 Settings › Rules › Rulesets › New ruleset › Import a ruleset 에서 올린다(고쳤으면 옛 규칙은 지운다).
저장소 Variables: `GCP_PROJECT_ID`, `GCP_WIF_PROVIDER`, `GCP_DEPLOY_SA`, `ALLOWED_EMAIL`. Secrets: `LAW_OC`(없으면 조문 확인만 꺼짐), `INBOX_RUN_KEY`(메일·드라이브 저녁 예약 작업의 API 열쇠, 없으면 업무일지 「지금 읽기」만 꺼짐).

## 확장 설치·갱신

0.11.34부터 인트라넷 내년·작년 목록을 2쪽부터도 그 해로 읽고, 0.11.35부터 직접 검색한 인트라넷 목록 화면은 저장하지 않는다. 0.11.33부터 삭제 대기 중인 자료와 소득자 번호가 일부 빠진 달의 처리를 보완했다. 이전 확장 사용자는 아래 갱신 절차를 따른다.

사이트 「자료」 메뉴의 「확장 받기」에서 zip(`/download/report-extension-<버전>.zip`)을 내려받는다. 빌드(`npm run build`)가 `extension/build.mjs`로 `dist-ext/`를 만든 뒤 `scripts/zip-extension.mjs`로 `dist/download/`에 묶는다. 키·`.pem`·`.env`가 섞이면 빌드가 실패한다.

- 처음 설치: zip을 풀고, 크롬 주소창에 `chrome://extensions` → 「개발자 모드」 켜기 → 「압축해제된 확장 프로그램을 로드합니다」에서 푼 폴더를 고른다.
- 갱신: 같은 폴더에 덮어 풀고 `chrome://extensions`에서 이 확장의 「새로고침」(↻)을 누른 뒤 사이트를 새로고침한다.
- 로컬에서 직접 만들 때: `node extension/build.mjs`(`dist-ext/`)와 `node scripts/zip-extension.mjs`.

사이트 자료 화면의 「자료 수집」 단추가 확장에 수집을 시킨다.
