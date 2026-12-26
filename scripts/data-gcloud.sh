#!/usr/bin/env bash
# 본인 버킷 계정(data-reader)으로 gcloud 를 한 번 돌린다. 버킷을 읽고, 쓰기는 worklog/inbox.json 하나만 된다(사용자 2026-12-26 권한 추가).
# 열쇠는 클라우드 환경 변수 GCS_READER_KEY(열쇠 JSON 을 base64 한 줄로)에만 둔다. 채팅·저장소에 두지 않는다. 풀어 쓴 열쇠는 끝나면 지운다.
# 쓰기: scripts/data-gcloud.sh storage ls gs://…
set -euo pipefail
test -n "${GCS_READER_KEY:-}" || { echo "GCS_READER_KEY 가 없습니다(클라우드 환경 변수)." >&2; exit 2; }
KEY="$(mktemp -d)"; trap 'rm -rf "$KEY"' EXIT
printf '%s' "$GCS_READER_KEY" | base64 -d > "$KEY/key.json"
# 이 세션의 다른 gcloud 설정·토큰과 섞이지 않게 따로 둔다.
export CLOUDSDK_CONFIG="$KEY/gcloud"; unset CLOUDSDK_AUTH_ACCESS_TOKEN
gcloud auth activate-service-account --key-file "$KEY/key.json" --quiet >/dev/null 2>&1 || { echo "버킷 계정으로 들어가지 못했습니다." >&2; exit 2; }
gcloud "$@"
