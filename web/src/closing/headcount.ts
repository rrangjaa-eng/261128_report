// 상시근로자 수(달마다, 월평균)와 통합고용 세액공제 계산(옛 ceo_report/taxbreak.py headcount·check 의 고용 부분).
//   · 올해: 장부 급여 전표(직원급여 802~805)의 사원 코드를 달마다 센다. 주주(답 sh_N_wage 의 사원 코드)와 임원급여(801)는 뺀다.
//     전표에 사원 코드가 없는 달은 위하고 급여 화면의 달별 인원(이름·번호 없이 인원만 받음)에서 뺄 인원 수를 뺀다.
//   · 사람 이름은 쓰지 않는다. 잇는 열쇠는 사원 코드뿐.
//   · 월평균 = 달마다 인원의 합 ÷ 그해 사업한 달 수(끝난 달까지). 임원·1년 미만 계약·단시간 근로자를 더 빼야 하면 답(hcOther)으로.
import { inAny, STAFF_WAGE } from "../calc/accounts";
import type { JournalLine, RawRow } from "../calc/journal";
import { rule } from "./rules";
import { wonT } from "../calc/money";

export interface HeadMonth { ym: string; n: number; from: "장부" | "급여 화면" }
export interface Headcount {
  year: number; months: HeadMonth[]; avg: number;
  /** 달마다 뺀 인원(주주 사원 코드 수 + 답으로 받은 그 밖의 인원). */
  excluded: number; from: string;
}

const pad = (n: number) => String(n).padStart(2, "0");
const num = (v: unknown) => (typeof v === "number" ? v : Number(String(v ?? "").replace(/,/g, "")) || 0);

/**
 * year 해의 1월(또는 firstMonth)~uptoMonth 달의 상시근로자 수.
 * payroll = 그해 위하고 급여 달별 합계 줄({월, 인원}). 자료가 하나도 없으면 null, 중간에 빈 달이 있으면 null(평균을 낼 수 없음).
 */
export function headcountOf(o: {
  year: number; lines: JournalLine[]; payroll: RawRow[] | null; uptoMonth: number; firstMonth?: number;
  excludeCodes: string[]; other?: number;
}): Headcount | null {
  const ex = new Set(o.excludeCodes.map((c) => c.replace(/^0+/, "")));
  const byCode = new Map<string, Set<string>>(), noCode = new Set<string>();
  for (const l of o.lines) {
    if (!l.date.startsWith(String(o.year)) || !inAny(l.account, STAFF_WAGE) || l.debit <= 0) continue;
    const ym = l.date.slice(0, 6);
    if (!l.empCode) { noCode.add(ym); continue; }
    const k = l.empCode.replace(/^0+/, "");
    const s = byCode.get(ym) ?? byCode.set(ym, new Set()).get(ym)!;
    if (!ex.has(k)) s.add(k);
  }
  const pay = new Map<string, number>();
  for (const r of o.payroll ?? []) { const m = String(r.월 ?? "").padStart(2, "0"); if (/^\d\d$/.test(m)) pay.set(`${o.year}${m}`, num(r.인원)); }
  const other = Math.max(0, o.other ?? 0);
  const months: HeadMonth[] = [];
  for (let m = o.firstMonth ?? 1; m <= o.uptoMonth; m++) {
    const ym = `${o.year}${pad(m)}`;
    if (byCode.has(ym) && !noCode.has(ym)) months.push({ ym, n: Math.max(0, byCode.get(ym)!.size - other), from: "장부" });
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
  `${h.year}년 월평균 ${h.avg.toFixed(2)}명(${h.months.map((x) => `${Number(x.ym.slice(4))}월 ${x.n}`).join(" · ")}명, ${h.from}${h.excluded ? `, 주주·임원 등 ${h.excluded}명 뺌` : ""})`;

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

const W = (n: number | null | undefined) => wonT(n);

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
      text: `${cohort}년에 늘어난 ${people.toFixed(2)}명(${nth}년차)${youth ? ` = 청년 등 ${youth.toFixed(2)}명 × ${W(perHead(o.zone, cohort, nth, true))} + 기타 ${base.toFixed(2)}명 × ${W(perHead(o.zone, cohort, nth, false))}` : ` × ${W(perHead(o.zone, cohort, nth, false))}`} = ${W(a)}` });
  };
  add(o.year, 1, o.now - o.prev, o.youthNow);
  const kept = o.now >= o.prev - 1e-9;
  if (kept && o.prevPrev !== null) add(o.year - 1, 2, o.prev - o.prevPrev, o.youthPrev);
  if (o.prevPrev !== null && o.prev3 != null && o.now >= o.prevPrev - 1e-9 && o.prev >= o.prevPrev - 1e-9) add(o.year - 2, 3, o.prevPrev - o.prev3, o.youthPrev2);
  return { lines, amount: lines.reduce((n, x) => n + x.amount, 0), kept, ruleOk: r.status !== "확인 필요", ruleNote: r.note };
}
