// 올해 전망(제안서 2차 3장, 사용자 카드 2026-12-11): 한 계산으로 연말 매출·영업이익을 낮게·보통·높게 세 안으로.
//   확정 = 끝난 달까지 장부. 확보 = 결산 「연말 어림」의 남은 달 예상(closing/remaining.ts, 같은 값을 그대로 받음).
//   가정(아직 따지 않은 일감):
//     낮게 = 0.
//     보통 = 작년 장부에서 같은 날짜 뒤에 나온 매출 중, 그날까지 장부에 한 줄도 없던 프로젝트(프로젝트 코드로만 잇는다)의 몫이
//            작년 매출에서 차지한 비율만큼(인트라넷 프로젝트 목록에 등록일이 없어 장부 첫 줄로 가림, 2026-12-11).
//     높게 = 팀 목표 합까지(목표가 없거나 이미 넘었으면 보통과 같음).
//   새 일감의 이익 = 새 매출 × 올해 매출총이익률(판관비는 남은 달 예상에 이미 들어 있어 더 빼지 않는다).
import type { JournalLine } from "./journal";
import { groupOf } from "../closing/classify";

export interface NewWorkShare {
  /** 새 일감 비율(0~1). 작년 매출이 없으면 null. */
  share: number | null;
  newRevenue: number; yearRevenue: number;
  /** 작년 같은 날(YYYYMMDD). */
  cutoff: string;
}

/** prev: 작년 분개장 줄(손익 대체 전표 뺀 것). mmdd: 오늘(또는 장부 기준일)의 월일. */
export function newWorkShare(prev: JournalLine[], mmdd: string): NewWorkShare {
  const y = prev.find((l) => l.date)?.date.slice(0, 4) ?? "";
  const cutoff = `${y}${mmdd}`;
  const seen = new Set<string>();
  for (const l of prev) if (l.projectCode && l.date <= cutoff) seen.add(l.projectCode);
  let yearRevenue = 0, newRevenue = 0;
  for (const l of prev) {
    if (groupOf(l.account, l.accountName) !== "매출") continue;
    const v = l.credit - l.debit;
    yearRevenue += v;
    if (l.date > cutoff && l.projectCode && !seen.has(l.projectCode)) newRevenue += v;
  }
  return { share: yearRevenue > 0 ? newRevenue / yearRevenue : null, newRevenue, yearRevenue, cutoff };
}

export interface OutlookCase { revenue: number; operating: number }
export interface YearOutlook {
  /** 확정: 끝난 달까지 장부. */
  ytd: OutlookCase;
  low: OutlookCase; mid: OutlookCase; high: OutlookCase;
  /** 목표까지 더 따야 할 매출 = 목표 − (확정 + 확보), 0 아래는 0. 목표가 없으면 null. */
  toTarget: number | null;
  /** 보통 안의 새 일감 매출. */
  newMid: number;
}

export function yearOutlook(i: {
  ytd: OutlookCase; remain: { revenue: number; cogs: number; sga: number };
  /** 올해 매출총이익률(0~1). 모르면 0으로 본다(새 일감 이익을 더하지 않음). */
  grossMargin: number | null;
  share: number | null; target: number | null;
}): YearOutlook {
  const gm = i.grossMargin ?? 0;
  const low = { revenue: i.ytd.revenue + i.remain.revenue, operating: i.ytd.operating + i.remain.revenue - i.remain.cogs - i.remain.sga };
  const add = (c: OutlookCase, rev: number): OutlookCase => (rev > 0 ? { revenue: c.revenue + rev, operating: c.operating + rev * gm } : c);
  const s = i.share != null && i.share > 0 && i.share < 1 ? i.share : 0;
  const newMid = s ? (low.revenue * s) / (1 - s) : 0;
  const mid = add(low, newMid);
  const toTarget = i.target ? Math.max(0, i.target - low.revenue) : null;
  const high = toTarget != null && toTarget > newMid ? add(low, toTarget) : mid;
  return { ytd: i.ytd, low, mid, high, toTarget, newMid };
}

/** 대표 보고에 넘기는 올해 전망(결산 모델 outlook + 확보 프로젝트 + 지난달 전망). */
export interface ReportOutlook extends YearOutlook {
  year: number; basis: string; method: string;
  target: number | null; grossMargin: number | null;
  pattern: { share: number | null; cutoff: string };
  /** 확보(남은 달 예상)를 프로젝트별로: 팀 연말 수익률에 쓴다. */
  projects: { code: string; revenue: number; cost: number }[];
  /** 지난달 결산 「연말 어림」 기록의 연말 매출(확정 + 확보). 같은 셈이라 low.revenue 와 견준다. */
  prev: { month: string; revenue: number } | null;
}

/** 결산 연말 어림 기록(closing-estlog)에서 같은 해·이번 달(YYYYMM) 앞의 마지막 기록. */
export function prevEstimate(log: { year: number; month: string; revenue: number }[], year: number, month: string): { month: string; revenue: number } | null {
  const xs = log.filter((x) => x.year === year && x.month < month).sort((a, b) => a.month.localeCompare(b.month));
  const x = xs[xs.length - 1];
  return x ? { month: x.month, revenue: x.revenue } : null;
}

/** 팀 연말 예상 수익률(보통): 확정(팀 매출·총이익) + 그 팀 프로젝트의 확보 + 회사 보통 새 일감을 팀 낮게 매출 비율로 나눈 몫(이익 = 올해 매출총이익률). */
export function teamYearEnd(ytd: { revenue: number; gp: number }, remain: { revenue: number; cost: number }, o: { lowRevenue: number; newMid: number; grossMargin: number | null }) {
  const low = ytd.revenue + remain.revenue;
  const add = o.lowRevenue > 0 ? (o.newMid * low) / o.lowRevenue : 0;
  const revenue = low + add, gp = ytd.gp + remain.revenue - remain.cost + add * (o.grossMargin ?? 0);
  return { revenue, gp, rate: revenue ? (gp / revenue) * 100 : null };
}
