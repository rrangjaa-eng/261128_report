# 대표 보고

숫자에 약한 대표도 돈의 흐름, 매출·매입, 회사 전체와 팀별 수익을 한 장에서 바로 알 수 있게 하는 개인용 보고 프로그램.

- 본인 구글 계정 하나만 들어가는 웹사이트(Cloud Run + IAP). 계산은 브라우저 안에서 한다.
- 모은 자료는 본인 GCP 비공개 버킷 `report-516015-data` 에도 둔다(`latest.json.gz`, `history/`는 90일). 서버만 쓰고, Claude 는 읽기 전용 계정으로 `scripts/read-cloud-data.sh` 로 읽는다. 백업에는 계좌가 은행·끝 4자리만 들어간다. 대량이체에 쓰는 거래처 계좌는 지급 화면에서 넣어 같은 버킷 `accounts/accounts.json`(고칠 때마다 `accounts/history/` 사본)에만 둔다(2026-12-01, 예전 거래처계좌.csv 는 한 번 가져오기만).
- 자료는 작은 크롬 확장이 위하고·인트라넷에서 읽기 전용으로 모은다(다음 단계).
- 계산 규칙은 [docs/RULES.md](docs/RULES.md) 에 사용자가 정한 것만 적고, 그 규칙으로만 만든다.

## 개발

```
npm ci
npm test        # 검사
npm run build   # 화면 만들기(dist/)
```

`main` 에 합쳐지면 GitHub Actions 가 Cloud Run 서비스 `report-261128`(us-central1)로 배포한다.
필요한 저장소 Variables: `GCP_PROJECT_ID`, `GCP_WIF_PROVIDER`, `GCP_DEPLOY_SA`, `ALLOWED_EMAIL`.
