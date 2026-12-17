// 한 번 정리(사용자 2026-12-01 「입력이 중복돼 보기 불편」): 새 흐름 전에 생긴 겹침·잃은 결과·잘못 넣은 근거를 찾아 보인다.
// 저절로 고치지 않는다. 고를 것이 있으면 본인이 고르고, 근거 칸 바로잡기처럼 답이 하나인 것만 단추 하나로.
import type { Entry, Evidence, Worklog } from "./model";
import { dupOf } from "./todos";

export type TidyKind = "겹침" | "잃은 결과" | "같은 날 같은 일" | "근거 칸" | "따로 떨어진 일";
export interface Tidy { id: string; kind: TidyKind; text: string; entries: Entry[]; todoId?: string }

export const isLink = (s: string) => /^(https?:\/\/|#)/i.test(s.trim()) || /^[a-z0-9-]+(\.[a-z0-9-]+)+\/\S*/i.test(s.trim());
/** 근거 주소 꼴: 주소(http·https)·사이트 안(#)은 그대로, 나머지는 https:// 를 붙인다. 근거 적기·바로잡기가 함께 쓴다. */
export const linkUrl = (s: string) => (/^(https?:\/\/|#)/i.test(s) ? s : `https://${s}`);
/** 근거 한 줄이 칸을 바꿔 넣었는지: 이름 칸에 주소, 주소 칸에 주소가 아닌 글. 바로잡은 값(없으면 null). */
export function fixEvidence(x: Evidence): Evidence | null {
  if (x.key || x.mail) return null;
  const l = x.label.trim(), u = x.url.trim();
  if (!u && isLink(l)) return { label: "링크", url: linkUrl(l) };
  if (u && !isLink(u)) return { label: l && l !== "링크" ? `${l}: ${u}` : u, url: "" };
  if (u && linkUrl(u) !== u) return { label: l || "링크", url: linkUrl(u) };
  return null;
}

export function tidyList(wl: Worklog): Tidy[] {
  const live = wl.entries.filter((e) => !e.deleted), out: Tidy[] = [];
  // 1) 할 일 완료로 생긴 일지와 따로 적은 일지가 같은 일(이미 있는 「하나로 합치기」).
  for (const t of wl.todos) if (!t.deleted) { const d = dupOf(wl, t); if (d.length) out.push({ id: `dup:${t.id}`, kind: "겹침", todoId: t.id, entries: d, text: `할 일 「${t.title}」 완료로 생긴 일지와 따로 적은 일지가 같은 일입니다.` }); }
  // 2) 지운 일지에만 있는 결과: 같은 사안·같은 할 일 줄기에 결과 없는 일지가 남아 있으면 옮길 곳으로 보인다.
  for (const x of wl.entries) {
    const r = x.detail?.result?.trim();
    if (!x.deleted || !r) continue;
    const linked = new Set(wl.todos.filter((t) => !t.deleted && (t.fromEntry === x.id || t.entryId === x.id)).flatMap((t) => [t.fromEntry, t.entryId]).filter(Boolean));
    const near = live.filter((e) => (x.caseId && e.caseId === x.caseId) || linked.has(e.id));
    if (!near.length || near.some((e) => e.detail?.result?.trim() === r)) continue;
    const to = near.filter((e) => !e.detail?.result?.trim());
    if (to.length) out.push({ id: `lost:${x.id}`, kind: "잃은 결과", entries: to, text: `지운 일지 「${x.text}」에 적은 결과 「${r}」가 남은 일지에는 없습니다.` });
  }
  // 3) 같은 날 같은 글로 두 번 적은 일지(할 일로 이어진 것은 빼고). 무엇을 지울지는 본인이 고른다.
  const seen = new Map<string, Entry[]>();
  for (const e of live) { const k = `${e.date}|${e.text.replace(/\s+/g, "")}`; seen.set(k, [...(seen.get(k) ?? []), e]); }
  for (const es of seen.values()) if (es.length > 1) out.push({ id: `same:${es.map((e) => e.id).join(",")}`, kind: "같은 날 같은 일", entries: es, text: `${es[0]!.date.slice(5).replace("-", "/")} 「${es[0]!.text}」를 ${es.length}번 적었습니다.` });
  // 4) 근거 칸을 바꿔 넣은 것.
  for (const e of live) if ((e.detail?.evidence ?? []).some((x) => fixEvidence(x))) out.push({ id: `ev:${e.id}`, kind: "근거 칸", entries: [e], text: `「${e.text}」 근거의 이름·주소 칸이 바뀌어 있습니다.` });
  // 5) 직접 더한 할 일로 생긴 일지가 사안 밖에 따로 있음: 이어진 사안을 본인이 고르게(글자로 짐작하지 않음).
  if (wl.cases.some((c) => !c.deleted && !c.endedOn))
    for (const t of wl.todos) {
      const e = t.entryId ? live.find((x) => x.id === t.entryId) : undefined;
      if (t.deleted || !e || t.fromEntry || t.fromRoutine || t.caseId || e.caseId || t.bound) continue;
      out.push({ id: `stray:${t.id}`, kind: "따로 떨어진 일", todoId: t.id, entries: [e], text: `할 일 「${t.title}」로 생긴 일지가 어느 사안에도 이어져 있지 않습니다. 이어진 사안이 있으면 선택하세요.` });
    }
  return out.filter((x) => !(wl.dismissed ?? []).includes(`tidy:${x.id}`));
}

/** 결과 옮기기: 지운 일지의 결과(결과·확인일·확인자)를 고른 일지에. */
export function moveResult(wl: Worklog, fromId: string, toId: string, now: string): Worklog {
  const x = wl.entries.find((e) => e.id === fromId)?.detail;
  if (!x?.result) return wl;
  return { ...wl, entries: wl.entries.map((e) => (e.id === toId ? { ...e, detail: { ...e.detail, result: x.result, ...(x.resultDate ? { resultDate: x.resultDate } : {}), ...(x.resultBy ? { resultBy: x.resultBy } : {}) }, updatedAt: now } : e)) };
}
/** 근거 칸 바로잡기. */
export function fixEntryEvidence(wl: Worklog, id: string, now: string): Worklog {
  return { ...wl, entries: wl.entries.map((e) => (e.id === id && e.detail?.evidence ? { ...e, detail: { ...e.detail, evidence: e.detail.evidence.map((x) => fixEvidence(x) ?? x) }, updatedAt: now } : e)) };
}
/** 따로 떨어진 일지를 사안에 잇기(할 일도 같이). */
export function joinCase(wl: Worklog, todoId: string, caseId: string, now: string): Worklog {
  const t = wl.todos.find((x) => x.id === todoId), c = wl.cases.find((x) => x.id === caseId);
  if (!t?.entryId || !c) return wl;
  return { ...wl, todos: wl.todos.map((x) => (x.id === todoId ? { ...x, caseId, updatedAt: now } : x)),
    entries: wl.entries.map((e) => (e.id === t.entryId ? { ...e, caseId, kind: e.kind && e.kind !== "정기" ? e.kind : c.kind ?? "이슈", updatedAt: now } : e)) };
}
