// 제안 7 「장부 입력 지연 안내」: 전표가 전표일보다 얼마나 늦게 장부에 들어오는지 세어, 이번 달·전월 숫자가 왜 적은지 안내한다.
// 장부 숫자는 바꾸지 않는다(보정·추정 금액 없음). 건수와 날짜만 본다.
// 쓰는 칸(원 줄 RawRow): da_date(전표일 YYYYMMDD), no_acct(전표번호), dt_insert(위하고가 적어 둔 입력 시각), cd_acctit(계정코드).
// 정규화된 JournalLine(journal.ts)에는 dt_insert 가 없다 → fromCaptures 의 journalRows(원 줄)를 넘긴다.
import type { RawRow } from "./journal";
import { normDate } from "./journal";
import { isCost, isExpense, isRevenue } from "./accounts";
import { esc, md } from "../report/format";

export type EntryKind = "매출 전표" | "매입·비용 전표" | "그 밖 전표";
export const ENTRY_KINDS: EntryKind[] = ["매출 전표", "매입·비용 전표", "그 밖 전표"];
/** 종류별 건수가 이보다 적으면 판단하지 않는다. */
export const MIN_VOUCHERS = 30;
/** 달별 곡선에 쓰려면 그 달 그 종류 전표가 이만큼은 있어야 한다. */
const MIN_MONTH = 5;

/** 지금 달 상태(전월·이번 달) 추정: 건수 기준. */
export interface MonthEst {
  month: string;              // YYYY-MM
  /** 과거 같은 시점(달 끝 기준 같은 날수)에 들어와 있던 전표 비율(%), 과거 달들의 중앙값. */
  pctNow: number | null;
  /** 보통 90%가 들어오는 날짜(YYYY-MM-DD). 이미 지났으면 지난 날짜. 못 구하면 null. */
  p90Date: string | null;
  /** 근거로 쓴 과거 달 수(비율 / 90% 날짜). */
  basisPct: number; basisP90: number;
}
export interface KindLag {
  kind: EntryKind;
  n: number;                  // 최근 6개월(기준 달들) 전표 수
  median: number | null;      // 입력 지연일 중앙값
  p90: number | null;         // 90%가 들어오기까지 걸린 날
  low: boolean;               // n < MIN_VOUCHERS
  prev: MonthEst | null;      // 전월
  cur: MonthEst | null;       // 이번 달
}
export interface EntryLagResult {
  asOf: string;
  months: string[];           // 기준으로 쓴 달들(YYYY-MM)
  from: string; to: string;   // 기준 전표일 범위
  vouchers: number;           // 전표 수(전체)
  noInsert: number;           // 입력 시각을 못 읽은 전표 수
  kinds: KindLag[];
  summary: string;            // 한 줄 결론
}

// ---- 날짜 도구(UTC 달력, 시간대 영향 없음) ----
const dn = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 86400000;
const fromDn = (n: number) => new Date(n * 86400000).toISOString().slice(0, 10);
const monthOf = (s: string) => s.slice(0, 7);
const monthEnd = (m: string) => fromDn(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 1) / 86400000 - 1);
const addMonths = (m: string, k: number) => { const t = +m.slice(0, 4) * 12 + (+m.slice(5, 7) - 1) + k; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`; };
const iso8 = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
const insertDay = (v: unknown): string | null => {
  const m = /^\s*(\d{4})-(\d{2})-(\d{2})/.exec(v == null ? "" : String(v));
  if (!m) return null;
  const s = `${m[1]}-${m[2]}-${m[3]}`;
  return fromDn(dn(s)) === s ? s : null;
};
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2]! : (s[n / 2 - 1]! + s[n / 2]!) / 2) : null; };
/** 90번째 백분위(가장 가까운 순위): 작은 쪽부터 세어 90%가 되는 값. */
const p90of = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.ceil(s.length * 0.9) - 1]! : null; };

interface Voucher { date: string; kind: EntryKind; insert: string | null }

/** 원 줄 → 전표(전표일+전표번호). 입력일 = 그 전표 줄 중 가장 이른 dt_insert 의 날짜. */
export function vouchersOf(rows: RawRow[]): Voucher[] {
  const by = new Map<string, { date: string; rev: boolean; cost: boolean; insert: string | null }>();
  for (const r of rows) {
    const d = normDate(r.da_date);
    if (!d) continue;
    const no = String(r.no_acct ?? "").trim();
    const k = `${d}-${no}`;
    let v = by.get(k);
    if (!v) { v = { date: iso8(d), rev: false, cost: false, insert: null }; by.set(k, v); }
    const acct = String(r.cd_acctit ?? "").trim();
    if (acct) { if (isRevenue(acct)) v.rev = true; if (isExpense(acct) || isCost(acct)) v.cost = true; }
    const ins = insertDay(r.dt_insert);
    if (ins && (!v.insert || ins < v.insert)) v.insert = ins;
  }
  return [...by.values()].map((v) => ({ date: v.date, kind: v.rev ? "매출 전표" : v.cost ? "매입·비용 전표" : "그 밖 전표", insert: v.insert }));
}

function estimate(target: string, asOf: string, refs: { month: string; offs: number[] }[]): MonthEst {
  const t = dn(asOf) - dn(monthEnd(target));              // 달 끝에서 오늘까지 날수(이번 달이면 음수)
  const pcts: number[] = [], k90: number[] = [];
  for (const m of refs) {
    const done = m.offs.filter((o) => o <= t).length;
    pcts.push((done / m.offs.length) * 100);
    const s = [...m.offs].sort((a, b) => a - b);
    const k = s[Math.ceil(s.length * 0.9) - 1]!;
    if (dn(monthEnd(m.month)) + k <= dn(asOf)) k90.push(k);   // 아직 90%가 안 들어온 달은 끝을 모르니 뺀다
  }
  const pm = median(pcts), km = median(k90);
  return {
    month: target, pctNow: pm === null ? null : Math.round(pm),
    p90Date: km === null ? null : fromDn(dn(monthEnd(target)) + Math.round(km)),
    basisPct: pcts.length, basisP90: k90.length,
  };
}

export function entryLag(rows: RawRow[], asOf: string): EntryLagResult {
  const vs = vouchersOf(rows);
  const cur = monthOf(asOf), prev = addMonths(cur, -1);
  // 기준 달: 달이 끝난 지 한 달 넘은 6개 달(전전월부터 거슬러). 전월·이번 달은 덜 들어와 지연이 짧게 보이므로 기준에서 뺀다.
  const months = Array.from({ length: 6 }, (_, i) => addMonths(cur, -2 - i)).reverse();
  const from = `${months[0]}-01`, to = monthEnd(months[5]!);
  const noInsert = vs.filter((v) => !v.insert).length;
  const kinds: KindLag[] = ENTRY_KINDS.map((kind) => {
    const inWin = vs.filter((v) => v.kind === kind && v.insert && v.date >= from && v.date <= to);
    const lags = inWin.map((v) => Math.max(0, dn(v.insert!) - dn(v.date)));
    const refs = months.map((m) => ({ month: m, offs: inWin.filter((v) => monthOf(v.date) === m).map((v) => dn(v.insert!) - dn(monthEnd(m))) }))
      .filter((m) => m.offs.length >= MIN_MONTH);
    const low = lags.length < MIN_VOUCHERS;
    return {
      kind, n: lags.length, low,
      median: lags.length ? median(lags) : null, p90: lags.length ? p90of(lags) : null,
      prev: !low && refs.length ? estimate(prev, asOf, refs) : null,
      cur: !low && refs.length ? estimate(cur, asOf, refs) : null,
    };
  });
  return { asOf, months, from, to, vouchers: vs.length, noInsert, kinds, summary: summaryOf(kinds, prev, cur, asOf) };
}

const mon = (m: string) => `${+m.slice(5, 7)}월`;
const dateKo = (d: string) => `${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일`;

function sentence(label: string, e: MonthEst, asOf: string): string {
  const when = e.p90Date === null ? "" : e.p90Date <= asOf ? `보통 ${dateKo(e.p90Date)}쯤 90%가 들어오는데 그 시점은 이미 지났습니다.` : `보통 ${dateKo(e.p90Date)}쯤 90%가 들어옵니다.`;
  const now = e.pctNow === null ? "" : `지금은 과거 같은 시점 기준 약 ${e.pctNow}% 들어온 상태입니다.`;
  return `${mon(e.month)} ${label} 전표는 ${when}${when && now ? " " : ""}${now}`.trim();
}

function summaryOf(kinds: KindLag[], prev: string, cur: string, asOf: string): string {
  const cost = kinds.find((k) => k.kind === "매입·비용 전표")!;
  if (cost.low || !cost.prev || !cost.cur) return "비용 전표는 판단하기에 기록이 적음 — 입력이 얼마나 늦는지 아직 말하기 어렵습니다.";
  const parts = [cost.prev, cost.cur].filter((e) => e.pctNow !== null || e.p90Date !== null).map((e) => sentence("비용", e, asOf));
  return parts.length ? parts.join(" ") : "비용 전표는 판단하기에 기록이 적음.";
}

export function renderEntryLag(r: EntryLagResult): string {
  const pc = (e: MonthEst | null) => (e && e.pctNow !== null ? `${e.pctNow}%` : "–");
  const dt = (e: MonthEst | null) => (e && e.p90Date ? md(e.p90Date) : "–");
  const days = (x: number | null) => (x === null ? "–" : `${Math.round(x * 10) / 10}일`);
  const prevM = mon(monthOf(addMonths(r.asOf, -1))), curM = mon(monthOf(r.asOf));
  const rows = r.kinds.map((k) => k.low
    ? `<tr><td>${esc(k.kind)}</td><td class="n">${k.n.toLocaleString("ko-KR")}건</td><td colspan="6">판단하기에 기록이 적음</td></tr>`
    : `<tr><td>${esc(k.kind)}</td><td class="n">${k.n.toLocaleString("ko-KR")}건</td><td class="n">${days(k.median)}</td><td class="n">${days(k.p90)}</td><td class="n">${pc(k.prev)}</td><td class="n">${dt(k.prev)}</td><td class="n">${pc(k.cur)}</td><td class="n">${dt(k.cur)}</td></tr>`).join("");
  const how = `최근 6개월 전표(전표일 ${esc(r.from)} ~ ${esc(r.to)}, 달이 끝난 지 한 달 넘은 달만; 전월·이번 달은 아직 덜 들어와 기준에서 뺌)를 전표일+전표번호로 묶어 셉니다(전표 ${r.vouchers.toLocaleString("ko-KR")}건 중 입력 시각을 못 읽은 ${r.noInsert.toLocaleString("ko-KR")}건은 뺌). `
    + `입력 지연일 = 입력일 − 전표일(그 전표 줄 중 가장 이른 입력 시각의 날짜, 음수는 0). 입력 시각(dt_insert)은 위하고가 적어 둔 값입니다. `
    + `종류는 계정코드로 나눔: 매출 계정이 있으면 매출, 비용·원가 계정이 있으면 매입·비용, 나머지는 그 밖. 90%가 들어온 날 = 지연일을 작은 순으로 세어 90번째 백분위. `
    + `「지금 몇 % 들어옴」 = 과거 각 달에서 달 끝 기준 같은 날수에 이미 입력돼 있던 전표 비율의 중앙값, 「90% 예상일」 = 과거 각 달에서 90%가 들어온 날(달 끝 기준)의 중앙값을 그 달 끝에 더한 날짜입니다(건수 기준, 금액으로 추정하지 않음; 그 종류가 ${MIN_VOUCHERS}건 미만이면 판단하지 않음). `
    + `장부 숫자는 바꾸지 않았고 보정·추정 금액도 더하지 않았습니다. 이번 달·전월 숫자가 적은 것은 전표가 아직 덜 들어왔기 때문일 수 있습니다.`;
  return `<section class="block"><h2>장부 입력 지연 안내</h2><p>${esc(r.summary)}</p>
<p class="meta">전표는 전표일보다 보통 며칠 늦게 장부에 들어옵니다. 그래서 이번 달·전월 숫자는 잠정입니다.</p>
<table><thead><tr><th>종류</th><th class="n">건수</th><th class="n">중앙값</th><th class="n">90% 들어온 날</th><th class="n">${esc(prevM)} 들어온 비율</th><th class="n">${esc(prevM)} 90% 예상일</th><th class="n">${esc(curM)} 들어온 비율</th><th class="n">${esc(curM)} 90% 예상일</th></tr></thead><tbody>${rows}</tbody></table>
<details class="how"><summary>계산 방법</summary><p class="meta">${how}</p></details></section>`;
}
