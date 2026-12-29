// 예상 기록(제안 1): 자료를 모을 때마다 「그날 본 앞으로 4주 예상 잔액」을 하루 한 줄로 남기고,
// 뒤에 그날이 오면 실제 잔액과 견준다. 성공 기준 ②(대표 보고의 예상과 실제 오차)를 숫자로 보기 위한 것.
// - 열쇠는 장부일(asOf). 같은 날 다시 모으면 그날 줄을 새 것으로 바꾼다.
// - 실제 잔액은 장부 잔액 그대로(모델의 opening). 여기서 장부 값을 고치거나 보정하지 않는다.
// - 원인 나누기는 그때 자금계획과 지금 자금계획을 거래처코드(없으면 자금항목 코드)로 견준 추정이다. 이름으로 맞추지 않는다.
import type { PlanFlow, SettledFlow } from "../report/model";
import { isoAddDays as addDays } from "./util";

export const FCLOG = "forecastLog";
const KEEP_DAYS = 400;      // 기록은 400일치
const PLAN_DAYS = 40;       // 자금계획 줄은 최근 40일치만(원인 나누기는 4주 전 예상까지만 봄)
const NEAR = 3;             // 「N일 전」 기록이 없으면 앞뒤 3일 안에서 가장 가까운 기록을 쓴다(주말·수집 안 한 날). 4주 예상은 28일치라 더 앞 기록에는 그날이 없다.

export interface FcSnap {
  asOf: string;                       // 장부일
  at: string;                         // 남긴 시각
  opening: number;                    // 그날 실제 잔액(장부)
  fc: Record<string, number>;         // 날짜 → 그날 끝 예상 잔액(예상 입출금 포함)
  plan?: PlanFlow[];                  // 그때 4주 자금계획 줄
}
export type FcLog = Record<string, FcSnap>;


/** 기록에 오늘 것을 더한 사본(같은 장부일은 바꿈, 오래된 것은 버림, 오래된 자금계획 줄은 뺌). */
export function addSnap(log: FcLog, snap: FcSnap): FcLog {
  const out: FcLog = {};
  const oldest = addDays(snap.asOf, -KEEP_DAYS);
  const planFrom = addDays(snap.asOf, -PLAN_DAYS);
  for (const [k, v] of Object.entries({ ...log, [snap.asOf]: snap })) {
    if (k < oldest) continue;
    if (k < planFrom && v.plan) { const { plan: _drop, ...rest } = v; out[k] = rest; } else out[k] = v;
  }
  return out;
}

/** 같은 내용이면 다시 저장하지 않게 견주는 값(남긴 시각 빼고). */
export const sameSnap = (a: FcSnap | undefined, b: FcSnap) =>
  !!a && a.opening === b.opening && JSON.stringify(a.fc) === JSON.stringify(b.fc) && JSON.stringify(a.plan ?? []) === JSON.stringify(b.plan ?? []);

/** target 날의 잔액을 days일 전(없으면 앞뒤 NEAR일 안에서 가장 가까운 날, 같은 거리면 더 앞)에 얼마로 예상했나. */
function madeBefore(log: FcLog, target: string, days: number): FcSnap | null {
  for (let i = 0; i <= NEAR; i++) {
    for (const back of i ? [days + i, days - i] : [days]) {
      const s = log[addDays(target, -back)];
      if (s && s.fc[target] != null) return s;
    }
  }
  return null;
}

export const HORIZONS: [number, string][] = [[7, "1주 전"], [14, "2주 전"], [28, "4주 전"]];

export interface AccRow {
  days: number; label: string;
  on: string;                         // 채점한 날(실제 잔액의 날)
  made: string | null;                // 그 예상을 남긴 장부일(없으면 기록 없음)
  predicted: number | null; actual: number;
  diff: number | null;                // 실제 − 예상
  pct: number | null;                 // |차이| ÷ |예상| × 100
  avgPct: number | null;              // 지금까지 모든 기록의 평균 오차율(같은 간격끼리)
  n: number;                          // 평균에 쓴 건수
}

const pctOf = (diff: number, predicted: number) => (predicted ? (Math.abs(diff) / Math.abs(predicted)) * 100 : null);

/** 장부 입력이 늦어(가운데 3일, 늦은 쪽 10%는 16일) 최근 날의 잔액은 아직 덜 들어와 있다. 이만큼 지난 날만 채점한다(사용자 2026-12-04). */
export const MATURE_DAYS = 7;

/**
 * 정확도 표: 1·2·4주 전에 얼마로 예상했나 + 간격별 평균 오차율.
 * cashAt(날짜 → 지금 장부로 센 그날 끝 잔액)이 있으면 장부가 다 들어온 날(asOf − 7일)을 채점하고 평균도 그런 날로만 낸다.
 * 없으면 예전처럼 오늘(asOf, opening)과 기록에 남은 그날 잔액으로 견준다.
 */
export function accuracy(log: FcLog, asOf: string, opening: number, cashAt?: Record<string, number>): AccRow[] {
  const on = cashAt ? addDays(asOf, -MATURE_DAYS) : asOf;
  const actuals = new Map<string, number>();
  if (cashAt) { for (const [d, v] of Object.entries(cashAt)) if (d <= on) actuals.set(d, v); }
  else { for (const s of Object.values(log)) actuals.set(s.asOf, s.opening); actuals.set(asOf, opening); }
  const actual = actuals.get(on) ?? null;
  return HORIZONS.map(([days, label]) => {
    const s = actual == null ? null : madeBefore(log, on, days);
    const predicted = s ? s.fc[on]! : null;
    const diff = predicted == null || actual == null ? null : actual - predicted;
    let sumPct = 0, n = 0;
    for (const [d, act] of actuals) {
      const p = madeBefore(log, d, days);
      if (!p) continue;
      const x = pctOf(act - p.fc[d]!, p.fc[d]!);
      if (x == null) continue;
      sumPct += x; n++;
    }
    return { days, label, on, made: s?.asOf ?? null, predicted, actual: actual ?? opening, diff, pct: diff == null || predicted == null ? null : pctOf(diff, predicted), avgPct: n ? sumPct / n : null, n };
  });
}

export interface Cause { label: string; amount: number; how: string }

/**
 * 차이의 원인(추정): 그때 자금계획에서 (예상한 날 다음 날 ~ 오늘) 사이에 잡혀 있던 일정이
 * 지금 자금계획에서는 오늘 뒤로 가 있으면 「일정이 뒤로 밀림」으로 본다. 나머지는 「그 밖」.
 * 금액은 잔액 쪽으로 본 값(입금이 밀리면 −, 출금이 밀리면 +). 세 줄의 합 = 실제 − 예상.
 */
export function causes(snap: FcSnap, curPlan: PlanFlow[], asOf: string, diff: number): Cause[] | null {
  if (!snap.plan) return null;
  // 그때 본 4주의 끝(같은 기간끼리만 견줌: 지금 계획이 더 뒤까지 있어도 그때 못 본 날은 세지 않는다).
  const end = [...snap.plan.map((x) => x.date), ...Object.keys(snap.fc)].reduce((a, d) => (d > a ? d : a), asOf);
  const tally = (xs: PlanFlow[]) => {
    const m = new Map<string, { win: number; after: number }>();
    for (const x of xs) {
      const k = `${x.kind}|${x.key}`;
      const v = m.get(k) ?? { win: 0, after: 0 };
      if (x.date > snap.asOf && x.date <= asOf) v.win += x.amount;
      else if (x.date > asOf && x.date <= end) v.after += x.amount;
      m.set(k, v);
    }
    return m;
  };
  const old = tally(snap.plan), cur = tally(curPlan);
  let lateIn = 0, lateOut = 0;
  for (const [k, o] of old) {
    if (!o.win) continue;
    const moved = Math.max(0, Math.min(o.win, (cur.get(k)?.after ?? 0) - o.after));
    if (k.startsWith("들어옴|")) lateIn += moved; else lateOut += moved;
  }
  const from = addDays(snap.asOf, 1);
  const span = `${from}~${asOf}`;
  return [
    { label: "입금 일정이 뒤로 밀림", amount: -lateIn, how: `그때 자금계획에서 ${span}에 들어오기로 했던 금액 중, 지금 자금계획에서 ${asOf} 뒤로 옮겨진 금액(거래처코드별로 견줌)` },
    { label: "출금 일정이 뒤로 밀림", amount: lateOut, how: `그때 자금계획에서 ${span}에 나가기로 했던 금액 중, 지금 자금계획에서 ${asOf} 뒤로 옮겨진 금액(거래처코드별로 견줌)` },
    { label: "그 밖(계획에 없던 입출금·금액 차이)", amount: diff - (-lateIn + lateOut), how: "실제 − 예상에서 위 두 줄을 뺀 나머지" },
  ];
}

/** 거래처 하나의 그때 계획과 실제. effect = 잔액에 준 영향(입금은 실제 − 계획, 출금은 계획 − 실제). */
export interface TradeMiss { label: string; kind: PlanFlow["kind"]; planned: number; actual: number; effect: number }
/** 예상이 빗나간 까닭을 거래처별로: 예상한 다음 날부터 견주는 날(on)까지 그때 자금계획과 장부로 실제 들고 난 것을 거래처코드로 견줘 큰 것부터.
 *  거래처코드가 없는 것(급여·세금 등)과 계획이 아닌 예상 금액은 rest 에 모은다. 줄의 effect 합 + rest = diff. */
export function byTrade(snap: FcSnap, settled: readonly SettledFlow[], on: string, diff: number, top = 7): { rows: TradeMiss[]; more: number; rest: number } | null {
  if (!snap.plan) return null;
  const m = new Map<string, TradeMiss>();
  const add = (x: { key: string; date: string; kind: PlanFlow["kind"]; label?: string; amount: number }, side: "planned" | "actual") => {
    if (!x.key.startsWith("t:") || x.date <= snap.asOf || x.date > on) return;
    const k = `${x.kind}|${x.key}`, r = m.get(k) ?? { label: x.label ?? "", kind: x.kind, planned: 0, actual: 0, effect: 0 };
    r[side] += x.amount; r.effect = x.kind === "들어옴" ? r.actual - r.planned : r.planned - r.actual;
    m.set(k, r);
  };
  for (const x of snap.plan) add(x, "planned");
  for (const x of settled) add(x, "actual");
  const all = [...m.values()].filter((r) => r.effect).sort((a, b) => Math.abs(b.effect) - Math.abs(a.effect)), rows = all.slice(0, top);
  return { rows, more: all.length - rows.length, rest: diff - rows.reduce((n, r) => n + r.effect, 0) };
}
