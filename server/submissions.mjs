// 제출 확정은 기간별로 누적된다. 다른 PC에서 같은 종류의 보고를 확정해도 다른 기간과 이전 판을 남긴다.
// 보관 문서와 그 문서에 해당하는 비교용 숫자는 같은 쪽에서 가져온다.
export function keepSubmissions(settings, other) {
  let archive = settings?.reportArchive;
  let history = settings?.reportHistory;
  let changed = false;
  for (const [screen, group] of [["week","weeks"], ["month","months"], ["year"], ["team"]]) {
    for (const [key, doc] of Object.entries(other?.reportArchive?.[screen] ?? {})) {
      if (doc?.confirmed !== true || typeof doc.at !== "string" || typeof doc.html !== "string") continue;
      const local = archive?.[screen]?.[key];
      const newer = !local?.confirmed || doc.at > local.at;
      const head = newer ? doc : local;
      const { previous, ...current } = head;
      const versions = new Map();
      for (const d of [local, doc]) {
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
