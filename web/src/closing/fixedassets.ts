// 법인세 어림의 한 해 감가상각비. 고르는 순서: 직접 입력 > 위하고 고정자산관리대장 > 장부로 계산(정액) > 작년 장부.
// 작년 장부(작년 분개장 감가상각비 차변 합)는 취득한 해의 몇 달 치일 수 있어 맨 뒤에만 쓴다(2026-12-01 사용자 지적: 승용차 3달 치를 한 해로 씀).
import type { JournalLine, RawRow } from "../calc/journal";
import { ACCOUNT_CODES, inGroup, isCode, isFixedAsset, type CodeSet } from "../calc/accounts";
import { normDate } from "../calc/journal";
import { plValue } from "../calc/profit";
import { withoutClosingTransfer } from "../calc/statement";
import { cnt, parseAmount, wonT } from "../calc/money";

/** 장부로 계산할 수 있는 자산(정액법, 법인세법 시행규칙 별표5 기준내용연수 5년): 차량운반구·공구와기구·비품. */
export const LIFE: Partial<Record<CodeSet, number>> = { vehicle: 5, tools: 5, fixtures: 5 };
const LIFE_SETS = Object.keys(LIFE) as CodeSet[];
/** 계정 → 장부로 상각을 셀 자산 묶음. 아니면 undefined. */
const lifeSet = (code: string): CodeSet | undefined => LIFE_SETS.find((s) => isCode(code, s));

export interface AssetRow {
  name: string; account: string | null; acquired: string; cost: number;
  /** 올해 상각비. */
  annual: number;
  /** 작년 상각비(장부로 계산할 때만). */
  prevAnnual?: number;
  /** 내용연수(년). 모르면 없음(작년 전에 산 자산). */
  life?: number;
  /** 올해 전까지 상각한 금액(취득일부터 정액으로). 모르면 없음. */
  before?: number;
}
export type DepSource = "직접 입력" | "고정자산관리대장" | "장부로 계산" | "작년 장부" | "없음";
export interface DepChoice {
  /** 한 해 감가상각비. 모르면 null. */
  annual: number | null;
  /** 그중 차량운반구(208) 몫. 모르면 null. */
  car: number | null;
  source: DepSource; why: string; assets: AssetRow[];
  /** 장부로 계산한 작년 값이 작년 장부와 맞는지 등 점검 글. */
  checks: string[];
}

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const num = (v: unknown) => parseAmount(v) ?? 0;
const group = (code: string | null) => (code ? code.slice(0, 3) : "");

/**
 * 위하고 고정자산관리대장(SAAS0107 /allfixlist) 줄 → 자산. 자산코드(cd_fixast)가 없는 줄은 소계라 뺀다.
 * 계정: 줄에 cd_acctit 가 있으면 그것, 없으면 장부에서 같은 취득일·같은 금액으로 들어온 자산 계정(이름으로 맞추지 않음).
 */
export function ledgerAssets(rows: RawRow[], lines: JournalLine[], year: number): AssetRow[] {
  return rows.filter((r) => str(r.cd_fixast)).map((r) => {
    const acquired = normDate(r.da_acquire) ?? "";
    const cost = num(r.mn_base) + num(r.mn_new);
    const own = str(r.cd_acctit);
    const hit = own ? null : lines.find((l) => l.date === acquired && l.debit === cost && isFixedAsset(l.account) && !isCode(l.account, "accumDep"));
    const account = own || hit?.account || null;
    const life = num(r.ty_conts) || (account ? LIFE[lifeSet(account)!] : undefined);
    const row: AssetRow = { name: str(r.nm_fixast), account, acquired, cost, annual: num(r.mn_ctdepre1) };
    if (life && acquired && cost > 0) Object.assign(row, { life, before: straightBefore(cost, life, acquired, year) });
    return row;
  });
}

/** y 해에 가진 달 수(취득한 달은 한 달로 셈). */
export const monthsIn = (acquired: string, y: number) => {
  const ay = Number(acquired.slice(0, 4)), am = Number(acquired.slice(4, 6));
  return ay > y ? 0 : ay === y ? 13 - am : 12;
};

/** 원가를 내용연수로 나눈 정액 상각의 y 해 몫(원 아래 버림, 취득한 달부터). */
const straightPer = (cost: number, life: number, acquired: string, y: number) => Math.floor((cost / life) * monthsIn(acquired, y) / 12);
/** 정액 상각 y 해 몫 한 벌: 원가 ÷ 내용연수 × 가진 달/12(원 아래 버림), 남은 장부가액(원가 − 이미 상각한 done)까지. 장부 계산·세법 한도·승용차 해마다 표가 모두 이것을 쓴다. */
export const straightIn = (cost: number, life: number, acquired: string, y: number, done: number) => Math.max(0, Math.min(straightPer(cost, life, acquired, y), cost - done));
/** 올해(year) 전까지 정액으로 상각한 합(원가까지). */
export function straightBefore(cost: number, life: number, acquired: string, year: number): number {
  let done = 0;
  for (let y = Number(acquired.slice(0, 4)); y < year; y++) done += straightIn(cost, life, acquired, y, done);
  return done;
}

/**
 * 장부(작년+올해 분개장)의 자산 취득 줄로 정액 상각비를 센다. 해마다 원가 ÷ 내용연수 × 가진 달/12, 원 아래 버림, 남은 장부가액까지만.
 * 처분(대변) 줄이 있으면 계산에서 빼지 못해 checks 에 남긴다.
 */
export function journalAssets(all: JournalLine[], year: number): { assets: AssetRow[]; checks: string[] } {
  const checks: string[] = [];
  const isAsset = (l: JournalLine) => lifeSet(l.account) !== undefined;
  const buys = all.filter((l) => isAsset(l) && l.debit > 0 && l.date.slice(0, 4) <= String(year));
  const sells = all.filter((l) => isAsset(l) && l.credit > 0 && l.date.slice(0, 4) <= String(year));
  if (sells.length) checks.push(`자산 계정에 대변 행 ${cnt(sells.length)}개(처분 등)가 있어 그만큼은 계산에 빼지 못했습니다.`);
  // 같은 계정에서 가장 큰 취득 줄 앞뒤 31일 안의 작은 줄(취득세·등록비·운송비 등 부대비용)은 그 자산에 붙이고 취득일은 큰 줄 날짜로 본다(위하고 대장과 같게).
  const groups: { head: JournalLine; cost: number; names: string[] }[] = [];
  const days = (a: string, b: string) => Math.abs(Date.UTC(+a.slice(0, 4), +a.slice(4, 6) - 1, +a.slice(6, 8)) - Date.UTC(+b.slice(0, 4), +b.slice(4, 6) - 1, +b.slice(6, 8))) / 864e5;
  for (const l of [...buys].sort((x, y) => y.debit - x.debit)) {
    const g = groups.find((x) => x.head.account === l.account && days(x.head.date, l.date) <= 31);
    if (g) g.cost += l.debit;
    else groups.push({ head: l, cost: l.debit, names: [] });
  }
  if (groups.length < buys.length) checks.push(`취득 ${cnt(buys.length)}행을 같은 계정·31일 안끼리 묶어 자산 ${cnt(groups.length)}개로 봤습니다(취득세·운송비 등 부대비용은 본체에 붙임).`);
  const assets = groups.map(({ head: l, cost }) => {
    const life = LIFE[lifeSet(l.account)!]!;
    const done = straightBefore(cost, life, l.date, year - 1);
    const prev = straightIn(cost, life, l.date, year - 1, done);
    const annual = straightIn(cost, life, l.date, year, done + prev);
    return { name: l.remark || l.accountName, account: l.account, acquired: l.date, cost, annual, prevAnnual: prev, life, before: done + prev };
  });
  return { assets, checks };
}


/**
 * 작년 전에 산 자산(계정별 한 줄). 작년 분개장의 감가상각누계액(자산 계정 다음 번호) 대변 합 − 장부로 센 그 계정 작년 몫.
 * 작년 분개장이 없거나 남는 돈이 없으면 빈 목록.
 */
export function olderAssets(prevLines: JournalLine[] | null, counted: AssetRow[]): AssetRow[] {
  if (!prevLines) return [];
  const out: AssetRow[] = [];
  for (const set of LIFE_SETS) {
    // 감가상각누계액은 자산 계정 바로 다음 번호(더존: 208 → 209).
    const g = ACCOUNT_CODES[set].prefixes[0], accum = String(Number(g) + 1);
    const booked = prevLines.filter((l) => group(l.account) === accum).reduce((n, l) => n + l.credit - l.debit, 0);
    const mine = counted.filter((a) => group(a.account) === g);
    const rest = booked - mine.reduce((n, a) => n + (a.prevAnnual ?? 0), 0);
    if (rest > mine.length + 1) out.push({ name: `작년 전에 산 ${ACCOUNT_CODES[set].label}`, account: g, acquired: "", cost: 0, annual: Math.round(rest), prevAnnual: Math.round(rest) });
  }
  return out;
}

/** 장부 감가상각비 = 감가상각비 계정 줄의 손익 값(차변 − 대변, 고친 전표는 뺀 순액). 연말 손익 대체 전표는 뺀다(작년 분개장에 있음). 결산 법인세(corptax depreciationInput)도 이것을 쓴다. */
export function bookedDepreciation(lines: JournalLine[]): number {
  return withoutClosingTransfer(lines).filter((l) => inGroup(l.account, "depreciation")).reduce((n, l) => n + plValue(l), 0);
}

export interface DepSources {
  year: number;
  /** 사용자가 넣은 한 해 감가상각비(차량 몫 따로). */
  manual?: number | null; manualCar?: number | null;
  /** 고정자산관리대장 줄(올해 것일 때만 넘긴다). */
  ledgerRows?: RawRow[] | null;
  lines: JournalLine[]; prevLines: JournalLine[] | null;
}

export function chooseDepreciation(s: DepSources): DepChoice {
  const sum = (xs: AssetRow[], f: (a: AssetRow) => number = (a) => a.annual) => xs.reduce((n, a) => n + f(a), 0);
  const carOf = (xs: AssetRow[]) => (xs.some((a) => a.account === null) ? null : sum(xs.filter((a) => isCode(a.account!, "vehicle"))));
  const all = [...(s.prevLines ?? []), ...s.lines];
  const calc = journalAssets(all, s.year);
  const prevBooked = s.prevLines ? bookedDepreciation(s.prevLines) : null;
  const checks = [...calc.checks];
  if (prevBooked !== null && calc.assets.length) {
    const p = sum(calc.assets, (a) => a.prevAnnual ?? 0);
    checks.push(Math.abs(p - prevBooked) <= calc.assets.length
      ? `장부로 계산한 작년 상각비 ${wonT(p)}이 작년 장부 감가상각비 ${wonT(prevBooked)}과 같아 계산 방법(정액·5년·취득한 달부터)이 맞습니다.`
      : `장부로 계산한 작년 상각비 ${wonT(p)}과 작년 장부 감가상각비 ${wonT(prevBooked)}이 다릅니다. 내용연수·상각 방법이 다르거나 작년 전에 산 자산이 있을 수 있습니다.`);
  }
  // 작년 전에 산 자산: 분개장(작년·올해)에 취득 줄이 없어 못 센다. 작년 감가상각누계액(209·211·213) 대변 − 장부로 센 작년 몫을 그 계정의 작년 전 자산 상각비로 보고 올해도 같게 둔다.
  const older = olderAssets(s.prevLines, calc.assets);
  if (older.length) {
    calc.assets.push(...older);
    checks.push(`작년 전에 산 자산은 작년 감가상각누계액으로 본 상각비(${older.map((a) => `${a.name} ${wonT(a.annual)}`).join(", ")})를 올해도 같게 반영했습니다. 올해 다 상각되거나 처분한 자산이 있으면 직접 입력이나 고정자산관리대장으로 바로잡으세요.`);
  }

  if (typeof s.manual === "number") {
    return { annual: s.manual, car: typeof s.manualCar === "number" ? s.manualCar : carOf(calc.assets), source: "직접 입력", why: `직접 입력한 한 해 감가상각비 ${wonT(s.manual)}`, assets: calc.assets, checks };
  }
  if (s.ledgerRows?.length) {
    const assets = ledgerAssets(s.ledgerRows, all, s.year);
    if (assets.length) {
      return { annual: sum(assets), car: carOf(assets), source: "고정자산관리대장",
        why: `위하고 고정자산관리대장 당기 상각비 합(${cnt(assets.length)}개 자산)`, assets, checks };
    }
  }
  if (calc.assets.length) {
    const annual = sum(calc.assets);
    return { annual, car: carOf(calc.assets), source: "장부로 계산",
      why: `장부에서 산 자산 ${cnt(calc.assets.length)}개(차량·공구·기구·비품)를 정액 5년으로 계산: 원가 ÷ 5 × 올해 보유 월/12`, assets: calc.assets, checks };
  }
  if (prevBooked !== null && prevBooked > 0) {
    return { annual: prevBooked, car: null, source: "작년 장부", why: `작년 장부 감가상각비 ${wonT(prevBooked)}(취득한 해면 몇 달 치일 수 있음)`, assets: [], checks };
  }
  if (prevBooked === 0) checks.push("작년 분개장에 감가상각비가 아직 없습니다(작년 결산 전). 고정자산관리대장을 모으거나 한 해 감가상각비를 직접 넣으세요.");
  return { annual: null, car: null, source: "없음", why: prevBooked === 0 ? "작년 결산 상각비가 아직 장부에 없어 지금 속도로 늘린 값 그대로" : "고정자산관리대장·장부 자산 취득·작년 분개장이 모두 없어 지금 속도로 늘린 값 그대로", assets: [], checks };
}
