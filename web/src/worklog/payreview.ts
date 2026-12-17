// 지급요청서 관리팀 승인 건수(사용자 2026-11-30 「입력 습관·업무 성과에 반영할 것」 → 다).
// 기준: 인트라넷 지급요청 원문. 관리팀이 승인한 것(payStage 「관리팀 승인함」·「승인 끝남」), 번호로 한 번씩.
// 관리팀 칸 「반려」와 삭제 칸 「Y」는 대표 승인 전에 보이는 단추 글자라 반려·삭제가 아니다(사용자 2026-12-04).
// 날짜(사용자 카드 2026-12-01 「승인 확인한 날로 세기」): 원문에 승인 날짜 칸이 없어, 수집할 때 처음 관리팀 승인으로 본 날(서울)을
// 요청별로 업무일지에 남겨(payApproved) 그날로 센다. 이 기능 전에 이미 승인돼 있던 건(처음 기록할 때 있던 것)은 등록일 그대로.
// 요청은 quo_num 열쇠(calc/payreq.ts)로 구분한다. 목록 번호는 다시 매겨져(2026-12-17 확인) 같은 요청을 또 세거나 다른 요청에 날을 붙였다.
// 예전에 번호로 남긴 날은 처음 다시 기록할 때 한 번 열쇠로 옮긴다(2026년 목록 번호 기준, 지금 목록에 없는 번호는 그대로 둠).
import type { RawRow } from "../calc/journal";
import { payStage } from "../calc/approval";
import { legacyPayIndex, payReg, payReqKey } from "../calc/payreq";
import { toIso } from "../calc/util";
import type { Worklog } from "./model";

// dates = 등록일 YYYY-MM-DD, regs = 요청 열쇠 → 등록일, legacy = 2026년 목록 번호 → 요청 열쇠(예전 기록 옮기기)
export interface PayReviews { dates: string[]; asOf: string | null; regs?: Record<string, string>; legacy?: Record<string, string> }
const str = (v: unknown) => (v == null ? "" : String(v).trim());

export function payReviewsFrom(rows: RawRow[], asOf: string | null = null): PayReviews {
  const by = new Map<string, string>();
  for (const r of rows) {
    const key = payReqKey(r), d = payReg(r);
    const st = payStage(r);
    if (!key || !d || (st !== "관리팀 승인함" && st !== "승인 끝남")) continue;
    if (!by.has(key)) by.set(key, toIso(d));
  }
  const legacy = legacyPayIndex(rows);
  return { dates: [...by.values()].sort(), asOf, regs: Object.fromEntries(by), ...(Object.keys(legacy).length ? { legacy } : {}) };
}
/** 요청별 승인 확인일: 남긴 날이 있으면 그날, 없으면 등록일. */
/** 관리팀 승인 확인한 날 기록: 같은 열쇠는 먼저 확인한 날이 이긴다. 다른 기기와 합치기(store.ts)·예전 번호 열쇠 옮기기가 함께 쓴다. */
export function keepEarlier(o: Record<string, string>, key: string, day: string): void {
  if (!o[key] || day < o[key]!) o[key] = day;
}
export function approvalDates(p: PayReviews, seen?: Record<string, string>): string[] {
  if (!p.regs) return p.dates;
  return Object.entries(p.regs).map(([no, reg]) => seen?.[no] ?? reg).sort();
}
export const payReviewCount = (p: PayReviews, start: string, end: string, seen?: Record<string, string>) => approvalDates(p, seen).filter((d) => d >= start && d <= end).length;
/** 수집본의 관리팀 승인 요청 중 아직 안 남긴 것을 seenDay(수집한 날, 서울)로 남긴다. 처음(남긴 게 없을 때)은 모두 등록일로 남긴다(소급해서 오늘로 몰리지 않게).
 *  바뀐 게 없으면 같은 객체. */
export function recordPayApprovals(wl: Worklog, p: PayReviews, seenDay: string): Worklog {
  const first = !wl.payApproved, add: Record<string, string> = {};
  // 예전(번호) 기록 옮기기. 같은 열쇠가 이미 있으면 먼저 확인한 날.
  let moved = false;
  const have: Record<string, string> = {};
  for (const [k, v] of Object.entries(wl.payApproved ?? {})) {
    const nk = /^\d+$/.test(k) ? p.legacy?.[k] : undefined;
    if (nk) moved = true;
    const key = nk ?? k;
    keepEarlier(have, key, v);
  }
  for (const [key, reg] of Object.entries(p.regs ?? {})) if (!(key in have)) add[key] = first || reg > seenDay ? reg : seenDay;
  return Object.keys(add).length || moved ? { ...wl, payApproved: { ...have, ...add } } : wl;
}

let current: PayReviews | null = null;
export const setPayReviews = (p: PayReviews | null) => { current = p; };
export const getPayReviews = () => current;
