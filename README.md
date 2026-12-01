# 대표 보고

개인용 경영관리·대표 보고 웹앱. 장부(위하고) 자료로 자금·손익·프로젝트·결산을 보고, 대표 보고서를 인쇄한다.

## 문서

| 문서 | 내용 |
| --- | --- |
| [docs/RULES.md](docs/RULES.md) | 업무·자료·화면·보안 규칙(사용자가 정한 것) |
| [CLAUDE.md](CLAUDE.md) | 이 저장소에서 일하는 AI·개발자 작업 지침 |
| [docs/ROUTINE.md](docs/ROUTINE.md) | 매일·매주·매달·매년 하는 일 순서 |
| `docs/design/checks/` | 화면별 점검표 |

## 구조

| 폴더 | 역할 |
| --- | --- |
| `web/` | 화면과 계산(Vite+TS). 계산은 브라우저 안에서 한다. 메뉴 7개: 오늘 할 일·업무일지·자금 현황·손익·프로젝트·보고서·결산·세금·자료 수집 |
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
npm start          # node server/server.mjs
```

`main`에 합쳐지면 GitHub Actions(`.github/workflows/deploy.yml`)가 검사 뒤 Cloud Run 서비스로 배포한다.
저장소 Variables: `GCP_PROJECT_ID`, `GCP_WIF_PROVIDER`, `GCP_DEPLOY_SA`, `ALLOWED_EMAIL`. Secrets: `LAW_OC`(없으면 조문 확인만 꺼짐).

## 확장 설치·갱신

```
node extension/build.mjs     # dist-ext/ 를 만든다
```

크롬 확장 관리 화면에서 「압축해제된 확장 프로그램 로드」로 `dist-ext/` 를 고른다(`extension/build.mjs` 주석).
갱신: 다시 빌드한 뒤 확장 관리 화면에서 새로 읽는다. 이 절차는 저장소에 따로 적힌 곳이 없다(확인 필요).
사이트 위 줄의 「자료 수집」 단추가 확장에 수집을 시킨다.
