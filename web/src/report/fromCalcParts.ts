// fromCalc.ts 의 buildOwn의 떼어 낼 수 있는 계산 덩어리. fromCalc.ts 에서 그대로 옮겨 왔다(계산 순서·내용 바뀜 없음).
// buildOwn 안의 값은 인자로 받는다.
import type { CostAccount, Check, PLRecon, ReportModel } from "./model";
import type { JournalLine, RawRow } from "../calc/journal";
import type { CashEvent, PlanItem } from "../calc/cashflow";
import type { FixOption } from "./fromCalcTypes";
import type { TradeHint } from "../calc/tradehints";
import { groupOf, plSection } from "../calc/accounts";
import { parseAmount } from "../calc/money";
import { tradeKey } from "../calc/keys";
import { lineId, monthOf } from "../calc/util";
import { iso, isCash, isDeposit, str } from "./fromCalcUtil";
import { isBankTransfer } from "../calc/transfers";

export type Moves = Map<string, { label: string; amount: number; ids: string[] }>;

/** 장부로 실제 들고 난 것 한 건(통장 줄 하나): 상대 줄 거래처(없으면 계정) 열쇠, net 은 들어오면 +. */
export interface CashMove { date: string; key: string; label: string; net: number; id: string }
/** 들고 남: 현금·예금 줄을 같은 전표의 상대 줄(거래처, 없으면 계정)로 묶는다. 계좌끼리 옮긴 것은 뺀다.
 *  byVoucher: 날짜-전표번호 → 그 전표의 줄(buildOwn 이 lines 로 만든 것). 지난달 들고 남(cashMovesIn)과 바뀐 일정의 일찍 들고 난 것이 같이 쓴다. */
export function cashMoveList(lines: JournalLine[], byVoucher: Map<string, JournalLine[]>, from: string, to: string): { moves: CashMove[]; deposit: number } {
  const moves: CashMove[] = [];
  let deposit = 0;   // 정기예금에 넣은 돈(뺀 돈은 −): 들어온·나간 돈에 넣지 않는다(사용자 결정 2026-11-30)
  const add = (l: JournalLine, net: number, [key, label]: string[]) => { if (net) moves.push({ date: l.date, key: key!, label: label!, net, id: lineId(l) }); };
  const doneV = new Set<string>();
  for (const l of lines) {
    if (l.date < from || l.date > to || !isCash(l.account)) continue;
    const vk = `${l.date}-${l.voucher}`;
    const vls = byVoucher.get(vk)!;
    const others = vls.filter((x) => !isCash(x.account) && !isDeposit(x.account));
    // 예금 줄 자기 거래처는 은행(신한은행 등)이라 묶는 열쇠로 쓰지 않는다(쓰면 한 달 돈이 '신한은행' 한 줄로 묶였음). 상대 줄 거래처, 없으면 상대 계정.
    const keyOf = (o: JournalLine) => { const t = tradeKey(o.tradeCode); return t ? [`t:${t}`, o.tradeName || o.tradeCode] : [`a:${o.account}`, o.accountName || o.account]; };
    if (vls.some((x) => isDeposit(x.account))) {
      // 정기예금이 낀 전표는 전표 하나로 본다: 정기예금 몫은 deposit, 나머지(만기 이자 등)만 들고 난 돈.
      if (doneV.has(vk)) continue;
      doneV.add(vk);
      const cashNet = vls.filter((x) => isCash(x.account)).reduce((t, x) => t + x.debit - x.credit, 0);
      const dep = vls.filter((x) => isDeposit(x.account)).reduce((t, x) => t + x.debit - x.credit, 0);
      deposit += dep;
      const rest = cashNet + dep;
      if (rest && others[0]) add(l, rest, keyOf(others[0]));
      continue;
    }
    if (isBankTransfer(vls)) continue; // 통장 간 이체(규칙은 calc/transfers.ts 한 곳)
    if (!others[0]) continue; // 상대 줄 없는 통장 줄 하나
    add(l, l.debit - l.credit, keyOf(others[0]));
  }
  return { moves, deposit };
}

/** 들고 남을 열쇠별로 더한 것(지난달 들고 남 표). */
export function cashMovesIn(lines: JournalLine[], byVoucher: Map<string, JournalLine[]>, from: string, to: string): { ins: Moves; outs: Moves; deposit: number } {
  const ins: Moves = new Map(), outs: Moves = new Map();
  const { moves, deposit } = cashMoveList(lines, byVoucher, from, to);
  for (const x of moves) {
    const bucket = x.net >= 0 ? ins : outs;
    const v = bucket.get(x.key) ?? { label: x.label, amount: 0, ids: [] };
    v.amount += Math.abs(x.net); v.ids.push(x.id);
    bucket.set(x.key, v);
  }
  return { ins, outs, deposit };
}

/** 위하고 합계잔액시산표와 대조(원 단위): 시산표 계정을 손익 구분(코드)으로 더한 값 ↔ 보고서 값. 기준일이 같을 때만.
 *  trial: 시산표 자료(inp.trial), ytd: 보고서 올해 누계(매출·원가·판관비·영업외). */
export function trialRecon(
  trial: { rows: RawRow[]; asOf: string | null } | null | undefined, ytdEnd: string,
  ytd: { revenue: number; cogs: number; sga: number; noi: number; noe: number },
): { recon: PLRecon | null; reconCheck: Check } {
  const trialRows = (trial?.asOf === ytdEnd ? trial.rows : []).filter((t) => /^\d{5}$/.test(str(t.cd_acctit)));
  let recon: PLRecon | null = null;
  if (trialRows.length) {
    const tb = { 매출: 0, 원가: 0, 판관비: 0, 영업외수익: 0, 영업외비용: 0, 법인세: 0 };
    let readable = true;
    for (const t of trialRows) {
      const sec = plSection(str(t.cd_acctit));
      if (!sec) continue;
      const d = parseAmount(t.llp), c = parseAmount(t.rrp);
      if (d === null || c === null) { readable = false; continue; }
      tb[sec] += sec === "매출" || sec === "영업외수익" ? c - d : d - c;
    }
    const op = ytd.revenue - ytd.cogs - ytd.sga, opT = tb.매출 - tb.원가 - tb.판관비;
    if (readable) recon = { asOf: iso(ytdEnd), rows: [
      { label: "매출", trial: tb.매출, report: ytd.revenue }, { label: "원가", trial: tb.원가, report: ytd.cogs }, { label: "판관비", trial: tb.판관비, report: ytd.sga },
      { label: "영업이익", trial: opT, report: op },
      { label: "영업외수익", trial: tb.영업외수익, report: ytd.noi }, { label: "영업외비용", trial: tb.영업외비용, report: ytd.noe },
      { label: "세전 이익", trial: opT + tb.영업외수익 - tb.영업외비용, report: op + ytd.noi - ytd.noe },
    ] };
  }
  const reconBad = recon?.rows.filter((r) => Math.abs(r.trial - r.report) >= 1) ?? [];
  const evidence = {
    facts: [["견준 것", "보고서 기준일까지 분개장으로 센 매출·원가·판관비·영업외 = 같은 날 위하고 합계잔액시산표의 같은 묶음 합"], ["보고서 기준일", iso(ytdEnd)], ["시산표 기준일", trial?.asOf ? iso(trial.asOf) : "모름"], ["시산표 계정 행", `${trialRows.length}행`]] as [string, string][],
    tables: recon ? [{ title: "항목 7개", heads: ["항목", "시산표(원)", "보고서(원)", "차이(원)", "판정"], rows: recon.rows.map((r) => [r.label, r.trial, r.report, r.report - r.trial, Math.abs(r.trial - r.report) >= 1 ? "다름" : "같음"] as (string | number)[]) }] : [],
  };
  const reconCheck: Check = !recon
    ? { status: "unknown", title: "위하고 시산표와 매출·비용·이익", detail: trial ? "시산표 기준일이 보고 기준일과 달라(또는 금액을 못 읽어) 맞춰 볼 수 없습니다." : "시산표 자료가 없어 맞춰 볼 수 없습니다.", evidence }
    : reconBad.length
      ? { status: "fail", title: "위하고 시산표와 매출·비용·이익", detail: `${recon.asOf} 기준 다름: ${reconBad.map((r) => `${r.label} 시산표 ${Math.round(r.trial).toLocaleString("ko-KR")} / 보고서 ${Math.round(r.report).toLocaleString("ko-KR")} (차이 ${Math.round(r.report - r.trial).toLocaleString("ko-KR")})`).join(", ")}`, evidence }
      : { status: "ok", title: "위하고 시산표와 매출·비용·이익", detail: `${recon.asOf} 기준 매출·원가·판관비·영업이익·영업외수익·영업외비용·세전 이익 7행 모두 원 단위까지 같음(영업이익 ${Math.round(recon.rows[3]!.report).toLocaleString("ko-KR")}원).`, evidence };
  return { recon, reconCheck };
}

/** 비용 계정별(올해, 계정과목 = 앞 세 자리 + 00) */
export function costAccountsOf(lines: JournalLine[], yearStart: string, ytdEnd: string, thisMonth: string): CostAccount[] {
  const costMap = new Map<string, { name: string; month: number; ytd: number; subs: Map<string, { name: string; month: number; ytd: number }> }>();
  for (const l of lines) {
    // 이익 표 비용 = 원가(451~799) + 판관비(801~900). 영업외비용(이자비용 등 931~)은 이익 표에 없으므로 여기서도 뺀다(합이 맞게).
    const sec = plSection(l.account);
    if (l.date < yearStart || l.date > ytdEnd || (sec !== "원가" && sec !== "판관비")) continue;
    const parent = `${groupOf(l.account) ?? l.account}00`;
    const p = costMap.get(parent) ?? { name: "", month: 0, ytd: 0, subs: new Map() };
    const amt = l.debit - l.credit, inMonth = monthOf(l.date) === thisMonth ? amt : 0;
    p.ytd += amt; p.month += inMonth;
    if (l.account === parent) p.name ||= l.accountName;
    else {
      const s = p.subs.get(l.account) ?? { name: l.accountName, month: 0, ytd: 0 };
      s.ytd += amt; s.month += inMonth; p.subs.set(l.account, s);
      p.name ||= "";
    }
    costMap.set(parent, p);
  }
  const costAccounts: CostAccount[] = [...costMap.entries()].sort((a, b) => b[1].ytd - a[1].ytd).map(([code, p]) => ({
    code, name: p.name || [...p.subs.values()][0]?.name || code, month: p.month, ytd: p.ytd,
    subs: (() => {
      const subs = [...p.subs.entries()].sort((a, b) => b[1].ytd - a[1].ytd).map(([sc, s]) => ({ code: sc, name: s.name, month: s.month, ytd: s.ytd }));
      // 계정에 바로 적힌 금액(세목 없이)도 한 줄로: 세목 합 = 계정 합(예전엔 세목 없이 계정에 바로 적힌 금액이 안 보였음).
      const dm = p.month - subs.reduce((a, x) => a + x.month, 0), dy = p.ytd - subs.reduce((a, x) => a + x.ytd, 0);
      if (subs.length && (dm || dy)) subs.push({ code, name: `${p.name || code} (세목 없이 기재된 것)`, month: dm, ytd: dy });
      return subs;
    })(),
  }));
  return costAccounts;
}

/** 위하고 거래처(코드)마다 장부에서 볼 수 있는 것: 전표 줄 수, 마지막 전표일·계정·적요, 자금계획 줄 수. */
export type TradeOpt = Map<string, { name: string; n: number; last: string; acct: string; memo: string; plan: number }>;

// 계좌 일치 후보 → 고르기 창 후보(같은 거래처코드는 한 줄로, 근거를 이어 붙임). 장부 근거(tradeOpt)도 함께.
export function hintOptionsOf(hs: TradeHint[], tradeOpt: TradeOpt): FixOption[] {
  const by = new Map<string, TradeHint[]>();
  for (const h of hs) (by.get(h.code) ?? by.set(h.code, []).get(h.code)!).push(h);
  return [...by].map(([code, xs]) => {
    const t = tradeOpt.get(code), name = t?.name || xs[0]!.name;
    const why = xs.map((h) => [`${h.bank || "은행 모름"} 끝 ${h.last4}`, `요청 상세 ${h.of}건 중 ${h.matched}건 일치(${h.refs.slice(0, 5).join(", ")}${h.refs.length > 5 ? " 등" : ""})`,
      h.multi ? "여러 곳: 같은 은행·끝 4자리 계좌가 다른 거래처에도 있음" : "", h.bankSure ? "" : `은행 표기 다름(요청 상세 ${h.reqBank || "은행 없음"} · 거래처 계좌 ${h.bank || "은행 없음"})`].filter(Boolean).join(" · "));
    const book = t ? [t.n ? `장부 ${t.n.toLocaleString("ko-KR")}줄` : "장부 전표 없음", t.last ? `마지막 ${iso(t.last)} ${t.acct}` : ""].filter(Boolean).join(" · ") : "장부·자금계획에 없는 거래처코드";
    return { v: code, name, label: `[계좌 일치] ${name || "이름 모름"} (${code})`, sub: [...why, book].join(" / ") };
  });
}

/** 6개월 자금 전망의 건별 줄(mf.events) → 화면 줄. 자금계획 줄은 거래처코드(없으면 자금항목)로 묶는 열쇠. */
export function forecastLinesOf(events: CashEvent[]): ReportModel["forecastLines"] {
  return events.map((e) => {
    const pi = e.source === "plan" ? (e as PlanItem) : null;
    return {
      date: iso(e.date), kind: e.direction === "in" ? "들어옴" as const : "나감" as const,
      source: pi ? "자금계획" as const : e.source === "loan" ? "대출 상환" as const : e.source === "tax" ? "세금" as const : "그 밖" as const,
      key: pi ? (tradeKey(pi.tradeCode) ? `t:${tradeKey(pi.tradeCode)}` : `item:${pi.itemCode}`) : e.id,
      label: pi ? (pi.tradeName || pi.itemName || pi.label) : e.label, amount: e.amount,
    };
  }).sort((a, b) => a.date.localeCompare(b.date));
}
