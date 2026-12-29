// 파일을 생성한 사건은 일단 기록되면 수정하지 않는다. 브라우저 저장·복원과 서버가 같은 규칙을 쓴다.
const DAY = 86400000;
export const logCut = at => new Date(Date.parse(at) - 400 * DAY).toISOString();

export function readLogs(input) {
  const out = [];
  if (!Array.isArray(input)) return out;
  for (const e of input) {
    if (typeof e?.madeAt !== "string" || !Number.isFinite(Date.parse(e.madeAt)) ||
        typeof e.payDate !== "string" || typeof e.file !== "string" || !Array.isArray(e.items)) continue;
    const items = e.items.filter(i => typeof i?.sig === "string" && typeof i.tradeName === "string" && Number.isFinite(i.amount))
      .map(({sig, tradeName, amount, of}) => ({sig, tradeName, amount, ...(Number.isInteger(of) && of > 0 ? {of} : {})}));
    out.push({madeAt:e.madeAt, payDate:e.payDate, file:e.file, items});
  }
  return out;
}

// 같은 시각과 파일 이름으로 만든 서로 다른 지급을 구분하고 재전송만 제거한다.
const identity = e => JSON.stringify([e.madeAt, e.payDate, e.file, e.items.map(i => [i.sig,i.amount]).sort()]);
/** 서버 버킷 한 장(transfer/made.json)의 모양인지. 줄 하나라도 읽히지 않으면 받지 않는다. */
export const goodMade = v => !!v && typeof v === "object" && v.version === 1 && Array.isArray(v.log) && readLogs(v.log).length === v.log.length;
export function mergeLogs(local, cloud) {
  const records = new Map();
  const known = new Set();
  for (const [input, existing] of [[local,true], [cloud,false]]) {
    for (const row of readLogs(input)) {
      const id = identity(row);
      if (existing) known.add(id);
      // 같은 기록이면 만들 때의 건수(of)를 적은 쪽을 남긴다(예전 판을 거치면 빠진다).
      if (!records.has(id) || (row.items.some(i => i.of) && !records.get(id).items.some(i => i.of))) records.set(id,row);
    }
  }
  const rows = [...records].sort(([a,x],[b,y]) => Date.parse(x.madeAt) - Date.parse(y.madeAt) || (a < b ? -1 : a > b ? 1 : 0));
  if (!rows.length) return {merged:[], added:0};
  const cut = Date.parse(logCut(rows.at(-1)[1].madeAt));
  const kept = rows.filter(([,r]) => Date.parse(r.madeAt) >= cut);
  return {merged:kept.map(([,r]) => r), added:kept.filter(([id]) => !known.has(id)).length};
}
