import { seoulIso, seoulMidnight } from "./calc/util";
// 자료 수집 항목별 받기·받을 때 추천(사용자 2026-12-08: 「한 번만 받아도 되는 걸 매번 받을 필요가 없다」).
// 확장 단계(extension/src/auto-lib.js STEPS)를 함께 받아야 하는 것끼리 12묶음으로 나누고, 묶음마다 받는 주기를 둔다.
// 주기 규칙은 docs/rules/data.md 「자료 수집 묶음·받는 주기」. 날짜는 서울 기준.

export type Every = "day" | "week" | "month" | "year";

/** 자료가 쓰이는 보고. page = 실제 자료 대조 검사(report/realcheck.ts)의 화면 이름 앞머리: dataSheet.test 가 자료를 빼 보고 달라지는 보고가 use 안에 있는지 본다. */
export const REPORTS = [
  { id: "week", name: "주간", page: "대표 주간" }, { id: "month", name: "월간", page: "대표 월간" }, { id: "year", name: "연간", page: "대표 연간" }, { id: "team", name: "팀장", page: "팀-" },
] as const;
export type ReportId = (typeof REPORTS)[number]["id"];
const ALL: ReportId[] = ["week", "month", "year", "team"], CEO: ReportId[] = ["week", "month", "year"];

export interface CollectGroup {
  key: string;
  label: string;
  /** 이름 옆 작은 글자(없으면 빈칸). */
  sub: string;
  /** 확장에 넘길 단계 이름. */
  steps: string[];
  /** 이 묶음이 채우는 자료(받은 시각을 볼 곳). */
  sources: string[];
  /** 받을 때 확장이 새해 자료가 오면 예전 해 것을 옮겨 두는 자리(확장 0.11.21, 작년 초기이월). 따로 받지 않아 받을 때 판단에는 쓰지 않는다. */
  moved?: string[];
  every: Every;
  /** 화면의 「받는 주기」 글자. */
  everyLabel: string;
  /** "newest": 첫 자료만 꼭 있어야 하고, 받은 때는 있는 자료 중 가장 최근(작년 분개장: 시산표가 그대로면 분개장은 다시 받지 않으므로). 없으면 가장 오래된 것. */
  by?: "newest";
  /** 이 자료를 쓰는 보고. "closing" = 보고서에는 없고 결산·세금 화면에만 쓴다. */
  use: readonly (ReportId | "closing")[];
}

export const COLLECT_GROUPS: CollectGroup[] = [
  { key: "journal", label: "위하고 분개장 · 합계잔액시산표", sub: "함께 받음(같은 때여야 맞춰 봄)", steps: ["journal", "trial_balance"], sources: ["wehago_journal", "wehago_trial_balance"], every: "day", everyLabel: "매일", use: ALL },
  { key: "plan", label: "위하고 자금계획", sub: "목록·상세", steps: ["plan"], sources: ["wehago_plan", "wehago_plan_detail"], every: "day", everyLabel: "매일", use: CEO },
  // 올해 ± 1년(사용자 2026-12-17): 지급요청은 작년·내년 목록도 매일(상세는 세 해 요청을 함께 읽으므로 맨 뒤), 프로젝트는 작년 목록도 매일(1월에 작년 프로젝트 정산이 이어짐).
  { key: "pay", label: "인트라넷 지급 요청 · 상세", sub: "작년·올해·내년", steps: ["intranet_payments", "intranet_payments_prev", "intranet_payments_next", "intranet_payment_details"], sources: ["intranet_payments", "intranet_payments_prev", "intranet_payments_next", "intranet_payment_details"], every: "day", everyLabel: "매일", use: CEO },
  { key: "proj", label: "인트라넷 프로젝트 목록", sub: "작년·올해", steps: ["intranet_projects", "intranet_projects_prev"], sources: ["intranet_projects", "intranet_projects_prev"], every: "day", everyLabel: "매일", use: ALL },
  { key: "card", label: "위하고 신용카드(카드사 매입)", sub: "", steps: ["card"], sources: ["wehago_card"], every: "week", everyLabel: "매주", use: CEO },
  { key: "projnext", label: "인트라넷 프로젝트 목록(내년)", sub: "", steps: ["intranet_projects_next"], sources: ["intranet_projects_next"], every: "week", everyLabel: "매주", use: ["month", "year", "team"] },
  { key: "hr", label: "위하고 인사 5종", sub: "급여·사원별 공제 조건·사업소득·기타소득·원천세 신고", steps: ["payroll", "staff", "biz_income", "other_income", "wht_filings"], sources: ["wehago_payroll", "wehago_staff", "wehago_biz_income", "wehago_other_income", "wehago_wht_filings"], every: "month", everyLabel: "매달 1~9일", use: ["closing"] },
  { key: "loans", label: "위하고 차입금현황", sub: "", steps: ["loans"], sources: ["wehago_loans"], every: "month", everyLabel: "매달", use: CEO },
  { key: "fixed", label: "위하고 고정자산관리대장", sub: "", steps: ["fixed_assets"], sources: ["wehago_fixed_assets"], every: "month", everyLabel: "매달", use: ["closing"] },
  { key: "close", label: "위하고 재무상태표 · 이익잉여금처분계산서", sub: "올해·작년", steps: ["close_bs", "close_surplus"], sources: ["wehago_bs", "wehago_surplus"], every: "month", everyLabel: "매달", use: ["closing"] },
  { key: "prev", label: "위하고 작년 분개장 · 작년 말 시산표", sub: "여럿을 함께 받을 때는 작년 시산표 금액이 그대로면 분개장을 다시 받지 않고, 이 줄의 「받기」는 늘 새로 받음", steps: ["journal_prev"], sources: ["wehago_journal_prev", "wehago_trial_balance_prev"], every: "year", everyLabel: "해마다 1~3월", by: "newest", use: ALL },
  { key: "opening", label: "위하고 거래처별초기이월", sub: "계정별 금액(거래처별 값은 작년 장부로 계산)", steps: ["opening"], sources: ["wehago_opening"], moved: ["wehago_opening_trade", "wehago_opening_prev", "wehago_opening_trade_prev"], every: "year", everyLabel: "해마다 1~3월", use: CEO },
];

/** 인트라넷의 작년·내년 목록(단계 이름 = 자료 이름): 받는 동안 인트라넷 화면의 연도 칸이 잠시 그 해로 바뀌므로, 매시간 자동 수집에서는 하루 한 번만 받는다(손으로 받을 때는 늘).
 *  받는 쪽(extension/src/autorun.js)과 보이는 쪽(아래 last)이 이 목록 하나를 쓴다. */
export const ONCE_A_DAY: ReadonlySet<string> = new Set(["intranet_projects_next", "intranet_projects_prev", "intranet_payments_next", "intranet_payments_prev"]);

/** 따로 받지 않고 해가 바뀔 때 옮겨 두는 자리. */
export const MOVED_SOURCES: ReadonlySet<string> = new Set(COLLECT_GROUPS.flatMap((g) => g.moved ?? []));

export interface CollectPlanRow extends CollectGroup {
  /** 화면의 「마지막 받은 때」(ISO): 매시간 받는 자료 중 가장 오래 전에 받은 때(by "newest" 면 가장 최근). 하루 한 번만 받는 목록(ONCE_A_DAY)은 넣지 않는다. 없으면 빈칸. */
  last: string;
  /** 받을 때인지·못 받은 것이 남았는지 따지는 때: 하루 한 번만 받는 목록까지 넣은 묶음 전체. */
  oldest: string;
  due: boolean;
  /** 다음 받을 날(서울 YYYY-MM-DD). 받을 때면 오늘. */
  next: string;
}

const DAY = 86_400_000;
/** 서울 날짜 YYYY-MM-DD. */
export const seoulDay = (t: number) => seoulIso(t);
/** 오래된 자료 = 받은 서울 날짜가 오늘(서울)보다 앞(사용자 카드 2026-12-17: 24시간이 아니라 날짜가 바뀌면). 읽을 수 없는 시각은 false. */
export function isOldData(iso: string, now = Date.now()): boolean {
  const t = Date.parse(iso);
  return !isNaN(t) && seoulDay(t) < seoulDay(now);
}
/** 서울 YYYY-MM-DD 의 0시(UTC 밀리초). */
const firstOfNextMonth = (d: string) => { const y = +d.slice(0, 4), m = +d.slice(5, 7); return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`; };

/** 묶음 하나가 받을 때인지와 다음 받을 날. lastT: 받은 시각(밀리초), now: 지금. */
function dueOf(every: Every, lastT: number, now: number): { due: boolean; next: string } {
  const today = seoulDay(now), lastDay = seoulDay(lastT);
  let next: string;
  if (every === "day") next = seoulDay(seoulMidnight(lastDay) + DAY);
  else if (every === "week") next = seoulDay(lastT + 7 * DAY);
  else if (every === "month") next = firstOfNextMonth(lastDay);
  else {
    // 해마다: 1~3월(작년 장부 마감 무렵)엔 달마다, 4월부터는 그해 4월 1일 뒤 한 번. 그 뒤 다음은 이듬해 1월 1일.
    const y = +lastDay.slice(0, 4), m = +lastDay.slice(5, 7);
    next = m <= 3 ? firstOfNextMonth(lastDay) : `${y + 1}-01-01`;
  }
  // 「다음 받을 날」(서울) 0시가 되면 받을 때.
  const due = today >= next;
  return { due, next };
}

/** lastBySource: 자료 이름 → 받은 시각(ISO). 묶음마다 주기·상태·다음 받을 날. */
export function collectPlan(lastBySource: Record<string, string | undefined>, now: Date = new Date()): CollectPlanRow[] {
  const t = now.getTime(), today = seoulDay(t);
  return COLLECT_GROUPS.map((g) => {
    const times = g.sources.map((s) => lastBySource[s]).map((v) => (v ? Date.parse(v) : NaN));
    const newest = g.by === "newest";
    if (newest ? Number.isNaN(times[0]!) : times.some((x) => Number.isNaN(x))) return { ...g, last: "", oldest: "", due: true, next: today };
    const have = times.filter((x) => !Number.isNaN(x));
    const i = times.indexOf(newest ? Math.max(...have) : Math.min(...have));
    const hourly = times.filter((_, k) => !ONCE_A_DAY.has(g.sources[k]!));
    const shown = newest || !hourly.length ? i : times.indexOf(Math.min(...hourly));
    const { due, next } = dueOf(g.every, times[i]!, t);
    return { ...g, last: lastBySource[g.sources[shown]!]!, oldest: lastBySource[g.sources[i]!]!, due, next: due ? today : next };
  });
}

/** 받을 때 된 묶음의 확장 단계 이름(표 순서). */
export const dueSteps = (rows: CollectPlanRow[]) => rows.filter((r) => r.due).flatMap((r) => r.steps);


/** 자료 이름과 어디서 받는지. */
export const nameOf = (label: string): [string, string] => { const m = /^(위하고|인트라넷) (.+)$/.exec(label); return m ? [m[2]!, m[1]!] : [label, ""]; };

/** 보고 전 확인표의 한 줄(사용자 카드 2026-12-29): 그 보고가 쓰는 자료 가운데 매주·매달·해마다 받는 것이 받는 주기를 넘겼을 때만. 매일 받는 자료는 「판단 보류」(calc/freshness.ts)가 본다. 없으면 "". */
export function lateText(report: ReportId, lastBySource: Record<string, string | undefined>, now: Date = new Date()): string {
  const late = collectPlan(lastBySource, now).filter((r) => r.due && r.every !== "day" && r.use.includes(report));
  const days = (iso: string) => Math.round((seoulMidnight(seoulDay(now.getTime())) - seoulMidnight(seoulDay(Date.parse(iso)))) / DAY);
  return late.length ? `받는 주기를 넘긴 자료: ${late.map((r) => `${nameOf(r.label)[0]} ${r.last ? `${days(r.last)}일 전 받음` : "아직 받지 않음"}(${r.everyLabel})`).join(", ")}` : "";
}

/** 표에 적는 「쓰는 보고」. */
export const useText = (g: Pick<CollectGroup, "use">): string => (g.use.includes("closing") ? "결산·세금" : g.use.length === REPORTS.length ? "모든 보고" : REPORTS.filter((r) => g.use.includes(r.id)).map((r) => r.name).join(", "));

/** 묶음 받기(사용자 2026-12-08 「매일·매주·매달 묶음 받기」): 큰 주기 묶음은 작은 주기를 품는다(매주 = 매일 + 매주, 매달 = 매주 + 매달).
 *  해마다 묶음(작년 분개장·초기이월)은 줄 「받기」·「받을 때 된 것 받기」로만. */
export const BUNDLES: { every: Exclude<Every, "year">; label: string }[] = [
  { every: "day", label: "매일 묶음" }, { every: "week", label: "매주 묶음" }, { every: "month", label: "매달 묶음" },
];
const RANK_OF: Record<Every, number> = { day: 0, week: 1, month: 2, year: 3 };
export const bundleGroups = (every: Exclude<Every, "year">) => COLLECT_GROUPS.filter((g) => RANK_OF[g.every] <= RANK_OF[every]);
export const bundleSteps = (every: Exclude<Every, "year">) => bundleGroups(every).flatMap((g) => g.steps);
