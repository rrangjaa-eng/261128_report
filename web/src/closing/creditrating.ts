// 기업신용평가 미리보기(어림). 평가사(NICE·한국기업데이터·이크레더블 등) 모형은 공개되지 않아 등급은 '추정 범위'로만 낸다.
// 판정 기준은 재무분석에서 널리 쓰는 값. 모르는 값은 0으로 채우지 않고 범위의 아래(30점)·위(80점)로 넣어 점수 범위를 만든다.
// 모든 결과는 세무사 확인 필요 어림값.
import type { Statements } from "./statements";

export type Level = "좋음" | "보통" | "주의" | "나쁨" | "모름";
export type NonfinKey = "age" | "ceo" | "delinq" | "tax" | "suit" | "exp" | "cert" | "audit" | "site";
export interface Ratio { key: string; name: string; value: number | null; level: Level; formula: string; plain: string }
export interface CreditInput {
  /** 작년 같은 기간(1월~기준 달) 매출. 없으면 매출액증가율은 모름. */
  prevYearRevenueSameRange?: number | null;
  nonfin: Partial<Record<NonfinKey, string>>;
  /** 작년에 받은 평가. 비율은 % 값(예: 부채비율 150). */
  lastYear?: { grade?: string; debt?: number; equity?: number; borrow?: number; current?: number };
}

type Area = "안정성" | "수익성" | "성장성" | "활동성";
// (키, 영역, 이름, 계산식, 방향 hi=클수록 좋음, [좋음, 보통, 주의] 경계, 단위, 무슨 뜻)
const FIN: [string, Area, string, string, "hi" | "lo", [number, number, number], string, string][] = [
  ["debt", "안정성", "부채비율", "부채 ÷ 자본", "lo", [100, 200, 400], "%", "빌린 돈(부채)이 내 돈(자본)의 몇 %인지"],
  ["equity", "안정성", "자기자본비율", "자본 ÷ 총자산", "hi", [50, 30, 20], "%", "회사 재산 중 갚지 않아도 되는 내 돈의 비율"],
  ["borrow", "안정성", "차입금의존도", "차입금 ÷ 총자산", "lo", [20, 30, 50], "%", "은행 대출 등 이자 내는 빚에 얼마나 기대는지"],
  ["current", "안정성", "유동비율", "유동자산 ÷ 유동부채", "hi", [200, 120, 100], "%", "1년 안에 갚을 빚을 1년 안에 돈이 될 재산으로 낼 수 있는지"],
  ["opm", "수익성", "매출액영업이익률", "영업이익 ÷ 매출 (올해 누계)", "hi", [10, 5, 0], "%", "본업으로 매출의 몇 %를 남기는지"],
  ["icr", "수익성", "이자보상배율", "영업이익 ÷ 이자비용", "hi", [3, 1.5, 1], "배", "번 돈으로 이자를 몇 번 낼 수 있는지(1배 미만이면 이자도 못 냄)"],
  ["growth", "성장성", "매출액증가율", "올해 매출 ÷ 작년 같은 기간 매출 − 1", "hi", [10, 0, -10], "%", "매출이 작년보다 얼마나 늘었는지"],
  ["turn", "활동성", "총자산회전율", "매출(1년으로 늘림) ÷ 총자산", "hi", [1.5, 1.0, 0.5], "회", "가진 재산으로 매출을 얼마나 일으키는지"],
];
const AREA_W: Record<Area, number> = { 안정성: 30, 수익성: 25, 활동성: 15, 성장성: 10 };
const FIN_W = 70, NONFIN_W = 30;
const PTS: Record<Exclude<Level, "모름">, number> = { 좋음: 100, 보통: 60, 주의: 30, 나쁨: 0 };
const UNK_LO = 30, UNK_HI = 80;

const NOTCHES = ["AAA", "AA+", "AA0", "AA-", "A+", "A0", "A-", "BBB+", "BBB0", "BBB-", "BB+", "BB0", "BB-",
  "B+", "B0", "B-", "CCC+", "CCC0", "CCC-", "CC", "C", "D"];
const CUTS: [number, string][] = [[95, "AA-"], [90, "A+"], [85, "A0"], [80, "A-"], [74, "BBB+"], [68, "BBB0"], [62, "BBB-"], [56, "BB+"],
  [50, "BB0"], [44, "BB-"], [38, "B+"], [32, "B0"], [26, "B-"], [0, "CCC+"]];
const CAP = "B+"; // 연체·체납이 있으면 이 등급보다 높게 보지 않는다

const NONFIN: [NonfinKey, string, string][] = [
  ["age", "업력(설립 뒤 햇수)", "짧으면 쌓인 실적이 적어 불리"],
  ["ceo", "대표 개인 신용점수(900 이상 / 800~899 / 800 미만)", "작은 회사는 대표 개인 신용이 크게 반영됨"],
  ["delinq", "최근 1년 금융 연체(회사·대표, 없음/있음)", "있으면 등급이 크게 깎임"],
  ["tax", "국세·지방세·4대보험 체납(없음/있음)", "체납은 바로 감점"],
  ["suit", "소송·압류·가압류(없음/있음)", "갑자기 돈이 나갈 위험"],
  ["exp", "대표 동종업계 경력(년)", "업력이 짧은 회사는 대표 경력을 크게 봄"],
  ["cert", "인증(벤처·이노비즈·메인비즈 등, 없으면 '없음')", "가점 요소"],
  ["audit", "결산 방식(세무사 결산 / 외부감사)", "제출 자료를 얼마나 믿을 수 있는지"],
  ["site", "사업장(임차 / 자가)", "자가면 안정성 가점"],
];

const years = (v: number) => (v >= 10 ? "좋음" : v >= 5 ? "보통" : v >= 3 ? "주의" : "나쁨") as Level;
const num = (s: string | undefined) => {
  const t = (s ?? "").replace(/[,년점\s]/g, "");
  return t !== "" && Number.isFinite(Number(t)) ? Number(t) : null;
};

function nonfinLevel(key: NonfinKey, raw: string | undefined): Level {
  const v = (raw ?? "").trim();
  if (!v) return "모름";
  switch (key) {
    case "age": case "exp": { const n = num(v); return n === null ? "모름" : years(n); }
    case "ceo": {
      if (v === "900 이상") return "좋음";
      if (v === "800~899") return "보통";
      if (v === "800 미만") return "나쁨";
      const n = num(v);
      return n === null ? "모름" : n >= 900 ? "좋음" : n >= 800 ? "보통" : "나쁨";
    }
    case "delinq": case "tax": case "suit": return v === "없음" ? "좋음" : v === "있음" ? "나쁨" : "모름";
    case "cert": return v === "없음" || v === "아니오" ? "보통" : "좋음";
    case "audit": return v === "외부감사" ? "좋음" : v === "세무사 결산" ? "보통" : "모름";
    case "site": return v === "자가" ? "좋음" : v === "임차" ? "보통" : "모름";
  }
}

function judge(dir: "hi" | "lo", [g, o, w]: [number, number, number], v: number): Level {
  if (dir === "hi") return v >= g ? "좋음" : v >= o ? "보통" : v >= w ? "주의" : "나쁨";
  return v <= g ? "좋음" : v <= o ? "보통" : v <= w ? "주의" : "나쁨";
}

const gradeOf = (score: number) => CUTS.find(([c]) => score >= c)![1];
const shift = (g: string, n: number) => NOTCHES[Math.max(0, Math.min(NOTCHES.length - 1, NOTCHES.indexOf(g) - n))]!;
const notCapped = (g: string) => (NOTCHES.indexOf(g) < NOTCHES.indexOf(CAP) ? CAP : g);
/** "BBB" → "BBB0"처럼 등급 글자를 맞춘다. 모르는 글자면 null. */
function normGrade(s: string | undefined): string | null {
  const g = (s ?? "").trim().toUpperCase();
  if (!g) return null;
  if (NOTCHES.includes(g)) return g;
  return NOTCHES.includes(g + "0") ? g + "0" : null;
}

const won = (v: number) => `${Math.round(v).toLocaleString()}원`;
const p1 = (v: number) => `${Math.round(v * 10) / 10}%`;
const balOf = (st: Statements, prefix: string, word: string) =>
  [...st.balances].filter(([c, x]) => c.startsWith(prefix) || x.name.includes(word)).reduce((n, [, x]) => n + x.balance, 0);

export function creditPreview(st: Statements, input: CreditInput) {
  const annualRevenue = st.months > 0 ? (st.revenue * 12) / st.months : st.revenue;
  const prev = input.prevYearRevenueSameRange;
  const raw: Record<string, { v: number | null; fixed?: Level }> = {
    debt: st.equity > 0 ? { v: (st.totalLiab / st.equity) * 100 } : { v: null, fixed: st.totalLiab > 0 || st.equity < 0 ? "나쁨" : undefined },
    equity: st.totalAssets > 0 ? { v: (st.equity / st.totalAssets) * 100 } : { v: null },
    borrow: st.totalAssets > 0 ? { v: (st.borrowings / st.totalAssets) * 100 } : { v: null },
    current: st.currentLiab > 0 ? { v: (st.currentAssets / st.currentLiab) * 100 } : { v: null, fixed: st.currentAssets > 0 ? "좋음" : undefined },
    opm: st.revenue > 0 ? { v: (st.operating / st.revenue) * 100 } : { v: null },
    icr: st.interest > 0 ? { v: st.operating / st.interest } : { v: null, fixed: "좋음" },
    growth: prev && prev > 0 ? { v: (st.revenue / prev - 1) * 100 } : { v: null },
    turn: st.totalAssets > 0 ? { v: annualRevenue / st.totalAssets } : { v: null },
  };
  const ratios: (Ratio & { area: Area })[] = FIN.map(([key, area, name, formula, dir, cuts, , plain]) => {
    const r = raw[key]!;
    const level: Level = r.v === null ? r.fixed ?? "모름" : judge(dir, cuts, r.v);
    let note = plain;
    if (key === "icr" && r.v === null) note += " — 이자비용이 없어 좋음으로 봄";
    if (key === "debt" && st.equity <= 0) note += " — 자본이 0 이하(자본잠식)라 나쁨";
    if (key === "growth" && r.v === null) note += " — 작년 같은 기간 매출을 넣으면 계산됨";
    return { key, name, value: r.v, level, formula, plain: note, area };
  });

  const nonfin = NONFIN.map(([key, name, why]) => ({ key, name, why, level: nonfinLevel(key, input.nonfin[key]) }));
  const pts = (lv: Level, unk: number) => (lv === "모름" ? unk : PTS[lv]);
  const scoreAt = (unk: number) => {
    let tot = 0, w = 0;
    for (const area of Object.keys(AREA_W) as Area[]) {
      const vals = ratios.filter((r) => r.area === area).map((r) => pts(r.level, unk));
      if (!vals.length) continue;
      tot += AREA_W[area] * (vals.reduce((a, b) => a + b, 0) / vals.length);
      w += AREA_W[area];
    }
    const fin = w ? tot / w : unk;
    const non = nonfin.reduce((n, x) => n + pts(x.level, unk), 0) / nonfin.length;
    return (FIN_W * fin + NONFIN_W * non) / 100;
  };
  const score = { lo: scoreAt(UNK_LO), hi: scoreAt(UNK_HI) };
  let lo = gradeOf(score.lo), hi = gradeOf(score.hi);
  const age = num(input.nonfin.age);
  if (age !== null && age < 3) lo = shift(lo, -1); // 업력 3년 미만: 아래쪽을 한 칸 더(보수적으로)
  const capped = input.nonfin.delinq?.trim() === "있음" || input.nonfin.tax?.trim() === "있음";
  if (capped) { lo = notCapped(lo); hi = notCapped(hi); }

  // 작년 비교
  const ly = input.lastYear;
  const parts: string[] = [];
  const lg = normGrade(ly?.grade);
  if (lg) {
    const iL = NOTCHES.indexOf(lg), iHi = NOTCHES.indexOf(hi), iLo = NOTCHES.indexOf(lo);
    if (iL < iHi) parts.push(`작년 실제 등급 ${lg}는 올해 추정 범위(${hi} ~ ${lo})보다 ${iHi - iL}칸 높습니다 — 평가사가 이 계산보다 좋게 봤거나 올해 숫자가 나빠졌을 수 있습니다.`);
    else if (iL > iLo) parts.push(`작년 실제 등급 ${lg}보다 올해 추정 범위(${hi} ~ ${lo})가 ${iL - iLo}칸 높습니다 — 올해 숫자가 좋아졌을 수 있습니다.`);
    else parts.push(`작년 실제 등급 ${lg}는 올해 추정 범위(${hi} ~ ${lo}) 안에 있습니다.`);
  } else if (ly?.grade) parts.push(`작년 등급 '${ly.grade}'은 알아볼 수 없는 글자라 비교하지 않았습니다.`);
  for (const k of ["debt", "equity", "borrow", "current"] as const) {
    const before = ly?.[k], r = ratios.find((x) => x.key === k)!;
    if (before === undefined || r.value === null) continue;
    parts.push(`${r.name} 작년 ${p1(before)} → 올해 ${p1(r.value)}`);
  }
  const vsLastYear = parts.length ? parts.join(" · ") : null;

  // 결산 전 할 일(규칙에 해당할 때만, 숫자 근거와 함께)
  const todo: string[] = [];
  if (st.officerLoan > 0) {
    todo.push(`대표 가지급금 ${won(st.officerLoan)}을 결산 전에 정리하세요 — 대표에게 빌려준 돈으로 남으면 평가에서 감점되고, 이자를 계산해 세금이 붙습니다.`);
  }
  const suspense = balOf(st, "257", "가수금");
  if (suspense > 0 && st.equity > 0) {
    const after = ((st.totalLiab - suspense) / (st.equity + suspense)) * 100;
    todo.push(`대표 가수금 ${won(suspense)}을 갚거나 자본금으로 바꾸는 것(출자전환)을 세무사와 정하세요 — 자본금으로 바꾸면 부채비율 ${p1((st.totalLiab / st.equity) * 100)} → ${p1(after)}.`);
  }
  const cr = raw.current!.v;
  const shortBorrow = balOf(st, "260", "단기차입금");
  if (cr !== null && cr < 120 && shortBorrow > 0) {
    if (cr >= 100) {
      const x = Math.ceil((1.2 * st.currentLiab - st.currentAssets) / 0.2);
      if (x <= shortBorrow && x <= st.currentAssets) {
        todo.push(`단기차입금 ${won(x)}을 결산 전에 갚으세요 — 유동비율 ${p1(cr)} → 120%(현금이 그만큼 있을 때).`);
      }
    } else {
      const x = Math.ceil(st.currentLiab - st.currentAssets / 1.2);
      if (x <= shortBorrow) todo.push(`단기차입금 ${won(x)}을 1년 넘는 장기 대출로 바꾸세요(대환) — 유동비율 ${p1(cr)} → 120%.`);
    }
  }
  const debt = raw.debt!.v;
  if (debt !== null && debt > 200) {
    const need = Math.ceil(st.totalLiab / 2 - st.equity);
    todo.push(`부채비율 ${p1(debt)}로 기준 200%를 넘습니다 — 200%까지 낮추려면 자본이 ${won(need)} 더 필요합니다(이익을 배당하지 않고 남기기, 증자 등).`);
  }
  if (input.nonfin.delinq?.trim() === "있음") todo.push(`금융 연체를 평가 전에 해소하세요 — 연체가 있으면 다른 숫자와 상관없이 ${CAP} 위로 못 받습니다.`);
  if (input.nonfin.tax?.trim() === "있음") todo.push(`세금·4대보험 체납을 평가 전에 완납하세요 — 체납이 있으면 ${CAP} 위로 못 받습니다. 완납 증명을 준비하세요.`);
  const questions = nonfin.filter((x) => x.level === "모름").map((x) => `${x.name} — ${x.why}`);
  if (questions.length) todo.push(`비재무 체크리스트 ${questions.length}칸을 채우세요 — 채우면 등급 범위가 좁아집니다.`);

  const notes = [
    "평가사 모형은 공개되지 않아 추정 범위입니다. 실제 등급과 다를 수 있습니다.",
    "모르는 칸은 0으로 채우지 않고 나쁜 쪽(30점)·좋은 쪽(80점)으로 넣어 범위를 냈습니다.",
    "결산 전 숫자라 세무사 확인이 필요한 어림값입니다.",
  ];
  return {
    ratios: ratios.map(({ area: _area, ...r }) => r),
    score, grade: { lo, hi }, capped, vsLastYear, todo, questions, notes,
  };
}
