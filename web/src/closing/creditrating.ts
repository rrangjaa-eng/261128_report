// 기업신용평가 미리보기(어림, 옛 ceo_report/credit.py). 평가사(NICE·한국기업데이터·이크레더블 등) 모형은 공개되지 않아 등급은 '추정 범위'로만 낸다.
// 판정 기준은 재무분석에서 널리 쓰는 값. 모르는 값은 0으로 채우지 않고 범위의 아래(30점)·가운데(60점)·위(80점)로 넣어 점수 범위를 만든다.
// 재무 12항목 다섯 영역(안정성 30 · 수익성 25 · 현금흐름 20 · 활동성 15 · 성장성 10) 70% + 비재무 11항목 30%.
// 모든 결과는 세무사 확인 필요 어림값.
import { isCode, type CodeSet } from "../calc/accounts";
import type { Statements } from "./statements";
import { movedToCurrent, type LoanAt } from "./creditloans";
import { toIso } from "../calc/util";
import { profitPct } from "../calc/profit";
import { cnt, eok, parseLooseAmount, pct, pctPt, pctPtT, withUnit, wonT } from "../calc/money";
import { foundedOf } from "./credits";

export type Level = "좋음" | "보통" | "주의" | "나쁨" | "모름";
export type NonfinKey = "age" | "ceo" | "delinq" | "tax" | "suit" | "exp" | "conc" | "staff" | "cert" | "audit" | "site";
export type Area = "안정성" | "수익성" | "현금흐름" | "활동성" | "성장성";
export type FinKey = "debt" | "equity" | "borrow" | "current" | "opm" | "icr" | "fin" | "growth" | "size" | "collect" | "turn" | "ocf";
export interface Ratio { key: FinKey; area: Area; name: string; value: number | null; text: string; level: Level; formula: string; threshold: string; plain: string; why: string }
export interface Nonfin { key: NonfinKey; name: string; value: string; src: "답" | "장부"; level: Level; why: string }
export interface Todo { title: string; text: string; effect: string }
export interface LastYearInput {
  agency?: string; date?: string; year?: number; grade?: string; cr?: string; note?: string;
  /** 평가서에 적힌 값. 비율은 %(예: 부채비율 150), 이자보상배율은 배, 매출액은 원. */
  debt?: number; equity?: number; borrow?: number; current?: number; opm?: number; icr?: number; revenue?: number;
}
export interface CreditInput {
  /** 올해 매출 = 지금까지 장부 + 남은 몫 예상(확보). 결산 build.ts 가 법인세 예상과 같은 한 값을 넘긴다. 12달로 늘리지 않는다. */
  revenueYear: { amount: number; detail: string };
  /** 올해 기준일까지 장부 매출. 작년 같은 기간과 견줄 때만 쓴다(st.revenue 는 뒤 날짜로 미리 넣은 전표까지 센 값). */
  revenueToDate: number;
  /** 답으로 넣은 작년 같은 기간(1월 1일~기준일과 같은 날) 매출. */
  prevYearRevenueSameRange?: number | null;
  /** 작년 장부의 같은 기간 매출(그 달들 장부가 모두 있을 때만). */
  prevLedgerRevenue?: number | null;
  nonfin: Partial<Record<NonfinKey, string>>;
  /** 설립일(YYYY-MM-DD 또는 YYYYMMDD). 있으면 업력을 날짜로 센다. */
  founded?: string;
  /** 영업활동 현금흐름(현금흐름표, 올해 누적)과 그 기간. */
  ocf?: number | null; ocfBasis?: string;
  /** 매출 대금 회수 날수(최근 3달에 다 받은 매출의 금액 가중 평균). */
  collectDays?: number | null;
  loans?: LoanAt[];
  /** 매출 거래처 수와 상위 1곳·3곳 비중(%). 거래처 코드로 묶은 값. */
  conc?: { n: number; top1: number; top3: number } | null;
  /** 급여 줄이 있는 마지막 달의 사원 수. */
  staff?: { n: number; month: string } | null;
  /** 장부에 임차보증금 잔액이 있음(사업장 답이 비었을 때 「임차」로 봄). */
  leaseDeposit?: boolean;
  lastYear?: LastYearInput;
  /** 작년 12월 31일 장부(잔액이 올해 초기이월과 같을 때만 넘긴다). */
  lastSt?: Statements | null;
}

type Cuts = [number, number, number] | null;
// (키, 영역, 이름, 계산식, 방향 hi=클수록 좋음, [좋음, 보통, 주의] 경계, 단위, 무슨 뜻)
const FIN: [FinKey, Area, string, string, "hi" | "lo", Cuts, string, string][] = [
  ["debt", "안정성", "부채비율", "부채 ÷ 자본", "lo", [100, 200, 400], "%", "부채가 자기자본의 몇 %인지"],
  ["equity", "안정성", "자기자본비율", "자본 ÷ 총자산", "hi", [50, 30, 20], "%", "총자산 가운데 상환하지 않아도 되는 자기자본의 비율"],
  ["borrow", "안정성", "차입금의존도", "차입금 ÷ 총자산", "lo", [20, 30, 50], "%", "이자를 내는 차입금에 얼마나 의존하는지(대표 가수금 포함)"],
  ["current", "안정성", "유동비율", "유동자산 ÷ 유동부채", "hi", [200, 120, 100], "%", "1년 안에 상환할 부채를 1년 안에 현금화되는 자산으로 상환할 수 있는지"],
  ["opm", "수익성", "매출액영업이익률", "영업이익 ÷ 매출(올해 누계)", "hi", [10, 5, 0], "%", "본업으로 매출의 몇 %를 남기는지"],
  ["icr", "수익성", "이자보상배율", "영업이익 ÷ 이자비용", "hi", [3, 1.5, 1], "배", "영업이익으로 이자를 몇 번 낼 수 있는지(1배 미만이면 이자도 못 냄)"],
  ["fin", "수익성", "금융비용 대 매출", "이자비용 ÷ 매출", "lo", [2, 3, 5], "%", "매출 가운데 이자로 나가는 비율"],
  ["growth", "성장성", "매출액증가율", "올해 ÷ 작년 같은 기간 − 1", "hi", [10, 0, -10], "%", "매출이 작년보다 얼마나 늘었는지"],
  ["size", "성장성", "매출 규모(한 해)", "지금까지 장부 매출 + 남은 몫 예상", "hi", [10_000_000_000, 3_000_000_000, 1_000_000_000], "원", "규모가 클수록 경기 변동을 견디는 힘이 크다고 봄"],
  ["collect", "활동성", "매출채권 회수 날수", "세금계산서 발행 → 입금(최근 3달 평균)", "lo", [60, 90, 120], "일", "매출 대금을 며칠 만에 회수하는지"],
  ["turn", "활동성", "총자산회전율", "올해 매출 ÷ 총자산", "hi", [1.5, 1.0, 0.5], "회", "보유 자산으로 매출을 얼마나 일으키는지"],
  ["ocf", "현금흐름", "영업활동 현금흐름", "현금흐름표의 영업활동 합계(올해 누적)", "hi", null, "원", "이익이 실제 현금으로 들어오는지"],
];
export const AREA_W: Record<Area, number> = { 안정성: 30, 수익성: 25, 현금흐름: 20, 활동성: 15, 성장성: 10 };
export const FIN_W = 70, NONFIN_W = 30;
const PTS: Record<Exclude<Level, "모름">, number> = { 좋음: 100, 보통: 60, 주의: 30, 나쁨: 0 };
export const UNK = { lo: 30, mid: 60, hi: 80 } as const;
const ORDER: Level[] = ["좋음", "보통", "주의", "나쁨"];

export const NOTCHES = ["AAA", "AA+", "AA0", "AA-", "A+", "A0", "A-", "BBB+", "BBB0", "BBB-", "BB+", "BB0", "BB-",
  "B+", "B0", "B-", "CCC+", "CCC0", "CCC-", "CC", "C", "D"];
export const CUTS: [number, string][] = [[95, "AA-"], [90, "A+"], [85, "A0"], [80, "A-"], [74, "BBB+"], [68, "BBB0"], [62, "BBB-"], [56, "BB+"],
  [50, "BB0"], [44, "BB-"], [38, "B+"], [32, "B0"], [26, "B-"], [0, "CCC+"]];
export const CAP = "B+"; // 연체·체납이 있으면 이 등급보다 높게 보지 않는다

// (키, 이름, 왜 보나)
const NONFIN: [NonfinKey, string, string][] = [
  ["age", "업력", "설립 뒤 햇수. 짧으면 쌓인 실적이 적어 불리"],
  ["ceo", "대표 개인 신용점수", "작은 회사는 대표 개인 신용이 크게 반영됨"],
  ["delinq", "최근 1년 금융 연체(회사·대표)", "있으면 등급이 크게 깎임"],
  ["tax", "국세·지방세·4대보험 체납", "체납은 바로 감점"],
  ["suit", "소송·압류·가압류", "예상하지 못한 자금 유출 위험"],
  ["exp", "대표 동종업계 경력", "업력이 짧은 회사는 대표 경력을 크게 봄"],
  ["conc", "매출 거래처 집중도", "한 곳에 집중되면 그 거래가 끊길 때 위험"],
  ["staff", "상시 직원 수", "규모와 고용 안정"],
  ["cert", "인증(벤처·이노비즈·메인비즈 등)", "가점 요소"],
  ["audit", "결산 방식", "제출 자료를 얼마나 믿을 수 있는지"],
  ["site", "사업장", "자가면 안정성 가점"],
];

const years = (v: number): Level => (v >= 10 ? "좋음" : v >= 5 ? "보통" : v >= 3 ? "주의" : "나쁨");
const num = (s: string | undefined) => parseLooseAmount(s, ["년", "점"]);

function judge(key: FinKey, v: number): Level {
  const [, , , , dir, cuts] = FIN.find((f) => f[0] === key)!;
  if (!cuts) return v > 0 ? "좋음" : "나쁨";
  const [g, o, w] = cuts;
  if (dir === "hi") return v >= g ? "좋음" : v >= o ? "보통" : v >= w ? "주의" : "나쁨";
  return v <= g ? "좋음" : v <= o ? "보통" : v <= w ? "주의" : "나쁨";
}
export function fmt(key: FinKey, v: number | null): string {
  if (v === null) return "모름";
  const unit = FIN.find((f) => f[0] === key)![6];
  return unit === "원" ? wonT(v) : unit === "%" ? pctPt(v) : unit === "배" ? `${cnt(v, 1)}배` : unit === "회" ? `${cnt(v, 2)}회` : withUnit(Math.round(v), unit);
}
function thresholdText(key: FinKey): string {
  const [, , , , dir, cuts, unit] = FIN.find((f) => f[0] === key)!;
  if (!cuts) return "0보다 크면 양호 · 0 이하면 미흡";   // 화면 표의 판정 낱말(creditview LV_SHOW: 좋음 → 양호, 나쁨 → 미흡)과 같게
  const f = (x: number) => (unit === "원" ? eok(x) : unit === "%" ? pctPtT(x, 0) : withUnit(x, unit));
  const [g, o, w] = cuts;
  return dir === "hi" ? `${f(g)} 이상 양호 · ${f(o)} 미만 주의 · ${f(w)} 미만 미흡` : `${f(g)} 이하 양호 · ${f(o)} 초과 주의 · ${f(w)} 초과 미흡`;
}

const gradeOf = (score: number) => CUTS.find(([c]) => score >= c)![1];
const shift = (g: string, n: number) => NOTCHES[Math.max(0, Math.min(NOTCHES.length - 1, NOTCHES.indexOf(g) - n))]!;
const capTo = (g: string) => (NOTCHES.indexOf(g) < NOTCHES.indexOf(CAP) ? CAP : g);
/** "BBB" → "BBB0"처럼 등급 글자를 맞춘다. 모르는 글자면 null. */
function normGrade(s: string | undefined): string | null {
  const g = (s ?? "").trim().toUpperCase().replace("０", "0");
  if (!g) return null;
  if (NOTCHES.includes(g)) return g;
  return NOTCHES.includes(g + "0") ? g + "0" : null;
}
const balOf = (st: Statements, set: CodeSet) =>
  [...st.balances].filter(([c]) => isCode(c, set)).reduce((n, [, x]) => n + x.balance, 0);

interface Raw { v: number | null; fixed?: Level; why?: string }
/** 재무 12항목의 값. annual = 한 해 매출(올해는 넘겨받은 revenueYear, 작년은 결산 매출). moved = 유동부채로 옮겨질 장기차입금. */
function finRaw(st: Statements, x: { annual: number; growth: Raw; ocf: number | null; collect: number | null; moved: number }): Record<FinKey, Raw> {
  const annual = x.annual;
  const cl = st.currentLiab + x.moved;
  return {
    debt: st.equity > 0 ? { v: (st.totalLiab / st.equity) * 100 } : { v: null, fixed: st.totalLiab > 0 || st.equity < 0 ? "나쁨" : undefined, why: "자본이 0 이하(자본잠식)" },
    equity: st.totalAssets > 0 ? { v: (st.equity / st.totalAssets) * 100 } : { v: null, why: "총자산 없음" },
    borrow: st.totalAssets > 0 ? { v: (Math.max(st.borrowings, 0) / st.totalAssets) * 100 } : { v: null, why: "총자산 없음" },
    current: cl > 0 ? { v: (st.currentAssets / cl) * 100 } : { v: null, fixed: st.currentAssets > 0 ? "좋음" : undefined, why: "유동부채 없음" },
    opm: st.revenue > 0 ? ((v) => (v === null ? { v, why: "비용 없음" } : { v }))(profitPct(st.revenue, st.operating)) : { v: null, why: "매출 없음" },
    icr: st.interest > 0 ? { v: st.operating / st.interest } : { v: null, fixed: "좋음", why: "이자비용이 없어 양호로 봄" },
    fin: st.revenue > 0 ? { v: (st.interest / st.revenue) * 100 } : { v: null, why: "매출 없음" },
    growth: x.growth,
    size: annual > 0 ? { v: annual } : { v: null, why: "매출 없음" },
    collect: x.collect === null ? { v: null, why: "최근 3달에 회수가 완료된 매출이 없음" } : { v: x.collect },
    turn: st.totalAssets > 0 ? { v: annual / st.totalAssets } : { v: null, why: "총자산 없음" },
    ocf: x.ocf === null ? { v: null, why: "현금흐름표 자료 없음" } : { v: x.ocf },
  };
}
const levelOf = (key: FinKey, r: Raw): Level => (r.v === null ? r.fixed ?? "모름" : judge(key, r.v));

function scoreOf(fin: { area: Area; level: Level }[], non: Level[]) {
  const pts = (lv: Level, unk: number) => (lv === "모름" ? unk : PTS[lv]);
  const at = (unk: number) => {
    let tot = 0, w = 0;
    for (const area of Object.keys(AREA_W) as Area[]) {
      const vals = fin.filter((r) => r.area === area).map((r) => pts(r.level, unk));
      if (!vals.length) continue;
      tot += AREA_W[area] * (vals.reduce((a, b) => a + b, 0) / vals.length);
      w += AREA_W[area];
    }
    const f = w ? tot / w : unk;
    const n = non.length ? non.reduce((s, lv) => s + pts(lv, unk), 0) / non.length : unk;
    return (FIN_W * f + NONFIN_W * n) / 100;
  };
  return { lo: at(UNK.lo), mid: at(UNK.mid), hi: at(UNK.hi) };
}
function rangeOf(sc: { lo: number; mid: number; hi: number }, age: number | null, capped: boolean) {
  let lo = gradeOf(sc.lo), mid = gradeOf(sc.mid), hi = gradeOf(sc.hi);
  if (age !== null && age < 3) lo = shift(lo, -1); // 업력 3년 미만: 아래쪽을 한 칸 더(보수적으로)
  if (capped) { lo = capTo(lo); mid = capTo(mid); hi = capTo(hi); }
  return { lo, mid, hi };
}

function nonfinRows(st: Statements, i: CreditInput): { rows: Nonfin[]; age: number | null } {
  const a = i.nonfin;
  const out: Omit<Nonfin, "name" | "why">[] = [];
  const pick = (key: NonfinKey, map: Record<string, Level>) => {
    const v = (a[key] ?? "").trim();
    out.push({ key, value: v || "입력 필요", src: "답", level: v ? map[v] ?? "모름" : "모름" });
  };
  // 업력: 설립일이 있으면 날짜로, 없으면 햇수 답으로
  let age: number | null = null, ageText = "설립일 입력 필요";
  const f = foundedOf(i.founded)?.ymd;
  if (f) {
    const d = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8));
    age = Math.max(0, (d(st.asOf) - d(f)) / 86_400_000 / 365.25);
    ageText = `${f.slice(0, 4)}년 설립 · ${cnt(age, 1)}년`;
  } else if (num(a.age) !== null) { age = num(a.age)!; ageText = `${cnt(age, 1)}년`; }
  out.push({ key: "age", value: ageText, src: "답", level: age === null ? "모름" : years(age) });
  const ceo = (a.ceo ?? "").trim(), cn = num(ceo);
  out.push({ key: "ceo", value: ceo || "입력 필요", src: "답",
    level: ceo === "900 이상" ? "좋음" : ceo === "800~899" ? "보통" : ceo === "800 미만" ? "나쁨" : cn === null ? "모름" : cn >= 900 ? "좋음" : cn >= 800 ? "보통" : "나쁨" });
  for (const k of ["delinq", "tax", "suit"] as const) pick(k, { 없음: "좋음", 있음: "나쁨" });
  const ex = num(a.exp);
  out.push({ key: "exp", value: ex === null ? "입력 필요" : `${ex}년`, src: "답", level: ex === null ? "모름" : years(ex) });
  const c = i.conc;
  out.push(c ? { key: "conc", value: `${cnt(c.n)}곳 · 상위 1곳 ${pctPt(c.top1, 1)} · 상위 3곳 ${pctPt(c.top3, 1)}`, src: "장부", level: concLevel(c.top1) }
    : { key: "conc", value: "거래처 코드가 붙은 매출 없음", src: "장부", level: "모름" });
  const s = i.staff;
  out.push(s ? { key: "staff", value: `${cnt(s.n)}명(${s.month.slice(0, 4)}년 ${Number(s.month.slice(4, 6))}월 급여 기준)`, src: "장부", level: s.n >= 50 ? "좋음" : s.n >= 10 ? "보통" : s.n >= 5 ? "주의" : "나쁨" }
    : { key: "staff", value: "사원 코드가 붙은 급여 줄 없음", src: "장부", level: "모름" });
  const cert = (a.cert ?? "").trim();
  out.push({ key: "cert", value: cert || "입력 필요", src: "답", level: !cert ? "모름" : cert === "없음" || cert === "아니오" ? "보통" : "좋음" });
  pick("audit", { "세무사 결산": "보통", 외부감사: "좋음" });
  const site = (a.site ?? "").trim();
  if (!site && i.leaseDeposit) out.push({ key: "site", value: "임차", src: "장부", level: "보통" });
  else pick("site", { 임차: "보통", 자가: "좋음" });
  const meta = new Map(NONFIN.map(([k, n, w]) => [k, { n, w }]));
  const rows = NONFIN.map(([k]) => out.find((x) => x.key === k)!).map((x) => ({ ...x, name: meta.get(x.key)!.n, why: meta.get(x.key)!.w }));
  return { rows, age };
}

const PLAIN: Partial<Record<FinKey, (v: number) => string>> = {
  debt: (v) => `부채가 자기자본의 ${cnt(v / 100, 1)}배`,
  equity: (v) => `총자산 가운데 자기자본 ${pctPt(v, 0)}`,
  borrow: (v) => `총자산 가운데 차입금 ${pctPt(v, 0)}`,
  current: (v) => `1년 안에 상환할 부채 대비 1년 안에 현금화되는 자산 ${pctPt(v, 0)}`,
};
const say = (k: FinKey, v: number) => (PLAIN[k] ? `${fmt(k, v)}(${PLAIN[k]!(v)})` : fmt(k, v));

/** 추정 범위 뒤에 붙는 말: 미확인 항목이 없으면 붙이지 않는다. */
export const unknownNote = (n: number) => (n > 0 ? `\n미확인 항목(${cnt(n)}개)을 채울수록 범위가 좁아집니다.` : "");
export function creditPreview(st: Statements, input: CreditInput) {
  const loans = input.loans ?? [];
  const moved = movedToCurrent(loans);
  const annual = input.revenueYear.amount;
  const ly = input.lastYear, lyYear = ly?.year ?? st.year - 1;
  // 매출액증가율: 작년 장부 같은 기간 → 답 → 작년 한 해 매출과 올해 매출
  let growth: Raw, growthSrc = "";
  const toDate = input.revenueToDate, pl = input.prevLedgerRevenue, pa = input.prevYearRevenueSameRange;
  if (pl && pl > 0) { growth = { v: (toDate / pl - 1) * 100 }; growthSrc = `작년 장부 같은 기간 매출 ${wonT(pl)}`; }
  else if (pa && pa > 0) { growth = { v: (toDate / pa - 1) * 100 }; growthSrc = `답으로 반영한 작년 같은 기간 매출 ${wonT(pa)}`; }
  else if (((ly?.revenue && ly.revenue > 0) || (input.lastSt && input.lastSt.revenue > 0)) && lyYear === st.year - 1) {
    // 작년 같은 기간 장부가 모두 있지 않을 때(설립한 해 등): 작년 한 해 매출(평가서 값, 없으면 작년 장부)과 올해 매출(지금까지 장부 + 남은 몫 예상)을 견준다.
    const fromReport = !!(ly?.revenue && ly.revenue > 0), lastRev = fromReport ? ly!.revenue! : input.lastSt!.revenue;
    const f = foundedOf(input.founded);
    const lm = f && f.y === lyYear ? 12 - (f.m - 1) : 12; // 설립한 해는 영업한 달 수로 1년 환산
    const base = (lastRev * 12) / lm;
    growth = { v: (annual / base - 1) * 100 };
    growthSrc = `${fromReport ? "작년 평가서" : "작년 장부"} 매출 ${wonT(lastRev)}${lm !== 12 ? `(${cnt(lm)}개월 → 12개월 환산 ${wonT(base)})` : ""} · 올해 ${input.revenueYear.detail}`;
  } else growth = { v: null, why: "작년 같은 기간 장부가 모두 있지 않음(작년 매출을 반영하면 계산)" };

  const raw = finRaw(st, { annual, growth, ocf: input.ocf ?? null, collect: input.collectDays ?? null, moved });
  const ratios: Ratio[] = FIN.map(([key, area, name, formula, , , , plain]) => {
    const r = raw[key];
    return { key, area, name, value: r.v, text: fmt(key, r.v), level: levelOf(key, r), formula: key === "size" ? input.revenueYear.detail : key === "ocf" && input.ocfBasis ? `현금흐름표의 영업활동 합계(${input.ocfBasis})` : formula, threshold: thresholdText(key), plain, why: r.v === null ? r.why ?? "" : "" };
  });
  const { rows: nonfin, age } = nonfinRows(st, input);
  const capped = input.nonfin.delinq?.trim() === "있음" || input.nonfin.tax?.trim() === "있음";
  const score = scoreOf(ratios, nonfin.map((x) => x.level));
  const gradeRaw = rangeOf(score, age, capped);

  // 작년에 받은 평가: 작년 결산 값을 같은 규칙으로 점수 내 실제 등급과 견주고, 차이만큼 올해 범위를 옮긴다.
  let last: null | {
    year: number; agency: string; date: string; grade: string | null; gradeText: string; cr: string; note: string;
    mine: string; adj: number | null;
    rows: { key: FinKey; name: string; last: string; lastLevel: Level | null; src: string; now: string; nowLevel: Level | null; change: string }[];
    values: Partial<Record<FinKey, number>>;
  } = null;
  if (ly && Object.values(ly).some((v) => v !== undefined && v !== "")) {
    const ls = input.lastSt ?? null;
    const lraw = ls ? finRaw(ls, { annual: ls.revenue, growth: { v: null }, ocf: null, collect: null, moved: 0 }) : null;
    const values: Partial<Record<FinKey, number>> = {}, src: Partial<Record<FinKey, string>> = {};
    for (const [k] of FIN) { const v = lraw?.[k].v; if (v !== null && v !== undefined) { values[k] = v; src[k] = "장부"; } }
    for (const k of ["debt", "equity", "borrow", "current", "opm", "icr"] as const) if (typeof ly[k] === "number") { values[k] = ly[k]!; src[k] = "평가서"; }
    if (ly.revenue) { values.size = ly.revenue; src.size = "평가서"; }
    const lfin = FIN.map(([key, area]) => ({ area, level: values[key] !== undefined ? judge(key, values[key]!) : lraw ? levelOf(key, lraw[key]) : ("모름" as Level) }));
    const lnon = nonfin.map((x) => (x.key === "age" && age !== null ? years(age - 1) : x.level));
    const mine = rangeOf(scoreOf(lfin, lnon), age === null ? null : age - 1, capped).mid;
    const grade = normGrade(ly.grade);
    const rows = FIN.flatMap(([key, , name]) => {
      const a = values[key], b = raw[key].v;
      if (a === undefined && b === null) return [];
      const ja = a === undefined ? null : judge(key, a), jb = b === null ? null : judge(key, b);
      const d = ja && jb ? ORDER.indexOf(ja) - ORDER.indexOf(jb) : null;
      return [{ key, name, last: a === undefined ? "모름" : fmt(key, a), lastLevel: ja, src: src[key] ?? "", now: fmt(key, b), nowLevel: jb, change: d === null ? "—" : d > 0 ? "개선" : d < 0 ? "악화" : "변동 없음" }];
    });
    last = { year: lyYear, agency: ly.agency ?? "", date: ly.date ?? "", grade, gradeText: grade ?? (ly.grade ?? ""), cr: ly.cr ?? "", note: ly.note ?? "", mine,
      adj: grade ? NOTCHES.indexOf(mine) - NOTCHES.indexOf(grade) : null, rows, values };
  }
  let grade = gradeRaw;
  if (last?.adj) {
    const s = (g: string) => (capped ? capTo(shift(g, last!.adj!)) : shift(g, last!.adj!));
    grade = { lo: s(gradeRaw.lo), mid: s(gradeRaw.mid), hi: s(gradeRaw.hi) };
  }

  // 가장 좋은 점·가장 걸리는 점(판정이 있는 재무 항목 가운데)
  const known = ratios.filter((r) => r.level !== "모름");
  const best = known.length ? known.reduce((a, b) => (ORDER.indexOf(b.level) < ORDER.indexOf(a.level) ? b : a)) : null;
  const worstAny = known.length ? known.reduce((a, b) => (ORDER.indexOf(b.level) > ORDER.indexOf(a.level) ? b : a)) : null;
  const worst = worstAny && ORDER.indexOf(worstAny.level) >= 2 ? worstAny : null;

  // 결산 전에 하면 유리한 것(규칙에 해당할 때만, 효과는 이 계산식으로만)
  const todos: Todo[] = [];
  const ocf = raw.ocf.v;
  if (ocf !== null && ocf < 0) {
    const ar = st.receivables, x = Math.min(ar, -ocf);
    todos.push({ title: "매출채권 회수를 결산일 전으로 당기기",
      text: `올해 영업활동 현금흐름이 ${wonT(ocf)}입니다(현금흐름 「미흡」).${ar > 0 ? `\n매출채권 ${wonT(ar)}을 12월 31일 전에 회수하면 회수한 만큼 영업활동 현금흐름이 늘고, 유동자산 안에서 매출채권이 현금으로 바뀝니다.` : "\n12월 31일 전에 회수할 매출 대금을 당겨 받으면 그만큼 늘어납니다."}`,
      effect: ar > 0 ? `예: ${wonT(x)} 회수 시 영업활동 현금흐름 ${wonT(ocf)} → ${wonT(ocf + x)}` : "" });
  }
  for (const l of loans) if (l.status === "만기 지남") todos.push({ title: "만기 지난 차입금 확인",
    text: `${l.name} 차입금 ${wonT(l.balance)}은 만기(${iso(l.due!)})가 지났는데 장부에 잔액이 남아 있습니다. 상환했으면 상환 전표를 넣어야 결산 재무상태표의 부채가 맞습니다. 연장했으면 자금 화면의 차입금 표에서 새 만기일을 넣으세요(위하고에는 반영할 수 없습니다). 그대로면 1년 안에 상환할 부채로 잡혀 유동비율이 낮아집니다.`, effect: "" });
  if (moved > 0) {
    const before = st.currentLiab > 0 ? (st.currentAssets / st.currentLiab) * 100 : null, after = raw.current.v;
    todos.push({ title: "1년 안 만기 차입금 정리",
      text: `결산일(${st.year}-12-31)부터 1년 안에 상환할 장기차입금 ${wonT(moved)}이 결산 재무상태표에서 유동부채(유동성장기부채)로 옮겨집니다.\n${loans.filter((l) => Math.min(l.within, l.long) > 0).map((l) => `${l.name} ${wonT(Math.min(l.within, l.long))}(${l.status})`).join("\n")}\n연장·대환을 결산 전에 확정해 두면 유동비율 하락을 피할 수 있습니다.`,
      effect: before !== null && after !== null ? `유동비율 ${pctPt(before)} → ${pctPt(after)}(옮기기 전 → 후)` : "" });
  } else if (loans.some((l) => l.status === "만기 모름" && l.long > 0)) {
    const x = loans.filter((l) => l.status === "만기 모름" && l.long > 0).reduce((n, l) => n + l.long, 0);
    todos.push({ title: "차입금 만기일 확인", text: `만기일을 모르는 장기차입금 ${wonT(x)}이 있습니다. 만기일을 알아야 결산 때 유동부채로 옮겨지는지 계산할 수 있습니다. 대출 약정서의 만기일을 자금 화면의 차입금 표에 넣으세요.`, effect: "" });
  }
  if (st.officerLoan > 0) todos.push({ title: "대표 가지급금 정리",
    text: `가지급금 ${wonT(st.officerLoan)}이 결산일에 남으면 평가에서 감점되고, 인정이자를 계산해 세금이 붙습니다. 결산 전에 회수하세요.`, effect: "" });
  const suspense = balOf(st, "suspense");
  if (suspense > 0) todos.push({ title: "대표 가수금 정리",
    text: `장부에 남은 가수금 ${wonT(suspense)}은 부채로 잡혀 부채비율을 높입니다. 상환하거나 자본금으로 전환(출자전환)할지 세무사와 정하세요.`,
    effect: st.equity > 0 ? `출자전환하면 부채비율 ${pct(st.totalLiab / st.equity)} → ${pct((st.totalLiab - suspense) / (st.equity + suspense))}` : "" });
  const cr = raw.current.v, shortBorrow = balOf(st, "shortLoan"), clAdj = st.currentLiab + moved;
  if (cr !== null && cr < 120 && shortBorrow > 0) {
    if (cr >= 100) {
      const x = Math.ceil((1.2 * clAdj - st.currentAssets) / 0.2);
      if (x <= shortBorrow && x <= st.currentAssets) todos.push({ title: "단기차입금 상환", text: `단기차입금 ${wonT(x)}을 결산 전에 상환하면 유동자산과 유동부채가 함께 줄어 유동비율이 올라갑니다(현금이 그만큼 있을 때).`, effect: `유동비율 ${pctPt(cr)} → 120.0%` });
    } else {
      const x = Math.ceil(clAdj - st.currentAssets / 1.2);
      if (x <= shortBorrow) todos.push({ title: "단기차입금을 장기로 대환", text: `단기차입금 ${wonT(x)}을 만기 1년 넘는 장기차입금으로 대환하면 유동부채가 줄어듭니다.`, effect: `유동비율 ${pctPt(cr)} → 120.0%` });
    }
  }
  for (const [k, word] of [["delinq", "금융 연체"], ["tax", "세금·4대보험 체납"]] as const) if (input.nonfin[k]?.trim() === "있음") todos.push({ title: `${word} 해소`,
    text: `${word}이 있으면 재무 점수와 상관없이 등급을 ${CAP} 위로 보지 않습니다. 평가 전에 해소하고 완납 증명을 준비하세요.`, effect: "" });
  const debt = raw.debt.v;
  if (debt !== null && debt > 200) {
    const need = Math.ceil(st.totalLiab / 2 - st.equity);
    todos.push({ title: "부채비율 낮추기",
      text: `부채비율 ${pctPt(debt)}로 기준 200%를 넘습니다. 올해 이익을 배당하지 않고 유보하면 자본이 그만큼 늘어 비율이 낮아집니다. 결산 전에 상환할 수 있는 미지급금·차입금을 먼저 상환하면 부채와 자산이 함께 줄어 비율이 더 낮아집니다.`,
      effect: need > 0 ? `200%까지 낮추려면 자본이 ${wonT(need)} 더 필요(증자·가수금 출자전환 등). 배당하면 그만큼 비율이 다시 올라감` : "" });
  }
  const miss = nonfin.filter((x) => x.level === "모름" && x.src === "답").map((x) => x.name);
  if (miss.length) todos.push({ title: `비재무 체크리스트 ${cnt(miss.length)}개 항목 입력`, text: `아직 입력하지 않은 항목: ${miss.join(", ")}. 채우면 등급 범위가 좁아집니다.`, effect: "" });

  // 쉬운 설명(정해진 문장틀에 이 화면의 숫자만 넣는다)
  const range = grade.lo === grade.hi ? grade.hi : `${grade.hi} ~ ${grade.lo}`;
  const unknownCount = ratios.filter((r) => r.level === "모름").length + nonfin.filter((x) => x.level === "모름").length;
  const explain: string[] = [];
  if (last?.grade) {
    const n = NOTCHES.indexOf(last.grade) - NOTCHES.indexOf("BBB-");
    explain.push(`작년(${last.year}년 결산) ${last.agency || "평가사"} 평가는 ${last.grade}입니다. 22개 등급 가운데 ${NOTCHES.indexOf(last.grade) + 1}번째이며, ${n > 0 ? `투자적격(BBB- 이상)보다 ${n}칸 아래` : "투자적격(BBB- 이상) 안"}입니다.`);
    const bad = (["debt", "equity", "borrow", "current"] as const).find((k) => last!.values[k] !== undefined && ["나쁨", "주의"].includes(judge(k, last!.values[k]!)));
    if (bad) {
      const v = last.values[bad]!, now = raw[bad].v, name = FIN.find((f) => f[0] === bad)![2];
      const better = now !== null && (bad === "debt" || bad === "borrow" ? now < v : now > v);
      explain.push(`작년 등급을 가장 낮춘 항목은 ${name} ${say(bad, v)}입니다.${now !== null ? `\n올해는 ${say(bad, now)}로 ${better ? "개선되었습니다" : "악화되었습니다"}.` : ""}`);
    }
  } else if (ly?.grade) explain.push(`작년 등급 「${ly.grade}」은 알아볼 수 없는 글자라 비교하지 않았습니다.`);
  explain.push(`올해 추정 범위는 ${range}입니다${last?.adj ? "(작년 실제 등급에 맞춰 보정)" : ""}.${unknownNote(unknownCount)}`);
  if (worst) explain.push(`올해 가장 걸리는 항목은 ${worst.name} ${worst.text}입니다 — ${worst.plain}.`);

  const notes = [
    "평가사 모형은 공개되지 않아 추정 범위입니다. 실제 등급과 다를 수 있습니다.",
    `미확인 항목은 0으로 채우지 않고 범위의 아래(${UNK.lo}점)·가운데(${UNK.mid}점)·위(${UNK.hi}점)로 반영해 범위를 냈습니다.`,
    "결산 전 숫자라 세무사 확인이 필요한 추정값입니다.",
  ];
  return {
    ratios, nonfin, score, grade, gradeRaw, range, capped, age, last, best, worst, explain, loans, moved, growthSrc,
    currentLiabAdj: clAdj, todos, todo: todos.map((t) => `${t.title} — ${t.text}${t.effect ? ` ${t.effect}` : ""}`),
    questions: nonfin.filter((x) => x.level === "모름" && x.src === "답").map((x) => `${x.name} — ${x.why}`), notes,
  };
}
const iso = toIso;

/** 매출 거래처 집중도 등급(상위 1곳 몫 %): 20 미만 좋음 · 30 미만 보통 · 50 미만 주의 · 그 위 나쁨. 신용평가와 경영 살핌이 이 한 기준을 쓴다. */
export function concLevel(top1Pct: number): "좋음" | "보통" | "주의" | "나쁨" {
  return top1Pct < 20 ? "좋음" : top1Pct < 30 ? "보통" : top1Pct < 50 ? "주의" : "나쁨";
}
