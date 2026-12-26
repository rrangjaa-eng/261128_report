#!/usr/bin/env bash
# Claude 가 본인 버킷의 모은 자료를 읽는다(계정·열쇠는 data-gcloud.sh).
# 쓰기: scripts/read-cloud-data.sh <받을 폴더> [history]
#   → <폴더>/latest.json (압축 푼 백업 JSON). history 를 주면 기록 목록도 보여 준다.
set -euo pipefail
OUT="${1:?받을 폴더를 주세요}"
BUCKET="${DATA_BUCKET:-report-516015-data}"
mkdir -p "$OUT"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
G="$(dirname "$0")/data-gcloud.sh"
"$G" storage cp "gs://$BUCKET/latest.json.gz" "$TMP/latest.bin" --quiet >/dev/null
# 서버는 gzip 으로 둔다. 받는 쪽이 이미 풀었으면 그대로 쓴다.
if [ "$(head -c2 "$TMP/latest.bin" | od -An -tx1 | tr -d ' ')" = "1f8b" ]; then gunzip -c "$TMP/latest.bin" > "$OUT/latest.json"; else cp "$TMP/latest.bin" "$OUT/latest.json"; fi
"$G" storage objects describe "gs://$BUCKET/latest.json.gz" --format='value(metadata.madeAt,update_time)' || true
[ "${2:-}" = "history" ] && "$G" storage ls -l "gs://$BUCKET/history/" | tail -20
echo "$OUT/latest.json"
