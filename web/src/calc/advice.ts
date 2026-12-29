// 장부·자금 쪽 판단 한 곳(판단 구조 2단계, 2026-12-25). 계산 결과에 규칙을 대어 PC(브라우저) 안에서 만든다. 자료를 밖으로 보내지 않는다.
// judgeBook 이 주제마다 대상 전체를 판단해 상태와 까닭을 남기고, 「확인할 것」 문장(adviseFrom)은 그 「물어볼 것」에서만 나온다.
// 모르는 값(null)은 「판단 못 함」이다. 0 으로 보지 않는다.
import { josa } from "./str";
import { mdKo as md } from "./util";
import { heldNames, partFor, sameAsHold, SAME_AS_HOLD, type Hold, type HoldOf } from "./freshness";
import { AR_DAYS } from "./inflow";
import type { Billed } from "./gapclues";
import { ask, done, heldVerdict, judgeAll, unsure, watch, type Judgement, type Verdict } from "./judge";
import { tradeKey } from "./keys";
import { cnt, wonT } from "./money";

export type Level = "주의" | "확인" | "참고";
/** id = 「갈래:대상」. 화면 주소는 갈래로 정한다(report/fromCalc.ts). */
export interface Advice { id: string; level: Level; text: string; figure: number | null }

export interface AdviceInput {
  weeks?: { lowest: { date: string; balance: number } | null };
  /** 4주 창이 끝난 뒤 6개월까지 달마다 확정 월말 잔액(통장 잔액을 모르면 null). month = YYYY-MM, complete = 그 달 자금계획이 다 들어왔는지. */
  later?: { month: string; end: number | null; complete: boolean }[];
  months?: { lowest: { date: string; balance: number } | null };
  /** 가수금(대표 등) 잔액. 모르면 null. */
  suspense?: number | null;
  receivables?: { tradeCode: string; tradeName: string; open: { date: string | null; amount: number; ageDays: number | null; /** 이어진 자금계획의 입금 예정일(YYYYMMDD). 아직 안 지난 것만 */ plan?: string | null }[] }[];
  /** v = 대상마다 제 계산 파일이 낸 판정: 계산서 calc/unbilled, 지급 요청 calc/requestjudge, 미지급 calc/unplannedpay, 프로젝트 차이 calc/profitgap */
  invoices?: { code: string; name: string; days: number | null; rest: number | null; /** 미발행의 반대 근거(gapclues.ts billedElsewhere) */ billed?: Billed; v: Verdict }[];
  requests?: { payId: string; partner: string; amount: number | null; v: Verdict }[];
  payables?: { tradeCode: string; tradeName: string; gap: number; v: Verdict }[];
  projects?: { code: string; name: string; v: Verdict }[];
  /** 마이너스로 남은 채무(calc/minusbalance)·원가로 안 바뀐 선급금(calc/prepaid). key = 확인함 열쇠. */
  minus?: { key: string; tradeName: string; v: Verdict }[];
  prepaid?: { key: string; tradeName: string; v: Verdict }[];
  /** 작년부터 그대로인 미지급비용(calc/oldaccrual). 자금 예상이 쓰는 거래처만. */
  oldPays?: { key: string; tradeName: string; v: Verdict }[];
  /** 중복 입력 의심 전표 묶음(dupvouchers.ts). seen = 확인함으로 내린 묶음. */
  duplicates?: { key?: string; date: string; amount: number; tradeName: string; vouchers: string[]; v: Verdict }[];
  /** 본인 확인표의 점검 전부(확인함을 반영한 뒤). */
  checks?: { title: string; /** 화면에 보일 이름(없으면 title) */ label?: string; status: "ok" | "fail" | "unknown"; detail: string; held?: string; rows?: readonly Record<string, unknown>[]; /** 이 점검이 일부만 다시 보는 더 넓은 점검의 제목 */ partOf?: string; /** 자료 자체를 보는 점검이면 그 자료와 까닭 */ holdOf?: HoldOf }[];
  /** 판단에 쓰지 않을 자료(freshness.ts). 이 자료에 기대는 판단은 하지 않고 자료마다 「판단 보류」 한 줄만 낸다. */
  holds?: readonly Hold[];
  /** 지켜야 할 최저 잔액. 본인이 정함. null = 정하지 않음: 0원 아래로 갈 때만 알림. */
  minCash: number | null;
}

const ym = (m: string) => `${m.slice(0, 4)}년 ${+m.slice(5, 7)}월`;
const ORDER: Record<Level, number> = { 주의: 0, 확인: 1, 참고: 2 };
const iGa = (s: string) => josa(s, "이", "가");
const dupId = (d: { key?: string; date: string; vouchers: string[] }) => d.key ?? `${d.date}-${d.vouchers.join("·")}`;

/** 미수: 계산서(장부 매출) 뒤 입금 가정 날(AR_DAYS)을 넘긴 몫이 있으면 묻는다. 자금계획에 입금 예정일이 잡혀 있고 아직 안 지났으면 지켜본다(보고의 연체와 같은 기준). */
function judgeAging(t: NonNullable<AdviceInput["receivables"]>[number]): Verdict {
  if (!t.open.length) return done("ar-none", "받을 금액이 없습니다.");
  const old = t.open.filter((o) => o.ageDays !== null && o.ageDays > AR_DAYS), late = old.filter((o) => !o.plan);
  if (late.length) return ask("ar-late", `${t.tradeName} 미수 ${wonT(late.reduce((s, o) => s + o.amount, 0))}이 ${AR_DAYS}일 넘게 남아 있습니다(가장 오래된 것 ${Math.max(...late.map((o) => o.ageDays!))}일).`);
  if (t.open.some((o) => o.ageDays === null)) return unsure("ar-no-date", "언제 매출인지 알 수 없는 미수가 있습니다.");
  if (old.length) return watch("ar-planned", `${AR_DAYS}일을 넘긴 미수는 자금계획에 ${md(old.map((o) => o.plan!).sort()[0]!)} 입금으로 잡혀 있습니다.`);
  return watch("ar-young", `매출 뒤 ${AR_DAYS}일이 아직 지나지 않았습니다.`);
}

/** 맞지 않는 점검: 제목 → 화면에 보일 이름. */
export const failedChecks = (cs: readonly PartCheck[]) => new Map(cs.filter((c) => c.status === "fail").map((c) => [c.title, c.label ?? c.title]));
type PartCheck = Pick<NonNullable<AdviceInput["checks"]>[number], "title" | "label" | "status" | "partOf">;
/** 더 넓은 점검의 일부만 다시 보는 점검인데 그 넓은 점검도 맞지 않으면 그 이름(같은 줄이 이미 거기에 들어 있음). 아니면 undefined. */
export const insideOf = (c: PartCheck, failed: ReadonlyMap<string, string>): string | undefined => (c.status === "fail" && c.partOf ? failed.get(c.partOf) : undefined);
/** 불일치로 셀 점검(이 한 곳): 메뉴·자료 표·점검 표·보고 전 확인표가 모두 이 수를 쓴다. 넓은 점검에 이미 든 것은 또 세지 않는다. */
export function openFails<T extends PartCheck>(cs: readonly T[]): T[] { const failed = failedChecks(cs); return cs.filter((c) => c.status === "fail" && !insideOf(c, failed)); }
/** 점검 한 줄의 판단. 점검 표(report/checkSheet.ts)도 판단 뒤에 더해진 점검을 같은 규칙으로 본다. */
export function judgeCheck(c: NonNullable<AdviceInput["checks"]>[number], holds: readonly Hold[], failed: ReadonlyMap<string, string>): Verdict {
  if (c.status === "ok") return done("check-ok", "맞습니다.");
  if (c.held) return unsure("held", c.held);
  const inside = insideOf(c, failed);
  if (inside) return done("check-part", `「${inside}」 점검이 같은 줄을 이미 묻습니다.`);
  // 자료가 오래됐다·빠졌다는 말은 보류 줄이 이미 했으므로 같은 자료·같은 까닭이면 또 묻지 않는다.
  if (sameAsHold(c, holds)) return unsure("held", SAME_AS_HOLD);
  if (c.status === "fail") return ask("check-fail", `정합성 점검 「${c.label ?? c.title}」${iGa(c.label ?? c.title)} 맞지 않습니다. 관련 숫자를 믿기 전에 먼저 확인하세요.`);
  return c.rows?.some((r) => r._fix || r._seen || r._collect || r._upload) ? ask("check-rows", "점검에 처리할 건이 있습니다.") : unsure("check-unknown", c.detail || "맞는지 알 수 없습니다.");
}

const cashPartNote = (holds: readonly Hold[]) => { const part = partFor("cash-low", holds); return part.length ? `\n${part.map((h) => h.name).join("·")} 일부가 빠진 값입니다.` : ""; };
/** 4주 잔액(이 한 곳): 최소 보유현금을 정했으면 그보다 낮을 때, 빈칸이면 0원 아래로 갈 때 묻는다(사용자 카드 2026-12-17). */
function judgeCashLow(low: { date: string; balance: number } | null | undefined, min: number | null, holds: readonly Hold[]): Verdict {
  const held = heldVerdict("cash-low", holds);
  if (held) return held;
  if (!low) return unsure("no-balance", "통장 잔액을 모릅니다.");
  if (low.balance >= (min ?? 0)) return watch("cash-ok", "4주 안에는 잔액이 기준 위입니다.");
  return ask("cash-low", (min === null ? `${md(low.date)} 잔액이 ${wonT(-low.balance)} 모자랍니다.` : `${md(low.date)} 잔액이 ${wonT(low.balance)}으로 기준(${wonT(min)})보다 낮아집니다.`) + cashPartNote(holds));
}
/** 현황 확인표의 「가장 적은 잔액」 줄: 고른 요청·고친 금액까지 든 숫자로 같은 판단을 한다. 물어볼 것이 아니면 null. */
export function cashLowText(low: { date: string; balance: number } | null | undefined, minCash: number | null, holds: readonly Hold[]): string | null {
  const v = judgeCashLow(low, minCash, holds);
  return v.state === "물어볼 것" ? v.why : null;
}

/** 장부·자금 주제마다 대상 전체의 판단. 넣은 대상은 하나도 빠지지 않는다(calc/judge.ts judgeAll). */
export function judgeBook(inp: AdviceInput): Judgement[] {
  const holds = inp.holds ?? [], min = inp.minCash, floor = min ?? 0;
  const partNote = cashPartNote(holds);
  const failed = failedChecks(inp.checks ?? []);
  const out: Judgement[] = [];
  const one = (topic: string, v: Verdict) => out.push({ topic, target: topic, name: topic, ...v });

  // 빈칸 = 정하지 않음(사용자 카드 2026-12-17): 최소 보유현금과 견주지 않고, 잔액이 0 아래로 갈 때만 알린다(보고서 「부족」과 같은 기준).
  one("최소 보유현금", min === null ? ask("min-unset", "최소 보유현금을 정하지 않아 잔액이 0원 아래로 갈 때만 알립니다.") : done("min-set", "정해 두었습니다."));
  const low = inp.weeks?.lowest, cashHeld = heldVerdict("cash-low", holds);
  if (inp.weeks) one("4주 잔액", judgeCashLow(low, min, holds));
  out.push(...judgeAll("4주 뒤 잔액", inp.later ?? [], (m) => ({ target: m.month, name: ym(m.month) }),
    (m) => (m.end === null ? unsure("no-balance", "통장 잔액을 모릅니다.") : m.end < floor ? ask("later-low", `월말 잔액이 기준보다 ${wonT(floor - m.end)} 적습니다.${partNote}`) : watch("later-ok", "월말 잔액이 기준 위입니다.")), cashHeld));
  const m6 = inp.months?.lowest;
  if (inp.suspense && inp.suspense > 0) one("가수금", heldVerdict("suspense", holds) ?? (min === null || !m6 ? unsure("suspense-unknown", "최소 보유현금이나 6개월 잔액을 몰라 상환할 수 있는지 알 수 없습니다.")
    : m6.balance - inp.suspense >= min ? ask("suspense-ok", `가수금 ${wonT(inp.suspense)}을 지금 상환해도 6개월 최저 잔액이 ${wonT(m6.balance - inp.suspense)}으로 기준 위입니다.`) : watch("suspense-wait", "지금 상환하면 6개월 안에 잔액이 기준 아래로 갑니다.")));

  out.push(
    ...judgeAll("미수", inp.receivables ?? [], (t) => ({ target: tradeKey(t.tradeCode) || t.tradeName, name: t.tradeName }), judgeAging, heldVerdict("aging", holds)),
    ...judgeAll("계산서", inp.invoices ?? [], (u) => ({ target: u.code, name: u.name }), (u) => u.v, heldVerdict("invoice", holds)),
    ...judgeAll("중복 전표", inp.duplicates ?? [], (d) => ({ target: dupId(d), name: d.tradeName }), (d) => d.v, heldVerdict("dup", holds)),
    ...judgeAll("미지급", inp.payables ?? [], (p) => ({ target: tradeKey(p.tradeCode) || p.tradeName, name: p.tradeName }), (p) => p.v, heldVerdict("unplanned-payables", holds)),
    ...judgeAll("마이너스 잔액", inp.minus ?? [], (m) => ({ target: m.key, name: m.tradeName }), (m) => m.v, heldVerdict("minus", holds)),
    ...judgeAll("묵은 미지급비용", inp.oldPays ?? [], (x) => ({ target: x.key, name: x.tradeName }), (x) => x.v, heldVerdict("old-pay", holds)),
    ...judgeAll("선급금", inp.prepaid ?? [], (p) => ({ target: p.key, name: p.tradeName }), (p) => p.v, heldVerdict("prepaid", holds)),
    ...judgeAll("지급 요청", inp.requests ?? [], (r) => ({ target: r.payId, name: r.partner }), (r) => r.v, heldVerdict("unplanned-requests", holds)),
    ...judgeAll("프로젝트 차이", inp.projects ?? [], (p) => ({ target: p.code, name: p.name }), (p) => p.v, heldVerdict("gap", holds)),
    ...judgeAll("점검", inp.checks ?? [], (c) => ({ target: c.title, name: c.title }), (c) => judgeCheck(c, holds, failed)),
  );
  return out;
}

/** 「확인할 것」 문장: judgeBook 의 「물어볼 것」에서만. 대상이 많은 주제(중복 전표·미지급·지급 요청·4주 뒤 잔액)는 한 줄로 묶는다. */
export function adviseFrom(judged: readonly Judgement[], inp: AdviceInput): Advice[] {
  const asks = new Map<string, Map<string, Judgement>>();
  for (const j of judged) if (j.state === "물어볼 것") (asks.get(j.topic) ?? asks.set(j.topic, new Map()).get(j.topic)!).set(j.target, j);
  const of = (topic: string, target = topic) => asks.get(topic)?.get(target);
  const rows = <T>(xs: readonly T[] | undefined, topic: string, id: (x: T) => string, rule?: string) => (xs ?? []).filter((x) => { const j = of(topic, id(x)); return !!j && (!rule || j.rule === rule); });
  const seen = (topic: string, rule: string) => judged.filter((j) => j.topic === topic && j.rule === rule && j.state === "끝남").length;
  const less = (n: number, unit: string) => (n ? `\n확인함으로 내린 ${cnt(n)}${unit}은 뺐습니다.` : "");
  const sum = (xs: readonly number[]) => xs.reduce((s, x) => s + x, 0);
  const out: Advice[] = [];
  const add = (id: string, level: Level, text: string, figure: number | null = null) => { out.push({ id, level, text, figure }); };

  for (const h of inp.holds ?? []) add(`hold:${h.id}`, "주의", `판단 보류: ${h.why} 그때까지 이 자료로 하는 판단(${heldNames(h).join("·")})은 하지 않습니다.${h.checks ? `\n이 자료에 기대는 점검 ${cnt(h.checks)}개${h.rows ? `(처리할 것 ${cnt(h.rows)}건)` : ""}도 보류합니다.` : ""}`);
  const min = of("최소 보유현금"); if (min) add("min-cash-unset", "참고", min.why);
  const low = of("4주 잔액"); if (low) add("cash-low", "주의", low.why, inp.weeks!.lowest!.balance);
  const sus = of("가수금"); if (sus) add("suspense", "참고", sus.why);
  // 4주 뒤~6개월 안의 자금 부족은 달이 여럿이어도 한 줄(사용자 카드 2026-12-25 「한 줄로 알림」).
  const later = rows(inp.later, "4주 뒤 잔액", (m) => m.month).flatMap((m) => (m.end === null ? [] : [{ ...m, end: m.end }]));
  if (later.length) {
    const worst = later.reduce((a, b) => (b.end < a.end ? b : a)), part = partFor("cash-low", inp.holds ?? []);
    add(`later-low:${worst.month}`, "확인", `4주 뒤부터 6개월 안에 월말 잔액이 ${inp.minCash === null ? "0원" : `기준(${wonT(inp.minCash)})`}보다 낮은 달이 ${cnt(later.length)}개월 있습니다. 가장 적은 달은 ${ym(worst.month)} 말 ${wonT(worst.end)}입니다(확정분).${worst.complete ? "" : "\n그 달 자금계획이 다 들어오지 않아 바뀔 수 있습니다."}${part.length ? `\n${part.map((h) => h.name).join("·")} 일부가 빠진 값입니다.` : ""}`, worst.end);
  }
  for (const t of rows(inp.receivables, "미수", (x) => tradeKey(x.tradeCode) || x.tradeName)) add(`aging:${tradeKey(t.tradeCode)}`, "확인", of("미수", tradeKey(t.tradeCode) || t.tradeName)!.why);
  for (const u of rows(inp.invoices, "계산서", (x) => x.code)) add(`invoice:${u.code}`, "확인", `[${u.code}] ${u.name} 행사 뒤 ${u.days}일이 지났는데 장부 매출이 견적보다 적습니다${u.v.rule === "again" ? `. ${u.v.why}` : u.billed?.all ? `. 계산서를 안 낸 것이 아닐 수 있습니다: ${u.billed.text}` : `(계산서 미발행으로 보임).${u.billed ? ` 다만 ${u.billed.text}` : ""}`}`, u.rest);
  const dups = rows(inp.duplicates, "중복 전표", dupId);
  if (dups.length) { const t = sum(dups.map((d) => d.amount)); add("dup", "확인", `두 번 입력된 것 같은 전표 ${cnt(dups.length)}묶음(${wonT(t)}). 가장 큰 것: ${md(dups[0]!.date)} ${dups[0]!.tradeName} ${wonT(dups[0]!.amount)}(전표 ${dups[0]!.vouchers.join("·")}).`, t); }
  const up = rows(inp.payables, "미지급", (x) => tradeKey(x.tradeCode) || x.tradeName).sort((a, b) => b.gap - a.gap);
  if (up.length) { const t = sum(up.map((x) => x.gap)); add("unplanned-payables", "확인", `장부에 미지급 채무가 남았는데 자금계획에 없는 거래처 ${cnt(up.length)}곳(${wonT(t)}). 4주 전망에 빠져 있습니다. 가장 큰 곳: ${up[0]!.tradeName} ${wonT(up[0]!.gap)}.${less(seen("미지급", "short"), "곳")}`, t); }
  const rq = rows(inp.requests, "지급 요청", (x) => x.payId, "unplanned");
  if (rq.length) { const t = sum(rq.map((r) => r.amount ?? 0)); add("unplanned-requests", "확인", `자금계획에 없는 지급 요청 ${cnt(rq.length)}건(${wonT(t)}). 반영할 것만 체크하세요.${less(seen("지급 요청", "unplanned"), "건")}`, t); }

  out.sort((a, b) => ORDER[a.level] - ORDER[b.level]);
  const checks = rows(inp.checks, "점검", (c) => c.title, "check-fail").map((c): Advice => ({ id: `check:${c.title}`, level: "주의", text: of("점검", c.title)!.why, figure: null }));
  return [...checks, ...out];
}
