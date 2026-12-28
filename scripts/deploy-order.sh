#!/usr/bin/env bash
# 배포해도 되는 차례인지 본다(.github/workflows/deploy.yml 의 배포 작업이 부름).
# 여러 건을 비슷한 때 합치면 검사가 늦게 끝난 옛 판이 새 판을 덮을 수 있다(2026-12-28). 지금 사이트가 보여 주는 판에
# 이미 들어 있는 옛 커밋이면 deploy=false, 아니면(새 판·같은 판 다시 돌리기·첫 배포) deploy=true 를 GITHUB_OUTPUT 에 쓴다.
# 환경: GITHUB_SHA, GITHUB_OUTPUT, SERVICE, REGION, PROJECT. 커밋 기록이 모두 있어야 한다(checkout fetch-depth: 0).
set -euo pipefail
say() { echo "deploy=$1" >> "$GITHUB_OUTPUT"; echo "$2"; }

ERR="$(mktemp)"; trap 'rm -f "$ERR"' EXIT
if ! SVC=$(gcloud run services describe "$SERVICE" --region "$REGION" --project "$PROJECT" --format json 2>"$ERR"); then
  if grep -qi "cannot find service" "$ERR"; then say true "서비스가 아직 없음(첫 배포)"; exit 0; fi
  # 못 읽었는데 그냥 배포하면 새 판을 덮을 수 있다. 멈추고 알린다.
  cat "$ERR" >&2; echo "::error::지금 배포된 판을 읽지 못해 배포하지 않음"; exit 1
fi
# 마지막에 만든 리비전이 아니라 방문자를 실제로 받는 리비전(배포가 실패해 되돌린 뒤에는 둘이 다르다).
REV=$(node -e 'const t = JSON.parse(process.argv[1]).status?.traffic ?? []; console.log(t.reduce((a, b) => ((b.percent ?? 0) > (a.percent ?? 0) ? b : a), {}).revisionName ?? "")' "$SVC")
if [ -z "$REV" ]; then say true "::warning::방문자를 받는 리비전이 없어 견주지 않고 배포"; exit 0; fi
echo "live=$REV" >> "$GITHUB_OUTPUT"   # 배포가 실패하면 되돌아갈 판
IMAGE=$(gcloud run revisions describe "$REV" --region "$REGION" --project "$PROJECT" --format 'value(spec.containers[0].image)')
LIVE="${IMAGE##*:}"   # 이미지 이름표가 커밋 번호다(deploy.yml 「이미지 만들기와 올리기」). 콘솔에서 서비스 설정을 손으로 바꾸면 이름표가 사라져, 다음 배포 한 번은 견주지 못하고 경고만 남긴다.
if ! [[ "$LIVE" =~ ^[0-9a-f]{40}$ ]] || ! git cat-file -e "$LIVE^{commit}" 2>/dev/null; then
  say true "::warning::지금 판($REV)의 커밋을 알 수 없어 견주지 않고 배포"
elif [ "$LIVE" != "$GITHUB_SHA" ] && git merge-base --is-ancestor "$GITHUB_SHA" "$LIVE"; then
  say false "::notice::더 새 판(${LIVE:0:7})이 이미 배포되어 있어 이 판(${GITHUB_SHA:0:7})은 건너뜀"
else
  say true "지금 판 ${LIVE:0:7} → 이 판 ${GITHUB_SHA:0:7} 배포"
fi
