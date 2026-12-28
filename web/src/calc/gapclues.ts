// 프로젝트 이익 차이의 건별 추정 원인(사용자 2026-12-08).
// 「약 40만원 적게 차이 남 → 어떤 건이 여기 입력돼야 하는데 다르게 입력됨」처럼 차이를 만든 구체적인 건(장부 줄·지급요청)을 짚는다.
// 예시 하나가 아니라 차이가 생길 수 있는 경우를 모두 규칙으로 둔다(CLUE_RULES). 금액·원인별 합(profitgap.ts)은 바꾸지 않고 까닭과 근거만 더한다.
// 잇는 기준은 프로젝트 코드·거래처 코드·전표번호·금액뿐이다. 이름으로 짐작하지 않는다(거래처 이름 → 코드는 trades.ts 표가 하나로 정한 것만).
import type { JournalLine } from "./journal";
import { isRevenue, isCost, plSection } from "./accounts";
import { plValue } from "./profit";
import { tradeKey, voucherKey, addVoucherLine, groupByVoucher } from "./keys";
import { daysBetween, lineId, toIso, mdPad as md } from "./util";
import { duplicateLines } from "./dupvouchers";
import type { CardUse } from "./recurring";
import type { CheckFixes } from "./fixes";
import { isCardPay, payLabel } from "./payreq";
import { afterWithholding, fitsPay, sameWon } from "./projects";
import { withholdOf, type Withhold } from "../closing/rules";
import { VAT_IN, netOfGross, vatOfGross } from "./vat";
import { cnt, wonT } from "./money";
export { fitsPay };

export type ClueRule =
  | "rev_none" | "rev_vat" | "rev_partial" | "rev_over" | "rev_other_quote" | "rev_nocode" | "rev_othercode" | "rev_dup" | "rev_cancel"
  | "cost_unreq" | "cost_other_req" | "req_elsewhere" | "cost_sga" | "voucher_nocode" | "req_bundle" | "req_amount_off" | "cost_dup"
  | "card_vat" | "req_not_yet" | "req_pending" | "req_stale" | "req_ambiguous" | "same_amount" | "future_date";

/** 전표가 이 날수보다 더 앞서면 그 요청·행사의 전표로 보지 않는다(사용자 카드 2026-12-28 「훨씬 앞선 전표는 짚지 않게」).
 *  실제 자료(2026-12-28)에서 제대로 이어진 것 가운데 가장 이른 것: 요청 749건은 등록 70일 전, 계산서 254줄은 행사 시작 263일 전, 원가 1,614줄은 226일 전. */
export const REQ_LEAD_DAYS = 90, EVENT_LEAD_DAYS = 270;

/** 원인 종류 목록(화면의 「원인 종류」 표와 거르기 단추). side = 매출 쪽인지 원가 쪽인지. how = 무엇을 보고 짚나. */
export const CLUE_RULES: { key: ClueRule; side: "매출" | "원가" | "기간"; name: string; how: string }[] = [
  { key: "rev_none", side: "매출", name: "매출 계산서 없음", how: "장부 매출 0. 행사일이 지났는지로 발행 누락인지 행사 전인지 가름" },
  { key: "rev_vat", side: "매출", name: "견적을 부가세 포함으로 적음", how: "장부 매출 = 견적 ÷ 1.1" },
  { key: "rev_partial", side: "매출", name: "계산서 일부만 발행", how: "장부 매출 < 견적. 발행한 계산서 장수와 남은 금액" },
  { key: "rev_over", side: "매출", name: "견적보다 계산서 더 발행", how: "장부 매출 > 견적. 계산서 줄" },
  { key: "rev_other_quote", side: "매출", name: "다른 프로젝트 계산서로 보임", how: `이 코드 계산서 한 장 금액이 다른 프로젝트 견적과 같고, 그 프로젝트는 매출이 모자람(그 행사 시작보다 ${EVENT_LEAD_DAYS}일 넘게 앞선 계산서는 뺌)` },
  { key: "rev_nocode", side: "매출", name: "계산서에 프로젝트 코드 빠짐", how: `이 프로젝트 매출 거래처 코드의 매출 줄 중 프로젝트 코드가 없는 줄(모자란 금액 안쪽, 행사 시작보다 ${EVENT_LEAD_DAYS}일 넘게 앞선 줄은 뺌)` },
  { key: "rev_othercode", side: "매출", name: "계산서가 다른 프로젝트 코드로 들어감", how: `같은 거래처 코드 매출 줄이 견적보다 더 발행된 다른 프로젝트에 있음(모자란 금액 안쪽, 행사 시작보다 ${EVENT_LEAD_DAYS}일 넘게 앞선 줄은 뺌)` },
  { key: "rev_dup", side: "매출", name: "계산서 중복 의심", how: "중복 입력 의심 전표(같은 날·같은 계정·거래처·프로젝트·금액, 전표번호만 다름, 취소된 것 뺌)의 이 코드 매출 줄" },
  { key: "rev_cancel", side: "매출", name: "매출 취소(수정 계산서)", how: "이 코드에 금액이 음수인 매출 줄" },
  { key: "cost_unreq", side: "원가", name: "지급요청 없이 들어온 원가", how: "이 코드 원가 줄 중 지급요청과 이어지지 않은 줄(장부 원가 > 실행가일 때)" },
  { key: "cost_other_req", side: "원가", name: "다른 프로젝트 요청 건이 이 코드로 들어옴", how: `이어지지 않은 원가 줄과 거래처 코드·금액이 같은 다른 프로젝트의 지급요청(장부에서 못 찾은 것, 전표가 요청 등록보다 ${REQ_LEAD_DAYS}일 넘게 앞서면 뺌)` },
  { key: "req_elsewhere", side: "원가", name: "이 프로젝트 요청이 다른 곳에 입력됨", how: `장부에서 못 찾은 이 프로젝트 요청과 거래처 코드·금액이 같은 원가 줄이 다른 프로젝트 코드나 코드 없이 있음(요청 등록보다 ${REQ_LEAD_DAYS}일 넘게 앞선 줄은 뺌)` },
  { key: "cost_sga", side: "원가", name: "원가를 판관비 계정으로 입력", how: "이 코드가 붙은 판관비 계정 줄(장부 원가에서 빠짐)" },
  { key: "voucher_nocode", side: "원가", name: "같은 전표 안에서 프로젝트 코드 빠짐", how: "이 코드 줄과 같은 전표번호에 프로젝트 코드 없는 매출·원가 줄" },
  { key: "req_bundle", side: "원가", name: "여러 요청을 한 번에 지급", how: `이어지지 않은 원가 줄 하나 = 같은 거래처 코드의 못 찾은 요청 여럿의 합(전표가 요청 등록보다 ${REQ_LEAD_DAYS}일 넘게 앞서면 뺌)` },
  { key: "req_amount_off", side: "원가", name: "요청과 장부 금액이 조금 다름", how: `같은 거래처 코드의 못 찾은 요청과 이어지지 않은 원가 줄 금액 차이 10% 안쪽(끝수·할인·원천세, 전표가 요청 등록보다 ${REQ_LEAD_DAYS}일 넘게 앞서면 뺌)` },
  { key: "cost_dup", side: "원가", name: "원가 중복 입력 의심", how: "중복 입력 의심 전표(같은 날·같은 계정·거래처·프로젝트·금액, 전표번호만 다름, 취소된 것 뺌)의 이 코드 원가 줄" },
  { key: "card_vat", side: "원가", name: "카드 결제 부가세 몫", how: "법인카드 지급요청의 부가세(요청액 ÷ 11). 실행가엔 들어 있고 장부 원가엔 없음" },
  { key: "req_not_yet", side: "원가", name: "실행가 중 아직 요청 안 함", how: "실행가 − 지급요청 합계(부가세 뺌)" },
  { key: "req_pending", side: "원가", name: "승인 전 지급요청", how: "아직 장부에 없는 요청(지급 뒤 들어옴)" },
  { key: "req_stale", side: "원가", name: "출금됐는데 장부에 없는 요청", how: "대표 승인까지 끝났는데 같은 코드·금액 원가 줄이 없음" },
  { key: "req_ambiguous", side: "원가", name: "장부 줄을 하나로 못 고른 요청", how: "같은 코드·금액 원가 줄이 여럿" },
  { key: "same_amount", side: "원가", name: "남은 차이와 같은 금액 줄", how: `나머지 원가 차이와 금액(또는 ÷1.1)이 같은 다른 코드·코드 없는 원가 줄이 하나(행사 시작보다 ${EVENT_LEAD_DAYS}일 넘게 앞선 줄은 뺌)` },
  { key: "future_date", side: "기간", name: "오늘 뒤 날짜 전표", how: "이 코드의 매출·원가 줄 중 날짜가 오늘 뒤(아직 셈에 안 들어감)" },
];

/** 잘못 입력됐거나 아직 덜 들어온 것으로 보이는 단서인가. 하나라도 있으면 시스템이 그 프로젝트의 차이를 스스로 끝내지 않는다(calc/profitgap.ts judgeDiff).
 *  원인 종류를 더하면 여기서 꼭 정해야 한다(빠지면 형 검사가 막는다). 매출·원가가 견적·실행가와 다른 것 자체는 단서가 아니다. */
export const CLUE_SUSPECT: Record<ClueRule, boolean> = {
  rev_none: false, rev_vat: false, rev_partial: false, rev_over: false, rev_cancel: false, cost_unreq: false, cost_sga: false, card_vat: false, req_not_yet: false,
  rev_other_quote: true, rev_nocode: true, rev_othercode: true, rev_dup: true, cost_other_req: true, req_elsewhere: true, voucher_nocode: true, req_bundle: true,
  req_amount_off: true, cost_dup: true, req_pending: true, req_stale: true, req_ambiguous: true, same_amount: true, future_date: true,
};

export interface ClueRow { code: string; quote: number; budget: number; revenue: number; cost: number; diff: number; parts: { key: string; amount: number }[];
  event: string | null; /** 원가 쪽 원인을 보는 프로젝트(팀장 승인, 사용자 2026-12-04). */ costScope: boolean }
/** client = 인트라넷 클라이언트의 거래처코드(trades.ts 표가 하나로 정한 것만). 이 코드 매출이 없을 때만 쓴다. */
export interface SaleRow { code: string; quote: number; revenue: number; client?: string | null; /** 행사 시작하는 날(YYYYMMDD). 모르면 날짜로 거르지 않는다. */ start?: string | null }
export interface CluePay { id: string; /** 화면에 보이는 목록 번호 */ no?: string; code: string | null; trade: string | null; amount: number; partner: string; /** 인트라넷 등록일(YYYYMMDD). 모르면 날짜로 거르지 않는다. */ reg?: string | null;
  status: "matched" | "liab" | "stale" | "pending" | "ambiguous" | "rejected" | "other" }
export interface ClueInput {
  asOf: string;
  /** 장부 매출·원가(rows·projects)를 센 마지막 날(넣은 전표 전부, statement bookedTo). 이날까지의 줄은 이미 셈에 든 것이라 단서로 본다. 비우면 asOf. */
  to?: string;
  rows: ClueRow[];
  /** 견적이 있는 모든 프로젝트의 견적·장부 매출·클라이언트 거래처코드. 차이 표(rows)에 없는 프로젝트도 계산서를 받을 쪽이 될 수 있다. */
  projects: readonly SaleRow[];
  /** 올해 + 작년 분개장(오늘 뒤 날짜 포함). */
  lines: JournalLine[];
  /** 재작년 분개장(있으면). 이 코드의 매출 줄만 계산서 장수·거래처·근거 줄로 쓴다. 요청 맞추기·중복 의심·코드 없는 매출 후보에는 넣지 않는다(오래된 같은 금액 줄은 후보만 늘린다). */
  older?: readonly JournalLine[];
  pays: CluePay[];
  /** 지급요청과 이어진 장부 원가 줄. */
  linked: Set<JournalLine>;
  /** 중복 의심 전표 중 본인이 확인함(문제 없음)으로 내린 묶음(dupKey). */
  dupSeen?: CheckFixes["seen"];
  /** 카드 사용 줄: 카드 승인으로 확인된 묶음은 중복 단서가 아니다(calc/dupvouchers.ts). */
  cards?: readonly CardUse[] | null;
}
export interface ClueLine { id: string; date: string; account: string; trade: string; project: string; amount: number }
export interface Clue { rule: ClueRule; text: string; amount: number; lines: ClueLine[]; reqs: { id: string; no?: string; partner: string; amount: number }[]; /** 「계산서 미발행」의 반대 근거가 되는 단서: 계산서의 제 프로젝트(code)와 그 몫(billedElsewhere 가 모은다). */ billed?: Billed & { code: string } }
/** 「계산서 미발행」의 반대 근거: 덜 끊긴 것처럼 보이지만 계산서가 다른 곳에 들어가 있거나 견적을 잘못 적은 것으로 보이는 금액.
 *  all = 모자란 금액이 모두 설명됨(금액이 INVOICE_SLACK 안에서 맞고 다른 프로젝트 몫일 수 없음). */
export interface Billed { amount: number; text: string; all: boolean }
/** 견적과 장부 매출이 이 안쪽으로 다르면 같은 것으로 본다(계산서 미발행 판정·반대 근거가 함께 쓴다). */
export const INVOICE_SLACK = 100_000;
const tooEarly = (l: JournalLine, day: string | null | undefined, max: number) => !!day && daysBetween(l.date, day) > max;
/** 요청보다 훨씬 앞선 전표 · 행사보다 훨씬 앞선 전표. */
const beforeReq = (l: JournalLine, p: CluePay) => tooEarly(l, p.reg, REQ_LEAD_DAYS);
const beforeEvent = (l: JournalLine, x: SaleRow | undefined) => tooEarly(l, x?.start, EVENT_LEAD_DAYS);

const r0 = (v: number) => Math.round(v) + 0;
const revA = plValue, costA = plValue;   // 정상 방향 금액은 profit.ts 한 곳
/** 원천세(rate)를 뗀 뒤 net 이 되는 지급 총액들(끝수 때문에 여럿이거나 없을 수 있음). */
function grossesOf(net: number, rate: number, local: number): number[] {
  const g0 = Math.floor(net / (1 - rate * (1 + local))); // 소득세 rate + 지방소득세(그 비율) 근처에서 찾기 시작(부가세 아님)
  const out: number[] = [];
  for (let g = g0 - 40; g <= g0 + 40; g++) if (afterWithholding(g, rate, local) === net) out.push(g);
  return out;
}
/** 장부 원가 한 줄이 여러 요청의 합계와 같은 건인지(묶음 지급). 원천세는 요청마다 따로 뗀 것으로 보고,
 *  각 요청의 지급 총액을 더해 장부 줄과 원 단위로 같은지 본다(검토 2026-12-16: 총액에서 한 번 떼면 끝수가 달라 묶음을 놓침). */
export function fitsBundle(line: number, pays: number[], w: Withhold): boolean {
  const total = pays.reduce((a, p) => a + p, 0);
  if (line === total || sameWon(line, netOfGross(total))) return true;
  return w.rates.some((rate) => {
    let sums = new Set([0]);
    for (const p of pays) {
      const gs = grossesOf(p, rate, w.local);
      const next = new Set<number>();
      for (const a of sums) for (const g of gs) if (a + g <= line) next.add(a + g);
      if (!next.size) return false;
      sums = next;
    }
    return sums.has(line);
  });
}
const projLabel = (l: JournalLine) => l.projectCode ? `[${l.projectCode}]` : "코드 없음";
const isoD = (d: string) => /^\d{8}$/.test(d) ? toIso(d) : d;
const asLine = (l: JournalLine, amount: number): ClueLine => ({ id: lineId(l), date: isoD(l.date), account: l.accountName, trade: l.tradeName, project: projLabel(l), amount: r0(amount) });
const clueAmounts = (rows: JournalLine[]) => ({
  amount: rows.reduce((a, l) => a + Math.abs(plValue(l)), 0),
  lines: rows.slice(0, 5).map((l) => asLine(l, plValue(l))),
});
const topAcc = (ls: JournalLine[], a: (l: JournalLine) => number) => {
  const m = new Map<string, number>(); for (const l of ls) m.set(l.accountName, (m.get(l.accountName) ?? 0) + a(l));
  return [...m.entries()].sort((x, y) => y[1] - x[1]).slice(0, 2).map(([k]) => k).join("·");
};
const reqOf = (p: CluePay) => ({ id: p.id, ...(p.no ? { no: p.no } : {}), partner: p.partner, amount: p.amount });
const no = (p: CluePay) => payLabel(p.no, p.id);

/** 차이 있는 프로젝트마다 건별 추정 원인. 영향 금액이 큰 순. */
export function gapClues(inp: ClueInput): Map<string, Clue[]> {
  const to = inp.to && inp.to > inp.asOf ? inp.to : inp.asOf;
  const local = withholdOf(+inp.asOf.slice(0, 4));   // 원천징수 맞추기의 세율·개인지방소득세 비율(한 번만 읽음)
  const out = new Map<string, Clue[]>();
  const want = new Set(inp.rows.map((r) => r.code));
  // 중복 입력 판정은 calc/dupvouchers.ts 한 곳(같은 날·같은 줄 묶음·취소 전표 반영, 확인함으로 내린 묶음 뺌, 중복 계산 묶음 8).
  const dups = duplicateLines(inp.lines, inp.dupSeen, inp.cards ?? null);
  const by = new Map<string | null, { rev: JournalLine[]; cost: JournalLine[]; sga: JournalLine[]; future: JournalLine[] }>();
  const slot = (c: string | null) => by.get(c) ?? by.set(c, { rev: [], cost: [], sga: [], future: [] }).get(c)!;
  const byVoucher = new Map<string, JournalLine[]>();
  const revAll: JournalLine[] = [];
  for (const l of inp.older ?? []) if (l.projectCode && isRevenue(l.account)) slot(l.projectCode).rev.push(l);
  for (const l of inp.lines) {
    const rev = isRevenue(l.account), cost = !rev && isCost(l.account, l.accountName);
    const sga = !rev && !cost && plSection(l.account) === "판관비";
    if (!rev && !cost && !sga) continue;
    if (l.date > to) { if (l.projectCode && want.has(l.projectCode) && (rev || cost)) slot(l.projectCode).future.push(l); continue; }
    if (rev || cost) addVoucherLine(byVoucher, l);
    if (rev) revAll.push(l);
    const s = slot(l.projectCode);
    if (rev) s.rev.push(l); else if (cost) s.cost.push(l); else s.sga.push(l);
  }
  const payBy = new Map<string, CluePay[]>();
  const pays = inp.pays.map((p) => ({ ...p, trade: p.trade ? tradeKey(p.trade) || null : null }));
  for (const p of pays) if (p.code) (payBy.get(p.code) ?? payBy.set(p.code, []).get(p.code)!).push(p);
  const unfound = (p: CluePay) => p.status === "stale" || p.status === "pending" || p.status === "ambiguous";
  const otherUnfound = pays.filter((p) => unfound(p) && p.trade);
  // 다른 프로젝트(차이 없는 것 포함)의 원가 줄도 「이 프로젝트 요청이 다른 곳에 입력됨」 후보다.
  const costFree = inp.lines.filter((l) => l.date <= to && !isRevenue(l.account) && isCost(l.account, l.accountName) && !inp.linked.has(l) && costA(l) > 0);
  const used = new Set<JournalLine>();   // 한 줄은 한 단서에서만 짚는다(이어지지 않은 원가 줄 → 다른 요청·묶음·금액 차이 순)

  const usedReq = new Set<string>();   // 한 요청도 한 단서에서만
  const pre = new Map<string, Clue[]>();
  for (const r of inp.rows) {
    if (!r.costScope) continue;
    const list: Clue[] = []; pre.set(r.code, list);
    const add = (c: Clue) => { list.push(c); };
    const mine = payBy.get(r.code) ?? [];
    const un = slot(r.code).cost.filter((l) => !inp.linked.has(l) && costA(l) > 0);
    const myUnfound = mine.filter((p) => unfound(p) && p.trade);
    const elsewhere = costFree.filter((l) => l.projectCode !== r.code);
    // 이 프로젝트의 못 찾은 요청 ↔ 이어지지 않은 이 코드 원가 줄: 묶음 지급, 금액이 조금 다름
    for (const l of un) {
      const same = myUnfound.filter((p) => !usedReq.has(p.id) && p.trade === tradeKey(l.tradeCode) && !beforeReq(l, p));
      if (same.length < 2 || same.length > 12) continue;
      let found: CluePay[] | null = null;
      for (let m = 1; m < 1 << same.length && !found; m++) {
        const pick = same.filter((_, i) => m & (1 << i));
        if (pick.length >= 2 && fitsBundle(costA(l), pick.map((p) => p.amount), local)) found = pick;
      }
      if (found) { used.add(l); found.forEach((p) => usedReq.add(p.id)); add({ rule: "req_bundle", amount: costA(l), lines: [asLine(l, costA(l))], reqs: found.map(reqOf),
        text: `원가 줄 ${wonT(costA(l))} = 요청 ${found.map((p) => no(p)).join("·")} 합계 → 여러 요청을 한 번에 지급해 요청과 하나씩 안 이어짐(같은 건)` }); }
    }
    for (const l of un) {
      if (used.has(l)) continue;
      const near = myUnfound.filter((p) => !usedReq.has(p.id) && p.trade === tradeKey(l.tradeCode) && !beforeReq(l, p) && !fitsPay(costA(l), p.amount, local)
        && [p.amount, netOfGross(p.amount)].some((v) => Math.abs(costA(l) - v) <= v * 0.1));
      if (near.length !== 1) continue;
      const p = near[0]!, base = [p.amount, netOfGross(p.amount)].sort((a, b) => Math.abs(costA(l) - a) - Math.abs(costA(l) - b))[0]!;
      used.add(l); usedReq.add(p.id);
      add({ rule: "req_amount_off", amount: Math.abs(costA(l) - base), lines: [asLine(l, costA(l))], reqs: [reqOf(p)],
        text: `요청 ${no(p)} ${wonT(p.amount)}${base !== p.amount ? `(부가세 뺀 ${wonT(base)})` : ""}과 장부 줄 ${wonT(costA(l))}이 ${wonT(Math.abs(costA(l) - base))} 다름 → 끝수·할인·원천세·부분 지급으로 금액이 달라 같은 건으로 안 이어짐` });
    }
    // 이어지지 않은 이 코드 원가 줄이 다른 프로젝트의 못 찾은 요청과 거래처 코드·금액이 같음
    for (const l of un) {
      if (used.has(l)) continue;
      const hit = otherUnfound.filter((p) => !usedReq.has(p.id) && p.code !== r.code && p.trade === tradeKey(l.tradeCode) && !beforeReq(l, p) && fitsPay(costA(l), p.amount, local));
      if (hit.length !== 1) continue;
      used.add(l); usedReq.add(hit[0]!.id);
      add({ rule: "cost_other_req", amount: costA(l), lines: [asLine(l, costA(l))], reqs: [reqOf(hit[0]!)],
        text: `원가 줄 ${wonT(costA(l))}이 [${hit[0]!.code}] 요청 ${no(hit[0]!)}(${hit[0]!.partner})과 거래처·금액이 같음 → 그 프로젝트 원가가 이 코드로 들어온 것으로 보임(전표 프로젝트를 [${hit[0]!.code}](으)로)` });
    }
    // 이 프로젝트의 못 찾은 요청 → 다른 코드·코드 없는 원가 줄
    for (const p of myUnfound) {
      if (usedReq.has(p.id)) continue;
      const hit = elsewhere.filter((l) => !used.has(l) && tradeKey(l.tradeCode) === p.trade && !beforeReq(l, p) && fitsPay(costA(l), p.amount, local));
      if (hit.length !== 1) continue;
      used.add(hit[0]!); usedReq.add(p.id);
      add({ rule: "req_elsewhere", amount: costA(hit[0]!), lines: [asLine(hit[0]!, costA(hit[0]!))], reqs: [reqOf(p)],
        text: `요청 ${no(p)}(${p.partner} ${wonT(p.amount)})이 장부에서는 ${projLabel(hit[0]!)}(으)로 입력됨 → 전표 프로젝트를 [${r.code}](으)로 고치면 이 차이가 줄어듦` });
    }
  }

  // 프로젝트마다 모자란 매출과 매출 거래처. 매출이 하나도 없으면 인트라넷 클라이언트의 거래처코드로 찾고, 그때는 금액이 맞을 때만 짚는다.
  const near = (a: number, b: number) => Math.abs(a - b) <= INVOICE_SLACK;
  const sales = new Map(inp.projects.map((r) => {
    const short = r.quote - r.revenue;   // 차이 표(profitgap)의 원 단위 견적·매출로(표의 「매출 차이」와 같은 몫). 결산·보고의 안 낸 매출은 projects.ts plan.unbilled
    const own = new Set((by.get(r.code)?.rev ?? []).filter((l) => revA(l)).map((l) => tradeKey(l.tradeCode)).filter(Boolean)), client = r.client ? tradeKey(r.client) : "";
    const vat = r.quote - netOfGross(r.quote), net = short - vat;   // net = 견적을 부가세 포함으로 볼 때 공급가까지 모자란 금액
    // vatQuote: 견적을 부가세 포함으로 적은 것으로 보임. netDone: 그 공급가까지 다 끊김(더 끊긴 것은 덜 끊긴 것이 아니다) → 남은 금액은 부가세뿐
    const vatQuote = !!r.revenue && Math.abs(net) <= Math.max(1000, r.quote * 0.002);
    return [r.code, { code: r.code, quote: r.quote, revenue: r.revenue, start: r.start ?? null, short, vat, net, vatQuote, netDone: vatQuote && net <= INVOICE_SLACK, trades: own.size ? own : new Set(client ? [client] : []), byClient: !own.size }];
  }));
  /** 이 계산서(줄·합계)를 자기 몫이라 할 수 있는 다른 프로젝트: 거래처가 같고, 모자란 금액이 같거나 견적에 든 부가세를 빼면 같다(남은 것이 부가세뿐이면 뺀다). 있으면 어느 쪽 몫인지 모른다(코드 없는 매출·다른 코드에 든 매출 모두 이 판정 하나). */
  const rivalsOf = (codes: readonly string[], lines: readonly JournalLine[], sum: number) => [...sales.values()]
    .filter((x) => !codes.includes(x.code) && !x.netDone && (near(sum, x.short) || near(sum, x.net)) && lines.every((l) => x.trades.has(tradeKey(l.tradeCode)) && !beforeEvent(l, x))).map((x) => `[${x.code}]`);
  type Sale = NonNullable<ReturnType<typeof sales.get>>;
  const sumOf = (ls: readonly JournalLine[]) => ls.reduce((a, l) => a + revA(l), 0);
  const billsOf = (ls: readonly JournalLine[]) => [...groupByVoucher(ls).values()];
  const over = (code: string) => { const x = sales.get(code); return x ? -x.short : -Infinity; };
  const could = (me: Sale) => (l: JournalLine) => revA(l) > 0 && revA(l) <= me.short + 1 && me.trades.has(tradeKey(l.tradeCode)) && !beforeEvent(l, me);
  /** 이 프로젝트 몫일 수 있는 매출 줄: 코드 없는 것, 견적보다 더 끊긴 다른 코드에 든 것. */
  const noCode = (me: Sale) => (by.get(null)?.rev ?? []).filter(could(me));
  const inOther = (me: Sale) => revAll.filter((l) => could(me)(l) && l.projectCode && l.projectCode !== me.code && over(l.projectCode) >= revA(l) - 1);
  /** 모자란 금액과 맞는 줄: 모두 합쳐 맞으면 전부, 한 장(전표)만 맞으면 그 장. 없으면 null. */
  const fitOf = (me: Sale, cand: readonly JournalLine[]): readonly JournalLine[] | null => {
    if (cand.length && near(sumOf(cand), me.short)) return cand;
    const one = billsOf(cand).filter((ls) => near(sumOf(ls), me.short));
    return one.length === 1 ? one[0]! : null;
  };
  /** 견적보다 더 끊긴 프로젝트의 계산서 한 장(전표)이 매출이 모자란 다른 프로젝트 하나의 견적(또는 ÷ 1.1)과 같은 것.
   *  sure = 거래처가 같고 이 코드가 그 계산서만큼 더 끊겼음. 아니면 금액만 같은 것이다. */
  const otherQuote = (me: Sale) => (me.short < -1 ? billsOf((by.get(me.code)?.rev ?? []).filter((l) => revA(l))) : []).flatMap((ls) => {
    const v = sumOf(ls);
    const hit = v > 0 ? [...sales.values()].filter((x) => x.code !== me.code && x.quote > 0 && (sameWon(x.quote, v) || sameWon(netOfGross(x.quote), v)) && x.revenue + v <= x.quote + 1 && !ls.some((l) => beforeEvent(l, x))) : [];
    if (hit.length !== 1) return [];
    const to = hit[0]!, net = !sameWon(to.quote, v), sure = ls.every((l) => to.trades.has(tradeKey(l.tradeCode))) && v <= -me.short + INVOICE_SLACK;
    return [{ ls, v, to, net, sure, fits: near(v, (net ? netOfGross(to.quote) : to.quote) - to.revenue) }];
  });
  // 계산서 줄마다 그것으로 모자란 매출이 다 설명되는 프로젝트. 둘 이상이면 어느 쪽 몫인지 모르고, 하나면 그 프로젝트 몫이라 다른 프로젝트의 근거로 다시 쓰지 않는다.
  // 한 번 셀 때마다 그때까지 정해진 것만 보고 모두 센 뒤 한꺼번에 적고, 남은 계산서로 새로 맞는 프로젝트가 없을 때까지 되풀이한다(표에 놓인 순서와 상관없음).
  const claims = new Map<JournalLine, Set<string>>();
  const claim = (code: string, ls: readonly JournalLine[]) => { for (const l of ls) (claims.get(l) ?? claims.set(l, new Set()).get(l)!).add(code); };
  /** 다른 프로젝트를 다 설명하는 계산서(이 프로젝트는 아님). */
  const taken = (l: JournalLine, code: string) => { const c = claims.get(l); return !!c && !c.has(code); };
  let open = [...sales.values()].filter((x) => x.short > 1 && !x.netDone);
  const fitting = () => open.flatMap((x) => [noCode(x), inOther(x)].map((c) => ({ code: x.code, ls: fitOf(x, c.filter((l) => !taken(l, x.code))) ?? [] }))).filter((h) => h.ls.length);
  const given = [...sales.values()].flatMap((x) => otherQuote(x).filter((o) => o.sure && o.fits).map((o) => ({ code: o.to.code, ls: o.ls })));
  for (let hits = [...fitting(), ...given]; hits.length; hits = fitting()) {
    for (const h of hits) claim(h.code, h.ls);
    open = open.filter((x) => !hits.some((h) => h.code === x.code));
  }
  const claimants = (codes: readonly string[], ls: readonly JournalLine[]) => [...new Set(ls.flatMap((l) => [...(claims.get(l) ?? [])]))].filter((c) => !codes.includes(c)).map((c) => `[${c}]`);
  const others = (codes: readonly string[], ls: readonly JournalLine[], sum: number) => [...new Set([...rivalsOf(codes, ls, sum), ...claimants(codes, ls)])];
  const rivalNote = (rivals: string[]) => rivals.length ? `(${rivals.slice(0, 3).join("·")}도 그만큼 모자라 어느 쪽 몫인지 확인)` : "";
  /** 후보 매출 줄에서 이 프로젝트 몫: 모두 합쳐 맞으면 전부, 한 장(전표)만 맞으면 그 장, 아니면 전부 두되 맞지 않는다고 한다. 같은 금액이 모자란 다른 프로젝트가 있으면 어느 쪽 몫인지 모른다. */
  const revPick = (me: Sale, all: JournalLine[]) => {
    const cand = all.filter((l) => !used.has(l) && !taken(l, me.code)), fits = fitOf(me, cand), lines = fits ?? cand, sum = sumOf(lines);
    if (!lines.length || (me.byClient && !fits)) return null;
    const rivals = fits ? others([me.code], lines, sum) : [];
    if (!rivals.length) lines.forEach((l) => used.add(l));   // 어느 쪽 몫인지 모르면 양쪽에 다 보인다
    const note = fits ? rivalNote(rivals) : "(모자란 금액과 맞지 않음)";
    const billed = (where: string) => ({ code: me.code, amount: r0(Math.min(me.short, sum)), all: !!fits && !rivals.length, text: `같은 거래처 매출 ${wonT(sum)}이 ${where} 들어가 있음${note} → 전표 코드 확인` });
    return { lines, sum, billed };
  };

  for (const r of inp.rows) {
    const s = slot(r.code), cs: Clue[] = [];
    const put = (c: Clue) => { c.amount = r0(c.amount); if (c.amount || c.lines.length || c.reqs.length) cs.push(c); };
    // ── 매출 ──
    const revL = s.rev.filter((l) => revA(l));
    const bills = new Set(revL.filter((l) => revA(l) > 0).map(voucherKey)).size;
    const me = sales.get(r.code)!, short = me.short;
    if (r.revenue === 0 && r.quote > 0) {
      put({ rule: "rev_none", amount: r.quote, lines: [], reqs: [], text: r.event && r.event < inp.asOf
        ? `행사일(${md(r.event)})이 지났는데 매출 계산서가 없음 → 계산서 발행 누락인지, 계산서에 프로젝트 코드를 안 넣었는지 확인`
        : r.event ? `행사 전(${md(r.event)}) → 행사 뒤 계산서를 내면 맞춰짐` : "행사일을 모르고 매출 계산서가 없음" });
    } else if (me.vatQuote) {
      // 공급가까지 다 끊기지 않았으면 부가세 몫만 설명된 것이다.
      put({ rule: "rev_vat", billed: { code: r.code, amount: r0(me.netDone ? Math.abs(short) : me.vat), all: me.netDone, text: "견적을 부가세 포함으로 적은 것으로 보임 → 인트라넷 견적 확인" }, amount: Math.abs(short), lines: revL.slice(0, 5).map((l) => asLine(l, revA(l))), reqs: [],
        text: `장부 매출 ${wonT(r.revenue)} = 견적 ${wonT(r.quote)} ÷ 1.1 → 인트라넷 견적을 부가세 포함으로 적은 것으로 보임(견적을 공급가로 고침)` });
    } else if (short > 1) {
      put({ rule: "rev_partial", amount: short, lines: [...revL].sort((a, b) => revA(b) - revA(a)).slice(0, 5).map((l) => asLine(l, revA(l))), reqs: [],
        text: `계산서 ${cnt(bills)}장 ${wonT(r.revenue)}만 발행 → 남은 ${wonT(short)}은 아직 발행 전(나눠 발행 중)이거나 할인` });
    } else if (short < -1) {
      put({ rule: "rev_over", amount: -short, lines: [...revL].sort((a, b) => revA(b) - revA(a)).slice(0, 5).map((l) => asLine(l, revA(l))), reqs: [],
        text: `계산서 ${cnt(bills)}장이 견적보다 ${wonT(-short)} 많음 → 추가 작업 계산서인지, 다른 프로젝트 계산서가 이 코드로 들어왔는지 확인` });
      // 계산서 한 장(전표) 금액이 다른 프로젝트 견적과 같고 그 프로젝트 매출이 모자람(견적 ÷ 1.1 과 같으면 남는 것은 견적에 든 부가세 몫).
      for (const { ls, v, to: { code }, net, sure, fits } of otherQuote(me)) {
        const rivals = others([code, r.code], ls, v), only = sure ? "" : "(금액만 같음: 거래처나 더 끊긴 금액은 맞지 않아 우연일 수 있음)";
        put({ rule: "rev_other_quote", amount: v, lines: ls.map((l) => asLine(l, revA(l))), reqs: [],
          billed: { code, amount: r0(v), all: sure && fits && !rivals.length, text: `${net ? "견적 ÷ 1.1과" : "견적과"} 같은 매출 ${wonT(v)}이 [${r.code}] 코드로 들어가 있음${only}${rivalNote(rivals)} → 전표 코드${net ? "와 견적(부가세 포함인지)" : ""} 확인` },
          text: `계산서 ${wonT(v)}이 [${code}] 견적과 같고 그 프로젝트는 매출이 모자람 → ${sure ? `그 프로젝트 계산서가 이 코드로 들어온 것으로 보임(전표 프로젝트를 [${code}](으)로)` : `그 프로젝트 계산서인지 확인${only}`}` });
      }
    }
    if (short > 1) {
      const nc = revPick(me, noCode(me));
      if (nc) put({ rule: "rev_nocode", billed: nc.billed("프로젝트 코드 없이"), amount: Math.min(short, nc.sum), lines: nc.lines.slice(0, 5).map((l) => asLine(l, revA(l))), reqs: [],
        text: `같은 거래처의 프로젝트 코드 없는 매출 ${cnt(nc.lines.length)}줄 ${wonT(nc.sum)} → 이 프로젝트 계산서라면 전표에 프로젝트 [${r.code}] 넣기` });
      const oc = revPick(me, inOther(me));
      if (oc) put({ rule: "rev_othercode", billed: oc.billed("다른 프로젝트 코드로"), amount: Math.min(short, oc.sum), lines: oc.lines.slice(0, 5).map((l) => asLine(l, revA(l))), reqs: [],
        text: `같은 거래처 계산서 ${cnt(oc.lines.length)}줄이 견적보다 더 발행된 다른 프로젝트(${[...new Set(oc.lines.map(projLabel))].slice(0, 3).join(", ")})에 들어감 → 이 프로젝트 몫이면 전표 프로젝트를 [${r.code}](으)로` });
    }
    const rd = revL.filter((l) => revA(l) > 0 && dups.has(l));
    if (rd.length) put({ rule: "rev_dup", amount: rd.reduce((a, l) => a + revA(l), 0), lines: rd.slice(0, 5).map((l) => asLine(l, revA(l))), reqs: [],
      text: `같은 날·같은 거래처·같은 금액 매출 전표 ${cnt(rd.length)}줄이 전표번호만 다름 → 같은 계산서를 두 번 입력했는지 확인` });
    const rc = revL.filter((l) => revA(l) < 0);
    if (rc.length) put({ rule: "rev_cancel", amount: -rc.reduce((a, l) => a + revA(l), 0), lines: rc.slice(0, 5).map((l) => asLine(l, revA(l))), reqs: [],
      text: `매출 취소 줄 ${cnt(rc.length)}줄 ${wonT(-rc.reduce((a, l) => a + revA(l), 0))} → 수정 계산서 뒤 다시 발행했는지 확인` });

    // ── 원가(팀장 승인 프로젝트만, 사용자 2026-12-04) ──
    if (r.costScope) {
      const mine = payBy.get(r.code) ?? [];
      const costL = s.cost.filter((l) => costA(l));
      const un = costL.filter((l) => !inp.linked.has(l) && costA(l) > 0);
      const elsewhere = costFree.filter((l) => l.projectCode !== r.code);
      for (const c of pre.get(r.code) ?? []) put(c);
      const cd = costL.filter((l) => costA(l) > 0 && dups.has(l)).filter((l) => !inp.linked.has(l) && !used.has(l));
      cd.forEach((l) => used.add(l));
      const extra = un.filter((l) => !used.has(l));
      extra.forEach((l) => used.add(l));
      if (r.cost > r.budget && extra.length) put({ rule: "cost_unreq", amount: extra.reduce((a, l) => a + costA(l), 0), lines: [...extra].sort((a, b) => costA(b) - costA(a)).slice(0, 5).map((l) => asLine(l, costA(l))), reqs: [],
        text: `지급요청과 이어지지 않은 원가 ${cnt(extra.length)}줄 ${wonT(extra.reduce((a, l) => a + costA(l), 0))}(주로 ${topAcc(extra, costA)}) → 실행가에 없는 추가 지출(카드·직접 지출)이거나 다른 프로젝트 원가` });
      const sga = s.sga.filter((l) => costA(l));
      const sgaSum = sga.reduce((a, l) => a + costA(l), 0);
      if (sgaSum > 0) put({ rule: "cost_sga", amount: sgaSum, lines: [...sga].sort((a, b) => costA(b) - costA(a)).slice(0, 5).map((l) => asLine(l, costA(l))), reqs: [],
        text: `이 코드가 붙은 판관비 계정 ${cnt(sga.length)}줄 ${wonT(sgaSum)}(주로 ${topAcc(sga, costA)}) → 프로젝트 원가라면 원가 계정(도)으로 고쳐야 장부 원가에 들어감` });
      const nocode = [...new Set(s.rev.concat(costL).flatMap((l) => (byVoucher.get(voucherKey(l)) ?? []).filter((x) => !x.projectCode && (x.debit || x.credit) && !used.has(x))))];
      nocode.forEach((l) => used.add(l));
      if (nocode.length) put({ rule: "voucher_nocode", ...clueAmounts(nocode), reqs: [],
        text: `이 프로젝트 전표 안에 프로젝트 코드가 빠진 줄 ${cnt(nocode.length)}줄 → 같은 전표라 이 프로젝트 몫일 가능성이 큼(전표 프로젝트 넣기)` });
      if (cd.length) put({ rule: "cost_dup", amount: cd.reduce((a, l) => a + costA(l), 0), lines: cd.slice(0, 5).map((l) => asLine(l, costA(l))), reqs: [],
        text: `같은 날·같은 계정·거래처·금액 원가 전표 ${cnt(cd.length)}줄이 전표번호만 다름 → 같은 증빙을 두 번 입력했는지 확인` });
      const isCard = (p: CluePay) => isCardPay(p.partner);   // 카드 요청은 거래처 코드가 없어 요청서의 지급처 글자로만 가린다(줄을 잇는 데는 쓰지 않음)
      const cardP = mine.filter((p) => p.status !== "rejected" && isCard(p));
      const cardVat = cardP.reduce((a, p) => a + vatOfGross(p.amount), 0);
      if (cardVat >= 1 && r.cost < r.budget) put({ rule: "card_vat", amount: cardVat, lines: [], reqs: cardP.slice(0, 5).map(reqOf),
        text: `법인카드 지급요청 ${cnt(cardP.length)}건의 부가세 몫 ${wonT(cardVat)} → 실행가엔 부가세까지 들어 있고 장부 원가엔 공급가만 들어가 생긴 차이(고칠 것 없음)` });
      const reqNet = mine.filter((p) => p.status !== "rejected").reduce((a, p) => a + (isCard(p) ? p.amount : netOfGross(p.amount)), 0);
      if (r.budget - reqNet >= 1000 && r.cost < r.budget) put({ rule: "req_not_yet", amount: r.budget - reqNet, lines: [], reqs: [],
        text: `지급요청 합계 ${wonT(reqNet)}(부가세 뺌) → 실행가 중 아직 요청하지 않은 몫 ${wonT(r.budget - reqNet)}(앞으로 나갈 원가이거나 덜 쓴 것)` });
      for (const [st, rule, t] of [["pending", "req_pending", "승인 전 지급요청"], ["stale", "req_stale", "대표 승인까지 끝났는데 장부에 없는 요청"], ["ambiguous", "req_ambiguous", "같은 금액 원가 줄이 여럿이라 하나로 못 고른 요청"]] as const) {
        const ps = mine.filter((p) => p.status === st && !usedReq.has(p.id));
        if (ps.length) put({ rule, amount: ps.reduce((a, p) => a + netOfGross(p.amount), 0), lines: [], reqs: ps.slice(0, 5).map(reqOf),
          text: `${t} ${cnt(ps.length)}건 ${wonT(ps.reduce((a, p) => a + p.amount, 0))}(${ps.slice(0, 3).map((p) => `${no(p)} ${p.partner}`).join(", ")}${ps.length > 3 ? " 외" : ""})${st === "pending" ? " → 지급 뒤 전표가 들어오면 맞춰짐" : st === "stale" ? " → 원가 전표 입력 누락이나 프로젝트 빠짐 확인" : " → 어느 줄인지 정하면 맞춰짐"}` });
      }
      // 나머지 원가 차이와 같은 금액 줄(다른 코드·코드 없음)이 하나
      const myTrades = new Set([...costL.map((l) => tradeKey(l.tradeCode)), ...mine.map((p) => p.trade ?? "")].filter(Boolean));
      for (const p of r.parts.filter((x) => x.key === "cost_less" || x.key === "cost_more")) {
        const a = Math.abs(p.amount);
        if (a < 1000) continue;
        const hit = elsewhere.filter((l) => !used.has(l) && !beforeEvent(l, me) && myTrades.has(tradeKey(l.tradeCode)) && (sameWon(costA(l), a) || sameWon(costA(l) * VAT_IN, a)));
        if (hit.length === 1) { used.add(hit[0]!); put({ rule: "same_amount", amount: a, lines: [asLine(hit[0]!, costA(hit[0]!))], reqs: [],
          text: `남은 원가 차이 ${wonT(a)}과 같은 금액의 원가 줄이 ${projLabel(hit[0]!)}에 있음 → 이 프로젝트 건이면 전표 프로젝트를 [${r.code}](으)로` }); }
      }
    }
    const fu = s.future;
    if (fu.length) put({ rule: "future_date", ...clueAmounts(fu), reqs: [],
      text: `오늘 뒤 날짜 전표 ${cnt(fu.length)}줄 → 그 날이 지나면 셈에 들어가 차이가 바뀜(날짜를 잘못 넣었는지 확인)` });
    out.set(r.code, cs.sort((a, b) => b.amount - a.amount));
  }
  return out;
}

/** 프로젝트 코드 → 「계산서 미발행」의 반대 근거. 같은 계산서를 두 규칙이 짚을 수 있어(받는 쪽 rev_othercode, 준 쪽 rev_other_quote) 더하지 않고 하나만 쓴다(모두 설명하는 것 먼저, 그다음 큰 것). */
export function billedElsewhere(clues: ReadonlyMap<string, readonly Clue[]>): Map<string, Billed> {
  const out = new Map<string, Billed>();
  for (const cs of clues.values()) for (const { billed } of cs) {
    if (!billed || !(billed.amount > 0)) continue;
    const { code, ...b } = billed, was = out.get(code);
    if (!was || +b.all > +was.all || (b.all === was.all && b.amount > was.amount)) out.set(code, b);
  }
  return out;
}
