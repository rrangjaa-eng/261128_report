// 업무일지 「관련 프로젝트」 고르기(사용자 2026-12-04 「프로젝트를 찾는 방식이 불편」).
// 한 칸에 치면 바로 아래에 맞는 프로젝트가 뜨고, 눌러 고른다. 고르지 않은 글자는 저장하지 않는다(찾기만 해도 엉뚱한 프로젝트가 저장되던 것 막음).
// 목록에는 팀장 승인 전 프로젝트도 둔다(사용자 2026-12-04).
export interface PickProject { id: string; name: string; client: string; team: string }

/** 저장할 프로젝트 번호: 고른 것. 글자를 쳤지만 고르지 않았으면 전 것을 지키고, 칸을 비웠을 때만 지운다. */
export const projectValue = (picked: string, typed: string, was: string): string => picked.trim() || (typed.trim() ? was : "");

const norm = (s: string) => s.toLowerCase();

/** 번호·이름·거래처·팀에서 찾는다. 띄어 쓴 말은 모두 들어 있어야 한다. 번호가 친 말로 시작하면 먼저, 나머지는 받은 순서(최근 번호 먼저). */
export function findProjects<P extends PickProject>(ps: P[], q: string, limit = Infinity): P[] {
  const words = norm(q).split(/\s+/).filter(Boolean);
  if (!words.length) return ps.slice(0, limit);
  const hit = ps.filter((p) => { const hay = norm(`${p.id} ${p.name} ${p.client} ${p.team}`); return words.every((w) => hay.includes(w)); });
  const head = hit.filter((p) => norm(p.id).startsWith(words[0]));
  return [...head, ...hit.filter((p) => !head.includes(p))].slice(0, limit);
}

/** 최근 일지에 적은 프로젝트(날짜 늦은 것 먼저, 한 번씩). 지금 목록에 없는 번호도 번호만으로 남긴다. */
export function recentProjects(entries: { date: string; project?: string; createdAt?: string }[], ps: PickProject[], limit = 5): PickProject[] {
  const seen = new Set<string>(), out: PickProject[] = [];
  const sorted = entries.filter((e) => e.project).sort((a, b) => (a.date === b.date ? ((a.createdAt ?? "") < (b.createdAt ?? "") ? 1 : -1) : a.date < b.date ? 1 : -1));
  for (const e of sorted) {
    if (seen.has(e.project!)) continue;
    seen.add(e.project!);
    out.push(ps.find((p) => p.id === e.project) ?? { id: e.project!, name: "", client: "", team: "" });
    if (out.length >= limit) break;
  }
  return out;
}
