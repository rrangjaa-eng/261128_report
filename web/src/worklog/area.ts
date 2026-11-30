// 분야를 사이트가 정한다(사용자 2026-11-30 「분야를 사이트가 측정해서 정하게 해」). 외부 AI 없이 규칙으로만.
// 순서: 이은 사안의 분야 → 전에 고쳐 준 같은 표현 → 적은 글의 단어 → 근거 번호 종류 → 처리량 항목. 못 정하면 「분야 확인 필요」(기타로 넘기지 않음).
// 사용자가 고치면 그 표현(숫자·날짜를 뺀 글)을 기억해 다음에 같은 표현이 나오면 그 분야로 정한다.
import type { Area, Detail, Qty, Worklog } from "./model";
import { EVENT_AREA } from "./model";

export interface AreaGuess { area: Area | null; why: string }

/** 분야별 단어(많이 맞는 쪽, 같으면 앞 줄). */
const WORDS: [Area, string[]][] = [
  ["자금·출납", ["대량이체", "이체", "자금계획", "자금", "잔액", "입금", "출금", "출납", "예금", "계좌", "송금", "지급일", "대출", "환전"]],
  ["회계·마감", ["전표", "분개", "장부", "마감", "결산", "부가세", "원천세", "법인세", "세금계산서", "연말정산", "신고", "계정", "증빙", "자료 수집", "감사"]],
  ["비용·정산", ["법인카드", "카드", "경비", "정산", "지급요청", "비용", "영수증", "출장비", "급여", "사업소득", "기타소득"]],
  ["예산·실적", ["예산", "실적", "수익률", "견적", "원가", "프로젝트", "손익", "계획 대비"]],
  ["경영진 보고·의사결정 지원", ["대표 보고", "경영관리", "의사결정", "보고서", "보고", "결재", "대표"]],
  ["내부통제·프로세스 개선", ["내부통제", "통제", "절차", "프로세스", "규정", "매뉴얼", "중복", "점검", "개선"]],
];
/** 근거 번호 종류 → 분야. */
const BY_KEY: Record<string, Area> = { 지급요청: "비용·정산", 전표: "회계·마감", 프로젝트: "예산·실적", "세금 신고": "회계·마감" };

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
    bump(x.area, s, `비슷한 기록 「${x.text.trim().slice(0, 30)}」(${+x.date.slice(5, 7)}/${+x.date.slice(8, 10)})`);
  }
  if (e.createdAt) {
    const at = Date.parse(e.createdAt);
    for (const ev of wl.events ?? []) if (ev.date === e.date && Math.abs(Date.parse(ev.at) - at) <= 2 * 3600_000) bump(EVENT_AREA[ev.type], 0.5, `같은 시각 사이트 기록 「${ev.label.slice(0, 30)}」`);
  }
  return [...score.entries()].sort((a, b) => b[1].s - a[1].s).slice(0, 2).map(([area, x]) => ({ area, why: x.why }));
}
