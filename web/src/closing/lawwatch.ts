// 세법 기준 한 번에 전부 확인(옛 프로그램 lawwatch.py 를 옮김).
// 기준 표(rules.ts)가 쓰는 모든 조문을 받아 ① 지난번 받은 글과 견줘 바뀌었는지, ② 조문 속 금액·비율에 지금 값이 그대로 있는지 본다.
// 바뀐 값을 스스로 쓰지 않는다: 「세법 기준」 화면에서 확인(또는 세무사 값 입력)해야 계산에 들어간다.
// 보내는 것은 법령 이름·조문 번호뿐(lawcheck.ts fetchArticle).
import { articleLabel, type ArticleRef, type ArticleResult, type DelegatedResult } from "./lawcheck";
import { creditLaws, creditMiss, creditWhere, itemsFor, type CreditLaw } from "./creditlaw";
export { itemsFor };
import { tableNumbers } from "./tablelaw";
import { LATEST, RULE_KEYS, rule, ruleAfter, ruleInText, ruleKind, ruleLabel, ruleRef, type Flags, type Proofs, type RuleKey } from "./rules";
import { cnt, parseAmount, pctT, wonT } from "../calc/money";

// ───────────── 조문 속 숫자 읽기 ─────────────
const UNITS: [string, number][] = [["조", 1e12], ["억", 1e8], ["만", 1e4]];
/** '1천450' → 1450, '2천5백' → 2500, '800' → 800, '3천' → 3000. 빈 글은 1(「천만」의 앞). */
function small(t: string): number {
  if (!t) return 1;
  const m = /^(?:(\d*(?:\.\d+)?)천)?(?:(\d*(?:\.\d+)?)백)?(?:(\d*(?:\.\d+)?)십)?(\d+(?:\.\d+)?)?$/.exec(t);
  return m ? [1000, 100, 10].reduce((n, mul, i) => n + (m[i + 1] === undefined ? 0 : Number(m[i + 1] || 1) * mul), Number(m[4] ?? 0)) : 0;
}
/** '1천450만원' '3천600만원' '2억원' '1,400만원' '1.5억 원' → 원. 못 읽으면 null. */
export function korAmount(text: string): number | null {
  let rest = text.replace(/[\s,]/g, "").replace("원", ""), total = 0;
  for (const [u, mul] of UNITS) {
    const i = rest.indexOf(u);
    if (i >= 0) { total += small(rest.slice(0, i)) * mul; rest = rest.slice(i + 1); }
  }
  if (rest) total += small(rest);
  return Math.round(total) || null;
}
/** 조문 글의 적용기한(「2027년 12월 31일 이전에 끝나는 과세연도까지」·「…31일이 속하는 과세연도까지」) 가운데 가장 늦은 해. 없으면 null. */
export function sunsetYear(text: string): number | null {
  const ys = [...text.matchAll(/(\d{4})년\s*12월\s*31일(?:이\s*속하는|\s*이전에\s*끝나는)\s*과세연도/g)].map((m) => Number(m[1]));
  return ys.length ? Math.max(...ys) : null;
}
/** 조문 글의 「YYYY년 12월 31일까지」·「…이전에 창업한」 기한 가운데 가장 늦은 해(괄호 안에 다른 기한이 있으면 그것까지). 없으면 null. */
export function lastDayYear(text: string): number | null {
  const ys = [...text.matchAll(/(\d{4})년\s*12월\s*31일\s*(?:\([^()]*\)\s*)?(?:까지|이전)/g)].flatMap((m) => [...m[0].matchAll(/(\d{4})년\s*12월\s*31일/g)].map((x) => Number(x[1])));
  return ys.length ? Math.max(...ys) : null;
}
const DEN: Record<string, number> = { "1천": 1000, "1만": 10000 };
/** 조문 글 → 금액(원)과 비율. '100분의 7', '1만분의 719', '10분의 1', '15퍼센트'. */
export function numbers(text: string): { won: number[]; ratio: number[] } {
  const won = new Set<number>(), ratio = new Set<number>();
  for (const m of text.match(/[\d,]*(?:\d+[조억만천백]|[조억만천백]\d)[\d조억만천백,]*원/g) ?? []) { const v = korAmount(m); if (v) won.add(v); }
  for (const m of text.matchAll(/(\d{1,3}(?:,\d{3})+)원/g)) { const v = parseAmount(m[1]); if (v !== null) won.add(v); }
  for (const m of text.matchAll(/(1천|1만|\d[\d,]*)분의\s*(\d+(?:\.\d+)?)/g)) {
    const den = DEN[m[1]!] ?? parseAmount(m[1]);
    if (den !== null && den > 0) ratio.add(+(Number(m[2]) / den).toFixed(8));
  }
  for (const m of text.matchAll(/(\d+(?:\.\d+)?)\s*(?:퍼센트|%)/g)) ratio.add(+(Number(m[1]) / 100).toFixed(8));
  return { won: [...won].sort((a, b) => a - b), ratio: [...ratio].sort((a, b) => a - b) };
}
/** 값 하나를 견줄 숫자. 조문에 비율이 여럿인 값(rules.ts after)은 그 말 바로 뒤 첫 비율만 남긴다. */
export function numbersFor(key: RuleKey, text: string): { won: number[]; ratio: number[] } {
  const after = ruleAfter(key);
  if (!after) return numbers(text);
  const re = new RegExp(after.split(" ").join("\\s*") + "([^.]{0,40})", "g"), ratio: number[] = [];
  for (const m of text.matchAll(re)) { const first = /(?:1천|1만|\d[\d,]*)분의\s*\d+(?:\.\d+)?|\d+(?:\.\d+)?\s*(?:퍼센트|%)/.exec(m[1]!); if (first) ratio.push(...numbers(first[0]).ratio); }
  return { won: [], ratio };
}
const near = (pool: number[], v: number, tol = 1e-6 * Math.max(1, Math.abs(v))) => pool.some((p) => Math.abs(p - v) < tol);

/** 지방소득세 비율 키 → 그 비율을 곱하는 국세 세율 구간 키. */
const LOCAL_BASE: Partial<Record<RuleKey, RuleKey>> = { 지방소득세비율: "법인세율", 개인지방소득세비율: "소득세율" };
/** 지금 값이 조문 숫자에 있는가. 표·어림 비율은 보지 않는다(true). */
export function valueInText(key: RuleKey, value: unknown, nums: { won: number[]; ratio: number[] }, year: number, strict = false): boolean {
  const kind = ruleKind(key);
  // 지방소득세: 조문에는 세율 구간(1%·2%·…)이 적힌다 → 그해 법인세율(개인은 소득세율) × 이 비율이 모두 있으면 확인됨.
  const base = LOCAL_BASE[key];
  if (strict && base) return rule<[number, number][]>(base, year).value.every(([, r]) => near(nums.ratio, r * Number(value), 1e-6));
  if (kind === "표" || !ruleInText(key)) return !strict;
  if (kind === "원") return near(nums.won, Number(value));
  if (kind === "구간") return (value as [number, number][]).every(([hi, r]) => near(nums.ratio, r) && (!Number.isFinite(hi) || near(nums.won, hi)));
  // 장기요양: 조문에는 소득 대비 요율(건강보험료율 × 이 비율)이 적힌다.
  if (key === "장기요양보험료비율") return near(nums.ratio, Number(value) * rule<number>("건강보험료율", year).value, 1e-6) || near(nums.ratio, Number(value));
  return near(nums.ratio, Number(value));
}

/** 조문 숫자로 확인할 수 있는 값인가(표·어림 비율은 아님. 법인지방소득세 비율은 세율 구간으로 확인). */
export const provable = (key: RuleKey) => ruleKind(key) !== "표" && (ruleInText(key) || key in LOCAL_BASE);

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
  /** 함께 받은 시행령·시행규칙 조문(이름)과 그 글의 해시. deleg 가 없으면 시행령 대조 전(옛 기록). */
  deleg?: string[]; dhash?: string;
  /** 지금 값을 찾은 곳: 기준 열쇠 → 「조세특례제한법 시행령 제26조의8」 같은 글. 감면·공제는 cwhere(후보 id → 「값: 곳; …」). */
  where?: Record<string, string>; cwhere?: Record<string, string>;
  /** 감면·공제 후보 id → 조문에 안 보인 값(글). 대조한 결산 해 cyear. 이 칸이 없으면 감면·공제 대조 전(옛 기록). */
  cmiss?: Record<string, string>; cyear?: number;
  /** 적용기한: 법률 조문 글의 「YYYY년 12월 31일 이전에 끝나는 과세연도까지」 가운데 가장 늦은 해. 글에 없으면 없음. */
  until?: number;
  /** 「…12월 31일까지 지급」·「…이전에 창업」처럼 과세연도로 적지 않은 기한 가운데 가장 늦은 해. */
  lastDay?: number;
  /** 계산표(tablelaw.ts) 열쇠 → 조문에 안 보인 표의 숫자(글). 이 칸이 없으면 표 대조 전(옛 기록). */
  tmiss?: Record<string, string> }
export interface WatchStore {
  /** 실패 없이 전부 받은 마지막 날(YYYYMMDD)과 그때 본 결산 해(lastYears: 함께 대조한 해 모두). */
  last?: string; lastYear?: number; lastYears?: number[];
  lastTry?: { day: string; year: number; got: number; total: number; fails: string[] };
  /** 가장 최근에 대조한 결산 해의 기록(옛 기록과 같은 모양). */
  items: Record<string, WatchItem>;
  /** 결산 해 → 그해 값으로 대조한 기록(연도 넘어갈 때 점검 17: 1월에 새해로 대조해도 작년 기록이 남게). 최근 세 해만. */
  byYear?: Record<string, Record<string, WatchItem>>;
}
const KEEP_YEARS = 3;
/** 기록에 든 결산 해(해별 기록 + 맨 위 기록의 해). */
export function storeYears(store: WatchStore | undefined): number[] {
  if (!store) return [];
  const ys = new Set(Object.keys(store.byYear ?? {}).map(Number));
  if (store.lastTry?.year) ys.add(store.lastTry.year);
  return [...ys].sort((a, b) => a - b);
}
export interface WatchRow { tag: string; ref: ArticleRef; keys: RuleKey[]; state: WatchState; effective: string; note: string }

const short = (n: { won: number[]; ratio: number[] }) =>
  [...n.won.slice(0, 6).map((x) => `${wonT(x)}`), ...n.ratio.slice(0, 6).map((x) => `${pctT(x, 4)}`)].join(", ") || "없음";

/** 조문 하나와 그 조문을 부르는 시행령·시행규칙 조문들. */
export interface Source { label: string; text: string }
const NO_DELEG = async (): Promise<DelegatedResult> => ({ ok: true, items: [], none: [], cut: false, hash: "" });

/** 기준 값이 어느 조문에 있는가: 혼자서 값을 다 가진 조문들, 없으면 값 조각이 하나라도 있는 조문들. */
function ruleWhere(key: RuleKey, value: unknown, srcs: Source[], year: number): string {
  if (!provable(key)) return "";
  const each = srcs.filter((s) => valueInText(key, value, numbersFor(key, s.text), year, true));
  if (each.length) return each.map((s) => s.label).join(", ");
  // 값이 여러 조문에 나뉘어 있으면(구간 상한은 법률, 세율은 시행령 등) 합쳐서 다 있을 때 조각이 있는 조문들.
  if (!valueInText(key, value, numbersFor(key, srcs.map((s) => s.text).join("\n")), year, true)) return "";
  const kind = ruleKind(key), v = value as [number, number][];
  const won = kind === "원" ? [Number(value)] : kind === "구간" ? v.map(([hi]) => hi).filter(Number.isFinite) : [];
  const ratio = kind === "비율" ? [Number(value)] : kind === "구간" ? v.map(([, r]) => r) : [];
  return srcs.filter((s) => { const n = numbers(s.text); return won.some((x) => near(n.won, x)) || ratio.some((x) => near(n.ratio, x)); }).map((s) => s.label).join(", ");
}

/** 조문을 모두 받아 견준다(법률 조문과 그 조문을 부르는 시행령·시행규칙까지). 실패가 하나라도 있으면 「받은 날」을 남기지 않아 다음에 다시 한다.
 *  year: 결산 해, 또는 여러 해(1~5월엔 작년·올해, calc/viewyear.ts closingYears). 조문은 한 번만 받고 해마다 그해 값으로 견준다.
 *  여러 해면 첫 해가 화면에 보이는 해(rows·lastTry·맨 위 기록). */
export async function checkAll(
  year: number | number[], today: string, prev: WatchStore | undefined, fetchOne: (ref: ArticleRef) => Promise<ArticleResult>,
  onStep: (done: number, total: number) => void = () => {},
  fetchDeleg: (ref: ArticleRef) => Promise<DelegatedResult> = NO_DELEG,
): Promise<{ store: WatchStore; rows: WatchRow[] }> {
  const years = [...new Set(Array.isArray(year) ? year : [year])];
  const main = years[0]!;
  const lists = new Map(years.map((y) => [y, watchList(y)]));
  // 해별 기록: 옛 기록(해별 칸 없음)은 그 해(lastTry.year 또는 줄의 cyear)의 기록으로 옮긴다.
  const byYear: Record<string, Record<string, WatchItem>> = { ...(prev?.byYear ?? {}) };
  if (prev && !prev.byYear && Object.keys(prev.items).length) {
    const y = prev.lastTry?.year ?? Object.values(prev.items).find((x) => x.cyear)?.cyear;
    if (y) byYear[String(y)] = prev.items;
  }
  const out = new Map(years.map((y) => [y, { ...(byYear[String(y)] ?? {}) }]));
  const latest = prev?.items ?? {};   // 글이 바뀌었는지는 가장 최근에 받은 글과 견준다
  const rows: WatchRow[] = [];
  let done = 0;
  const list = lists.get(main)!;
  for (const w of list) {
    let r: ArticleResult, d: DelegatedResult;
    try { r = await fetchOne(w.ref); } catch (e) { r = { ok: false, reason: String((e as Error).message ?? e) }; }
    try { d = r.ok ? await fetchDeleg(w.ref) : { ok: false, reason: "" }; } catch (e) { d = { ok: false, reason: String((e as Error).message ?? e) }; }
    onStep(++done, list.length);
    if (!r.ok) { rows.push({ ...w, state: "실패", effective: "", note: r.reason }); continue; }
    if (!d.ok) { rows.push({ ...w, state: "실패", effective: "", note: `시행령·시행규칙을 받지 못함: ${d.reason}` }); continue; }
    const last = latest[w.tag];
    // 시행령·시행규칙 글은 지난번에도 받았을 때만 견준다(옛 기록엔 없어 처음엔 「바뀜」이 아님).
    const changed = !!last && (last.hash !== r.hash || (last.dhash !== undefined && last.dhash !== d.hash));
    const state: WatchState = !last ? "처음 받음" : changed ? "개정됨" : "같음";
    const srcs: Source[] = [{ label: w.tag, text: r.text }, ...d.items.map((a) => ({ label: `${a.law} ${a.title}`, text: a.text }))];
    const allText = srcs.map((x) => x.text).join("\n"), nums = numbers(allText), each = srcs.map((x) => ({ label: x.label, nums: numbers(x.text) }));
    const deleg = d.items.map((a) => `${a.law} ${a.title}`);
    const until = sunsetYear(r.text), lastDay = lastDayYear(r.text), textYear = Number(r.effective.slice(0, 4));
    const seen = (k: RuleKey, v: unknown, y: number) => valueInText(k, v, ruleAfter(k) ? numbersFor(k, allText) : nums, y);
    // 새해 조문으로 앞 해 결산을 함께 볼 때: 그 조문에 새해 값이 있으면 앞 해 값이 없는 것이 맞다(지난번 확인한 것을 그대로 둔다).
    const newer = (k: RuleKey, y: number) => textYear > y && seen(k, rule(k, textYear).value, textYear);
    let mainNames: string[] = [];
    for (const y of years) {
      const wy = lists.get(y)!.find((x) => x.tag === w.tag) ?? w;
      const items = out.get(y)!, old = items[w.tag];
      const miss: Record<string, string> = {}, where: Record<string, string> = {}, tmiss: Record<string, string> = {};
      for (const k of wy.keys) {
        const t = tableNumbers(k, y);
        if (t) { // 계산표: 표가 쓰는 숫자가 모두 조문에 있어야 한다.
          const m = creditMiss(t, nums);
          if (m) { miss[k] = old?.miss[k] ?? today; tmiss[k] = m; } else { const at = each.filter((x) => t.won.some((v) => near(x.nums.won, v)) || t.ratio.some((v) => near(x.nums.ratio, v))).map((x) => x.label).join(", "); if (at) where[k] = at; }
          continue;
        }
        const v = rule(k, y).value;
        if (!seen(k, v, y)) {
          if (!newer(k, y)) miss[k] = old?.miss[k] ?? today;
          else if (old?.where?.[k]) where[k] = old.where[k]!;
        }
        else { const at = ruleWhere(k, v, srcs, y); if (at) where[k] = at; }
      }
      const names = Object.keys(miss).map((k) => `${ruleLabel(k as RuleKey)}${tmiss[k] ? `(${tmiss[k]})` : ""}`);
      const cmiss: Record<string, string> = {}, cwhere: Record<string, string> = {};
      for (const c of wy.credits) {
        const m = creditMiss(c, nums);
        if (m) { cmiss[c.id] = m; names.push(`${c.name}(${m})`); }
        const at = creditWhere(c, each);
        if (at) cwhere[c.id] = at;
      }
      const changedAt = state === "개정됨" ? today : last?.changedAt ?? old?.changedAt;
      items[w.tag] = { hash: r.hash, effective: r.effective, checkedAt: today, miss, nums: short(nums), cmiss, cyear: y, deleg, dhash: d.hash, where, cwhere, tmiss,
        ...(until ? { until } : {}), ...(lastDay ? { lastDay } : {}), ...(changedAt ? { changedAt } : {}) };
      if (y === main) mainNames = names;
    }
    const also = deleg.length ? ` · 함께 본 조문: ${deleg.slice(0, 8).join(", ")}${deleg.length > 8 ? ` 외 ${cnt(deleg.length - 8)}개` : ""}${d.cut ? "(너무 많아 앞 40개만)" : ""}` : " · 이 조문을 부르는 시행령·시행규칙 조문 없음";
    rows.push({ ...w, state, effective: r.effective,
      note: (mainNames.length ? `지금 값이 조문(시행령·시행규칙 포함)에 안 보임: ${mainNames.join(", ")} · 조문 숫자 ${short(nums)}` : "지금 값이 조문에 있음") + also });
  }
  for (const [y, items] of out) byYear[String(y)] = items;
  for (const y of Object.keys(byYear).map(Number).sort((a, b) => b - a).slice(KEEP_YEARS)) delete byYear[String(y)];
  const fails = rows.filter((x) => x.state === "실패");
  const store: WatchStore = { ...(prev ?? {}), items: out.get(main)!, byYear,
    lastTry: { day: today, year: main, got: rows.length - fails.length, total: rows.length, fails: fails.map((x) => `${x.tag}: ${x.note}`.slice(0, 300)).slice(0, 20) } };
  if (rows.length && !fails.length) { store.last = today; store.lastYear = main; store.lastYears = years; }
  return { store, rows };
}

/**
 * 조문으로 확인한 값(사용자 2026-12-02: 지금은 2026년인데 왜 2025년 값이냐).
 * 결산 해로 받은 최신 조문(시행령·시행규칙 포함)에 지금 값이 그대로 있으면 → 열쇠 → { 곳, 시행일, 받은 날 }.
 * 코드에 그해 값을 따로 적지 않은 값도 이것으로 「자료확인」이 된다(rules.ts setRuleState).
 */
export function proofsOf(store: WatchStore | undefined, year: number): Proofs {
  const out: Proofs = {};
  if (!store) return out;
  const items = itemsFor(store, year);
  for (const w of watchList(year)) {
    const it = items[w.tag];
    if (!it || it.cyear !== year || it.deleg === undefined) continue;
    for (const k of w.keys) if ((provable(k) || (tableNumbers(k, year) && it.tmiss !== undefined)) && !it.miss[k] && it.where?.[k]) out[k] = { year, where: it.where[k]!, effective: it.effective, at: it.checkedAt };
  }
  return out;
}

/** 조문 기록 → 열쇠별 알림(rules.ts setRuleState 에 넣는다). year: 그 기록을 견준 결산 해. */
export function flagsOf(store: WatchStore | undefined, year: number): Flags {
  const out: Flags = {};
  if (!store) return out;
  const items = itemsFor(store, year);
  for (const w of watchList(year)) {
    const it = items[w.tag];
    if (!it) continue;
    for (const k of w.keys) {
      const tm = it.tmiss?.[k];
      const changed = it.changedAt ? { changed: it.changedAt } : {};
      if (it.miss[k]) out[k] = { year, since: it.miss[k]!, why: tm ? `표의 값 ${tm}이(가) 조문(법률·시행령·시행규칙)에 안 보임` : "지금 값이 조문에 안 보임", cause: "조문에 안 보임", ...changed };
      else if (it.changedAt) out[k] = { year, since: it.changedAt, why: "조문이 바뀜", cause: "조문 바뀜", ...changed };
    }
  }
  // 계산표는 코드에 적은 값이라, 그해 조문과 대조하기 전에는 「자료확인」이라 하지 않는다.
  for (const k of RULE_KEYS) if (!out[k] && tableUnchecked(store, k, year)) out[k] = { year, since: "", why: `${year}년 조문(시행령·시행규칙 포함)과 아직 대조하지 않은 표 — 「지금 전부 확인」을 누르면 대조합니다`, cause: "대조 안 함" };
  return out;
}
/** 계산표인데 그해 조문과 아직 대조하지 않았는가(옛 기록·다른 해·못 받음). */
function tableUnchecked(store: WatchStore, key: RuleKey, year: number): boolean {
  if (!tableNumbers(key, year)) return false;
  const it = itemsFor(store, year)[articleLabel(ruleRef(key))];
  return !it || it.tmiss === undefined || it.cyear !== year;
}
/** 대조하지 않은 계산표가 있는가(스스로 확인할 때를 정함). */
export const tablesUnchecked = (store: WatchStore | undefined, year: number) => !!store && RULE_KEYS.some((k) => tableUnchecked(store, k, year));

/**
 * 스스로 확인할 때인가(하루에 한 번까지).
 * ① 1월·7월이고 이번 달에 아직 전부 받지 못했을 때 ② 결산 해의 값 가운데 「확인 필요」가 있는데 그 해로 전부 받은 적이 없을 때.
 */
export function watchDue(store: WatchStore | undefined, today: string, year: number, needs: boolean, creditMissing = false): boolean {
  if (store?.lastTry?.day === today) return false;
  if (creditMissing) return true; // ③ 감면·공제 후보의 조문을 아직 못 받았거나 다른 해 값으로 대조했을 때
  const month = today.slice(4, 6);
  if ((month === "01" || month === "07") && store?.last?.slice(0, 6) !== today.slice(0, 6)) return true;
  return needs && !(store?.lastYears ?? (store?.lastYear ? [store.lastYear] : [])).includes(year);
}
