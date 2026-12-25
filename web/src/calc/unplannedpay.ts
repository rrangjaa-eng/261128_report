// 장부에 갚을 돈(외상매입금·미지급금 잔액)이 있는데 자금계획에 그 거래처 지급이 없거나 모자란 곳(예전 프로그램 debts.py).
// 거래처코드로만 맞춘다. 전망에는 더하지 않는다(4주 나갈 돈은 자금계획만, 사용자 결정) — 목록으로만 보여 자금계획에 넣을지 본인이 정한다.
// 자금계획 지급은 아직 안 낸 줄(장부에서 이미 낸 것으로 확인된 줄은 뺌)만 센다.
// 매달 꼭 나갈 돈(recurring.ts)으로 이미 예상 출금에 든 거래처는 뺀다(카드 대금 등, 두 번 알리지 않게).
import type { PlanItem } from "./cashflow";
import { type CheckResult } from "./checks";
import { codedTradeKey, originPairs, tradeKey } from "./keys";
import { AP_LINES, inAny } from "./accounts";
import type { JournalLine } from "./journal";
import { toIso } from "./util";
import { cnt, wonT } from "./money";
import { ask, done, unsure, watch, type Verdict } from "./judge";

export interface UnplannedPayable { tradeCode: string; tradeName: string; balance: number; planned: number; gap: number }

/** 거래처 하나의 판정. pl = 자금계획 지급 합. */
function judgePayable(t: { tradeCode: string; balance: number }, k: string, monthly: boolean, pl: number): Verdict {
  if (t.balance === 0) return done("none", "남은 잔액이 없습니다.");
  if (t.balance < 0) return unsure("minus", "잔액이 마이너스입니다. 더 낸 것인지, 전표가 덜 들어온 것인지 이 자료로는 알 수 없습니다.");
  if (!k) return unsure("no-code", "거래처코드가 없어 자금계획과 견줄 수 없습니다.");
  if (monthly) return watch("monthly", "매달 나가는 지출로 예상 출금에 이미 들어 있습니다.");
  return t.balance - pl > 0.5 ? ask("short", "자금계획에 지급이 없거나 모자랍니다.") : watch("planned", "자금계획에 지급이 모두 잡혀 있습니다.");
}

export function payablesNotInPlan(
  payables: { tradeCode: string; tradeName: string; balance: number }[],
  plan: PlanItem[], settledPlanIds: Set<string> | string[], skipTrades: Set<string> = new Set(),
): { items: UnplannedPayable[]; total: number; check: CheckResult; /** 거래처 전부의 판정(calc/judge.ts). items = 물어볼 것. */ judged: (UnplannedPayable & { v: Verdict })[] } {
  const settled = settledPlanIds instanceof Set ? settledPlanIds : new Set(settledPlanIds);
  const planned = new Map<string, number>();
  for (const p of plan) {
    if (p.direction !== "out" || settled.has(p.id)) continue;
    const k = tradeKey(p.tradeCode);
    if (k) planned.set(k, (planned.get(k) ?? 0) + p.amount);
  }
  const judged = payables.map((t) => {
    // 장부 잔액은 코드가 없으면 이름을 열쇠로 쓰므로(receivables.ts payables) 숫자 거래처코드만 본다.
    const k = codedTradeKey(t.tradeCode), pl = k ? planned.get(k) ?? 0 : 0;
    return { tradeCode: t.tradeCode, tradeName: t.tradeName, balance: t.balance, planned: pl, gap: t.balance - pl, v: judgePayable(t, k, skipTrades.has(k), pl) };
  });
  const items: UnplannedPayable[] = judged.filter((x) => x.v.rule === "short").map(({ v: _v, ...x }) => x);
  items.sort((a, b) => b.gap - a.gap);
  const total = items.reduce((s, x) => s + x.gap, 0);
  const check: CheckResult = {
    id: "payables-not-in-plan", title: "장부의 미지급 채무 · 자금계획에 없음",
    ...(items.length ? { brief: `자금계획 지급이 없거나 모자란 거래처 ${cnt(items.length)}곳 · ${wonT(total)}\n4주 전망에는 들어 있지 않습니다(프로젝트 남은 예산과 겹칠 수 있음).` } : {}),
    status: items.length ? "unknown" : "ok",
    detail: items.length
      ? `외상매입금·미지급금이 남았는데 자금계획 지급이 없거나 모자란 거래처 ${cnt(items.length)}곳, ${wonT(total)}: ${items.slice(0, 3).map((x) => `${x.tradeName || x.tradeCode} ${wonT(x.gap)}`).join(", ")}${items.length > 3 ? ` 외 ${cnt(items.length - 3)}곳` : ""}. 4주 전망에는 들어 있지 않습니다(프로젝트 남은 예산 예상 출금과 겹칠 수 있음).`
      : "장부에 남은 미지급 채무는 모두 자금계획에 지급이 잡혀 있습니다(거래처코드 기준).",
    evidence: {
      facts: [["견준 것", "거래처마다 장부 미지급 잔액(외상매입금·미지급금) − 아직 안 낸 자금계획 지급 합(거래처코드로 이음). 0원보다 크면 자금계획에 없는 몫"], ["잔액이 남은 거래처", `${cnt(payables.filter((t) => t.balance > 0).length)}곳`], ["자금계획에 없는 몫이 있는 거래처", `${cnt(items.length)}곳 · ${wonT(total, "모름")}`], ["거래처마다 자세히", "건별 표의 거래처를 누르면 자금계획 줄·원전표·남은 전표가 보입니다"]],
      tables: [{ title: `잔액이 남은 거래처 ${cnt(payables.filter((t) => t.balance > 0).length)}곳`, heads: ["거래처코드", "거래처", "장부 잔액(원)", "자금계획 지급(원)", "자금계획에 없는 몫(원)"], rows: payables.filter((t) => t.balance > 0).map((t) => { const k = codedTradeKey(t.tradeCode), pl = k ? planned.get(k) ?? 0 : 0; return [t.tradeCode, t.tradeName, t.balance, pl, Math.max(t.balance - pl, 0)] as (string | number)[]; }).sort((a, b) => (b[4] as number) - (a[4] as number)) }],
    },
  };
  return { items, total, check, judged };
}

// ── 점검 근거(사용자 2026-12-08 「어디서 차이가 나는지 보여줘」): 한 거래처의 잔액을 나누고, 자금계획에 없는 몫이 어느 전표인지 찾는다 ──

export interface PayableEvidence {
  /** 잔액 = 작년 말 이월 + 올해 생긴 미지급(대변) − 올해 낸 것(차변). gap = 잔액 − 자금계획. */
  split: { opening: number; credit: number; debit: number; balance: number; planned: number; gap: number };
  /** 자금계획 지급 줄과 이어진 장부 원전표(날짜·전표번호). 못 이었으면 빈 글자. */
  planRows: { id: string; date: string; amount: number; label: string; origin: string }[];
  /**
   * 자금계획에 없는 몫의 전표. one = 같은 금액 출금이 없는 전표 중 차이와 원 단위까지 맞는 조합이 하나뿐(그 전표들),
   * none·many = 정할 수 없음(후보 전표 전부). 계산(잔액·차이)은 바꾸지 않는 근거 표시용.
   */
  gapLines: { status: "one" | "many" | "none"; lines: JournalLine[] };
}

const iso = toIso;
const MAX_PICK = 4, MAX_TRY = 200_000;

/** 금액 합이 target 인 조합(MAX_PICK 개까지). 2개 찾으면 멈춘다(하나뿐인지만 알면 됨). 너무 오래 걸리면 null. */
function pickSum(xs: JournalLine[], target: number): JournalLine[][] | null {
  const items = [...xs].sort((a, b) => b.credit - a.credit), found: JournalLine[][] = [];
  let tries = 0;
  const go = (i: number, left: number, got: JournalLine[]): boolean => {
    if (++tries > MAX_TRY) return false;
    if (Math.abs(left) < 0.5) { found.push(got); return found.length < 2; }
    if (got.length >= MAX_PICK || left < 0) return true;
    for (let j = i; j < items.length; j++) if (items[j]!.credit <= left + 0.5 && !go(j + 1, left - items[j]!.credit, [...got, items[j]!])) return false;
    return true;
  };
  const done = go(0, target, []);
  return done || found.length >= 2 ? found : null;
}

/**
 * lines·prevLines 는 그 거래처의 장부 줄(올해·작년). 채무 계정(251·252·253)만 쓴다. opening 은 그 거래처 올해 초기이월 채무.
 * plan 은 아직 안 낸 자금계획 지급 줄과 이어진 원전표 줄(linked, 같은 날·같은 금액이 여럿이면 모두, 못 이었으면 빈 배열).
 */
export function payableEvidence(inp: { lines: JournalLine[]; prevLines: JournalLine[] | null; opening: number; plan: { id: string; date: string; amount: number; label: string; linked: JournalLine[] }[] }): PayableEvidence {
  const ap = (l: JournalLine) => inAny(l.account, AP_LINES);
  const cur = inp.lines.filter(ap), prev = (inp.prevLines ?? []).filter(ap);
  const credit = cur.reduce((s, l) => s + l.credit, 0), debit = cur.reduce((s, l) => s + l.debit, 0);
  const balance = inp.opening + credit - debit, planned = inp.plan.reduce((s, p) => s + p.amount, 0);
  const split = { opening: inp.opening, credit, debit, balance, planned, gap: balance - planned };
  const planRows = inp.plan.map((p) => ({ id: p.id, date: p.date, amount: p.amount, label: p.label, origin: p.linked.length ? `${iso(p.linked[0]!.date)} ${p.linked.map((l) => l.voucher).join("·")}${p.linked.length > 1 ? " 중 하나" : ""}` : "" }));
  // 후보: 작년 분개장이 있으면 작년·올해, 없으면 올해 대변 줄. 자금계획과 이은 줄, 같은 금액 반대 줄(취소), 같은 금액 출금이 있는 줄은 뺀다.
  const all = [...(inp.prevLines ? prev : []), ...cur].sort((a, b) => a.date.localeCompare(b.date));
  const open = new Set(all.filter((l) => l.credit > 0));
  // 원전표 후보가 여럿(같은 날·같은 금액)이면 아직 안 지운 앞 줄 하나를 자금계획 몫으로 본다.
  for (const p of inp.plan) { const x = p.linked.find((l) => open.has(l)); if (x) open.delete(x); }
  const drop = (l: JournalLine | undefined) => { if (l) open.delete(l); };
  // 취소(음수 대변)는 그 앞의 가장 가까운 같은 금액 줄을, 되돌린 지급(음수 차변)은 그 지급을 없앤다(지급까지 걸린 날과 같은 규칙).
  for (const n of all.filter((l) => l.credit < 0)) drop([...open].filter((l) => l.credit === -n.credit && l.date <= n.date).at(-1));
  const debits = new Set(all.filter((l) => l.debit > 0));
  for (const n of all.filter((l) => l.debit < 0)) { const x = [...debits].filter((l) => l.debit === -n.debit && l.date <= n.date).at(-1); if (x) debits.delete(x); }
  // 출금 적요에 원전표가 적혀 있으면 그 줄 먼저(keys.ts originPairs, 자금계획 몫으로 이미 뺀 줄은 빼고).
  // 세운 전표보다 먼저 들어온 출금은 어느 전표를 낸 것인지 정할 수 없어(옛 미지급·나눠 낸 것일 수 있음) 뒤 전표를 지우지 않고 후보로 둔다.
  for (const { owed, pays } of originPairs([...open, ...debits])) owed.slice(0, pays.length).forEach((l, i) => { drop(l); debits.delete(pays[i]!); });
  for (const d of debits) drop([...open].find((l) => l.credit === d.debit && l.date <= d.date));
  const cands = [...open];
  if (split.gap < 0.5 || !inp.prevLines && !cands.length) return { split, planRows, gapLines: { status: "none", lines: cands } };
  const got = pickSum(cands, split.gap);
  const gapLines = got && got.length === 1 ? { status: "one" as const, lines: got[0]!.sort((a, b) => a.date.localeCompare(b.date)) } : { status: got && got.length > 1 ? "many" as const : "none" as const, lines: cands };
  return { split, planRows, gapLines };
}
