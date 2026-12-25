// 분야를 사이트가 정한다(사용자 2026-11-30 「분야를 사이트가 측정해서 정하게 해」). 외부 AI 없이 규칙으로만.
// 순서: 이은 사안의 분야 → 전에 고쳐 준 같은 표현 → 적은 글의 단어 → 근거 번호 종류 → 처리량 항목. 못 정하면 「분야 확인 필요」(기타로 넘기지 않음).
// 사용자가 고치면 그 표현(숫자·날짜를 뺀 글)을 기억해 다음에 같은 표현이 나오면 그 분야로 정한다.
import { mdSlash } from "../calc/util";
import type { Area, Detail, Entry, Qty, Worklog } from "./model";
import { AREAS, EVENT_AREA } from "./model";

export interface AreaGuess { area: Area | null; why: string }

/** 분야별 단어(많이 맞는 쪽, 같으면 앞 줄). 분개장 전표 갈래를 5개로 묶은 것(제안 문서). 앞 줄일수록 좁은 분야. */
const WORDS: [Area, string[]][] = [
  ["인사·급여·복리", ["4대보험", "사대보험", "급여", "연말정산", "퇴직", "상여", "보험료", "복리", "복지", "입사", "퇴사", "채용", "근태", "연차", "인사"]],
  ["세무·신고", ["원천세", "사업소득", "기타소득", "부가세", "법인세", "지방세", "세법", "세무", "세금", "신고"]],
  ["구매·조달", ["구매조달", "조달", "구매", "구입", "주문", "발주", "납품", "비품", "소모품", "총무", "임대", "임차", "차량", "사무실", "계약서", "자산"]],   // 「법인카드로 ○○ 구매」는 여기(같은 수면 앞 줄), 카드 정산만은 회계·증빙
  ["자금·지급", ["대량이체", "카드대금", "지급요청", "자금계획", "이체", "지급", "출금", "입금", "송금", "잔액", "정기예금", "예금", "적금", "대출", "차입", "이자", "지원금", "환전", "계좌", "자금", "출납", "미수", "회수"]],
  ["회계·증빙", ["법인카드", "카드", "전표", "분개", "장부", "마감", "결산", "계산서", "매입", "매출", "선급금", "경비", "영수증", "증빙", "계정", "감사", "자료 수집", "정산", "비용"]],
  ["경영 보고·분석", ["프로젝트", "수익률", "손익", "견적", "예산", "원가", "실적", "분석", "대표 보고", "경영관리", "의사결정", "보고서", "보고", "결재", "대표"]],
  ["내부통제·개선", ["내부통제", "통제", "절차", "프로세스", "규정", "매뉴얼", "중복", "점검", "개선", "자동화"]],
];
/** 근거 번호 종류 → 분야. */
const BY_KEY: Record<string, Area> = { 지급요청: "자금·지급", 전표: "회계·증빙", 프로젝트: "경영 보고·분석", "세금 신고": "세무·신고" };

/** 점검 줄 열쇠 → 업무일지 분야(점검 줄을 할 일로 올릴 때). 분야 판단은 이 파일에서만 한다. */
export function checkArea(key: string): Area {
  return /^(notplan|apnoplan|pastreq|noactual|stale|vouchers|planPairs)/.test(key) ? "자금·지급" : /^(noproj|nodept|unplanned|dup)/.test(key) ? "회계·증빙" : "기타";
}
/** 기억용 표현: 숫자·날짜·기호를 빼고 띄어쓰기 하나로. */
export const phraseKey = (text: string) => text.replace(/[0-9０-９]+/g, " ").replace(/[^\p{L}\s]/gu, " ").replace(/\s+/g, " ").trim();

export function guessArea(e: { text: string; qty?: Qty[]; detail?: Detail; caseId?: string | null }, wl: Pick<Worklog, "cases" | "areaLearn">): AreaGuess {
  const c = e.caseId ? wl.cases.find((x) => x.id === e.caseId && !x.deleted) : null;
  if (c) return { area: c.area, why: `사안 「${c.title}」의 분야` };
  const key = phraseKey(e.text), learn = wl.areaLearn ?? {};
  if (key && learn[key]) return { area: learn[key]!.area, why: "전에 고친 같은 표현" };
  // 전에 고친 표현이 이 글 안에 들어 있으면(긴 것 먼저).
  const sub = Object.keys(learn).filter((k) => k.length >= 4 && key.includes(k)).sort((a, b) => b.length - a.length)[0];
  if (sub) return { area: learn[sub]!.area, why: `전에 고친 표현 「${sub}」` };
  const fromWords = (t: string) => {
    let best: { area: Area; hits: string[] } | null = null;
    for (const [area, ws] of WORDS) {
      let rest = t; const hits: string[] = [];
      for (const w of ws) if (rest.includes(w)) { hits.push(w); rest = rest.split(w).join(" "); }   // 「대량이체」를 「이체」로 두 번 세지 않게
      if (hits.length && (!best || hits.length > best.hits.length)) best = { area, hits };
    }
    return best;
  };
  const w = fromWords(e.text);
  if (w) return { area: w.area, why: `「${w.hits.join("」·「")}」 단어` };
  const k = (e.detail?.evidence ?? []).map((x) => x.key?.kind).find((x) => x && BY_KEY[x]);
  if (k) return { area: BY_KEY[k]!, why: `근거 「${k} 번호」` };
  const q = fromWords((e.qty ?? []).map((x) => x.item).join(" "));
  if (q) return { area: q.area, why: `처리량 항목 「${q.hits.join("」·「")}」` };
  return { area: null, why: "맞는 단어 없음" };
}

/** 일지 하나의 분야를 사이트가 정한다. 못 정하면 임시로 기타 + 「분야 확인 필요」. */
export function autoArea(wl: Worklog, entryId: string): Worklog {
  return { ...wl, entries: wl.entries.map((e) => {
    if (e.id !== entryId) return e;
    const g = guessArea(e, wl), { areaWhy: _w, areaCheck: _c, ...rest } = e;
    return g.area ? { ...rest, area: g.area, areaWhy: g.why } : { ...rest, area: "기타" as Area, areaCheck: true as const };
  }) };
}
/** 고친 분야를 기억한다(같은 표현이 다시 나오면 그 분야). */
export function learnArea(wl: Worklog, text: string, area: Area, now: string): Worklog {
  const key = phraseKey(text);
  if (!key || wl.areaLearn?.[key]?.area === area) return wl;
  return { ...wl, areaLearn: { ...(wl.areaLearn ?? {}), [key]: { area, at: now } } };
}

/** 규칙으로 못 정한 기록의 추천(최대 2개, 사용자 2026-11-30 「판단할 수 없는 기록은 추천」). 근거: 비슷한 지난 기록, 같은 시각(앞뒤 2시간)의 사이트 기록. */
export function suggestAreas(e: { id?: string; text: string; date: string; createdAt?: string }, wl: Pick<Worklog, "entries" | "events">): AreaGuess[] {
  const toks = (t: string) => new Set(phraseKey(t).split(" ").filter((x) => x.length >= 2));
  const mine = toks(e.text);
  const score = new Map<Area, { s: number; best: number; why: string }>();
  // 분야별 점수는 더하고, 근거는 가장 많이 닮은 한 건을 보인다.
  const bump = (area: Area, s: number, why: string) => { const c = score.get(area) ?? { s: 0, best: 0, why }; c.s += s; if (s > c.best) { c.best = s; c.why = why; } score.set(area, c); };
  if (mine.size) for (const x of wl.entries) {
    if (x.deleted || x.id === e.id || x.areaCheck) continue;
    const o = toks(x.text), common = [...mine].filter((w) => o.has(w));
    if (!common.length) continue;
    const s = common.length / new Set([...mine, ...o]).size;
    bump(x.area, s, `비슷한 기록 「${x.text.trim().slice(0, 30)}」(${mdSlash(x.date)})`);
  }
  if (e.createdAt) {
    const at = Date.parse(e.createdAt);
    for (const ev of wl.events ?? []) if (ev.date === e.date && Math.abs(Date.parse(ev.at) - at) <= 2 * 3600_000) bump(EVENT_AREA[ev.type], 0.5, `같은 시각 사이트 기록 「${ev.label.slice(0, 30)}」`);
  }
  return [...score.entries()].sort((a, b) => b[1].s - a[1].s).slice(0, 2).map(([area, x]) => ({ area, why: x.why }));
}

// ───────── 예전 분야 → 새 분야(사용자 채택 2026-11-30, 2026-12-01 8개로) ─────────
/** 이름만 바뀐 분야. */
const RENAMED: Record<string, Area> = {
  "예산·실적": "경영 보고·분석", "경영진 보고·의사결정 지원": "경영 보고·분석", "내부통제·프로세스 개선": "내부통제·개선",
  // 2026-12-01 분야 8개로
  "회계·마감": "회계·증빙", "자금·출납": "자금·지급", "프로젝트·경영 보고": "경영 보고·분석",
  "총무·구매": "구매·조달",   // 2026-12-01 사용자: 법인카드로 사는 프로젝트 물품이 대부분이라 전문 용어로
};
/** 둘 이상으로 갈린 분야: 단어로 다시 정할 때 고를 수 있는 분야와, 못 정할 때 갈 곳(null = 분야 확인 필요). */
const SPLIT: Record<string, { to: Area[]; fallback: Area | null }> = {
  "비용·정산": { to: ["회계·증빙", "자금·지급", "세무·신고", "인사·급여·복리"], fallback: "회계·증빙" },
  "세무·급여": { to: ["세무·신고", "인사·급여·복리"], fallback: null },   // 2026-12-01: 세금 신고와 급여·복리로 갈림, 못 정하면 확인 필요
};
const NONE: Pick<Worklog, "cases" | "areaLearn"> = { cases: [], areaLearn: {} };
const isArea = (x: string): x is Area => (AREAS as readonly string[]).includes(x);
/** 예전 분야 하나를 옮긴다. check = 못 정해 「분야 확인 필요」. */
function moveArea(old: string, x: { text: string; qty?: Qty[]; detail?: Detail }): { area: Area; why?: string; check?: true } {
  if (RENAMED[old]) return { area: RENAMED[old]! };
  const sp = SPLIT[old];
  if (!sp) return isArea(old) ? { area: old } : { area: "기타", check: true };
  const g = guessArea(x, NONE);
  if (g.area && sp.to.includes(g.area)) return { area: g.area, why: `분야 목록 바뀜(예전 「${old}」) · ${g.why}` };
  return sp.fallback ? { area: sp.fallback, why: `분야 목록 바뀜(예전 「${old}」)` } : { area: "기타", check: true };
}
/** 불러온 일지의 예전 분야 이름을 새 목록으로 옮긴다(확정 보고서는 그대로). 바뀐 것이 없으면 같은 것을 돌려준다. */
export function migrateAreas(wl: Worklog): Worklog {
  const old = (a: string | undefined) => a != null && !isArea(a);
  const autoCheck = (e: Entry) => e.areaCheck && e.area === "기타";
  if (!wl.entries.some((e) => old(e.area)) && !wl.cases.some((c) => old(c.area)) && !wl.todos.some((t) => old(t.area))
    && !(wl.routines ?? []).some((r) => old(r.area)) && !Object.values(wl.areaLearn ?? {}).some((x) => old(x.area))) return wl;
  const cases = wl.cases.map((c) => (old(c.area) ? { ...c, area: moveArea(c.area, { text: c.title }).area } : c));
  const entries = wl.entries.map((e) => {
    if (!old(e.area) || autoCheck(e)) return e;
    const m = moveArea(e.area, e);
    const { areaWhy: _w, areaCheck: _c, ...rest } = e;
    return { ...rest, area: m.area, ...(m.check ? { areaCheck: true as const } : m.why ? { areaWhy: m.why } : e.areaWhy ? { areaWhy: e.areaWhy } : {}) };
  });
  const todos = wl.todos.map((t) => (old(t.area) ? { ...t, area: moveArea(t.area!, { text: t.title }).area } : t));
  const routines = wl.routines?.map((r) => (old(r.area) ? { ...r, area: moveArea(r.area!, { text: r.title }).area } : r));
  const areaLearn: NonNullable<Worklog["areaLearn"]> = {};
  for (const [k, v] of Object.entries(wl.areaLearn ?? {})) {
    if (!old(v.area)) { areaLearn[k] = v; continue; }
    const m = moveArea(v.area, { text: k });
    if (!m.check) areaLearn[k] = { ...v, area: m.area };   // 못 정한 표현은 잊는다(틀린 기억으로 정하지 않게)
  }
  return { ...wl, cases, entries, todos, ...(routines ? { routines } : {}), ...(wl.areaLearn ? { areaLearn } : {}) };
}
