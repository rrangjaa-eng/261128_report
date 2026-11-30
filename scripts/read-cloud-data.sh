#!/usr/bin/env bash
# Claude 가 본인 버킷의 모은 자료를 읽는다(읽기 전용 계정 data-reader).
# 열쇠는 클라우드 환경 변수 GCS_READER_KEY(열쇠 JSON 을 base64 한 줄로)에만 둔다. 채팅·저장소에 두지 않는다.
# 쓰기: scripts/read-cloud-data.sh <받을 폴더> [history]
#   → <폴더>/latest.json (압축 푼 백업 JSON). history 를 주면 기록 목록도 보여 준다.
set -euo pipefail
OUT="${1:?받을 폴더를 주세요}"
BUCKET="${DATA_BUCKET:-report-516015-data}"
test -n "${GCS_READER_KEY:-}" || { echo "GCS_READER_KEY 가 없습니다(클라우드 환경 변수)." >&2; exit 2; }
mkdir -p "$OUT"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
printf '%s' "$GCS_READER_KEY" | base64 -d > "$TMP/key.json"
# 이 세션의 다른 gcloud 설정·토큰과 섞이지 않게 따로 둔다.
export CLOUDSDK_CONFIG="$TMP/gcloud"; unset CLOUDSDK_AUTH_ACCESS_TOKEN
gcloud auth activate-service-account --key-file "$TMP/key.json" --quiet >/dev/null 2>&1
gcloud storage cp "gs://$BUCKET/latest.json.gz" "$TMP/latest.bin" --quiet >/dev/null
# 서버는 gzip 으로 둔다. 받는 쪽이 이미 풀었으면 그대로 쓴다.
if [ "$(head -c2 "$TMP/latest.bin" | od -An -tx1 | tr -d ' ')" = "1f8b" ]; then gunzip -c "$TMP/latest.bin" > "$OUT/latest.json"; else cp "$TMP/latest.bin" "$OUT/latest.json"; fi
gcloud storage objects describe "gs://$BUCKET/latest.json.gz" --format='value(metadata.madeAt,update_time)' || true
[ "${2:-}" = "history" ] && gcloud storage ls -l "gs://$BUCKET/history/" | tail -20
echo "$OUT/latest.json"
