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
import { normDate, type JournalLine } from "./journal";
import { inGroup } from "./accounts";
import { ORIGIN_ACCOUNTS, tradeKey, voucherKey } from "./keys";
import { planMonthOf } from "./parts";
import { withPlanDirection } from "./plandir";
import { daysBetween } from "./util";

export interface PlanLogLine { t: string; tn: string; f: string; io: string; h: [string, string, number][]; x?: string }
export interface PlanLog { version: 1; from: string | null; at: string | null; last: string; lines: Record<string, PlanLogLine> }

export interface NowLine { t: string; tn: string; f: string; io: string; d: string; a: number }

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const ORIGIN = /-\s*(\d{10})\s*-\s*(\d{8})(\d{2})\s*-/;
const amountOf = (v: unknown): number | null => { if (typeof v === "number") return Number.isFinite(v) ? v : null; const s = str(v).replace(/,/g, ""); return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null; };

/** 원전표 열쇠(server/planlog.mjs lineKey 와 같음). */
export function planLineKey(r: RawRow): string | null {
  const m = ORIGIN.exec(str(r.rmk_fplan));
  if (!m || !tradeKey(r.cd_trade) || tradeKey(m[1]) !== tradeKey(r.cd_trade)) return null;
  return `${tradeKey(r.cd_trade)}-${m[2]}${m[3]}`;
}
function dueOf(r: RawRow, ym: string | undefined): string | null {
  const d = normDate(r.date);
  if (d || str(r.date)) return d;
  const f = str(r.da_fplan);
  if (/^\d{1,2}$/.test(f)) return ym ? normDate(ym + f.padStart(2, "0")) : null;
  return normDate(f);
}

/** 이 브라우저가 지금 가진 자금계획 줄(server/planlog.mjs extractPlan 과 같은 규칙). at = 조각을 받은 시각 중 가장 늦은 것. */
export function nowPlan(all: Captures): { at: string; lines: Record<string, NowLine>; months: string[] } {
  const c = withPlanDirection(all);
  const det = Object.entries(c.wehago_plan_detail?.parts ?? {}).sort((a, b) => String(b[1].at ?? "").localeCompare(String(a[1].at ?? "")));
  const lines: Record<string, NowLine> = {};
  for (const [k, p] of det) {
    const ym = planMonthOf(k), inPart: Record<string, number> = {};
    for (const r of p.rows as RawRow[]) {
      const base = planLineKey(r), d = dueOf(r, ym), a = amountOf(r.mn_fplan);
      if (!base || !d || a === null || a === 0) continue;
      const n = (inPart[base] = (inPart[base] ?? 0) + 1);
      const key = n > 1 ? `${base}#${n}` : base;
      if (lines[key]) continue;
      lines[key] = { t: tradeKey(r.cd_trade), tn: str(r.nm_trade), f: str(r.cd_fitem), io: str(r.yn_inout), d, a };
    }
  }
  const ats = [...Object.values(c.wehago_plan?.parts ?? {}), ...Object.values(c.wehago_plan_detail?.parts ?? {})].map((p) => String(p.at ?? "")).filter(Boolean).sort();
  const months = Object.keys(c.wehago_plan?.parts ?? {}).map(planMonthOf).filter((x): x is string => !!x).sort();
  return { at: ats.at(-1) ?? "", lines, months };
}

export type ChangeKind = "일자 바뀜" | "금액 바뀜" | "일자·금액 바뀜" | "새로 생김" | "없어짐";
export type GoneKind = "입출금됨" | "아직 안 나감" | "취소 추정" | "모름";
export interface HistStep { at: string; d: string | null; a: number | null; note: string }
export interface ChangeRow {
  key: string; kind: ChangeKind; gone?: GoneKind; dir: "in" | "out"; trade: string; tradeCode: string;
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
export const seoulDay = (iso: string) => new Date(Date.parse(iso) + 9 * 3600_000).toISOString().slice(0, 10).replace(/-/g, "");
const md = (d: string) => `${d.slice(4, 6)}/${d.slice(6, 8)}`;
const won = (n: number) => Math.round(n).toLocaleString("ko-KR").replace(/^-/, "−");
const dirOf = (io: string): "in" | "out" => (io === "입금" ? "in" : "out");

/** 앞 값 → 뒤 값 한 줄 설명. */
export function stepNote(p: { d: string; a: number } | null, n: { d: string; a: number }): string {
  if (!p) return "처음 본 날";
  const out: string[] = [];
  if (p.a !== n.a) out.push(`${n.a > p.a ? "+" : "−"}${won(Math.abs(n.a - p.a))}`);
  if (p.d !== n.d) { const g = daysBetween(p.d, n.d); out.push(g > 0 ? `${g}일 미뤄짐` : `${-g}일 당겨짐`); }
  return out.join(" · ") || "그대로";
}

const DEP = (code: string) => inGroup(code, "cash") || inGroup(code, "deposit");

const IDX = new WeakMap<JournalLine[], { byV: Map<string, JournalLine[]>; byT: Map<string, JournalLine[]>; first: string }>();
function indexOf(lines: JournalLine[]) {
  let x = IDX.get(lines);
  if (x) return x;
  const byV = new Map<string, JournalLine[]>(), byT = new Map<string, JournalLine[]>();
  let first = "99999999";
  for (const l of lines) {
    const k = voucherKey(l); (byV.get(k) ?? byV.set(k, []).get(k)!).push(l);
    const t = tradeKey(l.tradeCode); if (t) (byT.get(t) ?? byT.set(t, []).get(t)!).push(l);
    if (l.date < first) first = l.date;
  }
  x = { byV, byT, first };
  IDX.set(lines, x);
  return x;
}

/** 없어진 줄을 분개장으로 구분. used: 이미 다른 줄에 쓴 반제 전표(같은 거래처·같은 금액이 여럿일 때 한 번씩만). */
export function classifyGone(p: { tradeCode: string; dir: "in" | "out"; amount: number; origin: string }, lines: JournalLine[], used: Set<string>): { kind: GoneKind; note: string } {
  const t = p.tradeCode;
  const { byV, byT, first } = indexOf(lines);
  const originAcc = (l: JournalLine) => (ORIGIN_ACCOUNTS[p.dir] as readonly string[]).includes(l.account.slice(0, 3));
  // 반제: 원전표일 뒤(같은 날 포함), 같은 거래처코드, 같은 금액.
  const mine = byT.get(t) ?? [];
  const cands = mine.filter((l) => l.date >= p.origin && !used.has(voucherKey(l)) && (
    (originAcc(l) && (p.dir === "out" ? l.debit : l.credit) === p.amount && (byV.get(voucherKey(l)) ?? []).some((x) => DEP(x.account)))
    || (DEP(l.account) && (p.dir === "out" ? l.credit : l.debit) === p.amount)))
    .sort((a, b) => a.date.localeCompare(b.date) || a.voucher.localeCompare(b.voucher));
  const hit = cands[0];
  if (hit) {
    used.add(voucherKey(hit));
    const dep = DEP(hit.account) ? hit : (byV.get(voucherKey(hit)) ?? []).find((x) => DEP(x.account));
    return { kind: "입출금됨", note: `${md(hit.date)} ${dep?.accountName || "예금"} ${p.dir === "out" ? "출금" : "입금"} ${won(p.amount)}` };
  }
  const orig = mine.some((l) => l.date === p.origin && originAcc(l) && (p.dir === "out" ? l.credit : l.debit) > 0);
  if (orig) return { kind: "아직 안 나감", note: "원전표 장부에 있음 · 입출금 없음 · 예정일이 수집 범위 밖일 수 있음" };
  if (lines.length && first <= p.origin) return { kind: "취소 추정", note: `원전표(${md(p.origin)})가 분개장에 없음` };
  return { kind: "모름", note: lines.length ? "원전표 날짜가 분개장 기간보다 앞섬" : "분개장 없음" };
}

/** 줄 기록 + 지금 자금계획 + 분개장 → 바뀐 줄. 지금 자료(now.at)보다 늦게 받은 기록은 쓰지 않는다(지금 조회하는 기준). */
export function planChanges(log: PlanLog, now: { at: string; lines: Record<string, NowLine> }, journal: JournalLine[]): ChangeRow[] {
  const at = now.at || log.at || "";
  const from = log.from ?? "";
  const rows: ChangeRow[] = [];
  const keys = new Set([...Object.keys(now.lines), ...Object.keys(log.lines)]);
  const gone: { key: string; L: PlanLogLine; hh: [string, string, number][] }[] = [];
  for (const key of keys) {
    const L = log.lines[key], c = now.lines[key];
    const hh = (L?.h ?? []).filter((e) => e[0] <= at);
    const origin = key.split("-")[1]?.slice(0, 8) ?? "";
    if (!c) { if (hh.length) gone.push({ key, L: L!, hh }); continue; }
    // 지금 값까지 이은 단계(기록이 지금 자료보다 늦게 채워졌으면 지금 값을 끝에 더함).
    const seq: { at: string; d: string; a: number }[] = hh.map((e) => ({ at: e[0], d: e[1], a: e[2] }));
    const last = seq.at(-1);
    if (!last || last.d !== c.d || last.a !== c.a) seq.push({ at, d: c.d, a: c.a });
    const first = seq[0]!;
    const steps: HistStep[] = [];
    let times = 0, lastAt = first.at;
    seq.forEach((s, i) => {
      const p = i ? seq[i - 1]! : null;
      const changed = !!p && (p.d !== s.d || p.a !== s.a);
      if (p && !changed) return;   // 없어졌다 같은 값으로 다시 나타난 것은 바뀐 것이 아님
      if (changed) { times++; lastAt = s.at; }
      steps.push({ at: s.at, d: s.d, a: s.a, note: stepNote(p, s) });
    });
    const dChg = first.d !== c.d, aChg = first.a !== c.a;
    const isNew = !!from && first.at > from;
    if (!dChg && !aChg && !isNew) continue;
    const kind: ChangeKind = dChg && aChg ? "일자·금액 바뀜" : dChg ? "일자 바뀜" : aChg ? "금액 바뀜" : "새로 생김";
    rows.push({
      key, kind, dir: dirOf(c.io || L?.io || ""), trade: c.tn || L?.tn || "", tradeCode: c.t,
      firstDate: kind === "새로 생김" ? null : first.d, nowDate: c.d, firstAmt: kind === "새로 생김" ? null : first.a, nowAmt: c.a,
      note: kind === "새로 생김" ? `원전표 ${md(origin)}` : stepNote(first, c), times, lastDay: seoulDay(kind === "새로 생김" ? first.at : lastAt), origin, steps,
    });
  }
  // 없어진 줄: 원전표일 순서로 반제 전표를 한 번씩만 쓴다.
  const used = new Set<string>();
  gone.sort((x, y) => x.key.split("-")[1]!.localeCompare(y.key.split("-")[1]!));
  for (const { key, L, hh } of gone) {
    const first = hh[0]!, last = hh.at(-1)!;
    const origin = key.split("-")[1]?.slice(0, 8) ?? "";
    const dir = dirOf(L.io);
    const cl = classifyGone({ tradeCode: L.t, dir, amount: last[2], origin }, journal, used);
    const goneAt = L.x && L.x <= at ? L.x : null;
    const steps: HistStep[] = [];
    hh.forEach((e, i) => {
      const p = i ? hh[i - 1]! : null;
      if (p && p[1] === e[1] && p[2] === e[2]) return;
      steps.push({ at: e[0], d: e[1], a: e[2], note: stepNote(p ? { d: p[1], a: p[2] } : null, { d: e[1], a: e[2] }) });
    });
    steps.push({ at: goneAt ?? at, d: null, a: null, note: `없어짐 · ${cl.kind}` });
    rows.push({
      key, kind: "없어짐", gone: cl.kind, dir, trade: L.tn, tradeCode: L.t,
      firstDate: first[1], nowDate: null, firstAmt: first[2], nowAmt: null, note: cl.note,
      times: steps.length - 2, lastDay: seoulDay(goneAt ?? at), origin, steps,
    });
  }
  return rows.sort((a, b) => b.lastDay.localeCompare(a.lastDay) || a.key.localeCompare(b.key));
}

/** 그 주 월요일(YYYYMMDD). */
export function mondayOf(d: string): string {
  const t = Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8));
  const wd = (new Date(t).getUTCDay() + 6) % 7;
  return new Date(t - wd * 86_400_000).toISOString().slice(0, 10).replace(/-/g, "");
}
