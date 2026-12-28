// 연말 어림의 「남은 몫 예상」(설계 순서 3, 사용자 승인 2026-12-01. 진행 중인 달 장부까지 반영은 사용자 카드 2026-12-24).
// 확정 = 장부에 넣은 그해 전표 전부(to, calc/statement bookedTo). 거기에 아직 없는 몫만 예상해 더한다 — 진행 중인 달에 낸 계산서를 「안 낸 매출」로 두 번 보거나 빠뜨리지 않는다.
//   매출 = 인트라넷 견적(견적금액, 없으면 사전견적) − 그 프로젝트의 장부 매출. 프로젝트 코드로만 잇는다.
//     매출이 끝난 프로젝트는 뺀다(사용자 카드 2026-12-28 「답한 대로 빼기」): 팀장 승인(정산 끝), 첫 화면에서 「이 금액으로 끝났음」이라 답한 것, 모자란 금액이 모두 다른 곳에 이미 잡힌 것(calc/billed.ts, 매출을 두 번 더하지 않게)(calc/unbilled.ts salesEnd, 계산서 미발행과 같은 한 곳). 원가는 그대로 본다.
//   원가 = 그 프로젝트의 장부에 아직 없는 지급 요청(부가세 포함 원문 ÷ 1.1, calc/budget.ts requestedNet) + 이미 냈지만 원가로 바뀌지 않은 선급금(사용자 카드 2026-12-29 「올해 원가로 더하기」).
//     「실행가」를 고르면 남은 실행가(실행가 − 이미 쓴 금액 − 요청, calc/budget.ts)도 더한다. 이미 쓴 금액 = 장부 원가 + 프로젝트 코드가 붙은 판관비 + 선급금.
//   판관비 = 장부가 다 들어온 마지막 달 다음 달부터 12월까지 달마다 (그 마지막 달의 장부 판관비 − 그 달에 이미 넣은 판관비), 넘게 썼으면 0. 감가상각비·대손상각비는 뺌(결산 때 한 해 금액을 따로 넣으므로).
//     이번 달과 지난달은 급여·카드 전표가 덜 들어와 이익이 부풀므로(사용자 2026-11-30) 다 들어온 달 수준까지 채워 본다.
//   영업외 손익은 예상하지 않는다(장부 그대로).
// 넣는 프로젝트: 행사일이 그해 말까지인 것. 남은 매출과 남은 실행가는 어림이라 행사가 끝난 달 말일의 180일 전보다 앞서거나 관리팀·대표 승인이 끝나면 넣지 않는다. 남은 매출이 100,000원 이하면 없는 것으로 보고, 남은 매출도 확실한 금액도 없이 남은 실행가만 100,000원 이하인 프로젝트도 넣지 않는다.
//   지급 요청과 선급금은 확실한 금액이라 승인이 끝났어도, 행사가 180일 넘게 지났어도, 100,000원 이하여도, 견적이 없어도 넣는다(사용자 카드 2026-12-29).
//   계산서를 다 냈어도 원가가 남았으면 원가를 넣는다(매출만 장부에 있고 원가가 빠지면 이익이 부풀므로).
import { isYearEndCost, parentCode } from "../calc/accounts";
import type { JournalLine } from "../calc/journal";
import type { Project, ProjectResults } from "../calc/projects";
import { requestedNet, type BudgetRow } from "../calc/budget";
import { addDays, addMonths } from "../calc/util";
import { provisionalFrom } from "../calc/provisional";
import { salesEnd, type InvoiceAnswer, type SalesEnd } from "../calc/unbilled";
import type { Billed } from "../calc/gapclues";
import { plSum } from "../calc/profit";
import { corpLocalRate } from "./rules";
import { cnt, pctT, wonT } from "../calc/money";

export type CostBasis = "요청" | "실행가";
export interface RemainProject {
  code: string; name: string; eventDate: string; quote: number | null; quoteFrom: string; booked: number;
  /** 남은 매출 = 견적 − 장부 매출. 매출이 끝난 프로젝트(settled)는 0. */
  revenue: number;
  /** 장부에 없는 지급 요청(공급가). */
  requested: number;
  /** 이미 냈지만 아직 원가로 바뀌지 않은 선급금(공급가). */
  prepaid: number;
  /** 남은 실행가(실행가 − 이미 쓴 금액 − 요청, 0 아래는 0). 실행가를 모르면 null. */
  budgetLeft: number | null;
  /** 금액을 못 읽어 원가에 넣지 못한 지급 요청 건수. */
  requestUnknown: number;
  /** 계산에 넣은 원가. */
  cost: number;
}
export interface Remaining {
  /** 예상: 남은 달을 견적·요청·직전 달로 셈. 없음: 남은 달이 없음(12월 말 기준).
   *  늘림: 예전 기록(closing-estlog)에만 남은 값 — 인트라넷 자료가 없을 때 12달로 늘리던 방법. 등록되지 않은 일감까지 넣는 셈이라 없앴다(사용자 2026-12-17). */
  method: "예상" | "늘림" | "없음";
  /** 인트라넷 프로젝트 자료가 없어 남은 매출·원가를 넣지 못함(판관비만). */
  noIntranet: boolean;
  /** 끝난 달 말일(비용 속도의 기준)과 그 뒤 남은 달 수(진행 중인 달 포함). */
  basis: string; months: number;
  /** 장부를 센 마지막 날(넣은 그해 전표 전부). 남은 몫은 이날까지 장부에 없는 것만. */
  to: string;
  revenue: number; cogs: number; sga: number;
  /** 판관비 근거 달과 그 달 금액(감가상각비·대손상각비 뺌), 그 금액까지 채운 달 수(근거 달 다음 달 ~ 12월). */
  sgaMonth: number; sgaMonthly: number; sgaMonths: number;
  /** 판관비 근거 달(YYYYMM): 장부가 다 들어온 마지막 달(calc/provisional.ts 잠정 달이 아님). 그 달 장부가 없으면 끝난 마지막 달. 1월처럼 끝난 달이 없으면 작년 12월, 그것도 없으면 null(지금까지 속도로 채움). */
  sgaFrom: string | null;
  /** 끝난 달이 없어(1월 중) 기준일이 진행 중인 달의 날짜인가. */
  open: boolean;
  /** 이미 장부에 넣어 남은 판관비에서 뺀 값(감가상각비·대손상각비 뺌): 남은 달 몫으로 넣은 것. open 이면 올해 지금까지 전부. */
  sgaSoFar: number;
  costBasis: CostBasis;
  projects: RemainProject[];
  /** 매출이 끝나 남은 매출에서 뺀 프로젝트와 뺀 금액(견적 − 장부 매출). why 는 calc/unbilled.ts SalesEnd. */
  settled: { code: string; name: string; amount: number; why: SalesEnd }[];
  /** 금액을 못 읽은 지급 요청이 있어 남은 원가를 다 세지 못한 프로젝트와 그 건수. */
  unknownRequests: { code: string; name: string; n: number }[];
  /** 넣을 매출·원가나 금액을 못 읽은 요청이 있는데 행사일을 몰라 넣지 못한 프로젝트 수. */
  noDate: number;
  /** 남은 판관비(sga)를 같은 근거 기간의 계정 묶음(parentCode) 비율로 나눈 것. 합 = sga(끝수는 큰 계정부터 1원씩). 경영 살핌 ② 계정별 연말 예상. */
  sgaByAccount: { code: string; amount: number }[];
  /** 계정 묶음별 판관비 연말 예상 = 올해 1/1~to 장부(감가상각비·대손상각비 뺌) + sgaByAccount. 합 = 결산 연말 어림의 판관비(감가상각비·대손상각비 뺌). 경영 살핌 ② 가 그대로 쓴다(다시 셈하지 않음).
   *  감가상각비·대손상각비·원가·영업외비용은 결산 연말 어림이 계정별로 세지 않아 여기 없다(원가는 프로젝트별 cogs 한 줄). */
  sgaYearEnd: { code: string; amount: number }[];
}

/** 기간의 판관비(감가상각비·대손상각비 뺌)를 계정 묶음(parentCode)마다. 남은 판관비·계정별 나눔·올해 지금까지가 같은 셈을 쓴다. */
function sgaByCode(ls: JournalLine[], from: string, to: string): Map<string, number> {
  return plSum(ls, { from, to, secs: ["판관비"], key: (x) => (isYearEndCost(x.line.account) ? null : parentCode(x.line.account)) });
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

/** 기준일(YYYYMMDD)의 달 뒤로 그해에 남은 달 수. 그해가 아니면 0. */
export const monthsLeft = (year: number, basis: string): number => (Number(basis.slice(0, 4)) === year ? 12 - Number(basis.slice(4, 6)) : 0);

const MIN_REST = 100_000, OLD_DAYS = 180;

/** open: 끝난 달이 없어(1월 중, closing/basis.ts yearBasisDate closedOnly false) basis 가 진행 중인 달의 날짜(사용자 카드 2026-12-17: 그래도 12달로 늘리지 않고 남은 달 예상으로).
 *  그때 판관비 = 작년 12월 실제(prevLines, 감가상각비·대손상각비 뺌) × 12달 − 올해 지금까지. 작년 12월 장부가 없으면 지금까지 속도로 한 해를 채운다. */
export function remainingForecast(i: {
  year: number; basis: string; lines: JournalLine[]; projects: Project[]; res: ProjectResults | null; budget: BudgetRow[]; costBasis: CostBasis;
  open?: boolean; prevLines?: JournalLine[] | null;
  /** 첫 화면의 계산서 답(프로젝트 코드 → 답, calc/fixes invoices). */
  invoices?: Record<string, InvoiceAnswer>;
  /** 모자란 매출이 다른 곳에 있다는 근거(프로젝트 코드 → calc/gapclues billedElsewhere). */
  billed?: ReadonlyMap<string, Billed>;
  /** 기준일(장부로 아는 마지막 날). 장부가 다 들어온 달을 가리는 데만 쓴다. 비우면 basis. */
  asOf?: string;
  /** 장부를 센 마지막 날(넣은 그해 전표 전부, bookedTo). res·budget 도 같은 날까지 센 것이어야 한다. 비우면 basis. */
  to?: string;
}): Remaining {
  const open = !!i.open, to = i.to && i.to > i.basis ? i.to : i.basis;
  const bm = Number(i.basis.slice(4, 6)), months = monthsLeft(i.year, i.basis);
  const noIntranet = !i.res || !i.projects.length;
  const empty = { noIntranet, basis: i.basis, to, months, revenue: 0, cogs: 0, sga: 0, sgaMonth: bm, sgaMonthly: 0, sgaMonths: 0, sgaFrom: open ? null : i.basis.slice(0, 6), open, sgaSoFar: 0, costBasis: i.costBasis, projects: [] as RemainProject[], settled: [] as Remaining["settled"], unknownRequests: [] as Remaining["unknownRequests"], noDate: 0, sgaByAccount: [] as { code: string; amount: number }[], sgaYearEnd: [] as { code: string; amount: number }[] };
  // 올해 1/1~to 계정별 판관비(감가상각비·대손상각비 뺌): 연말 예상의 「지금까지」. 1월 중(open)에는 남은 판관비에서 뺄 지금까지와 같은 값이라 한 번만 센다.
  const ytd = sgaByCode(i.lines, `${i.basis.slice(0, 4)}0101`, to);
  if (months <= 0) return { ...empty, method: "없음", sgaYearEnd: yearEndOf(ytd, []) };

  // 판관비(감가상각비·대손상각비 뺌)를 계정 묶음마다: 합은 남은 판관비의 근거, weight 는 계정별 연말 예상의 나눔 근거(같은 기간·같은 줄).
  const total = (m: Map<string, number>) => [...m.values()].reduce((n, v) => n + v, 0);
  let weight = new Map<string, number>();
  let sgaMonthly: number, sga: number, sgaFrom: string | null, sgaMonth = bm, sgaMonths = 12, sgaSoFar: number;
  if (!open) {
    // 근거 달 = 장부가 다 들어온 마지막 달. 지난달 비용은 이번 달 말까지 들어오므로(잠정 달) 월초에 지난달을 근거로 삼으면 남은 몫이 작게 잡힌다(2026-12-24). 작년 12월보다 앞으로는 가지 않는다(1월과 같은 근거).
    const last = addMonths(provisionalFrom(i.asOf ?? i.basis).slice(0, 6), -1), full = last < `${i.year - 1}12` ? `${i.year - 1}12` : last, src = full < `${i.year}01` ? i.prevLines ?? [] : i.lines;
    const mm = src.some((l) => l.date.startsWith(full)) ? full : i.basis.slice(0, 6), base = sgaByCode(mm === full ? src : i.lines, `${mm}01`, `${mm}31`);
    const first = mm < `${i.year}01` ? 1 : +mm.slice(4, 6) + 1;
    sgaMonthly = total(base); sgaFrom = mm; sgaMonth = +mm.slice(4, 6); sgaMonths = 13 - first; sga = 0; sgaSoFar = 0;
    const monthly = Math.round(sgaMonthly);
    // 달마다 센다: 한 달에 더 쓴 몫이 다른 달 몫을 줄이지 않게.
    for (let m = first; m <= 12; m++) {
      const ym = `${i.year}${String(m).padStart(2, "0")}`, got = sgaByCode(i.lines, `${ym}01`, `${ym}31` < to ? `${ym}31` : to), gotSum = Math.round(total(got));
      const left = monthly >= 0 ? Math.max(0, monthly - gotSum) : Math.min(0, monthly - gotSum);
      sga += left; sgaSoFar += gotSum;
      if (left) for (const c of new Set([...base.keys(), ...got.keys()])) weight.set(c, (weight.get(c) ?? 0) + (base.get(c) ?? 0) - (got.get(c) ?? 0));
    }
  } else {
    const soFar = total(ytd);
    sgaSoFar = Math.round(soFar);
    const dec = `${i.year - 1}12`, prev = i.prevLines ?? [];
    if (prev.some((l) => l.date.startsWith(dec))) {
      weight = sgaByCode(prev, `${dec}01`, `${dec}31`);
      sgaMonthly = total(weight); sgaFrom = dec; sgaMonth = 12;
      sga = Math.max(0, Math.round(sgaMonthly) * 12 - sgaSoFar);
    } else {
      const y = i.year, days = (Date.UTC(y + 1, 0, 1) - Date.UTC(y, 0, 1)) / 86_400_000;
      const passed = (Date.UTC(y, bm - 1, Number(i.basis.slice(6, 8))) - Date.UTC(y, 0, 1)) / 86_400_000 + 1;
      // 속도는 기준일까지 장부로(뒤 날짜로 미리 넣은 전표를 며칠 치로 보면 부풀음), 뺄 지금까지는 넣은 전표 전부.
      weight = ytd;
      sgaMonthly = total(sgaByCode(i.lines, `${y}0101`, i.basis)); sgaFrom = null;
      sga = Math.max(0, Math.round(sgaMonthly * (days / passed)) - sgaSoFar);
    }
  }

  const byCode = new Map(i.projects.map((p) => [p.code, p])), bRow = new Map(i.budget.map((b) => [b.code, b]));
  const yearEnd = `${i.year}1231`, oldest = addDays(i.basis, -OLD_DAYS);
  const projects: RemainProject[] = [], settled: Remaining["settled"] = [], unknownRequests: Remaining["unknownRequests"] = [];
  let noDate = 0;
  for (const r of i.res?.projects ?? []) {
    const p = byCode.get(r.code), b = bRow.get(r.code);
    if (!p) continue;
    // 오래된 행사(180일)의 남은 매출·남은 실행가는 더 생기지 않을 어림이라 보지 않는다. 지급 요청·선급금은 금액이 확실해 그대로 본다.
    const done = !!b?.closed || !!p.eventDate && p.eventDate < oldest;
    const rest = done ? 0 : r.plan.unbilled ?? 0, unbilled = rest > MIN_REST ? Math.round(rest) : 0;
    const why = unbilled && p.quote !== null ? salesEnd({ quote: p.quote, revenue: r.whole.revenue, leadDone: !!b?.leadDone, billed: i.billed?.get(r.code), ...(i.invoices?.[r.code] ? { answer: i.invoices[r.code]! } : {}) }) : null;
    const revenue = why ? 0 : unbilled;
    const requested = requestedNet(r), prepaid = Math.round(r.prepaid.amount), sure = requested + prepaid;
    // 결산 남은 원가 「실행가」 기준은 실행가 그대로(예산 계산 바꿈과 따로, 2026-12-04). 팀장 승인 프로젝트는 정산이 끝난 것이라 남은 실행가가 없다(사용자 2026-12-04, 예상 출금과 같은 규칙).
    const budgetLeft = b?.leadDone || done ? 0 : !b || b.remainExec === null || p.quote === null ? null : Math.max(0, Math.round(b.remainExec));
    const cost = sure + (i.costBasis === "실행가" ? budgetLeft ?? 0 : 0);
    // 넣을지는 매출을 빼기 전 금액으로 정한다: 매출을 뺐다고 작은 원가까지 빠지지 않게.
    const none = !unbilled && !sure && cost <= MIN_REST || !revenue && !cost;
    const unread = b?.requestUnknown ?? 0;
    if (none && !why && !unread || p.quote === null && !sure && !unread) continue;
    if (!p.eventDate) { if (!none || unread) noDate++; continue; }
    if (p.eventDate > yearEnd) continue;
    if (unread) unknownRequests.push({ code: r.code, name: p.name, n: unread });
    if (why) settled.push({ code: r.code, name: p.name, amount: unbilled, why });
    if (none) continue;
    projects.push({ code: r.code, name: p.name, eventDate: p.eventDate, quote: p.quote, quoteFrom: p.quoteFrom ?? "견적금액", booked: Math.round(r.whole.revenue), revenue, requested, prepaid, budgetLeft, requestUnknown: unread, cost });
  }
  projects.sort((a, b) => b.revenue - a.revenue || b.cost - a.cost);
  const sum = (f: (p: RemainProject) => number) => projects.reduce((n, p) => n + f(p), 0);
  const split = splitByBase(sga, weight);
  return { ...empty, method: "예상", revenue: sum((p) => p.revenue), cogs: sum((p) => p.cost), sga, sgaMonth, sgaMonthly: Math.round(sgaMonthly), sgaMonths, sgaFrom, sgaSoFar, projects, settled, unknownRequests, noDate, sgaByAccount: split, sgaYearEnd: yearEndOf(ytd, split) };
}

/** 남은 원가에 넣은 것 한 줄(법인세 예상 표·잔여 월 예상이 함께 씀). */
export const cogsHow = (basis: CostBasis | undefined) => `장부에 없는 지급 요청 + 선급금${basis === "실행가" ? " + 남은 실행가" : ""}`;

/** 남은 판관비를 센 방법 한 줄(법인세 예상 표·잔여 월 예상이 함께 씀). 1월처럼 끝난 달이 없으면 작년 12월 × 12달 − 올해 지금까지(없으면 지금까지 속도). */
export function sgaHow(r: Pick<Remaining, "basis" | "open" | "sgaFrom" | "sgaMonthly" | "sgaMonths" | "sgaSoFar">): string {
  const bm = +r.basis.slice(4, 6), won = (n: number) => wonT(n, "모름");
  const from = r.sgaFrom ? `${r.sgaFrom.slice(0, 4) < r.basis.slice(0, 4) ? `${r.sgaFrom.slice(0, 4)}년 ` : ""}${+r.sgaFrom.slice(4, 6)}월` : "";
  if (!r.open) return `${from} 실제 ${won(r.sgaMonthly)} × ${cnt(r.sgaMonths)}달${r.sgaSoFar ? ` − 이미 장부에 넣은 ${won(r.sgaSoFar)}(달마다 빼고, 넘게 쓴 달은 0원)` : ""}`;
  if (r.sgaFrom) return `${from} 실제 ${won(r.sgaMonthly)} × 12달 − ${bm}월 지금까지 ${won(r.sgaSoFar)}`;
  return `${bm}월 지금까지 ${won(r.sgaMonthly)}을 한 해로 늘린 값 − 지금까지 ${won(r.sgaSoFar)}(작년 12월 장부 없음)`;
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
