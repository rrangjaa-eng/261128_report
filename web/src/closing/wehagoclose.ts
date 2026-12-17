// 위하고 결산 화면(재무상태표 SACL0105, 이익잉여금처분계산서 SACL0108)과 장부를 줄마다 맞춰 본다(PR 102 에서 남긴 것).
// 확장 0.10.0 「지금 모으기」가 올해·작년 두 해를 받아 조각 열쇠 year=YYYY 로 둔다(extension/src/collect.js closing).
// 장부가 기준이다: 다르면 위하고 화면이 아니라 장부(분개장·초기이월)를 먼저 의심하지 않고, 차이를 그대로 보인다.
//  · 재무상태표: 계정코드 앞 세 자리 묶음마다 위하고 금액 ↔ 장부 잔액(정상 방향). 이익잉여금 묶음(375~378)은 한 줄로 합치고 장부 쪽에 그해 손익을 더한다
//    (결산 전 위하고 재무상태표는 당기순이익을 미처분이익잉여금에 넣어 보인다). 금액 칸: 왼쪽(mn_bungae_left)이 0이 아니면 왼쪽, 비거나 0이면 오른쪽(차감 계정은 왼쪽 0 그대로)
//    (옛 ceo_report/reconcile.py bs_balances, 2026-11-15 실제 화면: 차량운반구 왼쪽 취득가·오른쪽 0, 감가상각누계액 왼쪽 누계).
//  · 처분계산서: 줄 이름(Ⅰ~Ⅳ, 전기이월·당기순이익 등 서식의 고정 항목)으로 읽어 장부로 계산한 처분계산서와 견준다. 계정 자료가 아니라 서식 줄이라 이름으로 읽는다.
//    금액은 mn_cal(합계 줄), 없으면 mn_sq(옛 wehago_raw.py 와 같음).
import type { Captures } from "../localstore";
import type { JournalLine } from "../calc/journal";
import type { OpeningEntry } from "../calc/ledger";
import { accountBalances } from "../calc/ledger";
import { ACCOUNT_CODES, groupOf, isCode, kindOf, naturalAmount } from "../calc/accounts";
import { parseAmount } from "../calc/money";
import type { YearSurplus } from "./surplusbook";
import { withoutClosingTransfer } from "./statements";

export type RawRow = Record<string, unknown>;
export interface CloseLine { label: string; wehago: number | null; ledger: number | null; diff: number | null; same: boolean | null; note?: string }
export interface CloseCompare {
  kind: "재무상태표" | "이익잉여금처분계산서"; year: number; at: string;
  /** 장부 쪽 값이 무엇인지(한 문장). */
  basis: string;
  lines: CloseLine[];
  /** 읽지 못했거나 견줄 장부 값이 없는 줄(이름). */
  unread: string[];
  same: number; diff: number;
}

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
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

/** 그해 손익(장부): 매출·영업외수익 − 비용(정상 방향 합). 결산 대체 전표가 들어 있으면 손익 계정이 0이라 0. */
export function profitOf(bal: Map<string, { balance: number }>): number {
  let p = 0;
  for (const [code, b] of bal) {
    const k = kindOf(code);
    if (k === "매출" || k === "영업외수익" || k === "비용") p -= b.balance;
  }
  return Math.round(p);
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
  const profit = profitOf(bal);
  led.set(RET_KEY, (led.get(RET_KEY) ?? 0) + profit);
  equity += profit;
  const keys = [...new Set([...w.groups.keys(), ...led.keys()])].sort();
  const lines: CloseLine[] = [];
  for (const k of keys) {
    const wv = w.groups.get(k)?.amount ?? 0, lv = Math.round(led.get(k) ?? 0);
    if (!w.groups.has(k) && lv === 0) continue;
    lines.push(line(`${k} ${w.groups.get(k)?.name ?? (k === RET_KEY ? "이익잉여금(당기순이익 포함)" : names.get(k) ?? "")}`.trim(), w.groups.has(k) ? wv : 0, lv,
      !w.groups.has(k) ? "위하고 재무상태표에 없는 계정" : k === RET_KEY ? `장부 이익잉여금 + ${year}년 손익 ${profit.toLocaleString("ko-KR")}원` : undefined));
  }
  const tot: [string, number][] = [["자산총계", assets], ["부채총계", liab], ["자본총계", equity]];
  for (const [name, lv] of tot) if (w.totals.has(name)) lines.push(line(name, w.totals.get(name)!, Math.round(lv)));
  // 다른 줄이 먼저
  lines.sort((a, b) => Number(a.same !== false) - Number(b.same !== false));
  return { kind: "재무상태표", year, at, basis, lines, unread: w.unread, ...tally(lines) };
}

// ── 이익잉여금처분계산서 ──
export interface SurplusRead {
  /** 처분확정일(YYYYMMDD, 그다음 해 주주총회일). 없으면 빈 글자. */
  date: string;
  carried: number | null; interim: number | null; netIncome: number | null; unappropriated: number | null;
  transfer: number | null; appropriated: number | null; reserve: number | null; dividend: number | null; voluntary: number | null; next: number | null;
  other: string[];
}
const ROMAN = /^(Ⅰ|Ⅱ|Ⅲ|Ⅳ|IV|I{1,3})\.?/;
/** 처분계산서 줄 → 항목 값. 서식의 고정 항목만 읽고, 모르는 줄 이름(금액 0 이 아닌 것)은 other 에 남긴다. */
export function readSurplusStatement(rows: RawRow[]): SurplusRead {
  const r: SurplusRead = { date: "", carried: null, interim: null, netIncome: null, unappropriated: null, transfer: null, appropriated: null, reserve: null, dividend: null, voluntary: null, next: null, other: [] };
  let sect = "";
  const add = (k: "voluntary", v: number) => { r[k] = (r[k] ?? 0) + v; };
  for (const row of rows) {
    const d = str(row.da_tdatey).replace(/\D/g, "");
    if (/^\d{8}$/.test(d)) r.date = d;
    const name = str(row.nm_sq).replace(/\s+/g, "");
    if (!name) continue;
    const v = amt(row.mn_cal) || amt(row.mn_sq) || 0;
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
    else if (/^배당금$|주식배당/.test(body)) { if (/주식배당/.test(body) && v) r.other.push(`${name} ${v.toLocaleString("ko-KR")}원`); }
    else if (v) r.other.push(`${name} ${v.toLocaleString("ko-KR")}원`);
  }
  return r;
}

/**
 * 위하고 처분계산서 ↔ 장부로 계산한 처분계산서(surplusBook 의 그해). 당기순이익: 결산 전표가 있으면 그 금액(확정),
 * 없으면 그해 장부 손익(지금까지) — 위하고 화면도 결산 전에는 지금까지의 손익을 보인다.
 */
export function compareSurplusStatement(rows: RawRow[], book: YearSurplus | undefined, profitToDate: number | null, year: number, at: string): CloseCompare {
  const w = readSurplusStatement(rows);
  const ni = book ? (book.state === "확정" ? book.netIncome : profitToDate) : null;
  const carried = book?.carried ?? null, interim = book?.interim ?? null;
  const unapp = carried === null || ni === null ? null : carried - (interim ?? 0) + ni;
  const appr = book ? book.appropriated : null;
  const next = unapp === null || !book ? null : unapp + book.transfer - book.appropriated;
  const niNote = !book ? "그해 장부가 없음" : book.state === "확정" ? "12월 31일 결산 전표" : `결산 전 — ${year}년 장부 손익(지금까지)`;
  const ls = [
    line("전기이월 미처분이익잉여금", w.carried, carried, book?.carriedWhy),
    line("중간배당", w.interim ?? 0, interim),
    line("당기순이익", w.netIncome, ni, niNote),
    line("Ⅰ. 미처분이익잉여금", w.unappropriated, unapp),
    line("Ⅱ. 임의적립금 등의 이입액", w.transfer ?? 0, book?.transfer ?? null),
    line("이익준비금", w.reserve ?? 0, book?.reserve ?? null, book && !book.decided ? "처분 전표가 아직 없음" : undefined),
    line("현금배당", w.dividend ?? 0, book?.dividend ?? null),
    line("임의적립금", w.voluntary ?? 0, book?.voluntary ?? null),
    line("Ⅲ. 이익잉여금 처분액", w.appropriated ?? 0, appr),
    line("Ⅳ. 차기이월 미처분이익잉여금", w.next, next),
  ];
  const unread = w.other;
  const lines = [...ls].sort((a, b) => Number(a.same !== false) - Number(b.same !== false));
  return { kind: "이익잉여금처분계산서", year, at, basis: `장부(분개장의 결산·처분 전표와 초기이월)로 계산한 처분계산서${w.date ? ` · 위하고 처분확정일 ${w.date.slice(0, 4)}-${w.date.slice(4, 6)}-${w.date.slice(6, 8)}` : ""}`, lines, unread, ...tally(lines) };
}

/** 받은 결산 화면 모두를 장부와 견준다. 올해: 초기이월 + 올해 분개장. 작년: 올해 초기이월(= 작년 말 장부 잔액). */
export function compareCloseScreens(i: {
  c: Captures; year: number; opening: OpeningEntry[]; allLines: JournalLine[]; prevAllLines: JournalLine[] | null; books: YearSurplus[];
}): CloseCompare[] {
  const out: CloseCompare[] = [];
  const balOf = (y: number) => {
    if (y === i.year) return { bal: accountBalances(i.opening, i.allLines.filter((l) => l.date.startsWith(String(y)))), basis: `${y}년 초기이월 + ${y}년 분개장(받은 것 전부)` };
    if (y === i.year - 1 && i.opening.length) return { bal: accountBalances(i.opening, []), basis: `${i.year}년 초기이월(= ${y}년 말 장부 잔액)` };
    return null;
  };
  const plOf = (y: number) => {
    const ls = y === i.year ? i.allLines : i.prevAllLines;
    if (!ls) return null;
    // 결산 대체 전표(계정 400 이 있는 전표)는 손익을 0으로 만들므로 뺀다.
    return profitOf(accountBalances([], withoutClosingTransfer(ls.filter((l) => l.date.startsWith(String(y))))));
  };
  // 위하고 화면에 없는 계정 줄의 이름: 장부(초기이월·분개장)의 계정명(묶음 앞 세 자리마다 처음 것).
  const names = new Map<string, string>();
  for (const x of [...i.opening.map((o) => [o.account, o.name]), ...i.allLines.map((l) => [l.account, l.accountName])]) {
    const g = groupOf(x[0]!);
    if (g && x[1] && !names.has(g)) names.set(g, x[1]);
  }
  for (const [y, p] of [...closeParts(i.c, "wehago_bs")].sort((a, b) => b[0] - a[0])) {
    const b = balOf(y);
    if (b) out.push(compareBalanceSheet(p.rows, b.bal, y, p.at, b.basis, names));
  }
  const surplus = [...closeParts(i.c, "wehago_surplus")].sort((a, b) => b[0] - a[0]);
  for (const [y, p] of surplus) {
    const book = i.books.find((x) => x.year === y);
    const cur = compareSurplusStatement(p.rows, book, plOf(y), y, p.at);
    // 결산 전에는 위하고가 그해 화면에 작년 처분계산서를 그대로 준다(실제 자료 2026-12-07: 줄이 작년 장부와 원 단위로 같음).
    // 그해 장부와 다르고 작년 장부와는 모두 같으면 작년 대조로 낸다. 작년 장부와도 다르면 그해 대조 그대로(다름을 숨기지 않음).
    const prevBook = i.books.find((x) => x.year === y - 1);
    if (cur.diff > 0 && book?.state !== "확정" && prevBook) {
      const prev = compareSurplusStatement(p.rows, prevBook, plOf(y - 1), y - 1, p.at);
      // 같다고 확인된 줄만 믿는다: 견줄 장부 값이 없는 줄(null)은 같음이 아니므로 당기순이익·차기이월이 같아야 한다.
      const sure = (label: string) => prev.lines.find((l) => l.label === label)?.same === true;
      if (prev.diff === 0 && sure("당기순이익") && sure("Ⅳ. 차기이월 미처분이익잉여금")) {
        if (!surplus.some(([py]) => py === y - 1)) out.push({ ...prev, basis: `${prev.basis} · 위하고 ${y}년 화면이 결산 전이라 ${y - 1}년 값을 보임` });
        continue;
      }
    }
    out.push(cur);
  }
  return out;
}
