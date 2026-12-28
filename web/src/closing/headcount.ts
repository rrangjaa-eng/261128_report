// 직원 수 세기 한 곳(staffPayOf·staffCount) + 상시근로자 수(달마다, 월평균)와 통합고용 세액공제 계산(옛 ceo_report/taxbreak.py headcount·check 의 고용 부분).
//   · 올해: 장부 급여 전표(직원급여 802~805)의 사원 코드를 달마다 센다. 주주(답 sh_<줄 이름>_wage 의 사원 코드)와 임원급여(801)는 뺀다.
//     전표에 사원 코드가 없는 달은 위하고 급여 화면의 달별 인원(이름·번호 없이 인원만 받음)에서 뺄 인원 수를 뺀다.
//   · 사람 이름은 쓰지 않는다. 잇는 열쇠는 사원 코드뿐.
//   · 월평균 = 달마다 인원의 합 ÷ 그해 사업한 달 수(끝난 달까지). 임원·1년 미만 계약·단시간 근로자를 더 빼야 하면 답(hcOther)으로.
import { inAny, OFFICER_STAFF_PAY, STAFF_WAGE, type CodeSet } from "../calc/accounts";
import type { JournalLine, RawRow } from "../calc/journal";
import { plValue } from "../calc/profit";
import { rule } from "./rules";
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

/**
 * year 해의 1월(또는 firstMonth)~uptoMonth 달의 상시근로자 수.
 * payroll = 그해 위하고 급여 달별 합계 줄({월, 인원}). 자료가 하나도 없으면 null, 중간에 빈 달이 있으면 null(평균을 낼 수 없음).
 */
export function headcountOf(o: {
  year: number; lines: JournalLine[]; payroll: RawRow[] | null; uptoMonth: number; firstMonth?: number;
  excludeCodes: string[]; other?: number;
}): Headcount | null {
  const ex = new Set(o.excludeCodes.map(empKey));
  const sp = staffPayOf(o.lines, `${o.year}0101`, `${o.year}1231`);
  const pay = new Map<string, number>();
  for (const r of o.payroll ?? []) { const m = String(r.월 ?? "").padStart(2, "0"); const n = parseAmount(r.인원); if (/^\d\d$/.test(m) && n !== null) pay.set(`${o.year}${m}`, n); }
  const other = Math.max(0, o.other ?? 0);
  const months: HeadMonth[] = [];
  for (let m = o.firstMonth ?? 1; m <= o.uptoMonth; m++) {
    const ym = `${o.year}${pad(m)}`;
    if (sp.count(ym) > 0 && !sp.nameless(ym)) months.push({ ym, n: Math.max(0, sp.count(ym, { exclude: ex }) - other), from: "장부" });
    else if (pay.has(ym)) months.push({ ym, n: Math.max(0, pay.get(ym)! - ex.size - other), from: "급여 화면" });
    else return null;
  }
  if (!months.length) return null;
  const froms = [...new Set(months.map((x) => x.from))];
  return {
    year: o.year, months, avg: months.reduce((n, x) => n + x.n, 0) / months.length, excluded: ex.size + other,
    from: froms.map((f) => (f === "장부" ? "장부 급여 전표의 사원 코드" : "위하고 급여 화면의 월별 인원")).join(" + "),
  };
}

export const headText = (h: Headcount) =>
  `${h.year}년 월평균 ${cnt(h.avg, 2)}명(${h.months.map((x) => `${Number(x.ym.slice(4))}월 ${x.n}`).join(" · ")}명, ${h.from}${h.excluded ? `, 주주·임원 등 ${cnt(h.excluded)}명 뺌` : ""})`;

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

export interface HireLine { cohort: number; nth: 1 | 2 | 3; people: number; youth: number; amount: number; text: string }
export interface HireCredit { lines: HireLine[]; amount: number; kept: boolean; ruleOk: boolean; ruleNote: string }


/**
 * 올해 공제액 = 올해 늘어난 인원 × 1년차 금액 + 작년에 늘어난 인원 × 2년차 금액(올해 인원이 작년보다 줄지 않았을 때).
 * prevPrev = 재작년 월평균(작년이 설립한 해면 0). 모르면 작년에 늘어난 몫은 세지 않는다.
 * prev3 = 3년 전 월평균(재작년 이후 설립이면 0). 재작년에 늘어난 몫(3년차)은 올해·작년 인원이 재작년보다 줄지 않았을 때만. 모르면 세지 않는다.
 * youthNow = 올해 늘어난 인원 가운데 청년 등(답). 모르면 모두 일반 금액(작은 쪽)으로.
 */
export function hireCredit(o: { year: number; zone: Zone; now: number; prev: number; prevPrev: number | null; prev3?: number | null; youthNow?: number | null; youthPrev?: number | null; youthPrev2?: number | null }): HireCredit {
  const r = rule("통합고용공제액", o.year);
  const lines: HireLine[] = [];
  const add = (cohort: number, nth: 1 | 2 | 3, people: number, youthIn: number | null | undefined) => {
    if (!(people > 0)) return;
    const youth = Math.min(Math.max(youthIn ?? 0, 0), people), base = people - youth;
    const a = Math.round(base * perHead(o.zone, cohort, nth, false) + youth * perHead(o.zone, cohort, nth, true));
    lines.push({ cohort, nth, people, youth, amount: a,
      text: `${cohort}년에 늘어난 ${cnt(people, 2)}명(${nth}년차)${youth ? ` = 청년 등 ${cnt(youth, 2)}명 × ${wonT(perHead(o.zone, cohort, nth, true))} + 기타 ${cnt(base, 2)}명 × ${wonT(perHead(o.zone, cohort, nth, false))}` : ` × ${wonT(perHead(o.zone, cohort, nth, false))}`} = ${wonT(a)}` });
  };
  add(o.year, 1, o.now - o.prev, o.youthNow);
  const kept = o.now >= o.prev - 1e-9;
  if (kept && o.prevPrev !== null) add(o.year - 1, 2, o.prev - o.prevPrev, o.youthPrev);
  if (o.prevPrev !== null && o.prev3 != null && o.now >= o.prevPrev - 1e-9 && o.prev >= o.prevPrev - 1e-9) add(o.year - 2, 3, o.prevPrev - o.prev3, o.youthPrev2);
  return { lines, amount: lines.reduce((n, x) => n + x.amount, 0), kept, ruleOk: r.status !== "확인 필요", ruleNote: r.note };
}
