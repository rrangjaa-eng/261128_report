// 연도별 세법 기준표. 값마다 상태와 근거 조문이 있다. 모든 결과는 "세무사 확인 필요" 어림값이다.
// 상태: '자료확인' = 공개 자료로 확인한 값(세무사 확인 전), '확인 필요' = 그해 값이 없거나 개정 여부를 못 정함.
// 그해 값이 없으면 가장 가까운 앞 해 값을 쓰되 '확인 필요'로 바꾼다. 조문이 바뀌었는지는 lawcheck.ts 로 본다.
import type { ArticleRef } from "./lawcheck";
import { toIso } from "../calc/util";
import { dueOn } from "../calc/bizday";
import { parseLooseAmount, pctT, wonT } from "../calc/money";

export type RuleStatus = "세무사 확인" | "자료확인" | "확인 필요";
/** 「확인 필요」 까닭(글자가 아니라 이 칸으로 센다 — 땜빵 조사 묶음 5: 화면이 「조문이 바뀜」을 찾는데 글은 「조문이 변경」이라 세지 못했다). */
export type RuleCause = "앞 해 값" | "조문 바뀜" | "조문에 안 보임" | "대조 안 함";
export interface Rule<T = unknown> { value: T; status: RuleStatus; ref: ArticleRef; note: string; cause: RuleCause | null }
type Bracket = [upTo: number, rate: number];

/** inText: false = 값이 조문 글에 그대로 적혀 있지 않은 것(어림 비율·표) → 조문 속 숫자 대조를 하지 않는다. */
interface Def { ref: ArticleRef; label: string; years: Record<number, [unknown, string?]>; inText?: boolean;
  /** 한 조문에 비율이 여럿일 때 이 값이 바로 뒤에 적히는 말. 있으면 그 말 뒤 첫 비율하고만 견준다(다른 항목의 같은 숫자로 확인됐다고 하지 않게). */ after?: string }
const INF = Number.POSITIVE_INFINITY;

/** 2027년 값의 근거: 2026-12-22 공포, 2027-01-01 시행 법률 원문(국가법령정보센터)과 하나씩 대조했다. 시행령·시행규칙 값은 새해 개정 뒤 넣는다. */
const CORP27 = "개정 없음 확인(법인세법 제22148호, 2026-12-22 공포)";
const INCOME27 = "개정 없음 확인(소득세법 제22151호, 2026-12-22 공포)";
const SPECIAL27 = "비율 개정 없음 확인(조세특례제한법 제22152호, 2026-12-22 공포)";

const DEFS = {
  법인세율: { label: "법인세율 구간", ref: { law: "법인세법", jo: 55 }, years: {
    2025: [[[2e8, 0.09], [200e8, 0.19], [3000e8, 0.21], [INF, 0.24]] as Bracket[]],
    2026: [[[2e8, 0.10], [200e8, 0.20], [3000e8, 0.22], [INF, 0.25]] as Bracket[], "2026년 시작 사업연도부터 구간마다 1%p 인상"],
    2027: [[[2e8, 0.10], [200e8, 0.20], [3000e8, 0.22], [INF, 0.25]] as Bracket[], CORP27],
  } },
  최저한세율: { label: "중소기업 최저한세율", ref: { law: "조세특례제한법", jo: 132 }, years: { 2025: [0.07], 2027: [0.07, SPECIAL27] } },
  최저한세율_일반: { label: "일반 기업 최저한세율 구간", ref: { law: "조세특례제한법", jo: 132 }, years: {
    2025: [[[100e8, 0.10], [1000e8, 0.12], [INF, 0.17]] as Bracket[]], 2027: [[[100e8, 0.10], [1000e8, 0.12], [INF, 0.17]] as Bracket[], SPECIAL27] } },
  대손충당금률: { label: "대손충당금 한도율(채권 잔액 대비)", ref: { law: "법인세법 시행령", jo: 61 }, years: { 2025: [0.01, "실제 대손실적률이 더 높으면 그 비율"] } },
  접대비기본한도_중소: { label: "중소기업 기업업무추진비 기본 한도(연)", ref: { law: "법인세법", jo: 25 }, years: { 2025: [36_000_000], 2027: [36_000_000, CORP27] } },
  접대비기본한도_일반: { label: "일반 기업 기업업무추진비 기본 한도(연)", ref: { law: "법인세법", jo: 25 }, years: { 2025: [12_000_000], 2027: [12_000_000, CORP27] } },
  접대비수입비율: { label: "기업업무추진비 수입금액 한도율", ref: { law: "법인세법", jo: 25 }, years: {
    2025: [[[100e8, 0.003], [500e8, 0.002], [INF, 0.0003]] as Bracket[]], 2027: [[[100e8, 0.003], [500e8, 0.002], [INF, 0.0003]] as Bracket[], CORP27] } },
  // 2027-01-01 앞에 산 차는 뒤 해에도 800만 원(법률 제22148호 부칙 7조). 새 조문에는 이 금액이 없으므로 조문 숫자와 대조하지 않는다.
  승용차감가상각한도: { label: "업무용 승용차 감가상각비 한도(1대 연, 2026년까지 산 차)", ref: { law: "법인세법", jo: 27, sub: 2 }, inText: false, years: {
    2025: [8_000_000], 2026: [8_000_000], 2027: [8_000_000, "2027-01-01 앞에 산 차는 종전 한도(법인세법 제22148호 부칙 7조)"] } },
  승용차감가상각한도_새차: { label: "업무용 승용차 감가상각비 한도(1대 연, 2027년부터 산 차)", ref: { law: "법인세법", jo: 27, sub: 2 }, inText: false, years: {
    2025: [7_000_000, "2027년부터 산 차에만 씀"], 2026: [7_000_000, "2027년부터 산 차에만 씀"], 2027: [7_000_000, "법인세법 제22148호. 전기·수소차는 10,000,000원"] } },
  승용차비용한도_기록없음: { label: "운행기록부 없을 때 업무용 승용차 비용 한도(1대 연)", ref: { law: "법인세법", jo: 27, sub: 2 }, years: { 2025: [15_000_000, "시행령 50조의2"] } },
  이월결손금공제율_일반: { label: "일반 기업 이월결손금 공제 한도(소득 대비, 중소기업은 100%)", ref: { law: "법인세법", jo: 13 }, years: { 2025: [0.8], 2027: [0.8, CORP27] } },
  농어촌특별세율: { label: "농어촌특별세율(감면·공제 받은 법인세 대비)", ref: { law: "농어촌특별세법", jo: 5 }, years: { 2025: [0.2] } },
  인정이자율: { label: "가지급금 인정이자율(당좌대출이자율)", ref: { law: "법인세법 시행규칙", jo: 43 }, years: { 2025: [0.046] } },
  지방소득세비율: { label: "법인지방소득세(법인세의 비율, 추정)", ref: { law: "지방세법", jo: 103, sub: 20 }, inText: false, years: { 2025: [0.1] } },
  개인지방소득세비율: { label: "개인지방소득세(소득세의 비율)", ref: { law: "지방세법", jo: 92 }, inText: false, years: { 2025: [0.1, "92조 세율 구간 = 소득세율의 10분의 1, 원천징수분도 소득세의 10%(103조의13)"] } },
  금융소득기준: { label: "금융소득 종합과세 기준(1인 연)", ref: { law: "소득세법", jo: 14 }, years: { 2025: [20_000_000], 2027: [20_000_000, INCOME27] } },
  배당원천세율: { label: "배당 원천징수 소득세율(지방세 별도)", ref: { law: "소득세법", jo: 129 }, after: "그 밖의 배당소득에 대해서는", years: { 2025: [0.14], 2027: [0.14, INCOME27] } },
  배당가산율: { label: "배당 가산율(Gross-up)", ref: { law: "소득세법", jo: 17 }, after: "총수입금액에 그 배당소득의", years: { 2025: [0.10], 2026: [0.10], 2027: [0.11, "2027-01-01 뒤 지급받는 배당부터 10% → 11%(소득세법 제21221호, 2025-12-23 공포)"] } },
  소득세율: { label: "종합소득세율 구간", ref: { law: "소득세법", jo: 55 }, years: {
    2025: [[[14e6, 0.06], [50e6, 0.15], [88e6, 0.24], [150e6, 0.35], [300e6, 0.38], [500e6, 0.40], [1000e6, 0.42], [INF, 0.45]] as Bracket[]],
    2027: [[[14e6, 0.06], [50e6, 0.15], [88e6, 0.24], [150e6, 0.35], [300e6, 0.38], [500e6, 0.40], [1000e6, 0.42], [INF, 0.45]] as Bracket[], INCOME27] } },
  근로소득공제: { label: "근로소득공제 표", ref: { law: "소득세법", jo: 47 }, years: { 2026: [true], 2027: [true, INCOME27] } },
  근로소득세액공제: { label: "근로소득세액공제 표", ref: { law: "소득세법", jo: 59 }, years: { 2026: [true], 2027: [true, INCOME27] } },
  기본공제: { label: "본인 기본공제(1인 연)", ref: { law: "소득세법", jo: 50 }, years: { 2026: [1_500_000], 2027: [1_500_000, INCOME27] } },
  건강보험료율: { label: "건강보험료율(회사·본인 합, 보수 대비)", ref: { law: "국민건강보험법 시행령", jo: 44 }, years: { 2025: [0.0709], 2026: [0.0719], 2027: [0.0719, "2026년과 같음(2026-09-08 건강보험정책심의위원회 의결, 보도자료로 확인)"] } },
  장기요양보험료비율: { label: "장기요양보험료(건강보험료 대비)", ref: { law: "노인장기요양보험법 시행령", jo: 4 }, years: { 2025: [0.1295], 2026: [0.1314], 2027: [0.139, "소득 대비 0.9994%(노인장기요양보험법 시행령 개정, 2026-12-22 국무회의 의결, 보도자료로 확인)"] } },
  보수외소득기준: { label: "직장가입자 보수 외 소득 기준(초과분에 건강보험료)", ref: { law: "국민건강보험법 시행령", jo: 41 }, years: { 2025: [20_000_000] } },
  통합고용공제액: { label: "통합고용 세액공제 1명당 금액 표", ref: { law: "조세특례제한법", jo: 29, sub: 8 }, inText: false, years: {
    2025: [true, "중소기업 수도권 8,500,000원·청년 등 14,500,000원, 수도권 밖 9,500,000원·15,500,000원(3년 같은 금액)"],
    2026: [true, "2026년부터 늘어난 인원은 1·2·3년차 금액이 다름(수도권 4,000,000·9,000,000·10,000,000원, 청년 등 7,000,000·16,000,000·17,000,000원 / 수도권 밖 7,000,000·12,000,000·13,000,000원, 청년 등 10,000,000·19,000,000·20,000,000원). 이 금액이 조문(시행령·시행규칙 포함)에 있는지는 「지금 전부 확인」 때 이 표에서 직접 대조합니다"],
  } },
  이익준비금비율: { label: "이익준비금(현금배당의 비율, 자본금 1/2까지)", ref: { law: "상법", jo: 458 }, years: { 2025: [0.1] } },
  사업소득원천세율: { label: "사업소득 원천징수 소득세율(지방세 별도)", ref: { law: "소득세법", jo: 129 }, after: "원천징수대상 사업소득에 대해서는", years: { 2025: [0.03], 2026: [0.03], 2027: [0.02, "2027-01-01 지급분부터 3% → 2%(소득세법 제22151호). 보험모집인·방문판매원·의료보건 용역 등은 3% 그대로"] } },
  기타소득원천세율: { label: "기타소득 원천징수 소득세율(지방세 별도)", ref: { law: "소득세법", jo: 129 }, after: "그 밖의 기타소득에 대해서는", years: { 2025: [0.2], 2026: [0.2], 2027: [0.2, INCOME27] } },
  기타소득필요경비율: { label: "기타소득 필요경비 비율(일시적 강연료·원고료 등, 지급액 대비)", ref: { law: "소득세법 시행령", jo: 87 }, years: { 2025: [0.6], 2026: [0.6] } },
  중소기업매출상한: { label: "중소기업 매출 기준 가장 높은 업종 기준(평균매출, 이 금액 이상이면 어느 업종이든 아님)", ref: { law: "조세특례제한법 시행령", jo: 2 }, inText: false, years: {
    2025: [1500e8, "중소기업기본법 시행령 별표1"], 2026: [1500e8, "중소기업기본법 시행령 별표1 · 상향 개정안 입법예고(2026-10)"] } },
  중소기업매출하한: { label: "중소기업 매출 기준 가장 낮은 업종 기준(평균매출, 이 금액 미만이면 어느 업종이든 맞음)", ref: { law: "조세특례제한법 시행령", jo: 2 }, inText: false, years: {
    2025: [400e8, "중소기업기본법 시행령 별표1"], 2026: [400e8, "중소기업기본법 시행령 별표1 · 상향 개정안 입법예고(2026-10)"] } },
  중간예납최소: { label: "중소기업이 법인세 중간예납을 안 내는 금액(이 금액 미만)", ref: { law: "법인세법", jo: 63 }, years: { 2025: [500_000], 2027: [500_000, CORP27] } },
} satisfies Record<string, Def>;

/** 기준표를 마지막으로 살펴본 해. 해마다 1월에 값을 살펴 이 숫자를 올린다. */
export const LATEST = 2026;

export type RuleKey = keyof typeof DEFS;
export const RULE_KEYS = Object.keys(DEFS) as RuleKey[];
export const ruleLabel = (k: RuleKey) => DEFS[k].label;

export const ruleRef = (k: RuleKey): ArticleRef => DEFS[k].ref;
/** 이 값이 바로 뒤에 적히는 말(한 조문에 비율이 여럿인 값만). */
export const ruleAfter = (k: RuleKey): string | undefined => (DEFS[k] as Def).after;
export const ruleInText = (k: RuleKey) => (DEFS[k] as Def).inText !== false;

/** 화면 「세법 기준」에서 확인한 값. by: 누구에게 확인했나(세무사 / 조문·고시 같은 자료). at: 확인한 날 YYYYMMDD. */
export interface Confirmed { value: unknown; by: "세무사" | "자료"; src: string; who: string; effective: string; at: string; memo?: string }
/** 해 → 열쇠 → 확인한 값. 감면·공제 후보 확인은 열쇠 「credit:<후보 id>」(값 true). 저장소(closing-rules)에 그대로 둔다. 구간의 「그 위」(무한대)는 null 로 저장된다. */
export type Confirms = Record<string, Record<string, Confirmed>>;
/** 조문 확인(lawwatch.ts)이 알린 것: 조문이 바뀌었거나 지금 값이 조문에 안 보임.
 *  changed: 그 조문 글이 바뀐 날. 한 번 확인한 값은 그 뒤에 조문 글이 바뀌었을 때만 다시 「확인 필요」가 된다(사용자 2026-12-04). */
export type Flags = Record<string, { year: number; since: string; why: string; cause: RuleCause; changed?: string }>;

/** 결산 해로 받은 최신 조문(시행령·시행규칙 포함)에 지금 값이 그대로 있는 것(lawwatch.ts proofsOf). */
export type Proofs = Record<string, { year: number; where: string; effective: string; at: string }>;

let confirms: Confirms = {};
/** 해 → 열쇠 → 알림·조문 확인. 1~5월엔 작년·올해를 함께 결산하므로 해마다 따로 둔다(연도 넘어갈 때 점검 17). */
let flags: Record<string, Flags> = {};
let proofs: Record<string, Proofs> = {};
const byYear = <T extends { year: number }>(xs: Record<string, T>[]) => {
  const out: Record<string, Record<string, T>> = {};
  for (const x of xs) for (const [k, v] of Object.entries(x)) (out[String(v.year)] ??= {})[k] = v;
  return out;
};
/** 저장해 둔 확인 값·조문 알림·조문 확인을 계산에 쓴다(결산 칸이 그리기 전에 부른다). 알림·조문 확인은 해마다 하나씩 넘겨도 된다. */
let stateText = "[{},{},{}]";
export function setRuleState(c?: Confirms | null, f?: Flags | Flags[] | null, p?: Proofs | Proofs[] | null) {
  confirms = c ?? {}; flags = byYear(Array.isArray(f) ? f : f ? [f] : []); proofs = byYear(Array.isArray(p) ? p : p ? [p] : []);
  stateText = JSON.stringify([confirms, flags, proofs]);
}
/** 지금 쓰는 확인 값·조문 알림·조문 확인(글). 결산 계산을 함께 쓸지 견줄 때 쓴다(closing/build.ts). */
export const ruleStateText = () => stateText;
/** 화면에서 확인해 저장한 것(감면·공제 후보는 「credit:<id>」). */
export const confirmedOf = (year: number, key: string): Confirmed | undefined => {
  const y = confirms[String(year)], other = LINKED[key];
  return y?.[key] ?? (other ? y?.[other] : undefined);
};
/** 그 항목에서 바로 확인해 저장했는가(짝을 이룬 항목의 확인은 빼고). 표 금액의 확인은 적용기한까지 확인한 것이 아니다. */
export const confirmedHere = (year: number, key: string) => !!confirms[String(year)]?.[key];
/** 같은 숫자를 쓰는 기준 표와 감면·공제 후보: 한쪽을 확인하면 다른 쪽도 확인된 것(사용자 2026-12-02). */
const LINKED: Record<string, string> = { 통합고용공제액: "credit:employment", "credit:employment": "통합고용공제액" };
/** 감면·공제 후보 id 가 기준 표와 같은 값이면 그 열쇠(「세법 기준」에서는 표 한 줄로만 보인다). */
export const linkedRule = (creditId: string): RuleKey | undefined => LINKED[`credit:${creditId}`] as RuleKey | undefined;
/** 확인 근거 한 줄: 「세무사 확인 · 2026-12-02 · ○○세무회계(홍길동) · 메모」. */
export const confirmText = (c: Confirmed) =>
  `${c.by === "세무사" ? "세무사 확인" : "자료로 확인"} · ${iso(c.at)} · ${c.src}(${c.who})${c.effective ? ` · 시행 ${c.effective}` : ""}${c.memo ? ` · 메모: ${c.memo}` : ""}`;

const revive = (v: unknown): unknown =>
  Array.isArray(v) ? v.map((b) => (Array.isArray(b) ? [b[0] === null ? INF : b[0], b[1]] : b)) : v;

/** 세법 값을 쓸 해: 그해 것, 없으면 가장 가까운 앞 해, 그보다 앞이면 가장 이른 해. 기준표·배당 표가 모두 이것을 쓴다. */
export function lawYear(years: readonly number[], year: number): number {
  const ys = [...years].sort((a, b) => b - a);
  return ys.find((v) => v <= year) ?? ys[ys.length - 1]!;
}

/** 코드에 적어 둔 값(확인 값·알림을 보지 않음). */
export function baseRule<T = unknown>(key: RuleKey, year: number): Rule<T> {
  const d: Def = DEFS[key];
  const y = lawYear(Object.keys(d.years).map(Number), year);
  const [value, note = ""] = d.years[y]!;
  // 그해 값을 따로 살펴 넣지 않았으면(앞 해 값을 빌려 쓰면) 개정 여부를 모름 → 확인 필요.
  const status: RuleStatus = y === year ? "자료확인" : "확인 필요";
  const why = y === year ? note : `${y}년 값 — ${year}년 개정 확인 필요${note ? ` · ${note}` : ""}`;
  return { value: value as T, status, ref: d.ref, note: why, cause: y === year ? null : "앞 해 값" };
}

const iso = (d: string) => (/^\d{8}$/.test(d) ? toIso(d) : d);

/** 계산에 쓰는 값: 화면에서 확인한 값이 있으면 그것, 없으면 코드 값.
 *  확인한 값은 그 뒤에 조문 글이 바뀌었을 때만 「확인 필요」로 돌아간다. 글은 그대로인데 대조 방식이 늘어 새로 「안 보임」이 나와도 확인은 유지. */
export function rule<T = unknown>(key: RuleKey, year: number): Rule<T> {
  let r = baseRule<T>(key, year);
  const c = confirmedOf(year, key);
  const p = proofs[String(year)]?.[key];
  if (c) r = { value: revive(c.value) as T, status: c.by === "세무사" ? "세무사 확인" : "자료확인", ref: r.ref, note: confirmText(c), cause: null };
  // 코드에 그해 값이 없어 앞 해 값을 빌려 써도, 그해로 받은 최신 조문에 같은 값이 있으면 그해 값으로 확인된 것이다.
  else if (p && p.year === year) r = { ...r, status: "자료확인", cause: null,
    note: `${year}년 값 — ${iso(p.at)}에 받은 최신 조문(${p.where}, 시행 ${iso(p.effective)})에 같은 값이 있음${r.status === "확인 필요" ? "" : r.note ? ` · ${r.note}` : ""}` };
  const f = flags[String(year)]?.[key];
  if (f && f.year === year && !(c && c.at >= (f.changed ?? ""))) r = { ...r, status: "확인 필요", cause: f.cause, note: f.since ? `${f.why} (${iso(f.since)} 조문 확인)` : f.why };
  return r;
}

export type RuleKind = "원" | "비율" | "구간" | "표";
/** 값의 모양: 표(코드에 든 계산표, 값은 true) · 구간(누진) · 원 · 비율. */
export function ruleKind(key: RuleKey): RuleKind {
  const v = baseRule(key, LATEST).value;
  if (v === true) return "표";
  if (Array.isArray(v)) return "구간";
  return typeof v === "number" && v >= 1000 ? "원" : "비율";
}
/** 값을 화면 글로. 구간은 "200,000,000원까지 10% / 그 위 25%". */
export function showRule(key: RuleKey, value: unknown): string {
  const k = ruleKind(key);
  if (k === "표") return "계산표(코드)";
  if (k === "원") return `${wonT(Number(value))}`;
  if (k === "비율") return pctT(Number(value), 4);
  return (value as Bracket[]).map(([hi, rate]) => `${Number.isFinite(hi) ? `${wonT(hi)}까지` : "그 위"} ${pctT(rate, 4)}`).join(" / ");
}
/** 화면 글을 값으로. 못 읽으면 null. */
export function parseRule(key: RuleKey, text: string): unknown | null {
  const k = ruleKind(key), t = text.trim();
  const n = (s: string) => { const v = parseLooseAmount(s, ["원", "%"]); return v !== null && v >= 0 ? v : null; };
  if (k === "표") return true;
  if (k === "원") { const v = n(t); return v !== null && Number.isInteger(v) ? v : null; }
  if (k === "비율") { const v = /%$/.test(t) ? n(t) : null; return v === null || v > 100 ? null : +(v / 100).toFixed(8); }
  const out: Bracket[] = [];
  for (const part of t.split("/").map((x) => x.trim()).filter(Boolean)) {
    const m = /^(?:(.+?)원?\s*까지|그\s*위)\s+([\d.]+)\s*%$/.exec(part);
    if (!m) return null;
    const hi = m[1] === undefined ? INF : n(m[1]), rate = n(m[2]!);
    if (hi === null || rate === null || rate > 100) return null;
    out.push([hi, +(rate / 100).toFixed(8)]);
  }
  const rising = out.every((b, i) => i === 0 || b[0] > out[i - 1]![0]);
  return out.length && rising && out[out.length - 1]![0] === INF ? out : null;
}

/** 업무용 승용차 한 대의 감가상각비 연 한도: 산 날(YYYYMMDD)로 가른다(법인세법 27조의2, 제22148호 부칙 7조). 산 날을 모르면 앞 한도. */
export const carDepCap = (acquired: string | null, year: number) =>
  rule<number>(acquired !== null && acquired >= "20270101" ? "승용차감가상각한도_새차" : "승용차감가상각한도", year).value;

/** 누진 구간 세액. */
export function progressive(base: number, brackets: Bracket[]): number {
  if (!(base > 0)) return 0;
  let tax = 0, lo = 0;
  for (const [hi, rate] of brackets) {
    if (base <= lo) break;
    tax += (Math.min(base, hi) - lo) * rate;
    lo = hi;
  }
  return Math.round(tax);
}

/** 법인세 산출세액(과세표준 → 원). */
export const corpTax = (base: number, year: number) => progressive(base, rule<Bracket[]>("법인세율", year).value);

/** 세금 끝수: 10원 아래 버림(국고금관리법 47조·지방회계법). 원천 소득세·개인 소득세·지방소득세가 이것을 쓴다. */
export const tenWon = (x: number) => Math.floor(x / 10) * 10;
/** 낼(+)·받을(−) 국세 금액: 10원 아래 버림(국고금관리법 47조, 환급도 같음). 법인세·농어촌특별세는 따로 버린다. 법인세 예상의 낼 금액·법인세 납부 일정이 이것만 쓴다. */
export const payWon = (x: number) => (x < 0 ? -tenWon(-x) : tenWon(x));
/** 원천 소득세 떼는 비율(지방세 별도): 사업소득, 기타소득(필요경비 뺀 뒤 세율 = 지급액 대비). 지급요청 맞추기·원천세 글이 이것만 쓴다.
 *  해가 바뀐 직후엔 작년 비율로 뗀 지급도 남으므로 작년 비율도 함께 둔다(같으면 하나). local = 그해 개인지방소득세 비율. */
export interface Withhold { rates: readonly number[]; local: number }
export const withholdRates = (year: number) => [rule<number>("사업소득원천세율", year).value,
  Math.round(rule<number>("기타소득원천세율", year).value * (1 - rule<number>("기타소득필요경비율", year).value) * 1e6) / 1e6];
export const withholdOf = (year: number): Withhold => ({ rates: [...new Set([...withholdRates(year), ...withholdRates(year - 1)])], local: personLocalRate(year) });
/** 지방소득세 한 벌: 세액 × 비율, 10원 아래 버림. 법인(localTax)·개인(배당·급여·원천징수) 모두 이것으로 센다. */
export const localOf = (tax: number, rate: number) => tenWon(tax * rate);
/** 법인지방소득세 비율(법인세의 몫). */
export const corpLocalRate = (year: number) => rule<number>("지방소득세비율", year).value;
/** 개인지방소득세 비율(소득세의 몫). */
export const personLocalRate = (year: number) => rule<number>("개인지방소득세비율", year).value;
/** 법인지방소득세: 감면 전 산출세액 × 비율, 10원 아래 버림. 법인세 예상·대손·배당·세무조정 화면이 모두 이것만 쓴다. */
export const localTax = (computed: number, year: number) => localOf(computed, corpLocalRate(year));

/** 과세표준 하나에 매기는 법인세 + 지방소득세(감면·공제 앞). */
export function taxWithLocal(base: number, year: number) {
  const c = corpTax(Math.max(0, base), year);
  return c + localTax(c, year);
}

/** 과세표준에서 amount 를 뺄 때 줄어드는 법인세+지방소득세(이 회사가 걸린 세율 구간 = 한계세율). amount 가 음수면 늘어나는 몫의 음수. */
export const taxCut = (base: number, amount: number, year: number) => taxWithLocal(base, year) - taxWithLocal(base - amount, year);

// ── 신고·납부 기한(12월 결산 법인). 기한이 쉬는 날이면 다음 영업일(국세기본법 5조, calc/bizday dueOn). YYYYMMDD.
//    자금 예상(cashflow)·결산 세금(taxes)·납부 일정(schedule)·신고 일정(calendar)·원천세 서식(whtform)이 이것만 쓴다.
/** y 사업연도 법인세 신고·납부: 다음 해 3월 31일(법인세법 60조). */
export const corpTaxDue = (y: number) => dueOn(`${y + 1}0331`);
/** y 사업연도 법인지방소득세: 다음 해 4월 30일(지방세법 103조의23, 법인세 기한 + 1달). */
export const corpLocalDue = (y: number) => dueOn(`${y + 1}0430`);
/** 중간예납을 내는 최소 금액(이 금액 미만이면 없음). */
/** 법인세 중간예납을 장부에 적는 때(8~10월: 기한 8/31과 나눠 내는 두 달, 법인세법 63조). */
export const interimSeason = (date: string) => date.slice(4) >= "0801" && date.slice(4) <= "1031";
export const interimMin = (y: number) => rule<number>("중간예납최소", y).value;
/** y 사업연도 법인세 중간예납: 그해 8월 31일(법인세법 63조, 사업연도 시작 6개월 뒤 2개월 안). */
export const interimDue = (y: number) => dueOn(`${y}0831`);
/** 부가세: 분기 다음 달(payMonth YYYYMM) 25일(부가가치세법 48·49조). */
export const vatDueDate = (payMonth: string) => dueOn(`${payMonth}25`);
/** 원천세(매달은 다음 달, 반기는 7·1월) 10일(소득세법 128조). payMonth YYYYMM. */
export const whtDueDate = (payMonth: string) => dueOn(`${payMonth}10`);
/** y 사업연도 정기 주주총회 기본 날짜: 다음 해 3월 31일(결산일부터 3달 안, 정관 22조). 기간 끝날이 쉬는 날이면 다음 날 끝나므로(민법 161조) 법인세 기한과 같은 날이다. */
export const agmDay = (y: number) => dueOn(`${y + 1}0331`);
