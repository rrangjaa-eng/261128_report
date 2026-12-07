// 정합성 점검. 자료가 모자라 판단할 수 없으면 'unknown' — 모르는 값을 0 으로 보고 'ok' 라 하지 않는다.
import { readPair } from "./money";
import { accountBalances, type OpeningEntry } from "./ledger";
import { groupOf } from "./accounts";
import type { JournalLine, RawRow } from "./journal";

export type CheckStatus = "ok" | "fail" | "unknown";
export interface CheckResult {
  id: string;
  status: CheckStatus;
  title: string;
  detail: string;
  /** 화면 이름·짧은 설명(report/model.ts Check 와 같음). title·detail 은 확인함 열쇠라 그대로 둔다. */
  label?: string;
  brief?: string;
  rows?: Record<string, string | number | null>[];
}

// 원 단위 금액 합에서 생길 수 있는 부동소수 찌꺼기만 무시한다(사실상 0원 차이).
const EPS = 1e-6;
const same = (a: number, b: number) => Math.abs(a - b) < EPS;
const round = (n: number) => Math.round(n * 100) / 100 + 0;
const iso = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;

/**
 * 시산표 대사: 기준일(asOf, YYYYMMDD 포함)까지 앞 세 자리 묶음마다 (초기이월 + 분개장 증감) 잔액 = 시산표 llp − rrp.
 * 시산표는 cd_acctit 가 5자리 숫자인 줄만 계정으로 본다(그 밖은 묶음·합계 줄).
 * 한쪽에만 있는 계정은 다른 쪽 잔액이 0 이 아닐 때 어긋남. 시산표 금액을 못 읽은 계정은 unknown.
 * opening·trial 이 없거나(null) 시산표에 계정 줄이 하나도 없으면 unknown.
 */
export function trialBalanceMatch(
  opening: OpeningEntry[] | null, lines: JournalLine[], trial: RawRow[] | null, asOf: string,
): CheckResult {
  const id = "trial-balance", title = "시산표와 계정 잔액";
  if (!opening) return { id, status: "unknown", title, detail: "초기이월 자료가 없어 맞춰 볼 수 없습니다." };
  const accountRows = (trial ?? []).filter((t) => /^\d{5}$/.test(String(t.cd_acctit ?? "").trim()));
  if (!accountRows.length) return { id, status: "unknown", title, detail: "시산표 자료가 없어 맞춰 볼 수 없습니다." };

  // 시산표는 앞 세 자리 묶음(64300)에 세목(64301~)을 합쳐 보이므로 묶음끼리 맞춘다(accounts.ts 가정 4).
  // 묶음은 상위 코드(64300)로 부른다.
  const key = (code: string) => `${groupOf(code) ?? code}00`;
  const computed = new Map<string, { balance: number }>();
  for (const [code, b] of accountBalances(opening, lines, asOf)) {
    const k = key(code), prev = computed.get(k);
    computed.set(k, { balance: (prev?.balance ?? 0) + b.balance });
  }
  const trialBal = new Map<string, number | null>();
  for (const t of accountRows) {
    const code = key(String(t.cd_acctit).trim());
    const p = readPair(t.llp, t.rrp);
    const v = "error" in p ? null : p.debit - p.credit;
    const prev = trialBal.get(code);
    trialBal.set(code, prev === null || v === null ? null : (prev ?? 0) + v);
  }

  const codes = [...new Set([...computed.keys(), ...trialBal.keys()])].sort();
  const bad: NonNullable<CheckResult["rows"]> = [];
  let fails = 0, unknowns = 0;
  for (const code of codes) {
    const c = computed.get(code)?.balance ?? 0; // 분개장·초기이월에 없는 계정은 잔액 0(자료에 움직임이 없음)
    if (!trialBal.has(code)) {
      if (same(c, 0)) continue;
      fails++; bad.push({ account: code, computed: round(c), trial: null, diff: null });
      continue;
    }
    const t = trialBal.get(code)!;
    if (t === null) { unknowns++; bad.push({ account: code, computed: round(c), trial: null, diff: null }); continue; }
    if (!same(c, t)) { fails++; bad.push({ account: code, computed: round(c), trial: round(t), diff: round(c - t) }); }
  }
  const asOfIso = iso(asOf);
  if (fails) return { id, status: "fail", title, detail: `${asOfIso} 기준 ${fails}개 계정이 시산표와 다릅니다.${unknowns ? ` (${unknowns}개는 시산표 금액을 읽지 못함)` : ""}`, rows: bad };
  if (unknowns) return { id, status: "unknown", title, detail: `${asOfIso} 기준 ${unknowns}개 계정의 시산표 금액을 읽지 못해 판단할 수 없습니다.`, rows: bad };
  return { id, status: "ok", title, detail: `${asOfIso} 기준 ${codes.length}개 계정이 모두 시산표와 같습니다.` };
}

/** 전표(da_date + no_acct)마다 차변 합 = 대변 합. */
export function voucherBalanced(lines: JournalLine[]): CheckResult {
  const id = "voucher-balanced", title = "전표 차변·대변 합";
  if (!lines.length) return { id, status: "unknown", title, detail: "분개장 행이 없습니다." };
  const by = new Map<string, { date: string; voucher: string; debit: number; credit: number }>();
  for (const l of lines) {
    const k = `${l.date}\u0000${l.voucher}`;
    let v = by.get(k);
    if (!v) { v = { date: l.date, voucher: l.voucher, debit: 0, credit: 0 }; by.set(k, v); }
    v.debit += l.debit; v.credit += l.credit;
  }
  const bad = [...by.values()].filter((v) => !same(v.debit, v.credit))
    .map((v) => ({ date: v.date, voucher: v.voucher, debit: round(v.debit), credit: round(v.credit), diff: round(v.debit - v.credit) }));
  if (bad.length) return { id, status: "fail", title, detail: `전표 ${by.size}개 중 ${bad.length}개가 차변·대변 합이 다릅니다.`, rows: bad };
  return { id, status: "ok", title, detail: `전표 ${by.size}개 모두 차변·대변 합이 같습니다.` };
}

/** 받은 줄 수 = 원본이 알려 준 줄 수. 알려 준 수가 없으면 unknown. */
export function countMatch(received: number, reported?: number | null): CheckResult {
  const id = "count-match", title = "수집 행 수";
  if (reported === undefined || reported === null) return { id, status: "unknown", title, detail: `${received.toLocaleString("ko-KR")}행 받음. 원본 전체 행 수를 알 수 없어 비교할 수 없습니다.` };
  if (received === reported) return { id, status: "ok", title, detail: `원본 ${reported.toLocaleString("ko-KR")}행을 모두 받았습니다.` };
  return { id, status: "fail", title, detail: `원본 ${reported.toLocaleString("ko-KR")}행 중 ${received.toLocaleString("ko-KR")}행을 받았습니다.` };
}

const utc = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8));
const ymd = (t: number) => new Date(t).toISOString().slice(0, 10).replace(/-/g, "");

/**
 * from 다음 날부터 to 까지(to 포함) 영업일 수. 영업일 = 토·일과 holidays(YYYYMMDD)를 뺀 날.
 * 가정: 공휴일은 holidays 로 주지 않으면 세지 않는다(평일로 봄). to ≤ from 이면 0.
 */
export function businessDaysBetween(from: string, to: string, holidays: string[] = []): number {
  const off = new Set(holidays);
  const DAY = 86_400_000;
  let n = 0;
  for (let t = utc(from) + DAY, end = utc(to); t <= end; t += DAY) {
    const wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6 && !off.has(ymd(t))) n++;
  }
  return n;
}

/** 분개장 마지막 날짜가 오늘(YYYYMMDD)보다 영업일 2일 넘게 오래면 fail. */
export function freshness(lines: JournalLine[], today: string, holidays: string[] = []): CheckResult {
  const id = "freshness", title = "분개장 최신 여부";
  if (!lines.length) return { id, status: "unknown", title, detail: "분개장 행이 없습니다." };
  // 오늘 뒤 날짜 전표(12/31 복사전표 등)는 빼고 본다. 넣으면 11월 자료가 끊겨도 늘 '최신'으로 보였다.
  const past = lines.filter((l) => l.date <= today);
  if (!past.length) return { id, status: "unknown", title, detail: "오늘까지 날짜의 분개장 행이 없습니다." };
  const last = past.reduce((m, l) => (l.date > m ? l.date : m), past[0]!.date);
  const gap = businessDaysBetween(last, today, holidays);
  const detail = `마지막 날짜 ${iso(last)}, 오늘까지 영업일 ${gap}일.`;
  return { id, status: gap > 2 ? "fail" : "ok", title, detail };
}
