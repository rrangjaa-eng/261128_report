// 조언: 계산 결과에 규칙을 대어 PC(브라우저) 안에서 만든다. 자료를 밖으로 보내지 않는다.
// 모르는 값(null)은 규칙을 건너뛴다. 0 으로 보지 않는다.
import type { CheckResult } from "./checks";

export type Level = "주의" | "확인" | "참고";
export interface Advice { id: string; level: Level; text: string }

export interface AdviceInput {
  weeks?: { lowest: { date: string; balance: number } | null };
  months?: { lowest: { date: string; balance: number } | null };
  /** 가수금(대표 등) 잔액. 모르면 null. */
  suspense?: number | null;
  /** closed: 끝난 프로젝트(관리팀·대표 승인). 끝난 것은 예산을 넘었을 때만 알린다. */
  projects?: { code: string; name: string; cost: number; budgetUse: number | null; plan: { budget: number | null }; closed?: boolean }[];
  receivables?: { tradeName: string; open: { date: string | null; amount: number; ageDays: number | null }[] }[];
  uninvoiced?: { code: string; name: string; eventDate: string; days: number }[];
  requestsNotInPlan?: { payId: string; partner: string; amount: number }[];
  checks?: CheckResult[];
  /** 중복 입력 의심 전표 묶음(dupvouchers.ts). */
  duplicates?: { date: string; amount: number; tradeName: string; vouchers: string[] }[];
  /** 장부에 갚을 돈이 있는데 자금계획에 없는 거래처(unplannedpay.ts). */
  unplannedPayables?: { items: { tradeName: string; gap: number }[]; total: number };
}

export interface AdviceRules {
  /** 지켜야 할 최저 잔액. 본인이 정함. null 이면 잔액 규칙은 쓰지 않음. */
  minCash: number | null;
  agingDays?: number;      // 기본 60일
  invoiceDays?: number;    // 기본 7일
  budgetWarn?: number;     // 기본 0.9
}

const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const md = (d: string) => `${+d.slice(4, 6)}월 ${+d.slice(6, 8)}일`;
const ORDER: Record<Level, number> = { 주의: 0, 확인: 1, 참고: 2 };

export function advise(inp: AdviceInput, rules: AdviceRules): Advice[] {
  const agingDays = rules.agingDays ?? 60, invoiceDays = rules.invoiceDays ?? 7, budgetWarn = rules.budgetWarn ?? 0.9;
  const out: Advice[] = [];
  const checkAdvice: Advice[] = [];

  for (const c of inp.checks ?? []) if (c.status === "fail") checkAdvice.push({ id: `check:${c.id}`, level: "주의", text: `정합성 점검 「${c.title}」이 맞지 않습니다. 관련 숫자를 믿기 전에 먼저 확인하세요.` });

  if (rules.minCash === null) out.push({ id: "min-cash-unset", level: "참고", text: "지켜야 할 최저 잔액을 정하지 않아 잔액 경고를 하지 않습니다." });
  else {
    const low = inp.weeks?.lowest;
    if (low && low.balance < rules.minCash) out.push({ id: "cash-low", level: "주의", text: `${md(low.date)} 잔액이 ${won(low.balance)}으로 기준(${won(rules.minCash)})보다 낮아집니다.` });
    const m = inp.months?.lowest;
    if (m && inp.suspense && inp.suspense > 0 && m.balance - inp.suspense >= rules.minCash) {
      out.push({ id: "suspense", level: "참고", text: `가수금 ${won(inp.suspense)}을 지금 갚아도 6개월 최저 잔액이 ${won(m.balance - inp.suspense)}으로 기준 위입니다.` });
    }
  }

  for (const p of inp.projects ?? []) {
    if (p.budgetUse === null || p.plan.budget === null) continue;
    if (p.budgetUse > 1) out.push({ id: `budget:${p.code}`, level: "주의", text: `[${p.code}] ${p.name} 실제 원가 ${won(p.cost)}가 실행가 ${won(p.plan.budget)}를 넘었습니다.` });
    else if (p.budgetUse > budgetWarn && !p.closed) out.push({ id: `budget:${p.code}`, level: "확인", text: `[${p.code}] ${p.name} 실제 원가가 실행가의 ${Math.round(p.budgetUse * 100)}%입니다.` });
  }

  for (const t of inp.receivables ?? []) {
    const late = t.open.filter((o) => o.ageDays !== null && o.ageDays > agingDays);
    if (!late.length) continue;
    const sum = late.reduce((s, o) => s + o.amount, 0);
    const oldest = Math.max(...late.map((o) => o.ageDays!));
    out.push({ id: `aging:${t.tradeName}`, level: "확인", text: `${t.tradeName} 미수 ${won(sum)}이 ${agingDays}일 넘게 남아 있습니다(가장 오래된 것 ${oldest}일).` });
  }

  for (const u of inp.uninvoiced ?? []) if (u.days > invoiceDays) {
    out.push({ id: `invoice:${u.code}`, level: "확인", text: `[${u.code}] ${u.name} 행사 뒤 ${u.days}일이 지났는데 장부 매출이 견적보다 적습니다(계산서 안 낸 것으로 보임).` });
  }

  const dups = inp.duplicates ?? [];
  if (dups.length) out.push({ id: "dup", level: "확인", text: `두 번 입력된 것 같은 전표 ${dups.length}묶음(${won(dups.reduce((s, d) => s + d.amount, 0))}). 가장 큰 것: ${md(dups[0]!.date)} ${dups[0]!.tradeName} ${won(dups[0]!.amount)}(전표 ${dups[0]!.vouchers.join("·")}).` });

  const up = inp.unplannedPayables;
  if (up && up.items.length) out.push({ id: "unplanned-payables", level: "확인", text: `장부에 갚을 돈이 남았는데 자금계획에 없는 거래처 ${up.items.length}곳(${won(up.total)}). 4주 전망에 빠져 있습니다. 가장 큰 곳: ${up.items[0]!.tradeName} ${won(up.items[0]!.gap)}.` });

  const rq = inp.requestsNotInPlan ?? [];
  if (rq.length) out.push({ id: "unplanned-requests", level: "확인", text: `자금계획에 없는 지급 요청 ${rq.length}건(${won(rq.reduce((s, r) => s + r.amount, 0))}). 넣을 것만 체크하세요.` });

  out.sort((a, b) => ORDER[a.level] - ORDER[b.level]);
  return [...checkAdvice, ...out];
}
