// 세법 기준 한 번에 전부 확인(옛 프로그램 lawwatch.py 를 옮김).
// 기준 표(rules.ts)가 쓰는 모든 조문을 받아 ① 지난번 받은 글과 견줘 바뀌었는지, ② 조문 속 금액·비율에 지금 값이 그대로 있는지 본다.
// 바뀐 값을 스스로 쓰지 않는다: 「세법 기준」 화면에서 확인(또는 세무사 값 입력)해야 계산에 들어간다.
// 보내는 것은 법령 이름·조문 번호뿐(lawcheck.ts fetchArticle).
import { articleLabel, type ArticleRef, type ArticleResult } from "./lawcheck";
import { creditLaws, creditMiss, type CreditLaw } from "./creditlaw";
import { LATEST, RULE_KEYS, rule, ruleInText, ruleKind, ruleLabel, ruleRef, type Flags, type RuleKey } from "./rules";

// ───────────── 조문 속 숫자 읽기 ─────────────
const UNITS: [string, number][] = [["조", 1e12], ["억", 1e8], ["만", 1e4]];
/** '1천450' → 1450, '800' → 800, '3천' → 3000. 빈 글은 1(「천만」의 앞). */
function small(t: string): number {
  if (!t) return 1;
  let m = /^(\d*)천(\d*)$/.exec(t);
  if (m) return Number(m[1] || 1) * 1000 + Number(m[2] || 0);
  m = /^(\d*)백(\d*)$/.exec(t);
  if (m) return Number(m[1] || 1) * 100 + Number(m[2] || 0);
  return /^\d+$/.test(t) ? Number(t) : 0;
}
/** '1천450만원' '3천600만원' '2억원' '1,400만원' → 원. 못 읽으면 null. */
export function korAmount(text: string): number | null {
  let rest = text.replace(/[\s,]/g, "").replace("원", ""), total = 0;
  for (const [u, mul] of UNITS) {
    const i = rest.indexOf(u);
    if (i >= 0) { total += small(rest.slice(0, i)) * mul; rest = rest.slice(i + 1); }
  }
  if (rest) total += small(rest);
  return total || null;
}
const DEN: Record<string, number> = { "1천": 1000, "1만": 10000 };
/** 조문 글 → 금액(원)과 비율. '100분의 7', '1만분의 719', '10분의 1', '15퍼센트'. */
export function numbers(text: string): { won: number[]; ratio: number[] } {
  const won = new Set<number>(), ratio = new Set<number>();
  for (const m of text.match(/[\d,]*(?:\d+[조억만천백]|[조억만천백]\d)[\d조억만천백,]*원/g) ?? []) { const v = korAmount(m); if (v) won.add(v); }
  for (const m of text.matchAll(/(\d{1,3}(?:,\d{3})+)원/g)) won.add(Number(m[1]!.replace(/,/g, "")));
  for (const m of text.matchAll(/(1천|1만|\d[\d,]*)분의\s*(\d+(?:\.\d+)?)/g)) {
    const den = DEN[m[1]!] ?? Number(m[1]!.replace(/,/g, ""));
    if (den > 0) ratio.add(+(Number(m[2]) / den).toFixed(8));
  }
  for (const m of text.matchAll(/(\d+(?:\.\d+)?)\s*(?:퍼센트|%)/g)) ratio.add(+(Number(m[1]) / 100).toFixed(8));
  return { won: [...won].sort((a, b) => a - b), ratio: [...ratio].sort((a, b) => a - b) };
}
const near = (pool: number[], v: number, tol = 1e-6 * Math.max(1, Math.abs(v))) => pool.some((p) => Math.abs(p - v) < tol);

/** 지금 값이 조문 숫자에 있는가. 표·어림 비율은 보지 않는다(true). */
export function valueInText(key: RuleKey, value: unknown, nums: { won: number[]; ratio: number[] }, year: number): boolean {
  const kind = ruleKind(key);
  if (kind === "표" || !ruleInText(key)) return true;
  if (kind === "원") return near(nums.won, Number(value));
  if (kind === "구간") return (value as [number, number][]).every(([hi, r]) => near(nums.ratio, r) && (!Number.isFinite(hi) || near(nums.won, hi)));
  // 장기요양: 조문에는 소득 대비 요율(건강보험료율 × 이 비율)이 적힌다.
  if (key === "장기요양보험료비율") return near(nums.ratio, Number(value) * rule<number>("건강보험료율", year).value, 1e-6) || near(nums.ratio, Number(value));
  return near(nums.ratio, Number(value));
}

// ───────────── 지켜보는 조문 ─────────────
export interface Watch { tag: string; ref: ArticleRef; keys: RuleKey[]; credits: CreditLaw[] }
/** 기준 표와 감면·공제 후보가 쓰는 조문마다 한 줄(같은 조문을 쓰는 값은 묶음). year: 감면·공제 숫자를 고를 결산 해. */
export function watchList(year = LATEST): Watch[] {
  const by = new Map<string, Watch>();
  const at = (ref: ArticleRef) => { const tag = articleLabel(ref); return by.get(tag) ?? by.set(tag, { tag, ref, keys: [], credits: [] }).get(tag)!; };
  for (const k of RULE_KEYS) at(ruleRef(k)).keys.push(k);
  for (const c of creditLaws(year)) at(c.ref).credits.push(c);
  return [...by.values()];
}

export type WatchState = "같음" | "개정됨" | "처음 받음" | "실패";
/** 조문 하나의 기록. changedAt: 글이 바뀐 것을 처음 본 날. miss: 값이 조문에 안 보인 열쇠 → 처음 본 날. */
export interface WatchItem { hash: string; effective: string; checkedAt: string; changedAt?: string; miss: Record<string, string>; nums: string;
  /** 감면·공제 후보 id → 조문에 안 보인 값(글). 대조한 결산 해 cyear. 이 칸이 없으면 감면·공제 대조 전(옛 기록). */
  cmiss?: Record<string, string>; cyear?: number }
export interface WatchStore {
  /** 실패 없이 전부 받은 마지막 날(YYYYMMDD)과 그때 본 결산 해. */
  last?: string; lastYear?: number;
  lastTry?: { day: string; year: number; got: number; total: number; fails: string[] };
  items: Record<string, WatchItem>;
}
export interface WatchRow { tag: string; ref: ArticleRef; keys: RuleKey[]; state: WatchState; effective: string; note: string }

const short = (n: { won: number[]; ratio: number[] }) =>
  [...n.won.slice(0, 6).map((x) => `${x.toLocaleString("ko-KR")}원`), ...n.ratio.slice(0, 6).map((x) => `${+(x * 100).toFixed(4)}%`)].join(", ") || "없음";

/** 조문을 모두 받아 견준다. 실패가 하나라도 있으면 「받은 날」을 남기지 않아 다음에 다시 한다. */
export async function checkAll(
  year: number, today: string, prev: WatchStore | undefined, fetchOne: (ref: ArticleRef) => Promise<ArticleResult>,
  onStep: (done: number, total: number) => void = () => {},
): Promise<{ store: WatchStore; rows: WatchRow[] }> {
  const list = watchList(year), items = { ...(prev?.items ?? {}) }, rows: WatchRow[] = [];
  let done = 0;
  for (const w of list) {
    let r: ArticleResult;
    try { r = await fetchOne(w.ref); } catch (e) { r = { ok: false, reason: String((e as Error).message ?? e) }; }
    onStep(++done, list.length);
    if (!r.ok) { rows.push({ ...w, state: "실패", effective: "", note: r.reason }); continue; }
    const old = items[w.tag];
    const state: WatchState = !old ? "처음 받음" : old.hash === r.hash ? "같음" : "개정됨";
    const nums = numbers(r.text), miss: Record<string, string> = {};
    for (const k of w.keys) if (!valueInText(k, rule(k, year).value, nums, year)) miss[k] = old?.miss[k] ?? today;
    const names = Object.keys(miss).map((k) => ruleLabel(k as RuleKey));
    const cmiss: Record<string, string> = {};
    for (const c of w.credits) { const m = creditMiss(c, nums); if (m) { cmiss[c.id] = m; names.push(`${c.name}(${m})`); } }
    items[w.tag] = { hash: r.hash, effective: r.effective, checkedAt: today, miss, nums: short(nums), cmiss, cyear: year,
      ...(state === "개정됨" ? { changedAt: today } : old?.changedAt ? { changedAt: old.changedAt } : {}) };
    rows.push({ ...w, state, effective: r.effective,
      note: names.length ? `지금 값이 조문에 안 보임: ${names.join(", ")} · 조문 숫자 ${short(nums)}` : "지금 값이 조문에 있음" });
  }
  const fails = rows.filter((x) => x.state === "실패");
  const store: WatchStore = { ...(prev ?? {}), items,
    lastTry: { day: today, year, got: rows.length - fails.length, total: rows.length, fails: fails.map((x) => `${x.tag}: ${x.note}`.slice(0, 300)).slice(0, 20) } };
  if (rows.length && !fails.length) { store.last = today; store.lastYear = year; }
  return { store, rows };
}

/** 조문 기록 → 열쇠별 알림(rules.ts setRuleState 에 넣는다). year: 그 기록을 견준 결산 해. */
export function flagsOf(store: WatchStore | undefined, year: number): Flags {
  const out: Flags = {};
  if (!store) return out;
  for (const w of watchList()) {
    const it = store.items[w.tag];
    if (!it) continue;
    for (const k of w.keys) {
      if (it.miss[k]) out[k] = { year, since: it.miss[k]!, why: "지금 값이 조문에 안 보임" };
      else if (it.changedAt) out[k] = { year, since: it.changedAt, why: "조문이 바뀜" };
    }
  }
  return out;
}

/**
 * 스스로 확인할 때인가(하루에 한 번까지).
 * ① 1월·7월이고 이번 달에 아직 전부 받지 못했을 때 ② 결산 해의 값 가운데 「확인 필요」가 있는데 그 해로 전부 받은 적이 없을 때.
 */
export function watchDue(store: WatchStore | undefined, today: string, year: number, needs: boolean, creditMissing = false): boolean {
  if (store?.lastTry?.day === today) return false;
  if (creditMissing) return true; // ③ 감면·공제 후보의 조문을 아직 못 받았거나 다른 해 값으로 대조했을 때
  const month = today.slice(4, 6);
  if ((month === "01" || month === "07") && store?.last?.slice(0, 6) !== today.slice(0, 6)) return true;
  return needs && store?.lastYear !== year;
}
