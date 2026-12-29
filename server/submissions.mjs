// 제출 확정은 기간별로 누적된다. 다른 PC에서 같은 종류의 보고를 확정해도 다른 기간과 이전 판을 남긴다.
// 확정하지 않은 예전 보관본도 문서에 적힌 보관 시각으로 늦은 것을 남긴다(2026-12-28: 묶음에 시각이 없어 옛 보관본이 이겼다). 확정본은 늘 이긴다.
// 보관 문서와 그 문서에 해당하는 비교용 숫자는 같은 쪽에서 가져온다.
const when = (d) => d.put ?? d.at;   // 백업에서 되돌린 보관본은 되돌린 때로 견준다(보관 시각 at 은 화면에 보이므로 그대로)
/** 백업 파일로 되돌리는 보관본에 되돌린 때를 적는다. 그래야 클라우드의 더 늦은 보관본에 도로 바뀌지 않고, 되돌렸던 확정도 다시 지워지지 않는다. */
export const restoredArchive = (archive, at) => Object.fromEntries(Object.entries(archive).map(([screen, docs]) =>
  [screen, screen === "off" ? docs : Object.fromEntries(Object.entries(docs ?? {}).map(([k, d]) => [k, d && typeof d === "object" ? { ...d, put: at, ...(Array.isArray(d.previous) ? { previous: d.previous.map((x) => ({ ...x, put: at })) } : {}) } : d]))]));

/** 되돌린 확정(off 칸: 보관 시각 → 되돌린 때)을 문서와 이전 판에서 뺀다. 확정본은 기기끼리 합칠 때 늘 남기므로, 되돌렸다는 표시가 없으면 다른 기기의 사본이 도로 살아난다. */
export function dropUndone(archive) {
  const off = archive?.off;
  if (!off) return archive;
  const gone = (d) => d && d.confirmed === true && Object.hasOwn(off, d.at) && !(d.put > off[d.at]);   // 그 뒤 백업에서 되살린 것은 남긴다
  let out = archive;
  for (const [screen, docs] of Object.entries(archive)) {
    if (screen === "off" || !docs) continue;
    for (const [key, doc] of Object.entries(docs)) {
      if (!gone(doc) && !(doc?.previous ?? []).some(gone)) continue;
      const { previous, ...head } = doc, left = [...(previous ?? []), head].filter((d) => !gone(d)), last = left.pop();
      const next = { ...out[screen] };
      if (last) next[key] = left.length ? { ...last, previous: left } : last; else delete next[key];
      out = { ...out, [screen]: next };
    }
  }
  return out;
}

/** 되돌린 표시 합치기: 같은 확정이면 늦게 되돌린 때. */
const offOf = (a, b) => {
  const out = { ...a };
  for (const [at, when] of Object.entries(b ?? {})) if (!(out[at] >= when)) out[at] = when;
  return out;
};
const PAIRS = [["week","weeks"], ["month","months"]];
/** 되돌린 확정의 비교용 숫자를 뺀다. 숫자에는 어느 확정의 것인지(of = 그 문서의 보관 시각)가 적혀 있다. 표시가 없는 옛 숫자는 어느 확정의 것인지 모르므로 둔다. */
function dropNumbers(s, undone, archives) {
  let history = s?.reportHistory;
  for (const [screen, group] of PAIRS) for (const [key, snap] of Object.entries(history?.[group] ?? {})) {
    if (!snap?.of || !Object.hasOwn(undone, snap.of)) continue;
    if (archives.some((a) => { const d = a?.[screen]?.[key]; return d && [d, ...(d.previous ?? [])].some((x) => x.at === snap.of); })) continue;   // 백업에서 되살린 확정
    const { [key]: _gone, ...left } = history[group];
    history = { ...history, [group]: left };
  }
  return history === s?.reportHistory ? s : { ...s, reportHistory: history };
}

export function keepSubmissions(settings, other) {
  const undone = offOf(settings?.reportArchive?.off, other?.reportArchive?.off), some = Object.keys(undone).length > 0;
  const clean = (s) => (some && s?.reportArchive ? { ...s, reportArchive: dropUndone({ ...s.reportArchive, off: undone }) } : s);
  const had = settings;
  settings = some ? clean({ ...settings, reportArchive: settings?.reportArchive ?? {} }) : settings;
  other = clean(other);
  if (some) { const archives = [settings.reportArchive, other?.reportArchive]; settings = dropNumbers(settings, undone, archives); other = dropNumbers(other, undone, archives); }
  let archive = settings?.reportArchive;
  let history = settings?.reportHistory;
  let changed = false;
  for (const [screen, group] of [...PAIRS, ["year"], ["team"]]) {
    for (const [key, doc] of Object.entries(other?.reportArchive?.[screen] ?? {})) {
      if (!doc || typeof doc.at !== "string" || typeof doc.html !== "string") continue;
      const local = archive?.[screen]?.[key];
      const sure = doc.confirmed === true, newer = !local || (sure === !!local.confirmed ? (sure ? doc.at > local.at || (doc.at === local.at && (doc.put ?? "") > (local.put ?? "")) : when(doc) > when(local)) : sure);
      const head = newer ? doc : local;
      const { previous, ...current } = head;
      const versions = new Map();
      // 이전 판은 확정본에만 쌓는다. 확정 단추가 생기기 전 보관본은 늦게 보관한 것 하나만 둔다.
      if (!sure && !newer) continue;
      for (const d of sure ? [local, doc] : []) {
        if (!d) continue;
        const { previous: older, ...entry } = d;
        for (const rev of [...(Array.isArray(older) ? older : []), entry]) {
          if (rev && typeof rev.at === "string") { const id = JSON.stringify([rev.at,rev.html,rev.confirmed]), seen = versions.get(id); if (!seen || (rev.put ?? "") > (seen.put ?? "")) versions.set(id, rev); }
        }
      }
      versions.delete(JSON.stringify([head.at,head.html,head.confirmed]));
      const prior = [...versions.values()].sort((a,b) => a.at.localeCompare(b.at));
      const merged = prior.length ? { ...current, previous: prior } : current;
      if (JSON.stringify(merged) !== JSON.stringify(local)) {
        archive = { ...archive, [screen]: { ...archive?.[screen], [key]: merged } };
        changed = true;
      }
      const snap = group && other.reportHistory?.[group]?.[key];
      if (snap && (newer || (snap.of === merged.at && history?.[group]?.[key]?.of !== merged.at) || (doc.at === local?.at && doc.html === local?.html && !history?.[group]?.[key]))) {
        history = { ...history, [group]: { ...history?.[group], [key]: snap } };
        changed = true;
      }
    }
  }
  // 되돌린 확정의 숫자를 뺀 자리에는 다른 쪽에 남은 앞 숫자를 넣는다(확정 문서 없이 숫자만 있던 예전 기간 포함).
  if (some) for (const [, group] of PAIRS) for (const [key, snap] of Object.entries(other?.reportHistory?.[group] ?? {})) {
    if (history?.[group]?.[key] || !had?.reportHistory?.[group]?.[key]) continue;
    history = { ...history, [group]: { ...history?.[group], [key]: snap } };
    changed = true;
  }
  if (changed) return { ...settings, reportArchive: archive, ...(history ? { reportHistory: history } : {}) };
  return JSON.stringify(settings) === JSON.stringify(had) ? had : settings;
}
