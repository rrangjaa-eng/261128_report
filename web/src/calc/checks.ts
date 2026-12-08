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
  /** 근거(2026-12-08 사용자 「점검건은 전부 근거를 누르면 화면에서」): 무엇과 무엇을 견줬나(facts)와 견준 자료 표(tables). */
  evidence?: Evidence;
}
/** 근거 표 한 장. 머리가 「(원)」으로 끝나는 칸의 숫자는 원 단위로 보인다. */
export interface EvTable { title: string; note?: string; heads: string[]; rows: (string | number)[][] }
export interface Evidence { facts: [string, string][]; tables: EvTable[] }
/** 근거 글에 쓰는 금액(원, 쉼표). */
export const evWon = (n: number | null | undefined) => (n === null || n === undefined ? "모름" : `${(Math.round(n) || 0).toLocaleString("ko-KR")}원`);
export const evIso = (d: string | null | undefined) => (d && /^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : String(d ?? ""));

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
  if (!opening) return { id, status: "unknown", title, detail: "초기이월 자료가 없어 맞춰 볼 수 없습니다.", evidence: { facts: [["초기이월", "없음"], ["시산표 계정 행", `${(trial ?? []).length.toLocaleString("ko-KR")}행`]], tables: [] } };
  const accountRows = (trial ?? []).filter((t) => /^\d{5}$/.test(String(t.cd_acctit ?? "").trim()));
  if (!accountRows.length) return { id, status: "unknown", title, detail: "시산표 자료가 없어 맞춰 볼 수 없습니다.", evidence: { facts: [["시산표 계정 행(코드 다섯 자리)", "없음"], ["받은 시산표 행", `${(trial ?? []).length.toLocaleString("ko-KR")}행`]], tables: [] } };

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
  const all: (string | number)[][] = [];
  let fails = 0, unknowns = 0;
  for (const code of codes) {
    const c = computed.get(code)?.balance ?? 0; // 분개장·초기이월에 없는 계정은 잔액 0(자료에 움직임이 없음)
    const tv = trialBal.has(code) ? trialBal.get(code)! : 0;
    all.push([code, round(c), tv === null ? "못 읽음" : round(tv), tv === null ? "모름" : round(c - tv), tv !== null && same(c, tv) ? "같음" : "다름"]);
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
  const evidence: Evidence = {
    facts: [["기준일", asOfIso], ["견준 것", "계정 묶음(앞 세 자리)마다 초기이월 + 분개장 증감(기준일까지) = 시산표 차변 잔액 − 대변 잔액"], ["견준 계정 묶음", `${codes.length}개`], ["다른 것", `${fails}개`], ["시산표 금액을 못 읽은 것", `${unknowns}개`]],
    tables: [{ title: `계정 묶음 ${codes.length}개`, note: "잔액은 차변 +, 대변 −", heads: ["계정", "계산 잔액(원)", "시산표(원)", "차이(원)", "판정"], rows: all }],
  };
  if (fails) return { id, status: "fail", title, detail: `${asOfIso} 기준 ${fails}개 계정이 시산표와 다릅니다.${unknowns ? ` (${unknowns}개는 시산표 금액을 읽지 못함)` : ""}`, rows: bad, evidence };
  if (unknowns) return { id, status: "unknown", title, detail: `${asOfIso} 기준 ${unknowns}개 계정의 시산표 금액을 읽지 못해 판단할 수 없습니다.`, rows: bad, evidence };
  return { id, status: "ok", title, detail: `${asOfIso} 기준 ${codes.length}개 계정이 모두 시산표와 같습니다.`, evidence };
}

/** 전표(da_date + no_acct)마다 차변 합 = 대변 합. */
export function voucherBalanced(lines: JournalLine[]): CheckResult {
  const id = "voucher-balanced", title = "전표 차변·대변 합";
  if (!lines.length) return { id, status: "unknown", title, detail: "분개장 행이 없습니다.", evidence: { facts: [["분개장 행", "없음"]], tables: [] } };
  const by = new Map<string, { date: string; voucher: string; debit: number; credit: number }>();
  for (const l of lines) {
    const k = `${l.date}\u0000${l.voucher}`;
    let v = by.get(k);
    if (!v) { v = { date: l.date, voucher: l.voucher, debit: 0, credit: 0 }; by.set(k, v); }
    v.debit += l.debit; v.credit += l.credit;
  }
  const bad = [...by.values()].filter((v) => !same(v.debit, v.credit))
    .map((v) => ({ date: v.date, voucher: v.voucher, debit: round(v.debit), credit: round(v.credit), diff: round(v.debit - v.credit) }));
  const months = new Map<string, { n: number; debit: number; credit: number; bad: number }>();
  for (const v of by.values()) { const m = v.date.slice(0, 6); const x = months.get(m) ?? { n: 0, debit: 0, credit: 0, bad: 0 }; x.n++; x.debit += v.debit; x.credit += v.credit; if (!same(v.debit, v.credit)) x.bad++; months.set(m, x); }
  const dr = lines.reduce((a, l) => a + l.debit, 0), cr = lines.reduce((a, l) => a + l.credit, 0);
  const evidence: Evidence = {
    facts: [["견준 것", "전표(날짜 + 전표번호)마다 차변 합 = 대변 합"], ["전표", `${by.size.toLocaleString("ko-KR")}개 · ${lines.length.toLocaleString("ko-KR")}행`], ["차변 합", evWon(dr)], ["대변 합", evWon(cr)], ["합이 다른 전표", `${bad.length}개`]],
    tables: [
      ...(bad.length ? [{ title: `합이 다른 전표 ${bad.length}개`, heads: ["날짜", "전표", "차변(원)", "대변(원)", "차이(원)"], rows: bad.map((b) => [iso(b.date), b.voucher, b.debit, b.credit, b.diff]) }] : []),
      { title: "달별 전표", heads: ["달", "전표 수", "차변(원)", "대변(원)", "합이 다른 전표"], rows: [...months].sort(([a], [b]) => a.localeCompare(b)).map(([m, x]) => [`${m.slice(0, 4)}-${m.slice(4)}`, String(x.n), round(x.debit), round(x.credit), String(x.bad)]) },
    ],
  };
  if (bad.length) return { id, status: "fail", title, detail: `전표 ${by.size}개 중 ${bad.length}개가 차변·대변 합이 다릅니다.`, rows: bad, evidence };
  return { id, status: "ok", title, detail: `전표 ${by.size}개 모두 차변·대변 합이 같습니다.`, evidence };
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
  if (!lines.length) return { id, status: "unknown", title, detail: "분개장 행이 없습니다.", evidence: { facts: [["분개장 행", "없음"]], tables: [] } };
  // 오늘 뒤 날짜 전표(12/31 복사전표 등)는 빼고 본다. 넣으면 11월 자료가 끊겨도 늘 '최신'으로 보였다.
  const past = lines.filter((l) => l.date <= today);
  if (!past.length) return { id, status: "unknown", title, detail: "오늘까지 날짜의 분개장 행이 없습니다.", evidence: { facts: [["오늘", iso(today)], ["오늘까지 날짜의 행", "없음"]], tables: [] } };
  const last = past.reduce((m, l) => (l.date > m ? l.date : m), past[0]!.date);
  const gap = businessDaysBetween(last, today, holidays);
  const detail = `마지막 날짜 ${iso(last)}, 오늘까지 영업일 ${gap}일.`;
  const byDay = new Map<string, number>();
  for (const l of past) byDay.set(l.date, (byDay.get(l.date) ?? 0) + 1);
  const later = lines.length - past.length;
  const evidence: Evidence = {
    facts: [["견준 것", "분개장 마지막 날짜(오늘 뒤 날짜 행은 뺌)부터 오늘까지 영업일(토·일 뺌)이 2일 넘으면 오래됨"], ["오늘", iso(today)], ["마지막 날짜", iso(last)], ["영업일 차이", `${gap}일`], ["오늘 뒤 날짜 행(뺌)", `${later.toLocaleString("ko-KR")}행`]],
    tables: [{ title: "최근 날짜 10개", heads: ["날짜", "행 수"], rows: [...byDay].sort(([a], [b]) => b.localeCompare(a)).slice(0, 10).map(([d, n]) => [iso(d), String(n)]) }],
  };
  return { id, status: gap > 2 ? "fail" : "ok", title, detail, evidence };
}
