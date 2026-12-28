// 점검 8: 자금계획 ↔ 지급 요청 ↔ 실제 출금(분개장 현금 줄) 대조. 보여만 주고 전망에 더하지 않는다.
import { str } from "./str";
import { cnt, parseLooseAmount, wonT } from "./money";
import { inGroup, isCode } from "./accounts";
import type { JournalLine, RawRow } from "./journal";
import { payProject } from "./payments";
import type { Direction, PlanItem } from "./cashflow";
import { type CheckResult } from "./checks";
import { voucherCash } from "./transfers";
import { buildTradeIndex, resolveTrade, type TradeIndex, type TradeLinks } from "./trades";
import { planPairIndex } from "../payouts/keys";
import { tradeKey, linkPlanToJournal, voucherKey, groupByVoucher } from "./keys";
import { payDue, payIdOf, payReg } from "./payreq";


/** projectCode: pro_num 프로젝트 [코드] 먼저, 없으면 행사명 [코드]. 둘이 다르면 null + projectConflict(확인 필요). */
interface Req { payId: string; partner: string; amount: number; date: string | null; projectCode: string | null; projectConflict?: true; /** 등록일(YYYYMMDD). 이보다 앞선 출금 전표는 이 요청의 지급이 아니다. */ reg?: string | null }
type ProjRef = { code: string; proNum: string };
function readRequests(rows: RawRow[], projects: ProjRef[] = []): Req[] {
  const out: Req[] = [];
  for (const r of rows) {
    const amount = parseLooseAmount(r.금액);
    if (amount === null) continue; // 금액 못 읽는 요청은 금액으로 잇지 않음: 남은 예산은 모름(budget.ts), 금요일 출금 화면엔 「금액 모름」 줄(report/fromCalc.ts unreadRequests)
    const pp = payProject(r, projects);
    const q: Req = { payId: payIdOf(r), partner: str(r.파트너), amount, date: payDue(r), projectCode: pp.code };
    const reg = payReg(r);
    if (reg) q.reg = reg;
    if (pp.conflict) q.projectConflict = true;
    out.push(q);
  }
  return out;
}

export interface RequestsVsPlan {
  matched: { payId: string; planId: string }[];
  requestsNotInPlan: Req[];
  /** 같은 거래처·금액 자금계획 지급이 둘 이상이라 정하지 못한 요청. */
  ambiguous: string[];
  /** 지급 요청과 짝이 없는 자금계획 지급 id. */
  planNotInRequests: string[];
  /** 정하지 못한 요청마다 후보 자금계획 줄(id). 본인이 점검 화면에서 고른다. */
  candidates: Record<string, string[]>;
  /** 같은 건인데(같은 거래처코드·원전표 프로젝트 코드) 요청 금액과 원장(자금계획) 금액이 다른 요청. 맞다고 정하지 않고 알린다. */
  amountDiff: Record<string, { planId: string; requestAmount: number; planAmount: number; vat: number }>;
}
/** 본인이 직접 정한 것: 거래처 이름→코드(links), 요청→짝(pairs: 자금계획 지급 열쇠 또는 출금 전표 'YYYYMMDD-전표'). */
export interface ReqFixes { links?: TradeLinks; pairs?: Record<string, { key: string }> }

/**
 * 지급 요청 ↔ 자금계획 지급: 파트너 이름으로 거래처코드를 찾고(분개장·자금계획 이름→코드 표), 코드와 금액이 같으면 같은 건.
 * 이름에 코드가 여럿이거나 후보가 여럿이면 ambiguous. 표에 없는 이름은 자금계획에 없는 요청.
 */
/** prevLines: 작년 분개장. 원전표가 작년인 자금계획 줄(1월)도 원전표의 프로젝트 코드를 읽게 함께 찾는다. */
export function requestsVsPlan(payments: RawRow[], plan: PlanItem[], lines: JournalLine[] = [], projects: ProjRef[] = [], fx: ReqFixes = {}, prevLines: JournalLine[] | null = null): RequestsVsPlan {
  const idx = buildTradeIndex(lines, plan, fx.links);
  const used = new Set<string>();
  const matched: RequestsVsPlan["matched"] = [];
  const requestsNotInPlan: Req[] = [];
  const ambiguous: string[] = [];
  const reserved = new Set<string>();
  const candidates: RequestsVsPlan["candidates"] = {};
  const reqs = readRequests(payments, projects);
  // 자금계획 지급 줄의 원전표(코드·일자·금액으로 하나 찾은 것)에 적힌 프로젝트 코드. 요청의 프로젝트 코드와 다르면 같은 거래처·같은 금액이어도 다른 건이다
  // (실제 2026-12-02: 프로젝트가 다른데 이어진 것 4건). 원전표를 못 찾았거나 프로젝트 코드가 없으면 예전처럼 거래처코드·금액으로 본다.
  const originProjects = new Map<string, Set<string>>();
  const byV = groupByVoucher(prevLines?.length ? [...prevLines, ...lines] : lines);
  if (lines.length) {
    for (const k of linkPlanToJournal(plan.filter((x) => x.direction === "out"), lines, prevLines)) {
      if (k.status !== "하나") continue;
      const ps = new Set((byV.get(k.vouchers[0]!) ?? []).map((l) => l.projectCode).filter((x): x is string => !!x));
      if (ps.size) originProjects.set(k.planId, ps);
    }
  }
  const sameProject = (q: Req, planId: string) => { const ps = originProjects.get(planId); return !ps || !q.projectCode || !!q.projectConflict || ps.has(q.projectCode); };
  // 본인이 고른 짝이 먼저 자리를 잡는다(그 자금계획 줄이 지금도 있고 방향이 지급일 때만).
  const pairs = planPairIndex(plan);
  const claims = new Map<string, number>();
  for (const q of reqs) {
    const want = fx.pairs?.[q.payId]?.key;
    const p = want && pairs.resolve(want);
    if (p) claims.set(p.id, (claims.get(p.id) ?? 0) + 1);
  }
  for (const q of reqs) {
    const want = fx.pairs?.[q.payId]?.key;
    if (!want) continue;
    const p = pairs.resolve(want);
    if (p && claims.get(p.id) === 1) {
      used.add(p.id);
      matched.push({ payId: q.payId, planId: p.id });
      continue;
    }
    // 과거 전표가 나뉘었거나 선택한 줄이 사라졌을 때 다른 지급으로 자동 변경하지 않는다.
    ambiguous.push(q.payId);
    const options = (pairs.candidates.get(want) ?? []).filter(x => claims.get(x.id) !== 1);
    candidates[q.payId] = options.map(x => x.id);
    options.forEach(x => reserved.add(x.id));
  }
  for (const q of reqs) {
    if (fx.pairs?.[q.payId]?.key) continue;
    const t = resolveTrade(idx, q.partner);
    if (t.status === "ambiguous") { ambiguous.push(q.payId); continue; }
    const ps = t.status === "ok" ? plan.filter((x) => x.direction === "out" && !used.has(x.id) && x.amount === q.amount && tradeKey(x.tradeCode) === t.code && sameProject(q, x.id)) : [];
    if (ps.length > 1 || ps.some((p) => reserved.has(p.id))) { ambiguous.push(q.payId); ps.forEach((p) => reserved.add(p.id)); candidates[q.payId] = ps.map((p) => p.id); }
    else if (ps.length === 1) { used.add(ps[0]!.id); matched.push({ payId: q.payId, planId: ps[0]!.id }); }
    else requestsNotInPlan.push(q);
  }
  // 금액이 달라 못 이은 요청 중 같은 건이 분명한 것은 「금액 다름」으로 알린다(본인 지시 2026-12-01: 공급가액으로 맞다고 정하지 말고 다르면 알릴 것).
  // 같은 건의 근거는 코드뿐: 같은 거래처코드 + 계획 줄 원전표(코드·일자·금액으로 하나 찾은 것)의 프로젝트 코드가 요청의 프로젝트 코드와 같음.
  // 요청 하나에 계획 하나, 계획 하나에 요청 하나일 때만. 금액은 맞추지 않고 둘 다 보인다(vat: 그 원전표의 부가세대급금, 참고용).
  const amountDiff: RequestsVsPlan["amountDiff"] = {};
  const left = plan.filter((x) => x.direction === "out" && !used.has(x.id) && !reserved.has(x.id));
  if (left.length && requestsNotInPlan.length) {
    const origin = new Map<string, { projects: Set<string>; vat: number }>();
    for (const k of linkPlanToJournal(left, lines, prevLines)) {
      if (k.status !== "하나") continue;
      const ls = byV.get(k.vouchers[0]!) ?? [];
      origin.set(k.planId, { projects: new Set(ls.map((l) => l.projectCode).filter((x): x is string => !!x)), vat: ls.filter((l) => isCode(l.account, "vatReceivable")).reduce((s, l) => s + l.debit, 0) });
    }
    const want = new Map<string, Req[]>(), got = new Map<string, PlanItem[]>();
    for (const q of requestsNotInPlan) {
      if (!q.projectCode || q.projectConflict) continue;
      const t = resolveTrade(idx, q.partner);
      if (t.status !== "ok") continue;
      const ps = left.filter((x) => tradeKey(x.tradeCode) === t.code && origin.get(x.id)?.projects.has(q.projectCode!));
      got.set(q.payId, ps);
      for (const p of ps) want.set(p.id, [...(want.get(p.id) ?? []), q]);
    }
    for (const q of [...requestsNotInPlan]) {
      const ps = got.get(q.payId) ?? [];
      if (ps.length !== 1 || want.get(ps[0]!.id)!.length !== 1) continue;
      const p = ps[0]!;
      requestsNotInPlan.splice(requestsNotInPlan.indexOf(q), 1);
      used.add(p.id); matched.push({ payId: q.payId, planId: p.id });
      amountDiff[q.payId] = { planId: p.id, requestAmount: q.amount, planAmount: p.amount, vat: origin.get(p.id)!.vat };
    }
  }
  // 정하지 못한 요청의 후보는 '요청 없는 계획'으로 또 알리지 않는다.
  return { matched, requestsNotInPlan, ambiguous, candidates, amountDiff, planNotInRequests: plan.filter((p) => p.direction === "out" && !used.has(p.id) && !reserved.has(p.id)).map((p) => p.id) };
}

export interface CashMove { key: string; date: string; voucher: string; direction: Direction; amount: number; /** 같은 전표 다른 행의 거래처코드 */ trades: string[]; /** 같은 전표 줄들의 인트라넷 프로젝트 코드 */ projects: string[] }
/** 전표 하나 = 입출금 한 건(금액은 transfers.ts voucherCash). 같은 전표의 다른 줄 거래처코드를 붙인다. */
export function cashMoves(lines: JournalLine[], from: string, to: string): CashMove[] {
  const byV = groupByVoucher(lines.filter((l) => l.date >= from && l.date <= to));
  const out: CashMove[] = [];
  for (const ls of byV.values()) {
    const net = voucherCash(ls).moved; // 통장 간 이체·정기예금 몫은 뺀다(규칙은 calc/transfers.ts 한 곳)
    if (Math.abs(net) < 1e-6) continue;
    const trades = ls.filter((l) => !inGroup(l.account, "cash") && !inGroup(l.account, "deposit") && l.tradeCode).map((l) => tradeKey(l.tradeCode));
    const l = ls[0]!;
    out.push({ key: voucherKey(l), date: l.date, voucher: l.voucher, direction: net > 0 ? "in" : "out", amount: Math.abs(net), trades, projects: [...new Set(ls.map((x) => x.projectCode).filter((x): x is string => !!x))] });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** 지급 요청 ↔ 분개장 출금: 파트너 이름으로 찾은 거래처코드가 asOf 까지 현금 출금 전표에 같은 금액으로 있으면 나간 것. */
export function requestsVsJournal(payments: RawRow[], lines: JournalLine[], asOf: string, fx: ReqFixes = {}): { paid: { payId: string; date: string; voucher: string }[]; unpaid: string[]; ambiguous: string[]; byProject: string[]; byDate: string[]; candidates: Record<string, { key: string; date: string; voucher: string; amount: number }[]> } {
  const moves = cashMoves(lines, "00000000", asOf).filter((m) => m.direction === "out");
  const used = new Set<string>();
  const paid: { payId: string; date: string; voucher: string }[] = [];
  const unpaid: string[] = [];
  const ambiguous: string[] = [];
  const reserved = new Set<string>();
  const idx: TradeIndex = buildTradeIndex(lines, [], fx.links);
  const candidates: Record<string, { key: string; date: string; voucher: string; amount: number }[]> = {};
  const reqs = readRequests(payments);
  // 요청을 등록하기 전에 나간 출금 전표는 그 요청의 지급이 아니다(같은 거래처에 같은 금액이 되풀이되면 앞선 달 전표와 짝지어지던 것, 실제 20건). 등록일을 모르면 그대로 본다.
  const notBeforeReg = (q: (typeof reqs)[number], m: { date: string }) => !q.reg || m.date >= q.reg;
  // 출금 전표에 프로젝트 코드가 적혀 있으면 요청의 프로젝트 코드가 그 안에 있어야 한다(같은 거래처·같은 금액이어도 다른 프로젝트 건이면 그 요청의 지급이 아니다.
  // 실제 2026-12-02: 프로젝트가 다른데 이어진 것 8건, 그중 승인 전 1건이 「나간 것」으로 빠짐). 전표나 요청에 프로젝트 코드가 없으면 예전처럼 본다.
  const notBefore = (q: (typeof reqs)[number], m: { date: string; projects: string[] }) => notBeforeReg(q, m) && (!q.projectCode || !!q.projectConflict || !m.projects.length || m.projects.includes(q.projectCode));
  const byAmount = new Map<number, CashMove[]>();   // 요청마다 출금 전표 전부를 다시 훑지 않게 금액으로 묶어 둔다
  for (const x of moves) (byAmount.get(x.amount) ?? byAmount.set(x.amount, []).get(x.amount)!).push(x);
  const availableMoves = (q: Req, code: string) => (byAmount.get(q.amount) ?? []).filter((x) => !used.has(x.key) && x.trades.includes(code) && notBefore(q, x));
  // 본인이 고른 출금 전표가 먼저 자리를 잡는다(그 전표가 지금도 장부에 있을 때만).
  const pinned = new Set<string>();
  for (const q of reqs) {
    const want = fx.pairs?.[q.payId]?.key;
    const m = want ? moves.find((x) => !used.has(x.key) && x.key === want) : undefined;
    if (m) { used.add(m.key); paid.push({ payId: q.payId, date: m.date, voucher: m.voucher }); pinned.add(q.payId); }
  }
  // 후보가 여럿일 때 확실한 값으로 정한다(본인 결정 2026-12-01). 먼저 프로젝트 코드, 그다음 날짜.
  //  - 프로젝트: 요청의 프로젝트 코드가 전표 줄의 프로젝트 코드와 같은 후보가 딱 하나.
  //  - 날짜: 전표 날짜가 지급요청일과 똑같은 후보가 딱 하나.
  // 같은 전표를 같은 근거로 원하는 요청이 둘 이상이면 정하지 않는다. 후보는 남겨 본인이 다시 고를 수 있게 한다.
  const settle = (fits: (q: (typeof reqs)[number], m: (typeof moves)[number]) => boolean): string[] => {
    const done: string[] = [];
    const claims = new Map<string, { q: (typeof reqs)[number]; ms: typeof moves }[]>();
    for (const q of reqs) {
      if (pinned.has(q.payId)) continue;
      const t = resolveTrade(idx, q.partner);
      if (t.status !== "ok") continue;
      const ms = availableMoves(q, t.code);
      const same = ms.filter((m) => fits(q, m));
      if (same.length !== 1) continue;
      const k = same[0]!.key;
      if (!claims.has(k)) claims.set(k, []);
      claims.get(k)!.push({ q, ms });
    }
    for (const [key, cs] of claims) {
      if (cs.length !== 1 || cs[0]!.ms.length < 2) continue;
      const { q, ms } = cs[0]!, m = ms.find((x) => x.key === key)!;
      used.add(key); paid.push({ payId: q.payId, date: m.date, voucher: m.voucher }); pinned.add(q.payId); done.push(q.payId);
      candidates[q.payId] = ms.map((x) => ({ key: x.key, date: x.date, voucher: x.voucher, amount: x.amount }));
    }
    return done;
  };
  const byProject = settle((q, m) => !!q.projectCode && !q.projectConflict && m.projects.includes(q.projectCode));
  const byDate = settle((q, m) => !!q.date && m.date === q.date);
  for (const q of reqs) {
    if (pinned.has(q.payId)) continue;
    const t = resolveTrade(idx, q.partner);
    if (t.status === "ambiguous") { ambiguous.push(q.payId); continue; }
    const ms = t.status === "ok" ? availableMoves(q, t.code) : [];
    if (ms.length > 1 || ms.some((m) => reserved.has(m.key))) { ambiguous.push(q.payId); ms.forEach((m) => reserved.add(m.key)); candidates[q.payId] = ms.map((m) => ({ key: m.key, date: m.date, voucher: m.voucher, amount: m.amount })); }
    else if (ms.length === 1) { used.add(ms[0]!.key); paid.push({ payId: q.payId, date: ms[0]!.date, voucher: ms[0]!.voucher }); }
    else unpaid.push(q.payId);
  }
  return { paid, unpaid, ambiguous, byProject, byDate, candidates };
}

/** 예정일이 지났는데(asOf 포함) 자금계획에 남아 있는 줄(items)과 그중 장부에서 안 끝난 줄(open), 원전표·초기이월이 없어 판정할 수 없는 줄(unknown).
 *  끝났는지는 예상 출금·입금이 쓰는 판정(inflow.ts planSettlement) 하나만 읽는다: 여기서 따로 전표를 찾으면 한 줄을 두 곳이 다르게 답한다(2026-12-25). */
export interface PastPlan { items: PlanItem[]; open: PlanItem[]; unknown: PlanItem[] }
export function pastPlan(plan: PlanItem[], s: { done: ReadonlySet<string>; judged: ReadonlySet<string> }, asOf: string): PastPlan {
  const items = plan.filter((p) => p.date <= asOf).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const left = items.filter((p) => !s.done.has(p.id));
  return { items, open: left.filter((p) => s.judged.has(p.id)), unknown: left.filter((p) => !s.judged.has(p.id)) };
}

/** 점검 8 요약: 대조 안 된 건이 하나라도 있으면 fail(목록은 각 결과에). */
export function reconcileCheck(rp: RequestsVsPlan, rj: { unpaid: string[]; ambiguous?: string[] }, past: PastPlan): CheckResult {
  const missingActual = past.open.length;
  const bad = [
    rp.requestsNotInPlan.length ? `자금계획에 없는 지급 요청 ${cnt(rp.requestsNotInPlan.length)}건` : "",
    rp.ambiguous.length ? `자금계획 후보가 여럿인 요청 ${cnt(rp.ambiguous.length)}건` : "",
    rj.ambiguous?.length ? `출금 전표 후보가 여럿인 요청 ${cnt(rj.ambiguous.length)}건` : "",
    missingActual ? `실제 입출금을 못 찾은 계획 ${cnt(missingActual)}건` : "",
  ].filter(Boolean);
  const parts = [...bad, ...(past.unknown.length ? [`끝났는지 판정할 수 없는 계획 ${cnt(past.unknown.length)}건`] : [])];
  // 「계획에 없던 실제 입출금」과 계획 대 실제 순현금흐름은 세지 않는다(2026-12-02 사용자 지적): 위하고 자금계획은 입출금이 끝난 줄을 목록에서 지우므로,
  // 이미 출금된 건은 계획에 있었어도 「계획에 없던 것」으로 보인다. 남아 있는 지난 계획 줄(아직 안 끝난 것)만 알린다.
  const tail = ` 위하고 자금계획은 입출금이 완료된 행을 목록에서 지우므로 이미 완료된 입출금은 계획과 비교하지 않습니다. 아직 안 나간 요청 ${cnt(rj.unpaid.length)}건.`;
  return {
    id: "reconcile", title: "자금계획·지급 요청·실제 출금 대조",
    status: bad.length ? "fail" : parts.length ? "unknown" : "ok",
    detail: (parts.length ? parts.join(", ") + "." : "모두 짝이 맞습니다.") + tail,
    evidence: {
      facts: [
        ["견준 것", "아직 안 나간 지급 요청 ↔ 위하고 자금계획 지급(같은 거래처코드·같은 금액)\n남아 있는 지난 자금계획 ↔ 장부에서 이미 끝났는지(원전표·거래처 잔액, 예상 출금과 같은 판정)"],
        ["자금계획과 짝 지은 요청", `${cnt(rp.matched.length)}건`],
        ["자금계획에 없는 요청", `${cnt(rp.requestsNotInPlan.length)}건 · ${wonT(rp.requestsNotInPlan.reduce((t, q) => t + q.amount, 0), "모름")}`],
        ["자금계획 후보가 여럿", `${cnt(rp.ambiguous.length)}건`],
        ["출금 전표 후보가 여럿", `${cnt(rj.ambiguous?.length ?? 0)}건`],
        ["요청과 짝이 없는 자금계획 지급", `${cnt(rp.planNotInRequests.length)}건(건별로는 자금 › 지급 요청의 「요청 안 올라온 지급」)`],
        ["남아 있는 지난 자금계획", `${cnt(past.items.length)}건 중 끝난 것 ${cnt(past.items.length - missingActual - past.unknown.length)}건, 안 끝난 것 ${cnt(missingActual)}건, 판정할 수 없는 것 ${cnt(past.unknown.length)}건(원전표나 초기이월을 못 찾음)`],
      ],
      tables: [],
    },
  };
}
