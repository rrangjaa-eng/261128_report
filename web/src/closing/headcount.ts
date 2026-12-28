// 직원 수 세기 한 곳(staffPayOf·staffCount) + 상시근로자 수(달마다, 월평균)와 통합고용 세액공제 계산(옛 ceo_report/taxbreak.py headcount·check 의 고용 부분).
//   · 올해: 장부 급여 전표(직원급여 802~805)의 사원 코드를 달마다 센다. 주주(답 sh_<줄 이름>_wage 의 사원 코드)와 임원급여(801)는 뺀다.
//     전표에 사원 코드가 없는 달은 위하고 급여 화면의 달별 인원(이름·번호 없이 인원만 받음)에서 뺄 인원 수를 뺀다.
//   · 사람 이름은 쓰지 않는다. 잇는 열쇠는 사원 코드뿐.
//   · 월평균 = 달마다 인원의 합 ÷ 그해 사업한 달 수(끝난 달까지), 0.01 미만 버림. 임원·1년 미만 계약·단시간 근로자를 더 빼야 하면 답(hcOther)으로.
//   · 기준이 둘이다: 2025년까지 늘어난 몫과 중소기업 특별감면 한도는 「근로계약기간」 1년 미만만 빼는 옛 기준(headcountOf),
//     2026년부터의 통합고용 공제는 「근로기간」 1년 미만을 빼는 새 기준(staffYear, 위하고 사원등록에서 받은 사원 코드별 판정).
import { inAny, OFFICER_STAFF_PAY, STAFF_WAGE, type CodeSet } from "../calc/accounts";
import type { JournalLine, RawRow } from "../calc/journal";
import { plValue } from "../calc/profit";
import { rule } from "./rules";
import { seoulYear, seoulYmd } from "../calc/util";
import { cnt, parseAmount, wonT } from "../calc/money";

export interface HeadMonth { ym: string; n: number; from: "장부" | "급여 화면" }
export interface Headcount {
  year: number; months: HeadMonth[]; avg: number;
  /** 달마다 뺀 인원(주주 사원 코드 수 + 답으로 받은 그 밖의 인원). */
  excluded: number; from: string;
}

// ───────── 직원 수 세기 한 곳(2026-12-17 전수 조사표) ─────────
// 장부 급여 줄을 달·부서·사원으로 묶는 일과 세는 규칙은 여기서만 한다. 상시근로자(통합고용 공제)·신용평가 직원 수·팀 인원·팀 예산 1명당 급여가 모두 이것.
/** 사원 열쇠: 사원 코드 앞 0 을 뺀 것(같은 사람이 "0001"·"1" 로 적혀도 한 사람). */
export const empKey = (code: string) => code.replace(/^0+/, "");
/** 두 사원 코드가 같은 사람인가(앞 0 무시). 저장된 답의 사원 코드와 장부 사원 코드를 맞출 때. */
export const sameEmp = (a: string, b: string) => !!a && !!b && empKey(a) === empKey(b);
/** 장부 급여 줄을 한 번 묶은 것. 안쪽 표는 숨기고(밖에서 따로 세지 못하게) 세는 규칙은 아래 메서드에만 둔다. */
class StaffPay {
  /** 달(YYYYMM) → 사원 열쇠 → 부서 코드("" = 없음) → 급여 합(plValue). */
  readonly #pay = new Map<string, Map<string, Map<string, number>>>();
  /** 사원 코드 없는 급여(0보다 큰 줄)가 있는 「달|부서」. */
  readonly #nameless = new Set<string>();
  /** 사원 열쇠 → 처음 본 사원 코드·이름(보여 주기용). */
  readonly #who = new Map<string, { code: string; name: string }>();
  add(l: JournalLine): void {
    const ym = l.date.slice(0, 6), dept = l.deptCode ?? "", v = plValue(l);
    if (!l.empCode) { if (v > 0) this.#nameless.add(`${ym}|${dept}`); return; }
    const k = empKey(l.empCode);
    if (!this.#who.has(k)) this.#who.set(k, { code: l.empCode, name: l.empName ?? "" });
    const m = this.#pay.get(ym) ?? this.#pay.set(ym, new Map()).get(ym)!;
    const e = m.get(k) ?? m.set(k, new Map()).get(k)!;
    e.set(dept, (e.get(dept) ?? 0) + v);
  }
  /** 그 달 사람마다 급여 합(dept 를 주면 그 부서 몫만, 안 주면 부서를 가리지 않고 한 사람으로 합침). */
  #net(ym: string, dept?: string): [string, number][] {
    return [...(this.#pay.get(ym) ?? [])].map(([k, e]) => [k, dept !== undefined ? e.get(dept) ?? 0 : [...e.values()].reduce((a, b) => a + b, 0)]);
  }
  /** 그 달 직원 수: 급여 합(되돌린 것 뺀 값)이 0보다 큰 사람. exclude 는 사원 열쇠(empKey). */
  count(ym: string, o: { dept?: string; exclude?: ReadonlySet<string> } = {}): number {
    return this.#net(ym, o.dept).filter(([k, v]) => v > 1e-6 && !o.exclude?.has(k)).length;
  }
  /** 그 달 직원 급여 합: 센 사람(합이 0보다 큰 사람)의 급여만. */
  wage(ym: string): number { return this.#net(ym).reduce((n, [, v]) => n + (v > 1e-6 ? v : 0), 0); }
  /** 그 달(dept 를 주면 그 부서)에 사원 코드 없는 급여가 있나 — 있으면 장부로 셀 수 없다. */
  nameless(ym: string, dept?: string): boolean {
    return dept !== undefined ? this.#nameless.has(`${ym}|${dept}`) : [...this.#nameless].some((x) => x.startsWith(`${ym}|`));
  }
  /** 그 달 직원 수, 모르면 null: 그 달 급여 줄이 하나도 없거나(장부가 덮지 않는 달) 사원 코드 없는 급여가 있는 달. */
  heads(ym: string): number | null {
    return this.nameless(ym) || !this.#pay.has(ym) ? null : this.count(ym);
  }
  /** 그 달 직원 1인당 급여(센 사람 급여 합 ÷ 직원 수), 모르거나 0명이면 null. 경영 살핌 인건비·결산 팀 예산이 함께 쓴다. */
  perHead(ym: string): number | null {
    const n = this.heads(ym);
    return n ? this.wage(ym) / n : null;
  }
  /** 급여 받은 사람이 있는 마지막 달. */
  lastMonth(): string | undefined { return [...this.#pay.keys()].sort().reverse().find((ym) => this.count(ym) > 0); }
  /** 사람별 기간 급여 합(배당 주주 고르기). fromYm 부터 급여 줄이 없는 사람은 뺀다(그만둔 사람). 사원 코드 순. */
  people(fromYm = ""): { code: string; name: string; paid: number }[] {
    const paid = new Map<string, number>(), now = new Set<string>();
    for (const [ym, m] of this.#pay) for (const [k, e] of m) {
      paid.set(k, (paid.get(k) ?? 0) + [...e.values()].reduce((a, b) => a + b, 0));
      if (ym >= fromYm) now.add(k);
    }
    return [...paid].filter(([k]) => now.has(k)).map(([k, v]) => ({ ...this.#who.get(k)!, paid: v })).sort((a, b) => a.code.localeCompare(b.code));
  }
}
export type { StaffPay };
/** 급여 계정(accounts) 줄을 기간(from~to 포함) 안에서 한 번 묶는다. 계정 고르기는 아래 두 함수뿐(밖에서 계정을 줄 수 없음). */
function payOf(lines: readonly JournalLine[], accounts: readonly CodeSet[], from: string, to: string): StaffPay {
  const s = new StaffPay();
  for (const l of lines) if (l.date >= from && l.date <= to && inAny(l.account, accounts)) s.add(l);
  return s;
}
/** 직원 수·1인당 급여: 어디서 세든 직원 인건비 802~805(임원급여 801·퇴직급여 806 뺌, 사용자 카드 2026-12-23). */
export const staffPayOf = (lines: readonly JournalLine[], from = "", to = "99999999") => payOf(lines, STAFF_WAGE, from, to);
/** 사람별 지급액(배당 주주 고르기): 임원·직원 급여 801·802. 직원 수를 세는 데 쓰지 않는다. */
export const officerStaffPayOf = (lines: readonly JournalLine[], from: string, to: string) => payOf(lines, OFFICER_STAFF_PAY, from, to);

const pad = (n: number) => String(n).padStart(2, "0");
/** 월평균 인원 끝수: 0.01 미만은 없는 것으로 본다(조특법 시행령 11조의2·23조). */
const floor2 = (n: number) => Math.floor(n * 100 + 1e-6) / 100;

/**
 * year 해의 1월(또는 firstMonth)~uptoMonth 달의 상시근로자 수.
 * payroll = 그해 위하고 급여 달별 합계 줄({월, 인원}). 자료가 하나도 없으면 null, 중간에 빈 달이 있으면 null(평균을 낼 수 없음).
 */
export function headcountOf(o: {
  year: number; lines: JournalLine[]; payroll: RawRow[] | null; uptoMonth: number; firstMonth?: number;
  excludeCodes: string[]; other?: number;
  /** 사원등록에서 임원인 사원과 근무한 달(그 달들만 뺀다. 그만둔 뒤 달까지 빼면 인원이 적어진다). last "" = 재직 중. */
  officers?: { code: string; from: string; last: string }[];
}): Headcount | null {
  const base = new Set(o.excludeCodes.map(empKey)), exAt = (ym: string) => new Set([...base, ...(o.officers ?? []).filter((x) => x.from <= ym && (!x.last || ym <= x.last)).map((x) => empKey(x.code))]);
  const sp = staffPayOf(o.lines, `${o.year}0101`, `${o.year}1231`);
  const pay = new Map<string, number>();
  for (const r of o.payroll ?? []) { const m = String(r.월 ?? "").padStart(2, "0"); const n = parseAmount(r.인원); if (/^\d\d$/.test(m) && n !== null) pay.set(`${o.year}${m}`, n); }
  const other = Math.max(0, o.other ?? 0);
  const months: HeadMonth[] = [];
  for (let m = o.firstMonth ?? 1; m <= o.uptoMonth; m++) {
    const ym = `${o.year}${pad(m)}`;
    const ex = exAt(ym);
    if (sp.count(ym) > 0 && !sp.nameless(ym)) months.push({ ym, n: Math.max(0, sp.count(ym, { exclude: ex }) - other), from: "장부" });
    else if (pay.has(ym)) months.push({ ym, n: Math.max(0, pay.get(ym)! - ex.size - other), from: "급여 화면" });
    else return null;
  }
  if (!months.length) return null;
  const froms = [...new Set(months.map((x) => x.from))];
  return {
    year: o.year, months, avg: floor2(months.reduce((n, x) => n + x.n, 0) / months.length), excluded: exAt(months.at(-1)!.ym).size + other,
    from: froms.map((f) => (f === "장부" ? "장부 급여 전표의 사원 코드" : "위하고 급여 화면의 월별 인원")).join(" + "),
  };
}

export const headText = (h: Headcount) =>
  `${h.year}년 월평균 ${cnt(h.avg, 2)}명(${h.months.map((x) => `${Number(x.ym.slice(4))}월 ${x.n}`).join(" · ")}명, ${h.from}${h.excluded ? `, 주주·임원 등 ${cnt(h.excluded)}명 뺌` : ""})`;

// ───────── 사원별 공제 조건(위하고 사원등록에서 확장이 남긴 판정, 사용자 카드 2026-12-28) ─────────
// 받는 것은 사원 코드와 판정뿐이다(이름·생년월일·입사일 없음, extension/src/lib.js staffFacts).
export interface StaffFact {
  code: string;
  /** 월말에 근로기간 1년을 채운 첫 달(YYYYMM), 모르면 "". */
  since: string;
  /** 월말에 근무한 마지막 달, 재직 중이면 "". */
  last: string;
  officer: boolean;
  /** 청년으로 세는 마지막 달(「계속」으로 받은 것은 받은 해 12월까지만 믿는다), 아니면 "", 생년월일을 모르면 null. */
  youthEnd: string | null;
  /** 채용 때 60세 이상. */
  senior: boolean;
  /** 군 복무 기간을 빼면 청년일 수 있음. */
  military: boolean;
}
type StaffPart = { at: string; rows: RawRow[] };
/** 받은 조각(해마다 하나) → 사원별 판정. 가장 늦게 받은 명단이 먼저고, 거기에 없는 사원은 예전 명단을 받은 달까지 근무한 것으로 본다. 쓸 줄이 없으면 null. */
export function readStaff(parts: Record<string, StaffPart> | undefined): StaffFact[] | null {
  const got = Object.values(parts ?? {}).map((p) => ({ at: p.at, rows: p.rows.filter((r) => String(r.사원코드 ?? "")) })).filter((p) => p.rows.length).sort((a, b) => (a.at < b.at ? 1 : -1));
  const out = new Map<string, StaffFact>();
  got.forEach((p, i) => {
    for (const r of p.rows) {
      const code = String(r.사원코드), k = empKey(code);
      if (out.has(k)) continue;
      out.set(k, { code, since: String(r.일년된달 ?? ""), last: String(r.마지막달 ?? "") || (i ? seoulYmd(p.at).slice(0, 6) : ""), officer: r.임원 === 1,
        youthEnd: typeof r.청년끝 !== "string" ? null : [r.청년끝, `${seoulYear(p.at)}12`].sort()[0]!, senior: r.고령 === 1, military: r.병역확인 === 1 });
    }
  });
  return out.size ? [...out.values()] : null;
}
const addMonths = (ym: string, n: number) => { const t = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(4)) - 1 + n; return `${Math.floor(t / 12)}${pad((t % 12) + 1)}`; };
const ymText = (ym: string) => `${ym.slice(0, 4)}년 ${Number(ym.slice(4))}월`;
/** 입사한 달. 받은 것은 「1년이 된 달」뿐이라 늦은 쪽으로 본다(1일 입사는 그 달, 그 밖은 다음 달). */
export const hiredFrom = (f: StaffFact) => (f.since ? addMonths(f.since, -11) : "");

export interface StaffRow { code: string; months: number; youthMonths: number; why: string; youth: string }
export interface StaffYear { year: number; of: number; avg: number; youth: number; /** 옛 기준(1년 안 돼도 셈)의 청년 등 월평균. */ oldYouth: number; rows: StaffRow[] }
/** 그해 새 기준 상시근로자: 사원마다 (1년을 채운 뒤 월말에 근무한 달 수 ÷ 사업한 달 수)의 합(조특법 시행령 26조의8 ②·⑥). */
export function staffYear(facts: StaffFact[], o: { year: number; upto: number; first?: number; exclude: string[] }): StaffYear {
  const ex = new Set(o.exclude.map(empKey)), yms: string[] = [];
  for (let m = o.first ?? 1; m <= o.upto; m++) yms.push(`${o.year}${pad(m)}`);
  const from0 = yms[0] ?? "", to0 = yms.at(-1) ?? "";
  let oldYouth = 0;
  const rows = facts.map((f): StaffRow => {
    const out = ex.has(empKey(f.code)) ? "주주라 뺌" : f.officer ? "임원이라 뺌" : !f.since ? "입사일을 몰라 뺌" : "";
    const work = out ? [] : yms.filter((ym) => ym >= hiredFrom(f) && (!f.last || ym <= f.last)), full = work.filter((ym) => ym >= f.since);
    const isYouth = (ym: string) => f.senior || (f.youthEnd !== null && ym <= f.youthEnd);
    oldYouth += work.filter(isYouth).length;
    const left = f.last && f.last < to0 ? `${ymText(f.last)}까지 근무` : "", grew = f.since > from0 ? `${ymText(f.since)}에 1년이 됨` : "";
    const why = out || (f.last && f.last < from0 ? `${ymText(f.last)}까지 근무해 뺌` : f.last && f.last < f.since ? `1년이 되기 전 ${ymText(f.last)}까지 근무해 뺌`
      : f.since > to0 ? `아직 1년이 안 됨(${ymText(f.since)}에 됨)` : [grew, left].filter(Boolean).join(", ") || "모두 셈");
    const youth = f.senior ? "60세 이상" : f.youthEnd === null ? "생년월일을 몰라 일반" : f.youthEnd >= from0 && f.youthEnd ? (f.youthEnd < to0 ? `청년(${ymText(f.youthEnd)}까지)` : "청년") : f.military ? "군 복무 기간을 빼면 청년일 수 있음" : "일반";
    return { code: f.code, months: full.length, youthMonths: full.filter(isYouth).length, why, youth };
  });
  const avg = (n: number) => (yms.length ? floor2(n / yms.length) : 0);
  return { year: o.year, of: yms.length, avg: avg(rows.reduce((n, r) => n + r.months, 0)), youth: avg(rows.reduce((n, r) => n + r.youthMonths, 0)), oldYouth: avg(oldYouth), rows };
}

// ── 통합고용 세액공제(조세특례제한법 29조의8) 중소기업 1명당 금액 ──
// 늘어난 해의 규정을 3년 동안 쓴다. 2025년까지 늘어난 인원: 3년 같은 금액. 2026년부터 늘어난 인원: 1·2·3년차 금액이 다름(유지하면 커짐).
type Zone = "수도권" | "지방";
const FLAT: Record<Zone, { base: number; youth: number }> = { 수도권: { base: 8_500_000, youth: 14_500_000 }, 지방: { base: 9_500_000, youth: 15_500_000 } };
const TIER: Record<Zone, { base: [number, number, number]; youth: [number, number, number] }> = {
  수도권: { base: [4_000_000, 9_000_000, 10_000_000], youth: [7_000_000, 16_000_000, 17_000_000] },
  지방: { base: [7_000_000, 12_000_000, 13_000_000], youth: [10_000_000, 19_000_000, 20_000_000] },
};
/** 늘어난 해(cohort)와 몇 년째(1~3)인지로 1명당 금액. */
export function perHead(zone: Zone, cohort: number, nth: 1 | 2 | 3, youth: boolean): number {
  if (cohort <= 2025) return youth ? FLAT[zone].youth : FLAT[zone].base;
  return (youth ? TIER[zone].youth : TIER[zone].base)[nth - 1]!;
}

/** 한 해의 월평균 상시근로자. old = 옛 기준(근로계약기간), fresh = 새 기준(근로기간 1년 이상). 모르면 null. */
export interface HireYear { old: number | null; fresh: number | null; oldYouth?: number | null; freshYouth?: number | null }
export interface HireLine { cohort: number; nth: 1 | 2 | 3; people: number; youth: number; amount: number; text: string }
export interface HireCredit { lines: HireLine[]; amount: number; /** 작년보다 줄지 않음(종전 규정 유지 조건). */ kept: boolean; /** 새 기준 인원을 몰라 올해 몫을 넣지 않음. */ freshUnknown: boolean; /** 청년 등이 처음 공제받은 해보다 줄어 청년 등 몫을 뺀 해가 있음. */ youthFell: boolean; ruleOk: boolean; ruleNote: string }

/** 새 규정(2026년부터)은 2025년 뒤의 해하고만 견준다(2024-12-31 이전에 시작한 해는 빼라고 29조의8 ①에 적힘). */
const FRESH_FROM = 2025;
/** 새 규정에서 견주는 해의 인원. 2025년은 그해 늘어난 몫을 종전 규정으로 이미 받으므로(법률 부칙 34조) 두 기준 가운데 많은 쪽으로 견줘,
 *  2025년에 입사한 사람이 1년이 되었다고 다시 「늘어난 인원」이 되지 않게 한다. 조문에 이 겹침을 정한 글이 없어 작게 잡은 것 — 세무사 확인. */
export const freshBase = (y: HireYear, year: number): { n: number; youth: number | null } | null =>
  y.fresh === null ? null : year <= FRESH_FROM && y.old !== null && y.old >= y.fresh ? { n: y.old, youth: y.oldYouth ?? null } : { n: y.fresh, youth: y.freshYouth ?? null };

/**
 * 올해 공제액. heads = [올해, 작년, 재작년, 3년 전] 월평균(설립 전 해는 0, 모르면 null).
 *  ① 2025년까지 늘어난 인원(종전 규정): 늘어난 해부터 3년 같은 금액, 올해까지 그해보다 줄지 않았을 때만. 옛 기준 인원.
 *  ② 2026년부터(새 규정): 1·2·3년 전 해마다 (그 뒤 해들의 가장 적은 인원 − 그 해 인원) × 1·2·3년차 금액. 청년 등과 그 밖을 따로 세고 저마다 전체 늘어난 인원까지만. 새 기준 인원.
 * youthUp = [올해, 작년, 재작년]에 늘어난 인원 가운데 청년 등(답). 해마다 청년 등 인원을 모를 때만 쓴다. 그것도 모르면 일반 금액(작은 쪽).
 * youthAdd = 올해 늘어난 인원 가운데 사원등록으로 알 수 없는 우대 대상(답).
 */
export function hireCredit(o: { year: number; zone: Zone; heads: (HireYear | null)[]; youthUp?: (number | null)[]; youthAdd?: number | null }): HireCredit {
  const r = rule("통합고용공제액", o.year), H = o.heads, lines: HireLine[] = [];
  const add = (nth: 1 | 2 | 3, base: number, youth: number) => {
    const cohort = o.year - nth + 1, people = floor2(base + youth);
    if (!(people > 0)) return;
    const a = Math.round(base * perHead(o.zone, cohort, nth, false) + youth * perHead(o.zone, cohort, nth, true));
    lines.push({ cohort, nth, people, youth, amount: a,
      text: `${cohort}년에 늘어난 ${cnt(people, 2)}명(${nth}년차)${youth ? ` = 청년 등 ${cnt(youth, 2)}명 × ${wonT(perHead(o.zone, cohort, nth, true))} + 기타 ${cnt(base, 2)}명 × ${wonT(perHead(o.zone, cohort, nth, false))}` : ` × ${wonT(perHead(o.zone, cohort, nth, false))}`} = ${wonT(a)}` });
  };
  const clip = (v: number, max: number) => Math.min(Math.max(v, 0), max);
  let freshUnknown = false, youthFell = false;
  for (const nth of [1, 2, 3] as const) {
    const base = H[nth] ?? null, after = H.slice(0, nth), up = o.youthUp?.[nth - 1] ?? null;
    if (o.year - nth + 1 <= FRESH_FROM) {
      const top = after.at(-1)?.old ?? null, was = base?.old ?? null;
      if (top === null || was === null || !after.every((x) => x?.old != null && x.old >= top - 1e-9)) continue;
      const n = Math.max(0, top - was), ty = after.at(-1)!.oldYouth ?? null, by = was === 0 ? 0 : base!.oldYouth ?? null;
      const youth = clip(ty !== null && by !== null ? ty - by : up ?? 0, n);
      // 종전 29조의8 ②: 청년 등이 처음 공제받은 해보다 줄면 줄어든 해부터 청년 등 몫(①의 1호)을 적용하지 않는다. 사원등록에 없는 장애인 등(youthAdd)은 올해에 더해 견준다.
      const fell = youth > 0 && ty !== null && after.some((x, i) => x?.oldYouth != null && x.oldYouth + (i ? 0 : o.youthAdd ?? 0) < ty - 1e-9);
      if (fell) youthFell = true;
      add(nth, n - youth, fell ? 0 : youth);
    } else {
      const b = base && freshBase(base, o.year - nth), ns = after.map((x) => x?.fresh ?? null), ys = after.map((x) => x?.freshYouth ?? null);
      if (!b || ns.some((x) => x === null)) { if (nth === 1 && H[0] && base) freshUnknown = true; continue; }
      const n = Math.max(0, Math.min(...(ns as number[])) - b.n), by = b.n === 0 ? 0 : b.youth;
      let youth: number, rest: number;
      if (by !== null && ys.every((x) => x !== null)) {
        youth = clip(Math.min(...(ys as number[])) - by, n);
        rest = clip(Math.min(...(ns as number[]).map((x, i) => x - (ys[i] as number))) - (b.n - by), n);
      } else { youth = clip(up ?? 0, n); rest = n - youth; }
      const more = nth === 1 ? clip(o.youthAdd ?? 0, rest) : 0;
      add(nth, rest - more, youth + more);
    }
  }
  const kept = H[0]?.old != null && H[1]?.old != null && H[0].old >= H[1].old - 1e-9;
  return { lines, amount: lines.reduce((n, x) => n + x.amount, 0), kept, freshUnknown, youthFell, ruleOk: r.status !== "확인 필요", ruleNote: r.note };
}
