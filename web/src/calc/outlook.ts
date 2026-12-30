import type { Remaining } from "../closing/remaining";
import { opProfitCogs, profitPct } from "./profit";
// 올해 전망(제안서 2차 3장, 사용자 카드 2026-12-11): 연말 매출·영업이익 = 확정 + 확보.
//   확정 = 장부에 넣은 그해 전표 전부(사용자 카드 2026-12-24, 예전엔 끝난 달까지). 확보 = 결산 「연말 어림」의 남은 몫 예상(closing/remaining.ts, 같은 값을 그대로 받음).
//   인트라넷에는 확정된 프로젝트만 등록하므로 등록된 프로젝트만 넣고, 아직 등록되지 않은 새 일감은 어림해 넣지 않는다
//   (사용자 2026-12-17 「새 일감은 넣지 마」 — 예전의 작년 비율 「보통」·팀 목표까지 「높게」를 없앰).
export interface OutlookCase { revenue: number; operating: number }
export interface YearOutlook {
  /** 확정: 넣은 그해 장부 전부. */
  ytd: OutlookCase;
  /** 연말 전망 = 확정 + 확보. */
  end: OutlookCase;
  /** 목표까지 더 따야 할 매출 = 목표 − 연말 전망 매출, 0 아래는 0. 목표가 없으면 null. */
  toTarget: number | null;
}

export function yearOutlook(i: { ytd: OutlookCase; remain: { revenue: number; cogs: number; sga: number }; target: number | null }): YearOutlook {
  const end = { revenue: i.ytd.revenue + i.remain.revenue, operating: i.ytd.operating + opProfitCogs(i.remain) };
  return { ytd: i.ytd, end, toTarget: i.target ? Math.max(0, i.target - end.revenue) : null };
}

/** 지난 연말 어림 기록 한 건. payable = 그때의 더 낼 법인세(연말 예상). */
export interface PrevEstimate { month: string; revenue: number; payable: number | null }

/** 대표 보고에 넘기는 올해 전망(결산 모델 outlook + 확보 프로젝트 + 지난달 전망). */
export interface ReportOutlook extends YearOutlook {
  /** basis: 확정을 센 마지막 날(결산 st.to). */
  year: number; basis: string; method: string;
  target: number | null;
  /** 확보(남은 달 예상)를 프로젝트별로: 팀 연말 수익률에 쓴다. */
  projects: { code: string; revenue: number; cost: number }[];
  /** 지난달 결산 「연말 어림」 기록의 연말 매출(확정 + 확보). 같은 셈이라 end.revenue 와 견준다. */
  prev: PrevEstimate | null;
  /** 근거(경영관리 보고): 확정의 매출·원가·판관비와 남은 몫 예상. 위 숫자를 낸 그 값 그대로. */
  from?: { revenue: number; cogs: number; sga: number; remain: Remaining };
}

/** 결산 연말 어림 기록(closing-estlog)에서 같은 해·이번 달(YYYYMM) 앞의 마지막 기록.
 *  예전 「늘림」 기록(12달로 늘려 등록되지 않은 일감까지 넣은 값)은 지금 전망(확정 + 확보)과 셈이 달라 견주지 않는다. */
export function prevEstimate(log: { year: number; month: string; revenue: number; payable?: number | null; method?: string }[], year: number, month: string): PrevEstimate | null {
  const xs = log.filter((x) => x.year === year && x.month < month && x.method !== "늘림").sort((a, b) => a.month.localeCompare(b.month));
  const x = xs[xs.length - 1];
  return x ? { month: x.month, revenue: x.revenue, payable: x.payable ?? null } : null;
}

/** 팀 연말 예상 수익률: 확정(팀 매출·총이익) + 그 팀 프로젝트의 확보(새 일감 없음, 사용자 2026-12-17). */
/** 한 팀이 확보한 남은 달 몫 = 그 팀 프로젝트의 남은 매출·원가 합(대표 보고 전망·내년 예산 기준이 함께 씀). */
export function teamRemain(projects: readonly { code: string; revenue: number; cost: number }[], mine: (code: string) => boolean) {
  const ps = projects.filter((p) => mine(p.code));
  return { revenue: ps.reduce((n, p) => n + p.revenue, 0), cost: ps.reduce((n, p) => n + p.cost, 0) };
}
export function teamYearEnd(ytd: { revenue: number; gp: number }, remain: { revenue: number; cost: number }) {
  const revenue = ytd.revenue + remain.revenue, gp = ytd.gp + remain.revenue - remain.cost;
  return { revenue, gp, rate: profitPct(revenue, gp) };
}
