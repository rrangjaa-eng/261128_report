// 손익분기 매출(제안 16): 달 손익분기 매출 = 최근 3개월 판관비 달 평균 ÷ 올해 매출총이익률.
// 매출총이익률 = (올해 매출 − 올해 매출원가) ÷ 올해 매출. 판관비도 이익률도 장부가 다 들어온 달만 센다(원가가 덜 들어온 달을 섞으면 이익률이 부푼다, 2026-12-24).
// 올해 다 들어온 달이 아직 없으면(1·2월) 이익률은 마지막으로 다 들어온 달의 해 것. 모두 장부(profit.ts monthlyPL 결과) 값 그대로.
// 영업외 손익·세금은 넣지 않는다. 본인 화면 참고 표와 대표 월간 「올해 전망」이 같은 계산을 함께 쓴다(사용자 카드 2026-12-11).
import type { MonthPL } from "./profit";
import { marginRatio } from "./profit";
import { esc } from "../report/format";
import { amt, cnt, eokT, pct, wonT } from "./money";

/** month: "YYYY-MM"(또는 YYYYMM). complete: 그 달 장부가 다 들어온 달. */
export interface BreakevenMonth { month: string; revenue: number; cost: number; sga: number; complete: boolean }

/**
 * monthlyPL 결과(buildOwn 안의 pl)를 입력으로 바꾼다. 「다 들어온 달」 = 잠정 달이 아닌 달. provisional 은 보고가 쓰는 판정 함수
 * (provisional.ts provisionalOf 한 규칙: 월간 보고는 보고하는 달까지 마감, 2026-12-17).
 */
export function monthsFromPL(pl: MonthPL[], provisional: (month: string) => boolean): BreakevenMonth[] {
  return pl.map((p) => ({ month: iso(p.month), revenue: p.revenue, cost: p.cost, sga: p.sga, complete: !provisional(p.month) }));
}

export interface Breakeven {
  /** 계산할 수 없으면 null. */
  amount: number | null;
  /** 계산할 수 없는 이유(계산했으면 null). */
  reason: string | null;
  /** 쓴 3개월과 각 달 판관비(오래된 달부터). 3개월이 안 되면 있는 만큼. */
  used: { month: string; sga: number }[];
  sgaAvg: number | null;
  /** rateYear 해 다 들어온 달의 매출총이익률(0~1). 매출이 없으면 null. ytd = 그 달들의 매출·원가·달 수. */
  grossMargin: number | null;
  /** 이익률을 센 해(YYYY). 보통 보는 해, 1·2월처럼 다 들어온 달이 아직 없으면 작년. */
  rateYear: string;
  ytd: { revenue: number; cost: number; months: number };
  /** 올해 다 들어온 달의 달 평균 매출. 다 들어온 달이 없으면 null. */
  avgRevenue: number | null;
  /** 달 평균 매출 − 손익분기 매출. +면 위(남음), −면 아래(모자람). */
  gap: number | null;
  how: string;
  /** 보고용 한 줄(대표 월간 「한 달 고정비 · 손익분기 매출」 아래, 사용자 2026-12-17). 계산할 수 없으면 빈 글. */
  brief: string;
  plain: string;
}

const iso = (m: string) => (m.includes("-") ? m : `${m.slice(0, 4)}-${m.slice(4, 6)}`);
/** 쓴 달 이름: 「9~11월」, 해를 넘으면 「2026년 11월~2027년 1월」, 한 달이면 「11월」. */
const span = (ms: string[]) => {
  if (!ms.length) return "";
  const a = ms[0]!, b = ms[ms.length - 1]!, mo = (m: string) => `${+m.slice(5, 7)}월`;
  if (a === b) return mo(a);
  return a.slice(0, 4) === b.slice(0, 4) ? `${+a.slice(5, 7)}~${mo(b)}` : `${a.slice(0, 4)}년 ${mo(a)}~${b.slice(0, 4)}년 ${mo(b)}`;
};

/** year: 보는 해(YYYY). months 에는 그 해 달(1월부터)과 작년 달(해를 넘는 3달 판관비, 1·2월 이익률)을 넣는다. */
export function breakeven(months: BreakevenMonth[], year: string): Breakeven {
  const all = months.map((m) => ({ ...m, month: iso(m.month) })).sort((a, b) => a.month.localeCompare(b.month));
  const done = all.filter((m) => m.complete), doneYr = done.filter((m) => m.month.startsWith(year));
  const rateYear = doneYr.length || !done.length ? year : done[done.length - 1]!.month.slice(0, 4);
  const rated = done.filter((m) => m.month.startsWith(rateYear));
  const revenue = rated.reduce((s, m) => s + m.revenue, 0), cost = rated.reduce((s, m) => s + m.cost, 0);
  const gm = revenue > 0 ? marginRatio(revenue, cost) : null;   // 원가가 아직 0이면 null(이익률 판정 하나)
  const used = done.slice(-3).map((m) => ({ month: m.month, sga: m.sga }));
  const avgRevenue = doneYr.length ? doneYr.reduce((s, m) => s + m.revenue, 0) / doneYr.length : null;
  const sgaAvg = used.length ? used.reduce((s, u) => s + u.sga, 0) / used.length : null;
  let reason: string | null = null;
  if (used.length < 3) reason = `장부가 다 들어온 달이 ${cnt(used.length)}개뿐이라 최근 3개월 판관비를 산출할 수 없습니다.`;
  else if (gm === null) reason = `${rateYear}년 장부 ${revenue > 0 ? "원가가" : "매출이"} 없어 매출총이익률을 산출할 수 없습니다.`;
  else if (gm <= 0) reason = `${rateYear}년 매출총이익률이 ${pct(gm)}(0 이하)라 판관비를 덮을 수 없습니다.`;
  const amount = reason ? null : Math.round(sgaAvg! / gm!);
  const gap = amount !== null && avgRevenue !== null ? Math.round(avgRevenue - amount) : null;
  const usedTxt = used.length ? used.map((u) => `${+u.month.slice(5, 7)}월 ${wonT(u.sga)}`).join(", ") : "없음";
  const usedSpan = span(used.map((u) => u.month));
  const how = `달 손익분기 매출 = 최근 3개월 판관비 달 평균 ÷ ${rateYear}년 매출총이익률. `
    + `매출총이익률 = (${rateYear}년 가운데 장부가 다 들어온 ${span(rated.map((m) => m.month)) || "달"}의 매출 − 매출원가) ÷ 매출 = (${amt(revenue)} − ${amt(cost)}) ÷ ${amt(revenue)}${gm === null ? "" : ` = ${pct(gm)}`}(원가가 아직 덜 들어온 달은 이익률이 부풀어 뺐습니다). `
    + `사용한 3개월(장부가 다 들어온 최근 달${usedSpan ? `, ${usedSpan}` : ""}; 전표가 아직 덜 들어온 잠정 달은 뺐습니다): ${usedTxt}${sgaAvg === null ? "" : ` → 평균 ${wonT(sgaAvg)}`}. `
    + `올해 달 평균 매출은 장부가 다 들어온 ${cnt(doneYr.length)}개월 평균. 감가상각은 장부 금액 그대로 원가·판관비에 들어 있습니다. 영업외 손익(이자 등)·세금은 반영하지 않았습니다. 대표 월간 보고는 보고하는 달까지 장부가 다 들어온 것으로 보고 같은 식으로 셉니다(그래서 이 화면과 쓴 달이 다를 수 있습니다).`;
  const brief = amount === null || gm === null ? ""
    : `손익분기 매출 ${eokT(amount)} = 월 고정비 ${eokT(Math.round(sgaAvg!))}(${usedSpan} 판관비 평균) ÷ ${rateYear === year ? "" : `${rateYear}년 `}매출총이익률 ${pct(gm)}.`;
  return { amount, reason, used, sgaAvg, grossMargin: gm, rateYear, ytd: { revenue, cost, months: rated.length }, avgRevenue, gap, how, brief,
    plain: "이 매출을 넘어야 판관비(월급·임대료 같은 고정 비용)를 내고도 남습니다. 그보다 적으면 그 달은 손실입니다." };
}

/** 화면 HTML(본인 화면용). */
export function renderBreakeven(b: Breakeven): string {
  const head = b.amount === null
    ? `<p><strong>계산할 수 없음</strong> — ${esc(b.reason ?? "")}</p>`
    : `<p>달 손익분기 매출 <strong>${wonT(b.amount)}</strong></p>`;
  const gap = b.gap === null ? "—" : b.gap >= 0 ? `${wonT(b.gap)} 위` : `${wonT(-b.gap)} 아래`;
  const rows = b.used.map((u) => `<tr><td>${+u.month.slice(5, 7)}월</td><td class="n">${amt(u.sga)}</td></tr>`).join("");
  return `<h3>손익분기 매출 (본인용)</h3>${head}<p class="meta">${esc(b.plain)}</p>`
    + `<table><thead><tr><th>사용한 달</th><th class="n">판관비</th></tr></thead><tbody>${rows}</tbody>`
    + `<tfoot><tr class="sum"><th>달 평균</th><td class="n">${amt(b.sgaAvg === null ? null : Math.round(b.sgaAvg), "—")}</td></tr></tfoot></table>`
    + `<table><tbody><tr><th>${b.rateYear}년 매출총이익률</th><td class="n">${b.grossMargin === null ? "—" : pct(b.grossMargin)}</td></tr>`
    + `<tr><th>올해 달 평균 매출</th><td class="n">${amt(b.avgRevenue === null ? null : Math.round(b.avgRevenue), "—")}</td></tr>`
    + `<tr><th>손익분기 대비</th><td class="n">${gap}</td></tr></tbody></table>`
    + `<details class="how"><summary>계산 방법</summary><p class="meta">${esc(b.how)}</p></details>`;
}
