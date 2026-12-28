// 제출 확정은 기간별로 누적된다. 다른 PC에서 같은 종류의 보고를 확정해도 다른 기간과 이전 판을 남긴다.
// 확정하지 않은 예전 보관본도 문서에 적힌 보관 시각으로 늦은 것을 남긴다(2026-12-28: 묶음에 시각이 없어 옛 보관본이 이겼다). 확정본은 늘 이긴다.
// 보관 문서와 그 문서에 해당하는 비교용 숫자는 같은 쪽에서 가져온다.
const when = (d) => d.put ?? d.at;   // 백업에서 되돌린 보관본은 되돌린 때로 견준다(보관 시각 at 은 화면에 보이므로 그대로)
/** 백업 파일로 되돌리는 보관본: 확정하지 않은 것에 되돌린 때를 적는다. 그래야 클라우드의 더 늦은 보관본에 도로 바뀌지 않는다. */
export const restoredArchive = (archive, at) => Object.fromEntries(Object.entries(archive).map(([screen, docs]) =>
  [screen, Object.fromEntries(Object.entries(docs ?? {}).map(([k, d]) => [k, d && typeof d === "object" && d.confirmed !== true ? { ...d, put: at } : d]))]));

export function keepSubmissions(settings, other) {
  let archive = settings?.reportArchive;
  let history = settings?.reportHistory;
  let changed = false;
  for (const [screen, group] of [["week","weeks"], ["month","months"], ["year"], ["team"]]) {
    for (const [key, doc] of Object.entries(other?.reportArchive?.[screen] ?? {})) {
      if (!doc || typeof doc.at !== "string" || typeof doc.html !== "string") continue;
      const local = archive?.[screen]?.[key];
      const sure = doc.confirmed === true, newer = !local || (sure === !!local.confirmed ? (sure ? doc.at > local.at : when(doc) > when(local)) : sure);
      const head = newer ? doc : local;
      const { previous, ...current } = head;
      const versions = new Map();
      // 이전 판은 확정본에만 쌓는다. 확정 단추가 생기기 전 보관본은 늦게 보관한 것 하나만 둔다.
      if (!sure && !newer) continue;
      for (const d of sure ? [local, doc] : []) {
        if (!d) continue;
        const { previous: older, ...entry } = d;
        for (const rev of [...(Array.isArray(older) ? older : []), entry]) {
          if (rev && typeof rev.at === "string") versions.set(JSON.stringify([rev.at,rev.html,rev.confirmed]), rev);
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
      if (snap && (newer || (doc.at === local?.at && doc.html === local?.html && !history?.[group]?.[key]))) {
        history = { ...history, [group]: { ...history?.[group], [key]: snap } };
        changed = true;
      }
    }
  }
  return changed ? { ...settings, reportArchive: archive, ...(history ? { reportHistory: history } : {}) } : settings;
}
