// 연말 어림의 「남은 달 예상」(설계 순서 3, 사용자 승인 2026-12-01).
// 끝난 달까지는 장부 그대로 두고, 남은 달만 예상해 더한다(예전: 끝난 달까지를 12달로 늘림 — 행사 매출은 달마다 달라 12월이 평균과 다르면 그대로 틀림).
//   매출 = 인트라넷 견적(견적금액, 없으면 사전견적) − 그 프로젝트의 장부 매출. 프로젝트 코드로만 잇는다.
//   원가 = 그 프로젝트의 장부에 아직 없는 지급 요청(부가세 포함 원문 ÷ 1.1). 「실행가」를 고르면 남은 실행가(실행가 − 장부 원가 − 요청)도 더한다.
//   판관비 = 끝난 마지막 달의 장부 판관비(감가상각비 뺌 — 한 해 금액을 따로 넣으므로) × 남은 달 수. 자금 예상의 「직전 달 실제」와 같은 규칙.
//   영업외 손익은 예상하지 않는다(장부 그대로).
// 넣는 프로젝트: 견적과 행사일이 있고, 끝나지 않았고(관리팀·대표 승인 전), 행사일이 그해 안이며 끝난 달 말일의 180일 전 이후, 남은 매출이 100,000원 넘는 것
// (현황의 「계산서 안 낸 매출」과 같은 기준, report/fromCalc.ts).
import { inGroup, parentCode } from "../calc/accounts";
import type { JournalLine } from "../calc/journal";
import type { Project, ProjectResults } from "../calc/projects";
import type { BudgetRow } from "../calc/budget";
import { addDays } from "../calc/util";
import { netOfGross } from "../calc/vat";
import { plSum } from "../calc/profit";
import { groupOf } from "./classify";
import { corpLocalRate } from "./rules";
import { pctT } from "../calc/money";

export type CostBasis = "요청" | "실행가";
export interface RemainProject {
  code: string; name: string; eventDate: string; quote: number; quoteFrom: string; booked: number;
  /** 남은 매출 = 견적 − 장부 매출. */
  revenue: number;
  /** 장부에 없는 지급 요청(공급가). */
  requested: number;
  /** 남은 실행가(실행가 − 장부 원가 − 요청, 0 아래는 0). 실행가를 모르면 null. */
  budgetLeft: number | null;
  /** 계산에 넣은 원가. */
  cost: number;
}
export interface Remaining {
  /** 예상: 남은 달을 견적·요청·직전 달로 셈. 없음: 남은 달이 없음(12월 말 기준).
   *  늘림: 예전 기록(closing-estlog)에만 남은 값 — 인트라넷 자료가 없을 때 12달로 늘리던 방법. 등록되지 않은 일감까지 넣는 셈이라 없앴다(사용자 2026-12-17). */
  method: "예상" | "늘림" | "없음";
  /** 인트라넷 프로젝트 자료가 없어 남은 매출·원가를 넣지 못함(판관비만). */
  noIntranet: boolean;
  /** 끝난 달 말일(장부를 센 마지막 날)과 남은 달 수. */
  basis: string; months: number;
  revenue: number; cogs: number; sga: number;
  /** 판관비 근거: 끝난 마지막 달과 그 달 금액(감가상각비 뺌). */
  sgaMonth: number; sgaMonthly: number;
  /** 판관비를 센 끝난 달(YYYYMM). 1월처럼 끝난 달이 없으면 작년 12월, 그것도 없으면 null(지금까지 속도로 채움). */
  sgaFrom: string | null;
  /** 끝난 달이 없어(1월 중) 기준일이 진행 중인 달의 날짜인가. */
  open: boolean;
  /** open 일 때 올해 지금까지 판관비(감가상각비 뺌) — 남은 판관비에서 뺀 값. */
  sgaSoFar: number;
  costBasis: CostBasis;
  projects: RemainProject[];
  /** 견적은 있는데 행사일을 몰라 넣지 못한 프로젝트 수. */
  noDate: number;
  /** 남은 판관비(sga)를 같은 근거 기간의 계정 묶음(parentCode) 비율로 나눈 것. 합 = sga(끝수는 큰 계정부터 1원씩). 경영 살핌 ② 계정별 연말 예상. */
  sgaByAccount: { code: string; amount: number }[];
  /** 계정 묶음별 판관비 연말 예상 = 올해 1/1~기준일 장부(감가상각비 뺌) + sgaByAccount. 합 = 결산 연말 어림의 판관비(감가상각비 뺌). 경영 살핌 ② 가 그대로 쓴다(다시 셈하지 않음).
   *  감가상각비·원가·영업외비용은 결산 연말 어림이 계정별로 세지 않아 여기 없다(원가는 프로젝트별 cogs 한 줄). */
  sgaYearEnd: { code: string; amount: number }[];
}

/** 기간의 판관비(감가상각비 뺌)를 계정 묶음(parentCode)마다. 남은 판관비·계정별 나눔·올해 지금까지가 같은 셈을 쓴다. */
function sgaByCode(ls: JournalLine[], from: string, to: string): Map<string, number> {
  return plSum(ls, { from, to, secs: ["판관비"], key: (x) => (inGroup(x.line.account, "depreciation") ? null : parentCode(x.line.account)) });
}

/** 올해 지금까지(ytd) 계정별 판관비에 남은 판관비 나눔을 더한 연말 예상(0 인 계정 뺌, 코드 순). */
function yearEndOf(ytd: Map<string, number>, split: { code: string; amount: number }[]): { code: string; amount: number }[] {
  const out = new Map([...ytd].map(([k, v]) => [k, Math.round(v)] as [string, number]));
  for (const a of split) out.set(a.code, (out.get(a.code) ?? 0) + a.amount);
  return [...out].filter(([, v]) => v !== 0).sort(([x], [y]) => x.localeCompare(y)).map(([code, amount]) => ({ code, amount }));
}

/** total 을 base 비율로 나눠 원 단위로(끝수 큰 쪽부터 1원씩, 합 = total). total 과 같은 부호인 계정끼리만 나눈다
 *  (근거 달의 환입처럼 반대 부호 계정은 남은 달에 되풀이된다고 보지 않음 — 섞어 나누면 계정마다 터무니없는 값이 됨). 나눌 계정이 없으면 빈 목록. */
function splitByBase(total: number, base: Map<string, number>): { code: string; amount: number }[] {
  const all = [...base].filter(([, v]) => v !== 0 && Math.sign(v) === Math.sign(total)).sort(([a], [b]) => a.localeCompare(b));
  const sum = all.reduce((n, [, v]) => n + v, 0);
  if (!total || sum === 0) return [];
  const raw = all.map(([code, v]) => ({ code, x: (total * v) / sum }));
  const out = raw.map((r) => ({ code: r.code, amount: Math.floor(r.x) }));
  let rest = total - out.reduce((n, o) => n + o.amount, 0);
  for (const i of raw.map((r, i) => ({ i, f: r.x - Math.floor(r.x) })).sort((a, b) => b.f - a.f || a.i - b.i).map((o) => o.i)) {
    if (rest <= 0) break;
    out[i]!.amount++; rest--;
  }
  return out.filter((o) => o.amount !== 0);
}

const MIN_REST = 100_000, OLD_DAYS = 180;

/** open: 끝난 달이 없어(1월 중, closing/basis.ts yearBasisDate closedOnly false) basis 가 진행 중인 달의 날짜(사용자 카드 2026-12-17: 그래도 12달로 늘리지 않고 남은 달 예상으로).
 *  그때 판관비 = 작년 12월 실제(prevLines, 감가상각비 뺌) × 12달 − 올해 지금까지. 작년 12월 장부가 없으면 지금까지 속도로 한 해를 채운다. */
export function remainingForecast(i: {
  year: number; basis: string; lines: JournalLine[]; projects: Project[]; res: ProjectResults | null; budget: BudgetRow[]; costBasis: CostBasis;
  open?: boolean; prevLines?: JournalLine[] | null;
}): Remaining {
  const open = !!i.open;
  const bm = Number(i.basis.slice(4, 6)), months = Number(i.basis.slice(0, 4)) === i.year ? 12 - bm : 0;
  const noIntranet = !i.res || !i.projects.length;
  const empty = { noIntranet, basis: i.basis, months, revenue: 0, cogs: 0, sga: 0, sgaMonth: bm, sgaMonthly: 0, sgaFrom: open ? null : i.basis.slice(0, 6), open, sgaSoFar: 0, costBasis: i.costBasis, projects: [] as RemainProject[], noDate: 0, sgaByAccount: [] as { code: string; amount: number }[], sgaYearEnd: [] as { code: string; amount: number }[] };
  // 올해 1/1~기준일 계정별 판관비(감가상각비 뺌): 연말 예상의 「지금까지」. 1월 중(open)에는 남은 판관비에서 뺄 지금까지와 같은 값이라 한 번만 센다.
  const ytd = sgaByCode(i.lines, `${i.basis.slice(0, 4)}0101`, i.basis);
  if (months <= 0) return { ...empty, method: "없음", sgaYearEnd: yearEndOf(ytd, []) };

  // 판관비(감가상각비 뺌)를 계정 묶음마다: 합은 남은 판관비의 근거, 나눔은 계정별 연말 예상의 근거(같은 기간·같은 줄).
  let base = new Map<string, number>();
  const sgaIn = (ls: JournalLine[], from: string, to: string, keep = false) => {
    const m = sgaByCode(ls, from, to);
    if (keep) base = m;
    return [...m.values()].reduce((n, v) => n + v, 0);
  };
  let sgaMonthly: number, sga: number, sgaFrom: string | null, sgaMonth = bm, sgaSoFar = 0;
  if (!open) {
    const mm = i.basis.slice(0, 6);
    sgaMonthly = sgaIn(i.lines, `${mm}01`, i.basis, true);
    sga = Math.round(sgaMonthly) * months; sgaFrom = mm;
  } else {
    base = ytd;
    const soFar = [...ytd.values()].reduce((n, v) => n + v, 0);
    sgaSoFar = Math.round(soFar);
    const dec = `${i.year - 1}12`, prev = i.prevLines ?? [];
    if (prev.some((l) => l.date.startsWith(dec))) {
      sgaMonthly = sgaIn(prev, `${dec}01`, `${dec}31`, true); sgaFrom = dec; sgaMonth = 12;
      sga = Math.max(0, Math.round(sgaMonthly) * 12 - Math.round(soFar));
    } else {
      const y = i.year, days = (Date.UTC(y + 1, 0, 1) - Date.UTC(y, 0, 1)) / 86_400_000;
      const passed = (Date.UTC(y, bm - 1, Number(i.basis.slice(6, 8))) - Date.UTC(y, 0, 1)) / 86_400_000 + 1;
      sgaMonthly = soFar; sgaFrom = null;
      sga = Math.max(0, Math.round(soFar * (days / passed)) - Math.round(soFar));
    }
  }

  const byCode = new Map(i.projects.map((p) => [p.code, p])), bRow = new Map(i.budget.map((b) => [b.code, b]));
  const yearEnd = `${i.year}1231`, oldest = addDays(i.basis, -OLD_DAYS);
  const projects: RemainProject[] = [];
  let noDate = 0;
  for (const r of i.res?.projects ?? []) {
    const p = byCode.get(r.code), b = bRow.get(r.code);
    if (!p || p.quote === null || b?.closed) continue;
    const rest = r.plan.unbilled ?? 0;
    if (rest <= MIN_REST) continue;
    if (!p.eventDate) { noDate++; continue; }
    if (p.eventDate > yearEnd || p.eventDate < oldest) continue;
    const requested = Math.round(netOfGross(r.pending.amount));
    const budgetLeft = b && b.remainExec !== null ? Math.max(0, Math.round(b.remainExec)) : null;   // 결산 남은 달 원가 「실행가」 기준은 실행가 그대로(예산 계산 바꿈과 따로, 2026-12-04)
    projects.push({ code: r.code, name: p.name, eventDate: p.eventDate, quote: p.quote, quoteFrom: p.quoteFrom ?? "견적금액", booked: Math.round(r.whole.revenue),
      revenue: Math.round(rest), requested, budgetLeft, cost: requested + (i.costBasis === "실행가" ? budgetLeft ?? 0 : 0) });
  }
  projects.sort((a, b) => b.revenue - a.revenue);
  const sum = (f: (p: RemainProject) => number) => projects.reduce((n, p) => n + f(p), 0);
  const split = splitByBase(sga, base);
  return { ...empty, method: "예상", revenue: sum((p) => p.revenue), cogs: sum((p) => p.cost), sga, sgaMonth, sgaMonthly: Math.round(sgaMonthly), sgaFrom, sgaSoFar, projects, noDate, sgaByAccount: split, sgaYearEnd: yearEndOf(ytd, split) };
}

/** 예상과 실제 대조 ②: 달마다 그달의 연말 어림을 한 줄씩 남긴다(같은 달에 다시 계산하면 덮어씀). */
export interface EstimateLog { year: number; month: string; day: string; basis: string; method: Remaining["method"]; revenue: number; pretax: number; base: number; payable: number; dep: number }
export function logEstimate(prev: EstimateLog[] | undefined, e: EstimateLog): EstimateLog[] {
  const rest = (prev ?? []).filter((x) => !(x.year === e.year && x.month === e.month));
  return [...rest, e].sort((a, b) => (a.year - b.year) || a.month.localeCompare(b.month));
}

/** 예상과 실제 대조 ①: 같은 계산(세전이익 → 세무조정 → 과세표준 → 산출세액)을 작년 장부에 돌린 값과 작년 신고서 칸. 감면·공제는 그해 답이 없어 견주지 않는다. */
export interface BackRow { label: string; calc: number | null; filed: number | null; note: string }
export function backtestRows(calc: { pretax: number; base: number; computed: number; local: number } | null, filed: { bookPretax?: number; base?: number; computed?: number; total?: number; local?: number } | null, year: number): BackRow[] {
  const f = (v: number | undefined) => (typeof v === "number" ? v : null);
  return [
    { label: "세전이익(장부)", calc: calc?.pretax ?? null, filed: f(filed?.bookPretax), note: "작년 분개장 1~12월 손익" },
    { label: "과세표준", calc: calc?.base ?? null, filed: f(filed?.base), note: "세전이익 + 장부로 셀 수 있는 세무조정" },
    { label: "산출세액", calc: calc?.computed ?? null, filed: f(filed?.computed), note: "과세표준 × 그해 세율 구간" },
    { label: "지방소득세", calc: calc?.local ?? null, filed: f(filed?.local), note: `산출세액의 ${pctT(corpLocalRate(year))}` },
    { label: "총부담세액", calc: null, filed: f(filed?.total), note: "보류: 작년 감면·공제 답이 없어 계산하지 않음" },
  ];
}
