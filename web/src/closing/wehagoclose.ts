// 위하고 결산 화면(재무상태표 SACL0105, 이익잉여금처분계산서 SACL0108)과 장부를 줄마다 맞춰 본다(PR 102 에서 남긴 것).
// 확장 0.10.0 「지금 모으기」가 올해·작년 두 해를 받아 조각 열쇠 year=YYYY 로 둔다(extension/src/collect.js closing).
// 장부가 기준이다: 다르면 위하고 화면이 아니라 장부(분개장·초기이월)를 먼저 의심하지 않고, 차이를 그대로 보인다.
//  · 재무상태표: 계정코드 앞 세 자리 묶음마다 위하고 금액 ↔ 장부 잔액(정상 방향). 이익잉여금 묶음(375~378)은 한 줄로 합치고 장부 쪽에 그해 손익을 더한다
//    (결산 전 위하고 재무상태표는 당기순이익을 미처분이익잉여금에 넣어 보인다). 금액 칸: 왼쪽(mn_bungae_left)이 0이 아니면 왼쪽, 비거나 0이면 오른쪽(차감 계정은 왼쪽 0 그대로)
//    (옛 ceo_report/reconcile.py bs_balances, 2026-11-15 실제 화면: 차량운반구 왼쪽 취득가·오른쪽 0, 감가상각누계액 왼쪽 누계).
//  · 처분계산서: 줄 이름(Ⅰ~Ⅳ, 전기이월·당기순이익 등 서식의 고정 항목)으로 읽어 장부로 계산한 처분계산서와 견준다. 계정 자료가 아니라 서식 줄이라 이름으로 읽는다.
//    한 화면에 두 해가 나란히 온다(2026-12-28 실제 자료): 당기 = mn_calc(합계 줄)·mn_sqc, 전기 = mn_cal·mn_sq.
import { str } from "../calc/str";
import type { Captures } from "../localstore";
import type { JournalLine } from "../calc/journal";
import type { OpeningEntry } from "../calc/ledger";
import { accountBalances } from "../calc/ledger";
import { balanceProfit } from "../calc/profit";
import { ACCOUNT_CODES, groupOf, isCode, kindOf, naturalAmount } from "../calc/accounts";
import { parseAmount, wonT } from "../calc/money";
import type { YearSurplus } from "./surplusbook";

export type RawRow = Record<string, unknown>;
export interface CloseLine { label: string; wehago: number | null; ledger: number | null; diff: number | null; same: boolean | null; note?: string }
const differencesFirst = (a: CloseLine, b: CloseLine) => Number(a.same !== false) - Number(b.same !== false);
export interface CloseCompare {
  kind: "재무상태표" | "이익잉여금처분계산서"; year: number; at: string;
  /** 장부 쪽 값이 무엇인지(한 문장). */
  basis: string;
  lines: CloseLine[];
  /** 읽지 못했거나 견줄 장부 값이 없는 줄(이름). */
  unread: string[];
  same: number; diff: number;
}

const amt = (v: unknown) => (str(v) === "" ? null : parseAmount(v));
/** 이익잉여금 계정들은 위하고 재무상태표처럼 맨 앞 계정 한 줄로 모은다. */
const RET_KEY = ACCOUNT_CODES.retained.prefixes[0];
const TOL = 0.5;

function line(label: string, wehago: number | null, ledger: number | null, note?: string): CloseLine {
  const diff = wehago === null || ledger === null ? null : Math.round(wehago - ledger);
  return { label, wehago, ledger, diff, same: diff === null ? null : Math.abs(diff) < TOL, ...(note ? { note } : {}) };
}
const tally = (ls: CloseLine[]) => ({ same: ls.filter((l) => l.same === true).length, diff: ls.filter((l) => l.same === false).length });

/** 조각 열쇠 year=YYYY → 그해 조각(늦게 받은 것). */
export function closeParts(c: Captures, source: "wehago_bs" | "wehago_surplus"): Map<number, { rows: RawRow[]; at: string }> {
  const out = new Map<number, { rows: RawRow[]; at: string }>();
  for (const [k, p] of Object.entries(c[source]?.parts ?? {})) {
    const y = Number(/^year=(\d{4})$/.exec(k)?.[1] ?? String(p.info?.기준연도 ?? ""));
    if (!Number.isInteger(y) || y < 2000 || (p.rows as RawRow[]).some((r) => r.진단)) continue;
    const old = out.get(y);
    if (!old || p.at > old.at) out.set(y, { rows: p.rows as RawRow[], at: p.at });
  }
  return out;
}

// ── 재무상태표 ──
/** 재무상태표 줄 → 묶음(앞 세 자리) → { 이름, 금액(정상 방향) }, 합계 줄(자산총계 등). */
export function readBalanceSheet(rows: RawRow[]) {
  const groups = new Map<string, { name: string; amount: number }>();
  const totals = new Map<string, number>();
  const unread: string[] = [];
  for (const r of rows) {
    const code = str(r.cd_acctit), name = str(r.nm_acctit).replace(/\s+/g, "");
    const left = amt(r.mn_bungae_left), right = amt(r.mn_bungae_right ?? r.mn_bungae);
    // 왼쪽이 비거나 0이면 오른쪽(예전 대조와 같음). 차감 계정(누계액·충당금)은 오른쪽이 장부가액(순액)일 수 있어 왼쪽 0을 그대로 쓴다.
    const contra = /누계|충당금/.test(name);
    const v = left !== null && (left !== 0 || contra) ? left : right ?? left;
    if (/^(자산총계|부채총계|자본총계|부채와자본총계|부채및자본총계)$/.test(name)) { if (v !== null) totals.set(name.replace("부채및자본총계", "부채와자본총계"), v); continue; }
    const g = groupOf(code);
    if (!g) continue; // 묶음 제목 줄(유동자산 등)
    const k = kindOf(code);
    if (k !== "자산" && k !== "부채" && k !== "자본") continue;
    if (v === null) { unread.push(`${code} ${name}`.trim()); continue; }
    const key = isCode(code, "retained") ? RET_KEY : g;
    const o = groups.get(key) ?? { name: key === RET_KEY ? "이익잉여금(당기순이익 포함)" : name, amount: 0 };
    o.amount += v;
    groups.set(key, o);
  }
  return { groups, totals, unread };
}

/**
 * 위하고 재무상태표(그해 말) ↔ 장부 잔액. bal: 장부 계정 잔액(accountBalances), 그해 손익을 이익잉여금에 더해 견준다.
 */
export function compareBalanceSheet(rows: RawRow[], bal: Map<string, { balance: number }>, year: number, at: string, basis: string, names: Map<string, string> = new Map()): CloseCompare {
  const w = readBalanceSheet(rows);
  const led = new Map<string, number>();
  let assets = 0, liab = 0, equity = 0;
  for (const [code, b] of bal) {
    const g = groupOf(code), k = kindOf(code);
    if (!g || (k !== "자산" && k !== "부채" && k !== "자본")) continue;
    const n = naturalAmount(code, b.balance);
    if (n === null) continue;
    const key = isCode(code, "retained") ? RET_KEY : g;
    led.set(key, (led.get(key) ?? 0) + n);
    if (k === "자산") assets += b.balance; else if (k === "부채") liab -= b.balance; else equity -= b.balance;
  }
  const profit = balanceProfit(bal);
  led.set(RET_KEY, (led.get(RET_KEY) ?? 0) + profit);
  equity += profit;
  const keys = [...new Set([...w.groups.keys(), ...led.keys()])].sort();
  const lines: CloseLine[] = [];
  for (const k of keys) {
    const wv = w.groups.get(k)?.amount ?? 0, lv = Math.round(led.get(k) ?? 0);
    if (!w.groups.has(k) && lv === 0) continue;
    lines.push(line(`${k} ${w.groups.get(k)?.name ?? (k === RET_KEY ? "이익잉여금(당기순이익 포함)" : names.get(k) ?? "")}`.trim(), w.groups.has(k) ? wv : 0, lv,
      !w.groups.has(k) ? "위하고 재무상태표에 없는 계정" : k === RET_KEY ? `장부 이익잉여금 + ${year}년 손익 ${wonT(profit)}` : undefined));
  }
  const tot: [string, number][] = [["자산총계", assets], ["부채총계", liab], ["자본총계", equity]];
  for (const [name, lv] of tot) if (w.totals.has(name)) lines.push(line(name, w.totals.get(name)!, Math.round(lv)));
  // 다른 줄이 먼저
  lines.sort(differencesFirst);
  return { kind: "재무상태표", year, at, basis, lines, unread: w.unread, ...tally(lines) };
}

// ── 이익잉여금처분계산서 ──
export interface SurplusRead {
  carried: number | null; interim: number | null; netIncome: number | null; unappropriated: number | null;
  transfer: number | null; appropriated: number | null; reserve: number | null; dividend: number | null; voluntary: number | null; next: number | null;
  other: string[];
}
const ROMAN = /^(Ⅰ|Ⅱ|Ⅲ|Ⅳ|IV|I{1,3})\.?/;
/** 처분계산서의 칸: 당기 = 화면의 해, 전기 = 그 앞 해. */
export type SurplusColumn = "당기" | "전기";
const COLUMN_FIELDS: Record<SurplusColumn, [string, string]> = { 당기: ["mn_calc", "mn_sqc"], 전기: ["mn_cal", "mn_sq"] };
/** 처분계산서 줄 → 고른 칸의 항목 값. 서식의 고정 항목만 읽고, 모르는 줄 이름(금액 0 이 아닌 것)은 other 에 남긴다. */
export function readSurplusStatement(rows: RawRow[], column: SurplusColumn): SurplusRead {
  const [total, item] = COLUMN_FIELDS[column];
  const r: SurplusRead = { carried: null, interim: null, netIncome: null, unappropriated: null, transfer: null, appropriated: null, reserve: null, dividend: null, voluntary: null, next: null, other: [] };
  let sect = "";
  const add = (k: "voluntary", v: number) => { r[k] = (r[k] ?? 0) + v; };
  for (const row of rows) {
    const name = str(row.nm_sq).replace(/\s+/g, "");
    if (!name) continue;
    const v = amt(row[total]) || amt(row[item]) || 0;
    const head = ROMAN.exec(name)?.[1];
    if (head) sect = head;
    const body = name.replace(ROMAN, "").replace(/^\d+\.|^[가-하]\./, "");
    if (/차기이월/.test(body)) r.next = v;
    else if (head && /미처분이익잉여금|미처리결손금/.test(body)) r.unappropriated = /결손금/.test(body) ? -Math.abs(v) : v;
    else if (head && /이입/.test(body)) r.transfer = v;
    else if (head && /처분액|처리액/.test(body)) r.appropriated = v;
    else if (/전기이월/.test(body)) r.carried = /결손금/.test(body) ? -Math.abs(v) : v;
    else if (/중간배당/.test(body)) r.interim = v;
    else if (/당기순이익/.test(body)) r.netIncome = v;
    else if (/당기순손실/.test(body)) r.netIncome = -Math.abs(v);
    else if (/이익준비금/.test(body) && (sect === "Ⅲ" || sect === "III")) r.reserve = v;
    else if (/현금배당/.test(body)) r.dividend = v;
    else if (/적립금/.test(body) && (sect === "Ⅲ" || sect === "III")) add("voluntary", v);
    else if (/^배당금$|주식배당/.test(body)) { if (/주식배당/.test(body) && v) r.other.push(`${name} ${wonT(v)}`); }
    else if (v) r.other.push(`${name} ${wonT(v)}`);
  }
  return r;
}

/** 위하고 처분계산서의 한 칸(당기·전기) ↔ 장부로 계산한 그해 처분계산서(surplusBook). 결산 전표가 있는 해만 부른다. */
function compareSurplusStatement(rows: RawRow[], column: SurplusColumn, screenYear: number, book: YearSurplus, at: string): CloseCompare {
  const w = readSurplusStatement(rows, column);
  const lines = [
    line("전기이월 미처분이익잉여금", w.carried, book.carried, book.carriedWhy),
    line("중간배당", w.interim ?? 0, book.interim),
    line("당기순이익", w.netIncome, book.netIncome, "12월 31일 결산 전표"),
    line("Ⅰ. 미처분이익잉여금", w.unappropriated, book.unappropriated),
    line("Ⅱ. 임의적립금 등의 이입액", w.transfer ?? 0, book.transfer),
    line("이익준비금", w.reserve ?? 0, book.reserve, book.decided ? undefined : "처분 전표가 아직 없음"),
    line("현금배당", w.dividend ?? 0, book.dividend),
    line("임의적립금", w.voluntary ?? 0, book.voluntary),
    line("Ⅲ. 이익잉여금 처분액", w.appropriated ?? 0, book.appropriated),
    line("Ⅳ. 차기이월 미처분이익잉여금", w.next, book.next),
  ].sort(differencesFirst);
  return { kind: "이익잉여금처분계산서", year: book.year, at, basis: `장부(분개장의 결산·처분 전표와 초기이월)로 계산한 처분계산서 · 위하고 ${screenYear}년 화면의 ${column} 칸`, lines, unread: w.other, ...tally(lines) };
}

/**
 * 받은 결산 화면을 보는 해·그 앞 해 장부와 견준다. 재무상태표는 그 두 해 화면만 쓴다(올해: 초기이월 + 올해 분개장, 작년: 올해 초기이월 = 작년 말 장부 잔액).
 * 처분계산서는 그해 화면이 없으면 다음 해 화면의 전기 칸도 쓴다.
 */
export function compareCloseScreens(i: {
  c: Captures; year: number; opening: OpeningEntry[]; allLines: JournalLine[]; books: YearSurplus[];
}): CloseCompare[] {
  const out: CloseCompare[] = [];
  const screens = [...closeParts(i.c, "wehago_bs")].filter(([y]) => y === i.year || y === i.year - 1).sort((a, b) => b[0] - a[0]);
  const balOf = (y: number) => {
    if (y === i.year) return { bal: accountBalances(i.opening, i.allLines.filter((l) => l.date.startsWith(String(y)))), basis: `${y}년 초기이월 + ${y}년 분개장(받은 것 전부)` };
    if (y === i.year - 1 && i.opening.length) return { bal: accountBalances(i.opening, []), basis: `${i.year}년 초기이월(= ${y}년 말 장부 잔액)` };
    return null;
  };
  // 위하고 화면에 없는 계정 줄의 이름: 장부(초기이월·분개장)의 계정명(묶음 앞 세 자리마다 처음 것).
  const names = new Map<string, string>();
  for (const x of [...i.opening.map((o) => [o.account, o.name]), ...i.allLines.map((l) => [l.account, l.accountName])]) {
    const g = groupOf(x[0]!);
    if (g && x[1] && !names.has(g)) names.set(g, x[1]);
  }
  for (const [y, p] of screens) {
    const b = balOf(y);
    if (b) out.push(compareBalanceSheet(p.rows, b.bal, y, p.at, b.basis, names));
  }
  // 처분계산서: 그해 화면의 당기 칸, 그해 화면을 못 받았으면 다음 해 화면의 전기 칸.
  // 결산 전표가 있는 해만 견준다: 결산 전 위하고의 당기순이익에는 원가가 빠져 있어(2026-12-28 실제: 매출 − 판관비 ± 영업외) 장부 손익과 견줄 값이 아니다.
  const surplus = closeParts(i.c, "wehago_surplus");
  for (const y of [i.year, i.year - 1]) {
    const book = i.books.find((x) => x.year === y);
    if (book?.state !== "확정") continue;
    const own = surplus.get(y), next = surplus.get(y + 1);
    if (own) out.push(compareSurplusStatement(own.rows, "당기", y, book, own.at));
    else if (next) out.push(compareSurplusStatement(next.rows, "전기", y + 1, book, next.at));
  }
  return out;
}
