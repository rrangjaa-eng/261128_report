// 자금계획 변동(사용자 2026-12-04): 견줄 계획을 고르지 않는다. 지금 조회하는 자금계획의 줄마다
// 「처음 기록된 예정일·금액」과 지금을 견줘 바뀐 줄·새로 생긴 줄·없어진 줄을 보인다.
// 줄은 원전표 열쇠(거래처코드-원전표일자+순번, 비고 rmk_fplan)로만 따라간다. 이름으로 맞추지 않는다.
// 줄 기록은 서버가 버킷 history/ 에서 채운 planlog/planlog.json(server/planlog.mjs, 지우지 않음).
// 없어진 줄은 분개장으로 구분한다(이름 아닌 거래처코드·금액·계정 코드로):
// - 입출금됨: 원전표일 뒤에 같은 거래처코드·같은 금액이 예금·현금과 함께 반제된 전표(지급: 미지급금 등 차변, 입금: 외상매출금 등 대변)가 있음
// - 아직 안 나감: 원전표는 분개장에 있는데 반제가 없음(예정일이 수집 범위 밖으로 옮겨졌을 수 있음)
// - 취소 추정: 원전표가 분개장에 없음(분개장이 그 날짜까지 있을 때만)
// - 모름: 그 밖(분개장이 그 날짜보다 늦게 시작 등)
import type { Captures } from "../localstore";
import type { RawRow } from "./journal";
import type { JournalLine } from "./journal";
import { inGroup } from "./accounts";
import { amt, signedAmt } from "./money";
import { voucherOrder, isOriginAccount, originKeyOfRef, paidOriginDate, planOriginKey, tradeKey, voucherKey, groupByVoucher } from "./keys";
import { planDirection, planLines } from "../../../server/planrow.mjs";
import { daysBetween, lineId, seoulYmd, mdPad as md } from "./util";

export interface PlanLogLine { t: string; tn: string; f: string; io: string; h: [string, string, number][]; x?: string }
export interface PlanLog { version: 1; from: string | null; at: string | null; last: string; /** 달마다 처음 다 받은 시각(server/planrow.mjs planMonthFirst). */ months?: Record<string, string>; lines: Record<string, PlanLogLine> }

export interface NowLine { t: string; tn: string; f: string; io: string; d: string; a: number }


/** 원전표 열쇠(server/planrow.mjs planOriginKey 한 곳). */
export const planLineKey = (r: RawRow): string | null => planOriginKey(r.rmk_fplan, r.cd_trade);

/** 이 브라우저가 지금 가진 자금계획 줄. 서버 자금계획 기록(planlog.mjs)과 같은 함수 server/planrow.mjs planLines 하나로 뽑는다(중복 계산 묶음 7).
 *  at = 조각을 받은 시각 중 가장 늦은 것, months = 자금계획 목록을 받은 달. */
export function nowPlan(all: Captures): { at: string; lines: Record<string, NowLine>; months: string[] } {
  const s = planLines(all);
  return { at: s.at, lines: s.lines, months: Object.keys(s.months).sort() };
}

export type ChangeKind = "일자 바뀜" | "금액 바뀜" | "일자·금액 바뀜" | "새로 생김" | "없어짐" | "그대로";
export type GoneKind = "입출금됨" | "아직 안 나감" | "취소 추정" | "모름";
export interface HistStep { at: string; d: string | null; a: number | null; note: string }
export interface ChangeRow {
  key: string; kind: ChangeKind; gone?: GoneKind; /** 입출금됨: 장부에서 실제로 들고 난 날 YYYYMMDD. */ goneOn?: string; /** 입금·지급, 모르면 null(지급으로 짐작하지 않음, server/planrow.mjs planDirection). */ dir: "in" | "out" | null; trade: string; tradeCode: string;
  firstDate: string | null; nowDate: string | null; firstAmt: number | null; nowAmt: number | null;
  /** 차이·까닭 한 줄. */
  note: string;
  /** 예정일·금액이 바뀐 횟수(처음 본 것은 세지 않음). */
  times: number;
  /** 마지막으로 바뀐(또는 생긴·없어진) 날 YYYYMMDD(서울). */
  lastDay: string;
  origin: string;
  steps: HistStep[];
}

/** ISO 시각 → 서울 날짜 YYYYMMDD. */
export const seoulDay = (iso: string) => seoulYmd(iso);

/** 앞 값 → 뒤 값 한 줄 설명. */
export function stepNote(p: { d: string; a: number } | null, n: { d: string; a: number }): string {
  if (!p) return "처음 본 날";
  const out: string[] = [];
  if (p.a !== n.a) out.push(`${signedAmt(n.a - p.a)}`);
  if (p.d !== n.d) { const g = daysBetween(p.d, n.d); out.push(g > 0 ? `${g}일 미뤄짐` : `${-g}일 당겨짐`); }
  return out.join(" · ") || "그대로";
}

const DEP = (code: string) => inGroup(code, "cash") || inGroup(code, "deposit");

const IDX = new WeakMap<JournalLine[], { byV: ReturnType<typeof groupByVoucher>; byT: Map<string, JournalLine[]>; first: string }>();
function indexOf(lines: JournalLine[]) {
  let x = IDX.get(lines);
  if (x) return x;
  const byV = groupByVoucher(lines), byT = new Map<string, JournalLine[]>();
  let first = "99999999";
  for (const l of lines) {
    const t = tradeKey(l.tradeCode); if (t) (byT.get(t) ?? byT.set(t, []).get(t)!).push(l);
    if (l.date < first) first = l.date;
  }
  x = { byV, byT, first };
  IDX.set(lines, x);
  return x;
}

/** 없어진 줄을 분개장으로 구분. used: 이미 다른 줄에 쓴 반제 줄(같은 거래처·같은 금액이 여럿일 때 한 번씩만). */
export function classifyGone(p: { tradeCode: string; dir: "in" | "out" | null; amount: number; origin: string }, lines: JournalLine[], used: Set<string>): { kind: GoneKind; note: string; on?: string } {
  if (!p.dir) return { kind: "모름", note: "입금·지급을 모름(자금항목의 입금·지급이 자금계획 목록에 없음)" };
  const dir = p.dir;
  const t = p.tradeCode;
  const { byV, byT, first } = indexOf(lines);
  const originAcc = (l: JournalLine) => isOriginAccount(l, dir);
  // 반제: 원전표일 뒤(같은 날 포함), 같은 거래처코드, 같은 금액. 적요에 원전표가 적힌 지급은 그 원전표 것이다: 이 줄 것이면 먼저, 다른 원전표 것이면 뺀다.
  // 줄마다 한 번씩만 쓴다(한 전표로 같은 금액 여러 건을 내기도 함). 그 전표에 같은 금액의 거래처 채무·채권 줄이 있으면 통장 줄은 따로 보지 않는다.
  const mine = byT.get(t) ?? [];
  const from = (l: JournalLine) => paidOriginDate(l.remark), vls = (l: JournalLine) => byV.get(voucherKey(l)) ?? [];
  const settles = (l: JournalLine) => originAcc(l) && tradeKey(l.tradeCode) === t && (dir === "out" ? l.debit : l.credit) > 0;
  /** 통장 줄로 이으면 그 전표의 이 거래처 채무·채권 줄도 함께 쓴 것이다: 한 번 나간 금액으로 두 계획을 끝내지 않는다. */
  const uses = (l: JournalLine) => (DEP(l.account) ? [l, ...vls(l).filter(settles)] : [l]).map(lineId);
  const cands = mine.filter((l) => l.date >= p.origin && !uses(l).some((id) => used.has(id)) && (!from(l) || from(l) === p.origin) && (
    (settles(l) && (dir === "out" ? l.debit : l.credit) === p.amount && vls(l).some((x) => DEP(x.account)))
    || (DEP(l.account) && (dir === "out" ? l.credit : l.debit) === p.amount && !vls(l).some((x) => settles(x) && (dir === "out" ? x.debit : x.credit) === p.amount))))
    .sort((a, b) => Number(!!from(b)) - Number(!!from(a)) || voucherOrder(a, b));
  const hit = cands[0];
  if (hit) {
    for (const id of uses(hit)) used.add(id);
    const dep = DEP(hit.account) ? hit : (byV.get(voucherKey(hit)) ?? []).find((x) => DEP(x.account));
    return { kind: "입출금됨", on: hit.date, note: `${md(hit.date)} ${dep?.accountName || "예금"} ${dir === "out" ? "출금" : "입금"} ${amt(p.amount)}` };
  }
  const orig = mine.some((l) => l.date === p.origin && originAcc(l) && (dir === "out" ? l.credit : l.debit) > 0);
  if (orig) return { kind: "아직 안 나감", note: "원전표 장부에 있음 · 입출금 없음 · 예정일이 수집 범위 밖일 수 있음" };
  if (lines.length && first <= p.origin) return { kind: "취소 추정", note: `원전표(${md(p.origin)})가 분개장에 없음` };
  return { kind: "모름", note: lines.length ? "원전표 날짜가 분개장 기간보다 앞섬" : "분개장 없음" };
}

/** 저장해 둔 일정(지난 보고)과 같은 자료였던 기록 시각: from 뒤 ~ to 까지의 줄이 입출금·날짜·금액으로 가장 잘 맞는 때. 맞는 정도가 같으면 보고를 저장한 때(by)까지의 가장 늦은 기록(그 뒤 받은 자료로 낸 보고일 수 없음), by 앞의 기록이 없으면 가장 이른 것. 기록이 없으면 null.
 *  지난 보고는 줄 번호 없이 날짜·금액만 남겨서, 그 시각을 찾아야 그때의 줄을 원전표 열쇠로 따라갈 수 있다. */
export function logTimeOf(log: PlanLog, was: readonly { dir: "in" | "out"; d: string; a: number }[], from: string, to: string, by = "9999"): string | null {
  const lines = Object.values(log.lines), times = [...new Set(lines.flatMap((L) => [...L.h.map((e) => e[0]), ...(L.x ? [L.x] : [])]))].sort();
  const sig = (dir: string | null, d: string, a: number) => `${dir}|${d}|${a}`;
  let best: string | null = null, miss = Infinity;
  for (const t of times) {
    const left = new Map<string, number>();
    for (const x of was) left.set(sig(x.dir, x.d, x.a), (left.get(sig(x.dir, x.d, x.a)) ?? 0) + 1);
    for (const L of lines) {
      const e = stateAt(L, t);
      if (e && e[1] > from && e[1] <= to) { const k = sig(planDirection(L.io), e[1], e[2]); left.set(k, (left.get(k) ?? 0) - 1); }
    }
    const n = [...left.values()].reduce((s, v) => s + Math.abs(v), 0);
    if (n < miss || (n === miss && t <= by)) { best = t; miss = n; }
  }
  return best;
}
/** 그 시각에 자금계획에 있던 줄의 값(없었으면 undefined). */
const stateAt = (L: PlanLogLine, t: string) => (L.x && L.x <= t ? undefined : L.h.filter((e) => e[0] <= t).at(-1));

/** 보고에 실린 일정(was)에 없는 자금계획 줄: 보고는 장부에서 이미 끝난 줄을 뺀 일정을 쓴다(inflow.ts openPlan).
 *  일정에 원전표가 있으면 그 원전표 줄하고만, 없으면(옛 기록) 거래처가 같은 줄하고만 짝을 짓는다. 거래처까지 모르는 일정만 입출금·날짜·금액으로 짝짓는다.
 *  짝 후보가 여럿이면 날짜·금액이 다 같은 것 먼저, 그다음 하나가 같은 것(보고에서 고친 줄). from 뒤 ~ to 까지만. */
export interface SentPlan { dir: "in" | "out"; d: string; a: number; /** 원전표(PlanFlow.ref) */ ref?: string; /** 거래처코드(앞 0 뗌) */ trade?: string }
export function notInReport(lines: readonly { key: string; dir: "in" | "out" | null; d: string; a: number }[], was: readonly SentPlan[], from: string, to: string): Set<string> {
  type Line = (typeof lines)[number];
  const left = [...was], base = (l: Line) => l.key.replace(/#\d+$/, "");   // 같은 원전표가 둘 이상이면 #2 가 붙는다(server/planrow.mjs)
  const mine = (l: Line, x: SentPlan) => l.dir === x.dir && (x.ref ? originKeyOfRef(x.ref) === base(l) : !x.trade || x.trade === base(l).split("-")[0]);
  let rest = lines.filter((l) => l.dir && l.d > from && l.d <= to);
  for (const same of [(l: Line, x: SentPlan) => x.d === l.d && x.a === l.a, (l: Line, x: SentPlan) => x.d === l.d || x.a === l.a, (_: Line, x: SentPlan) => !!x.ref])
    rest = rest.filter((l) => { const i = left.findIndex((x) => mine(l, x) && same(l, x)); if (i >= 0) left.splice(i, 1); return i < 0; });
  return new Set(rest.map((l) => l.key));
}
/** 그 시각에 자금계획에 있던 줄 모두(열쇠와 값). 오래 남은 줄부터: 값이 같은 줄이 여럿이면 먼저 사라진 줄이 그때 이미 끝난 줄이다. */
export const linesAt = (log: PlanLog, t: string) => Object.entries(log.lines).sort(([, a], [, b]) => (b.x ?? "9999").localeCompare(a.x ?? "9999")).flatMap(([key, L]) => { const e = stateAt(L, t); return e ? [{ key, dir: planDirection(L.io), d: e[1], a: e[2] }] : []; });

/** 줄 기록 + 지금 자금계획 + 분개장 → 바뀐 줄. 지금 자료(now.at)보다 늦게 받은 기록은 쓰지 않는다(지금 조회하는 기준).
 *  since 를 주면 처음 기록 대신 그 시각의 값과 견준다(steps 는 늘 처음부터). keep: 그대로인 줄도 남길 것(지난번 값, 지금 값, 입금·출금). */
export function planChanges(log: PlanLog, now: { at: string; lines: Record<string, NowLine> }, journal: JournalLine[], o: { since?: string; /** since 때 보고에 없던 줄: 없던 것으로 본다 */ absent?: ReadonlySet<string>; keep?: (was: { d: string; a: number }, now: { d: string; a: number }, dir: "in" | "out" | null, key: string) => boolean } = {}): ChangeRow[] {
  const at = now.at || log.at || "";
  const from = log.from ?? "";
  const rows: ChangeRow[] = [];
  const keys = new Set([...Object.keys(now.lines), ...Object.keys(log.lines)]);
  const gone: { key: string; L: PlanLogLine; hh: [string, string, number][] }[] = [];
  for (const key of keys) {
    const L = log.lines[key], c = now.lines[key];
    const hh = (L?.h ?? []).filter((e) => e[0] <= at);
    const origin = key.split("-")[1]?.slice(0, 8) ?? "";
    if (!c) { if (hh.length && (!o.since || (stateAt(L!, o.since) && !o.absent?.has(key)))) gone.push({ key, L: L!, hh }); continue; }
    // 지금 값까지 이은 단계(기록이 지금 자료보다 늦게 채워졌으면 지금 값을 끝에 더함).
    const seq: { at: string; d: string; a: number }[] = hh.map((e) => ({ at: e[0], d: e[1], a: e[2] }));
    const last = seq.at(-1);
    if (!last || last.d !== c.d || last.a !== c.a) seq.push({ at, d: c.d, a: c.a });
    const was = o.since ? (o.absent?.has(key) ? undefined : seq.filter((s) => s.at <= o.since!).at(-1)) : seq[0]!, first = was ?? seq[0]!;
    const steps: HistStep[] = [];
    let times = 0, lastAt = first.at;
    seq.forEach((s, i) => {
      const p = i ? seq[i - 1]! : null;
      const changed = !!p && (p.d !== s.d || p.a !== s.a);
      if (p && !changed) return;   // 없어졌다 같은 값으로 다시 나타난 것은 바뀐 것이 아님
      if (changed && !(o.since && s.at <= o.since)) { times++; lastAt = s.at; }
      steps.push({ at: s.at, d: s.d, a: s.a, note: stepNote(p, s) });
    });
    const dChg = first.d !== c.d, aChg = first.a !== c.a;
    const isNew = o.since ? !was : !!from && first.at > from;
    if (!dChg && !aChg && !isNew && !o.keep?.(first, c, planDirection(c.io || L?.io), key)) continue;
    const kind: ChangeKind = isNew && o.since ? "새로 생김" : dChg && aChg ? "일자·금액 바뀜" : dChg ? "일자 바뀜" : aChg ? "금액 바뀜" : isNew ? "새로 생김" : "그대로";
    rows.push({
      key, kind, dir: planDirection(c.io || L?.io), trade: c.tn || L?.tn || "", tradeCode: c.t,
      firstDate: kind === "새로 생김" ? null : first.d, nowDate: c.d, firstAmt: kind === "새로 생김" ? null : first.a, nowAmt: c.a,
      note: kind === "새로 생김" ? `원전표 ${md(origin)}` : stepNote(first, c), times, lastDay: seoulDay(kind === "새로 생김" ? first.at : lastAt), origin, steps,
    });
  }
  // 없어진 줄: 원전표일 순서로 반제 전표를 한 번씩만 쓴다.
  const used = new Set<string>();
  gone.sort((x, y) => x.key.split("-")[1]!.localeCompare(y.key.split("-")[1]!));
  for (const { key, L, hh } of gone) {
    const first = o.since ? stateAt(L, o.since)! : hh[0]!, last = hh.at(-1)!;
    const origin = key.split("-")[1]?.slice(0, 8) ?? "";
    const dir = planDirection(L.io);
    const cl = classifyGone({ tradeCode: L.t, dir, amount: last[2], origin }, journal, used);
    const goneAt = L.x && L.x <= at ? L.x : null;
    const steps: HistStep[] = [];
    hh.forEach((e, i) => {
      const p = i ? hh[i - 1]! : null;
      if (p && p[1] === e[1] && p[2] === e[2]) return;
      steps.push({ at: e[0], d: e[1], a: e[2], note: stepNote(p ? { d: p[1], a: p[2] } : null, { d: e[1], a: e[2] }) });
    });
    steps.push({ at: goneAt ?? at, d: null, a: null, note: `삭제됨 · ${cl.kind}` });
    rows.push({
      key, kind: "없어짐", gone: cl.kind, ...(cl.on ? { goneOn: cl.on } : {}), dir, trade: L.tn, tradeCode: L.t,
      firstDate: first[1], nowDate: null, firstAmt: first[2], nowAmt: null, note: cl.note,
      times: hh.filter((e, i) => i && e[0] > (o.since ?? "") && (hh[i - 1]![1] !== e[1] || hh[i - 1]![2] !== e[2])).length, lastDay: seoulDay(goneAt ?? at), origin, steps,
    });
  }
  return rows.sort((a, b) => b.lastDay.localeCompare(a.lastDay) || a.key.localeCompare(b.key));
}

/** 그 주 월요일(YYYYMMDD). */
export { mondayOf } from "./util";
