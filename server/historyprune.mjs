// 버킷 history/ 기록 정리(연도 넘어갈 때 점검 「바」 #31, 사용자 카드 2026-12-17 「90일 지난 건 달마다 하나만」).
// 모은 자료가 바뀔 때마다 전체 백업이 하나씩 쌓여(2026-11-30~12-17 실측 309개·약 400MB, 한 해 약 9GB) 끝없이 늘어난다.
// 오늘(서울) − 90일 날짜 앞의 기록은 달마다 이름 순 마지막 하나(그달 끝 모습)만 남기고 지운다. 지우면 되살릴 수 없다.
// 자금계획 줄 기록(planlog.mjs)이 아직 읽지 않은 기록은 지우지 않는다(그 기록의 줄 변화를 잃지 않게).
// 업무일지·계좌 기록(worklog/history·accounts/history)은 건드리지 않는다.
import { seoulIso } from "./seoul.mjs";

const API = "https://storage.googleapis.com";
const NAME = /^history\/(\d{4}-\d{2})-\d{2}(T\d{2}-\d{2}-\d{2}|-edits)\.json\.gz$/;
export const KEEP_DAYS = 90;
const DAY = 86_400_000;

/** 지울 기록 이름(이름 순). today = 서울 YYYY-MM-DD, ingested = 자금계획 줄 기록이 마지막으로 읽은 기록 이름(없으면 아무것도 지우지 않음). */
export function pruneNames(names, today, { ingested, keepDays = KEEP_DAYS }) {
  if (!ingested) return [];
  const t = Date.parse(`${today}T00:00:00Z`);
  const cutoff = new Date(t - keepDays * DAY).toISOString().slice(0, 10);   // 이 날짜부터는 남김
  const old = names.filter((n) => NAME.test(n) && n.slice(8, 18) < cutoff).sort();
  const lastOf = new Map();
  for (const n of old) lastOf.set(NAME.exec(n)[1], n);
  const keep = new Set(lastOf.values());
  return old.filter((n) => !keep.has(n) && n <= ingested);
}

/** 하루 한 번만 도는 정리. ingested(): 자금계획 줄 기록이 읽은 마지막 기록 이름. → {deleted, skipped?} */
export function makeHistoryPrune({ bucket, token, fetchFn = globalThis.fetch, now = () => new Date(), ingested }) {
  const b = encodeURIComponent(bucket);
  let lastDay = "";
  let running = null;
  async function list(auth) {
    const out = [];
    let page = "";
    do {
      const r = await fetchFn(`${API}/storage/v1/b/${b}/o?prefix=history%2F&fields=items(name),nextPageToken${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`, { headers: { authorization: auth } });
      if (!r.ok) throw new Error(`기록 목록 실패(${r.status})`);
      const j = await r.json();
      for (const it of j.items ?? []) out.push(it.name);
      page = j.nextPageToken ?? "";
    } while (page);
    return out;
  }
  async function once() {
    const today = seoulIso(now());
    if (lastDay === today) return { deleted: 0, skipped: true };
    let upto;
    try { upto = await ingested(); } catch (e) { console.error("기록 정리: 자금계획 기록을 읽지 못해 건너뜀", e); return { deleted: 0 }; }
    const auth = `Bearer ${await token()}`;
    const gone = pruneNames(await list(auth), today, { ingested: upto });
    let deleted = 0;
    for (const n of gone) {
      const r = await fetchFn(`${API}/storage/v1/b/${b}/o/${encodeURIComponent(n)}`, { method: "DELETE", headers: { authorization: auth } });
      if (!r.ok && r.status !== 404) throw new Error(`기록 지우기 실패(${r.status})`);
      deleted++;
    }
    lastDay = today;
    return { deleted };
  }
  return { run: () => (running ??= once().finally(() => { running = null; })) };
}
