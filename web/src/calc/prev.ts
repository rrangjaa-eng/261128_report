// 작년 분개장(자료 이름 wehago_journal_prev, 수집 스레드가 따로 보관). 한 번 받아 두고 바뀐 게 없으면 계속 쓴다.
// 쓰는 곳: 해를 넘긴 프로젝트의 작년 매출·원가(projects.ts), 초기이월 미수의 발생일(receivables.ts),
// 법인세 연말 어림의 한 해 감가상각비 어림(closing/corptax.ts depreciationInput, 작년 합계만).
// 재작년 분개장(…_prev2)도 같은 점검을 거쳐 견주는 칸과 세 해에 걸친 프로젝트의 매출·원가에 쓴다(calc/fromCaptures.ts).
// 올해 잔액·시산표 대조·월 손익에 줄을 합치지 않는다(초기이월과 두 번 세게 됨).
import { normalizeJournal, type JournalLine, type RawRow } from "./journal";
import { trialNets, withoutClosingTransfer } from "./statement";
import { evIso, type CheckResult, type Evidence } from "./checks";
import { cnt, wonT } from "./money";
import { kindOf, openingToBalance, parentCode } from "./accounts";
import type { OpeningEntry } from "./ledger";
import type { KeptOpening } from "./openingtrade";

const EPS = 1e-6;

/**
 * 작년 분개장 원문 → 줄 + 점검. year = 올해(장부일의 해). 자료가 없으면 lines null, 점검은 unknown.
 * 점검: 모든 줄이 작년 날짜인지, 못 읽는 줄이 없는지, 차변 합 = 대변 합인지.
 * 하나라도 어긋나면 lines 를 null 로 돌려 계산에 쓰지 않는다(틀린 자료로 날짜·원가를 붙이지 않음).
 * 작년 말 잔액 = 올해 초기이월인지는 작년 초 잔액(재작년 이월)을 모아 두지 않아 여기서 확인하지 못한다.
 */
export interface PrevJournal {
  /** 점검을 거친 작년 줄(어긋나면 null). 12/31 마감 대체 전표는 뺐다(그대로 더하면 수익·비용이 0 으로 지워짐). 손익·프로젝트·짝 맞추기·날짜는 모두 이것을 쓴다. */
  lines: JournalLine[] | null;
  /** 마감 대체 전표까지 든 줄 전부. 초기이월·이익잉여금처럼 작년 말 잔액과 맞춰야 하는 자리에서만 쓴다(bookYears 의 raw 와 같은 이름·뜻). */
  raw: JournalLine[] | null;
  check: CheckResult;
}
export function prevYearJournal(rows: RawRow[] | null, year: number): PrevJournal {
  const id = "prev-journal", title = "작년 분개장";
  if (!rows || !rows.length) return { lines: null, raw: null, check: { id, title, status: "unknown", detail: "작년 분개장이 없습니다. 해를 넘긴 프로젝트의 작년 원가와 작년 미수의 발생일은 미확인으로 둡니다.", evidence: { facts: [["작년 분개장", "받지 않음"]], tables: [] } } };
  const j = normalizeJournal(rows);
  const py = String(year - 1);
  const outside = j.lines.filter((l) => l.date.slice(0, 4) !== py).length;
  const debit = j.lines.reduce((s, l) => s + l.debit, 0), credit = j.lines.reduce((s, l) => s + l.credit, 0);
  const bad: string[] = [];
  if (outside) bad.push(`${py}년이 아닌 행 ${cnt(outside)}개`);
  if (j.unreadable.length) bad.push(`못 읽는 행 ${cnt(j.unreadable.length)}개`);
  if (Math.abs(debit - credit) > EPS) bad.push(`차변 합(${debit})과 대변 합(${credit})이 다름`);
  const months = new Map<string, { n: number; debit: number; credit: number }>();
  for (const l of j.lines) { const m = l.date.slice(0, 6), x = months.get(m) ?? { n: 0, debit: 0, credit: 0 }; x.n++; x.debit += l.debit; x.credit += l.credit; months.set(m, x); }
  const evidence: Evidence = {
    facts: [["견준 것", `모든 행이 ${py}년 날짜인지, 못 읽는 행이 없는지, 차변 합 = 대변 합인지`], ["받은 행", `${cnt(rows.length)}행`], [`${py}년이 아닌 행`, `${cnt(outside)}행`], ["못 읽는 행", `${cnt(j.unreadable.length)}행`], ["차변 합", wonT(debit, "모름")], ["대변 합", wonT(credit, "모름")]],
    tables: [{ title: "달별 행", heads: ["달", "행 수", "차변(원)", "대변(원)"], rows: [...months].sort(([a], [b]) => a.localeCompare(b)).map(([m, x]) => [`${m.slice(0, 4)}-${m.slice(4)}`, String(x.n), x.debit, x.credit]) }],
  };
  if (bad.length) return { lines: null, raw: null, check: { id, title, status: "fail", detail: `${bad.join(", ")}. 작년 분개장을 계산에 사용하지 않았습니다.`, evidence } };
  return { lines: withoutClosingTransfer(j.lines), raw: j.lines, check: { id, title, status: "ok", evidence, detail: `${py}년 ${cnt(j.lines.length)}행, 차변 합과 대변 합이 같습니다. 프로젝트의 작년 매출·원가, 작년 미수 발생일, 법인세 연말 예상의 감가상각비 추정, 원천세 반기 납부 판단, 차입금 분할 상환 추정에 사용합니다.` } };
}

/** 재작년 분개장(year = 올해): 나란히 견주는 숫자와 세 해에 걸친 프로젝트의 매출·원가에만 쓴다. 작년과 같은 점검을 거친 줄만, 작년을 못 쓰면 재작년만 따로 견주지 않는다.
 *  대표 보고(report/fromCalc.ts)와 비용표·경영 살핌(bookYears)이 같이 쓴다. */
export const prev2YearJournal = (rows: RawRow[] | null | undefined, prev: PrevJournal, year: number): PrevJournal => prevYearJournal((prev.lines && rows) || null, year - 1);

/** 작년 줄(PrevJournal.lines) + 올해 줄을 한 줄 목록으로: 작년 쪽은 올해 1/1 전, 올해 쪽은 올해 날짜만
 *  (엑셀로 합친 올해 분개장에 작년 줄이 섞여 있어도 두 번 세지 않음). 작년 줄이 없으면 올해 줄 그대로. 결산 연말 어림·업무 보고 영업외 수익이 같이 쓴다. */
export function joinYears(prevBook: readonly JournalLine[] | null, lines: JournalLine[], year: number): JournalLine[] {
  if (!prevBook?.length) return lines;
  const start = `${year}0101`;
  return [...prevBook.filter((l) => l.date < start), ...lines.filter((l) => l.date >= start)];
}

/** 올해·작년 분개장 원문 → 손익에 쓰는 두 해 줄 한 곳(올해는 마감 대체 전표 뺀 줄, 작년은 prevYearJournal 의 lines).
 *  해 = 올해 분개장의 가장 늦은 날의 해(엑셀로 합친 분개장 첫 줄이 작년 12월일 수 있음), 올해 분개장이 없으면(1월 초) 작년 분개장 가장 늦은 해 + 1.
 *  작년 분개장을 쓸 수 있으면 올해 쪽은 올해 날짜만(섞인 작년 줄을 두 번 세지 않음, joinYears 와 같은 규칙). 비용표·경영 살핌·업무 보고가 같이 쓴다.
 *  prev2 = 재작년 줄(prev2YearJournal 의 lines). 받지 않았거나 쓸 수 없으면 null. */
/** raw = 올해 분개장 줄 전부(마감·원가 대체 전표까지). 시산표에는 그 전표가 들어 있으므로 시산표와 견줄 때만 쓴다. */
export function bookYears(cur: RawRow[], prevRows: RawRow[] | null | undefined, prev2Rows?: RawRow[] | null): { lines: JournalLine[]; raw: JournalLine[]; year: number | null; prev: PrevJournal | null; prev2: JournalLine[] | null } {
  const raw = normalizeJournal(cur).lines, all = withoutClosingTransfer(raw);
  const last = (ls: JournalLine[]) => ls.reduce((m, l) => (l.date > m ? l.date : m), "");
  const lc = last(all), lp = lc ? "" : prevRows?.length ? last(normalizeJournal(prevRows).lines) : "";
  const year = lc ? +lc.slice(0, 4) : lp ? +lp.slice(0, 4) + 1 : null;
  const prev = year ? prevYearJournal(prevRows ?? null, year) : null;
  const lines = year && prev?.lines?.length ? all.filter((l) => l.date >= `${year}0101`) : all;
  return { lines, raw, year, prev, prev2: year && prev ? prev2YearJournal(prev2Rows, prev, year).lines : null };
}

/** year 해 from 달부터 볼 때 회사가 있던 첫 달(1~12, 그해가 지나서 세웠으면 13). founded = 설립일 YYYYMMDD(closing/credits.ts foundedOf), 모르면 from 그대로. */
export function firstMonthOf(year: string, from: number, founded: string | null = null): number {
  if (!founded || founded.slice(0, 6) <= `${year}${String(from).padStart(2, "0")}`) return from;
  return founded.startsWith(year) ? +founded.slice(4, 6) : 13;
}

/** lines 에 year 해 from~to 달(1~12)마다 줄이 하나라도 있는가. 일부 달만 있는 작년 장부로 「작년 같은 기간」을 0원이라 하지 않으려고(결산·비용 같이 씀).
 *  founded(설립일)를 주면 세우기 전 달은 빠진 달이 아니라 거래가 없던 달로 본다. 기간이 모두 세우기 전이면 견줄 것이 없어 false. */
export function coversMonths(lines: readonly JournalLine[] | null, year: string, from: number, to: number, founded: string | null = null): boolean {
  const start = firstMonthOf(year, from, founded);
  if (!lines || start > to) return false;
  const have = new Set(lines.map((l) => l.date.slice(0, 6)));
  for (let m = start; m <= to; m++) if (!have.has(`${year}${String(m).padStart(2, "0")}`)) return false;
  return true;
}

/**
 * 작년 12/31 합계잔액시산표(wehago_trial_balance_prev) 잔액 = 올해 초기이월. 자산·부채 계정만, 앞 세 자리 묶음끼리.
 * 자본은 보지 않는다: 작년 말 시산표는 손익을 이익잉여금으로 넘기기 전이라 올해 초기이월과 다른 것이 정상.
 * kept = 거래처별로 나누지 않은 계정(openingtrade.ts). 작년 전표로 더한 거래처별 합이 초기이월과 다른 자산·부채 계정이 있으면 여기서 함께 알린다(거래처별 값은 그 합이 같을 때만 쓴다).
 * asOf(기준일)가 작년 12/31 이 아니거나 자료가 없으면 unknown. 다르면 작년 장부가 고쳐졌거나 초기이월이 옛것일 수 있다.
 */
export function carryForwardMatch(prevTrial: RawRow[] | null, prevAsOf: string | null, opening: OpeningEntry[] | null, year: number, kept: readonly KeptOpening[] = []): CheckResult {
  const id = "carry-forward", title = "작년 말 잔액과 올해 초기이월";
  const bs = (code: string) => { const k = kindOf(code); return k === "자산" || k === "부채"; };
  // 거래처별 합이 달라 나누지 않은 계정(자본은 손익 대체 전이라 다른 것이 정상).
  const split = kept.filter((k) => k.diff && bs(k.account)).map((k) => ({ account: k.account, lastYearEnd: k.diff!.ledger, opening: k.diff!.opening, diff: k.diff!.opening - k.diff!.ledger }));
  const splitNote = split.length ? `${cnt(split.length)}개 계정은 작년 장부로 더한 거래처별 합이 올해 초기이월과 달라 거래처별로 나누지 않았습니다. 작년 분개장을 다시 받으면 맞춰질 수 있습니다.` : "";
  const splitTable: Evidence["tables"] = split.length ? [{ title: `거래처별로 나누지 않은 계정 ${cnt(split.length)}개`, note: "잔액은 차변 +, 대변 −", heads: ["계정", "작년 장부로 더한 합(원)", "올해 초기이월(원)", "차이(원)"], rows: split.map((x) => [x.account, x.lastYearEnd, x.opening, x.diff]) }] : [];
  const unknown = (why: string): CheckResult => ({ id, title, status: split.length ? "fail" : "unknown", detail: [why, splitNote].filter(Boolean).join(" "), ...(split.length ? { rows: split } : {}), evidence: { facts: [["초기이월", opening ? `${cnt(opening.length)}줄` : "없음"], ["작년 말 시산표 행", `${cnt((prevTrial ?? []).length)}행`], ["작년 말 시산표 기준일", evIso(prevAsOf) || "모름"]], tables: splitTable } });
  if (!opening) return unknown("초기이월 자료가 없어 맞춰 볼 수 없습니다.");
  const rows = (prevTrial ?? []).filter((t) => /^\d{5}$/.test(String(t.cd_acctit ?? "").trim()));
  if (!rows.length) return unknown("작년 말 시산표가 없어 맞춰 볼 수 없습니다.");
  if (prevAsOf !== `${year - 1}1231`) return unknown(`작년 말 시산표의 기준일(${prevAsOf ?? "미확인"})이 ${year - 1}년 12월 31일이 아닙니다.`);
  const key = parentCode;
  const tb = new Map([...trialNets(rows, { key, keep: bs })].map(([k, t]) => [k, t.net])), op = new Map<string, number>();
  for (const o of opening) {
    if (!bs(o.account)) continue;
    const b = openingToBalance(o.account, o.amount, o.name);
    if (b !== null) op.set(key(o.account), (op.get(key(o.account)) ?? 0) + b);
  }
  const bad: NonNullable<CheckResult["rows"]> = [];
  const all: (string | number)[][] = [];
  let fails = 0, unknowns = 0;
  const codes = [...new Set([...tb.keys(), ...op.keys()])].sort();
  for (const k of codes) {
    const t = tb.has(k) ? tb.get(k)! : 0, o = op.get(k) ?? 0;
    all.push([k, t === null ? "못 읽음" : t, o, t === null ? "모름" : o - t, t !== null && Math.abs(t - o) <= EPS ? "같음" : "다름"]);
    if (t === null) { unknowns++; bad.push({ account: k, lastYearEnd: null, opening: o, diff: null }); }
    else if (Math.abs(t - o) > EPS) { fails++; bad.push({ account: k, lastYearEnd: t, opening: o, diff: o - t }); }
  }
  const evidence: Evidence = {
    facts: [["견준 것", "자산·부채 계정 묶음(앞 세 자리)마다 작년 12/31 시산표 잔액 = 올해 초기이월(자본은 손익 대체 전이라 뺌)"], ["작년 말 시산표 기준일", evIso(prevAsOf)], ["견준 계정 묶음", `${cnt(codes.length)}개`], ["다른 것", `${cnt(fails)}개`]],
    tables: [{ title: `계정 묶음 ${cnt(codes.length)}개`, note: "잔액은 차변 +, 대변 −", heads: ["계정", "작년 말(원)", "올해 초기이월(원)", "차이(원)", "판정"], rows: all }, ...splitTable],
  };
  if (fails) return { id, title, status: "fail", detail: `자산·부채 ${cnt(fails)}개 계정의 작년 말 잔액이 올해 초기이월과 다릅니다. 작년 장부가 수정해졌거나 초기이월이 옛것일 수 있습니다.${splitNote ? ` ${splitNote}` : ""}`, rows: [...bad, ...split], evidence };
  if (split.length) return { id, title, status: "fail", detail: `계정 잔액은 작년 말과 같지만 ${splitNote}`, rows: split, evidence };
  if (unknowns) return { id, title, status: "unknown", detail: `${cnt(unknowns)}개 계정의 작년 말 시산표 금액을 읽지 못했습니다.`, rows: bad, evidence };
  return { id, title, status: "ok", evidence, detail: `자산·부채 ${cnt(codes.length)}개 계정의 작년 말 잔액이 올해 초기이월과 같습니다(자본은 손익 대체 전이라 보지 않음).` };
}
