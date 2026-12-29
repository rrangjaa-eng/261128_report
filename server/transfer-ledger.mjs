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
    out.push({madeAt:e.madeAt, payDate:e.payDate, file:e.file, ...(e.making === true ? {making:true} : {}), items});
  }
  return out;
}

// 같은 시각과 파일 이름으로 만든 서로 다른 지급을 구분하고 재전송만 제거한다.
export const logId = e => JSON.stringify([e.madeAt, e.payDate, e.file, e.items.map(i => [i.sig,i.amount]).sort()]);
const sorted = v => JSON.stringify(v, (_, x) => x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a],[b]) => a < b ? -1 : 1)) : x);
/** 서버 버킷 한 장(transfer/made.json)의 모양인지. 읽히지 않는 줄이나 모르는 칸이 하나라도 있으면 받지 않는다(원문이 그대로 저장되므로 계좌번호 같은 것이 섞이지 않게). */
export const goodMade = v => !!v && typeof v === "object" && v.version === 1 && Array.isArray(v.log) && sorted({version:1, log:readLogs(v.log)}) === sorted(v);
/** changed = local 과 달라진 기록 수(새로 더한 것 + 이미 있던 기록에 건수 등이 채워진 것). 저장할지는 이것으로만 정한다. */
export function mergeLogs(local, cloud) {
  const records = new Map();
  const known = new Map();
  for (const [input, existing] of [[local,true], [cloud,false]]) {
    for (const row of readLogs(input)) {
      const id = logId(row), had = records.get(id);
      if (!had) { records.set(id,row); if (existing) known.set(id, JSON.stringify(row)); continue; }
      // 같은 기록이면 만들 때의 건수(of)를 적은 쪽을 남기고(예전 판을 거치면 빠진다), 한쪽이라도 만든 것이 확인됐으면 「만드는 중」(making)을 뗀다.
      const {making, ...rest} = had;
      const items = !had.items.some(i => i.of) && row.items.some(i => i.of) ? row.items : had.items;
      records.set(id, readLogs([{...rest, making: making && row.making, items}])[0]);
    }
  }
  const rows = [...records].sort(([a,x],[b,y]) => Date.parse(x.madeAt) - Date.parse(y.madeAt) || (a < b ? -1 : a > b ? 1 : 0));
  if (!rows.length) return {merged:[], changed:0};
  const cut = Date.parse(logCut(rows.at(-1)[1].madeAt));
  const kept = rows.filter(([,r]) => Date.parse(r.madeAt) >= cut);
  return {merged:kept.map(([,r]) => r), changed:kept.filter(([id,r]) => known.get(id) !== JSON.stringify(r)).length};
}
